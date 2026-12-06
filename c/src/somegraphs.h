/**
 * @file somegraphs.h
 * @brief The numeric functions of SomeGraphs.js, compiled to WebAssembly.
 *
 * All functions are single-threaded and allocate no memory. The caller owns every buffer. Under WebAssembly, pointers
 * are byte offsets into the module's linear memory.
 */
#ifndef SOMEGRAPHS_H
#define SOMEGRAPHS_H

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
 * These are the values of the schema's `HeatmapMetric`. Each is the same metric as one of Distances.jl's.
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
 * entry has no correlation, and an all-zero entry has no cosine similarity. Such an entry is a bad entry for its
 * metric. If there is one, nothing is written to the distances, and the result is the index of the first bad entry. The
 * caller must check the result.
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps (in WebAssembly, an `unreachable`).
 * @param workspace Room for `n_entries * (n_features + 1)` Float64 values: the norm of each entry, and the entries
 *     centred in Float64. Only the correlation and cosine metrics use it.
 * @param distances The entries by entries matrix to fill with the distances.
 * @return -1 if the distances were computed, otherwise the index of the first bad entry.
 */
int somegraphs_pairwise_distances_f32(const float *values, unsigned n_entries, unsigned n_features,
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
 * node of a merge is the one whose lowest leaf is lower. The order of the leaves isn't computed here.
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

#endif
