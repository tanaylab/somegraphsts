import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { check_points_graph } from "../../scripts/test/golden/typescript/check_schema.js";
import { SCHEMA_VERSION } from "../../scripts/test/golden/typescript/types.ts";
import { type Buffers, type SchemaCheck, validate_message } from "../src/validation.ts";

type Json = Record<string, unknown>;

const DATA: Json = {
    kind: "PointsGraphData",
    xs: { $buffer: 0, dtype: "float32", length: 2 },
    sizes: null,
    counts: [1, 2],
    mask: null,
    names: ["a", "b"],
    labels: ["x", null],
    order: [1, 0],
    highlighted: null,
    matrix: [
        [1, 2],
        [3, 4],
    ],
    selection: null,
    tree: null,
};

const CONFIGURATION: Json = {
    kind: "PointsGraphConfiguration",
    mode: "fast",
    shape: { kind: "Square", side: 1, angle: 0 },
    palette: { kind: "NamedPalette", name: "Blues" },
    box: { x0: 0, x1: 1 },
    size: { width: 400, height: 300 },
    width: null,
    is_shown: true,
    title: "",
};

const BUFFERS: Buffers = [new Float32Array(2)];

// A graph of the fixture schema, with some fields of its data and configuration replaced (or removed, if undefined).
function graph_with(data: Json = {}, configuration: Json = {}, graph: Json = {}): Json {
    const without_undefined = (fields: Json) =>
        Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    return {
        kind: "PointsGraph",
        data: without_undefined({ ...DATA, ...data }),
        configuration: without_undefined({ ...CONFIGURATION, ...configuration }),
        ...graph,
    };
}

// The problems of a message of the fixture schema, as `path: message` lines.
function message_problems(message: unknown, buffers: Buffers = BUFFERS, index_base: 0 | 1 = 0): string[] {
    return validate_message(check_points_graph, SCHEMA_VERSION, message, buffers, "graph", index_base).map(
        ({ path, message: text }) => `${path}: ${text}`,
    );
}

// The problems of a graph of the fixture schema, in a message, as `path: message` lines.
function problems_of(value: unknown, buffers: Buffers = BUFFERS, index_base: 0 | 1 = 0): string[] {
    return message_problems({ version: SCHEMA_VERSION, value }, buffers, index_base);
}

describe("validate_message", () => {
    it("rejects a message which isn't an envelope", () => {
        assert.deepEqual(message_problems(graph_with()), ["graph: expected {version, value}"]);
    });

    it("rejects another schema version", () => {
        assert.deepEqual(message_problems({ version: "0.9", value: graph_with() }), [
            'graph: has the schema version "0.9", not "1.0"',
        ]);
    });

    it("accepts a valid graph", () => {
        assert.deepEqual(problems_of(graph_with()), []);
    });

    it("accepts inline arrays without buffers", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, 2], sizes: [3, 4] }), []), []);
    });

    it("accepts a buffer reference in a nullable array", () => {
        const sizes = { $buffer: 1, dtype: "float32", length: 2 };
        assert.deepEqual(problems_of(graph_with({ sizes }), [new Float32Array(2), new Float32Array(2)]), []);
    });

    it("accepts a tree", () => {
        const tree = {
            lefts: [0, 3],
            rights: [1, 2],
            heights: [1, 2],
            sizes: [2, 3],
            order: [2, 0, 1],
            linkage: "ward",
        };
        assert.deepEqual(problems_of(graph_with({ tree })), []);
    });

    it("rejects a tree with a merge of less than 2 leaves", () => {
        const tree = { lefts: [0], rights: [1], heights: [1], sizes: [1], order: [0, 1], linkage: "ward" };
        assert.deepEqual(problems_of(graph_with({ tree })), ["graph.data.tree.sizes[0]: must be >= 2"]);
    });

    it("rejects a value which isn't an object", () => {
        assert.deepEqual(problems_of(5), ["graph: must be object"]);
    });

    it("rejects another graph kind", () => {
        assert.deepEqual(problems_of(graph_with({}, {}, { kind: "BarsGraph" })), ['graph.kind: must be "PointsGraph"']);
    });

    it("rejects a missing field", () => {
        assert.deepEqual(problems_of(graph_with({ names: undefined })), ["graph.data.names: is missing"]);
    });

    it("rejects an unknown field", () => {
        assert.deepEqual(problems_of(graph_with({}, { sise: 3 })), ["graph.configuration.sise: is not a field"]);
    });

    it("rejects an unknown kind of a union", () => {
        assert.deepEqual(problems_of(graph_with({}, { shape: { kind: "Hexagon" } })), [
            'graph.configuration.shape.kind: is not a known kind: "Hexagon"',
        ]);
    });

    it("rejects a union value without a kind", () => {
        assert.deepEqual(problems_of(graph_with({}, { shape: { side: 1 } })), [
            'graph.configuration.shape.kind: tag "kind" must be string',
        ]);
    });

    it("rejects a bad field of a nested union member", () => {
        assert.deepEqual(problems_of(graph_with({}, { shape: { kind: "Square", side: "big", angle: 0 } })), [
            "graph.configuration.shape.side: must be number",
        ]);
    });

    it("rejects a value which isn't an enum value", () => {
        assert.deepEqual(problems_of(graph_with({}, { mode: "medium" })), [
            'graph.configuration.mode: must be one of: ["fast","slow"]',
        ]);
    });

    it("rejects a nullable value of the wrong type with a single error", () => {
        assert.deepEqual(problems_of(graph_with({}, { width: "wide" })), [
            "graph.configuration.width: must be integer or null",
        ]);
    });

    it("rejects a bad element of a nullable struct", () => {
        assert.deepEqual(problems_of(graph_with({ selection: { x0: 0, x1: "one" } })), [
            "graph.data.selection.x1: must be number",
        ]);
    });

    it("rejects a bad element of an array which may be a buffer, with 0-based indices", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, "two"] }), []), ["graph.data.xs[1]: must be number"]);
    });

    it("rejects a bad element of an array which may be a buffer, with 1-based indices", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, "two"] }), [], 1), ["graph.data.xs[2]: must be number"]);
    });

    it("gives consecutive indices together", () => {
        const matrix = [
            [1, 2],
            [3, "x"],
        ];
        assert.deepEqual(problems_of(graph_with({ matrix }), BUFFERS, 1), ["graph.data.matrix[2, 2]: must be number"]);
    });

    it("rejects a negative index", () => {
        assert.deepEqual(problems_of(graph_with({ order: [0, -1] })), ["graph.data.order[1]: must be >= 0"]);
    });

    it("accepts a buffer of any numeric dtype for numbers", () => {
        const xs = { $buffer: 0, dtype: "uint64", length: 2 };
        assert.deepEqual(problems_of(graph_with({ xs }), [new BigUint64Array(2)]), []);
    });

    it("rejects a buffer of a dtype which doesn't fit the field", () => {
        const dtypes = '["int8","int16","int32","int64","uint8","uint16","uint32","uint64"]';
        assert.deepEqual(problems_of(graph_with({ order: { $buffer: 1, dtype: "float64", length: 2 } }), []), [
            `graph.data.order.dtype: must be one of: ${dtypes}`,
        ]);
    });

    it("rejects an inline integer which doesn't fit in an int32", () => {
        assert.deepEqual(problems_of(graph_with({ counts: [2 ** 31] })), [
            "graph.data.counts[0]: must be <= 2147483647",
        ]);
    });

    it("rejects an inline number which doesn't fit in a float32", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1e39] }), []), [
            "graph.data.xs[0]: must be < 3.4028235677973366e+38",
        ]);
    });

    it("accepts a buffer of bools and a buffer of strings", () => {
        const mask = { $buffer: 1, dtype: "bool", length: 2 };
        const names = { $buffer: 2, dtype: "string", length: 2 };
        const strings = new TextEncoder().encode("a\0\u00e9\0");
        assert.deepEqual(problems_of(graph_with({ mask, names }), [...BUFFERS, new Uint8Array([0, 1]), strings]), []);
    });

    it("rejects a bool byte which isn't 0 or 1", () => {
        const mask = { $buffer: 1, dtype: "bool", length: 2 };
        assert.deepEqual(problems_of(graph_with({ mask }), [...BUFFERS, new Uint8Array([1, 2])], 1), [
            "graph.data.mask[2]: expected a bool byte (0 or 1): 2",
        ]);
    });

    it("rejects a string buffer without a final NUL", () => {
        const names = { $buffer: 1, dtype: "string", length: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, new Uint8Array([97])]), [
            "graph.data.names: the buffer 1 doesn't end with a NUL",
        ]);
    });

    it("rejects a string buffer with another number of strings", () => {
        const names = { $buffer: 1, dtype: "string", length: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, new Uint8Array([97, 0, 98, 0])]), [
            "graph.data.names: the buffer 1 has 2 strings, but the length is 1",
        ]);
    });

    it("rejects a string buffer which isn't UTF-8", () => {
        const names = { $buffer: 1, dtype: "string", length: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, new Uint8Array([255, 0])]), [
            "graph.data.names: the buffer 1 isn't UTF-8",
        ]);
    });

    it("rejects a reference to a missing buffer", () => {
        assert.deepEqual(problems_of(graph_with(), []), [
            "graph.data.xs: refers to the buffer 0, but there are only 0",
        ]);
    });

    it("rejects a buffer of the wrong size", () => {
        assert.deepEqual(problems_of(graph_with(), [new Float32Array(3)]), [
            "graph.data.xs: the buffer 0 has 12 bytes, but 2 float32 elements need 8",
        ]);
    });

    it("rejects a buffer which isn't referenced", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, 2] }), [new Float32Array(2)]), [
            "graph: the buffer 0 isn't referenced",
        ]);
    });

    it("fails loudly on a check which fails without saying why", () => {
        const check: SchemaCheck = () => false;
        const message = { version: "1.0", value: {} };
        assert.throws(() => validate_message(check, "1.0", message, [], "graph", 0), /failed without reporting why/);
    });

    it("fails loudly on an unexpected error of the check", () => {
        const check = Object.assign(() => false, {
            errors: [{ instancePath: "", keyword: "if", message: "must match", params: {} }],
        });
        const message = { version: "1.0", value: {} };
        assert.throws(
            () => validate_message(check, "1.0", message, [], "graph", 0),
            /an unexpected schema check error/,
        );
    });
});
