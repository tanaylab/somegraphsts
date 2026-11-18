import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";

import { generate, isLanguage, LANGUAGES } from "../generator/generate.ts";
import type { SchemaFile } from "../generator/load_schema.ts";

const INPUTS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.schema.json");
const OUTPUTS_FIXTURE = join(import.meta.dirname, "fixtures", "somegraphs.outputs.schema.json");
const GENERATOR = join(import.meta.dirname, "..", "generator", "generate.ts");
const GOLDEN = join(import.meta.dirname, "golden");

// A schema file of the fixtures.
function fixtureFile(path: string): SchemaFile {
    return { name: basename(path), schema: JSON.parse(readFileSync(path, "utf8")) };
}

// Run the generator's command line, returning its exit status and its error output.
function runGenerator(...parameters: string[]): { status: number | null; stderr: string } {
    const result = spawnSync(process.execPath, [GENERATOR, ...parameters], { encoding: "utf8" });
    return { status: result.status, stderr: result.stderr };
}

describe("generate", () => {
    for (const language of LANGUAGES) {
        it(`generates the golden ${language} files`, async () => {
            const files = await generate(fixtureFile(INPUTS_FIXTURE), fixtureFile(OUTPUTS_FIXTURE), language);
            const goldenDirectory = join(GOLDEN, language);
            assert.deepEqual([...files.keys()].sort(), readdirSync(goldenDirectory).sort());
            for (const [name, content] of files) {
                assert.equal(
                    content,
                    readFileSync(join(goldenDirectory, name), "utf8"),
                    `${name} differs from the golden file; if the change is intended, regenerate the goldens with: ` +
                        `node scripts/generator/generate.ts ${INPUTS_FIXTURE} ${OUTPUTS_FIXTURE} ${language} ` +
                        goldenDirectory,
                );
            }
        });
    }

    it("knows its languages", () => {
        assert.equal(isLanguage("typescript"), true);
        assert.equal(isLanguage("cobol"), false);
        assert.equal(isLanguage(undefined), false);
    });

    it("writes the files from the command line", () => {
        const directory = mkdtempSync(join(tmpdir(), "generate-"));
        try {
            const { status, stderr } = runGenerator(INPUTS_FIXTURE, OUTPUTS_FIXTURE, "typescript", directory);
            assert.equal(status, 0, stderr);
            assert.deepEqual(readdirSync(directory).sort(), readdirSync(join(GOLDEN, "typescript")).sort());
        } finally {
            rmSync(directory, { recursive: true });
        }
    });

    for (const parameters of [
        [],
        [INPUTS_FIXTURE, OUTPUTS_FIXTURE, "cobol", "out"],
        [INPUTS_FIXTURE, OUTPUTS_FIXTURE, "typescript"],
        [INPUTS_FIXTURE, OUTPUTS_FIXTURE, "typescript", "a", "b"],
    ]) {
        it(`rejects the command line parameters ${JSON.stringify(parameters.map((path) => basename(path)))}`, () => {
            const { status, stderr } = runGenerator(...parameters);
            assert.notEqual(status, 0);
            assert.match(stderr, /usage: node scripts\/generator\/generate\.ts/);
        });
    }
});
