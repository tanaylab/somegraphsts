import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture } from "./fixture_files.ts";
import {
    flips_cases,
    flips_file,
    FLIPS_FIXTURE,
    flips_result,
    type FlipsExpected,
    type FlipsInputs,
} from "./flips_cases.ts";
import { puts_graph, read_puts_graph } from "./puts_and_copies_cases.ts";

describe("the flips' fixture", () => {
    it("holds a file of each case", () => {
        const cases = flips_cases();
        assert.deepEqual(fixture_names(FLIPS_FIXTURE), cases.map((flips_case) => flips_case.name).sort());
        for (const flips_case of cases) {
            const file = read_fixture<FlipsInputs, FlipsExpected>(FLIPS_FIXTURE, flips_case.name);
            assert.deepEqual(file, flips_file(flips_case), flips_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(FLIPS_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(FLIPS_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(FLIPS_FIXTURE)) {
        it(`runs ${name}`, () => {
            const file = read_fixture<FlipsInputs, FlipsExpected>(FLIPS_FIXTURE, name);
            if ("expected" in file) {
                assert.deepEqual(flips_result(file.inputs), file.expected);
            } else {
                assert.throws(() => flips_result(file.inputs));
            }
        });
    }
});

describe("the flips", () => {
    it("refuse with TS's messages", () => {
        for (const flips_case of flips_cases()) {
            if (flips_case.error !== undefined) {
                assert.throws(() => flips_result(flips_case.inputs), { message: flips_case.error }, flips_case.name);
            }
        }
    });

    it("leave the graph as it was, and flip a graph in place alike", () => {
        for (const flips_case of flips_cases()) {
            if (flips_case.error === undefined) {
                const graph = read_puts_graph(flips_case.inputs.graph);
                const flipped = graph.flip_axes();
                assert.deepEqual(puts_graph(graph, true), flips_case.inputs.graph, flips_case.name);
                assert.equal(graph.flip_axes_in_place(), graph, flips_case.name);
                assert.deepEqual(puts_graph(graph, true), puts_graph(flipped, true), flips_case.name);
            }
        }
    });

    it("give back the graph when flipped twice", () => {
        for (const flips_case of flips_cases()) {
            if (flips_case.error === undefined) {
                const graph = read_puts_graph(flips_case.inputs.graph);
                assert.deepEqual(puts_graph(graph.flip_axes().flip_axes(), true), flips_case.inputs.graph);
            }
        }
    });

    it("clone a graph sharing its data", () => {
        const graph = read_puts_graph(flips_cases()[0]?.inputs.graph ?? assert.fail("no cases"));
        const clone = graph.clone_sharing_data();
        assert.notEqual(clone, graph);
        assert.deepEqual(puts_graph(clone, true), puts_graph(graph, true));
    });
});
