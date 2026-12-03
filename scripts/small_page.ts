// Write the template of a small page from its source. The page loads plotly.js and our classic-script bundle from
// jsDelivr, each at the exact version of its npm package, and only if the file has the integrity of the very file the
// build has. The source holds 2 tokens per file: `{{<name>_URL}}` and `{{<name>_INTEGRITY}}`.
//
// Usage: node scripts/small_page.ts <source.html> <plotly.js-dist-min> <somegraphs> <output.html>
// Each package is the directory of an npm package, with its package.json.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A file of an npm package, which a page loads from jsDelivr. */
export interface CdnFile {
    /** The URL of the file at the package's exact version. */
    readonly url: string;
    /** The subresource integrity of the file: `sha384-<base64 of its SHA-384>`. */
    readonly integrity: string;
}

// The characters a URL may hold, so it can be in an attribute and in a script's string as is.
const SAFE_URL = /^[\w@/.:+-]+$/;

// A token which the source still holds after the files' tokens are replaced.
const TOKEN = /\{\{[^{}]*\}\}/;

/**
 * A file of an npm package, which a page loads from jsDelivr.
 *
 * @param package_directory The directory of the package, with its package.json.
 * @param path The path of the file in the package.
 * @returns The file's URL and integrity.
 */
export function cdn_file(package_directory: string, path: string): CdnFile {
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
    const digest = createHash("sha384")
        .update(readFileSync(join(package_directory, path)))
        .digest("base64");
    return { url, integrity: `sha384-${digest}` };
}

/**
 * The template of a small page: its source with the tokens of each file replaced.
 *
 * @param source The source of the template.
 * @param files The files, by the names of their tokens.
 * @returns The template.
 */
export function small_page(source: string, files: Readonly<Record<string, CdnFile>>): string {
    let page = source;
    for (const [name, file] of Object.entries(files)) {
        page = replaced_token(page, `{{${name}_URL}}`, file.url);
        page = replaced_token(page, `{{${name}_INTEGRITY}}`, file.integrity);
    }
    const token = TOKEN.exec(page)?.[0];
    if (token !== undefined) {
        throw new Error(`the source of the small page has the unknown token ${token}`);
    }
    return page;
}

// A text with the one occurrence of a token replaced by a value.
function replaced_token(text: string, token: string, value: string): string {
    const parts = text.split(token);
    if (parts.length !== 2) {
        throw new Error(`the source of the small page has ${String(parts.length - 1)} tokens ${token}`);
    }
    return parts.join(value);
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
            "usage: node scripts/small_page.ts <source.html> <plotly.js-dist-min> <somegraphs> <output.html>",
        );
    }
    const files = {
        PLOTLY: cdn_file(plotly_directory, "plotly.min.js"),
        BUNDLE: cdn_file(somegraphs_directory, "somegraphs.iife.js"),
    };
    writeFileSync(output_path, small_page(readFileSync(source_path, "utf8"), files));
}
