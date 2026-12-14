// The native tests of somegraphs_place_heatmap_f32, somegraphs_place_heatmap_side_f32,
// somegraphs_place_heatmap_dependent_side_f32 and somegraphs_heatmap_workspace_size. With --print, also print the
// placements of some heatmaps of the fixed determinism inputs (see determinism_inputs.h), for comparing with the
// WebAssembly build.
//
// The expected placements are computed by calling the functions of each step directly, or by placing a heatmap whose
// hidden entries were removed from its data.
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define ROWS 0U
#define COLUMNS 1U
#define MAX_ENTRIES 24
#define MAX_VALUES (MAX_ENTRIES * MAX_ENTRIES)
// The size of the tested square heatmaps.
#define N_SQUARE 7
// The number of features of the `arrange_by` matrices.
#define N_ARRANGE_BY_FEATURES 3
// The 64-bit values of the workspace, more than any case needs.
#define WORKSPACE_SIZE (1U << 16U)
// What the tests write past the orders and past the workspace a case needs, to check nothing is written there.
#define UNWRITTEN 0xDEADBEEFU
#define UNWRITTEN_WORKSPACE 0xDEADBEEFDEADBEEFULL
#define N_MARKS 8

// The order and the tree of a side.
struct placement {
    unsigned order[MAX_ENTRIES + 1];
    unsigned lefts[MAX_ENTRIES];
    unsigned rights[MAX_ENTRIES];
    float heights[MAX_ENTRIES];
    unsigned sizes[MAX_ENTRIES];
};

static float entries[MAX_VALUES];
static float arrange_by[MAX_VALUES];
static uint64_t workspace[WORKSPACE_SIZE];
static struct somegraphs_heatmap_side sides[2];
static struct placement placed[2];
static struct placement expected[2];
static unsigned failure_where[2];

// What the expected placements are computed with.
static float features[MAX_VALUES];
static float distances[MAX_VALUES];
static uint64_t reference_workspace[MAX_VALUES];
static unsigned positions[MAX_ENTRIES];
static unsigned targets[2][MAX_ENTRIES];
static unsigned given_order[MAX_ENTRIES];
static struct placement given_tree;
static struct placement copied_tree;
static int groups[MAX_ENTRIES];
static int subgroups[MAX_ENTRIES];
static bool masks[2][MAX_ENTRIES];

static int n_failures = 0;

static void fail(const char *case_name, const char *problem) {
    fprintf(stderr, "FAIL %s: %s\n", case_name, problem);
    n_failures += 1;
}

// A 32-bit linear congruential generator (Numerical Recipes constants): a random number below a bound.
static unsigned random_below(uint32_t *state, unsigned bound) {
    *state = (*state * 1664525U) + 1013904223U;
    return (unsigned)(((uint64_t)(*state >> 8U) * bound) >> 24U);
}

// Fill values with random numbers in [0, 1).
static void fill_random(float *values, unsigned n_values, uint32_t *state) {
    for (unsigned index = 0; index < n_values; index += 1) {
        values[index] = (float)random_below(state, 1U << 24U) / 16777216.0F;
    }
}

// Set a side's sources, with Ward's linkage and the Euclidean metric, and nothing else given. Its outputs are its
// placement.
static void reset_side(unsigned index, enum somegraphs_tree_source tree_source,
                       enum somegraphs_order_source order_source) {
    struct placement *placement = &placed[index];
    sides[index] = (struct somegraphs_heatmap_side){
        .tree_source = tree_source,
        .order_source = order_source,
        .linkage = SOMEGRAPHS_WARD_LINKAGE,
        .metric = SOMEGRAPHS_EUCLIDEAN_METRIC,
        .is_hidden_included = true,
        .groups_level = SOMEGRAPHS_NO_LEVEL,
        .subgroups_level = SOMEGRAPHS_NO_LEVEL,
        .order = placement->order,
        .lefts = placement->lefts,
        .rights = placement->rights,
        .heights = placement->heights,
        .sizes = placement->sizes,
    };
}

// Hide some entries of a side, so they don't take part.
static void hide(unsigned index, unsigned n_entries, unsigned n_hidden, const unsigned *hidden) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        masks[index][entry] = true;
    }
    for (unsigned hidden_index = 0; hidden_index < n_hidden; hidden_index += 1) {
        masks[index][hidden[hidden_index]] = false;
    }
    sides[index].mask = masks[index];
    sides[index].is_hidden_included = false;
}

// The number of leaves under a node of a tree.
static unsigned node_size(const struct placement *placement, unsigned n_entries, unsigned node) {
    return node < n_entries ? 1 : placement->sizes[node - n_entries];
}

// The height of a node of a tree (0 for a leaf).
static float node_height(const struct placement *placement, unsigned n_entries, unsigned node) {
    return node < n_entries ? 0.0F : placement->heights[node - n_entries];
}

// Check that a side's order is a permutation of its entries, and that its tree (if any) is valid: each merge joins 2
// earlier nodes which no other merge joins, its size is the number of its leaves, it is at least as high as its nodes,
// and the order is the left-first order of the merges.
static void check_placed(const char *case_name, unsigned index, unsigned n_entries) {
    const struct placement *placement = &placed[index];
    bool is_seen[2 * MAX_ENTRIES] = {false};
    for (unsigned position = 0; position < n_entries; position += 1) {
        unsigned entry = placement->order[position];
        if (entry >= n_entries || is_seen[entry]) {
            fail(case_name, index == ROWS ? "the rows' order isn't a permutation" : "the columns' order isn't one");
            return;
        }
        is_seen[entry] = true;
    }
    if (sides[index].tree_source == SOMEGRAPHS_NO_TREE) {
        return;
    }
    bool is_joined[2 * MAX_ENTRIES] = {false};
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned nodes[2] = {placement->lefts[merge], placement->rights[merge]};
        for (unsigned node_index = 0; node_index < 2; node_index += 1) {
            unsigned node = nodes[node_index];
            if (node >= n_entries + merge || is_joined[node] ||
                node_height(placement, n_entries, node) > placement->heights[merge]) {
                fail(case_name, "a merge of a tree joins an invalid node");
                return;
            }
            is_joined[node] = true;
        }
        if (placement->sizes[merge] !=
            node_size(placement, n_entries, nodes[0]) + node_size(placement, n_entries, nodes[1])) {
            fail(case_name, "a merge of a tree has a wrong size");
            return;
        }
    }
    unsigned left_first[MAX_ENTRIES];
    somegraphs_left_first_order(n_entries, placement->lefts, placement->rights, placement->sizes, reference_workspace,
                                left_first);
    if (memcmp(left_first, placement->order, sizeof(unsigned) * n_entries) != 0) {
        fail(case_name, "an order isn't the left-first order of its tree");
    }
}

// The entries of the C API which place a heatmap: both sides, one independent side, or one dependent side.
enum placement_entry {
    BOTH_SIDES,
    INDEPENDENT_SIDE,
    DEPENDENT_SIDE,
};

// Place the entries by the sides, by an entry of the C API (of the side at an index, for one side). Check that nothing
// is written past the workspace's size or the orders.
static enum somegraphs_placement_failure place_by(const char *case_name, unsigned n_rows, unsigned n_columns,
                                                  enum placement_entry entry, unsigned index) {
    unsigned n_placed[2];
    uint64_t n_words = somegraphs_heatmap_workspace_size(n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], n_placed) /
                       sizeof(uint64_t);
    if (n_words + N_MARKS > WORKSPACE_SIZE) {
        fail(case_name, "the workspace is too large"); // UNTESTED
        return SOMEGRAPHS_PLACED;                      // UNTESTED
    }
    for (unsigned mark = 0; mark < N_MARKS; mark += 1) {
        workspace[n_words + mark] = UNWRITTEN_WORKSPACE;
    }
    placed[ROWS].order[n_rows] = UNWRITTEN;
    placed[COLUMNS].order[n_columns] = UNWRITTEN;
    enum somegraphs_placement_failure kind = SOMEGRAPHS_PLACED;
    switch (entry) {
    case BOTH_SIDES:
        kind = somegraphs_place_heatmap_f32(entries, n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], workspace,
                                            failure_where);
        break;
    case INDEPENDENT_SIDE:
        kind = somegraphs_place_heatmap_side_f32(entries, n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], index,
                                                 workspace, failure_where);
        break;
    case DEPENDENT_SIDE:
        kind = somegraphs_place_heatmap_dependent_side_f32(entries, n_rows, n_columns, &sides[ROWS], &sides[COLUMNS],
                                                           index, workspace, failure_where);
        break;
    }
    for (unsigned mark = 0; mark < N_MARKS; mark += 1) {
        if (workspace[n_words + mark] != UNWRITTEN_WORKSPACE) {
            fail(case_name, "wrote past the workspace");
        }
    }
    if (placed[ROWS].order[n_rows] != UNWRITTEN || placed[COLUMNS].order[n_columns] != UNWRITTEN) {
        fail(case_name, "wrote past an order");
    }
    return kind;
}

// Check that a side's placement is a wanted one (its tree only if it has one).
static void check_placement(const char *case_name, unsigned index, unsigned n_entries, const struct placement *wanted) {
    const struct placement *actual = &placed[index];
    const char *side_name = index == ROWS ? "rows" : "columns";
    for (unsigned position = 0; position < n_entries; position += 1) {
        if (actual->order[position] != wanted->order[position]) {
            char problem[96];
            snprintf(problem, sizeof(problem), "at position %u of the %s expected %u, got %u", position, side_name,
                     wanted->order[position], actual->order[position]);
            fail(case_name, problem);
            return;
        }
    }
    if (sides[index].tree_source == SOMEGRAPHS_NO_TREE) {
        return;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        if (actual->lefts[merge] != wanted->lefts[merge] || actual->rights[merge] != wanted->rights[merge] ||
            actual->sizes[merge] != wanted->sizes[merge] || actual->heights[merge] != wanted->heights[merge]) {
            char problem[96];
            snprintf(problem, sizeof(problem), "the merge %u of the %s isn't the expected one", merge, side_name);
            fail(case_name, problem);
            return;
        }
    }
}

// Check that a side's placement is the expected one (see `check_placement`).
static void check_expected(const char *case_name, unsigned index, unsigned n_entries) {
    check_placement(case_name, index, n_entries, &expected[index]);
}

// Whether a side depends on the other side (see `somegraphs_place_heatmap_side_f32`): it copies the other side, or it
// slants the entries, unless the other side copies its order.
static bool is_dependent(const struct somegraphs_heatmap_side *side, const struct somegraphs_heatmap_side *other) {
    if (side->order_source == SOMEGRAPHS_SAME_ORDER || side->tree_source == SOMEGRAPHS_SAME_TREE) {
        return true;
    }
    if ((side->order_source != SOMEGRAPHS_SLANTED_ORDER &&
         side->order_source != SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER) ||
        side->arrange_by != NULL) {
        return false;
    }
    return other->order_source != SOMEGRAPHS_SAME_ORDER;
}

// Check that placing the sides one at a time gives the placement of both sides, or its failure, which the sides'
// outputs hold. Each independent side is placed alone, then the dependent side (if any) given the other side's
// placement. A heatmap whose sides are both dependent is only placed whole. The outputs hold the placement of both
// sides again after this.
static void check_one_at_a_time(const char *case_name, unsigned n_rows, unsigned n_columns,
                                enum somegraphs_placement_failure whole_kind) {
    const bool is_dependent_side[2] = {
        is_dependent(&sides[ROWS], &sides[COLUMNS]),
        is_dependent(&sides[COLUMNS], &sides[ROWS]),
    };
    if (is_dependent_side[ROWS] && is_dependent_side[COLUMNS]) {
        return;
    }
    const unsigned n_entries[2] = {n_rows, n_columns};
    const unsigned whole_where[2] = {failure_where[0], failure_where[1]};
    struct placement whole[2];
    memcpy(whole, placed, sizeof(whole));
    unsigned first = is_dependent_side[ROWS] ? COLUMNS : ROWS;
    enum somegraphs_placement_failure kind = SOMEGRAPHS_PLACED;
    char side_case_name[128];
    for (unsigned step = 0; step < 2 && kind == SOMEGRAPHS_PLACED; step += 1) {
        unsigned index = step == 0 ? first : 1 - first;
        snprintf(side_case_name, sizeof(side_case_name), "%s %s Alone", case_name, index == ROWS ? "Rows" : "Columns");
        memset(&placed[index], 0xFF, sizeof(placed[index]));
        kind = place_by(side_case_name, n_rows, n_columns, is_dependent_side[index] ? DEPENDENT_SIDE : INDEPENDENT_SIDE,
                        index);
        if (kind == SOMEGRAPHS_PLACED) {
            check_placed(side_case_name, index, n_entries[index]);
            if (whole_kind == SOMEGRAPHS_PLACED) {
                check_placement(side_case_name, index, n_entries[index], &whole[index]);
            }
        }
    }
    if (kind != whole_kind ||
        (kind != SOMEGRAPHS_PLACED && (failure_where[0] != whole_where[0] || failure_where[1] != whole_where[1]))) {
        fail(case_name, "placing the sides one at a time doesn't fail as placing both does");
    }
    memcpy(placed, whole, sizeof(whole));
    failure_where[0] = whole_where[0];
    failure_where[1] = whole_where[1];
}

// Place the entries by the sides, and check the placement (see `check_placed`). Check that nothing is written past the
// workspace's size or the orders. Also check that placing the sides one at a time gives the same placement (see
// `check_one_at_a_time`).
static enum somegraphs_placement_failure place(const char *case_name, unsigned n_rows, unsigned n_columns) {
    enum somegraphs_placement_failure kind = place_by(case_name, n_rows, n_columns, BOTH_SIDES, ROWS);
    if (kind == SOMEGRAPHS_PLACED) {
        check_placed(case_name, ROWS, n_rows);
        check_placed(case_name, COLUMNS, n_columns);
    }
    check_one_at_a_time(case_name, n_rows, n_columns, kind);
    return kind;
}

// Place the entries, and fail unless they are placed.
static void place_or_fail(const char *case_name, unsigned n_rows, unsigned n_columns) {
    if (place(case_name, n_rows, n_columns) != SOMEGRAPHS_PLACED) {
        fail(case_name, "not placed");
    }
}

// The transpose of a row-major matrix.
static void transpose(const float *values, unsigned n_rows, unsigned n_columns, float *transposed) {
    for (unsigned row = 0; row < n_rows; row += 1) {
        for (unsigned column = 0; column < n_columns; column += 1) {
            transposed[(column * n_rows) + row] = values[(row * n_columns) + column];
        }
    }
}

// The features of the entries of a side of a square heatmap of the entries (the transpose for the columns).
static const float *square_features(unsigned index) {
    if (index == ROWS) {
        return entries;
    }
    transpose(entries, N_SQUARE, N_SQUARE, features);
    return features;
}

// Cluster entries by their features as a side does, into a placement, with the left-first order.
static void reference_cluster(const float *values, unsigned n_entries, unsigned n_features,
                              const struct somegraphs_heatmap_side *side, struct placement *placement) {
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, side->metric, (double *)reference_workspace,
                                      distances);
    somegraphs_cluster_f32(distances, n_entries, side->linkage, side->groups_level, side->groups, side->subgroups_level,
                           side->subgroups, reference_workspace, placement->lefts, placement->rights,
                           placement->heights, placement->sizes);
    somegraphs_left_first_order(n_entries, placement->lefts, placement->rights, placement->sizes, reference_workspace,
                                placement->order);
}

// Write the position of each item of an order.
static void write_positions(const unsigned *order, unsigned n_items, unsigned *item_positions) {
    for (unsigned position = 0; position < n_items; position += 1) {
        item_positions[order[position]] = position;
    }
}

// Cluster entries around a target, as an `OrderTree` does.
static void reference_order_tree(const float *values, unsigned n_entries, unsigned n_features,
                                 const struct somegraphs_heatmap_side *side, const unsigned *target,
                                 struct placement *placement) {
    write_positions(target, n_entries, positions);
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, side->metric, (double *)reference_workspace,
                                      distances);
    somegraphs_cluster_f32(distances, n_entries, side->linkage, SOMEGRAPHS_NUMBERED_LEVEL, (const int *)positions,
                           SOMEGRAPHS_NO_LEVEL, NULL, reference_workspace, placement->lefts, placement->rights,
                           placement->heights, placement->sizes);
    somegraphs_left_first_order(n_entries, placement->lefts, placement->rights, placement->sizes, reference_workspace,
                                placement->order);
    somegraphs_positions_order(n_entries, placement->lefts, placement->rights, placement->sizes, positions,
                               SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL, NULL, reference_workspace,
                               placement->order);
}

// Order the branches of the tree of a clustered side with a numbered level, so the numbered levels come in the order of
// their codes.
static void reference_numbered_levels(unsigned n_entries, const struct somegraphs_heatmap_side *side,
                                      struct placement *placement) {
    if (side->tree_source == SOMEGRAPHS_CLUSTERED_TREE &&
        (side->groups_level == SOMEGRAPHS_NUMBERED_LEVEL || side->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL)) {
        somegraphs_positions_order(n_entries, placement->lefts, placement->rights, placement->sizes, NULL,
                                   side->groups_level, side->groups, side->subgroups_level, side->subgroups,
                                   reference_workspace, placement->order);
    }
}

// Order the branches of a tree as a side's order source does, toward its target if it has one. A clustered side's
// numbered levels come in the order of their codes. A Gruvaeus-Wainer order starts from the R-compatible order with
// the numbered levels in order, and keeps them. A banded anti-Robinson order starts from the Gruvaeus-Wainer order.
static void reference_branches(const float *values, unsigned n_entries, unsigned n_features,
                               const struct somegraphs_heatmap_side *side, const unsigned *target,
                               struct placement *placement) {
    bool is_clustered = side->tree_source == SOMEGRAPHS_CLUSTERED_TREE;
    enum somegraphs_level groups_level = is_clustered ? side->groups_level : SOMEGRAPHS_NO_LEVEL;
    enum somegraphs_level subgroups_level = is_clustered ? side->subgroups_level : SOMEGRAPHS_NO_LEVEL;
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_TREE_ORDER:
        return;
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
        somegraphs_r_compatible_order_f32(n_entries, placement->lefts, placement->rights, placement->heights,
                                          placement->sizes, reference_workspace, placement->order);
        reference_numbered_levels(n_entries, side, placement);
        somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, side->metric, placement->lefts,
                                             placement->rights, placement->sizes, groups_level, side->groups,
                                             subgroups_level, side->subgroups, reference_workspace, placement->order);
        if (side->order_source == SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER) {
            somegraphs_banded_anti_robinson_order_f32(
                values, n_entries, n_features, side->metric, placement->lefts, placement->rights, placement->sizes,
                groups_level, side->groups, subgroups_level, side->subgroups, reference_workspace, placement->order);
        }
        return;
    case SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER:
        somegraphs_r_compatible_order_f32(n_entries, placement->lefts, placement->rights, placement->heights,
                                          placement->sizes, reference_workspace, placement->order);
        reference_numbered_levels(n_entries, side, placement);
        return;
    default:
        if (side->tree_source != SOMEGRAPHS_ORDER_TREE) {
            write_positions(target, n_entries, positions);
            somegraphs_positions_order(n_entries, placement->lefts, placement->rights, placement->sizes, positions,
                                       groups_level, side->groups, subgroups_level, side->subgroups,
                                       reference_workspace, placement->order);
        }
        return;
    }
}

// Slant one side of the square entries, following the positions of the other side's final order.
static void reference_slant(unsigned index, bool is_pre_squared, const unsigned *other_order, unsigned *target) {
    unsigned n_spins[2];
    write_positions(other_order, N_SQUARE, positions);
    somegraphs_slant_f32(entries, N_SQUARE, N_SQUARE, index == ROWS ? SOMEGRAPHS_ROWS_SLANT : SOMEGRAPHS_COLUMNS_SLANT,
                         is_pre_squared, positions, (double *)reference_workspace, index == ROWS ? target : NULL,
                         index == ROWS ? NULL : target, n_spins);
}

// Whether an order source is the order of a tree (as is, or a tree-reorder).
static bool is_tree_order(enum somegraphs_order_source order_source) {
    switch (order_source) {
    case SOMEGRAPHS_GIVEN_TREE_ORDER:
    case SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER:
    case SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER:
    case SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER:
        return true;
    default:
        return false;
    }
}

// Whether a tree source and an order source may be combined (see the schema's `HeatmapSideConfiguration`).
static bool is_allowed(enum somegraphs_tree_source tree_source, enum somegraphs_order_source order_source) {
    switch (tree_source) {
    case SOMEGRAPHS_NO_TREE:
    case SOMEGRAPHS_ORDER_TREE:
        if (is_tree_order(order_source)) {
            return false;
        }
        return true;
    case SOMEGRAPHS_CLUSTERED_TREE:
        return order_source != SOMEGRAPHS_GIVEN_TREE_ORDER;
    case SOMEGRAPHS_GIVEN_TREE:
    case SOMEGRAPHS_SAME_TREE:
        return true;
    }
    return false; // UNTESTED
}

// Give a side of the square entries a tree: their average linkage clustering, in R's order.
static void give_tree(unsigned index) {
    struct somegraphs_heatmap_side average = sides[index];
    average.linkage = SOMEGRAPHS_AVERAGE_LINKAGE;
    reference_cluster(square_features(index), N_SQUARE, N_SQUARE, &average, &given_tree);
    somegraphs_r_compatible_order_f32(N_SQUARE, given_tree.lefts, given_tree.rights, given_tree.heights,
                                      given_tree.sizes, reference_workspace, given_tree.order);
    sides[index].given_lefts = given_tree.lefts;
    sides[index].given_rights = given_tree.rights;
    sides[index].given_heights = given_tree.heights;
    sides[index].given_sizes = given_tree.sizes;
    sides[index].given_tree_order = given_tree.order;
}

// The target of a side of the square entries, following the other side's expected final order. A tree order has none,
// and gets the entries' own order, which isn't used.
static const unsigned *square_target(unsigned index) {
    const struct somegraphs_heatmap_side *side = &sides[index];
    unsigned *target = targets[index];
    switch (side->order_source) {
    case SOMEGRAPHS_GIVEN_ORDER:
        return given_order;
    case SOMEGRAPHS_SLANTED_ORDER:
    case SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER:
        reference_slant(index, side->order_source == SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER, expected[1 - index].order,
                        target);
        return target;
    case SOMEGRAPHS_SAME_ORDER:
        return expected[1 - index].order;
    default:
        for (unsigned entry = 0; entry < N_SQUARE; entry += 1) {
            target[entry] = entry;
        }
        return target;
    }
}

// Whether a side's order is the other side's: it copies it, with no tree or with a copied tree.
static bool is_order_copied(const struct somegraphs_heatmap_side *side) {
    if (side->order_source != SOMEGRAPHS_SAME_ORDER) {
        return false;
    }
    if (side->tree_source == SOMEGRAPHS_NO_TREE) {
        return true;
    }
    return side->tree_source == SOMEGRAPHS_SAME_TREE;
}

// The expected placement of a side of the square entries, whose other side's expected placement is known.
static void expect_square_side(unsigned index) {
    const struct somegraphs_heatmap_side *side = &sides[index];
    const unsigned *target = square_target(index);
    struct placement *placement = &expected[index];
    const float *values = square_features(index);
    switch (side->tree_source) {
    case SOMEGRAPHS_NO_TREE:
        memcpy(placement->order, target, sizeof(unsigned) * N_SQUARE);
        return;
    case SOMEGRAPHS_GIVEN_TREE:
        *placement = given_tree;
        break;
    case SOMEGRAPHS_CLUSTERED_TREE:
        reference_cluster(values, N_SQUARE, N_SQUARE, side, placement);
        break;
    case SOMEGRAPHS_ORDER_TREE:
        reference_order_tree(values, N_SQUARE, N_SQUARE, side, target, placement);
        break;
    case SOMEGRAPHS_SAME_TREE:
        *placement = copied_tree;
        break;
    }
    reference_branches(values, N_SQUARE, N_SQUARE, side, target, placement);
}

// Place the square entries with a combination of a tree source and an order source on a side, against a clustered
// other side whose branches are ordered by Gruvaeus and Wainer, so a slant follows a reordered side.
static void check_sources(unsigned index, enum somegraphs_tree_source tree_source,
                          enum somegraphs_order_source order_source, uint32_t *state) {
    static const char *const TREE_NAMES[5] = {"NoTree", "GivenTree", "ClusteredTree", "OrderTree", "SameTree"};
    static const char *const ORDER_NAMES[9] = {
        "GivenTreeOrder", "BandedAntiRobinson", "GruvaeusWainer", "RCompatible", "GivenOrder", "EntryOrder",
        "Slanted",        "SlantedPreSquared",  "SameOrder",
    };
    unsigned other = 1 - index;
    char case_name[96];
    snprintf(case_name, sizeof(case_name), "Sources %s %s %s", index == ROWS ? "Rows" : "Columns",
             TREE_NAMES[tree_source], ORDER_NAMES[order_source]);
    fill_random(entries, N_SQUARE * N_SQUARE, state);
    reset_side(index, tree_source, order_source);
    reset_side(other, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    sides[index].given_order = given_order;
    if (tree_source == SOMEGRAPHS_GIVEN_TREE) {
        give_tree(index);
    }
    place_or_fail(case_name, N_SQUARE, N_SQUARE);

    reference_cluster(square_features(other), N_SQUARE, N_SQUARE, &sides[other], &expected[other]);
    reference_branches(square_features(other), N_SQUARE, N_SQUARE, &sides[other], targets[other], &expected[other]);
    copied_tree = expected[other];
    expect_square_side(index);
    check_expected(case_name, other, N_SQUARE);
    check_expected(case_name, index, N_SQUARE);

    if (is_order_copied(&sides[index]) &&
        memcmp(placed[index].order, placed[other].order, sizeof(unsigned) * N_SQUARE) != 0) {
        fail(case_name, "a copied order isn't the other side's order");
    }
    if (tree_source == SOMEGRAPHS_ORDER_TREE &&
        memcmp(placed[index].order, square_target(index), sizeof(unsigned) * N_SQUARE) != 0) {
        fail(case_name, "a tree around the target doesn't have the target as its order");
    }
}

// Every allowed combination of a tree source and an order source on either side (see `check_sources`).
static void test_sources(void) {
    uint32_t state = 1U;
    for (unsigned entry = 0; entry < N_SQUARE; entry += 1) {
        given_order[entry] = ((3 * entry) + 2) % N_SQUARE;
    }
    for (unsigned index = 0; index < 2; index += 1) {
        for (unsigned tree_source = SOMEGRAPHS_NO_TREE; tree_source <= SOMEGRAPHS_SAME_TREE; tree_source += 1) {
            for (unsigned order_source = SOMEGRAPHS_GIVEN_TREE_ORDER; order_source <= SOMEGRAPHS_SAME_ORDER;
                 order_source += 1) {
                if (is_allowed(tree_source, order_source)) {
                    check_sources(index, tree_source, order_source, &state);
                }
            }
        }
    }
}

// Clustering and slanting by `arrange_by` matrices: the rows' one is the rows by the features, and the columns' one is
// the features by the columns.
static void test_arrange_by(void) {
    uint32_t state = 2U;
    float transposed[MAX_VALUES];
    for (unsigned index = 0; index < 2; index += 1) {
        unsigned other = 1 - index;
        const char *case_name = index == ROWS ? "ArrangeBy Rows Clustered" : "ArrangeBy Columns Clustered";
        fill_random(entries, N_SQUARE * N_SQUARE, &state);
        fill_random(arrange_by, N_SQUARE * N_ARRANGE_BY_FEATURES, &state);
        reset_side(index, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
        reset_side(other, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
        sides[index].arrange_by = arrange_by;
        sides[index].n_arrange_by_features = N_ARRANGE_BY_FEATURES;
        sides[index].metric = SOMEGRAPHS_MANHATTAN_METRIC;
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        const float *values = arrange_by;
        if (index == COLUMNS) {
            transpose(arrange_by, N_ARRANGE_BY_FEATURES, N_SQUARE, transposed);
            values = transposed;
        }
        reference_cluster(values, N_SQUARE, N_ARRANGE_BY_FEATURES, &sides[index], &expected[index]);
        reference_branches(values, N_SQUARE, N_ARRANGE_BY_FEATURES, &sides[index], targets[index], &expected[index]);
        check_expected(case_name, index, N_SQUARE);

        case_name = index == ROWS ? "ArrangeBy Rows Slanted" : "ArrangeBy Columns Slanted";
        reset_side(index, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(other, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        sides[index].arrange_by = arrange_by;
        sides[index].n_arrange_by_features = N_ARRANGE_BY_FEATURES;
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        unsigned n_spins[2];
        somegraphs_slant_f32(arrange_by, index == ROWS ? N_SQUARE : N_ARRANGE_BY_FEATURES,
                             index == ROWS ? N_ARRANGE_BY_FEATURES : N_SQUARE,
                             index == ROWS ? SOMEGRAPHS_ROWS_SLANT : SOMEGRAPHS_COLUMNS_SLANT, false, NULL,
                             (double *)reference_workspace, index == ROWS ? expected[index].order : NULL,
                             index == ROWS ? NULL : expected[index].order, n_spins);
        // The other side slants the entries alone, following this side's order.
        reference_slant(other, false, expected[index].order, expected[other].order);
        check_expected(case_name, index, N_SQUARE);
        check_expected(case_name, other, N_SQUARE);
    }
}

// The rows without the hidden ones, or the columns without the hidden ones, of the entries.
static void remove_hidden(unsigned index, unsigned n_rows, unsigned n_columns, float *kept_entries) {
    unsigned kept_index = 0;
    for (unsigned row = 0; row < n_rows; row += 1) {
        for (unsigned column = 0; column < n_columns; column += 1) {
            if (masks[index][index == ROWS ? row : column]) {
                kept_entries[kept_index] = entries[(row * n_columns) + column];
                kept_index += 1;
            }
        }
    }
}

// The expected placement of a cut side, given the placement of its kept entries: their order, then the hidden entries,
// each joining the root at the height of the root.
static void expect_extended(unsigned index, unsigned n_entries, const struct placement *kept_placement, bool has_tree) {
    unsigned kept_entries[MAX_ENTRIES];
    unsigned n_kept = 0;
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        if (masks[index][entry]) {
            kept_entries[n_kept] = entry;
            n_kept += 1;
        }
    }
    struct placement *placement = &expected[index];
    float top_height = 0.0F;
    unsigned root = kept_entries[kept_placement->order[0]];
    for (unsigned merge = 0; has_tree && merge + 1 < n_kept; merge += 1) {
        unsigned nodes[2] = {kept_placement->lefts[merge], kept_placement->rights[merge]};
        for (unsigned node_index = 0; node_index < 2; node_index += 1) {
            unsigned node = nodes[node_index];
            nodes[node_index] = node < n_kept ? kept_entries[node] : node - n_kept + n_entries;
        }
        placement->lefts[merge] = nodes[0];
        placement->rights[merge] = nodes[1];
        placement->heights[merge] = kept_placement->heights[merge];
        placement->sizes[merge] = kept_placement->sizes[merge];
        top_height = kept_placement->heights[merge] > top_height ? kept_placement->heights[merge] : top_height;
        root = n_entries + merge;
    }
    for (unsigned position = 0; position < n_kept; position += 1) {
        placement->order[position] = kept_entries[kept_placement->order[position]];
    }
    unsigned position = n_kept;
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        if (!masks[index][entry]) {
            placement->order[position] = entry;
            if (has_tree) {
                placement->lefts[position - 1] = root;
                placement->rights[position - 1] = entry;
                placement->heights[position - 1] = top_height;
                placement->sizes[position - 1] = position + 1;
                root = n_entries + position - 1;
            }
            position += 1;
        }
    }
}

// The sources of the sides of a masks case.
struct masked_sources {
    const char *name;
    enum somegraphs_tree_source tree_sources[2];
    enum somegraphs_order_source order_sources[2];
};

// Place a heatmap of 7 rows by 6 columns, some of whose rows (or columns) are hidden, by the sources of a masks case.
// Hidden entries which take part change nothing. Hidden entries which don't take part are left out of their side's
// placement, and out of the other side's data: the placement is that of the heatmap without them, extended to them.
static void check_masks(const struct masked_sources *sources, unsigned index, uint32_t *state) {
    static const unsigned HIDDEN[3] = {1, 4, 5};
    const unsigned n_rows = 7;
    const unsigned n_columns = 6;
    unsigned other = 1 - index;
    unsigned n_entries = index == ROWS ? n_rows : n_columns;
    unsigned n_hidden = index == ROWS ? 3 : 2;
    const char *side_name = index == ROWS ? "Rows" : "Columns";
    float kept_entries[MAX_VALUES];
    struct placement whole[2];
    struct placement kept_placements[2];
    char case_name[96];
    fill_random(entries, n_rows * n_columns, state);
    for (unsigned side_index = 0; side_index < 2; side_index += 1) {
        reset_side(side_index, sources->tree_sources[side_index], sources->order_sources[side_index]);
    }
    snprintf(case_name, sizeof(case_name), "Masks %s %s Whole", sources->name, side_name);
    place_or_fail(case_name, n_rows, n_columns);
    memcpy(whole, placed, sizeof(whole));

    hide(index, n_entries, n_hidden, HIDDEN);
    sides[index].is_hidden_included = true;
    snprintf(case_name, sizeof(case_name), "Masks %s %s Included", sources->name, side_name);
    place_or_fail(case_name, n_rows, n_columns);
    memcpy(expected, whole, sizeof(whole));
    check_expected(case_name, ROWS, n_rows);
    check_expected(case_name, COLUMNS, n_columns);

    remove_hidden(index, n_rows, n_columns, kept_entries);
    memcpy(features, entries, sizeof(float) * n_rows * n_columns);
    memcpy(entries, kept_entries, sizeof(float) * n_rows * n_columns);
    sides[index].mask = NULL;
    snprintf(case_name, sizeof(case_name), "Masks %s %s Removed", sources->name, side_name);
    place_or_fail(case_name, index == ROWS ? n_rows - n_hidden : n_rows,
                  index == ROWS ? n_columns : n_columns - n_hidden);
    memcpy(kept_placements, placed, sizeof(kept_placements));
    memcpy(entries, features, sizeof(float) * n_rows * n_columns);

    hide(index, n_entries, n_hidden, HIDDEN);
    snprintf(case_name, sizeof(case_name), "Masks %s %s Excluded", sources->name, side_name);
    place_or_fail(case_name, n_rows, n_columns);
    expected[other] = kept_placements[other];
    expect_extended(index, n_entries, &kept_placements[index], sides[index].tree_source != SOMEGRAPHS_NO_TREE);
    check_expected(case_name, ROWS, n_rows);
    check_expected(case_name, COLUMNS, n_columns);
}

// The masks of either side, with each case of sources (see `check_masks`).
static void test_masks(void) {
    static const struct masked_sources CASES[4] = {
        {
            .name = "ClusteredBoth",
            .tree_sources = {SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_CLUSTERED_TREE},
            .order_sources = {SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER, SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER},
        },
        {
            .name = "SlantedFollowsClustered",
            .tree_sources = {SOMEGRAPHS_ORDER_TREE, SOMEGRAPHS_CLUSTERED_TREE},
            .order_sources = {SOMEGRAPHS_SLANTED_ORDER, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER},
        },
        {
            .name = "JointSlant",
            .tree_sources = {SOMEGRAPHS_NO_TREE, SOMEGRAPHS_NO_TREE},
            .order_sources = {SOMEGRAPHS_SLANTED_ORDER, SOMEGRAPHS_SLANTED_ORDER},
        },
        {
            .name = "ClusteredToSlant",
            .tree_sources = {SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_NO_TREE},
            .order_sources = {SOMEGRAPHS_ENTRY_ORDER, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER},
        },
    };
    uint32_t state = 3U;
    for (unsigned case_index = 0; case_index < 4; case_index += 1) {
        for (unsigned index = 0; index < 2; index += 1) {
            check_masks(&CASES[case_index], index, &state);
        }
    }
}

// A given order without a tree isn't moved by hiding, but the hidden entries still leave the other side's data. A
// given tree is never cut. A tree around a given order puts the hidden entries last. A single kept entry is the root
// which the hidden entries join, at the height 0.
static void test_masked_given(void) {
    static const unsigned HIDDEN[2] = {0, 3};
    uint32_t state = 4U;
    float kept_entries[MAX_VALUES];
    struct placement whole[2];
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned entry = 0; entry < N_SQUARE; entry += 1) {
        given_order[entry] = N_SQUARE - 1 - entry;
    }

    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_GIVEN_ORDER);
    reset_side(COLUMNS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    sides[ROWS].given_order = given_order;
    hide(ROWS, N_SQUARE, 2, HIDDEN);
    remove_hidden(ROWS, N_SQUARE, N_SQUARE, kept_entries);
    memcpy(features, entries, sizeof(entries));
    memcpy(entries, kept_entries, sizeof(float) * (N_SQUARE - 2) * N_SQUARE);
    sides[ROWS].mask = NULL;
    sides[ROWS].order_source = SOMEGRAPHS_ENTRY_ORDER;
    place_or_fail("MaskedGiven Removed", N_SQUARE - 2, N_SQUARE);
    expected[COLUMNS] = placed[COLUMNS];
    memcpy(entries, features, sizeof(entries));
    hide(ROWS, N_SQUARE, 2, HIDDEN);
    sides[ROWS].order_source = SOMEGRAPHS_GIVEN_ORDER;
    place_or_fail("MaskedGiven Order", N_SQUARE, N_SQUARE);
    memcpy(expected[ROWS].order, given_order, sizeof(unsigned) * N_SQUARE);
    check_expected("MaskedGiven Order", ROWS, N_SQUARE);
    check_expected("MaskedGiven Order", COLUMNS, N_SQUARE);

    reset_side(ROWS, SOMEGRAPHS_ORDER_TREE, SOMEGRAPHS_GIVEN_ORDER);
    sides[ROWS].given_order = given_order;
    hide(ROWS, N_SQUARE, 2, HIDDEN);
    place_or_fail("MaskedGiven OrderTree", N_SQUARE, N_SQUARE);
    static const unsigned TREE_ORDER[N_SQUARE] = {6, 5, 4, 2, 1, 0, 3};
    if (memcmp(placed[ROWS].order, TREE_ORDER, sizeof(TREE_ORDER)) != 0) {
        fail("MaskedGiven OrderTree", "the order isn't the given one, then the hidden rows");
    }

    reset_side(ROWS, SOMEGRAPHS_GIVEN_TREE, SOMEGRAPHS_GIVEN_TREE_ORDER);
    give_tree(ROWS);
    place_or_fail("MaskedGiven Tree Whole", N_SQUARE, N_SQUARE);
    memcpy(whole, placed, sizeof(whole));
    hide(ROWS, N_SQUARE, 2, HIDDEN);
    place_or_fail("MaskedGiven Tree", N_SQUARE, N_SQUARE);
    memcpy(expected, whole, sizeof(whole));
    check_expected("MaskedGiven Tree", ROWS, N_SQUARE);
    check_expected("MaskedGiven Tree", COLUMNS, N_SQUARE);

    static const unsigned ALL_BUT_ONE[N_SQUARE - 1] = {0, 1, 2, 4, 5, 6};
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER);
    hide(ROWS, N_SQUARE, N_SQUARE - 1, ALL_BUT_ONE);
    place_or_fail("MaskedGiven OneKept", N_SQUARE, N_SQUARE);
    static const unsigned ONE_KEPT_ORDER[N_SQUARE] = {3, 0, 1, 2, 4, 5, 6};
    static const unsigned ONE_KEPT_LEFTS[N_SQUARE - 1] = {3, 7, 8, 9, 10, 11};
    struct placement *one_kept = &expected[ROWS];
    memcpy(one_kept->order, ONE_KEPT_ORDER, sizeof(ONE_KEPT_ORDER));
    memcpy(one_kept->lefts, ONE_KEPT_LEFTS, sizeof(ONE_KEPT_LEFTS));
    for (unsigned merge = 0; merge + 1 < N_SQUARE; merge += 1) {
        one_kept->rights[merge] = ONE_KEPT_ORDER[merge + 1];
        one_kept->heights[merge] = 0.0F;
        one_kept->sizes[merge] = merge + 2;
    }
    check_expected("MaskedGiven OneKept", ROWS, N_SQUARE);
}

// The kept indices of an order of all the entries of a side, without its hidden ones, in that order.
static void restrict_to_kept(unsigned index, unsigned n_entries, const unsigned *order, unsigned *kept_order) {
    unsigned kept_index_of[MAX_ENTRIES];
    unsigned n_kept = 0;
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        kept_index_of[entry] = n_kept;
        n_kept += masks[index][entry] ? 1 : 0;
    }
    unsigned kept_position = 0;
    for (unsigned position = 0; position < n_entries; position += 1) {
        if (masks[index][order[position]]) {
            kept_order[kept_position] = kept_index_of[order[position]];
            kept_position += 1;
        }
    }
}

// The sources of the rows, which copy the columns, and of the columns, in a masks case of copies.
struct copy_sources {
    const char *name;
    enum somegraphs_tree_source tree_source;
    enum somegraphs_order_source order_source;
    enum somegraphs_tree_source copied_tree_source;
    enum somegraphs_order_source copied_order_source;
};

// Set the rows to copy the columns of the square entries, by the sources of a masks case of copies.
static void reset_copy(const struct copy_sources *sources) {
    reset_side(ROWS, sources->tree_source, sources->order_source);
    reset_side(COLUMNS, sources->copied_tree_source, sources->copied_order_source);
    sides[ROWS].given_order = given_order;
    if (sources->tree_source == SOMEGRAPHS_GIVEN_TREE) {
        give_tree(ROWS);
    }
}

// Place the square entries, whose rows copy the columns, with the columns' hidden entries left out. The rows' own mask
// is set too, and changes nothing. The rows are cut by the columns' mask: the placement is that of the heatmap without
// the hidden entries on both sides, extended to them. Only a given tree of the rows isn't cut: it keeps all the rows,
// and is ordered toward the columns' final order.
static void check_masked_copy(const struct copy_sources *sources) {
    static const unsigned HIDDEN[2] = {0, 5};
    static const unsigned OWN_HIDDEN[1] = {2};
    const unsigned n_kept = N_SQUARE - 2;
    bool is_given_tree = sources->tree_source == SOMEGRAPHS_GIVEN_TREE;
    float all_entries[MAX_VALUES];
    float kept_entries[MAX_VALUES];
    unsigned kept_given_order[MAX_ENTRIES];
    struct placement kept_placements[2];
    char case_name[64];
    memcpy(all_entries, entries, sizeof(float) * N_SQUARE * N_SQUARE);
    hide(ROWS, N_SQUARE, 2, HIDDEN);
    hide(COLUMNS, N_SQUARE, 2, HIDDEN);
    remove_hidden(ROWS, N_SQUARE, N_SQUARE, kept_entries);
    memcpy(entries, kept_entries, sizeof(float) * n_kept * N_SQUARE);
    remove_hidden(COLUMNS, n_kept, N_SQUARE, kept_entries);
    memcpy(entries, kept_entries, sizeof(float) * n_kept * n_kept);
    if (is_given_tree) {
        reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SAME_ORDER);
    } else {
        restrict_to_kept(ROWS, N_SQUARE, given_order, kept_given_order);
        sides[ROWS].given_order = kept_given_order;
        sides[ROWS].mask = NULL;
    }
    sides[COLUMNS].mask = NULL;
    snprintf(case_name, sizeof(case_name), "MaskedSame %s Removed", sources->name);
    place_or_fail(case_name, n_kept, n_kept);
    memcpy(kept_placements, placed, sizeof(kept_placements));
    memcpy(entries, all_entries, sizeof(float) * N_SQUARE * N_SQUARE);

    reset_copy(sources);
    expect_extended(COLUMNS, N_SQUARE, &kept_placements[COLUMNS], sources->copied_tree_source != SOMEGRAPHS_NO_TREE);
    if (is_given_tree) {
        expected[ROWS] = given_tree;
        reference_branches(square_features(ROWS), N_SQUARE, N_SQUARE, &sides[ROWS], expected[COLUMNS].order,
                           &expected[ROWS]);
    } else {
        expect_extended(ROWS, N_SQUARE, &kept_placements[ROWS], sources->tree_source != SOMEGRAPHS_NO_TREE);
    }
    hide(ROWS, N_SQUARE, 1, OWN_HIDDEN);
    hide(COLUMNS, N_SQUARE, 2, HIDDEN);
    snprintf(case_name, sizeof(case_name), "MaskedSame %s Excluded", sources->name);
    place_or_fail(case_name, N_SQUARE, N_SQUARE);
    check_expected(case_name, ROWS, N_SQUARE);
    check_expected(case_name, COLUMNS, N_SQUARE);
}

// The number of masks cases of copies.
#define N_COPY_CASES 9

// A side which copies the other side takes the other side's mask and choice, not its own (see `check_masked_copy`).
static void test_masked_same(void) {
    static const struct copy_sources CASES[N_COPY_CASES] = {
        {
            .name = "Order",
            .tree_source = SOMEGRAPHS_NO_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "Tree",
            .tree_source = SOMEGRAPHS_SAME_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "TreeGivenOrder",
            .tree_source = SOMEGRAPHS_SAME_TREE,
            .order_source = SOMEGRAPHS_GIVEN_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "Clustered",
            .tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "OrderTree",
            .tree_source = SOMEGRAPHS_ORDER_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "GivenTree",
            .tree_source = SOMEGRAPHS_GIVEN_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .copied_order_source = SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER,
        },
        {
            .name = "SlantOrder",
            .tree_source = SOMEGRAPHS_NO_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_NO_TREE,
            .copied_order_source = SOMEGRAPHS_SLANTED_ORDER,
        },
        {
            .name = "SlantClustered",
            .tree_source = SOMEGRAPHS_CLUSTERED_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_NO_TREE,
            .copied_order_source = SOMEGRAPHS_SLANTED_ORDER,
        },
        {
            .name = "SlantGivenTree",
            .tree_source = SOMEGRAPHS_GIVEN_TREE,
            .order_source = SOMEGRAPHS_SAME_ORDER,
            .copied_tree_source = SOMEGRAPHS_NO_TREE,
            .copied_order_source = SOMEGRAPHS_SLANTED_ORDER,
        },
    };
    static const unsigned OWN_HIDDEN[1] = {2};
    uint32_t state = 5U;
    struct placement whole[2];
    char case_name[64];
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned entry = 0; entry < N_SQUARE; entry += 1) {
        given_order[entry] = ((3 * entry) + 2) % N_SQUARE;
    }
    for (unsigned case_index = 0; case_index < N_COPY_CASES; case_index += 1) {
        const struct copy_sources *sources = &CASES[case_index];
        reset_copy(sources);
        snprintf(case_name, sizeof(case_name), "MaskedSame %s Whole", sources->name);
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        memcpy(whole, placed, sizeof(whole));
        hide(ROWS, N_SQUARE, 1, OWN_HIDDEN);
        snprintf(case_name, sizeof(case_name), "MaskedSame %s Own", sources->name);
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        memcpy(expected, whole, sizeof(whole));
        check_expected(case_name, ROWS, N_SQUARE);
        check_expected(case_name, COLUMNS, N_SQUARE);
        check_masked_copy(sources);
    }
}

// The number of rows and of columns of the heatmaps of the groups tests.
#define N_GROUPED_ROWS 12
#define N_GROUPED_COLUMNS 5

// Check that the numbered level of the rows is in the order of its codes: the groups, or the subgroups within each
// group.
static void check_numbered_level(const char *case_name, bool are_groups_numbered) {
    for (unsigned position = 1; position < N_GROUPED_ROWS; position += 1) {
        unsigned entry = placed[ROWS].order[position];
        unsigned previous = placed[ROWS].order[position - 1];
        if (are_groups_numbered ? groups[entry] < groups[previous]
                                : groups[entry] == groups[previous] && subgroups[entry] < subgroups[previous]) {
            fail(case_name, "a numbered level isn't in the order of its codes");
        }
    }
}

// Check the placement of the rows without the hidden ones: their codes and their positions in the given order are left
// out. This compacts the codes of the levels.
static void check_hidden_levels(const char *case_name) {
    float kept_entries[MAX_VALUES];
    unsigned kept_index_of[MAX_ENTRIES];
    unsigned kept_order[MAX_ENTRIES];
    unsigned n_kept = 0;
    remove_hidden(ROWS, N_GROUPED_ROWS, N_GROUPED_COLUMNS, kept_entries);
    for (unsigned entry = 0; entry < N_GROUPED_ROWS; entry += 1) {
        kept_index_of[entry] = n_kept;
        if (masks[ROWS][entry]) {
            groups[n_kept] = groups[entry];
            subgroups[n_kept] = subgroups[entry];
            n_kept += 1;
        }
    }
    unsigned kept_position = 0;
    for (unsigned position = 0; position < N_GROUPED_ROWS; position += 1) {
        if (masks[ROWS][given_order[position]]) {
            kept_order[kept_position] = kept_index_of[given_order[position]];
            kept_position += 1;
        }
    }
    struct placement kept_placement;
    reference_cluster(kept_entries, n_kept, N_GROUPED_COLUMNS, &sides[ROWS], &kept_placement);
    reference_branches(kept_entries, n_kept, N_GROUPED_COLUMNS, &sides[ROWS], kept_order, &kept_placement);
    expect_extended(ROWS, N_GROUPED_ROWS, &kept_placement, true);
    check_expected(case_name, ROWS, N_GROUPED_ROWS);
}

// Groups and subgroups of a clustered side, with a target or a tree-reorder: numbered levels come in the order of
// their codes. Hidden entries leave the levels too.
static void test_groups(void) {
    static const char *const CASE_NAMES[4] = {
        "Groups NumberedTarget",
        "Groups NumberedReorder",
        "Groups NamedTarget",
        "Groups NamedReorder",
    };
    static const unsigned HIDDEN[2] = {2, 9};
    uint32_t state = 6U;
    for (unsigned case_index = 0; case_index < 4; case_index += 1) {
        bool is_targeted = case_index % 2 == 0;
        bool are_groups_numbered = case_index < 2;
        const char *case_name = CASE_NAMES[case_index];
        fill_random(entries, N_GROUPED_ROWS * N_GROUPED_COLUMNS, &state);
        for (unsigned entry = 0; entry < N_GROUPED_ROWS; entry += 1) {
            groups[entry] = are_groups_numbered ? 4 - (3 * (int)(entry % 3)) : (int)(entry % 3);
            subgroups[entry] = (int)((entry / 3) % 2);
            given_order[entry] = (entry * 5) % N_GROUPED_ROWS;
        }
        reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE,
                   is_targeted ? SOMEGRAPHS_GIVEN_ORDER : SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
        sides[ROWS].given_order = given_order;
        sides[ROWS].groups_level = are_groups_numbered ? SOMEGRAPHS_NUMBERED_LEVEL : SOMEGRAPHS_NAMED_LEVEL;
        sides[ROWS].groups = groups;
        sides[ROWS].subgroups_level = are_groups_numbered ? SOMEGRAPHS_NAMED_LEVEL : SOMEGRAPHS_NUMBERED_LEVEL;
        sides[ROWS].subgroups = subgroups;
        place_or_fail(case_name, N_GROUPED_ROWS, N_GROUPED_COLUMNS);
        reference_cluster(entries, N_GROUPED_ROWS, N_GROUPED_COLUMNS, &sides[ROWS], &expected[ROWS]);
        reference_branches(entries, N_GROUPED_ROWS, N_GROUPED_COLUMNS, &sides[ROWS], given_order, &expected[ROWS]);
        check_expected(case_name, ROWS, N_GROUPED_ROWS);
        check_numbered_level(case_name, are_groups_numbered);

        hide(ROWS, N_GROUPED_ROWS, 2, HIDDEN);
        place_or_fail(case_name, N_GROUPED_ROWS, N_GROUPED_COLUMNS);
        check_hidden_levels(case_name);
    }
}

// The numbered groups of a clustered side keep the order of their codes in its Gruvaeus-Wainer order. These rows are
// those of SomeGraphs.jl's subgroups gaps heatmap: pairs of rows on a line, in 6 named subgroups, 3 in each of 2
// numbered groups (numbered 2, then 1). Every merge of the subgroups ties (an exact tie of their Ward distances), so
// the trees of the subgroups are joined by the tie rule. The order is that of the steps of Slanter's `:optimal` (with
// Slanter 00578c5) applied to our tree: R's order, the numbered groups, then Gruvaeus and Wainer. Slanter's clustering
// breaks the ties of the second group by another rule, so the order of SomeGraphs.jl differs.
static void test_numbered_reorder(void) {
    static const unsigned EXPECTED_ORDER[N_GROUPED_ROWS] = {7, 6, 8, 9, 11, 10, 4, 5, 3, 2, 0, 1};
    for (unsigned row = 0; row < N_GROUPED_ROWS; row += 1) {
        unsigned pair = row / 2;
        double value = 1.0 + (double)(row % 2) + (0.01 * (double)pair);
        entries[(size_t)2 * row] = (float)value;
        entries[((size_t)2 * row) + 1] = (float)(value * 2.0);
        groups[row] = row < N_GROUPED_ROWS / 2 ? 1 : 0;
        subgroups[row] = (int)pair;
    }
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    sides[ROWS].groups_level = SOMEGRAPHS_NUMBERED_LEVEL;
    sides[ROWS].groups = groups;
    sides[ROWS].subgroups_level = SOMEGRAPHS_NAMED_LEVEL;
    sides[ROWS].subgroups = subgroups;
    place_or_fail("NumberedReorder SubgroupsGaps", N_GROUPED_ROWS, 2);
    if (memcmp(placed[ROWS].order, EXPECTED_ORDER, sizeof(EXPECTED_ORDER)) != 0) {
        fail("NumberedReorder SubgroupsGaps", "the order isn't Slanter's");
    }
}

// A Gruvaeus-Wainer order starts from R's order, as Slanter's `:optimal` does (with Slanter 777c056). These are
// Slanter's cases, with each point a row. The points 0, 2, 10 and 11 by single linkage are the tree ((0, 1), (2, 3)).
// Its lower merge (2, 3) starts first. The nearest ends of its nodes are 2 and 1, so both nodes are reversed. The
// points (0, 0), (1, 0), (-1.5, 0) and (-0.5, 5) by Ward's linkage are the tree (((0, 1), 2), 3). R's order puts each
// leaf before the node it joins, and Gruvaeus and Wainer keep this order.
static void test_gruvaeus_wainer_start(void) {
    static const float LINE_POINTS[4] = {0.0F, 2.0F, 10.0F, 11.0F};
    static const unsigned LINE_ORDER[4] = {3, 2, 1, 0};
    static const float PLANE_POINTS[8] = {0.0F, 0.0F, 1.0F, 0.0F, -1.5F, 0.0F, -0.5F, 5.0F};
    static const unsigned PLANE_ORDER[4] = {3, 2, 0, 1};
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    sides[ROWS].linkage = SOMEGRAPHS_SINGLE_LINKAGE;
    memcpy(entries, LINE_POINTS, sizeof(LINE_POINTS));
    place_or_fail("GruvaeusWainerStart Line", 4, 1);
    if (memcmp(placed[ROWS].order, LINE_ORDER, sizeof(LINE_ORDER)) != 0) {
        fail("GruvaeusWainerStart Line", "the order isn't Slanter's");
    }

    sides[ROWS].linkage = SOMEGRAPHS_WARD_LINKAGE;
    memcpy(entries, PLANE_POINTS, sizeof(PLANE_POINTS));
    place_or_fail("GruvaeusWainerStart Plane", 4, 2);
    if (memcmp(placed[ROWS].order, PLANE_ORDER, sizeof(PLANE_ORDER)) != 0) {
        fail("GruvaeusWainerStart Plane", "the order isn't Slanter's");
    }
}

// Both sides slanting the entries with the same weights slant them in one call. A side whose other side copies its
// order slants them in the same mode. A slant of an `arrange_by` matrix is alone, and the entries' slant of the other
// side follows it. A clustered side slanted toward its target follows the final order of a side copying its tree.
static void test_slants(void) {
    uint32_t state = 7U;
    unsigned n_spins[2];
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned order_source = SOMEGRAPHS_SLANTED_ORDER; order_source <= SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER;
         order_source += 1) {
        bool is_pre_squared = order_source == SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER;
        const char *case_name = is_pre_squared ? "Slants JointPreSquared" : "Slants Joint";
        reset_side(ROWS, SOMEGRAPHS_NO_TREE, order_source);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, order_source);
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        somegraphs_slant_f32(entries, N_SQUARE, N_SQUARE, SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT, is_pre_squared, NULL,
                             (double *)reference_workspace, expected[ROWS].order, expected[COLUMNS].order, n_spins);
        check_expected(case_name, ROWS, N_SQUARE);
        check_expected(case_name, COLUMNS, N_SQUARE);
    }

    for (unsigned index = 0; index < 2; index += 1) {
        unsigned other = 1 - index;
        const char *case_name = index == ROWS ? "Slants SameRows" : "Slants SameColumns";
        reset_side(index, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(other, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SAME_ORDER);
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        somegraphs_slant_f32(entries, N_SQUARE, N_SQUARE, SOMEGRAPHS_SAME_SLANT, false, NULL,
                             (double *)reference_workspace, expected[index].order, NULL, n_spins);
        expected[other] = expected[index];
        check_expected(case_name, ROWS, N_SQUARE);
        check_expected(case_name, COLUMNS, N_SQUARE);

        case_name = index == ROWS ? "Slants MixedRows" : "Slants MixedColumns";
        fill_random(arrange_by, N_SQUARE * N_ARRANGE_BY_FEATURES, &state);
        reset_side(index, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(other, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER);
        sides[other].arrange_by = arrange_by;
        sides[other].n_arrange_by_features = N_ARRANGE_BY_FEATURES;
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        somegraphs_slant_f32(arrange_by, other == ROWS ? N_SQUARE : N_ARRANGE_BY_FEATURES,
                             other == ROWS ? N_ARRANGE_BY_FEATURES : N_SQUARE,
                             other == ROWS ? SOMEGRAPHS_ROWS_SLANT : SOMEGRAPHS_COLUMNS_SLANT, true, NULL,
                             (double *)reference_workspace, other == ROWS ? expected[other].order : NULL,
                             other == ROWS ? NULL : expected[other].order, n_spins);
        reference_slant(index, false, expected[other].order, expected[index].order);
        check_expected(case_name, ROWS, N_SQUARE);
        check_expected(case_name, COLUMNS, N_SQUARE);

        case_name = index == ROWS ? "Slants CopiedTreeRows" : "Slants CopiedTreeColumns";
        for (unsigned entry = 0; entry < N_SQUARE; entry += 1) {
            given_order[entry] = (entry * 4) % N_SQUARE;
        }
        reset_side(index, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(other, SOMEGRAPHS_SAME_TREE, SOMEGRAPHS_GIVEN_ORDER);
        sides[other].given_order = given_order;
        place_or_fail(case_name, N_SQUARE, N_SQUARE);
        reference_cluster(square_features(index), N_SQUARE, N_SQUARE, &sides[index], &copied_tree);
        expected[other] = copied_tree;
        reference_branches(square_features(other), N_SQUARE, N_SQUARE, &sides[other], given_order, &expected[other]);
        expected[index] = copied_tree;
        reference_slant(index, false, expected[other].order, targets[index]);
        reference_branches(square_features(index), N_SQUARE, N_SQUARE, &sides[index], targets[index], &expected[index]);
        check_expected(case_name, ROWS, N_SQUARE);
        check_expected(case_name, COLUMNS, N_SQUARE);
    }
}

// Check that a placement fails, of a kind, on a side, at an index.
static void check_failure(const char *case_name, unsigned n_rows, unsigned n_columns,
                          enum somegraphs_placement_failure kind, unsigned index, unsigned original_index) {
    if (place(case_name, n_rows, n_columns) != kind || failure_where[0] != index ||
        failure_where[1] != original_index) {
        fail(case_name, "not the expected failure");
    }
}

// Whether a merge of a side's tree joins 2 entries at the height 0.
static bool has_flat_merge(unsigned index, unsigned n_entries, unsigned entry, unsigned other_entry) {
    const struct placement *placement = &placed[index];
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left = placement->lefts[merge];
        unsigned right = placement->rights[merge];
        if (((left == entry && right == other_entry) || (left == other_entry && right == entry)) &&
            placement->heights[merge] == 0.0F) {
            return true;
        }
    }
    return false;
}

// The flat entries of a side (constant for the correlation, all zeros for the cosine) are at distance 0 from each
// other, so a clustered side merges them at the height 0. A tree around a target and a tree-reorder use them too.
// Whether an entry is flat depends only on the kept entries of the other side.
static void test_flat_entries(void) {
    static const unsigned HIDDEN[2] = {0, 1};
    uint32_t state = 9U;
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned column = 0; column < N_SQUARE; column += 1) {
        entries[(2 * N_SQUARE) + column] = 0.5F;
        entries[(5 * N_SQUARE) + column] = 0.75F;
    }
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    sides[ROWS].metric = SOMEGRAPHS_CORRELATION_METRIC;
    place_or_fail("Flat ConstantRows", N_SQUARE, N_SQUARE);
    if (!has_flat_merge(ROWS, N_SQUARE, 2, 5)) {
        fail("Flat ConstantRows", "the constant rows aren't merged at the height 0");
    }

    reset_side(ROWS, SOMEGRAPHS_ORDER_TREE, SOMEGRAPHS_ENTRY_ORDER);
    sides[ROWS].metric = SOMEGRAPHS_CORRELATION_METRIC;
    place_or_fail("Flat ConstantRowsAroundTarget", N_SQUARE, N_SQUARE);

    reset_side(ROWS, SOMEGRAPHS_GIVEN_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    give_tree(ROWS);
    sides[ROWS].metric = SOMEGRAPHS_CORRELATION_METRIC;
    place_or_fail("Flat ConstantRowsReorder", N_SQUARE, N_SQUARE);

    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned row = 0; row < N_SQUARE; row += 1) {
        entries[(row * N_SQUARE) + 3] = 0.0F;
        entries[(row * N_SQUARE) + 6] = 0.0F;
    }
    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    reset_side(COLUMNS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER);
    sides[COLUMNS].metric = SOMEGRAPHS_COSINE_METRIC;
    place_or_fail("Flat ZeroColumns", N_SQUARE, N_SQUARE);
    if (!has_flat_merge(COLUMNS, N_SQUARE, 3, 6)) {
        fail("Flat ZeroColumns", "the all-zero columns aren't merged at the height 0");
    }

    // The rows 1 and 4 are constant only without the hidden columns 0 and 1.
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    for (unsigned column = 2; column < N_SQUARE; column += 1) {
        entries[(1 * N_SQUARE) + column] = 0.25F;
        entries[(4 * N_SQUARE) + column] = 0.5F;
    }
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    sides[ROWS].metric = SOMEGRAPHS_CORRELATION_METRIC;
    hide(COLUMNS, N_SQUARE, 2, HIDDEN);
    sides[COLUMNS].is_hidden_included = true;
    place_or_fail("Flat ConstantShownRowsIncluded", N_SQUARE, N_SQUARE);
    if (has_flat_merge(ROWS, N_SQUARE, 1, 4)) {
        fail("Flat ConstantShownRowsIncluded", "rows which aren't constant are merged at the height 0");
    }
    sides[COLUMNS].is_hidden_included = false;
    place_or_fail("Flat ConstantShownRows", N_SQUARE, N_SQUARE);
    if (!has_flat_merge(ROWS, N_SQUARE, 1, 4)) {
        fail("Flat ConstantShownRows", "the rows constant over the shown columns aren't merged at the height 0");
    }
}

// The failures: a negative pre-squared weight of each slant, at its index among all the entries.
static void test_failures(void) {
    static const unsigned HIDDEN[1] = {0};
    uint32_t state = 8U;

    // A negative weight at row 2, column 3 of the entries, and at the same place of the `arrange_by` matrices.
    fill_random(entries, N_SQUARE * N_SQUARE, &state);
    fill_random(arrange_by, N_SQUARE * N_ARRANGE_BY_FEATURES, &state);
    entries[(2 * N_SQUARE) + 3] = -1.0F;
    for (unsigned case_index = 0; case_index < 2; case_index += 1) {
        bool is_joint = case_index == 1;
        reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE,
                   is_joint ? SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER : SOMEGRAPHS_ENTRY_ORDER);
        hide(ROWS, N_SQUARE, 1, HIDDEN);
        check_failure(is_joint ? "Failures NegativeJoint" : "Failures NegativeRows", N_SQUARE, N_SQUARE,
                      SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE, ROWS, (2 * N_SQUARE) + 3);
    }
    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_GIVEN_ORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER);
    sides[ROWS].given_order = given_order;
    hide(ROWS, N_SQUARE, 1, HIDDEN);
    check_failure("Failures NegativeColumns", N_SQUARE, N_SQUARE, SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE, COLUMNS,
                  (2 * N_SQUARE) + 3);
    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SAME_ORDER);
    check_failure("Failures NegativeSame", N_SQUARE, N_SQUARE, SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE, ROWS,
                  (2 * N_SQUARE) + 3);

    entries[(2 * N_SQUARE) + 3] = 1.0F;
    for (unsigned index = 0; index < 2; index += 1) {
        unsigned n_columns = index == ROWS ? N_ARRANGE_BY_FEATURES : N_SQUARE;
        arrange_by[(2 * n_columns) + 1] = -1.0F;
        reset_side(index, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER);
        reset_side(1 - index, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
        sides[index].arrange_by = arrange_by;
        sides[index].n_arrange_by_features = N_ARRANGE_BY_FEATURES;
        hide(index, N_SQUARE, 1, HIDDEN);
        check_failure(index == ROWS ? "Failures NegativeRowsArrangeBy" : "Failures NegativeColumnsArrangeBy", N_SQUARE,
                      N_SQUARE, SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE, index, (2 * n_columns) + 1);
        arrange_by[(2 * n_columns) + 1] = 1.0F;
    }
}

// The workspace of a clustered side grows with the square of its entries, so a huge side needs more than 4 GiB, while
// slanted and given orders need a workspace which grows only with the entries.
static void test_huge_sides(void) {
    const unsigned n_rows = 40000;
    const unsigned n_columns = 10;
    unsigned n_placed[2];
    reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
    reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
    uint64_t size = somegraphs_heatmap_workspace_size(n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], n_placed);
    if (size < (uint64_t)n_rows * n_rows * sizeof(float) || n_placed[ROWS] != n_rows ||
        n_placed[COLUMNS] != n_columns) {
        fail("HugeSides Clustered", "the workspace is smaller than the distances");
    }
    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
    size = somegraphs_heatmap_workspace_size(n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], n_placed);
    if (size > ((uint64_t)n_rows * (n_columns + 16)) * sizeof(double)) {
        fail("HugeSides Slanted", "the workspace isn't linear in the entries");
    }
    reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_GIVEN_ORDER);
    size = somegraphs_heatmap_workspace_size(n_rows, n_columns, &sides[ROWS], &sides[COLUMNS], n_placed);
    if (size > ((uint64_t)n_rows + n_columns) * 4 * sizeof(uint32_t)) {
        fail("HugeSides Given", "the workspace isn't linear in the entries");
    }
}

// The heatmaps of the determinism inputs, as ts/test/determinism.ts places them too.
#define N_PRINTED_CASES 6
static const char *const PRINTED_CASE_NAMES[N_PRINTED_CASES] = {
    "ClusteredBoth", "CorrelationR", "SlantedAroundMasked", "JointSlant", "SameSlant", "GroupsSameTree",
};

// Set the sides of a printed case of a square heatmap of some entries.
static void set_printed_case(unsigned case_index, unsigned n_entries) {
    static const unsigned DETERMINISM_GROUP_CODES[3] = {4, 1, 0};
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        masks[ROWS][entry] = entry % 3 != 1;
        given_order[entry] = (entry * 37U) % n_entries;
        groups[entry] = (int)DETERMINISM_GROUP_CODES[entry % 3];
    }
    switch (case_index) {
    case 0:
        reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
        reset_side(COLUMNS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
        break;
    case 1:
        reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_ENTRY_ORDER);
        sides[ROWS].linkage = SOMEGRAPHS_AVERAGE_LINKAGE;
        sides[ROWS].metric = SOMEGRAPHS_CORRELATION_METRIC;
        break;
    case 2:
        reset_side(ROWS, SOMEGRAPHS_ORDER_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(COLUMNS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GIVEN_ORDER);
        sides[ROWS].mask = masks[ROWS];
        sides[ROWS].is_hidden_included = false;
        sides[COLUMNS].given_order = given_order;
        break;
    case 3:
        reset_side(ROWS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SLANTED_ORDER);
        break;
    case 4:
        reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_SLANTED_ORDER);
        reset_side(COLUMNS, SOMEGRAPHS_NO_TREE, SOMEGRAPHS_SAME_ORDER);
        break;
    default:
        reset_side(ROWS, SOMEGRAPHS_CLUSTERED_TREE, SOMEGRAPHS_GIVEN_ORDER);
        reset_side(COLUMNS, SOMEGRAPHS_SAME_TREE, SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER);
        sides[ROWS].given_order = given_order;
        sides[ROWS].groups_level = SOMEGRAPHS_NUMBERED_LEVEL;
        sides[ROWS].groups = groups;
        break;
    }
}

// Print the order and the tree (if any) of a side.
static void print_side(unsigned index, unsigned n_entries) {
    const struct placement *placement = &placed[index];
    printf(" |");
    for (unsigned position = 0; position < n_entries; position += 1) {
        printf(" %u", placement->order[position]);
    }
    if (sides[index].tree_source != SOMEGRAPHS_NO_TREE) {
        printf(" :");
        for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
            uint32_t height_bits = 0;
            memcpy(&height_bits, &placement->heights[merge], sizeof(height_bits));
            printf(" %u %u %u %08x", placement->lefts[merge], placement->rights[merge], placement->sizes[merge],
                   height_bits);
        }
    }
}

// Print the result and the placement of each printed case of each size of the determinism inputs.
static void print_determinism(void) {
    for (unsigned case_index = 0; case_index < N_PRINTED_CASES; case_index += 1) {
        for (unsigned size_index = 0; size_index < DETERMINISM_N_ENTRIES_SIZES; size_index += 1) {
            unsigned n_entries = DETERMINISM_N_ENTRIES[size_index];
            determinism_inputs(entries, n_entries * n_entries);
            set_printed_case(case_index, n_entries);
            enum somegraphs_placement_failure kind = place(PRINTED_CASE_NAMES[case_index], n_entries, n_entries);
            printf("%s %u %d", PRINTED_CASE_NAMES[case_index], n_entries, (int)kind);
            if (kind == SOMEGRAPHS_PLACED) {
                print_side(ROWS, n_entries);
                print_side(COLUMNS, n_entries);
            } else {
                printf(" %u %u", failure_where[0], failure_where[1]);
            }
            printf("\n");
        }
    }
}

int main(int argc, char **argv) {
    test_sources();
    test_arrange_by();
    test_masks();
    test_masked_given();
    test_masked_same();
    test_groups();
    test_numbered_reorder();
    test_gruvaeus_wainer_start();
    test_slants();
    test_flat_entries();
    test_failures();
    test_huge_sides();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
