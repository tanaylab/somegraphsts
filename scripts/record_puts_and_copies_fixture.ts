// Record the files of the puts' and copies' fixture: each case's inputs, and what it expects or `"error": true` if it
// is refused. The puts and copies of every language pass them. The files are formatted by prettier afterwards (see
// `make puts_and_copies_fixture`).
//
// Usage: node scripts/record_puts_and_copies_fixture.ts <directory>
import { write_fixture_set } from "../ts/test/fixture_files.ts";
import { puts_and_copies_cases, puts_and_copies_file } from "../ts/test/puts_and_copies_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_puts_and_copies_fixture.ts <directory>");
}

write_fixture_set(
    directory,
    new Map(puts_and_copies_cases().map((puts_case) => [puts_case.name, puts_and_copies_file(puts_case)])),
);
