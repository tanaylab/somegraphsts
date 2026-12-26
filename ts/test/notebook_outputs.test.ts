import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture } from "./fixture_files.ts";
import {
    notebook_outputs_cases,
    notebook_outputs_file,
    NOTEBOOK_OUTPUTS_FIXTURE,
    notebook_outputs_result,
    type NotebookOutputsExpected,
    type NotebookOutputsInputs,
} from "./notebook_outputs_cases.ts";

describe("the notebook outputs' fixture", () => {
    it("holds a file of each case", () => {
        const cases = notebook_outputs_cases();
        assert.deepEqual(
            fixture_names(NOTEBOOK_OUTPUTS_FIXTURE),
            cases.map((outputs_case) => outputs_case.name).sort(),
        );
        for (const outputs_case of cases) {
            const file = read_fixture<NotebookOutputsInputs, NotebookOutputsExpected>(
                NOTEBOOK_OUTPUTS_FIXTURE,
                outputs_case.name,
            );
            assert.deepEqual(file, notebook_outputs_file(outputs_case), outputs_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(NOTEBOOK_OUTPUTS_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(NOTEBOOK_OUTPUTS_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(NOTEBOOK_OUTPUTS_FIXTURE)) {
        it(`runs ${name}`, () => {
            const file = read_fixture<NotebookOutputsInputs, NotebookOutputsExpected>(NOTEBOOK_OUTPUTS_FIXTURE, name);
            assert.ok("expected" in file, name);
            assert.deepEqual(notebook_outputs_result(file.inputs), file.expected);
        });
    }
});

describe("the notebook outputs", () => {
    const outputs = new Map(
        notebook_outputs_cases().map((outputs_case) => [
            outputs_case.name,
            notebook_outputs_result(outputs_case.inputs).output,
        ]),
    );

    it("fill every placeholder, and escape the page, so its own placeholder stays", () => {
        for (const [name, output] of outputs) {
            assert.doesNotMatch(output?.text ?? "", /<!--SOMEGRAPHS_/, name);
        }
        const html = outputs.get("drawing.html")?.text ?? assert.fail("no HTML output");
        assert.match(html, /&lt;!--SOMEGRAPHS_ID--&gt;/);
        assert.match(html, /a &#x27;quoted&#x27;/);
        assert.match(html, /1 &amp;lt; 2 &amp; 3 &gt; 2/);
    });

    it("round the figure's size up", () => {
        const pdf = outputs.get("drawing.pdf")?.text ?? assert.fail("no PDF output");
        assert.match(pdf, /width="701" height="451"/);
    });

    it("give the same id to the same drawing, and another id to another PNG", () => {
        // The distinct ids of the outputs of a case, in order. An output names its id in its style and in its iframe.
        const ids = (name: string): string[] => {
            const text = outputs.get(name)?.text ?? assert.fail(`no output of ${name}`);
            return [
                ...new Set([...text.matchAll(/data-somegraphs-page="([0-9a-f]{32})"/g)].map((match) => match[1])),
            ].filter((id) => id !== undefined);
        };
        const [single] = ids("drawing.html");
        assert.deepEqual(ids("drawings.same_html_twice"), [single]);
        const other_ids = ids("drawings.other_html");
        assert.equal(other_ids.length, 2);
        assert.equal(other_ids[0], single);
    });

    it("show a value with an HTML or a PDF drawing without its PNG as its plain text", () => {
        for (const name of [
            "drawing.pdf_without_png",
            "drawing.html_without_png",
            "drawings.html_without_png",
            "drawings.pdf_without_png",
        ]) {
            assert.equal(outputs.get(name), null, name);
        }
    });
});
