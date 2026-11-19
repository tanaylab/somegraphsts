// The shorthands of the unions, which every language converts into the union member they stand for.
import type { Field, Model, ScalarName, StructDefinition, UnionDefinition } from "./model.ts";
import { leaf_structs } from "./order.ts";

/** The scalar types, in the order a language tries them (an integer is also a number). */
export const SCALAR_NAMES: readonly ScalarName[] = ["boolean", "integer", "number", "string"];

/** A member of a union with a single scalar field, which a value of that scalar stands for. */
export interface ScalarShorthand {
    readonly scalar: ScalarName;
    readonly member: StructDefinition;
    readonly field: Field;
}

/** The member of a union with exactly two array fields, which a map (or a list of pairs) stands for. */
export interface PairsShorthand {
    readonly member: StructDefinition;
    readonly keys: Field;
    readonly values: Field;
}

/** The shorthands of a union. */
export interface UnionShorthands {
    /** The scalar shorthands, in the order of {@link SCALAR_NAMES}. */
    readonly scalars: readonly ScalarShorthand[];
    /** The pairs shorthand, if any. */
    readonly pairs: PairsShorthand | null;
}

/**
 * The shorthands of a union: each scalar type matching a member with a single field of that type, and a map matching
 * the member with exactly two array fields.
 *
 * @param model The model of the schema files.
 * @param union The union.
 * @param language The name of the language, for the error.
 * @returns The shorthands.
 * @throws {Error} If a shorthand matches more than one member.
 */
export function union_shorthands(model: Model, union: UnionDefinition, language: string): UnionShorthands {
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
            throw new Error(`cannot generate ${language}: a ${scalar} shorthand of ${union.name} matches ${names}`);
        }
        if (shorthand !== undefined) {
            scalars.push(shorthand);
        }
    }
    const pairs = leaves.flatMap((member) => {
        const [keys, values, ...rest] = member.fields;
        return keys?.type.kind === "array" && values?.type.kind === "array" && rest.length === 0
            ? [{ member, keys, values }]
            : [];
    });
    const [pair, ...other_pairs] = pairs;
    if (other_pairs.length > 0) {
        const names = pairs.map(({ member }) => member.name).join(" and ");
        throw new Error(`cannot generate ${language}: a map shorthand of ${union.name} matches ${names}`);
    }
    return { scalars, pairs: pair ?? null };
}
