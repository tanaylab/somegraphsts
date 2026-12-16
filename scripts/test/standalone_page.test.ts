import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { standalone_page } from "../standalone_page.ts";

const STANDALONE_PAGE = join(import.meta.dirname, "..", "standalone_page.ts");

// A source of a standalone page, with the token of the bundle's integrity.
const SOURCE = '<script data-integrity="{{BUNDLE_INTEGRITY}}"><!--SOMEGRAPHS_BUNDLE--></script>\n';

// The directory of the fake package.
let root = "";

before(() => {
    root = mkdtempSync(join(tmpdir(), "standalone-page-"));
    mkdirSync(join(root, "somegraphs"));
    writeFileSync(join(root, "somegraphs", "package.json"), JSON.stringify({ name: "somegraphs", version: "0.1.0" }));
    writeFileSync(join(root, "somegraphs", "somegraphs.iife.js"), "somegraphs\r\n");
});

after(() => {
    rmSync(root, { recursive: true });
});

describe("standalone_page", () => {
    it("replaces the token of the bundle's integrity", () => {
        assert.equal(
            standalone_page(SOURCE, "sha384-b"),
            '<script data-integrity="sha384-b"><!--SOMEGRAPHS_BUNDLE--></script>\n',
        );
    });

    it("fails unless the source holds the token once", () => {
        assert.throws(
            () => standalone_page("", "sha384-b"),
            new Error("the source of the standalone page has 0 tokens {{BUNDLE_INTEGRITY}}"),
        );
        assert.throws(
            () => standalone_page(SOURCE + SOURCE, "sha384-b"),
            new Error("the source of the standalone page has 2 tokens {{BUNDLE_INTEGRITY}}"),
        );
    });
});

describe("standalone_page.ts", () => {
    it("writes the template of a standalone page, with the integrity of the bundle's file", () => {
        const source_path = join(root, "source.html");
        const output_path = join(root, "standalone.html");
        writeFileSync(source_path, SOURCE);
        const result = spawnSync(
            process.execPath,
            [STANDALONE_PAGE, source_path, join(root, "somegraphs"), output_path],
            {
                encoding: "utf8",
            },
        );
        assert.equal(result.status, 0, result.stderr);
        const integrity = `sha384-${createHash("sha384").update("somegraphs\r\n").digest("base64")}`;
        assert.equal(readFileSync(output_path, "utf8"), standalone_page(SOURCE, integrity));
    });

    it("fails without its arguments", () => {
        const result = spawnSync(process.execPath, [STANDALONE_PAGE], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /usage: node scripts\/standalone_page\.ts/);
    });
});
