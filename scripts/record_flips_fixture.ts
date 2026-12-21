// Record the files of the flips' fixture: each case's inputs, and what it expects or `"error": true` if it is refused.
// The flips of every language pass them. The files are formatted by prettier afterwards (see `make flips_fixture`).
//
// Usage: node scripts/record_flips_fixture.ts <directory>
import { write_fixture_set } from "../ts/test/fixture_files.ts";
import { flips_cases, flips_file } from "../ts/test/flips_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_flips_fixture.ts <directory>");
}

write_fixture_set(directory, new Map(flips_cases().map((flips_case) => [flips_case.name, flips_file(flips_case)])));
