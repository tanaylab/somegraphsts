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
    real_views_with,
    ref,
    STRING,
    struct,
    TREE,
    union,
    vector,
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

    it("RST documentation, with double-backtick code, RST links, and tables as list-tables", () => {
        const table = "| `kind` | count |\n|:--- |:--- |\n| {Index} | |";
        const description = `A \`box\`, as [Plotly](https://plotly.com) says.\n\n${table}`;
        const documented = python_of({ Index: INDEX, Box: struct({ x0: field(NUMBER, 0) }, { description }) });
        assert.match(documented, /A ``box``, as `Plotly <https:\/\/plotly\.com>`_ says\./);
        const list_table = [
            "    .. list-table::",
            "       :header-rows: 1",
            "",
            "       * - ``kind``",
            "         - count",
            "       * - ``int``",
            "         -",
        ];
        assert.ok(documented.includes(`\n${list_table.join("\n")}\n`));
    });

    it("fenced code as an RST literal block, as it is", () => {
        const description = "A box:\n\n```\nsome `code` | x\n```\n\nAfter.";
        const documented = python_of({ Box: struct({ x0: field(NUMBER, 0) }, { description }) });
        assert.ok(documented.includes("\n    A box:\n\n    ::\n\n        some `code` | x\n\n    After.\n"));
    });

    it("documentation lines which end neither inside code nor with punctuation", () => {
        const description = "one; `two three` ".repeat(40).trim();
        const documented = python_of({ Box: struct({ x0: field(NUMBER, 0) }, { description }) });
        const lines = documented.split("\n").filter((line) => /one;|``two|three``/.test(line));
        assert.ok(lines.length > 1);
        for (const line of lines) {
            assert.doesNotMatch(line, /;$/);
            assert.equal(line.split("``").length % 2, 1, line);
        }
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
            '{"PngFormat": ".png", "SvgFormat": ".svg", "PdfFormat": ".pdf", "HtmlFormat": ".html", ' +
            '"StandaloneHtmlFormat": ".standalone.html"}';
        assert.ok(graphs.includes(`\nFILE_SUFFIXES: dict[str, str] = ${suffixes}\n`));
        assert.match(graphs, /^ {4}"FILE_SUFFIXES",$/m);
        assert.doesNotMatch(python_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /FILE_SUFFIXES/);
    });

    it("the exported builder of each graph kind, whose fields left out reach their constructors as `...`", () => {
        const graphs = python_of({
            ...graph_kind("Points"),
            PointsGraphData: member("PointsGraphData", { x: field(NUMBER, 0) }),
            Data: union("PointsGraphData"),
            Configuration: union("PointsGraphConfiguration"),
        });
        const builder = [
            "def points_graph(*, x: float | EllipsisType = ..., configuration: PointsGraphConfiguration | " +
                "tuple[Any, ...] | EllipsisType = ...) -> PointsGraph:",
            '    """',
            "    A :py:obj:`PointsGraph` of the fields of its :py:obj:`PointsGraphData`, and its " +
                ":py:obj:`PointsGraphConfiguration`.",
            "    A field which isn't given has its default.",
            '    """',
            "    return PointsGraph(data=PointsGraphData(x=x), configuration=configuration)",
        ].join("\n");
        assert.ok(graphs.includes(builder));
        assert.match(graphs, /^ {4}"points_graph",$/m);
        assert.doesNotMatch(python_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /^def \w+_graph\(/m);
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
        assert.match(defaults, /numbers: npt\.ArrayLike \| EllipsisType = \.\.\./);
        assert.match(defaults, /"numbers", \(1, 2\.5\) if isinstance\(numbers, EllipsisType\) else numbers\)/);
        assert.match(defaults, /"texts", \("a",\) if isinstance\(texts, EllipsisType\) else texts\)/);
    });

    it("the check of an array of structs, which converts each tuple of a struct's fields", () => {
        const boxes = python_of({
            Box: struct({ x0: field(NUMBER, 0) }),
            Boxes: struct({ boxes: field({ type: "array", items: ref("Box") }, []) }),
        });
        assert.ok(boxes.includes('self._boxes = _check_sequence(_check_struct(Box))(value, "Boxes.boxes")'));
        assert.match(boxes, /def boxes\(self, value: Sequence\[Box \| tuple\[Any, \.\.\.\]\]\) -> None:/);
    });

    it("the default of an array of structs, which each instance builds anew", () => {
        const boxes = python_of({
            Box: struct({ x0: field(NUMBER, 0) }),
            Boxes: struct({ boxes: field({ type: "array", items: ref("Box") }, [{ x0: 1 }]) }),
        });
        const init = "def __init__(self, *, boxes: Sequence[Box | tuple[Any, ...]] | EllipsisType = ...) -> None:";
        assert.ok(boxes.includes(init));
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
        {
            name: "a documented table without a separator row",
            definitions: { Box: struct({ x0: field(NUMBER, 0) }, { description: "A box.\n\n| a | b |\n| c | d |" }) },
            message: /the documentation has a table without a separator row: \| a \| b \|/,
        },
        {
            name: "a documented table row whose cells don't match its header",
            definitions: {
                Box: struct({ x0: field(NUMBER, 0) }, { description: "A box.\n\n| a | b |\n|:--- |:--- |\n| c |" }),
            },
            message: /the documentation has a table row whose cells don't match its header: c/,
        },
        {
            name: "graphs with the size of a drawing but not its format",
            definitions: {
                MaybePixelSize: struct({ width: field(NUMBER, 0) }),
                ...graph_kind("Points"),
                Data: union("PointsGraphData"),
                Configuration: union("PointsGraphConfiguration"),
            },
            message: /the schema has only one of DrawingFormat and MaybePixelSize/,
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

describe("python_module of views", () => {
    // The Python module of the real schema files, with a changed copy of the real views file.
    function python_with_views(change: Parameters<typeof real_views_with>[0]): string {
        return python_module(real_model_with_views(real_views_with(change)));
    }

    const python = python_with_views(() => {
        // The real views.
    });

    it("the views, their exported names, and the imports they use, only when the schema has views", () => {
        assert.match(python, /^class VectorFields\(_ReadOnly, Generic\[_Configuration\]\):$/m);
        assert.match(python, /^ {4}"VectorFields",$/m);
        assert.match(python, /^def _part_at\(/m);
        assert.doesNotMatch(python, /^ {4}"_?part_at",$/m);
        assert.match(python, /^def _vector_fields\(/m);
        assert.doesNotMatch(python, /^ {4}"_?vector_fields",$/m);
        assert.match(python, /^from typing import Generic$/m);
        assert.match(python, /^from collections\.abc import Mapping$/m);
        const plain = python_of({ Box: struct({ x0: field(NUMBER, 0) }) });
        assert.doesNotMatch(plain, /VectorFields|part_at|^from typing import Generic$/m);
    });

    it("a method per view of each graph kind", () => {
        assert.match(python, /^ {4}def x_axis_vector_fields\(self\) -> AxisVectorFields:$/m);
        assert.match(python, /^ {4}def points_entities\(self\) -> VectorEntitiesData:$/m);
        assert.match(python, /^ {4}def rows_arrangement\(self\) -> ArrangementData:$/m);
        assert.match(python, /^ {4}def entries_matrix_fields\(self\) -> MatrixFields:$/m);
        assert.match(python, /^ {8}return HeatmapSide\(self, True\)$/m);
        assert.match(python, /^ {8}return HeatmapSide\(self, False\)$/m);
        assert.match(
            python,
            /^ {4}def rows_annotations_colors_vector_fields\(self, \*, index: int\) -> ColorsVectorFields:$/m,
        );
        const add_annotation =
            "    def add_rows_annotation(self, rows_annotation: AnnotationData | tuple[Any, ...] | " +
            "EllipsisType = ...) -> int:\n";
        assert.ok(python.includes(add_annotation));
    });

    it("the shape and the class of the views of each list of parts, which the module exports", () => {
        assert.match(python, /^_LINES_GRAPH_LINE_PART_SHAPE: PartShape\[LinesGraph, LineData\] = PartShape\($/m);
        assert.match(python, /^class LinePartFields\(PartFields\[LinesGraph, LineData\]\):$/m);
        assert.match(python, /^ {4}"LinePartFields",$/m);
        assert.match(python, /^ {4}def line_part_fields\(self, \*, index: int\) -> LinePartFields:$/m);
        const add_line =
            "    def add_line(self, line: LineData | tuple[Any, ...] | EllipsisType = ...) -> LinePartFields:\n";
        assert.ok(python.includes(add_line));
    });

    const cases: { name: string; change: Parameters<typeof real_views_with>[0]; message: RegExp }[] = [
        {
            name: "a view method with the name of a field of its graph",
            change: (views) => {
                (views.PointsGraph as Json).data = { view: "arrangement", arrangement: "data.points", doc: "A clash." };
            },
            message: /the view PointsGraph\.data has the method data, which PointsGraph already has/,
        },
        {
            name: "a side view which isn't the rows or the columns",
            change: (views) => {
                (views.HeatmapGraph?.rows_side as Json).configuration = "configuration.columns";
            },
            message: /the side view HeatmapGraph\.rows_side isn't the rows or the columns of a heatmap/,
        },
        {
            name: "a role of a part which isn't an axis role",
            change: (views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).view = "colors";
            },
            message: /the role LinesGraph\.lines\.x isn't an axis role named x, y, values/,
        },
        {
            name: "parts with the class of other parts",
            change: (views) => {
                (views.LinesGraph?.lines as Json).part = "series";
            },
            message: /the class SeriesPartFields of the parts of SeriesBarsGraph\.series has the name of another type/,
        },
    ];
    for (const { name, change, message } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(() => python_with_views(change), message);
        });
    }
});
