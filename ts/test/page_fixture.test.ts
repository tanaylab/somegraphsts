import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { base64, graph_to_html } from "../src/render/pages.ts";
import { to_wire } from "../src/schema/types.ts";
import {
    page_case_of_inputs,
    page_cases,
    PAGE_FIXTURE,
    page_fixture_inputs,
    type PageFixtureFile,
} from "./page_cases.ts";

// The names of the files of the page fixture, without their extension.
function fixture_names(): string[] {
    return readdirSync(PAGE_FIXTURE)
        .filter((file) => file.endsWith(".json"))
        .map((file) => file.slice(0, -".json".length))
        .sort();
}

// The content of the file of a case.
function read_fixture(name: string): PageFixtureFile {
    return JSON.parse(readFileSync(join(PAGE_FIXTURE, `${name}.json`), "utf8")) as PageFixtureFile;
}

describe("the page fixture", () => {
    it("holds a file of each case, with its inputs", () => {
        const cases = page_cases();
        assert.deepEqual(fixture_names(), cases.map((page_case) => page_case.name).sort());
        for (const page_case of cases) {
            assert.deepEqual(read_fixture(page_case.name).inputs, page_fixture_inputs(page_case), page_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names()) {
            const text = readFileSync(join(PAGE_FIXTURE, `${name}.json`), "utf8");
            assert.ok(!/[^\n -~]/.test(text), name);
        }
    });

    for (const name of fixture_names()) {
        it(`gives the exact page of ${name} from its inputs`, async () => {
            const { inputs, expected } = read_fixture(name);
            const page_case = page_case_of_inputs(name, inputs);
            const graph_wire = to_wire(page_case.graph, "graph");
            assert.equal(graph_wire.json, inputs.graph.json);
            assert.deepEqual(graph_wire.buffers.map(base64), inputs.graph.buffers);
            const page = await graph_to_html(page_case.graph, page_case.assets, page_case.options);
            assert.equal(page, expected);
        });
    }
});
