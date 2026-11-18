import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { julia_module } from "../generator/emit_julia.ts";
import { load_schema } from "../generator/load_schema.ts";

type Json = Record<string, unknown>;

const NUMBER = { type: "number" };
const STRING = { type: "string" };

function ref(name: string): Json {
    return { $ref: `#/$defs/${name}` };
}

function struct(properties: Json, extra: Json = {}): Json {
    return { description: "A struct.", type: "object", additionalProperties: false, properties, ...extra };
}

function member(name: string, properties: Json = {}): Json {
    return struct({ kind: { const: name }, ...properties }, { required: ["kind"] });
}

function field(type: Json, default_value: unknown): Json {
    return { ...type, default: default_value, description: "A field." };
}

function union(...members: string[]): Json {
    return { description: "A union.", oneOf: members.map(ref) };
}

// A graph kind `{name}Graph`, with its data and configuration (which are members of `data_union` and
// `configuration_union`).
function graph_kind(name: string): Json {
    return {
        [`${name}Graph`]: struct({
            data: field(ref(`${name}GraphData`), { kind: `${name}GraphData` }),
            configuration: field(ref(`${name}GraphConfiguration`), { kind: `${name}GraphConfiguration` }),
        }),
        [`${name}GraphData`]: member(`${name}GraphData`),
        [`${name}GraphConfiguration`]: member(`${name}GraphConfiguration`),
    };
}

// The Julia module of the inputs schema with these definitions.
function julia_of(definitions: Json): string {
    const schema = { $schema: "https://json-schema.org/draft/2020-12/schema", $defs: definitions };
    return julia_module(load_schema({ name: "somegraphs.schema.json", schema }));
}

describe("julia_module emits", () => {
    const julia = julia_of({
        Index: { description: "An index.", type: "integer", minimum: 0 },
        Tree: {
            description: "A tree.",
            type: "object",
            additionalProperties: false,
            required: ["lefts", "rights", "heights", "sizes", "order", "linkage"],
            properties: {
                lefts: { type: "array", items: { type: "integer", minimum: 0 }, description: "Nodes." },
                rights: { type: "array", items: { type: "integer", minimum: 0 }, description: "Nodes." },
                heights: { type: "array", items: NUMBER, description: "Heights." },
                sizes: { type: "array", items: { type: "integer", minimum: 2 }, description: "Sizes." },
                order: { type: "array", items: ref("Index"), description: "The order." },
                linkage: { type: "string", description: "The linkage." },
            },
        },
        Box: struct({ x0: field(NUMBER, 0) }, { description: "A box at an {Index}." }),
        ...graph_kind("Points"),
        PointsGraphConfiguration: member("PointsGraphConfiguration", {
            boxes: field({ type: "array", items: ref("Box") }, [{ x0: 1 }]),
            trees: field({ type: "array", items: ref("Tree") }, []),
        }),
        Data: union("PointsGraphData"),
        Configuration: union("PointsGraphConfiguration"),
    });

    it("exports Graph when the schema has no union of the graph kinds", () => {
        assert.match(julia, /^export Graph$/m);
    });

    it("documents an index as an integer", () => {
        assert.match(julia, /A box at an `Integer`\./);
    });

    it("writes literal vectors of structs and of trees", () => {
        assert.match(julia, /boxes::AbstractVector\{<:Box\} = Box\[Box\(; x0 = 1\)\]/);
        assert.match(julia, /trees::AbstractVector\{<:Hclust\} = Hclust\[\]/);
    });
});

describe("julia_module rejects", () => {
    const cases: { name: string; definitions: Json; message: RegExp }[] = [
        {
            name: "a definition named Graph which isn't a union",
            definitions: { Graph: { description: "A graph.", type: "string", enum: ["points"] } },
            message: /Graph is the name of the parametric graph type/,
        },
        {
            name: "a union named Graph without graph kinds",
            definitions: { Graph: union("Box"), Box: member("Box") },
            message: /the union Graph has no graph kinds/,
        },
        {
            name: "graph kinds whose data aren't union members",
            definitions: {
                PointsGraph: struct({
                    data: field(ref("PointsGraphData"), {}),
                    configuration: field(ref("PointsGraphConfiguration"), {}),
                }),
                PointsGraphData: struct({}),
                PointsGraphConfiguration: struct({}),
            },
            message: /the data and the configuration of a graph kind must be union members/,
        },
        {
            name: "graph kinds whose data are members of different unions",
            definitions: {
                ...graph_kind("Points"),
                ...graph_kind("Bars"),
                Data: union("PointsGraphData"),
                OtherData: union("BarsGraphData"),
                Configuration: union("PointsGraphConfiguration", "BarsGraphConfiguration"),
            },
            message: /the data of all the graph kinds must be members of one union/,
        },
        {
            name: "graph kinds whose configurations are members of different unions",
            definitions: {
                ...graph_kind("Points"),
                ...graph_kind("Bars"),
                Data: union("PointsGraphData", "BarsGraphData"),
                Configuration: union("PointsGraphConfiguration"),
                OtherConfiguration: union("BarsGraphConfiguration"),
            },
            message: /the configurations of all the graph kinds must be members of one union/,
        },
        {
            name: "a graph kind in a union which isn't Graph",
            definitions: {
                ...graph_kind("Points"),
                PointsGraph: member("PointsGraph", {
                    data: field(ref("PointsGraphData"), { kind: "PointsGraphData" }),
                    configuration: field(ref("PointsGraphConfiguration"), { kind: "PointsGraphConfiguration" }),
                }),
                Plots: union("PointsGraph"),
                Data: union("PointsGraphData"),
                Configuration: union("PointsGraphConfiguration"),
            },
            message: /the graph kind PointsGraph is a member of Plots/,
        },
        {
            name: "a union named Graph which has a parent",
            definitions: {
                ...graph_kind("Points"),
                PointsGraph: member("PointsGraph", {
                    data: field(ref("PointsGraphData"), { kind: "PointsGraphData" }),
                    configuration: field(ref("PointsGraphConfiguration"), { kind: "PointsGraphConfiguration" }),
                }),
                Graph: union("PointsGraph"),
                Anything: union("Graph"),
                Data: union("PointsGraphData"),
                Configuration: union("PointsGraphConfiguration"),
            },
            message: /the union Graph must have exactly the graph kinds as members/,
        },
        {
            name: "a definition taking a name of the module",
            definitions: { Maybe: struct({}) },
            message: /the definition Maybe has the same name as the module's own Maybe/,
        },
        {
            name: "a field named by a keyword",
            definitions: { Box: struct({ end: field(NUMBER, 0) }) },
            message: /the field Box\.end is a keyword/,
        },
        {
            name: "an enum value which isn't an identifier",
            definitions: { Mode: { description: "A mode.", type: "string", enum: ["very fast"] } },
            message: /the value very fast of the enum Mode isn't a Julia identifier/,
        },
        {
            name: "an enum value which is a keyword",
            definitions: { Mode: { description: "A mode.", type: "string", enum: ["end"] } },
            message: /the value end of the enum Mode isn't a Julia identifier/,
        },
        {
            name: "an enum value which is the name of a type",
            definitions: { Mode: { description: "A mode.", type: "string", enum: ["Box"] }, Box: struct({}) },
            message: /the definition Box has the same name as the value Box of the enum Mode/,
        },
        {
            name: "a struct which contains itself",
            definitions: {
                Outer: struct({ next: field({ oneOf: [ref("Inner"), { type: "null" }] }, null) }),
                Inner: struct({ previous: field({ oneOf: [ref("Outer"), { type: "null" }] }, null) }),
            },
            message: /the struct (Outer|Inner) contains itself/,
        },
        {
            name: "two members of a union with a single string field",
            definitions: {
                Palette: union("Named", "Other"),
                Named: member("Named", { name: field(STRING, "") }),
                Other: member("Other", { other: field(STRING, "") }),
            },
            message: /a string shorthand of Palette matches Named and Other/,
        },
        {
            name: "two members of a union with two array fields",
            definitions: {
                Palette: union("First", "Second"),
                First: member("First", {
                    keys: field({ type: "array", items: STRING }, []),
                    colors: field({ type: "array", items: STRING }, []),
                }),
                Second: member("Second", {
                    values: field({ type: "array", items: NUMBER }, []),
                    colors: field({ type: "array", items: STRING }, []),
                }),
            },
            message: /a map shorthand of Palette matches First and Second/,
        },
    ];
    for (const { name, definitions, message } of cases) {
        it(name, () => {
            assert.throws(() => julia_of(definitions), message);
        });
    }

    it("a tree default which isn't null", () => {
        const counters = { type: "array", items: { type: "integer", minimum: 0 }, description: "Nodes." };
        const tree = {
            description: "A tree.",
            type: "object",
            additionalProperties: false,
            required: ["lefts", "rights", "heights", "sizes", "order", "linkage"],
            properties: {
                lefts: counters,
                rights: counters,
                heights: { type: "array", items: NUMBER, description: "Heights." },
                sizes: { type: "array", items: { type: "integer", minimum: 2 }, description: "Sizes." },
                order: { type: "array", items: ref("Index"), description: "The order." },
                linkage: { type: "string", description: "The linkage." },
            },
        };
        const leaf = { lefts: [], rights: [], heights: [], sizes: [], order: [0], linkage: "ward" };
        assert.throws(
            () =>
                julia_of({
                    Index: { description: "An index.", type: "integer", minimum: 0 },
                    Tree: tree,
                    Box: struct({ tree: field(ref("Tree"), leaf) }),
                }),
            /a tree default must be null/,
        );
    });
});
