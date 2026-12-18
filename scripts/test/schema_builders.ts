// Builders of small schema definitions, for the tests of the emitters. Also, the model of the real schema files, with
// a changed copy of the real views file.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { load_schema, type SchemaFile } from "../generator/load_schema.ts";
import { with_views } from "../generator/load_views.ts";
import type { Model } from "../generator/model.ts";

/** A JSON object of a schema. */
export type Json = Record<string, unknown>;

// The directory of the real schema files.
const SCHEMA = join(import.meta.dirname, "..", "..", "schema");

/** The name of the real views file. */
export const VIEWS = "somegraphs.views.json";

/**
 * A file of the real schema directory.
 *
 * @param name The name of the file.
 * @returns The schema file.
 */
export function real_schema_file(name: string): SchemaFile {
    return { name, schema: JSON.parse(readFileSync(join(SCHEMA, name), "utf8")) };
}

/**
 * The model of the real schema files, without views.
 *
 * @returns The model.
 */
export function real_model(): Model {
    return load_schema(real_schema_file("somegraphs.schema.json"), real_schema_file("somegraphs.outputs.schema.json"));
}

/**
 * A copy of the real views file, changed.
 *
 * @param change Change the views (by graph kind, then by view name) or the file itself.
 * @returns The changed copy.
 */
export function real_views_with(change: (views: Record<string, Record<string, Json>>, file: Json) => void): Json {
    const file = structuredClone(real_schema_file(VIEWS).schema) as Json;
    change(file.views as Record<string, Record<string, Json>>, file);
    return file;
}

/**
 * The model of the real schema files, with the views of a views file.
 *
 * @param views The views file.
 * @returns The model.
 */
export function real_model_with_views(views: unknown): Model {
    return with_views(real_model(), { name: VIEWS, schema: views }, real_schema_file("somegraphs.views.schema.json"));
}

/** An integer type. */
export const INTEGER = { type: "integer" };

/** A number type. */
export const NUMBER = { type: "number" };

/** A string type. */
export const STRING = { type: "string" };

/** The `Index` definition. */
export const INDEX = { description: "An index.", type: "integer", minimum: 0 };

/** The `Buffer` definition. */
export const BUFFER = {
    description: "A buffer.",
    type: "object",
    additionalProperties: false,
    required: ["$buffer"],
    properties: {
        $buffer: { description: "The buffer.", type: "integer", minimum: 0 },
        base: { description: "The base.", enum: [0, 1] },
    },
};

/**
 * A scalar array, which is never empty.
 *
 * @param items The type of the elements.
 * @returns The type of the array.
 */
export function array_of(items: Json): Json {
    return { type: "array", minItems: 1, items };
}

/**
 * A vector which may also be sent as a buffer (which needs {@link BUFFER}).
 *
 * @param items The type of the elements.
 * @returns The type of the vector.
 */
export function vector(items: Json): Json {
    return { oneOf: [array_of(items), ref("Buffer")] };
}

/**
 * A matrix which may also be sent as a buffer (which needs {@link BUFFER}).
 *
 * @param items The type of the elements.
 * @returns The type of the matrix.
 */
export function matrix(items: Json): Json {
    return { oneOf: [array_of(array_of(items)), ref("Buffer")] };
}

/** The `Tree` definition (which needs {@link INDEX}). */
export const TREE = {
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
};

/**
 * A reference to a definition.
 *
 * @param name The name of the definition.
 * @returns The reference.
 */
export function ref(name: string): Json {
    return { $ref: `#/$defs/${name}` };
}

/**
 * A struct definition.
 *
 * @param properties The fields.
 * @param extra More keys of the definition, which override the defaults.
 * @returns The definition.
 */
export function struct(properties: Json, extra: Json = {}): Json {
    return { description: "A struct.", type: "object", additionalProperties: false, properties, ...extra };
}

/**
 * A struct definition which is a union member.
 *
 * @param name The name of the struct, which is its `kind`.
 * @param properties The fields (other than the `kind`).
 * @returns The definition.
 */
export function member(name: string, properties: Json = {}): Json {
    return struct({ kind: { const: name }, ...properties }, { required: ["kind"] });
}

/**
 * A field with a default.
 *
 * @param type The type of the field.
 * @param default_value The default of the field.
 * @returns The field.
 */
export function field(type: Json, default_value: unknown): Json {
    return { ...type, default: default_value, description: "A field." };
}

/**
 * A union definition.
 *
 * @param members The names of the members.
 * @returns The definition.
 */
export function union(...members: string[]): Json {
    return { description: "A union.", oneOf: members.map(ref) };
}

/**
 * A graph kind `{name}Graph`, with its data `{name}GraphData` and its configuration `{name}GraphConfiguration`. These
 * are union members, so the tests add the unions which hold them.
 *
 * @param name The name of the graph kind, without the `Graph` suffix.
 * @returns The definitions.
 */
export function graph_kind(name: string): Json {
    return {
        [`${name}Graph`]: struct({
            data: field(ref(`${name}GraphData`), { kind: `${name}GraphData` }),
            configuration: field(ref(`${name}GraphConfiguration`), { kind: `${name}GraphConfiguration` }),
        }),
        [`${name}GraphData`]: member(`${name}GraphData`),
        [`${name}GraphConfiguration`]: member(`${name}GraphConfiguration`),
    };
}

/**
 * The inputs schema file with these definitions.
 *
 * @param definitions The definitions.
 * @returns The schema file.
 */
export function inputs_file(definitions: Json): { name: string; schema: Json } {
    return {
        name: "somegraphs.schema.json",
        schema: { $schema: "https://json-schema.org/draft/2020-12/schema", version: "1.0", $defs: definitions },
    };
}
