// Load the views file (`somegraphs.views.json`) into the views of the model (model.ts). The file must be valid by its
// own schema (`somegraphs.views.schema.json`), and have the version of the schema files. Each graph kind it names must
// be one of the model's. Each path must name existing fields, and every field before the last must be a struct. The
// `array` of a list of parts or of annotations must be an array of structs. The loader fails on anything else, with
// the file and the JSON path of the offending entry.
import { Ajv2020 } from "../typescript_tools.ts";
import { parse_doc, SchemaError, type SchemaFile } from "./load_schema.ts";
import type { Definition, Field, FieldType, Model, RoleView, View, ViewPath } from "./model.ts";
import { unreachable } from "./unreachable.ts";

// A view as the views file writes it, once the file is valid by its schema.
interface RawView {
    readonly view: View["view"];
    readonly doc: string;
    readonly part?: string;
    readonly roles?: Readonly<Record<string, RawRoleView>>;
    readonly [field: string]: unknown;
}

// A role view as the views file writes it.
interface RawRoleView {
    readonly view: RoleView["view"];
    readonly values: string;
    readonly configuration: string;
    readonly doc: string;
}

/**
 * Add the views of the views file to a model.
 *
 * @param model The model of the schema files, without views.
 * @param views The views file.
 * @param views_schema The schema of the views file.
 * @returns The model, with the views of each graph kind.
 * @throws {SchemaError} If the views file is invalid, or doesn't match the schema files.
 */
export function with_views(model: Model, views: SchemaFile, views_schema: SchemaFile): Model {
    check_valid(views, views_schema);
    const file = views.schema as {
        version: string;
        views: Readonly<Record<string, Readonly<Record<string, RawView>>>>;
    };
    if (file.version !== model.version) {
        throw new SchemaError(`${views.name}#/version`, `expected the version of the schema files, "${model.version}"`);
    }
    const names: ReadonlySet<string> = new Set(model.definitions.keys());
    const graph_names = new Set(model.graphs.map((graph) => graph.name));
    const views_per_graph = new Map<string, readonly View[]>();
    for (const [graph_name, raw_views] of Object.entries(file.views)) {
        const graph_path = `${views.name}#/views/${graph_name}`;
        if (!graph_names.has(graph_name)) {
            throw new SchemaError(graph_path, "not a graph kind of the schema files");
        }
        views_per_graph.set(
            graph_name,
            Object.entries(raw_views).map(([name, raw]) =>
                loaded_view(name, raw, graph_name, `${graph_path}/${name}`, names, model),
            ),
        );
    }
    return { ...model, views: views_per_graph };
}

// Fail unless the views file is valid by its schema, naming the first invalid entry.
function check_valid(views: SchemaFile, views_schema: SchemaFile): void {
    const ajv = new Ajv2020({ strict: true, keywords: ["version"] });
    const is_valid = ajv.compile(views_schema.schema as object);
    if (!is_valid(views.schema)) {
        const error = is_valid.errors?.[0];
        throw new SchemaError(
            `${views.name}#${error?.instancePath ?? ""}`,
            `invalid by ${views_schema.name}: ${error?.message ?? "unknown error"}`,
        );
    }
}

// Load one view of a graph kind, checking its paths.
function loaded_view(
    name: string,
    raw: RawView,
    graph_name: string,
    path: string,
    names: ReadonlySet<string>,
    model: Model,
): View {
    const doc = parse_doc(raw.doc, `${path}/doc`, names);
    // A path of the view, from the graph object, or from the struct `start`.
    const at = (field: string, start = graph_name): ViewPath => {
        const field_path = (raw[field] as string).split(".");
        resolved_type(model, start, field_path, `${path}/${field}`);
        return field_path;
    };
    switch (raw.view) {
        case "axis":
        case "colors":
        case "sizes":
            return {
                name,
                doc,
                view: raw.view,
                values: at("values"),
                entities: at("entities"),
                configuration: at("configuration"),
            };
        case "entities":
            return { name, doc, view: raw.view, entities: at("entities") };
        case "arrangement":
            return { name, doc, view: raw.view, arrangement: at("arrangement") };
        case "vector_data":
            return { name, doc, view: raw.view, values: at("values"), entities: at("entities") };
        case "matrix":
            return {
                name,
                doc,
                view: raw.view,
                values: at("values"),
                entities: at("entities"),
                rows: at("rows"),
                columns: at("columns"),
                configuration: at("configuration"),
            };
        case "side":
            return { name, doc, view: raw.view, data: at("data"), configuration: at("configuration") };
        case "annotations": {
            const array = at("array");
            const element = element_struct(model, graph_name, array, `${path}/array`);
            return {
                name,
                doc,
                view: raw.view,
                part: part_name(raw),
                array,
                values: at("values", element),
                entities: at("entities"),
                configuration: at("configuration", element),
            };
        }
        case "parts": {
            const array = at("array");
            const element = element_struct(model, graph_name, array, `${path}/array`);
            const entities = at("entities", element);
            const roles = Object.entries(raw.roles ?? {}).map(([role_name, role]) =>
                loaded_role(role_name, role, element, graph_name, `${path}/roles/${role_name}`, names, model),
            );
            return { name, doc, view: raw.view, part: part_name(raw), array, entities: entities.join("."), roles };
        }
        default:
            return unreachable(raw.view);
    }
}

// Load one role view of a part, checking its paths: its values from the part, and its configuration from the graph.
function loaded_role(
    name: string,
    raw: RawRoleView,
    element: string,
    graph_name: string,
    path: string,
    names: ReadonlySet<string>,
    model: Model,
): RoleView {
    const values = raw.values.split(".");
    const configuration = raw.configuration.split(".");
    resolved_type(model, element, values, `${path}/values`);
    resolved_type(model, graph_name, configuration, `${path}/configuration`);
    return { name, view: raw.view, values, configuration, doc: parse_doc(raw.doc, `${path}/doc`, names) };
}

// The name of one part of a list of parts or of annotations, which the views file's schema requires.
function part_name(raw: RawView): string {
    if (raw.part === undefined) {
        throw new Error(`internal error: the ${raw.view} view has no part`); // UNTESTED
    }
    return raw.part;
}

// The struct of the elements of the array a path leads to.
function element_struct(model: Model, start: string, path: ViewPath, json_path: string): string {
    const type = resolved_type(model, start, path, json_path);
    if (type.kind !== "array" || type.element.kind !== "struct") {
        throw new SchemaError(json_path, "not an array of structs");
    }
    return type.element.name;
}

/**
 * The names of the methods of a view in a graph class, which are the same in every language whose views are methods.
 *
 * @param view The view.
 * @returns The method which returns the view, and the method which appends a part, if any.
 */
export function view_method_names(view: View): { readonly get: string; readonly add: string | null } {
    switch (view.view) {
        case "axis":
        case "colors":
        case "sizes":
            return { get: `${view.name}_vector_fields`, add: null };
        case "entities":
            return { get: `${view.name}_entities`, add: null };
        case "arrangement":
        case "side":
            return { get: view.name, add: null };
        case "vector_data":
            return { get: `${view.name}_vector_data_fields`, add: null };
        case "matrix":
            return { get: `${view.name}_matrix_fields`, add: null };
        case "annotations":
            return { get: `${view.name}_colors_vector_fields`, add: `add_${view.part}` };
        case "parts":
            return { get: `${view.part}_part_fields`, add: `add_${view.part}` };
        default:
            return unreachable(view);
    }
}

/**
 * The name of the class of the views of the parts of a view of a list of parts.
 *
 * @param part The name of one part (e.g. `line`).
 * @returns The name of the class (e.g. `LinePartFields`).
 */
export function part_fields_name(part: string): string {
    return `${part
        .split("_")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join("")}PartFields`;
}

/**
 * The type of the field a path leads to, from a struct, without its nullability.
 *
 * @param model The model of the schema files.
 * @param start The name of the struct the path starts at.
 * @param path The path.
 * @param json_path The file and the JSON path of the path, for errors.
 * @returns The type of the last field.
 * @throws {SchemaError} Unless every field exists, and every field before the last is a struct (or a nullable one).
 */
export function resolved_type(model: Model, start: string, path: ViewPath, json_path: string): FieldType {
    let type: FieldType = { kind: "struct", name: start };
    for (const field_name of path) {
        const definition: Definition | undefined =
            type.kind === "struct" ? model.definitions.get(type.name) : undefined;
        if (definition?.kind !== "struct") {
            throw new SchemaError(json_path, `the field ${field_name} follows a field which isn't a struct`);
        }
        const field: Field | undefined = definition.fields.find((candidate) => candidate.name === field_name);
        if (field === undefined) {
            throw new SchemaError(json_path, `${definition.name} has no field ${field_name}`);
        }
        type = field.type.kind === "nullable" ? field.type.inner : field.type;
    }
    return type;
}
