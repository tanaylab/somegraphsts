import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cluster, pairwise_distances, sum_float32, type TreeMerges } from "../src/numerics.ts";
import type { HeatmapLinkage, HeatmapMetric } from "../src/schema/types.ts";
import { check_tree } from "../src/schema_support.ts";
import { determinism_inputs } from "./determinism.ts";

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

    it("rejects the first constant entry for a correlation, and the first all-zero entry for a cosine", async () => {
        const values = new Float32Array([1, 2, 3, 5, 5, 5, 0, 0, 0, 3, 2, 1]);
        await assert.rejects(pairwise_distances(values, 4, 3, "CorrelationMetric"), {
            message: "can't compute the CorrelationMetric distances: the entry at index 1 is constant",
        });
        await assert.rejects(pairwise_distances(values, 4, 3, "CosineMetric"), {
            message: "can't compute the CosineMetric distances: the entry at index 2 is all zeros",
        });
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
                const order = Uint32Array.from({ length: n_entries }, (_, entry) => entry);
                check_tree({ ...merges, order }, "tree");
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
});
