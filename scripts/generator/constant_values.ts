// What the emitters share to write the values of the constants of the constants file (see `load_constants.ts`).
import type { JsonValue, Model } from "./model.ts";
import { struct_named } from "./order.ts";

/** A field of a struct's value of a constant. */
export interface ConstantField {
    /** The name of the field. */
    readonly name: string;
    /** Its scalar (or null) value. */
    readonly value: null | boolean | number | string;
    /** The name of its enum, if its value is one of an enum's. */
    readonly enum_name: string | null;
}

/** A struct's value of a constant: the struct's name and the fields the value gives. */
export interface ConstantStruct {
    /** The name of the struct. */
    readonly name: string;
    /** The fields the value gives, in the value's order. */
    readonly fields: readonly ConstantField[];
}

/**
 * The struct of a constant's value of a struct or a union (whose value names its struct by its `kind`), with its
 * fields. Only scalar (or null) fields are supported.
 *
 * @param name The name of the constant's struct or union.
 * @param value The constant's value (an object, which the loader checked against the type).
 * @param model The model of the schema.
 * @returns The struct and its fields.
 * @throws {Error} If a field isn't a scalar (or null).
 */
export function constant_struct(name: string, value: JsonValue, model: Model): ConstantStruct {
    const { kind, ...fields } = value as Record<string, JsonValue>;
    const struct_name = model.definitions.get(name)?.kind === "union" ? (kind as string) : name;
    const definition = struct_named(model, struct_name);
    return {
        name: struct_name,
        fields: Object.entries(fields).map(([field_name, field_value]) => {
            if (typeof field_value === "object" && field_value !== null) {
                throw new Error(`a field of a constant's ${struct_name} isn't a scalar: ${field_name}`); // UNTESTED
            }
            const field_type = definition.fields.find((field) => field.name === field_name)?.type;
            const value_type = field_type?.kind === "nullable" ? field_type.inner : field_type;
            return {
                name: field_name,
                value: field_value,
                enum_name: value_type?.kind === "enum" && field_value !== null ? value_type.name : null,
            };
        }),
    };
}

/**
 * A string as a string literal of ASCII characters only, each other UTF-16 unit as a `\u` escape. The literal is
 * valid in TypeScript, Python, Julia (if it has no `$`) and R.
 *
 * @param value The string.
 * @returns The literal.
 */
export function ascii_quoted(value: string): string {
    return JSON.stringify(value).replace(
        /[\u007f-\uffff]/g,
        (unit) => `\\u${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
    );
}
