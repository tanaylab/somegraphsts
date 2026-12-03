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

#endif
