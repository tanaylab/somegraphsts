import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";

import { generate, is_language, LANGUAGES } from "../generator/generate.ts";
import type { SchemaFile } from "../generator/load_schema.ts";

const INPUTS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.schema.json");
const OUTPUTS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.outputs.schema.json");
const VIEWS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.views.json");
const VIEWS_SCHEMA = join(import.meta.dirname, "..", "..", "schema", "somegraphs.views.schema.json");
const CONSTANTS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.constants.json");
const CONSTANTS_SCHEMA = join(import.meta.dirname, "..", "..", "schema", "somegraphs.constants.schema.json");
const FUNCTIONS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.functions.json");
const FUNCTIONS_SCHEMA = join(import.meta.dirname, "..", "..", "schema", "somegraphs.functions.schema.json");
const GENERATOR = join(import.meta.dirname, "..", "generator", "generate.ts");
const GOLDEN = join(import.meta.dirname, "golden");

// The name of each golden file whose name differs from that of the generated file. The golden Python module has its own
// name, so the tests import it beside the module of the real schema.
const GOLDEN_NAMES: ReadonlyMap<string, string> = new Map([["somegraphs_schema.py", "fixture_somegraphs_schema.py"]]);

// The name of the golden file of a generated file.
function golden_name(name: string): string {
    return GOLDEN_NAMES.get(name) ?? name;
}

// A schema file of the fixtures.
function fixture_file(path: string): SchemaFile {
    return { name: basename(path), schema: JSON.parse(readFileSync(path, "utf8")) };
}

// Run the generator's command line, returning its exit status and its error output.
function run_generator(...parameters: string[]): { status: number | null; stderr: string } {
    const result = spawnSync(process.execPath, [GENERATOR, ...parameters], { encoding: "utf8" });
    return { status: result.status, stderr: result.stderr };
}

describe("generate", () => {
    for (const language of LANGUAGES) {
        it(`generates the golden ${language} files`, async () => {
            const golden_directory = join(GOLDEN, language);
            const files = await generate(
                fixture_file(INPUTS_FIXTURE),
                fixture_file(OUTPUTS_FIXTURE),
                { views: fixture_file(VIEWS_FIXTURE), schema: fixture_file(VIEWS_SCHEMA) },
                { constants: fixture_file(CONSTANTS_FIXTURE), schema: fixture_file(CONSTANTS_SCHEMA) },
                { functions: fixture_file(FUNCTIONS_FIXTURE), schema: fixture_file(FUNCTIONS_SCHEMA) },
                language,
                golden_directory,
            );
            assert.deepEqual([...files.keys()].map(golden_name).sort(), readdirSync(golden_directory).sort());
            for (const [name, content] of files) {
                const golden = golden_name(name);
                assert.equal(
                    content,
                    readFileSync(join(golden_directory, golden), "utf8"),
                    `${golden} differs from the golden file; if the change is intended, regenerate the goldens with: ` +
                        `node scripts/generator/generate.ts ${INPUTS_FIXTURE} ${OUTPUTS_FIXTURE} ${VIEWS_FIXTURE} ` +
                        `${VIEWS_SCHEMA} ${CONSTANTS_FIXTURE} ${CONSTANTS_SCHEMA} ${FUNCTIONS_FIXTURE} ` +
                        `${FUNCTIONS_SCHEMA} ${language} ${golden_directory}` +
                        (golden === name ? "" : `, then rename ${name} to ${golden} there`),
                );
            }
        });
    }

    it("knows its languages", () => {
        assert.equal(is_language("typescript"), true);
        assert.equal(is_language("julia"), true);
        assert.equal(is_language("python"), true);
        assert.equal(is_language("r"), true);
        assert.equal(is_language("cobol"), false);
        assert.equal(is_language(undefined), false);
    });

    it("writes the files from the command line", () => {
        const directory = mkdtempSync(join(tmpdir(), "generate-"));
        try {
            const { status, stderr } = run_generator(
                INPUTS_FIXTURE,
                OUTPUTS_FIXTURE,
                VIEWS_FIXTURE,
                VIEWS_SCHEMA,
                CONSTANTS_FIXTURE,
                CONSTANTS_SCHEMA,
                FUNCTIONS_FIXTURE,
                FUNCTIONS_SCHEMA,
                "typescript",
                directory,
            );
            assert.equal(status, 0, stderr);
            assert.deepEqual(readdirSync(directory).sort(), readdirSync(join(GOLDEN, "typescript")).sort());
        } finally {
            rmSync(directory, { recursive: true });
        }
    });

    const files = [
        INPUTS_FIXTURE,
        OUTPUTS_FIXTURE,
        VIEWS_FIXTURE,
        VIEWS_SCHEMA,
        CONSTANTS_FIXTURE,
        CONSTANTS_SCHEMA,
        FUNCTIONS_FIXTURE,
        FUNCTIONS_SCHEMA,
    ];
    for (const parameters of [
        [],
        [...files, "cobol", "out"],
        [...files, "typescript"],
        [...files.slice(0, 6), "typescript", "out"],
        [INPUTS_FIXTURE, OUTPUTS_FIXTURE, VIEWS_FIXTURE, VIEWS_SCHEMA, "typescript", "out"],
        [INPUTS_FIXTURE, OUTPUTS_FIXTURE, "typescript", "out"],
        [...files, "typescript", "a", "b"],
    ]) {
        it(`rejects the command line parameters ${JSON.stringify(parameters.map((path) => basename(path)))}`, () => {
            const { status, stderr } = run_generator(...parameters);
            assert.notEqual(status, 0);
            assert.match(stderr, /usage: node scripts\/generator\/generate\.ts/);
        });
    }
});
