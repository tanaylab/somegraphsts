import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { typescript_types } from "../generator/emit_typescript.ts";
import { load_schema } from "../generator/load_schema.ts";
import {
    array_of,
    BUFFER,
    field,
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

// The TypeScript classes of the inputs schema with these definitions.
function typescript_of(definitions: Json): string {
    return typescript_types(load_schema(inputs_file(definitions)), "./schema_support.ts", "./wire.ts");
}

// A nullable type.
function nullable(type: Json): Json {
    return { oneOf: [type, { type: "null" }] };
}

describe("typescript_types emits", () => {
    const typescript = typescript_of({
        Index: INDEX,
        Buffer: BUFFER,
        Grids: struct({
            counts: field(matrix(INTEGER), [[1]]),
            flags: field(matrix({ type: "boolean" }), [[true]]),
        }),
        Mark: union("Dot", "Ring"),
        Dot: member("Dot", { at: field(vector(ref("Index")), [0]) }),
        Ring: member("Ring", { names: field(array_of(nullable(STRING)), ["a"]) }),
        Coloring: union("Stops", "Steps"),
        Stops: member("Stops", {
            values: field(vector(NUMBER), [0]),
            colors: field(array_of(nullable(STRING)), [null]),
        }),
        Steps: member("Steps", { keys: field(vector(STRING), ["a"]), ranks: field(vector(ref("Index")), [0]) }),
        Point: struct({ x: field(NUMBER, 0) }),
        Holder: struct({
            marks: field({ type: "array", items: nullable(ref("Mark")) }, []),
            points: field({ type: "array", items: nullable(ref("Point")) }, []),
            coloring: field(ref("Coloring"), { kind: "Stops" }),
        }),
    });

    it("matrices of integers and of booleans", () => {
        assert.match(typescript, /#counts: Matrix<IntegerArray>;/);
        assert.match(typescript, /to_integer_matrix\(/);
        assert.match(typescript, /#flags: Matrix<boolean\[\]>;/);
        assert.match(typescript, /set flags\(value: Matrix<boolean\[\]> \| readonly \(readonly boolean\[\]\)\[\]\)/);
        assert.match(typescript, /walk_matrix\(this\.#flags, `\$\{path\}\.flags`, to_boolean_matrix\)/);
    });

    it("arrays of nullable unions and of nullable structs", () => {
        assert.match(typescript, /set marks\(value: readonly \(MarkInput \| null\)\[\]\)/);
        assert.match(typescript, /set points\(value: readonly \(PointInput \| null\)\[\]\)/);
        assert.match(typescript, /check_maybe\(value_1, path_1, \(value_2, path_2\) => to_struct\(value_2/);
        assert.match(typescript, /export type PointInput = Point \| readonly \[x: number\] \| PointOptions;/);
    });

    it("the shorthands of indices and of nullable elements", () => {
        assert.match(typescript, /elements: \["integer"\]/);
        assert.match(typescript, /elements: \["string", "missing"\]/);
        assert.match(typescript, /export type MarkInput = Mark \| NumbersInput \| \(string \| null\)\[\];/);
    });

    it("a map and pairs of nullable values and of indices", () => {
        assert.match(typescript, /readonly \(readonly \[number, string \| null\]\)\[\]/);
        assert.match(typescript, /ReadonlyMap<string, number>/);
    });

    it("the wire form of a schema of only enums", () => {
        const enums = typescript_of({ Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] } });
        assert.match(enums, /^import \{ type_error \} from "\.\/schema_support\.ts";$/m);
        assert.match(enums, /export function to_wire\(/);
        assert.doesNotMatch(enums, /export type Index/);
    });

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
            () => typescript_types(load_schema(inputs_file({ Buffer: BUFFER }), outputs), "./a.ts", "./b.ts"),
            /a matrix which can't be sent as a buffer/,
        );
    });

    const cases = [
        {
            name: "a definition with the name of the module's own",
            definitions: { Matrix: struct({}) },
            message: /the definition Matrix has the name of the module's own/,
        },
        {
            name: "a definition with the name of the options of a struct",
            definitions: { Box: struct({}), BoxOptions: struct({}) },
            message: /the definition BoxOptions has the name of a type of Box/,
        },
        {
            name: "a definition with the name of the input of a union",
            definitions: { Shape: union("Circle"), Circle: member("Circle"), ShapeInput: struct({}) },
            message: /the definition ShapeInput has the name of a type of Shape/,
        },
        {
            name: "a field with the name of a member of every class",
            definitions: { Box: struct({ check: field(NUMBER, 0) }) },
            message: /the field Box\.check has the name of a member of every class/,
        },
        {
            name: "an array of nullable numbers",
            definitions: { Box: struct({ xs: field(array_of(nullable(NUMBER)), [null]) }) },
            message: /an array of nullable numbers, integers or indices/,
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
            assert.throws(() => typescript_of(definitions), message);
        });
    }
});
