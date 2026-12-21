// Record the files of the wrapper shape's fixture: each case's inputs, and what it expects or `"error": true` if it is
// refused. The graph objects of every language pass them. The files are formatted by prettier afterwards (see
// `make wrapper_shape_fixture`).
//
// Usage: node scripts/record_wrapper_shape_fixture.ts <directory>
import { type FixtureFile, write_fixture_set } from "../ts/test/fixture_files.ts";
import { wrapper_shape_cases, wrapper_shape_file } from "../ts/test/wrapper_shape_cases.ts";

const [directory] = process.argv.slice(2);
if (directory === undefined) {
    throw new Error("usage: node scripts/record_wrapper_shape_fixture.ts <directory>");
}

const files = new Map<string, FixtureFile<unknown, unknown>>();
for (const shape_case of wrapper_shape_cases()) {
    files.set(shape_case.name, await wrapper_shape_file(shape_case));
}
write_fixture_set(directory, files);
