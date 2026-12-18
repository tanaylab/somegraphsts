import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { python_module } from "../generator/emit_python.ts";
import { load_schema } from "../generator/load_schema.ts";
import {
    array_of,
    BUFFER,
    field,
    graph_kind,
    INDEX,
    inputs_file,
    INTEGER,
    type Json,
    matrix,
    member,
    NUMBER,
    real_model_with_views,
    real_schema_file,
    ref,
    STRING,
    struct,
    TREE,
    union,
    vector,
    VIEWS,
} from "./schema_builders.ts";

// The Python module of the inputs schema with these definitions.
function python_of(definitions: Json): string {
    return python_module(load_schema(inputs_file(definitions)));
}

describe("python_module emits", () => {
    const python = python_of({
        Index: INDEX,
        Box: struct({ x0: field(NUMBER, 0) }, { description: "A box at an {Index}." }),
        ...graph_kind("Points"),
        Data: union("PointsGraphData"),
        Configuration: union("PointsGraphConfiguration"),
    });

    it("a Graph base class when the schema has no union of the graph kinds", () => {
        assert.match(python, /^class Graph\(SchemaStruct\):$/m);
        assert.match(python, /^class PointsGraph\(Graph\):$/m);
    });

    it("the read-only data and configuration of the Graph base class, typed by their unions", () => {
        const graph_class = python.slice(python.indexOf("class Graph("));
        const graph_body = graph_class.slice(0, graph_class.indexOf("\n\n\nclass "));
        assert.match(graph_body, /@property\n {4}@abstractmethod\n {4}def data\(self\) -> Data:/);
        assert.match(graph_body, /@property\n {4}@abstractmethod\n {4}def configuration\(self\) -> Configuration:/);
        assert.doesNotMatch(graph_body, /\.setter/);
        assert.match(python, /^from abc import abstractmethod$/m);
    });

    it("the fields which every member of a union has, on its base class", () => {
        const shared = python_of({
            Mark: union("Dot", "Ring", "Marks"),
            Dot: member("Dot", { size: field(NUMBER, 1), name: field(STRING, "a") }),
            Ring: member("Ring", { name: field(INTEGER, 0), size: field(NUMBER, 2) }),
            Marks: union("Star", "Cross"),
            Star: member("Star", { size: field(NUMBER, 3), points: field(INTEGER, 5) }),
            Cross: member("Cross", { angle: field(NUMBER, 0), size: field(NUMBER, 4) }),
        });
        const property = /@property\n {4}@abstractmethod\n {4}def size\(self\) -> float:/g;
        assert.equal(shared.match(property)?.length, 2);
        assert.match(shared, /class Mark\(SchemaStruct\):[^]*?def size\(self\) -> float:[^]*?class Marks\(Mark\):/);
        assert.match(shared, /@size\.setter\n {4}@abstractmethod\n {4}def size\(self, value: float\) -> None:/);
        assert.doesNotMatch(shared, /def (name|points|angle)\(self/);
    });

    it("no abstract fields when no union shares a field", () => {
        const plain = python_of({
            Shape: union("Circle", "Square"),
            Circle: member("Circle", { radius: field(NUMBER, 1), name: field(STRING, "c") }),
            Square: member("Square", { side: field(NUMBER, 1), name: field(INTEGER, 0) }),
        });
        assert.doesNotMatch(plain, /abstractmethod/);
    });

    it("an index documented as an int", () => {
        assert.match(python, /A box at an ``int``\./);
    });

    it("the version of the schema", () => {
        assert.match(python, /^SCHEMA_VERSION = "1\.0"$/m);
    });

    it("the exported default base path of each graph kind and file suffixes, if the schema has graph kinds", () => {
        const graphs = python_of({
            ...graph_kind("Points"),
            ...graph_kind("SeriesBars"),
            Data: union("PointsGraphData", "SeriesBarsGraphData"),
            Configuration: union("PointsGraphConfiguration", "SeriesBarsGraphConfiguration"),
        });
        const table = '{"PointsGraph": "points", "SeriesBarsGraph": "series_bars"}';
        assert.ok(graphs.includes(`\nDEFAULT_BASE_PATHS: dict[str, str] = ${table}\n`));
        assert.match(graphs, /^ {4}"DEFAULT_BASE_PATHS",$/m);
        assert.doesNotMatch(python_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /DEFAULT_BASE_PATHS/);
        const suffixes =
            '{"png": ".png", "svg": ".svg", "pdf": ".pdf", "html": ".html", "standalone_html": ".standalone.html"}';
        assert.ok(graphs.includes(`\nFILE_SUFFIXES: dict[str, str] = ${suffixes}\n`));
        assert.match(graphs, /^ {4}"FILE_SUFFIXES",$/m);
        assert.doesNotMatch(python_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /FILE_SUFFIXES/);
    });

    it("the range checks of the fields which hold a single number or index", () => {
        const single = python_of({
            Index: INDEX,
            Box: struct({
                ratio: field({ oneOf: [NUMBER, { type: "null" }] }, null),
                at: field(ref("Index"), 0),
            }),
        });
        assert.match(single, /"ratio": _check_maybe\(_check_scalar_float\),/);
        assert.match(single, /\("ratio", _write_maybe\(_write_float\), _read_maybe\(_read_scalar_float\)\),/);
        assert.match(single, /"at": _check_scalar_index,/);
        assert.match(single, /\("at", _write_index, _read_scalar_index\),/);
    });

    it("the defaults of numbers or strings", () => {
        const numbers_or_strings = { oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] };
        const defaults = python_of({
            Buffer: BUFFER,
            Hovers: struct({
                numbers: field(numbers_or_strings, [1, 2.5]),
                texts: field(numbers_or_strings, ["a"]),
            }),
        });
        assert.match(defaults, /numbers: npt\.ArrayLike = \(1, 2\.5\)/);
        assert.match(defaults, /texts: npt\.ArrayLike = \("a",\)/);
    });

    it("the check of an array of structs, which is a plain field", () => {
        const boxes = python_of({
            Box: struct({ x0: field(NUMBER, 0) }),
            Boxes: struct({ boxes: field({ type: "array", items: ref("Box") }, []) }),
        });
        assert.match(boxes, /"boxes": _check_sequence\(_check_instance\(Box\)\),/);
    });

    it("the default of an array of structs, which each instance builds anew", () => {
        const boxes = python_of({
            Box: struct({ x0: field(NUMBER, 0) }),
            Boxes: struct({ boxes: field({ type: "array", items: ref("Box") }, [{ x0: 1 }]) }),
        });
        assert.match(boxes, /def __init__\(self, \*, boxes: Sequence\[Box\] \| EllipsisType = \.\.\.\) -> None:/);
        assert.match(
            boxes,
            /setattr\(self, "boxes", \(Box\(x0=1\),\) if isinstance\(boxes, EllipsisType\) else boxes\)/,
        );
    });

    it("the array shorthands of a union, which also apply to each element of a list of unions", () => {
        const lines = python_of({
            Buffer: BUFFER,
            Line: union("Texts", "Grid"),
            Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
            Grid: member("Grid", { cells: field(matrix(STRING), [["a"]]) }),
            Lines: struct({
                line: field(ref("Line"), { kind: "Texts" }),
                lines: field({ type: "array", items: ref("Line") }, []),
                maybe_lines: field({ type: "array", items: { oneOf: [ref("Line"), { type: "null" }] } }, []),
            }),
        });
        const check =
            '_check_union(Line, (), array_members=((1, (_is_str,), Texts, "texts"), (2, (_is_str,), Grid, "cells")), ' +
            "map_member=None, pairs_member=None)";
        assert.ok(lines.includes(`self._line = ${check}(value, "Lines.line")`));
        assert.ok(lines.includes(`self._lines = _check_sequence(${check})(value, "Lines.lines")`));
        assert.ok(lines.includes(`self._maybe_lines = _check_sequence(_check_maybe(${check}))(`));
        assert.match(lines, /def line\(self, value: Line \| npt\.ArrayLike\) -> None:/);
        assert.match(lines, /def lines\(self, value: Sequence\[Line \| npt\.ArrayLike\]\) -> None:/);
        assert.match(lines, /def maybe_lines\(self, value: Sequence\[Line \| npt\.ArrayLike \| None\]\) -> None:/);
    });

    it("the kinds of the elements of the array shorthands", () => {
        const numbers_or_strings = { oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] };
        const kinds = python_of({
            Buffer: BUFFER,
            Index: INDEX,
            Mixed: union("Hovers", "Flags"),
            Hovers: member("Hovers", { hovers: field(numbers_or_strings, [1]) }),
            Flags: member("Flags", { flags: field(matrix({ type: "boolean" }), [[true]]) }),
            Maybe: union("Labels", "Counts", "Order"),
            Labels: member("Labels", { labels: field(array_of({ oneOf: [STRING, { type: "null" }] }), [null]) }),
            Counts: member("Counts", { counts: field(matrix(INTEGER), [[0]]) }),
            Order: member("Order", { order: field(vector(ref("Index")), [0]) }),
            Holder: struct({
                mixed: field(ref("Mixed"), { kind: "Flags" }),
                maybe: field(ref("Maybe"), { kind: "Order" }),
            }),
        });
        assert.match(kinds, /\(1, \(_is_float, _is_str\), Hovers, "hovers"\)/);
        assert.match(kinds, /\(2, \(_is_bool,\), Flags, "flags"\)/);
        assert.match(kinds, /\(1, \(_is_str, _is_missing\), Labels, "labels"\)/);
        assert.match(kinds, /\(2, \(_is_int,\), Counts, "counts"\)/);
        assert.match(kinds, /\(1, \(_is_int,\), Order, "order"\)/);
    });

    it("the views, their exported names, and the imports they use, only when the schema has views", () => {
        const with_views = python_module(real_model_with_views(real_schema_file(VIEWS).schema));
        assert.match(with_views, /^class VectorFields\(_ReadOnly, Generic\[_Configuration\]\):$/m);
        assert.match(with_views, /^def part_at\(/m);
        assert.match(with_views, /^ {4}"part_at",$/m);
        assert.match(with_views, /^from typing import Generic$/m);
        assert.match(with_views, /^from collections\.abc import Mapping$/m);
        assert.doesNotMatch(python, /VectorFields|part_at|^from typing import Generic$/m);
    });
});

describe("python_module rejects", () => {
    const cases: { name: string; definitions: Json; message: RegExp }[] = [
        {
            name: "a definition named Graph which isn't a union",
            definitions: { Graph: { description: "A graph.", type: "string", enum: ["points"] } },
            message: /the definition Graph has the name of the module's own/,
        },
        {
            name: "a definition taking a name of the module",
            definitions: { SchemaStruct: struct({}) },
            message: /the definition SchemaStruct has the name of the module's own/,
        },
        {
            name: "a field named by a keyword",
            definitions: { Box: struct({ lambda: field(NUMBER, 0) }) },
            message: /the field Box\.lambda isn't a Python identifier/,
        },
        {
            name: "an enum value which isn't an identifier",
            definitions: { Mode: { description: "A mode.", type: "string", enum: ["very fast"] } },
            message: /the value very fast of the enum Mode isn't a Python identifier/,
        },
        {
            name: "graph kinds whose data isn't a union member",
            definitions: {
                PointsGraph: struct({
                    data: field(ref("PointsGraphData"), {}),
                    configuration: field(ref("PointsGraphConfiguration"), {}),
                }),
                PointsGraphData: struct({}),
                PointsGraphConfiguration: struct({}),
            },
            message: /the data of the graph kinds must be members of one union, and so must their configurations/,
        },
        {
            name: "a tree default which isn't null",
            definitions: {
                Index: INDEX,
                Tree: TREE,
                Box: struct({
                    tree: field(ref("Tree"), {
                        lefts: [],
                        rights: [],
                        heights: [],
                        sizes: [],
                        order: [0],
                        linkage: "ward",
                    }),
                }),
            },
            message: /a tree default must be null/,
        },
    ];
    for (const { name, definitions, message } of cases) {
        it(name, () => {
            assert.throws(() => python_of(definitions), message);
        });
    }

    it("an output matrix which can't be sent as a buffer", () => {
        const outputs = {
            name: "somegraphs.outputs.schema.json",
            schema: {
                $schema: "https://json-schema.org/draft/2020-12/schema",
                version: "1.0",
                $defs: {
                    Grid: struct(
                        { cells: { description: "The cells.", ...array_of(array_of(NUMBER)) } },
                        { required: ["cells"] },
                    ),
                },
            },
        };
        assert.throws(
            () => python_module(load_schema(inputs_file({ Buffer: BUFFER }), outputs)),
            /a matrix which can't be sent as a buffer/,
        );
    });
});
