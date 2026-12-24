import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture, refusal_kind } from "./fixture_files.ts";
import {
    helpers_cases,
    helpers_file,
    HELPERS_FIXTURE,
    helpers_result,
    type HelpersExpected,
    type HelpersInputs,
} from "./helpers_cases.ts";

describe("the helpers' fixture", () => {
    it("holds a file of each case", async () => {
        const cases = helpers_cases();
        assert.deepEqual(fixture_names(HELPERS_FIXTURE), cases.map((helpers_case) => helpers_case.name).sort());
        for (const helpers_case of cases) {
            const file = read_fixture<HelpersInputs, HelpersExpected>(HELPERS_FIXTURE, helpers_case.name);
            assert.deepEqual(file, await helpers_file(helpers_case), helpers_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(HELPERS_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(HELPERS_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(HELPERS_FIXTURE)) {
        it(`runs ${name}`, async () => {
            const file = read_fixture<HelpersInputs, HelpersExpected>(HELPERS_FIXTURE, name);
            if ("expected" in file) {
                assert.deepEqual(await helpers_result(file.inputs), file.expected);
            } else {
                await assert.rejects(helpers_result(file.inputs), (error) => refusal_kind(error) === file.error);
            }
        });
    }
});

describe("the helpers", () => {
    it("refuse with TS's messages", async () => {
        for (const helpers_case of helpers_cases()) {
            if (helpers_case.error !== undefined) {
                await assert.rejects(
                    helpers_result(helpers_case.inputs),
                    { message: helpers_case.error },
                    helpers_case.name,
                );
            }
        }
    });
});
