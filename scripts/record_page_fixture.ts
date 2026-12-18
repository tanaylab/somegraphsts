// Record the files of the page fixture: each case's inputs, and the exact text of the page which `graph_to_html` writes
// for it. The page writer of every language passes them. The files are formatted by prettier afterwards (see
// `make page_fixture`).
//
// Usage: node scripts/record_page_fixture.ts <directory>
import "../ts/test/plotly_globals.ts";

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { graph_to_html } from "../ts/src/render/pages.ts";
import { page_cases, page_fixture_inputs, page_fixture_text } from "../ts/test/page_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_page_fixture.ts <directory>");
}

mkdirSync(directory, { recursive: true });
for (const file of readdirSync(directory)) {
    rmSync(join(directory, file));
}
for (const page_case of page_cases()) {
    const expected = await graph_to_html(page_case.graph, page_case.assets, page_case.options);
    const text = page_fixture_text({ inputs: page_fixture_inputs(page_case), expected });
    writeFileSync(join(directory, `${page_case.name}.json`), text);
}
