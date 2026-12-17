#include <stdbool.h>
#include <stddef.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The distance of a tree to itself, and the exclusion of a tree outside the scope (see `struct clustering`).
#define EXCLUDED __builtin_inff()

// The fewest slots which are compacted (see `compact_slots`).
#define MIN_COMPACTED_SLOTS 64

// The units of work (see `count_work`) of each slot which the clustering scans, updates or moves. A slot takes about
// the time of 4 distance terms.
#define SLOT_WORK_UNITS 4U

// The state of a clustering by the Lance-Williams distances.
//
// Each tree lives in a slot, which is a row and a column of the distances. A merged tree lives in the lower of its 2
// trees' slots, and the higher slot dies. So the slots of the live trees are in the order of their lowest leaves, which
// is the order of the tie rule. When at most half of the slots are live, they're compacted into a narrower matrix, in
// the same order.
//
// The trees are clustered within a scope (e.g. a group). A slot outside the scope, or a dead one, has an exclusion of
// +inf, which is added to its distances when finding the nearest tree. The diagonal is +inf too.
struct clustering {
    float *distances;   // The `n_slots` by `n_slots` matrix of the distances between the trees of the slots.
    unsigned n_slots;   // The number of slots.
    unsigned n_entries; // The number of entries (leaves).
    enum somegraphs_linkage linkage;
    float *sizes;           // The number of leaves of the tree of each slot.
    float *exclusions;      // 0 for each slot in the scope, +inf for the others.
    unsigned *nodes;        // The node of the tree of each slot.
    unsigned *leaves;       // The lowest leaf of the tree of each slot.
    unsigned *live_slots;   // The live slots, in ascending order.
    unsigned n_live_slots;  // The number of live slots.
    unsigned *ranks;        // The rank of each live slot among them, while compacting them.
    unsigned *chain;        // The nearest-neighbour chain of slots.
    unsigned chain_length;  // The number of slots in the chain.
    unsigned *positions;    // The slots of the scope's trees in their order, when only adjacent trees merge.
    unsigned n_positions;   // The number of positions.
    float *adjacent;        // The distance between the trees of each position and the next one.
    unsigned *sort_buffer;  // The buffer of the sort of the positions.
    unsigned *lefts;        // The left node of each merge.
    unsigned *rights;       // The right node of each merge.
    float *heights;         // The height of each merge.
    unsigned *merged_sizes; // The number of leaves under each merge.
    unsigned n_merges;      // The number of merges so far.
};

void merge_sort(unsigned *items, unsigned n_items, unsigned *buffer, is_before_function is_before,
                const void *context) {
    unsigned *sources = items;
    unsigned *targets = buffer;
    for (unsigned width = 1; width < n_items; width *= 2) {
        for (unsigned start = 0; start < n_items; start += 2 * width) {
            unsigned middle = start + width < n_items ? start + width : n_items;
            unsigned end = middle + width < n_items ? middle + width : n_items;
            unsigned left = start;
            unsigned right = middle;
            for (unsigned target = start; target < end; target += 1) {
                if (right < end && (left == middle || is_before(context, sources[right], sources[left]))) {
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
    if (sources != items) {
        for (unsigned index = 0; index < n_items; index += 1) {
            items[index] = sources[index];
        }
    }
}

// The lowest index of the least of 4 lanes of values, and that value.
static inline unsigned least_lane(v128_t values, v128_t indices, float *least_value) {
    float lane_values[4];
    unsigned lane_indices[4];
    wasm_v128_store(lane_values, values);
    wasm_v128_store(lane_indices, indices);
    unsigned least_index = lane_indices[0];
    *least_value = lane_values[0];
    for (unsigned lane = 1; lane < 4; lane += 1) {
        if (lane_values[lane] < *least_value ||
            (lane_values[lane] == *least_value && lane_indices[lane] < least_index)) {
            least_index = lane_indices[lane];
            *least_value = lane_values[lane];
        }
    }
    return least_index;
}

// The lowest index of the least of the values (each plus its exclusion, if given), and that value.
//
// Each lane keeps its least value and its lowest index, since a later index replaces it only if its value is less.
__attribute__((always_inline)) static inline unsigned least_index(const float *values, const float *exclusions,
                                                                  unsigned n_values, float *least_value) {
    count_work((uint64_t)n_values * SLOT_WORK_UNITS);
    v128_t least_values = wasm_f32x4_splat(EXCLUDED);
    v128_t least_indices = wasm_i32x4_splat(0);
    v128_t indices = wasm_i32x4_make(0, 1, 2, 3);
    const v128_t step = wasm_i32x4_splat(4);
    unsigned index = 0;
    for (; index + 4 <= n_values; index += 4) {
        v128_t candidates = wasm_v128_load(values + index);
        if (exclusions != NULL) {
            candidates = wasm_f32x4_add(candidates, wasm_v128_load(exclusions + index));
        }
        v128_t is_less = wasm_f32x4_lt(candidates, least_values);
        least_values = wasm_v128_bitselect(candidates, least_values, is_less);
        least_indices = wasm_v128_bitselect(indices, least_indices, is_less);
        indices = wasm_i32x4_add(indices, step);
    }
    unsigned least = least_lane(least_values, least_indices, least_value);
    for (; index < n_values; index += 1) {
        float candidate = exclusions != NULL ? values[index] + exclusions[index] : values[index];
        if (candidate < *least_value) {
            least = index;
            *least_value = candidate;
        }
    }
    return least;
}

// The distance between the trees of 2 slots.
static inline float slots_distance(const struct clustering *state, unsigned slot, unsigned other_slot) {
    return state->distances[((size_t)slot * state->n_slots) + other_slot];
}

// Set each distance of a row to the least (or greatest) of it and the matching distance of another row.
static void update_extreme_distances(float *row, const float *other_row, unsigned n_slots, bool is_greatest) {
    unsigned slot = 0;
    for (; slot + 4 <= n_slots; slot += 4) {
        v128_t distances = wasm_v128_load(row + slot);
        v128_t other_distances = wasm_v128_load(other_row + slot);
        wasm_v128_store(row + slot, is_greatest ? wasm_f32x4_max(distances, other_distances)
                                                : wasm_f32x4_min(distances, other_distances));
    }
    for (; slot < n_slots; slot += 1) {
        if (is_greatest) {
            if (row[slot] < other_row[slot]) {
                row[slot] = other_row[slot];
            }
        } else if (other_row[slot] < row[slot]) {
            row[slot] = other_row[slot];
        }
    }
}

// The Lance-Williams distance of the average linkage.
static inline float average_distance(float distance, float other_distance, float size, float other_size) {
    return ((size * distance) + (other_size * other_distance)) / (size + other_size);
}

// Set each distance of a row (of a tree of a size) to its average linkage with the matching distance of another row
// (of a tree of another size).
static void update_average_distances(float *row, const float *other_row, unsigned n_slots, float size,
                                     float other_size) {
    v128_t sizes = wasm_f32x4_splat(size);
    v128_t other_sizes = wasm_f32x4_splat(other_size);
    v128_t merged_sizes = wasm_f32x4_splat(size + other_size);
    unsigned slot = 0;
    for (; slot + 4 <= n_slots; slot += 4) {
        v128_t distances = wasm_v128_load(row + slot);
        v128_t other_distances = wasm_v128_load(other_row + slot);
        wasm_v128_store(row + slot, wasm_f32x4_div(wasm_f32x4_add(wasm_f32x4_mul(sizes, distances),
                                                                  wasm_f32x4_mul(other_sizes, other_distances)),
                                                   merged_sizes));
    }
    for (; slot < n_slots; slot += 1) {
        row[slot] = average_distance(row[slot], other_row[slot], size, other_size);
    }
}

// The Lance-Williams distance of Ward's linkage. The distances are from a third tree, whose size is given, to 2 trees,
// whose distance and sizes are given.
static inline float ward_distance(float distance, float other_distance, float size, float other_size,
                                  float merged_distance, float third_size) {
    return (((size + third_size) * distance) + ((other_size + third_size) * other_distance) -
            (third_size * merged_distance)) /
           (size + other_size + third_size);
}

// Set each distance of a row (of a tree of a size) to its Ward linkage with the matching distance of another row (of a
// tree of another size), given the distance between these 2 trees and the sizes of the trees of all the slots.
static void update_ward_distances(float *row, const float *other_row, const float *third_sizes, unsigned n_slots,
                                  float size, float other_size, float merged_distance) {
    v128_t sizes = wasm_f32x4_splat(size);
    v128_t other_sizes = wasm_f32x4_splat(other_size);
    v128_t merged_sizes = wasm_f32x4_splat(size + other_size);
    v128_t merged_distances = wasm_f32x4_splat(merged_distance);
    unsigned slot = 0;
    for (; slot + 4 <= n_slots; slot += 4) {
        v128_t distances = wasm_v128_load(row + slot);
        v128_t other_distances = wasm_v128_load(other_row + slot);
        v128_t third = wasm_v128_load(third_sizes + slot);
        v128_t numerators =
            wasm_f32x4_sub(wasm_f32x4_add(wasm_f32x4_mul(wasm_f32x4_add(sizes, third), distances),
                                          wasm_f32x4_mul(wasm_f32x4_add(other_sizes, third), other_distances)),
                           wasm_f32x4_mul(third, merged_distances));
        wasm_v128_store(row + slot, wasm_f32x4_div(numerators, wasm_f32x4_add(merged_sizes, third)));
    }
    for (; slot < n_slots; slot += 1) {
        row[slot] = ward_distance(row[slot], other_row[slot], size, other_size, merged_distance, third_sizes[slot]);
    }
}

// Update the distances of the tree of the low slot, which is merging with the tree of the high slot, by the
// Lance-Williams formula of the linkage. The whole row is updated, dead slots included (harmlessly), then mirrored to
// the column of each live slot.
static void update_distances(struct clustering *state, unsigned low_slot, unsigned high_slot) {
    unsigned n_slots = state->n_slots;
    float *low_row = state->distances + ((size_t)low_slot * n_slots);
    const float *high_row = state->distances + ((size_t)high_slot * n_slots);
    float size = state->sizes[low_slot];
    float other_size = state->sizes[high_slot];
    switch (state->linkage) {
    case SOMEGRAPHS_SINGLE_LINKAGE:
    case SOMEGRAPHS_COMPLETE_LINKAGE:
        update_extreme_distances(low_row, high_row, n_slots, state->linkage == SOMEGRAPHS_COMPLETE_LINKAGE);
        break;
    case SOMEGRAPHS_AVERAGE_LINKAGE:
        update_average_distances(low_row, high_row, n_slots, size, other_size);
        break;
    case SOMEGRAPHS_WARD_LINKAGE:
    case SOMEGRAPHS_WARD_PRESQUARED_LINKAGE:
        update_ward_distances(low_row, high_row, state->sizes, n_slots, size, other_size, low_row[high_slot]);
        break;
    }
    low_row[low_slot] = EXCLUDED;
    for (unsigned rank = 0; rank < state->n_live_slots; rank += 1) {
        unsigned slot = state->live_slots[rank];
        state->distances[((size_t)slot * n_slots) + low_slot] = low_row[slot];
    }
    count_work(((uint64_t)n_slots + state->n_live_slots) * SLOT_WORK_UNITS);
}

// The height of a merge, raised to the height of a node it joins. A leaf's height is 0, which a Ward distance rounded
// below 0 is raised to.
static inline float raised_height(const struct clustering *state, unsigned node, float height) {
    float node_height = node < state->n_entries ? 0.0F : state->heights[node - state->n_entries];
    return node_height > height ? node_height : height;
}

// Merge the trees of 2 slots, given the distance between them. Return the slot of the merged tree (the lower one).
static unsigned merge_slots(struct clustering *state, unsigned slot, unsigned other_slot, float distance) {
    unsigned low_slot = slot < other_slot ? slot : other_slot;
    unsigned high_slot = slot < other_slot ? other_slot : slot;
    unsigned low_node = state->nodes[low_slot];
    unsigned high_node = state->nodes[high_slot];
    unsigned merge = state->n_merges;
    state->lefts[merge] = low_node;
    state->rights[merge] = high_node;
    state->heights[merge] = raised_height(state, high_node, raised_height(state, low_node, distance));
    state->merged_sizes[merge] = (unsigned)(state->sizes[low_slot] + state->sizes[high_slot]);
    state->n_merges += 1;

    update_distances(state, low_slot, high_slot);
    state->nodes[low_slot] = state->n_entries + merge;
    state->sizes[low_slot] += state->sizes[high_slot];
    state->exclusions[high_slot] = EXCLUDED;

    unsigned rank = 0;
    while (state->live_slots[rank] != high_slot) {
        rank += 1;
    }
    for (; rank + 1 < state->n_live_slots; rank += 1) {
        state->live_slots[rank] = state->live_slots[rank + 1];
    }
    state->n_live_slots -= 1;
    return low_slot;
}

// Compact the live slots into a narrower matrix, keeping their order, when at most half of the slots are live (and
// there are enough slots for this to pay). Renumber the slots of the chain and of the positions to match.
//
// Each distance moves to a lower (or the same) offset, and both offsets grow from one distance to the next, so the
// matrix is compacted in place.
static void compact_slots(struct clustering *state) {
    unsigned n_slots = state->n_slots;
    unsigned n_live_slots = state->n_live_slots;
    if (n_slots < MIN_COMPACTED_SLOTS || 2 * n_live_slots > n_slots) {
        return;
    }
    const unsigned *live_slots = state->live_slots;
    for (unsigned rank = 0; rank < n_live_slots; rank += 1) {
        state->ranks[live_slots[rank]] = rank;
        const float *source_row = state->distances + ((size_t)live_slots[rank] * n_slots);
        float *target_row = state->distances + ((size_t)rank * n_live_slots);
        for (unsigned column = 0; column < n_live_slots; column += 1) {
            target_row[column] = source_row[live_slots[column]];
        }
    }
    count_work((uint64_t)n_live_slots * n_live_slots * SLOT_WORK_UNITS);
    for (unsigned rank = 0; rank < n_live_slots; rank += 1) {
        unsigned slot = live_slots[rank];
        state->sizes[rank] = state->sizes[slot];
        state->exclusions[rank] = state->exclusions[slot];
        state->nodes[rank] = state->nodes[slot];
        state->leaves[rank] = state->leaves[slot];
        state->live_slots[rank] = rank;
    }
    for (unsigned index = 0; index < state->chain_length; index += 1) {
        state->chain[index] = state->ranks[state->chain[index]];
    }
    for (unsigned index = 0; index < state->n_positions; index += 1) {
        state->positions[index] = state->ranks[state->positions[index]];
    }
    state->n_slots = n_live_slots;
}

// Cluster the trees of the scope into one, by a nearest-neighbour chain. Each tree's nearest is the next one in the
// chain, until 2 trees are each other's nearest, so they merge, and the rest of the chain remains valid (the linkages
// are reducible). Ties never form a cycle: in one, each tree's nearest would be lower than the tree before it.
static void cluster_freely(struct clustering *state, unsigned n_trees) {
    state->chain_length = 0;
    while (n_trees > 1) {
        if (state->chain_length == 0) {
            unsigned rank = 0;
            while (state->exclusions[state->live_slots[rank]] != 0.0F) {
                rank += 1;
            }
            state->chain[0] = state->live_slots[rank];
            state->chain_length = 1;
        }
        float distance = EXCLUDED;
        while (true) {
            unsigned top = state->chain[state->chain_length - 1];
            unsigned nearest = least_index(state->distances + ((size_t)top * state->n_slots), state->exclusions,
                                           state->n_slots, &distance);
            if (state->chain_length > 1 && nearest == state->chain[state->chain_length - 2]) {
                break;
            }
            if (state->chain_length == n_trees) {
                __builtin_trap(); // UNTESTED
            }
            state->chain[state->chain_length] = nearest;
            state->chain_length += 1;
        }
        state->chain_length -= 2;
        unsigned slot = state->chain[state->chain_length];
        unsigned other_slot = state->chain[state->chain_length + 1];
        merge_slots(state, slot, other_slot, distance);
        for (unsigned index = 0; index < state->chain_length; index += 1) {
            if (state->chain[index] == slot || state->chain[index] == other_slot) {
                state->chain_length = 0; // UNTESTED
            }
        }
        n_trees -= 1;
        compact_slots(state);
    }
    state->chain_length = 0;
}

// What orders the slots of the trees whose adjacent ones merge: the codes of the entries, and the lowest leaf of the
// tree of each slot.
struct slots_ordering {
    const int *codes;
    const unsigned *leaves;
};

// Whether the code of the lowest leaf of the tree of a slot is lower than that of another slot.
static bool is_lower_code(const void *context, unsigned slot, unsigned other_slot) {
    const struct slots_ordering *ordering = context;
    return ordering->codes[ordering->leaves[slot]] < ordering->codes[ordering->leaves[other_slot]];
}

// Cluster the trees of the scope into one, merging only adjacent trees, in the ascending order of the codes of their
// lowest leaves. Each tree of the scope must have a different code.
static void cluster_adjacent(struct clustering *state, const int *codes) {
    state->n_positions = 0;
    for (unsigned rank = 0; rank < state->n_live_slots; rank += 1) {
        unsigned slot = state->live_slots[rank];
        if (state->exclusions[slot] == 0.0F) {
            state->positions[state->n_positions] = slot;
            state->n_positions += 1;
        }
    }
    struct slots_ordering ordering = {codes, state->leaves};
    merge_sort(state->positions, state->n_positions, state->sort_buffer, is_lower_code, &ordering);
    for (unsigned position = 0; position + 1 < state->n_positions; position += 1) {
        state->adjacent[position] = slots_distance(state, state->positions[position], state->positions[position + 1]);
    }
    while (state->n_positions > 1) {
        float distance = EXCLUDED;
        unsigned position = least_index(state->adjacent, NULL, state->n_positions - 1, &distance);
        state->positions[position] =
            merge_slots(state, state->positions[position], state->positions[position + 1], distance);
        for (unsigned later = position + 1; later + 1 < state->n_positions; later += 1) {
            state->positions[later] = state->positions[later + 1];
            state->adjacent[later - 1] = state->adjacent[later];
        }
        state->n_positions -= 1;
        compact_slots(state);
        if (position > 0) {
            state->adjacent[position - 1] =
                slots_distance(state, state->positions[position - 1], state->positions[position]);
        }
        if (position + 1 < state->n_positions) {
            state->adjacent[position] =
                slots_distance(state, state->positions[position], state->positions[position + 1]);
        }
    }
    state->n_positions = 0;
}

// Cluster the trees of each scope into one. A scope holds the live trees whose lowest leaves have the same group and
// subgroup codes (each compared only if given). If ordering codes are given, only adjacent trees merge (see
// `cluster_adjacent`).
static void cluster_scopes(struct clustering *state, const int *groups, const int *subgroups,
                           const int *ordering_codes) {
    // The scope of each live slot is clustered into it, so the following live slots are of the following scopes.
    for (unsigned scope_rank = 0; scope_rank < state->n_live_slots; scope_rank += 1) {
        unsigned scope_leaf = state->leaves[state->live_slots[scope_rank]];
        unsigned n_trees = 0;
        for (unsigned rank = 0; rank < state->n_live_slots; rank += 1) {
            unsigned slot = state->live_slots[rank];
            unsigned leaf = state->leaves[slot];
            if ((groups != NULL && groups[leaf] != groups[scope_leaf]) ||
                (subgroups != NULL && subgroups[leaf] != subgroups[scope_leaf])) {
                state->exclusions[slot] = EXCLUDED;
            } else {
                state->exclusions[slot] = 0.0F;
                n_trees += 1;
            }
        }
        count_work((uint64_t)state->n_live_slots * SLOT_WORK_UNITS);
        if (n_trees > 1) {
            if (ordering_codes == NULL) {
                cluster_freely(state, n_trees);
            } else {
                cluster_adjacent(state, ordering_codes);
            }
        }
    }
}

// Lower the distance of each entry outside the tree to the tree, by its distance to the entry just added to the tree,
// whose distances are given. Note that entry as the parent of each lowered one. Return the entry nearest to the tree
// (the lowest of equals), and its distance.
static unsigned relax_distances(const float *added_distances, const float *exclusions, float *tree_distances,
                                unsigned *parents, unsigned added_entry, unsigned n_entries, float *least_distance) {
    v128_t least_distances = wasm_f32x4_splat(EXCLUDED);
    v128_t least_entries = wasm_i32x4_splat(0);
    v128_t entries = wasm_i32x4_make(0, 1, 2, 3);
    const v128_t step = wasm_i32x4_splat(4);
    const v128_t added_entries = wasm_i32x4_splat((int)added_entry);
    unsigned entry = 0;
    for (; entry + 4 <= n_entries; entry += 4) {
        v128_t candidates = wasm_f32x4_add(wasm_v128_load(added_distances + entry), wasm_v128_load(exclusions + entry));
        v128_t distances = wasm_v128_load(tree_distances + entry);
        v128_t is_lower = wasm_f32x4_lt(candidates, distances);
        distances = wasm_v128_bitselect(candidates, distances, is_lower);
        wasm_v128_store(tree_distances + entry, distances);
        wasm_v128_store(parents + entry, wasm_v128_bitselect(added_entries, wasm_v128_load(parents + entry), is_lower));
        v128_t is_less = wasm_f32x4_lt(distances, least_distances);
        least_distances = wasm_v128_bitselect(distances, least_distances, is_less);
        least_entries = wasm_v128_bitselect(entries, least_entries, is_less);
        entries = wasm_i32x4_add(entries, step);
    }
    unsigned least = least_lane(least_distances, least_entries, least_distance);
    for (; entry < n_entries; entry += 1) {
        float candidate = added_distances[entry] + exclusions[entry];
        if (candidate < tree_distances[entry]) {
            tree_distances[entry] = candidate;
            parents[entry] = added_entry;
        }
        if (tree_distances[entry] < *least_distance) {
            least = entry;
            *least_distance = tree_distances[entry];
        }
    }
    count_work((uint64_t)n_entries * SLOT_WORK_UNITS);
    return least;
}

// Whether an edge is shorter than another, given the lengths of the edges.
static bool is_shorter_edge(const void *context, unsigned edge, unsigned other_edge) {
    const float *lengths = context;
    return lengths[edge] < lengths[other_edge];
}

// The root of the tree of an entry, by a union-find whose root of each tree is its lowest entry. The path is halved.
static unsigned union_root(unsigned *union_parents, unsigned entry) {
    while (union_parents[entry] != entry) {
        union_parents[entry] = union_parents[union_parents[entry]];
        entry = union_parents[entry];
    }
    return entry;
}

// Cluster by the single linkage, from the minimum spanning tree of the entries (by Prim's algorithm). The edges of the
// tree, from the shortest to the longest (the first found of equals), each merge the trees of their 2 entries.
static void single_linkage(const float *distances, unsigned n_entries, void *workspace, unsigned *lefts,
                           unsigned *rights, float *heights, unsigned *sizes) {
    float *floats = workspace;
    unsigned *words = workspace;
    float *exclusions = floats;
    float *tree_distances = floats + n_entries;
    float *edge_lengths = floats + ((size_t)2 * n_entries);
    unsigned *parents = words + ((size_t)3 * n_entries);
    unsigned *edge_sources = words + ((size_t)4 * n_entries);
    unsigned *edge_targets = words + ((size_t)5 * n_entries);
    unsigned *edge_order = words + ((size_t)6 * n_entries);
    unsigned *sort_buffer = words + ((size_t)7 * n_entries);
    unsigned *union_parents = words + ((size_t)8 * n_entries);
    unsigned *union_nodes = words + ((size_t)9 * n_entries);

    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        exclusions[entry] = 0.0F;
        tree_distances[entry] = EXCLUDED;
        parents[entry] = 0;
        union_parents[entry] = entry;
        union_nodes[entry] = entry;
    }
    unsigned added_entry = 0;
    for (unsigned edge = 0; edge + 1 < n_entries; edge += 1) {
        exclusions[added_entry] = EXCLUDED;
        tree_distances[added_entry] = EXCLUDED;
        unsigned nearest = relax_distances(distances + ((size_t)added_entry * n_entries), exclusions, tree_distances,
                                           parents, added_entry, n_entries, &edge_lengths[edge]);
        edge_sources[edge] = parents[nearest];
        edge_targets[edge] = nearest;
        edge_order[edge] = edge;
        added_entry = nearest;
    }
    merge_sort(edge_order, n_entries - 1, sort_buffer, is_shorter_edge, edge_lengths);

    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned edge = edge_order[merge];
        unsigned root = union_root(union_parents, edge_sources[edge]);
        unsigned other_root = union_root(union_parents, edge_targets[edge]);
        unsigned low_root = root < other_root ? root : other_root;
        unsigned high_root = root < other_root ? other_root : root;
        lefts[merge] = union_nodes[low_root];
        rights[merge] = union_nodes[high_root];
        heights[merge] = edge_lengths[edge];
        sizes[merge] = 0;
        for (unsigned side = 0; side < 2; side += 1) {
            unsigned node = side == 0 ? lefts[merge] : rights[merge];
            sizes[merge] += node < n_entries ? 1 : sizes[node - n_entries];
        }
        union_parents[high_root] = low_root;
        union_nodes[low_root] = n_entries + merge;
    }
}

// Square each of some values.
static void square_values(float *values, size_t n_values) {
    size_t index = 0;
    for (; index + 4 <= n_values; index += 4) {
        v128_t loaded = wasm_v128_load(values + index);
        wasm_v128_store(values + index, wasm_f32x4_mul(loaded, loaded));
    }
    for (; index < n_values; index += 1) {
        values[index] *= values[index];
    }
    count_work(n_values * SLOT_WORK_UNITS);
}

// The groups are clustered in phases: first the entries of each subgroup (or group), then the subgroups of each group
// (if any), then the groups. A numbered level merges only adjacent trees, by their codes.
SOMEGRAPHS_EXPORT(somegraphs_cluster_f32)
void somegraphs_cluster_f32(float *distances, unsigned n_entries, enum somegraphs_linkage linkage,
                            enum somegraphs_level groups_level, const int *groups,
                            enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                            unsigned *lefts, unsigned *rights, float *heights, unsigned *sizes) {
    if ((unsigned)linkage > SOMEGRAPHS_WARD_PRESQUARED_LINKAGE || (unsigned)groups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (unsigned)subgroups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (groups_level == SOMEGRAPHS_NO_LEVEL && subgroups_level != SOMEGRAPHS_NO_LEVEL)) {
        __builtin_trap(); // UNTESTED
    }
    if (n_entries < 2) {
        return;
    }
    if (linkage == SOMEGRAPHS_SINGLE_LINKAGE && groups_level == SOMEGRAPHS_NO_LEVEL) {
        single_linkage(distances, n_entries, workspace, lefts, rights, heights, sizes);
        return;
    }

    float *floats = workspace;
    unsigned *words = workspace;
    struct clustering state = {
        .distances = distances,
        .n_slots = n_entries,
        .n_entries = n_entries,
        .linkage = linkage,
        .sizes = floats,
        .exclusions = floats + n_entries,
        .adjacent = floats + ((size_t)2 * n_entries),
        .nodes = words + ((size_t)3 * n_entries),
        .leaves = words + ((size_t)4 * n_entries),
        .live_slots = words + ((size_t)5 * n_entries),
        .n_live_slots = n_entries,
        .ranks = words + ((size_t)6 * n_entries),
        .chain = words + ((size_t)7 * n_entries),
        .chain_length = 0,
        .positions = words + ((size_t)8 * n_entries),
        .n_positions = 0,
        .sort_buffer = words + ((size_t)9 * n_entries),
        .lefts = lefts,
        .rights = rights,
        .heights = heights,
        .merged_sizes = sizes,
        .n_merges = 0,
    };
    bool is_ward = linkage == SOMEGRAPHS_WARD_LINKAGE;
    if (is_ward) {
        square_values(distances, (size_t)n_entries * n_entries);
    }
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        distances[((size_t)entry * n_entries) + entry] = EXCLUDED;
        state.sizes[entry] = 1.0F;
        state.exclusions[entry] = 0.0F;
        state.nodes[entry] = entry;
        state.leaves[entry] = entry;
        state.live_slots[entry] = entry;
    }

    if (groups_level != SOMEGRAPHS_NO_LEVEL) {
        if (subgroups_level != SOMEGRAPHS_NO_LEVEL) {
            cluster_scopes(&state, groups, subgroups, NULL);
            cluster_scopes(&state, groups, NULL, subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? subgroups : NULL);
        } else {
            cluster_scopes(&state, groups, NULL, NULL);
        }
    }
    cluster_scopes(&state, NULL, NULL, groups_level == SOMEGRAPHS_NUMBERED_LEVEL ? groups : NULL);

    if (is_ward) {
        for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
            heights[merge] = __builtin_sqrtf(heights[merge]);
        }
    }
}
