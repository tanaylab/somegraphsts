// Generate the code of one language from the schema files (the inputs and the outputs), the views file, the constants
// file and the functions file (each with its schema), formatted, into a directory. The outputs file refers to the
// inputs file by its file name, so the two files are in the same directory.
//
// Usage: node scripts/generator/generate.ts <inputs.schema.json> <outputs.schema.json> <views.json>
//     <views.schema.json> <constants.json> <constants.schema.json> <functions.json> <functions.schema.json> <language>
//     <output directory>
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";

import { formatted } from "../typescript_tools.ts";
import { JULIA_MODULE, julia_module } from "./emit_julia.ts";
import { PYTHON_ENUMS_MODULE, python_enums_module, PYTHON_MODULE, python_module } from "./emit_python.ts";
import { R_MODULE, r_module } from "./emit_r.ts";
import {
    typescript_checks,
    typescript_constants,
    typescript_keys,
    typescript_parts,
    typescript_types,
} from "./emit_typescript.ts";
import { with_constants } from "./load_constants.ts";
import { with_functions } from "./load_functions.ts";
import { load_schema, type SchemaFile } from "./load_schema.ts";
import { with_views } from "./load_views.ts";
import type { Model } from "./model.ts";

/** The languages the generator emits. */
export const LANGUAGES = ["typescript", "julia", "python", "r"] as const;

// The script which formats Julia code, from julia/deps/format_env (which must be instantiated).
const FORMAT_JULIA = join(import.meta.dirname, "..", "format_julia.sh");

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

// The hand-written support module of the generated TypeScript classes, which they import.
const TYPESCRIPT_SUPPORT = join(import.meta.dirname, "..", "..", "ts", "src", "schema_support.ts");

// The hand-written wire module of the generated TypeScript classes, which they import.
const TYPESCRIPT_WIRE = join(import.meta.dirname, "..", "..", "ts", "src", "wire.ts");

// The hand-written views module, whose view types and builders the generated graph classes import.
const TYPESCRIPT_VIEWS = join(import.meta.dirname, "..", "..", "ts", "src", "views.ts");

// The hand-written flips module, whose flip of the axes of a graph the generated graph classes import.
const TYPESCRIPT_FLIPS = join(import.meta.dirname, "..", "..", "ts", "src", "flip_axes.ts");

// The hand-written graph operations module, through which the generated classes call the renderer and the adds of
// hovers.
const TYPESCRIPT_OPERATIONS = join(import.meta.dirname, "..", "..", "ts", "src", "graph_operations.ts");

// The hand-written keys module of the renderer, whose key builder the generated keys of the classes import.
const TYPESCRIPT_KEYS = join(import.meta.dirname, "..", "..", "ts", "src", "render", "keys.ts");

// The generator of each language: the formatted content of each file, by its name, given the directory it goes to. The
// table must cover every language.
const GENERATORS: Readonly<
    Record<
        Language,
        (inputs: SchemaFile, outputs: SchemaFile, model: Model, directory: string) => Promise<Map<string, string>>
    >
> = {
    typescript: async (inputs, outputs, model, directory) => {
        const checks = typescript_checks(inputs, outputs, model);
        const support_module = relative(directory, TYPESCRIPT_SUPPORT);
        const wire_module = relative(directory, TYPESCRIPT_WIRE);
        const keys_module = relative(directory, TYPESCRIPT_KEYS);
        const views_module = relative(directory, TYPESCRIPT_VIEWS);
        const flips_module = relative(directory, TYPESCRIPT_FLIPS);
        const operations_module = relative(directory, TYPESCRIPT_OPERATIONS);
        const keys = typescript_keys(model, support_module, keys_module);
        const types = typescript_types(
            model,
            support_module,
            wire_module,
            views_module,
            flips_module,
            operations_module,
        );
        return new Map([
            ["types.ts", await formatted(types, "types.ts")],
            ["keys.ts", await formatted(keys, "keys.ts")],
            ["parts.ts", await formatted(typescript_parts(model), "parts.ts")],
            ["constants.ts", await formatted(typescript_constants(model, true), "constants.ts")],
            ["internal_constants.ts", await formatted(typescript_constants(model, false), "internal_constants.ts")],
            ["check_schema.js", await formatted(checks.code, "check_schema.js")],
            ["check_schema.d.ts", await formatted(checks.declarations, "check_schema.d.ts")],
        ]);
    },
    julia: (_inputs, _outputs, model) =>
        Promise.resolve(new Map([[`${JULIA_MODULE}.jl`, formatted_julia(julia_module(model), `${JULIA_MODULE}.jl`)]])),
    python: (_inputs, _outputs, model) =>
        Promise.resolve(
            new Map([
                [`${PYTHON_MODULE}.py`, formatted_python(python_module(model))],
                [`${PYTHON_ENUMS_MODULE}.py`, formatted_python(python_enums_module(model))],
            ]),
        ),
    r: (_inputs, _outputs, model) => Promise.resolve(new Map([[`${R_MODULE}.R`, r_module(model)]])),
};

// Format Python code with isort and black, as somegraphspy does. The tools come from the conda environment in the PATH.
function formatted_python(source: string): string {
    const sorted = run_tool("isort", ["--line-length", "120", "--force-single-line-imports", "--quiet", "-"], source);
    return run_tool("black", ["--quiet", "--line-length", "120", "--target-version", "py311", "-"], sorted);
}

// Format Julia code as the format script of the Julia packages does, in a scratch directory (since it formats every
// file of a directory in place).
function formatted_julia(source: string, name: string): string {
    const directory = mkdtempSync(join(tmpdir(), "format-julia-"));
    try {
        const path = join(directory, name);
        writeFileSync(path, source);
        const result = spawnSync(FORMAT_JULIA, [directory], { encoding: "utf8" });
        if (result.error !== undefined) {
            throw new Error(`cannot run ${FORMAT_JULIA}: ${result.error.message}`); // UNTESTED
        }
        if (result.status !== 0) {
            const status = String(result.status); // UNTESTED
            throw new Error(`${FORMAT_JULIA} failed with status ${status}: ${result.stderr}`); // UNTESTED
        }
        return readFileSync(path, "utf8");
    } finally {
        rmSync(directory, { recursive: true });
    }
}

// Run a tool which filters its standard input to its standard output. Fail loudly if it fails.
function run_tool(command: string, parameters: readonly string[], input: string): string {
    const result = spawnSync(command, parameters, { input, encoding: "utf8" });
    if (result.error !== undefined) {
        throw new Error(`cannot run ${command}: ${result.error.message}`); // UNTESTED
    }
    if (result.status !== 0) {
        throw new Error(`${command} failed with status ${String(result.status)}: ${result.stderr}`); // UNTESTED
    }
    return result.stdout;
}

/** The views file, and the schema it is valid by. */
export interface ViewsFiles {
    readonly views: SchemaFile;
    readonly schema: SchemaFile;
}

/** The constants file, and the schema it is valid by. */
export interface ConstantsFiles {
    readonly constants: SchemaFile;
    readonly schema: SchemaFile;
}

/** The functions file, and the schema it is valid by. */
export interface FunctionsFiles {
    readonly functions: SchemaFile;
    readonly schema: SchemaFile;
}

/**
 * Generate the files of one language from the schema files, the views file, the constants file and the functions file.
 *
 * @param inputs The inputs schema file.
 * @param outputs The outputs schema file.
 * @param views The views file, and its schema.
 * @param constants The constants file, and its schema.
 * @param functions The functions file, and its schema.
 * @param language The language to generate.
 * @param directory The directory the files go to (the TypeScript files import the support module relative to it).
 * @returns The formatted content of each file, by its name.
 */
export async function generate(
    inputs: SchemaFile,
    outputs: SchemaFile,
    views: ViewsFiles,
    constants: ConstantsFiles,
    functions: FunctionsFiles,
    language: Language,
    directory: string,
): Promise<Map<string, string>> {
    const model = with_functions(
        with_constants(
            with_views(load_schema(inputs, outputs), views.views, views.schema),
            constants.constants,
            constants.schema,
            inputs,
        ),
        functions.functions,
        functions.schema,
    );
    return GENERATORS[language](inputs, outputs, model, directory);
}

// A schema file, read from its path.
function read_schema_file(path: string): SchemaFile {
    return { name: basename(path), schema: JSON.parse(readFileSync(path, "utf8")) };
}

if (import.meta.main) {
    const [
        inputs_path,
        outputs_path,
        views_path,
        views_schema_path,
        constants_path,
        constants_schema_path,
        functions_path,
        functions_schema_path,
        language,
        output_directory,
        ...extra
    ] = process.argv.slice(2);
    if (
        inputs_path === undefined ||
        outputs_path === undefined ||
        views_path === undefined ||
        views_schema_path === undefined ||
        constants_path === undefined ||
        constants_schema_path === undefined ||
        functions_path === undefined ||
        functions_schema_path === undefined ||
        !is_language(language) ||
        output_directory === undefined ||
        extra.length > 0
    ) {
        throw new Error(
            "usage: node scripts/generator/generate.ts <inputs.schema.json> <outputs.schema.json> <views.json> " +
                "<views.schema.json> <constants.json> <constants.schema.json> <functions.json> " +
                `<functions.schema.json> <${LANGUAGES.join("|")}> <output directory>`,
        );
    }
    const files = await generate(
        read_schema_file(inputs_path),
        read_schema_file(outputs_path),
        { views: read_schema_file(views_path), schema: read_schema_file(views_schema_path) },
        { constants: read_schema_file(constants_path), schema: read_schema_file(constants_schema_path) },
        { functions: read_schema_file(functions_path), schema: read_schema_file(functions_schema_path) },
        language,
        output_directory,
    );
    mkdirSync(output_directory, { recursive: true });
    for (const [name, content] of files) {
        writeFileSync(join(output_directory, name), content);
    }
}
