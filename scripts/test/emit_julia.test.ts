import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { julia_module } from "../generator/emit_julia.ts";
import { load_schema } from "../generator/load_schema.ts";
import {
    BUFFER,
    field,
    graph_kind,
    INDEX,
    inputs_file,
    INTEGER,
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

// The Julia module of the inputs schema with these definitions.
function julia_of(definitions: Json): string {
    return julia_module(load_schema(inputs_file(definitions)));
}

describe("julia_module emits", () => {
    const julia = julia_of({
        Index: INDEX,
        Tree: TREE,
        Buffer: BUFFER,
        Box: struct({ x0: field(NUMBER, 0) }, { description: "A box at an {Index}." }),
        ...graph_kind("Points"),
        Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] },
        PointsGraphConfiguration: member("PointsGraphConfiguration", {
            boxes: field({ type: "array", items: ref("Box") }, [{ x0: 1 }]),
            trees: field({ type: "array", items: ref("Tree") }, []),
            modes: field({ type: "array", items: ref("Mode") }, []),
            counts: field(vector(INTEGER), [1]),
            order: field(vector(ref("Index")), [0]),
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

    it("writes literal vectors which may be buffers with the default dtypes", () => {
        assert.match(julia, /counts::AbstractVector\{<:Integer\} = Int32\[1\]/);
        assert.match(julia, /order::AbstractVector\{<:Integer\} = Int32\[1\]/);
    });

    it("writes and reads buffers by the kind of their elements", () => {
        const write = 'Core.invokelatest(write_buffer, value.counts, writer, "$(path).counts", :integer)';
        assert.ok(julia.includes(`${write}::Union{Dict{String, Any}, Vector{Any}}`));
        assert.match(julia, /read_bufferable\(object\["order"\], reader, "\$\(path\)\.order", :index\)/);
    });

    it("declares scalar fields with concrete types, and checks numbers and integers", () => {
        assert.match(julia, /^ {4}x0::Float32 = 0$/m);
        assert.match(julia, /^ {8}return new\(checked_number\(x0, "Box\.x0"\)\)$/m);
        assert.match(julia, /^function Base\.setproperty!\(value::Box, name::Symbol, field_value\)$/m);
        assert.match(julia, /return setfield!\(value, :x0, checked_number\(field_value, "Box\.x0"\)\)/);
    });

    it("reads with the JSON values unspecialized, and the positional constructors", () => {
        const signature = "read_struct(::Type{Box}, @nospecialize(json), ::WireReader, path::AbstractString)::Box";
        assert.ok(julia.includes(`function ${signature}`));
        assert.match(julia, /^ {4}return Box\(read_float32\(object\["x0"\], "\$\(path\)\.x0"\)\)$/m);
    });

    it("constructs a struct with fields which may be buffers through a function barrier", () => {
        assert.match(julia, /^ {4}return Core\.invokelatest\(\n {8}PointsGraphConfiguration,$/m);
        assert.match(julia, /^ {4}\)::PointsGraphConfiguration$/m);
    });

    it("precompiles the wire forms of the default graphs and of the buffers", () => {
        assert.match(julia, /^PrecompileTools\.@compile_workload begin\n {4}precompile_wire\(PointsGraph\(\)\)$/m);
        assert.match(julia, /^ {8}reader = WireReader\(writer\.buffers, writer\.descriptions, "value"\)$/m);
        assert.match(julia, /^export precompile_wire$/m);
    });

    it("defines the version of the schema", () => {
        assert.match(julia, /^const SCHEMA_VERSION = "1\.0"$/m);
    });

    it("writes the elements of a vector of enum values as strings", () => {
        const writer = "(element_0, path_0) -> string(element_0)";
        const write = `Core.invokelatest(write_vector, String, ${writer}, value.modes, "$(path).modes")`;
        assert.ok(julia.includes(`${write}::Vector{String}`));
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
            name: "two members of a union with two array fields, the first of strings",
            definitions: {
                Buffer: BUFFER,
                Palette: union("First", "Second"),
                First: member("First", {
                    keys: field(vector(STRING), []),
                    colors: field(vector(STRING), []),
                }),
                Second: member("Second", {
                    names: field(vector(STRING), []),
                    colors: field(vector(STRING), []),
                }),
            },
            message: /a map shorthand of Palette matches First and Second/,
        },
        {
            name: "two members of a union with two array fields, the first of numbers",
            definitions: {
                Buffer: BUFFER,
                Palette: union("First", "Second"),
                First: member("First", {
                    values: field(vector(NUMBER), []),
                    colors: field(vector(STRING), []),
                }),
                Second: member("Second", {
                    values: field(vector(INTEGER), []),
                    colors: field(vector(STRING), []),
                }),
            },
            message: /a pairs shorthand of Palette matches First and Second/,
        },
    ];
    for (const { name, definitions, message } of cases) {
        it(name, () => {
            assert.throws(() => julia_of(definitions), message);
        });
    }

    it("a tree default which isn't null", () => {
        const leaf = { lefts: [], rights: [], heights: [], sizes: [], order: [0], linkage: "ward" };
        assert.throws(
            () => julia_of({ Index: INDEX, Tree: TREE, Box: struct({ tree: field(ref("Tree"), leaf) }) }),
            /a tree default must be null/,
        );
    });
});
