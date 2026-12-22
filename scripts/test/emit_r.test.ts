import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { r_module } from "../generator/emit_r.ts";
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
    ref,
    STRING,
    struct,
    TREE,
    union,
    vector,
} from "./schema_builders.ts";

// The R code of the inputs schema with these definitions.
function r_of(definitions: Json): string {
    return r_module(load_schema(inputs_file(definitions)));
}

describe("r_module emits", () => {
    const array = (items: Json) => ({ type: "array", items });
    const required = (type: Json) => ({ ...type, description: "A field." });
    const definitions = {
        Index: INDEX,
        Buffer: BUFFER,
        Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] },
        Box: struct({ x0: field(NUMBER, 0) }, { description: "A box at an {Index}, 100% wide." }),
        Lists: struct({
            boxes: field(array(ref("Box")), [{ x0: 1 }]),
            modes: field(array(ref("Mode")), ["fast"]),
            labels: field(array_of({ oneOf: [STRING, { type: "null" }] }), ["x", null]),
            flags: field(vector({ type: "boolean" }), [true]),
            counts: field(vector(INTEGER), [1]),
            indices: field(vector(ref("Index")), [0]),
            no_modes: field(array(ref("Mode")), []),
            at: field(ref("Index"), 2),
            maybe_boxes: field(array({ oneOf: [ref("Box"), { type: "null" }] }), [null]),
            grid: field(matrix(NUMBER), [
                [1, 2],
                [3, 4],
            ]),
            values: field({ oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] }, [1, 2.5]),
            texts: field({ oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] }, ["a", "b"]),
            value_grid: field({ oneOf: [array_of(array_of(NUMBER)), array_of(array_of(STRING)), ref("Buffer")] }, [
                ["a", "b"],
            ]),
        }),
        ...graph_kind("Points"),
        Data: union("PointsGraphData"),
        Configuration: union("PointsGraphConfiguration"),
    };
    const outputs = {
        name: "somegraphs.outputs.schema.json",
        schema: {
            $schema: "https://json-schema.org/draft/2020-12/schema",
            version: "1.0",
            $defs: {
                Placed: struct(
                    {
                        ranks: required(array_of({ $ref: "somegraphs.schema.json#/$defs/Index" })),
                        scores: required(array_of(NUMBER)),
                        cells: required(array_of(array_of(INTEGER))),
                    },
                    { required: ["ranks", "scores", "cells"] },
                ),
            },
        },
    };
    const r = r_module(load_schema(inputs_file(definitions), outputs));

    it("a Graph topic and class when the schema has no union of the graph kinds", () => {
        assert.match(r, /^#' @name Graph$/m);
        assert.match(r, /\.new_struct\(c\("PointsGraph", "Graph", "SchemaStruct"\)/);
    });

    it("an index documented as an integer, with Rd's special characters escaped", () => {
        assert.match(r, /A box at an \\code\{integer\}, 100\\% wide\./);
    });

    it("the defaults and checks of arrays", () => {
        assert.match(r, /boxes = list\(Box\(x0 = 1\)\)/);
        assert.match(r, /modes = c\("fast"\)/);
        assert.match(r, /labels = c\("x", NA\)/);
        assert.match(r, /flags = c\(TRUE\)/);
        assert.match(r, /counts = c\(1L\)/);
        assert.match(r, /indices = c\(1L\)/);
        assert.match(r, /no_modes = character\(0\)/);
        assert.match(r, /grid = base::matrix\(c\(1L, 2L, 3L, 4L\), nrow = 2, byrow = TRUE\)/);
        assert.match(r, /at = 3L/);
        assert.match(r, /at = \.check_index/);
        assert.match(r, /maybe_boxes = list\(NULL\)/);
        assert.match(r, /boxes = \.check_list\(\.to_struct\("Box"\)\)/);
        assert.match(r, /modes = \.check_enums\(c\("fast", "slow"\), FALSE\)/);
        assert.match(r, /labels = \.check_strings\(TRUE\)/);
        assert.match(r, /flags = \.check_typed_logicals/);
        assert.match(r, /counts = \.check_typed_integers/);
        assert.match(r, /indices = \.check_typed_indices/);
        assert.match(r, /maybe_boxes = \.check_list\(\.check_maybe\(\.to_struct\("Box"\)\)\)/);
        assert.match(r, /grid = \.check_typed_matrix_doubles/);
        assert.match(r, /cells = \.check_matrix_integers/);
    });

    it("the defaults and checks of numbers or strings", () => {
        assert.match(r, /values = c\(1, 2\.5\)/);
        assert.match(r, /texts = c\("a", "b"\)/);
        assert.match(r, /value_grid = base::matrix\(c\("a", "b"\), nrow = 1, byrow = TRUE\)/);
        assert.match(r, /values = \.check_typed_numbers_or_strings/);
        assert.match(r, /value_grid = \.check_typed_matrix_numbers_or_strings/);
    });

    it("the writers and readers of vectors and matrices which may be buffers", () => {
        assert.match(r, /flags = list\(write = \.write_buffer, read = \.read_typed_logicals\)/);
        assert.match(r, /indices = list\(write = \.write_index_buffer, read = \.read_typed_indices\)/);
        assert.match(r, /grid = list\(write = \.write_buffer, read = \.read_typed_matrix_doubles\)/);
        assert.match(r, /values = list\(write = \.write_buffer, read = \.read_typed_numbers_or_strings\)/);
        assert.match(r, /value_grid = list\(write = \.write_buffer, read = \.read_typed_matrix_numbers_or_strings\)/);
    });

    it("the writers and readers of inline arrays, which are empty only if they aren't of scalars", () => {
        assert.ok(r.includes("write = .write_nonempty(.write_values),"));
        assert.ok(r.includes("read = .read_vector(.read_or_na(.read_str, NA_character_), character(1), FALSE)"));
        assert.ok(r.includes('read = .read_vector(.read_enum("Mode", c("fast", "slow")), character(1))'));
        assert.ok(r.includes("ranks = list(write = .write_nonempty(.write_indices), read = .read_vector("));
        assert.ok(r.includes("scores = list(write = .write_nonempty(.write_numbers), read = .read_vector("));
        assert.match(r, /cells = list\(write = \.write_rows, read = \.read_rows\("integer"\)\)/);
    });

    it("the reader of a number field, which must fit in a float32", () => {
        assert.match(r, /x0 = list\(write = \.write_number, read = \.read_float\)/);
    });

    it("the checks and the reader of enum fields, with a value per line if they are too long", () => {
        const values = Array.from({ length: 8 }, (_, index) => `LongValueNumber${String(index)}`);
        const long = r_of({
            Mode: definitions.Mode,
            Style: { description: "A style.", type: "string", enum: values },
            Holder: struct({
                mode: field(ref("Mode"), "fast"),
                style: field(ref("Style"), "LongValueNumber0"),
                styles: field({ type: "array", items: ref("Style") }, []),
            }),
        });
        assert.match(long, /^ {4}mode = \.check_enum\(c\("fast", "slow"\)\),$/m);
        assert.match(long, /^ {4}style = \.check_enum\(\n {8}c\(\n {12}"LongValueNumber0",$/m);
        assert.match(long, /^ {4}styles = \.check_enums\(\n {8}c\(\n {12}"LongValueNumber0",$/m);
        assert.match(long, /^ {12}read = \.read_enum\(\n {16}"Style",\n {16}c\(\n {20}"LongValueNumber0",$/m);
    });

    it("the version of the schema", () => {
        assert.match(r, /^schema_version <- "1\.0"$/m);
    });

    it("the exported default base path of each graph kind and file suffixes, if the schema has graph kinds", () => {
        const graphs = r_of({
            ...graph_kind("Points"),
            ...graph_kind("SeriesBars"),
            Data: union("PointsGraphData", "SeriesBarsGraphData"),
            Configuration: union("PointsGraphConfiguration", "SeriesBarsGraphConfiguration"),
        });
        const table = 'c(\n    PointsGraph = "points",\n    SeriesBarsGraph = "series_bars"\n)';
        assert.ok(graphs.includes(`\n#' @export\ndefault_base_paths <- ${table}\n`));
        assert.doesNotMatch(r_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /default_base_paths/);
        const suffixes = [
            "c(",
            '    PngFormat = ".png",',
            '    SvgFormat = ".svg",',
            '    PdfFormat = ".pdf",',
            '    HtmlFormat = ".html",',
            '    StandaloneHtmlFormat = ".standalone.html"',
            ")",
        ].join("\n");
        assert.ok(graphs.includes(`\n#' @export\nfile_suffixes <- ${suffixes}\n`));
        assert.doesNotMatch(r_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /file_suffixes/);
    });
});

describe("r_module emits array shorthands", () => {
    const r = r_of({
        Index: INDEX,
        Buffer: BUFFER,
        Line: union("Texts", "Grid", "Flags", "Positions"),
        Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
        Grid: member("Grid", { grid: field(matrix(NUMBER), [[1]]) }),
        Flags: member("Flags", { flags: field(vector({ type: "boolean" }), [true]) }),
        Positions: member("Positions", { positions: field(vector(ref("Index")), [0]) }),
        Other: union("Labels", "Hovers"),
        Labels: member("Labels", {
            labels: field({ type: "array", minItems: 1, items: { oneOf: [STRING, { type: "null" }] } }, [null]),
        }),
        Hovers: member("Hovers", {
            hovers: field({ oneOf: [array_of(array_of(NUMBER)), array_of(array_of(STRING)), ref("Buffer")] }, [[1]]),
        }),
        Holder: struct({
            lines: field({ type: "array", items: ref("Line") }, []),
            other: field(ref("Other"), { kind: "Labels", labels: [null] }),
        }),
    });

    it("for each member whose only field is a scalar array, by its rank and its type", () => {
        assert.ok(r.includes('list(is_matrix = FALSE, is_type = is.character, member = "Texts", field = "texts")'));
        assert.ok(r.includes('list(is_matrix = TRUE, is_type = is.numeric, member = "Grid", field = "grid")'));
        assert.ok(r.includes('list(is_matrix = FALSE, is_type = is.logical, member = "Flags", field = "flags")'));
        assert.ok(
            r.includes('list(is_matrix = FALSE, is_type = is.numeric, member = "Positions", field = "positions")'),
        );
        assert.ok(r.includes('list(is_matrix = FALSE, is_type = is.character, member = "Labels", field = "labels")'));
        assert.ok(
            r.includes(
                'list(is_matrix = TRUE, is_type = .is_numeric_or_character, member = "Hovers", field = "hovers")',
            ),
        );
    });

    it("which apply to each element of a list of unions", () => {
        assert.match(r, /lines = \.check_list\(\s*\.to_union\(\s*"Line",\s*list\(\),\s*list\(/);
    });
});

describe("r_module rejects", () => {
    const cases: { name: string; definitions: Json; message: RegExp }[] = [
        {
            name: "a definition named Graph which isn't a union",
            definitions: {
                Graph: { description: "A graph.", type: "string", enum: ["points"] },
            },
            message: /the definition Graph has the name of the file's own/,
        },
        {
            name: "a definition taking a name of the file",
            definitions: { SchemaStruct: struct({}) },
            message: /the definition SchemaStruct has the name of the file's own/,
        },
        {
            name: "a definition taking the name of the version",
            definitions: { schema_version: struct({}) },
            message: /the definition schema_version has the name of the file's own/,
        },
        {
            name: "a definition named by a keyword",
            definitions: { NULL: struct({}) },
            message: /the definition NULL is an R keyword/,
        },
        {
            name: "a field named by a keyword",
            definitions: { Box: struct({ function: field(NUMBER, 0) }) },
            message: /the field Box\.function is an R keyword/,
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
            assert.throws(() => r_of(definitions), message);
        });
    }
});
