import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { Script } from "node:vm";

import {
    BUNDLE_INTEGRITY_TOKEN,
    cdn_file,
    type CdnFile,
    error_box_code,
    small_page,
    small_page_module,
} from "../small_page.ts";

const SMALL_PAGE = join(import.meta.dirname, "..", "small_page.ts");

// The integrity of some bytes.
function integrity(bytes: string): string {
    return `sha384-${createHash("sha384").update(bytes).digest("base64")}`;
}

// The line of the source of a small page which the code of the error box replaces.
const ERROR_BOX_LINE = "    // {{ERROR_BOX}}\n";

// A source of a small page, with the tokens of 2 files, and the line of the error box.
const SOURCE =
    '<script src="{{A_URL}}" integrity="{{A_INTEGRITY}}"></script>\n<a href="{{B_URL}}" x="{{B_INTEGRITY}}">\n' +
    `<script>\n${ERROR_BOX_LINE}</script>\n`;

// The code of an error box, with an empty line.
const ERROR_BOX_SCRIPT = "function box() {\n    return 1;\n\n}";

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

describe("error_box_code", () => {
    it("gives the JavaScript of error_box, formatted", async () => {
        const code = await error_box_code();
        assert.match(code, /^function error_box\(kind, path, message\) \{\n {4}const monospace = /);
        assert.match(code, /\n\}$/);
        assert.doesNotMatch(code, /: string|HTMLElement/);
        assert.doesNotThrow(() => new Script(code));
    });
});

describe("small_page", () => {
    it("replaces the tokens of each file, and the line of the error box by its code, at the line's indentation", () => {
        assert.equal(
            small_page(SOURCE, FILES, ERROR_BOX_SCRIPT),
            '<script src="https://a/a.js" integrity="sha384-a"></script>\n<a href="https://b/b.js" x="sha384-b">\n' +
                "<script>\n    function box() {\n        return 1;\n\n    }\n</script>\n",
        );
    });

    it("fails unless the source holds each token of each file once", () => {
        assert.throws(
            () => small_page(SOURCE.replace("{{A_URL}}", ""), FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has 0 tokens {{A_URL}}"),
        );
        assert.throws(
            () => small_page(SOURCE + "{{B_INTEGRITY}}", FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has 2 tokens {{B_INTEGRITY}}"),
        );
    });

    it("fails unless the source holds the line of the error box once, with nothing else on it", () => {
        assert.throws(
            () => small_page(SOURCE.replace(ERROR_BOX_LINE, ""), FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has 0 lines // {{ERROR_BOX}}"),
        );
        assert.throws(
            () => small_page(SOURCE.replace(ERROR_BOX_LINE, "    box(); // {{ERROR_BOX}}\n"), FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has 0 lines // {{ERROR_BOX}}"),
        );
        assert.throws(
            () => small_page(SOURCE + ERROR_BOX_LINE, FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has 2 lines // {{ERROR_BOX}}"),
        );
    });

    it("fails on a token of no file", () => {
        assert.throws(
            () => small_page(SOURCE + "{{C_URL}}", FILES, ERROR_BOX_SCRIPT),
            new Error("the source of the small page has the unknown token {{C_URL}}"),
        );
    });

    it("keeps a token which is the value of a file", () => {
        const files = { ...FILES, B: { url: "https://b/b.js", integrity: "{{B_INTEGRITY}}" } };
        assert.match(
            small_page(SOURCE, files, ERROR_BOX_SCRIPT),
            /<a href="https:\/\/b\/b.js" x="\{\{B_INTEGRITY\}\}">/,
        );
    });
});

describe("small_page_module", () => {
    it("gives a module which holds the template in base64, and the token of the bundle's integrity", async () => {
        const template = `<script integrity="${BUNDLE_INTEGRITY_TOKEN}"></script>\n<!--SOMEGRAPHS_TITLE-->\n\u00e9`;
        const module = await small_page_module(template, "source.html");
        assert.match(module, /^\/\/ Generated by scripts\/small_page\.ts from source\.html\. Do not edit\.\n/);
        assert.doesNotMatch(module, /<\/script|<!--/);
        const base64 = /SMALL_PAGE_TEMPLATE_BASE64 =\s*"([^"]*)";/.exec(module)?.[1];
        assert.equal(Buffer.from(base64 ?? "", "base64").toString("utf8"), template);
        assert.match(module, /export const BUNDLE_INTEGRITY_TOKEN = "\{\{BUNDLE_INTEGRITY\}\}";/);
    });
});

describe("small_page.ts", () => {
    it("writes the template of a small page", async () => {
        const source_path = join(root, "source.html");
        const output_path = join(root, "small.html");
        writeFileSync(
            source_path,
            ["PLOTLY", "BUNDLE"].map((name) => `{{${name}_URL}} {{${name}_INTEGRITY}}\n`).join("") +
                "// {{ERROR_BOX}}\n",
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
                await error_box_code(),
                "",
            ].join("\n"),
        );
    });

    it("writes the module of the template for the bundle, without the bundle's file", async () => {
        const source_path = join(root, "source.html");
        const output_path = join(root, "small_page_template.ts");
        writeFileSync(
            source_path,
            ["PLOTLY", "BUNDLE"].map((name) => `{{${name}_URL}} {{${name}_INTEGRITY}}\n`).join("") +
                "// {{ERROR_BOX}}\n",
        );
        const result = spawnSync(
            process.execPath,
            [SMALL_PAGE, source_path, join(root, "plotly"), join(root, "nested"), output_path],
            { encoding: "utf8" },
        );
        assert.equal(result.status, 0, result.stderr);
        const template = [
            `https://cdn.jsdelivr.net/npm/plotly.js-dist-min@4.3.1/plotly.min.js ${integrity("plotly")}`,
            `https://cdn.jsdelivr.net/npm/nested@1.2.3/somegraphs.iife.js ${BUNDLE_INTEGRITY_TOKEN}`,
            await error_box_code(),
            "",
        ].join("\n");
        assert.equal(readFileSync(output_path, "utf8"), await small_page_module(template, source_path));
    });

    it("fails on an output which isn't an .html or a .ts file", () => {
        const result = spawnSync(
            process.execPath,
            [SMALL_PAGE, join(root, "source.html"), join(root, "plotly"), join(root, "somegraphs"), "small.js"],
            { encoding: "utf8" },
        );
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /the output isn't an \.html or a \.ts file: small\.js/);
    });

    it("fails without its arguments", () => {
        const result = spawnSync(process.execPath, [SMALL_PAGE], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /usage: node scripts\/small_page\.ts/);
    });
});
