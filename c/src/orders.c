#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "internal.h"
#include "simd.h"
#include "somegraphs.h"

// The flags of a merge: its right node comes first, and (while ordering) its leaves are reversed. A merge's leaves are
// reversed if it was reversed itself, or an odd number of its ancestors were. A forced merge keeps the order of its
// nodes when its leaves are reversed. While ordering by Gruvaeus-Wainer, a merge also notes whether its leaves are all
// of one group, and all of one subgroup. While ordering by banded anti-Robinson, a merge also notes whether some merge
// in it is forced, and whether its reversal is pending.
#define RIGHT_FIRST 1U
#define REVERSED 2U
#define FORCED 4U
#define ONE_GROUP 8U
#define ONE_SUBGROUP 16U
#define FORCED_INSIDE 32U
#define PENDING 64U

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
    count_work(entries->n_features);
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

// Trap on unknown levels, and on subgroups without groups.
static void check_levels(enum somegraphs_level groups_level, enum somegraphs_level subgroups_level) {
    if ((unsigned)groups_level > SOMEGRAPHS_NUMBERED_LEVEL || (unsigned)subgroups_level > SOMEGRAPHS_NUMBERED_LEVEL ||
        (groups_level == SOMEGRAPHS_NO_LEVEL && subgroups_level != SOMEGRAPHS_NO_LEVEL)) {
        __builtin_trap(); // UNTESTED
    }
}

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
// one subgroup. Comparing a leaf of each node tells which. The leaves of the merges give a leaf of each node.
static void flag_levels(const struct levels *levels, unsigned n_entries, const unsigned *leaves, unsigned *flags,
                        unsigned merge, unsigned first_node, unsigned second_node) {
    unsigned first_leaf = first_node < n_entries ? first_node : leaves[first_node - n_entries];
    unsigned second_leaf = second_node < n_entries ? second_node : leaves[second_node - n_entries];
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
    check_levels(groups_level, subgroups_level);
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
            flag_levels(&levels, n_entries, ends.firsts, flags, merge, first_node, second_node);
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

// The banded anti-Robinson search (see `somegraphs_banded_anti_robinson_order_f32`): with fewer leaves than this, each
// merge tries 7 moves, and otherwise 2. It stops after this many passes, or after a pass which lowers the cost by less
// than this part of it.
#define BAR_MANY_LEAVES 300U
#define BAR_MAX_PASSES 10U
#define BAR_MIN_PASS_GAIN 1e-3

// The units of work (see `count_work`) of each pair which the banded anti-Robinson search weighs, and of each distance
// it moves. One takes about the time of 2 distance terms.
#define BAR_WORK_UNITS 2U

// The moves of a merge with few leaves, as whether they reverse its first node, its second node, and then the whole
// merge, in the order of R's `DendSer`. Of equally good moves, the first wins.
#define REVERSE_MERGE 8U
#define N_FEW_LEAVES_MOVES 7U
static const unsigned FEW_LEAVES_MOVES[N_FEW_LEAVES_MOVES] = {
    REVERSE_MERGE,
    REVERSE_FIRST | REVERSE_MERGE,
    REVERSE_SECOND | REVERSE_MERGE,
    REVERSE_FIRST | REVERSE_SECOND | REVERSE_MERGE,
    REVERSE_FIRST,
    REVERSE_SECOND,
    REVERSE_FIRST | REVERSE_SECOND,
};

// The state of the banded anti-Robinson search. The distances are kept in the current order of the leaves, so the
// change in cost of a move reads only the pairs it changes. Each merge knows which of its nodes is placed first, and
// where its leaves start. A reversal of a merge is pending in its flags until the merge is visited. Then it passes to
// its nodes.
struct bar {
    float *distances;      // The column-major matrix of the distances, in the current order of the leaves.
    float *buffer;         // The distances of a row or a column, while moving leaves.
    unsigned n_entries;    // The number of leaves.
    unsigned band;         // The largest offset between 2 leaves whose distance counts.
    unsigned *order;       // The leaf at each position.
    const unsigned *sizes; // The number of leaves of each merge.
    unsigned *flags;       // The flags of each merge.
    unsigned *firsts;      // The node of each merge which is placed first.
    unsigned *seconds;     // The node of each merge which is placed second.
    unsigned *starts;      // The first position of the leaves of each merge.
    unsigned *positions;   // The position of each leaf (while reversing a node).
    unsigned *stack;       // The nodes to visit while reversing a node, each with whether it is reversed.
    unsigned *reversed;    // The positions of the leaves of a node, in the order its reversal puts them.
    unsigned *moved;       // The positions of the leaves of a merge, in the order a move puts them.
    unsigned *best;        // The positions of the leaves of a merge, in the order its best move puts them.
};

// The distance between the leaves at 2 positions.
static inline double bar_distance(const struct bar *bar, unsigned row, unsigned column) {
    return (double)bar->distances[row + ((size_t)column * bar->n_entries)];
}

// The weight of the distance between 2 leaves at an offset from each other within the band.
static inline double bar_weight(const struct bar *bar, unsigned offset) {
    return (double)(bar->band + 1 - offset);
}

// The lowest position within the band of a position.
static inline unsigned band_low(const struct bar *bar, unsigned position) {
    return position > bar->band ? position - bar->band : 0;
}

// The highest position within the band of a position.
static inline unsigned band_high(const struct bar *bar, unsigned position) {
    return position + bar->band < bar->n_entries ? position + bar->band : bar->n_entries - 1;
}

// The banded anti-Robinson cost of the current order: the distance of each 2 leaves at most `band` positions apart,
// weighted by `band + 1` minus their offset.
static double bar_cost(const struct bar *bar) {
    double cost = 0.0;
    for (unsigned column = 1; column < bar->n_entries; column += 1) {
        for (unsigned row = band_low(bar, column); row < column; row += 1) {
            cost += bar_weight(bar, column - row) * bar_distance(bar, row, column);
        }
    }
    count_work((uint64_t)bar->n_entries * bar->band * BAR_WORK_UNITS);
    return cost;
}

// The change in cost from mirroring the positions `start` to `stop`. Pairs inside keep their offsets, so only the pairs
// which cross the edges of the range change.
static double mirror_change(const struct bar *bar, unsigned start, unsigned stop) {
    double change = 0.0;
    uint64_t n_pairs = 0;
    for (unsigned other = band_low(bar, start); other < start; other += 1) {
        unsigned last = other + bar->band < stop ? other + bar->band : stop;
        n_pairs += last - start + 1;
        double other_change = 0.0;
        for (unsigned position = start; position <= last; position += 1) {
            other_change += bar_weight(bar, position - other) *
                            (bar_distance(bar, start + stop - position, other) - bar_distance(bar, position, other));
        }
        change += other_change;
    }
    for (unsigned other = stop + 1; other <= band_high(bar, stop); other += 1) {
        unsigned first = band_low(bar, other) > start ? band_low(bar, other) : start;
        n_pairs += stop - first + 1;
        double other_change = 0.0;
        for (unsigned position = first; position <= stop; position += 1) {
            other_change += bar_weight(bar, other - position) *
                            (bar_distance(bar, start + stop - position, other) - bar_distance(bar, position, other));
        }
        change += other_change;
    }
    count_work(n_pairs * BAR_WORK_UNITS);
    return change;
}

// The weighted sum of the distances of the leaves at the positions `first` to `last` (none if `last` is lower) from the
// leaf at `other`, if they were moved by `shift`. All the moved leaves must be within the band of `other`.
static double weighted_sum(const struct bar *bar, int64_t first, int64_t last, int64_t other, int64_t shift) {
    if (last >= first) {
        count_work((uint64_t)(last - first + 1) * BAR_WORK_UNITS);
    }
    double total = 0.0;
    for (int64_t position = first; position <= last; position += 1) {
        int64_t offset = position + shift - other;
        total += bar_weight(bar, (unsigned)(offset < 0 ? -offset : offset)) *
                 bar_distance(bar, (unsigned)position, (unsigned)other);
    }
    return total;
}

// The lower of 2 positions.
static inline int64_t min_position(int64_t position, int64_t other_position) {
    return position < other_position ? position : other_position;
}

// The higher of 2 positions.
static inline int64_t max_position(int64_t position, int64_t other_position) {
    return position > other_position ? position : other_position;
}

// The change in cost from swapping the positions `start` to `split - 1` with the positions `split` to `stop`. Pairs
// inside each part keep their offsets, so only the pairs between the parts, and the pairs which cross the edges of the
// range, change.
static double swapped_change(const struct bar *bar, int64_t start, int64_t split, int64_t stop) {
    int64_t band = bar->band;
    int64_t first_length = split - start;
    int64_t second_length = stop - split + 1;
    int64_t total_length = stop - start + 1;
    double change = 0.0;

    // The pairs between the parts which are within the band before the swap, and then the ones within it after it.
    for (int64_t second = split; second <= min_position(stop, split - 1 + band); second += 1) {
        change -= weighted_sum(bar, max_position(start, second - band), split - 1, second, 0);
    }
    for (int64_t second = max_position(split, start + total_length - band); second <= stop; second += 1) {
        change += weighted_sum(bar, start, min_position(split - 1, second - total_length + band), second, total_length);
    }

    for (int64_t other = max_position(0, start - band); other < start; other += 1) {
        change -= weighted_sum(bar, start, min_position(split - 1, other + band), other, 0);
        change += weighted_sum(bar, start, min_position(split - 1, other + band - second_length), other, second_length);
        change -= weighted_sum(bar, split, min_position(stop, other + band), other, 0);
        change += weighted_sum(bar, split, min_position(stop, other + band + first_length), other, -first_length);
    }
    for (int64_t other = stop + 1; other <= min_position((int64_t)bar->n_entries - 1, stop + band); other += 1) {
        change -= weighted_sum(bar, max_position(start, other - band), split - 1, other, 0);
        change += weighted_sum(bar, max_position(start, other - band - second_length), split - 1, other, second_length);
        change -= weighted_sum(bar, max_position(split, other - band), stop, other, 0);
        change += weighted_sum(bar, max_position(split, other - band + first_length), stop, other, -first_length);
    }
    return change;
}

// The change in cost from moving the leaves at `start` to `stop`, so that each new position holds the leaf at the
// matching entry of `sources`. It compares the old and new distances of each pair of positions within the band, of
// which at least one is in the range.
static double moved_change(const struct bar *bar, unsigned start, unsigned stop, const unsigned *sources) {
    double change = 0.0;
    uint64_t n_pairs = 0;
    for (unsigned position = start; position <= stop; position += 1) {
        unsigned source = sources[position - start];
        unsigned last = position + bar->band < stop ? position + bar->band : stop;
        n_pairs += last - position;
        for (unsigned other = position + 1; other <= last; other += 1) {
            change += bar_weight(bar, other - position) *
                      (bar_distance(bar, source, sources[other - start]) - bar_distance(bar, position, other));
        }
    }
    for (unsigned other = band_low(bar, start); other < start; other += 1) {
        unsigned last = other + bar->band < stop ? other + bar->band : stop;
        n_pairs += last - start + 1;
        for (unsigned position = start; position <= last; position += 1) {
            change += bar_weight(bar, position - other) *
                      (bar_distance(bar, sources[position - start], other) - bar_distance(bar, position, other));
        }
    }
    for (unsigned other = stop + 1; other <= band_high(bar, stop); other += 1) {
        unsigned first = band_low(bar, other) > start ? band_low(bar, other) : start;
        n_pairs += stop - first + 1;
        for (unsigned position = first; position <= stop; position += 1) {
            change += bar_weight(bar, other - position) *
                      (bar_distance(bar, sources[position - start], other) - bar_distance(bar, position, other));
        }
    }
    count_work(n_pairs * BAR_WORK_UNITS);
    return change;
}

// Reverse the leaves at the positions `start` to `stop`, with the rows and columns of their distances.
static void reverse_positions(struct bar *bar, unsigned start, unsigned stop) {
    size_t n_entries = bar->n_entries;
    float *distances = bar->distances;
    count_work((uint64_t)(stop - start + 1) * n_entries * 2 * BAR_WORK_UNITS);
    for (unsigned low = start, high = stop; low < high; low += 1, high -= 1) {
        unsigned leaf = bar->order[low];
        bar->order[low] = bar->order[high];
        bar->order[high] = leaf;
    }
    for (size_t column = 0; column < n_entries; column += 1) {
        float *values = distances + (column * n_entries);
        for (unsigned low = start, high = stop; low < high; low += 1, high -= 1) {
            float value = values[low];
            values[low] = values[high];
            values[high] = value;
        }
    }
    for (unsigned low = start, high = stop; low < high; low += 1, high -= 1) {
        float *low_values = distances + (low * n_entries);
        float *high_values = distances + (high * n_entries);
        for (size_t row = 0; row < n_entries; row += 1) {
            float value = low_values[row];
            low_values[row] = high_values[row];
            high_values[row] = value;
        }
    }
}

// Move the leaves and the columns of their distances along the cycle of a move (see `move_positions`) which ends at a
// position. Mark each entry of `sources` on the cycle as moved, with `n_entries`.
static void move_cycle(struct bar *bar, unsigned start, unsigned cycle_end, unsigned *sources) {
    size_t n_entries = bar->n_entries;
    size_t column_size = n_entries * sizeof(float);
    unsigned leaf = bar->order[cycle_end];
    __builtin_memcpy(bar->buffer, bar->distances + (cycle_end * n_entries), column_size);
    unsigned target = cycle_end;
    while (sources[target - start] != cycle_end) {
        unsigned source = sources[target - start];
        __builtin_memcpy(bar->distances + (target * n_entries), bar->distances + (source * n_entries), column_size);
        bar->order[target] = bar->order[source];
        sources[target - start] = (unsigned)n_entries;
        target = source;
    }
    __builtin_memcpy(bar->distances + (target * n_entries), bar->buffer, column_size);
    bar->order[target] = leaf;
    sources[target - start] = (unsigned)n_entries;
}

// Move the leaves at `start` and on, so that each new position holds the leaf at the matching entry of `sources`, with
// the rows and columns of their distances. The rows move through the buffer. The leaves and the columns move along the
// cycles of the move. This marks each entry of `sources` as moved, with `n_entries`.
static void move_positions(struct bar *bar, unsigned start, unsigned n_moved, unsigned *sources) {
    unsigned n_entries = bar->n_entries;
    count_work((uint64_t)n_moved * n_entries * 2 * BAR_WORK_UNITS);
    for (size_t column = 0; column < n_entries; column += 1) {
        float *values = bar->distances + (column * n_entries);
        for (unsigned index = 0; index < n_moved; index += 1) {
            bar->buffer[index] = values[sources[index]];
        }
        for (unsigned index = 0; index < n_moved; index += 1) {
            values[start + index] = bar->buffer[index];
        }
    }
    for (unsigned index = 0; index < n_moved; index += 1) {
        if (sources[index] != n_entries) {
            move_cycle(bar, start, start + index, sources);
        }
    }
}

// Swap which node of a merge is placed first.
static inline void swap_merge_nodes(struct bar *bar, unsigned merge) {
    unsigned first = bar->firsts[merge];
    bar->firsts[merge] = bar->seconds[merge];
    bar->seconds[merge] = first;
}

// Toggle the pending reversal of a node, if it is a merge.
static inline void toggle_pending(struct bar *bar, unsigned node) {
    if (node >= bar->n_entries) {
        bar->flags[node - bar->n_entries] ^= PENDING;
    }
}

// Apply the pending reversal of a merge: unless it is forced, swap which of its nodes is placed first. The reversal
// passes to both nodes.
static void resolve_pending(struct bar *bar, unsigned merge) {
    if ((bar->flags[merge] & PENDING) != 0) {
        bar->flags[merge] ^= PENDING;
        if ((bar->flags[merge] & FORCED) == 0) {
            swap_merge_nodes(bar, merge);
        }
        toggle_pending(bar, bar->firsts[merge]);
        toggle_pending(bar, bar->seconds[merge]);
    }
}

// Reverse a merge whose leaves are already reversed in the order.
static void reverse_merge(struct bar *bar, unsigned merge) {
    bar->flags[merge] |= PENDING;
    resolve_pending(bar, merge);
}

// Write the current positions of the leaves of a node starting at `start`, in the order a reversal of the node puts
// them. A reversal reverses the order of the nodes of each merge in it which isn't forced. The pending reversals inside
// the node are applied on the way down. The stack holds each node to visit, then whether it is reversed.
static void reversed_positions(struct bar *bar, unsigned node, unsigned start, unsigned *reversed) {
    unsigned n_entries = bar->n_entries;
    if (node < n_entries) {
        reversed[0] = start;
        return;
    }
    for (unsigned position = start; position < start + bar->sizes[node - n_entries]; position += 1) {
        bar->positions[bar->order[position]] = position;
    }
    unsigned n_reversed = 0;
    size_t depth = 1;
    bar->stack[0] = node;
    bar->stack[1] = 0;
    while (depth > 0) {
        depth -= 1;
        unsigned stacked = bar->stack[2 * depth];
        if (stacked < n_entries) {
            reversed[n_reversed] = bar->positions[stacked];
            n_reversed += 1;
            continue;
        }
        unsigned merge = stacked - n_entries;
        unsigned is_reversed = bar->stack[(2 * depth) + 1] ^ ((bar->flags[merge] & PENDING) != 0 ? 1U : 0U);
        unsigned first = bar->firsts[merge];
        unsigned second = bar->seconds[merge];
        if ((bar->flags[merge] & FORCED) == 0 && is_reversed == 0) {
            first = bar->seconds[merge];
            second = bar->firsts[merge];
        }
        bar->stack[2 * depth] = second;
        bar->stack[(2 * depth) + 1] = is_reversed;
        bar->stack[(2 * depth) + 2] = first;
        bar->stack[(2 * depth) + 3] = is_reversed;
        depth += 2;
    }
}

// Try the moves of a merge of a tree with many leaves: reversing the merge, or swapping its nodes. Keep the better one
// if it lowers the cost, and return its change in cost (or zero).
static double move_many_leaves_merge(struct bar *bar, unsigned merge) {
    unsigned start = bar->starts[merge];
    unsigned size = bar->sizes[merge];
    unsigned stop = start + size - 1;
    unsigned split = start + node_size(bar->n_entries, bar->sizes, bar->firsts[merge]);
    bool is_forced_inside = (bar->flags[merge] & FORCED_INSIDE) != 0;

    double reverse_change = 0.0;
    if (is_forced_inside) {
        reversed_positions(bar, bar->n_entries + merge, start, bar->reversed);
        reverse_change = moved_change(bar, start, stop, bar->reversed);
    } else {
        reverse_change = mirror_change(bar, start, stop);
    }

    double swap_change = __builtin_inf();
    if ((bar->flags[merge] & FORCED) == 0 && size > 2) {
        swap_change = swapped_change(bar, start, split, stop);
    }

    if (reverse_change <= swap_change && reverse_change < 0) {
        if (is_forced_inside) {
            move_positions(bar, start, size, bar->reversed);
        } else {
            reverse_positions(bar, start, stop);
        }
        reverse_merge(bar, merge);
        return reverse_change;
    }
    if (swap_change < reverse_change && swap_change < 0) {
        reverse_positions(bar, start, split - 1);
        reverse_positions(bar, split, stop);
        reverse_positions(bar, start, stop);
        swap_merge_nodes(bar, merge);
        return swap_change;
    }
    return 0.0;
}

// Whether a move of a merge with few leaves applies to it: a node reversed on its own must be a merge.
static bool is_possible_move(unsigned n_entries, unsigned move, unsigned first_node, unsigned second_node) {
    if ((move & REVERSE_FIRST) != 0 && first_node < n_entries) {
        return false;
    }
    if ((move & REVERSE_SECOND) != 0 && second_node < n_entries) {
        return false;
    }
    return true;
}

// Write the positions of the leaves of a node, as they are, or as its reversal puts them.
static void write_node_positions(unsigned *moved, unsigned start, unsigned size, const unsigned *reversed,
                                 bool is_reversed) {
    for (unsigned index = 0; index < size; index += 1) {
        moved[index] = is_reversed ? reversed[index] : start + index;
    }
}

// Write the positions of the leaves of a merge in the order a move puts them (see `FEW_LEAVES_MOVES`). The positions of
// its first node, then of its second node, as their reversals put them, are in `reversed`. Reversing the merge reverses
// both nodes, so a node it reverses again keeps its order. It also swaps the nodes, unless the merge is forced.
static void moved_positions(struct bar *bar, unsigned start, unsigned split, unsigned stop, unsigned move,
                            bool is_forced) {
    unsigned first_size = split - start;
    unsigned second_size = stop + 1 - split;
    unsigned reversals = move;
    unsigned *first_moved = bar->moved;
    unsigned *second_moved = bar->moved + first_size;
    if ((move & REVERSE_MERGE) != 0) {
        reversals ^= REVERSE_FIRST | REVERSE_SECOND;
        if (!is_forced) {
            first_moved = bar->moved + second_size;
            second_moved = bar->moved;
        }
    }
    write_node_positions(first_moved, start, first_size, bar->reversed, (reversals & REVERSE_FIRST) != 0);
    write_node_positions(second_moved, split, second_size, bar->reversed + first_size,
                         (reversals & REVERSE_SECOND) != 0);
}

// Try the moves of a merge of a tree with few leaves (see `FEW_LEAVES_MOVES`). Keep the best one if it lowers the cost,
// and return its change in cost (or zero).
static double move_few_leaves_merge(struct bar *bar, unsigned merge) {
    unsigned n_entries = bar->n_entries;
    unsigned start = bar->starts[merge];
    unsigned stop = start + bar->sizes[merge] - 1;
    unsigned first_node = bar->firsts[merge];
    unsigned second_node = bar->seconds[merge];
    unsigned split = start + node_size(n_entries, bar->sizes, first_node);
    bool is_forced = (bar->flags[merge] & FORCED) != 0;
    reversed_positions(bar, first_node, start, bar->reversed);
    reversed_positions(bar, second_node, split, bar->reversed + (split - start));

    double best_change = __builtin_inf();
    unsigned best_move = 0;
    for (unsigned index = 0; index < N_FEW_LEAVES_MOVES; index += 1) {
        unsigned move = FEW_LEAVES_MOVES[index];
        if (!is_possible_move(n_entries, move, first_node, second_node)) {
            continue;
        }
        moved_positions(bar, start, split, stop, move, is_forced);
        double change = moved_change(bar, start, stop, bar->moved);
        if (change < best_change) {
            unsigned *best = bar->best;
            bar->best = bar->moved;
            bar->moved = best;
            best_change = change;
            best_move = move;
        }
    }
    if (best_change >= 0) {
        return 0.0;
    }

    move_positions(bar, start, bar->sizes[merge], bar->best);
    if ((best_move & REVERSE_FIRST) != 0) {
        toggle_pending(bar, first_node);
    }
    if ((best_move & REVERSE_SECOND) != 0) {
        toggle_pending(bar, second_node);
    }
    if ((best_move & REVERSE_MERGE) != 0) {
        reverse_merge(bar, merge);
    }
    return best_change;
}

// One pass of the banded anti-Robinson search: visit the merges from the root down, and try the moves of each. Count
// the kept moves, and return the change in cost.
static double bar_pass(struct bar *bar, bool is_few_leaves, unsigned *n_kept_moves) {
    unsigned n_entries = bar->n_entries;
    double pass_change = 0.0;
    bar->starts[n_entries - 2] = 0;
    for (unsigned merge = n_entries - 1; merge > 0; merge -= 1) {
        unsigned index = merge - 1;
        resolve_pending(bar, index);
        double change = is_few_leaves ? move_few_leaves_merge(bar, index) : move_many_leaves_merge(bar, index);
        if (change < 0) {
            pass_change += change;
            *n_kept_moves += 1;
        }
        unsigned first = bar->firsts[index];
        unsigned second = bar->seconds[index];
        if (first >= n_entries) {
            bar->starts[first - n_entries] = bar->starts[index];
        }
        if (second >= n_entries) {
            bar->starts[second - n_entries] = bar->starts[index] + node_size(n_entries, bar->sizes, first);
        }
    }
    return pass_change;
}

// Whether some merge in a node is forced.
static inline bool is_forced_inside(const struct bar *bar, unsigned node) {
    if (node < bar->n_entries) {
        return false;
    }
    return (bar->flags[node - bar->n_entries] & FORCED_INSIDE) != 0;
}

// Fill the state of the banded anti-Robinson search from the current order: the distances in that order, and the nodes
// and the flags of each merge. While flagging the levels, `moved` holds a leaf of each merge.
static void init_bar(struct bar *bar, const struct entries *entries, const struct levels *levels, const unsigned *lefts,
                     const unsigned *rights) {
    unsigned n_entries = bar->n_entries;
    for (unsigned column = 0; column < n_entries; column += 1) {
        bar->distances[column + ((size_t)column * n_entries)] = 0.0F;
        for (unsigned row = 0; row < column; row += 1) {
            float distance = leaves_distance(entries, bar->order[row], bar->order[column]);
            bar->distances[row + ((size_t)column * n_entries)] = distance;
            bar->distances[column + ((size_t)row * n_entries)] = distance;
        }
    }

    bool is_numbered = has_numbered_level(levels);
    read_orientation(n_entries, lefts, rights, bar->order, bar->positions, bar->starts, bar->flags);
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        bool is_right_first = (bar->flags[merge] & RIGHT_FIRST) != 0;
        unsigned first_node = is_right_first ? rights[merge] : lefts[merge];
        unsigned second_node = is_right_first ? lefts[merge] : rights[merge];
        bar->firsts[merge] = first_node;
        bar->seconds[merge] = second_node;
        if (is_numbered) {
            bar->moved[merge] = bar->order[bar->starts[merge]];
            flag_levels(levels, n_entries, bar->moved, bar->flags, merge, first_node, second_node);
        }
        if ((bar->flags[merge] & FORCED) != 0 || is_forced_inside(bar, first_node) ||
            is_forced_inside(bar, second_node)) {
            bar->flags[merge] |= FORCED_INSIDE;
        }
    }
}

// Each pass visits the merges from the root down, so the start of the leaves of each merge is known when it is visited.
// Moving the leaves of a merge reverses them, or moves them as the moves of its nodes put them, with the rows and
// columns of their distances. A reversal of a merge leaves its nodes' reversals pending until they are visited.
SOMEGRAPHS_EXPORT(somegraphs_banded_anti_robinson_order_f32)
void somegraphs_banded_anti_robinson_order_f32(const float *values, unsigned n_entries, unsigned n_features,
                                               enum somegraphs_metric metric, unsigned *lefts, unsigned *rights,
                                               const unsigned *sizes, enum somegraphs_level groups_level,
                                               const int *groups, enum somegraphs_level subgroups_level,
                                               const int *subgroups, void *workspace, unsigned *order) {
    check_levels(groups_level, subgroups_level);
    if (n_entries < 2) {
        return;
    }
    double *entries_workspace = workspace;
    prepare_entries(values, n_entries, n_features, metric, entries_workspace);
    float *distances = (float *)(void *)(entries_workspace + ((size_t)n_entries * (n_features + 1)));
    float *buffer = distances + ((size_t)n_entries * n_entries);
    unsigned *flags = (unsigned *)(void *)(buffer + n_entries);
    unsigned *firsts = flags + n_entries;
    unsigned *seconds = firsts + n_entries;
    unsigned *starts = seconds + n_entries;
    unsigned *positions = starts + n_entries;
    unsigned *stack = positions + n_entries;
    unsigned *reversed = stack + (2 * (size_t)n_entries);
    unsigned *moved = reversed + n_entries;
    unsigned *best = moved + n_entries;
    struct bar bar = {
        distances, buffer, n_entries, n_entries / 5 > 2 ? n_entries / 5 : 2,
        order,     sizes,  flags,     firsts,
        seconds,   starts, positions, stack,
        reversed,  moved,  best,
    };
    struct entries entries = {values, n_entries, n_features, metric, entries_workspace};
    struct levels levels = {groups_level, groups, subgroups_level, subgroups};
    init_bar(&bar, &entries, &levels, lefts, rights);

    bool is_few_leaves = n_entries < BAR_MANY_LEAVES;
    double cost = bar_cost(&bar);
    for (unsigned pass = 0; pass < BAR_MAX_PASSES; pass += 1) {
        unsigned n_kept_moves = 0;
        double pass_change = bar_pass(&bar, is_few_leaves, &n_kept_moves);
        bool is_small_gain = -pass_change < BAR_MIN_PASS_GAIN * cost;
        cost += pass_change;
        if (n_kept_moves == 0 || is_small_gain) {
            break;
        }
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        lefts[merge] = firsts[merge];
        rights[merge] = seconds[merge];
    }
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
