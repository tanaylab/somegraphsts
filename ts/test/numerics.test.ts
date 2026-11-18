import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sum_float32 } from "../src/numerics.ts";
import { determinism_inputs } from "./determinism.ts";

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
