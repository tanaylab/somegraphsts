import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    Box,
    from_wire,
    HoverTexts,
    PointsGraphData,
    SCHEMA_VERSION,
    to_wire,
    Tree,
} from "../../scripts/test/golden/typescript/types.ts";
import { Matrix } from "../src/schema_support.ts";
import { unknown_kind, WireReader, WireWriter } from "../src/wire.ts";
import { work_beats } from "./work_beats.ts";

// A tree of 3 leaves: leaves 0 and 1 merge first, then leaf 2 and their merge.
function three_leaves(): Tree {
    return new Tree({
        lefts: [0, 2],
        rights: [1, 3],
        heights: new Float64Array([0.1, 2]),
        sizes: [2, 3],
        order: [2, 0, 1],
        linkage: "ward",
    });
}

// A points data whose fields use every kind of buffer: numbers of several dtypes, integers, booleans, strings,
// numbers or strings, and matrices in both layouts.
function full_data(): PointsGraphData {
    return new PointsGraphData({
        xs: new Uint16Array([0, 7]),
        sizes: new Float64Array([0.5, 1.5]),
        counts: new Float64Array([1, 2]),
        mask: [true, false],
        names: ["a", "b\u00e9"],
        labels: ["x", null],
        order: [1, 0],
        highlighted: 1,
        matrix: new Matrix({ values: new Float64Array([1, 2, 3, 4]), rows: 2, columns: 2, layout: "column_major" }),
        marks: [["a", "b"]],
        hovers: ["p", "q"],
        cell_hovers: new Matrix({ values: new Int8Array([1, -2]), rows: 1, columns: 2 }),
        hover_lines: [new HoverTexts({ texts: ["t", "u"] })],
        tree: three_leaves(),
    });
}

// Fail unless a function throws an error of a class, whose message is at a path.
function assert_fails_at(run: () => unknown, error_class: ErrorConstructor, path: string): void {
    assert.throws(run, (error: unknown) => {
        assert.ok(error instanceof error_class, String(error));
        assert.ok(error.message.startsWith(`${path}: `), error.message);
        return true;
    });
}

// The message of a wire form, parsed.
function parsed(json: string): { version: string; buffers: unknown[]; value: Record<string, unknown> } {
    return JSON.parse(json) as { version: string; buffers: unknown[]; value: Record<string, unknown> };
}

// A message of a points data, whose fields are those of the default data with some replaced.
function message_text(fields: Readonly<Record<string, unknown>>, descriptions: readonly unknown[]): string {
    const { value } = parsed(to_wire(new PointsGraphData()).json);
    return JSON.stringify({ version: SCHEMA_VERSION, buffers: descriptions, value: { ...value, ...fields } });
}

// The descriptions and the buffers of the default points data: its xs, counts, order and matrix.
const DEFAULT_DESCRIPTIONS = [
    { dtype: "float32", length: 2 },
    { dtype: "int32", length: 2 },
    { dtype: "int32", length: 2 },
    { dtype: "float32", rows: 1, columns: 2, layout: "row_major" },
];
function default_buffers(): Uint8Array[] {
    return to_wire(new PointsGraphData()).buffers;
}

describe("to_wire and from_wire", () => {
    it("round trip every kind of buffer", () => {
        const data = full_data();
        const wire = to_wire(data);
        const message = parsed(wire.json);
        assert.equal(message.version, SCHEMA_VERSION);
        assert.deepEqual(message.buffers.slice(0, 3), [
            { dtype: "uint16", length: 2 },
            { dtype: "float64", length: 2 },
            { dtype: "int32", length: 2 },
        ]);
        const read = from_wire("PointsGraphData", wire.json, wire.buffers);
        assert.deepEqual(read.xs, new Uint16Array([0, 7]));
        assert.deepEqual(read.counts, new Int32Array([1, 2]));
        assert.deepEqual(read.mask, [true, false]);
        assert.deepEqual(read.names, ["a", "b\u00e9"]);
        assert.deepEqual(read.labels, ["x", null]);
        assert.equal(read.matrix.layout, "column_major");
        assert.deepEqual(read.matrix.values, new Float64Array([1, 2, 3, 4]));
        assert.deepEqual(read.marks?.values, ["a", "b"]);
        assert.deepEqual(read.tree?.heights, new Float64Array([0.1, 2]));
        const rewritten = to_wire(read);
        assert.equal(rewritten.json, wire.json);
        assert.deepEqual(rewritten.buffers, wire.buffers);
    });

    it("write a typed array as a view of its memory", () => {
        const xs = new Float32Array([1, 2]);
        const { buffers } = to_wire(new PointsGraphData({ xs }));
        assert.equal(buffers[0]?.buffer, xs.buffer);
    });

    it("share a buffer between the references to the same values", () => {
        const xs = new Float32Array([1, 2]);
        const matrix = new Matrix({ values: xs, rows: 1, columns: 2 });
        const wire = to_wire(new PointsGraphData({ xs, sizes: xs, matrix }));
        const { buffers, value } = parsed(wire.json);
        assert.deepEqual(value.xs, { $buffer: 0 });
        assert.deepEqual(value.sizes, { $buffer: 0 });
        assert.deepEqual(value.matrix, { $buffer: 3 });
        assert.equal(buffers.length, 4);
        assert.equal(wire.buffers[3]?.buffer, xs.buffer);
        const read = from_wire("PointsGraphData", wire.json, wire.buffers);
        assert.equal(read.xs, read.sizes);
        assert.notEqual(read.xs, read.matrix.values);
    });

    it("read an aligned buffer as a view, and copy a misaligned one", () => {
        const buffers = default_buffers();
        const aligned = from_wire("PointsGraphData", message_text({}, DEFAULT_DESCRIPTIONS), buffers);
        assert.equal(aligned.xs.buffer, buffers[0]?.buffer);
        const bytes = new Uint8Array(9);
        bytes.set(new Uint8Array(new Float32Array([3, 4]).buffer), 1);
        const misaligned = from_wire("PointsGraphData", message_text({}, DEFAULT_DESCRIPTIONS), [
            bytes.subarray(1),
            ...buffers.slice(1),
        ]);
        assert.notEqual(misaligned.xs.buffer, bytes.buffer);
        assert.deepEqual(misaligned.xs, new Float32Array([3, 4]));
    });

    it("read inline arrays as the default typed arrays", () => {
        const fields = { xs: [1, 2.5], counts: [3, 4], order: { $buffer: 0 }, matrix: [[1, 2]] };
        const [, , order] = default_buffers();
        assert.ok(order !== undefined);
        const read = from_wire("PointsGraphData", message_text(fields, [{ dtype: "int32", length: 2 }]), [order]);
        assert.deepEqual(read.xs, new Float32Array([1, 2.5]));
        assert.deepEqual(read.counts, new Int32Array([3, 4]));
        assert.equal(read.matrix.layout, "row_major");
        assert.deepEqual(read.matrix.values, new Float32Array([1, 2]));
    });

    it("read a message with no buffers when none are given", () => {
        const read = from_wire("Box", to_wire(new Box({ x0: 1 })).json);
        assert.equal(read.x0, 1);
    });

    it("read 1-based indices once", () => {
        const descriptions = [{ dtype: "uint8", length: 2 }];
        const reader = new WireReader(descriptions, [new Uint8Array([2, 1])]);
        const reference = { $buffer: 0, base: 1 };
        const indices = reader.indices(reference, "value.order");
        assert.deepEqual(indices, new Uint8Array([1, 0]));
        assert.equal(reader.indices(reference, "value.order"), indices);
        assert.deepEqual(reader.indices({ $buffer: 0 }, "value.order"), new Uint8Array([2, 1]));
        assert.deepEqual(reader.indices([0], "value.order"), [0]);
        const below = new WireReader(descriptions, [new Uint8Array([1, 0])]);
        assert_fails_at(() => below.indices(reference, "value.order"), RangeError, "value.order[1]");
    });

    it("beat while they read large buffers of strings and bools", async () => {
        const n_values = 20_000;
        const descriptions = [
            { dtype: "string", length: n_values },
            { dtype: "bool", length: n_values },
        ];
        const reader = new WireReader(descriptions, [
            new TextEncoder().encode("ab\0".repeat(n_values)),
            new Uint8Array(n_values).fill(1),
        ]);
        let texts: unknown = null;
        assert.ok((await work_beats(() => (texts = reader.vector({ $buffer: 0 })))) >= 1);
        assert.deepEqual(texts, new Array<string>(n_values).fill("ab"));
        let flags: unknown = null;
        assert.ok((await work_beats(() => (flags = reader.vector({ $buffer: 1 })))) >= 1);
        assert.deepEqual(flags, new Array<boolean>(n_values).fill(true));
    });

    it("write a matrix of integers as int32", () => {
        const writer = new WireWriter();
        const values = new Float64Array([1, 2]);
        writer.integer_matrix(new Matrix({ values, rows: 1, columns: 2 }), "value.m");
        writer.integer_matrix(new Matrix({ values: new Int16Array([3]), rows: 1, columns: 1 }), "value.n");
        const wire = writer.message(SCHEMA_VERSION, null);
        assert.deepEqual(parsed(wire.json).buffers, [
            { dtype: "int32", rows: 1, columns: 2, layout: "row_major" },
            { dtype: "int16", rows: 1, columns: 1, layout: "row_major" },
        ]);
        assert.deepEqual(new Int32Array(wire.buffers[0]?.slice().buffer ?? new ArrayBuffer(0)), new Int32Array([1, 2]));
    });

    it("name the value in error paths", () => {
        assert_fails_at(() => to_wire(new Box({ x0: Number.NaN }), { name: "box" }), RangeError, "box.x0");
    });
});

describe("to_wire fails", () => {
    const cases: { name: string; value: () => unknown; error_class: ErrorConstructor; path: string }[] = [
        {
            name: "on a non-finite number",
            value: () => new Box({ x0: -Infinity }),
            error_class: RangeError,
            path: "value.x0",
        },
        {
            name: "on a non-finite number in a buffer",
            value: () => new PointsGraphData({ xs: [0, Number.NaN] }),
            error_class: RangeError,
            path: "value.xs[1]",
        },
        {
            name: "on a non-finite number in a column-major matrix",
            value: () =>
                new PointsGraphData({
                    matrix: new Matrix({
                        values: new Float32Array([1, Infinity]),
                        rows: 2,
                        columns: 1,
                        layout: "column_major",
                    }),
                }),
            error_class: RangeError,
            path: "value.matrix[1, 0]",
        },
        {
            name: "on a non-finite number in an inline array",
            value: () => {
                const tree = three_leaves();
                tree.heights = new Float64Array([Number.NaN, 1]);
                return new PointsGraphData({ tree });
            },
            error_class: RangeError,
            path: "value.tree.heights[0]",
        },
        {
            name: "on an empty vector",
            value: () => new PointsGraphData({ xs: [] }),
            error_class: RangeError,
            path: "value.xs",
        },
        {
            name: "on an empty inline array",
            value: () => new PointsGraphData({ labels: [] }),
            error_class: RangeError,
            path: "value.labels",
        },
        {
            name: "on a NUL in a string of a buffer",
            value: () => new PointsGraphData({ names: ["a", "b\0"] }),
            error_class: RangeError,
            path: "value.names[1]",
        },
        {
            name: "on a lone surrogate in a string of a buffer",
            value: () => new PointsGraphData({ marks: [["a"], ["\ud800"]] }),
            error_class: RangeError,
            path: "value.marks[1, 0]",
        },
        {
            name: "on an invalid tree",
            value: () => {
                const tree = three_leaves();
                tree.lefts[1] = 0;
                return new PointsGraphData({ tree });
            },
            error_class: RangeError,
            path: "value.tree",
        },
        {
            name: "on a wrong value in a plain field",
            value: () => {
                const data = new PointsGraphData({ labels: ["a"] });
                (data.labels as unknown[])[0] = 3;
                return data;
            },
            error_class: TypeError,
            path: "value.labels[0]",
        },
        {
            name: "on a wrong value in an array of unions",
            value: () => {
                const data = new PointsGraphData();
                (data.hover_lines as unknown[]).push(5);
                return data;
            },
            error_class: TypeError,
            path: "value.hover_lines[0]",
        },
        {
            name: "on a wrong value in an array of structs",
            value: () => {
                const data = new PointsGraphData();
                (data.lines as unknown[]).push(new Box());
                return data;
            },
            error_class: TypeError,
            path: "value.lines[0]",
        },
        { name: "on a value which isn't of a struct", value: () => 5, error_class: TypeError, path: "value" },
    ];
    for (const { name, value, error_class, path } of cases) {
        it(name, () => {
            assert_fails_at(() => to_wire(value() as Box), error_class, path);
        });
    }
});

describe("from_wire fails", () => {
    it("on an unknown type", () => {
        for (const type_name of ["Nothing", "toString"]) {
            assert_fails_at(
                () => from_wire(type_name as "Box", message_text({}, DEFAULT_DESCRIPTIONS), default_buffers()),
                TypeError,
                "from_wire",
            );
        }
    });

    it("on a message which isn't JSON", () => {
        assert.throws(() => from_wire("Box", "{", []), SyntaxError);
    });

    it("naming the value in error paths", () => {
        assert_fails_at(() => from_wire("Box", "5", [], { name: "box" }), Error, "box");
    });

    it("on a message which doesn't fit its type", () => {
        assert_fails_at(
            () => from_wire("PointsGraphData", message_text({ xs: [1, "a"] }, DEFAULT_DESCRIPTIONS), default_buffers()),
            Error,
            "value.xs[1]",
        );
    });

    it("on a negative index in a buffer", () => {
        const buffers = default_buffers();
        buffers[2] = new Uint8Array(new Int32Array([0, -1]).buffer);
        assert_fails_at(
            () => from_wire("PointsGraphData", message_text({}, DEFAULT_DESCRIPTIONS), buffers),
            RangeError,
            "value.order[1]",
        );
    });

    it("on an unknown kind, which the schema check rejects first", () => {
        assert.throws(() => unknown_kind("value", "Nothing", "Shape"), /^Error: internal error: value\.kind/);
    });
});
