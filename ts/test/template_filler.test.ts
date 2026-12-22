import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fill_template } from "../src/template_filler.ts";
import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture, refusal_kind } from "./fixture_files.ts";
import {
    template_filler_cases,
    template_filler_file,
    TEMPLATE_FILLER_FIXTURE,
    type TemplateFillerInputs,
} from "./template_filler_cases.ts";

// The text which the `inputs` fill.
function filled(inputs: TemplateFillerInputs): string {
    return fill_template(inputs.template, {
        parameters: inputs.parameters,
        purpose: inputs.purpose,
        axis: inputs.axis,
    });
}

describe("the template filler's fixture", () => {
    it("holds a file of each case", () => {
        const cases = template_filler_cases();
        assert.deepEqual(fixture_names(TEMPLATE_FILLER_FIXTURE), cases.map((filler_case) => filler_case.name).sort());
        for (const filler_case of cases) {
            const file = read_fixture<TemplateFillerInputs, string>(TEMPLATE_FILLER_FIXTURE, filler_case.name);
            assert.deepEqual(file, template_filler_file(filler_case), filler_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(TEMPLATE_FILLER_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(TEMPLATE_FILLER_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(TEMPLATE_FILLER_FIXTURE)) {
        it(`fills ${name}`, () => {
            const file = read_fixture<TemplateFillerInputs, string>(TEMPLATE_FILLER_FIXTURE, name);
            if ("expected" in file) {
                assert.equal(filled(file.inputs), file.expected);
            } else {
                assert.throws(
                    () => filled(file.inputs),
                    (error) => refusal_kind(error) === file.error,
                );
            }
        });
    }
});

describe("fill_template", () => {
    for (const filler_case of template_filler_cases()) {
        if ("error" in filler_case) {
            it(`says why it refuses ${filler_case.name}`, () => {
                assert.throws(() => filled(filler_case.inputs), { name: "TemplateError", message: filler_case.error });
            });
        }
    }

    it("refuses a number which isn't finite", () => {
        assert.throws(() => fill_template("{count}", { parameters: { count: Number.NaN }, purpose: "TitlePurpose" }), {
            name: "TemplateError",
            message: 'the value NaN of the parameter count in the template: "{count}"',
        });
    });
});
