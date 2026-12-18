// Record the files of the page fixture: each case's inputs, and the exact text of the page which `graph_to_html` writes
// for it. The page writer of every language passes them. The files are formatted by prettier afterwards (see
// `make page_fixture`).
//
// Usage: node scripts/record_page_fixture.ts <directory>
import "../ts/test/plotly_globals.ts";

import { graph_to_html } from "../ts/src/render/pages.ts";
import { type FixtureFile, write_fixture_set } from "../ts/test/fixture_files.ts";
import { page_cases, page_fixture_inputs } from "../ts/test/page_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_page_fixture.ts <directory>");
}

const files = new Map<string, FixtureFile<unknown, unknown>>();
for (const page_case of page_cases()) {
    const expected = await graph_to_html(page_case.graph, page_case.assets, page_case.options);
    files.set(page_case.name, { inputs: page_fixture_inputs(page_case), expected });
}
write_fixture_set(directory, files);
