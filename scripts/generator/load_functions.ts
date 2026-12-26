// Load the functions file (`somegraphs.functions.json`) into the sink types and the functions of the model (model.ts).
// The file must be valid by its own schema (`somegraphs.functions.schema.json`), and have the version of the schema
// files. A sink type names only structs of the inputs, types of the views' code, and sink types before it. A function
// names only known types, has its positional parameters before its keyword ones, takes a callback only positionally,
// and has literal defaults which fit their parameters. The loader fails on anything else, with the file and the JSON
// path of the offending entry.
import { Ajv2020 } from "../typescript_tools.ts";
import { parse_doc, SchemaError, type SchemaFile } from "./load_schema.ts";
import {
    ANY_SINK_NAME,
    type FunctionDefault,
    type FunctionResult,
    type FunctionType,
    type FunctionValue,
    GRAPH_NAME,
    HEATMAP_SIDE_NAME,
    type JsonValue,
    type Model,
    PLAIN_TYPES,
    type PlainType,
    type SchemaFunction,
    type SinkMember,
    type SinkType,
    TREE_NAME,
    VIEW_TYPES,
    type ViewType,
    VISITOR_LEAVES,
    VISITOR_TYPES,
} from "./model.ts";

// A sink type as the functions file writes it, once the file is valid by its schema.
interface RawSinkType {
    readonly doc: string;
    readonly names: readonly string[];
    readonly or_list?: boolean;
}

// A value as the functions file writes it, once the file is valid by its schema.
interface RawValue {
    readonly type: string | readonly string[];
    readonly nullable?: boolean;
    readonly doc: string;
}

// A parameter as the functions file writes it, once the file is valid by its schema.
interface RawParameter extends RawValue {
    readonly name: string;
    readonly form: "positional" | "keyword";
    readonly default?: JsonValue;
    readonly computed?: string;
}

// A result as the functions file writes it, once the file is valid by its schema.
type RawResult =
    | RawValue
    | {
          readonly name: string;
          readonly doc: string;
          readonly fields: readonly (RawValue & { readonly name: string })[];
      };

// A function as the functions file writes it, once the file is valid by its schema.
interface RawFunction {
    readonly doc: string;
    readonly changes_arguments?: boolean;
    readonly parameters: readonly RawParameter[];
    readonly result?: RawResult;
}

/**
 * Add the sink types and the functions of the functions file to a model.
 *
 * @param model The model of the schema files.
 * @param functions The functions file.
 * @param functions_schema The schema of the functions file.
 * @returns The model, with the sink types and the functions.
 * @throws {SchemaError} If the functions file is invalid, or doesn't match the schema files.
 */
export function with_functions(model: Model, functions: SchemaFile, functions_schema: SchemaFile): Model {
    check_valid(functions, functions_schema);
    const file = functions.schema as {
        version: string;
        sink_types: Readonly<Record<string, RawSinkType>>;
        functions: Readonly<Record<string, RawFunction>>;
    };
    if (file.version !== model.version) {
        throw new SchemaError(
            `${functions.name}#/version`,
            `expected the version of the schema files, "${model.version}"`,
        );
    }
    const names: ReadonlySet<string> = new Set(model.definitions.keys());
    const sink_types: SinkType[] = [];
    for (const [name, raw] of Object.entries(file.sink_types)) {
        const path = `${functions.name}#/sink_types/${name}`;
        if (model.definitions.has(name) || name === TREE_NAME || is_reserved_name(name)) {
            throw new SchemaError(path, "the name of a definition, a view type or a plain type");
        }
        if (raw.or_list === true && !sink_types.some((sink_type) => sink_type.name === ANY_SINK_NAME)) {
            throw new SchemaError(`${path}/or_list`, `a list of sinks before the sink type ${ANY_SINK_NAME}`);
        }
        sink_types.push({
            name,
            doc: parse_doc(raw.doc, `${path}/doc`, names),
            members: raw.names.map((member, index) =>
                sink_member(member, `${path}/names/${String(index)}`, model, sink_types),
            ),
            is_or_list: raw.or_list ?? false,
        });
    }
    const sink_names: ReadonlySet<string> = new Set(sink_types.map((sink_type) => sink_type.name));
    const context = { model, names, sink_names };
    return {
        ...model,
        sink_types,
        functions: Object.entries(file.functions).map(([name, raw]) =>
            loaded_function(name, raw, `${functions.name}#/functions/${name}`, context),
        ),
    };
}

// What the loading of a function needs: the model, the names a doc may refer to, and the names of the sink types.
interface Context {
    readonly model: Model;
    readonly names: ReadonlySet<string>;
    readonly sink_names: ReadonlySet<string>;
}

// Fail unless the functions file is valid by its schema, naming the first invalid entry.
function check_valid(functions: SchemaFile, functions_schema: SchemaFile): void {
    const ajv = new Ajv2020({ strict: true, keywords: ["version"] });
    const is_valid = ajv.compile(functions_schema.schema as object);
    if (!is_valid(functions.schema)) {
        const error = is_valid.errors?.[0];
        throw new SchemaError(
            `${functions.name}#${error?.instancePath ?? ""}`,
            `invalid by ${functions_schema.name}: ${error?.message ?? "unknown error"}`,
        );
    }
}

// Whether a name is that of a view type, of a plain type, or of a graph.
function is_reserved_name(name: string): boolean {
    return (
        (VIEW_TYPES as readonly string[]).includes(name) ||
        (PLAIN_TYPES as readonly string[]).includes(name) ||
        name === GRAPH_NAME
    );
}

// A type which a sink type names: a struct of the inputs, a view type, or a sink type before it.
function sink_member(name: string, path: string, model: Model, before: readonly SinkType[]): SinkMember {
    const definition = model.definitions.get(name);
    if (definition !== undefined && definition.kind === "struct" && definition.role === "input") {
        return { kind: "struct", name };
    }
    if ((VIEW_TYPES as readonly string[]).includes(name)) {
        return { kind: "view", name: name as ViewType };
    }
    if (before.some((sink_type) => sink_type.name === name)) {
        return { kind: "sink", name };
    }
    throw new SchemaError(path, "not a struct of the inputs, a view type, or a sink type before it");
}

// A function, from its form in the functions file.
function loaded_function(name: string, raw: RawFunction, path: string, context: Context): SchemaFunction {
    const seen = new Set<string>();
    let is_keyword = false;
    let is_optional = false;
    const parameters = raw.parameters.map((parameter, index) => {
        const parameter_path = `${path}/parameters/${String(index)}`;
        if (seen.has(parameter.name)) {
            throw new SchemaError(`${parameter_path}/name`, "the name of an earlier parameter");
        }
        seen.add(parameter.name);
        if (parameter.form === "keyword") {
            is_keyword = true;
        } else if (is_keyword) {
            throw new SchemaError(`${parameter_path}/form`, "a positional parameter after a keyword one");
        }
        const value = loaded_value(parameter, parameter_path, context);
        if (parameter.form === "keyword" && value.types.some(is_visitor)) {
            throw new SchemaError(`${parameter_path}/type`, "a callback is only a positional parameter");
        }
        const default_value = loaded_default(parameter, value, parameter_path, context);
        if (parameter.form === "positional") {
            if (default_value.kind !== "required") {
                is_optional = true;
            } else if (is_optional) {
                throw new SchemaError(parameter_path, "a required positional parameter after one with a default");
            }
        }
        return { ...value, name: parameter.name, form: parameter.form, default: default_value };
    });
    return {
        name,
        doc: parse_doc(raw.doc, `${path}/doc`, context.names),
        changes_arguments: raw.changes_arguments ?? false,
        parameters,
        result: raw.result === undefined ? null : loaded_result(raw.result, `${path}/result`, context),
    };
}

// What a function returns, from its form in the functions file.
function loaded_result(raw: RawResult, path: string, context: Context): FunctionResult {
    if ("fields" in raw) {
        if (
            context.model.definitions.has(raw.name) ||
            context.sink_names.has(raw.name) ||
            raw.name === TREE_NAME ||
            is_reserved_name(raw.name)
        ) {
            throw new SchemaError(`${path}/name`, "the name of a definition, a sink type, a view type or a plain type");
        }
        const seen = new Set<string>();
        return {
            kind: "named",
            name: raw.name,
            doc: parse_doc(raw.doc, `${path}/doc`, context.names),
            fields: raw.fields.map((field, index) => {
                const field_path = `${path}/fields/${String(index)}`;
                if (seen.has(field.name)) {
                    throw new SchemaError(`${field_path}/name`, "the name of an earlier field");
                }
                seen.add(field.name);
                return { ...loaded_value(field, field_path, context), name: field.name };
            }),
        };
    }
    return { kind: "value", value: loaded_value(raw, path, context) };
}

// A value (of a parameter, a result or a field), from its form in the functions file.
function loaded_value(raw: RawValue, path: string, context: Context): FunctionValue {
    const names = typeof raw.type === "string" ? [raw.type] : raw.type;
    const types = names.map((name, index) =>
        loaded_type(name, typeof raw.type === "string" ? `${path}/type` : `${path}/type/${String(index)}`, context),
    );
    if (types.length > 1 && types.some(is_visitor)) {
        throw new SchemaError(`${path}/type`, "a callback isn't one of several types");
    }
    return {
        types,
        is_nullable: raw.nullable ?? false,
        doc: parse_doc(raw.doc, `${path}/doc`, context.names),
    };
}

// A type which a function names. A visitor's leaves, and any graph, must be known.
function loaded_type(name: string, path: string, context: Context): FunctionType {
    if ((PLAIN_TYPES as readonly string[]).includes(name)) {
        const leaf = VISITOR_LEAVES.get(name);
        if (leaf !== undefined && !context.sink_names.has(leaf)) {
            throw new SchemaError(path, `a visitor of the sink type ${leaf}, which there isn't`);
        }
        return { kind: "plain", name: name as PlainType };
    }
    if (name === TREE_NAME && context.model.tree !== null) {
        return { kind: "tree" };
    }
    if (name === HEATMAP_SIDE_NAME) {
        return { kind: "heatmap_side" };
    }
    if (name === GRAPH_NAME) {
        if (!context.model.definitions.has(GRAPH_NAME)) {
            throw new SchemaError(path, `any graph, but the schema has no ${GRAPH_NAME}`);
        }
        return { kind: "graph" };
    }
    if (context.sink_names.has(name)) {
        return { kind: "sink", name };
    }
    const definition = context.model.definitions.get(name);
    if (definition !== undefined && definition.kind !== "buffer") {
        return { kind: "definition", name };
    }
    throw new SchemaError(path, "not a plain type, a definition, a sink type, HeatmapSide or Graph");
}

// Whether a type is a callback.
function is_visitor(type: FunctionType): boolean {
    return type.kind === "plain" && VISITOR_TYPES.includes(type.name);
}

// The default of a parameter. A literal must fit the parameter: null only if it is nullable, and otherwise a value of
// a plain scalar type or of an enum. A callback has no default. A computed default is only of a keyword, since Julia
// can leave out only a keyword (a left-out argument isn't a null one).
function loaded_default(raw: RawParameter, value: FunctionValue, path: string, context: Context): FunctionDefault {
    if (raw.computed !== undefined) {
        if (raw.default !== undefined) {
            throw new SchemaError(`${path}/computed`, "both a literal default and a computed one");
        }
        if (raw.form !== "keyword") {
            throw new SchemaError(`${path}/computed`, "a computed default of a positional parameter");
        }
        return { kind: "computed", doc: parse_doc(raw.computed, `${path}/computed`, context.names) };
    }
    if (raw.default === undefined) {
        return { kind: "required" };
    }
    if (value.types.some(is_visitor)) {
        throw new SchemaError(`${path}/default`, "a callback has no default");
    }
    if (raw.default === null) {
        if (!value.is_nullable) {
            throw new SchemaError(`${path}/default`, "null, but the parameter isn't nullable");
        }
    } else if (!value.types.some((type) => is_literal_of(raw.default as JsonValue, type, context.model))) {
        throw new SchemaError(`${path}/default`, "not a value of the parameter's type");
    }
    return { kind: "literal", value: raw.default };
}

// Whether a literal default (not null) is a value of a type: a plain scalar type, or an enum.
function is_literal_of(literal: JsonValue, type: FunctionType, model: Model): boolean {
    if (type.kind === "plain") {
        switch (type.name) {
            case "String":
                return typeof literal === "string";
            case "Integer":
                return typeof literal === "number" && Number.isInteger(literal);
            case "Number":
                return typeof literal === "number";
            case "Boolean":
                return typeof literal === "boolean";
            default:
                return false;
        }
    }
    if (type.kind === "definition") {
        const definition = model.definitions.get(type.name);
        return definition?.kind === "enum" && typeof literal === "string" && definition.values.includes(literal);
    }
    return false;
}
