import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { check_inline_script, standalone_page } from "../standalone_page.ts";

const STANDALONE_PAGE = join(import.meta.dirname, "..", "standalone_page.ts");

// A source of a standalone page, with the token of the bundle's integrity.
const SOURCE = '<script data-integrity="{{BUNDLE_INTEGRITY}}"><!--SOMEGRAPHS_BUNDLE--></script>\n';

// Scripts which can't be in an inline script element, and scripts which can.
const BAD_SCRIPTS = ["a('</script>')", "a('</SCRIPT')", "a('<!--', '<script>')", "a('<!--\n<Script/')"];
const GOOD_SCRIPTS = ["a('<!--')", "a('<script>')", "a('<!--', '<scripts')", "a('<script>', '<!--')"];

// The directory of the fake package.
let root = "";

before(() => {
    root = mkdtempSync(join(tmpdir(), "standalone-page-"));
    mkdirSync(join(root, "somegraphs"));
    writeFileSync(join(root, "somegraphs", "package.json"), JSON.stringify({ name: "somegraphs", version: "0.1.0" }));
    writeFileSync(join(root, "somegraphs", "somegraphs.iife.js"), "somegraphs\r\n");
    writeFileSync(join(root, "somegraphs", "somegraphs.pdf.js"), "pdf\n");
    writeFileSync(join(root, "somegraphs", "somegraphs.subset.js"), "subset\n");
    writeFileSync(join(root, "plotly.min.js"), "plotly\n");
});

after(() => {
    rmSync(root, { recursive: true });
});

// Write a script into a file of the root, and give its path.
function script_file(name: string, script: string): string {
    const path = join(root, name);
    writeFileSync(path, script);
    return path;
}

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

describe("check_inline_script", () => {
    it("fails for a script which holds </script, or <!-- and then <script", () => {
        for (const script of BAD_SCRIPTS) {
            const path = script_file("bad.js", script);
            assert.throws(
                () => {
                    check_inline_script(path);
                },
                new Error(`the script ${path} can't be in an inline script element`),
            );
        }
        for (const script of GOOD_SCRIPTS) {
            check_inline_script(script_file("good.js", script));
        }
    });
});

describe("standalone_page.ts", () => {
    // Run the script on the fake package, with a plotly.js file.
    function run(plotly_path: string): SpawnSyncReturns<string> {
        const source_path = join(root, "source.html");
        writeFileSync(source_path, SOURCE);
        const script_arguments = [source_path, join(root, "somegraphs"), plotly_path, join(root, "standalone.html")];
        return spawnSync(process.execPath, [STANDALONE_PAGE, ...script_arguments], { encoding: "utf8" });
    }

    it("writes the template of a standalone page, with the integrity of the bundle's file", () => {
        const result = run(join(root, "plotly.min.js"));
        assert.equal(result.status, 0, result.stderr);
        const integrity = `sha384-${createHash("sha384").update("somegraphs\r\n").digest("base64")}`;
        assert.equal(readFileSync(join(root, "standalone.html"), "utf8"), standalone_page(SOURCE, integrity));
    });

    it("fails unless each of the scripts can be in an inline script element", () => {
        const plotly_path = script_file("bad_plotly.min.js", "a('</script>')");
        let result = run(plotly_path);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /the script .*bad_plotly\.min\.js can't be in an inline script element/);

        for (const [name, text] of [
            ["somegraphs.iife.js", "somegraphs\r\n"],
            ["somegraphs.pdf.js", "pdf\n"],
            ["somegraphs.subset.js", "subset\n"],
        ] as const) {
            const path = join(root, "somegraphs", name);
            writeFileSync(path, "a('</script>')");
            try {
                result = run(join(root, "plotly.min.js"));
            } finally {
                writeFileSync(path, text);
            }
            assert.notEqual(result.status, 0);
            assert.match(
                result.stderr,
                new RegExp(`the script .*${name.replaceAll(".", "\\.")} can't be in an inline`),
            );
        }
    });

    it("fails without its arguments", () => {
        const result = spawnSync(process.execPath, [STANDALONE_PAGE], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /usage: node scripts\/standalone_page\.ts/);
    });
});
