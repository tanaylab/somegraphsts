#include <stdbool.h>
#include <stddef.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The most features whose terms are summed in Float32 before their sum is added in Float64.
#define FLOAT32_BLOCK 32

// The units of work (see `count_work`) of each pair of entries, besides the terms of its features. A pair takes about
// the time of 17 distance terms more than its terms.
#define PAIR_WORK_UNITS 17U

// The sum of the 2 lanes of a Float64 vector.
static inline double lanes_sum(v128_t sums) {
    return wasm_f64x2_extract_lane(sums, 0) + wasm_f64x2_extract_lane(sums, 1);
}

// The 2 high lanes of a Float32 vector, promoted to a Float64 vector.
static inline v128_t promote_high(v128_t values) {
    return wasm_f64x2_promote_low_f32x4(wasm_i32x4_shuffle(values, values, 2, 3, 2, 3));
}

// Add the squared (or absolute) differences of 4 features, from the offset, to Float32 sums.
static inline v128_t add_difference_terms(v128_t sums, const float *left, const float *right, unsigned offset,
                                          bool is_squared) {
    v128_t differences = wasm_f32x4_sub(wasm_v128_load(left + offset), wasm_v128_load(right + offset));
    return wasm_f32x4_add(sums, is_squared ? wasm_f32x4_mul(differences, differences) : wasm_f32x4_abs(differences));
}

// The sum of the squared (or absolute) differences between the features of 2 entries.
//
// The terms are computed in Float32, 4 lanes at a time, and summed in 2 Float32 accumulators (2 dependency chains) for
// each block of up to FLOAT32_BLOCK features. Each block's sum is then added in Float64. A vector holds 4 Float32 lanes
// but only 2 Float64 ones. Every term is non-negative, so nothing cancels, and the Float32 rounding of the terms and of
// their short sums stays small. A leftover of less than 4 features is added in Float64.
__attribute__((always_inline)) static inline double sum_of_differences(const float *left, const float *right,
                                                                       unsigned n_features, bool is_squared) {
    v128_t low_sums = wasm_f64x2_splat(0.0);
    v128_t high_sums = wasm_f64x2_splat(0.0);
    unsigned feature = 0;
    while (feature + 4 <= n_features) {
        v128_t even_block_sums = wasm_f32x4_splat(0.0F);
        v128_t odd_block_sums = wasm_f32x4_splat(0.0F);
        if (feature + FLOAT32_BLOCK <= n_features) {
            // A full block, whose loop has a constant trip count, so the compiler unrolls it.
            for (unsigned block_end = feature + FLOAT32_BLOCK; feature < block_end; feature += 8) {
                even_block_sums = add_difference_terms(even_block_sums, left, right, feature, is_squared);
                odd_block_sums = add_difference_terms(odd_block_sums, left, right, feature + 4, is_squared);
            }
        } else {
            for (; feature + 8 <= n_features; feature += 8) {
                even_block_sums = add_difference_terms(even_block_sums, left, right, feature, is_squared);
                odd_block_sums = add_difference_terms(odd_block_sums, left, right, feature + 4, is_squared);
            }
            if (feature + 4 <= n_features) {
                even_block_sums = add_difference_terms(even_block_sums, left, right, feature, is_squared);
                feature += 4;
            }
        }
        v128_t block_sums = wasm_f32x4_add(even_block_sums, odd_block_sums);
        low_sums = wasm_f64x2_add(low_sums, wasm_f64x2_promote_low_f32x4(block_sums));
        high_sums = wasm_f64x2_add(high_sums, promote_high(block_sums));
    }
    double sum = lanes_sum(wasm_f64x2_add(low_sums, high_sums));
    for (; feature < n_features; feature += 1) {
        double difference = (double)left[feature] - (double)right[feature];
        sum += is_squared ? difference * difference : __builtin_fabs(difference);
    }
    return sum;
}

// The Euclidean (if squared, otherwise Manhattan) distance between the features of 2 entries. The terms are symmetric,
// so the order of the entries doesn't change a bit of it.
__attribute__((always_inline)) static inline float difference_distance(const float *left, const float *right,
                                                                       unsigned n_features, bool is_squared) {
    return is_squared ? (float)__builtin_sqrt(sum_of_differences(left, right, n_features, true))
                      : (float)sum_of_differences(left, right, n_features, false);
}

// Fill the Euclidean (if squared, otherwise Manhattan) distances.
static void difference_distances(const float *values, unsigned n_entries, unsigned n_features, bool is_squared,
                                 float *distances) {
    for (unsigned row = 0; row < n_entries; row += 1) {
        const float *row_values = values + ((size_t)row * n_features);
        distances[((size_t)row * n_entries) + row] = 0.0F;
        for (unsigned column = row + 1; column < n_entries; column += 1) {
            const float *column_values = values + ((size_t)column * n_features);
            float distance = is_squared ? difference_distance(row_values, column_values, n_features, true)
                                        : difference_distance(row_values, column_values, n_features, false);
            distances[((size_t)row * n_entries) + column] = distance;
            distances[((size_t)column * n_entries) + row] = distance;
        }
        count_work((uint64_t)(n_entries - row - 1) * (n_features + PAIR_WORK_UNITS));
    }
}

// The 2 Float64 values at `values` (which needn't be aligned).
static inline v128_t load_f64x2(const double *values) {
    return wasm_v128_load(values);
}

// The dot product of 2 centred entries.
static double centred_dot(const double *left, const double *right, unsigned n_features) {
    v128_t sums = wasm_f64x2_splat(0.0);
    unsigned feature = 0;
    for (; feature + 2 <= n_features; feature += 2) {
        sums = wasm_f64x2_add(sums, wasm_f64x2_mul(load_f64x2(left + feature), load_f64x2(right + feature)));
    }
    double sum = lanes_sum(sums);
    if (feature < n_features) {
        sum += left[feature] * right[feature];
    }
    return sum;
}

// The dot products of a centred entry with 4 others, each summed in the same order as `centred_dot`.
//
// Each load of the left entry serves 4 products, and the 4 sums are 4 independent dependency chains, which hide the
// latency of the additions.
static void centred_dots(const double *left, const double *const *rights, unsigned n_features, double *dots) {
    v128_t sums[4] = {wasm_f64x2_splat(0.0), wasm_f64x2_splat(0.0), wasm_f64x2_splat(0.0), wasm_f64x2_splat(0.0)};
    unsigned feature = 0;
    for (; feature + 2 <= n_features; feature += 2) {
        v128_t left_values = load_f64x2(left + feature);
        for (unsigned index = 0; index < 4; index += 1) {
            sums[index] = wasm_f64x2_add(sums[index], wasm_f64x2_mul(left_values, load_f64x2(rights[index] + feature)));
        }
    }
    for (unsigned index = 0; index < 4; index += 1) {
        dots[index] = lanes_sum(sums[index]);
        if (feature < n_features) {
            dots[index] += left[feature] * rights[index][feature];
        }
    }
}

// Whether all the values are equal to the first one.
static bool is_constant(const float *values, unsigned n_values) {
    for (unsigned index = 1; index < n_values; index += 1) {
        if (values[index] != values[0]) {
            return false;
        }
    }
    return true;
}

// Fill the entries centred on their means (if centred, otherwise as they are) in Float64, and their norms. Each entry
// is centred once, so each pair needs only a dot product. A constant entry is centred on its first value, so its
// centred values and its norm are exactly 0.
static void centre_entries(const float *values, unsigned n_entries, unsigned n_features, bool is_centred, double *norms,
                           double *centred) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        const float *entry_values = values + ((size_t)entry * n_features);
        double *entry_centred = centred + ((size_t)entry * n_features);
        double mean = 0.0;
        if (is_centred && n_features > 0) {
            mean = is_constant(entry_values, n_features)
                       ? (double)entry_values[0]
                       : somegraphs_sum_f32(entry_values, n_features) / (double)n_features;
        }
        for (unsigned feature = 0; feature < n_features; feature += 1) {
            entry_centred[feature] = (double)entry_values[feature] - mean;
        }
        norms[entry] = __builtin_sqrt(centred_dot(entry_centred, entry_centred, n_features));
    }
}

// The cosine distance given the dot product and the norms of 2 entries, at least 0. The norm of a flat entry is exactly
// 0: a constant one for the correlation, an all-zero one for the cosine. Every other entry has a positive norm. Two
// flat entries are at distance 0, and a flat entry is at distance 1 from any other entry.
static inline float cosine_distance(double dot, double left_norm, double right_norm) {
    if (left_norm == 0.0 || right_norm == 0.0) {
        return left_norm == right_norm ? 0.0F : 1.0F;
    }
    double distance = 1.0 - (dot / (left_norm * right_norm));
    return (float)(distance < 0.0 ? 0.0 : distance);
}

// Fill the cosine distances between the centred entries. Each row is computed 4 columns at a time.
static void cosine_distances(const double *norms, const double *centred, unsigned n_entries, unsigned n_features,
                             float *distances) {
    for (unsigned row = 0; row < n_entries; row += 1) {
        const double *row_centred = centred + ((size_t)row * n_features);
        distances[((size_t)row * n_entries) + row] = 0.0F;
        unsigned column = row + 1;
        for (; column + 4 <= n_entries; column += 4) {
            const double *columns_centred[4];
            for (unsigned index = 0; index < 4; index += 1) {
                columns_centred[index] = centred + ((size_t)(column + index) * n_features);
            }
            double dots[4];
            centred_dots(row_centred, columns_centred, n_features, dots);
            for (unsigned index = 0; index < 4; index += 1) {
                float distance = cosine_distance(dots[index], norms[row], norms[column + index]);
                distances[((size_t)row * n_entries) + column + index] = distance;
                distances[((size_t)(column + index) * n_entries) + row] = distance;
            }
        }
        for (; column < n_entries; column += 1) {
            double dot = centred_dot(row_centred, centred + ((size_t)column * n_features), n_features);
            float distance = cosine_distance(dot, norms[row], norms[column]);
            distances[((size_t)row * n_entries) + column] = distance;
            distances[((size_t)column * n_entries) + row] = distance;
        }
        count_work((uint64_t)(n_entries - row - 1) * (n_features + PAIR_WORK_UNITS));
    }
}

// The workspace holds the norm of each entry, then the centred entries.
void prepare_entries(const float *values, unsigned n_entries, unsigned n_features, enum somegraphs_metric metric,
                     double *workspace) {
    switch (metric) {
    case SOMEGRAPHS_EUCLIDEAN_METRIC:
    case SOMEGRAPHS_MANHATTAN_METRIC:
        return;
    case SOMEGRAPHS_CORRELATION_METRIC:
    case SOMEGRAPHS_COSINE_METRIC:
        centre_entries(values, n_entries, n_features, metric == SOMEGRAPHS_CORRELATION_METRIC, workspace,
                       workspace + n_entries);
        return;
    }
    __builtin_trap(); // UNTESTED
}

float entries_distance(const float *values, unsigned n_entries, unsigned n_features, enum somegraphs_metric metric,
                       const double *workspace, unsigned entry, unsigned other_entry) {
    switch (metric) {
    case SOMEGRAPHS_EUCLIDEAN_METRIC:
        return difference_distance(values + ((size_t)entry * n_features), values + ((size_t)other_entry * n_features),
                                   n_features, true);
    case SOMEGRAPHS_MANHATTAN_METRIC:
        return difference_distance(values + ((size_t)entry * n_features), values + ((size_t)other_entry * n_features),
                                   n_features, false);
    case SOMEGRAPHS_CORRELATION_METRIC:
    case SOMEGRAPHS_COSINE_METRIC: {
        const double *centred = workspace + n_entries;
        double dot = centred_dot(centred + ((size_t)entry * n_features), centred + ((size_t)other_entry * n_features),
                                 n_features);
        return cosine_distance(dot, workspace[entry], workspace[other_entry]);
    }
    }
    __builtin_trap(); // UNTESTED
}

// Each distance is computed once, for the upper triangle, and mirrored to the lower one as it is written.
SOMEGRAPHS_EXPORT(somegraphs_pairwise_distances_f32)
void somegraphs_pairwise_distances_f32(const float *values, unsigned n_entries, unsigned n_features,
                                       enum somegraphs_metric metric, double *workspace, float *distances) {
    prepare_entries(values, n_entries, n_features, metric, workspace);
    if (metric == SOMEGRAPHS_CORRELATION_METRIC || metric == SOMEGRAPHS_COSINE_METRIC) {
        cosine_distances(workspace, workspace + n_entries, n_entries, n_features, distances);
    } else {
        difference_distances(values, n_entries, n_features, metric == SOMEGRAPHS_EUCLIDEAN_METRIC, distances);
    }
}
