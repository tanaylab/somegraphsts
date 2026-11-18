import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkPointsGraph } from "../../scripts/test/golden/typescript/check_schema.js";
import { type Buffers, type SchemaCheck, validateValue } from "../src/validation.ts";

type Json = Record<string, unknown>;

const DATA: Json = {
    xs: { $buffer: 0, dtype: "float32", length: 2 },
    sizes: null,
    names: ["a", "b"],
    labels: ["x", null],
    order: [1, 0],
    matrix: [
        [1, 2],
        [3, 4],
    ],
    selection: null,
    tree: null,
};

const CONFIGURATION: Json = {
    mode: "fast",
    shape: { kind: "Square", side: 1 },
    box: { x0: 0, x1: 1 },
    width: null,
    is_shown: true,
    title: "",
};

const BUFFERS: Buffers = [new Float32Array(2)];

// A graph of the fixture schema, with some fields of its data and configuration replaced (or removed, if undefined).
function graphWith(data: Json = {}, configuration: Json = {}, graph: Json = {}): Json {
    const withoutUndefined = (fields: Json) =>
        Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    return {
        kind: "PointsGraph",
        data: withoutUndefined({ ...DATA, ...data }),
        configuration: withoutUndefined({ ...CONFIGURATION, ...configuration }),
        ...graph,
    };
}

// The problems of a graph of the fixture schema, as `path: message` lines.
function problemsOf(value: unknown, buffers: Buffers = BUFFERS, indexBase: 0 | 1 = 0): string[] {
    return validateValue(checkPointsGraph, value, buffers, "graph", indexBase).map(
        ({ path, message }) => `${path}: ${message}`,
    );
}

describe("validateValue", () => {
    it("accepts a valid graph", () => {
        assert.deepEqual(problemsOf(graphWith()), []);
    });

    it("accepts inline arrays without buffers", () => {
        assert.deepEqual(problemsOf(graphWith({ xs: [1, 2], sizes: [3, 4] }), []), []);
    });

    it("accepts a buffer reference in a nullable array", () => {
        const sizes = { $buffer: 1, dtype: "float32", length: 2 };
        assert.deepEqual(problemsOf(graphWith({ sizes }), [new Float32Array(2), new Float32Array(2)]), []);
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
        assert.deepEqual(problemsOf(graphWith({ tree })), []);
    });

    it("rejects a tree with a merge of less than 2 leaves", () => {
        const tree = { lefts: [0], rights: [1], heights: [1], sizes: [1], order: [0, 1], linkage: "ward" };
        assert.deepEqual(problemsOf(graphWith({ tree })), ["graph.data.tree.sizes[0]: must be >= 2"]);
    });

    it("rejects a value which isn't an object", () => {
        assert.deepEqual(problemsOf(5), ["graph: must be object"]);
    });

    it("rejects another graph kind", () => {
        assert.deepEqual(problemsOf(graphWith({}, {}, { kind: "BarsGraph" })), ['graph.kind: must be "PointsGraph"']);
    });

    it("rejects a missing field", () => {
        assert.deepEqual(problemsOf(graphWith({ names: undefined })), ["graph.data.names: is missing"]);
    });

    it("rejects an unknown field", () => {
        assert.deepEqual(problemsOf(graphWith({}, { sise: 3 })), ["graph.configuration.sise: is not a field"]);
    });

    it("rejects an unknown kind of a union", () => {
        assert.deepEqual(problemsOf(graphWith({}, { shape: { kind: "Hexagon" } })), [
            'graph.configuration.shape.kind: is not a known kind: "Hexagon"',
        ]);
    });

    it("rejects a union value without a kind", () => {
        assert.deepEqual(problemsOf(graphWith({}, { shape: { side: 1 } })), [
            'graph.configuration.shape.kind: tag "kind" must be string',
        ]);
    });

    it("rejects a bad field of a nested union member", () => {
        assert.deepEqual(problemsOf(graphWith({}, { shape: { kind: "Square", side: "big" } })), [
            "graph.configuration.shape.side: must be number",
        ]);
    });

    it("rejects a value which isn't an enum value", () => {
        assert.deepEqual(problemsOf(graphWith({}, { mode: "medium" })), [
            'graph.configuration.mode: must be one of: ["fast","slow"]',
        ]);
    });

    it("rejects a nullable value of the wrong type with a single error", () => {
        assert.deepEqual(problemsOf(graphWith({}, { width: "wide" })), [
            "graph.configuration.width: must be integer or null",
        ]);
    });

    it("rejects a bad element of a nullable struct", () => {
        assert.deepEqual(problemsOf(graphWith({ selection: { x0: 0, x1: "one" } })), [
            "graph.data.selection.x1: must be number",
        ]);
    });

    it("rejects a bad element of an array which may be a buffer, with 0-based indices", () => {
        assert.deepEqual(problemsOf(graphWith({ xs: [1, "two"] }), []), ["graph.data.xs[1]: must be number"]);
    });

    it("rejects a bad element of an array which may be a buffer, with 1-based indices", () => {
        assert.deepEqual(problemsOf(graphWith({ xs: [1, "two"] }), [], 1), ["graph.data.xs[2]: must be number"]);
    });

    it("gives consecutive indices together", () => {
        const matrix = [
            [1, 2],
            [3, "x"],
        ];
        assert.deepEqual(problemsOf(graphWith({ matrix }), BUFFERS, 1), ["graph.data.matrix[2, 2]: must be number"]);
    });

    it("rejects a negative index", () => {
        assert.deepEqual(problemsOf(graphWith({ order: [0, -1] })), ["graph.data.order[1]: must be >= 0"]);
    });

    it("rejects a buffer reference of another dtype", () => {
        assert.deepEqual(problemsOf(graphWith({ xs: { $buffer: 0, dtype: "float64", length: 2 } })), [
            'graph.data.xs.dtype: must be "float32"',
        ]);
    });

    it("rejects a reference to a missing buffer", () => {
        assert.deepEqual(problemsOf(graphWith(), []), ["graph.data.xs: refers to the buffer 0, but there are only 0"]);
    });

    it("rejects a buffer of the wrong size", () => {
        assert.deepEqual(problemsOf(graphWith(), [new Float32Array(3)]), [
            "graph.data.xs: the buffer 0 has 12 bytes, but 2 float32 elements need 8",
        ]);
    });

    it("rejects a buffer which isn't referenced", () => {
        assert.deepEqual(problemsOf(graphWith({ xs: [1, 2] }), [new Float32Array(2)]), [
            "graph: the buffer 0 isn't referenced",
        ]);
    });

    it("fails loudly on a check which fails without saying why", () => {
        const check: SchemaCheck = () => false;
        assert.throws(() => validateValue(check, {}, [], "graph", 0), /failed without reporting why/);
    });

    it("fails loudly on an unexpected error of the check", () => {
        const check = Object.assign(() => false, {
            errors: [{ instancePath: "", keyword: "if", message: "must match", params: {} }],
        });
        assert.throws(() => validateValue(check, {}, [], "graph", 0), /an unexpected schema check error/);
    });
});
