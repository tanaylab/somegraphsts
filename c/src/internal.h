/**
 * @file internal.h
 * @brief The functions which the C sources share. They aren't exported from the WebAssembly module.
 */
#ifndef SOMEGRAPHS_INTERNAL_H
#define SOMEGRAPHS_INTERNAL_H

#include <stdbool.h>

#include "somegraphs.h"

/** Whether an item goes before another in a sort, given the context of the sort. */
typedef bool (*is_before_function)(const void *context, unsigned item, unsigned other_item);

/**
 * @brief Sort items stably, by a bottom-up merge sort.
 *
 * @param items The items to sort.
 * @param n_items The number of items.
 * @param buffer Room for `n_items` items.
 * @param is_before Whether an item goes before another.
 * @param context The context given to `is_before`.
 */
void merge_sort(unsigned *items, unsigned n_items, unsigned *buffer, is_before_function is_before, const void *context);

/**
 * @brief Prepare the entries for computing their distances one pair at a time (see `entries_distance`).
 *
 * The correlation and cosine metrics fill the workspace, as `somegraphs_pairwise_distances_f32` does. They find the
 * same bad entry, if there is one. The other metrics need nothing.
 *
 * @param values The entries by features matrix of the values.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps.
 * @param workspace Room for `n_entries * (n_features + 1)` Float64 values.
 * @return -1 if the entries are ready, otherwise the index of the first bad entry.
 */
int prepare_entries(const float *values, unsigned n_entries, unsigned n_features, enum somegraphs_metric metric,
                    double *workspace);

/**
 * @brief The distance between 2 entries.
 *
 * It is bit-identical to the entry of the matrix of `somegraphs_pairwise_distances_f32`, in either order of the
 * entries.
 *
 * @param values The entries by features matrix of the values.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances. Any other value traps.
 * @param workspace The workspace which `prepare_entries` filled.
 * @param entry The index of an entry.
 * @param other_entry The index of the other entry.
 * @return The distance between the entries.
 */
float entries_distance(const float *values, unsigned n_entries, unsigned n_features, enum somegraphs_metric metric,
                       const double *workspace, unsigned entry, unsigned other_entry);

#endif
