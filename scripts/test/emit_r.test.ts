import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { r_module } from "../generator/emit_r.ts";
import { load_schema } from "../generator/load_schema.ts";
import {
    field,
    graph_kind,
    INDEX,
    inputs_file,
    type Json,
    member,
    NUMBER,
    ref,
    STRING,
    struct,
    TREE,
    union,
    vector,
    VECTOR_BUFFER,
} from "./schema_builders.ts";

// The R code of the inputs schema with these definitions.
function r_of(definitions: Json): string {
    return r_module(load_schema(inputs_file(definitions)));
}

describe("r_module emits", () => {
    const array = (items: Json) => ({ type: "array", items });
    const r = r_of({
        Index: INDEX,
        VectorBuffer: VECTOR_BUFFER,
        Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] },
        Box: struct({ x0: field(NUMBER, 0) }, { description: "A box at an {Index}, 100% wide." }),
        Lists: struct({
            boxes: field(array(ref("Box")), [{ x0: 1 }]),
            modes: field(array(ref("Mode")), ["fast"]),
            labels: field(array({ oneOf: [STRING, { type: "null" }] }), ["x", null]),
            flags: field(vector({ type: "boolean" }), []),
            counts: field(vector({ type: "integer" }), [1]),
            indices: field(vector(ref("Index")), [0]),
            no_indices: field(vector(ref("Index")), []),
            no_modes: field(array(ref("Mode")), []),
            at: field(ref("Index"), 2),
            maybe_boxes: field(array({ oneOf: [ref("Box"), { type: "null" }] }), [null]),
        }),
        ...graph_kind("Points"),
        Data: union("PointsGraphData"),
        Configuration: union("PointsGraphConfiguration"),
    });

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
        assert.match(r, /flags = logical\(0\)/);
        assert.match(r, /counts = c\(1L\)/);
        assert.match(r, /indices = c\(1L\)/);
        assert.match(r, /no_indices = integer\(0\)/);
        assert.match(r, /no_modes = character\(0\)/);
        assert.match(r, /at = 3L/);
        assert.match(r, /at = \.check_index/);
        assert.match(r, /maybe_boxes = list\(NULL\)/);
        assert.match(r, /boxes = \.check_list\(\.to_struct\("Box"\)\)/);
        assert.match(r, /modes = \.check_enums\(c\("fast", "slow"\)\)\(FALSE\)/);
        assert.match(r, /labels = \.check_strings\(TRUE\)/);
        assert.match(r, /flags = \.check_typed_logicals/);
        assert.match(r, /counts = \.check_typed_integers/);
        assert.match(r, /indices = \.check_typed_indices/);
        assert.match(r, /maybe_boxes = \.check_list\(\.check_maybe\(\.to_struct\("Box"\)\)\)/);
    });

    it("the writers and readers of vectors which may be buffers", () => {
        assert.match(r, /flags = list\(write = \.write_buffer, read = \.read_typed_logicals\)/);
        assert.match(r, /indices = list\(write = \.write_index_buffer, read = \.read_typed_indices\)/);
    });

    it("the reader of a number field, which must fit in a float32", () => {
        assert.match(r, /x0 = list\(write = \.write_number, read = \.read_float\)/);
    });

    it("the version of the schema", () => {
        assert.match(r, /^schema_version <- "1\.0"$/m);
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
            name: "two members of a union with a single string field",
            definitions: {
                Palette: union("Named", "Other"),
                Named: member("Named", { name: field(STRING, "") }),
                Other: member("Other", { other: field(STRING, "") }),
                Holder: struct({ palette: field(ref("Palette"), { kind: "Named" }) }),
            },
            message: /cannot generate R: a string shorthand of Palette matches Named and Other/,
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
