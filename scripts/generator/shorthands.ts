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
    /** The member a map stands for, if any. */
    readonly map: PairsShorthand | null;
    /** The member a list of pairs stands for, if any. */
    readonly pairs: PairsShorthand | null;
}

/**
 * The shorthands of a union. A scalar matches the member with a single field of its type. A map matches the member
 * with exactly two array fields, the first of strings. A list of pairs matches the member with exactly two array
 * fields, the first of numbers.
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
    return {
        scalars,
        map: pairs_shorthand(leaves, ["string"], "map", union, language),
        pairs: pairs_shorthand(leaves, ["integer", "number"], "pairs", union, language),
    };
}

// The one member of a union with exactly two array fields, whose first array is of one of the `key_scalars`, if any.
function pairs_shorthand(
    leaves: readonly StructDefinition[],
    key_scalars: readonly ScalarName[],
    shorthand_name: string,
    union: UnionDefinition,
    language: string,
): PairsShorthand | null {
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
        throw new Error(`cannot generate ${language}: a ${shorthand_name} shorthand of ${union.name} matches ${names}`);
    }
    return shorthand ?? null;
}
