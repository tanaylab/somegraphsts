import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

// The published bundles of the library, in dist/js.
const BUNDLES = ["somegraphs.js", "somegraphs.mjs", "somegraphs.iife.js"];

// A bundle which held d3 would name `@plotly/d3` in its license banner. The module bundle would also name it in the
// path comment of each of d3's files.
for (const bundle of BUNDLES) {
    test(`${bundle} holds the stub of d3, not d3`, () => {
        const code = readFileSync(join(import.meta.dirname, "..", "..", "dist", "js", bundle), "utf8");
        expect(code).toContain("internal error: d3 is not bundled (reached through d3.select)");
        expect(code).not.toContain("@plotly/d3");
    });
}
