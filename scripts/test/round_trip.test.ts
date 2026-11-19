import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, it } from "node:test";

import { type SchemaCheck, validate_value } from "../../ts/src/validation.ts";
import { check_points_graph } from "./golden/typescript/check_schema.js";

const ROUND_TRIP = join(import.meta.dirname, "round_trip");

// The checks of the input types, by name. The other cases are outputs, which JS doesn't validate.
const CHECKS: Readonly<Record<string, SchemaCheck>> = { PointsGraph: check_points_graph };

// A canonical wire case: the name of its type, its wire value, and its buffers as lists of float32 values.
interface RoundTripCase {
    readonly type: string;
    readonly value: unknown;
    readonly buffers: readonly (readonly number[])[];
}

describe("the canonical wire cases", () => {
    const paths = readdirSync(ROUND_TRIP)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => join(ROUND_TRIP, name));
    it("exist", () => {
        assert.ok(paths.length > 0);
    });
    for (const path of paths) {
        const round_trip_case = JSON.parse(readFileSync(path, "utf8")) as RoundTripCase;
        const check = CHECKS[round_trip_case.type];
        if (check !== undefined) {
            it(`validate ${basename(path)}`, () => {
                const buffers = round_trip_case.buffers.map((values) => new Float32Array(values));
                assert.deepEqual(validate_value(check, round_trip_case.value, buffers, "graph", 0), []);
            });
        }
    }
});
