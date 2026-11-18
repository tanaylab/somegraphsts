// The npm development dependencies of ../ts which the scripts use. The scripts live outside ../ts, so they load these
// from there explicitly.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The directory of the TypeScript sources, where the npm development dependencies are installed. */
export const TYPESCRIPT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "ts");

const requireTool = createRequire(join(TYPESCRIPT_ROOT, "package.json"));

// The parts of prettier the scripts use.
interface Prettier {
    format(source: string, options: object): Promise<string>;
    resolveConfig(path: string): Promise<object | null>;
}

const prettier = requireTool("prettier") as Prettier;

/** The parts of an ajv instance the scripts use. */
export interface Ajv {
    addSchema(schema: object, key: string): Ajv;
}

/** Create an ajv instance for JSON Schema 2020-12. */
export const Ajv2020 = (requireTool("ajv/dist/2020") as { default: new (options: object) => Ajv }).default;

/** Generate the standalone code of the schemas named by `references` (exported under their keys). */
export const standaloneCode = (
    requireTool("ajv/dist/standalone") as { default: (ajv: Ajv, references: Record<string, string>) => string }
).default;

/**
 * Format a source with prettier, using the configuration of the TypeScript sources.
 *
 * @param source The source to format.
 * @param fileName The name of the file (its extension selects the language).
 * @returns The formatted source.
 */
export async function formatted(source: string, fileName: string): Promise<string> {
    const sourcePath = join(TYPESCRIPT_ROOT, "src", fileName);
    const options = (await prettier.resolveConfig(sourcePath)) ?? {};
    return prettier.format(source, { ...options, filepath: sourcePath });
}
