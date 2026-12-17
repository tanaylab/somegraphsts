// The native tests of somegraphs_pairwise_distances_f32, and of the count of the work which it beats by. With --print,
// also print the bit pattern of the distances of each metric for each size of the fixed determinism inputs (see
// determinism_inputs.h), for comparing with the WebAssembly build.
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/internal.h"
#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define N_METRICS 4
#define MAX_ENTRIES 50
#define MAX_FEATURES 100
// The most a distance may differ from its Float64 reference, relative to it. A wrong formula differs by far more.
#define RELATIVE_TOLERANCE 1e-6
// The most a distance may differ from a reference of 0 (e.g. the correlation of 2 entries of 2 features).
#define ABSOLUTE_TOLERANCE 1e-12
// The most the distance between 2 parallel entries may be (0, but for rounding).
#define PARALLEL_TOLERANCE 1e-6
// What the tests write to the distances before a call, to check which ones it wrote.
#define UNWRITTEN (-7.0F)

static const enum somegraphs_metric METRICS[N_METRICS] = {
    SOMEGRAPHS_EUCLIDEAN_METRIC,
    SOMEGRAPHS_CORRELATION_METRIC,
    SOMEGRAPHS_COSINE_METRIC,
    SOMEGRAPHS_MANHATTAN_METRIC,
};
// The names of the metrics in the schema's `HeatmapMetric`.
static const char *const METRIC_NAMES[N_METRICS] = {
    "EuclideanMetric",
    "CorrelationMetric",
    "CosineMetric",
    "ManhattanMetric",
};

// The sizes of the tested matrices. An odd number of features leaves one past the pairs of the SIMD lanes.
#define N_SIZES 12
static const unsigned ENTRIES_SIZES[N_SIZES] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 37, MAX_ENTRIES};
static const unsigned FEATURES_SIZES[N_SIZES] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 37, MAX_FEATURES};

static float values[MAX_ENTRIES * MAX_FEATURES];
static double workspace[MAX_ENTRIES * (MAX_FEATURES + 1)];
// One more than the most distances, to check nothing is written past them.
#define DISTANCES_SIZE ((MAX_ENTRIES * MAX_ENTRIES) + 1)
static float distances[DISTANCES_SIZE];

static int n_failures = 0;

static void fail(const char *metric_name, unsigned n_entries, unsigned n_features, const char *problem) {
    fprintf(stderr, "FAIL %s of %u entries by %u features: %s\n", metric_name, n_entries, n_features, problem);
    n_failures += 1;
}

// The distance between 2 entries in Float64, straight from the definition of the metric.
static double reference_distance(enum somegraphs_metric metric, const float *left, const float *right,
                                 unsigned n_features) {
    double left_mean = 0.0;
    double right_mean = 0.0;
    if (metric == SOMEGRAPHS_CORRELATION_METRIC) {
        for (unsigned feature = 0; feature < n_features; feature += 1) {
            left_mean += (double)left[feature];
            right_mean += (double)right[feature];
        }
        left_mean /= (double)n_features;
        right_mean /= (double)n_features;
    }
    double squared_differences = 0.0;
    double absolute_differences = 0.0;
    double products = 0.0;
    double left_squares = 0.0;
    double right_squares = 0.0;
    for (unsigned feature = 0; feature < n_features; feature += 1) {
        double left_value = (double)left[feature] - left_mean;
        double right_value = (double)right[feature] - right_mean;
        squared_differences += (left_value - right_value) * (left_value - right_value);
        absolute_differences += fabs(left_value - right_value);
        products += left_value * right_value;
        left_squares += left_value * left_value;
        right_squares += right_value * right_value;
    }
    switch (metric) {
    case SOMEGRAPHS_EUCLIDEAN_METRIC:
        return sqrt(squared_differences);
    case SOMEGRAPHS_CORRELATION_METRIC:
    case SOMEGRAPHS_COSINE_METRIC:
        return 1.0 - (products / sqrt(left_squares * right_squares));
    default:
        return absolute_differences;
    }
}

// Fill the values with the determinism inputs, each entry shifted by a quarter of its index, so the entries' means
// differ.
static void fill_values(unsigned n_entries, unsigned n_features) {
    determinism_inputs(values, n_entries * n_features);
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        for (unsigned feature = 0; feature < n_features; feature += 1) {
            values[(entry * n_features) + feature] += 0.25F * (float)entry;
        }
    }
}

// Fill the distances with the marker of unwritten distances.
static void unwrite_distances(void) {
    for (unsigned index = 0; index < DISTANCES_SIZE; index += 1) {
        distances[index] = UNWRITTEN;
    }
}

// Whether an entry is flat for a metric: constant for the correlation, or all zeros for the cosine.
static bool is_flat(enum somegraphs_metric metric, const float *entry_values, unsigned n_features) {
    if (metric != SOMEGRAPHS_CORRELATION_METRIC && metric != SOMEGRAPHS_COSINE_METRIC) {
        return false;
    }
    for (unsigned feature = 0; feature < n_features; feature += 1) {
        float flat_value = metric == SOMEGRAPHS_CORRELATION_METRIC ? entry_values[0] : 0.0F;
        if (entry_values[feature] != flat_value) {
            return false;
        }
    }
    return true;
}

// Check the distance between 2 different entries. A distance from a flat entry is exactly 0 to a flat entry, and
// exactly 1 to any other one. Any other distance is the reference's.
static void check_distance(unsigned metric_index, unsigned n_entries, unsigned n_features, unsigned row,
                           unsigned column) {
    enum somegraphs_metric metric = METRICS[metric_index];
    const float *row_values = values + ((size_t)row * n_features);
    const float *column_values = values + ((size_t)column * n_features);
    bool is_row_flat = is_flat(metric, row_values, n_features);
    bool is_column_flat = is_flat(metric, column_values, n_features);
    double expected = 0.0;
    double tolerance = 0.0;
    if (is_row_flat || is_column_flat) {
        expected = is_row_flat && is_column_flat ? 0.0 : 1.0;
    } else {
        expected = reference_distance(metric, row_values, column_values, n_features);
        tolerance = (RELATIVE_TOLERANCE * fabs(expected)) + ABSOLUTE_TOLERANCE;
    }
    float distance = distances[(row * n_entries) + column];
    if (fabs((double)distance - expected) > tolerance) {
        char problem[96];
        snprintf(problem, sizeof(problem), "at (%u, %u) expected %.9g, got %.9g", row, column, expected,
                 (double)distance);
        fail(METRIC_NAMES[metric_index], n_entries, n_features, problem);
    }
}

// Check the distances of a metric for the values (see `check_distance`).
static void check_distances(unsigned metric_index, unsigned n_entries, unsigned n_features) {
    const char *metric_name = METRIC_NAMES[metric_index];
    unwrite_distances();
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, METRICS[metric_index], workspace, distances);
    for (unsigned row = 0; row < n_entries; row += 1) {
        for (unsigned column = 0; column < n_entries; column += 1) {
            float distance = distances[(row * n_entries) + column];
            if (row == column) {
                if (distance != 0.0F) {
                    fail(metric_name, n_entries, n_features, "a non-zero diagonal");
                }
            } else if (distance != distances[(column * n_entries) + row]) {
                fail(metric_name, n_entries, n_features, "not symmetric");
            } else {
                check_distance(metric_index, n_entries, n_features, row, column);
            }
        }
    }
    if (distances[(size_t)n_entries * n_entries] != UNWRITTEN) {
        fail(metric_name, n_entries, n_features, "wrote past the distances");
    }
}

// Each metric for each size against the reference. Under the correlation, every entry of fewer than 2 features is
// constant, and under the cosine, every entry of no features is all zeros.
static void test_sizes(void) {
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned entries_index = 0; entries_index < N_SIZES; entries_index += 1) {
            for (unsigned features_index = 0; features_index < N_SIZES; features_index += 1) {
                unsigned n_entries = ENTRIES_SIZES[entries_index];
                unsigned n_features = FEATURES_SIZES[features_index];
                fill_values(n_entries, n_features);
                check_distances(metric_index, n_entries, n_features);
            }
        }
    }
}

// The flat entries among 9 entries of 5 features, so the rows' 4 columns at a time leave a remainder, and so do the
// pairs of features. The entries 1, 4, 7 and 8 are constant, at different values, and 4 and 8 are all zeros. The
// constant entries are flat for the correlation, and the all-zero ones for the cosine. The other metrics have no flat
// entries.
static void test_flat_entries(void) {
    const unsigned n_entries = 9;
    const unsigned n_features = 5;
    const float constants[4] = {0.1F, 0.0F, -1.0F, 0.0F};
    const unsigned flat_entries[4] = {1, 4, 7, 8};
    fill_values(n_entries, n_features);
    for (unsigned index = 0; index < 4; index += 1) {
        for (unsigned feature = 0; feature < n_features; feature += 1) {
            values[(flat_entries[index] * n_features) + feature] = constants[index];
        }
    }
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        check_distances(metric_index, n_entries, n_features);
    }
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, SOMEGRAPHS_CORRELATION_METRIC, workspace,
                                      distances);
    if (distances[(1 * n_entries) + 7] != 0.0F || distances[(1 * n_entries) + 2] != 1.0F) {
        fail("CorrelationMetric", n_entries, n_features, "the constant entries aren't flat");
    }
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, SOMEGRAPHS_COSINE_METRIC, workspace, distances);
    if (distances[(4 * n_entries) + 8] != 0.0F || distances[(1 * n_entries) + 4] != 1.0F ||
        distances[(1 * n_entries) + 7] == 0.0F) {
        fail("CosineMetric", n_entries, n_features, "the all-zero entries aren't flat");
    }
}

// The correlation and cosine distances between parallel entries are 0 (but for rounding), never negative.
static void test_parallel_entries(void) {
    const unsigned n_features = 37;
    fill_values(1, n_features);
    for (unsigned entry = 1; entry < MAX_ENTRIES; entry += 1) {
        for (unsigned feature = 0; feature < n_features; feature += 1) {
            values[(entry * n_features) + feature] = values[feature] * (float)(entry + 1);
        }
    }
    for (unsigned metric_index = 1; metric_index <= 2; metric_index += 1) {
        somegraphs_pairwise_distances_f32(values, MAX_ENTRIES, n_features, METRICS[metric_index], workspace, distances);
        for (unsigned index = 0; index < MAX_ENTRIES * MAX_ENTRIES; index += 1) {
            if (distances[index] < 0.0F || distances[index] > PARALLEL_TOLERANCE) {
                fail(METRIC_NAMES[metric_index], MAX_ENTRIES, n_features, "parallel entries aren't at distance 0");
                break;
            }
        }
    }
}

// The size of the matrix whose distances beat: 179,700 pairs of 1,000 features, more than `UNITS_PER_BEAT` terms.
#define BEATING_ENTRIES 600
#define BEATING_FEATURES 1000

static float beating_values[BEATING_ENTRIES * BEATING_FEATURES];
static float beating_distances[BEATING_ENTRIES * BEATING_ENTRIES];

// Fail unless the number of beats grew by the expected number since the given one.
static void expect_beats(const char *name, unsigned n_beats_before, unsigned n_new_beats) {
    if (n_native_beats - n_beats_before != n_new_beats) {
        fprintf(stderr, "FAIL %s: expected %u new beats, got %u\n", name, n_new_beats, n_native_beats - n_beats_before);
        n_failures += 1;
    }
}

// A count of the work beats once it reaches UNITS_PER_BEAT, with what was counted before it, and once only, however
// much work it counts.
static void test_count_work(void) {
    unsigned n_beats = n_native_beats;
    count_work(0);
    expect_beats("no work", n_beats, 0);
    count_work(UNITS_PER_BEAT);
    expect_beats("the work of a beat", n_beats, 1);
    count_work(3ULL * UNITS_PER_BEAT);
    expect_beats("the work of 3 beats", n_beats, 2);
}

// The distances count a term per feature of each pair, so enough of them beat.
static void test_distances_beat(void) {
    for (unsigned index = 0; index < BEATING_ENTRIES * BEATING_FEATURES; index += 1) {
        beating_values[index] = (float)(index % 7U);
    }
    unsigned n_beats = n_native_beats;
    somegraphs_pairwise_distances_f32(beating_values, BEATING_ENTRIES, BEATING_FEATURES, SOMEGRAPHS_EUCLIDEAN_METRIC,
                                      NULL, beating_distances);
    if (n_native_beats == n_beats) {
        fprintf(stderr, "FAIL the distances of %u entries of %u features didn't beat\n", BEATING_ENTRIES,
                BEATING_FEATURES);
        n_failures += 1;
    }
}

// Print the bit pattern of the distances of each metric for each size of the determinism inputs.
static void print_determinism(void) {
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned entries_index = 0; entries_index < DETERMINISM_N_ENTRIES_SIZES; entries_index += 1) {
            for (unsigned features_index = 0; features_index < DETERMINISM_N_FEATURES_SIZES; features_index += 1) {
                unsigned n_entries = DETERMINISM_N_ENTRIES[entries_index];
                unsigned n_features = DETERMINISM_N_FEATURES[features_index];
                determinism_inputs(values, n_entries * n_features);
                somegraphs_pairwise_distances_f32(values, n_entries, n_features, METRICS[metric_index], workspace,
                                                  distances);
                printf("%s %u %u", METRIC_NAMES[metric_index], n_entries, n_features);
                for (unsigned index = 0; index < n_entries * n_entries; index += 1) {
                    uint32_t bits;
                    memcpy(&bits, &distances[index], sizeof(bits));
                    printf(" %08x", (unsigned)bits);
                }
                printf("\n");
            }
        }
    }
}

int main(int argc, char **argv) {
    test_sizes();
    test_flat_entries();
    test_parallel_entries();
    test_count_work();
    test_distances_beat();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
