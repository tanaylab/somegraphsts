import "./plotly_globals.ts";
import "../src/index.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { PointsGraph } from "../src/schema/types.ts";
import {
    graph_fixture_names,
    invalid_fixture_names,
    read_graph_input,
    read_invalid_fixture,
    wire_case_value,
} from "./parity_fixtures.ts";
import { bundle_lato } from "./text_measurer.ts";

describe("a graph's validate", () => {
    it("accepts the graph of each parity fixture", () => {
        for (const name of graph_fixture_names()) {
            const graph = wire_case_value(read_graph_input(name)) as DrawnGraph;
            bundle_lato(graph);
            assert.doesNotThrow(() => {
                graph.validate();
            }, name);
        }
    });

    it("rejects each invalid graph of the parity fixtures as a compile does, unless only its layout shows it", () => {
        let n_rejected = 0;
        for (const name of invalid_fixture_names()) {
            const fixture = read_invalid_fixture(name);
            const graph = wire_case_value(fixture) as DrawnGraph;
            bundle_lato(graph);
            if (fixture.thrown_by === "validate") {
                n_rejected += 1;
                assert.throws(
                    () => {
                        graph.validate();
                    },
                    { name: "InvalidGraphError", message: fixture.message, path: fixture.path },
                    name,
                );
            } else {
                assert.doesNotThrow(() => {
                    graph.validate();
                }, name);
            }
        }
        assert.equal(n_rejected, 224);
    });

    it("checks what JavaScript code put in an array in place", () => {
        const graph = new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        graph.validate();
        (graph.data.points.entities.hover_lines as unknown[]).push(["a"]);
        assert.throws(
            () => {
                graph.validate();
            },
            {
                name: "InvalidGraphError",
                message: 'graph.data.points.entities.hover_lines[0]: expected a VectorHoverLine, got Array: ["a"]',
            },
        );
    });
});
