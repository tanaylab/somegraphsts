import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyFigure, PlotlyObject, TraceHover } from "../src/render/common.ts";
import {
    type DrawnGraph,
    figure_datarevision,
    graph_to_figure,
    graph_to_labeled_figure,
    type GraphToFigureOptions,
    is_relevant_field,
    validate_graph,
} from "../src/render/graphs.ts";
import {
    BarsGraph,
    BarsGraphConfiguration,
    DistributionGraph,
    DistributionGraphConfiguration,
    DistributionsGraph,
    DistributionsGraphConfiguration,
    HeatmapGraph,
    HeatmapGraphConfiguration,
    LineGraph,
    LineGraphConfiguration,
    LinesGraph,
    NamedPalette,
    type PixelRectangle,
    PixelSize,
    PointsGraph,
    type ScaleConfiguration,
    SeriesBarsGraph,
    SeriesBarsGraphConfiguration,
    type ValuesOrientation,
} from "../src/schema/types.ts";
import { InvalidGraphError, type NumberArray } from "../src/schema_support.ts";
import {
    COLOR_PATHS,
    DELIBERATE_DIFFERENCES,
    type DeliberateDifference,
    expected_figure,
    expected_sizes,
    first_difference,
    json_figure,
    json_sizes,
    PIXEL_PATHS,
    removed_hover_texts,
    SIZES_PIXEL_PATHS,
} from "./figure_comparison.ts";
import { JULIA_RENAMES, MESSAGE_DIFFERENCES, message_path, our_message_of, USED_RENAMES } from "./julia_messages.ts";
import {
    entries_order_placement,
    graph_fixture_names,
    invalid_fixture_names,
    ladder_tree,
    read_graph_figure,
    read_graph_input,
    read_graph_placement,
    read_graph_sizes,
    read_invalid_fixture,
    wire_case_value,
} from "./parity_fixtures.ts";
import { bundle_lato } from "./text_measurer.ts";

// The kinds of graphs which are drawn: their name, their class, and how many fixtures and invalid fixtures they have.
const DRAWN_KINDS = [
    { kind: "points", graph_class: PointsGraph, n_fixtures: 154, n_invalid_fixtures: 34 },
    { kind: "line", graph_class: LineGraph, n_fixtures: 16, n_invalid_fixtures: 8 },
    { kind: "lines", graph_class: LinesGraph, n_fixtures: 25, n_invalid_fixtures: 10 },
    { kind: "bars", graph_class: BarsGraph, n_fixtures: 85, n_invalid_fixtures: 6 },
    { kind: "series_bars", graph_class: SeriesBarsGraph, n_fixtures: 93, n_invalid_fixtures: 26 },
    { kind: "distribution", graph_class: DistributionGraph, n_fixtures: 276, n_invalid_fixtures: 40 },
    { kind: "distributions", graph_class: DistributionsGraph, n_fixtures: 303, n_invalid_fixtures: 47 },
    { kind: "heatmap", graph_class: HeatmapGraph, n_fixtures: 93, n_invalid_fixtures: 62 },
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
    "points.same_scale.minimal.~sized": DRAWN_SIZE_REASON,
    "series_bars.horizontal.gap.minimal_size": DRAWN_SIZE_REASON,
    "series_bars.invalid.annotations.size": DRAWN_SIZE_REASON,
    "series_bars.vertical.gap.minimal_size": DRAWN_SIZE_REASON,
};

// The invalid graphs of SomeGraphs.jl which ours accepts, with why.
const ACCEPTED_INVALID_FIXTURES: Readonly<Record<string, string>> = {
    "heatmaps.invalid.layout.tree_reorder.given":
        "A tree-reorder of a given tree reorders the branches of the given tree. SomeGraphs.jl rejects it.",
};

// The fixtures which SomeGraphs.jl drew as images (`StaticFigure`), whose size their configuration leaves free, with
// the size they were drawn at: Plotly's default. A same-scale graph with both ranges given fits its data to a known
// size, and an image's size is known.
const DRAWN_SIZES: Readonly<Record<string, PixelSize>> = {
    "points.same_scale.page": new PixelSize({ width: 700, height: 450 }),
};

// The paths of the typed arrays which are attributes of the traces (at a path), directly or in their objects. Plotly
// compares such an array by identity, whatever the `datarevision`. A typed array inside an array (e.g. a row of a `z`)
// isn't an attribute.
function typed_attribute_paths(value: unknown, path: string): string[] {
    if (ArrayBuffer.isView(value)) {
        return [path];
    }
    if (Array.isArray(value)) {
        return value.flatMap((item: unknown, index) =>
            typeof item === "object" && item !== null && !ArrayBuffer.isView(item)
                ? typed_attribute_paths(item, `${path}[${String(index)}]`)
                : [],
        );
    }
    if (typeof value === "object" && value !== null) {
        return Object.entries(value).flatMap(([key, item]) => typed_attribute_paths(item, `${path}.${key}`));
    }
    return [];
}

// The hover text which the page builds (see `show_graph`) for each point of each trace whose hover texts the figure of
// SomeGraphs.jl holds (the `julia_hover_texts`, by the trace's index). Every other trace with hovers is a heatmap's
// cells, whose hovers SomeGraphs.jl's figures don't hold.
function built_hover_texts(
    figure: PlotlyFigure,
    hover_per_trace: ReadonlyMap<number, TraceHover>,
    julia_hover_texts: ReadonlyMap<number, readonly unknown[]>,
): Map<number, string[]> {
    for (const trace_index of hover_per_trace.keys()) {
        if (!julia_hover_texts.has(trace_index)) {
            assert.equal(figure.data[trace_index]?.["type"], "heatmap", `the hovers of trace ${String(trace_index)}`);
        }
    }
    return new Map(
        Array.from(julia_hover_texts, ([trace_index, julia_texts]) => {
            const trace_hover = hover_per_trace.get(trace_index);
            if (trace_hover === undefined) {
                throw new Error(`no hovers of trace ${String(trace_index)}`);
            }
            return [trace_index, julia_texts.map((_text, point_index) => trace_hover(point_index).text)];
        }),
    );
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
            bundle_lato(graph);
            const drawn_size = DRAWN_SIZES[name];
            const options: GraphToFigureOptions = {
                ...(graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {}),
                ...(drawn_size === undefined ? {} : { size: drawn_size }),
            };
            it(`draw ${name}`, () => {
                const hover_per_trace = new Map<number, TraceHover>();
                const { figure: drawn_figure, sizes } = graph_to_labeled_figure(graph, options, null, hover_per_trace);
                assert.deepEqual(typed_attribute_paths(drawn_figure.data, "data"), []);
                const figure = json_figure(drawn_figure);
                const julia_figure = read_graph_figure(name);
                const expected = expected_figure(name, julia_figure, figure, used_figure_differences);
                const julia_hover_texts = removed_hover_texts(expected, figure);
                assert.equal(first_difference(figure, expected, PIXEL_PATHS, COLOR_PATHS), null);
                assert.equal(
                    first_difference(
                        json_sizes(sizes),
                        expected_sizes(name, read_graph_sizes(name), julia_figure),
                        SIZES_PIXEL_PATHS,
                    ),
                    null,
                );
                assert.deepEqual(
                    built_hover_texts(drawn_figure, hover_per_trace, julia_hover_texts),
                    julia_hover_texts,
                );
                const uids = drawn_figure.data.map((trace) => trace["uid"]);
                assert.ok(uids.every((uid) => typeof uid === "string"));
                assert.equal(new Set(uids).size, uids.length);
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
            bundle_lato(graph);
            if (ACCEPTED_INVALID_FIXTURES[name] !== undefined) {
                it(`accept ${name}`, () => {
                    validate_graph(graph);
                });
                continue;
            }
            // SomeGraphs.jl rejected an invalid heatmap graph before it placed it. Only the heatmaps rejected for their
            // size are drawn. Their columns are in the order of their entries (`EntryOrder`), and their rows have no
            // groups, so the order of the rows doesn't change their size.
            const options: GraphToFigureOptions =
                graph instanceof HeatmapGraph && fixture.thrown_by === "graph_to_figure"
                    ? { placement: entries_order_placement(graph) }
                    : {};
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

describe("the invalid graphs of SomeGraphs.jl which ours accepts", () => {
    it("are fixtures", () => {
        const names = invalid_fixture_names();
        for (const name of Object.keys(ACCEPTED_INVALID_FIXTURES)) {
            assert.ok(names.includes(name), name);
        }
    });
});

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

    it("have heights which never decrease", () => {
        const graph = fixture_graph("heatmap.hclust", HeatmapGraph);
        const hclust = graph.data.columns.arrangement.hclust;
        assert.ok(hclust !== null);
        hclust.heights = [2, 3, 1];
        assert.throws(
            () => {
                validate_graph(graph);
            },
            new InvalidGraphError(
                ["data", "columns", "arrangement", "hclust", "heights", 2],
                "too low graph.data.columns.arrangement.hclust.heights[2]: 1.0\n" +
                    "is not at least graph.data.columns.arrangement.hclust.heights[1]: 3.0",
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

    it("has a tree of all the entries of each side which shows a dendrogram", () => {
        const graph = fixture_graph("heatmap.hclust.dendogram", HeatmapGraph);
        for (const columns_hclust of [null, ladder_tree(3)]) {
            const placement = read_graph_placement("heatmap.hclust.dendogram");
            placement.columns.hclust = columns_hclust;
            assert.throws(
                () => graph_to_figure(graph, { placement }),
                new Error("the placement has no tree of the 4 columns for their dendrogram"),
            );
        }
    });
});

describe("the size of the free dimensions of a figure", () => {
    it("is the size of the figure of each kind of graph", () => {
        for (const [name, graph_class] of [
            ["points", PointsGraph],
            ["line", LineGraph],
            ["lines", LinesGraph],
            ["bars.vertical", BarsGraph],
            ["series_bars.vertical", SeriesBarsGraph],
            ["distribution.name", DistributionGraph],
            ["distributions.mask", DistributionsGraph],
            ["heatmap", HeatmapGraph],
        ] as const) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            const placement = graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {};
            const { figure, sizes } = graph_to_figure(graph, {
                ...placement,
                size: new PixelSize({ width: 1000, height: 800 }),
            });
            assert.deepEqual([figure.layout["width"], figure.layout["height"]], [1000, 800], name);
            assert.deepEqual([sizes.figure.width, sizes.figure.height], [1000, 800], name);
        }
    });

    it("leaves a configured dimension as configured", () => {
        const graph = fixture_graph("points.continuous.log2.legend.width", PointsGraph);
        const layout = graph_to_figure(graph, { size: new PixelSize({ width: 500, height: 400 }) }).figure.layout;
        assert.deepEqual([layout["width"], layout["height"]], [900, 400]);
    });

    it("grows to fit the graph", () => {
        const graph = fixture_graph("points", PointsGraph);
        const { figure, sizes } = graph_to_figure(graph, { size: new PixelSize({ width: 0, height: 0 }) });
        const layout = figure.layout;
        const margin = layout["margin"] as { l: number; r: number; t: number; b: number };
        const least_net_size = graph.configuration.figure.minimal_net_data_size;
        assert.equal(layout["width"], margin.l + margin.r + least_net_size.width);
        assert.equal(layout["height"], margin.t + margin.b + least_net_size.height);
        assert.deepEqual([sizes.figure.width, sizes.figure.height], [layout["width"], layout["height"]]);
        assert.deepEqual([sizes.minimal.width, sizes.minimal.height], [layout["width"], layout["height"]]);
    });

    it("is a whole number of pixels, at least 0", () => {
        const graph = fixture_graph("points", PointsGraph);
        for (const [size, message] of [
            [new PixelSize({ width: -1, height: 0 }), "invalid width of the size of a figure: -1"],
            [new PixelSize({ width: 0, height: -2 }), "invalid height of the size of a figure: -2"],
        ] as const) {
            assert.throws(() => graph_to_figure(graph, { size }), new InvalidGraphError(null, message));
        }
        assert.throws(() => new PixelSize({ width: 600.5, height: 400 }), /PixelSize\.width/);
    });
});

// The left, the top, the width and the height of a rectangle.
function rectangle_fields(rectangle: PixelRectangle): number[] {
    return [rectangle.left, rectangle.top, rectangle.width, rectangle.height];
}

describe("the sizes of a figure", () => {
    it("are of the size which the figure is laid out at, also when its layout leaves a dimension free", () => {
        const graph = fixture_graph("points", PointsGraph);
        graph.configuration.figure.minimal_net_data_size = new PixelSize({ width: 900, height: 100 });
        const { figure, sizes } = graph_to_figure(graph);
        assert.equal(figure.layout["width"] ?? null, null);
        assert.equal(figure.layout["height"] ?? null, null);
        const margin = figure.layout["margin"] as { l: number; r: number; t: number; b: number };
        assert.deepEqual([sizes.figure.width, sizes.figure.height], [margin.l + margin.r + 900, 450]);
        const plot = [margin.l, margin.t, 900, 450 - margin.t - margin.b];
        assert.deepEqual(rectangle_fields(sizes.plot), plot);
        assert.deepEqual(rectangle_fields(sizes.data), plot);
        assert.deepEqual(rectangle_fields(sizes.used_data), plot);
        assert.notEqual(sizes.used_data, sizes.data);
        assert.deepEqual([sizes.net_data.width, sizes.net_data.height], plot.slice(2));
        assert.deepEqual(
            [sizes.minimal.width, sizes.minimal.height],
            [margin.l + margin.r + 900, margin.t + margin.b + 100],
        );
    });
});

// Only the axes of the entries and of the values can be zoomed or panned. An axis which only lays out a part of a graph
// has a fixed range.
describe("the axes of a figure with a fixed range", () => {
    // The names of the axes with a fixed range of the figure of a fixture's graph, sorted.
    function fixed_range_axes(name: string, graph_class: new (...args: never[]) => DrawnGraph): string[] {
        const graph = fixture_graph(name, graph_class);
        const placement = graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {};
        const layout = graph_to_figure(graph, placement).figure.layout;
        return Object.keys(layout)
            .filter((key) => /^[xy]axis\d*$/.test(key) && (layout[key] as PlotlyObject).fixedrange === true)
            .sort();
    }

    it("are none of a graph of points, lines or plain bars", () => {
        for (const [name, graph_class] of [
            ["points", PointsGraph],
            ["line", LineGraph],
            ["lines", LinesGraph],
            ["bars.vertical", BarsGraph],
            ["series_bars.vertical", SeriesBarsGraph],
        ] as const) {
            assert.deepEqual(fixed_range_axes(name, graph_class), [], name);
        }
    });

    it("are the axis of each annotation of bars, and the hidden axes of the legend's entries", () => {
        assert.deepEqual(fixed_range_axes("bars.vertical.categorical.legend", BarsGraph), [
            "xaxis99",
            "yaxis",
            "yaxis99",
        ]);
        assert.deepEqual(fixed_range_axes("series_bars.horizontal.categorical.legend", SeriesBarsGraph), [
            "xaxis",
            "xaxis99",
            "yaxis99",
        ]);
    });

    it("are the density axes of a box, a violin or a curve, but not of a histogram or a cumulative curve", () => {
        for (const [name, axes] of [
            ["distribution.box.vertical", ["xaxis"]],
            ["distribution.violin.horizontal", ["yaxis"]],
            ["distribution.curve.vertical", ["xaxis"]],
            ["distribution.histogram.vertical", []],
            ["distribution.cumulative.counts.vertical", []],
        ] as const) {
            assert.deepEqual(fixed_range_axes(name, DistributionGraph), axes, name);
        }
        for (const [name, axes] of [
            ["distributions.box.vertical", ["xaxis", "xaxis2"]],
            ["distributions.histogram.vertical", []],
            ["distributions.cumulative.counts.vertical", []],
        ] as const) {
            assert.deepEqual(fixed_range_axes(name, DistributionsGraph), axes, name);
        }
    });

    it("are the axes of the annotations and the dendrograms of a heatmap, and the hidden axes of its legend", () => {
        assert.deepEqual(fixed_range_axes("heatmap.annotations.dendogram", HeatmapGraph), [
            "xaxis",
            "xaxis3",
            "yaxis",
            "yaxis3",
        ]);
        assert.deepEqual(fixed_range_axes("heatmap.annotations.legend", HeatmapGraph), [
            "xaxis",
            "xaxis99",
            "yaxis",
            "yaxis99",
        ]);
    });
});

describe("the font family of a figure", () => {
    // The font families of the layout of a graph's figure: of all its texts, and of its hover labels.
    function layout_font_families(graph: DrawnGraph, name: string): readonly [unknown, unknown] {
        const placement = graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {};
        const layout = graph_to_figure(graph, placement).figure.layout as {
            font: { family: unknown };
            hoverlabel: { font: { family: unknown } };
        };
        return [layout.font.family, layout.hoverlabel.font.family];
    }

    it("is the default list unless configured", () => {
        const graph = fixture_graph("points", PointsGraph);
        const font_family = 'Arial, "Liberation Sans", Arimo, Helvetica, "Nimbus Sans", sans-serif';
        assert.equal(graph.configuration.figure.font_family, font_family);
        assert.deepEqual(layout_font_families(graph, "points"), [font_family, font_family]);
    });

    it("is of all the texts and of the hover labels of each kind of graph", () => {
        for (const [name, graph_class] of [
            ["points", PointsGraph],
            ["line", LineGraph],
            ["lines", LinesGraph],
            ["bars.vertical", BarsGraph],
            ["series_bars.vertical", SeriesBarsGraph],
            ["distribution.name", DistributionGraph],
            ["distributions.mask", DistributionsGraph],
            ["heatmap", HeatmapGraph],
        ] as const) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            graph.configuration.figure.font_family = "Arimo, sans-serif";
            assert.deepEqual(layout_font_families(graph, name), ["Arimo, sans-serif", "Arimo, sans-serif"], name);
        }
    });

    it("must be a CSS font-family list", () => {
        const graph = fixture_graph("points", PointsGraph);
        graph.configuration.figure.font_family = "12px Lato";
        assert.throws(
            () => graph_to_figure(graph),
            new InvalidGraphError(
                ["configuration", "figure", "font_family"],
                "invalid graph.configuration.figure.font_family: 12px Lato\nis not a CSS font-family list",
            ),
        );
    });
});

// A fixture of each kind of graph, with its class.
const KIND_FIXTURES = [
    ["points", PointsGraph],
    ["line", LineGraph],
    ["lines", LinesGraph],
    ["bars.vertical", BarsGraph],
    ["series_bars.vertical", SeriesBarsGraph],
    ["distribution.name", DistributionGraph],
    ["distributions.mask", DistributionsGraph],
    ["heatmap", HeatmapGraph],
] as const;

// The figure of a graph, placed as the graph of a fixture (if it is a heatmap), at a size (by default, Plotly's).
function fixture_figure(graph: DrawnGraph, name: string, size: PixelSize | null = null): PlotlyFigure {
    const placement = graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {};
    return graph_to_figure(graph, { ...placement, ...(size === null ? {} : { size }) }).figure;
}

// A points graph of positive coordinates.
function positive_points_graph(): PointsGraph {
    return new PointsGraph({ data: { x: { vector: [1, 10, 100] }, y: { vector: [1, 2, 3] } } });
}

describe("the uirevision of a figure", () => {
    // The `uirevision` of the figure of a graph, placed as the graph of a fixture (if it is a heatmap), at a size (by
    // default, Plotly's).
    function uirevision_of(graph: DrawnGraph, name: string, size: PixelSize | null = null): unknown {
        return fixture_figure(graph, name, size).layout["uirevision"];
    }

    it("is the same after a configuration edit which keeps the scales and the ranges, and at another size", () => {
        for (const [name, graph_class] of KIND_FIXTURES) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            const uirevision = uirevision_of(graph, name);
            assert.match(String(uirevision), /^[0-9a-f]{16}$/, name);
            graph.configuration.figure.font_family = "Arimo, sans-serif";
            assert.equal(uirevision_of(graph, name), uirevision, name);
            assert.equal(uirevision_of(graph, name, new PixelSize({ width: 1000, height: 800 })), uirevision, name);
        }
        const name = "points.continuous.log10.legend";
        const graph = fixture_graph(name, PointsGraph);
        const uirevision = uirevision_of(graph, name);
        graph.configuration.x_axis.title = "An X title";
        graph.configuration.points.colors.palette = new NamedPalette({ name: "Blues" });
        assert.equal(uirevision_of(graph, name), uirevision);
    });

    it("changes with each field of the scales of the axes, also of free axes of the same scale", () => {
        // A points graph of positive coordinates, with the same scale, whose axes are free, so Plotly autoranges them.
        const same_scale_graph = (): PointsGraph => {
            const graph = positive_points_graph();
            graph.configuration.same_scale = true;
            return graph;
        };
        // The `range` (`null` if it has none) and the `autorange` of each axis of the figure of a graph.
        const axes_ranges = (graph: PointsGraph): unknown[] =>
            ["xaxis", "yaxis"].map((axis) => {
                const axis_layout = graph_to_figure(graph).figure.layout[axis] as PlotlyObject;
                return [axis_layout["range"] ?? null, axis_layout["autorange"]];
            });
        const free_ranges = [
            [null, true],
            [null, true],
        ];
        const graph = same_scale_graph();
        assert.deepEqual(axes_ranges(graph), free_ranges);
        const uirevision = uirevision_of(graph, "points");
        // Each edit of the scales of both axes (the same scale requires the same `log_base` and `percent`), by its
        // field. The axes stay free.
        const edits: readonly (readonly [string, (scale: ScaleConfiguration) => void])[] = [
            [
                "minimum",
                (scale) => {
                    scale.minimum = 0;
                },
            ],
            [
                "maximum",
                (scale) => {
                    scale.maximum = 1000;
                },
            ],
            [
                "include_hidden",
                (scale) => {
                    scale.include_hidden = false;
                },
            ],
            [
                "log_base",
                (scale) => {
                    scale.log_base = "Log10Base";
                },
            ],
            [
                "percent",
                (scale) => {
                    scale.percent = true;
                },
            ],
            [
                "ticks_digits",
                (scale) => {
                    scale.ticks_digits = 3;
                },
            ],
        ];
        for (const [field, edit] of edits) {
            const edited_graph = same_scale_graph();
            edit(edited_graph.configuration.x_axis.scale);
            edit(edited_graph.configuration.y_axis.scale);
            assert.deepEqual(axes_ranges(edited_graph), free_ranges, field);
            assert.notEqual(uirevision_of(edited_graph, "points"), uirevision, field);
        }
        // Only a log scale has a log regularization.
        const log_graph = (log_regularization: number): PointsGraph => {
            const graph = same_scale_graph();
            for (const scale of [graph.configuration.x_axis.scale, graph.configuration.y_axis.scale]) {
                scale.log_base = "Log10Base";
                scale.log_regularization = log_regularization;
            }
            return graph;
        };
        assert.deepEqual(axes_ranges(log_graph(1)), free_ranges);
        assert.notEqual(uirevision_of(log_graph(1), "points"), uirevision_of(log_graph(0), "points"));
    });

    it("changes with the size of a heatmap with gaps, whose ranges depend on it", () => {
        const graph = fixture_graph("heatmap.gaps", HeatmapGraph);
        assert.notEqual(
            uirevision_of(graph, "heatmap.gaps", new PixelSize({ width: 1000, height: 800 })),
            uirevision_of(graph, "heatmap.gaps"),
        );
    });

    it("changes with a configuration edit which moves the ranges of the axes", () => {
        const uirevision = uirevision_of(positive_points_graph(), "points");
        // Each edit of the configuration of a points graph of positive coordinates, by its field.
        const edits: readonly (readonly [string, (graph: PointsGraph) => void])[] = [
            [
                "x_axis.scale.percent",
                (graph) => {
                    graph.configuration.x_axis.scale.percent = true;
                },
            ],
            [
                "y_axis.scale.minimum",
                (graph) => {
                    graph.configuration.y_axis.scale.minimum = 0;
                },
            ],
            [
                "y_axis.position",
                (graph) => {
                    graph.configuration.y_axis.position = "ZeroPosition";
                },
            ],
            [
                "same_scale",
                (graph) => {
                    graph.configuration.same_scale = true;
                },
            ],
        ];
        for (const [field, edit] of edits) {
            const graph = positive_points_graph();
            edit(graph);
            assert.notEqual(uirevision_of(graph, "points"), uirevision, field);
        }
    });

    it("changes with the data", () => {
        for (const [name, graph_class] of KIND_FIXTURES) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            const uirevision = uirevision_of(graph, name);
            graph.data.figure_title = "Another title";
            assert.notEqual(uirevision_of(graph, name), uirevision, name);
        }
        const graph = positive_points_graph();
        const uirevision = uirevision_of(graph, "points");
        graph.data.x.vector = [2, 10, 100];
        assert.notEqual(uirevision_of(graph, "points"), uirevision);
    });

    it("hashes each array of the graph once for its life, so an array changed in place keeps it", () => {
        const graph = positive_points_graph();
        const uirevision = uirevision_of(graph, "points");
        // A change which keeps the ranges, which the `uirevision` holds too.
        const xs = graph.data.x.vector as NumberArray;
        xs[1] = 20;
        assert.equal(uirevision_of(graph, "points"), uirevision);
        graph.data.x.vector = xs.slice();
        assert.notEqual(uirevision_of(graph, "points"), uirevision);
    });

    it("changes with the kind of the graph", () => {
        const data = { x: { vector: [1, 10, 100] }, y: { vector: [1, 2, 3] } };
        assert.notEqual(
            uirevision_of(new PointsGraph({ data }), "points"),
            uirevision_of(new LineGraph({ data }), "line"),
        );
    });

    it("changes with the log base of each axis", () => {
        const uirevision = uirevision_of(positive_points_graph(), "points");
        for (const axis of ["x_axis", "y_axis"] as const) {
            const graph = positive_points_graph();
            graph.configuration[axis].scale.log_base = "Log10Base";
            assert.notEqual(uirevision_of(graph, "points"), uirevision, axis);
        }
    });

    it("changes with the orientation of the values", () => {
        // The other orientation.
        const flipped = (orientation: ValuesOrientation): ValuesOrientation =>
            orientation === "VerticalValues" ? "HorizontalValues" : "VerticalValues";
        const bars_graph = fixture_graph("bars.vertical", BarsGraph);
        const bars_uirevision = uirevision_of(bars_graph, "bars.vertical");
        bars_graph.configuration.values_orientation = flipped(bars_graph.configuration.values_orientation);
        assert.notEqual(uirevision_of(bars_graph, "bars.vertical"), bars_uirevision);
        const distribution_graph = fixture_graph("distribution.name", DistributionGraph);
        const distribution = distribution_graph.configuration.distribution;
        const distribution_uirevision = uirevision_of(distribution_graph, "distribution.name");
        distribution.values_orientation = flipped(distribution.values_orientation);
        assert.notEqual(uirevision_of(distribution_graph, "distribution.name"), distribution_uirevision);
    });
});

// A place in a figure which holds an array of scalars or a typed array: its container, and its key there.
interface ArrayPlace {
    readonly container: Record<string | number, unknown>;
    readonly key: string | number;
}

// The places of the arrays of scalars and of the typed arrays which a value of a figure holds, at any depth.
function array_places(value: unknown): ArrayPlace[] {
    if (typeof value !== "object" || value === null || ArrayBuffer.isView(value)) {
        return [];
    }
    const container = value as Record<string | number, unknown>;
    return Object.entries(container).flatMap(([key, item]) => {
        const place = { container, key: Array.isArray(container) ? Number(key) : key };
        if (ArrayBuffer.isView(item)) {
            return [place];
        }
        if (Array.isArray(item) && item.every((element: unknown) => typeof element !== "object" || element === null)) {
            return [place];
        }
        return array_places(item);
    });
}

// A copy of an array of scalars or a typed array, with its first element changed (or with an element, if it is empty).
function changed_array(array: unknown): unknown {
    if (ArrayBuffer.isView(array)) {
        const values = (array as Float32Array).slice();
        values[0] = (values[0] ?? 0) + 1;
        return values;
    }
    const values = [...(array as readonly unknown[])];
    const [first] = values;
    values[0] =
        typeof first === "number"
            ? first + 1
            : typeof first === "string"
              ? `${first}x`
              : typeof first === "boolean"
                ? !first
                : 0;
    return values;
}

describe("the datarevision of a figure", () => {
    // The `datarevision` of the figure of a graph, placed as the graph of a fixture (if it is a heatmap).
    function datarevision_of(graph: DrawnGraph, name: string): unknown {
        return fixture_figure(graph, name).layout["datarevision"];
    }

    it("is the hash of the figure's arrays, the same for 2 builds of a graph", () => {
        for (const [name, graph_class] of KIND_FIXTURES) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            const figure = fixture_figure(graph, name);
            const datarevision = figure.layout["datarevision"];
            assert.match(String(datarevision), /^[0-9a-f]{16}$/, name);
            assert.equal(figure_datarevision(figure), datarevision, name);
            assert.equal(datarevision_of(graph, name), datarevision, name);
        }
    });

    it("is the same after a configuration edit which keeps the arrays, and after the labels are placed again", () => {
        for (const [name, graph_class] of KIND_FIXTURES) {
            const graph = fixture_graph<DrawnGraph>(name, graph_class);
            const datarevision = datarevision_of(graph, name);
            graph.configuration.figure.background_color = "#eeeeee";
            assert.equal(datarevision_of(graph, name), datarevision, name);
        }
        const figure = fixture_figure(fixture_graph("points.labels", PointsGraph), "points.labels");
        const annotations = figure.layout["annotations"] as readonly PlotlyObject[];
        assert.ok(annotations.length > 0);
        const moved_figure = {
            ...figure,
            layout: {
                ...figure.layout,
                annotations: annotations.map((annotation) => ({ ...annotation, ax: 7, ay: -7, visible: false })),
            },
        };
        assert.equal(figure_datarevision(moved_figure), figure.layout["datarevision"]);
    });

    it("changes with the colors of a palette edit", () => {
        const name = "points.continuous.log10.legend";
        const graph = fixture_graph(name, PointsGraph);
        const datarevision = datarevision_of(graph, name);
        graph.configuration.points.colors.palette = new NamedPalette({ name: "Blues" });
        assert.notEqual(datarevision_of(graph, name), datarevision);
    });

    it("changes with the values of the data, but not with its scalars, which aren't arrays", () => {
        const graph = positive_points_graph();
        const datarevision = datarevision_of(graph, "points");
        graph.data.figure_title = "A title";
        assert.equal(datarevision_of(graph, "points"), datarevision);
        graph.data.x.vector = [1, 20, 100];
        assert.notEqual(datarevision_of(graph, "points"), datarevision);
    });

    it("changes with the contents of each array of the figure", () => {
        for (const name of ["points.labels", "points.edges", "heatmap.annotations.dendogram", "bars.vertical"]) {
            const graph = wire_case_value(read_graph_input(name)) as DrawnGraph;
            const figure = fixture_figure(graph, name);
            const datarevision = figure_datarevision(figure);
            const places = array_places({ data: figure.data, layout: figure.layout });
            assert.ok(places.length > 0, name);
            for (const { container, key } of places) {
                const array = container[key];
                container[key] = changed_array(array);
                assert.notEqual(figure_datarevision(figure), datarevision, `${name} ${String(key)}`);
                container[key] = array;
            }
            assert.equal(figure_datarevision(figure), datarevision, name);
        }
    });

    it("rejects an array which holds a value which isn't a scalar", () => {
        const figure = graph_to_figure(positive_points_graph()).figure;
        (figure.data[0] as PlotlyObject)["x"] = [1, undefined];
        assert.throws(
            () => figure_datarevision(figure),
            /^Error: internal error: a key of a value which isn't a scalar/,
        );
        (figure.data[0] as PlotlyObject)["x"] = [{ a: 1 }, Symbol("not a scalar")];
        assert.throws(
            () => figure_datarevision(figure),
            /^Error: internal error: a key of a value which isn't a scalar/,
        );
    });
});

describe("the graphs which aren't drawn", () => {
    it("are anything but a graph of a kind which is drawn", () => {
        const not_a_graph = {} as unknown as DrawnGraph;
        const error = new InvalidGraphError(
            null,
            "not a PointsGraph, LineGraph, LinesGraph, BarsGraph, SeriesBarsGraph, DistributionGraph, " +
                "DistributionsGraph or HeatmapGraph",
        );
        assert.throws(() => graph_to_figure(not_a_graph), error);
        assert.throws(() => {
            validate_graph(not_a_graph);
        }, error);
    });
});

describe("the relevant fields of a configuration", () => {
    it("are the fields which the graph draws", () => {
        const configuration = new DistributionsGraphConfiguration();
        configuration.distribution.style = "CurveDistribution";
        assert.equal(is_relevant_field(configuration, { path: "series_axis.ticks_angle" }), true);
        assert.equal(is_relevant_field(configuration, { path: "series_axis.scale.percent" }), false);
        assert.equal(is_relevant_field(configuration, { path: "value_axis.show_grid" }), true);
        assert.equal(is_relevant_field(configuration, { path: "value_axis.position" }), false);
        assert.equal(is_relevant_field(configuration, { path: "density_axis.scale.ticks_digits" }), false);
        assert.equal(is_relevant_field(configuration, { path: "density_axis.title" }), false);
        assert.equal(is_relevant_field(configuration, { path: "figure.margins.left" }), true);

        configuration.sub_graphs.separate = false;
        assert.equal(is_relevant_field(configuration, { path: "series_axis.ticks_angle" }), false);
        assert.equal(is_relevant_field(configuration, { path: "density_axis.title" }), true);
    });

    it("depend on the kind of graph", () => {
        assert.equal(is_relevant_field(new BarsGraphConfiguration(), { path: "bar_axis.show_grid" }), false);
        assert.equal(is_relevant_field(new BarsGraphConfiguration(), { path: "bar_axis.position" }), true);
        assert.equal(is_relevant_field(new SeriesBarsGraphConfiguration(), { path: "value_axis.position" }), false);
        assert.equal(is_relevant_field(new DistributionGraphConfiguration(), { path: "density_axis.title" }), true);
        assert.equal(is_relevant_field(new LineGraphConfiguration(), { path: "y_axis.position" }), true);
        assert.equal(is_relevant_field(new HeatmapGraphConfiguration(), { path: "figure.margins.left" }), true);
    });

    it("are checked only for the leaf fields of an axis", () => {
        const configuration = new DistributionsGraphConfiguration();
        assert.throws(() => is_relevant_field(configuration, { path: "density_axis.ticks_font" }), {
            name: "InvalidGraphError",
            message: "not a leaf field of an axis: density_axis.ticks_font",
        });
    });
});
