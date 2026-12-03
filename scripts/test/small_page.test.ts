import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { cdn_file, type CdnFile, small_page } from "../small_page.ts";

const SMALL_PAGE = join(import.meta.dirname, "..", "small_page.ts");

// The integrity of some bytes.
function integrity(bytes: string): string {
    return `sha384-${createHash("sha384").update(bytes).digest("base64")}`;
}

// A source of a small page, with the tokens of 2 files.
const SOURCE =
    '<script src="{{A_URL}}" integrity="{{A_INTEGRITY}}"></script>\n<a href="{{B_URL}}" x="{{B_INTEGRITY}}">\n';

// The files of the source's tokens.
const FILES: Readonly<Record<string, CdnFile>> = {
    A: { url: "https://a/a.js", integrity: "sha384-a" },
    B: { url: "https://b/b.js", integrity: "sha384-b" },
};

// The directory of the fake packages.
let root = "";

// Write a fake package: its package.json, and its files.
function write_package(directory: string, manifest: object, files: Readonly<Record<string, string>>): void {
    mkdirSync(join(root, directory), { recursive: true });
    writeFileSync(join(root, directory, "package.json"), JSON.stringify(manifest));
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(root, directory, name, ".."), { recursive: true });
        writeFileSync(join(root, directory, name), text);
    }
}

before(() => {
    root = mkdtempSync(join(tmpdir(), "small-page-"));
    write_package("plotly", { name: "plotly.js-dist-min", version: "4.3.1" }, { "plotly.min.js": "plotly" });
    write_package("somegraphs", { name: "somegraphs", version: "0.1.0" }, { "somegraphs.iife.js": "somegraphs" });
    write_package("nested", { name: "nested", version: "1.2.3" }, { "lib/file.js": "nested" });
    write_package("unnamed", { version: "1.0.0" }, {});
    write_package("unsafe", { name: "unsafe", version: '1.0.0"' }, { "file.js": "" });
});

after(() => {
    rmSync(root, { recursive: true });
});

describe("cdn_file", () => {
    it("gives the jsDelivr URL of a file at its package's version, and the file's integrity", () => {
        assert.deepEqual(cdn_file(join(root, "nested"), "lib/file.js"), {
            url: "https://cdn.jsdelivr.net/npm/nested@1.2.3/lib/file.js",
            integrity: integrity("nested"),
        });
    });

    it("fails on a package without a name or a version", () => {
        assert.throws(
            () => cdn_file(join(root, "unnamed"), "file.js"),
            new Error(`no name or version in ${join(root, "unnamed", "package.json")}`),
        );
    });

    it("fails on a URL which can't be in a page as is", () => {
        assert.throws(
            () => cdn_file(join(root, "unsafe"), "file.js"),
            new Error("the URL https://cdn.jsdelivr.net/npm/unsafe@1.0.0\"/file.js can't be in a page as is"),
        );
    });
});

describe("small_page", () => {
    it("replaces the tokens of each file", () => {
        assert.equal(
            small_page(SOURCE, FILES),
            '<script src="https://a/a.js" integrity="sha384-a"></script>\n<a href="https://b/b.js" x="sha384-b">\n',
        );
    });

    it("fails unless the source holds each token of each file once", () => {
        assert.throws(
            () => small_page(SOURCE.replace("{{A_URL}}", ""), FILES),
            new Error("the source of the small page has 0 tokens {{A_URL}}"),
        );
        assert.throws(
            () => small_page(SOURCE + "{{B_INTEGRITY}}", FILES),
            new Error("the source of the small page has 2 tokens {{B_INTEGRITY}}"),
        );
    });

    it("fails on a token of no file", () => {
        assert.throws(
            () => small_page(SOURCE + "{{C_URL}}", FILES),
            new Error("the source of the small page has the unknown token {{C_URL}}"),
        );
    });
});

describe("small_page.ts", () => {
    it("writes the template of a small page", () => {
        const source_path = join(root, "source.html");
        const output_path = join(root, "small.html");
        writeFileSync(
            source_path,
            ["PLOTLY", "BUNDLE"].map((name) => `{{${name}_URL}} {{${name}_INTEGRITY}}\n`).join(""),
        );
        const result = spawnSync(
            process.execPath,
            [SMALL_PAGE, source_path, join(root, "plotly"), join(root, "somegraphs"), output_path],
            { encoding: "utf8" },
        );
        assert.equal(result.status, 0, result.stderr);
        assert.equal(
            readFileSync(output_path, "utf8"),
            [
                `https://cdn.jsdelivr.net/npm/plotly.js-dist-min@4.3.1/plotly.min.js ${integrity("plotly")}`,
                `https://cdn.jsdelivr.net/npm/somegraphs@0.1.0/somegraphs.iife.js ${integrity("somegraphs")}`,
                "",
            ].join("\n"),
        );
    });

    it("fails without its arguments", () => {
        const result = spawnSync(process.execPath, [SMALL_PAGE], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /usage: node scripts\/small_page\.ts/);
    });
});
