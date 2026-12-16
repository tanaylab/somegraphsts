// Write the template of a small page from its source. The page loads plotly.js and our classic-script bundle from
// jsDelivr, each at the exact version of its npm package, and only if the file has the integrity of the very file the
// build has. The source holds 2 tokens per file: `{{<name>_URL}}` and `{{<name>_INTEGRITY}}`. It also holds the line
// `// {{ERROR_BOX}}` in a script. There the page gets the code of `error_box` (see ts/src/render/error_box.ts), so it
// shows the error box of `show_error` when the bundle doesn't load.
//
// An output `.html` file gets the template. An output `.ts` file gets a generated TypeScript module, which holds the
// template for the bundle. A file can't hold its own integrity, so this template keeps the token
// `{{BUNDLE_INTEGRITY}}`, and the bundle's file isn't read.
//
// Usage: node scripts/small_page.ts <source.html> <plotly.js-dist-min> <somegraphs> <output.html|output.ts>
// Each package is the directory of an npm package, with its package.json.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { error_box } from "../ts/src/render/error_box.ts";
import { formatted } from "./typescript_tools.ts";

/** A file of an npm package, which a page loads from jsDelivr. */
export interface CdnFile {
    /** The URL of the file at the package's exact version. */
    readonly url: string;
    /** The subresource integrity of the file: `sha384-<base64 of its SHA-384>`. */
    readonly integrity: string;
}

/** The token of the integrity of the bundle, which the template of the bundle keeps. */
export const BUNDLE_INTEGRITY_TOKEN = "{{BUNDLE_INTEGRITY}}";

// The characters a URL may hold, so it can be in an attribute and in a script's string as is.
const SAFE_URL = /^[\w@/.:+-]+$/;

// The tokens of the source.
const TOKENS = /\{\{[^{}]*\}\}/g;

// The line of a script of the source which the code of the error box replaces (after its indentation).
const ERROR_BOX_LINE = "// {{ERROR_BOX}}";

/**
 * The jsDelivr URL of a file of an npm package, at the package's exact version.
 *
 * @param package_directory The directory of the package, with its package.json.
 * @param path The path of the file in the package.
 * @returns The file's URL.
 */
export function cdn_url(package_directory: string, path: string): string {
    const manifest_path = join(package_directory, "package.json");
    const manifest = JSON.parse(readFileSync(manifest_path, "utf8")) as Record<string, unknown>;
    const { name, version } = manifest;
    if (typeof name !== "string" || typeof version !== "string") {
        throw new Error(`no name or version in ${manifest_path}`);
    }
    const url = `https://cdn.jsdelivr.net/npm/${name}@${version}/${path}`;
    if (!SAFE_URL.test(url)) {
        throw new Error(`the URL ${url} can't be in a page as is`);
    }
    return url;
}

/**
 * A file of an npm package, which a page loads from jsDelivr.
 *
 * @param package_directory The directory of the package, with its package.json.
 * @param path The path of the file in the package.
 * @returns The file's URL and integrity.
 */
export function cdn_file(package_directory: string, path: string): CdnFile {
    const url = cdn_url(package_directory, path);
    const digest = createHash("sha384")
        .update(readFileSync(join(package_directory, path)))
        .digest("base64");
    return { url, integrity: `sha384-${digest}` };
}

/**
 * The code of the function `error_box`, as a page's script holds it: the JavaScript of its source, formatted. Node runs
 * the source without its types, so the function's text is JavaScript.
 *
 * @returns The code.
 */
export async function error_box_code(): Promise<string> {
    return (await formatted(error_box.toString(), "error_box.js")).trimEnd();
}

/**
 * The template of a small page: its source with the tokens of each file replaced, and its line `// {{ERROR_BOX}}`
 * replaced by the code of the error box, at the line's indentation. A file whose value is its own token keeps it.
 *
 * @param source The source of the template.
 * @param files The files, by the names of their tokens.
 * @param error_box_script The code of the error box (see {@link error_box_code}).
 * @returns The template.
 */
export function small_page(source: string, files: Readonly<Record<string, CdnFile>>, error_box_script: string): string {
    let page = replaced_line(source, ERROR_BOX_LINE, error_box_script);
    const known_tokens = new Set(Object.keys(files).flatMap((name) => [`{{${name}_URL}}`, `{{${name}_INTEGRITY}}`]));
    const unknown_token = [...page.matchAll(TOKENS)].find(([token]) => !known_tokens.has(token))?.[0];
    if (unknown_token !== undefined) {
        throw new Error(`the source of the small page has the unknown token ${unknown_token}`);
    }
    for (const [name, file] of Object.entries(files)) {
        page = replaced_token(page, `{{${name}_URL}}`, file.url);
        page = replaced_token(page, `{{${name}_INTEGRITY}}`, file.integrity);
    }
    return page;
}

/**
 * The generated TypeScript module which holds the template of a small page for the bundle, in base64. So the bundle's
 * text holds none of the template's script elements and placeholders, and a page can inline it.
 *
 * @param template The template.
 * @param source_path The path of the template's source, which the module names.
 * @returns The module's source, formatted.
 */
export async function small_page_module(template: string, source_path: string): Promise<string> {
    const base64 = Buffer.from(template, "utf8").toString("base64");
    const source = [
        `// Generated by scripts/small_page.ts from ${source_path}. Do not edit.`,
        "",
        "/**",
        ` * The template of a small page, base64 encoded, which keeps the token \`${BUNDLE_INTEGRITY_TOKEN}\` of the`,
        " * integrity of the bundle.",
        " */",
        `export const SMALL_PAGE_TEMPLATE_BASE64 = ${JSON.stringify(base64)};`,
        "",
        "/** The token of the integrity of the bundle in the template. */",
        `export const BUNDLE_INTEGRITY_TOKEN = ${JSON.stringify(BUNDLE_INTEGRITY_TOKEN)};`,
        "",
    ].join("\n");
    return formatted(source, "small_page_template.ts");
}

// A text with the one occurrence of a token replaced by a value.
function replaced_token(text: string, token: string, value: string): string {
    const parts = text.split(token);
    if (parts.length !== 2) {
        throw new Error(`the source of the small page has ${String(parts.length - 1)} tokens ${token}`);
    }
    return parts.join(value);
}

// A text with the one line which holds only a token (after its indentation) replaced by the lines of a code, each at
// the line's indentation. An empty line of the code stays empty.
function replaced_line(text: string, token: string, code: string): string {
    const lines = text.split("\n");
    const indices = lines.flatMap((line, index) => (line.trimStart() === token ? [index] : []));
    const [index] = indices;
    if (indices.length !== 1 || index === undefined) {
        throw new Error(`the source of the small page has ${String(indices.length)} lines ${token}`);
    }
    const line = lines[index] as string;
    const indentation = line.slice(0, line.length - token.length);
    const code_lines = code.split("\n").map((code_line) => (code_line === "" ? "" : indentation + code_line));
    lines.splice(index, 1, ...code_lines);
    return lines.join("\n");
}

if (import.meta.main) {
    const [source_path, plotly_directory, somegraphs_directory, output_path, ...extra] = process.argv.slice(2);
    if (
        source_path === undefined ||
        plotly_directory === undefined ||
        somegraphs_directory === undefined ||
        output_path === undefined ||
        extra.length > 0
    ) {
        throw new Error(
            "usage: node scripts/small_page.ts <source.html> <plotly.js-dist-min> <somegraphs> " +
                "<output.html|output.ts>",
        );
    }
    const source = readFileSync(source_path, "utf8");
    const plotly = cdn_file(plotly_directory, "plotly.min.js");
    if (output_path.endsWith(".html")) {
        const files = { PLOTLY: plotly, BUNDLE: cdn_file(somegraphs_directory, "somegraphs.iife.js") };
        writeFileSync(output_path, small_page(source, files, await error_box_code()));
    } else if (output_path.endsWith(".ts")) {
        const bundle = { url: cdn_url(somegraphs_directory, "somegraphs.iife.js"), integrity: BUNDLE_INTEGRITY_TOKEN };
        const template = small_page(source, { PLOTLY: plotly, BUNDLE: bundle }, await error_box_code());
        writeFileSync(output_path, await small_page_module(template, source_path));
    } else {
        throw new Error(`the output isn't an .html or a .ts file: ${basename(output_path)}`);
    }
}
