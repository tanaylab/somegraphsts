#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The flags of a merge: its right node comes first, and (while ordering) its leaves are reversed. A merge's leaves are
// reversed if it was reversed itself, or an odd number of its ancestors were. A forced merge keeps the order of its
// nodes when its leaves are reversed. While ordering by Gruvaeus-Wainer, a merge also notes whether its leaves are all
// of one group, and all of one subgroup.
#define RIGHT_FIRST 1U
#define REVERSED 2U
#define FORCED 4U
#define ONE_GROUP 8U
#define ONE_SUBGROUP 16U

// The flags of a merge, for whether its right node comes first.
static inline unsigned right_first_flags(bool is_right_first) {
    return is_right_first ? RIGHT_FIRST : 0U;
}

// Whether the right node of a merge comes first, given its flags: its own orientation, reversed if its leaves are and
// it isn't forced.
static inline bool is_right_first_merge(unsigned merge_flags) {
    if ((merge_flags & (REVERSED | FORCED)) != REVERSED) {
        return (merge_flags & RIGHT_FIRST) != 0;
    }
    return (merge_flags & RIGHT_FIRST) == 0;
}

// The first position of the leaves of a node, given the position of each leaf and the first position of each merge.
static inline unsigned first_position(unsigned n_entries, const unsigned *positions, const unsigned *firsts,
                                      unsigned node) {
    return node < n_entries ? positions[node] : firsts[node - n_entries];
}

// Fill the flags of each merge with whether its right node comes first in the order. Fill the position of each leaf in
// the order, and the first position of the leaves of each merge.
static void read_orientation(unsigned n_entries, const unsigned *lefts, const unsigned *rights, const unsigned *order,
                             unsigned *positions, unsigned *firsts, unsigned *flags) {
    for (unsigned position = 0; position < n_entries; position += 1) {
        positions[order[position]] = position;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left_first = first_position(n_entries, positions, firsts, lefts[merge]);
        unsigned right_first = first_position(n_entries, positions, firsts, rights[merge]);
        firsts[merge] = left_first < right_first ? left_first : right_first;
        flags[merge] = right_first_flags(right_first < left_first);
    }
}

// The number of leaves under a node.
static inline unsigned node_size(unsigned n_entries, const unsigned *sizes, unsigned node) {
    return node < n_entries ? 1 : sizes[node - n_entries];
}

// Place a node at the start of its range of positions: a leaf in the order, and a merge by noting its start. A merge
// whose parent's leaves are reversed has its own reversal undone or done.
static inline void place_node(unsigned n_entries, unsigned node, unsigned start, bool is_parent_reversed,
                              unsigned *flags, unsigned *starts, unsigned *order) {
    if (node < n_entries) {
        order[start] = node;
    } else {
        starts[node - n_entries] = start;
        flags[node - n_entries] ^= is_parent_reversed ? REVERSED : 0U;
    }
}

// Write the order of the leaves given the flags of each merge. Each merge's leaves take a range of positions, the
// root's all of them. A merge's first node takes the start of its range, and its other node the rest. A reversed
// merge's other node comes first instead, unless the merge is forced. Each merge's nodes are its earlier nodes, so
// going down from the last merge (the root) visits each merge after its parent. Afterwards, each merge's REVERSED flag
// says whether its leaves are reversed, by its own reversal and those of its ancestors.
static void write_order(unsigned n_entries, const unsigned *lefts, const unsigned *rights, const unsigned *sizes,
                        unsigned *flags, unsigned *starts, unsigned *order) {
    if (n_entries < 2) {
        if (n_entries == 1) {
            order[0] = 0;
        }
        return;
    }
    starts[n_entries - 2] = 0;
    for (unsigned merge = n_entries - 1; merge > 0; merge -= 1) {
        unsigned index = merge - 1;
        bool is_reversed = (flags[index] & REVERSED) != 0;
        bool is_right_first = is_right_first_merge(flags[index]);
        unsigned first = is_right_first ? rights[index] : lefts[index];
        unsigned second = is_right_first ? lefts[index] : rights[index];
        place_node(n_entries, first, starts[index], is_reversed, flags, starts, order);
        place_node(n_entries, second, starts[index] + node_size(n_entries, sizes, first), is_reversed, flags, starts,
                   order);
    }
}

// Write the order of the leaves given the flags of each merge (see `write_order`). Then swap the nodes of each merge
// whose right node comes first, so the left node of every merge comes first.
static void write_reoriented_order(unsigned n_entries, unsigned *lefts, unsigned *rights, const unsigned *sizes,
                                   unsigned *flags, unsigned *starts, unsigned *order) {
    write_order(n_entries, lefts, rights, sizes, flags, starts, order);
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        if (is_right_first_merge(flags[merge])) {
            unsigned left = lefts[merge];
            lefts[merge] = rights[merge];
            rights[merge] = left;
        }
    }
}

SOMEGRAPHS_EXPORT(somegraphs_left_first_order)
void somegraphs_left_first_order(unsigned n_entries, const unsigned *lefts, const unsigned *rights,
                                 const unsigned *sizes, void *workspace, unsigned *order) {
    unsigned *flags = workspace;
    unsigned *starts = flags + n_entries;
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        flags[merge] = 0;
    }
    write_order(n_entries, lefts, rights, sizes, flags, starts, order);
}

// Whether a node is tighter than another, so it comes first in R's order: a leaf before a merge, the lower of 2 leaves,
// and the lower of 2 merges, or the earlier of 2 equally high merges.
static inline bool is_tighter(unsigned n_entries, const float *heights, unsigned node, unsigned other_node) {
    bool is_leaf = node < n_entries;
    bool is_other_leaf = other_node < n_entries;
    if (is_leaf && is_other_leaf) {
        return node < other_node;
    }
    if (is_leaf || is_other_leaf) {
        return is_leaf;
    }
    float height = heights[node - n_entries];
    float other_height = heights[other_node - n_entries];
    if (height != other_height) {
        return height < other_height;
    }
    return node < other_node;
}

SOMEGRAPHS_EXPORT(somegraphs_r_compatible_order_f32)
void somegraphs_r_compatible_order_f32(unsigned n_entries, unsigned *lefts, unsigned *rights, const float *heights,
                                       const unsigned *sizes, void *workspace, unsigned *order) {
    unsigned *flags = workspace;
    unsigned *starts = flags + n_entries;
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        flags[merge] = right_first_flags(is_tighter(n_entries, heights, rights[merge], lefts[merge]));
    }
    write_reoriented_order(n_entries, lefts, rights, sizes, flags, starts, order);
}

// What the distances between the ends of the nodes are computed from.
struct entries {
    const float *values;
    unsigned n_entries;
    unsigned n_features;
    enum somegraphs_metric metric;
    const double *workspace;
};

// The distance between 2 leaves.
static inline float leaves_distance(const struct entries *entries, unsigned leaf, unsigned other_leaf) {
    return entries_distance(entries->values, entries->n_entries, entries->n_features, entries->metric,
                            entries->workspace, leaf, other_leaf);
}

// The first and last leaves of the merges, as they are placed, and as they are if reversed (see
// `somegraphs_gruvaeus_wainer_order_f32`).
struct ends {
    unsigned n_entries;
    unsigned *firsts;          // The first leaf of each merge.
    unsigned *lasts;           // The last leaf of each merge.
    unsigned *reversed_firsts; // The first leaf of each merge, if reversed.
    unsigned *reversed_lasts;  // The last leaf of each merge, if reversed.
};

// The first and last leaves of a node.
struct node_ends {
    unsigned first;
    unsigned last;
};

// The first and last leaves of a node, as it is placed, or if reversed.
static inline struct node_ends node_ends(const struct ends *ends, unsigned node, bool is_reversed) {
    if (node < ends->n_entries) {
        return (struct node_ends){node, node};
    }
    unsigned merge = node - ends->n_entries;
    if (is_reversed) {
        return (struct node_ends){ends->reversed_firsts[merge], ends->reversed_lasts[merge]};
    }
    return (struct node_ends){ends->firsts[merge], ends->lasts[merge]};
}

// The ways to place the nodes of a merge: reversing its first node, reversing its second node, and swapping them. The
// arrangements are tried in the order of their values.
#define REVERSE_FIRST 1U
#define REVERSE_SECOND 2U
#define SWAP 4U
#define N_ARRANGEMENTS 8U

// The levels of the groups of the leaves, and their codes.
struct levels {
    enum somegraphs_level groups_level;
    const int *groups;
    enum somegraphs_level subgroups_level;
    const int *subgroups;
};

// Whether either level is numbered.
static bool has_numbered_level(const struct levels *levels) {
    if (levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL) {
        return true;
    }
    return levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL;
}

// Whether the leaves of a node are all of one group (or subgroup), given the flag which says so of a merge.
static inline bool is_one_level(unsigned n_entries, const unsigned *flags, unsigned node, unsigned flag) {
    if (node < n_entries) {
        return true;
    }
    return (flags[node - n_entries] & flag) != 0;
}

// Whether the leaves of 2 nodes are all of one group (or subgroup), given the flag which says so of a merge, the codes
// of the level, and a leaf of each node.
static bool is_same_level(unsigned n_entries, const unsigned *flags, unsigned first_node, unsigned second_node,
                          unsigned flag, const int *codes, unsigned first_leaf, unsigned second_leaf) {
    if (!is_one_level(n_entries, flags, first_node, flag) || !is_one_level(n_entries, flags, second_node, flag)) {
        return false;
    }
    return codes[first_leaf] == codes[second_leaf];
}

// Flag whether the leaves of a merge are all of one group, whether they are all of one subgroup, and whether the merge
// is forced. The tree nests the levels, so a merge joins whole groups, or whole subgroups of one group, or leaves of
// one subgroup. Comparing a leaf of each node tells which.
static void flag_levels(const struct levels *levels, const struct ends *ends, unsigned *flags, unsigned merge,
                        unsigned first_node, unsigned second_node) {
    unsigned n_entries = ends->n_entries;
    unsigned first_leaf = node_ends(ends, first_node, false).first;
    unsigned second_leaf = node_ends(ends, second_node, false).first;
    if (!is_same_level(n_entries, flags, first_node, second_node, ONE_GROUP, levels->groups, first_leaf, second_leaf)) {
        if (levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL) {
            flags[merge] |= FORCED;
        }
        return;
    }
    flags[merge] |= ONE_GROUP;
    if (levels->subgroups_level == SOMEGRAPHS_NO_LEVEL ||
        is_same_level(n_entries, flags, first_node, second_node, ONE_SUBGROUP, levels->subgroups, first_leaf,
                      second_leaf)) {
        flags[merge] |= ONE_SUBGROUP;
    } else if (levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL) {
        flags[merge] |= FORCED;
    }
}

// The distance between the 2 leaves which meet in the middle of a merge, given the arrangement of its nodes.
static float arrangement_distance(const struct entries *entries, const struct ends *ends, unsigned first_node,
                                  unsigned second_node, unsigned arrangement) {
    struct node_ends first = node_ends(ends, first_node, (arrangement & REVERSE_FIRST) != 0);
    struct node_ends second = node_ends(ends, second_node, (arrangement & REVERSE_SECOND) != 0);
    if ((arrangement & SWAP) == 0) {
        return leaves_distance(entries, first.last, second.first);
    }
    return leaves_distance(entries, second.last, first.first);
}

// The arrangement of the nodes of a merge whose 2 leaves meeting in the middle are the nearest. Of equally near
// arrangements, the earliest wins. Reversing a leaf changes nothing, so it isn't tried. Swapping the nodes is only
// tried if `is_swappable`.
static unsigned nearest_arrangement(const struct entries *entries, const struct ends *ends, unsigned first_node,
                                    unsigned second_node, bool is_swappable) {
    unsigned best = 0;
    float best_distance = arrangement_distance(entries, ends, first_node, second_node, best);
    for (unsigned arrangement = 1; arrangement < N_ARRANGEMENTS; arrangement += 1) {
        if (((arrangement & REVERSE_FIRST) != 0 && first_node < ends->n_entries) ||
            ((arrangement & REVERSE_SECOND) != 0 && second_node < ends->n_entries) ||
            ((arrangement & SWAP) != 0 && !is_swappable)) {
            continue;
        }
        float distance = arrangement_distance(entries, ends, first_node, second_node, arrangement);
        if (distance < best_distance) {
            best = arrangement;
            best_distance = distance;
        }
    }
    return best;
}

// Note the ends of a merge, given the arrangement of its nodes: as placed, and if reversed. Reversing the merge
// reverses each of its nodes, and also swaps them, unless it is forced.
static void place_ends(struct ends *ends, unsigned merge, unsigned first_node, unsigned second_node,
                       unsigned arrangement, bool is_forced) {
    struct node_ends head = node_ends(ends, first_node, (arrangement & REVERSE_FIRST) != 0);
    struct node_ends reversed_head = node_ends(ends, first_node, (arrangement & REVERSE_FIRST) == 0);
    struct node_ends tail = node_ends(ends, second_node, (arrangement & REVERSE_SECOND) != 0);
    struct node_ends reversed_tail = node_ends(ends, second_node, (arrangement & REVERSE_SECOND) == 0);
    if ((arrangement & SWAP) != 0) {
        struct node_ends swapped = head;
        head = tail;
        tail = swapped;
        swapped = reversed_head;
        reversed_head = reversed_tail;
        reversed_tail = swapped;
    }
    ends->firsts[merge] = head.first;
    ends->lasts[merge] = tail.last;
    if (is_forced) {
        ends->reversed_firsts[merge] = reversed_head.first;
        ends->reversed_lasts[merge] = reversed_tail.last;
    } else {
        ends->reversed_firsts[merge] = reversed_tail.first;
        ends->reversed_lasts[merge] = reversed_head.last;
    }
}

// The merges are visited in the order they were made, each after its nodes, so each node's ends are known when its
// parent is visited. The reversals are flags, which writing the order applies, so the whole is linear in the number of
// entries (beyond the distances).
SOMEGRAPHS_EXPORT(somegraphs_gruvaeus_wainer_order_f32)
void somegraphs_gruvaeus_wainer_order_f32(const float *values, unsigned n_entries, unsigned n_features,
                                          enum somegraphs_metric metric, unsigned *lefts, unsigned *rights,
                                          const unsigned *sizes, enum somegraphs_level groups_level, const int *groups,
                                          enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                                          unsigned *order) {
    if ((unsigned)groups_level > SOMEGRAPHS_NUMBERED_LEVEL || (unsigned)subgroups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (groups_level == SOMEGRAPHS_NO_LEVEL && subgroups_level != SOMEGRAPHS_NO_LEVEL)) {
        __builtin_trap(); // UNTESTED
    }
    if (n_entries < 2) {
        return;
    }
    double *entries_workspace = workspace;
    prepare_entries(values, n_entries, n_features, metric, entries_workspace);
    unsigned *positions = (unsigned *)(void *)(entries_workspace + ((size_t)n_entries * (n_features + 1)));
    unsigned *firsts = positions + n_entries;
    unsigned *flags = firsts + n_entries;
    unsigned *leaves = flags + n_entries;
    struct ends ends = {
        n_entries, leaves, leaves + n_entries, leaves + (2 * (size_t)n_entries), leaves + (3 * (size_t)n_entries),
    };
    struct entries entries = {values, n_entries, n_features, metric, entries_workspace};
    struct levels levels = {groups_level, groups, subgroups_level, subgroups};
    bool is_numbered = has_numbered_level(&levels);

    read_orientation(n_entries, lefts, rights, order, positions, firsts, flags);
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        bool is_right_first = (flags[merge] & RIGHT_FIRST) != 0;
        unsigned first_node = is_right_first ? rights[merge] : lefts[merge];
        unsigned second_node = is_right_first ? lefts[merge] : rights[merge];
        bool is_swappable = false;
        if (is_numbered) {
            flag_levels(&levels, &ends, flags, merge, first_node, second_node);
            is_swappable = (flags[merge] & FORCED) == 0;
        }
        bool is_forced = (flags[merge] & FORCED) != 0;
        unsigned arrangement = nearest_arrangement(&entries, &ends, first_node, second_node, is_swappable);
        if ((arrangement & REVERSE_FIRST) != 0) {
            flags[first_node - n_entries] ^= REVERSED;
        }
        if ((arrangement & REVERSE_SECOND) != 0) {
            flags[second_node - n_entries] ^= REVERSED;
        }
        if ((arrangement & SWAP) != 0) {
            flags[merge] ^= RIGHT_FIRST;
        }
        place_ends(&ends, merge, first_node, second_node, arrangement, is_forced);
    }
    write_reoriented_order(n_entries, lefts, rights, sizes, flags, firsts, order);
}

// The codes which order the leaves before their base positions: the numbered groups and subgroups (each `NULL` if not
// numbered).
struct leaves_codes {
    const int *groups;
    const int *subgroups;
};

// Whether a leaf goes before another by their codes.
static bool is_lower_codes(const void *context, unsigned leaf, unsigned other_leaf) {
    const struct leaves_codes *codes = context;
    if (codes->groups != NULL && codes->groups[leaf] != codes->groups[other_leaf]) {
        return codes->groups[leaf] < codes->groups[other_leaf];
    }
    if (codes->subgroups == NULL) {
        return false;
    }
    return codes->subgroups[leaf] < codes->subgroups[other_leaf];
}

// Compare the mean of some ranks (their sum over their number) with that of other ranks: -1 if lower, 0 if equal, and
// 1 if higher. The means are compared exactly, by their integer parts, then by their remainders cross-multiplied by the
// numbers. A remainder is less than its number, so this product can't overflow, unlike that of the sums.
static int compare_means(uint64_t sum, uint64_t size, uint64_t other_sum, uint64_t other_size) {
    uint64_t quotient = sum / size;
    uint64_t other_quotient = other_sum / other_size;
    if (quotient != other_quotient) {
        return quotient < other_quotient ? -1 : 1;
    }
    uint64_t scaled_remainder = (sum % size) * other_size;
    uint64_t other_scaled_remainder = (other_sum % other_size) * size;
    if (scaled_remainder != other_scaled_remainder) {
        return scaled_remainder < other_scaled_remainder ? -1 : 1;
    }
    return 0;
}

// The sum of the target ranks of the leaves of a node.
static inline uint64_t node_sum(unsigned n_entries, const unsigned *ranks, const uint64_t *sums, unsigned node) {
    return node < n_entries ? ranks[node] : sums[node - n_entries];
}

// Each leaf's target rank is computed once. The leaves are listed by their base positions, then sorted stably by their
// codes, if any are numbered.
SOMEGRAPHS_EXPORT(somegraphs_positions_order)
void somegraphs_positions_order(unsigned n_entries, unsigned *lefts, unsigned *rights, const unsigned *sizes,
                                const unsigned *targets, enum somegraphs_level groups_level, const int *groups,
                                enum somegraphs_level subgroups_level, const int *subgroups, void *workspace,
                                unsigned *order) {
    if ((unsigned)groups_level > SOMEGRAPHS_NUMBERED_LEVEL || (unsigned)subgroups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (groups_level == SOMEGRAPHS_NO_LEVEL && subgroups_level != SOMEGRAPHS_NO_LEVEL)) {
        __builtin_trap(); // UNTESTED
    }
    if (n_entries < 2) {
        return;
    }
    uint64_t *sums = workspace;
    unsigned *positions = (unsigned *)(void *)(sums + n_entries);
    unsigned *firsts = positions + n_entries;
    unsigned *flags = firsts + n_entries;
    unsigned *leaves = flags + n_entries;
    unsigned *sort_buffer = leaves + n_entries;

    read_orientation(n_entries, lefts, rights, order, positions, firsts, flags);
    if (targets == NULL) {
        for (unsigned position = 0; position < n_entries; position += 1) {
            leaves[position] = order[position];
        }
    } else {
        for (unsigned position = 0; position < n_entries; position += 1) {
            leaves[position] = n_entries;
        }
        for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
            if (targets[leaf] >= n_entries || leaves[targets[leaf]] != n_entries) {
                __builtin_trap(); // UNTESTED
            }
            leaves[targets[leaf]] = leaf;
        }
    }
    struct leaves_codes codes = {
        groups_level == SOMEGRAPHS_NUMBERED_LEVEL ? groups : NULL,
        subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? subgroups : NULL,
    };
    if (codes.groups != NULL || codes.subgroups != NULL) {
        merge_sort(leaves, n_entries, sort_buffer, is_lower_codes, &codes);
    }
    unsigned *ranks = positions;
    for (unsigned rank = 0; rank < n_entries; rank += 1) {
        ranks[leaves[rank]] = rank;
    }

    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        uint64_t left_sum = node_sum(n_entries, ranks, sums, lefts[merge]);
        uint64_t right_sum = node_sum(n_entries, ranks, sums, rights[merge]);
        sums[merge] = left_sum + right_sum;
        int comparison = compare_means(left_sum, node_size(n_entries, sizes, lefts[merge]), right_sum,
                                       node_size(n_entries, sizes, rights[merge]));
        if (comparison != 0) {
            flags[merge] = right_first_flags(comparison > 0);
        }
    }
    write_reoriented_order(n_entries, lefts, rights, sizes, flags, firsts, order);
}
