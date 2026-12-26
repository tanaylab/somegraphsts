import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { points_density } from "../src/numerics.ts";
import type { PlotlyFigure, PlotlyObject, Range, Size, TraceHover } from "../src/render/common.ts";
import {
    graph_to_figure,
    graph_to_labeled_figure,
    point_labels_annotations,
    validate_graph,
} from "../src/render/graphs.ts";
import { type PointLabels, same_scale_shown_ranges, unify_lines_points } from "../src/render/scatters.ts";
import { plotly_default_color } from "../src/render/utilities.ts";
import { EMPTY_CATEGORY_COLOR } from "../src/schema/constants.ts";
import {
    AutomaticColors,
    Box,
    CategoricalPalette,
    ContinuousPalette,
    Edge,
    type LineData,
    LineGraph,
    LinesGraph,
    NumberFormat,
    PixelSize,
    Point,
    PointsGraph,
    VectorHoverTexts,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { first_difference, json_sizes, without_revisions } from "./figure_comparison.ts";
import { read_graph_input, wire_case_value } from "./parity_fixtures.ts";
import { work_beats } from "./work_beats.ts";

// A valid points graph: 11 points, on a parabola.
function points_graph(): PointsGraph {
    const xs = Array.from({ length: 11 }, (_value, index) => index * 10);
    return new PointsGraph({
        data: { x: { vector: xs }, y: { vector: xs.map((x) => (x / 10) ** 2) } },
    });
}

// Check that changing a valid points graph makes it invalid, with an error at a path, of a message.
function assert_invalid(change: (graph: PointsGraph) => void, path: string, message: string): void {
    const graph = points_graph();
    change(graph);
    assert_rejected(graph, path, message);
}

// The hover text which the page builds for each point of a trace of the figure of a scatter graph.
function trace_hover_texts(graph: PointsGraph | LineGraph | LinesGraph, trace_index: number): string[] {
    const hover_per_trace = new Map<number, TraceHover>();
    const figure = graph_to_labeled_figure(graph, {}, null, hover_per_trace).figure;
    const trace_hover = hover_per_trace.get(trace_index);
    assert.ok(trace_hover !== undefined);
    const xs = figure.data[trace_index]?.["x"] as readonly unknown[];
    return xs.map((_x, point_index) => trace_hover(point_index).text);
}

// Check that validating a graph throws an error at a path, of a message.
function assert_rejected(graph: PointsGraph | LineGraph | LinesGraph, path: string, message: string): void {
    assert.throws(
        () => {
            validate_graph(graph);
        },
        (error: unknown) => {
            assert.ok(error instanceof InvalidGraphError);
            assert.equal(error.path, path);
            assert.equal(error.message, message);
            return true;
        },
    );
}

// Check that changing a valid points graph leaves it valid.
function assert_valid(change: (graph: PointsGraph) => void): void {
    const graph = points_graph();
    change(graph);
    validate_graph(graph);
}

describe("validate_graph of a points graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(points_graph());
    });

    it("rejects a shown point, border or edge of the empty value of automatic colors without an empty color", () => {
        for (const kind of ["points", "borders", "edges"] as const) {
            // Give the points, the borders or the edges the `EMPTY_VALUE_CATEGORIES`, without an empty color, hidden
            // by a mask (if any).
            const change = (mask: boolean[] | null) => (graph: PointsGraph) => {
                graph.configuration[kind].colors.palette = new AutomaticColors({ empty_color: null });
                if (kind === "borders") {
                    graph.data.borders.colors.vector = EMPTY_VALUE_CATEGORIES;
                    graph.data.borders.mask = mask;
                    return;
                }
                const data = kind === "points" ? graph.data.points : graph.data.edges;
                if (kind === "edges") {
                    graph.data.edges.points = Array.from(
                        { length: 10 },
                        (_value, index) => new Edge({ source: index, target: index + 1 }),
                    );
                }
                data.colors.vector = kind === "points" ? EMPTY_VALUE_CATEGORIES : EMPTY_VALUE_CATEGORIES.slice(1);
                data.entities.mask = mask === null || kind === "points" ? mask : mask.slice(1);
            };
            assert_valid(change(EMPTY_VALUE_HIDDEN_MASK));
            const index = kind === "edges" ? 4 : 0;
            assert_invalid(
                change(null),
                `graph.data.${kind}.colors.vector[${String(index)}]`,
                `empty graph.data.${kind}.colors.vector[${String(index)}]\n` +
                    `for graph.configuration.${kind}.colors.palette.empty_color: null`,
            );
        }
    });

    describe("of the data", () => {
        it("requires numeric coordinates", () => {
            assert_invalid(
                (graph) => {
                    graph.data.y.vector = null;
                },
                "graph.data.y.vector",
                "must specify graph.data.y.vector",
            );
            assert_invalid(
                (graph) => {
                    graph.data.x.vector = new Float32Array([1, NaN]);
                },
                "graph.data.x.vector[1]",
                "non-finite graph.data.x.vector[1]: NaN",
            );
        });

        it("requires some points", () => {
            assert_invalid(
                (graph) => {
                    graph.data.x.vector = new Float32Array();
                    graph.data.y.vector = new Float32Array();
                },
                "graph.data.x.vector",
                "empty vector graph.data.x.vector",
            );
        });

        it("requires an entry per point", () => {
            assert_invalid(
                (graph) => {
                    graph.data.y.vector = [1, 2];
                },
                "graph.data.y.vector",
                "invalid length of graph.data.y.vector: 2\nis different from length of graph.data.x.vector: 11",
            );
            assert_invalid(
                (graph) => {
                    graph.data.points.entities.hover_lines = [new VectorHoverTexts({ texts: ["a"] })];
                },
                "graph.data.points.entities.hover_lines[0]",
                "invalid length of graph.data.points.entities.hover_lines[0]: 1\n" +
                    "is different from length of graph.data.x.vector: 11",
            );
            assert_invalid(
                (graph) => {
                    graph.data.points.entities.order = [0];
                },
                "graph.data.points.entities.order",
                "invalid length of graph.data.points.entities.order: 1\n" +
                    "is different from length of graph.data.x.vector: 11",
            );
            assert_invalid(
                (graph) => {
                    graph.data.borders.mask = [true];
                },
                "graph.data.borders.mask",
                "invalid length of graph.data.borders.mask: 1\nis different from length of graph.data.x.vector: 11",
            );
        });

        it("accepts labels of named points", () => {
            assert_valid((graph) => {
                graph.data.points.entities.names = Array.from({ length: 11 }, (_value, index) => String(index));
                graph.data.points.label_directions = Array.from({ length: 11 }, () => "UpDirection" as const);
            });
            assert_valid((graph) => {
                graph.data.points.label_directions = Array.from({ length: 11 }, () => null);
            });
        });

        it("requires the hidden colors to have a log along a log color scale", () => {
            assert_invalid(
                (graph) => {
                    graph.data.points.colors.vector = Array.from({ length: 11 }, (_value, index) => index);
                    graph.data.points.entities.mask = Array.from({ length: 11 }, (_value, index) => index > 0);
                    graph.configuration.points.colors.scale.log_base = "Log10Base";
                },
                "graph.data.points.colors.vector[0]",
                "too low (graph.data.points.colors.vector[0] + " +
                    "graph.configuration.points.colors.scale.log_regularization): 0.0\nis not above: 0",
            );
        });

        it("requires finite border colors", () => {
            assert_invalid(
                (graph) => {
                    graph.data.borders.colors.vector = new Float64Array(11).fill(Infinity);
                },
                "graph.data.borders.colors.vector[0]",
                "non-finite graph.data.borders.colors.vector[0]: Inf",
            );
        });

        it("requires an entry per edge", () => {
            assert_invalid(
                (graph) => {
                    graph.data.edges.sizes.vector = [1];
                },
                "graph.data.edges.sizes.vector",
                "invalid length of graph.data.edges.sizes.vector: 1\n" +
                    "is different from length of graph.data.edges.points: 0",
            );
        });

        it("requires edges between points", () => {
            assert_valid((graph) => {
                graph.data.edges.points = [new Edge({ source: 0, target: 10 })];
            });
            assert_valid((graph) => {
                graph.data.edges.points = [new Edge({ source: 0, target: 11 })];
                graph.data.edges.entities.mask = [false];
            });
            assert_invalid(
                (graph) => {
                    graph.data.edges.points = [new Edge({ source: 0, target: 1 }), new Edge({ source: 0, target: 11 })];
                },
                "graph.data.edges.points[1].target",
                "too high graph.data.edges.points[1].target: 11\nis not at most: 10",
            );
        });
    });

    describe("of the selection", () => {
        it("accepts a box or a polygon", () => {
            assert_valid((graph) => {
                graph.data.selection.box = new Box({ x0: 0, x1: 10, y0: 0, y1: 10 });
            });
            assert_valid((graph) => {
                graph.data.selection.polygon = [
                    new Point({ x: 0, y: 0 }),
                    new Point({ x: 1, y: 0 }),
                    new Point({ x: 0, y: 1 }),
                ];
            });
        });

        it("requires finite coordinates", () => {
            assert_invalid(
                (graph) => {
                    graph.data.selection.box = new Box({ x0: 0, x1: NaN, y0: 0, y1: 10 });
                },
                "graph.data.selection.box.x1",
                "non-finite graph.data.selection.box.x1: NaN",
            );
            assert_invalid(
                (graph) => {
                    graph.data.selection.polygon = [
                        new Point({ x: 0, y: 0 }),
                        new Point({ x: 1, y: Infinity }),
                        new Point({ x: 0, y: 1 }),
                    ];
                },
                "graph.data.selection.polygon[1]",
                "non-finite graph.data.selection.polygon[1]: Inf",
            );
        });

        it("requires the X limits of a box in order", () => {
            assert_invalid(
                (graph) => {
                    graph.data.selection.box = new Box({ x0: 2, x1: 1, y0: 0, y1: 10 });
                },
                "graph.data.selection.box.x0",
                "range low limit graph.data.selection.box.x0: 2.0\n" +
                    "is above high limit graph.data.selection.box.x1: 1.0",
            );
        });

        it("requires a polygon of at least 3 vertices", () => {
            assert_invalid(
                (graph) => {
                    graph.data.selection.polygon = [new Point({ x: 0, y: 0 })];
                },
                "graph.data.selection.polygon",
                "too few vertices in graph.data.selection.polygon: 1\nis not at least: 3",
            );
        });

        it("requires coordinates which have a log along a log scale axis", () => {
            assert_valid((graph) => {
                graph.configuration.x_axis.scale.log_base = "Log10Base";
                graph.data.x.vector = graph.data.y.vector;
                graph.configuration.x_axis.scale.log_regularization = 1;
                graph.data.selection.box = new Box({ x0: 0, x1: 10, y0: -10, y1: 10 });
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.y_axis.scale.log_base = "Log2Base";
                    graph.configuration.y_axis.scale.log_regularization = 1;
                    graph.data.selection.box = new Box({ x0: 0, x1: 10, y0: -1, y1: 10 });
                },
                "graph.data.selection.box.y0",
                "too low (graph.data.selection.box.y0 + graph.configuration.y_axis.scale.log_regularization): 0.0\n" +
                    "is not above: 0",
            );
        });
    });

    describe("of the configuration", () => {
        it("requires the sizes of a shown legend of sizes", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.borders.sizes.legend.show = true;
                },
                "graph.data.borders.sizes.vector",
                "must specify graph.data.borders.sizes.vector\nfor graph.configuration.borders.sizes.legend.show",
            );
        });

        it("requires a continuous palette which the color scale doesn't clamp to a single value", () => {
            const palette = new ContinuousPalette({ values: [0, 1], colors: ["red", "blue"] });
            const set_colors = (graph: PointsGraph) => {
                graph.data.points.colors.vector = graph.data.x.vector;
                graph.configuration.points.colors.palette = palette;
            };
            assert_valid((graph) => {
                set_colors(graph);
                graph.configuration.points.colors.scale.minimum = 0.5;
                graph.configuration.points.colors.scale.maximum = 0.75;
            });
            assert_invalid(
                (graph) => {
                    set_colors(graph);
                    graph.configuration.points.colors.scale.minimum = 1;
                },
                "graph.configuration.points.colors.scale.minimum",
                "range low limit graph.configuration.points.colors.scale.minimum: 1.0\n" +
                    "is not below palette value graph.configuration.points.colors.palette.values[1]: 1.0",
            );
            assert_invalid(
                (graph) => {
                    set_colors(graph);
                    graph.configuration.points.colors.scale.maximum = -1;
                },
                "graph.configuration.points.colors.scale.maximum",
                "range high limit graph.configuration.points.colors.scale.maximum: -1.0\n" +
                    "is not above palette value graph.configuration.points.colors.palette.values[0]: 0.0",
            );
        });

        it("accepts solid label lines", () => {
            assert_valid((graph) => {
                graph.configuration.labels.border.style = "SolidLine";
            });
        });

        it("requires matching scales for the diagonal bands", () => {
            assert_valid((graph) => {
                graph.configuration.diagonal_bands.middle.offset = 1;
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.y_axis.scale.percent = true;
                    graph.data.diagonal_bands.high_offset = 2;
                },
                "graph.configuration.x_axis.scale.percent",
                "diagonal bands require graph.configuration.(x_axis.scale.percent == y_axis.scale.percent)",
            );
        });

        it("requires the coordinates to have a log along a log scale axis", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.x_axis.scale.log_base = "Log10Base";
                },
                "graph.data.x.vector[0]",
                "too low (graph.data.x.vector[0] + graph.configuration.x_axis.scale.log_regularization): 0.0\n" +
                    "is not above: 0",
            );
        });
    });
});

// The layout of the figure of the valid points graph, changed.
function changed_layout(change: (graph: PointsGraph) => void): Record<string, unknown> {
    const graph = points_graph();
    change(graph);
    return graph_to_figure(graph).figure.layout;
}

// A category of the tests of categorical legends which no shown point or edge has. Its label is wider than the others.
const UNSHOWN_CATEGORY = "A category of no shown point";

// The color of each category of the tests of categorical legends.
const CATEGORY_COLORS: Readonly<Record<string, string>> = {
    Foo: "red",
    Bar: "blue",
    "": "grey",
    [UNSHOWN_CATEGORY]: "green",
};

// The categorical palette of some categories, each in its color of the `CATEGORY_COLORS`.
function category_palette(categories: string[]): CategoricalPalette {
    return new CategoricalPalette({
        categories,
        colors: categories.map((category) => CATEGORY_COLORS[category] as string),
    });
}

// The figure of the valid points graph, whose points are colored by some categories, of a palette (or of automatic
// colors), and hidden by a mask (if any). The colors are shown in a legend, unless `is_legend_shown` is false.
function categorical_points_figure(
    categories: string[],
    palette: CategoricalPalette | AutomaticColors,
    mask: boolean[] | null = null,
    is_legend_shown = true,
): PlotlyFigure {
    const graph = points_graph();
    graph.data.points.colors.vector = categories;
    graph.data.points.entities.mask = mask;
    graph.configuration.points.colors.palette = palette;
    graph.configuration.points.colors.legend.show = is_legend_shown;
    return graph_to_figure(graph).figure;
}

// The categories of the 11 points of the tests of categorical legends: `Foo` at the even indices, and `Bar` at the odd
// ones, except that a `category` (if any) is at the last 2 indices.
function points_categories(category: string | null = null): string[] {
    return Array.from({ length: 11 }, (_value, index) =>
        category !== null && index >= 9 ? category : index % 2 === 0 ? "Foo" : "Bar",
    );
}

// The mask of the 11 points of the tests of categorical legends, which hides the last 2.
const LAST_HIDDEN_MASK = Array.from({ length: 11 }, (_value, index) => index < 9);

// The categories of the 11 points of the tests of the empty value of automatic colors: those of `points_categories`,
// except that the first and the sixth points are of the empty value.
const EMPTY_VALUE_CATEGORIES = points_categories().map((category, index) =>
    index === 0 || index === 5 ? "" : category,
);

// The mask which hides the points (or borders) of the `EMPTY_VALUE_CATEGORIES` which are of the empty value.
const EMPTY_VALUE_HIDDEN_MASK = EMPTY_VALUE_CATEGORIES.map((category) => category !== "");

// Check that the traces of a `figure`, except those of the empty value, are those of the `hidden_figure`, which hides
// the empty value. Plotly colors the markers of the hidden figure's traces by their indices. The figure's traces have
// the same colors, given explicitly.
function assert_same_default_colors(figure: PlotlyFigure, hidden_figure: PlotlyFigure): void {
    const traces = figure.data.filter((trace) => trace.name !== "");
    assert.deepEqual(
        traces.map((trace) => (trace.marker as PlotlyObject).color),
        hidden_figure.data.map((_trace, trace_index) => plotly_default_color(trace_index)),
    );
    assert.deepEqual(traces.map(uncolored_trace), hidden_figure.data);
}

// A `trace` without the color of its markers.
function uncolored_trace(trace: PlotlyObject): PlotlyObject {
    const marker = { ...(trace.marker as PlotlyObject) };
    Reflect.deleteProperty(marker, "color");
    return { ...trace, marker };
}

// Check that a `figure` of 4 outlined edges under the points, of which the first and the third are of the empty value,
// is the `hidden_figure`, which hides these 2 edges, with these edges drawn in the `empty_color`. The trace of the
// points is last. Plotly colors its markers in the hidden figure by its index. The figure's trace has the same color,
// given explicitly.
function assert_same_edges_colors(figure: PlotlyFigure, hidden_figure: PlotlyFigure, empty_color: string): void {
    // The color of the line of each trace (if any).
    const line_colors = (some_figure: PlotlyFigure): unknown[] =>
        some_figure.data.map((trace) => (trace.line as PlotlyObject | undefined)?.color);
    const [outline_color, foo_color, , bar_color, points_line_color] = line_colors(hidden_figure);
    assert.deepEqual(line_colors(figure), [
        outline_color,
        empty_color,
        outline_color,
        foo_color,
        outline_color,
        empty_color,
        outline_color,
        bar_color,
        points_line_color,
    ]);
    const points_trace = figure.data[figure.data.length - 1] as PlotlyObject;
    assert.equal((points_trace.marker as PlotlyObject).color, plotly_default_color(hidden_figure.data.length - 1));
    assert.deepEqual(uncolored_trace(points_trace), hidden_figure.data[hidden_figure.data.length - 1]);
}

// The automatic colors of the tests of the empty value, each with the color it draws the empty value in.
const EMPTY_COLOR_CASES = [
    [new AutomaticColors(), EMPTY_CATEGORY_COLOR],
    [new AutomaticColors({ empty_color: "black" }), "black"],
] as const;

describe("graph_to_figure of a points graph", () => {
    it("beats while it draws many points", async () => {
        const values = Float32Array.from({ length: 20_000 }, (_value, index) => index);
        const graph = new PointsGraph({ data: { x: { vector: values }, y: { vector: values } } });
        assert.ok((await work_beats(() => graph_to_figure(graph))) >= 1);
    });

    it("puts 0 in the range of the other axis of an axis at its zero position", () => {
        const layout = changed_layout((graph) => {
            graph.data.y.vector = Array.from({ length: 11 }, (_value, index) => 1 + index / 10);
            graph.configuration.x_axis.position = "ZeroPosition";
        });
        const y_range = (layout.yaxis as Record<string, unknown>).range as [number, number];
        const x_axis = layout.xaxis as Record<string, unknown>;
        assert.ok(y_range[0] < 0 && y_range[1] > 2);
        assert.equal(x_axis.anchor, "free");
        assert.ok(Math.abs((x_axis.position as number) + y_range[0] / (y_range[1] - y_range[0])) < 1e-12);
    });

    it("draws the points at the ends of the axes, also when the ends aren't Float32 values", () => {
        const xs = [-3.741844438739224, 0, 4.1];
        const layout = changed_layout((graph) => {
            graph.data.x.vector = new Float64Array(xs);
            graph.data.y.vector = new Float64Array(xs);
        });
        for (const axis of ["xaxis", "yaxis"]) {
            const range = (layout[axis] as Record<string, unknown>).range as [number, number];
            assert.ok(range[0] < (xs[0] as number) && range[1] > (xs[2] as number));
        }
    });

    it("puts every edge of a category and its outline in the category's legend group", () => {
        // The groups of the edges of each fixture, the first of which has several edges.
        for (const [name, groups] of [
            ["points.edges.categorical.legend", ["Edges Bar", "Edges Baz", "Edges Foo"]],
            ["points.edges.categorical.legend.empty", ["Edges ", "Edges Baz", "Edges Foo"]],
            ["points.edges", ["Edges"]],
        ] as const) {
            const figure = graph_to_figure(wire_case_value(read_graph_input(name)) as PointsGraph).figure;
            const edges = figure.data.filter((trace) => trace["mode"] === "lines");
            assert.ok(edges.length > 0, name);
            assert.deepEqual([...new Set(edges.map((trace) => trace["legendgroup"]))].sort(), [...groups], name);
            assert.ok(edges.filter((trace) => trace["legendgroup"] === groups[0]).length > 1, name);
        }
    });

    it("titles the figure above the plot", () => {
        const layout = changed_layout((graph) => {
            graph.data.figure_title = "Title";
        });
        assert.deepEqual(layout.title, {
            text: "Title",
            yref: "container",
            y: 1,
            yanchor: "top",
            pad: { t: 10 },
            font: { size: 17, weight: "bold", style: "normal" },
        });
        assert.equal((layout.margin as Record<string, unknown>).t, 10 + 17 + 10);
    });

    it("draws an axis without its ticks", () => {
        const layout = changed_layout((graph) => {
            graph.configuration.x_axis.show_ticks = false;
        });
        const x_axis = layout.xaxis as Record<string, unknown>;
        assert.equal(x_axis.showticklabels, false);
        assert.equal(x_axis.tickfont, undefined);
        // The bottom margin holds the part of the lowest tick label of the Y axis below the plot, as the top margin
        // holds the part of the highest one above it. The markers are inside the plot.
        const margin = layout.margin as Record<string, unknown>;
        assert.equal(margin.b, 10 + 5);
        assert.equal(margin.t, margin.b);
    });

    it("turns the tick labels of the axes", () => {
        const layout = changed_layout((graph) => {
            graph.configuration.x_axis.ticks_angle = 45;
            graph.configuration.y_axis.ticks_angle = 30;
        });
        assert.equal((layout.xaxis as Record<string, unknown>).tickangle, 45);
        assert.equal((layout.yaxis as Record<string, unknown>).tickangle, -60);
    });

    it("orders the categories of colors by the mean position of their points", () => {
        const graph = points_graph();
        graph.data.points.colors.vector = Array.from({ length: 11 }, (_value, index) =>
            index % 2 === 0 && index < 10 ? "a" : "b",
        );
        graph.configuration.points.colors.palette = new CategoricalPalette({
            categories: ["c", "a", "b"],
            colors: ["red", "green", "blue"],
        });
        assert.deepEqual(
            graph_to_figure(graph).figure.data.map((trace) => trace.name),
            ["a", "b"],
        );
        // The mean position of "a" is 7, of "b" is 31 / 6, and "c" has no points.
        graph.data.points.entities.order = Array.from({ length: 11 }, (_value, index) => 10 - index);
        assert.deepEqual(
            graph_to_figure(graph).figure.data.map((trace) => trace.name),
            ["b", "a"],
        );
    });

    it("sizes a categorical legend without a category which no point has", () => {
        assert.deepEqual(
            categorical_points_figure(points_categories(), category_palette([UNSHOWN_CATEGORY, "Foo", "Bar"])),
            categorical_points_figure(points_categories(), category_palette(["Foo", "Bar"])),
        );
    });

    it("sizes a categorical legend without a category whose points are all hidden", () => {
        assert.deepEqual(
            without_revisions(
                categorical_points_figure(
                    points_categories(UNSHOWN_CATEGORY),
                    category_palette([UNSHOWN_CATEGORY, "Foo", "Bar"]),
                    LAST_HIDDEN_MASK,
                ),
            ),
            without_revisions(
                categorical_points_figure(points_categories(), category_palette(["Foo", "Bar"]), LAST_HIDDEN_MASK),
            ),
        );
        assert.deepEqual(
            without_revisions(
                categorical_points_figure(points_categories(UNSHOWN_CATEGORY), new AutomaticColors(), LAST_HIDDEN_MASK),
            ),
            without_revisions(categorical_points_figure(points_categories(), new AutomaticColors(), LAST_HIDDEN_MASK)),
        );
    });

    it("draws the points of the empty category, without an entry in the legend", () => {
        const figure = categorical_points_figure(points_categories(""), category_palette(["Foo", "", "Bar"]));
        assert.deepEqual(
            figure.data.map((trace) => [trace.name, trace.showlegend]),
            [
                ["Foo", true],
                ["", false],
                ["Bar", true],
            ],
        );
        assert.deepEqual(
            without_revisions(figure).layout,
            without_revisions(categorical_points_figure(points_categories(), category_palette(["Foo", "Bar"]))).layout,
        );
    });

    it("draws no categorical legend of only the empty category", () => {
        const categories = Array.from({ length: 11 }, () => "");
        assert.deepEqual(
            categorical_points_figure(categories, category_palette(["Foo", ""])),
            categorical_points_figure(categories, category_palette(["Foo", ""]), null, false),
        );
    });

    it("numbers only the categorical legends which have entries", () => {
        const graph = points_graph();
        graph.data.points.colors.vector = Array.from({ length: 11 }, () => "");
        graph.configuration.points.colors.palette = category_palette(["Foo", ""]);
        graph.configuration.points.colors.legend.show = true;
        graph.data.borders.colors.vector = points_categories();
        graph.configuration.borders.colors.palette = category_palette(["Foo", "Bar"]);
        graph.configuration.borders.colors.legend.show = true;
        graph.data.edges.points = Array.from(
            { length: 4 },
            (_value, index) => new Edge({ source: index, target: index + 1 }),
        );
        graph.data.edges.colors.vector = ["Foo", "Bar", "Foo", "Bar"];
        graph.configuration.edges.colors.palette = category_palette(["Foo", "Bar"]);
        graph.configuration.edges.colors.legend.show = true;
        const figure = graph_to_figure(graph).figure;
        assert.deepEqual(
            Object.fromEntries(
                figure.data
                    .filter((trace) => trace.showlegend === true)
                    .map((trace) => [trace.legendgroup, trace.legend]),
            ),
            { "Borders Foo": "legend", "Borders Bar": "legend", "Edges Foo": "legend2", "Edges Bar": "legend2" },
        );
        assert.notEqual(figure.layout.legend2, undefined);
        assert.equal(figure.layout.legend3, undefined);
    });

    it("sizes a categorical legend of edges without a category which no shown edge has, nor the empty one", () => {
        const edges_figure = (values: string[], categories: string[]): PlotlyFigure => {
            const graph = points_graph();
            graph.data.edges.points = Array.from(
                { length: 4 },
                (_value, index) => new Edge({ source: index, target: index + 1 }),
            );
            graph.data.edges.colors.vector = values;
            graph.data.edges.entities.mask = [true, true, false, true];
            graph.configuration.edges.colors.palette = category_palette(categories);
            graph.configuration.edges.colors.legend.show = true;
            return graph_to_figure(graph).figure;
        };
        const categories = ["Foo", "Bar", UNSHOWN_CATEGORY, "Bar"];
        const figure = edges_figure(categories, ["Foo", "Bar"]);
        assert.deepEqual(edges_figure(categories, [UNSHOWN_CATEGORY, "Foo", "Bar"]), figure);
        const empty_figure = edges_figure(["Foo", "Bar", UNSHOWN_CATEGORY, ""], ["Foo", "", "Bar"]);
        assert.deepEqual(
            empty_figure.data.filter((trace) => trace.name === "").map((trace) => trace.showlegend),
            [false],
        );
        assert.deepEqual(without_revisions(empty_figure).layout, without_revisions(figure).layout);
    });

    it("draws the points of the empty value of automatic colors in its color, keeping the other colors", () => {
        for (const [palette, empty_color] of EMPTY_COLOR_CASES) {
            // The points graph of the `EMPTY_VALUE_CATEGORIES`, with names, shown in a legend, hidden by a mask (if
            // any).
            const graph_of = (mask: boolean[] | null): PointsGraph => {
                const graph = points_graph();
                graph.data.points.entities.names = Array.from({ length: 11 }, (_value, index) => `p${String(index)}`);
                graph.data.points.entities.mask = mask;
                graph.data.points.colors.vector = EMPTY_VALUE_CATEGORIES;
                graph.configuration.points.colors.palette = palette;
                graph.configuration.points.colors.legend.show = true;
                return graph;
            };
            const graph = graph_of(null);
            const figure = graph_to_figure(graph).figure;
            // The empty value is the first category, so its trace is the first.
            const empty_trace = figure.data[0] as PlotlyObject;
            assert.equal(empty_trace.name, "");
            assert.equal((empty_trace.marker as PlotlyObject).color, empty_color);
            assert.equal(empty_trace.showlegend, false);
            assert.deepEqual(trace_hover_texts(graph, 0), ["p0", "p5"]);
            assert_same_default_colors(figure, graph_to_figure(graph_of(EMPTY_VALUE_HIDDEN_MASK)).figure);
        }
    });

    it("draws the borders of the empty value of automatic colors in its color, keeping the other colors", () => {
        for (const [palette, empty_color] of EMPTY_COLOR_CASES) {
            // The figure of the points, with borders of the `EMPTY_VALUE_CATEGORIES`, hidden by a mask (if any).
            const figure_of = (mask: boolean[] | null): PlotlyFigure => {
                const graph = points_graph();
                graph.data.borders.colors.vector = EMPTY_VALUE_CATEGORIES;
                graph.data.borders.mask = mask;
                graph.configuration.borders.colors.palette = palette;
                return graph_to_figure(graph).figure;
            };
            const figure = figure_of(null);
            const empty_trace = figure.data[0] as PlotlyObject;
            assert.equal(empty_trace.name, "");
            assert.equal((empty_trace.marker as PlotlyObject).color, empty_color);
            assert.equal(empty_trace.showlegend, false);
            // The trace of the points comes after those of the borders, so it keeps its color too.
            assert_same_default_colors(figure, figure_of(EMPTY_VALUE_HIDDEN_MASK));
        }
    });

    it("draws the edges of the empty value of automatic colors in its color, keeping the other colors", () => {
        for (const [palette, empty_color] of EMPTY_COLOR_CASES) {
            // The figure of the points, over 4 outlined edges, of which the first and the third are of the empty
            // value, hidden by a mask (if any).
            const figure_of = (mask: boolean[] | null): PlotlyFigure => {
                const graph = points_graph();
                graph.data.edges.points = Array.from(
                    { length: 4 },
                    (_value, index) => new Edge({ source: index, target: index + 1 }),
                );
                graph.data.edges.colors.vector = ["", "Foo", "", "Bar"];
                graph.data.edges.entities.mask = mask;
                graph.configuration.edges.colors.palette = palette;
                graph.configuration.edges.outline_width = 1;
                graph.configuration.edges_over_points = false;
                return graph_to_figure(graph).figure;
            };
            assert_same_edges_colors(figure_of(null), figure_of([false, true, false, true]), empty_color);
        }
    });

    it("gives each trace of points or of borders the hover and the color of each of its points", () => {
        const graph = points_graph();
        graph.data.points.entities.names = Array.from({ length: 11 }, (_value, index) => `p${String(index)}`);
        graph.data.points.entities.mask = Array.from({ length: 11 }, (_value, index) => index !== 3);
        graph.data.points.entities.order = Array.from({ length: 11 }, (_value, index) => 10 - index);
        graph.data.points.colors.vector = Array.from({ length: 11 }, (_value, index) => (index % 2 === 0 ? "a" : "b"));
        graph.configuration.points.colors.palette = new CategoricalPalette({
            categories: ["a", "b"],
            colors: ["red", "blue"],
        });
        graph.configuration.borders.colors.fixed = "black";
        // The points at 80, 90 and 100 are clamped.
        graph.configuration.x_axis.scale.maximum = 75;
        const hover_per_trace = new Map<number, TraceHover>();
        const figure = graph_to_labeled_figure(graph, {}, null, hover_per_trace).figure;
        const point_traces_indices = figure.data.flatMap((trace, trace_index) =>
            trace["customdata"] === undefined ? [] : [trace_index],
        );
        assert.deepEqual([...hover_per_trace.keys()], point_traces_indices);
        // The borders, then the points of each category, each unclamped then clamped.
        assert.equal(point_traces_indices.length, 6);
        for (const [trace_index, trace_hover] of hover_per_trace) {
            const trace = figure.data[trace_index] as PlotlyObject;
            const point_numbers = trace["customdata"] as readonly number[];
            assert.deepEqual(
                point_numbers.map((_point_number, point_index) => trace_hover(point_index)),
                point_numbers.map((point_number) => ({
                    text: `p${String(point_number - 1)}`,
                    color: (trace["marker"] as PlotlyObject)["color"],
                })),
            );
        }
    });

    it("shows numeric hover values", () => {
        const graph = points_graph();
        graph.data.points.entities.hover_lines = [
            new VectorHoverValues({ values: Float32Array.from(graph.data.y.vector as ArrayLike<number>), title: "Y" }),
        ];
        assert.deepEqual(trace_hover_texts(graph, 0), [
            "Y: 0.00",
            "Y: 1.00",
            "Y: 4.00",
            "Y: 9.00",
            "Y: 16.0",
            "Y: 25.0",
            "Y: 36.0",
            "Y: 49.0",
            "Y: 64.0",
            "Y: 81.0",
            "Y: 100",
        ]);
    });

    it("shows hover values of whole numbers in full", () => {
        const graph = points_graph();
        const values = Array.from({ length: 11 }, (_, index) => index * index);
        graph.data.points.entities.hover_lines = [new VectorHoverValues({ values, title: "Y" })];
        assert.deepEqual(
            trace_hover_texts(graph, 0),
            values.map((value) => `Y: ${String(value)}`),
        );
    });

    it("draws nothing of borders or edges which are all hidden, whether their scales include hidden ones", () => {
        const plain_figure = without_revisions(graph_to_figure(points_graph()).figure);
        for (const is_hidden_included of [true, false]) {
            const borders_graph = points_graph();
            borders_graph.data.borders.colors.vector = borders_graph.data.x.vector;
            borders_graph.data.borders.sizes.vector = borders_graph.data.x.vector;
            borders_graph.data.borders.mask = Array.from({ length: 11 }, () => false);
            borders_graph.configuration.borders.colors.legend.show = true;
            borders_graph.configuration.borders.sizes.legend.show = true;
            borders_graph.configuration.borders.colors.scale.include_hidden = is_hidden_included;
            borders_graph.configuration.borders.sizes.scale.include_hidden = is_hidden_included;
            assert.deepEqual(
                without_revisions(graph_to_figure(borders_graph).figure),
                plain_figure,
                `borders ${String(is_hidden_included)}`,
            );

            const edges_graph = points_graph();
            edges_graph.data.edges.points = [new Edge({ source: 0, target: 1 }), new Edge({ source: 1, target: 2 })];
            edges_graph.data.edges.colors.vector = ["a", "b"];
            edges_graph.data.edges.sizes.vector = [1, 2];
            edges_graph.data.edges.entities.mask = [false, false];
            edges_graph.configuration.edges.colors.palette = new CategoricalPalette({
                categories: ["a", "b"],
                colors: ["red", "blue"],
            });
            edges_graph.configuration.edges.colors.legend.show = true;
            edges_graph.configuration.edges.sizes.legend.show = true;
            edges_graph.configuration.edges.colors.scale.include_hidden = is_hidden_included;
            edges_graph.configuration.edges.sizes.scale.include_hidden = is_hidden_included;
            assert.deepEqual(
                without_revisions(graph_to_figure(edges_graph).figure),
                plain_figure,
                `edges ${String(is_hidden_included)}`,
            );
        }
    });

    it("draws no diagonal band which misses the plot", () => {
        const layout = changed_layout((graph) => {
            graph.configuration.diagonal_bands.middle.offset = 1e9;
            graph.configuration.diagonal_bands.low.offset = -1e9;
        });
        assert.equal(layout.shapes, undefined);
    });

    it("offsets the diagonal bands of percent scales in the data's units", () => {
        for (const log_base of [null, "Log10Base"] as const) {
            const line_shapes = (is_percent: boolean): Record<string, unknown>[] => {
                const layout = changed_layout((graph) => {
                    const xs = Array.from({ length: 11 }, (_value, index) => (index + 1) / 100);
                    graph.data.x.vector = xs;
                    graph.data.y.vector = xs.map((x) => x * 1.5);
                    for (const axis of [graph.configuration.x_axis, graph.configuration.y_axis]) {
                        axis.scale.log_base = log_base;
                        axis.scale.percent = is_percent;
                    }
                    graph.configuration.diagonal_bands.middle.offset = log_base === null ? 0.02 : 2;
                });
                return (layout.shapes as Record<string, unknown>[]).filter((shape) => shape.x0 !== undefined);
            };
            const plain_shapes = line_shapes(false);
            const percent_shapes = line_shapes(true);
            assert.equal(plain_shapes.length, 1, String(log_base));
            assert.equal(percent_shapes.length, 1, String(log_base));
            // A linear percent scale shows every value, the offset included, times 100. A log scale's offset is a fold,
            // the same line with or without percents.
            const factor = log_base === null ? 100 : 1;
            for (const key of ["x0", "x1", "y0", "y1"]) {
                const plain = plain_shapes[0]?.[key] as number;
                const percent = percent_shapes[0]?.[key] as number;
                assert.ok(Math.abs(percent - plain * factor) <= 1e-9 * Math.abs(percent), `${String(log_base)} ${key}`);
            }
        }
    });

    it("requires sizes which have a log along a log scale", () => {
        assert_invalid(
            (graph) => {
                graph.data.borders.sizes.vector = graph.data.x.vector;
                graph.configuration.borders.sizes.scale.log_base = "Log2Base";
            },
            "graph.data.borders.sizes.vector[0]",
            "too low (graph.data.borders.sizes.vector[0] + " +
                "graph.configuration.borders.sizes.scale.log_regularization): 0.0\nis not above: 0",
        );
        assert_invalid(
            (graph) => {
                graph.data.edges.points = [new Edge({ source: 0, target: 1 })];
                graph.data.edges.sizes.vector = [-1];
                graph.configuration.edges.sizes.scale.log_base = "Log10Base";
                graph.configuration.edges.sizes.scale.log_regularization = 1;
            },
            "graph.data.edges.sizes.vector[0]",
            "too low (graph.data.edges.sizes.vector[0] + " +
                "graph.configuration.edges.sizes.scale.log_regularization): 0.0\nis not above: 0",
        );
    });

    it("labels only the shown points", () => {
        const layout = changed_layout((graph) => {
            graph.data.points.entities.names = Array.from({ length: 11 }, (_value, index) => String(index));
            graph.data.points.label_directions = Array.from({ length: 11 }, () => "UpDirection" as const);
            graph.data.points.entities.mask = Array.from({ length: 11 }, (_value, index) => index !== 3);
        });
        const annotations = layout.annotations as Record<string, unknown>[];
        assert.deepEqual(
            annotations.map((annotation) => annotation.text),
            ["0", "1", "2", "4", "5", "6", "7", "8", "9", "10"],
        );
    });

    it("places the labels for the size of the figure", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        // The offsets of the labels, in the figure of the graph.
        const offsets = (): unknown[] =>
            (graph_to_figure(graph).figure.layout.annotations as Record<string, unknown>[]).map((annotation) => [
                annotation.ax,
                annotation.ay,
            ]);
        const default_offsets = offsets();
        assert.deepEqual(offsets(), default_offsets);
        graph.configuration.figure.size.width = 1400;
        assert.notDeepEqual(offsets(), default_offsets);
    });

    it("places the labels of a graph with the same scale for the ranges which Plotly shows", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.same_scale = true;
        const layout = graph_to_figure(graph).figure.layout;
        const margin = layout.margin as Record<string, number>;
        const [x_range, y_range] = [layout.xaxis, layout.yaxis].map((axis) => {
            const [minimum, maximum] = (axis as { autorangeoptions: { include: [number, number] } }).autorangeoptions
                .include;
            return { minimum, maximum };
        }) as [Range, Range];
        const shown_ranges = same_scale_shown_ranges(graph.configuration, x_range, y_range, {
            width: (layout.width as number) - (margin.l as number) - (margin.r as number),
            height: (layout.height as number) - (margin.t as number) - (margin.b as number),
        });
        assert.notDeepEqual(shown_ranges, [x_range, y_range]);

        // The same placement as for a graph without the same scale whose axes show these ranges.
        graph.configuration.same_scale = false;
        const annotations = layout.annotations as Record<string, unknown>[];
        const placed_annotations = point_labels_annotations(
            graph,
            {},
            { shown_ranges, placed: null, trace_per_label_annotation: new Map() },
            annotations,
        );
        assert.deepEqual(placed_annotations, annotations);
    });

    it("gives an axis of equal values a span around them, at the other axis' scale, with the same scale", () => {
        // The ranges which a graph's axes autorange to, and the number of pixels per unit along each.
        const ranges_and_scales = (graph: PointsGraph): [Range, Range, number, number] => {
            const layout = graph_to_figure(graph).figure.layout;
            const margin = layout.margin as Record<string, number>;
            const [x_range, y_range] = [layout.xaxis, layout.yaxis].map((axis) => {
                const [minimum, maximum] = (axis as { autorangeoptions: { include: [number, number] } })
                    .autorangeoptions.include;
                return { minimum, maximum };
            }) as [Range, Range];
            const width = (layout.width as number) - (margin.l as number) - (margin.r as number);
            const height = (layout.height as number) - (margin.t as number) - (margin.b as number);
            return [
                x_range,
                y_range,
                width / (x_range.maximum - x_range.minimum),
                height / (y_range.maximum - y_range.minimum),
            ];
        };
        const graph = wire_case_value(read_graph_input("points"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.same_scale = true;
        const n_points = (graph.data.x.vector as ArrayLike<number>).length;

        graph.data.y.vector = new Float32Array(n_points).fill(5);
        const [x_range, y_range, x_scale, y_scale] = ranges_and_scales(graph);
        assert.ok(y_range.minimum < 5 && y_range.maximum > 5);
        assert_close([[(y_range.minimum + y_range.maximum) / 2, y_scale]], [[5, x_scale]]);
        assert.ok(x_range.minimum < x_range.maximum);

        graph.data.x.vector = new Float32Array(n_points).fill(3);
        const [both_x_range, both_y_range, both_x_scale, both_y_scale] = ranges_and_scales(graph);
        assert_close(
            [[(both_x_range.minimum + both_x_range.maximum) / 2, (both_y_range.minimum + both_y_range.maximum) / 2]],
            [[3, 5]],
        );
        assert_close([[both_y_scale]], [[both_x_scale]]);
    });

    it("keeps the range of an axis of equal values unpadded, without the same scale", () => {
        const graph = wire_case_value(read_graph_input("points"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.same_scale = false;
        graph.data.y.vector = new Float32Array((graph.data.x.vector as ArrayLike<number>).length).fill(5);
        const layout = graph_to_figure(graph).figure.layout;
        assert.deepEqual((layout.yaxis as { range: number[] }).range, [5, 5]);
    });

    it("lays out a graph with the same scale and explicit ranges for a free size, as for a configured size", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.same_scale = true;
        for (const axis of [graph.configuration.x_axis, graph.configuration.y_axis]) {
            axis.scale.minimum = 0;
            axis.scale.maximum = 100;
        }
        graph.configuration.figure.size.width = null;
        graph.configuration.figure.size.height = null;
        // Without a known size, Plotly shrinks the plot area itself.
        assert.equal((graph_to_figure(graph).figure.layout.xaxis as PlotlyObject)["domain"], undefined);

        const free = graph_to_figure(graph, { size: new PixelSize({ width: 900, height: 400 }) });
        const free_layout = free.figure.layout;
        const free_x_domain = (free_layout.xaxis as PlotlyObject)["domain"] as readonly [number, number];
        assert.ok(free_x_domain[1] < 1);
        // The data is drawn in the part of the data area which the domains hold, from its left and its top.
        const { data, used_data } = free.sizes;
        assert.deepEqual([used_data.left, used_data.top, used_data.height], [data.left, data.top, data.height]);
        assert.ok(Math.abs(used_data.width - free_x_domain[1] * data.width) <= 0.5);
        assert.ok(used_data.width < data.width);
        graph.configuration.figure.size.width = free_layout.width as number;
        graph.configuration.figure.size.height = free_layout.height as number;
        const sized = graph_to_figure(graph);
        for (const key of ["xaxis", "yaxis", "annotations"]) {
            assert.deepEqual(free_layout[key], sized.figure.layout[key], key);
        }
        assert.deepEqual(json_sizes(sized.sizes), json_sizes(free.sizes));
    });

    it("lays out a graph with the same scale and explicit ranges for a configured data size", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.same_scale = true;
        for (const axis of [graph.configuration.x_axis, graph.configuration.y_axis]) {
            axis.scale.minimum = 0;
            axis.scale.maximum = 100;
        }
        graph.configuration.figure.size.width = null;
        graph.configuration.figure.size.height = null;
        graph.configuration.figure.data_size.width = 600;
        graph.configuration.figure.data_size.height = 400;
        const { figure, sizes } = graph_to_figure(graph);
        // Equal spans in a data area of 600 by 400 pixels: the X axis takes 400 of its 600 pixels.
        const x_domain = (figure.layout.xaxis as PlotlyObject)["domain"] as readonly [number, number];
        assert.ok(Math.abs(x_domain[1] - 400 / 600) < 1e-6);
        assert.deepEqual((figure.layout.yaxis as PlotlyObject)["domain"], [0, 1]);
        const { data, used_data } = sizes;
        assert.deepEqual([data.width, data.height], [600, 400]);
        assert.deepEqual([used_data.left, used_data.top, used_data.height], [data.left, data.top, data.height]);
        assert.ok(Math.abs(used_data.width - 400) <= 0.5);
    });

    it("draws the data of a graph with the same scale and explicit ranges at least at the minimal size", () => {
        const graph = points_graph();
        graph.configuration.same_scale = true;
        graph.configuration.x_axis.scale.minimum = 0;
        graph.configuration.x_axis.scale.maximum = 100;
        graph.configuration.y_axis.scale.minimum = 0;
        graph.configuration.y_axis.scale.maximum = 10;
        // With a span of X ten times that of Y, the data area must be at least 1000 by 100 pixels.
        const sizes = graph_to_figure(graph, { size: new PixelSize({ width: 700, height: 450 }) }).sizes;
        assert.ok(sizes.used_data.width >= 1000);
        assert.ok(sizes.used_data.height >= 100);
        assert.ok(sizes.minimal.width >= 1000);

        graph.configuration.figure.size.width = 900;
        assert.throws(
            () => graph_to_figure(graph),
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, "graph.configuration.figure.size.width");
                assert.ok(error.message.startsWith("too low graph.configuration.figure.size.width: 900\n"));
                return true;
            },
        );
    });

    it("gives each label its point's hover text, on its point's color", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        graph.data.points.entities.hover_lines = [
            new VectorHoverTexts({ texts: Array.from({ length: 11 }, (_value, index) => `H: ${String(index)}`) }),
        ];
        graph.configuration.labels.color = null;
        const labels: PointLabels = { shown_ranges: [null, null], placed: null, trace_per_label_annotation: new Map() };
        const hover_per_trace = new Map<number, TraceHover>();
        const annotations = graph_to_labeled_figure(graph, {}, labels, hover_per_trace).figure.layout
            .annotations as Record<string, unknown>[];
        const names = graph.data.points.entities.names as readonly string[];
        assert.equal(labels.trace_per_label_annotation.size, 5);
        for (const [annotation_index, trace_index] of labels.trace_per_label_annotation) {
            const annotation = annotations[annotation_index] as Record<string, unknown>;
            const trace_hover = hover_per_trace.get(trace_index);
            assert.ok(trace_hover !== undefined);
            const point_index = names.indexOf(annotation.text as string);
            assert.equal(annotation.hovertext, trace_hover(point_index).text);
            assert.equal(annotation.hovertext, `${annotation.text as string}<br>H: ${String(point_index)}`);
            assert.deepEqual(annotation.hoverlabel, { bgcolor: (annotation.font as Record<string, unknown>).color });
        }
    });

    it("draws the border and the line of a label in its point's color, unless they are given one", () => {
        const graph = wire_case_value(read_graph_input("points.labels.categorical"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.labels.border.style = "SolidLine";
        const annotations = graph_to_figure(graph).figure.layout.annotations as Record<string, unknown>[];
        const labels = annotations.filter((annotation) => annotation.bordercolor !== undefined);
        assert.ok(labels.length > 0);
        for (const label of labels) {
            const point_color = (label.font as Record<string, unknown>).color;
            assert.equal(label.bordercolor, point_color);
            assert.equal(label.arrowcolor, point_color);
        }
        graph.configuration.labels.border.color = "blue";
        graph.configuration.labels.line.color = "green";
        const given = (graph_to_figure(graph).figure.layout.annotations as Record<string, unknown>[]).filter(
            (annotation) => annotation.bordercolor !== undefined,
        );
        assert.equal(given.length, labels.length);
        for (const label of given) {
            assert.equal(label.bordercolor, "blue");
            assert.equal(label.arrowcolor, "green");
        }
    });
});

// A valid line graph: 11 points, on a parabola.
function line_graph(): LineGraph {
    const xs = Array.from({ length: 11 }, (_value, index) => index * 10);
    return new LineGraph({
        data: { x: { vector: xs }, y: { vector: xs.map((x) => (x / 10) ** 2) } },
    });
}

// Check that changing a valid line graph makes it invalid, with an error at a path, of a message.
function assert_invalid_line(change: (graph: LineGraph) => void, path: string, message: string): void {
    const graph = line_graph();
    change(graph);
    assert_rejected(graph, path, message);
}

describe("validate_graph of a line graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(line_graph());
    });

    it("requires an entry per point", () => {
        assert_invalid_line(
            (graph) => {
                graph.data.y.vector = [1, 2];
            },
            "graph.data.y.vector",
            "invalid length of graph.data.y.vector: 2\nis different from length of graph.data.x.vector: 11",
        );
        assert_invalid_line(
            (graph) => {
                graph.data.points.hover_lines = [new VectorHoverTexts({ texts: ["a"] })];
            },
            "graph.data.points.hover_lines[0]",
            "invalid length of graph.data.points.hover_lines[0]: 1\n" +
                "is different from length of graph.data.x.vector: 11",
        );
        assert_invalid_line(
            (graph) => {
                graph.data.points.mask = [true];
            },
            "graph.data.points.mask",
            "invalid length of graph.data.points.mask: 1\nis different from length of graph.data.x.vector: 11",
        );
    });

    it("requires numeric hover values for a hover format", () => {
        assert_invalid_line(
            (graph) => {
                graph.data.points.hover_lines = [
                    new VectorHoverValues({
                        values: Array.from({ length: 11 }, () => "a"),
                        hover_format: new NumberFormat({ digits: 1 }),
                    }),
                ];
            },
            "graph.data.points.hover_lines[0].hover_format",
            "can't specify graph.data.points.hover_lines[0].hover_format\n" +
                "for the strings in graph.data.points.hover_lines[0].values",
        );
    });

    it("requires a positive size of the points", () => {
        assert_invalid_line(
            (graph) => {
                graph.configuration.show_points = true;
                graph.configuration.points_size = 0;
            },
            "graph.configuration.points_size",
            "too low graph.configuration.points_size: 0.0\nis not above: 0",
        );
    });

    it("requires matching scales for the same scale", () => {
        assert_invalid_line(
            (graph) => {
                graph.configuration.same_scale = true;
                graph.configuration.x_axis.scale.log_base = "Log2Base";
                graph.configuration.x_axis.scale.log_regularization = 1;
            },
            "graph.configuration.x_axis.scale.log_base",
            "same_scale requires graph.configuration.(x_axis.scale.log_base == y_axis.scale.log_base)",
        );
    });

    it("requires the coordinates to have a log along a log scale axis", () => {
        assert_invalid_line(
            (graph) => {
                graph.configuration.y_axis.scale.log_base = "Log10Base";
            },
            "graph.data.y.vector[0]",
            "too low (graph.data.y.vector[0] + graph.configuration.y_axis.scale.log_regularization): 0.0\n" +
                "is not above: 0",
        );
    });
});

// Check that changing a valid line graph, then removing its line's style, draws the figure of its solid line, except
// for the `line` of the line's trace (the last one), which has no width, so only its points and its fill are shown.
function assert_undrawn_line(change: (graph: LineGraph) => void, undrawn_line: Record<string, unknown>): void {
    const graph = line_graph();
    change(graph);
    const solid_figure = graph_to_figure(graph).figure;
    graph.configuration.line.style = null;
    const solid_traces = solid_figure.data.slice(0, -1);
    const solid_line_trace = solid_figure.data[solid_traces.length];
    assert.deepEqual(graph_to_figure(graph).figure, {
        ...solid_figure,
        data: [...solid_traces, { ...solid_line_trace, line: undrawn_line }],
    });
}

describe("graph_to_figure of a line graph", () => {
    it("draws a line without a style with no width", () => {
        assert_undrawn_line(() => undefined, { width: 0 });
    });

    it("draws the points of a line without a style", () => {
        assert_undrawn_line(
            (graph) => {
                graph.configuration.show_points = true;
            },
            { width: 0 },
        );
    });

    it("draws the fill of a line without a style, in the line's color", () => {
        assert_undrawn_line(
            (graph) => {
                graph.configuration.line.is_filled = true;
                graph.configuration.line.color = "red";
            },
            { color: "red", width: 0 },
        );
        assert_undrawn_line(
            (graph) => {
                graph.configuration.line.is_filled = true;
                graph.configuration.y_axis.scale.log_base = "Log2Base";
                graph.configuration.y_axis.scale.log_regularization = 1;
            },
            { color: "#1f77b4", width: 0 },
        );
    });

    it("draws a dashed line", () => {
        const graph = line_graph();
        graph.configuration.line.style = "DashLine";
        assert.deepEqual(graph_to_figure(graph).figure.data[0]?.line, { dash: "dash" });
    });
});

// A valid lines graph: 11 points on a parabola, and a falling line of 2 points, which ends before the parabola does.
function lines_graph(): LinesGraph {
    const xs = Array.from({ length: 11 }, (_value, index) => index * 10);
    return new LinesGraph({
        data: {
            lines: [
                { x: { vector: xs }, y: { vector: xs.map((x) => (x / 10) ** 2) } },
                { x: { vector: [0, 90] }, y: { vector: [50, 0] } },
            ],
        },
    });
}

// Check that changing a valid lines graph makes it invalid, with an error at a path, of a message.
function assert_invalid_lines(change: (graph: LinesGraph) => void, path: string, message: string): void {
    const graph = lines_graph();
    change(graph);
    assert_rejected(graph, path, message);
}

describe("validate_graph of a lines graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(lines_graph());
    });

    it("accepts a hidden line whose points are all hidden", () => {
        const graph = lines_graph();
        const line = graph.data.lines[1] as LineData;
        line.points.mask = [false, false];
        line.is_shown = false;
        validate_graph(graph);
    });

    it("requires some lines", () => {
        assert_invalid_lines(
            (graph) => {
                graph.data.lines = [];
            },
            "graph.data.lines",
            "empty vector graph.data.lines",
        );
    });

    it("requires an entry per line in the order", () => {
        assert_invalid_lines(
            (graph) => {
                graph.data.order = [0];
            },
            "graph.data.order",
            "invalid length of graph.data.order: 1\nis different from length of graph.data.lines: 2",
        );
    });

    it("requires numeric hover values for a hover format", () => {
        assert_invalid_lines(
            (graph) => {
                (graph.data.lines[1] as LineData).points.hover_lines = [
                    new VectorHoverValues({ values: ["a", "b"], hover_format: new NumberFormat({ digits: 1 }) }),
                ];
            },
            "graph.data.lines[1].points.hover_lines[0].hover_format",
            "can't specify graph.data.lines[1].points.hover_lines[0].hover_format\n" +
                "for the strings in graph.data.lines[1].points.hover_lines[0].values",
        );
    });

    it("requires a shown legend for its configuration", () => {
        assert_invalid_lines(
            (graph) => {
                graph.configuration.legend.width = 100;
            },
            "graph.configuration.legend.width",
            "can't specify graph.configuration.legend.width w/o graph.configuration.legend.show",
        );
    });

    it("requires the coordinates to have a log along a log scale axis", () => {
        assert_invalid_lines(
            (graph) => {
                graph.configuration.x_axis.scale.log_base = "Log10Base";
            },
            "graph.data.lines[0].x.vector[0]",
            "too low (graph.data.lines[0].x.vector[0] + graph.configuration.x_axis.scale.log_regularization): 0.0\n" +
                "is not above: 0",
        );
    });
});

describe("graph_to_figure of a lines graph", () => {
    it("titles the axes by the titles which the lines share", () => {
        const graph = lines_graph();
        (graph.data.lines[0] as LineData).x.title = "X";
        (graph.data.lines[1] as LineData).x.title = "X";
        (graph.data.lines[1] as LineData).y.title = "Y";
        const annotations = graph_to_figure(graph).figure.layout.annotations as Record<string, unknown>[];
        const titles = annotations.map((annotation) => [annotation.name, annotation.text]);
        assert.deepEqual(titles, [
            ["xaxis title", "X"],
            ["yaxis title", "Y"],
        ]);
    });

    it("ranges the values of stacked lines over their sums, from 0", () => {
        const graph = lines_graph();
        (graph.data.lines[1] as LineData).y.vector = [50, 50];
        assert.deepEqual((graph_to_figure(graph).figure.layout.yaxis as Record<string, unknown>).range, [0, 100]);
        graph.configuration.stacking = "StackValues";
        // At x = 90, the first line is at 81 and the second one adds its 50.
        assert.deepEqual((graph_to_figure(graph).figure.layout.yaxis as Record<string, unknown>).range, [0, 131]);
    });

    it("prefixes the hover of a stacked line to each of its unified points", () => {
        const graph = lines_graph();
        graph.configuration.stacking = "StackValues";
        (graph.data.lines[1] as LineData).hover = "Bar";
        const trace = graph_to_figure(graph).figure.data[1];
        assert.deepEqual(trace?.x, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 90, 100]);
        assert.deepEqual(trace_hover_texts(graph, 1), new Array(12).fill("Bar"));
    });

    it("fills the label of a point with the color of the line's markers, or else of the line", () => {
        const graph = lines_graph();
        (graph.data.lines[0] as LineData).hover = "Foo";
        (graph.data.lines[1] as LineData).hover = "Bar";
        (graph.data.lines[1] as LineData).color = "green";
        (graph.data.lines[1] as LineData).points_color = "orange";
        // The color of the label of the first point of each line.
        const labels_colors = (): (string | null | undefined)[] => {
            const hover_per_trace = new Map<number, TraceHover>();
            graph_to_labeled_figure(graph, {}, null, hover_per_trace);
            return [hover_per_trace.get(0)?.(0).color, hover_per_trace.get(1)?.(0).color];
        };
        assert.deepEqual(labels_colors(), ["#1f77b4", "green"]);
        graph.configuration.show_points = true;
        assert.deepEqual(labels_colors(), ["#1f77b4", "orange"]);
    });

    it("steps the stacked lines above a line which repeats an X", () => {
        const graph = lines_graph();
        graph.configuration.stacking = "StackValues";
        const line = graph.data.lines[1] as LineData;
        line.x.vector = [0, 50, 50, 90];
        line.y.vector = [50, 25, 0, 0];
        const figure = graph_to_figure(graph).figure;
        assert_close(
            figure.data.map((trace) => trace.x as number[]),
            [
                [0, 10, 20, 30, 40, 50, 50, 60, 70, 80, 90, 100],
                [0, 10, 20, 30, 40, 50, 50, 60, 70, 80, 90, 90, 100],
            ],
        );
        assert_close(
            figure.data.map((trace) => trace.y as number[]),
            [
                [0, 1, 4, 9, 16, 25, 25, 36, 49, 64, 81, 100],
                [50, 45, 40, 35, 30, 25, 0, 0, 0, 0, 0, 0, 0],
            ],
        );
        assert.deepEqual((figure.layout.yaxis as Record<string, unknown>).range, [0, 100]);
    });

    it("draws a line whose X decreases unless it is stacked", () => {
        const graph = lines_graph();
        const line = graph.data.lines[1] as LineData;
        line.x.vector = [90, 0];
        assert.deepEqual(graph_to_figure(graph).figure.data[1]?.x, [90, 0]);
        graph.configuration.stacking = "StackValues";
        assert_rejected(
            graph,
            "graph.data.lines[1].x.vector[1]",
            "too low graph.data.lines[1].x.vector[1]: 0.0\n" +
                "is not at least graph.data.lines[1].x.vector[0]: 90.0\n" +
                "when using graph.configuration.stacking: StackValues",
        );
    });
});

describe("unify_lines_points", () => {
    it("interpolates each line at the Xs of the others", () => {
        const [xs, ys, stacked_range] = unify_lines_points(
            [
                [0, 1, 2],
                [0.25, 0.5, 1.5, 2.5],
            ],
            [
                [-0.2, 1.2, 1.8],
                [0.1, 1, 0.5, 2],
            ],
        );
        assert.deepEqual(xs, [
            [0, 0.25, 0.5, 1, 1.5, 2, 2, 2.5],
            [0, 0.25, 0.25, 0.5, 1, 1.5, 2, 2.5],
        ]);
        assert_close(ys, [
            [-0.2, 0.15, 0.5, 1.2, 1.5, 1.8, 0, 0],
            [0, 0, 0.1, 1, 0.75, 0.5, 1.25, 2],
        ]);
        assert_close([[stacked_range.minimum, stacked_range.maximum]], [[-0.2, 3.05]]);
    });

    it("steps a line down to 0 after its last point", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1, 2],
                    [0, 1],
                ],
                [
                    [1, 1, 1],
                    [2, 2],
                ],
            ),
            [
                [
                    [0, 1, 2],
                    [0, 1, 1, 2],
                ],
                [
                    [1, 1, 1],
                    [2, 2, 0, 0],
                ],
                { minimum: 0, maximum: 3 },
            ],
        );
    });

    it("steps a line up from 0 at its first point", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1, 2],
                    [1, 2],
                ],
                [
                    [1, 1, 1],
                    [2, 2],
                ],
            ),
            [
                [
                    [0, 1, 2],
                    [0, 1, 1, 2],
                ],
                [
                    [1, 1, 1],
                    [0, 0, 2, 2],
                ],
                { minimum: 0, maximum: 3 },
            ],
        );
    });

    it("steps a line both up from 0 and down to 0", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1, 2, 3],
                    [1, 2],
                ],
                [
                    [-1, -1, -1, -1],
                    [2, 2],
                ],
            ),
            [
                [
                    [0, 1, 2, 3],
                    [0, 1, 1, 2, 2, 3],
                ],
                [
                    [-1, -1, -1, -1],
                    [0, 0, 2, 2, 0, 0],
                ],
                { minimum: -1, maximum: 1 },
            ],
        );
    });

    it("steps the lines above a step in the lower line", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1, 1, 2],
                    [0, 2],
                ],
                [
                    [1, 1, 3, 3],
                    [1, 1],
                ],
            ),
            [
                [
                    [0, 1, 1, 2],
                    [0, 1, 1, 2],
                ],
                [
                    [1, 1, 3, 3],
                    [1, 1, 1, 1],
                ],
                { minimum: 0, maximum: 4 },
            ],
        );
    });

    it("keeps the lines below a step in an upper line", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 2],
                    [0, 1, 1, 2],
                ],
                [
                    [1, 1],
                    [1, 1, 3, 3],
                ],
            ),
            [
                [
                    [0, 1, 1, 2],
                    [0, 1, 1, 2],
                ],
                [
                    [1, 1, 1, 1],
                    [1, 1, 3, 3],
                ],
                { minimum: 0, maximum: 4 },
            ],
        );
    });

    it("steps 2 lines at the same X", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1, 1, 2],
                    [0, 1, 1, 1, 2],
                ],
                [
                    [1, 1, 2, 2],
                    [1, 1, 2, 3, 3],
                ],
            ),
            [
                [
                    [0, 1, 1, 1, 2],
                    [0, 1, 1, 1, 2],
                ],
                [
                    [1, 1, 2, 2, 2],
                    [1, 1, 2, 3, 3],
                ],
                { minimum: 0, maximum: 5 },
            ],
        );
    });

    it("keeps the last value of a line at a step at its last X", () => {
        assert.deepEqual(
            unify_lines_points(
                [
                    [0, 1],
                    [0, 1, 1],
                ],
                [
                    [1, 2],
                    [1, 2, 3],
                ],
            ),
            [
                [
                    [0, 1, 1],
                    [0, 1, 1],
                ],
                [
                    [1, 2, 2],
                    [1, 2, 3],
                ],
                { minimum: 0, maximum: 5 },
            ],
        );
    });
});

// The bounds (minimum and maximum) of the scale of an axis.
type ScaleBounds = readonly [number | null, number | null];

// The bounds of the scale of a free axis.
const FREE_BOUNDS: ScaleBounds = [null, null];

// A plot area which is twice as wide as it is high, and one which is twice as high as it is wide.
const WIDE_PLOT: Size = { width: 400, height: 200 };
const TALL_PLOT: Size = { width: 200, height: 400 };

// The (scaled) ranges [0, 100] of both axes.
const SQUARE_RANGES: readonly [Range, Range] = [
    { minimum: 0, maximum: 100 },
    { minimum: 0, maximum: 100 },
];

// The ranges which the axes of the valid points graph show with the same scale, in a plot area of a size, for (scaled)
// ranges of the axes, whose scales have the `x_bounds` and the `y_bounds`.
function same_scale_ranges(
    plot_size: Size,
    x_bounds: ScaleBounds,
    y_bounds: ScaleBounds,
    ranges: readonly [Range, Range] = SQUARE_RANGES,
): readonly [Range, Range] {
    const configuration = points_graph().configuration;
    [configuration.x_axis.scale.minimum, configuration.x_axis.scale.maximum] = x_bounds;
    [configuration.y_axis.scale.minimum, configuration.y_axis.scale.maximum] = y_bounds;
    return same_scale_shown_ranges(configuration, ranges[0], ranges[1], plot_size);
}

describe("same_scale_shown_ranges", () => {
    it("grows a free axis around its middle", () => {
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, FREE_BOUNDS, FREE_BOUNDS), [
            { minimum: -50, maximum: 150 },
            { minimum: 0, maximum: 100 },
        ]);
        assert.deepEqual(same_scale_ranges(TALL_PLOT, FREE_BOUNDS, FREE_BOUNDS), [
            { minimum: 0, maximum: 100 },
            { minimum: -50, maximum: 150 },
        ]);
    });

    it("grows an axis away from its only given bound", () => {
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, [0, null], FREE_BOUNDS), [
            { minimum: 0, maximum: 200 },
            { minimum: 0, maximum: 100 },
        ]);
        assert.deepEqual(same_scale_ranges(TALL_PLOT, FREE_BOUNDS, [0, null]), [
            { minimum: 0, maximum: 100 },
            { minimum: 0, maximum: 200 },
        ]);
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, [null, 100], FREE_BOUNDS), [
            { minimum: -100, maximum: 100 },
            { minimum: 0, maximum: 100 },
        ]);
        assert.deepEqual(same_scale_ranges(TALL_PLOT, FREE_BOUNDS, [null, 100]), [
            { minimum: 0, maximum: 100 },
            { minimum: -100, maximum: 100 },
        ]);
    });

    it("grows an axis with both bounds below its minimum", () => {
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, [0, 100], [0, 100]), [
            { minimum: -100, maximum: 100 },
            { minimum: 0, maximum: 100 },
        ]);
        assert.deepEqual(same_scale_ranges(TALL_PLOT, [0, 100], [0, 100]), [
            { minimum: 0, maximum: 100 },
            { minimum: -100, maximum: 100 },
        ]);
    });

    it("grows a reversed axis as the same range in increasing order, and keeps it reversed", () => {
        const reversed_ranges: readonly [Range, Range] = [
            { minimum: 100, maximum: 0 },
            { minimum: 0, maximum: 100 },
        ];
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, FREE_BOUNDS, FREE_BOUNDS, reversed_ranges), [
            { minimum: 150, maximum: -50 },
            { minimum: 0, maximum: 100 },
        ]);
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, [0, null], FREE_BOUNDS, reversed_ranges), [
            { minimum: 200, maximum: 0 },
            { minimum: 0, maximum: 100 },
        ]);
    });

    it("keeps ranges which have the same pixels per unit", () => {
        const ranges: readonly [Range, Range] = [
            { minimum: 0, maximum: 200 },
            { minimum: 0, maximum: 100 },
        ];
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, FREE_BOUNDS, [0, 100], ranges), ranges);
    });

    it("keeps ranges if either has a zero span", () => {
        const flat_xs_ranges: readonly [Range, Range] = [
            { minimum: 5, maximum: 5 },
            { minimum: 0, maximum: 100 },
        ];
        assert.deepEqual(same_scale_ranges(WIDE_PLOT, FREE_BOUNDS, FREE_BOUNDS, flat_xs_ranges), flat_xs_ranges);
        const flat_ys_ranges: readonly [Range, Range] = [
            { minimum: 0, maximum: 100 },
            { minimum: 5, maximum: 5 },
        ];
        assert.deepEqual(same_scale_ranges(TALL_PLOT, FREE_BOUNDS, FREE_BOUNDS, flat_ys_ranges), flat_ys_ranges);
    });
});

describe("points colored by density", () => {
    // The valid points graph, with a log Y axis, and a mask which hides the points at the indices divisible by 4.
    function masked_log_graph(): PointsGraph {
        const graph = points_graph();
        graph.configuration.y_axis.scale.log_base = "Log10Base";
        graph.configuration.y_axis.scale.log_regularization = 1;
        graph.data.points.entities.mask = Array.from({ length: 11 }, (_value, index) => index % 4 !== 0);
        return graph;
    }

    it("colors the points as by the densities of the drawn positions of the shown ones", () => {
        const density_graph = masked_log_graph();
        density_graph.configuration.points.colors.by_density = true;
        density_graph.configuration.points.colors.legend.show = true;

        const shown_points = [1, 2, 3, 5, 6, 7, 9, 10];
        const shown_densities = points_density(
            shown_points.map((point) => point * 10),
            shown_points.map((point) => Math.log10(point ** 2 + 1)),
        );
        assert.equal(Math.max(...shown_densities), 1);
        const densities: number[] = Array.from({ length: 11 }, () => 1);
        shown_points.forEach((point, index) => {
            densities[point] = shown_densities[index] as number;
        });
        const data_graph = masked_log_graph();
        data_graph.data.points.colors.vector = densities;
        data_graph.configuration.points.colors.legend.show = true;

        assert.deepEqual(
            without_revisions(graph_to_figure(density_graph).figure),
            without_revisions(graph_to_figure(data_graph).figure),
        );
    });

    it("colors all the points by density without a mask", () => {
        const density_graph = points_graph();
        density_graph.configuration.points.colors.by_density = true;
        const data_graph = points_graph();
        const points = Array.from({ length: 11 }, (_value, index) => index);
        data_graph.data.points.colors.vector = Array.from(
            points_density(
                points.map((point) => point * 10),
                points.map((point) => point ** 2),
            ),
        );
        assert.deepEqual(
            without_revisions(graph_to_figure(density_graph).figure),
            without_revisions(graph_to_figure(data_graph).figure),
        );
    });

    it("requires no colors data", () => {
        assert_invalid(
            (graph) => {
                graph.configuration.points.colors.by_density = true;
                graph.data.points.colors.vector = Array.from({ length: 11 }, (_value, index) => index);
            },
            "graph.data.points.colors.vector",
            "can't specify graph.data.points.colors.vector\nfor graph.configuration.points.colors.by_density",
        );
    });

    it("colors only the points by density", () => {
        assert_invalid(
            (graph) => {
                graph.configuration.borders.colors.by_density = true;
            },
            "graph.configuration.borders.colors.by_density",
            "can't specify graph.configuration.borders.colors.by_density",
        );
    });
});

// Check that numbers are within a relative 1e-6 of the expected ones.
function assert_close(actual: readonly (readonly number[])[], expected: readonly (readonly number[])[]): void {
    assert.equal(first_difference(actual, expected), null);
}
