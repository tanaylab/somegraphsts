import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { load_schema, SchemaError } from "../generator/load_schema.ts";
import { union_shorthands, type UnionShorthands } from "../generator/shorthands.ts";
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
    union,
    vector,
} from "./schema_builders.ts";

const BOOLEAN = { type: "boolean" };

// A vector of numbers or strings, which may also be sent as a buffer.
const NUMBERS_OR_STRINGS = { oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] };

// A vector of nullable strings.
const NULLABLE_STRINGS = array_of({ oneOf: [STRING, { type: "null" }] });

// The shorthands of the union `Line` of the inputs schema with these definitions (and the `Buffer` and the `Index`).
function shorthands_of(definitions: Json): UnionShorthands {
    const model = load_schema(inputs_file({ Buffer: BUFFER, Index: INDEX, ...definitions }));
    const line = model.definitions.get("Line");
    if (line?.kind !== "union") {
        throw new Error("no union Line");
    }
    return union_shorthands(model, line);
}

// The names of the members of the array shorthands of the union `Line` of these definitions.
function array_members(definitions: Json): string[] {
    return shorthands_of(definitions).arrays.map(({ member: shorthand_member }) => shorthand_member.name);
}

describe("union_shorthands finds", () => {
    it("an array shorthand for each member whose only field is a scalar array", () => {
        assert.deepEqual(
            array_members({
                Line: union("Texts", "Grid", "Flags", "Values"),
                Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
                Grid: member("Grid", { grid: field(matrix(STRING), [["a"]]) }),
                Flags: member("Flags", { flags: field(vector(BOOLEAN), [true]) }),
                Values: member("Values", { values: field(vector(NUMBER), [1]), title: field(STRING, "") }),
            }),
            ["Texts", "Grid", "Flags"],
        );
    });

    it("array shorthands of indices, nullable strings and numbers or strings", () => {
        assert.deepEqual(
            array_members({
                Line: union("Positions", "Labels"),
                Positions: member("Positions", { positions: field(vector(ref("Index")), [0]) }),
                Labels: member("Labels", {
                    labels: field(NULLABLE_STRINGS, [null]),
                }),
            }),
            ["Positions", "Labels"],
        );
        assert.deepEqual(
            array_members({
                Line: union("Hovers", "Flags"),
                Hovers: member("Hovers", { hovers: field(NUMBERS_OR_STRINGS, [1]) }),
                Flags: member("Flags", { flags: field(vector(BOOLEAN), [true]) }),
            }),
            ["Hovers", "Flags"],
        );
    });
});

describe("load_schema rejects a union whose shorthands are ambiguous", () => {
    const cases: { name: string; definitions: Json; union: string; message: string }[] = [
        {
            name: "two members with a single string field",
            definitions: {
                Palette: union("Named", "Other"),
                Named: member("Named", { name: field(STRING, "") }),
                Other: member("Other", { other: field(STRING, "") }),
            },
            union: "Palette",
            message: "a string shorthand of Palette matches Named and Other",
        },
        {
            name: "two members with two array fields, the first of strings",
            definitions: {
                Palette: union("First", "Second"),
                First: member("First", { keys: field(vector(STRING), ["a"]), colors: field(vector(STRING), ["red"]) }),
                Second: member("Second", {
                    names: field(vector(STRING), ["a"]),
                    colors: field(vector(STRING), ["red"]),
                }),
            },
            union: "Palette",
            message: "a map shorthand of Palette matches First and Second",
        },
        {
            name: "two members with two array fields, the first of numbers",
            definitions: {
                Palette: union("First", "Second"),
                First: member("First", { values: field(vector(NUMBER), [1]), colors: field(vector(STRING), ["red"]) }),
                Second: member("Second", {
                    values: field(vector(INTEGER), [1]),
                    colors: field(vector(STRING), ["red"]),
                }),
            },
            union: "Palette",
            message: "a pairs shorthand of Palette matches First and Second",
        },
        {
            name: "two array shorthands of a rank whose elements overlap",
            definitions: {
                Line: union("Texts", "Hovers"),
                Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
                Hovers: member("Hovers", { hovers: field(NUMBERS_OR_STRINGS, [1]) }),
            },
            union: "Line",
            message: "a vector shorthand of Line matches Texts and Hovers",
        },
        {
            name: "a vector shorthand of booleans and one of nullable elements",
            definitions: {
                Line: union("Flags", "Labels"),
                Flags: member("Flags", { flags: field(vector(BOOLEAN), [true]) }),
                Labels: member("Labels", { labels: field(NULLABLE_STRINGS, [null]) }),
            },
            union: "Line",
            message: "a vector shorthand of Line matches Flags and Labels",
        },
        {
            name: "a scalar and an array shorthand whose elements overlap",
            definitions: {
                Line: union("Named", "Texts"),
                Named: member("Named", { name: field(STRING, "") }),
                Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
            },
            union: "Line",
            message: "a string shorthand of Line (Named) overlaps a vector shorthand (Texts)",
        },
        {
            name: "a boolean shorthand and a vector shorthand of nullable elements",
            definitions: {
                Line: union("Shown", "Labels"),
                Shown: member("Shown", { is_shown: field(BOOLEAN, true) }),
                Labels: member("Labels", { labels: field(NULLABLE_STRINGS, [null]) }),
            },
            union: "Line",
            message: "a boolean shorthand of Line (Shown) overlaps a vector shorthand (Labels)",
        },
        {
            name: "the pairs shorthand and a matrix shorthand of numbers",
            definitions: {
                Line: union("Pairs", "Grid"),
                Pairs: member("Pairs", { values: field(vector(NUMBER), [0]), colors: field(vector(STRING), ["red"]) }),
                Grid: member("Grid", { grid: field(matrix(INTEGER), [[1]]) }),
            },
            union: "Line",
            message: "the pairs shorthand of Line (Pairs) overlaps a matrix shorthand (Grid)",
        },
        {
            name: "the map shorthand and a vector shorthand",
            definitions: {
                Line: union("Colors", "Values"),
                Colors: member("Colors", {
                    names: field(vector(STRING), ["a"]),
                    colors: field(vector(STRING), ["red"]),
                }),
                Values: member("Values", { values: field(vector(NUMBER), [1]) }),
            },
            union: "Line",
            message: "the map shorthand of Line (Colors) overlaps a vector shorthand (Values)",
        },
    ];
    for (const { name, definitions, union: union_name, message } of cases) {
        it(name, () => {
            const path = `somegraphs.schema.json#/$defs/${union_name}`;
            assert.throws(
                () => load_schema(inputs_file({ Buffer: BUFFER, Index: INDEX, ...definitions })),
                (error: unknown) =>
                    error instanceof SchemaError && error.path === path && error.message === `${path}: ${message}`,
            );
        });
    }
});
