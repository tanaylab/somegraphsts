import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { type SchemaCheck, validate_value } from "../../ts/src/validation.ts";
import { check_points_graph } from "./golden/typescript/check_schema.js";

const ROUND_TRIP = join(import.meta.dirname, "round_trip");

// The checks of the input types, by name. The other types are outputs, which JS doesn't validate.
const CHECKS: Readonly<Record<string, SchemaCheck>> = { PointsGraph: check_points_graph };

// The invalid cases which only the readers of the wrappers reject, since the schema can't express their rules.
const BEYOND_SCHEMA: ReadonlySet<string> = new Set([
    "a tree whose order isn't a permutation",
    "a tree with fewer rights than lefts",
    "a tree with too many leaves",
    "a tree which joins a node twice",
    "a tree with a wrong size",
]);

// A valid canonical case: the name of its type, its wire value, and its buffers as lists of float32 values.
interface ValidCase {
    readonly type: string;
    readonly value: unknown;
    readonly buffers: readonly (readonly number[])[];
}

// A path in a canonical case: keys, and 0-based indices.
type CasePath = readonly (string | number)[];

// A patch of an invalid case: setting the value at a path, or removing it.
type Patch = { readonly set: CasePath; readonly to: unknown } | { readonly remove: CasePath };

// An invalid canonical case: a valid case with patches, or a value of a type, and the error of reading it.
interface InvalidCase {
    readonly name: string;
    readonly base?: string;
    readonly type?: string;
    readonly value?: unknown;
    readonly patches?: readonly Patch[];
    readonly buffers?: readonly (readonly number[])[];
    readonly byte_buffers?: readonly (readonly number[])[];
    readonly error: { readonly path: CasePath; readonly message: string };
}

// A canonical case (or the list of the invalid cases), from its file.
function read_case(name: string): unknown {
    return JSON.parse(readFileSync(join(ROUND_TRIP, name), "utf8"));
}

// A path of a canonical case as JS validation writes it, starting with `value`.
function js_path(path: CasePath): string {
    let text = "value";
    for (const part of path) {
        if (typeof part === "string") {
            text = `${text}.${part}`;
        } else if (text.endsWith("]")) {
            text = `${text.slice(0, -1)}, ${String(part)}]`;
        } else {
            text = `${text}[${String(part)}]`;
        }
    }
    return text;
}

// The value of a canonical case with the value at a path set to a new value (or removed, if it's `undefined`).
function patched(value: unknown, path: CasePath, new_value: unknown): void {
    let container = value as Record<string | number, unknown>;
    for (const part of path.slice(0, -1)) {
        container = container[part] as Record<string | number, unknown>;
    }
    const last = path.at(-1);
    if (last === undefined) {
        throw new Error("a patch must have a path");
    }
    if (new_value === undefined) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- removing a field of a test case.
        delete container[last];
    } else {
        container[last] = new_value;
    }
}

describe("the canonical wire cases", () => {
    const names = readdirSync(ROUND_TRIP)
        .filter((name) => name.endsWith(".json") && name !== "invalid.json")
        .sort();
    it("exist", () => {
        assert.ok(names.length > 0);
    });
    for (const name of names) {
        const valid_case = read_case(name) as ValidCase;
        const check = CHECKS[valid_case.type];
        if (check !== undefined) {
            it(`validate ${name}`, () => {
                const buffers = valid_case.buffers.map((values) => new Float32Array(values));
                assert.deepEqual(validate_value(check, valid_case.value, buffers, "value", 0), []);
            });
        }
    }

    for (const invalid_case of read_case("invalid.json") as InvalidCase[]) {
        const base = invalid_case.base === undefined ? undefined : (read_case(invalid_case.base) as ValidCase);
        const check = CHECKS[base?.type ?? invalid_case.type ?? ""];
        if (check === undefined) {
            continue;
        }
        it(`reject ${invalid_case.name}`, () => {
            const value: unknown = structuredClone(base === undefined ? invalid_case.value : base.value);
            for (const patch of invalid_case.patches ?? []) {
                if ("set" in patch) {
                    patched(value, patch.set, patch.to);
                } else {
                    patched(value, patch.remove, undefined);
                }
            }
            const buffers =
                invalid_case.byte_buffers?.map((bytes) => new Uint8Array(bytes)) ??
                (invalid_case.buffers ?? base?.buffers ?? []).map((values) => new Float32Array(values));
            const problems = validate_value(check, value, buffers, "value", 0);
            if (BEYOND_SCHEMA.has(invalid_case.name)) {
                assert.deepEqual(problems, []);
            } else {
                assert.equal(problems[0]?.path, js_path(invalid_case.error.path), JSON.stringify(problems));
            }
        });
    }
});
