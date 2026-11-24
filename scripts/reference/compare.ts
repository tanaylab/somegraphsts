// Compare the types of a generated module with those of the reference package of its language (SomeGraphs.jl or
// somegraphspy), as read from their sources by read_julia.jl or read_python.py. The reference's types are in a snapshot
// (see `make reference`). Every difference must be listed, with its reason, and every listed difference must exist.
// This includes the exported types which only the reference has. The reference's other types are internal, so they're
// skipped. Private types (whose name starts with `_`) are skipped in both.
//
// Usage: node scripts/reference/compare.ts <julia|python> <snapshot.json> <ours.json> <differences.json>
import { readFileSync } from "node:fs";

/** The languages whose generated modules are compared with a reference package. */
export const REFERENCE_LANGUAGES = ["julia", "python"] as const;

/** One of the {@link REFERENCE_LANGUAGES}. */
export type ReferenceLanguage = (typeof REFERENCE_LANGUAGES)[number];

/** A field of a struct, as source text. */
export interface FieldText {
    /** The name of the field. */
    readonly name: string;
    /** The type of the field, if it has one. */
    readonly type: string | null;
    /** The default of the field, if it has one. */
    readonly default: string | null;
}

/** The structs, the enums and the exported names of a module, as read from its source. */
export interface Definitions {
    /** The fields of each struct, in order, by its name. */
    readonly structs: Readonly<Record<string, readonly FieldText[]>>;
    /** The values of each enum, in order, by its name. */
    readonly enums: Readonly<Record<string, readonly string[]>>;
    /** The exported names, sorted. */
    readonly exports: readonly string[];
}

// A snapshot of a reference package: the commit its sources are from, and their definitions.
interface ReferenceSnapshot {
    readonly commit: string;
    readonly definitions: Definitions;
}

/**
 * A difference between a generated type and the reference one:
 *
 * - `kind`: one is a struct, the other an enum.
 * - `only ours`: only the generated module has the type.
 * - `only theirs`: only the reference has the type, and exports it.
 * - `missing field`: only the reference has the field.
 * - `extra field`: only the generated module has the field.
 * - `order`: the shared fields are in a different order (the `reference` and `ours` are their names).
 * - `type`: the field has a different type.
 * - `default`: the field has a different default. Python defaults aren't compared, since somegraphspy's are sentinels.
 * - `values`: the enum has different values.
 */
export interface Difference {
    /** The name of the type. */
    readonly name: string;
    /** The name of the field, for the differences of a field. */
    readonly field?: string;
    /** What differs. */
    readonly aspect:
        | "kind"
        | "only ours"
        | "only theirs"
        | "missing field"
        | "extra field"
        | "order"
        | "type"
        | "default"
        | "values";
    /** The reference's side of the difference, if it has one. */
    readonly reference?: unknown;
    /** The generated side of the difference, if it has one. */
    readonly ours?: unknown;
}

/** A listed difference: its language, the difference, and the reason for it. */
export interface ListedDifference extends Difference {
    /** The language of the difference. */
    readonly language: ReferenceLanguage;
    /** Why the generated type differs. */
    readonly reason: string;
}

/**
 * The differences between the types of a generated module and those of the reference package.
 *
 * @param reference The definitions of the reference package.
 * @param ours The definitions of the generated module.
 * @param language The language of both.
 * @returns The differences, by the order of the generated types, then the exported types only the reference has, by
 * their order.
 */
export function find_differences(reference: Definitions, ours: Definitions, language: ReferenceLanguage): Difference[] {
    const differences: Difference[] = [];
    for (const [name, fields] of Object.entries(ours.structs)) {
        if (name.startsWith("_")) {
            continue;
        }
        const reference_fields = reference.structs[name];
        if (reference_fields !== undefined) {
            differences.push(...field_differences(name, reference_fields, fields, language));
        } else if (name in reference.enums) {
            differences.push({ name, aspect: "kind", reference: "enum", ours: "struct" });
        } else {
            differences.push({ name, aspect: "only ours" });
        }
    }
    for (const [name, values] of Object.entries(ours.enums)) {
        if (name.startsWith("_")) {
            continue;
        }
        const reference_values = reference.enums[name];
        if (reference_values !== undefined) {
            if (JSON.stringify(reference_values) !== JSON.stringify(values)) {
                differences.push({ name, aspect: "values", reference: reference_values, ours: values });
            }
        } else if (name in reference.structs) {
            differences.push({ name, aspect: "kind", reference: "struct", ours: "enum" });
        } else {
            differences.push({ name, aspect: "only ours" });
        }
    }
    const reference_exports = new Set(reference.exports);
    for (const name of [...Object.keys(reference.structs), ...Object.keys(reference.enums)]) {
        if (reference_exports.has(name) && !name.startsWith("_") && !(name in ours.structs) && !(name in ours.enums)) {
            differences.push({ name, aspect: "only theirs" });
        }
    }
    return differences;
}

// The differences between the fields of a generated struct and those of the reference one.
function field_differences(
    name: string,
    reference_fields: readonly FieldText[],
    fields: readonly FieldText[],
    language: ReferenceLanguage,
): Difference[] {
    const differences: Difference[] = [];
    const reference_by_name = new Map(reference_fields.map((field) => [field.name, field]));
    const ours_by_name = new Map(fields.map((field) => [field.name, field]));
    for (const field of reference_fields) {
        if (!ours_by_name.has(field.name)) {
            differences.push({ name, field: field.name, aspect: "missing field" });
        }
    }
    for (const field of fields) {
        const reference_field = reference_by_name.get(field.name);
        if (reference_field === undefined) {
            differences.push({ name, field: field.name, aspect: "extra field" });
            continue;
        }
        if (reference_field.type !== field.type) {
            differences.push({
                name,
                field: field.name,
                aspect: "type",
                reference: reference_field.type,
                ours: field.type,
            });
        }
        if (language === "julia" && reference_field.default !== field.default) {
            differences.push({
                name,
                field: field.name,
                aspect: "default",
                reference: reference_field.default,
                ours: field.default,
            });
        }
    }
    const reference_order = reference_fields.map((field) => field.name).filter((field) => ours_by_name.has(field));
    const ours_order = fields.map((field) => field.name).filter((field) => reference_by_name.has(field));
    if (JSON.stringify(reference_order) !== JSON.stringify(ours_order)) {
        differences.push({ name, aspect: "order", reference: reference_order, ours: ours_order });
    }
    return differences;
}

/**
 * The problems of the found differences of a language against the listed ones: each found difference which isn't
 * listed, and each listed difference of the language which isn't found.
 *
 * @param found The differences found in the language.
 * @param listed The listed differences of all the languages.
 * @param language The language of the found differences.
 * @returns A message per problem.
 */
export function listing_problems(
    found: readonly Difference[],
    listed: readonly ListedDifference[],
    language: ReferenceLanguage,
): string[] {
    const listed_keys = new Set(
        listed.filter((difference) => difference.language === language).map((difference) => difference_key(difference)),
    );
    const found_keys = new Set(found.map((difference) => difference_key(difference)));
    const problems: string[] = [];
    for (const difference of found) {
        if (!listed_keys.has(difference_key(difference))) {
            problems.push(`unlisted: ${JSON.stringify({ language, ...difference })}`);
        }
    }
    for (const difference of listed) {
        if (difference.language === language && !found_keys.has(difference_key(difference))) {
            problems.push(`stale: ${JSON.stringify(difference)}`);
        }
    }
    return problems;
}

// The identity of a difference, without its language and reason.
function difference_key(difference: Difference): string {
    const { name, field, aspect, reference, ours } = difference;
    return JSON.stringify([name, field, aspect, reference, ours]);
}

// A JSON file.
function read_json(path: string): unknown {
    return JSON.parse(readFileSync(path, "utf8"));
}

if (import.meta.main) {
    const [language, reference_path, ours_path, differences_path, ...extra] = process.argv.slice(2);
    const reference_language = REFERENCE_LANGUAGES.find((name) => name === language);
    if (
        reference_language === undefined ||
        reference_path === undefined ||
        ours_path === undefined ||
        differences_path === undefined ||
        extra.length > 0
    ) {
        throw new Error(
            `usage: node scripts/reference/compare.ts <${REFERENCE_LANGUAGES.join("|")}> <snapshot.json> <ours.json> ` +
                "<differences.json>",
        );
    }
    const reference = (read_json(reference_path) as ReferenceSnapshot).definitions;
    const ours = read_json(ours_path) as Definitions;
    const found = find_differences(reference, ours, reference_language);
    const problems = listing_problems(found, read_json(differences_path) as ListedDifference[], reference_language);
    const n_shared = [...Object.keys(ours.structs), ...Object.keys(ours.enums)].filter(
        (name) => name in reference.structs || name in reference.enums,
    ).length;
    const n_only_theirs = found.filter((difference) => difference.aspect === "only theirs").length;
    console.log(
        `${reference_language}: ${String(n_shared)} shared types, ${String(n_only_theirs)} missing from the schema`,
    );
    for (const problem of problems) {
        console.error(problem);
    }
    process.exitCode = problems.length === 0 ? 0 : 1;
}
