import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { type SchemaCheck, validate_message } from "../../ts/src/validation.ts";
import { check_points_graph } from "./golden/typescript/check_schema.js";
import { SCHEMA_VERSION } from "./golden/typescript/types.ts";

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
    "a negative index in a buffer",
    "an index below its base in a buffer",
]);

// A buffer of a canonical case: its dtype, and its values, or (for bad bytes) its raw bytes. A vector's length is the
// given one, or that of its values. A matrix gives its rows, columns and layout, and its values in its layout's order.
interface CaseBuffer {
    readonly dtype: string;
    readonly length?: number;
    readonly rows?: number;
    readonly columns?: number;
    readonly layout?: string;
    readonly values?: readonly (number | boolean | string)[];
    readonly bytes?: readonly number[];
}

// A value on the wire and its buffers.
interface WireValue {
    readonly value: unknown;
    readonly buffers: readonly CaseBuffer[];
}

// A valid canonical case: the name of its type, its wire value, and its buffers. If writing what was read gives
// something else (e.g. an inline array is written as a buffer), that is `written`.
interface ValidCase extends WireValue {
    readonly type: string;
    readonly written?: WireValue;
}

// A path in a canonical case: keys, and 0-based indices.
type CasePath = readonly (string | number)[];

// A patch of an invalid case: setting the value at a path, or removing it.
type Patch = { readonly set: CasePath; readonly to: unknown } | { readonly remove: CasePath };

// An invalid canonical case: a valid case with patches, or a value of a type, and the error of reading it. Its
// `buffers` replace those of the valid case. Its message has the `version` (by default, the schema's), and the
// `descriptions` of the buffers (by default, those of its buffers), unless the whole `message` is given.
interface InvalidCase {
    readonly name: string;
    readonly base?: string;
    readonly type?: string;
    readonly value?: unknown;
    readonly patches?: readonly Patch[];
    readonly version?: string;
    readonly message?: unknown;
    readonly buffers?: readonly CaseBuffer[];
    readonly descriptions?: unknown;
    readonly error: { readonly path: CasePath; readonly message: string };
}

// A canonical case (or the list of the invalid cases), from its file.
function read_case(name: string): unknown {
    return JSON.parse(readFileSync(join(ROUND_TRIP, name), "utf8"));
}

// The bytes of a buffer of a case: its raw bytes, or its encoded values. A buffer of no values is empty, whatever its
// dtype.
function encoded_buffer(buffer: CaseBuffer): ArrayBufferView {
    const { dtype, values, bytes } = buffer;
    if (bytes !== undefined) {
        return new Uint8Array(bytes);
    }
    if (values === undefined) {
        throw new Error(`a buffer of a case has neither values nor bytes: ${JSON.stringify(buffer)}`);
    }
    if (values.length === 0) {
        return new Uint8Array(0);
    }
    const numbers = () => values.map(Number);
    switch (dtype) {
        case "float32":
            return new Float32Array(numbers());
        case "float64":
            return new Float64Array(numbers());
        case "int8":
            return new Int8Array(numbers());
        case "int16":
            return new Int16Array(numbers());
        case "int32":
            return new Int32Array(numbers());
        case "int64":
            return new BigInt64Array(numbers().map(BigInt));
        case "uint8":
        case "bool":
            return new Uint8Array(numbers());
        case "uint16":
            return new Uint16Array(numbers());
        case "uint32":
            return new Uint32Array(numbers());
        case "uint64":
            return new BigUint64Array(numbers().map(BigInt));
        case "string":
            return new TextEncoder().encode(values.map((text) => `${String(text)}\0`).join(""));
        default:
            throw new Error(`a buffer of a case has no known dtype: ${dtype}`);
    }
}

// The descriptions of the buffers of a case, as a message gives them.
function descriptions_of(buffers: readonly CaseBuffer[]): unknown[] {
    return buffers.map(({ dtype, length, rows, columns, layout, values }) =>
        layout === undefined ? { dtype, length: length ?? values?.length } : { dtype, rows, columns, layout },
    );
}

// A value in its envelope, with the descriptions of its buffers.
function message_of(value: unknown, descriptions: unknown, version: string = SCHEMA_VERSION): unknown {
    return { version, buffers: descriptions, value };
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
            for (const wire of [valid_case, ...(valid_case.written === undefined ? [] : [valid_case.written])]) {
                it(`validate ${name}${wire === valid_case ? "" : " as written"}`, () => {
                    const message = message_of(wire.value, descriptions_of(wire.buffers));
                    const buffers = wire.buffers.map(encoded_buffer);
                    assert.deepEqual(validate_message(check, SCHEMA_VERSION, message, buffers, "value", 0), []);
                });
            }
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
            const case_buffers = invalid_case.buffers ?? base?.buffers ?? [];
            const buffers = case_buffers.map(encoded_buffer);
            const message =
                "message" in invalid_case
                    ? invalid_case.message
                    : message_of(
                          value,
                          invalid_case.descriptions ?? descriptions_of(case_buffers),
                          invalid_case.version,
                      );
            const problems = validate_message(check, SCHEMA_VERSION, message, buffers, "value", 0);
            if (BEYOND_SCHEMA.has(invalid_case.name)) {
                assert.deepEqual(problems, []);
            } else {
                assert.equal(problems[0]?.path, js_path(invalid_case.error.path), JSON.stringify(problems));
            }
        });
    }
});
