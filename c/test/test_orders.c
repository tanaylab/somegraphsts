// The native tests of the orders of the branches of a tree: somegraphs_left_first_order,
// somegraphs_r_compatible_order_f32, somegraphs_gruvaeus_wainer_order_f32 and somegraphs_positions_order. With --print,
// also print the orders of the trees of the fixed determinism inputs (see determinism_inputs.h), for comparing with the
// WebAssembly build.
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define MAX_ENTRIES 100
#define MAX_FEATURES 37
#define MAX_NODES (2 * MAX_ENTRIES)
// The number of features of the entries whose Euclidean distances are clustered, when the features don't matter.
#define CLUSTERED_N_FEATURES 5
// What the tests write past the order and the workspace, to check nothing is written there.
#define UNWRITTEN 0xDEADBEEFU
#define UNWRITTEN_WORKSPACE 0xDEADBEEFDEADBEEFULL

#define N_METRICS 4
static const enum somegraphs_metric METRICS[N_METRICS] = {
    SOMEGRAPHS_EUCLIDEAN_METRIC,
    SOMEGRAPHS_CORRELATION_METRIC,
    SOMEGRAPHS_COSINE_METRIC,
    SOMEGRAPHS_MANHATTAN_METRIC,
};
// The names of the metrics in the schema's `HeatmapMetric`.
static const char *const METRIC_NAMES[N_METRICS] = {
    "EuclideanMetric",
    "CorrelationMetric",
    "CosineMetric",
    "ManhattanMetric",
};

// The tested numbers of entries and of features.
#define N_SIZES 7
static const unsigned SIZES[N_SIZES] = {0, 1, 2, 3, 7, 33, MAX_ENTRIES};
#define N_FEATURES_SIZES 4
static const unsigned FEATURES_SIZES[N_FEATURES_SIZES] = {1, 2, CLUSTERED_N_FEATURES, MAX_FEATURES};

// The kinds of tested trees: clustered by Ward's or the single linkage, or random merges (with random left and right
// nodes, and random heights with many ties).
enum tree_kind {
    WARD_TREE = 0,
    SINGLE_TREE = 1,
    RANDOM_TREE = 2,
};
#define N_TREE_KINDS 3

static float values[MAX_ENTRIES * MAX_FEATURES];
static float distances[MAX_ENTRIES * MAX_ENTRIES];
static double distances_workspace[MAX_ENTRIES * (MAX_FEATURES + 1)];
static unsigned clustering_workspace[10 * MAX_ENTRIES];
static unsigned lefts[MAX_ENTRIES];
static unsigned rights[MAX_ENTRIES];
static float heights[MAX_ENTRIES];
static unsigned sizes[MAX_ENTRIES];
static int groups[MAX_ENTRIES];
static int subgroups[MAX_ENTRIES];
static unsigned targets[MAX_ENTRIES];
// The order given to a call, which the call replaces, and the order the call should give.
static unsigned current[MAX_ENTRIES];
static unsigned expected[MAX_ENTRIES];
// One more than the most of each, to check nothing is written past them.
static uint64_t workspace[(MAX_ENTRIES * (MAX_FEATURES + 5)) + 1];
static unsigned order[MAX_ENTRIES + 1];

static int n_failures = 0;

static void fail(const char *function_name, const char *case_name, unsigned n_entries, const char *problem) {
    fprintf(stderr, "FAIL %s of %s of %u entries: %s\n", function_name, case_name, n_entries, problem);
    n_failures += 1;
}

// A 32-bit linear congruential generator (Numerical Recipes constants): a random number below a bound.
static unsigned random_below(uint32_t *state, unsigned bound) {
    *state = (*state * 1664525U) + 1013904223U;
    return (unsigned)(((uint64_t)(*state >> 8U) * bound) >> 24U);
}

// Fill the values of the entries: random integers from 0 to 2 (with many equal distances), or random values in [-1, 1).
static void fill_values(unsigned n_entries, unsigned n_features, bool is_integral, uint32_t *state) {
    for (unsigned index = 0; index < n_entries * n_features; index += 1) {
        values[index] = is_integral ? (float)random_below(state, 3)
                                    : ((float)random_below(state, 1U << 24U) / 16777216.0F * 2.0F) - 1.0F;
    }
}

// Fill the distances of the entries in a metric.
static void fill_distances(unsigned n_entries, unsigned n_features, enum somegraphs_metric metric) {
    somegraphs_pairwise_distances_f32(values, n_entries, n_features, metric, distances_workspace, distances);
}

// Cluster the entries by their Euclidean distances, with levels of groups.
static void cluster_entries(unsigned n_entries, unsigned n_features, enum somegraphs_linkage linkage,
                            enum somegraphs_level groups_level, enum somegraphs_level subgroups_level) {
    fill_distances(n_entries, n_features, SOMEGRAPHS_EUCLIDEAN_METRIC);
    somegraphs_cluster_f32(distances, n_entries, linkage, groups_level, groups, subgroups_level, subgroups,
                           clustering_workspace, lefts, rights, heights, sizes);
}

// The number of leaves under a node.
static unsigned node_size(unsigned n_entries, unsigned node) {
    return node < n_entries ? 1 : sizes[node - n_entries];
}

// Merge random pairs of trees, with random heights from 0 to 3.
static void random_merges(unsigned n_entries, uint32_t *state) {
    unsigned live_nodes[MAX_ENTRIES];
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        live_nodes[entry] = entry;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned n_live = n_entries - merge;
        unsigned index = random_below(state, n_live);
        unsigned other_index = random_below(state, n_live - 1);
        other_index += other_index >= index ? 1 : 0;
        lefts[merge] = live_nodes[index];
        rights[merge] = live_nodes[other_index];
        heights[merge] = (float)random_below(state, 4);
        sizes[merge] = node_size(n_entries, lefts[merge]) + node_size(n_entries, rights[merge]);
        unsigned low_index = index < other_index ? index : other_index;
        unsigned high_index = index < other_index ? other_index : index;
        live_nodes[low_index] = n_entries + merge;
        live_nodes[high_index] = live_nodes[n_live - 1];
    }
}

// Make a tree of a kind, of entries of the given values (except for random trees).
static void make_tree(enum tree_kind kind, unsigned n_entries, unsigned n_features, uint32_t *state) {
    switch (kind) {
    case WARD_TREE:
        cluster_entries(n_entries, n_features, SOMEGRAPHS_WARD_LINKAGE, SOMEGRAPHS_NO_LEVEL, SOMEGRAPHS_NO_LEVEL);
        break;
    case SINGLE_TREE:
        cluster_entries(n_entries, n_features, SOMEGRAPHS_SINGLE_LINKAGE, SOMEGRAPHS_NO_LEVEL, SOMEGRAPHS_NO_LEVEL);
        break;
    case RANDOM_TREE:
        random_merges(n_entries, state);
        break;
    }
}

// Whether the right node of each merge comes first, in the reference orders.
static bool is_swapped[MAX_ENTRIES];

// The order of the leaves of the tree whose merges are swapped as given, by a depth-first traversal.
static void reference_order(unsigned n_entries, unsigned *reference) {
    if (n_entries < 2) {
        if (n_entries == 1) {
            reference[0] = 0;
        }
        return;
    }
    unsigned stack[MAX_NODES];
    unsigned depth = 1;
    unsigned n_placed = 0;
    stack[0] = (2 * n_entries) - 2;
    while (depth > 0) {
        depth -= 1;
        unsigned node = stack[depth];
        if (node < n_entries) {
            reference[n_placed] = node;
            n_placed += 1;
        } else {
            unsigned merge = node - n_entries;
            stack[depth] = is_swapped[merge] ? lefts[merge] : rights[merge];
            stack[depth + 1] = is_swapped[merge] ? rights[merge] : lefts[merge];
            depth += 2;
        }
    }
}

// The position of each leaf in an order, and the first position of the leaves of each node.
static unsigned positions[MAX_ENTRIES];
static unsigned node_firsts[MAX_NODES];

// Set which merges are swapped in an order, from the first positions of their nodes' leaves.
static void reference_orientation(unsigned n_entries, const unsigned *given_order) {
    for (unsigned position = 0; position < n_entries; position += 1) {
        positions[given_order[position]] = position;
    }
    for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
        node_firsts[leaf] = positions[leaf];
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left_first = node_firsts[lefts[merge]];
        unsigned right_first = node_firsts[rights[merge]];
        node_firsts[n_entries + merge] = left_first < right_first ? left_first : right_first;
        is_swapped[merge] = right_first < left_first;
    }
}

// Fill the current order with each merge swapped at random.
static void random_current(unsigned n_entries, uint32_t *state) {
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        is_swapped[merge] = random_below(state, 2) == 1;
    }
    reference_order(n_entries, current);
}

// Fill the current order with the left node of each merge first.
static void left_first_current(unsigned n_entries) {
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        is_swapped[merge] = false;
    }
    reference_order(n_entries, current);
}

// Whether an order is a permutation of the leaves which keeps the leaves of each merge contiguous.
static bool is_valid_order(unsigned n_entries, const unsigned *given_order) {
    bool is_seen[MAX_ENTRIES] = {false};
    unsigned node_lasts[MAX_NODES];
    for (unsigned position = 0; position < n_entries; position += 1) {
        unsigned leaf = given_order[position];
        if (leaf >= n_entries || is_seen[leaf]) {
            return false;
        }
        is_seen[leaf] = true;
        node_firsts[leaf] = position;
        node_lasts[leaf] = position;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned node = n_entries + merge;
        unsigned left = lefts[merge];
        unsigned right = rights[merge];
        node_firsts[node] = node_firsts[left] < node_firsts[right] ? node_firsts[left] : node_firsts[right];
        node_lasts[node] = node_lasts[left] > node_lasts[right] ? node_lasts[left] : node_lasts[right];
        if (node_lasts[node] - node_firsts[node] + 1 != sizes[merge]) {
            return false;
        }
    }
    return true;
}

// The merges before a call.
static unsigned called_lefts[MAX_ENTRIES];
static unsigned called_rights[MAX_ENTRIES];

// Prepare a call: note the merges, and mark the end of the order and of the workspace (of the given number of 64-bit
// values).
static void mark_ends(unsigned n_entries, size_t workspace_size) {
    if (n_entries > 1) {
        memcpy(called_lefts, lefts, sizeof(unsigned) * (n_entries - 1));
        memcpy(called_rights, rights, sizeof(unsigned) * (n_entries - 1));
    }
    order[n_entries] = UNWRITTEN;
    workspace[workspace_size] = UNWRITTEN_WORKSPACE;
}

// Check the merges after a call: reoriented, each merge joins the same nodes, and the order is their left-first order;
// otherwise they are unchanged.
static void check_merges(const char *function_name, const char *case_name, unsigned n_entries, bool is_reoriented) {
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        if (lefts[merge] == called_lefts[merge] && rights[merge] == called_rights[merge]) {
            continue;
        }
        if (!is_reoriented || lefts[merge] != called_rights[merge] || rights[merge] != called_lefts[merge]) {
            fail(function_name, case_name, n_entries,
                 is_reoriented ? "changed the nodes of a merge" : "changed a merge");
            return;
        }
    }
    if (is_reoriented) {
        unsigned left_first[MAX_ENTRIES];
        for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
            is_swapped[merge] = false;
        }
        reference_order(n_entries, left_first);
        if (memcmp(left_first, order, sizeof(unsigned) * n_entries) != 0) {
            fail(function_name, case_name, n_entries, "the order isn't the left-first order of the merges");
        }
    }
}

// Check the order a call gave is the expected one, is valid, and that nothing was written past it or the workspace.
// Also check the merges (see `check_merges`).
static void check_order(const char *function_name, const char *case_name, unsigned n_entries, size_t workspace_size,
                        bool is_reoriented) {
    if (order[n_entries] != UNWRITTEN || workspace[workspace_size] != UNWRITTEN_WORKSPACE) {
        fail(function_name, case_name, n_entries, "wrote past the order or the workspace");
    }
    if (!is_valid_order(n_entries, order)) {
        fail(function_name, case_name, n_entries, "not a valid order of the tree");
        return;
    }
    check_merges(function_name, case_name, n_entries, is_reoriented);
    for (unsigned position = 0; position < n_entries; position += 1) {
        if (order[position] != expected[position]) {
            char problem[64];
            snprintf(problem, sizeof(problem), "at position %u expected leaf %u, got %u", position, expected[position],
                     order[position]);
            fail(function_name, case_name, n_entries, problem);
            return;
        }
    }
}

// The names of the kinds of trees.
static const char *const TREE_NAMES[N_TREE_KINDS] = {"WardTree", "SingleTree", "RandomTree"};

// The left-first order of every kind of tree, against a depth-first traversal.
static void test_left_first(void) {
    uint32_t state = 1U;
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        for (unsigned kind = 0; kind < N_TREE_KINDS; kind += 1) {
            fill_values(n_entries, CLUSTERED_N_FEATURES, false, &state);
            make_tree((enum tree_kind)kind, n_entries, CLUSTERED_N_FEATURES, &state);
            left_first_current(n_entries);
            memcpy(expected, current, sizeof(unsigned) * n_entries);
            mark_ends(n_entries, n_entries);
            somegraphs_left_first_order(n_entries, lefts, rights, sizes, workspace, order);
            check_order("LeftFirst", TREE_NAMES[kind], n_entries, n_entries, true);
        }
    }
}

// The rank of each merge by its height, of equal heights the earlier first.
static unsigned merge_ranks[MAX_ENTRIES];

// The R order straight from its definition: the merges ranked by a stable sort by height, and each merge with a leaf
// before a merge, the lower of 2 leaves, and the lower ranked of 2 merges.
static void reference_r_compatible(unsigned n_entries) {
    unsigned by_height[MAX_ENTRIES];
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned index = merge;
        while (index > 0 && heights[by_height[index - 1]] > heights[merge]) {
            by_height[index] = by_height[index - 1];
            index -= 1;
        }
        by_height[index] = merge;
    }
    for (unsigned rank = 0; rank + 1 < n_entries; rank += 1) {
        merge_ranks[by_height[rank]] = rank;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left = lefts[merge];
        unsigned right = rights[merge];
        if ((left < n_entries) != (right < n_entries)) {
            is_swapped[merge] = right < n_entries;
        } else if (left < n_entries) {
            is_swapped[merge] = right < left;
        } else {
            is_swapped[merge] = merge_ranks[right - n_entries] < merge_ranks[left - n_entries];
        }
    }
    reference_order(n_entries, expected);
}

// The R order of every kind of tree (random ones with many equal heights), against its definition.
static void test_r_compatible(void) {
    uint32_t state = 2U;
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        for (unsigned kind = 0; kind < N_TREE_KINDS; kind += 1) {
            fill_values(n_entries, CLUSTERED_N_FEATURES, false, &state);
            make_tree((enum tree_kind)kind, n_entries, CLUSTERED_N_FEATURES, &state);
            reference_r_compatible(n_entries);
            mark_ends(n_entries, n_entries);
            somegraphs_r_compatible_order_f32(n_entries, lefts, rights, heights, sizes, workspace, order);
            check_order("RCompatible", TREE_NAMES[kind], n_entries, n_entries, true);
        }
    }
}

// The levels of the groups of the entries for the Gruvaeus-Wainer and positions orders.
struct levels {
    const char *name;
    bool has_targets;
    enum somegraphs_level groups_level;
    enum somegraphs_level subgroups_level;
};
#define N_LEVELS 7
static const struct levels LEVELS[N_LEVELS] = {
    {"NoTargets", false, SOMEGRAPHS_NO_LEVEL, SOMEGRAPHS_NO_LEVEL},
    {"Targets", true, SOMEGRAPHS_NO_LEVEL, SOMEGRAPHS_NO_LEVEL},
    {"TargetsNamedGroups", true, SOMEGRAPHS_NAMED_LEVEL, SOMEGRAPHS_NO_LEVEL},
    {"TargetsNumberedGroups", true, SOMEGRAPHS_NUMBERED_LEVEL, SOMEGRAPHS_NO_LEVEL},
    {"NumberedGroupsNumberedSubgroups", false, SOMEGRAPHS_NUMBERED_LEVEL, SOMEGRAPHS_NUMBERED_LEVEL},
    {"TargetsNamedGroupsNumberedSubgroups", true, SOMEGRAPHS_NAMED_LEVEL, SOMEGRAPHS_NUMBERED_LEVEL},
    {"TargetsNumberedGroupsNamedSubgroups", true, SOMEGRAPHS_NUMBERED_LEVEL, SOMEGRAPHS_NAMED_LEVEL},
};

// Fill the codes of the groups and subgroups of the entries, as test_clustering.c does: one of 3 groups (numbered in
// descending order), and one of 2 subgroups (numbered in descending order), the same codes in every group.
static void fill_codes(const struct levels *levels, unsigned n_entries) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        int group = (int)(entry % 3U);
        int subgroup = (int)((entry / 3U) % 2U);
        groups[entry] = levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL ? 4 - (3 * group) : group;
        subgroups[entry] = levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? 5 - (5 * subgroup) : subgroup;
    }
}

// The leaves of each node in the reference Gruvaeus-Wainer order, as placed, and as placed if reversed.
static unsigned node_leaves[MAX_NODES][MAX_ENTRIES];
static unsigned reversed_node_leaves[MAX_NODES][MAX_ENTRIES];

// Append the leaves of a node to a list, as placed or if reversed. Return the new length of the list.
static unsigned append_leaves(unsigned *list, unsigned length, unsigned n_entries, unsigned node, bool is_reversed) {
    unsigned n_leaves = node_size(n_entries, node);
    memcpy(list + length, is_reversed ? reversed_node_leaves[node] : node_leaves[node], sizeof(unsigned) * n_leaves);
    return length + n_leaves;
}

// The distance between 2 entries in the matrix of the distances.
static float matrix_distance(unsigned n_entries, unsigned entry, unsigned other_entry) {
    return distances[((size_t)entry * n_entries) + other_entry];
}

// Whether the numbered levels order 2 leaves: they are in different numbered groups, or in different numbered
// subgroups of one group.
static bool is_ordered_pair(const struct levels *levels, unsigned leaf, unsigned other_leaf) {
    if (levels->groups_level == SOMEGRAPHS_NO_LEVEL) {
        return false;
    }
    if (groups[leaf] != groups[other_leaf]) {
        return levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL;
    }
    if (levels->subgroups_level != SOMEGRAPHS_NUMBERED_LEVEL) {
        return false;
    }
    return subgroups[leaf] != subgroups[other_leaf];
}

// Whether the numbered levels order some leaf of a node and some leaf of another, as Slanter's `has_fixed_order` does.
static bool is_forced_merge(const struct levels *levels, unsigned n_entries, unsigned node, unsigned other_node) {
    for (unsigned index = 0; index < node_size(n_entries, node); index += 1) {
        for (unsigned other_index = 0; other_index < node_size(n_entries, other_node); other_index += 1) {
            if (is_ordered_pair(levels, node_leaves[node][index], node_leaves[other_node][other_index])) {
                return true;
            }
        }
    }
    return false;
}

// The arrangement of the first and second nodes of a merge whose leaves meeting in the middle are the nearest (the
// earliest of equals). Its bit 1 reverses the first node, its bit 2 the second one, and its bit 4 swaps them, unless
// the merge is forced.
static unsigned reference_arrangement(unsigned n_entries, unsigned first, unsigned second, bool is_forced) {
    unsigned n_arrangements = is_forced ? 4 : 8;
    unsigned best = 0;
    float best_distance = 0.0F;
    for (unsigned arrangement = 0; arrangement < n_arrangements; arrangement += 1) {
        const unsigned *first_leaves = (arrangement & 1U) != 0 ? reversed_node_leaves[first] : node_leaves[first];
        const unsigned *second_leaves = (arrangement & 2U) != 0 ? reversed_node_leaves[second] : node_leaves[second];
        unsigned first_last = first_leaves[node_size(n_entries, first) - 1];
        unsigned second_last = second_leaves[node_size(n_entries, second) - 1];
        float distance = matrix_distance(n_entries, first_last, second_leaves[0]);
        if (arrangement >= 4) {
            distance = matrix_distance(n_entries, second_last, first_leaves[0]);
        }
        if (arrangement == 0 || distance < best_distance) {
            best = arrangement;
            best_distance = distance;
        }
    }
    return best;
}

// Write the list of the leaves of a merge, and its reversed list, given the arrangement of its first and second nodes
// (see `reference_arrangement`). The reversed list reverses each node, and swaps them unless the merge is forced.
static void reference_lists(unsigned n_entries, unsigned merge, unsigned first, unsigned second, unsigned arrangement,
                            bool is_forced) {
    unsigned head = first;
    unsigned tail = second;
    unsigned head_bit = 1U;
    unsigned tail_bit = 2U;
    if (arrangement >= 4) {
        head = second;
        tail = first;
        head_bit = 2U;
        tail_bit = 1U;
    }
    unsigned *list = node_leaves[n_entries + merge];
    unsigned length = append_leaves(list, 0, n_entries, head, (arrangement & head_bit) != 0);
    append_leaves(list, length, n_entries, tail, (arrangement & tail_bit) != 0);
    unsigned *reversed_list = reversed_node_leaves[n_entries + merge];
    if (is_forced) {
        length = append_leaves(reversed_list, 0, n_entries, head, (arrangement & head_bit) == 0);
        append_leaves(reversed_list, length, n_entries, tail, (arrangement & tail_bit) == 0);
    } else {
        length = append_leaves(reversed_list, 0, n_entries, tail, (arrangement & tail_bit) == 0);
        append_leaves(reversed_list, length, n_entries, head, (arrangement & head_bit) == 0);
    }
}

// The plain Gruvaeus-Wainer order, by lists of leaves and the matrix of the distances, as Slanter's
// `orderbranches_gruvaeus_wainer!` does. At each merge, its first node (in the current order) and its second node are
// each placed or reversed, and swapped or not, unless the merge is forced. Of these 8 arrangements (the swaps last),
// the one whose leaves meeting in the middle are the nearest is the merge's list.
static void reference_gruvaeus_wainer(const struct levels *levels, unsigned n_entries) {
    reference_orientation(n_entries, current);
    for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
        node_leaves[leaf][0] = leaf;
        reversed_node_leaves[leaf][0] = leaf;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned first = is_swapped[merge] ? rights[merge] : lefts[merge];
        unsigned second = is_swapped[merge] ? lefts[merge] : rights[merge];
        bool is_forced = is_forced_merge(levels, n_entries, first, second);
        unsigned arrangement = reference_arrangement(n_entries, first, second, is_forced);
        reference_lists(n_entries, merge, first, second, arrangement, is_forced);
    }
    if (n_entries > 0) {
        memcpy(expected, node_leaves[(2 * n_entries) - 2], sizeof(unsigned) * n_entries);
    }
}

// The number of 64-bit values of the workspace of the Gruvaeus-Wainer order.
static size_t gruvaeus_wainer_workspace_size(unsigned n_entries, unsigned n_features) {
    return (size_t)n_entries * (n_features + 5);
}

// Order the current order by Gruvaeus-Wainer with levels, checking it against the reference. The distances must be
// those of the metric.
static void check_gruvaeus_wainer(const struct levels *levels, unsigned metric_index, unsigned n_entries,
                                  unsigned n_features, const char *case_name) {
    size_t workspace_size = gruvaeus_wainer_workspace_size(n_entries, n_features);
    memcpy(order, current, sizeof(unsigned) * n_entries);
    mark_ends(n_entries, workspace_size);
    somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, METRICS[metric_index], lefts, rights, sizes,
                                         levels->groups_level, groups, levels->subgroups_level, subgroups, workspace,
                                         order);
    reference_gruvaeus_wainer(levels, n_entries);
    check_order("GruvaeusWainer", case_name, n_entries, workspace_size, true);
}

// The Gruvaeus-Wainer order of every kind of tree, in every metric, against the plain one (from the matrix of the
// distances, so each distance must be bit-identical to the matrix's). The integral values have many equal distances,
// which check the order of the choices. With few features, many of them are flat for the correlation or the cosine.
static void test_gruvaeus_wainer(void) {
    uint32_t state = 3U;
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
            unsigned n_entries = SIZES[size_index];
            for (unsigned features_index = 0; features_index < N_FEATURES_SIZES; features_index += 1) {
                unsigned n_features = FEATURES_SIZES[features_index];
                for (unsigned case_index = 0; case_index < 2 * N_TREE_KINDS; case_index += 1) {
                    unsigned kind = case_index % N_TREE_KINDS;
                    fill_values(n_entries, n_features, case_index >= N_TREE_KINDS, &state);
                    make_tree((enum tree_kind)kind, n_entries, n_features, &state);
                    fill_distances(n_entries, n_features, METRICS[metric_index]);
                    left_first_current(n_entries);
                    check_gruvaeus_wainer(&LEVELS[0], metric_index, n_entries, n_features, TREE_NAMES[kind]);
                    random_current(n_entries, &state);
                    check_gruvaeus_wainer(&LEVELS[0], metric_index, n_entries, n_features, TREE_NAMES[kind]);
                }
            }
        }
    }
}

// The constant entries 2 and 3 are flat for the correlation, and the all-zero entry 3 for the cosine. The leaves meet
// by the same distances as in the matrix.
static void test_gruvaeus_wainer_flat_entries(void) {
    const unsigned n_entries = 6;
    const unsigned n_features = 5;
    uint32_t state = 4U;
    fill_values(n_entries, n_features, false, &state);
    for (unsigned feature = 0; feature < n_features; feature += 1) {
        values[(2 * n_features) + feature] = 3.0F;
        values[(3 * n_features) + feature] = 0.0F;
    }
    make_tree(RANDOM_TREE, n_entries, n_features, &state);
    random_current(n_entries, &state);
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        fill_distances(n_entries, n_features, METRICS[metric_index]);
        check_gruvaeus_wainer(&LEVELS[0], metric_index, n_entries, n_features, "FlatEntries");
    }
}

// The values, tree and orders of the entries before relabelling them.
static float given_values[MAX_ENTRIES * MAX_FEATURES];
static unsigned given_lefts[MAX_ENTRIES];
static unsigned given_rights[MAX_ENTRIES];
static unsigned given_order[MAX_ENTRIES];

// Relabel the entries by a permutation: their values, the leaves of the tree, and the current order.
static void relabel_entries(unsigned n_entries, unsigned n_features, const unsigned *labels) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        memcpy(values + ((size_t)labels[entry] * n_features), given_values + ((size_t)entry * n_features),
               sizeof(float) * n_features);
        current[entry] = labels[given_order[entry]];
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        lefts[merge] = given_lefts[merge] < n_entries ? labels[given_lefts[merge]] : given_lefts[merge];
        rights[merge] = given_rights[merge] < n_entries ? labels[given_rights[merge]] : given_rights[merge];
    }
}

// Relabelling the entries relabels the Gruvaeus-Wainer order, even with equal distances. Without equal distances,
// reversing the current order reverses the Gruvaeus-Wainer order.
static void test_gruvaeus_wainer_invariance(void) {
    const unsigned n_entries = MAX_ENTRIES;
    const unsigned n_features = MAX_FEATURES;
    const size_t workspace_size = gruvaeus_wainer_workspace_size(n_entries, n_features);
    uint32_t state = 5U;
    unsigned labels[MAX_ENTRIES];
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned is_integral = 0; is_integral < 2; is_integral += 1) {
            fill_values(n_entries, n_features, is_integral == 1, &state);
            make_tree(WARD_TREE, n_entries, n_features, &state);
            random_current(n_entries, &state);
            memcpy(given_values, values, sizeof(float) * n_entries * n_features);
            memcpy(given_lefts, lefts, sizeof(unsigned) * (n_entries - 1));
            memcpy(given_rights, rights, sizeof(unsigned) * (n_entries - 1));
            memcpy(given_order, current, sizeof(unsigned) * n_entries);
            memcpy(order, current, sizeof(unsigned) * n_entries);
            somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, METRICS[metric_index], lefts, rights,
                                                 sizes, SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL, NULL, workspace,
                                                 order);
            unsigned given_result[MAX_ENTRIES];
            memcpy(given_result, order, sizeof(unsigned) * n_entries);

            for (unsigned entry = 0; entry < n_entries; entry += 1) {
                labels[entry] = entry;
            }
            for (unsigned entry = n_entries - 1; entry > 0; entry -= 1) {
                unsigned other = random_below(&state, entry + 1);
                unsigned label = labels[entry];
                labels[entry] = labels[other];
                labels[other] = label;
            }
            relabel_entries(n_entries, n_features, labels);
            for (unsigned position = 0; position < n_entries; position += 1) {
                expected[position] = labels[given_result[position]];
            }
            memcpy(order, current, sizeof(unsigned) * n_entries);
            mark_ends(n_entries, workspace_size);
            somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, METRICS[metric_index], lefts, rights,
                                                 sizes, SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL, NULL, workspace,
                                                 order);
            check_order("GruvaeusWainer", "RelabelledEntries", n_entries, workspace_size, true);

            if (is_integral == 0) {
                memcpy(values, given_values, sizeof(float) * n_entries * n_features);
                memcpy(lefts, given_lefts, sizeof(unsigned) * (n_entries - 1));
                memcpy(rights, given_rights, sizeof(unsigned) * (n_entries - 1));
                for (unsigned position = 0; position < n_entries; position += 1) {
                    order[position] = given_order[n_entries - 1 - position];
                    expected[position] = given_result[n_entries - 1 - position];
                }
                mark_ends(n_entries, workspace_size);
                somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, METRICS[metric_index], lefts,
                                                     rights, sizes, SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL,
                                                     NULL, workspace, order);
                check_order("GruvaeusWainer", "ReversedOrder", n_entries, workspace_size, true);
            }
        }
    }
}

// The key of the target rank of a leaf.
struct leaf_key {
    int group;
    int subgroup;
    unsigned base;
    unsigned leaf;
};

// Order the keys of leaves by their group, subgroup and base position.
static int compare_keys(const void *left, const void *right) {
    const struct leaf_key *left_key = left;
    const struct leaf_key *right_key = right;
    if (left_key->group != right_key->group) {
        return left_key->group < right_key->group ? -1 : 1;
    }
    if (left_key->subgroup != right_key->subgroup) {
        return left_key->subgroup < right_key->subgroup ? -1 : 1;
    }
    if (left_key->base != right_key->base) {
        return left_key->base < right_key->base ? -1 : 1;
    }
    return 0;
}

// The positions order from its definition: each leaf's target rank by its key, and each merge with the node whose mean
// rank is lower first, comparing the sums of the ranks cross-multiplied by the sizes in 128 bits, or as it is in the
// current order if equal.
static void reference_positions(const struct levels *levels, unsigned n_entries) {
    reference_orientation(n_entries, current);
    struct leaf_key keys[MAX_ENTRIES];
    for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
        keys[leaf].group = levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL ? groups[leaf] : 0;
        keys[leaf].subgroup = levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? subgroups[leaf] : 0;
        keys[leaf].base = levels->has_targets ? targets[leaf] : positions[leaf];
        keys[leaf].leaf = leaf;
    }
    qsort(keys, n_entries, sizeof(struct leaf_key), compare_keys);
    uint64_t sums[MAX_NODES];
    for (unsigned rank = 0; rank < n_entries; rank += 1) {
        sums[keys[rank].leaf] = rank;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left = lefts[merge];
        unsigned right = rights[merge];
        sums[n_entries + merge] = sums[left] + sums[right];
        unsigned __int128 left_scaled = (unsigned __int128)sums[left] * node_size(n_entries, right);
        unsigned __int128 right_scaled = (unsigned __int128)sums[right] * node_size(n_entries, left);
        if (left_scaled != right_scaled) {
            is_swapped[merge] = right_scaled < left_scaled;
        }
    }
    reference_order(n_entries, expected);
}

// Fill the targets with a random permutation of the positions.
static void random_targets(unsigned n_entries, uint32_t *state) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        targets[entry] = entry;
    }
    for (unsigned entry = n_entries; entry > 1; entry -= 1) {
        unsigned other = random_below(state, entry);
        unsigned target = targets[entry - 1];
        targets[entry - 1] = targets[other];
        targets[other] = target;
    }
}

// Order the current order by the positions, checking it against the reference.
static void check_positions(const struct levels *levels, unsigned n_entries, const char *case_name) {
    size_t workspace_size = (size_t)4 * n_entries;
    reference_positions(levels, n_entries);
    memcpy(order, current, sizeof(unsigned) * n_entries);
    mark_ends(n_entries, workspace_size);
    somegraphs_positions_order(n_entries, lefts, rights, sizes, levels->has_targets ? targets : NULL,
                               levels->groups_level, groups, levels->subgroups_level, subgroups, workspace, order);
    check_order("Positions", case_name, n_entries, workspace_size, true);
}

// The positions order of every kind of tree, with random targets or none, against its definition.
static void test_positions(void) {
    uint32_t state = 6U;
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        for (unsigned kind = 0; kind < N_TREE_KINDS; kind += 1) {
            for (unsigned levels_index = 0; levels_index < 2; levels_index += 1) {
                fill_values(n_entries, CLUSTERED_N_FEATURES, false, &state);
                make_tree((enum tree_kind)kind, n_entries, CLUSTERED_N_FEATURES, &state);
                random_targets(n_entries, &state);
                random_current(n_entries, &state);
                check_positions(&LEVELS[levels_index], n_entries, TREE_NAMES[kind]);
            }
        }
    }
}

// Equal means keep the current order: in the merges {0, 3} and {1, 2} of 4 leaves, both mean 1.5.
static void test_positions_ties(void) {
    const unsigned n_entries = 4;
    const unsigned tied_lefts[3] = {0, 1, 4};
    const unsigned tied_rights[3] = {3, 2, 5};
    const unsigned tied_sizes[3] = {2, 2, 4};
    const unsigned currents[2][4] = {{0, 3, 1, 2}, {2, 1, 3, 0}};
    const unsigned expected_orders[2][4] = {{0, 3, 1, 2}, {1, 2, 0, 3}};
    memcpy(lefts, tied_lefts, sizeof(tied_lefts));
    memcpy(rights, tied_rights, sizeof(tied_rights));
    memcpy(sizes, tied_sizes, sizeof(tied_sizes));
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        targets[entry] = entry;
    }
    for (unsigned case_index = 0; case_index < 2; case_index += 1) {
        memcpy(current, currents[case_index], sizeof(unsigned) * n_entries);
        memcpy(expected, expected_orders[case_index], sizeof(unsigned) * n_entries);
        memcpy(order, current, sizeof(unsigned) * n_entries);
        mark_ends(n_entries, (size_t)4 * n_entries);
        somegraphs_positions_order(n_entries, lefts, rights, sizes, targets, SOMEGRAPHS_NO_LEVEL, groups,
                                   SOMEGRAPHS_NO_LEVEL, subgroups, workspace, order);
        check_order("Positions", "EqualMeans", n_entries, (size_t)4 * n_entries, true);
        check_positions(&LEVELS[1], n_entries, "EqualMeans");
    }
}

// Whether the codes of a numbered level never go down along the order, within each group (if given).
static bool is_ascending(unsigned n_entries, const int *codes, const int *within_groups) {
    for (unsigned position = 1; position < n_entries; position += 1) {
        unsigned leaf = order[position];
        unsigned previous = order[position - 1];
        if ((within_groups == NULL || within_groups[leaf] == within_groups[previous]) &&
            codes[leaf] < codes[previous]) {
            return false;
        }
    }
    return true;
}

// The positions order of trees clustered with levels of groups: numbered groups come in the order of their codes, so do
// numbered subgroups within each group, and the targets order the rest (against the definition).
static void test_positions_levels(void) {
    uint32_t state = 7U;
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        for (unsigned levels_index = 2; levels_index < N_LEVELS; levels_index += 1) {
            const struct levels *levels = &LEVELS[levels_index];
            fill_codes(levels, n_entries);
            fill_values(n_entries, CLUSTERED_N_FEATURES, false, &state);
            cluster_entries(n_entries, CLUSTERED_N_FEATURES, SOMEGRAPHS_WARD_LINKAGE, levels->groups_level,
                            levels->subgroups_level);
            random_targets(n_entries, &state);
            random_current(n_entries, &state);
            check_positions(levels, n_entries, levels->name);
            if (levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL && !is_ascending(n_entries, groups, NULL)) {
                fail("Positions", levels->name, n_entries, "the numbered groups aren't in the order of their codes");
            }
            if (levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL && !is_ascending(n_entries, subgroups, groups)) {
                fail("Positions", levels->name, n_entries, "the numbered subgroups aren't in the order of their codes");
            }
        }
    }
}

// The Gruvaeus-Wainer order of trees clustered with levels of groups, from their positions order, against the
// reference. Numbered groups come in the order of their codes, and so do numbered subgroups within each group.
static void test_gruvaeus_wainer_levels(void) {
    uint32_t state = 9U;
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        for (unsigned levels_index = 2; levels_index < N_LEVELS; levels_index += 1) {
            const struct levels *levels = &LEVELS[levels_index];
            for (unsigned is_integral = 0; is_integral < 2; is_integral += 1) {
                fill_codes(levels, n_entries);
                fill_values(n_entries, CLUSTERED_N_FEATURES, is_integral == 1, &state);
                cluster_entries(n_entries, CLUSTERED_N_FEATURES, SOMEGRAPHS_WARD_LINKAGE, levels->groups_level,
                                levels->subgroups_level);
                fill_distances(n_entries, CLUSTERED_N_FEATURES, SOMEGRAPHS_EUCLIDEAN_METRIC);
                random_current(n_entries, &state);
                memcpy(order, current, sizeof(unsigned) * n_entries);
                somegraphs_positions_order(n_entries, lefts, rights, sizes, NULL, levels->groups_level, groups,
                                           levels->subgroups_level, subgroups, workspace, order);
                memcpy(current, order, sizeof(unsigned) * n_entries);
                check_gruvaeus_wainer(levels, 0, n_entries, CLUSTERED_N_FEATURES, levels->name);
                if (levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL && !is_ascending(n_entries, groups, NULL)) {
                    fail("GruvaeusWainer", levels->name, n_entries,
                         "the numbered groups aren't in the order of their codes");
                }
                if (levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL &&
                    !is_ascending(n_entries, subgroups, groups)) {
                    fail("GruvaeusWainer", levels->name, n_entries,
                         "the numbered subgroups aren't in the order of their codes");
                }
            }
        }
    }
}

// A tree clustered in the order of the targets has the targets as its positions order, from any current order.
static void test_positions_reach_targets(void) {
    uint32_t state = 8U;
    const struct levels *levels = &LEVELS[1];
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        fill_values(n_entries, CLUSTERED_N_FEATURES, false, &state);
        random_targets(n_entries, &state);
        for (unsigned entry = 0; entry < n_entries; entry += 1) {
            groups[entry] = (int)targets[entry];
            expected[targets[entry]] = entry;
        }
        cluster_entries(n_entries, CLUSTERED_N_FEATURES, SOMEGRAPHS_AVERAGE_LINKAGE, SOMEGRAPHS_NUMBERED_LEVEL,
                        SOMEGRAPHS_NO_LEVEL);
        random_current(n_entries, &state);
        memcpy(order, current, sizeof(unsigned) * n_entries);
        mark_ends(n_entries, (size_t)4 * n_entries);
        somegraphs_positions_order(n_entries, lefts, rights, sizes, targets, levels->groups_level, groups,
                                   levels->subgroups_level, subgroups, workspace, order);
        check_order("Positions", "TargetsTree", n_entries, (size_t)4 * n_entries, true);
    }
}

// Print an order.
static void print_order(unsigned n_entries) {
    for (unsigned position = 0; position < n_entries; position += 1) {
        printf(" %u", order[position]);
    }
    printf("\n");
}

// Cluster the determinism inputs of some entries by Ward's linkage of their Euclidean distances.
static void cluster_determinism(unsigned n_entries, unsigned n_features, const struct levels *levels) {
    determinism_inputs(values, n_entries * n_features);
    fill_codes(levels, n_entries);
    cluster_entries(n_entries, n_features, SOMEGRAPHS_WARD_LINKAGE, levels->groups_level, levels->subgroups_level);
}

// Print the Gruvaeus-Wainer order of each metric for each size of the determinism inputs.
static void print_gruvaeus_wainer(unsigned n_entries) {
    for (unsigned metric_index = 0; metric_index < N_METRICS; metric_index += 1) {
        for (unsigned features_index = 0; features_index < DETERMINISM_N_FEATURES_SIZES; features_index += 1) {
            unsigned n_features = DETERMINISM_N_FEATURES[features_index];
            cluster_determinism(n_entries, n_features, &LEVELS[0]);
            somegraphs_left_first_order(n_entries, lefts, rights, sizes, workspace, order);
            somegraphs_gruvaeus_wainer_order_f32(values, n_entries, n_features, METRICS[metric_index], lefts, rights,
                                                 sizes, SOMEGRAPHS_NO_LEVEL, NULL, SOMEGRAPHS_NO_LEVEL, NULL, workspace,
                                                 order);
            printf("GruvaeusWainer %s %u %u", METRIC_NAMES[metric_index], n_entries, n_features);
            print_order(n_entries);
        }
    }
}

// Print the orders of the trees of the determinism inputs: the left-first and R orders, the Gruvaeus-Wainer order of
// each metric, and the positions order (from the left-first order) with each levels. The targets of the leaves are
// (37 times each leaf) modulo the number of entries.
static void print_determinism(void) {
    for (unsigned size_index = 0; size_index < DETERMINISM_N_ENTRIES_SIZES; size_index += 1) {
        unsigned n_entries = DETERMINISM_N_ENTRIES[size_index];
        cluster_determinism(n_entries, CLUSTERED_N_FEATURES, &LEVELS[0]);
        somegraphs_left_first_order(n_entries, lefts, rights, sizes, workspace, order);
        printf("LeftFirst %u", n_entries);
        print_order(n_entries);
        somegraphs_r_compatible_order_f32(n_entries, lefts, rights, heights, sizes, workspace, order);
        printf("RCompatible %u", n_entries);
        print_order(n_entries);
        print_gruvaeus_wainer(n_entries);
        for (unsigned levels_index = 0; levels_index < N_LEVELS; levels_index += 1) {
            const struct levels *levels = &LEVELS[levels_index];
            cluster_determinism(n_entries, CLUSTERED_N_FEATURES, levels);
            for (unsigned entry = 0; entry < n_entries; entry += 1) {
                targets[entry] = (entry * 37U) % n_entries;
            }
            somegraphs_left_first_order(n_entries, lefts, rights, sizes, workspace, order);
            somegraphs_positions_order(n_entries, lefts, rights, sizes, levels->has_targets ? targets : NULL,
                                       levels->groups_level, groups, levels->subgroups_level, subgroups, workspace,
                                       order);
            printf("Positions %s %u", levels->name, n_entries);
            print_order(n_entries);
        }
    }
}

int main(int argc, char **argv) {
    test_left_first();
    test_r_compatible();
    test_gruvaeus_wainer();
    test_gruvaeus_wainer_flat_entries();
    test_gruvaeus_wainer_invariance();
    test_positions();
    test_positions_ties();
    test_positions_levels();
    test_positions_reach_targets();
    test_gruvaeus_wainer_levels();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
