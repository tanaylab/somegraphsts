// The npm development dependencies of ../ts which the scripts use. The scripts live outside ../ts, so they load these
// from there explicitly.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The directory of the TypeScript sources, where the npm development dependencies are installed. */
export const TYPESCRIPT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "ts");

const require_tool = createRequire(join(TYPESCRIPT_ROOT, "package.json"));

// The parts of prettier the scripts use.
interface Prettier {
    format(source: string, options: object): Promise<string>;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- prettier's name.
    resolveConfig(path: string): Promise<object | null>;
}

const prettier = require_tool("prettier") as Prettier;

/** The parts of an ajv validation function the scripts use. */
export interface AjvValidate {
    (value: unknown): boolean;
    /** The errors of the last validation, if it failed. */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- ajv's name.
    readonly errors?: readonly { readonly instancePath: string; readonly message?: string }[] | null;
}

/** The parts of an ajv instance the scripts use. */
export interface Ajv {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- ajv's name.
    addSchema(schema: object, key: string): Ajv;
    compile(schema: object): AjvValidate;
}

/** Create an ajv instance for JSON Schema 2020-12. */
// eslint-disable-next-line @typescript-eslint/naming-convention -- ajv's class.
export const Ajv2020 = (require_tool("ajv/dist/2020") as { default: new (options: object) => Ajv }).default;

/** Generate the standalone code of the schemas named by `references` (exported under their keys). */
export const standalone_code = (
    require_tool("ajv/dist/standalone") as { default: (ajv: Ajv, references: Record<string, string>) => string }
).default;

/**
 * Format a source with prettier, using the configuration of the TypeScript sources.
 *
 * @param source The source to format.
 * @param file_name The name of the file (its extension selects the language).
 * @returns The formatted source.
 */
export async function formatted(source: string, file_name: string): Promise<string> {
    const source_path = join(TYPESCRIPT_ROOT, "src", file_name);
    const options = (await prettier.resolveConfig(source_path)) ?? {};
    return prettier.format(source, { ...options, filepath: source_path });
}
