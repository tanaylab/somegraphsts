import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { select } from "../src/render/plotly_d3_stub.ts";

describe("select", () => {
    it("throws, since d3 isn't bundled", () => {
        assert.throws(() => select(), new Error("internal error: d3 is not bundled (reached through d3.select)"));
    });
});
