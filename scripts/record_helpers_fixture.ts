// Record the files of the helpers' fixture: each case's inputs, and what it expects or the kind of its refusal. The
// helpers of every language pass them. The files are formatted by prettier afterwards (see `make helpers_fixture`).
//
// Usage: node scripts/record_helpers_fixture.ts <directory>
import { type FixtureFile, write_fixture_set } from "../ts/test/fixture_files.ts";
import { helpers_cases, helpers_file } from "../ts/test/helpers_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_helpers_fixture.ts <directory>");
}

const files = new Map<string, FixtureFile<unknown, unknown>>();
for (const helpers_case of helpers_cases()) {
    files.set(helpers_case.name, await helpers_file(helpers_case));
}
write_fixture_set(directory, files);
