// Record the files of the notebook outputs' fixture: each case's inputs, and the output it expects. The display of a
// drawing in every language passes them. The files are formatted by prettier afterwards (see
// `make notebook_outputs_fixture`).
//
// Usage: node scripts/record_notebook_outputs_fixture.ts <directory>
import { type FixtureFile, write_fixture_set } from "../ts/test/fixture_files.ts";
import { notebook_outputs_cases, notebook_outputs_file } from "../ts/test/notebook_outputs_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_notebook_outputs_fixture.ts <directory>");
}

const files = new Map<string, FixtureFile<unknown, unknown>>();
for (const outputs_case of notebook_outputs_cases()) {
    files.set(outputs_case.name, notebook_outputs_file(outputs_case));
}
write_fixture_set(directory, files);
