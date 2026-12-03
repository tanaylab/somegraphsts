import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pairwise_distances, sum_float32 } from "../src/numerics.ts";
import type { HeatmapMetric } from "../src/schema/types.ts";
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
