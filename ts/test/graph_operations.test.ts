import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PointsGraph, VectorEntitiesData } from "../src/schema/types.ts";

// This test loads only the schema module, which sets no graph operations.
describe("the graph operations", () => {
    it("are needed by a graph's validate and compile and by the entities' add_hovers, not by the schema module", () => {
        assert.throws(() => {
            new PointsGraph().validate();
        }, /^Error: no graph operations are set/);
        assert.throws(() => new PointsGraph().compile(), /^Error: no graph operations are set/);
        assert.throws(() => {
            new VectorEntitiesData().add_hovers(["a"]);
        }, /^Error: no graph operations are set/);
    });
});
