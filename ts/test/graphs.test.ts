import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type DrawnGraph, graph_to_figure, validate_graph } from "../src/render/graphs.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    BarsGraph,
    DistributionGraph,
    DistributionsGraph,
    LineGraph,
    LinesGraph,
    PointsGraph,
    SeriesBarsGraph,
} from "../src/schema/types.ts";
import {
    COLOR_PATHS,
    DELIBERATE_DIFFERENCES,
    type DeliberateDifference,
    expected_figure,
    first_difference,
    PIXEL_PATHS,
} from "./figure_comparison.ts";
import { JULIA_RENAMES, MESSAGE_DIFFERENCES, message_path, our_message_of, USED_RENAMES } from "./julia_messages.ts";
import {
    graph_fixture_names,
    invalid_fixture_names,
    read_graph_figure,
    read_graph_input,
    read_invalid_fixture,
    wire_case_value,
} from "./parity_fixtures.ts";

// The kinds of graphs which are drawn: the prefix of the names of their fixtures, their class, and how many fixtures
// and invalid fixtures they have.
const DRAWN_KINDS = [
    { kind: "points", graph_class: PointsGraph, n_fixtures: 129, n_invalid_fixtures: 30 },
    { kind: "line", graph_class: LineGraph, n_fixtures: 16, n_invalid_fixtures: 8 },
    { kind: "lines", graph_class: LinesGraph, n_fixtures: 24, n_invalid_fixtures: 10 },
    { kind: "bars", graph_class: BarsGraph, n_fixtures: 71, n_invalid_fixtures: 6 },
    { kind: "series_bars", graph_class: SeriesBarsGraph, n_fixtures: 92, n_invalid_fixtures: 26 },
    { kind: "distribution", graph_class: DistributionGraph, n_fixtures: 274, n_invalid_fixtures: 40 },
    { kind: "distributions", graph_class: DistributionsGraph, n_fixtures: 299, n_invalid_fixtures: 47 },
] as const;

// Why the size of a figure is checked when it is drawn.
const DRAWN_SIZE_REASON = "The size of a figure is checked when it is drawn, against the least size of its plot.";

// The fixtures which SomeGraphs.jl rejects when it draws them, after they are validated.
const DRAWING_FIXTURES: Readonly<Record<string, string>> = {
    "distributions.invalid.minimal_size": DRAWN_SIZE_REASON,
    "distributions.invalid.~values_titles":
        "SomeGraphs.jl checks the titles of the values of the distributions when it draws them. Ours checks them " +
        "when it validates the data, as it does for the lines and for the series of bars.",
    "points.position.value.~range":
        "The position of an axis' line is checked when it is drawn, against the range of the other axis.",
    "series_bars.horizontal.gap.minimal_size": DRAWN_SIZE_REASON,
    "series_bars.invalid.annotations.size": DRAWN_SIZE_REASON,
    "series_bars.vertical.gap.minimal_size": DRAWN_SIZE_REASON,
};

for (const { kind, graph_class, n_fixtures, n_invalid_fixtures } of DRAWN_KINDS) {
    // The fixtures of the graphs of the kind.
    const graph_fixtures = graph_fixture_names().filter((name) => read_graph_input(name).type === graph_class.name);

    // The listed figure differences which some fixture of the kind used.
    const used_figure_differences = new Set<DeliberateDifference>();

    describe(`the ${kind} graphs of SomeGraphs.jl`, () => {
        it("exist", () => {
            assert.equal(graph_fixtures.length, n_fixtures);
        });

        for (const name of graph_fixtures) {
            const graph = wire_case_value(read_graph_input(name));
            assert.ok(graph instanceof graph_class);
            it(`draw ${name}`, () => {
                const figure: unknown = JSON.parse(JSON.stringify(graph_to_figure(graph)));
                const expected = expected_figure(name, read_graph_figure(name), used_figure_differences);
                assert.equal(first_difference(figure, expected, PIXEL_PATHS, COLOR_PATHS), null);
            });
        }

        it("use every listed figure difference", () => {
            assert.deepEqual(
                used_figure_differences,
                new Set(DELIBERATE_DIFFERENCES.filter(({ fixture }) => fixture.startsWith(`${kind}.`))),
            );
        });
    });

    // The fixtures of the invalid graphs of the kind.
    const invalid_fixtures = invalid_fixture_names().filter(
        (name) => read_invalid_fixture(name).type === graph_class.name,
    );

    // The listed message differences which some fixture of the kind used.
    const used_differences = new Set<string>();

    describe(`the invalid ${kind} graphs of SomeGraphs.jl`, () => {
        it("exist", () => {
            assert.equal(invalid_fixtures.length, n_invalid_fixtures);
        });

        it("are rejected when drawn only as listed", () => {
            assert.deepEqual(
                invalid_fixtures.filter((name) => read_invalid_fixture(name).thrown_by === "graph_to_figure"),
                Object.keys(DRAWING_FIXTURES)
                    .filter((name) => name.startsWith(`${kind}.`))
                    .sort(),
            );
        });

        for (const name of invalid_fixtures) {
            const fixture = read_invalid_fixture(name);
            it(`reject ${name}`, () => {
                const graph = wire_case_value(fixture);
                assert.ok(graph instanceof graph_class);
                const difference = MESSAGE_DIFFERENCES[name];
                if (difference !== undefined) {
                    used_differences.add(name);
                }
                const message = difference?.message ?? our_message_of(fixture.message);
                const path = difference?.path ?? message_path(message);
                assert.throws(
                    () => {
                        if (fixture.thrown_by === "validate") {
                            validate_graph(graph);
                        } else {
                            graph_to_figure(graph);
                        }
                    },
                    (error: unknown) => {
                        assert.ok(error instanceof InvalidGraphError);
                        assert.equal(error.message, message);
                        assert.equal(error.path, path);
                        return true;
                    },
                );
            });
        }

        it("use every listed message difference", () => {
            assert.deepEqual(
                [...used_differences].sort(),
                Object.keys(MESSAGE_DIFFERENCES)
                    .filter((name) => name.startsWith(`${kind}.`))
                    .sort(),
            );
        });
    });
}

describe("the paths of SomeGraphs.jl's messages", () => {
    it("use every listed rename", () => {
        assert.equal(USED_RENAMES.size, JULIA_RENAMES.length);
    });
});

// An order of `n_entries` which repeats its first index at its end.
function repeated_order(n_entries: number): Int32Array {
    const order = Int32Array.from({ length: n_entries }, (_value, index) => index);
    order[n_entries - 1] = 0;
    return order;
}

// Read the graph of a fixture, of a kind.
function fixture_graph<Graph>(name: string, graph_class: new (...args: never[]) => Graph): Graph {
    const graph = wire_case_value(read_graph_input(name));
    assert.ok(graph instanceof graph_class);
    return graph;
}

describe("the orders of the graphs", () => {
    // Check that validating a graph rejects a repeated index of an order, at the order's last entry.
    function assert_repeated_order_rejected(graph: DrawnGraph, order_path: string, n_entries: number): void {
        assert.throws(
            () => {
                validate_graph(graph);
            },
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, `${order_path}[${String(n_entries - 1)}]`);
                assert.equal(
                    error.message,
                    `invalid ${order_path}[${String(n_entries - 1)}]: 0\nis a repeat of ${order_path}[0]: 0`,
                );
                return true;
            },
        );
    }

    it("of the points repeat no index", () => {
        const graph = fixture_graph("points", PointsGraph);
        const n_points = graph.data.x.vector?.length ?? 0;
        graph.data.points.entities.order = repeated_order(n_points);
        assert_repeated_order_rejected(graph, "graph.data.points.entities.order", n_points);
    });

    it("of the lines repeat no index", () => {
        const graph = fixture_graph("lines.fill.priorities", LinesGraph);
        graph.data.order = repeated_order(graph.data.lines.length);
        assert_repeated_order_rejected(graph, "graph.data.order", graph.data.lines.length);
    });

    it("of the bars repeat no index", () => {
        const graph = fixture_graph("bars.order", BarsGraph);
        const n_bars = graph.data.values.vector?.length ?? 0;
        graph.data.bars.order = repeated_order(n_bars);
        assert_repeated_order_rejected(graph, "graph.data.bars.order", n_bars);
    });

    it("of the annotations repeat no index", () => {
        const graph = fixture_graph("bars.vertical.both", BarsGraph);
        graph.data.annotations_order = repeated_order(graph.data.annotations.length);
        assert_repeated_order_rejected(graph, "graph.data.annotations_order", graph.data.annotations.length);
    });

    it("of the series repeat no index", () => {
        const graph = fixture_graph("series_bars.order", SeriesBarsGraph);
        graph.data.order = repeated_order(graph.data.series.length);
        assert_repeated_order_rejected(graph, "graph.data.order", graph.data.series.length);
    });

    it("of the annotations of series repeat no index", () => {
        const graph = fixture_graph("series_bars.vertical.both", SeriesBarsGraph);
        graph.data.annotations_order = repeated_order(graph.data.annotations.length);
        assert_repeated_order_rejected(graph, "graph.data.annotations_order", graph.data.annotations.length);
    });
});

describe("the graphs which aren't drawn", () => {
    it("are anything but a graph of a kind which is drawn", () => {
        const not_a_graph = {} as unknown as DrawnGraph;
        const error = new Error(
            "not a PointsGraph, LineGraph, LinesGraph, BarsGraph, SeriesBarsGraph, DistributionGraph or " +
                "DistributionsGraph",
        );
        assert.throws(() => graph_to_figure(not_a_graph), error);
        assert.throws(() => {
            validate_graph(not_a_graph);
        }, error);
    });
});
