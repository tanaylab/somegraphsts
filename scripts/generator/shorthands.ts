// The shorthands of the unions, which every language converts into the union member they stand for.
import type { Field, FieldType, Model, ScalarName, StructDefinition, UnionDefinition } from "./model.ts";
import { leaf_structs } from "./order.ts";
import { unreachable } from "./unreachable.ts";

/** The scalar types, in the order a language tries them (an integer is also a number). */
export const SCALAR_NAMES: readonly ScalarName[] = ["boolean", "integer", "number", "string"];

/** A member of a union with a single scalar field, which a value of that scalar stands for. */
export interface ScalarShorthand {
    readonly scalar: ScalarName;
    readonly member: StructDefinition;
    readonly field: Field;
}

/** The type of a field which holds a scalar array: a vector of scalars, indices or nullable scalars, or a matrix. */
export type ScalarArrayType = FieldType & { readonly kind: "array" | "matrix" };

/**
 * A member of a union whose only field is a scalar array (a vector or a matrix), which an array of that rank stands
 * for, if its elements fit the field.
 */
export interface ArrayShorthand {
    readonly member: StructDefinition;
    readonly field: Field;
    readonly type: ScalarArrayType;
}

/** A member of a union with exactly two array fields, which a map or a list of pairs stands for. */
export interface PairsShorthand {
    readonly member: StructDefinition;
    readonly keys: Field;
    readonly values: Field;
}

/** The shorthands of a union. */
export interface UnionShorthands {
    /** The scalar shorthands, in the order of {@link SCALAR_NAMES}. */
    readonly scalars: readonly ScalarShorthand[];
    /** The array shorthands, in schema order. No two of the same rank have elements which may be equal. */
    readonly arrays: readonly ArrayShorthand[];
    /** The member a map stands for, if any. */
    readonly map: PairsShorthand | null;
    /** The member a list of pairs stands for, if any. */
    readonly pairs: PairsShorthand | null;
}

// The kinds of JSON values an element may be. Two element types overlap when they share a kind.
type ValueKind = "boolean" | "number" | "string" | "null";

/**
 * The shorthands of a union. A scalar matches the member with a single field of its type. An array matches the member
 * with a single field which is a scalar array of its rank, whose elements fit. A map matches the member with exactly
 * two array fields, the first of strings. A list of pairs matches the member with exactly two array fields, the first
 * of numbers. The loader rejects a union whose shorthands are ambiguous (see {@link shorthands_problem}).
 *
 * @param model The model of the schema files.
 * @param union The union.
 * @returns The shorthands.
 */
export function union_shorthands(model: Model, union: UnionDefinition): UnionShorthands {
    const shorthands = shorthands_or_problem(model, union);
    if (typeof shorthands === "string") {
        throw new Error(`internal error: ${shorthands}`); // UNTESTED
    }
    return shorthands;
}

/**
 * Why the shorthands of a union are ambiguous, if they are. A shorthand is ambiguous when it may stand for two members.
 * So are:
 *
 * - a scalar and an array shorthand whose elements overlap, since R can't tell a scalar from a vector of one element;
 * - a list of pairs and a matrix shorthand of numbers, since Python can't tell a list of pairs of numbers from a matrix
 *   of two columns;
 * - a map and a vector shorthand, since R's named vector and Julia's `NamedVector` are vectors too.
 *
 * A missing element overlaps a boolean one, since R's `NA` is a logical.
 *
 * @param model The model of the schema files.
 * @param union The union.
 * @returns The problem, or `null` if the shorthands aren't ambiguous.
 */
export function shorthands_problem(model: Model, union: UnionDefinition): string | null {
    const shorthands = shorthands_or_problem(model, union);
    return typeof shorthands === "string" ? shorthands : null;
}

// The shorthands of a union, or why they are ambiguous.
function shorthands_or_problem(model: Model, union: UnionDefinition): UnionShorthands | string {
    const leaves = leaf_structs(model, union.name);
    const scalars: ScalarShorthand[] = [];
    for (const scalar of SCALAR_NAMES) {
        const matching = leaves.flatMap((member) => {
            const [field, ...rest] = member.fields;
            return field !== undefined &&
                rest.length === 0 &&
                field.type.kind === "scalar" &&
                field.type.scalar === scalar
                ? [{ scalar, member, field }]
                : [];
        });
        const [shorthand, ...others] = matching;
        if (others.length > 0) {
            const names = matching.map(({ member }) => member.name).join(" and ");
            return `a ${scalar} shorthand of ${union.name} matches ${names}`;
        }
        if (shorthand !== undefined) {
            scalars.push(shorthand);
        }
    }
    const arrays = array_shorthands(leaves, scalars, union);
    if (typeof arrays === "string") {
        return arrays;
    }
    const pairs = pairs_shorthand(leaves, ["integer", "number"], "pairs", union);
    if (typeof pairs === "string") {
        return pairs;
    }
    const number_matrix = arrays.find(
        ({ type }) => type.kind === "matrix" && element_kinds(type.element).includes("number"),
    );
    if (pairs !== null && number_matrix !== undefined) {
        return (
            `the pairs shorthand of ${union.name} (${pairs.member.name}) ` +
            `overlaps a matrix shorthand (${number_matrix.member.name})`
        );
    }
    const map = pairs_shorthand(leaves, ["string"], "map", union);
    if (typeof map === "string") {
        return map;
    }
    const vector = arrays.find(({ type }) => type.kind === "array");
    if (map !== null && vector !== undefined) {
        return (
            `the map shorthand of ${union.name} (${map.member.name}) ` +
            `overlaps a vector shorthand (${vector.member.name})`
        );
    }
    return { scalars, arrays, map, pairs };
}

// The members of a union whose only field is a scalar array, or why two of them, or a scalar shorthand and one of them,
// may stand for the same value.
function array_shorthands(
    leaves: readonly StructDefinition[],
    scalars: readonly ScalarShorthand[],
    union: UnionDefinition,
): ArrayShorthand[] | string {
    const arrays = leaves.flatMap((member) => {
        const [field, ...rest] = member.fields;
        return field !== undefined && rest.length === 0 && is_scalar_array(field.type)
            ? [{ member, field, type: field.type }]
            : [];
    });
    for (const [position, array] of arrays.entries()) {
        const rank = array.type.kind === "array" ? "vector" : "matrix";
        const kinds = element_kinds(array.type.element);
        for (const other of arrays.slice(position + 1)) {
            if (other.type.kind === array.type.kind && overlap(kinds, element_kinds(other.type.element))) {
                return `a ${rank} shorthand of ${union.name} matches ${array.member.name} and ${other.member.name}`;
            }
        }
        for (const scalar of scalars) {
            if (overlap(kinds, element_kinds({ kind: "scalar", scalar: scalar.scalar }))) {
                return (
                    `a ${scalar.scalar} shorthand of ${union.name} ` +
                    `(${scalar.member.name}) overlaps a ${rank} shorthand (${array.member.name})`
                );
            }
        }
    }
    return arrays;
}

// Whether a field type is a scalar array: a vector of scalars, indices or nullable scalars, or a matrix.
function is_scalar_array(type: FieldType): type is ScalarArrayType {
    if (type.kind === "matrix") {
        return true;
    }
    if (type.kind !== "array") {
        return false;
    }
    const element = type.element.kind === "nullable" ? type.element.inner : type.element;
    return element.kind === "scalar" || element.kind === "index";
}

// The kinds of JSON values an element of a scalar array may be.
function element_kinds(element: FieldType): readonly ValueKind[] {
    switch (element.kind) {
        case "index":
            return ["number"];
        case "nullable":
            return [...element_kinds(element.inner), "null"];
        case "scalar":
            switch (element.scalar) {
                case "boolean":
                    return ["boolean"];
                case "integer":
                case "number":
                    return ["number"];
                case "string":
                    return ["string"];
                case "number_or_string":
                    return ["number", "string"];
                default:
                    return unreachable(element.scalar);
            }
        case "tree":
        case "struct":
        case "union":
        case "enum":
        case "array":
        case "matrix":
            throw new Error(`internal error: a ${element.kind} isn't a scalar array element`); // ONLY SEEMS TESTED
        default:
            return unreachable(element);
    }
}

// Whether two lists of value kinds may hold the same value. A missing element overlaps a boolean one, since R's `NA` is
// a logical.
function overlap(left: readonly ValueKind[], right: readonly ValueKind[]): boolean {
    return (
        left.some((kind) => right.includes(kind)) ||
        (left.includes("boolean") && right.includes("null")) ||
        (left.includes("null") && right.includes("boolean"))
    );
}

// The one member of a union with exactly two array fields, whose first array is of one of the `key_scalars`, if any,
// or why more than one member matches.
function pairs_shorthand(
    leaves: readonly StructDefinition[],
    key_scalars: readonly ScalarName[],
    shorthand_name: string,
    union: UnionDefinition,
): PairsShorthand | null | string {
    const matching = leaves.flatMap((member) => {
        const [keys, values, ...rest] = member.fields;
        return keys?.type.kind === "array" &&
            keys.type.element.kind === "scalar" &&
            key_scalars.includes(keys.type.element.scalar) &&
            values?.type.kind === "array" &&
            rest.length === 0
            ? [{ member, keys, values }]
            : [];
    });
    const [shorthand, ...others] = matching;
    if (others.length > 0) {
        const names = matching.map(({ member }) => member.name).join(" and ");
        return `a ${shorthand_name} shorthand of ${union.name} matches ${names}`;
    }
    return shorthand ?? null;
}
