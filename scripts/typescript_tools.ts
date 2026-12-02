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

/** The parts of an ajv instance the scripts use. */
export interface Ajv {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- ajv's name.
    addSchema(schema: object, key: string): Ajv;
}

/** Create an ajv instance for JSON Schema 2020-12. */
// eslint-disable-next-line @typescript-eslint/naming-convention -- ajv's class.
export const Ajv2020 = (require_tool("ajv/dist/2020") as { default: new (options: object) => Ajv }).default;

/** Generate the standalone code of the schemas named by `references` (exported under their keys). */
export const standalone_code = (
    require_tool("ajv/dist/standalone") as { default: (ajv: Ajv, references: Record<string, string>) => string }
).default;

/* eslint-disable @typescript-eslint/naming-convention -- opentype.js's names. */

/** The parts of a GSUB ligature substitution subtable (lookup type 4) the scripts use. */
export interface OpentypeLigatureSubtable {
    coverage: object;
    // The ligatures of each glyph of the coverage, in its order: the glyphs which follow it, and the ligature glyph.
    ligatureSets: readonly (readonly { components: readonly number[]; ligGlyph: number }[])[];
}

/** The parts of an opentype.js GSUB table the scripts use. */
export interface OpentypeGsub {
    scripts: readonly { tag: string; script: { defaultLangSys: { featureIndexes: readonly number[] } } }[];
    features: readonly { tag: string; feature: { lookupListIndexes: readonly number[] } }[];
    lookups: readonly { lookupType: number; subtables: readonly OpentypeLigatureSubtable[] }[];
}

/** The parts of an opentype.js font the scripts use. */
export interface OpentypeFont {
    unitsPerEm: number;
    glyphs: { get(index: number): { advanceWidth: number | undefined } };
    tables: { gsub: OpentypeGsub | undefined };
    substitution: { expandCoverage(coverage: object): number[] };
    charToGlyphIndex(character: string): number;
    getKerningValue(left_index: number, right_index: number): number;
}

/* eslint-enable @typescript-eslint/naming-convention */

/** The opentype.js font parser. */
export const opentype = require_tool("opentype.js") as { parse(buffer: ArrayBufferLike): OpentypeFont };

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
