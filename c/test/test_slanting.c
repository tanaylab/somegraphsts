// The native tests of somegraphs_slant_f32. With --print, also print the result, the orders and the spins of each slant
// for each size of the fixed determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly build.
//
// The expected orders of the small cases are those of a copy of Slanter.jl's loop with the same rules.
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define N_SLANTS 4
// The most rows, and the most columns.
#define MAX_ENTRIES 40
#define MAX_VALUES (MAX_ENTRIES * MAX_ENTRIES)
// What the tests write past the outputs and the workspace (and to unused outputs), to check nothing is written there.
#define UNWRITTEN 0xDEADBEEFU
#define UNWRITTEN_WORKSPACE (-7.0)

static const enum somegraphs_slant SLANTS[N_SLANTS] = {
    SOMEGRAPHS_ROWS_SLANT,
    SOMEGRAPHS_COLUMNS_SLANT,
    SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT,
    SOMEGRAPHS_SAME_SLANT,
};
// The names of the slants, for the messages and the printed lines.
static const char *const SLANT_NAMES[N_SLANTS] = {"Rows", "Columns", "RowsAndColumns", "Same"};

// The tested sizes of the matrices. A number of columns which isn't a multiple of 4 leaves some past the SIMD lanes.
#define N_SIZES 9
static const unsigned SIZES[N_SIZES] = {0, 1, 2, 3, 4, 5, 7, 16, MAX_ENTRIES};

static float values[MAX_VALUES];
static unsigned other_positions[MAX_ENTRIES];
// One more than the most of each, to check nothing is written past them.
static double workspace[MAX_VALUES + (8 * MAX_ENTRIES) + 1];
static unsigned rows_order[MAX_ENTRIES + 1];
static unsigned columns_order[MAX_ENTRIES + 1];
static unsigned n_spins[3];

static int n_failures = 0;

static void fail(const char *case_name, enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns,
                 const char *problem) {
    fprintf(stderr, "FAIL %s %s of %u rows by %u columns: %s\n", case_name, SLANT_NAMES[slant], n_rows, n_columns,
            problem);
    n_failures += 1;
}

// Whether the slant orders only one axis.
static bool is_one_sided(enum somegraphs_slant slant) {
    switch (slant) {
    case SOMEGRAPHS_ROWS_SLANT:
    case SOMEGRAPHS_COLUMNS_SLANT:
        return true;
    case SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT:
    case SOMEGRAPHS_SAME_SLANT:
        return false;
    }
    return false;
}

// Whether the slant orders the rows (in the same mode, the rows' order is the joint one).
static bool is_rows_slanted(enum somegraphs_slant slant) {
    return slant != SOMEGRAPHS_COLUMNS_SLANT;
}

// Whether the slant fills the order of the columns.
static bool is_columns_slanted(enum somegraphs_slant slant) {
    switch (slant) {
    case SOMEGRAPHS_COLUMNS_SLANT:
    case SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT:
        return true;
    case SOMEGRAPHS_ROWS_SLANT:
    case SOMEGRAPHS_SAME_SLANT:
        return false;
    }
    return false;
}

// Whether an order is a permutation of its indices.
static bool is_permutation(const unsigned *order, unsigned n_items) {
    bool is_seen[MAX_ENTRIES] = {false};
    for (unsigned position = 0; position < n_items; position += 1) {
        if (order[position] >= n_items || is_seen[order[position]]) {
            return false;
        }
        is_seen[order[position]] = true;
    }
    return true;
}

// Slant the values, checking nothing is written past the outputs and the workspace, nor to an unused order. Unless the
// result is a negative value's index, also check the orders are permutations. Return the result.
static int run_slant(const char *case_name, enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns,
                     bool is_pre_squared, const unsigned *given_positions) {
    size_t workspace_size = ((size_t)n_rows * n_columns) + (4 * ((size_t)n_rows + n_columns));
    workspace[workspace_size] = UNWRITTEN_WORKSPACE;
    for (unsigned row = 0; row <= n_rows; row += 1) {
        rows_order[row] = UNWRITTEN;
    }
    for (unsigned column = 0; column <= n_columns; column += 1) {
        columns_order[column] = UNWRITTEN;
    }
    n_spins[0] = UNWRITTEN;
    n_spins[1] = UNWRITTEN;
    n_spins[2] = UNWRITTEN;
    int result = somegraphs_slant_f32(values, n_rows, n_columns, slant, is_pre_squared, given_positions, workspace,
                                      rows_order, columns_order, n_spins);
    if (workspace[workspace_size] != UNWRITTEN_WORKSPACE || rows_order[n_rows] != UNWRITTEN ||
        columns_order[n_columns] != UNWRITTEN || n_spins[2] != UNWRITTEN) {
        fail(case_name, slant, n_rows, n_columns, "wrote past the outputs or the workspace");
    }
    if (!is_rows_slanted(slant) && n_rows > 0 && rows_order[0] != UNWRITTEN) {
        fail(case_name, slant, n_rows, n_columns, "wrote the unused order of the rows");
    }
    if (!is_columns_slanted(slant) && n_columns > 0 && columns_order[0] != UNWRITTEN) {
        fail(case_name, slant, n_rows, n_columns, "wrote the unused order of the columns");
    }
    if (result == -1 && ((is_rows_slanted(slant) && !is_permutation(rows_order, n_rows)) ||
                         (is_columns_slanted(slant) && !is_permutation(columns_order, n_columns)))) {
        fail(case_name, slant, n_rows, n_columns, "an order isn't a permutation");
    }
    return result;
}

// Check an order is the expected one.
static void expect_order(const char *case_name, enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns,
                         const char *axis, const unsigned *order, const unsigned *expected_order, unsigned n_items) {
    for (unsigned position = 0; position < n_items; position += 1) {
        if (order[position] != expected_order[position]) {
            char problem[64];
            snprintf(problem, sizeof(problem), "the %s at position %u is %u, not %u", axis, position, order[position],
                     expected_order[position]);
            fail(case_name, slant, n_rows, n_columns, problem);
            return;
        }
    }
}

// Slant the values, and check the orders (each if slanted) and the spins of both phases are the expected ones.
static void expect_slant(const char *case_name, enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns,
                         bool is_pre_squared, const unsigned *given_positions, const unsigned *expected_rows,
                         const unsigned *expected_columns, unsigned expected_spins_1, unsigned expected_spins_2) {
    if (run_slant(case_name, slant, n_rows, n_columns, is_pre_squared, given_positions) != -1) {
        fail(case_name, slant, n_rows, n_columns, "a negative value");
        return;
    }
    if (is_rows_slanted(slant)) {
        expect_order(case_name, slant, n_rows, n_columns, "row", rows_order, expected_rows, n_rows);
    }
    if (is_columns_slanted(slant)) {
        expect_order(case_name, slant, n_rows, n_columns, "column", columns_order, expected_columns, n_columns);
    }
    if (n_spins[0] != expected_spins_1 || n_spins[1] != expected_spins_2) {
        char problem[64];
        snprintf(problem, sizeof(problem), "spun %u + %u times, not %u + %u", n_spins[0], n_spins[1], expected_spins_1,
                 expected_spins_2);
        fail(case_name, slant, n_rows, n_columns, problem);
    }
}

// Set the values to a matrix of rows by columns.
static void set_values(const float *matrix, unsigned n_rows, unsigned n_columns) {
    memcpy(values, matrix, sizeof(float) * n_rows * n_columns);
}

// The matrix of the slant fixtures of SomeGraphs.jl (3 rows by 4 columns), whose slant SomeGraphs.jl captured. The
// fixed rules give the same orders. The first 3 columns are the square matrix of the same mode. Its first phase
// alternates between mirror orders, of mathematically equal errors, until 10 spins pass without an improvement.
static void test_fixtures(void) {
    const float matrix[12] = {0.0F, 1.0F, 2.0F, 3.0F, 7.0F, 6.0F, 5.0F, 4.0F, 8.0F, 9.0F, 10.0F, 11.0F};
    const float square[9] = {0.0F, 1.0F, 2.0F, 7.0F, 6.0F, 5.0F, 8.0F, 9.0F, 10.0F};
    const unsigned slanted_rows[3] = {1, 2, 0};
    const unsigned given_columns[4] = {0, 1, 2, 3};
    const unsigned same_order[3] = {1, 0, 2};
    set_values(matrix, 3, 4);
    expect_slant("fixture", SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, 3, 4, false, NULL, slanted_rows, given_columns, 2, 1);
    expect_slant("fixture", SOMEGRAPHS_ROWS_SLANT, 3, 4, false, NULL, slanted_rows, NULL, 1, 1);
    expect_slant("fixture", SOMEGRAPHS_COLUMNS_SLANT, 3, 4, false, NULL, NULL, given_columns, 1, 1);
    set_values(square, 3, 3);
    expect_slant("fixture", SOMEGRAPHS_SAME_SLANT, 3, 3, false, NULL, same_order, NULL, 13, 2);
}

// The error of a sorted axis is the sum of (k - key[order[k]])^2. Slanter.jl's formula, the sum of
// (order[k] - key[k])^2, differs when the order isn't its own inverse. Here, its best rows would be 3, 1, 5, 4, 0, 2.
static void test_error_formula(void) {
    const float matrix[30] = {
        -2, 2, -1, 3, -3, 2, -2, 1, -1, -1, 0, 1, -1, -2, -3, 3, 2, 0, 1, 2, 0, -1, 3, 0, -1, -3, 0, 2, 1, 2,
    };
    const unsigned expected_rows[6] = {1, 3, 5, 4, 0, 2};
    const unsigned expected_columns[5] = {0, 1, 2, 4, 3};
    set_values(matrix, 6, 5);
    expect_slant("error", SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, 6, 5, false, NULL, expected_rows, expected_columns, 3, 1);
}

// The best rows and columns are one pair, from the same spin. Slanter.jl tracks each axis's best separately, with its
// own spin counter, so its best rows here would be 1, 0, 2, 4, 5, 3.
static void test_joint_tracking(void) {
    const float matrix[24] = {-2, 3, -2, 3, 0, -3, 1, -3, -2, 0, -2, 2, -3, 1, 0, 2, 2, -3, -1, -3, -2, -3, 0, -1};
    const unsigned expected_rows[6] = {2, 1, 0, 4, 5, 3};
    const unsigned expected_columns[4] = {2, 3, 1, 0};
    set_values(matrix, 6, 4);
    expect_slant("joint", SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, 6, 4, false, NULL, expected_rows, expected_columns, 3, 1);
}

// The slant of both axes here comes out as rows 4, 3, 1, 0, 2 and columns 1, 0, 2. Its mirror is closer to the original
// order, so it is the result. An anti-diagonal matrix slants to its rows reversed, whose mirror (its columns reversed)
// is as close to the original order, so the slant is kept as it is.
static void test_mirror(void) {
    const float matrix[15] = {-3, -2, 3, 3, -3, 3, -3, -1, 3, 3, -1, 0, -2, -3, 0};
    const unsigned expected_rows[5] = {2, 0, 1, 3, 4};
    const unsigned expected_columns[3] = {2, 0, 1};
    set_values(matrix, 5, 3);
    expect_slant("mirror", SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, 5, 3, false, NULL, expected_rows, expected_columns, 3, 1);
    const float anti_diagonal[9] = {0, 0, 1, 0, 1, 0, 1, 0, 0};
    const unsigned reversed[3] = {2, 1, 0};
    const unsigned given[3] = {0, 1, 2};
    set_values(anti_diagonal, 3, 3);
    expect_slant("tied mirror", SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, 3, 3, false, NULL, reversed, given, 2, 1);
}

// A row or a column without weight has the key 0, so it goes first (in a one-sided slant, which is never reversed).
static void test_zero_mass(void) {
    const float matrix[12] = {1, 0, 0, 0, 0, 2, 0, 0, 0, 3, 0, 1};
    set_values(matrix, 4, 3);
    for (unsigned slant_index = 0; slant_index < 2; slant_index += 1) {
        enum somegraphs_slant slanted = SLANTS[slant_index];
        if (run_slant("zero mass", slanted, 4, 3, false, NULL) != -1) {
            fail("zero mass", slanted, 4, 3, "a negative value");
        }
        if ((is_rows_slanted(slanted) && rows_order[0] != 2) ||
            (is_columns_slanted(slanted) && columns_order[0] != 1)) {
            fail("zero mass", slanted, 4, 3, "the entry without weight isn't first");
        }
    }
}

// Equal keys keep the current order. Here, the rows (or the columns) 1 and 3 have their weight at the first position
// of the other axis, and 0 and 2 at the second, in both phases.
static void test_ties(void) {
    const float rows_matrix[8] = {0, 1, 1, 0, 0, 1, 1, 0};
    const float columns_matrix[8] = {0, 1, 0, 1, 1, 0, 1, 0};
    const unsigned expected_order[4] = {1, 3, 0, 2};
    set_values(rows_matrix, 4, 2);
    expect_slant("ties", SOMEGRAPHS_ROWS_SLANT, 4, 2, false, NULL, expected_order, NULL, 1, 1);
    set_values(columns_matrix, 2, 4);
    expect_slant("ties", SOMEGRAPHS_COLUMNS_SLANT, 2, 4, false, NULL, NULL, expected_order, 1, 1);
}

// Fill the values with integers from -3 to 3 (whose sums are exact), by the determinism inputs.
static void fill_integer_values(unsigned n_values) {
    determinism_inputs(values, n_values);
    for (unsigned index = 0; index < n_values; index += 1) {
        values[index] = (float)(int)(values[index] * 3.5F);
    }
}

// Show the other axis of a one-sided slant in the order 3k mod n (n must be coprime with 3): fill its positions, and
// the values reordered along it.
static void show_other_axis(enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns, float *reordered) {
    bool is_rows = slant == SOMEGRAPHS_ROWS_SLANT;
    unsigned n_others = is_rows ? n_columns : n_rows;
    for (unsigned position = 0; position < n_others; position += 1) {
        other_positions[(position * 3) % n_others] = position;
    }
    for (unsigned row = 0; row < n_rows; row += 1) {
        for (unsigned column = 0; column < n_columns; column += 1) {
            unsigned source_row = is_rows ? row : (row * 3) % n_rows;
            unsigned source_column = is_rows ? (column * 3) % n_columns : column;
            reordered[(row * n_columns) + column] = values[(source_row * n_columns) + source_column];
        }
    }
}

// A one-sided slant against the given positions of the other axis is the slant of the matrix whose other axis is
// reordered to them, against its original order.
static void test_other_positions(void) {
    static float reordered[MAX_VALUES];
    static unsigned positioned_order[MAX_ENTRIES];
    const unsigned n_rows = 16;
    const unsigned n_columns = 7;
    for (unsigned slant_index = 0; slant_index < 2; slant_index += 1) {
        enum somegraphs_slant slanted = SLANTS[slant_index];
        bool is_rows = slanted == SOMEGRAPHS_ROWS_SLANT;
        unsigned n_slanted = is_rows ? n_rows : n_columns;
        const unsigned *order = is_rows ? rows_order : columns_order;
        fill_integer_values(n_rows * n_columns);
        show_other_axis(slanted, n_rows, n_columns, reordered);
        if (run_slant("other positions", slanted, n_rows, n_columns, false, other_positions) != -1) {
            fail("other positions", slanted, n_rows, n_columns, "a negative value");
        }
        memcpy(positioned_order, order, sizeof(unsigned) * n_slanted);
        memcpy(values, reordered, sizeof(float) * n_rows * n_columns);
        if (run_slant("reordered", slanted, n_rows, n_columns, false, NULL) != -1) {
            fail("reordered", slanted, n_rows, n_columns, "a negative value");
        }
        expect_order("other positions", slanted, n_rows, n_columns, is_rows ? "row" : "column", order, positioned_order,
                     n_slanted);
    }
}

// Pre-squared values are the weights, so the squares of integers slant as the integers do. A negative pre-squared value
// is the result, and nothing is written to the orders.
static void test_pre_squared(void) {
    static unsigned squared_rows[MAX_ENTRIES];
    static unsigned squared_columns[MAX_ENTRIES];
    const unsigned n_entries = 16;
    for (unsigned slant_index = 0; slant_index < N_SLANTS; slant_index += 1) {
        enum somegraphs_slant slanted = SLANTS[slant_index];
        fill_integer_values(n_entries * n_entries);
        run_slant("squared", slanted, n_entries, n_entries, false, NULL);
        memcpy(squared_rows, rows_order, sizeof(squared_rows));
        memcpy(squared_columns, columns_order, sizeof(squared_columns));
        unsigned squared_spins[2] = {n_spins[0], n_spins[1]};
        for (unsigned index = 0; index < n_entries * n_entries; index += 1) {
            values[index] *= values[index];
        }
        expect_slant("pre-squared", slanted, n_entries, n_entries, true, NULL, squared_rows, squared_columns,
                     squared_spins[0], squared_spins[1]);
    }
    fill_integer_values(4 * 5);
    for (unsigned index = 0; index < 4 * 5; index += 1) {
        values[index] = values[index] < 0.0F ? -values[index] : values[index];
    }
    values[13] = -0.5F;
    values[17] = -2.0F;
    for (unsigned slant_index = 0; slant_index < 3; slant_index += 1) {
        enum somegraphs_slant slanted = SLANTS[slant_index];
        if (run_slant("negative", slanted, 4, 5, true, NULL) != 13) {
            fail("negative", slanted, 4, 5, "not the index of the first negative value");
        }
        if (rows_order[0] != UNWRITTEN || columns_order[0] != UNWRITTEN || n_spins[0] != UNWRITTEN) {
            fail("negative", slanted, 4, 5, "wrote an order despite a negative value");
        }
    }
    values[13] = -0.0F;
    if (run_slant("negative zero", SOMEGRAPHS_ROWS_SLANT, 4, 5, true, NULL) != 17) {
        fail("negative zero", SOMEGRAPHS_ROWS_SLANT, 4, 5, "-0 is negative");
    }
}

// Check a slant of a size of the determinism inputs. Without rows or columns, the orders are the original ones, without
// spins. A one-sided slant spins once per phase.
static void check_size(enum somegraphs_slant slant, unsigned n_rows, unsigned n_columns) {
    static unsigned original_order[MAX_ENTRIES];
    for (unsigned index = 0; index < MAX_ENTRIES; index += 1) {
        original_order[index] = index;
    }
    determinism_inputs(values, n_rows * n_columns);
    if (n_rows == 0 || n_columns == 0) {
        expect_slant("empty", slant, n_rows, n_columns, false, NULL, original_order, original_order, 0, 0);
        return;
    }
    if (run_slant("sizes", slant, n_rows, n_columns, false, NULL) != -1) {
        fail("sizes", slant, n_rows, n_columns, "a negative value");
    }
    if (is_one_sided(slant) && (n_spins[0] != 1 || n_spins[1] != 1)) {
        fail("sizes", slant, n_rows, n_columns, "a one-sided slant spun more than once per phase");
    }
}

// Each slant of each size gives permutations (checked by `run_slant`).
static void test_sizes(void) {
    for (unsigned slant_index = 0; slant_index < N_SLANTS; slant_index += 1) {
        for (unsigned rows_index = 0; rows_index < N_SIZES; rows_index += 1) {
            for (unsigned columns_index = 0; columns_index < N_SIZES; columns_index += 1) {
                if (SLANTS[slant_index] != SOMEGRAPHS_SAME_SLANT || rows_index == columns_index) {
                    check_size(SLANTS[slant_index], SIZES[rows_index], SIZES[columns_index]);
                }
            }
        }
    }
}

// Print the slant, as `print_determinism` does.
static void print_slant(const char *kind, enum somegraphs_slant slanted, unsigned n_rows, unsigned n_columns,
                        bool is_pre_squared, const unsigned *given_positions) {
    int result = run_slant("determinism", slanted, n_rows, n_columns, is_pre_squared, given_positions);
    printf("%s %s %u %u %d", SLANT_NAMES[slanted], kind, n_rows, n_columns, result);
    if (result == -1) {
        if (is_rows_slanted(slanted)) {
            for (unsigned row = 0; row < n_rows; row += 1) {
                printf(" %u", rows_order[row]);
            }
        }
        printf(" |");
        if (is_columns_slanted(slanted)) {
            for (unsigned column = 0; column < n_columns; column += 1) {
                printf(" %u", columns_order[column]);
            }
        }
        printf(" | %u %u", n_spins[0], n_spins[1]);
    }
    printf("\n");
}

// Print the slants of a size of the determinism inputs: of the values, of the values as pre-squared (which are
// negative), for a one-sided slant against the other axis in reverse, and of the absolute values as pre-squared.
static void print_size(enum somegraphs_slant slanted, unsigned n_rows, unsigned n_columns) {
    unsigned n_values = n_rows * n_columns;
    determinism_inputs(values, n_values);
    print_slant("Squared", slanted, n_rows, n_columns, false, NULL);
    print_slant("Negative", slanted, n_rows, n_columns, true, NULL);
    if (is_one_sided(slanted)) {
        unsigned n_others = slanted == SOMEGRAPHS_ROWS_SLANT ? n_columns : n_rows;
        for (unsigned other = 0; other < n_others; other += 1) {
            other_positions[other] = n_others - 1 - other;
        }
        print_slant("Reversed", slanted, n_rows, n_columns, false, other_positions);
    }
    for (unsigned index = 0; index < n_values; index += 1) {
        values[index] = values[index] < 0.0F ? -values[index] : values[index];
    }
    print_slant("PreSquared", slanted, n_rows, n_columns, true, NULL);
}

// Print the result, the orders and the spins of each slant for each size of the determinism inputs.
static void print_determinism(void) {
    for (unsigned slant_index = 0; slant_index < N_SLANTS; slant_index += 1) {
        for (unsigned rows_index = 0; rows_index < DETERMINISM_N_ENTRIES_SIZES; rows_index += 1) {
            for (unsigned columns_index = 0; columns_index < DETERMINISM_N_ENTRIES_SIZES; columns_index += 1) {
                if (SLANTS[slant_index] != SOMEGRAPHS_SAME_SLANT || rows_index == columns_index) {
                    print_size(SLANTS[slant_index], DETERMINISM_N_ENTRIES[rows_index],
                               DETERMINISM_N_ENTRIES[columns_index]);
                }
            }
        }
    }
}

int main(int argc, char **argv) {
    test_fixtures();
    test_error_formula();
    test_joint_tracking();
    test_mirror();
    test_zero_mass();
    test_ties();
    test_other_positions();
    test_pre_squared();
    test_sizes();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
