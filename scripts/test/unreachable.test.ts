import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { unreachable } from "../generator/unreachable.ts";

describe("unreachable", () => {
    it("throws on the impossible value", () => {
        assert.throws(() => unreachable("impossible" as never), /unreachable value: "impossible"/);
    });
});
