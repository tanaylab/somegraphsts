import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PointsGraph } from "../src/schema/types.ts";

// This test loads only the schema module, which loads no renderer, so no renderer is set.
describe("the renderer", () => {
    it("is needed by a graph's compile, and not by the schema module", () => {
        assert.throws(() => new PointsGraph().compile(), /^Error: no renderer is set/);
    });
});
