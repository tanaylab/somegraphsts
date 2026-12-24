import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import {
    banded_anti_robinson_order,
    cluster,
    gruvaeus_wainer_order,
    hash_bytes,
    hash_strings,
    type HeatmapInputs,
    type HeatmapMemory,
    type HeatmapSideInputs,
    type LabelPlaces,
    left_first_order,
    type OrderedTree,
    pairwise_distances,
    place_heatmap_arrays,
    place_heatmap_dependent_side_arrays,
    place_heatmap_side_arrays,
    place_point_labels_arrays,
    type PointLabelsArrays,
    points_density,
    positions_order,
    r_compatible_order,
    sha2_digest,
    slant,
    type SlantOrders,
    sum_float32,
    type TreeMerges,
} from "../src/numerics.ts";
import { place_point_labels } from "../src/render/label_placement.ts";
import type { HeatmapLinkage, HeatmapMetric, OrderSource, TreeSource } from "../src/schema/types.ts";
import { check_tree, Matrix } from "../src/schema_support.ts";
import { determinism_inputs } from "./determinism.ts";
import { label_placement_case_inputs } from "./label_placement_cases.ts";
import { work_beats } from "./work_beats.ts";

// The most a distance may differ from its expected value, relative to it.
const RELATIVE_TOLERANCE = 1e-6;

// The entries of the distances with known values: (1, 2, 3), (3, 2, 1) and (2, 2, 4).
const KNOWN_VALUES = new Float32Array([1, 2, 3, 3, 2, 1, 2, 2, 4]);

// The distances between the known entries in each metric, as the upper triangle (0-1, 0-2, 1-2), in Float64.
const KNOWN_DISTANCES: Readonly<Record<HeatmapMetric, readonly number[]>> = {
    EuclideanMetric: [Math.sqrt(8), Math.sqrt(2), Math.sqrt(10)],
    CorrelationMetric: [2, 1 - 6 / Math.sqrt(48), 1 + 6 / Math.sqrt(48)],
    CosineMetric: [1 - 10 / 14, 1 - 18 / Math.sqrt(14 * 24), 1 - 14 / Math.sqrt(14 * 24)],
    ManhattanMetric: [4, 2, 4],
};

const METRICS: readonly HeatmapMetric[] = ["EuclideanMetric", "CorrelationMetric", "CosineMetric", "ManhattanMetric"];

const LINKAGES: readonly HeatmapLinkage[] = [
    "SingleLinkage",
    "AverageLinkage",
    "CompleteLinkage",
    "WardLinkage",
    "WardPreSquaredLinkage",
];

// Check that the distances are symmetric, with a zero diagonal, and give the upper triangle, row by row.
function upper_triangle(distances: Float32Array, n_entries: number): number[] {
    assert.equal(distances.length, n_entries * n_entries);
    const triangle: number[] = [];
    for (let row = 0; row < n_entries; row += 1) {
        assert.equal(distances[row * n_entries + row], 0);
        for (let column = row + 1; column < n_entries; column += 1) {
            assert.equal(distances[row * n_entries + column], distances[column * n_entries + row]);
            triangle.push(distances[row * n_entries + column] ?? Number.NaN);
        }
    }
    return triangle;
}

describe("sum_float32", () => {
    it("sums no values to zero", async () => {
        assert.equal(await sum_float32(new Float32Array([])), 0);
    });

    it("sums one value", async () => {
        assert.equal(await sum_float32(new Float32Array([1.5])), 1.5);
    });

    it("sums an odd number of values", async () => {
        assert.equal(await sum_float32(new Float32Array([1, 2, 4])), 7);
    });

    it("sums an even number of values", async () => {
        assert.equal(await sum_float32(new Float32Array([0.5, 0.25, -1, 8])), 7.75);
    });

    it("reuses its scratch memory across calls of different sizes", async () => {
        const large = determinism_inputs(100000);
        const expected = large.reduce((sum, value) => sum + value, 0);
        assert.ok(Math.abs((await sum_float32(large)) - expected) < 1e-6);
        assert.equal(await sum_float32(new Float32Array([2, 3])), 5);
        assert.ok(Math.abs((await sum_float32(large)) - expected) < 1e-6);
    });
});

describe("pairwise_distances", () => {
    for (const metric of METRICS) {
        it(`computes the ${metric} distances`, async () => {
            const triangle = upper_triangle(await pairwise_distances(KNOWN_VALUES, 3, 3, metric), 3);
            for (const [index, expected] of KNOWN_DISTANCES[metric].entries()) {
                const actual = triangle[index] ?? Number.NaN;
                assert.ok(
                    Math.abs(actual - expected) <= RELATIVE_TOLERANCE * expected,
                    `${metric} distance ${String(index)}: expected ${String(expected)}, got ${String(actual)}`,
                );
            }
        });

        it(`gives symmetric ${metric} distances with a zero diagonal for odd sizes`, async () => {
            const distances = await pairwise_distances(determinism_inputs(7 * 5), 7, 5, metric);
            assert.equal(upper_triangle(distances, 7).length, 21);
        });
    }

    it("gives no distances for no entries", async () => {
        assert.deepEqual(await pairwise_distances(new Float32Array([]), 0, 3, "CorrelationMetric"), new Float32Array());
    });

    it("rejects values of another size", async () => {
        await assert.rejects(pairwise_distances(new Float32Array(5), 2, 3, "EuclideanMetric"), {
            message: "can't compute the distances of 2 entries by 3 features from 5 values",
        });
        await assert.rejects(pairwise_distances(new Float32Array(0), -1, 0, "EuclideanMetric"), {
            message: "can't compute the distances of -1 entries by 0 features from 0 values",
        });
        await assert.rejects(pairwise_distances(new Float32Array(1), 1, 0.5, "EuclideanMetric"), {
            message: "can't compute the distances of 1 entries by 0.5 features from 1 values",
        });
    });

    it("puts flat entries at distance 0 from each other, and at distance 1 from any other entry", async () => {
        const values = new Float32Array([1, 2, 3, 5, 5, 5, 0, 0, 0, 3, 2, 1]);
        assert.deepEqual(
            upper_triangle(await pairwise_distances(values, 4, 3, "CorrelationMetric"), 4),
            [1, 1, 2, 0, 1, 1],
        );
        const cosine_triangle = upper_triangle(await pairwise_distances(values, 4, 3, "CosineMetric"), 4);
        assert.deepEqual([cosine_triangle[1], cosine_triangle[3], cosine_triangle[5]], [1, 1, 1]);
        assert.deepEqual(
            upper_triangle(await pairwise_distances(values, 4, 3, "ManhattanMetric"), 4),
            [9, 6, 4, 15, 9, 6],
        );
        assert.equal(
            upper_triangle(await pairwise_distances(values, 4, 3, "EuclideanMetric"), 4)[1],
            Math.fround(Math.sqrt(14)),
        );
    });

    it("reuses its scratch memory across calls of different sizes", async () => {
        const large = determinism_inputs(300 * 40);
        const large_distances = await pairwise_distances(large, 300, 40, "CosineMetric");
        const small_distances = await pairwise_distances(KNOWN_VALUES, 3, 3, "ManhattanMetric");
        assert.deepEqual(upper_triangle(small_distances, 3), KNOWN_DISTANCES.ManhattanMetric);
        assert.deepEqual(await pairwise_distances(large, 300, 40, "CosineMetric"), large_distances);
    });

    it("beats through the module's import while it computes enough distances", async () => {
        // 179,700 pairs of 1,000 features: more terms than the module counts between 2 beats.
        const values = determinism_inputs(600 * 1000);
        assert.ok((await work_beats(() => pairwise_distances(values, 600, 1000, "EuclideanMetric"))) >= 1);
    });
});

// The distances between 4 entries: 0 is nearest to 2, and 1 to 3. Within the pairs {0, 1} and {2, 3} the distance is 2,
// and across them it is 3.
const PAIRED_DISTANCES = new Float32Array([0, 2, 1, 3, 2, 0, 3, 1, 1, 3, 0, 2, 3, 1, 2, 0]);

// The merges of the paired entries when {0, 1} and {2, 3} must be clustered first.
const PAIRED_MERGES = { lefts: [0, 2, 4], rights: [1, 3, 5], heights: [2, 2, 3], sizes: [2, 2, 4] };

// The merges as plain arrays, for comparing them.
function plain_merges(merges: TreeMerges): Record<keyof TreeMerges, number[]> {
    return {
        lefts: Array.from(merges.lefts),
        rights: Array.from(merges.rights),
        heights: Array.from(merges.heights),
        sizes: Array.from(merges.sizes),
    };
}

describe("cluster", () => {
    for (const linkage of LINKAGES) {
        it(`gives a valid tree by the ${linkage}, with or without groups`, async () => {
            const n_entries = 33;
            const distances = await pairwise_distances(
                determinism_inputs(n_entries * 5),
                n_entries,
                5,
                "EuclideanMetric",
            );
            const given = distances.slice();
            const codes = Int32Array.from({ length: n_entries }, (_, entry) => entry % 3);
            for (const [groups, subgroups] of [
                [null, null],
                [{ codes, is_numbered: false }, null],
                [
                    { codes, is_numbered: true },
                    { codes: codes.map((code) => code * 7), is_numbered: true },
                ],
            ] as const) {
                const merges = await cluster(distances, n_entries, linkage, groups, subgroups);
                check_tree({ ...merges, order: await left_first_order(merges, n_entries) }, "tree");
                assert.ok(merges.heights.every((height) => Number.isFinite(height) && height > 0));
            }
            assert.deepEqual(distances, given);
        });
    }

    it("merges the nearest trees first", async () => {
        assert.deepEqual(plain_merges(await cluster(PAIRED_DISTANCES, 4, "CompleteLinkage")), {
            lefts: [0, 1, 4],
            rights: [2, 3, 5],
            heights: [1, 1, 3],
            sizes: [2, 2, 4],
        });
    });

    it("clusters each group first, whether named or numbered", async () => {
        for (const is_numbered of [false, true]) {
            const groups = { codes: new Int32Array([5, 5, -1, -1]), is_numbered };
            assert.deepEqual(
                plain_merges(await cluster(PAIRED_DISTANCES, 4, "CompleteLinkage", groups)),
                PAIRED_MERGES,
            );
        }
    });

    it("clusters each subgroup first, nested in its group", async () => {
        const groups = { codes: new Int32Array([0, 0, 1, 1]), is_numbered: false };
        const subgroups = { codes: new Int32Array([7, 8, 8, 7]), is_numbered: false };
        assert.deepEqual(
            plain_merges(await cluster(PAIRED_DISTANCES, 4, "CompleteLinkage", groups, subgroups)),
            PAIRED_MERGES,
        );
    });

    it("merges only adjacent entries in a given order", async () => {
        const order = { codes: new Int32Array([0, 3, 1, 2]), is_numbered: true };
        assert.deepEqual(plain_merges(await cluster(PAIRED_DISTANCES, 4, "SingleLinkage", order)), {
            lefts: [0, 1, 4],
            rights: [2, 3, 5],
            heights: [1, 1, 2],
            sizes: [2, 2, 4],
        });
    });

    it("gives no merges for fewer than 2 entries", async () => {
        assert.deepEqual(plain_merges(await cluster(new Float32Array([]), 0, "WardLinkage")), {
            lefts: [],
            rights: [],
            heights: [],
            sizes: [],
        });
        assert.equal((await cluster(new Float32Array([0]), 1, "AverageLinkage")).lefts.length, 0);
    });

    it("rejects inputs of other sizes, and subgroups without groups", async () => {
        await assert.rejects(cluster(new Float32Array(5), 2, "WardLinkage"), {
            message: "can't cluster 2 entries given 5 distances",
        });
        await assert.rejects(cluster(new Float32Array(1), 0.5, "WardLinkage"), {
            message: "can't cluster 0.5 entries given 1 distances",
        });
        const codes = { codes: new Int32Array(3), is_numbered: false };
        await assert.rejects(cluster(PAIRED_DISTANCES, 4, "WardLinkage", codes), {
            message: "can't cluster 4 entries given 3 groups",
        });
        await assert.rejects(cluster(PAIRED_DISTANCES, 4, "WardLinkage", null, codes), {
            message: "can't cluster 4 entries given 3 subgroups",
        });
        await assert.rejects(
            cluster(PAIRED_DISTANCES, 4, "WardLinkage", null, { ...codes, codes: new Int32Array(4) }),
            {
                message: "can't cluster by subgroups without groups",
            },
        );
    });

    it("beats through the module's import while it clusters enough entries", async () => {
        // 4,000 entries: more slots scanned and updated than the module counts between 2 beats.
        const distances = await pairwise_distances(determinism_inputs(4000 * 10), 4000, 10, "EuclideanMetric");
        assert.ok((await work_beats(() => cluster(distances, 4000, "WardLinkage"))) >= 1);
    });
});

// The matrix of the slant fixtures of SomeGraphs.jl, row-major: 3 rows by 4 columns. Its first 3 columns are the
// square matrix of the same mode.
const SLANTED_VALUES = new Float32Array([0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11]);
const SAME_SLANTED_VALUES = new Float32Array([0, 1, 2, 7, 6, 5, 8, 9, 10]);

// The orders of a slant as plain arrays (or `null`), for comparing them.
function plain_orders(orders: SlantOrders): Record<keyof SlantOrders, number[] | null> {
    return {
        rows: orders.rows === null ? null : Array.from(orders.rows),
        columns: orders.columns === null ? null : Array.from(orders.columns),
        n_spins: [...orders.n_spins],
    };
}

describe("slant", () => {
    it("slants both axes, as SomeGraphs.jl did for its fixtures", async () => {
        assert.deepEqual(plain_orders(await slant(SLANTED_VALUES, 3, 4, "rows_and_columns", false)), {
            rows: [1, 2, 0],
            columns: [0, 1, 2, 3],
            n_spins: [2, 1],
        });
    });

    it("slants only the rows or only the columns", async () => {
        assert.deepEqual(plain_orders(await slant(SLANTED_VALUES, 3, 4, "rows", false)), {
            rows: [1, 2, 0],
            columns: null,
            n_spins: [1, 1],
        });
        assert.deepEqual(plain_orders(await slant(SLANTED_VALUES, 3, 4, "columns", false)), {
            rows: null,
            columns: [0, 1, 2, 3],
            n_spins: [1, 1],
        });
    });

    it("gives both axes of a square matrix the same order", async () => {
        assert.deepEqual(plain_orders(await slant(SAME_SLANTED_VALUES, 3, 3, "same", false)), {
            rows: [1, 0, 2],
            columns: [1, 0, 2],
            n_spins: [13, 2],
        });
    });

    it("slants one axis against the given positions of the other", async () => {
        const values = new Float32Array([0, 1, 1, 0]);
        assert.deepEqual((await slant(values, 2, 2, "rows", false)).rows, new Uint32Array([1, 0]));
        assert.deepEqual(
            (await slant(values, 2, 2, "rows", false, new Uint32Array([1, 0]))).rows,
            new Uint32Array([0, 1]),
        );
        assert.deepEqual(
            (await slant(values, 2, 2, "columns", false, new Uint32Array([1, 0]))).columns,
            new Uint32Array([0, 1]),
        );
    });

    it("counts negative values as weight, unless they are pre-squared", async () => {
        const values = new Float32Array([0, -1, 2, 0]);
        assert.deepEqual((await slant(values, 2, 2, "rows", false)).rows, new Uint32Array([1, 0]));
        assert.deepEqual((await slant(values.map(Math.abs), 2, 2, "rows", true)).rows, new Uint32Array([1, 0]));
        await assert.rejects(slant(values, 2, 2, "rows", true), {
            name: "InvalidGraphError",
            message: "can't slant the pre-squared values: the value at row 0, column 1 is negative",
        });
    });

    it("gives the original orders without rows or columns", async () => {
        assert.deepEqual(plain_orders(await slant(new Float32Array([]), 0, 3, "rows_and_columns", false)), {
            rows: [],
            columns: [0, 1, 2],
            n_spins: [0, 0],
        });
    });

    it("rejects inputs of other sizes, and positions of the other axis which can't be used", async () => {
        await assert.rejects(slant(new Float32Array(5), 2, 3, "rows", false), {
            message: "can't slant 2 rows by 3 columns from 5 values",
        });
        await assert.rejects(slant(new Float32Array(1), 1, 0.5, "rows", false), {
            message: "can't slant 1 rows by 0.5 columns from 1 values",
        });
        await assert.rejects(slant(new Float32Array(0), -1, 0, "rows", false), {
            message: "can't slant -1 rows by 0 columns from 0 values",
        });
        await assert.rejects(slant(SLANTED_VALUES, 3, 4, "same", false), {
            message: "can't slant the same order of 3 rows and 4 columns",
        });
        await assert.rejects(slant(SLANTED_VALUES, 3, 4, "rows_and_columns", false, new Uint32Array([0, 1, 2, 3])), {
            message: "can't slant the rows_and_columns given the positions of the other axis",
        });
        for (const positions of [
            new Uint32Array([0, 1, 2]),
            new Uint32Array([0, 1, 1, 2]),
            new Uint32Array([0, 1, 2, 4]),
        ]) {
            await assert.rejects(slant(SLANTED_VALUES, 3, 4, "rows", false, positions), {
                message: "can't slant the rows given positions which aren't a permutation of 4",
            });
        }
    });

    it("reuses its scratch memory across calls of different sizes", async () => {
        const large = determinism_inputs(200 * 30);
        const large_orders = plain_orders(await slant(large, 200, 30, "rows_and_columns", false));
        assert.deepEqual(plain_orders(await slant(SAME_SLANTED_VALUES, 3, 3, "same", false)).rows, [1, 0, 2]);
        assert.deepEqual(plain_orders(await slant(large, 200, 30, "rows_and_columns", false)), large_orders);
    });

    it("beats through the module's import while it slants enough entries", async () => {
        // 1,000 by 1,000 entries: more cells summed than the module counts between 2 beats.
        const values = determinism_inputs(1000 * 1000);
        assert.ok((await work_beats(() => slant(values, 1000, 1000, "rows_and_columns", false))) >= 1);
    });
});

// The merges of a tree, given as plain arrays.
function tree_merges(lefts: number[], rights: number[], heights: number[], sizes: number[]): TreeMerges {
    return {
        lefts: Uint32Array.from(lefts),
        rights: Uint32Array.from(rights),
        heights: Float32Array.from(heights),
        sizes: Uint32Array.from(sizes),
    };
}

// A tree of 4 leaves whose second merge is the lowest: {2, 3} at 1, {0, 1} at 0.5, then both at 2.
const LOWER_LATER_MERGES = tree_merges([2, 0, 4], [3, 1, 5], [1, 0.5, 2], [2, 2, 4]);

// A tree of 3 leaves whose second merge joins a merge to a leaf: {1, 2}, then {1, 2} and 0.
const LEAF_RIGHT_MERGES = tree_merges([1, 3], [2, 0], [1, 2], [2, 3]);

// A tree of 4 leaves whose 2 top merges have leaves of equal mean positions: {0, 3}, {1, 2}, then both.
const EQUAL_MEANS_MERGES = tree_merges([0, 1, 4], [3, 2, 5], [1, 1, 2], [2, 2, 4]);

// The points (0, 0), (1, 0), (-1.5, 0) and (-0.5, 5), which Julia's `Clustering.hclust` orders 3, 1, 2, 4 (1-based) by
// Ward's linkage with `branchorder = :optimal`, since it loses track of the leaves of {1, 2} after reversing it next to
// the leaf 3.
const DESYNC_POINTS = new Float32Array([0, 0, 1, 0, -1.5, 0, -0.5, 5]);

// The order of a reordered tree, checking that the tree has the given merges, each with the node which comes first on
// its left, so its order is their left-first order.
async function checked_order(reordered: Promise<OrderedTree>, merges: TreeMerges): Promise<number[]> {
    const tree = await reordered;
    check_tree(tree, "tree");
    assert.deepEqual(tree.heights, merges.heights);
    assert.deepEqual(tree.sizes, merges.sizes);
    for (let merge = 0; merge < merges.lefts.length; merge += 1) {
        assert.deepEqual(
            new Set([tree.lefts[merge], tree.rights[merge]]),
            new Set([merges.lefts[merge], merges.rights[merge]]),
        );
    }
    return Array.from(tree.order);
}

describe("left_first_order", () => {
    it("puts the left node of each merge first", async () => {
        assert.deepEqual(Array.from(await left_first_order(LOWER_LATER_MERGES, 4)), [2, 3, 0, 1]);
        assert.deepEqual(Array.from(await left_first_order(LEAF_RIGHT_MERGES, 3)), [1, 2, 0]);
    });

    it("orders no leaves, and a single leaf", async () => {
        assert.deepEqual(Array.from(await left_first_order(tree_merges([], [], [], []), 0)), []);
        assert.deepEqual(Array.from(await left_first_order(tree_merges([], [], [], []), 1)), [0]);
    });

    it("rejects merges of another number", async () => {
        await assert.rejects(left_first_order(LEAF_RIGHT_MERGES, 4), {
            message: "can't order a tree of 4 entries given 2 lefts",
        });
        await assert.rejects(left_first_order({ ...LEAF_RIGHT_MERGES, sizes: new Uint32Array(1) }, 3), {
            message: "can't order a tree of 3 entries given 1 sizes",
        });
        await assert.rejects(left_first_order(LEAF_RIGHT_MERGES, 2.5), {
            message: "can't order a tree of 2.5 entries",
        });
    });
});

describe("r_compatible_order", () => {
    it("puts the lower merge first", async () => {
        assert.deepEqual(
            await checked_order(r_compatible_order(LOWER_LATER_MERGES, 4), LOWER_LATER_MERGES),
            [0, 1, 2, 3],
        );
    });

    it("puts a leaf before a merge", async () => {
        assert.deepEqual(await checked_order(r_compatible_order(LEAF_RIGHT_MERGES, 3), LEAF_RIGHT_MERGES), [0, 1, 2]);
    });

    it("puts the merge made first before an equally high one", async () => {
        const merges = tree_merges([2, 0, 4], [3, 1, 5], [1, 1, 2], [2, 2, 4]);
        assert.deepEqual(await checked_order(r_compatible_order(merges, 4), merges), [2, 3, 0, 1]);
    });

    it("swaps the nodes of each merge whose right node comes first", async () => {
        const reordered = await r_compatible_order(LOWER_LATER_MERGES, 4);
        assert.deepEqual(Array.from(reordered.lefts), [2, 0, 5]);
        assert.deepEqual(Array.from(reordered.rights), [3, 1, 4]);
    });

    it("rejects merges of another number", async () => {
        await assert.rejects(r_compatible_order(LEAF_RIGHT_MERGES, 1), {
            message: "can't order a tree of 1 entries given 2 lefts",
        });
    });
});

describe("gruvaeus_wainer_order", () => {
    it("reverses the nodes so the nearest leaves meet, unlike Julia's Clustering.hclust", async () => {
        const merges = await cluster(
            await pairwise_distances(DESYNC_POINTS, 4, 2, "EuclideanMetric"),
            4,
            "WardLinkage",
        );
        const order = await left_first_order(merges, 4);
        assert.deepEqual(Array.from(order), [0, 1, 2, 3]);
        const reordered = gruvaeus_wainer_order(merges, 4, order, DESYNC_POINTS, 2, "EuclideanMetric");
        assert.deepEqual(await checked_order(reordered, merges), [1, 0, 2, 3]);
    });

    it("keeps the first node of each merge first", async () => {
        const merges = await cluster(
            await pairwise_distances(DESYNC_POINTS, 4, 2, "EuclideanMetric"),
            4,
            "WardLinkage",
        );
        const order = new Uint32Array([3, 2, 0, 1]);
        const reordered = gruvaeus_wainer_order(merges, 4, order, DESYNC_POINTS, 2, "EuclideanMetric");
        assert.deepEqual(await checked_order(reordered, merges), [3, 2, 0, 1]);
    });

    it("joins flat entries, which are at distance 0 from each other", async () => {
        const values = new Float32Array([1, 2, 3, 5, 5, 5, 0, 0, 0, 3, 2, 1]);
        const merges = tree_merges([0, 2, 4], [1, 3, 5], [1, 1, 2], [2, 2, 4]);
        const order = new Uint32Array([0, 1, 2, 3]);
        // The constant entries 1 and 2 meet in the middle.
        assert.deepEqual(
            await checked_order(gruvaeus_wainer_order(merges, 4, order, values, 3, "CorrelationMetric"), merges),
            [0, 1, 2, 3],
        );
        assert.deepEqual(
            await checked_order(gruvaeus_wainer_order(merges, 4, order, values, 3, "ManhattanMetric"), merges),
            [1, 0, 3, 2],
        );
    });

    // Slanter's case: the points 2, 1, 0 in the named group A, and 12, 11, 10 in the named group B, each in the
    // numbered subgroups 1 to 3. Reversing a group keeps its order, so the groups are swapped to bring 10 next to 2.
    // Without the levels, both groups are reversed instead.
    it("keeps the order of numbered levels, and swaps the nodes of other merges", async () => {
        const values = new Float32Array([2, 1, 0, 12, 11, 10]);
        const merges = tree_merges([0, 6, 3, 8, 7], [1, 2, 4, 5, 9], [1, 2, 1, 2, 10], [2, 3, 2, 3, 6]);
        const order = new Uint32Array([0, 1, 2, 3, 4, 5]);
        const groups = { codes: new Int32Array([0, 0, 0, 1, 1, 1]), is_numbered: false };
        const subgroups = { codes: new Int32Array([1, 2, 3, 1, 2, 3]), is_numbered: true };
        assert.deepEqual(
            await checked_order(
                gruvaeus_wainer_order(merges, 6, order, values, 1, "EuclideanMetric", groups, subgroups),
                merges,
            ),
            [3, 4, 5, 0, 1, 2],
        );
        assert.deepEqual(
            await checked_order(gruvaeus_wainer_order(merges, 6, order, values, 1, "EuclideanMetric"), merges),
            [2, 1, 0, 5, 4, 3],
        );
    });

    it("rejects inputs of other sizes, and subgroups without groups", async () => {
        const order = new Uint32Array([0, 1, 2]);
        const values = new Float32Array(3);
        const codes = { codes: new Int32Array(4), is_numbered: true };
        await assert.rejects(gruvaeus_wainer_order(LEAF_RIGHT_MERGES, 3, order, values, 1, "CosineMetric", codes), {
            message: "can't order a tree of 3 entries given 4 groups",
        });
        await assert.rejects(
            gruvaeus_wainer_order(LEAF_RIGHT_MERGES, 3, order, values, 1, "CosineMetric", null, {
                ...codes,
                codes: new Int32Array(3),
            }),
            { message: "can't order a tree by subgroups without groups" },
        );
        await assert.rejects(
            gruvaeus_wainer_order(LEAF_RIGHT_MERGES, 3, order, new Float32Array(5), 2, "CosineMetric"),
            {
                message: "can't order a tree of 3 entries by 2 features given 5 values",
            },
        );
        await assert.rejects(
            gruvaeus_wainer_order(LEAF_RIGHT_MERGES, 3, order, new Float32Array(3), 1.5, "CosineMetric"),
            {
                message: "can't order a tree of 3 entries by 1.5 features given 3 values",
            },
        );
        await assert.rejects(
            gruvaeus_wainer_order(LEAF_RIGHT_MERGES, 3, order.subarray(1), new Float32Array(3), 1, "CosineMetric"),
            { message: "can't order a tree of 3 entries given 2 leaves in its order" },
        );
    });
});

describe("banded_anti_robinson_order", () => {
    // The points (0, 8), (8, 0), (6, 0), (2, 8) and (8, 6). The band is 2, so the distance between neighbours weighs 2,
    // and between leaves 2 apart weighs 1. Gruvaeus-Wainer puts 4 next to its nearest leaf 1, at distance 6, and the
    // cost of the last 3 leaves is 2 * 6 + 6.32 + 10 = 28.32. Swapping 1 and 2 brings 2 near 3, and the cost is
    // 2 * 6.32 + 6 + 8.94 = 27.59.
    it("lowers the cost of the leaves near each other, not only of the neighbours", async () => {
        const values = new Float32Array([0, 8, 8, 0, 6, 0, 2, 8, 8, 6]);
        const merges = await cluster(await pairwise_distances(values, 5, 2, "EuclideanMetric"), 5, "WardLinkage");
        const reordered = await gruvaeus_wainer_order(
            merges,
            5,
            await left_first_order(merges, 5),
            values,
            2,
            "EuclideanMetric",
        );
        assert.deepEqual(Array.from(reordered.order), [0, 3, 4, 1, 2]);
        const banded = banded_anti_robinson_order(reordered, 5, reordered.order, values, 2, "EuclideanMetric");
        assert.deepEqual(await checked_order(banded, merges), [0, 3, 4, 2, 1]);
    });

    // The points 0, 1, 2 in the named group A, and 12, 11, 10 in the named group B, each in the numbered subgroups 1 to
    // 3. Neither group may be reversed, so 2 stays next to 12. Without the levels, A is reversed to bring 2 next to 10.
    it("keeps the order of numbered levels", async () => {
        const values = new Float32Array([0, 1, 2, 12, 11, 10]);
        const merges = tree_merges([0, 6, 3, 8, 7], [1, 2, 4, 5, 9], [1, 2, 1, 2, 10], [2, 3, 2, 3, 6]);
        const order = new Uint32Array([0, 1, 2, 3, 4, 5]);
        const groups = { codes: new Int32Array([0, 0, 0, 1, 1, 1]), is_numbered: false };
        const subgroups = { codes: new Int32Array([1, 2, 3, 1, 2, 3]), is_numbered: true };
        assert.deepEqual(
            await checked_order(
                banded_anti_robinson_order(merges, 6, order, values, 1, "EuclideanMetric", groups, subgroups),
                merges,
            ),
            [0, 1, 2, 3, 4, 5],
        );
        assert.deepEqual(
            await checked_order(banded_anti_robinson_order(merges, 6, order, values, 1, "EuclideanMetric"), merges),
            [3, 4, 5, 2, 1, 0],
        );
    });

    it("rejects inputs of other sizes", async () => {
        const order = new Uint32Array([0, 1, 2]);
        await assert.rejects(
            banded_anti_robinson_order(LEAF_RIGHT_MERGES, 3, order, new Float32Array(5), 2, "CosineMetric"),
            { message: "can't order a tree of 3 entries by 2 features given 5 values" },
        );
    });

    it("beats through the module's import while it orders enough leaves", async () => {
        // 1,600 leaves: more pairs weighed and distances moved than the module counts between 2 beats.
        const values = determinism_inputs(1600 * 10);
        const merges = await cluster(
            await pairwise_distances(values, 1600, 10, "EuclideanMetric"),
            1600,
            "AverageLinkage",
        );
        const order = await left_first_order(merges, 1600);
        assert.ok(
            (await work_beats(() => banded_anti_robinson_order(merges, 1600, order, values, 10, "EuclideanMetric"))) >=
                1,
        );
    });
});

describe("positions_order", () => {
    it("puts the node with the lower mean target first", async () => {
        const order = new Uint32Array([2, 3, 0, 1]);
        const targets = new Uint32Array([3, 2, 1, 0]);
        assert.deepEqual(
            await checked_order(positions_order(LOWER_LATER_MERGES, 4, order, targets), LOWER_LATER_MERGES),
            [3, 2, 1, 0],
        );
    });

    it("keeps the current order of nodes of equal mean targets", async () => {
        const targets = new Uint32Array([0, 1, 2, 3]);
        for (const { order, expected } of [
            { order: [0, 3, 1, 2], expected: [0, 3, 1, 2] },
            { order: [2, 1, 3, 0], expected: [1, 2, 0, 3] },
        ]) {
            const reordered = positions_order(EQUAL_MEANS_MERGES, 4, Uint32Array.from(order), targets);
            assert.deepEqual(await checked_order(reordered, EQUAL_MEANS_MERGES), expected);
        }
    });

    it("puts numbered groups and subgroups in the order of their codes, and the targets inside them", async () => {
        const groups = { codes: new Int32Array([2, 2, 1, 1]), is_numbered: true };
        const targets = new Uint32Array([0, 1, 2, 3]);
        const by_targets = positions_order(LOWER_LATER_MERGES, 4, new Uint32Array([0, 1, 2, 3]), targets, groups);
        assert.deepEqual(await checked_order(by_targets, LOWER_LATER_MERGES), [2, 3, 0, 1]);
        const by_positions = positions_order(LOWER_LATER_MERGES, 4, new Uint32Array([1, 0, 3, 2]), null, groups);
        assert.deepEqual(await checked_order(by_positions, LOWER_LATER_MERGES), [3, 2, 1, 0]);
        const named_groups = { codes: new Int32Array([2, 2, 1, 1]), is_numbered: false };
        const subgroups = { codes: new Int32Array([1, 0, 1, 0]), is_numbered: true };
        const by_subgroups = positions_order(
            LOWER_LATER_MERGES,
            4,
            new Uint32Array([0, 1, 2, 3]),
            null,
            named_groups,
            subgroups,
        );
        assert.deepEqual(await checked_order(by_subgroups, LOWER_LATER_MERGES), [1, 0, 3, 2]);
    });

    it("rejects inputs of other sizes, targets which aren't a permutation, and subgroups without groups", async () => {
        const order = new Uint32Array([0, 1, 2, 3]);
        await assert.rejects(positions_order(LOWER_LATER_MERGES, 4, order, new Uint32Array(3)), {
            message: "can't order a tree of 4 entries given 3 targets",
        });
        const codes = { codes: new Int32Array(5), is_numbered: true };
        await assert.rejects(positions_order(LOWER_LATER_MERGES, 4, order, null, codes), {
            message: "can't order a tree of 4 entries given 5 groups",
        });
        await assert.rejects(positions_order(LOWER_LATER_MERGES, 4, order, null, null, codes), {
            message: "can't order a tree of 4 entries given 5 subgroups",
        });
        await assert.rejects(
            positions_order(LOWER_LATER_MERGES, 4, order, null, null, { ...codes, codes: new Int32Array(4) }),
            { message: "can't order a tree by subgroups without groups" },
        );
        await assert.rejects(positions_order(LOWER_LATER_MERGES, 4, order, new Uint32Array([0, 1, 1, 3])), {
            message: "can't order a tree of 4 entries given targets which aren't a permutation",
        });
    });
});

// The inputs of a side of a heatmap with sources, Ward's linkage and the Euclidean metric, and nothing else given.
function heatmap_side(tree_source: TreeSource | null, order_source: OrderSource): HeatmapSideInputs {
    return {
        tree_source,
        order_source,
        linkage: "WardLinkage",
        metric: "EuclideanMetric",
        arrange_by: null,
        mask: null,
        is_hidden_included: true,
        given_order: null,
        groups: null,
        subgroups: null,
        given_tree: null,
    };
}

// The entries of the heatmaps of the placement tests: 3 rows by 4 columns, all positive.
const HEATMAP_ROWS = [
    [1, 2, 3, 9],
    [4, 4, 4, 4],
    [7, 1, 5, 2],
];

describe("place_heatmap_arrays", () => {
    it("reads the entries and the arrange_by matrices in either layout", async () => {
        const rows_arrange_by = [
            [1, 5],
            [2, 2],
            [9, 0],
        ];
        const columns_arrange_by = [
            [1, 2, 3, 4],
            [4, 3, 2, 0],
        ];
        const place = (layout: "row_major" | "column_major") =>
            place_heatmap_arrays({
                entries: layout === "row_major" ? Matrix.from_rows(HEATMAP_ROWS) : column_major(HEATMAP_ROWS),
                rows: {
                    ...heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
                    arrange_by:
                        layout === "row_major" ? Matrix.from_rows(rows_arrange_by) : column_major(rows_arrange_by),
                },
                columns: {
                    ...heatmap_side("ClusteredTree", "RCompatibleTreeReorder"),
                    arrange_by:
                        layout === "row_major"
                            ? Matrix.from_rows(columns_arrange_by)
                            : column_major(columns_arrange_by),
                },
            });
        assert.deepEqual(await place("column_major"), await place("row_major"));
        const placed = await place("row_major");
        assert.equal(placed.rows.order.length, 3);
        assert.equal(placed.columns.tree?.lefts.length, 3);
    });

    it("fails for a negative pre-squared value", async () => {
        await assert.rejects(
            place_heatmap_arrays({
                entries: Matrix.from_rows(HEATMAP_ROWS.map((row) => row.map((value) => (value === 5 ? -5 : value)))),
                rows: heatmap_side(null, "EntryOrder"),
                columns: heatmap_side(null, "SlantedPreSquaredOrder"),
            }),
            {
                name: "InvalidGraphError",
                message: "can't slant the pre-squared values of the heatmap columns: the value at index 10 is negative",
            },
        );
    });

    it("fails for data which doesn't fit the entries of its side", async () => {
        await assert.rejects(
            place_heatmap_arrays({
                entries: Matrix.from_rows(HEATMAP_ROWS),
                rows: { ...heatmap_side(null, "EntryOrder"), mask: [true, false] },
                columns: heatmap_side(null, "EntryOrder"),
            }),
            { message: "can't place the 3 heatmap rows given 2 entries of the mask" },
        );
    });

    it("fails for more memory than WebAssembly has, before growing it", async () => {
        const n_rows = 40000;
        let memory: HeatmapMemory | null = null;
        await assert.rejects(
            place_heatmap_arrays(
                {
                    entries: new Matrix({ values: new Float32Array(n_rows), rows: n_rows, columns: 1 }),
                    rows: heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
                    columns: heatmap_side(null, "EntryOrder"),
                },
                (needed) => {
                    memory = needed;
                },
            ),
            { message: /^can't place a heatmap of 40000 rows by 1 columns: it needs \d+ bytes of WebAssembly memory/ },
        );
        const needed = memory as HeatmapMemory | null;
        assert.ok(needed !== null && needed.n_bytes > n_rows * n_rows * Float32Array.BYTES_PER_ELEMENT);
        assert.deepEqual(needed.n_placed_entries, [n_rows, 1]);
        assert.equal(needed.max_bytes, 2 ** 32);
    });
});

// The entries of the square heatmaps of the one-side placement tests, whose sides may copy each other: 4 by 4, all
// positive.
const SQUARE_HEATMAP_ROWS = [
    [1, 2, 3, 9],
    [4, 4, 4, 4],
    [7, 1, 5, 2],
    [0, 6, 2, 3],
];

// The inputs of a side with sources (see `heatmap_side`), whose second entry is hidden and doesn't take part.
function cut_heatmap_side(
    tree_source: TreeSource | null,
    order_source: OrderSource,
    n_entries: number,
): HeatmapSideInputs {
    const mask = Array.from({ length: n_entries }, (_, entry) => entry !== 1);
    return { ...heatmap_side(tree_source, order_source), mask, is_hidden_included: false };
}

describe("place_heatmap_side_arrays", () => {
    it("places each independent side as placing both sides does", async () => {
        const cases: HeatmapInputs[] = [
            {
                entries: Matrix.from_rows(HEATMAP_ROWS),
                rows: cut_heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder", 3),
                columns: heatmap_side("ClusteredTree", "RCompatibleTreeReorder"),
            },
            {
                entries: Matrix.from_rows(HEATMAP_ROWS),
                rows: { ...heatmap_side(null, "GivenOrder"), given_order: [2, 0, 1] },
                columns: cut_heatmap_side("OrderTree", "EntryOrder", 4),
            },
            {
                entries: Matrix.from_rows(SQUARE_HEATMAP_ROWS),
                rows: heatmap_side("ClusteredTree", "SlantedOrder"),
                columns: heatmap_side(null, "SameOrder"),
            },
        ];
        for (const inputs of cases) {
            const placed = await place_heatmap_arrays(inputs);
            assert.deepEqual(await place_heatmap_side_arrays(inputs, "rows"), placed.rows);
            if (inputs.columns.order_source !== "SameOrder") {
                assert.deepEqual(await place_heatmap_side_arrays(inputs, "columns"), placed.columns);
            }
        }
    });

    it("traps for a dependent side, or a heatmap whose sides are both dependent", async () => {
        const copied = {
            entries: Matrix.from_rows(SQUARE_HEATMAP_ROWS),
            rows: heatmap_side("SameTree", "SameOrder"),
            columns: heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
        };
        await assert.rejects(place_heatmap_side_arrays(copied, "rows"), WebAssembly.RuntimeError);
        const joint = {
            entries: Matrix.from_rows(HEATMAP_ROWS),
            rows: heatmap_side(null, "SlantedOrder"),
            columns: heatmap_side(null, "SlantedOrder"),
        };
        await assert.rejects(place_heatmap_side_arrays(joint, "columns"), WebAssembly.RuntimeError);
        assert.deepEqual(
            await place_heatmap_side_arrays(copied, "columns"),
            (await place_heatmap_arrays(copied)).columns,
        );
    });
});

describe("place_heatmap_dependent_side_arrays", () => {
    it("places a dependent side given the other side's placement, as placing both sides does", async () => {
        const cases: [HeatmapInputs, "rows" | "columns"][] = [
            [
                {
                    entries: Matrix.from_rows(SQUARE_HEATMAP_ROWS),
                    rows: heatmap_side("SameTree", "SameOrder"),
                    columns: cut_heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder", 4),
                },
                "rows",
            ],
            [
                {
                    entries: Matrix.from_rows(SQUARE_HEATMAP_ROWS),
                    rows: cut_heatmap_side("ClusteredTree", "RCompatibleTreeReorder", 4),
                    columns: heatmap_side("ClusteredTree", "SameOrder"),
                },
                "columns",
            ],
            [
                {
                    entries: Matrix.from_rows(HEATMAP_ROWS),
                    rows: cut_heatmap_side("ClusteredTree", "RCompatibleTreeReorder", 3),
                    columns: heatmap_side("OrderTree", "SlantedOrder"),
                },
                "columns",
            ],
        ];
        for (const [inputs, side] of cases) {
            const other = side === "rows" ? "columns" : "rows";
            const placed = await place_heatmap_arrays(inputs);
            const other_placement = await place_heatmap_side_arrays(inputs, other);
            assert.deepEqual(other_placement, placed[other]);
            assert.deepEqual(await place_heatmap_dependent_side_arrays(inputs, side, other_placement), placed[side]);
            assert.deepEqual(await place_heatmap_dependent_side_arrays(inputs, side, placed[other]), placed[side]);
        }
    });

    it("fails for a negative pre-squared value", async () => {
        const inputs = {
            entries: Matrix.from_rows(HEATMAP_ROWS.map((row) => row.map((value) => (value === 5 ? -5 : value)))),
            rows: heatmap_side(null, "EntryOrder"),
            columns: heatmap_side(null, "SlantedPreSquaredOrder"),
        };
        await assert.rejects(
            place_heatmap_dependent_side_arrays(inputs, "columns", await place_heatmap_side_arrays(inputs, "rows")),
            {
                name: "InvalidGraphError",
                message: "can't slant the pre-squared values of the heatmap columns: the value at index 10 is negative",
            },
        );
    });

    it("fails for a placement of the other side which doesn't fit it", async () => {
        const inputs = {
            entries: Matrix.from_rows(SQUARE_HEATMAP_ROWS),
            rows: heatmap_side("SameTree", "SameOrder"),
            columns: heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
        };
        const placement = await place_heatmap_side_arrays(inputs, "columns");
        const misfits = [
            { ...placement, order: placement.order.subarray(1) },
            { ...placement, tree: null },
            { ...placement, tree: placement.tree === null ? null : { ...placement.tree, sizes: new Uint32Array(2) } },
        ];
        for (const misfit of misfits) {
            await assert.rejects(place_heatmap_dependent_side_arrays(inputs, "rows", misfit), {
                message: "can't place a heatmap given a placement of its columns which doesn't fit them",
            });
        }
        await assert.rejects(
            place_heatmap_dependent_side_arrays(
                { ...inputs, rows: heatmap_side(null, "SameOrder"), columns: heatmap_side(null, "EntryOrder") },
                "rows",
                placement,
            ),
            { message: "can't place a heatmap given a placement of its columns which doesn't fit them" },
        );
    });

    it("traps for an independent side, or a heatmap whose sides are both dependent", async () => {
        const inputs = {
            entries: Matrix.from_rows(HEATMAP_ROWS),
            rows: heatmap_side("ClusteredTree", "GruvaeusWainerTreeReorder"),
            columns: heatmap_side(null, "SlantedOrder"),
        };
        const placed = await place_heatmap_arrays(inputs);
        await assert.rejects(
            place_heatmap_dependent_side_arrays(inputs, "rows", placed.columns),
            WebAssembly.RuntimeError,
        );
        const joint = { ...inputs, rows: heatmap_side(null, "SlantedOrder") };
        await assert.rejects(
            place_heatmap_dependent_side_arrays(joint, "columns", { order: placed.rows.order, tree: null }),
            WebAssembly.RuntimeError,
        );
        assert.deepEqual(await place_heatmap_dependent_side_arrays(inputs, "columns", placed.rows), placed.columns);
    });
});

describe("place_point_labels_arrays", () => {
    // The places of a shape: up, right, down and left of the point, each costing more than the one before.
    const places: LabelPlaces = {
        half_width: 10,
        half_height: 5,
        ax_per_place: new Int32Array([0, 20, 0, -20]),
        ay_per_place: new Int32Array([-20, 0, 20, 0]),
        cost_per_place: new Float64Array([0, 1, 2, 3]),
    };

    // Labels at a point, each of the shape of the `places`, in a 200 x 200 plot area.
    function labels_at_point(n_labels: number): PointLabelsArrays {
        return {
            x_per_label: new Float64Array(n_labels).fill(100),
            y_per_label: new Float64Array(n_labels).fill(100),
            standoff_per_label: new Float64Array(n_labels).fill(5),
            shape_per_label: new Uint32Array(n_labels),
            places_per_shape: [places],
            x_per_marker: [],
            y_per_marker: [],
            radius_per_marker: [],
            plot_width: 200,
            plot_height: 200,
        };
    }

    it("places labels at one point apart", () => {
        assert.deepEqual(place_point_labels_arrays(labels_at_point(3)), [
            new Int32Array([0, 20, 0]),
            new Int32Array([-20, 0, 20]),
        ]);
    });

    it("requires the same number of places for every shape", () => {
        const fewer_places = { ...places, cost_per_place: new Float64Array([0, 1, 2]) };
        assert.throws(
            () => place_point_labels_arrays({ ...labels_at_point(2), places_per_shape: [places, fewer_places] }),
            {
                message: "internal error: shapes of labels with 4,4,3 places, not 4",
            },
        );
    });

    it("refuses labels which need more memory than the module can have", () => {
        const many_places: LabelPlaces = {
            half_width: 10,
            half_height: 5,
            ax_per_place: new Int32Array(1_000).fill(20),
            ay_per_place: new Int32Array(1_000).fill(20),
            cost_per_place: new Float64Array(1_000),
        };
        assert.throws(
            () => place_point_labels_arrays({ ...labels_at_point(50_000), places_per_shape: [many_places] }),
            { message: /^can't place 50000 labels: they need \d+ bytes of WebAssembly memory, more than 4294967296$/ },
        );
    });

    it("beats through the module's import while it places enough labels", async () => {
        // 80 crowded labels: more pairs of places weighed than the module counts between 2 beats.
        const inputs = label_placement_case_inputs({ seed: 7, n_labels: 80, layout: "crowd" });
        assert.ok((await work_beats(() => place_point_labels(inputs))) >= 1);
    });
});

describe("points_density", () => {
    it("gives the densest point 1", () => {
        const densities = points_density([0, 0, 0, 5], [0, 0, 0, 5]);
        assert.equal(densities[0], 1);
        assert.ok((densities[3] as number) < 1);
    });

    it("requires as many Ys as Xs", () => {
        assert.throws(() => points_density([1, 2], [1]), { message: "internal error: 1 Ys of 2 points" });
    });

    it("refuses points which need more memory than the module can have", () => {
        // Only the length is read before the memory is checked.
        const many_points: ArrayLike<number> = { length: 300_000_000 };
        assert.throws(() => points_density(many_points, many_points), {
            message:
                /^can't compute the density of 300000000 points: it needs \d+ bytes of WebAssembly memory, more than /,
        });
    });
});

describe("hash_bytes", () => {
    // The XXH64 cases of xxHash v0.8.2's cli/xsum_sanity_check.c with the seed 0: a number of bytes of its generated
    // buffer, and their hash.
    const test_vectors: readonly (readonly [number, bigint])[] = [
        [0, 0xef46db3751d8e999n],
        [1, 0xe934a84adb052768n],
        [4, 0x9136a0dca57457een],
        [14, 0x8282dcc4994e35c8n],
        [222, 0xb641ae8cb691c174n],
    ];

    // The first bytes of the buffer of xxHash's sanity check: each byte is the top byte of a 64-bit generator.
    function sanity_buffer(n_bytes: number): Uint8Array {
        const bytes = new Uint8Array(n_bytes);
        let generator = 2654435761n;
        for (let index = 0; index < n_bytes; index += 1) {
            bytes[index] = Number(generator >> 56n);
            generator = BigInt.asUintN(64, generator * 11400714785074694797n);
        }
        return bytes;
    }

    it("gives the published hashes of xxHash64", () => {
        for (const [n_bytes, hash] of test_vectors) {
            assert.equal(hash_bytes(sanity_buffer(n_bytes)), hash);
        }
    });

    it("hashes the bytes of a view of any type, wherever it starts", () => {
        const values = determinism_inputs(100);
        const bytes = new Uint8Array(values.buffer).slice();
        assert.equal(hash_bytes(values), hash_bytes(bytes));
        assert.equal(hash_bytes(values.subarray(3, 50)), hash_bytes(bytes.slice(12, 200)));
        assert.equal(hash_bytes(new DataView(values.buffer, 5, 77)), hash_bytes(bytes.slice(5, 82)));
    });

    it("reuses its scratch memory across calls of different sizes", () => {
        const small = sanity_buffer(222);
        const hash = hash_bytes(small);
        hash_bytes(new Uint8Array(1_000_000).fill(7));
        assert.equal(hash_bytes(small), hash);
    });

    it("beats while it hashes many bytes", async () => {
        assert.ok((await work_beats(() => hash_bytes(new Uint8Array(20_000)))) >= 1);
    });
});

describe("sha2_digest", () => {
    // Bytes which differ from their neighbours.
    function varied_bytes(n_bytes: number): Uint8Array {
        return Uint8Array.from({ length: n_bytes }, (_value, index) => (index * 7919) % 256);
    }

    it("gives the digests of Node's crypto, for every length up to 2 blocks and more", () => {
        for (const n_bits of [256, 384, 512]) {
            for (let n_bytes = 0; n_bytes <= 300; n_bytes += 1) {
                const bytes = varied_bytes(n_bytes);
                const expected = createHash(`sha${String(n_bits)}`)
                    .update(bytes)
                    .digest();
                assert.deepEqual(
                    sha2_digest(bytes, n_bits),
                    new Uint8Array(expected),
                    `${String(n_bits)} ${String(n_bytes)}`,
                );
            }
        }
    });

    it("digests the bytes of a view of any type, wherever it starts", () => {
        const values = determinism_inputs(100);
        const bytes = new Uint8Array(values.buffer).slice();
        assert.deepEqual(sha2_digest(values, 384), sha2_digest(bytes, 384));
        assert.deepEqual(sha2_digest(new DataView(values.buffer, 5, 77), 256), sha2_digest(bytes.slice(5, 82), 256));
    });

    it("rejects the bits of a digest which isn't of SHA-256, SHA-384 or SHA-512", () => {
        for (const n_bits of [0, 128, 224, 1024]) {
            assert.throws(
                () => sha2_digest(new Uint8Array(1), n_bits),
                new Error(`no SHA-2 digest has ${String(n_bits)} bits`),
            );
        }
    });

    it("beats while it digests many bytes", async () => {
        assert.ok((await work_beats(() => sha2_digest(new Uint8Array(20_000), 512))) >= 1);
    });
});

describe("hash_strings", () => {
    // The code units of a count: the low 16 bits, then the high ones.
    function count_units(count: number): number[] {
        return [count & 0xffff, count >>> 16];
    }

    it("hashes the count, then the length and the UTF-16 code units of each string", () => {
        const strings = ["ab", "", String.fromCharCode(0xe9, 0xd800, 0xffff)];
        const units = new Uint16Array([
            ...count_units(3),
            ...count_units(2),
            0x61,
            0x62,
            ...count_units(0),
            ...count_units(3),
            0xe9,
            0xd800,
            0xffff,
        ]);
        assert.equal(hash_strings(strings), hash_bytes(units));
    });

    it("tells apart the same text split differently", () => {
        const hashes = new Set([
            hash_strings([]),
            hash_strings([""]),
            hash_strings(["", ""]),
            hash_strings(["abc"]),
            hash_strings(["ab", "c"]),
            hash_strings(["a", "bc"]),
        ]);
        assert.equal(hashes.size, 6);
    });

    it("hashes long strings", () => {
        const long_text = "x".repeat(70_000);
        const units = new Uint16Array([
            ...count_units(1),
            ...count_units(70_000),
            ...new Array<number>(70_000).fill(0x78),
        ]);
        assert.equal(hash_strings([long_text]), hash_bytes(units));
    });

    it("beats while it writes many strings", async () => {
        const texts = Array.from({ length: 20_000 }, (_value, index) => String(index));
        assert.ok((await work_beats(() => hash_strings(texts))) >= 1);
    });
});

// A column-major matrix of rows.
function column_major(rows: readonly (readonly number[])[]): Matrix<Float32Array> {
    const n_rows = rows.length;
    const n_columns = rows[0]?.length ?? 0;
    const values = new Float32Array(n_rows * n_columns);
    rows.forEach((row, row_index) => {
        row.forEach((value, column_index) => {
            values[column_index * n_rows + row_index] = value;
        });
    });
    return new Matrix({ values, rows: n_rows, columns: n_columns, layout: "column_major" });
}
