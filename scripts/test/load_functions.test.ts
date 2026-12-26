import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { with_functions } from "../generator/load_functions.ts";
import { SchemaError } from "../generator/load_schema.ts";
import { GRAPH_NAME, type Model } from "../generator/model.ts";
import { type Json, real_model, real_schema_file } from "./schema_builders.ts";

// The name of the real functions file.
const FUNCTIONS = "somegraphs.functions.json";

// The model of the real schema files (or another model), with the functions of a functions file.
function model_with_functions(functions: unknown, model: Model = real_model()): Model {
    return with_functions(
        model,
        { name: FUNCTIONS, schema: functions },
        real_schema_file("somegraphs.functions.schema.json"),
    );
}

// A copy of the real functions file, changed.
function real_functions_with(
    change: (functions: Record<string, Json>, sink_types: Record<string, Json>, file: Json) => void,
): Json {
    const file = structuredClone(real_schema_file(FUNCTIONS).schema) as Json;
    change(file.functions as Record<string, Json>, file.sink_types as Record<string, Json>, file);
    return file;
}

// The parameters of a function of a functions file.
function parameters_of(functions: Record<string, Json>, name: string): Json[] {
    return (functions[name] as Json).parameters as Json[];
}

// A functions file with no sink types, and one function `f` with some parameters.
function functions_file(parameters: readonly Json[]): Json {
    const file = structuredClone(real_schema_file(FUNCTIONS).schema) as Json;
    file.sink_types = {};
    file.functions = { f: { doc: "A function.", parameters } };
    return file;
}

describe("with_functions", () => {
    it("loads the sink types and the functions", () => {
        const model = model_with_functions(real_schema_file(FUNCTIONS).schema);
        assert.equal(model.sink_types.length, 14);
        assert.deepEqual(
            model.sink_types.find((sink_type) => sink_type.name === "VectorDataSinks"),
            {
                name: "VectorDataSinks",
                doc: (model.sink_types.find((sink_type) => sink_type.name === "VectorDataSinks") ?? { doc: [] }).doc,
                members: [
                    { kind: "sink", name: "AnyContainer" },
                    { kind: "sink", name: "ConfigurationLeaf" },
                    { kind: "sink", name: "VectorDataLeaf" },
                ],
                is_or_list: true,
            },
        );
        assert.equal(model.functions.length, 20);
        const put_vector_data = model.functions.find((schema_function) => schema_function.name === "put_vector_data");
        assert.equal(put_vector_data?.changes_arguments, true);
        assert.deepEqual(
            put_vector_data.parameters.map((parameter) => [parameter.name, parameter.form, parameter.default.kind]),
            [
                ["sinks", "positional", "required"],
                ["value_per_entry", "positional", "required"],
                ["title", "keyword", "literal"],
                ["hover_title", "keyword", "computed"],
                ["hover_format", "keyword", "literal"],
                ["is_hovered", "keyword", "literal"],
            ],
        );
        const get_matrix_names_data = model.functions.find(
            (schema_function) => schema_function.name === "get_matrix_names_data",
        );
        assert.equal(get_matrix_names_data?.changes_arguments, false);
        assert.equal(get_matrix_names_data.result?.kind, "named");
    });

    const cases: { name: string; functions: Json; path: string; model?: Model }[] = [
        {
            name: "a file invalid by its schema",
            functions: real_functions_with((functions) => {
                (functions.put_vector_data as Json).color = "red";
            }),
            path: `${FUNCTIONS}#/functions/put_vector_data`,
        },
        {
            name: "another version",
            functions: real_functions_with((_functions, _sink_types, file) => {
                file.version = "0.9";
            }),
            path: `${FUNCTIONS}#/version`,
        },
        {
            name: "a sink type with the name of a definition",
            functions: real_functions_with((_functions, sink_types) => {
                sink_types.PointsGraph = { doc: "A graph.", names: ["AnySink"] };
            }),
            path: `${FUNCTIONS}#/sink_types/PointsGraph`,
        },
        {
            name: "a list of sinks before the sink type of any sink",
            functions: real_functions_with((_functions, sink_types) => {
                (sink_types.VectorDataLeaf as Json).or_list = true;
            }),
            path: `${FUNCTIONS}#/sink_types/VectorDataLeaf/or_list`,
        },
        {
            name: "a sink type naming an unknown type",
            functions: real_functions_with((_functions, sink_types) => {
                (sink_types.VectorDataLeaf as Json).names = ["Nothing"];
            }),
            path: `${FUNCTIONS}#/sink_types/VectorDataLeaf/names/0`,
        },
        {
            name: "a sink type naming a later sink type",
            functions: real_functions_with((_functions, sink_types) => {
                (sink_types.VectorDataLeaf as Json).names = ["Sinks"];
            }),
            path: `${FUNCTIONS}#/sink_types/VectorDataLeaf/names/0`,
        },
        {
            name: "two parameters of one name",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[1] as Json).name = "sinks";
            }),
            path: `${FUNCTIONS}#/functions/put_vector_data/parameters/1/name`,
        },
        {
            name: "a positional parameter after a keyword one",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[2] as Json).form = "keyword";
                (parameters_of(functions, "put_vector_data")[1] as Json).form = "keyword";
                (parameters_of(functions, "put_vector_data")[2] as Json).form = "positional";
            }),
            path: `${FUNCTIONS}#/functions/put_vector_data/parameters/2/form`,
        },
        {
            name: "a keyword callback",
            functions: real_functions_with((functions) => {
                for (const parameter of parameters_of(functions, "visit_data_sinks")) {
                    parameter.form = "keyword";
                }
            }),
            path: `${FUNCTIONS}#/functions/visit_data_sinks/parameters/0/type`,
        },
        {
            name: "a callback among several types",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "visit_data_sinks")[0] as Json).type = ["DataVisitor", "Strings"];
            }),
            path: `${FUNCTIONS}#/functions/visit_data_sinks/parameters/0/type`,
        },
        {
            name: "an unknown type",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[1] as Json).type = ["Numbers", "Nothing"];
            }),
            path: `${FUNCTIONS}#/functions/put_vector_data/parameters/1/type/1`,
        },
        {
            name: "a visitor of leaves of no sink type",
            functions: functions_file([
                { name: "visitor", form: "positional", type: "ConfigurationVisitor", doc: "A visitor." },
            ]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/type`,
        },
        {
            name: "any graph, when the schema has none",
            functions: functions_file([{ name: "graph", form: "positional", type: "Graph", doc: "A graph." }]),
            model: ((model: Model): Model => ({
                ...model,
                definitions: new Map([...model.definitions].filter(([name]) => name !== GRAPH_NAME)),
            }))(real_model()),
            path: `${FUNCTIONS}#/functions/f/parameters/0/type`,
        },
        {
            name: "a required positional parameter after one with a default",
            functions: functions_file([
                { name: "a", form: "positional", type: "Number", default: 1, doc: "A." },
                { name: "b", form: "positional", type: "Number", doc: "B." },
            ]),
            path: `${FUNCTIONS}#/functions/f/parameters/1`,
        },
        {
            name: "both a literal default and a computed one",
            functions: functions_file([
                { name: "a", form: "keyword", type: "Number", default: 1, computed: "one", doc: "A." },
            ]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/computed`,
        },
        {
            name: "a computed default of a positional parameter",
            functions: functions_file([{ name: "a", form: "positional", type: "Number", computed: "one", doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/computed`,
        },
        {
            name: "a callback with a default",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "visit_graph_parts")[0] as Json).default = null;
            }),
            path: `${FUNCTIONS}#/functions/visit_graph_parts/parameters/0/default`,
        },
        {
            name: "a null default of a parameter which isn't nullable",
            functions: functions_file([{ name: "a", form: "keyword", type: "Number", default: null, doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/default`,
        },
        {
            name: "a default which isn't a value of the parameter's type",
            functions: functions_file([{ name: "a", form: "keyword", type: "Integer", default: 1.5, doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/default`,
        },
        {
            name: "a default of an array",
            functions: functions_file([{ name: "a", form: "keyword", type: "Strings", default: "a", doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/default`,
        },
        {
            name: "a default of a graph",
            functions: functions_file([{ name: "a", form: "keyword", type: "Graph", default: 1, doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/default`,
        },
        {
            name: "a default which isn't a value of an enum",
            functions: functions_file([{ name: "a", form: "keyword", type: "LineStyle", default: "wavy", doc: "A." }]),
            path: `${FUNCTIONS}#/functions/f/parameters/0/default`,
        },
        {
            name: "a named result with the name of a definition",
            functions: real_functions_with((functions) => {
                ((functions.get_matrix_names_data as Json).result as Json).name = "PointsGraph";
            }),
            path: `${FUNCTIONS}#/functions/get_matrix_names_data/result/name`,
        },
        {
            name: "two fields of a result of one name",
            functions: real_functions_with((functions) => {
                const fields = ((functions.get_matrix_names_data as Json).result as Json).fields as Json[];
                (fields[1] as Json).name = "name_per_row";
            }),
            path: `${FUNCTIONS}#/functions/get_matrix_names_data/result/fields/1/name`,
        },
        {
            name: "a computed default referring to an unknown definition",
            functions: real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[3] as Json).computed = "the {Nothing}";
            }),
            path: `${FUNCTIONS}#/functions/put_vector_data/parameters/3/computed`,
        },
    ];
    for (const { name, functions, path, model } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => model_with_functions(functions, model),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});
