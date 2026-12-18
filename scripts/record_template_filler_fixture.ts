// Record the files of the template filler's fixture: each case's inputs, and the text it fills or `"error": true` if it
// is refused. The template filler of every language passes them. The files are formatted by prettier afterwards (see
// `make template_filler_fixture`).
//
// Usage: node scripts/record_template_filler_fixture.ts <directory>
import { write_fixture_set } from "../ts/test/fixture_files.ts";
import { template_filler_cases, template_filler_file } from "../ts/test/template_filler_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_template_filler_fixture.ts <directory>");
}

write_fixture_set(
    directory,
    new Map(template_filler_cases().map((filler_case) => [filler_case.name, template_filler_file(filler_case)])),
);
