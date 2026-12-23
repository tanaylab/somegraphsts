import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import * as real_schema from "../../ts/src/schema/types.ts";
import { refusal_kind, type RefusalKind } from "../../ts/test/fixture_files.ts";
import * as schema from "./golden/typescript/types.ts";

const ROUND_TRIP = join(import.meta.dirname, "round_trip");

// The canonical wire cases of the real schema.
const REAL_ROUND_TRIP = join(import.meta.dirname, "real_round_trip");

// The parity fixtures, whose graphs were captured from the tests of SomeGraphs.jl (see `make parity_fixture`). Each
// graph's input, and each heatmap's placement, is a canonical wire case of the real schema.
const PARITY = join(import.meta.dirname, "parity");

// The wire functions of a generated module, for a type given by its name in a case.
interface WireModule {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the generated module's name.
    readonly SCHEMA_VERSION: string;
    readonly from_wire: (type_name: string, json: string, buffers: readonly ArrayBufferView[]) => unknown;
    readonly to_wire: (value: unknown) => { readonly json: string; readonly buffers: Uint8Array[] };
}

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
// something else (e.g. an inline array is written as a buffer), that is `written`. If the value is the type's default,
// `is_default` says so.
interface ValidCase extends WireValue {
    readonly type: string;
    readonly written?: WireValue;
    readonly is_default?: boolean;
}

// A path in a canonical case: keys, and 0-based indices.
type CasePath = readonly (string | number)[];

// A patch of an invalid case: setting the value at a path, or removing it.
type Patch = { readonly set: CasePath; readonly to: unknown } | { readonly remove: CasePath };

// An invalid canonical case: a valid case with patches, or a value of a type, and the error of reading it: its kind,
// path and message. Its `buffers` replace those of the valid case. Its message has the `version` (by default, the
// schema's), and the `descriptions` of the buffers (by default, those of its buffers), unless the whole `message` is
// given.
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
    readonly error: { readonly kind: RefusalKind; readonly path: CasePath; readonly message: string };
}

// A description of a buffer in a message.
interface Description {
    readonly dtype: string;
    readonly length?: number;
    readonly rows?: number;
    readonly columns?: number;
    readonly layout?: string;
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
        case "uint8":
        case "bool":
            return new Uint8Array(numbers());
        case "uint16":
            return new Uint16Array(numbers());
        case "uint32":
            return new Uint32Array(numbers());
        case "string":
            return new TextEncoder().encode(values.map((text) => `${String(text)}\0`).join(""));
        default:
            throw new Error(`a buffer of a case has no known dtype: ${dtype}`);
    }
}

// The values of the bytes of a buffer of a dtype, as JSON values.
function decoded_buffer(buffer: ArrayBufferView, dtype: string): (number | boolean | string)[] {
    const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).slice();
    switch (dtype) {
        case "float32":
            return Array.from(new Float32Array(bytes.buffer));
        case "float64":
            return Array.from(new Float64Array(bytes.buffer));
        case "int8":
            return Array.from(new Int8Array(bytes.buffer));
        case "int16":
            return Array.from(new Int16Array(bytes.buffer));
        case "int32":
            return Array.from(new Int32Array(bytes.buffer));
        case "uint8":
            return Array.from(bytes);
        case "bool":
            return Array.from(bytes, (byte) => byte === 1);
        case "uint16":
            return Array.from(new Uint16Array(bytes.buffer));
        case "uint32":
            return Array.from(new Uint32Array(bytes.buffer));
        case "string":
            return new TextDecoder().decode(bytes).split("\0").slice(0, -1);
        default:
            throw new Error(`a written buffer has no known dtype: ${dtype}`);
    }
}

// The descriptions of the buffers of a case, as a message gives them.
function descriptions_of(buffers: readonly CaseBuffer[]): unknown[] {
    return buffers.map(({ dtype, length, rows, columns, layout, values }) =>
        layout === undefined ? { dtype, length: length ?? values?.length } : { dtype, rows, columns, layout },
    );
}

// A value in its envelope, with the descriptions of its buffers.
function message_of(value: unknown, descriptions: unknown, version: string): unknown {
    return { version, buffers: descriptions, value };
}

// A wire value with each buffer reference replaced by its dtype and its values (with 0-based indices, and a matrix as
// its list of rows), so values written with other buffers, bases or layouts compare equal.
function resolved(value: unknown, descriptions: readonly Description[], buffers: readonly ArrayBufferView[]): unknown {
    if (Array.isArray(value)) {
        return value.map((item: unknown) => resolved(item, descriptions, buffers));
    }
    if (typeof value !== "object" || value === null) {
        return value;
    }
    const fields = value as Readonly<Record<string, unknown>>;
    if (!("$buffer" in fields)) {
        return Object.fromEntries(
            Object.entries(fields).map(([key, item]) => [key, resolved(item, descriptions, buffers)]),
        );
    }
    const index = fields.$buffer as number;
    const description = descriptions[index] as Description;
    const values = decoded_buffer(buffers[index] as ArrayBufferView, description.dtype);
    const { rows, columns, layout } = description;
    if (rows === undefined || columns === undefined) {
        const base = typeof fields.base === "number" ? fields.base : 0;
        return { dtype: description.dtype, values: values.map((item) => (base === 0 ? item : Number(item) - base)) };
    }
    const at = (row: number, column: number) =>
        values[layout === "row_major" ? row * columns + column : column * rows + row];
    const matrix_rows = Array.from({ length: rows }, (_row, row) =>
        Array.from({ length: columns }, (_column, column) => at(row, column)),
    );
    return { dtype: description.dtype, rows: matrix_rows };
}

// A path of a canonical case as JS writes it, starting with `value`.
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

// The tests which read each valid canonical case of a directory with a generated module, write it back, and compare.
// A case of the default value is also written from the default constructor.
function round_trip_cases(directory: string, module: WireModule): void {
    const names = readdirSync(directory)
        .filter((name) => name.endsWith(".json") && name !== "invalid.json")
        .sort();
    it("exist", () => {
        assert.ok(names.length > 0);
    });
    for (const name of names) {
        it(`round trip ${name}`, () => {
            const valid_case = read_case(name, directory) as ValidCase;
            const written = valid_case.written ?? valid_case;
            const expected = resolved(
                written.value,
                descriptions_of(written.buffers) as Description[],
                written.buffers.map(encoded_buffer),
            );
            const message = message_of(valid_case.value, descriptions_of(valid_case.buffers), module.SCHEMA_VERSION);
            const buffers = valid_case.buffers.map(encoded_buffer);
            const values = [module.from_wire(valid_case.type, JSON.stringify(message), buffers)];
            if (valid_case.is_default === true) {
                const type = (module as unknown as Readonly<Record<string, new () => unknown>>)[valid_case.type];
                assert.ok(type !== undefined);
                values.push(new type());
            }
            for (const value of values) {
                const wire = module.to_wire(value);
                const parsed = JSON.parse(wire.json) as { version: string; buffers: Description[]; value: unknown };
                assert.equal(parsed.version, module.SCHEMA_VERSION);
                assert.deepEqual(resolved(parsed.value, parsed.buffers, wire.buffers), expected);
            }
        });
    }
}

describe("the canonical wire cases of the real schema", () => {
    round_trip_cases(REAL_ROUND_TRIP, real_schema as unknown as WireModule);
});

describe("the parity fixtures", () => {
    const module = real_schema as unknown as WireModule;
    const types = real_schema as unknown as Readonly<Record<string, abstract new () => unknown>>;
    const names = readdirSync(PARITY)
        .filter((name) => name.endsWith(".input.json") || name.endsWith(".placement.json"))
        .sort();
    it("exist", () => {
        assert.ok(names.some((name) => name.endsWith(".input.json")));
        assert.ok(names.some((name) => name.endsWith(".placement.json")));
    });
    for (const name of names) {
        it(`read ${name}`, () => {
            const fixture = read_case(name, PARITY) as ValidCase;
            const message = message_of(fixture.value, descriptions_of(fixture.buffers), module.SCHEMA_VERSION);
            const buffers = fixture.buffers.map(encoded_buffer);
            const type = types[fixture.type];
            assert.ok(type !== undefined, fixture.type);
            assert.ok(module.from_wire(fixture.type, JSON.stringify(message), buffers) instanceof type);
        });
    }
});

describe("the canonical wire cases", () => {
    const module = schema as unknown as WireModule;
    round_trip_cases(ROUND_TRIP, module);

    for (const invalid_case of read_case("invalid.json") as InvalidCase[]) {
        it(`reject ${invalid_case.name}`, () => {
            const base = invalid_case.base === undefined ? undefined : (read_case(invalid_case.base) as ValidCase);
            const type_name = base?.type ?? invalid_case.type;
            assert.ok(type_name !== undefined);
            const value: unknown = structuredClone(base === undefined ? invalid_case.value : base.value);
            for (const patch of invalid_case.patches ?? []) {
                if ("set" in patch) {
                    patched(value, patch.set, patch.to);
                } else {
                    patched(value, patch.remove, undefined);
                }
            }
            const case_buffers = invalid_case.buffers ?? base?.buffers ?? [];
            const message =
                "message" in invalid_case
                    ? invalid_case.message
                    : message_of(
                          value,
                          invalid_case.descriptions ?? descriptions_of(case_buffers),
                          invalid_case.version ?? schema.SCHEMA_VERSION,
                      );
            const path = js_path(invalid_case.error.path);
            assert.throws(
                () => module.from_wire(type_name, JSON.stringify(message), case_buffers.map(encoded_buffer)),
                (error: unknown) =>
                    refusal_kind(error) === invalid_case.error.kind &&
                    error instanceof Error &&
                    error.message.startsWith(`${path}: `),
                `expected an error at ${path}`,
            );
        });
    }
});
