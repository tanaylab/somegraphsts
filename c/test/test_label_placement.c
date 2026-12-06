// The native tests of somegraphs_place_point_labels and somegraphs_point_labels_workspace_size, and of the geometry
// they use. With --print, also print the placements of the labels of some fixed pseudo-random inputs, for comparing
// with the WebAssembly build.
//
// Most cases use a ring of 8 places around each point, nearer ones first, each cheaper than the next.
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/internal.h"
#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define MAX_LABELS 24
#define MAX_SHAPES 4
#define MAX_PLACES 64
#define MAX_MARKERS (2 * MAX_LABELS)
// The 64-bit values of the workspace, more than any case needs.
#define WORKSPACE_SIZE (1U << 18U)
// What the tests write past the offsets and past the workspace a case needs, to check nothing is written there.
#define UNWRITTEN 0x7EADBEEF
#define UNWRITTEN_WORKSPACE 0xDEADBEEFDEADBEEFULL
// The number of places of the ring, and the shapes and places of the printed cases.
#define N_RING_PLACES 8
#define N_PRINTED_SHAPES 3
#define N_PRINTED_PLACES 48

// The counts and the plot area of a case.
struct labels_case {
    unsigned n_labels;
    unsigned n_shapes;
    unsigned n_places;
    unsigned n_markers;
    double plot_width;
    double plot_height;
};

static double x_per_label[MAX_LABELS];
static double y_per_label[MAX_LABELS];
static double standoff_per_label[MAX_LABELS];
static unsigned shape_per_label[MAX_LABELS];
static int32_t ax_per_place[MAX_SHAPES * MAX_PLACES];
static int32_t ay_per_place[MAX_SHAPES * MAX_PLACES];
static double cost_per_place[MAX_SHAPES * MAX_PLACES];
static double half_width_per_shape[MAX_SHAPES];
static double half_height_per_shape[MAX_SHAPES];
static double x_per_marker[MAX_MARKERS];
static double y_per_marker[MAX_MARKERS];
static double radius_per_marker[MAX_MARKERS];
static uint64_t workspace[WORKSPACE_SIZE];
static int32_t ax_per_label[MAX_LABELS + 1];
static int32_t ay_per_label[MAX_LABELS + 1];

// The offsets and the own costs of the places of the ring.
static const int32_t RING_AX[N_RING_PLACES] = {0, 20, 0, -20, 0, 40, 0, -40};
static const int32_t RING_AY[N_RING_PLACES] = {-20, 0, 20, 0, -40, 0, 40, 0};
static const double RING_COSTS[N_RING_PLACES] = {0, 1, 2, 3, 10, 11, 12, 13};

static int n_failures = 0;

static void fail(const char *case_name, const char *problem) {
    fprintf(stderr, "FAIL %s: %s\n", case_name, problem);
    n_failures += 1;
}

static void expect_true(const char *name, bool is_true) {
    if (!is_true) {
        fail(name, "expected true, got false");
    }
}

static void expect_false(const char *name, bool is_true) {
    if (is_true) {
        fail(name, "expected false, got true");
    }
}

// A 32-bit linear congruential generator (Numerical Recipes constants): a random number below a bound.
static unsigned random_below(uint32_t *state, unsigned bound) {
    *state = (*state * 1664525U) + 1013904223U;
    return (unsigned)(((uint64_t)(*state >> 8U) * bound) >> 24U);
}

// Set the one shape of a case to the ring, with boxes of 20 by 10 pixels.
static void set_ring_shape(void) {
    for (unsigned place = 0; place < N_RING_PLACES; place += 1) {
        ax_per_place[place] = RING_AX[place];
        ay_per_place[place] = RING_AY[place];
        cost_per_place[place] = RING_COSTS[place];
    }
    half_width_per_shape[0] = 10;
    half_height_per_shape[0] = 5;
}

// Set a label of the ring's shape, with a standoff of 5 pixels.
static void set_ring_label(unsigned label, double x, double y) {
    x_per_label[label] = x;
    y_per_label[label] = y;
    standoff_per_label[label] = 5;
    shape_per_label[label] = 0;
}

// Place the labels of a case. Check that nothing is written past the offsets of the labels, or past the workspace
// which the case needs.
static void place(const char *name, const struct labels_case *labels_case) {
    uint64_t workspace_bytes =
        somegraphs_point_labels_workspace_size(labels_case->n_labels, labels_case->n_places, labels_case->n_markers);
    uint64_t n_needed = (workspace_bytes + 7U) / 8U;
    if (n_needed > WORKSPACE_SIZE) {
        fail(name, "the workspace is too small"); // UNTESTED
        return;                                   // UNTESTED
    }
    for (unsigned index = 0; index < WORKSPACE_SIZE; index += 1) {
        workspace[index] = UNWRITTEN_WORKSPACE;
    }
    for (unsigned label = 0; label <= MAX_LABELS; label += 1) {
        ax_per_label[label] = UNWRITTEN;
        ay_per_label[label] = UNWRITTEN;
    }
    somegraphs_place_point_labels(labels_case->n_labels, x_per_label, y_per_label, standoff_per_label, shape_per_label,
                                  labels_case->n_shapes, labels_case->n_places, ax_per_place, ay_per_place,
                                  cost_per_place, half_width_per_shape, half_height_per_shape, labels_case->n_markers,
                                  x_per_marker, y_per_marker, radius_per_marker, labels_case->plot_width,
                                  labels_case->plot_height, workspace, ax_per_label, ay_per_label);
    if (ax_per_label[labels_case->n_labels] != UNWRITTEN || ay_per_label[labels_case->n_labels] != UNWRITTEN) {
        fail(name, "wrote past the offsets");
    }
    for (uint64_t index = n_needed; index < WORKSPACE_SIZE; index += 1) {
        if (workspace[index] != UNWRITTEN_WORKSPACE) {
            fail(name, "wrote past the workspace");
            return;
        }
    }
}

// Check the offsets of a label.
static void expect_offsets(const char *name, unsigned label, int32_t ax, int32_t ay) {
    if (ax_per_label[label] != ax || ay_per_label[label] != ay) {
        fprintf(stderr, "FAIL %s: label %u: expected (%d, %d), got (%d, %d)\n", name, label, ax, ay,
                ax_per_label[label], ay_per_label[label]);
        n_failures += 1;
    }
}

static void test_segment_over_circle(void) {
    expect_true("through", is_segment_over_circle(0, 0, 10, 0, 5, 1, 2));
    expect_false("beside", is_segment_over_circle(0, 0, 10, 0, 5, 3, 2));
    expect_true("beyond the end", is_segment_over_circle(0, 0, 10, 0, 11, 0, 2));
    expect_false("far beyond the end", is_segment_over_circle(0, 0, 10, 0, 13, 0, 2));
    expect_true("a point in it", is_segment_over_circle(0, 0, 0, 0, 1, 0, 2));
    expect_false("a point outside it", is_segment_over_circle(0, 0, 0, 0, 3, 0, 2));
}

static void test_segments_cross(void) {
    expect_true("crossing", do_segments_cross(0, 0, 10, 10, 0, 10, 10, 0));
    expect_false("touching at a middle", do_segments_cross(0, 0, 10, 0, 5, 0, 5, 10));
    expect_false("touching at an end", do_segments_cross(0, 0, 10, 10, 10, 10, 20, 0));
    expect_false("apart in x", do_segments_cross(0, 0, 10, 10, 20, 0, 30, 10));
    expect_false("on one side", do_segments_cross(0, 0, 10, 0, 2, 1, 8, 5));
    // Nearly on one line, and far apart. The rounding of their turns sees each cross the other's line.
    expect_false("far apart on nearly one line",
                 do_segments_cross(92.4809070401712, 177.7624858846366, -0.6741354343309549, 92.99139723283965,
                                   -508.72513207173654, -369.3350097071994, -418.96109090194216, -287.6497322426865));
}

static void test_no_labels(void) {
    set_ring_shape();
    const struct labels_case labels_case = {0, 1, N_RING_PLACES, 0, 200, 200};
    place("no labels", &labels_case);
    expect_true("no ax", ax_per_label[0] == UNWRITTEN);
    expect_true("no ay", ay_per_label[0] == UNWRITTEN);
}

// A label alone takes its cheapest place, also far from the origin.
static void test_alone(void) {
    set_ring_shape();
    const struct labels_case labels_case = {1, 1, N_RING_PLACES, 0, 200, 200};
    set_ring_label(0, 100, 100);
    place("alone", &labels_case);
    expect_offsets("alone", 0, 0, -20);
    set_ring_label(0, 9007199254740000.0, -9007199254740000.0);
    place("alone far", &labels_case);
    expect_offsets("alone far", 0, 0, -20);
}

// Equal costs go to the earlier place.
static void test_ties(void) {
    set_ring_shape();
    cost_per_place[1] = 0;
    cost_per_place[2] = 0;
    const struct labels_case labels_case = {1, 1, N_RING_PLACES, 0, 200, 200};
    set_ring_label(0, 100, 100);
    place("ties", &labels_case);
    expect_offsets("ties", 0, 0, -20);
}

// A marker under the cheapest place, or under its line, moves the label. Its own marker doesn't, even a hair off its
// point.
static void test_markers(void) {
    set_ring_shape();
    const struct labels_case labels_case = {1, 1, N_RING_PLACES, 1, 200, 200};
    set_ring_label(0, 100, 100);
    x_per_marker[0] = 100;
    y_per_marker[0] = 80;
    radius_per_marker[0] = 8;
    place("under the box", &labels_case);
    expect_offsets("under the box", 0, 20, 0);
    y_per_marker[0] = 92;
    radius_per_marker[0] = 1;
    place("under the line", &labels_case);
    expect_offsets("under the line", 0, 20, 0);
    y_per_marker[0] = 99.9995;
    radius_per_marker[0] = 5;
    place("own marker", &labels_case);
    expect_offsets("own marker", 0, 0, -20);
}

// A place outside the plot area costs its pixels outside.
static void test_plot_area(void) {
    set_ring_shape();
    const struct labels_case labels_case = {1, 1, N_RING_PLACES, 0, 200, 200};
    set_ring_label(0, 100, 5);
    place("plot area", &labels_case);
    expect_offsets("plot area", 0, 20, 0);
}

// Labels at one point take apart places: the first its cheapest, the next the cheapest clear of it, and so on.
static void test_crowd(void) {
    set_ring_shape();
    const struct labels_case labels_case = {4, 1, N_RING_PLACES, 0, 200, 200};
    for (unsigned label = 0; label < labels_case.n_labels; label += 1) {
        set_ring_label(label, 100, 100);
    }
    place("crowd", &labels_case);
    expect_offsets("crowd", 0, 0, -20);
    expect_offsets("crowd", 1, 20, 0);
    expect_offsets("crowd", 2, 0, 20);
    expect_offsets("crowd", 3, -20, 0);
}

// Labels at one point don't swap places which cost the same, though rounding makes such swaps look cheaper. Here a
// swap's sum subtracts the 200 pixels where two boxes overlap from 208.6, which leaves 8.5999999999999943.
static void test_no_swaps(void) {
    set_ring_shape();
    const double costs[N_RING_PLACES] = {16.4, 9.5, 16.4, 25.8, 28.3, 28.9, 20.8, 8.6};
    for (unsigned place = 0; place < N_RING_PLACES; place += 1) {
        cost_per_place[place] = costs[place];
    }
    const struct labels_case labels_case = {3, 1, N_RING_PLACES, 0, 200, 200};
    for (unsigned label = 0; label < labels_case.n_labels; label += 1) {
        set_ring_label(label, 100, 100);
    }
    place("no swaps", &labels_case);
    expect_offsets("no swaps", 0, -40, 0);
    expect_offsets("no swaps", 1, 20, 0);
    expect_offsets("no swaps", 2, 0, -20);
}

// Set the fixed pseudo-random case of some labels which --print prints: shapes of random places around their points,
// and markers twice as many as the labels. The values are multiples of powers of 2, so the WebAssembly tests generate
// the very same (see ts/test/determinism.ts).
static void set_printed_case(struct labels_case *labels_case, unsigned n_labels) {
    uint32_t state = 12345U;
    *labels_case = (struct labels_case){n_labels, N_PRINTED_SHAPES, N_PRINTED_PLACES, 2 * n_labels, 200, 150};
    for (unsigned shape = 0; shape < N_PRINTED_SHAPES; shape += 1) {
        half_width_per_shape[shape] = 2.0 + ((double)random_below(&state, 80) / 4.0);
        half_height_per_shape[shape] = 2.0 + ((double)random_below(&state, 40) / 4.0);
        for (unsigned place = 0; place < N_PRINTED_PLACES; place += 1) {
            unsigned position = (shape * N_PRINTED_PLACES) + place;
            ax_per_place[position] = (int32_t)random_below(&state, 161) - 80;
            ay_per_place[position] = (int32_t)random_below(&state, 161) - 80;
            if (ax_per_place[position] == 0 && ay_per_place[position] == 0) {
                ay_per_place[position] = 1; // UNTESTED
            }
            cost_per_place[position] = (double)random_below(&state, 400) / 8.0;
        }
    }
    for (unsigned label = 0; label < n_labels; label += 1) {
        x_per_label[label] = (double)random_below(&state, 800) / 4.0;
        y_per_label[label] = (double)random_below(&state, 600) / 4.0;
        standoff_per_label[label] = (double)random_below(&state, 16) / 2.0;
        shape_per_label[label] = random_below(&state, N_PRINTED_SHAPES);
    }
    for (unsigned marker = 0; marker < 2 * n_labels; marker += 1) {
        x_per_marker[marker] = (double)random_below(&state, 800) / 4.0;
        y_per_marker[marker] = (double)random_below(&state, 600) / 4.0;
        radius_per_marker[marker] = (double)random_below(&state, 40) / 4.0;
    }
}

// Print the offsets of the labels of the printed case of each number of labels.
static void print_determinism(void) {
    for (unsigned size_index = 0; size_index < DETERMINISM_N_ENTRIES_SIZES; size_index += 1) {
        unsigned n_labels = DETERMINISM_N_ENTRIES[size_index];
        struct labels_case labels_case;
        set_printed_case(&labels_case, n_labels);
        place("printed", &labels_case);
        printf("Labels %u", n_labels);
        for (unsigned label = 0; label < n_labels; label += 1) {
            printf(" %d %d", ax_per_label[label], ay_per_label[label]);
        }
        printf("\n");
    }
}

int main(int argc, char **argv) {
    test_segment_over_circle();
    test_segments_cross();
    test_no_labels();
    test_alone();
    test_ties();
    test_markers();
    test_plot_area();
    test_crowd();
    test_no_swaps();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
