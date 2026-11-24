import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
    type Definitions,
    type FieldText,
    find_differences,
    type ListedDifference,
    listing_problems,
} from "../reference/compare.ts";

const COMPARE = join(import.meta.dirname, "..", "reference", "compare.ts");

// A field with a type and a default.
function field(name: string, type: string | null = "Int", default_text: string | null = null): FieldText {
    return { name, type, default: default_text };
}

// Definitions of only structs, with the exported names.
function structs(by_name: Record<string, readonly FieldText[]>, exports: readonly string[] = []): Definitions {
    return { structs: by_name, enums: {}, exports };
}

describe("find_differences", () => {
    it("finds nothing in equal types", () => {
        const definitions: Definitions = {
            structs: { A: [field("x")] },
            enums: { E: ["P", "Q"] },
            exports: ["A", "E"],
        };
        assert.deepEqual(find_differences(definitions, definitions, "julia"), []);
    });

    it("skips private types, in both", () => {
        const reference: Definitions = { structs: { _A: [field("x")] }, enums: { _F: [] }, exports: ["_A", "_F"] };
        const ours: Definitions = { structs: { _B: [field("y")] }, enums: { _E: [] }, exports: [] };
        assert.deepEqual(find_differences(reference, ours, "julia"), []);
    });

    it("finds the exported types only the reference has, after those of ours", () => {
        const reference: Definitions = {
            structs: { A: [], B: [], D: [] },
            enums: { E: [], F: [] },
            exports: ["B", "E"],
        };
        const ours: Definitions = { structs: { A: [], C: [] }, enums: {}, exports: [] };
        assert.deepEqual(find_differences(reference, ours, "python"), [
            { name: "C", aspect: "only ours" },
            { name: "B", aspect: "only theirs" },
            { name: "E", aspect: "only theirs" },
        ]);
    });

    it("finds the types only ours has", () => {
        const ours: Definitions = { structs: { A: [] }, enums: { E: [] }, exports: [] };
        assert.deepEqual(find_differences(structs({}), ours, "python"), [
            { name: "A", aspect: "only ours" },
            { name: "E", aspect: "only ours" },
        ]);
    });

    it("finds a struct which is an enum, and an enum which is a struct", () => {
        const reference: Definitions = { structs: { B: [] }, enums: { A: [] }, exports: ["A", "B"] };
        const ours: Definitions = { structs: { A: [] }, enums: { B: [] }, exports: [] };
        assert.deepEqual(find_differences(reference, ours, "julia"), [
            { name: "A", aspect: "kind", reference: "enum", ours: "struct" },
            { name: "B", aspect: "kind", reference: "struct", ours: "enum" },
        ]);
    });

    it("finds different enum values", () => {
        const reference: Definitions = { structs: {}, enums: { E: ["P", "Q"] }, exports: [] };
        const ours: Definitions = { structs: {}, enums: { E: ["Q", "P"] }, exports: [] };
        assert.deepEqual(find_differences(reference, ours, "julia"), [
            { name: "E", aspect: "values", reference: ["P", "Q"], ours: ["Q", "P"] },
        ]);
    });

    it("finds missing, extra and reordered fields", () => {
        const reference = structs({ A: [field("x"), field("y"), field("z")] });
        const ours = structs({ A: [field("z"), field("x"), field("w")] });
        assert.deepEqual(find_differences(reference, ours, "julia"), [
            { name: "A", field: "y", aspect: "missing field" },
            { name: "A", field: "w", aspect: "extra field" },
            { name: "A", aspect: "order", reference: ["x", "z"], ours: ["z", "x"] },
        ]);
    });

    it("finds different types, and different defaults in Julia only", () => {
        const reference = structs({ A: [field("x", "Int", "1")] });
        const ours = structs({ A: [field("x", "Integer", "2")] });
        assert.deepEqual(find_differences(reference, ours, "julia"), [
            { name: "A", field: "x", aspect: "type", reference: "Int", ours: "Integer" },
            { name: "A", field: "x", aspect: "default", reference: "1", ours: "2" },
        ]);
        assert.deepEqual(find_differences(reference, ours, "python"), [
            { name: "A", field: "x", aspect: "type", reference: "Int", ours: "Integer" },
        ]);
    });
});

describe("listing_problems", () => {
    const listed: ListedDifference[] = [
        { language: "julia", name: "A", aspect: "only ours", reason: "internal" },
        { language: "python", name: "B", aspect: "only ours", reason: "internal" },
    ];

    it("accepts listed differences, ignoring those of other languages", () => {
        assert.deepEqual(listing_problems([{ name: "A", aspect: "only ours" }], listed, "julia"), []);
    });

    it("rejects unlisted and stale differences", () => {
        assert.deepEqual(listing_problems([{ name: "C", aspect: "only ours" }], listed, "julia"), [
            'unlisted: {"language":"julia","name":"C","aspect":"only ours"}',
            'stale: {"language":"julia","name":"A","aspect":"only ours","reason":"internal"}',
        ]);
    });
});

describe("the command line", () => {
    // Run the comparison on files of the given contents, returning its exit status and its outputs.
    function run_compare(
        language: string,
        reference: Definitions,
        ours: Definitions,
        listed: readonly ListedDifference[],
    ): { status: number | null; stdout: string; stderr: string } {
        const directory = mkdtempSync(join(tmpdir(), "compare-"));
        try {
            const paths = ["snapshot.json", "ours.json", "differences.json"].map((name) => join(directory, name));
            const contents = [{ commit: "0", definitions: reference }, ours, listed];
            paths.forEach((path, index) => {
                writeFileSync(path, JSON.stringify(contents[index]));
            });
            const result = spawnSync(process.execPath, [COMPARE, language, ...paths], { encoding: "utf8" });
            return { status: result.status, stdout: result.stdout, stderr: result.stderr };
        } finally {
            rmSync(directory, { recursive: true });
        }
    }

    it("counts the shared types and the listed exported types missing from the schema", () => {
        const reference: Definitions = { structs: { A: [], B: [], C: [] }, enums: { E: [] }, exports: ["A", "B", "E"] };
        const listed: ListedDifference[] = [
            { language: "julia", name: "B", aspect: "only theirs", reason: "internal" },
        ];
        const ours: Definitions = { structs: { A: [] }, enums: { E: [] }, exports: [] };
        const result = run_compare("julia", reference, ours, listed);
        assert.equal(result.status, 0);
        assert.equal(result.stdout, "julia: 2 shared types, 1 missing from the schema\n");
    });

    it("fails on a problem", () => {
        const result = run_compare("python", structs({}), structs({ A: [] }), []);
        assert.equal(result.status, 1);
        assert.equal(result.stderr, 'unlisted: {"language":"python","name":"A","aspect":"only ours"}\n');
    });

    it("fails on an unlisted exported type only the reference has", () => {
        const result = run_compare("julia", structs({ A: [] }, ["A"]), structs({}), []);
        assert.equal(result.status, 1);
        assert.equal(result.stderr, 'unlisted: {"language":"julia","name":"A","aspect":"only theirs"}\n');
    });

    it("fails on a wrong usage", () => {
        const result = spawnSync(process.execPath, [COMPARE, "r"], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /usage: node scripts\/reference\/compare.ts <julia\|python>/);
    });
});
