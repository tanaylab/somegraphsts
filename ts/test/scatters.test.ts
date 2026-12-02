import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SOME_GRAPHS_LABELS_KEY } from "../src/render/common.ts";
import { label_direction_angle, label_turn_cost, place_point_labels } from "../src/render/label_placement.ts";
import { graph_to_figure, unify_lines_points, validate_graph } from "../src/render/scatters.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    Box,
    CategoricalPalette,
    ContinuousPalette,
    Edge,
    type LabelDirection,
    type LineData,
    LineGraph,
    LinesGraph,
    NumberFormat,
    Point,
    PointsGraph,
    VectorHoverTexts,
    VectorHoverValues,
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

// The kinds of scatter graphs which are drawn: the prefix of the names of their fixtures, their class, and how many
// fixtures and invalid fixtures they have.
const DRAWN_KINDS = [
    { kind: "points", graph_class: PointsGraph, n_fixtures: 129, n_invalid_fixtures: 30 },
    { kind: "line", graph_class: LineGraph, n_fixtures: 16, n_invalid_fixtures: 8 },
    { kind: "lines", graph_class: LinesGraph, n_fixtures: 24, n_invalid_fixtures: 10 },
] as const;

// The fixtures which SomeGraphs.jl rejects when it draws them, after they are validated.
const DRAWING_FIXTURES: Readonly<Record<string, string>> = {
    "points.position.value.~range":
        "The position of an axis' line is checked when it is drawn, against the range of the other axis.",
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
    return graph_to_figure(graph).layout;
}

describe("graph_to_figure of a points graph", () => {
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
            font: { size: 17 },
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
        // The bottom margin holds half of the bottom marker, and half of the lowest tick label of the Y axis.
        assert.equal((layout.margin as Record<string, unknown>).b, 10 + 7);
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
            keys: ["c", "a", "b"],
            colors: ["red", "green", "blue"],
        });
        assert.deepEqual(
            graph_to_figure(graph).data.map((trace) => trace.name),
            ["a", "b"],
        );
        // The mean position of "a" is 7, of "b" is 31 / 6, and "c" has no points.
        graph.data.points.entities.order = Array.from({ length: 11 }, (_value, index) => 10 - index);
        assert.deepEqual(
            graph_to_figure(graph).data.map((trace) => trace.name),
            ["b", "a"],
        );
    });

    it("shows numeric hover values", () => {
        const graph = points_graph();
        graph.data.points.entities.hover_lines = [
            new VectorHoverValues({ values: graph.data.y.vector as Float32Array, title: "Y" }),
        ];
        assert.deepEqual(graph_to_figure(graph).data[0]?.text, [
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

    it("draws nothing of borders or edges which are all hidden, whether their scales include hidden ones", () => {
        const plain_figure = graph_to_figure(points_graph());
        for (const is_hidden_included of [true, false]) {
            const borders_graph = points_graph();
            borders_graph.data.borders.colors.vector = borders_graph.data.x.vector;
            borders_graph.data.borders.sizes.vector = borders_graph.data.x.vector;
            borders_graph.data.borders.mask = Array.from({ length: 11 }, () => false);
            borders_graph.configuration.borders.colors.legend.show = true;
            borders_graph.configuration.borders.sizes.legend.show = true;
            borders_graph.configuration.borders.colors.scale.include_hidden = is_hidden_included;
            borders_graph.configuration.borders.sizes.scale.include_hidden = is_hidden_included;
            assert.deepEqual(graph_to_figure(borders_graph), plain_figure, `borders ${String(is_hidden_included)}`);

            const edges_graph = points_graph();
            edges_graph.data.edges.points = [new Edge({ source: 0, target: 1 }), new Edge({ source: 1, target: 2 })];
            edges_graph.data.edges.colors.vector = ["a", "b"];
            edges_graph.data.edges.sizes.vector = [1, 2];
            edges_graph.data.edges.entities.mask = [false, false];
            edges_graph.configuration.edges.colors.palette = new CategoricalPalette({
                keys: ["a", "b"],
                colors: ["red", "blue"],
            });
            edges_graph.configuration.edges.colors.legend.show = true;
            edges_graph.configuration.edges.sizes.legend.show = true;
            edges_graph.configuration.edges.colors.scale.include_hidden = is_hidden_included;
            edges_graph.configuration.edges.sizes.scale.include_hidden = is_hidden_included;
            assert.deepEqual(graph_to_figure(edges_graph), plain_figure, `edges ${String(is_hidden_included)}`);
        }
    });

    it("draws no diagonal band which misses the plot", () => {
        const layout = changed_layout((graph) => {
            graph.configuration.diagonal_bands.middle.offset = 1e9;
            graph.configuration.diagonal_bands.low.offset = -1e9;
        });
        assert.equal(layout.shapes, undefined);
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

    // The page's script places the labels again from the layout's `meta`, for the plot area as Plotly draws it. At the
    // size the layout was built for, it gives the same offsets. At another size, it moves the labels.
    it("records what places the labels again", () => {
        const graph = wire_case_value(read_graph_input("points.labels"));
        assert.ok(graph instanceof PointsGraph);
        (graph.data.points.label_directions as (LabelDirection | null)[])[4] = "AnyDirection";
        const layout = graph_to_figure(graph).layout;
        const meta = (layout.meta as Record<string, unknown>)[SOME_GRAPHS_LABELS_KEY] as Record<string, unknown>;
        const directions = meta.direction_per_label as LabelDirection[];
        assert.deepEqual(directions, [
            "AwayFromRisingDiagonalDirection",
            "AwayFromRisingDiagonalDirection",
            "AnyDirection",
            "DownRightDirection",
            "AwayFromRisingDiagonalDirection",
        ]);
        assert.equal(meta.has_line, true);

        const margin = layout.margin as Record<string, number>;
        const plot_width = (layout.width as number) - (margin.l as number) - (margin.r as number);
        const plot_height = (layout.height as number) - (margin.t as number) - (margin.b as number);
        const [x_minimum, x_maximum] = (layout.xaxis as Record<string, unknown>).range as [number, number];
        const [y_minimum, y_maximum] = (layout.yaxis as Record<string, unknown>).range as [number, number];
        const placed = (width: number): readonly [number[], number[]] => {
            const x_pixel = (x: number): number => ((x - x_minimum) / (x_maximum - x_minimum)) * width;
            const y_pixel = (y: number): number => ((y_maximum - y) / (y_maximum - y_minimum)) * plot_height;
            const x_per_label = (meta.x_per_label as number[]).map(x_pixel);
            const y_per_label = (meta.y_per_label as number[]).map(y_pixel);
            return place_point_labels({
                x_per_label,
                y_per_label,
                angle_per_label: directions.map((direction, index) =>
                    label_direction_angle(direction, {
                        point_x: x_per_label[index] as number,
                        point_y: y_per_label[index] as number,
                        plot_width: width,
                        plot_height,
                    }),
                ),
                turn_cost_per_label: directions.map(label_turn_cost),
                width_per_label: meta.width_per_label as number[],
                height_per_label: meta.height_per_label as number[],
                standoff_per_label: meta.standoff_per_label as number[],
                x_per_marker: (meta.x_per_marker as number[]).map(x_pixel),
                y_per_marker: (meta.y_per_marker as number[]).map(y_pixel),
                radius_per_marker: meta.radius_per_marker as number[],
                plot_width: width,
                plot_height,
            });
        };

        const annotations = (layout.annotations as Record<string, unknown>[]).slice(meta.first_annotation as number);
        const offsets = [
            annotations.map((annotation) => annotation.ax),
            annotations.map((annotation) => annotation.ay),
        ];
        assert.deepEqual(placed(plot_width), offsets);
        assert.notDeepEqual(placed(2 * plot_width), offsets);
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
    const solid_figure = graph_to_figure(graph);
    graph.configuration.line.style = null;
    const solid_traces = solid_figure.data.slice(0, -1);
    const solid_line_trace = solid_figure.data[solid_traces.length];
    assert.deepEqual(graph_to_figure(graph), {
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
        assert.deepEqual(graph_to_figure(graph).data[0]?.line, { dash: "dash" });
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
        const annotations = graph_to_figure(graph).layout.annotations as Record<string, unknown>[];
        const titles = annotations.map((annotation) => [annotation.name, annotation.text]);
        assert.deepEqual(titles, [
            ["xaxis title", "X"],
            ["yaxis title", "Y"],
        ]);
    });

    it("prefixes the hover of a stacked line to each of its unified points", () => {
        const graph = lines_graph();
        graph.configuration.stacking = "StackValues";
        (graph.data.lines[1] as LineData).hover = "Bar";
        const trace = graph_to_figure(graph).data[1];
        assert.deepEqual(trace?.x, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 90, 100]);
        assert.deepEqual(trace.text, new Array(12).fill("Bar"));
    });

    it("steps the stacked lines above a line which repeats an X", () => {
        const graph = lines_graph();
        graph.configuration.stacking = "StackValues";
        const line = graph.data.lines[1] as LineData;
        line.x.vector = [0, 50, 50, 90];
        line.y.vector = [50, 25, 0, 0];
        const figure = graph_to_figure(graph);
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
        assert.deepEqual(graph_to_figure(graph).data[1]?.x, [90, 0]);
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

// Check that numbers are within a relative 1e-6 of the expected ones.
function assert_close(actual: readonly (readonly number[])[], expected: readonly (readonly number[])[]): void {
    assert.equal(first_difference(actual, expected), null);
}

describe("the graphs which aren't drawn", () => {
    it("are anything but a scatter graph", () => {
        const not_a_graph = {} as unknown as PointsGraph;
        assert.throws(() => graph_to_figure(not_a_graph), new Error("not a PointsGraph, LineGraph or LinesGraph"));
        assert.throws(() => {
            validate_graph(not_a_graph);
        }, new Error("not a PointsGraph, LineGraph or LinesGraph"));
    });
});
