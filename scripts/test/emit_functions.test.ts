import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { julia_module } from "../generator/emit_julia.ts";
import { python_module } from "../generator/emit_python.ts";
import { typescript_types } from "../generator/emit_typescript.ts";
import { with_functions } from "../generator/load_functions.ts";
import type { Model } from "../generator/model.ts";
import { type Json, real_model, real_model_with_views, real_schema_file, real_views_with } from "./schema_builders.ts";

// The name of the real functions file.
const FUNCTIONS = "somegraphs.functions.json";

// A copy of the real functions file, changed.
function real_functions_with(
    change: (functions: Record<string, Json>, sink_types: Record<string, Json>) => void,
): Json {
    const file = structuredClone(real_schema_file(FUNCTIONS).schema) as Json;
    change(file.functions as Record<string, Json>, file.sink_types as Record<string, Json>);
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

// The real schema files with their views (or with none), and a functions file (by default, the real one).
function model_of(functions: Json = real_schema_file(FUNCTIONS).schema as Json, has_views = true): Model {
    const model = has_views ? real_model_with_views(real_views_with(() => undefined)) : real_model();
    return with_functions(
        model,
        { name: FUNCTIONS, schema: functions },
        real_schema_file("somegraphs.functions.schema.json"),
    );
}

// The TypeScript module of a model.
function typescript_of(model: Model): string {
    return typescript_types(
        model,
        "./schema_support.ts",
        "./wire.ts",
        "./views.ts",
        "./flip_axes.ts",
        "./graph_operations.ts",
    );
}

describe("the fronts of the real files", () => {
    const model = model_of();

    it("check a side of a heatmap by its class in each language", () => {
        assert.match(
            julia_module(model),
            /^function copy_entities!\(; destination::VectorDataSinks, source::HeatmapSide\)/m,
        );
        assert.match(python_module(model), /source=_check_instance\(HeatmapSide\)\(source, "copy_entities\.source"\)/);
        assert.match(typescript_of(model), /check_instance\(options\.source, "copy_entities\.source", HeatmapSide, /);
    });

    it("pass a computed default to the TypeScript body only when it is given", () => {
        assert.match(typescript_of(model), /\.\.\.\(options\.hover_title === undefined \? \{\} : \{ hover_title: /);
    });

    it("type the sinks of a vector's configuration fields in TypeScript", () => {
        assert.match(typescript_of(model), /VectorFields<VectorConfigurationFields>/);
    });

    it("check a side of a heatmap which may be null in TypeScript", () => {
        const nullable = model_of(
            real_functions_with((functions) => {
                (parameters_of(functions, "copy_side")[0] as Json).nullable = true;
            }),
        );
        assert.match(typescript_of(nullable), /check_maybe\(options\.destination, "copy_side\.destination", /);
    });
});

describe("the fronts reject", () => {
    it("a parameter named by a Julia keyword", () => {
        const model = model_of(
            real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[2] as Json).name = "end";
            }),
        );
        assert.throws(() => julia_module(model), /the parameter put_vector_data\.end is a keyword/);
    });

    it("a parameter with the name of a local of the Julia front", () => {
        const model = model_of(
            real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[2] as Json).name = "computed";
            }),
        );
        assert.throws(() => julia_module(model), /the parameter put_vector_data\.computed has the name of a local/);
    });

    it("a field of a named result named by a Julia keyword", () => {
        const model = model_of(
            real_functions_with((functions) => {
                const fields = ((functions.get_matrix_names_data as Json).result as Json).fields as Json[];
                (fields[0] as Json).name = "end";
            }),
        );
        assert.throws(() => julia_module(model), /the field MatrixNames\.end is a keyword/);
    });

    it("a sink type naming a view, when the schema has no views", () => {
        const model = model_of(
            real_functions_with((functions) => {
                for (const name of Object.keys(functions)) {
                    if (name !== "put_vector_data") {
                        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the other functions go.
                        delete functions[name];
                    }
                }
            }),
            false,
        );
        assert.throws(() => julia_module(model), /the sink type \w+ names the view \w+, but the schema has no views/);
        assert.throws(() => python_module(model), /the sink type \w+ names the view \w+, but the schema has no views/);
    });

    it("a side of a heatmap, when the schema has no views", () => {
        const model = model_of(
            functions_file([{ name: "side", form: "positional", type: "HeatmapSide", doc: "A side." }]),
            false,
        );
        assert.throws(() => julia_module(model), /f\.side takes a HeatmapSide, but the schema has no views/);
        assert.throws(() => python_module(model), /f\.side takes a HeatmapSide, but the schema has no views/);
    });

    it("a type of the functions with the name of the Python module's own", () => {
        const model = model_of(
            real_functions_with((_functions, sink_types) => {
                sink_types.SchemaStruct = { doc: "A clash.", names: ["AnySink"] };
            }),
        );
        assert.throws(() => python_module(model), /the type SchemaStruct of the functions has the name of the module/);
    });

    it("a function with the name of the Python module's own", () => {
        const model = model_of(
            real_functions_with((functions) => {
                functions.points_graph = functions.put_vector_data as Json;
            }),
        );
        assert.throws(() => python_module(model), /the function points_graph has the name of the module's own/);
    });

    it("a callback which may be null, in TypeScript", () => {
        const model = model_of(
            real_functions_with((functions) => {
                (parameters_of(functions, "visit_data_sinks")[0] as Json).nullable = true;
            }),
        );
        assert.throws(() => typescript_of(model), /visit_data_sinks\.visitor is a callback which may be null/);
    });

    it("a combination of types which no field takes", () => {
        const model = model_of(
            real_functions_with((functions) => {
                (parameters_of(functions, "put_vector_data")[1] as Json).type = ["Numbers", "Integer"];
            }),
        );
        assert.throws(
            () => julia_module(model),
            /put_vector_data!\.value_per_entry takes Numbers or Integer, which no check has/,
        );
    });
});
