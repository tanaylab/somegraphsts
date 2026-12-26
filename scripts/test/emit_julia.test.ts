import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { julia_module } from "../generator/emit_julia.ts";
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
            grid: field(matrix(NUMBER), [
                [1, 2],
                [3, 4],
            ]),
            column: field(matrix(STRING), [["a"], ["b"]]),
            labels: field(array_of({ oneOf: [STRING, { type: "null" }] }), ["a"]),
            hovers: field({ oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] }, ["a", "b"]),
            cell_hovers: field({ oneOf: [array_of(array_of(NUMBER)), array_of(array_of(STRING)), ref("Buffer")] }, [
                [1, 2.5],
            ]),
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

    it("documents each field above its declaration, with the text of its item in the docstring of the struct", () => {
        const documented = julia_of({
            Size: struct({ width: { ...NUMBER, default: 1, description: "The width of the {Size}, or {null}." } }),
        });
        const text = "The width of the [`Size`](@ref), or `nothing`.";
        assert.ok(documented.includes(`\n    """\n    ${text}\n    """\n    width::Float32 = 1\n`));
        assert.ok(documented.includes(`\n  - \`width\`: ${text}\n`));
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
        assert.ok(julia.includes(`${write}::Dict{String, Any}`));
        assert.match(julia, /read_bufferable\(object\["order"\], reader, "\$\(path\)\.order", :index\)/);
    });

    it("writes literal matrices with the default dtypes, as rows or as a single column", () => {
        assert.match(julia, /grid::AbstractMatrix\{<:Real\} = Int32\[1 2; 3 4\]/);
        assert.match(julia, /column::AbstractMatrix\{<:AbstractString\} = String\["a"; "b";;\]/);
    });

    it("writes and reads matrices as buffers", () => {
        const write = 'Core.invokelatest(write_buffer, value.grid, writer, "$(path).grid", :number)';
        assert.ok(julia.includes(`${write}::Dict{String, Any}`));
        assert.match(julia, /read_bufferable_matrix\(object\["column"\], reader, "\$\(path\)\.column", :string\)/);
    });

    it("declares numbers or strings as either numbers or strings, with literals by their first element", () => {
        const vector_type = "Union{AbstractVector{<:Real}, AbstractVector{<:AbstractString}}";
        assert.ok(julia.includes(`hovers::${vector_type} = String["a", "b"]`));
        const matrix_type = "Union{AbstractMatrix{<:Real}, AbstractMatrix{<:AbstractString}}";
        assert.ok(julia.includes(`cell_hovers::${matrix_type} = Float32[1 2.5]`));
    });

    it("writes and reads numbers or strings as buffers, and converts categorical values to strings", () => {
        const write = 'Core.invokelatest(write_buffer, value.hovers, writer, "$(path).hovers", :number_or_string)';
        assert.ok(julia.includes(`${write}::Dict{String, Any}`));
        const read = 'read_bufferable_matrix(object["cell_hovers"], reader, "$(path).cell_hovers", :number_or_string)';
        assert.ok(julia.includes(read));
        assert.ok(julia.includes("checked_strings(hovers)"));
    });

    it("writes and reads arrays of scalars which may not be buffers as non-empty", () => {
        assert.match(julia, /Core\.invokelatest\(\n? *write_scalars,/);
        assert.match(julia, /read_scalars\(\n? *Union\{Nothing, String\},/);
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

    it("constructs a struct with fields which may be buffers through a barrier, which the linter skips", () => {
        assert.match(julia, /^ {4}return Core\.invokelatest\( {2}# NOLINT\n {8}PointsGraphConfiguration,$/m);
        assert.match(julia, /^ {4}\)::PointsGraphConfiguration$/m);
    });

    it("constructs a graph kind by its positional constructor, which the linter skips", () => {
        assert.match(julia, /^function PointsGraph\(; data = PointsGraphData\(\), .*\)::PointsGraph$/m);
        assert.match(julia, /^ {4}return PointsGraph\(data, configuration\) {2}# NOLINT$/m);
        assert.match(julia, /^ {4}return PointsGraph\( {2}# NOLINT\n {8}read_struct\(PointsGraphData, /m);
    });

    it("imports with no linter comments", () => {
        assert.match(julia, /^import Clustering\.Hclust\nimport JSON$/m);
        assert.doesNotMatch(julia, /^import .*NOLINT/m);
    });

    it("defines the cases of its workload in a submodule, with no workload of its own", () => {
        assert.match(julia, /^module Workloads\n\nimport \.\.SomeGraphsSchema$/m);
        assert.match(julia, /^ {4}"points_graph" => \(\) -> SomeGraphsSchema\.points_graph\(\),$/m);
        const configuration = "SomeGraphsSchema.PointsGraphConfiguration";
        assert.ok(julia.includes(`\n    "vector_int64_index" => () -> ${configuration}(; order = [1, 2]),\n`));
        assert.match(julia, /^ {4}"vector_int64" => \(\) -> SomeGraphsSchema\.\w+\(; \w+ = \[1, 2\]\),$/m);
        assert.ok(julia.includes(`\n    "matrix_float32" => () -> ${configuration}(; grid = Float32[1 2; 3 4]),\n`));
        assert.ok(
            julia.includes(
                `\n    "matrix_string_values" => () -> ${configuration}(; cell_hovers = ["a" "b"; "c" "d"]),\n`,
            ),
        );
        assert.doesNotMatch(julia, /"vector_bool"/);
        assert.doesNotMatch(julia, /^import PrecompileTools|^PrecompileTools\.@compile_workload/m);
        assert.match(julia, /^export precompile_wire$/m);
    });

    it("puts each vector of the workload in the first struct which may hold it, preferring exact elements", () => {
        const choices = julia_of({
            Buffer: BUFFER,
            Required: struct(
                { values: field(vector(NUMBER), [1]), size: { ...NUMBER, description: "A field." } },
                { required: ["size"] },
            ),
            Mixed: struct({ hovers: field({ oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer")] }, ["a"]) }),
            Plain: struct({ values: field(vector(NUMBER), [1]) }),
        });
        assert.ok(
            choices.includes(`\n    "vector_float32" => () -> SomeGraphsSchema.Plain(; values = Float32[1, 2]),\n`),
        );
        assert.ok(
            choices.includes(`\n    "vector_string_values" => () -> SomeGraphsSchema.Mixed(; hovers = ["a", "b"]),\n`),
        );
        assert.doesNotMatch(choices, /SomeGraphsSchema\.Required\(/);
        assert.match(
            julia_of({ Box: struct({ x0: field(NUMBER, 0) }) }),
            /^const VALUES = Pair\{String, Function\}\[\]$/m,
        );
    });

    it("defines the version of the schema", () => {
        assert.match(julia, /^const SCHEMA_VERSION = "1\.0"$/m);
    });

    it("exports the setter of the driver", () => {
        assert.match(julia, /^export set_driver$/m);
    });

    it("defines and exports the default base paths and the file suffixes, if the schema has graph kinds", () => {
        const graphs = julia_of({
            ...graph_kind("Points"),
            ...graph_kind("SeriesBars"),
            Data: union("PointsGraphData", "SeriesBarsGraphData"),
            Configuration: union("PointsGraphConfiguration", "SeriesBarsGraphConfiguration"),
        });
        const table = 'Dict{String, String}("PointsGraph" => "points", "SeriesBarsGraph" => "series_bars")';
        assert.ok(graphs.includes(`\nconst DEFAULT_BASE_PATHS = ${table}\n`));
        assert.match(graphs, /^export DEFAULT_BASE_PATHS$/m);
        assert.doesNotMatch(julia_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /DEFAULT_BASE_PATHS/);
        const suffixes =
            'Dict{String, String}("PngFormat" => ".png", "SvgFormat" => ".svg", "PdfFormat" => ".pdf", ' +
            '"HtmlFormat" => ".html", "StandaloneHtmlFormat" => ".standalone.html")';
        assert.ok(graphs.includes(`\nconst FILE_SUFFIXES = ${suffixes}\n`));
        assert.match(graphs, /^export FILE_SUFFIXES$/m);
        assert.doesNotMatch(julia_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /FILE_SUFFIXES/);
    });

    it("defines and exports the builder of each graph kind, typing each keyword which it doesn't convert", () => {
        const graphs = julia_of({
            ...graph_kind("Points"),
            PointsGraphData: member("PointsGraphData", { x: field(NUMBER, 0) }),
            Data: union("PointsGraphData"),
            Configuration: union("PointsGraphConfiguration"),
        });
        const builder = [
            '"""',
            "    points_graph(; x::Real, configuration::PointsGraphConfiguration)::PointsGraph",
            "",
            "A [`PointsGraph`](@ref) of the fields of its [`PointsGraphData`](@ref), and its " +
                "[`PointsGraphConfiguration`](@ref). A",
            "field which isn't given has its default.",
            '"""',
            "function points_graph(; x::Real = 0, configuration = PointsGraphConfiguration())::PointsGraph",
            "    return PointsGraph(; data = PointsGraphData(; x), configuration)",
            "end",
        ].join("\n");
        assert.ok(graphs.includes(builder));
        assert.match(graphs, /^export points_graph$/m);
        assert.doesNotMatch(julia_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /^function \w+_graph\(/m);
    });

    it("writes the elements of a vector of enum values as strings", () => {
        const writer = "(element_0, path_0) -> string(element_0)";
        const write = `Core.invokelatest(write_vector, String, ${writer}, value.modes, "$(path).modes")`;
        assert.ok(julia.includes(`${write}::Vector{String}`));
    });

    it("declares an enum on one line, or in a block with a value per line if that line is too long", () => {
        assert.match(julia, /^ {4}@enum Mode fast slow$/m);
        assert.match(julia, /^@enum Mode fast slow$/m);
        const values = Array.from({ length: 8 }, (_, index) => `LongValueNumber${String(index)}`);
        const long = julia_of({ Style: { description: "A style.", type: "string", enum: values } });
        assert.ok(long.includes(`\n    @enum Style begin\n        ${values.join("\n        ")}\n    end\n`));
        assert.ok(long.includes(`\n@enum Style begin\n    ${values.join("\n    ")}\nend\n`));
    });

    it("converts arrays into the members of their unions, also as the elements of vectors of a union", () => {
        const shorthands = julia_of({
            Index: INDEX,
            Buffer: BUFFER,
            Line: union("Texts", "Order", "Grid", "Titled"),
            Texts: member("Texts", { texts: field(vector(STRING), ["a"]) }),
            Order: member("Order", { order: field(vector(ref("Index")), [0]) }),
            Grid: member("Grid", { cells: field(matrix(NUMBER), [[1]]) }),
            Titled: member("Titled", { values: field(vector(NUMBER), [1]), title: field(STRING, "") }),
            Lines: struct({
                lines: field({ type: "array", items: ref("Line") }, []),
                maybe_lines: field({ oneOf: [{ type: "array", items: ref("Line") }, { type: "null" }] }, null),
            }),
        });
        const conversion = (argument: string, result: string) =>
            new RegExp(
                "^Base\\.@nospecializeinfer function Base\\.convert\\(\\n? *::Type\\{Line\\},\\n? *" +
                    `@nospecialize\\(value::${argument}\\),?\\n?\\)::${result}$`,
                "m",
            );
        assert.match(shorthands, conversion("AbstractVector\\{<:AbstractString\\}", "Texts"));
        const categorical = "CategoricalArrays\\.CategoricalVector\\{<:Union\\{Missing, AbstractString\\}\\}";
        assert.match(shorthands, conversion(categorical, "Texts"));
        assert.match(shorthands, conversion("AbstractVector\\{<:Integer\\}", "Order"));
        assert.match(shorthands, conversion("AbstractMatrix\\{<:Real\\}", "Grid"));
        assert.doesNotMatch(shorthands, /CategoricalMatrix|::Type\{Line\}.*::Titled$/m);
        assert.match(shorthands, /^ {4}return Grid\(; cells = value\)$/m);
        assert.match(shorthands, /^ {12}checked_elements\(Line, lines\),$/m);
        assert.ok(shorthands.includes("(maybe_lines === nothing ? nothing : checked_elements(Line, maybe_lines))"));
        const setter = "convert(fieldtype(Lines, :lines), checked_elements(Line, field_value))";
        assert.ok(shorthands.includes(setter));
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
    ];
    for (const { name, definitions, message } of cases) {
        it(name, () => {
            assert.throws(() => julia_of(definitions), message);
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
            () => julia_module(load_schema(inputs_file({ Buffer: BUFFER }), outputs)),
            /a matrix which can't be sent as a buffer/,
        );
    });

    it("a tree default which isn't null", () => {
        const leaf = { lefts: [], rights: [], heights: [], sizes: [], order: [0], linkage: "ward" };
        assert.throws(
            () => julia_of({ Index: INDEX, Tree: TREE, Box: struct({ tree: field(ref("Tree"), leaf) }) }),
            /a tree default must be null/,
        );
    });
});

describe("julia_module of views", () => {
    // The Julia module of the real schema files, with a changed copy of the real views file.
    function julia_with_views(change: Parameters<typeof real_views_with>[0]): string {
        return julia_module(real_model_with_views(real_views_with(change)));
    }

    const julia = julia_with_views(() => {
        // The real views.
    });

    it("the views and their exported names, only when the schema has views", () => {
        assert.match(julia, /^struct VectorFields\{Configuration\} <: AbstractFields$/m);
        assert.match(julia, /^export VectorFields$/m);
        assert.match(julia, /^export side_placement$/m);
        assert.doesNotMatch(julia, /^export (entities_field|part_role_fields)$/m);
        assert.doesNotMatch(julia_of({ Box: struct({ x0: field(NUMBER, 0) }) }), /VectorFields|side_placement/);
    });

    it("a documented function per view of each graph kind, which the module exports", () => {
        assert.match(julia, /^function x_axis_vector_fields\(graph::PointsGraph\)::AxisVectorFields$/m);
        assert.match(julia, /^function x_axis_vector_fields\(graph::LineGraph\)::AxisVectorFields$/m);
        assert.match(julia, /^ {4}x_axis_vector_fields\(graph::PointsGraph\)::AxisVectorFields\n\nThe X coordinates/m);
        assert.match(julia, /^export x_axis_vector_fields$/m);
        assert.match(julia, /^function points_colors_vector_fields\(graph::PointsGraph\)::ColorsVectorFields$/m);
        assert.match(julia, /^ {8}ColorsConfigurationFields\(graph\.configuration\.points\.colors\),$/m);
        assert.match(julia, /^function points_entities\(graph::PointsGraph\)::VectorEntitiesData$/m);
        assert.match(julia, /^function rows_arrangement\(graph::HeatmapGraph\)::ArrangementData$/m);
        assert.match(julia, /^function rows_groups_vector_data_fields\(graph::HeatmapGraph\)::VectorDataFields$/m);
        assert.match(julia, /^function entries_matrix_fields\(graph::HeatmapGraph\)::MatrixFields$/m);
        assert.match(julia, /^ {4}return HeatmapSide\(graph, true\)$/m);
        assert.match(julia, /^ {4}return HeatmapSide\(graph, false\)$/m);
    });

    it("the views of the annotations, and the functions which append them and return their indices", () => {
        const get = "rows_annotations_colors_vector_fields(graph::HeatmapGraph; index::Integer)::ColorsVectorFields";
        assert.ok(
            julia.includes(
                `\nfunction ${get}\n    rows_annotation::AnnotationData = ` +
                    `part_at(graph.data.rows.annotations, index, "HeatmapGraph.data.rows.annotations")\n`,
            ),
        );
        const add =
            "add_rows_annotation!(graph::HeatmapGraph, rows_annotation::AnnotationData = AnnotationData())::Int";
        assert.ok(julia.includes(`\nfunction ${add}\n`));
        assert.ok(julia.includes("\n    add_rows_annotation!(graph::HeatmapGraph, [rows_annotation::AnnotationData"));
        assert.match(julia, /^export add_rows_annotation!$/m);
    });

    it("the views of the parts, their entities and roles, and the functions which append them", () => {
        const part = "PartFields{LinesGraph, LineData}";
        assert.match(
            julia,
            /^function line_part_fields\(graph::LinesGraph; index::Integer\)::PartFields\{LinesGraph, LineData\}$/m,
        );
        assert.ok(julia.includes(`\nfunction add_line!(graph::LinesGraph, line::LineData = LineData())::${part}\n`));
        assert.match(julia, /^export add_line!$/m);
        assert.ok(julia.includes(`\nfunction entities_field(::${part})::Symbol\n    return :points\nend\n`));
        assert.ok(julia.includes(`\nfunction part_role_fields(part::${part}, ::Val{:y})::AxisVectorFields\n`));
        assert.ok(julia.includes("AxisConfigurationFields(part.graph.configuration.y_axis)"));
    });

    const cases: { name: string; change: Parameters<typeof real_views_with>[0]; message: RegExp }[] = [
        {
            name: "a side view which isn't the rows or the columns",
            change: (views) => {
                (views.HeatmapGraph?.rows_side as Json).configuration = "configuration.columns";
            },
            message: /cannot generate Julia: the side view HeatmapGraph\.rows_side isn't the rows or the columns/,
        },
        {
            name: "a role of a part which isn't an axis role",
            change: (views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).view = "colors";
            },
            message: /cannot generate Julia: the role LinesGraph\.lines\.x isn't an axis role named x, y, values/,
        },
    ];
    for (const { name, change, message } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(() => julia_with_views(change), message);
        });
    }
});
