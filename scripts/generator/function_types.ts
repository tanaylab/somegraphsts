// What every emitter of the functions' fronts shares: how a value of a function (a parameter, a result or a field of
// one) is checked. A value of plain types, definitions or the tree is checked as a field of the same type is, so an
// argument accepts what such a field accepts. A sink (or any graph) is checked by the walk of its body, a callback by
// being a function, and a side of a heatmap by its class.
import {
    BUFFER_NAME,
    type FieldType,
    type FunctionType,
    type FunctionValue,
    type Model,
    type PlainType,
    VISITOR_TYPES,
} from "./model.ts";
import { unreachable } from "./unreachable.ts";

/**
 * How a value of a function is checked: as a `field` of a type, as `sinks` (or any graph) which its body walks, as a
 * `visitor` (a callback), or as a `heatmap_side`.
 */
export type ValueCheck =
    | { readonly kind: "field"; readonly type: FieldType }
    | { readonly kind: "sinks" }
    | { readonly kind: "visitor"; readonly name: PlainType }
    | { readonly kind: "heatmap_side" };

// The plain types which aren't callbacks (which `VISITOR_TYPES` lists).
type FieldPlainType = Exclude<PlainType, "DataVisitor" | "ConfigurationVisitor" | "PartVisitor">;

// The field type of each plain type which isn't a callback, without a null. An array or a matrix may be sent as a
// buffer, as the fields which the puts write (such as `VectorValuesData.vector`) may, so an argument takes what they
// take.
const PLAIN_FIELD_TYPES: Readonly<Record<FieldPlainType, FieldType>> = {
    String: { kind: "scalar", scalar: "string" },
    Integer: { kind: "scalar", scalar: "integer" },
    Number: { kind: "scalar", scalar: "number" },
    Boolean: { kind: "scalar", scalar: "boolean" },
    Strings: { kind: "array", element: { kind: "scalar", scalar: "string" }, buffer: BUFFER_NAME },
    Integers: { kind: "array", element: { kind: "scalar", scalar: "integer" }, buffer: BUFFER_NAME },
    Numbers: { kind: "array", element: { kind: "scalar", scalar: "number" }, buffer: BUFFER_NAME },
    Booleans: { kind: "array", element: { kind: "scalar", scalar: "boolean" }, buffer: BUFFER_NAME },
    NumberMatrix: { kind: "matrix", element: { kind: "scalar", scalar: "number" }, buffer: BUFFER_NAME },
    StringMatrix: { kind: "matrix", element: { kind: "scalar", scalar: "string" }, buffer: BUFFER_NAME },
};

// The field types of the pairs of plain types which a field of numbers or strings takes.
const PAIR_FIELD_TYPES: readonly (readonly [PlainType, PlainType, FieldType])[] = [
    [
        "Numbers",
        "Strings",
        { kind: "array", element: { kind: "scalar", scalar: "number_or_string" }, buffer: BUFFER_NAME },
    ],
    [
        "NumberMatrix",
        "StringMatrix",
        { kind: "matrix", element: { kind: "scalar", scalar: "number_or_string" }, buffer: BUFFER_NAME },
    ],
];

/**
 * How a value of a function is checked. A nullable field type is wrapped as one.
 *
 * @param value The value.
 * @param model The model, whose definitions the value may name.
 * @param where Where the value is (e.g. `put_vector_data.value_per_entry`), for the error.
 * @returns How it is checked.
 * @throws {Error} If its types are of different checks, or a combination no field has.
 */
export function value_check(value: FunctionValue, model: Model, where: string): ValueCheck {
    const check = unwrapped_check(value.types, model, where);
    if (check.kind === "field" && value.is_nullable) {
        return { kind: "field", type: { kind: "nullable", inner: check.type } };
    }
    return check;
}

// How the types of a value are checked, without its null.
function unwrapped_check(types: readonly FunctionType[], model: Model, where: string): ValueCheck {
    if (types.every((type) => type.kind === "sink" || type.kind === "graph")) {
        return { kind: "sinks" };
    }
    const [type] = types;
    if (types.length === 1 && type !== undefined && type.kind !== "sink" && type.kind !== "graph") {
        switch (type.kind) {
            case "heatmap_side":
                return { kind: "heatmap_side" };
            case "tree":
                return { kind: "field", type: { kind: "tree" } };
            case "definition":
                return { kind: "field", type: definition_type(type.name, model) };
            case "plain":
                return VISITOR_TYPES.includes(type.name)
                    ? { kind: "visitor", name: type.name }
                    : { kind: "field", type: PLAIN_FIELD_TYPES[type.name as FieldPlainType] };
            default:
                return unreachable(type);
        }
    }
    const names = types.map((each) => (each.kind === "plain" ? each.name : each.kind));
    for (const [first, second, field_type] of PAIR_FIELD_TYPES) {
        if (names.length === 2 && names.includes(first) && names.includes(second)) {
            return { kind: "field", type: field_type };
        }
    }
    throw new Error(`cannot generate the front: ${where} takes ${names.join(" or ")}, which no check has`);
}

// The field type of a definition: a struct, a union or an enum.
function definition_type(name: string, model: Model): FieldType {
    const kind = model.definitions.get(name)?.kind;
    if (kind === "struct" || kind === "union" || kind === "enum") {
        return { kind, name };
    }
    throw new Error(`internal error: ${name} isn't a struct, a union or an enum`); // UNTESTED
}

/**
 * The name of the type of the keyword parameters of a function, or of its named result's type (e.g.
 * `PutVectorDataOptions` for `put_vector_data`): the function's name in Pascal case, then the suffix.
 *
 * @param name The name of the function.
 * @param suffix The suffix.
 * @returns The name.
 */
export function pascal_name(name: string, suffix: string): string {
    return (
        name
            .split("_")
            .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
            .join("") + suffix
    );
}
