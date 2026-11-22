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
    type Json,
    member,
    NUMBER,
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

    it("an index documented as an int", () => {
        assert.match(python, /A box at an ``int``\./);
    });

    it("the version of the schema", () => {
        assert.match(python, /^SCHEMA_VERSION = "1\.0"$/m);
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
            name: "two members of a union with a single string field",
            definitions: {
                Palette: union("Named", "Other"),
                Named: member("Named", { name: field(STRING, "") }),
                Other: member("Other", { other: field(STRING, "") }),
                Holder: struct({ palette: field(ref("Palette"), { kind: "Named" }) }),
            },
            message: /a string shorthand of Palette matches Named and Other/,
        },
        {
            name: "two members of a union with two array fields, the first of strings",
            definitions: {
                Buffer: BUFFER,
                Palette: union("First", "Second"),
                First: member("First", {
                    keys: field(vector(STRING), ["a"]),
                    colors: field(vector(STRING), ["red"]),
                }),
                Second: member("Second", {
                    names: field(vector(STRING), ["a"]),
                    colors: field(vector(STRING), ["red"]),
                }),
                Holder: struct({ palette: field(ref("Palette"), { kind: "First" }) }),
            },
            message: /a map shorthand of Palette matches First and Second/,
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
