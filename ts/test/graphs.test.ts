import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type DrawnGraph, graph_to_figure, type GraphToFigureOptions, validate_graph } from "../src/render/graphs.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    BarsGraph,
    DistributionGraph,
    DistributionsGraph,
    HeatmapGraph,
    HeatmapGraphPlacement,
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
    read_graph_placement,
    read_invalid_fixture,
    wire_case_value,
} from "./parity_fixtures.ts";

// The kinds of graphs which are drawn: their name, their class, and how many fixtures and invalid fixtures they have.
const DRAWN_KINDS = [
    { kind: "points", graph_class: PointsGraph, n_fixtures: 129, n_invalid_fixtures: 30 },
    { kind: "line", graph_class: LineGraph, n_fixtures: 16, n_invalid_fixtures: 8 },
    { kind: "lines", graph_class: LinesGraph, n_fixtures: 24, n_invalid_fixtures: 10 },
    { kind: "bars", graph_class: BarsGraph, n_fixtures: 71, n_invalid_fixtures: 6 },
    { kind: "series_bars", graph_class: SeriesBarsGraph, n_fixtures: 92, n_invalid_fixtures: 26 },
    { kind: "distribution", graph_class: DistributionGraph, n_fixtures: 274, n_invalid_fixtures: 40 },
    { kind: "distributions", graph_class: DistributionsGraph, n_fixtures: 299, n_invalid_fixtures: 47 },
    { kind: "heatmap", graph_class: HeatmapGraph, n_fixtures: 75, n_invalid_fixtures: 48 },
] as const;

// Why the size of a figure is checked when it is drawn.
const DRAWN_SIZE_REASON = "The size of a figure is checked when it is drawn, against the least size of its plot.";

// The fixtures which SomeGraphs.jl rejects when it draws them, after they are validated.
const DRAWING_FIXTURES: Readonly<Record<string, string>> = {
    "distributions.invalid.minimal_size": DRAWN_SIZE_REASON,
    "distributions.invalid.~values_titles":
        "SomeGraphs.jl checks the titles of the values of the distributions when it draws them. Ours checks them " +
        "when it validates the data, as it does for the lines and for the series of bars.",
    "heatmaps.sizes.data_size": DRAWN_SIZE_REASON,
    "heatmaps.sizes.overheads": DRAWN_SIZE_REASON,
    "points.position.value.~range":
        "The position of an axis' line is checked when it is drawn, against the range of the other axis.",
    "series_bars.horizontal.gap.minimal_size": DRAWN_SIZE_REASON,
    "series_bars.invalid.annotations.size": DRAWN_SIZE_REASON,
    "series_bars.vertical.gap.minimal_size": DRAWN_SIZE_REASON,
};

// TODOX What drawing the heatmap fixtures needs, which isn't ported yet.
const TODOX_HEATMAP_FIGURE = "the heatmap figure: its colors, ticks, gaps, hovers and sizing";
const TODOX_HEATMAP_PARTS = "the annotations, the dendrograms and the side pixel patches of a heatmap";

// TODOX The heatmap fixtures which aren't drawn yet, by what drawing them needs. Each is validated, then throws.
const TODOX_UNDRAWN_HEATMAP_FIXTURES: Readonly<Record<string, string>> = {
    heatmap: TODOX_HEATMAP_FIGURE,
    "heatmap.annotations": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.arrangement": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.arrangement.is_shown": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.arrangement.order": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.automatic": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.dendogram": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.dendogram.gaps": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.empty": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.empty.no_color": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.gaps": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.legend": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.log10": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.log2": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.range": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.ticks_angle.falling": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.ticks_angle.rising": TODOX_HEATMAP_PARTS,
    "heatmap.annotations.ticks_angle.straight": TODOX_HEATMAP_PARTS,
    "heatmap.bottom_left": TODOX_HEATMAP_FIGURE,
    "heatmap.bottom_right": TODOX_HEATMAP_FIGURE,
    "heatmap.dendogram.gaps": TODOX_HEATMAP_PARTS,
    "heatmap.flip": TODOX_HEATMAP_FIGURE,
    "heatmap.flip!": TODOX_HEATMAP_FIGURE,
    "heatmap.gaps": TODOX_HEATMAP_FIGURE,
    "heatmap.gaps.single": TODOX_HEATMAP_FIGURE,
    "heatmap.gaps.wide": TODOX_HEATMAP_FIGURE,
    "heatmap.hclust": TODOX_HEATMAP_FIGURE,
    "heatmap.hclust.dendogram": TODOX_HEATMAP_PARTS,
    "heatmap.hclust.slanted": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.axes": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.axes.gaps": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.both": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.both.gaps": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.entries": TODOX_HEATMAP_FIGURE,
    "heatmap.hovers.entries.gaps": TODOX_HEATMAP_FIGURE,
    "heatmap.legend": TODOX_HEATMAP_FIGURE,
    "heatmap.log10": TODOX_HEATMAP_FIGURE,
    "heatmap.log10.legend": TODOX_HEATMAP_FIGURE,
    "heatmap.log2": TODOX_HEATMAP_FIGURE,
    "heatmap.log2.legend": TODOX_HEATMAP_FIGURE,
    "heatmap.mask.both": TODOX_HEATMAP_PARTS,
    "heatmap.mask.columns": TODOX_HEATMAP_PARTS,
    "heatmap.mask.dendogram": TODOX_HEATMAP_PARTS,
    "heatmap.mask.dendogram.!hidden": TODOX_HEATMAP_PARTS,
    "heatmap.mask.dendogram.first": TODOX_HEATMAP_PARTS,
    "heatmap.mask.order": TODOX_HEATMAP_PARTS,
    "heatmap.mask.rows": TODOX_HEATMAP_PARTS,
    "heatmap.mask.rows.!hidden": TODOX_HEATMAP_PARTS,
    "heatmap.names": TODOX_HEATMAP_FIGURE,
    "heatmap.names.alternate": TODOX_HEATMAP_FIGURE,
    "heatmap.names.alternate.dendogram": TODOX_HEATMAP_PARTS,
    "heatmap.names.alternate.legend": TODOX_HEATMAP_FIGURE,
    "heatmap.names.angle": TODOX_HEATMAP_FIGURE,
    "heatmap.names.fonts": TODOX_HEATMAP_FIGURE,
    "heatmap.names.rows": TODOX_HEATMAP_FIGURE,
    "heatmap.names.ticks": TODOX_HEATMAP_FIGURE,
    "heatmap.reorder.both": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.columns": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.columns=rows": TODOX_HEATMAP_FIGURE,
    "heatmap.reorder.dendogram": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.order_by": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.order_by.groups": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.rows": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.rows=columns": TODOX_HEATMAP_FIGURE,
    "heatmap.reorder.rows=columns.!hidden": TODOX_HEATMAP_FIGURE,
    "heatmap.reorder.slanted.both": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.slanted.columns": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.slanted.columns.same": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.slanted.hclust": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.slanted.rows": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.slanted.rows.same": TODOX_HEATMAP_PARTS,
    "heatmap.reorder.ward": TODOX_HEATMAP_PARTS,
    "heatmap.subgroups.gaps": TODOX_HEATMAP_FIGURE,
    "heatmap.top_left": TODOX_HEATMAP_FIGURE,
    "heatmap.top_right": TODOX_HEATMAP_FIGURE,
    "heatmaps.sizes.overheads": "the margins of the heatmap's layout, which its too small size error lists",
};

// TODOX The error of drawing a heatmap fixture which isn't drawn yet.
const TODOX_UNDRAWN_ERROR = new Error("not implemented: drawing a HeatmapGraph");

// The placement of the fixture of an invalid heatmap graph, which SomeGraphs.jl rejected before it placed the graph:
// each side in the order of its entries, without a tree. Only the heatmaps rejected for their size are drawn. Their
// columns are in the order of their entries (`EntryOrder`), and their rows have no groups, so the order of the rows
// doesn't change their size.
function entries_order_placement(graph: HeatmapGraph): HeatmapGraphPlacement {
    const matrix = graph.data.entries.matrix;
    assert.ok(matrix !== null);
    const entries_order = (n_entries: number) => Int32Array.from({ length: n_entries }, (_value, index) => index);
    return new HeatmapGraphPlacement({
        rows: { order: entries_order(matrix.rows), hclust: null },
        columns: { order: entries_order(matrix.columns), hclust: null },
    });
}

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
            const options: GraphToFigureOptions =
                graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {};
            if (name in TODOX_UNDRAWN_HEATMAP_FIXTURES) {
                it(`validate ${name}, which isn't drawn yet`, () => {
                    assert.throws(() => graph_to_figure(graph, options), TODOX_UNDRAWN_ERROR);
                });
                continue;
            }
            it(`draw ${name}`, () => {
                const figure: unknown = JSON.parse(JSON.stringify(graph_to_figure(graph, options)));
                const expected = expected_figure(name, read_graph_figure(name), used_figure_differences);
                assert.equal(first_difference(figure, expected, PIXEL_PATHS, COLOR_PATHS), null);
            });
        }

        it("use every listed figure difference", () => {
            assert.deepEqual(
                used_figure_differences,
                new Set(DELIBERATE_DIFFERENCES.filter(({ fixture }) => graph_fixtures.includes(fixture))),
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
                    .filter((name) => invalid_fixtures.includes(name))
                    .sort(),
            );
        });

        for (const name of invalid_fixtures) {
            const fixture = read_invalid_fixture(name);
            const graph = wire_case_value(fixture);
            assert.ok(graph instanceof graph_class);
            const options: GraphToFigureOptions =
                graph instanceof HeatmapGraph && fixture.thrown_by === "graph_to_figure"
                    ? { placement: entries_order_placement(graph) }
                    : {};
            if (name in TODOX_UNDRAWN_HEATMAP_FIXTURES) {
                it(`validate ${name}, which isn't drawn yet`, () => {
                    assert.throws(() => graph_to_figure(graph, options), TODOX_UNDRAWN_ERROR);
                });
                continue;
            }
            it(`reject ${name}`, () => {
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
                            graph_to_figure(graph, options);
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
                    .filter((name) => invalid_fixtures.includes(name))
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

    it("of the entries of a heatmap's side repeat no index", () => {
        const graph = fixture_graph("heatmap", HeatmapGraph);
        graph.data.rows.entities.order = repeated_order(3);
        assert_repeated_order_rejected(graph, "graph.data.rows.entities.order", 3);
    });

    it("of the annotations of a heatmap's side repeat no index", () => {
        const graph = fixture_graph("heatmap.annotations", HeatmapGraph);
        const [annotation] = graph.data.columns.annotations;
        assert.ok(annotation !== undefined);
        graph.data.columns.annotations = [annotation, annotation];
        graph.data.columns.annotations_order = repeated_order(2);
        assert_repeated_order_rejected(graph, "graph.data.columns.annotations_order", 2);
    });

    it("of the tree of a heatmap's side repeat no leaf", () => {
        const graph = fixture_graph("heatmap.hclust", HeatmapGraph);
        const hclust = graph.data.columns.arrangement.hclust;
        assert.ok(hclust !== null);
        hclust.order = repeated_order(4);
        assert_repeated_order_rejected(graph, "graph.data.columns.arrangement.hclust.order", 4);
    });
});

describe("the trees of the sides of a heatmap", () => {
    it("have a leaf per entry", () => {
        const graph = fixture_graph("heatmap.hclust", HeatmapGraph);
        const hclust = graph.data.columns.arrangement.hclust;
        assert.ok(hclust !== null);
        hclust.order = [0, 1, 2];
        assert.throws(
            () => {
                validate_graph(graph);
            },
            new InvalidGraphError(
                ["data", "columns", "arrangement", "hclust", "order"],
                "invalid length of graph.data.columns.arrangement.hclust.order: 3\n" +
                    "is different from length of graph.data.entries.matrix.columns: 4",
            ),
        );
    });

    it("merge each node once", () => {
        const graph = fixture_graph("heatmap.hclust", HeatmapGraph);
        const hclust = graph.data.columns.arrangement.hclust;
        assert.ok(hclust !== null);
        hclust.rights = [1, 4, 4];
        assert.throws(
            () => {
                validate_graph(graph);
            },
            new InvalidGraphError(
                ["data", "columns", "arrangement", "hclust"],
                "invalid graph.data.columns.arrangement.hclust: " +
                    "expected merge 2 to join two earlier nodes which no other merge joins",
            ),
        );
    });
});

describe("the placement of a heatmap", () => {
    it("is required to draw it", () => {
        const graph = fixture_graph("heatmap", HeatmapGraph);
        assert.throws(() => graph_to_figure(graph), new Error("can't draw a HeatmapGraph without its placement"));
    });

    it("is rejected for any other graph", () => {
        const graph = fixture_graph("points", PointsGraph);
        assert.throws(
            () => graph_to_figure(graph, { placement: read_graph_placement("heatmap") }),
            new Error("can't draw a graph with a placement, unless it is a HeatmapGraph"),
        );
    });

    it("lists each entry of each side once", () => {
        const graph = fixture_graph("heatmap", HeatmapGraph);
        for (const columns_order of [
            [0, 1, 2],
            [0, 1, 2, 2],
        ]) {
            const placement = read_graph_placement("heatmap");
            placement.columns.order = columns_order;
            assert.throws(
                () => graph_to_figure(graph, { placement }),
                new Error("the order of the columns of the placement isn't a permutation of the 4 columns"),
            );
        }
    });
});

describe("the graphs which aren't drawn", () => {
    it("are anything but a graph of a kind which is drawn", () => {
        const not_a_graph = {} as unknown as DrawnGraph;
        const error = new Error(
            "not a PointsGraph, LineGraph, LinesGraph, BarsGraph, SeriesBarsGraph, DistributionGraph, " +
                "DistributionsGraph or HeatmapGraph",
        );
        assert.throws(() => graph_to_figure(not_a_graph), error);
        assert.throws(() => {
            validate_graph(not_a_graph);
        }, error);
    });
});
