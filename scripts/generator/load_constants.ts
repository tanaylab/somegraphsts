// Load the constants file (`somegraphs.constants.json`) into the constants of the model (model.ts). The file must be
// valid by its own schema (`somegraphs.constants.schema.json`), and have the version of the schema files. A type may
// refer only to a struct, a union or an enum of the inputs schema, by the file name of the inputs schema. Each value
// must be valid by its type. The loader fails on anything else, with the file and the JSON path of the offending entry.
import { Ajv2020 } from "../typescript_tools.ts";
import { parse_doc, SchemaError, type SchemaFile } from "./load_schema.ts";
import type { Constant, ConstantType, JsonValue, Model } from "./model.ts";

// A constant as the constants file writes it, once the file is valid by its schema.
interface RawConstant {
    readonly doc: string;
    readonly public: boolean;
    readonly type: RawType;
    readonly value: JsonValue;
}

// A type as the constants file writes it, once the file is valid by its schema: one of the forms of its `Type`.
/* eslint-disable @typescript-eslint/naming-convention -- the keywords of JSON Schema. */
interface RawType {
    readonly type?: "string" | "integer" | "number" | "boolean" | "array" | "object";
    readonly enum?: readonly string[];
    readonly $ref?: string;
    readonly items?: RawType | false;
    readonly prefixItems?: readonly RawType[];
    readonly propertyNames?: { readonly enum: readonly string[] };
    readonly additionalProperties?: RawType;
}
/* eslint-enable @typescript-eslint/naming-convention */

/**
 * Add the constants of the constants file to a model.
 *
 * @param model The model of the schema files.
 * @param constants The constants file.
 * @param constants_schema The schema of the constants file.
 * @param inputs The inputs schema file, to which the types of the constants may refer.
 * @returns The model, with the constants.
 * @throws {SchemaError} If the constants file is invalid, or doesn't match the schema files.
 */
export function with_constants(
    model: Model,
    constants: SchemaFile,
    constants_schema: SchemaFile,
    inputs: SchemaFile,
): Model {
    check_valid(constants, constants_schema);
    const file = constants.schema as { version: string; constants: Readonly<Record<string, RawConstant>> };
    if (file.version !== model.version) {
        throw new SchemaError(
            `${constants.name}#/version`,
            `expected the version of the schema files, "${model.version}"`,
        );
    }
    const names: ReadonlySet<string> = new Set(model.definitions.keys());
    const ajv = new Ajv2020({ strict: true, keywords: ["version"] });
    ajv.addSchema(inputs.schema as object, inputs.name);
    return {
        ...model,
        constants: Object.entries(file.constants).map(([name, raw]) => {
            const path = `${constants.name}#/constants/${name}`;
            const constant: Constant = {
                name,
                doc: parse_doc(raw.doc, `${path}/doc`, names),
                is_public: raw.public,
                type: loaded_type(raw.type, `${path}/type`, model, inputs.name),
                value: raw.value,
            };
            const is_valid = ajv.compile(with_tuple_lengths(raw.type));
            if (!is_valid(raw.value)) {
                const error = is_valid.errors?.[0];
                throw new SchemaError(
                    `${path}/value${error?.instancePath ?? ""}`,
                    `invalid by its type: ${error?.message ?? "unknown error"}`,
                );
            }
            return constant;
        }),
    };
}

// Fail unless the constants file is valid by its schema, naming the first invalid entry.
function check_valid(constants: SchemaFile, constants_schema: SchemaFile): void {
    const ajv = new Ajv2020({ strict: true, keywords: ["version"] });
    const is_valid = ajv.compile(constants_schema.schema as object);
    if (!is_valid(constants.schema)) {
        const error = is_valid.errors?.[0];
        throw new SchemaError(
            `${constants.name}#${error?.instancePath ?? ""}`,
            `invalid by ${constants_schema.name}: ${error?.message ?? "unknown error"}`,
        );
    }
}

// A type, with the `minItems` of each tuple, so a tuple must have all its elements (and ajv's strict mode accepts it).
function with_tuple_lengths(raw: RawType): object {
    return {
        ...raw,
        ...(raw.prefixItems === undefined
            ? {}
            : { prefixItems: raw.prefixItems.map(with_tuple_lengths), minItems: raw.prefixItems.length }),
        ...(raw.items === undefined || raw.items === false ? {} : { items: with_tuple_lengths(raw.items) }),
        ...(raw.additionalProperties === undefined
            ? {}
            : { additionalProperties: with_tuple_lengths(raw.additionalProperties) }),
    };
}

// The type of a constant, from its form in the constants file.
function loaded_type(raw: RawType, path: string, model: Model, inputs_name: string): ConstantType {
    if (raw.$ref !== undefined) {
        const [file, name = ""] = raw.$ref.split("#/$defs/");
        const definition = model.definitions.get(name);
        if (file !== inputs_name || definition === undefined || definition.role !== "input") {
            throw new SchemaError(`${path}/$ref`, `not a definition of ${inputs_name}`);
        }
        if (definition.kind === "buffer") {
            throw new SchemaError(`${path}/$ref`, "not a struct, a union or an enum");
        }
        return { kind: "definition", name };
    }
    switch (raw.type) {
        case "array":
            if (raw.prefixItems !== undefined) {
                return {
                    kind: "tuple",
                    elements: raw.prefixItems.map((element, index) =>
                        loaded_type(element, `${path}/prefixItems/${String(index)}`, model, inputs_name),
                    ),
                };
            }
            return { kind: "array", element: loaded_type(raw.items as RawType, `${path}/items`, model, inputs_name) };
        case "object":
            return {
                kind: "map",
                keys: raw.propertyNames?.enum ?? null,
                value: loaded_type(
                    raw.additionalProperties as RawType,
                    `${path}/additionalProperties`,
                    model,
                    inputs_name,
                ),
            };
        case "string":
            return { kind: "scalar", scalar: "string", values: raw.enum ?? null };
        case "integer":
        case "number":
        case "boolean":
            if (raw.enum !== undefined) {
                throw new SchemaError(`${path}/enum`, "only a string may be restricted to values");
            }
            return { kind: "scalar", scalar: raw.type, values: null };
        default:
            throw new Error(`internal error: a type with no form at ${path}`); // ONLY SEEMS TESTED
    }
}
