// The native tests of somegraphs_cluster_f32. With --print, also print the merges of each linkage and levels for each
// number of entries of the fixed determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly
// build.
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

#define N_LINKAGES 5
#define MAX_ENTRIES 100
// The number of features of the entries whose Euclidean distances are clustered.
#define N_FEATURES 5
// The most a height may differ from its Float64 reference, relative to it.
#define RELATIVE_TOLERANCE 1e-5
// The most a distance of the reference may differ from the definition of its linkage, relative to it.
#define REFERENCE_TOLERANCE 1e-9
// What the tests write past the merges and the workspace, to check nothing is written there.
#define UNWRITTEN 0xDEADBEEFU
#define UNWRITTEN_HEIGHT (-7.0F)

static const enum somegraphs_linkage LINKAGES[N_LINKAGES] = {
    SOMEGRAPHS_SINGLE_LINKAGE, SOMEGRAPHS_AVERAGE_LINKAGE,         SOMEGRAPHS_COMPLETE_LINKAGE,
    SOMEGRAPHS_WARD_LINKAGE,   SOMEGRAPHS_WARD_PRESQUARED_LINKAGE,
};
// The names of the linkages in the schema's `HeatmapLinkage`.
static const char *const LINKAGE_NAMES[N_LINKAGES] = {
    "SingleLinkage", "AverageLinkage", "CompleteLinkage", "WardLinkage", "WardPreSquaredLinkage",
};

// The levels of the groups of the entries. An order is a numbered group per entry.
struct levels {
    const char *name;
    enum somegraphs_level groups_level;
    bool is_order;
    enum somegraphs_level subgroups_level;
};
#define N_LEVELS 8
static const struct levels LEVELS[N_LEVELS] = {
    {"NoGroups", SOMEGRAPHS_NO_LEVEL, false, SOMEGRAPHS_NO_LEVEL},
    {"NamedGroups", SOMEGRAPHS_NAMED_LEVEL, false, SOMEGRAPHS_NO_LEVEL},
    {"NumberedGroups", SOMEGRAPHS_NUMBERED_LEVEL, false, SOMEGRAPHS_NO_LEVEL},
    {"Order", SOMEGRAPHS_NUMBERED_LEVEL, true, SOMEGRAPHS_NO_LEVEL},
    {"NamedGroupsNamedSubgroups", SOMEGRAPHS_NAMED_LEVEL, false, SOMEGRAPHS_NAMED_LEVEL},
    {"NamedGroupsNumberedSubgroups", SOMEGRAPHS_NAMED_LEVEL, false, SOMEGRAPHS_NUMBERED_LEVEL},
    {"NumberedGroupsNamedSubgroups", SOMEGRAPHS_NUMBERED_LEVEL, false, SOMEGRAPHS_NAMED_LEVEL},
    {"NumberedGroupsNumberedSubgroups", SOMEGRAPHS_NUMBERED_LEVEL, false, SOMEGRAPHS_NUMBERED_LEVEL},
};

// The tested numbers of entries.
#define N_SIZES 6
static const unsigned SIZES[N_SIZES] = {1, 2, 3, 7, 33, MAX_ENTRIES};

static float values[MAX_ENTRIES * N_FEATURES];
static float given_distances[MAX_ENTRIES * MAX_ENTRIES];
static float distances[MAX_ENTRIES * MAX_ENTRIES];
static int groups[MAX_ENTRIES];
static int subgroups[MAX_ENTRIES];
// One more than the most of each, to check nothing is written past them.
static unsigned workspace[(10 * MAX_ENTRIES) + 1];
static unsigned lefts[MAX_ENTRIES];
static unsigned rights[MAX_ENTRIES];
static float heights[MAX_ENTRIES];
static unsigned sizes[MAX_ENTRIES];

static int n_failures = 0;

static void fail(const char *linkage_name, const char *levels_name, unsigned n_entries, const char *problem) {
    fprintf(stderr, "FAIL %s with %s of %u entries: %s\n", linkage_name, levels_name, n_entries, problem);
    n_failures += 1;
}

// The code of the group of an entry: its position in the order, or one of 3 groups (numbered in descending order).
static int group_code(const struct levels *levels, unsigned entry, unsigned n_entries) {
    if (levels->is_order) {
        return (int)((entry * 37U) % n_entries);
    }
    int group = (int)(entry % 3U);
    return levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL ? 4 - (3 * group) : group;
}

// The code of the subgroup of an entry: one of 2 (numbered in descending order), the same codes in every group.
static int subgroup_code(const struct levels *levels, unsigned entry) {
    int subgroup = (int)((entry / 3U) % 2U);
    return levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? 5 - (5 * subgroup) : subgroup;
}

// Fill the codes of the groups and subgroups of the entries.
static void fill_codes(const struct levels *levels, unsigned n_entries) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        groups[entry] = group_code(levels, entry, n_entries);
        subgroups[entry] = subgroup_code(levels, entry);
    }
}

// Fill the given distances with the Euclidean distances between entries of the determinism inputs.
static void fill_distances(unsigned n_entries) {
    determinism_inputs(values, n_entries * N_FEATURES);
    if (somegraphs_pairwise_distances_f32(values, n_entries, N_FEATURES, SOMEGRAPHS_EUCLIDEAN_METRIC, NULL,
                                          given_distances) != -1) {
        fprintf(stderr, "FAIL the distances of %u entries\n", n_entries);
        n_failures += 1;
    }
}

// Cluster a copy of the given distances, checking nothing is written past the merges and the workspace.
static void cluster(unsigned linkage_index, const struct levels *levels, unsigned n_entries) {
    unsigned n_merges = n_entries > 0 ? n_entries - 1 : 0;
    size_t workspace_size = (size_t)10 * n_entries;
    memcpy(distances, given_distances, sizeof(float) * n_entries * n_entries);
    workspace[workspace_size] = UNWRITTEN;
    lefts[n_merges] = UNWRITTEN;
    rights[n_merges] = UNWRITTEN;
    heights[n_merges] = UNWRITTEN_HEIGHT;
    sizes[n_merges] = UNWRITTEN;
    somegraphs_cluster_f32(distances, n_entries, LINKAGES[linkage_index], levels->groups_level, groups,
                           levels->subgroups_level, subgroups, workspace, lefts, rights, heights, sizes);
    if (workspace[workspace_size] != UNWRITTEN || lefts[n_merges] != UNWRITTEN || rights[n_merges] != UNWRITTEN ||
        heights[n_merges] != UNWRITTEN_HEIGHT || sizes[n_merges] != UNWRITTEN) {
        fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries, "wrote past the merges or the workspace");
    }
}

// The leaves under a tree (or a merge), as a set of bits, and its height.
struct tree_summary {
    uint64_t leaves[2];
    double height;
};

// Add a leaf to a set of leaves.
static void add_leaf(uint64_t *leaves, unsigned leaf) {
    leaves[leaf / 64] |= 1ULL << (leaf % 64);
}

// Whether a set of leaves has a leaf.
static bool has_leaf(const uint64_t *leaves, unsigned leaf) {
    return (leaves[leaf / 64] & (1ULL << (leaf % 64))) != 0;
}

// The summary of each node of the clustered tree.
static struct tree_summary node_summaries[2 * MAX_ENTRIES];
// The lowest leaf under each node of the clustered tree.
static unsigned node_lowest_leaves[2 * MAX_ENTRIES];
// Whether a merge of the clustered tree joined each node.
static bool is_joined[2 * MAX_ENTRIES];

// Check the merges are a valid tree: each joins 2 earlier nodes which no other merge joins, the left one with the lower
// lowest leaf; each size is the number of leaves under the merge; and each height is at least those of its nodes.
// Single linkage without groups also has non-decreasing heights. Fill the summary of each node.
static bool is_valid_tree(unsigned linkage_index, const struct levels *levels, unsigned n_entries) {
    const char *linkage_name = LINKAGE_NAMES[linkage_index];
    for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
        node_summaries[leaf] = (struct tree_summary){{0, 0}, 0.0};
        add_leaf(node_summaries[leaf].leaves, leaf);
        node_lowest_leaves[leaf] = leaf;
        is_joined[leaf] = false;
    }
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        unsigned left = lefts[merge];
        unsigned right = rights[merge];
        unsigned node = n_entries + merge;
        if (left >= node || right >= node || is_joined[left] || is_joined[right] || left == right) {
            fail(linkage_name, levels->name, n_entries, "a merge doesn't join 2 earlier unjoined nodes");
            return false;
        }
        if (node_lowest_leaves[left] > node_lowest_leaves[right]) {
            fail(linkage_name, levels->name, n_entries, "a merge's left node has the higher lowest leaf");
        }
        is_joined[left] = true;
        is_joined[right] = true;
        is_joined[node] = false;
        node_lowest_leaves[node] = node_lowest_leaves[left];
        struct tree_summary *summary = &node_summaries[node];
        summary->leaves[0] = node_summaries[left].leaves[0] | node_summaries[right].leaves[0];
        summary->leaves[1] = node_summaries[left].leaves[1] | node_summaries[right].leaves[1];
        summary->height = (double)heights[merge];
        unsigned n_leaves =
            (unsigned)(__builtin_popcountll(summary->leaves[0]) + __builtin_popcountll(summary->leaves[1]));
        if (sizes[merge] != n_leaves) {
            fail(linkage_name, levels->name, n_entries, "a merge's size isn't the number of leaves under it");
        }
        if (!isfinite(heights[merge]) || summary->height < node_summaries[left].height ||
            summary->height < node_summaries[right].height) {
            fail(linkage_name, levels->name, n_entries, "a merge is lower than a node it joins");
        }
        if (LINKAGES[linkage_index] == SOMEGRAPHS_SINGLE_LINKAGE && levels->groups_level == SOMEGRAPHS_NO_LEVEL &&
            merge > 0 && heights[merge] < heights[merge - 1]) {
            fail(linkage_name, levels->name, n_entries, "a merge is lower than the one before it");
        }
    }
    return true;
}

// The state of the reference clustering: the trees, each in the slot of its lowest leaf, and the distances between
// them, all in Float64.
static double reference_distances[MAX_ENTRIES][MAX_ENTRIES];
static double reference_sizes[MAX_ENTRIES];
static struct tree_summary reference_trees[MAX_ENTRIES];
static bool is_reference_live[MAX_ENTRIES];
static struct tree_summary reference_merges[MAX_ENTRIES];
static unsigned n_reference_merges;

// The distance between 2 entries in the reference: the given distance, squared for Ward's linkage.
static double reference_entries_distance(enum somegraphs_linkage linkage, unsigned n_entries, unsigned entry,
                                         unsigned other_entry) {
    double distance = (double)given_distances[(entry * n_entries) + other_entry];
    return linkage == SOMEGRAPHS_WARD_LINKAGE ? distance * distance : distance;
}

// The distance between 2 trees straight from the definition of the linkage, from the distances between their leaves.
// Ward's distance is 2 |A| |B| / (|A| + |B|) times the squared distance between the centroids, which is the mean
// squared distance between the trees, less half the mean squared distance within each.
static double defined_distance(enum somegraphs_linkage linkage, unsigned n_entries, const uint64_t *leaves,
                               const uint64_t *other_leaves) {
    double least = INFINITY;
    double greatest = 0.0;
    double between = 0.0;
    double within = 0.0;
    double other_within = 0.0;
    double size = 0.0;
    double other_size = 0.0;
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        for (unsigned other_entry = 0; other_entry < n_entries; other_entry += 1) {
            double distance = reference_entries_distance(linkage, n_entries, entry, other_entry);
            if (has_leaf(leaves, entry) && has_leaf(other_leaves, other_entry)) {
                least = fmin(least, distance);
                greatest = fmax(greatest, distance);
                between += distance;
            } else if (has_leaf(leaves, entry) && has_leaf(leaves, other_entry) && entry != other_entry) {
                within += distance;
            } else if (has_leaf(other_leaves, entry) && has_leaf(other_leaves, other_entry) && entry != other_entry) {
                other_within += distance;
            }
        }
        size += has_leaf(leaves, entry) ? 1.0 : 0.0;
        other_size += has_leaf(other_leaves, entry) ? 1.0 : 0.0;
    }
    switch (linkage) {
    case SOMEGRAPHS_SINGLE_LINKAGE:
        return least;
    case SOMEGRAPHS_COMPLETE_LINKAGE:
        return greatest;
    case SOMEGRAPHS_AVERAGE_LINKAGE:
        return between / (size * other_size);
    default:
        return 2.0 * size * other_size / (size + other_size) *
               ((between / (size * other_size)) - (within / (2.0 * size * size)) -
                (other_within / (2.0 * other_size * other_size)));
    }
}

// The Lance-Williams distance from a third tree to the merge of 2 trees, in Float64.
static double reference_lance_williams(enum somegraphs_linkage linkage, double distance, double other_distance,
                                       double merged_distance, double size, double other_size, double third_size) {
    switch (linkage) {
    case SOMEGRAPHS_SINGLE_LINKAGE:
        return fmin(distance, other_distance);
    case SOMEGRAPHS_COMPLETE_LINKAGE:
        return fmax(distance, other_distance);
    case SOMEGRAPHS_AVERAGE_LINKAGE:
        return ((size * distance) + (other_size * other_distance)) / (size + other_size);
    default:
        return (((size + third_size) * distance) + ((other_size + third_size) * other_distance) -
                (third_size * merged_distance)) /
               (size + other_size + third_size);
    }
}

// The live tree of the reference which follows a tree in the ascending order of the ordering codes, among those whose
// codes match (each compared only if given), or `n_entries` if none does.
static unsigned next_reference_tree(unsigned tree, unsigned n_entries, const int *scope_groups,
                                    const int *scope_subgroups, const int *ordering_codes) {
    unsigned next = n_entries;
    for (unsigned other = 0; other < n_entries; other += 1) {
        if (is_reference_live[other] && ordering_codes[other] > ordering_codes[tree] &&
            (scope_groups == NULL || scope_groups[other] == scope_groups[tree]) &&
            (scope_subgroups == NULL || scope_subgroups[other] == scope_subgroups[tree]) &&
            (next == n_entries || ordering_codes[other] < ordering_codes[next])) {
            next = other;
        }
    }
    return next;
}

// Whether 2 trees of the reference are live and their codes match (each compared only if given).
static bool is_reference_pair(unsigned tree, unsigned other, const int *scope_groups, const int *scope_subgroups) {
    if (!is_reference_live[tree] || !is_reference_live[other]) {
        return false;
    }
    if (scope_groups != NULL && scope_groups[other] != scope_groups[tree]) {
        return false;
    }
    if (scope_subgroups != NULL && scope_subgroups[other] != scope_subgroups[tree]) {
        return false;
    }
    return true;
}

// The nearest pair of live trees of the reference which may merge, or `n_entries` if there is none. If ordering codes
// are given, only trees adjacent in their order may merge. Also give the other tree of the pair.
static unsigned nearest_reference_pair(unsigned n_entries, const int *scope_groups, const int *scope_subgroups,
                                       const int *ordering_codes, unsigned *nearest_other) {
    unsigned nearest_tree = n_entries;
    for (unsigned tree = 0; tree < n_entries; tree += 1) {
        unsigned first_other = ordering_codes == NULL ? tree + 1
                                                      : next_reference_tree(tree, n_entries, scope_groups,
                                                                            scope_subgroups, ordering_codes);
        unsigned end_other = ordering_codes == NULL ? n_entries : first_other + 1;
        for (unsigned other = first_other; other < end_other && other < n_entries; other += 1) {
            if (is_reference_pair(tree, other, scope_groups, scope_subgroups) &&
                (nearest_tree == n_entries ||
                 reference_distances[tree][other] < reference_distances[nearest_tree][*nearest_other])) {
                nearest_tree = tree;
                *nearest_other = other;
            }
        }
    }
    return nearest_tree;
}

// Merge 2 live trees of the reference, the higher one into the lower one, updating their distances to the other trees.
// Check the distance between them against the definition of the linkage.
static void merge_reference_trees(enum somegraphs_linkage linkage, unsigned n_entries, unsigned low, unsigned high) {
    double distance = reference_distances[low][high];
    double defined = defined_distance(linkage, n_entries, reference_trees[low].leaves, reference_trees[high].leaves);
    if (fabs(distance - defined) > REFERENCE_TOLERANCE * fabs(defined)) {
        fprintf(stderr, "FAIL the reference distance %.17g isn't its linkage's %.17g\n", distance, defined);
        n_failures += 1;
    }
    struct tree_summary *merge = &reference_merges[n_reference_merges];
    n_reference_merges += 1;
    merge->leaves[0] = reference_trees[low].leaves[0] | reference_trees[high].leaves[0];
    merge->leaves[1] = reference_trees[low].leaves[1] | reference_trees[high].leaves[1];
    merge->height = fmax(distance, fmax(reference_trees[low].height, reference_trees[high].height));
    for (unsigned third = 0; third < n_entries; third += 1) {
        if (is_reference_live[third] && third != low && third != high) {
            double updated =
                reference_lance_williams(linkage, reference_distances[third][low], reference_distances[third][high],
                                         distance, reference_sizes[low], reference_sizes[high], reference_sizes[third]);
            reference_distances[third][low] = updated;
            reference_distances[low][third] = updated;
        }
    }
    reference_sizes[low] += reference_sizes[high];
    reference_trees[low] = *merge;
    is_reference_live[high] = false;
}

// Merge the nearest 2 live trees of the reference whose codes match, until there are none. If ordering codes are given,
// only trees adjacent in their order may merge. Each tree is in the slot of its lowest leaf, whose codes it has. The
// trees of all the scopes are merged in one sequence, nearest first, unlike somegraphs_cluster_f32, which clusters one
// scope after the other. Also check the distance of each merged pair against the definition of the linkage.
static void reference_phase(enum somegraphs_linkage linkage, unsigned n_entries, const int *scope_groups,
                            const int *scope_subgroups, const int *ordering_codes) {
    while (true) {
        unsigned nearest_other = n_entries;
        unsigned nearest_tree =
            nearest_reference_pair(n_entries, scope_groups, scope_subgroups, ordering_codes, &nearest_other);
        if (nearest_tree == n_entries) {
            return;
        }
        merge_reference_trees(linkage, n_entries, nearest_tree < nearest_other ? nearest_tree : nearest_other,
                              nearest_tree < nearest_other ? nearest_other : nearest_tree);
    }
}

// Cluster the given distances by the reference: a naive agglomerative clustering in Float64, which merges the nearest
// pair of trees that may merge, in the same phases as somegraphs_cluster_f32.
static void reference_clustering(enum somegraphs_linkage linkage, const struct levels *levels, unsigned n_entries) {
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        for (unsigned other_entry = 0; other_entry < n_entries; other_entry += 1) {
            reference_distances[entry][other_entry] =
                reference_entries_distance(linkage, n_entries, entry, other_entry);
        }
        reference_sizes[entry] = 1.0;
        reference_trees[entry] = (struct tree_summary){{0, 0}, 0.0};
        add_leaf(reference_trees[entry].leaves, entry);
        is_reference_live[entry] = true;
    }
    n_reference_merges = 0;
    bool is_numbered_groups = levels->groups_level == SOMEGRAPHS_NUMBERED_LEVEL;
    if (levels->groups_level != SOMEGRAPHS_NO_LEVEL) {
        if (levels->subgroups_level != SOMEGRAPHS_NO_LEVEL) {
            reference_phase(linkage, n_entries, groups, subgroups, NULL);
            reference_phase(linkage, n_entries, groups, NULL,
                            levels->subgroups_level == SOMEGRAPHS_NUMBERED_LEVEL ? subgroups : NULL);
        } else {
            reference_phase(linkage, n_entries, groups, NULL, NULL);
        }
    }
    reference_phase(linkage, n_entries, NULL, NULL, is_numbered_groups ? groups : NULL);
    if (linkage == SOMEGRAPHS_WARD_LINKAGE) {
        for (unsigned merge = 0; merge < n_reference_merges; merge += 1) {
            reference_merges[merge].height = sqrt(reference_merges[merge].height);
        }
    }
}

// Order tree summaries by their leaves.
static int compare_summaries(const void *left, const void *right) {
    const struct tree_summary *left_summary = left;
    const struct tree_summary *right_summary = right;
    for (int word = 1; word >= 0; word -= 1) {
        if (left_summary->leaves[word] != right_summary->leaves[word]) {
            return left_summary->leaves[word] < right_summary->leaves[word] ? -1 : 1;
        }
    }
    return 0;
}

// Check the clustered tree merges the same sets of leaves as the reference, at the same heights.
static void check_against_reference(unsigned linkage_index, const struct levels *levels, unsigned n_entries) {
    reference_clustering(LINKAGES[linkage_index], levels, n_entries);
    unsigned n_merges = n_entries > 0 ? n_entries - 1 : 0;
    if (n_reference_merges != n_merges) {
        fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries, "the reference has another number of merges");
        return;
    }
    qsort(reference_merges, n_merges, sizeof(struct tree_summary), compare_summaries);
    qsort(node_summaries + n_entries, n_merges, sizeof(struct tree_summary), compare_summaries);
    for (unsigned merge = 0; merge < n_merges; merge += 1) {
        const struct tree_summary *actual = &node_summaries[n_entries + merge];
        const struct tree_summary *expected = &reference_merges[merge];
        if (compare_summaries(actual, expected) != 0) {
            fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries, "merged other leaves than the reference");
            return;
        }
        if (fabs(actual->height - expected->height) > RELATIVE_TOLERANCE * expected->height) {
            char problem[96];
            snprintf(problem, sizeof(problem), "a merge's height %.9g isn't the reference's %.9g", actual->height,
                     expected->height);
            fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries, problem);
        }
    }
}

// Each linkage with each levels for each number of entries, against the reference.
static void test_combinations(void) {
    for (unsigned size_index = 0; size_index < N_SIZES; size_index += 1) {
        unsigned n_entries = SIZES[size_index];
        fill_distances(n_entries);
        for (unsigned levels_index = 0; levels_index < N_LEVELS; levels_index += 1) {
            fill_codes(&LEVELS[levels_index], n_entries);
            for (unsigned linkage_index = 0; linkage_index < N_LINKAGES; linkage_index += 1) {
                cluster(linkage_index, &LEVELS[levels_index], n_entries);
                if (is_valid_tree(linkage_index, &LEVELS[levels_index], n_entries)) {
                    check_against_reference(linkage_index, &LEVELS[levels_index], n_entries);
                }
            }
        }
    }
}

// The merges of the clustered tree before its entries were reversed.
static struct tree_summary forward_merges[MAX_ENTRIES];

// Reverse the entries of the given distances and of the codes of the groups and subgroups.
static void reverse_entries(unsigned n_entries) {
    memcpy(distances, given_distances, sizeof(float) * n_entries * n_entries);
    for (unsigned row = 0; row < n_entries; row += 1) {
        for (unsigned column = 0; column < n_entries; column += 1) {
            given_distances[(row * n_entries) + column] =
                distances[((n_entries - 1 - row) * n_entries) + (n_entries - 1 - column)];
        }
    }
    for (unsigned entry = 0; entry < n_entries / 2; entry += 1) {
        int group = groups[entry];
        groups[entry] = groups[n_entries - 1 - entry];
        groups[n_entries - 1 - entry] = group;
        int subgroup = subgroups[entry];
        subgroups[entry] = subgroups[n_entries - 1 - entry];
        subgroups[n_entries - 1 - entry] = subgroup;
    }
}

// Whether the merges of the clustered tree of the reversed entries, with their leaves reversed back, are the forward
// merges, at the same heights.
static bool is_same_reversed(unsigned n_entries) {
    unsigned n_merges = n_entries - 1;
    for (unsigned merge = 0; merge < n_merges; merge += 1) {
        struct tree_summary *summary = &node_summaries[n_entries + merge];
        uint64_t leaves[2] = {0, 0};
        for (unsigned leaf = 0; leaf < n_entries; leaf += 1) {
            if (has_leaf(summary->leaves, leaf)) {
                add_leaf(leaves, n_entries - 1 - leaf);
            }
        }
        summary->leaves[0] = leaves[0];
        summary->leaves[1] = leaves[1];
    }
    qsort(node_summaries + n_entries, n_merges, sizeof(struct tree_summary), compare_summaries);
    for (unsigned merge = 0; merge < n_merges; merge += 1) {
        const struct tree_summary *reversed = &node_summaries[n_entries + merge];
        const struct tree_summary *forward = &forward_merges[merge];
        if (compare_summaries(reversed, forward) != 0 ||
            fabs(reversed->height - forward->height) > RELATIVE_TOLERANCE * forward->height) {
            return false;
        }
    }
    return true;
}

// Clustering the entries in reverse merges the same leaves at the same heights, though it clusters the scopes of each
// level in the reverse order.
static void test_scope_order(void) {
    const unsigned n_entries = MAX_ENTRIES;
    const unsigned n_merges = n_entries - 1;
    for (unsigned levels_index = 1; levels_index < N_LEVELS; levels_index += 1) {
        const struct levels *levels = &LEVELS[levels_index];
        for (unsigned linkage_index = 0; linkage_index < N_LINKAGES; linkage_index += 1) {
            fill_distances(n_entries);
            fill_codes(levels, n_entries);
            cluster(linkage_index, levels, n_entries);
            if (!is_valid_tree(linkage_index, levels, n_entries)) {
                continue;
            }
            memcpy(forward_merges, node_summaries + n_entries, sizeof(struct tree_summary) * n_merges);
            qsort(forward_merges, n_merges, sizeof(struct tree_summary), compare_summaries);
            reverse_entries(n_entries);
            cluster(linkage_index, levels, n_entries);
            if (is_valid_tree(linkage_index, levels, n_entries) && !is_same_reversed(n_entries)) {
                fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries,
                     "the reversed entries merged other leaves, or at another height");
            }
        }
    }
}

// Check the merges are the expected ones.
static void expect_merges(unsigned linkage_index, const struct levels *levels, unsigned n_entries,
                          const unsigned *expected_lefts, const unsigned *expected_rights,
                          const float *expected_heights) {
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        if (lefts[merge] != expected_lefts[merge] || rights[merge] != expected_rights[merge] ||
            heights[merge] != expected_heights[merge]) {
            char problem[96];
            snprintf(problem, sizeof(problem), "merge %u joins %u and %u at %.9g, not %u and %u at %.9g", merge,
                     lefts[merge], rights[merge], (double)heights[merge], expected_lefts[merge], expected_rights[merge],
                     (double)expected_heights[merge]);
            fail(LINKAGE_NAMES[linkage_index], levels->name, n_entries, problem);
            return;
        }
    }
}

// Equal distances merge the trees in the order of their lowest leaves, by every linkage, freely or in an order.
static void test_equal_distances(void) {
    const unsigned n_entries = 7;
    unsigned expected_lefts[6];
    unsigned expected_rights[6];
    float expected_heights[6];
    for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
        expected_lefts[merge] = merge == 0 ? 0 : n_entries + merge - 1;
        expected_rights[merge] = merge + 1;
        expected_heights[merge] = 1.0F;
    }
    for (unsigned entry = 0; entry < n_entries * n_entries; entry += 1) {
        given_distances[entry] = entry % (n_entries + 1) == 0 ? 0.0F : 1.0F;
    }
    // The order is that of the entries.
    for (unsigned entry = 0; entry < n_entries; entry += 1) {
        groups[entry] = (int)entry;
    }
    const struct levels *all_levels[2] = {&LEVELS[0], &LEVELS[3]};
    for (unsigned levels_index = 0; levels_index < 2; levels_index += 1) {
        for (unsigned linkage_index = 0; linkage_index < N_LINKAGES; linkage_index += 1) {
            cluster(linkage_index, all_levels[levels_index], n_entries);
            expect_merges(linkage_index, all_levels[levels_index], n_entries, expected_lefts, expected_rights,
                          expected_heights);
        }
    }
}

// Of 2 equally near trees, the one with the lower lowest leaf is the nearest. Of 2 equally near adjacent pairs, the
// first merges.
static void test_ties(void) {
    const unsigned n_entries = 3;
    const float tied_distances[9] = {0.0F, 1.0F, 1.0F, 1.0F, 0.0F, 3.0F, 1.0F, 3.0F, 0.0F};
    const unsigned free_lefts[2] = {0, 3};
    const unsigned free_rights[2] = {1, 2};
    const unsigned ordered_lefts[2] = {0, 3};
    const unsigned ordered_rights[2] = {2, 1};
    // The second heights are the linkages' distances between {0, 1} (or {0, 2}) and the third entry: for Ward's
    // linkage,
    // ((1 + 1) 1^2 + (1 + 1) 3^2 - 1^2) / 3 (or the same of the unsquared distances).
    const float second_heights[N_LINKAGES] = {1.0F, 2.0F, 3.0F, sqrtf(19.0F / 3.0F), 7.0F / 3.0F};
    const struct levels *order = &LEVELS[3];
    for (unsigned linkage_index = 0; linkage_index < N_LINKAGES; linkage_index += 1) {
        const float expected_heights[2] = {1.0F, second_heights[linkage_index]};
        memcpy(given_distances, tied_distances, sizeof(tied_distances));
        cluster(linkage_index, &LEVELS[0], n_entries);
        expect_merges(linkage_index, &LEVELS[0], n_entries, free_lefts, free_rights, expected_heights);
        // The order is 2, 0, 1.
        groups[0] = 1;
        groups[1] = 2;
        groups[2] = 0;
        memcpy(given_distances, tied_distances, sizeof(tied_distances));
        cluster(linkage_index, order, n_entries);
        expect_merges(linkage_index, order, n_entries, ordered_lefts, ordered_rights, expected_heights);
    }
}

// Print the merges of each linkage and levels for each number of entries of the determinism inputs.
static void print_determinism(void) {
    for (unsigned linkage_index = 0; linkage_index < N_LINKAGES; linkage_index += 1) {
        for (unsigned levels_index = 0; levels_index < N_LEVELS; levels_index += 1) {
            for (unsigned size_index = 0; size_index < DETERMINISM_N_ENTRIES_SIZES; size_index += 1) {
                unsigned n_entries = DETERMINISM_N_ENTRIES[size_index];
                fill_distances(n_entries);
                fill_codes(&LEVELS[levels_index], n_entries);
                cluster(linkage_index, &LEVELS[levels_index], n_entries);
                printf("%s %s %u", LINKAGE_NAMES[linkage_index], LEVELS[levels_index].name, n_entries);
                for (unsigned merge = 0; merge + 1 < n_entries; merge += 1) {
                    uint32_t bits;
                    memcpy(&bits, &heights[merge], sizeof(bits));
                    printf(" %u %u %u %08x", lefts[merge], rights[merge], sizes[merge], (unsigned)bits);
                }
                printf("\n");
            }
        }
    }
}

int main(int argc, char **argv) {
    test_combinations();
    test_scope_order();
    test_equal_distances();
    test_ties();

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        print_determinism();
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
