#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The most spins in a row without a strict improvement of the error, after which a phase stops.
#define MAX_SPINS_WITHOUT_IMPROVEMENT 10

// How the weights of the entries are read.
enum weights_kind {
    // The squares of the values, in Float64.
    SQUARED_VALUES,
    // The values themselves, in Float64.
    PRE_SQUARED_VALUES,
    // The Float64 weights of the state (the discounted weights of the second phase).
    FLOAT64_WEIGHTS,
};

// The state of a slant.
//
// The matrix is never permuted. Each axis keeps the 1-based position of each of its entries in its current order, as a
// Float64, so a sum of weights scaled by positions is a dot product of a row (or a column) with the positions. In the
// same mode, the rows and the columns share their positions and their order.
struct slanting {
    const float *values;          // The rows by columns matrix of the values, row-major.
    double *weights;              // The Float64 weights (if written), then the discounted ones, row-major.
    enum weights_kind kind;       // How the weights are read.
    unsigned n_rows;              // The number of rows.
    unsigned n_columns;           // The number of columns.
    double *row_positions;        // The 1-based position of each row in the current order of the rows.
    double *column_positions;     // The 1-based position of each column in the current order of the columns.
    double *row_masses;           // The sum of the weights of each row.
    double *column_masses;        // The sum of the weights of each column.
    double *row_keys;             // The key of each row in the sort of the rows.
    double *column_keys;          // The key of each column in the sort of the columns.
    unsigned *rows_order;         // The rows in their current order.
    unsigned *columns_order;      // The columns in their current order.
    unsigned *best_rows_order;    // The rows in the best order so far.
    unsigned *best_columns_order; // The columns in the best order so far.
    unsigned *sort_buffer;        // The buffer of the sorts.
};

// The sum of the 2 lanes of a Float64 vector.
static inline double lanes_sum(v128_t sums) {
    return wasm_f64x2_extract_lane(sums, 0) + wasm_f64x2_extract_lane(sums, 1);
}

// The 2 high lanes of a Float32 vector, promoted to a Float64 vector.
static inline v128_t promote_high(v128_t values) {
    return wasm_f64x2_promote_low_f32x4(wasm_i32x4_shuffle(values, values, 2, 3, 2, 3));
}

// The weights of 4 adjacent entries, from an offset into the matrix, as 2 Float64 vectors. A Float32 value's square is
// exact in Float64.
__attribute__((always_inline)) static inline void load_weights(const struct slanting *state, enum weights_kind kind,
                                                               size_t offset, v128_t *low_weights,
                                                               v128_t *high_weights) {
    if (kind == FLOAT64_WEIGHTS) {
        *low_weights = wasm_v128_load(state->weights + offset);
        *high_weights = wasm_v128_load(state->weights + offset + 2);
        return;
    }
    v128_t values = wasm_v128_load(state->values + offset);
    *low_weights = wasm_f64x2_promote_low_f32x4(values);
    *high_weights = promote_high(values);
    if (kind == SQUARED_VALUES) {
        *low_weights = wasm_f64x2_mul(*low_weights, *low_weights);
        *high_weights = wasm_f64x2_mul(*high_weights, *high_weights);
    }
}

// The weight of an entry, at an offset into the matrix.
__attribute__((always_inline)) static inline double entry_weight(const struct slanting *state, enum weights_kind kind,
                                                                 size_t offset) {
    if (kind == FLOAT64_WEIGHTS) {
        return state->weights[offset];
    }
    double value = (double)state->values[offset];
    return kind == SQUARED_VALUES ? value * value : value;
}

// Fill the dot product of the weights of each row with the column positions.
//
// The entries of a row are read 4 at a time into 2 Float64 sums (2 dependency chains). A leftover of less than 4
// entries is added after them.
__attribute__((always_inline)) static inline void fill_row_dots(const struct slanting *state, enum weights_kind kind,
                                                                const double *column_positions, double *dots) {
    unsigned n_columns = state->n_columns;
    for (unsigned row = 0; row < state->n_rows; row += 1) {
        size_t row_offset = (size_t)row * n_columns;
        v128_t low_sums = wasm_f64x2_splat(0.0);
        v128_t high_sums = wasm_f64x2_splat(0.0);
        unsigned column = 0;
        for (; column + 4 <= n_columns; column += 4) {
            v128_t low_weights;
            v128_t high_weights;
            load_weights(state, kind, row_offset + column, &low_weights, &high_weights);
            low_sums = wasm_f64x2_add(low_sums, wasm_f64x2_mul(low_weights, wasm_v128_load(column_positions + column)));
            high_sums =
                wasm_f64x2_add(high_sums, wasm_f64x2_mul(high_weights, wasm_v128_load(column_positions + column + 2)));
        }
        double dot = lanes_sum(wasm_f64x2_add(low_sums, high_sums));
        for (; column < n_columns; column += 1) {
            dot += entry_weight(state, kind, row_offset + column) * column_positions[column];
        }
        dots[row] = dot;
    }
}

// Fill the sum of the weights of each column, each scaled by the position of its row.
//
// Each row in turn is scaled and added to the sums, so both the matrix and the sums are read contiguously, 4 entries at
// a time. Each sum adds its rows in their index order.
__attribute__((always_inline)) static inline void fill_column_sums(const struct slanting *state, enum weights_kind kind,
                                                                   const double *row_positions, double *sums) {
    unsigned n_columns = state->n_columns;
    for (unsigned column = 0; column < n_columns; column += 1) {
        sums[column] = 0.0;
    }
    for (unsigned row = 0; row < state->n_rows; row += 1) {
        size_t row_offset = (size_t)row * n_columns;
        v128_t position = wasm_f64x2_splat(row_positions[row]);
        unsigned column = 0;
        for (; column + 4 <= n_columns; column += 4) {
            v128_t low_weights;
            v128_t high_weights;
            load_weights(state, kind, row_offset + column, &low_weights, &high_weights);
            wasm_v128_store(sums + column,
                            wasm_f64x2_add(wasm_v128_load(sums + column), wasm_f64x2_mul(low_weights, position)));
            wasm_v128_store(sums + column + 2,
                            wasm_f64x2_add(wasm_v128_load(sums + column + 2), wasm_f64x2_mul(high_weights, position)));
        }
        for (; column < n_columns; column += 1) {
            sums[column] += entry_weight(state, kind, row_offset + column) * row_positions[row];
        }
    }
}

// Fill the dot product of the weights of each row with the column positions.
static void row_dots(const struct slanting *state, const double *column_positions, double *dots) {
    count_work((uint64_t)state->n_rows * state->n_columns);
    switch (state->kind) {
    case SQUARED_VALUES:
        fill_row_dots(state, SQUARED_VALUES, column_positions, dots);
        return;
    case PRE_SQUARED_VALUES:
        fill_row_dots(state, PRE_SQUARED_VALUES, column_positions, dots);
        return;
    case FLOAT64_WEIGHTS:
        fill_row_dots(state, FLOAT64_WEIGHTS, column_positions, dots);
        return;
    }
}

// Fill the sum of the weights of each column, each scaled by the position of its row.
static void column_sums(const struct slanting *state, const double *row_positions, double *sums) {
    count_work((uint64_t)state->n_rows * state->n_columns);
    switch (state->kind) {
    case SQUARED_VALUES:
        fill_column_sums(state, SQUARED_VALUES, row_positions, sums);
        return;
    case PRE_SQUARED_VALUES:
        fill_column_sums(state, PRE_SQUARED_VALUES, row_positions, sums);
        return;
    case FLOAT64_WEIGHTS:
        fill_column_sums(state, FLOAT64_WEIGHTS, row_positions, sums);
        return;
    }
}

// Fill each of some values with 1.
static void fill_ones(double *values, unsigned n_values) {
    for (unsigned index = 0; index < n_values; index += 1) {
        values[index] = 1.0;
    }
}

// Fill the masses of the rows and of the columns (the sums of their weights), as each slanted axis needs.
static void fill_masses(struct slanting *state, bool is_rows_slanted, bool is_columns_slanted) {
    if (is_rows_slanted) {
        fill_ones(state->column_keys, state->n_columns);
        row_dots(state, state->column_keys, state->row_masses);
    }
    if (is_columns_slanted) {
        fill_ones(state->row_keys, state->n_rows);
        column_sums(state, state->row_keys, state->column_masses);
    }
}

// Turn sums scaled by positions into keys: each is its centre of mass (the sum over the mass) times a scale. An entry
// without mass has the key 0, so it goes first.
static void centres_of_mass(double *keys, const double *masses, unsigned n_keys, double scale) {
    for (unsigned index = 0; index < n_keys; index += 1) {
        keys[index] = masses[index] > 0.0 ? (keys[index] / masses[index]) * scale : 0.0;
    }
}

// Fill the keys of the rows: their centres of mass over the column positions, times a scale.
static void fill_row_keys(struct slanting *state, double scale) {
    row_dots(state, state->column_positions, state->row_keys);
    centres_of_mass(state->row_keys, state->row_masses, state->n_rows, scale);
}

// Fill the keys of the columns: their centres of mass over the row positions, times a scale.
static void fill_column_keys(struct slanting *state, double scale) {
    column_sums(state, state->row_positions, state->column_keys);
    centres_of_mass(state->column_keys, state->column_masses, state->n_columns, scale);
}

// Whether the keys of the items of an order never decrease along it.
static bool is_sorted_by_keys(const unsigned *order, unsigned n_items, const double *keys) {
    for (unsigned position = 1; position < n_items; position += 1) {
        if (keys[order[position]] < keys[order[position - 1]]) {
            return false;
        }
    }
    return true;
}

// Sort the items of an order stably by their keys, by a bottom-up merge sort, using a buffer of as many items.
static void sort_by_keys(unsigned *order, unsigned n_items, const double *keys, unsigned *buffer) {
    unsigned *sources = order;
    unsigned *targets = buffer;
    for (unsigned width = 1; width < n_items; width *= 2) {
        for (unsigned start = 0; start < n_items; start += 2 * width) {
            unsigned middle = start + width < n_items ? start + width : n_items;
            unsigned end = middle + width < n_items ? middle + width : n_items;
            unsigned left = start;
            unsigned right = middle;
            for (unsigned target = start; target < end; target += 1) {
                if (right < end && (left == middle || keys[sources[right]] < keys[sources[left]])) {
                    targets[target] = sources[right];
                    right += 1;
                } else {
                    targets[target] = sources[left];
                    left += 1;
                }
            }
        }
        unsigned *sorted = targets;
        targets = sources;
        sources = sorted;
    }
    if (sources != order) {
        for (unsigned position = 0; position < n_items; position += 1) {
            order[position] = sources[position];
        }
    }
}

// Sort an axis stably by its keys, and update its positions. Give the error of the sorted order: the sum over its
// positions of the squared difference between the 1-based position and the key of the item there. Return whether the
// order changed.
static bool sort_axis(unsigned *order, unsigned n_items, const double *keys, unsigned *buffer, double *positions,
                      double *error) {
    bool is_changed = false;
    if (!is_sorted_by_keys(order, n_items, keys)) {
        is_changed = true;
        sort_by_keys(order, n_items, keys, buffer);
        for (unsigned position = 0; position < n_items; position += 1) {
            positions[order[position]] = (double)(position + 1);
        }
    }
    double sum = 0.0;
    for (unsigned position = 0; position < n_items; position += 1) {
        double difference = (double)(position + 1) - keys[order[position]];
        sum += difference * difference;
    }
    *error = sum;
    return is_changed;
}

// Copy an order.
static void copy_order(unsigned *target, const unsigned *source, unsigned n_items) {
    for (unsigned position = 0; position < n_items; position += 1) {
        target[position] = source[position];
    }
}

// Run a phase which slants both the rows and the columns: each spin sorts the rows by their centres of mass over the
// column positions, then the columns over the new row positions. The best pair of orders is the one with the least sum
// of both axes' errors after a spin. Return the number of spins.
static unsigned slant_both(struct slanting *state) {
    unsigned n_rows = state->n_rows;
    unsigned n_columns = state->n_columns;
    double rows_scale = (double)n_rows / (double)n_columns;
    double columns_scale = (double)n_columns / (double)n_rows;
    double best_error = __builtin_inf();
    unsigned n_spins = 0;
    unsigned n_spins_without_improvement = 0;
    for (;;) {
        n_spins += 1;
        double rows_error = 0.0;
        double columns_error = 0.0;
        fill_row_keys(state, rows_scale);
        bool is_rows_changed = sort_axis(state->rows_order, n_rows, state->row_keys, state->sort_buffer,
                                         state->row_positions, &rows_error);
        fill_column_keys(state, columns_scale);
        bool is_columns_changed = sort_axis(state->columns_order, n_columns, state->column_keys, state->sort_buffer,
                                            state->column_positions, &columns_error);
        if (rows_error + columns_error < best_error) {
            best_error = rows_error + columns_error;
            n_spins_without_improvement = 0;
            copy_order(state->best_rows_order, state->rows_order, n_rows);
            copy_order(state->best_columns_order, state->columns_order, n_columns);
        } else {
            n_spins_without_improvement += 1;
        }
        if ((!is_rows_changed && !is_columns_changed) || n_spins_without_improvement >= MAX_SPINS_WITHOUT_IMPROVEMENT) {
            return n_spins;
        }
    }
}

// Run a phase which slants a square matrix into one order of both axes: each spin sorts the entries by the mean of
// their centres of mass as rows and as columns. Return the number of spins.
static unsigned slant_same(struct slanting *state) {
    unsigned n_entries = state->n_rows;
    double best_error = __builtin_inf();
    unsigned n_spins = 0;
    unsigned n_spins_without_improvement = 0;
    for (;;) {
        n_spins += 1;
        fill_row_keys(state, 1.0);
        fill_column_keys(state, 1.0);
        for (unsigned entry = 0; entry < n_entries; entry += 1) {
            state->row_keys[entry] = (state->row_keys[entry] + state->column_keys[entry]) / 2.0;
        }
        double error = 0.0;
        bool is_changed =
            sort_axis(state->rows_order, n_entries, state->row_keys, state->sort_buffer, state->row_positions, &error);
        if (error < best_error) {
            best_error = error;
            n_spins_without_improvement = 0;
            copy_order(state->best_rows_order, state->rows_order, n_entries);
        } else {
            n_spins_without_improvement += 1;
        }
        if (!is_changed || n_spins_without_improvement >= MAX_SPINS_WITHOUT_IMPROVEMENT) {
            return n_spins;
        }
    }
}

// Run a phase of a slant, and return its number of spins.
//
// A one-sided slant sorts its axis once. Its keys are against the fixed positions of the other axis, so a second sort
// would keep the order, with the same error.
static unsigned slant_phase(struct slanting *state, enum somegraphs_slant slant) {
    unsigned n_rows = state->n_rows;
    unsigned n_columns = state->n_columns;
    double error = 0.0;
    switch (slant) {
    case SOMEGRAPHS_ROWS_SLANT:
        fill_masses(state, true, false);
        fill_row_keys(state, (double)n_rows / (double)n_columns);
        sort_axis(state->rows_order, n_rows, state->row_keys, state->sort_buffer, state->row_positions, &error);
        copy_order(state->best_rows_order, state->rows_order, n_rows);
        return 1;
    case SOMEGRAPHS_COLUMNS_SLANT:
        fill_masses(state, false, true);
        fill_column_keys(state, (double)n_columns / (double)n_rows);
        sort_axis(state->columns_order, n_columns, state->column_keys, state->sort_buffer, state->column_positions,
                  &error);
        copy_order(state->best_columns_order, state->columns_order, n_columns);
        return 1;
    case SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT:
        fill_masses(state, true, true);
        return slant_both(state);
    case SOMEGRAPHS_SAME_SLANT:
        fill_masses(state, true, true);
        return slant_same(state);
    }
    __builtin_trap(); // UNTESTED
}

// Make the best order of an axis its current order, with its positions.
static void restore_best_order(unsigned *order, const unsigned *best_order, unsigned n_items, double *positions) {
    for (unsigned position = 0; position < n_items; position += 1) {
        order[position] = best_order[position];
        positions[best_order[position]] = (double)(position + 1);
    }
}

// Write the weights in Float64, and read them from there. A slant of both axes reads them in every spin, and this is
// faster than squaring the Float32 values each time. A one-sided slant reads them once, so it doesn't write them.
static void materialize_weights(struct slanting *state) {
    size_t n_values = (size_t)state->n_rows * state->n_columns;
    count_work(n_values);
    if (state->kind == SQUARED_VALUES) {
        for (size_t index = 0; index < n_values; index += 1) {
            state->weights[index] = entry_weight(state, SQUARED_VALUES, index);
        }
    } else {
        for (size_t index = 0; index < n_values; index += 1) {
            state->weights[index] = entry_weight(state, PRE_SQUARED_VALUES, index);
        }
    }
    state->kind = FLOAT64_WEIGHTS;
}

// Fill the discounted weights: each weight divided by (1 + |i - j R/C|) (1 + |j - i C/R|), where i and j are the
// 1-based positions of its row and its column, and R and C are the numbers of rows and columns. This discounts the
// entries far from the diagonal.
static void discount_weights(struct slanting *state) {
    unsigned n_columns = state->n_columns;
    double rows_per_column = (double)state->n_rows / (double)n_columns;
    double columns_per_row = (double)n_columns / (double)state->n_rows;
    count_work((uint64_t)state->n_rows * n_columns);
    for (unsigned row = 0; row < state->n_rows; row += 1) {
        size_t row_offset = (size_t)row * n_columns;
        double row_position = state->row_positions[row];
        double ideal_column_position = row_position * columns_per_row;
        for (unsigned column = 0; column < n_columns; column += 1) {
            double column_position = state->column_positions[column];
            double row_distance = row_position - (column_position * rows_per_column);
            double column_distance = column_position - ideal_column_position;
            state->weights[row_offset + column] =
                entry_weight(state, state->kind, row_offset + column) /
                ((1.0 + __builtin_fabs(row_distance)) * (1.0 + __builtin_fabs(column_distance)));
        }
    }
}

// How close an order (or its reverse) is to the original order: the sum of each 1-based position times the 1-based
// index at it. The original order has the largest sum.
static uint64_t closeness(const unsigned *order, unsigned n_items, bool is_reversed) {
    uint64_t sum = 0;
    for (unsigned position = 0; position < n_items; position += 1) {
        unsigned index = is_reversed ? order[n_items - 1 - position] : order[position];
        sum += (uint64_t)(position + 1) * (uint64_t)(index + 1);
    }
    return sum;
}

// Reverse an order in place.
static void reverse_order(unsigned *order, unsigned n_items) {
    for (unsigned low = 0, high = n_items; low + 1 < high; low += 1, high -= 1) {
        unsigned swapped = order[low];
        order[low] = order[high - 1];
        order[high - 1] = swapped;
    }
}

// Reverse both orders if their mirror is closer to the original order. The order of the columns is NULL in the same
// mode, whose only order is that of the rows.
static void prefer_closer_mirror(unsigned *rows_order, unsigned n_rows, unsigned *columns_order, unsigned n_columns) {
    uint64_t result_closeness = closeness(rows_order, n_rows, false);
    uint64_t mirror_closeness = closeness(rows_order, n_rows, true);
    if (columns_order != NULL) {
        result_closeness += closeness(columns_order, n_columns, false);
        mirror_closeness += closeness(columns_order, n_columns, true);
    }
    if (mirror_closeness > result_closeness) {
        reverse_order(rows_order, n_rows);
        if (columns_order != NULL) {
            reverse_order(columns_order, n_columns);
        }
    }
}

// Whether a slant orders only one axis.
static bool is_one_sided_slant(enum somegraphs_slant slant) {
    switch (slant) {
    case SOMEGRAPHS_ROWS_SLANT:
    case SOMEGRAPHS_COLUMNS_SLANT:
        return true;
    case SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT:
    case SOMEGRAPHS_SAME_SLANT:
        return false;
    }
    __builtin_trap(); // UNTESTED
}

// Whether a slant has an order of the columns of its own (unlike the same mode, whose order is that of the rows).
static bool is_columns_slant(enum somegraphs_slant slant) {
    switch (slant) {
    case SOMEGRAPHS_COLUMNS_SLANT:
    case SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT:
        return true;
    case SOMEGRAPHS_ROWS_SLANT:
    case SOMEGRAPHS_SAME_SLANT:
        return false;
    }
    __builtin_trap(); // UNTESTED
}

// The index of the first negative value, or -1 if there is none.
static int first_negative_index(const float *values, size_t n_values) {
    for (size_t index = 0; index < n_values; index += 1) {
        if (values[index] < 0.0F) {
            return (int)index;
        }
    }
    return -1;
}

// Start the current orders as the original ones, with their positions. The positions of the other axis of a one-sided
// slant are the given ones, if any.
static void start_orders(struct slanting *state, enum somegraphs_slant slant, const unsigned *other_positions) {
    for (unsigned row = 0; row < state->n_rows; row += 1) {
        state->rows_order[row] = row;
        state->row_positions[row] = (double)(row + 1);
    }
    if (slant != SOMEGRAPHS_SAME_SLANT) {
        for (unsigned column = 0; column < state->n_columns; column += 1) {
            state->columns_order[column] = column;
            state->column_positions[column] = (double)(column + 1);
        }
    }
    if (other_positions != NULL) {
        bool is_rows_slanted = slant == SOMEGRAPHS_ROWS_SLANT;
        unsigned n_others = is_rows_slanted ? state->n_columns : state->n_rows;
        double *others_positions = is_rows_slanted ? state->column_positions : state->row_positions;
        for (unsigned other = 0; other < n_others; other += 1) {
            others_positions[other] = (double)other_positions[other] + 1.0;
        }
    }
}

// The slant is the loop of Slanter.jl's `slanted_orders`, with its error formula fixed and the best pair of orders
// tracked together. The mirror of a two-axis slant is equally good, so the one closer to the original order is kept.
SOMEGRAPHS_EXPORT(somegraphs_slant_f32)
int somegraphs_slant_f32(const float *values, unsigned n_rows, unsigned n_columns, enum somegraphs_slant slant,
                         bool is_pre_squared, const unsigned *other_positions, double *workspace, unsigned *rows_order,
                         unsigned *columns_order, unsigned *n_spins) {
    bool is_one_sided = is_one_sided_slant(slant);
    if ((slant == SOMEGRAPHS_SAME_SLANT && n_rows != n_columns) || (!is_one_sided && other_positions != NULL)) {
        __builtin_trap(); // UNTESTED
    }
    size_t n_values = (size_t)n_rows * n_columns;
    if (is_pre_squared) {
        int negative_index = first_negative_index(values, n_values);
        if (negative_index >= 0) {
            return negative_index;
        }
    }

    bool is_rows_slanted = slant != SOMEGRAPHS_COLUMNS_SLANT;
    bool is_columns_slanted = is_columns_slant(slant);
    double *doubles = workspace + n_values;
    unsigned *words = (unsigned *)(void *)(doubles + ((size_t)3 * (n_rows + n_columns)));
    struct slanting state = {
        .values = values,
        .weights = workspace,
        .kind = is_pre_squared ? PRE_SQUARED_VALUES : SQUARED_VALUES,
        .n_rows = n_rows,
        .n_columns = n_columns,
        .row_positions = doubles,
        .column_positions = slant == SOMEGRAPHS_SAME_SLANT ? doubles : doubles + n_rows,
        .row_masses = doubles + n_rows + n_columns,
        .column_masses = doubles + ((size_t)2 * n_rows) + n_columns,
        .row_keys = doubles + ((size_t)2 * (n_rows + n_columns)),
        .column_keys = doubles + ((size_t)3 * n_rows) + ((size_t)2 * n_columns),
        .rows_order = words,
        .columns_order = words + n_rows,
        .best_rows_order = rows_order,
        .best_columns_order = columns_order,
        .sort_buffer = words + n_rows + n_columns,
    };
    start_orders(&state, slant, other_positions);
    if (n_rows == 0 || n_columns == 0) {
        copy_order(state.best_rows_order, state.rows_order, is_rows_slanted ? n_rows : 0);
        copy_order(state.best_columns_order, state.columns_order, is_columns_slanted ? n_columns : 0);
        n_spins[0] = 0;
        n_spins[1] = 0;
        return -1;
    }

    if (!is_one_sided) {
        materialize_weights(&state);
    }
    n_spins[0] = slant_phase(&state, slant);
    if (is_rows_slanted) {
        restore_best_order(state.rows_order, state.best_rows_order, n_rows, state.row_positions);
    }
    if (is_columns_slanted) {
        restore_best_order(state.columns_order, state.best_columns_order, n_columns, state.column_positions);
    }
    discount_weights(&state);
    state.kind = FLOAT64_WEIGHTS;
    n_spins[1] = slant_phase(&state, slant);

    if (!is_one_sided) {
        prefer_closer_mirror(rows_order, n_rows, is_columns_slanted ? columns_order : NULL, n_columns);
    }
    return -1;
}
