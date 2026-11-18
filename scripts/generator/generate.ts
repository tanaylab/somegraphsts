// Generate the code of one language from the schema, formatted, into a directory.
//
// Usage: node scripts/generator/generate.ts <schema.json> <language> <output directory>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { formatted } from "../typescript_tools.ts";
import { typescriptChecks, typescriptTypes } from "./emit_typescript.ts";
import { loadSchema } from "./load_schema.ts";
import type { Model } from "./model.ts";

/** The languages the generator emits. */
export const LANGUAGES = ["typescript"] as const;

/** One of the {@link LANGUAGES}. */
export type Language = (typeof LANGUAGES)[number];

/**
 * Whether a value names one of the {@link LANGUAGES}.
 *
 * @param value The value to test.
 * @returns Whether it is a language name.
 */
export function isLanguage(value: unknown): value is Language {
    return LANGUAGES.some((language) => language === value);
}

// The generator of each language: the formatted content of each file, by its name. The table must cover every language.
const GENERATORS: Readonly<Record<Language, (schema: unknown, model: Model) => Promise<Map<string, string>>>> = {
    typescript: async (schema, model) => {
        const checks = typescriptChecks(schema, model);
        return new Map([
            ["types.ts", await formatted(typescriptTypes(model), "types.ts")],
            ["check_schema.js", await formatted(checks.code, "check_schema.js")],
            ["check_schema.d.ts", await formatted(checks.declarations, "check_schema.d.ts")],
        ]);
    },
};

/**
 * Generate the files of one language from the schema.
 *
 * @param schema The parsed JSON of the schema.
 * @param language The language to generate.
 * @returns The formatted content of each file, by its name.
 */
export async function generate(schema: unknown, language: Language): Promise<Map<string, string>> {
    return GENERATORS[language](schema, loadSchema(schema));
}

if (import.meta.main) {
    const [schemaPath, language, outputDirectory, ...extra] = process.argv.slice(2);
    if (schemaPath === undefined || !isLanguage(language) || outputDirectory === undefined || extra.length > 0) {
        throw new Error(
            `usage: node scripts/generator/generate.ts <schema.json> <${LANGUAGES.join("|")}> <output directory>`,
        );
    }
    const files = await generate(JSON.parse(readFileSync(schemaPath, "utf8")), language);
    mkdirSync(outputDirectory, { recursive: true });
    for (const [name, content] of files) {
        writeFileSync(join(outputDirectory, name), content);
    }
}
