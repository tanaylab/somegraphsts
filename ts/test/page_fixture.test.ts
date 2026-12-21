import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { base64, graph_to_html } from "../src/render/pages.ts";
import { to_wire } from "../src/schema/types.ts";
import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture } from "./fixture_files.ts";
import {
    page_case_of_inputs,
    page_cases,
    PAGE_FIXTURE,
    page_fixture_inputs,
    type PageFixtureInputs,
} from "./page_cases.ts";

describe("the page fixture", () => {
    it("holds a file of each case, with its inputs", () => {
        const cases = page_cases();
        assert.deepEqual(fixture_names(PAGE_FIXTURE), cases.map((page_case) => page_case.name).sort());
        for (const page_case of cases) {
            const { inputs } = read_fixture<PageFixtureInputs, string>(PAGE_FIXTURE, page_case.name);
            assert.deepEqual(inputs, page_fixture_inputs(page_case), page_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(PAGE_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(PAGE_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(PAGE_FIXTURE)) {
        it(`gives the exact page of ${name} from its inputs`, async () => {
            const file = read_fixture<PageFixtureInputs, string>(PAGE_FIXTURE, name);
            assert.ok("expected" in file, name);
            const { inputs, expected } = file;
            const page_case = page_case_of_inputs(name, inputs);
            const graph_wire = to_wire(page_case.graph, { name: "graph" });
            assert.equal(graph_wire.json, inputs.graph.json);
            assert.deepEqual(graph_wire.buffers.map(base64), inputs.graph.buffers);
            const page = await graph_to_html(page_case.graph, page_case.assets, page_case.options);
            assert.equal(page, expected);
        });
    }
});
