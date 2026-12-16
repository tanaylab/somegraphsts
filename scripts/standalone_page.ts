// Write the template of a standalone page from its source. The source holds the token `{{BUNDLE_INTEGRITY}}` once, in
// the `data-integrity` of the script element which holds the classic-script bundle. The template gets the integrity of
// the very file the build has there, so the bundle can give it to the pages it writes. The bundle can't hold its own
// integrity, and its inline text can't give it either: the HTML parser turns each CR of a script into an LF.
//
// Usage: node scripts/standalone_page.ts <source.html> <somegraphs> <output.html>
// The package is the directory of an npm package, with its package.json.
import { readFileSync, writeFileSync } from "node:fs";

import { BUNDLE_INTEGRITY_TOKEN, cdn_file } from "./small_page.ts";

/**
 * The template of a standalone page: its source with the token of the bundle's integrity replaced.
 *
 * @param source The source of the template.
 * @param bundle_integrity The subresource integrity of the bundle's file.
 * @returns The template.
 */
export function standalone_page(source: string, bundle_integrity: string): string {
    const parts = source.split(BUNDLE_INTEGRITY_TOKEN);
    if (parts.length !== 2) {
        throw new Error(
            `the source of the standalone page has ${String(parts.length - 1)} tokens ${BUNDLE_INTEGRITY_TOKEN}`,
        );
    }
    return parts.join(bundle_integrity);
}

if (import.meta.main) {
    const [source_path, somegraphs_directory, output_path, ...extra] = process.argv.slice(2);
    if (
        source_path === undefined ||
        somegraphs_directory === undefined ||
        output_path === undefined ||
        extra.length > 0
    ) {
        throw new Error("usage: node scripts/standalone_page.ts <source.html> <somegraphs> <output.html>");
    }
    const { integrity } = cdn_file(somegraphs_directory, "somegraphs.iife.js");
    writeFileSync(output_path, standalone_page(readFileSync(source_path, "utf8"), integrity));
}
