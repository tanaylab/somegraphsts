import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { check_points_graph } from "../../scripts/test/golden/typescript/check_schema.js";
import { SCHEMA_VERSION } from "../../scripts/test/golden/typescript/types.ts";
import { type Buffers, type SchemaCheck, validate_message } from "../src/validation.ts";
import { work_beats } from "./work_beats.ts";

type Json = Record<string, unknown>;

// A binary buffer sent with a message, and its description in the message: a vector's length, or a matrix's rows,
// columns and layout.
interface DescribedBuffer {
    readonly dtype: string;
    readonly length?: number;
    readonly rows?: number;
    readonly columns?: number;
    readonly layout?: string;
    readonly bytes: ArrayBufferView;
}

const DATA: Json = {
    kind: "PointsGraphData",
    xs: { $buffer: 0 },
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
    marks: null,
    hovers: null,
    cell_hovers: null,
    hover_lines: [],
    matrix_hover_lines: [],
    selection: null,
    tree: null,
    polygon: null,
    edges: null,
    edge_styles: null,
    outline_styles: ["DashLine", null],
    styles: ["SolidLine"],
    lines: [],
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
    hover_format: { kind: "NumberFormat", digits: null },
    borders: { sizes: { smallest: 2, span: 8, title: null }, outline_width: 1 },
};

const BUFFERS: readonly DescribedBuffer[] = [{ dtype: "float32", length: 2, bytes: new Float32Array(2) }];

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
function message_problems(message: unknown, buffers: Buffers = [], index_base: 0 | 1 = 0): string[] {
    return validate_message(check_points_graph, SCHEMA_VERSION, message, buffers, "graph", index_base).map(
        ({ path, message: text }) => `${path}: ${text}`,
    );
}

// The problems of a graph of the fixture schema, in a message with its described buffers, as `path: message` lines.
function problems_of(value: unknown, buffers: readonly DescribedBuffer[] = BUFFERS, index_base: 0 | 1 = 0): string[] {
    const descriptions = buffers.map(({ dtype, length, rows, columns, layout }) =>
        layout === undefined ? { dtype, length } : { dtype, rows, columns, layout },
    );
    const message = { version: SCHEMA_VERSION, buffers: descriptions, value };
    return message_problems(
        message,
        buffers.map(({ bytes }) => bytes),
        index_base,
    );
}

// A buffer of bytes, and its description.
function bytes_buffer(dtype: string, length: number, bytes: readonly number[]): DescribedBuffer {
    return { dtype, length, bytes: new Uint8Array(bytes) };
}

// A matrix buffer, and its description.
function matrix_buffer(
    dtype: string,
    rows: number,
    columns: number,
    layout: string,
    bytes: ArrayBufferView,
): DescribedBuffer {
    return { dtype, rows, columns, layout, bytes };
}

describe("validate_message", () => {
    it("rejects a message which isn't an envelope", () => {
        assert.deepEqual(message_problems(graph_with()), ["graph: expected {version, buffers, value}"]);
    });

    it("rejects another schema version", () => {
        assert.deepEqual(message_problems({ version: "0.9", buffers: [], value: graph_with() }), [
            'graph: has the schema version "0.9", not "1.0"',
        ]);
    });

    it("rejects buffer descriptions which aren't a list", () => {
        assert.deepEqual(message_problems({ version: SCHEMA_VERSION, buffers: {}, value: graph_with() }), [
            "graph: expected {version, buffers, value}",
        ]);
    });

    it("rejects another number of buffer descriptions than of buffers", () => {
        const message = { version: SCHEMA_VERSION, buffers: [], value: graph_with() };
        assert.deepEqual(message_problems(message, [new Float32Array(2)]), [
            "graph: there are 0 buffer descriptions, but 1 buffers",
        ]);
    });

    it("rejects a buffer description which isn't {dtype, length} or {dtype, rows, columns, layout}", () => {
        for (const description of [
            5,
            [],
            { dtype: "float32" },
            { dtype: 5, length: 2 },
            { dtype: "int8", length: 1.5 },
            { dtype: "int8", length: 0 },
            { dtype: "float32", rows: 1, columns: 2 },
            { dtype: 5, rows: 1, columns: 2, layout: "row_major" },
            { dtype: "float32", rows: 0, columns: 2, layout: "row_major" },
            { dtype: "float32", rows: 1, columns: 0, layout: "column_major" },
            { dtype: "float32", rows: 1, columns: 2, layout: "diagonal" },
        ]) {
            const message = { version: SCHEMA_VERSION, buffers: [description], value: graph_with() };
            assert.deepEqual(message_problems(message, [new Float32Array(2)]), [
                "graph: the buffer 0 isn't described as {dtype, length} or {dtype, rows, columns, layout}",
            ]);
        }
    });

    it("rejects a buffer of an unknown dtype", () => {
        assert.deepEqual(problems_of(graph_with(), [bytes_buffer("float16", 2, [0, 0, 0, 0])]), [
            'graph: the buffer 0 has an unknown dtype: "float16"',
        ]);
    });

    it("rejects a buffer of 64-bit integers", () => {
        for (const dtype of ["int64", "uint64"]) {
            assert.deepEqual(problems_of(graph_with(), [bytes_buffer(dtype, 1, [1, 0, 0, 0, 0, 0, 0, 0])]), [
                `graph: the buffer 0 has an unknown dtype: "${dtype}"`,
            ]);
        }
    });

    it("accepts a valid graph", () => {
        assert.deepEqual(problems_of(graph_with()), []);
    });

    it("accepts inline arrays without buffers", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, 2], sizes: [3, 4] }), []), []);
    });

    it("accepts a buffer reference in a nullable array", () => {
        const sizes = { $buffer: 1 };
        assert.deepEqual(problems_of(graph_with({ sizes }), [...BUFFERS, ...BUFFERS]), []);
    });

    it("accepts references which share a buffer", () => {
        assert.deepEqual(problems_of(graph_with({ sizes: { $buffer: 0 } })), []);
    });

    it("accepts a reference of indices with a base", () => {
        const order = { $buffer: 1, base: 1 };
        const indices = { dtype: "int32", length: 2, bytes: new Int32Array([2, 1]) };
        assert.deepEqual(problems_of(graph_with({ order }), [...BUFFERS, indices]), []);
    });

    it("rejects a base of a reference of non-indices", () => {
        const counts = { $buffer: 1, base: 1 };
        const integers = { dtype: "int32", length: 2, bytes: new Int32Array(2) };
        assert.deepEqual(problems_of(graph_with({ counts }), [...BUFFERS, integers]), [
            "graph.data.counts.base: is not a field",
        ]);
    });

    it("rejects a base which isn't 0 or 1", () => {
        const order = { $buffer: 1, base: 2 };
        const indices = { dtype: "int32", length: 2, bytes: new Int32Array(2) };
        assert.deepEqual(problems_of(graph_with({ order }), [...BUFFERS, indices]), [
            "graph.data.order.base: is not a base (0 or 1): 2",
        ]);
    });

    it("rejects a reference without its buffer, with a single error", () => {
        assert.deepEqual(problems_of(graph_with({ order: { base: 1 } })), ["graph.data.order.$buffer: is missing"]);
    });

    it("rejects a reference which gives its dtype or length", () => {
        assert.deepEqual(problems_of(graph_with({ xs: { $buffer: 0, dtype: "float32", length: 2 } })), [
            "graph.data.xs.dtype: is not a field",
            "graph.data.xs.length: is not a field",
        ]);
    });

    it("rejects a reference to a buffer which isn't an index", () => {
        assert.deepEqual(problems_of(graph_with({ xs: { $buffer: -1 } }), []), [
            "graph.data.xs.$buffer: is not a buffer index: -1",
        ]);
        assert.deepEqual(problems_of(graph_with({ xs: { $buffer: "0" } }), []), [
            'graph.data.xs.$buffer: is not a buffer index: "0"',
        ]);
    });

    it("rejects a tree with a merge of less than 2 leaves", () => {
        const tree = { lefts: [0], rights: [1], heights: [1], sizes: [1], order: [0, 1], linkage: "ward" };
        assert.deepEqual(problems_of(graph_with({ tree })), ["graph.data.tree.sizes[0]: must be >= 2"]);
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

    it("rejects a value which isn't an object", () => {
        assert.deepEqual(problems_of(5, []), ["graph: must be object"]);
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

    it("accepts a member of a union which holds a member of another union", () => {
        const hover_format = { kind: "LogFormat", format: { kind: "PercentFormat", digits: 1 }, log_base: 2 };
        assert.deepEqual(problems_of(graph_with({}, { hover_format })), []);
    });

    it("rejects a member of a union where a member of another union is expected", () => {
        const log_format = { kind: "LogFormat", format: { kind: "NumberFormat", digits: null }, log_base: 10 };
        const hover_format = { kind: "LogFormat", format: log_format, log_base: 10 };
        assert.deepEqual(problems_of(graph_with({}, { hover_format })), [
            'graph.configuration.hover_format.format.kind: is not a known kind: "LogFormat"',
        ]);
    });

    it("checks each element of a list of unions", () => {
        const hover_lines = [
            { kind: "HoverValues", values: { $buffer: 0 }, title: "" },
            { kind: "HoverTexts", texts: { $buffer: 0 } },
        ];
        assert.deepEqual(problems_of(graph_with({ hover_lines })), [
            'graph.data.hover_lines[1].texts: is not a dtype of strings: "float32"',
        ]);
    });

    it("checks each element of a list of structs", () => {
        const lines = [
            { ys: [1], name: null, distribution: "CurveDistribution", distributions: [], style: null },
            {
                ys: { $buffer: 0 },
                name: 5,
                distribution: "BoxDistribution",
                distributions: ["ViolinDistribution"],
                style: "DashLine",
            },
        ];
        assert.deepEqual(problems_of(graph_with({ lines })), ["graph.data.lines[1].name: must be string or null"]);
    });

    it("checks each element of a nullable list of structs", () => {
        const edges = [
            { source: 0, target: 1 },
            { source: -1, target: 0 },
        ];
        assert.deepEqual(problems_of(graph_with({ edges })), ["graph.data.edges[1].source: must be >= 0"]);
        assert.deepEqual(problems_of(graph_with({ polygon: [{ x: 1 }] })), ["graph.data.polygon[0].y: is missing"]);
    });

    it("checks each element of a list of enums", () => {
        assert.deepEqual(problems_of(graph_with({ styles: ["SolidLine", "Wavy"] })), [
            'graph.data.styles[1]: must be one of: ["SolidLine","DashLine"]',
        ]);
        assert.deepEqual(problems_of(graph_with({ edge_styles: ["Wavy"] })), [
            'graph.data.edge_styles[0]: must be one of: ["SolidLine","DashLine"]',
        ]);
        assert.deepEqual(problems_of(graph_with({ outline_styles: [null, "Wavy"] })), [
            'graph.data.outline_styles[1]: must be one of: ["SolidLine","DashLine"]',
        ]);
    });

    it("checks a nested partial default's fields", () => {
        const borders = { sizes: { smallest: 2, title: null }, outline_width: 1 };
        assert.deepEqual(problems_of(graph_with({}, { borders })), [
            "graph.configuration.borders.sizes.span: is missing",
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

    it("rejects empty arrays and rows", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [] }), []), ["graph.data.xs: is empty"]);
        assert.deepEqual(problems_of(graph_with({ labels: [] })), ["graph.data.labels: is empty"]);
        assert.deepEqual(problems_of(graph_with({ matrix: [] })), ["graph.data.matrix: is empty"]);
        assert.deepEqual(problems_of(graph_with({ matrix: [[1], []] })), ["graph.data.matrix[1]: is empty"]);
    });

    it("rejects the rows of an inline matrix whose length differs from the first row's", () => {
        assert.deepEqual(problems_of(graph_with({ matrix: [[1, 2], [3], [4, 5, 6]] })), [
            "graph.data.matrix[1]: has 1 elements, but the first row has 2",
            "graph.data.matrix[2]: has 3 elements, but the first row has 2",
        ]);
    });

    it("rejects an inline matrix element which doesn't fit in a float32", () => {
        assert.deepEqual(problems_of(graph_with({ matrix: [[1, 1e39]] })), [
            "graph.data.matrix[0, 1]: does not fit in a float32",
        ]);
    });

    it("accepts matrix buffers of either layout", () => {
        const matrix = { $buffer: 1 };
        const marks = { $buffer: 2 };
        const strings = new TextEncoder().encode("a\0b\0c\0d\0e\0f\0");
        for (const layout of ["row_major", "column_major"]) {
            const numbers = matrix_buffer("float64", 2, 3, layout, new Float64Array(6));
            const texts = matrix_buffer("string", 3, 2, layout, strings);
            assert.deepEqual(problems_of(graph_with({ matrix, marks }), [...BUFFERS, numbers, texts]), []);
        }
    });

    it("rejects a reference whose rank isn't its field's, with a single error", () => {
        const numbers = matrix_buffer("float32", 1, 2, "row_major", new Float32Array(2));
        assert.deepEqual(problems_of(graph_with({ xs: { $buffer: 0 } }), [numbers]), [
            "graph.data.xs: refers to the buffer 0, which is a matrix",
        ]);
        assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 0 } })), [
            "graph.data.matrix: refers to the buffer 0, which is a vector",
        ]);
    });

    it("rejects a base or a description field of a matrix reference", () => {
        const numbers = matrix_buffer("float32", 1, 2, "row_major", new Float32Array(2));
        assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 1, base: 1 } }), [...BUFFERS, numbers]), [
            "graph.data.matrix.base: is not a field",
        ]);
        assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 1, rows: 1 } }), [...BUFFERS, numbers]), [
            "graph.data.matrix.rows: is not a field",
        ]);
    });

    it("rejects a matrix buffer of a dtype which doesn't fit the field", () => {
        const strings = matrix_buffer("string", 1, 2, "row_major", new TextEncoder().encode("a\0b\0"));
        assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 1 } }), [...BUFFERS, strings]), [
            'graph.data.matrix: is not a dtype of numbers: "string"',
        ]);
    });

    it("rejects a matrix buffer of the wrong size", () => {
        const numbers = matrix_buffer("float32", 2, 2, "row_major", new Float32Array(1));
        assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 1 } }), [...BUFFERS, numbers]), [
            "graph.data.matrix: the buffer 1 has 4 bytes, but 4 float32 elements need 16",
        ]);
    });

    it("rejects a string matrix buffer with another number of strings than its size", () => {
        const strings = matrix_buffer("string", 1, 2, "column_major", new TextEncoder().encode("a\0"));
        assert.deepEqual(problems_of(graph_with({ marks: { $buffer: 1 } }), [...BUFFERS, strings]), [
            "graph.data.marks: the buffer 1 has 1 strings, but the length is 2",
        ]);
    });

    it("gives the row and column of a bad bool byte in a matrix buffer, by its layout", () => {
        // The fixture has no matrix of booleans, so the schema check passes everything.
        const check: SchemaCheck = () => true;
        const bytes = new Uint8Array([0, 1, 0, 1, 2, 0]);
        const cases: [string, string][] = [
            ["row_major", "graph.mask[1, 1]"],
            ["column_major", "graph.mask[0, 2]"],
        ];
        for (const [layout, path] of cases) {
            const message = {
                version: SCHEMA_VERSION,
                buffers: [{ dtype: "bool", rows: 2, columns: 3, layout }],
                value: { mask: { $buffer: 0 } },
            };
            assert.deepEqual(validate_message(check, SCHEMA_VERSION, message, [bytes], "graph", 0), [
                { path, message: "expected a bool byte (0 or 1): 2" },
            ]);
        }
    });

    it("rejects a negative index", () => {
        assert.deepEqual(problems_of(graph_with({ order: [0, -1] })), ["graph.data.order[1]: must be >= 0"]);
    });

    it("accepts a buffer of any numeric dtype for numbers", () => {
        assert.deepEqual(problems_of(graph_with(), [{ dtype: "uint32", length: 2, bytes: new Uint32Array(2) }]), []);
    });

    it("rejects a buffer of a dtype which doesn't fit the field", () => {
        const floats = { dtype: "float64", length: 2, bytes: new Float64Array(2) };
        const strings = bytes_buffer("string", 2, [97, 0, 98, 0]);
        const bytes = bytes_buffer("int8", 2, [0, 1]);
        const reference = { $buffer: 1 };
        const cases: [Json, DescribedBuffer, string][] = [
            [{ xs: reference }, strings, 'graph.data.xs: is not a dtype of numbers: "string"'],
            [{ order: reference }, floats, 'graph.data.order: is not a dtype of integers: "float64"'],
            [{ mask: reference }, bytes, 'graph.data.mask: is not a dtype of booleans: "int8"'],
            [{ names: reference }, floats, 'graph.data.names: is not a dtype of strings: "float64"'],
            [
                { hovers: reference },
                bytes_buffer("bool", 2, [0, 1]),
                'graph.data.hovers: is not a dtype of numbers or strings: "bool"',
            ],
        ];
        for (const [data, buffer, problem] of cases) {
            assert.deepEqual(problems_of(graph_with(data), [...BUFFERS, buffer]), [problem]);
        }
    });

    it("accepts inline numbers or strings, and buffers of either", () => {
        const strings = bytes_buffer("string", 2, [97, 0, 98, 0]);
        const numbers = matrix_buffer("int16", 1, 2, "column_major", new Int16Array(2));
        // The inline mask has neither numbers nor strings.
        const cases: Json[] = [
            { hovers: [1, 2.5], cell_hovers: [["a"], ["b"]], mask: [true, false] },
            { hovers: ["a", ""], cell_hovers: [[1, 2]] },
        ];
        for (const data of cases) {
            assert.deepEqual(problems_of(graph_with(data)), []);
        }
        assert.deepEqual(
            problems_of(graph_with({ hovers: { $buffer: 1 }, cell_hovers: { $buffer: 2 } }), [
                ...BUFFERS,
                strings,
                numbers,
            ]),
            [],
        );
    });

    it("rejects inline numbers and strings which are mixed, or neither", () => {
        assert.deepEqual(problems_of(graph_with({ hovers: [1, "a", 2] })), ["graph.data.hovers[1]: expected a number"]);
        assert.deepEqual(
            problems_of(
                graph_with({
                    cell_hovers: [
                        ["a", "b"],
                        ["c", 1],
                    ],
                }),
            ),
            ["graph.data.cell_hovers[1, 1]: expected a string"],
        );
        assert.deepEqual(problems_of(graph_with({ hovers: [true] })), ["graph.data.hovers[0]: must be number,string"]);
        assert.deepEqual(problems_of(graph_with({ hovers: [1e39] })), [
            "graph.data.hovers[0]: does not fit in a float32",
        ]);
    });

    it("rejects an inline integer or index which doesn't fit in an int32", () => {
        for (const count of [2 ** 31, -(2 ** 31) - 1]) {
            assert.deepEqual(problems_of(graph_with({ counts: [count] })), [
                "graph.data.counts[0]: does not fit in an int32",
            ]);
        }
        assert.deepEqual(problems_of(graph_with({ highlighted: 2 ** 31 - 1 })), [
            "graph.data.highlighted: does not fit in an int32",
        ]);
    });

    it("rejects an inline number which doesn't fit in a float32", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1e39, -1e39] }), []), [
            "graph.data.xs[0]: does not fit in a float32",
            "graph.data.xs[1]: does not fit in a float32",
        ]);
    });

    it("accepts a buffer of bools and a buffer of strings", () => {
        const mask = { $buffer: 1 };
        const names = { $buffer: 2 };
        const strings = { dtype: "string", length: 2, bytes: new TextEncoder().encode("a\0\u00e9\0") };
        assert.deepEqual(
            problems_of(graph_with({ mask, names }), [...BUFFERS, bytes_buffer("bool", 2, [0, 1]), strings]),
            [],
        );
    });

    it("beats while it checks large buffers of numbers, bools and strings", async () => {
        const n_values = 20_000;
        const numbers = { dtype: "float32", length: n_values, bytes: new Float32Array(n_values) };
        const bools = bytes_buffer("bool", n_values, new Array<number>(n_values).fill(0));
        const strings = { dtype: "string", length: n_values, bytes: new TextEncoder().encode("a\0".repeat(n_values)) };
        const cases: [Json, readonly DescribedBuffer[]][] = [
            [{}, [numbers]],
            [{ mask: { $buffer: 1 } }, [...BUFFERS, bools]],
            [{ names: { $buffer: 1 } }, [...BUFFERS, strings]],
        ];
        for (const [data, buffers] of cases) {
            let problems: string[] = [];
            assert.ok((await work_beats(() => (problems = problems_of(graph_with(data), buffers)))) >= 1);
            assert.deepEqual(problems, []);
        }
    });

    it("rejects a bool byte which isn't 0 or 1", () => {
        const mask = { $buffer: 1 };
        assert.deepEqual(problems_of(graph_with({ mask }), [...BUFFERS, bytes_buffer("bool", 2, [1, 2])], 1), [
            "graph.data.mask[2]: expected a bool byte (0 or 1): 2",
        ]);
    });

    it("rejects the first number in a buffer which isn't finite", () => {
        const cases: [DescribedBuffer, string][] = [
            [{ dtype: "float32", length: 3, bytes: new Float32Array([1, NaN, Infinity]) }, "xs[1]: is not finite: NaN"],
            [{ dtype: "float32", length: 2, bytes: new Float32Array([Infinity, 1]) }, "xs[0]: is not finite: Inf"],
            [{ dtype: "float64", length: 2, bytes: new Float64Array([1, -Infinity]) }, "xs[1]: is not finite: -Inf"],
        ];
        for (const [buffer, problem] of cases) {
            assert.deepEqual(problems_of(graph_with(), [buffer]), [`graph.data.${problem}`]);
        }
    });

    it("gives the row and column of a number in a matrix buffer which isn't finite, by its layout", () => {
        const numbers = new Float32Array([1, 1, 1, 1, NaN, 1]);
        const cases: [string, string][] = [
            ["row_major", "graph.data.matrix[1, 1]"],
            ["column_major", "graph.data.matrix[0, 2]"],
        ];
        for (const [layout, path] of cases) {
            const matrix = matrix_buffer("float32", 2, 3, layout, numbers);
            assert.deepEqual(problems_of(graph_with({ matrix: { $buffer: 1 } }), [...BUFFERS, matrix]), [
                `${path}: is not finite: NaN`,
            ]);
        }
    });

    it("rejects a string buffer without a final NUL", () => {
        const names = { $buffer: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, bytes_buffer("string", 1, [97])]), [
            "graph.data.names: the buffer 1 doesn't end with a NUL",
        ]);
    });

    it("rejects a string buffer with another number of strings", () => {
        const names = { $buffer: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, bytes_buffer("string", 1, [97, 0, 98, 0])]), [
            "graph.data.names: the buffer 1 has 2 strings, but the length is 1",
        ]);
    });

    it("rejects a string buffer which isn't UTF-8", () => {
        const names = { $buffer: 1 };
        assert.deepEqual(problems_of(graph_with({ names }), [...BUFFERS, bytes_buffer("string", 1, [255, 0])]), [
            "graph.data.names: the buffer 1 isn't UTF-8",
        ]);
    });

    it("rejects a reference to a missing buffer", () => {
        assert.deepEqual(problems_of(graph_with(), []), [
            "graph.data.xs: refers to the buffer 0, but there are only 0",
        ]);
    });

    it("rejects a buffer of the wrong size", () => {
        assert.deepEqual(problems_of(graph_with(), [{ dtype: "float32", length: 2, bytes: new Float32Array(3) }]), [
            "graph.data.xs: the buffer 0 has 12 bytes, but 2 float32 elements need 8",
        ]);
    });

    it("rejects a buffer which isn't referenced", () => {
        assert.deepEqual(problems_of(graph_with({ xs: [1, 2] })), ["graph: the buffer 0 isn't referenced"]);
    });

    it("fails loudly on a check which fails without saying why", () => {
        const check: SchemaCheck = () => false;
        const message = { version: "1.0", buffers: [], value: {} };
        assert.throws(() => validate_message(check, "1.0", message, [], "graph", 0), /failed without reporting why/);
    });

    it("fails loudly on an unexpected error of the check", () => {
        const check = Object.assign(() => false, {
            errors: [{ instancePath: "", keyword: "if", message: "must match", params: {} }],
        });
        const message = { version: "1.0", buffers: [], value: {} };
        assert.throws(
            () => validate_message(check, "1.0", message, [], "graph", 0),
            /an unexpected schema check error/,
        );
    });
});
