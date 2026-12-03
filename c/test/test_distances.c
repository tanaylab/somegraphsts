// The native tests of somegraphs_pairwise_distances_f32. With --print, also print the result and the bit pattern of
// the distances of each metric for each size of the fixed determinism inputs (see determinism_inputs.h), for comparing
// with the WebAssembly build.
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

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

// Whether all the distances are still unwritten.
static bool is_unwritten(void) {
    for (unsigned index = 0; index < DISTANCES_SIZE; index += 1) {
        if (distances[index] != UNWRITTEN) {
            return false;
        }
    }
    return true;
}

// Check the result and the distances of a metric for the values, whose bad entry (if any) is given.
static void check_distances(unsigned metric_index, unsigned n_entries, unsigned n_features, int bad_entry) {
    enum somegraphs_metric metric = METRICS[metric_index];
    const char *metric_name = METRIC_NAMES[metric_index];
    unwrite_distances();
    int result = somegraphs_pairwise_distances_f32(values, n_entries, n_features, metric, workspace, distances);
    if (result != bad_entry) {
        char problem[64];
        snprintf(problem, sizeof(problem), "expected the result %d, got %d", bad_entry, result);
        fail(metric_name, n_entries, n_features, problem);
        return;
    }
    if (bad_entry >= 0) {
        if (!is_unwritten()) {
            fail(metric_name, n_entries, n_features, "wrote distances despite a bad entry");
        }
        return;
    }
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
                double expected = reference_distance(metric, values + ((size_t)row * n_features),
                                                     values + ((size_t)column * n_features), n_features);
                if (fabs((double)distance - expected) > (RELATIVE_TOLERANCE * fabs(expected)) + ABSOLUTE_TOLERANCE) {
                    char problem[96];
                    snprintf(problem, sizeof(problem), "at (%u, %u) expected %.9g, got %.9g", row, column, expected,
                             (double)distance);
                    fail(metric_name, n_entries, n_features, problem);
                }
            }
        }
    }
    if (distances[(size_t)n_entries * n_entries] != UNWRITTEN) {
        fail(metric_name, n_entries, n_features, "wrote past the distances");
    }
}

// Each metric for each size against the reference. A correlation needs at least 2 features (1 is constant), and a
// cosine at least 1 (0 is all zeros).
static void test_sizes(void) {
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        unsigned min_features = 0;
        if (METRICS[metric_index] == SOMEGRAPHS_CORRELATION_METRIC) {
            min_features = 2;
        } else if (METRICS[metric_index] == SOMEGRAPHS_COSINE_METRIC) {
            min_features = 1;
        }
        for (unsigned entries_index = 0; entries_index < N_SIZES; entries_index += 1) {
            for (unsigned features_index = 0; features_index < N_SIZES; features_index += 1) {
                unsigned n_entries = ENTRIES_SIZES[entries_index];
                unsigned n_features = FEATURES_SIZES[features_index];
                fill_values(n_entries, n_features);
                check_distances(metric_index, n_entries, n_features,
                                n_entries > 0 && n_features < min_features ? 0 : -1);
            }
        }
    }
}

// The first constant entry is bad for the correlation, and the first all-zero entry for the cosine.
static void test_bad_entries(void) {
    const unsigned n_entries = 6;
    const unsigned n_features = 5;
    fill_values(n_entries, n_features);
    for (unsigned feature = 0; feature < n_features; feature += 1) {
        values[(2 * n_features) + feature] = 3.0F;
        values[(3 * n_features) + feature] = 0.0F;
        values[(5 * n_features) + feature] = -1.0F;
    }
    check_distances(0, n_entries, n_features, -1);
    check_distances(1, n_entries, n_features, 2);
    check_distances(2, n_entries, n_features, 3);
    check_distances(3, n_entries, n_features, -1);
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
        if (somegraphs_pairwise_distances_f32(values, MAX_ENTRIES, n_features, METRICS[metric_index], workspace,
                                              distances) != -1) {
            fail(METRIC_NAMES[metric_index], MAX_ENTRIES, n_features, "parallel entries are bad");
            continue;
        }
        for (unsigned index = 0; index < MAX_ENTRIES * MAX_ENTRIES; index += 1) {
            if (distances[index] < 0.0F || distances[index] > PARALLEL_TOLERANCE) {
                fail(METRIC_NAMES[metric_index], MAX_ENTRIES, n_features, "parallel entries aren't at distance 0");
                break;
            }
        }
    }
}

// Print the result and the bit pattern of the distances of each metric for each size of the determinism inputs.
static void print_determinism(void) {
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned entries_index = 0; entries_index < DETERMINISM_N_ENTRIES_SIZES; entries_index += 1) {
            for (unsigned features_index = 0; features_index < DETERMINISM_N_FEATURES_SIZES; features_index += 1) {
                unsigned n_entries = DETERMINISM_N_ENTRIES[entries_index];
                unsigned n_features = DETERMINISM_N_FEATURES[features_index];
                determinism_inputs(values, n_entries * n_features);
                int result = somegraphs_pairwise_distances_f32(values, n_entries, n_features, METRICS[metric_index],
                                                               workspace, distances);
                printf("%s %u %u %d", METRIC_NAMES[metric_index], n_entries, n_features, result);
                if (result == -1) {
                    for (unsigned index = 0; index < n_entries * n_entries; index += 1) {
                        uint32_t bits;
                        memcpy(&bits, &distances[index], sizeof(bits));
                        printf(" %08x", (unsigned)bits);
                    }
                }
                printf("\n");
            }
        }
    }
}

int main(int argc, char **argv) {
    test_sizes();
    test_bad_entries();
    test_parallel_entries();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
