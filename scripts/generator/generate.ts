// Generate the code of one language from the schema files (the inputs and the outputs), formatted, into a directory.
// The outputs file refers to the inputs file by its file name, so the two files are in the same directory.
//
// Usage: node scripts/generator/generate.ts <inputs.schema.json> <outputs.schema.json> <language> <output directory>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { formatted } from "../typescript_tools.ts";
import { JULIA_MODULE, julia_module } from "./emit_julia.ts";
import { typescript_checks, typescript_types } from "./emit_typescript.ts";
import { load_schema, type SchemaFile } from "./load_schema.ts";
import type { Model } from "./model.ts";

/** The languages the generator emits. */
export const LANGUAGES = ["typescript", "julia"] as const;

/** One of the {@link LANGUAGES}. */
export type Language = (typeof LANGUAGES)[number];

/**
 * Whether a value names one of the {@link LANGUAGES}.
 *
 * @param value The value to test.
 * @returns Whether it is a language name.
 */
export function is_language(value: unknown): value is Language {
    return LANGUAGES.some((language) => language === value);
}

// The generator of each language: the formatted content of each file, by its name. The table must cover every language.
const GENERATORS: Readonly<Record<Language, (inputs: SchemaFile, model: Model) => Promise<Map<string, string>>>> = {
    typescript: async (inputs, model) => {
        const checks = typescript_checks(inputs.schema, model);
        return new Map([
            ["types.ts", await formatted(typescript_types(model), "types.ts")],
            ["check_schema.js", await formatted(checks.code, "check_schema.js")],
            ["check_schema.d.ts", await formatted(checks.declarations, "check_schema.d.ts")],
        ]);
    },
    julia: (_inputs, model) => Promise.resolve(new Map([[`${JULIA_MODULE}.jl`, julia_module(model)]])),
};

/**
 * Generate the files of one language from the schema files.
 *
 * @param inputs The inputs schema file.
 * @param outputs The outputs schema file.
 * @param language The language to generate.
 * @returns The formatted content of each file, by its name.
 */
export async function generate(
    inputs: SchemaFile,
    outputs: SchemaFile,
    language: Language,
): Promise<Map<string, string>> {
    return GENERATORS[language](inputs, load_schema(inputs, outputs));
}

// A schema file, read from its path.
function read_schema_file(path: string): SchemaFile {
    return { name: basename(path), schema: JSON.parse(readFileSync(path, "utf8")) };
}

if (import.meta.main) {
    const [inputs_path, outputs_path, language, output_directory, ...extra] = process.argv.slice(2);
    if (
        inputs_path === undefined ||
        outputs_path === undefined ||
        !is_language(language) ||
        output_directory === undefined ||
        extra.length > 0
    ) {
        throw new Error(
            "usage: node scripts/generator/generate.ts <inputs.schema.json> <outputs.schema.json> " +
                `<${LANGUAGES.join("|")}> <output directory>`,
        );
    }
    const files = await generate(read_schema_file(inputs_path), read_schema_file(outputs_path), language);
    mkdirSync(output_directory, { recursive: true });
    for (const [name, content] of files) {
        writeFileSync(join(output_directory, name), content);
    }
}
