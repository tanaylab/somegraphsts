#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

#ifdef __wasm__
// A host fills the struct of a side as 32-bit values (see `struct somegraphs_heatmap_side`).
_Static_assert(sizeof(struct somegraphs_heatmap_side) == 23 * sizeof(uint32_t), "a side isn't 23 32-bit values");
#endif

// The sides of a heatmap, as the indices of their states.
#define ROWS 0U
#define COLUMNS 1U

// The kept index of an entry which doesn't take part in the placement.
#define LEFT_OUT 0xFFFFFFFFU

// The sizes of the workspaces of the functions which the placement calls, per entry (see somegraphs.h).
#define CLUSTER_WORDS_PER_ENTRY 10U
#define TREE_ORDER_WORDS_PER_ENTRY 2U
#define GRUVAEUS_WAINER_DOUBLES_PER_ENTRY 5U
#define BANDED_ANTI_ROBINSON_DOUBLES_PER_ENTRY 6U
#define POSITIONS_DOUBLES_PER_ENTRY 4U
#define SLANT_DOUBLES_PER_AXIS_ENTRY 4U

void *take(struct arena *arena, uint64_t n_items, uint64_t item_size) {
    void *pointer = arena->base == NULL ? NULL : arena->base + arena->n_bytes;
    arena->n_bytes += ((n_items * item_size) + 7U) & ~(uint64_t)7U;
    return pointer;
}

// The state of a side while it is placed. The entries which take part are its kept entries, numbered by their kept
// indices. Everything is computed for the kept entries, and the final order and tree are then extended to all. A given
// tree, and its target, have all the entries (see `n_tree_leaves`).
struct side_state {
    const struct somegraphs_heatmap_side *side; // The side's inputs and outputs.
    unsigned n_entries;                         // The number of all the entries.
    bool is_cut;                                // Whether the hidden entries are left out.
    const bool *mask;                           // The mask which cuts the side (the other side's, for a copy).
    unsigned n_kept;                            // The number of kept entries.
    unsigned *kept_entries;                     // The entry of each kept index (if cut).
    unsigned *kept_indices;                     // The kept index of each entry, or LEFT_OUT (if cut).
    const float *features;                      // The kept entries by their features, for their distances.
    unsigned n_features;                        // The number of features.
    const float *slanted;                       // The row-major matrix of a one-sided slant of the side.
    int *kept_groups;                           // The codes of the groups of the kept entries (if cut).
    int *kept_subgroups;                        // The codes of the subgroups of the kept entries (if cut).
    const int *groups;                          // The codes of the groups of the kept entries.
    const int *subgroups;                       // The codes of the subgroups of the kept entries.
    unsigned *target;                           // The target order of the kept indices.
    bool has_target;                            // Whether the target is known (or isn't needed).
};

// The state of a heatmap while it is placed.
struct heatmap {
    const float *entries;     // The rows by columns matrix of the entries.
    unsigned n_rows;          // The number of rows.
    unsigned n_columns;       // The number of columns.
    const float *kept_matrix; // The kept rows by the kept columns of the entries.
    struct side_state sides[2];
    unsigned max_entries;    // The most entries of a side.
    unsigned *positions;     // Room for the most entries of a side: positions, or codes of an order.
    unsigned *kept_order;    // Room for the most entries of a side: the kept indices of an order.
    unsigned *n_spins;       // The numbers of spins of a slant.
    void *scratch;           // The workspace of the functions which the placement calls.
    unsigned *failure_where; // The side and the index of a failure.
};

// Whether a side slants its data.
static bool is_slanted(const struct somegraphs_heatmap_side *side) {
    switch (side->order_source) {
    case SOMEGRAPHS_SLANTED_ORDER:
    case SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER:
        return true;
    default:
        return false;
    }
}

// Whether a side copies the other side's order or tree.
static bool is_copy(const struct somegraphs_heatmap_side *side) {
    if (side->order_source == SOMEGRAPHS_SAME_ORDER) {
        return true;
    }
    return side->tree_source == SOMEGRAPHS_SAME_TREE;
}

// Whether a side's order source is the order of its tree (as is, or a tree-reorder).
static bool is_tree_order(const struct somegraphs_heatmap_side *side) {
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_TREE_ORDER:
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
    case SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER:
        return true;
    default:
        return false;
    }
}

// Whether a side reorders the branches of its tree by the distances of its leaves: a Gruvaeus-Wainer order, which a
// banded anti-Robinson order starts from.
static bool is_distance_tree_reorder(const struct somegraphs_heatmap_side *side) {
    switch (side->order_source) {
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
        return true;
    default:
        return false;
    }
}

// Whether both sides slant the entries in one call.
static bool is_joint_slant(const struct somegraphs_heatmap_side *rows, const struct somegraphs_heatmap_side *columns) {
    if (!is_slanted(rows) || rows->order_source != columns->order_source || rows->arrange_by != NULL) {
        return false;
    }
    return columns->arrange_by == NULL;
}

// Whether a side slants the entries in the same mode, since the other side copies its order.
static bool is_same_slant(const struct somegraphs_heatmap_side *side, const struct somegraphs_heatmap_side *other) {
    if (!is_slanted(side)) {
        return false;
    }
    return other->order_source == SOMEGRAPHS_SAME_ORDER;
}

// Whether a side slants its data alone (one-sided).
static bool is_one_sided_slant(const struct somegraphs_heatmap_side *side,
                               const struct somegraphs_heatmap_side *other) {
    if (!is_slanted(side) || is_same_slant(side, other) || is_joint_slant(side, other)) {
        return false;
    }
    return true;
}

// Whether a side slants the entries alone, so it follows the other side's final order (see `slant_side`).
static bool is_entries_slant_following(const struct somegraphs_heatmap_side *side,
                                       const struct somegraphs_heatmap_side *other) {
    if (!is_one_sided_slant(side, other)) {
        return false;
    }
    return side->arrange_by == NULL;
}

// Whether a side depends on the other side: it copies the other side's order or tree, or slants the entries following
// the other side's final order, or jointly with the other side. Otherwise it is independent: it is placed from its own
// inputs, and from which entries of the other side are kept.
static bool is_dependent(const struct somegraphs_heatmap_side *side, const struct somegraphs_heatmap_side *other) {
    if (is_copy(side) || is_entries_slant_following(side, other)) {
        return true;
    }
    return is_joint_slant(side, other);
}

// Whether a side computes the distances of its entries: to build its tree, or to reorder its branches by them.
static bool is_distanced(const struct somegraphs_heatmap_side *side) {
    switch (side->tree_source) {
    case SOMEGRAPHS_CLUSTERED_TREE:
    case SOMEGRAPHS_ORDER_TREE:
        return true;
    case SOMEGRAPHS_GIVEN_TREE:
    case SOMEGRAPHS_SAME_TREE:
        return is_distance_tree_reorder(side);
    default:
        return false;
    }
}

// Whether the order of a side without a tree is computed, rather than given (or the entries' own).
static bool is_order_computed(const struct somegraphs_heatmap_side *side) {
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_ORDER:
    case SOMEGRAPHS_ENTRY_ORDER:
        return false;
    default:
        return true;
    }
}

// Whether the codes of a side are known: its sources, its linkage, its metric, and its levels (subgroups need groups).
static bool are_known_codes(const struct somegraphs_heatmap_side *side) {
    if ((unsigned)side->tree_source > SOMEGRAPHS_SAME_TREE || (unsigned)side->order_source > SOMEGRAPHS_SAME_ORDER ||
        (unsigned)side->linkage > SOMEGRAPHS_WARD_PRESQUARED_LINKAGE ||
        (unsigned)side->metric > SOMEGRAPHS_MANHATTAN_METRIC ||
        (unsigned)side->groups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (unsigned)side->subgroups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (side->groups_level == SOMEGRAPHS_NO_LEVEL && side->subgroups_level != SOMEGRAPHS_NO_LEVEL)) {
        return false; // UNTESTED
    }
    return true;
}

// Whether a side has the buffers its sources need: its outputs, its given tree, and its given order.
static bool has_buffers(const struct somegraphs_heatmap_side *side) {
    if (side->order == NULL ||
        (side->tree_source != SOMEGRAPHS_NO_TREE &&
         (side->lefts == NULL || side->rights == NULL || side->heights == NULL || side->sizes == NULL)) ||
        (side->tree_source == SOMEGRAPHS_GIVEN_TREE &&
         (side->given_lefts == NULL || side->given_rights == NULL || side->given_heights == NULL ||
          side->given_sizes == NULL || side->given_tree_order == NULL)) ||
        (side->order_source == SOMEGRAPHS_GIVEN_ORDER && side->given_order == NULL)) {
        return false; // UNTESTED
    }
    return true;
}

// Whether the sources of a side fit each other, the other side's, and the sizes (see the schema's
// `HeatmapSideConfiguration`). Both sides slanting the entries slant them in one call, so with the same weights.
static bool are_fitting_sources(const struct somegraphs_heatmap_side *side, const struct somegraphs_heatmap_side *other,
                                unsigned n_entries, unsigned n_other_entries) {
    enum somegraphs_tree_source tree_source = side->tree_source;
    if ((is_copy(side) && (is_copy(other) || n_entries != n_other_entries)) ||
        (is_tree_order(side) && (tree_source == SOMEGRAPHS_NO_TREE || tree_source == SOMEGRAPHS_ORDER_TREE)) ||
        (side->order_source == SOMEGRAPHS_GIVEN_TREE_ORDER && tree_source == SOMEGRAPHS_CLUSTERED_TREE) ||
        (tree_source == SOMEGRAPHS_SAME_TREE && other->tree_source == SOMEGRAPHS_NO_TREE) ||
        (is_same_slant(side, other) && side->arrange_by != NULL) ||
        (is_slanted(side) && is_slanted(other) && side->order_source != other->order_source &&
         side->arrange_by == NULL && other->arrange_by == NULL)) {
        return false; // UNTESTED
    }
    return true;
}

// Whether the inputs of a side are valid, given the other side's.
static bool are_valid_sources(const struct somegraphs_heatmap_side *side, const struct somegraphs_heatmap_side *other,
                              unsigned n_entries, unsigned n_other_entries) {
    if (!are_known_codes(side) || !has_buffers(side)) {
        return false; // UNTESTED
    }
    return are_fitting_sources(side, other, n_entries, n_other_entries);
}

// Whether a side's mask cuts it: its hidden entries don't take part, and it has no given tree, which is never cut.
static bool is_cut_by_mask(const struct somegraphs_heatmap_side *side) {
    if (side->is_hidden_included || side->mask == NULL) {
        return false;
    }
    return side->tree_source != SOMEGRAPHS_GIVEN_TREE;
}

// Set which entries of each side take part. A side whose hidden entries don't, and which has no given tree, is cut by
// its mask. A side which copies the other side is cut as the other side is, even if it has a given tree (see
// `n_tree_leaves`).
static void set_cuts(struct heatmap *heatmap, const struct somegraphs_heatmap_side *rows,
                     const struct somegraphs_heatmap_side *columns) {
    const struct somegraphs_heatmap_side *sides[2] = {rows, columns};
    heatmap->sides[ROWS].n_entries = heatmap->n_rows;
    heatmap->sides[COLUMNS].n_entries = heatmap->n_columns;
    for (unsigned index = 0; index < 2; index += 1) {
        struct side_state *state = &heatmap->sides[index];
        const struct somegraphs_heatmap_side *owner = is_copy(sides[index]) ? sides[1 - index] : sides[index];
        state->side = sides[index];
        state->is_cut = is_cut_by_mask(owner);
        state->mask = state->is_cut ? owner->mask : NULL;
        state->n_kept = state->n_entries;
        if (state->is_cut) {
            state->n_kept = 0;
            for (unsigned entry = 0; entry < state->n_entries; entry += 1) {
                state->n_kept += state->mask[entry] ? 1 : 0;
            }
        }
    }
    heatmap->max_entries = heatmap->n_rows > heatmap->n_columns ? heatmap->n_rows : heatmap->n_columns;
}

// The number of leaves of the tree of a side, which is also the length of its target. A given tree is never cut, so
// its leaves are all the entries, even on a side which is cut because it copies the other side. Otherwise they are the
// kept entries.
static unsigned n_tree_leaves(const struct side_state *state) {
    if (state->side->tree_source == SOMEGRAPHS_GIVEN_TREE) {
        return state->n_entries;
    }
    return state->n_kept;
}

// The bytes of the workspace of the functions which the placement of a side calls.
static uint64_t side_scratch_bytes(const struct heatmap *heatmap, unsigned index) {
    const struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    const struct somegraphs_heatmap_side *other = heatmap->sides[1 - index].side;
    uint64_t n_kept = state->n_kept;
    uint64_t n_features = state->n_features;
    uint64_t bytes = 0;
    if (side->tree_source == SOMEGRAPHS_CLUSTERED_TREE || side->tree_source == SOMEGRAPHS_ORDER_TREE) {
        uint64_t distances_workspace_bytes = n_kept * (n_features + 1) * sizeof(double);
        uint64_t cluster_workspace_bytes = CLUSTER_WORDS_PER_ENTRY * n_kept * sizeof(uint32_t);
        uint64_t workspace_bytes =
            distances_workspace_bytes > cluster_workspace_bytes ? distances_workspace_bytes : cluster_workspace_bytes;
        bytes = ((workspace_bytes + 7U) & ~(uint64_t)7U) + (n_kept * n_kept * sizeof(float));
    }
    if (side->tree_source != SOMEGRAPHS_NO_TREE) {
        uint64_t n_leaves = n_tree_leaves(state);
        uint64_t positions_bytes = POSITIONS_DOUBLES_PER_ENTRY * n_leaves * sizeof(uint64_t);
        uint64_t tree_order_bytes = TREE_ORDER_WORDS_PER_ENTRY * n_leaves * sizeof(uint32_t);
        bytes = bytes > positions_bytes ? bytes : positions_bytes;
        bytes = bytes > tree_order_bytes ? bytes : tree_order_bytes;
    }
    if (is_distanced(side) && is_distance_tree_reorder(side)) {
        uint64_t n_reorder_doubles = n_kept * (n_features + GRUVAEUS_WAINER_DOUBLES_PER_ENTRY);
        if (side->order_source == SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER) {
            n_reorder_doubles =
                (n_kept * (n_features + BANDED_ANTI_ROBINSON_DOUBLES_PER_ENTRY)) + (n_kept * (n_kept + 1) / 2);
        }
        uint64_t reorder_bytes = n_reorder_doubles * sizeof(double);
        bytes = bytes > reorder_bytes ? bytes : reorder_bytes;
    }
    if (is_slanted(side)) {
        uint64_t n_slanted_rows = heatmap->sides[ROWS].n_kept;
        uint64_t n_slanted_columns = heatmap->sides[COLUMNS].n_kept;
        if (is_one_sided_slant(side, other) && side->arrange_by != NULL) {
            if (index == ROWS) {
                n_slanted_columns = side->n_arrange_by_features;
            } else {
                n_slanted_rows = side->n_arrange_by_features;
            }
        }
        uint64_t slant_bytes = ((n_slanted_rows * n_slanted_columns) +
                                (SLANT_DOUBLES_PER_AXIS_ENTRY * (n_slanted_rows + n_slanted_columns))) *
                               sizeof(double);
        bytes = bytes > slant_bytes ? bytes : slant_bytes;
    }
    return bytes;
}

// Whether a side uses the entries for its distances or its slant.
static bool is_entries_user(const struct somegraphs_heatmap_side *side) {
    if (side->arrange_by != NULL) {
        return false;
    }
    if (is_distanced(side)) {
        return true;
    }
    return is_slanted(side);
}

// Whether the entries of a heatmap are copied without the entries which are left out: some are, and a side uses the
// entries.
static bool is_kept_matrix_copied(const struct heatmap *heatmap) {
    const struct side_state *rows = &heatmap->sides[ROWS];
    const struct side_state *columns = &heatmap->sides[COLUMNS];
    if (!rows->is_cut && !columns->is_cut) {
        return false;
    }
    if (is_entries_user(rows->side)) {
        return true;
    }
    return is_entries_user(columns->side);
}

// Whether a cut side clusters its kept entries with a level of groups, whose codes it then copies.
static bool is_level_copied(const struct side_state *state, enum somegraphs_level level) {
    if (!state->is_cut || level == SOMEGRAPHS_NO_LEVEL) {
        return false;
    }
    return state->side->tree_source == SOMEGRAPHS_CLUSTERED_TREE;
}

// Lay out what the placement keeps of each side (see `struct arena`).
static void lay_out_kept(struct heatmap *heatmap, struct arena *arena) {
    for (unsigned index = 0; index < 2; index += 1) {
        struct side_state *state = &heatmap->sides[index];
        state->kept_entries = state->is_cut ? take(arena, state->n_entries, sizeof(uint32_t)) : NULL;
        state->kept_indices = state->is_cut ? take(arena, state->n_entries, sizeof(uint32_t)) : NULL;
        state->target = take(arena, n_tree_leaves(state), sizeof(uint32_t));
        state->kept_groups =
            is_level_copied(state, state->side->groups_level) ? take(arena, state->n_kept, sizeof(int)) : NULL;
        state->kept_subgroups =
            is_level_copied(state, state->side->subgroups_level) ? take(arena, state->n_kept, sizeof(int)) : NULL;
        state->groups = state->kept_groups == NULL ? state->side->groups : state->kept_groups;
        state->subgroups = state->kept_subgroups == NULL ? state->side->subgroups : state->kept_subgroups;
    }
    heatmap->positions = take(arena, heatmap->max_entries, sizeof(uint32_t));
    heatmap->kept_order = take(arena, heatmap->max_entries, sizeof(uint32_t));
    heatmap->n_spins = take(arena, 2, sizeof(uint32_t));
}

// Lay out the workspace of a heatmap whose cuts are set (see `struct arena`), and set the numbers of features. With a
// base, also point the state into the workspace.
static void lay_out(struct heatmap *heatmap, struct arena *arena) {
    struct side_state *rows = &heatmap->sides[ROWS];
    struct side_state *columns = &heatmap->sides[COLUMNS];
    lay_out_kept(heatmap, arena);
    heatmap->kept_matrix = heatmap->entries;
    if (is_kept_matrix_copied(heatmap)) {
        heatmap->kept_matrix = take(arena, (uint64_t)rows->n_kept * columns->n_kept, sizeof(float));
    }

    const float *rows_data = heatmap->kept_matrix;
    if (rows->side->arrange_by != NULL) {
        rows_data = rows->side->arrange_by;
        if (rows->is_cut && (is_distanced(rows->side) || is_slanted(rows->side))) {
            rows_data = take(arena, (uint64_t)rows->n_kept * rows->side->n_arrange_by_features, sizeof(float));
        }
    }
    rows->features = rows_data;
    rows->slanted = rows_data;
    rows->n_features = rows->side->arrange_by == NULL ? columns->n_kept : rows->side->n_arrange_by_features;

    columns->n_features = columns->side->arrange_by == NULL ? rows->n_kept : columns->side->n_arrange_by_features;
    columns->features = is_distanced(columns->side)
                            ? take(arena, (uint64_t)columns->n_kept * columns->n_features, sizeof(float))
                            : NULL;
    columns->slanted = heatmap->kept_matrix;
    if (columns->side->arrange_by != NULL) {
        columns->slanted = columns->side->arrange_by;
        if (columns->is_cut && is_slanted(columns->side)) {
            columns->slanted =
                take(arena, (uint64_t)columns->n_kept * columns->side->n_arrange_by_features, sizeof(float));
        }
    }

    uint64_t scratch_bytes = side_scratch_bytes(heatmap, ROWS);
    uint64_t columns_scratch_bytes = side_scratch_bytes(heatmap, COLUMNS);
    heatmap->scratch = take(arena, scratch_bytes > columns_scratch_bytes ? scratch_bytes : columns_scratch_bytes, 1);
}

SOMEGRAPHS_EXPORT(somegraphs_heatmap_workspace_size)
uint64_t somegraphs_heatmap_workspace_size(unsigned n_rows, unsigned n_columns,
                                           const struct somegraphs_heatmap_side *rows,
                                           const struct somegraphs_heatmap_side *columns, unsigned *n_placed_entries) {
    struct heatmap heatmap = {.entries = NULL, .n_rows = n_rows, .n_columns = n_columns};
    set_cuts(&heatmap, rows, columns);
    struct arena arena = {NULL, 0};
    lay_out(&heatmap, &arena);
    n_placed_entries[ROWS] = heatmap.sides[ROWS].n_kept;
    n_placed_entries[COLUMNS] = heatmap.sides[COLUMNS].n_kept;
    return arena.n_bytes;
}

// Copy the kept rows and the kept columns of a row-major matrix (all of them for `NULL`), transposed if asked.
static void copy_kept(const float *values, unsigned n_columns, const unsigned *kept_rows, unsigned n_kept_rows,
                      const unsigned *kept_columns, unsigned n_kept_columns, bool is_transposed, float *copy) {
    for (unsigned kept_row = 0; kept_row < n_kept_rows; kept_row += 1) {
        const float *row_values = values + ((size_t)(kept_rows == NULL ? kept_row : kept_rows[kept_row]) * n_columns);
        for (unsigned kept_column = 0; kept_column < n_kept_columns; kept_column += 1) {
            size_t index = is_transposed ? ((size_t)kept_column * n_kept_rows) + kept_row
                                         : ((size_t)kept_row * n_kept_columns) + kept_column;
            copy[index] = row_values[kept_columns == NULL ? kept_column : kept_columns[kept_column]];
        }
    }
}

// Fill the kept entries of a cut side, and the codes of their levels.
static void fill_kept_entries(struct side_state *state) {
    unsigned kept_index = 0;
    for (unsigned entry = 0; entry < state->n_entries; entry += 1) {
        state->kept_indices[entry] = state->mask[entry] ? kept_index : LEFT_OUT;
        if (state->mask[entry]) {
            state->kept_entries[kept_index] = entry;
            kept_index += 1;
        }
    }
    for (kept_index = 0; kept_index < state->n_kept; kept_index += 1) {
        if (state->kept_groups != NULL) {
            state->kept_groups[kept_index] = state->side->groups[state->kept_entries[kept_index]];
        }
        if (state->kept_subgroups != NULL) {
            state->kept_subgroups[kept_index] = state->side->subgroups[state->kept_entries[kept_index]];
        }
    }
}

// Fill the kept entries of the sides, and the copies of the data of the kept entries.
static void fill_kept(struct heatmap *heatmap) {
    for (unsigned index = 0; index < 2; index += 1) {
        if (heatmap->sides[index].is_cut) {
            fill_kept_entries(&heatmap->sides[index]);
        }
    }

    struct side_state *rows = &heatmap->sides[ROWS];
    struct side_state *columns = &heatmap->sides[COLUMNS];
    if (heatmap->kept_matrix != heatmap->entries) {
        copy_kept(heatmap->entries, heatmap->n_columns, rows->kept_entries, rows->n_kept, columns->kept_entries,
                  columns->n_kept, false, (float *)heatmap->kept_matrix);
    }
    const float *rows_arrange_by = rows->side->arrange_by;
    if (rows_arrange_by != NULL && rows->features != rows_arrange_by) {
        copy_kept(rows_arrange_by, rows->n_features, rows->kept_entries, rows->n_kept, NULL, rows->n_features, false,
                  (float *)rows->features);
    }
    const float *columns_arrange_by = columns->side->arrange_by;
    if (columns->features != NULL) {
        if (columns_arrange_by == NULL) {
            copy_kept(heatmap->kept_matrix, columns->n_kept, NULL, rows->n_kept, NULL, columns->n_kept, true,
                      (float *)columns->features);
        } else {
            copy_kept(columns_arrange_by, columns->n_entries, NULL, columns->n_features, columns->kept_entries,
                      columns->n_kept, true, (float *)columns->features);
        }
    }
    if (columns_arrange_by != NULL && columns->slanted != columns_arrange_by) {
        copy_kept(columns_arrange_by, columns->n_entries, NULL, columns->n_features, columns->kept_entries,
                  columns->n_kept, false, (float *)columns->slanted);
    }
}

// Write the kept indices of an order of all the entries, in that order.
static void restrict_order(const struct side_state *state, const unsigned *order, unsigned *kept_order) {
    unsigned position = 0;
    for (unsigned index = 0; index < state->n_entries; index += 1) {
        unsigned kept_index = state->is_cut ? state->kept_indices[order[index]] : order[index];
        if (kept_index != LEFT_OUT) {
            kept_order[position] = kept_index;
            position += 1;
        }
    }
}

// Write the position of each item of an order.
static void write_positions(const unsigned *order, unsigned n_items, unsigned *positions) {
    for (unsigned position = 0; position < n_items; position += 1) {
        positions[order[position]] = position;
    }
}

// Note a failure of a side at an index.
static enum somegraphs_placement_failure failure(struct heatmap *heatmap, enum somegraphs_placement_failure kind,
                                                 unsigned index, unsigned original_index) {
    heatmap->failure_where[0] = index;
    heatmap->failure_where[1] = original_index;
    return kind;
}

// Note a negative weight of a slant of a side, at an index of the slanted matrix of some kept rows and kept columns
// (all of them for `NULL`). The failure is at the index of the value in the matrix of all the rows and columns.
static enum somegraphs_placement_failure negative_weight(struct heatmap *heatmap, unsigned index, int negative_index,
                                                         unsigned n_slanted_columns, const unsigned *kept_rows,
                                                         const unsigned *kept_columns, unsigned n_all_columns) {
    unsigned row = (unsigned)negative_index / n_slanted_columns;
    unsigned column = (unsigned)negative_index % n_slanted_columns;
    row = kept_rows == NULL ? row : kept_rows[row];
    column = kept_columns == NULL ? column : kept_columns[column];
    return failure(heatmap, SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE, index, (row * n_all_columns) + column);
}

// Slant the entries of both sides in one call, or in the same mode for a side whose other side copies its order.
static enum somegraphs_placement_failure slant_entries(struct heatmap *heatmap, unsigned index,
                                                       enum somegraphs_slant slant) {
    struct side_state *rows = &heatmap->sides[ROWS];
    struct side_state *columns = &heatmap->sides[COLUMNS];
    struct side_state *state = &heatmap->sides[index];
    bool is_pre_squared = state->side->order_source == SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER;
    int negative_index = somegraphs_slant_f32(
        heatmap->kept_matrix, rows->n_kept, columns->n_kept, slant, is_pre_squared, NULL, heatmap->scratch,
        slant == SOMEGRAPHS_SAME_SLANT ? state->target : rows->target, columns->target, heatmap->n_spins);
    if (negative_index >= 0) {
        return negative_weight(heatmap, index, negative_index, columns->n_kept, rows->kept_entries,
                               columns->kept_entries, heatmap->n_columns);
    }
    state->has_target = true;
    if (slant == SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT) {
        rows->has_target = true;
        columns->has_target = true;
    }
    return SOMEGRAPHS_PLACED;
}

// Slant the data of one side. The entries follow the final order of the other side, which must be placed. The
// features of an `arrange_by` matrix keep their order.
static enum somegraphs_placement_failure slant_side(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct side_state *other = &heatmap->sides[1 - index];
    const struct somegraphs_heatmap_side *side = state->side;
    bool is_pre_squared = side->order_source == SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER;
    const unsigned *other_positions = NULL;
    if (side->arrange_by == NULL) {
        restrict_order(other, other->side->order, heatmap->kept_order);
        write_positions(heatmap->kept_order, other->n_kept, heatmap->positions);
        other_positions = heatmap->positions;
    }
    unsigned n_other_entries = side->arrange_by == NULL ? other->n_kept : side->n_arrange_by_features;
    unsigned n_slanted_rows = index == ROWS ? state->n_kept : n_other_entries;
    unsigned n_slanted_columns = index == ROWS ? n_other_entries : state->n_kept;
    int negative_index = somegraphs_slant_f32(
        state->slanted, n_slanted_rows, n_slanted_columns,
        index == ROWS ? SOMEGRAPHS_ROWS_SLANT : SOMEGRAPHS_COLUMNS_SLANT, is_pre_squared, other_positions,
        heatmap->scratch, index == ROWS ? state->target : NULL, index == ROWS ? NULL : state->target, heatmap->n_spins);
    if (negative_index >= 0) {
        const unsigned *kept_rows = index == ROWS ? state->kept_entries : NULL;
        const unsigned *kept_columns = index == ROWS ? NULL : state->kept_entries;
        if (side->arrange_by == NULL) {
            kept_rows = heatmap->sides[ROWS].kept_entries;
            kept_columns = heatmap->sides[COLUMNS].kept_entries;
        }
        unsigned n_all_columns = heatmap->n_columns;
        if (index == ROWS && side->arrange_by != NULL) {
            n_all_columns = n_slanted_columns;
        }
        return negative_weight(heatmap, index, negative_index, n_slanted_columns, kept_rows, kept_columns,
                               n_all_columns);
    }
    state->has_target = true;
    return SOMEGRAPHS_PLACED;
}

// Set the target of a side which its own inputs give, before any side is placed: given, the entries' own, or slanted
// alone or jointly. The joint slant is set by the rows, for both sides. A side which copies the other side's order, or
// slants the entries following it, gets no target here.
static enum somegraphs_placement_failure set_own_target(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    const struct somegraphs_heatmap_side *other = heatmap->sides[1 - index].side;
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_TREE_ORDER:
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
    case SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER:
        state->has_target = true;
        break;
    case SOMEGRAPHS_GIVEN_ORDER:
        restrict_order(state, side->given_order, state->target);
        state->has_target = true;
        break;
    case SOMEGRAPHS_ENTRY_ORDER:
        for (unsigned kept_index = 0; kept_index < state->n_kept; kept_index += 1) {
            state->target[kept_index] = kept_index;
        }
        state->has_target = true;
        break;
    case SOMEGRAPHS_SLANTED_ORDER:
    case SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER:
        if (is_same_slant(side, other)) {
            return slant_entries(heatmap, index, SOMEGRAPHS_SAME_SLANT);
        }
        if (is_joint_slant(side, other)) {
            return index == ROWS ? slant_entries(heatmap, ROWS, SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT) : SOMEGRAPHS_PLACED;
        }
        if (side->arrange_by != NULL) {
            return slant_side(heatmap, index);
        }
        break;
    case SOMEGRAPHS_SAME_ORDER:
        break;
    }
    return SOMEGRAPHS_PLACED;
}

// Copy the merges of a tree of some entries, and its order.
static void copy_tree(unsigned n_entries, const unsigned *lefts, const unsigned *rights, const float *heights,
                      const unsigned *sizes, const unsigned *order, const struct somegraphs_heatmap_side *target) {
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        target->lefts[merge] = lefts[merge];
        target->rights[merge] = rights[merge];
        target->heights[merge] = heights[merge];
        target->sizes[merge] = sizes[merge];
    }
    for (unsigned position = 0; position < n_entries; position += 1) {
        target->order[position] = order[position];
    }
}

// Cluster the kept entries of a side into its outputs, with its levels, or around its target. The order is the
// left-first order of the merges, or the target.
static void cluster_side(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    unsigned n_kept = state->n_kept;
    uint64_t distances_workspace_bytes = (uint64_t)n_kept * (state->n_features + 1) * sizeof(double);
    uint64_t cluster_workspace_bytes = (uint64_t)CLUSTER_WORDS_PER_ENTRY * n_kept * sizeof(uint32_t);
    uint64_t workspace_bytes =
        distances_workspace_bytes > cluster_workspace_bytes ? distances_workspace_bytes : cluster_workspace_bytes;
    float *distances = (float *)(void *)((char *)heatmap->scratch + ((workspace_bytes + 7U) & ~(uint64_t)7U));
    somegraphs_pairwise_distances_f32(state->features, n_kept, state->n_features, side->metric, heatmap->scratch,
                                      distances);
    if (side->tree_source == SOMEGRAPHS_ORDER_TREE) {
        // The position of each kept entry in the target is both its numbered group and its target.
        write_positions(state->target, n_kept, heatmap->positions);
        somegraphs_cluster_f32(distances, n_kept, side->linkage, SOMEGRAPHS_NUMBERED_LEVEL, (int *)heatmap->positions,
                               SOMEGRAPHS_NO_LEVEL, NULL, heatmap->scratch, side->lefts, side->rights, side->heights,
                               side->sizes);
        somegraphs_left_first_order(n_kept, side->lefts, side->rights, side->sizes, heatmap->scratch, side->order);
        somegraphs_positions_order(n_kept, side->lefts, side->rights, side->sizes, heatmap->positions,
                                   SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL, NULL, heatmap->scratch, side->order);
    } else {
        somegraphs_cluster_f32(distances, n_kept, side->linkage, side->groups_level, state->groups,
                               side->subgroups_level, state->subgroups, heatmap->scratch, side->lefts, side->rights,
                               side->heights, side->sizes);
        somegraphs_left_first_order(n_kept, side->lefts, side->rights, side->sizes, heatmap->scratch, side->order);
    }
}

// Copy the built tree of a side, of its kept entries, into the other side, which copies it.
static void share_tree(const struct heatmap *heatmap, unsigned index) {
    const struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    copy_tree(state->n_kept, side->lefts, side->rights, side->heights, side->sizes, side->order,
              heatmap->sides[1 - index].side);
}

// Build the tree of a side in its outputs, of its leaves (see `n_tree_leaves`): given, or clustered.
static void build_tree(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    if (side->tree_source == SOMEGRAPHS_GIVEN_TREE) {
        copy_tree(n_tree_leaves(state), side->given_lefts, side->given_rights, side->given_heights, side->given_sizes,
                  side->given_tree_order, side);
    } else {
        cluster_side(heatmap, index);
    }
}

// Whether a side's tree is clustered with a numbered level.
static bool has_numbered_level(const struct somegraphs_heatmap_side *side) {
    if (side->tree_source != SOMEGRAPHS_CLUSTERED_TREE) {
        return false;
    }
    if (side->groups_level == SOMEGRAPHS_NUMBERED_LEVEL) {
        return true;
    }
    return side->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL;
}

// Order the branches of the tree of a side which is clustered with a numbered level, so the numbered levels come in the
// order of their codes, keeping the rest of the current order.
static void order_numbered_levels(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    if (has_numbered_level(side)) {
        somegraphs_positions_order(state->n_kept, side->lefts, side->rights, side->sizes, NULL, side->groups_level,
                                   state->groups, side->subgroups_level, state->subgroups, heatmap->scratch,
                                   side->order);
    }
}

// Order the branches of the built tree of a side by its order source. On a clustered side, numbered levels come in the
// order of their codes. A Gruvaeus-Wainer order starts from the R-compatible order with the numbered levels in order,
// as Slanter's does, so it depends only on the tree. A banded anti-Robinson order starts from the Gruvaeus-Wainer
// order.
static void order_branches(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    unsigned n_leaves = n_tree_leaves(state);
    bool is_clustered = side->tree_source == SOMEGRAPHS_CLUSTERED_TREE;
    enum somegraphs_level groups_level = is_clustered ? side->groups_level : SOMEGRAPHS_NO_LEVEL;
    enum somegraphs_level subgroups_level = is_clustered ? side->subgroups_level : SOMEGRAPHS_NO_LEVEL;
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_TREE_ORDER:
        return;
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
    case SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER:
        somegraphs_r_compatible_order_f32(n_leaves, side->lefts, side->rights, side->heights, side->sizes,
                                          heatmap->scratch, side->order);
        order_numbered_levels(heatmap, index);
        if (is_distance_tree_reorder(side)) {
            somegraphs_gruvaeus_wainer_order_f32(state->features, n_leaves, state->n_features, side->metric,
                                                 side->lefts, side->rights, side->sizes, groups_level, state->groups,
                                                 subgroups_level, state->subgroups, heatmap->scratch, side->order);
        }
        if (side->order_source == SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER) {
            somegraphs_banded_anti_robinson_order_f32(
                state->features, n_leaves, state->n_features, side->metric, side->lefts, side->rights, side->sizes,
                groups_level, state->groups, subgroups_level, state->subgroups, heatmap->scratch, side->order);
        }
        return;
    case SOMEGRAPHS_GIVEN_ORDER:
    case SOMEGRAPHS_ENTRY_ORDER:
    case SOMEGRAPHS_SLANTED_ORDER:
    case SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER:
    case SOMEGRAPHS_SAME_ORDER:
        if (side->tree_source != SOMEGRAPHS_ORDER_TREE) {
            write_positions(state->target, n_leaves, heatmap->positions);
            somegraphs_positions_order(n_leaves, side->lefts, side->rights, side->sizes, heatmap->positions,
                                       groups_level, state->groups, subgroups_level, state->subgroups, heatmap->scratch,
                                       side->order);
        }
        return;
    }
    __builtin_trap(); // UNTESTED
}

// The node of all the entries of a node of the kept entries.
static unsigned all_entries_node(const struct side_state *state, unsigned node) {
    return node < state->n_kept ? state->kept_entries[node] : node - state->n_kept + state->n_entries;
}

// Extend the order and the tree (if any) of the kept entries of a cut side to all its entries. The hidden entries come
// last, in their own order, and each joins the root at the height of the root. A given tree already has all the
// entries.
static void extend_to_hidden(const struct side_state *state) {
    const struct somegraphs_heatmap_side *side = state->side;
    if (!state->is_cut || side->tree_source == SOMEGRAPHS_GIVEN_TREE) {
        return;
    }
    unsigned n_kept = state->n_kept;
    unsigned n_entries = state->n_entries;
    bool has_tree = side->tree_source != SOMEGRAPHS_NO_TREE;
    float top_height = 0.0F;
    unsigned root = state->kept_entries[side->order[0]];
    if (has_tree) {
        for (unsigned merge = 0; merge + 1 < n_kept; merge += 1) {
            side->lefts[merge] = all_entries_node(state, side->lefts[merge]);
            side->rights[merge] = all_entries_node(state, side->rights[merge]);
            top_height = side->heights[merge] > top_height ? side->heights[merge] : top_height;
            root = n_entries + merge;
        }
    }
    for (unsigned position = 0; position < n_kept; position += 1) {
        side->order[position] = state->kept_entries[side->order[position]];
    }
    unsigned position = n_kept;
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        if (state->kept_indices[entry] == LEFT_OUT) {
            side->order[position] = entry;
            if (has_tree) {
                unsigned merge = position - 1;
                side->lefts[merge] = root;
                side->rights[merge] = entry;
                side->heights[merge] = top_height;
                side->sizes[merge] = position + 1;
                root = n_entries + merge;
            }
            position += 1;
        }
    }
}

// The node of the kept entries of a node of all the entries (the inverse of `all_entries_node`).
static unsigned kept_entries_node(const struct side_state *state, unsigned node) {
    return node < state->n_entries ? state->kept_indices[node] : node - state->n_entries + state->n_kept;
}

// Copy the final tree of the other side into a side which copies it, restricted to the kept entries: this is the tree
// of the kept entries, and its order, which the other side extended to all its entries (see `extend_to_hidden`).
static void copy_final_tree(const struct heatmap *heatmap, unsigned index) {
    const struct side_state *other = &heatmap->sides[1 - index];
    const struct somegraphs_heatmap_side *other_side = other->side;
    const struct somegraphs_heatmap_side *side = heatmap->sides[index].side;
    unsigned n_kept = other->n_kept;
    copy_tree(n_kept, other_side->lefts, other_side->rights, other_side->heights, other_side->sizes, other_side->order,
              side);
    if (other->is_cut) {
        for (unsigned merge = 0; merge + 1 < n_kept; merge += 1) {
            side->lefts[merge] = kept_entries_node(other, side->lefts[merge]);
            side->rights[merge] = kept_entries_node(other, side->rights[merge]);
        }
        for (unsigned position = 0; position < n_kept; position += 1) {
            side->order[position] = other->kept_indices[side->order[position]];
        }
    }
}

// Write the final order and tree of a side whose tree (if any) is built and whose target is known.
static void finalize_side(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct side_state *other = &heatmap->sides[1 - index];
    const struct somegraphs_heatmap_side *side = state->side;
    if (side->tree_source != SOMEGRAPHS_NO_TREE) {
        order_branches(heatmap, index);
        extend_to_hidden(state);
    } else if (side->order_source == SOMEGRAPHS_SAME_ORDER) {
        for (unsigned position = 0; position < state->n_entries; position += 1) {
            side->order[position] = other->side->order[position];
        }
    } else if (!is_order_computed(side)) {
        for (unsigned position = 0; position < state->n_entries; position += 1) {
            side->order[position] =
                side->order_source == SOMEGRAPHS_GIVEN_ORDER ? side->given_order[position] : position;
        }
    } else {
        for (unsigned position = 0; position < state->n_kept; position += 1) {
            side->order[position] = state->target[position];
        }
        extend_to_hidden(state);
    }
}

// Set the target of a side which copies the other side's order, which is placed: its final order. A given tree is
// ordered toward all of it (see `n_tree_leaves`), and anything else toward its kept entries.
static void copy_target(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct side_state *other = &heatmap->sides[1 - index];
    if (state->side->tree_source == SOMEGRAPHS_GIVEN_TREE) {
        for (unsigned position = 0; position < state->n_entries; position += 1) {
            state->target[position] = other->side->order[position];
        }
    } else {
        restrict_order(other, other->side->order, state->target);
    }
    state->has_target = true;
}

// Place an independent side (see `is_dependent`), or a side of a joint slant, whose target is set: build its tree (if
// any), and write its final order and tree. Of the other side, it reads only which of its entries are kept.
static void place_independent_side(struct heatmap *heatmap, unsigned index) {
    if (heatmap->sides[index].side->tree_source != SOMEGRAPHS_NO_TREE) {
        build_tree(heatmap, index);
    }
    finalize_side(heatmap, index);
}

// Place a dependent side (see `is_dependent`), whose own target (if any) is set, after the other side is placed. Of the
// other side, it reads only the final order and tree in its outputs, and which of its entries are kept. A side which
// copies the other side's tree takes it, restricted to the kept entries. A side without a target copies the other
// side's order, or slants the entries following it. Then the side builds its own tree (if any), and writes its final
// order and tree.
static enum somegraphs_placement_failure place_dependent_side(struct heatmap *heatmap, unsigned index) {
    struct side_state *state = &heatmap->sides[index];
    const struct somegraphs_heatmap_side *side = state->side;
    if (side->tree_source == SOMEGRAPHS_SAME_TREE) {
        copy_final_tree(heatmap, index);
    }
    if (!state->has_target) {
        if (side->order_source == SOMEGRAPHS_SAME_ORDER) {
            copy_target(heatmap, index);
        } else {
            enum somegraphs_placement_failure kind = slant_side(heatmap, index);
            if (kind != SOMEGRAPHS_PLACED) {
                return kind;
            }
        }
    }
    if (side->tree_source != SOMEGRAPHS_NO_TREE && side->tree_source != SOMEGRAPHS_SAME_TREE) {
        build_tree(heatmap, index);
    }
    finalize_side(heatmap, index);
    return SOMEGRAPHS_PLACED;
}

// Place both sides of a heatmap which has no independent side, whose own targets are set. Either both sides slant the
// entries jointly, or the copier copies the owner's tree as built, and the owner's slant of the entries follows the
// copier's final order. After a joint slant, each side is placed from its target. The owner of a copied tree is placed
// first. Otherwise, the owner's tree is built first. Then the copier is placed. Then the owner slants the entries and
// is placed. An owner's tree built around its target can't be built first, so it traps.
static enum somegraphs_placement_failure place_both_sides(struct heatmap *heatmap) {
    // The side which copies the other side's tree (the columns if neither does), and the side which owns that tree.
    unsigned copier = heatmap->sides[ROWS].side->tree_source == SOMEGRAPHS_SAME_TREE ? ROWS : COLUMNS;
    unsigned owner = 1 - copier;
    if (is_joint_slant(heatmap->sides[ROWS].side, heatmap->sides[COLUMNS].side)) {
        place_independent_side(heatmap, owner);
        return place_dependent_side(heatmap, copier);
    }
    if (heatmap->sides[owner].side->tree_source == SOMEGRAPHS_ORDER_TREE) {
        __builtin_trap(); // UNTESTED
    }
    build_tree(heatmap, owner);
    share_tree(heatmap, owner);
    finalize_side(heatmap, copier);
    enum somegraphs_placement_failure kind = slant_side(heatmap, owner);
    if (kind == SOMEGRAPHS_PLACED) {
        finalize_side(heatmap, owner);
    }
    return kind;
}

// Set up the placement of a heatmap whose entries and sizes are set: set the cuts of its sides, lay out its workspace,
// and fill the kept entries of its sides. Invalid sources trap.
static void set_up(struct heatmap *heatmap, const struct somegraphs_heatmap_side *rows,
                   const struct somegraphs_heatmap_side *columns, void *workspace) {
    unsigned n_rows = heatmap->n_rows;
    unsigned n_columns = heatmap->n_columns;
    if (!are_valid_sources(rows, columns, n_rows, n_columns) || !are_valid_sources(columns, rows, n_columns, n_rows)) {
        __builtin_trap(); // UNTESTED
    }
    set_cuts(heatmap, rows, columns);
    struct arena arena = {workspace, 0};
    lay_out(heatmap, &arena);
    fill_kept(heatmap);
}

SOMEGRAPHS_EXPORT(somegraphs_place_heatmap_f32)
enum somegraphs_placement_failure somegraphs_place_heatmap_f32(const float *entries, unsigned n_rows,
                                                               unsigned n_columns,
                                                               const struct somegraphs_heatmap_side *rows,
                                                               const struct somegraphs_heatmap_side *columns,
                                                               void *workspace, unsigned *failure_where) {
    struct heatmap heatmap = {.entries = entries, .n_rows = n_rows, .n_columns = n_columns};
    heatmap.failure_where = failure_where;
    set_up(&heatmap, rows, columns, workspace);

    enum somegraphs_placement_failure kind = SOMEGRAPHS_PLACED;
    for (unsigned index = 0; index < 2 && kind == SOMEGRAPHS_PLACED; index += 1) {
        kind = set_own_target(&heatmap, index);
    }
    if (kind != SOMEGRAPHS_PLACED) {
        return kind;
    }
    bool is_rows_dependent = is_dependent(rows, columns);
    bool is_columns_dependent = is_dependent(columns, rows);
    if (is_rows_dependent && is_columns_dependent) {
        return place_both_sides(&heatmap);
    }
    unsigned independent = is_rows_dependent ? COLUMNS : ROWS;
    place_independent_side(&heatmap, independent);
    if (!is_rows_dependent && !is_columns_dependent) {
        place_independent_side(&heatmap, 1 - independent);
        return SOMEGRAPHS_PLACED;
    }
    return place_dependent_side(&heatmap, 1 - independent);
}

// Place one side of a heatmap which has an independent side: an independent side, or a dependent side whose other
// side's final order and tree are in that side's outputs. An index which isn't a side, a side of the other kind, or a
// heatmap without an independent side, traps.
static enum somegraphs_placement_failure place_one_side(const float *entries, unsigned n_rows, unsigned n_columns,
                                                        const struct somegraphs_heatmap_side *rows,
                                                        const struct somegraphs_heatmap_side *columns, unsigned index,
                                                        bool is_dependent_side, void *workspace,
                                                        unsigned *failure_where) {
    struct heatmap heatmap = {.entries = entries, .n_rows = n_rows, .n_columns = n_columns};
    heatmap.failure_where = failure_where;
    set_up(&heatmap, rows, columns, workspace);
    const bool is_dependent_at[2] = {
        is_dependent(rows, columns),
        is_dependent(columns, rows),
    };
    if (index > COLUMNS || (is_dependent_at[ROWS] && is_dependent_at[COLUMNS]) ||
        (is_dependent_at[index] && !is_dependent_side) || (!is_dependent_at[index] && is_dependent_side)) {
        __builtin_trap(); // UNTESTED
    }
    enum somegraphs_placement_failure kind = set_own_target(&heatmap, index);
    if (kind != SOMEGRAPHS_PLACED) {
        return kind;
    }
    if (is_dependent_side) {
        return place_dependent_side(&heatmap, index);
    }
    place_independent_side(&heatmap, index);
    return SOMEGRAPHS_PLACED;
}

SOMEGRAPHS_EXPORT(somegraphs_place_heatmap_side_f32)
enum somegraphs_placement_failure somegraphs_place_heatmap_side_f32(
    const float *entries, unsigned n_rows, unsigned n_columns, const struct somegraphs_heatmap_side *rows,
    const struct somegraphs_heatmap_side *columns, unsigned side_index, void *workspace, unsigned *failure_where) {
    return place_one_side(entries, n_rows, n_columns, rows, columns, side_index, false, workspace, failure_where);
}

SOMEGRAPHS_EXPORT(somegraphs_place_heatmap_dependent_side_f32)
enum somegraphs_placement_failure somegraphs_place_heatmap_dependent_side_f32(
    const float *entries, unsigned n_rows, unsigned n_columns, const struct somegraphs_heatmap_side *rows,
    const struct somegraphs_heatmap_side *columns, unsigned side_index, void *workspace, unsigned *failure_where) {
    return place_one_side(entries, n_rows, n_columns, rows, columns, side_index, true, workspace, failure_where);
}
