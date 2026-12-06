/**
 * @file internal.h
 * @brief The functions which the C sources share. They aren't exported from the WebAssembly module.
 */
#ifndef SOMEGRAPHS_INTERNAL_H
#define SOMEGRAPHS_INTERNAL_H

#include <stdbool.h>

#include "somegraphs.h"

/**
 * @brief A bump allocator of a workspace.
 *
 * Without a base, it only counts the bytes, so the size of a workspace and its layout come from the same code.
 */
struct arena {
    /** The start of the workspace, or `NULL` to only count the bytes. */
    char *base;
    /** The number of bytes taken so far. */
    uint64_t n_bytes;
};

/**
 * @brief Take room for some items of a size from a workspace, aligned to 8 bytes.
 *
 * @param arena The allocator of the workspace.
 * @param n_items The number of items.
 * @param item_size The size of each item, in bytes.
 * @return The room, or `NULL` if the arena has no base.
 */
void *take(struct arena *arena, uint64_t n_items, uint64_t item_size);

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

/**
 * @brief Whether a segment passes over a circle (touching doesn't count).
 *
 * A segment of no length is over the circle if its point is.
 *
 * @param start_x The X of the segment's start.
 * @param start_y The Y of the segment's start.
 * @param end_x The X of the segment's end.
 * @param end_y The Y of the segment's end.
 * @param center_x The X of the circle's center.
 * @param center_y The Y of the circle's center.
 * @param radius The circle's radius.
 * @return Whether the segment is over the circle.
 */
bool is_segment_over_circle(double start_x, double start_y, double end_x, double end_y, double center_x,
                            double center_y, double radius);

/**
 * @brief Whether two segments cross (touching doesn't count).
 *
 * Segments whose bounding boxes don't overlap don't cross, even if they are so nearly on one line that the rounding of
 * their turns would see them cross.
 *
 * @param first_start_x The X of the first segment's start.
 * @param first_start_y The Y of the first segment's start.
 * @param first_end_x The X of the first segment's end.
 * @param first_end_y The Y of the first segment's end.
 * @param second_start_x The X of the second segment's start.
 * @param second_start_y The Y of the second segment's start.
 * @param second_end_x The X of the second segment's end.
 * @param second_end_y The Y of the second segment's end.
 * @return Whether the segments cross.
 */
bool do_segments_cross(double first_start_x, double first_start_y, double first_end_x, double first_end_y,
                       double second_start_x, double second_start_y, double second_end_x, double second_end_y);

#endif
