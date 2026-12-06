#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The flags of a merge: its right node comes first, and (while ordering) its leaves are reversed. A merge's leaves are
// reversed if it was reversed itself, or an odd number of its ancestors were.
#define RIGHT_FIRST 1U
#define REVERSED 2U

// The flags of a merge, for whether its right node comes first.
static inline unsigned right_first_flags(bool is_right_first) {
    return is_right_first ? RIGHT_FIRST : 0U;
}

// Whether the right node of a merge comes first, given its flags: its own orientation, reversed if its leaves are.
static inline bool is_right_first_merge(unsigned merge_flags) {
    if ((merge_flags & REVERSED) == 0) {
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
// merge's other node comes first instead. Each merge's nodes are its earlier nodes, so going down from the last merge
// (the root) visits each merge after its parent. Afterwards, each merge's REVERSED flag says whether its leaves are
// reversed, by its own reversal and those of its ancestors.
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

// The first and last leaves of the nodes, in their current orientation.
struct ends {
    unsigned n_entries;
    unsigned *firsts; // The first leaf of each merge.
    unsigned *lasts;  // The last leaf of each merge.
};

// The first leaf of a node.
static inline unsigned first_end(const struct ends *ends, unsigned node) {
    return node < ends->n_entries ? node : ends->firsts[node - ends->n_entries];
}

// The last leaf of a node.
static inline unsigned last_end(const struct ends *ends, unsigned node) {
    return node < ends->n_entries ? node : ends->lasts[node - ends->n_entries];
}

// Reverse a node, which is a merge: flag it, and swap its ends.
static inline void reverse_node(struct ends *ends, unsigned *flags, unsigned node) {
    unsigned merge = node - ends->n_entries;
    flags[merge] ^= REVERSED;
    unsigned first = ends->firsts[merge];
    ends->firsts[merge] = ends->lasts[merge];
    ends->lasts[merge] = first;
}

// The choices of a merge, in the order of the tie rule.
enum choice {
    KEEP_BOTH = 0,
    REVERSE_FIRST = 1,
    REVERSE_SECOND = 2,
    REVERSE_BOTH = 3,
};

// Choose the reversals of the nodes of a merge, whose first and second nodes are given, by the nearest leaves meeting
// in the middle. A leaf isn't reversed, so its choices are the same as the others and aren't tried.
static enum choice nearest_choice(const struct entries *entries, const struct ends *ends, unsigned first_node,
                                  unsigned second_node) {
    unsigned first_start = first_end(ends, first_node);
    unsigned first_finish = last_end(ends, first_node);
    unsigned second_start = first_end(ends, second_node);
    unsigned second_finish = last_end(ends, second_node);
    bool is_first_reversible = first_node >= ends->n_entries;
    bool is_second_reversible = second_node >= ends->n_entries;
    enum choice best = KEEP_BOTH;
    float best_distance = leaves_distance(entries, first_finish, second_start);
    if (is_first_reversible) {
        float distance = leaves_distance(entries, first_start, second_start);
        if (distance < best_distance) {
            best = REVERSE_FIRST;
            best_distance = distance;
        }
    }
    if (is_second_reversible) {
        float distance = leaves_distance(entries, first_finish, second_finish);
        if (distance < best_distance) {
            best = REVERSE_SECOND;
            best_distance = distance;
        }
    }
    if (is_first_reversible && is_second_reversible &&
        leaves_distance(entries, first_start, second_finish) < best_distance) {
        best = REVERSE_BOTH;
    }
    return best;
}

// The merges are visited in the order they were made, each after its nodes, so each node's ends are known when its
// parent is visited. The reversals are flags, which writing the order applies, so the whole is linear in the number of
// entries (beyond the distances).
SOMEGRAPHS_EXPORT(somegraphs_gruvaeus_wainer_order_f32)
int somegraphs_gruvaeus_wainer_order_f32(const float *values, unsigned n_entries, unsigned n_features,
                                         enum somegraphs_metric metric, unsigned *lefts, unsigned *rights,
                                         const unsigned *sizes, void *workspace, unsigned *order) {
    double *entries_workspace = workspace;
    int bad_entry = prepare_entries(values, n_entries, n_features, metric, entries_workspace);
    if (bad_entry >= 0) {
        return bad_entry;
    }
    if (n_entries < 2) {
        return -1;
    }
    unsigned *positions = (unsigned *)(void *)(entries_workspace + ((size_t)n_entries * (n_features + 1)));
    unsigned *firsts = positions + n_entries;
    unsigned *flags = firsts + n_entries;
    struct ends ends = {n_entries, flags + n_entries, flags + (2 * (size_t)n_entries)};
    struct entries entries = {values, n_entries, n_features, metric, entries_workspace};

    read_orientation(n_entries, lefts, rights, order, positions, firsts, flags);
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        bool is_right_first = (flags[merge] & RIGHT_FIRST) != 0;
        unsigned first_node = is_right_first ? rights[merge] : lefts[merge];
        unsigned second_node = is_right_first ? lefts[merge] : rights[merge];
        enum choice choice = nearest_choice(&entries, &ends, first_node, second_node);
        if (choice == REVERSE_FIRST || choice == REVERSE_BOTH) {
            reverse_node(&ends, flags, first_node);
        }
        if (choice == REVERSE_SECOND || choice == REVERSE_BOTH) {
            reverse_node(&ends, flags, second_node);
        }
        ends.firsts[merge] = first_end(&ends, first_node);
        ends.lasts[merge] = last_end(&ends, second_node);
    }
    write_reoriented_order(n_entries, lefts, rights, sizes, flags, firsts, order);
    return -1;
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
