import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
    check_bars_graph,
    check_distribution_graph,
    check_distributions_graph,
    check_heatmap_graph,
    check_line_graph,
    check_lines_graph,
    check_points_graph as check_real_points_graph,
    check_series_bars_graph,
} from "../../ts/src/schema/check_schema.js";
import { SCHEMA_VERSION as REAL_SCHEMA_VERSION } from "../../ts/src/schema/types.ts";
import { type SchemaCheck, validate_message } from "../../ts/src/validation.ts";
import { check_points_graph } from "./golden/typescript/check_schema.js";
import { SCHEMA_VERSION } from "./golden/typescript/types.ts";

const ROUND_TRIP = join(import.meta.dirname, "round_trip");

// The canonical wire cases of the real schema.
const REAL_ROUND_TRIP = join(import.meta.dirname, "real_round_trip");

// The checks of the input types, by name. The other types are outputs, which JS doesn't validate.
const CHECKS: Readonly<Record<string, SchemaCheck>> = { PointsGraph: check_points_graph };

// The checks of the input types of the real schema, by name.
const REAL_CHECKS: Readonly<Record<string, SchemaCheck>> = {
    PointsGraph: check_real_points_graph,
    LineGraph: check_line_graph,
    LinesGraph: check_lines_graph,
    BarsGraph: check_bars_graph,
    SeriesBarsGraph: check_series_bars_graph,
    DistributionGraph: check_distribution_graph,
    DistributionsGraph: check_distributions_graph,
    HeatmapGraph: check_heatmap_graph,
};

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

// A canonical case (or the list of the invalid cases), from its file in a directory of cases.
function read_case(name: string, directory: string = ROUND_TRIP): unknown {
    return JSON.parse(readFileSync(join(directory, name), "utf8"));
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

// The tests which validate the valid canonical cases of a directory, by the checks of their types and the version of
// their schema. A case of a type without a check is an output, which isn't validated.
function validate_cases(directory: string, checks: Readonly<Record<string, SchemaCheck>>, version: string): void {
    const names = readdirSync(directory)
        .filter((name) => name.endsWith(".json") && name !== "invalid.json")
        .sort();
    it("exist", () => {
        assert.ok(names.length > 0);
    });
    for (const name of names) {
        const valid_case = read_case(name, directory) as ValidCase;
        const check = checks[valid_case.type];
        if (check !== undefined) {
            for (const wire of [valid_case, ...(valid_case.written === undefined ? [] : [valid_case.written])]) {
                it(`validate ${name}${wire === valid_case ? "" : " as written"}`, () => {
                    const message = message_of(wire.value, descriptions_of(wire.buffers), version);
                    const buffers = wire.buffers.map(encoded_buffer);
                    assert.deepEqual(validate_message(check, version, message, buffers, "value", 0), []);
                });
            }
        }
    }
}

describe("the canonical wire cases of the real schema", () => {
    validate_cases(REAL_ROUND_TRIP, REAL_CHECKS, REAL_SCHEMA_VERSION);
});

describe("the canonical wire cases", () => {
    validate_cases(ROUND_TRIP, CHECKS, SCHEMA_VERSION);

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
