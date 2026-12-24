/**
 * @file somegraphs.h
 * @brief The numeric functions of somegraphsts, compiled to WebAssembly.
 *
 * All functions are single-threaded and allocate no memory. The caller owns every buffer. Under WebAssembly, pointers
 * are byte offsets into the module's linear memory.
 */
#ifndef SOMEGRAPHS_H
#define SOMEGRAPHS_H

#include <stdbool.h>
#include <stdint.h>

/**
 * @brief Sum Float32 values.
 *
 * The sum is accumulated in two Float64 lanes, which are added at the end, followed by the leftover value (if any). The
 * order of the additions is fixed, so the result is the same on every platform.
 *
 * @param values The values to sum.
 * @param n_values The number of values.
 * @return The sum of the values.
 */
double somegraphs_sum_f32(const float *values, unsigned n_values);

/**
 * @brief The metrics of the distances between the entries of a heatmap side.
 *
 * These are the values of the schema's `HeatmapMetric`. Each is the same metric as one of Distances.jl's. Only the
 * distances of a flat entry differ (see `somegraphs_pairwise_distances_f32`), which Distances.jl gives as NaN.
 */
enum somegraphs_metric {
    /** The square root of the sum of the squared differences (Distances.jl's `Euclidean`). */
    SOMEGRAPHS_EUCLIDEAN_METRIC = 0,
    /** 1 minus the Pearson correlation, at least 0 (Distances.jl's `CorrDist`). */
    SOMEGRAPHS_CORRELATION_METRIC = 1,
    /** 1 minus the cosine similarity, at least 0 (Distances.jl's `CosineDist`). */
    SOMEGRAPHS_COSINE_METRIC = 2,
    /** The sum of the absolute differences (Distances.jl's `Cityblock`). */
    SOMEGRAPHS_MANHATTAN_METRIC = 3,
};

/**
 * @brief Compute the distance between each pair of entries.
 *
 * The values are a row-major matrix of entries by features, so the features of each entry are contiguous. The columns
 * of a column-major matrix are such entries. A caller whose entries are laid out otherwise transposes them first.
 *
 * The distances are the full symmetric matrix of entries by entries, with a zero diagonal. Each distance is computed
 * directly from the features of its 2 entries. It never uses the form |a|^2 + |b|^2 - 2 a.b, which loses precision for
 * near entries. The order of the additions is fixed, so the result is the same on every platform.
 *
 * The Euclidean and Manhattan distances sum non-negative terms, so nothing cancels. Their terms are Float32, summed in
 * Float32 within blocks of up to 32 features, and the blocks' sums are summed in Float64. The correlation and cosine
 * distances may cancel, so their products and sums are all in Float64. Only the distances are rounded to Float32.
 *
 * The correlation centres each entry on its mean, then takes the cosine distance of the centred entries. A constant
 * entry has no correlation, and an all-zero entry has no cosine similarity. Such an entry is flat for its metric. Two
 * flat entries are at distance 0, and a flat entry is at distance 1 from any other entry, so the flat entries cluster
 * together. Whether an entry is flat is decided exactly: a constant entry's values are all equal, and an all-zero
 * entry's values are all 0.
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps (in WebAssembly, an `unreachable`).
 * @param workspace Room for `n_entries * (n_features + 1)` Float64 values: the norm of each entry, and the entries
 *     centred in Float64. Only the correlation and cosine metrics use it.
 * @param distances The entries by entries matrix to fill with the distances.
 */
void somegraphs_pairwise_distances_f32(const float *values, unsigned n_entries, unsigned n_features,
                                       enum somegraphs_metric metric, double *workspace, float *distances);

/**
 * @brief The linkages of a hierarchical clustering.
 *
 * These are the values of the schema's `HeatmapLinkage`. Each is the same linkage as one of Clustering.jl's.
 */
enum somegraphs_linkage {
    /** The distance between 2 trees is the least distance between their entries (Clustering.jl's `:single`). */
    SOMEGRAPHS_SINGLE_LINKAGE = 0,
    /** The distance between 2 trees is the mean distance between their entries (Clustering.jl's `:average`). */
    SOMEGRAPHS_AVERAGE_LINKAGE = 1,
    /** The distance between 2 trees is the greatest distance between their entries (Clustering.jl's `:complete`). */
    SOMEGRAPHS_COMPLETE_LINKAGE = 2,
    /** Ward's linkage of the squared distances, whose heights are square roots again (Clustering.jl's `:ward`). */
    SOMEGRAPHS_WARD_LINKAGE = 3,
    /** Ward's linkage of distances which are already squared (Clustering.jl's `:ward_presquared`). */
    SOMEGRAPHS_WARD_PRESQUARED_LINKAGE = 4,
};

/**
 * @brief How a level of groups of the entries constrains a hierarchical clustering.
 */
enum somegraphs_level {
    /** There are no groups. */
    SOMEGRAPHS_NO_LEVEL = 0,
    /** Named groups, which the clustering places. */
    SOMEGRAPHS_NAMED_LEVEL = 1,
    /** Numbered groups, which are placed in the ascending order of their codes. */
    SOMEGRAPHS_NUMBERED_LEVEL = 2,
};

/**
 * @brief Cluster entries hierarchically, given the distances between them.
 *
 * The result is the merges of the clustering, in the layout of the schema's `Tree` (SciPy's linkage). The leaf `i` is
 * the node `i`, and the merge `k` is the node `n_entries + k`. The merges are in the order they were made. The left
 * node of a merge is the one whose lowest leaf is lower. The order of the leaves isn't computed here (see
 * `somegraphs_left_first_order`).
 *
 * The distance between a merged tree and each other tree is updated by the Lance-Williams formula of the linkage, in
 * Float32. This formula gives the linkage's own distance between the trees, whatever the order of the merges. Unlike
 * Clustering.jl, an updated distance isn't raised to the lesser of the 2 distances it replaces. The height of a merge
 * is the distance between the trees it joins, raised if needed to the height of each of them (a leaf's is 0). The
 * trees to merge are found by a nearest-neighbour chain. Without groups, the single linkage is computed from a minimum
 * spanning tree instead.
 *
 * Of equally near trees, the nearest is the one whose lowest leaf is lowest. Of equally near adjacent trees (see
 * below), the first pair is merged.
 *
 * Groups constrain the clustering. The entries of each group are clustered into one tree first. Then the trees of the
 * groups are clustered. Trees of named groups merge like any trees. A tree of numbered groups merges only with an
 * adjacent one, in the ascending order of the codes of the groups. Subgroups are nested in the groups. The entries of
 * each subgroup are clustered first. Then the trees of the subgroups of each group are clustered, as above. Then the
 * trees of the groups are. The same code of a subgroup in 2 groups is 2 different subgroups. To keep the entries in a
 * given order, give each its own numbered group, whose code is the entry's position in the order.
 *
 * The distances are the workspace of the clustering, so the call destroys them.
 *
 * @param distances The entries by entries matrix of the distances, which must be symmetric, finite and non-negative.
 *     The call destroys it.
 * @param n_entries The number of entries.
 * @param linkage The linkage of the clustering. Any other value traps (in WebAssembly, an `unreachable`).
 * @param groups_level How groups constrain the clustering. Any other value traps.
 * @param groups The code of the group of each entry. Without groups, it isn't used.
 * @param subgroups_level How subgroups constrain the clustering. Any other value, or subgroups without groups, traps.
 * @param subgroups The code of the subgroup of each entry. Without subgroups, it isn't used.
 * @param workspace Room for `10 * n_entries` 32-bit values.
 * @param lefts The left node of each of the `n_entries - 1` merges (none for no entries).
 * @param rights The right node of each merge.
 * @param heights The height of each merge.
 * @param sizes The number of leaves under each merge.
 */
void somegraphs_cluster_f32(float *distances, unsigned n_entries, enum somegraphs_linkage linkage,
                            enum somegraphs_level groups_level, const int *groups,
                            enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                            unsigned *lefts, unsigned *rights, float *heights, unsigned *sizes);

/**
 * @brief Which axes of a matrix a slant orders.
 */
enum somegraphs_slant {
    /** Only the rows, against the positions of the columns. */
    SOMEGRAPHS_ROWS_SLANT = 0,
    /** Only the columns, against the positions of the rows. */
    SOMEGRAPHS_COLUMNS_SLANT = 1,
    /** Both the rows and the columns. */
    SOMEGRAPHS_ROWS_AND_COLUMNS_SLANT = 2,
    /** A square matrix, whose rows and columns get the same order. */
    SOMEGRAPHS_SAME_SLANT = 3,
};

/**
 * @brief Order the rows and/or the columns of a matrix so its weight lies near the diagonal.
 *
 * This is the slant of Slanter.jl's `slanted_orders`, with its bugs fixed. The weight of an entry is the square of its
 * value, so negative values count as weight too. If the values are pre-squared, they are the weights themselves, so
 * they must be at least 0. The weights are computed and summed in Float64.
 *
 * The centre of mass of a row is the mean of the positions of the columns, weighted by its entries. A row without
 * weight has the centre 0, so it goes first. The key of a row is its centre of mass times the number of rows over the
 * number of columns. The same holds for the columns, swapping rows and columns. Positions are 1-based. The sorts are
 * stable, so tied keys keep their current order.
 *
 * Each spin sorts the rows by their keys, then the columns by their keys over the new row positions. The error of a
 * sorted axis is the sum over its positions of the squared difference between the position and the key of the entry
 * there. The best pair of orders is the one with the least sum of both errors after a spin. A phase stops when a spin
 * changes neither order, or after 10 spins in a row without a strict improvement. In the same mode, each spin sorts the
 * entries once, by the mean of their centres of mass as a row and as a column, and the best order has the least error.
 *
 * A one-sided slant sorts its axis once, by the keys over the fixed positions of the other axis. These positions are
 * given, e.g. the order in which the other axis is shown. Without them, the other axis is in its original order.
 *
 * A second phase repeats this from the best orders of the first. Its weights are discounted by the distance of each
 * entry from the diagonal: divided by (1 + |i - j R/C|) (1 + |j - i C/R|), where i and j are the 1-based positions of
 * its row and its column in the first phase's orders, and R and C are the numbers of rows and columns.
 *
 * The mirror of a slant of both axes (both orders reversed) is as good as the slant. So the result is the one closer
 * to the original order: the one with the larger sum, over both axes, of each 1-based position times the 1-based index
 * at it. On a tie, the result is the slant as it is. A one-sided slant is never reversed.
 *
 * If the values are pre-squared and one is negative, nothing is written to the orders, and the result is the index of
 * the first negative value (row by row). The caller must check the result.
 *
 * @param values The rows by columns matrix of the values, row-major, which must be finite.
 * @param n_rows The number of rows.
 * @param n_columns The number of columns.
 * @param slant Which axes the slant orders. Any other value traps (in WebAssembly, an `unreachable`). So does the same
 *     mode with a matrix which isn't square.
 * @param is_pre_squared Whether the values are the weights themselves, rather than their squares.
 * @param other_positions For a one-sided slant, the 0-based position of each entry of the other axis (a permutation),
 *     or NULL for their original order. Otherwise it must be NULL, or the call traps.
 * @param workspace Room for `n_rows * n_columns + 4 * (n_rows + n_columns)` Float64 values: the weights (then the
 *     discounted ones), and the positions, the masses, the keys and the current orders of both axes.
 * @param rows_order The rows in their slanted order, as 0-based indices. It isn't used by a slant of only the columns.
 *     In the same mode, it is the order of both the rows and the columns.
 * @param columns_order The columns in their slanted order, as 0-based indices. It isn't used by a slant of only the
 * rows, nor in the same mode.
 * @param n_spins The numbers of spins of the 2 phases: 1 each for a one-sided slant, 0 each for no rows or no columns.
 * @return -1 if the orders were computed, otherwise the index of the first negative pre-squared value.
 */
int somegraphs_slant_f32(const float *values, unsigned n_rows, unsigned n_columns, enum somegraphs_slant slant,
                         bool is_pre_squared, const unsigned *other_positions, double *workspace, unsigned *rows_order,
                         unsigned *columns_order, unsigned *n_spins);

/**
 * @brief Order the leaves of a tree with the left node of each merge first.
 *
 * The tree is in the layout of `somegraphs_cluster_f32`'s merges. This is the order of its clustering, whose left node
 * of a merge is the one whose lowest leaf is lower.
 *
 * The other orders of this API reorder the branches of a tree. Each takes or makes an order of the leaves which keeps
 * the leaves of each merge contiguous. Such an order says which node of each merge comes first. Each also swaps the
 * left and right nodes of the merges whose right node comes first in the new order. So the new order is the left-first
 * order of the reoriented merges, as in Julia's `Clustering.Hclust`, R's `hclust` and SciPy's linkage. The merges stay
 * in the same order, with the same heights and sizes.
 *
 * @param n_entries The number of entries (leaves).
 * @param lefts The left node of each of the `n_entries - 1` merges.
 * @param rights The right node of each merge.
 * @param sizes The number of leaves under each merge.
 * @param workspace Room for `2 * n_entries` 32-bit values.
 * @param order The order to fill: the leaf at each position.
 */
void somegraphs_left_first_order(unsigned n_entries, const unsigned *lefts, const unsigned *rights,
                                 const unsigned *sizes, void *workspace, unsigned *order);

/**
 * @brief Order the branches of a tree as R's `hclust` does.
 *
 * The tighter node of each merge comes first: a leaf before a merge, the lower of 2 leaves, and the lower of 2 merges.
 * Of 2 equally high merges, the one made first comes first. This is the order of Julia's `Clustering.hclust` with
 * `branchorder = :r`. The current order doesn't matter. The merges are reoriented to the new order (see
 * `somegraphs_left_first_order`).
 *
 * @param n_entries The number of entries (leaves).
 * @param lefts The left node of each of the `n_entries - 1` merges, which becomes the node which comes first.
 * @param rights The right node of each merge, which becomes the node which comes second.
 * @param heights The height of each merge.
 * @param sizes The number of leaves under each merge.
 * @param workspace Room for `2 * n_entries` 32-bit values.
 * @param order The order to fill: the leaf at each position.
 */
void somegraphs_r_compatible_order_f32(unsigned n_entries, unsigned *lefts, unsigned *rights, const float *heights,
                                       const unsigned *sizes, void *workspace, unsigned *order);

/**
 * @brief Order the branches of a tree by the heuristic of Gruvaeus and Wainer (1972).
 *
 * The merges are visited in the order they were made, so a merge's nodes are visited before it. Each node keeps its
 * first and last leaves. At each merge, its first node stays first, and each of its nodes may be reversed. Of the 4
 * choices, the one whose 2 leaves meeting in the middle are the nearest wins. The choices are, in this order: (the
 * first node's last leaf, the second node's first leaf) keeps both; (first, first) reverses the first node; (last,
 * last) reverses the second node; and (first, last) reverses both. Of equally near choices, the earliest wins.
 * Reversing a leaf changes nothing, so its choices aren't tried. This is R's `gclus::reorder.hclust`, and Julia's
 * `Clustering.hclust` with `branchorder = :optimal`, without its bug of losing track of the leaves of a node after
 * reversing it next to a single leaf. It isn't the exact optimal leaf order.
 *
 * Apart from ties, the current orientation of the root is the only one which matters. It chooses between an order and
 * its reverse. Slanter's `ehclust` with `branchorder = :optimal` starts from the order of
 * `somegraphs_r_compatible_order_f32`, and so does `somegraphs_place_heatmap_f32`.
 *
 * Numbered groups and subgroups keep the order of their codes, which the current order must already have (see
 * `somegraphs_positions_order`). The tree must nest the levels, as `somegraphs_cluster_f32` does. A merge is forced if
 * its nodes are in different numbered groups, or in different numbered subgroups of one group. A forced merge keeps the
 * order of its nodes. Reversing a node reverses the order of the nodes of each merge in it, except that each forced
 * merge keeps it. So a merge which isn't forced may also swap its nodes. These choices are tried after the 4 above, in
 * the same order, with the nodes swapped. Without numbered levels, swapping the nodes is the same as reversing both, so
 * it isn't tried. This is Slanter's `ehclust` with numbered `groups` or `subgroups`.
 *
 * Only the distances between the leaves which meet are computed, at most 4 per merge (8 with numbered levels). Each is
 * bit-identical to the entry of the matrix of `somegraphs_pairwise_distances_f32`. Ward's linkage uses the same
 * unsquared distances, since squaring them keeps their order. The merges are reoriented to the new order (see
 * `somegraphs_left_first_order`).
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries (leaves).
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps (in WebAssembly, an `unreachable`).
 * @param lefts The left node of each of the `n_entries - 1` merges, which becomes the node which comes first.
 * @param rights The right node of each merge, which becomes the node which comes second.
 * @param sizes The number of leaves under each merge.
 * @param groups_level The level of the groups. Any other value traps.
 * @param groups The code of the group of each entry. Unless the groups or the subgroups are numbered, it isn't used.
 * @param subgroups_level The level of the subgroups. Any other value, or subgroups without groups, traps.
 * @param subgroups The code of the subgroup of each entry. Unless the subgroups are numbered, it isn't used.
 * @param workspace Room for `n_entries * (n_features + 5)` Float64 values: the entries centred in Float64 and their
 *     norms (only for the correlation and cosine metrics), then the state of the nodes.
 * @param order The current order of the leaves, which says which node of each merge is first. It is replaced by the new
 *     order.
 */
void somegraphs_gruvaeus_wainer_order_f32(const float *values, unsigned n_entries, unsigned n_features,
                                          enum somegraphs_metric metric, unsigned *lefts, unsigned *rights,
                                          const unsigned *sizes, enum somegraphs_level groups_level, const int *groups,
                                          enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                                          unsigned *order);

/**
 * @brief Order the branches of a tree by the banded anti-Robinson method of Earle and Hurley (2015).
 *
 * The cost of an order adds the distance of each 2 leaves at most `band` positions apart, weighted by `band + 1` minus
 * their offset. The `band` is a fifth of the leaves (rounded down), and at least 2. Each pass visits the merges from
 * the root down. Each merge tries some moves, and keeps the one which lowers the cost the most, if any. With fewer than
 * 300 leaves, the moves are, in this order: reversing the merge; reversing the merge, then its first node, its second
 * node, or both; and reversing its first node, its second node, or both. With 300 leaves or more, the moves are
 * reversing the merge, and swapping its nodes. Of equally good moves, the earliest wins. The search stops after a pass
 * which keeps no move, or which lowers the cost by less than a thousandth of it, or after 10 passes. This is R's
 * `DendSer` with `cost = costBAR` and `GW = FALSE`. It is Slanter's `ehclust` with `branchorder =
 * :banded_anti_robinson`, which starts from the order of `somegraphs_gruvaeus_wainer_order_f32`.
 *
 * Numbered groups and subgroups keep the order of their codes, as in `somegraphs_gruvaeus_wainer_order_f32`. A forced
 * merge is never swapped. Reversing a node keeps the order of the nodes of each forced merge in it.
 *
 * The distances between all the leaves are computed, in Float32. Each is bit-identical to the entry of the matrix of
 * `somegraphs_pairwise_distances_f32`. Ward's linkage uses the same unsquared distances, since the cost adds them. The
 * changes in cost are summed in Float64. The merges are reoriented to the new order (see
 * `somegraphs_left_first_order`).
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries (leaves).
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps (in WebAssembly, an `unreachable`).
 * @param lefts The left node of each of the `n_entries - 1` merges, which becomes the node which comes first.
 * @param rights The right node of each merge, which becomes the node which comes second.
 * @param sizes The number of leaves under each merge.
 * @param groups_level The level of the groups. Any other value traps.
 * @param groups The code of the group of each entry. Unless the groups or the subgroups are numbered, it isn't used.
 * @param subgroups_level The level of the subgroups. Any other value, or subgroups without groups, traps.
 * @param subgroups The code of the subgroup of each entry. Unless the subgroups are numbered, it isn't used.
 * @param workspace Room for `n_entries * (n_features + 6) + n_entries * (n_entries + 1) / 2` Float64 values: the
 *     entries centred in Float64 and their norms (only for the correlation and cosine metrics), then the matrix of the
 *     distances in Float32, then the state of the nodes.
 * @param order The current order of the leaves, which says which node of each merge is first. It is replaced by the new
 *     order.
 */
void somegraphs_banded_anti_robinson_order_f32(const float *values, unsigned n_entries, unsigned n_features,
                                               enum somegraphs_metric metric, unsigned *lefts, unsigned *rights,
                                               const unsigned *sizes, enum somegraphs_level groups_level,
                                               const int *groups, enum somegraphs_level subgroups_level,
                                               const int *subgroups, void *workspace, unsigned *order);

/**
 * @brief Order the branches of a tree toward target positions of its leaves.
 *
 * The node of each merge whose leaves have the lower mean target goes first. The means are compared exactly, as
 * fractions of integers. Of 2 equal means, the node which comes first in the current order stays first. A target order
 * is reached exactly when the tree allows it.
 *
 * The target of a leaf is its rank by its group code, its subgroup code, and its base position, in this order. The base
 * position is the leaf's given target position, or without these, its current position. Only numbered groups and
 * subgroups add their codes (see `somegraphs_cluster_f32`). Named ones add nothing, since the tree already keeps each
 * of them contiguous. So numbered groups and subgroups come in the order of their codes, when the tree allows it, and
 * the base positions order the leaves within each of them. The merges are reoriented to the new order (see
 * `somegraphs_left_first_order`).
 *
 * @param n_entries The number of entries (leaves).
 * @param lefts The left node of each of the `n_entries - 1` merges, which becomes the node which comes first.
 * @param rights The right node of each merge, which becomes the node which comes second.
 * @param sizes The number of leaves under each merge.
 * @param targets The target position of each leaf, a permutation of the positions, or `NULL` for none. Any other value
 *     traps.
 * @param groups_level The level of the groups. Any other value traps.
 * @param groups The code of the group of each entry. Unless the groups are numbered, it isn't used.
 * @param subgroups_level The level of the subgroups. Any other value, or subgroups without groups, traps.
 * @param subgroups The code of the subgroup of each entry. Unless the subgroups are numbered, it isn't used.
 * @param workspace Room for `4 * n_entries` 64-bit values.
 * @param order The current order of the leaves, which says which node of each merge is first. It is replaced by the new
 *     order.
 */
void somegraphs_positions_order(unsigned n_entries, unsigned *lefts, unsigned *rights, const unsigned *sizes,
                                const unsigned *targets, enum somegraphs_level groups_level, const int *groups,
                                enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                                unsigned *order);

/**
 * @brief Where the tree of a side of a heatmap comes from.
 *
 * These are the values of the schema's `TreeSource`, and no tree.
 */
enum somegraphs_tree_source {
    /** The side has no tree. */
    SOMEGRAPHS_NO_TREE = 0,
    /** The side's given tree. */
    SOMEGRAPHS_GIVEN_TREE = 1,
    /** The side's entries, clustered by the side's linkage and metric. */
    SOMEGRAPHS_CLUSTERED_TREE = 2,
    /** A tree built around the side's target order, so its order is the target. */
    SOMEGRAPHS_ORDER_TREE = 3,
    /** The final tree of the other side (see `somegraphs_place_heatmap_f32`). */
    SOMEGRAPHS_SAME_TREE = 4,
};

/**
 * @brief Where the order of a side of a heatmap comes from.
 *
 * These are the values of the schema's `OrderSource`. The last 5 give a target order.
 */
enum somegraphs_order_source {
    /** The order of the tree, as it is. */
    SOMEGRAPHS_GIVEN_TREE_ORDER = 0,
    /**
     * The tree's branches, ordered by `somegraphs_r_compatible_order_f32`, then by
     * `somegraphs_gruvaeus_wainer_order_f32`, then by `somegraphs_banded_anti_robinson_order_f32`.
     */
    SOMEGRAPHS_BANDED_ANTI_ROBINSON_TREE_REORDER = 1,
    /**
     * The tree's branches, ordered by `somegraphs_r_compatible_order_f32`, then by
     * `somegraphs_gruvaeus_wainer_order_f32`.
     */
    SOMEGRAPHS_GRUVAEUS_WAINER_TREE_REORDER = 2,
    /** The tree's branches, ordered by `somegraphs_r_compatible_order_f32`. */
    SOMEGRAPHS_R_COMPATIBLE_TREE_REORDER = 3,
    /** The side's given order. */
    SOMEGRAPHS_GIVEN_ORDER = 4,
    /** The entries in their own order. */
    SOMEGRAPHS_ENTRY_ORDER = 5,
    /** A slant of the side's data (see `somegraphs_slant_f32`). */
    SOMEGRAPHS_SLANTED_ORDER = 6,
    /** A slant of the side's data, which is pre-squared. */
    SOMEGRAPHS_SLANTED_PRE_SQUARED_ORDER = 7,
    /** The final order of the other side. */
    SOMEGRAPHS_SAME_ORDER = 8,
};

/**
 * @brief The inputs and the outputs of one side (the rows or the columns) of a heatmap, for
 * `somegraphs_place_heatmap_f32`.
 *
 * The data of the side is its `arrange_by` matrix, or else the entries of the heatmap. Each entry of the side is a row
 * of the rows' data, or a column of the columns' data.
 *
 * The inputs follow the schema's `HeatmapSideConfiguration` and `HeatmapSideData`, with both sources resolved, and the
 * linkage and the metric given. A host maps the names of named groups to any distinct codes, and the values of numbered
 * groups to codes in the same order (e.g. their ranks).
 *
 * Under WebAssembly, every field takes 32 bits (the last one, a `bool`, is padded to 32 bits). So a host fills the
 * struct as an array of 32-bit values, in the order of its fields. The pointers come first, so natively the struct
 * has no padding between its fields either.
 */
struct somegraphs_heatmap_side {
    /**
     * The side's `arrange_by` matrix, row-major, or `NULL` to use the entries. The rows' matrix is the rows by the
     * features. The columns' matrix is the features by the columns.
     */
    const float *arrange_by;
    /** Whether each entry is shown, or `NULL` if all are. */
    const bool *mask;
    /** The given order (for `SOMEGRAPHS_GIVEN_ORDER`): the 0-based entry at each position. */
    const unsigned *given_order;
    /** The code of the group of each entry. */
    const int *groups;
    /** The code of the subgroup of each entry. */
    const int *subgroups;
    /** The left node of each merge of the given tree (for `SOMEGRAPHS_GIVEN_TREE`), as in `somegraphs_cluster_f32`. */
    const unsigned *given_lefts;
    /** The right node of each merge of the given tree. */
    const unsigned *given_rights;
    /** The height of each merge of the given tree. */
    const float *given_heights;
    /** The number of leaves under each merge of the given tree. */
    const unsigned *given_sizes;
    /** The order of the given tree, which is the left-first order of its merges. */
    const unsigned *given_tree_order;
    /** The final order to fill: the 0-based entry at each position. */
    unsigned *order;
    /** The left node of each of the `n - 1` merges of the final tree to fill, if the side has a tree. */
    unsigned *lefts;
    /** The right node of each merge of the final tree. */
    unsigned *rights;
    /** The height of each merge of the final tree. */
    float *heights;
    /** The number of leaves under each merge of the final tree. */
    unsigned *sizes;
    /** Where the tree comes from. Any other value traps (in WebAssembly, an `unreachable`). */
    enum somegraphs_tree_source tree_source;
    /** Where the order comes from. Any other value traps. */
    enum somegraphs_order_source order_source;
    /** The linkage of a built tree (clustered, or around the target order). Any other value traps. */
    enum somegraphs_linkage linkage;
    /**
     * The metric of the distances of a built tree, or of a Gruvaeus-Wainer or banded anti-Robinson order. Any other
     * value traps.
     */
    enum somegraphs_metric metric;
    /** The number of features of the `arrange_by` matrix. */
    unsigned n_arrange_by_features;
    /** The level of the groups. Any other value traps. Only a clustered tree uses the groups. */
    enum somegraphs_level groups_level;
    /** The level of the subgroups. Any other value, or subgroups without groups, traps. */
    enum somegraphs_level subgroups_level;
    /**
     * Whether the hidden entries take part in the placement. If they don't, they are left out of the side's
     * clustering or slant, and out of the data of the other side. A side with a given tree keeps them, unless it
     * copies the other side. A side which copies the other side (by `SOMEGRAPHS_SAME_TREE` or `SOMEGRAPHS_SAME_ORDER`)
     * takes the other side's mask and choice instead of its own, so it is cut as the other side is. Its given tree, if
     * any, still has all the entries, and is ordered toward the other side's final order of all the entries.
     */
    bool is_hidden_included;
};

/**
 * @brief Why `somegraphs_place_heatmap_f32` didn't place a heatmap, or why the placement of one side failed.
 */
enum somegraphs_placement_failure {
    /** The heatmap was placed. */
    SOMEGRAPHS_PLACED = 0,
    /**
     * A pre-squared value of a slant is negative. The index is of the value in the slanted matrix, row by row: the
     * side's `arrange_by` matrix, or the entries.
     */
    SOMEGRAPHS_NEGATIVE_WEIGHT_FAILURE = 1,
};

/**
 * @brief The size of the workspace of `somegraphs_place_heatmap_f32`, given the same inputs.
 *
 * The placement of one side (`somegraphs_place_heatmap_side_f32` or `somegraphs_place_heatmap_dependent_side_f32`)
 * needs the same workspace.
 *
 * Only the sources, the `arrange_by` matrices and the masks of the sides, and their choices of including the hidden
 * entries, are read. The size is in 64 bits, so a host can tell whether it fits in its memory.
 *
 * @param n_rows The number of rows of the entries.
 * @param n_columns The number of columns of the entries.
 * @param rows The inputs of the rows.
 * @param columns The inputs of the columns.
 * @param n_placed_entries The number of entries of each side which take part in the placement (the rows', then the
 *     columns'), to fill.
 * @return The size of the workspace, in bytes.
 */
uint64_t somegraphs_heatmap_workspace_size(unsigned n_rows, unsigned n_columns,
                                           const struct somegraphs_heatmap_side *rows,
                                           const struct somegraphs_heatmap_side *columns, unsigned *n_placed_entries);

/**
 * @brief Place the rows and the columns of a heatmap: compute the final order of each side, and its tree if it has
 * one.
 *
 * This is the placement of the schema's `HeatmapGraph`, given the resolved sources of its sides (see
 * `HeatmapSideConfiguration`).
 *
 * A side whose hidden entries don't take part (see `is_hidden_included`) leaves them out of everything: of its own
 * clustering or slant, and of the data of the other side. If the side's order is computed, the hidden entries come
 * last, in their own order. In the side's tree, each joins the root, at the height of the root. A side whose order is
 * given (or is the entries' own order) and has no tree keeps its order as it is.
 *
 * The target order of a side is given, the entries' own, a slant, or the other side's final order. When both sides
 * slant the entries with the same kind of weights, one slant orders both. A slant of a side whose other side copies
 * its order slants the square entries in the same mode. Otherwise a slant is one-sided. A one-sided slant of the
 * entries follows the other side's final order (among the entries which take part), so that side is placed first. A
 * one-sided slant of an `arrange_by` matrix keeps its features in their order.
 *
 * Without a tree, the target is the final order. A given tree, or the other side's tree, keeps its merges. A tree
 * built around the target has the target as its order. A clustered tree clusters the side's entries, within their
 * groups and subgroups (see `somegraphs_cluster_f32`). Then the branches of the tree are ordered by the side's order
 * source: as they are, by a tree-reorder, or toward the target (see `somegraphs_positions_order`). On a clustered side,
 * numbered groups and subgroups come in the order of their codes, and the tree-reorder or the target orders the rest.
 * A side which copies the other side's tree takes its final tree, after the other side ordered its branches. If the
 * other side's one-sided slant of the entries follows this side's final order, this side takes the tree as it was
 * built instead. Either way, it orders the branches by its own order source. A side which copies the other side is
 * placed after it, but for that exception. A copied order is the other side's final order.
 *
 * Each tree's merges are reoriented so the left node of each merge comes first in the side's order (see
 * `somegraphs_left_first_order`). A built tree's merges are in the order they were made. A given tree's merges stay in
 * their order.
 *
 * An invalid combination of the inputs traps (in WebAssembly, an `unreachable`). The host validates the inputs first,
 * so a failure is only a loud fallback. After a failure, the outputs are undefined.
 *
 * @param entries The rows by columns matrix of the entries, row-major, which must be finite.
 * @param n_rows The number of rows.
 * @param n_columns The number of columns.
 * @param rows The inputs and the outputs of the rows.
 * @param columns The inputs and the outputs of the columns.
 * @param workspace Room for `somegraphs_heatmap_workspace_size` bytes, aligned to 8 bytes.
 * @param failure_where If there is a failure, the side (0 for the rows, 1 for the columns) and the index (see
 *     `somegraphs_placement_failure`), to fill.
 * @return Why the heatmap wasn't placed, or `SOMEGRAPHS_PLACED`.
 */
enum somegraphs_placement_failure somegraphs_place_heatmap_f32(const float *entries, unsigned n_rows,
                                                               unsigned n_columns,
                                                               const struct somegraphs_heatmap_side *rows,
                                                               const struct somegraphs_heatmap_side *columns,
                                                               void *workspace, unsigned *failure_where);

/**
 * @brief Place one independent side of a heatmap: compute its final order, and its tree if it has one.
 *
 * A side is dependent if it copies the other side's order or tree (`SOMEGRAPHS_SAME_ORDER` or `SOMEGRAPHS_SAME_TREE`).
 * It is also dependent if it slants the entries (not an `arrange_by` matrix), unless the other side copies its order.
 * Such a slant follows the other side's final order, or slants both sides jointly. Otherwise the side is independent.
 * Its placement depends only on its own inputs, and on which entries of the other side take part.
 *
 * The placement of the side is the one `somegraphs_place_heatmap_f32` gives it. Only the side's outputs are written.
 * A dependent side, or a heatmap whose sides are both dependent, traps (in WebAssembly, an `unreachable`). So does an
 * invalid combination of the inputs. After a failure, the outputs are undefined.
 *
 * @param entries The rows by columns matrix of the entries, row-major, which must be finite.
 * @param n_rows The number of rows.
 * @param n_columns The number of columns.
 * @param rows The inputs and the outputs of the rows.
 * @param columns The inputs and the outputs of the columns.
 * @param side_index The side to place: 0 for the rows, 1 for the columns. Any other value traps.
 * @param workspace Room for `somegraphs_heatmap_workspace_size` bytes, aligned to 8 bytes.
 * @param failure_where If there is a failure, the side and the index (see `somegraphs_placement_failure`), to fill.
 * @return Why the side wasn't placed, or `SOMEGRAPHS_PLACED`.
 */
enum somegraphs_placement_failure somegraphs_place_heatmap_side_f32(
    const float *entries, unsigned n_rows, unsigned n_columns, const struct somegraphs_heatmap_side *rows,
    const struct somegraphs_heatmap_side *columns, unsigned side_index, void *workspace, unsigned *failure_where);

/**
 * @brief Place one dependent side of a heatmap, given the other side's placement: compute the side's final order, and
 * its tree if it has one.
 *
 * The other side must be independent (see `somegraphs_place_heatmap_side_f32`). Its final order and tree (if any) must
 * be in its outputs, as `somegraphs_place_heatmap_f32` or `somegraphs_place_heatmap_side_f32` wrote them. The side's
 * placement is the one `somegraphs_place_heatmap_f32` gives it with that placement of the other side. Only the side's
 * outputs are written.
 *
 * An independent side, or a heatmap whose sides are both dependent, traps (in WebAssembly, an `unreachable`). So does
 * an invalid combination of the inputs. After a failure, the outputs are undefined.
 *
 * @param entries The rows by columns matrix of the entries, row-major, which must be finite.
 * @param n_rows The number of rows.
 * @param n_columns The number of columns.
 * @param rows The inputs and the outputs of the rows.
 * @param columns The inputs and the outputs of the columns.
 * @param side_index The side to place: 0 for the rows, 1 for the columns. Any other value traps.
 * @param workspace Room for `somegraphs_heatmap_workspace_size` bytes, aligned to 8 bytes.
 * @param failure_where If there is a failure, the side and the index (see `somegraphs_placement_failure`), to fill.
 * @return Why the side wasn't placed, or `SOMEGRAPHS_PLACED`.
 */
enum somegraphs_placement_failure somegraphs_place_heatmap_dependent_side_f32(
    const float *entries, unsigned n_rows, unsigned n_columns, const struct somegraphs_heatmap_side *rows,
    const struct somegraphs_heatmap_side *columns, unsigned side_index, void *workspace, unsigned *failure_where);

/**
 * @brief The size of the workspace of `somegraphs_place_point_labels`, given the same counts.
 *
 * The size is in 64 bits, so a host can tell whether it fits in its memory.
 *
 * @param n_labels The number of labels.
 * @param n_places The number of candidate places of each label.
 * @param n_markers The number of markers.
 * @return The size of the workspace, in bytes.
 */
uint64_t somegraphs_point_labels_workspace_size(unsigned n_labels, unsigned n_places, unsigned n_markers);

/**
 * @brief Place the labels of points: choose a place for each label, next to its point, so the labels hide each other
 * and the markers as little as possible.
 *
 * This is the placement of somegraphsts's `place_point_labels`, which validates the inputs and computes the shapes.
 * Everything is in pixels from the top left of the plot area.
 *
 * Each label has the candidate places of its shape. The shape of a label is its direction, its turn cost, its box and
 * its standoff (the distance from its point at which its line starts). A place is the offset of the center of its box
 * from its point, in whole pixels (`ax`, `ay`, as Plotly takes them), with its own cost of turning away from the
 * label's direction and of lengthening its line. Plotly draws the line from the point towards the box's center, up to
 * the box's edge.
 *
 * A place also costs 1 for each pixel of its box over another label's box or over a marker, and 2 for each pixel
 * outside the plot area. A marker counts as its bounding square times pi / 4. A place costs 100 for each thing its line
 * crosses (another label's line or box, or a marker), and for each line which crosses its box. A label's own marker,
 * whose center is at its point (to a thousandth of a pixel), doesn't count.
 *
 * The labels with the fewest places clear of the markers and of the edges are placed first, each in its cheapest place.
 * Then each round moves each label to its cheapest place. It also moves each pair of labels which interact together to
 * their cheapest pair of places, among their current places and their 30 cheapest places by their own costs. This
 * stops when a round changes nothing, or after 20 rounds. Ties go to the earlier label and the earlier place. The costs
 * are added in a fixed order, so the result is the same on every platform.
 *
 * An invalid input traps (in WebAssembly, an `unreachable`). The host validates the inputs first, so a trap only marks
 * a bug. Every input must be finite, and every label must have a place of a finite cost.
 *
 * @param n_labels The number of labels.
 * @param x_per_label The X of the point of each label.
 * @param y_per_label The Y of the point of each label.
 * @param standoff_per_label The distance from its point at which the line of each label starts, as in its shape.
 * @param shape_per_label The index of the shape of each label. One beyond the shapes traps.
 * @param n_shapes The number of shapes.
 * @param n_places The number of candidate places of each shape. None traps, if there are labels.
 * @param ax_per_place The `ax` of each place of each shape, at `shape * n_places + place`.
 * @param ay_per_place The `ay` of each place of each shape.
 * @param cost_per_place The own cost of each place of each shape: of its turn and of its length.
 * @param half_width_per_shape Half the width of the box of each shape.
 * @param half_height_per_shape Half the height of the box of each shape.
 * @param n_markers The number of markers.
 * @param x_per_marker The X of the center of each marker.
 * @param y_per_marker The Y of the center of each marker.
 * @param radius_per_marker The radius of each marker.
 * @param plot_width The width of the plot area.
 * @param plot_height The height of the plot area.
 * @param workspace Room for `somegraphs_point_labels_workspace_size` bytes, aligned to 8 bytes.
 * @param ax_per_label The `ax` of the place of each label, to fill.
 * @param ay_per_label The `ay` of the place of each label, to fill.
 */
void somegraphs_place_point_labels(unsigned n_labels, const double *x_per_label, const double *y_per_label,
                                   const double *standoff_per_label, const unsigned *shape_per_label, unsigned n_shapes,
                                   unsigned n_places, const int32_t *ax_per_place, const int32_t *ay_per_place,
                                   const double *cost_per_place, const double *half_width_per_shape,
                                   const double *half_height_per_shape, unsigned n_markers, const double *x_per_marker,
                                   const double *y_per_marker, const double *radius_per_marker, double plot_width,
                                   double plot_height, void *workspace, int32_t *ax_per_label, int32_t *ay_per_label);

/**
 * @brief The size of the workspace of `somegraphs_points_density_f32`, given the same count.
 *
 * @param n_points The number of points.
 * @return The size of the workspace, in bytes.
 */
uint64_t somegraphs_points_density_workspace_size(unsigned n_points);

/**
 * @brief The density of the points around each point, divided by the largest, so the densest point has 1.
 *
 * It is a kernel density estimate. Each axis has a Gaussian kernel, with Silverman's rule of thumb for its bandwidth,
 * as in KernelDensity.jl's `kde` with its defaults. The points are binned linearly into a grid of 256 by 256
 * bins, which reaches 4 bandwidths past the extreme points. The grid is blurred by the kernels, one axis at a time, and
 * each point reads its density from the grid bilinearly. The math is the module's own, so the densities are the same
 * on every platform.
 *
 * @param xs The X of each point, which must be finite.
 * @param ys The Y of each point, which must be finite.
 * @param n_points The number of points.
 * @param workspace Room for `somegraphs_points_density_workspace_size` bytes, aligned to 8 bytes.
 * @param densities The density of each point, to fill.
 */
void somegraphs_points_density_f32(const float *xs, const float *ys, unsigned n_points, void *workspace,
                                   float *densities);

/**
 * @brief Hash bytes by xxHash64, with the seed 0.
 *
 * This is the XXH64 of the xxHash library. It reads multi-byte values in the platform's byte order. xxHash's order is
 * little-endian, as is WebAssembly's. The bytes need no alignment.
 *
 * @param bytes The bytes to hash.
 * @param n_bytes The number of bytes.
 * @return The hash of the bytes.
 */
uint64_t somegraphs_hash64(const void *bytes, unsigned n_bytes);

/**
 * @brief Digest bytes by SHA-256, SHA-384 or SHA-512 (FIPS 180-4).
 *
 * These are the digests of subresource integrity (e.g. `sha384-<base64 digest>`). The bytes need no alignment.
 *
 * @param bytes The bytes to digest.
 * @param n_bytes The number of bytes.
 * @param n_digest_bits The bits of the digest: 256, 384 or 512.
 * @param digest Written with the digest: 32, 48 or 64 bytes.
 * @return The number of bytes of the digest, or 0 (writing nothing) if the bits of the digest aren't 256, 384 or 512.
 */
unsigned somegraphs_sha2(const void *bytes, unsigned n_bytes, unsigned n_digest_bits, uint8_t *digest);

#endif
