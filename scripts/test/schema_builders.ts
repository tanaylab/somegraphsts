// Builders of small schema definitions, for the tests of the emitters.

/** A JSON object of a schema. */
export type Json = Record<string, unknown>;

/** An integer type. */
export const INTEGER = { type: "integer" };

/** A number type. */
export const NUMBER = { type: "number" };

/** A string type. */
export const STRING = { type: "string" };

/** The `Index` definition. */
export const INDEX = { description: "An index.", type: "integer", minimum: 0 };

/** The `VectorBuffer` definition. */
export const VECTOR_BUFFER = {
    description: "A buffer.",
    type: "object",
    additionalProperties: false,
    required: ["$buffer", "dtype", "length"],
    properties: {
        $buffer: { description: "The buffer.", type: "integer", minimum: 0 },
        dtype: {
            description: "The dtype.",
            enum: [
                "float32",
                "float64",
                "int8",
                "int16",
                "int32",
                "int64",
                "uint8",
                "uint16",
                "uint32",
                "uint64",
                "bool",
                "string",
            ],
        },
        length: { description: "The length.", type: "integer", minimum: 0 },
    },
};

/**
 * An array which may also be sent as a buffer (which needs {@link VECTOR_BUFFER}).
 *
 * @param items The type of the elements.
 * @returns The type of the array.
 */
export function vector(items: Json): Json {
    return { oneOf: [{ type: "array", items }, ref("VectorBuffer")] };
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
