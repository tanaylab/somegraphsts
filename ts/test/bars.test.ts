import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyFigure, PlotlyObject, PointHover, TraceHover } from "../src/render/common.ts";
import { graph_to_figure, graph_to_labeled_figure, validate_graph } from "../src/render/graphs.ts";
import { EMPTY_CATEGORY_COLOR } from "../src/schema/constants.ts";
import {
    AnnotationData,
    AutomaticColors,
    BarsGraph,
    CategoricalPalette,
    NumberFormat,
    SeriesBarsGraph,
    type SeriesData,
    VectorHoverTexts,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { without_revisions } from "./figure_comparison.ts";

// A valid bars graph: 4 bars, from -1 to 2.
function bars_graph(): BarsGraph {
    return new BarsGraph({ data: { values: { vector: new Float64Array([-1, 0, 1, 2]) } } });
}

// Check that changing a valid bars graph makes it invalid, with an error at a path, of a message.
function assert_invalid(change: (graph: BarsGraph) => void, path: string, message: string): void {
    const graph = bars_graph();
    change(graph);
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

// Check that changing a valid bars graph leaves it valid.
function assert_valid(change: (graph: BarsGraph) => void): void {
    const graph = bars_graph();
    change(graph);
    validate_graph(graph);
}

// An annotation of the 4 bars, of some values, with a title (if any).
function annotation(values: number[] | string[], title: string | null = null): AnnotationData {
    return new AnnotationData({ values: { vector: values, title } });
}

describe("validate_graph of a bars graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(bars_graph());
    });

    describe("of the data", () => {
        it("requires numeric finite values", () => {
            assert_invalid(
                (graph) => {
                    graph.data.values.vector = null;
                },
                "graph.data.values.vector",
                "must specify graph.data.values.vector",
            );
            assert_invalid(
                (graph) => {
                    graph.data.values.vector = ["a", "b", "c", "d"];
                },
                "graph.data.values.vector",
                "non-numeric graph.data.values.vector",
            );
            assert_invalid(
                (graph) => {
                    graph.data.values.vector = new Float32Array([0, NaN, 2, 3]);
                },
                "graph.data.values.vector[1]",
                "non-finite graph.data.values.vector[1]: NaN",
            );
        });

        it("requires some bars", () => {
            assert_invalid(
                (graph) => {
                    graph.data.values.vector = new Float32Array();
                },
                "graph.data.values.vector",
                "empty vector graph.data.values.vector",
            );
        });

        it("requires an entry per bar", () => {
            for (const [change, path, length] of [
                [
                    (graph: BarsGraph) => {
                        graph.data.bars.names = ["Foo", "Bar"];
                    },
                    "graph.data.bars.names",
                    2,
                ],
                [
                    (graph: BarsGraph) => {
                        graph.data.bars.hover_lines = [new VectorHoverTexts({ texts: ["a"] })];
                    },
                    "graph.data.bars.hover_lines[0]",
                    1,
                ],
                [
                    (graph: BarsGraph) => {
                        graph.data.bars.mask = [true];
                    },
                    "graph.data.bars.mask",
                    1,
                ],
                [
                    (graph: BarsGraph) => {
                        graph.data.bars.order = [0, 1, 2];
                    },
                    "graph.data.bars.order",
                    3,
                ],
                [
                    (graph: BarsGraph) => {
                        graph.data.colors.vector = [1, 2];
                    },
                    "graph.data.colors.vector",
                    2,
                ],
                [
                    (graph: BarsGraph) => {
                        graph.data.annotations = [annotation([1, 2, 3])];
                    },
                    "graph.data.annotations[0].values.vector",
                    3,
                ],
            ] as const) {
                assert_invalid(
                    change,
                    path,
                    `invalid length of ${path}: ${String(length)}\n` +
                        "is different from length of graph.data.values.vector: 4",
                );
            }
        });

        it("requires some shown bars", () => {
            assert_invalid(
                (graph) => {
                    graph.data.bars.mask = [false, false, false, false];
                },
                "graph.data.bars.mask",
                "all entries hidden by graph.data.bars.mask",
            );
        });

        it("requires hover formats of numbers", () => {
            assert_invalid(
                (graph) => {
                    graph.data.bars.hover_lines = [
                        new VectorHoverValues({ values: ["a", "b", "c", "d"], hover_format: new NumberFormat() }),
                    ];
                },
                "graph.data.bars.hover_lines[0].hover_format",
                "can't specify graph.data.bars.hover_lines[0].hover_format\n" +
                    "for the strings in graph.data.bars.hover_lines[0].values",
            );
        });

        it("requires finite colors", () => {
            assert_invalid(
                (graph) => {
                    graph.data.colors.vector = new Float32Array([0, 1, Infinity, 3]);
                },
                "graph.data.colors.vector[2]",
                "non-finite graph.data.colors.vector[2]: Inf",
            );
        });

        it("requires finite value bands", () => {
            assert_invalid(
                (graph) => {
                    graph.data.value_bands.middle_offset = NaN;
                },
                "graph.data.value_bands.middle_offset",
                "non-finite graph.data.value_bands.middle_offset: NaN",
            );
        });

        it("requires annotations of finite values", () => {
            assert_valid((graph) => {
                graph.data.annotations = [annotation([1, 2, 3, 4]), annotation(["red", "green", "blue", "red"])];
                graph.data.annotations_order = [1, 0];
            });
            assert_invalid(
                (graph) => {
                    graph.data.annotations = [annotation([1, 2, NaN, 4])];
                },
                "graph.data.annotations[0].values.vector[2]",
                "non-finite graph.data.annotations[0].values.vector[2]: NaN",
            );
            assert_invalid(
                (graph) => {
                    graph.data.annotations = [new AnnotationData()];
                },
                "graph.data.annotations[0].values.vector",
                "must specify graph.data.annotations[0].values.vector",
            );
        });

        it("requires the strings of an annotation without a palette to be colors", () => {
            assert_valid((graph) => {
                const yes_no = annotation(["yes", "no", "no", "yes"]);
                yes_no.colors.palette = new CategoricalPalette({
                    categories: ["yes", "no"],
                    colors: ["black", "white"],
                });
                graph.data.annotations = [yes_no];
            });
            assert_invalid(
                (graph) => {
                    graph.data.annotations = [annotation(["red", "Oobleck", "blue", "red"])];
                },
                "graph.data.annotations[0].values.vector[1]",
                "invalid graph.data.annotations[0].values.vector[1]: Oobleck",
            );
        });

        it("requires annotations of colors which aren't fixed", () => {
            assert_invalid(
                (graph) => {
                    const fixed = annotation([1, 2, 3, 4]);
                    fixed.colors.fixed = "red";
                    graph.data.annotations = [fixed];
                },
                "graph.data.annotations[0].colors.fixed",
                "can't specify graph.data.annotations[0].colors.fixed",
            );
        });

        it("requires an entry per annotation in their order", () => {
            assert_invalid(
                (graph) => {
                    graph.data.annotations = [annotation([1, 2, 3, 4])];
                    graph.data.annotations_order = [0, 1];
                },
                "graph.data.annotations_order",
                "invalid length of graph.data.annotations_order: 2\n" +
                    "is different from length of graph.data.annotations: 1",
            );
        });
    });

    describe("of the configuration", () => {
        it("requires a non-negative gap between the bars", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.bars.gap = -1;
                },
                "graph.configuration.bars.gap",
                "too low graph.configuration.bars.gap: -1\nis not at least: 0",
            );
        });

        it("requires positive annotations with non-negative gaps", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.annotations.size = 0;
                },
                "graph.configuration.annotations.size",
                "too low graph.configuration.annotations.size: 0\nis not above: 0",
            );
            assert_invalid(
                (graph) => {
                    graph.configuration.annotations.gap = -1;
                },
                "graph.configuration.annotations.gap",
                "too low graph.configuration.annotations.gap: -1\nis not at least: 0",
            );
        });

        it("requires a positive size of the font of the annotations' titles", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.annotations_font.size = 0;
                },
                "graph.configuration.annotations_font.size",
                "too low graph.configuration.annotations_font.size: 0\nis not above: 0",
            );
        });

        it("requires a bar axis of names", () => {
            assert_valid((graph) => {
                graph.configuration.bar_axis.title = "Bars";
                graph.configuration.bar_axis.ticks_angle = 45;
                graph.configuration.bar_axis.position = "MinimumPosition";
            });
            const changes: [string, (graph: BarsGraph) => void][] = [
                [
                    "scale.percent",
                    (graph) => {
                        graph.configuration.bar_axis.scale.percent = true;
                    },
                ],
                [
                    "show_grid",
                    (graph) => {
                        graph.configuration.bar_axis.show_grid = false;
                    },
                ],
                [
                    "grid_color",
                    (graph) => {
                        graph.configuration.bar_axis.grid_color = "red";
                    },
                ],
            ];
            for (const [field, change] of changes) {
                const field_location = `graph.configuration.bar_axis.${field}`;
                assert_invalid(
                    change,
                    field_location,
                    `no effect for specified ${field_location}\nfor the names of the bars`,
                );
            }
            assert_invalid(
                (graph) => {
                    graph.configuration.bar_axis.position = "ValuePosition";
                    graph.configuration.bar_axis.position_value = 1;
                },
                "graph.configuration.bar_axis.position",
                "unsupported graph.configuration.bar_axis.position: ValuePosition",
            );
        });

        it("requires a value axis which isn't positioned", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.value_axis.position = "MinimumPosition";
                },
                "graph.configuration.value_axis.position",
                "no effect for specified graph.configuration.value_axis.position\nfor an axis which isn't positioned",
            );
        });

        it("requires a finite value axis", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.value_axis.scale.minimum = -Infinity;
                },
                "graph.configuration.value_axis.scale.minimum",
                "non-finite graph.configuration.value_axis.scale.minimum: -Inf",
            );
        });

        it("requires no legend of categorical colors", () => {
            assert_valid((graph) => {
                graph.configuration.colors.legend.show = true;
                graph.data.colors.vector = new Float32Array([1, 2, 3, 4]);
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.colors.legend.show = true;
                    graph.configuration.colors.palette = new CategoricalPalette({
                        categories: ["Foo"],
                        colors: ["red"],
                    });
                    graph.data.colors.vector = ["Foo", "Foo", "Foo", "Foo"];
                },
                "graph.configuration.colors.legend.show",
                "can't specify graph.configuration.colors.legend.show\n" +
                    "for a categorical graph.configuration.colors.palette",
            );
        });

        it("requires the values to have a log along a log scale value axis", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.value_axis.scale.log_base = "Log10Base";
                },
                "graph.data.values.vector[0]",
                "too low (graph.data.values.vector[0] + graph.configuration.value_axis.scale.log_regularization): " +
                    "-1.0\nis not above: 0",
            );
        });

        it("requires colors data for a fixed color only if there is none", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.colors.fixed = "red";
                    graph.data.colors.vector = ["red", "red", "red", "red"];
                },
                "graph.data.colors.vector",
                "can't specify graph.data.colors.vector\nfor graph.configuration.colors.fixed: red",
            );
        });
    });
});

// A valid series bars graph: 2 series (A and B) of 4 bars each.
function series_bars_graph(): SeriesBarsGraph {
    return new SeriesBarsGraph({
        data: {
            series: [
                { name: "A", values: { vector: new Float64Array([1, 2, 3, 4]) } },
                { name: "B", values: { vector: new Float64Array([3, 2, 1, 0]) } },
            ],
        },
    });
}

// Check that changing a valid series bars graph makes it invalid, with an error at a path, of a message.
function assert_series_invalid(change: (graph: SeriesBarsGraph) => void, path: string, message: string): void {
    const graph = series_bars_graph();
    change(graph);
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

describe("validate_graph of a series bars graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(series_bars_graph());
    });

    it("requires some series", () => {
        assert_series_invalid(
            (graph) => {
                graph.data.series = [];
            },
            "graph.data.series",
            "empty vector graph.data.series",
        );
    });

    it("requires some bars in each series", () => {
        assert_series_invalid(
            (graph) => {
                (graph.data.series[1] as SeriesData).values.vector = new Float64Array();
            },
            "graph.data.series[1].values.vector",
            "empty vector graph.data.series[1].values.vector",
        );
    });

    it("requires a name per bar of a series", () => {
        assert_series_invalid(
            (graph) => {
                (graph.data.series[1] as SeriesData).bars.names = ["a", "b"];
            },
            "graph.data.series[1].bars.names",
            "invalid length of graph.data.series[1].bars.names: 2\n" +
                "is different from length of graph.data.series[1].values.vector: 4",
        );
    });

    it("requires hover formats of numbers", () => {
        const strings_line = () =>
            new VectorHoverValues({ values: ["a", "b", "c", "d"], hover_format: new NumberFormat() });
        assert_series_invalid(
            (graph) => {
                graph.data.bars.hover_lines = [strings_line()];
            },
            "graph.data.bars.hover_lines[0].hover_format",
            "can't specify graph.data.bars.hover_lines[0].hover_format\n" +
                "for the strings in graph.data.bars.hover_lines[0].values",
        );
        assert_series_invalid(
            (graph) => {
                (graph.data.series[0] as SeriesData).bars.hover_lines = [strings_line()];
            },
            "graph.data.series[0].bars.hover_lines[0].hover_format",
            "can't specify graph.data.series[0].bars.hover_lines[0].hover_format\n" +
                "for the strings in graph.data.series[0].bars.hover_lines[0].values",
        );
    });

    it("accepts negative stacked values in the lowest series", () => {
        const graph = series_bars_graph();
        graph.configuration.stacking = "StackValues";
        (graph.data.series[0] as SeriesData).values.vector = new Float64Array([1, -2, 3, 4]);
        validate_graph(graph);
        graph.data.order = new Int32Array([1, 0]);
        (graph.data.series[0] as SeriesData).values.vector = new Float64Array([1, 2, 3, 4]);
        (graph.data.series[1] as SeriesData).values.vector = new Float64Array([3, -2, 1, 0]);
        validate_graph(graph);
        graph.data.order = null;
        (graph.data.series[0] as SeriesData).is_shown = false;
        validate_graph(graph);
    });

    it("requires non-negative stacked values above the lowest series", () => {
        assert_series_invalid(
            (graph) => {
                graph.configuration.stacking = "StackValues";
                (graph.data.series[1] as SeriesData).values.vector = new Float64Array([3, 2, -3, 0]);
            },
            "graph.data.series[1].values.vector[2]",
            stacked_too_low_message("graph.data.series[1].values.vector[2]", "-3.0"),
        );
        assert_series_invalid(
            (graph) => {
                graph.configuration.stacking = "StackValues";
                graph.data.order = new Int32Array([1, 0]);
                (graph.data.series[0] as SeriesData).values.vector = new Float32Array([1, -2.5, 3, 4]);
            },
            "graph.data.series[0].values.vector[1]",
            stacked_too_low_message("graph.data.series[0].values.vector[1]", "-2.5"),
        );
    });

    it("requires non-negative stacked values above the lowest series in hidden bars and series", () => {
        assert_series_invalid(
            (graph) => {
                graph.configuration.stacking = "StackValues";
                graph.data.bars.mask = [true, true, false, true];
                (graph.data.series[1] as SeriesData).values.vector = new Float64Array([3, 2, -3, 0]);
            },
            "graph.data.series[1].values.vector[2]",
            stacked_too_low_message("graph.data.series[1].values.vector[2]", "-3.0"),
        );
        assert_series_invalid(
            (graph) => {
                graph.configuration.stacking = "StackValues";
                (graph.data.series[1] as SeriesData).is_shown = false;
                (graph.data.series[1] as SeriesData).values.vector = new Float64Array([3, 2, -3, 0]);
            },
            "graph.data.series[1].values.vector[2]",
            stacked_too_low_message("graph.data.series[1].values.vector[2]", "-3.0"),
        );
    });

    it("requires non-negative stacked values above the lowest series of each side of a mirrored graph", () => {
        validate_graph(
            mirrored_stack_graph([
                [-1, 1],
                [-2, 2],
                [1, 1],
                [2, 2],
            ]),
        );
        assert.throws(
            () => {
                validate_graph(
                    mirrored_stack_graph([
                        [-1, 1],
                        [-2, 2],
                        [1, 1],
                        [2, -2],
                    ]),
                );
            },
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, "graph.data.series[3].values.vector[1]");
                assert.equal(error.message, stacked_too_low_message("graph.data.series[3].values.vector[1]", "-2.0"));
                return true;
            },
        );
    });
});

// The message of a negative value (of a path and a text) of a stacked series above the lowest one of its value axis.
function stacked_too_low_message(path: string, value_text: string): string {
    return (
        `too low ${path}: ${value_text}\n` +
        "is not at least: 0\n" +
        "when using graph.configuration.stacking: StackValues"
    );
}

// A series bars graph which stacks the values of series, in an order (if any).
function stack_graph(vectors: readonly number[][], order: readonly number[] | null = null): SeriesBarsGraph {
    return new SeriesBarsGraph({
        data: {
            series: vectors.map((vector) => ({ values: { vector: new Float64Array(vector) } })),
            order: order === null ? null : new Int32Array(order),
        },
        configuration: { stacking: "StackValues" },
    });
}

// A mirrored series bars graph which stacks the values of series, paired in their order.
function mirrored_stack_graph(vectors: readonly number[][]): SeriesBarsGraph {
    const graph = stack_graph(vectors);
    graph.configuration.mirrored = true;
    return graph;
}

// The figure of the valid series bars graph, changed.
function changed_series_figure(change: (graph: SeriesBarsGraph) => void): PlotlyFigure {
    const graph = series_bars_graph();
    change(graph);
    return graph_to_figure(graph).figure;
}

// The range of a Plotly axis of a layout.
function axis_range(figure: PlotlyFigure, axis: string): unknown {
    return (figure.layout[axis] as Record<string, unknown>).range;
}

describe("graph_to_figure of a series bars graph", () => {
    it("joins the hovers of the series, of the shared bar and of the series' bar, in the series' color", () => {
        const graph = series_bars_graph();
        graph.data.bars.names = ["w", "x", "y", "z"];
        graph.data.bars.mask = [true, false, true, true];
        graph.data.bars.order = [3, 2, 1, 0];
        const [first_series, second_series] = graph.data.series as [SeriesData, SeriesData];
        first_series.hover = "A";
        first_series.bars.mask = [true, true, false, true];
        second_series.color = "green";
        second_series.bars.hover_lines = [new VectorHoverTexts({ texts: ["1", "2", "3", "w"] })];
        const hover_per_trace = new Map<number, TraceHover>();
        graph_to_labeled_figure(graph, {}, null, hover_per_trace);
        // The hover of each of the first `n_bars` bars of a trace.
        const hovers = (trace_index: number, n_bars: number): (PointHover | undefined)[] =>
            Array.from({ length: n_bars }, (_value, bar_index) => hover_per_trace.get(trace_index)?.(bar_index));
        assert.deepEqual(hovers(0, 2), [
            { text: "A<br>z", color: "#1f77b4" },
            { text: "A<br>w", color: "#1f77b4" },
        ]);
        assert.deepEqual(hovers(1, 3), [
            { text: "z<br>w", color: "green" },
            { text: "y<br>3", color: "green" },
            { text: "w<br>1", color: "green" },
        ]);
    });

    it("draws a mirrored stack with a hidden side", () => {
        for (const [stacking, maximum] of [
            ["StackValues", 4],
            ["StackFractions", 1],
        ] as const) {
            const figure = changed_series_figure((graph) => {
                graph.configuration.mirrored = true;
                graph.configuration.stacking = stacking;
                (graph.data.series[1] as SeriesData).is_shown = false;
            });
            assert.equal(figure.data.length, 1, stacking);
            assert.deepEqual(axis_range(figure, "yaxis"), [maximum, 0], stacking);
            assert.deepEqual(axis_range(figure, "yaxis2"), [0, maximum], stacking);
        }
    });

    it("draws the fractions of the stacks without changing the values", () => {
        const figure = changed_series_figure((graph) => {
            graph.configuration.stacking = "StackFractions";
            graph.configuration.value_axis.scale.percent = true;
            (graph.data.series[0] as SeriesData).values.vector = new Float64Array([0, 1, 2, 3]);
            (graph.data.series[1] as SeriesData).values.vector = new Float64Array([0, 3, 2, 1]);
        });
        assert.equal(figure.layout.barmode, "relative");
        assert.deepEqual(figure.data[0]?.y, [0, 25, 50, 75]);
        assert.deepEqual(figure.data[1]?.y, [0, 75, 50, 25]);
        assert.deepEqual(axis_range(figure, "yaxis"), [0, 100]);

        const graph = series_bars_graph();
        graph.configuration.stacking = "StackFractions";
        graph_to_figure(graph);
        assert.deepEqual((graph.data.series[0] as SeriesData).values.vector, new Float64Array([1, 2, 3, 4]));
        assert.deepEqual((graph.data.series[1] as SeriesData).values.vector, new Float64Array([3, 2, 1, 0]));
    });

    it("shows only the named series in the legend", () => {
        const figure = changed_series_figure((graph) => {
            (graph.data.series[1] as SeriesData).name = null;
        });
        assert.equal(figure.data[0]?.showlegend, true);
        assert.equal(figure.data[1]?.showlegend, false);
    });

    it("has a bar position per entry which a shown series shows", () => {
        const figure = changed_series_figure((graph) => {
            (graph.data.series[0] as SeriesData).bars.mask = [true, true, false, false];
            (graph.data.series[1] as SeriesData).is_shown = false;
        });
        const margin = figure.layout.margin as Record<string, number>;
        const plot_width = 700 - (margin.l as number) - (margin.r as number);
        assert.equal(figure.layout.bargap, (2 * 2) / plot_width);
    });

    it("ranges a stack of values over the running totals of its bars", () => {
        assert.deepEqual(axis_range(graph_to_figure(stack_graph([[-8], [10]])).figure, "yaxis"), [-8, 2]);
        assert.deepEqual(axis_range(graph_to_figure(stack_graph([[10], [-8]], [1, 0])).figure, "yaxis"), [-8, 2]);
        const figure = graph_to_figure(
            stack_graph([
                [-5, 2, 1],
                [1, 3, 0],
                [2, 4, 1],
            ]),
        ).figure;
        assert.equal(figure.layout.barmode, "stack");
        assert.deepEqual(figure.data[0]?.y, [-5, 2, 1]);
        assert.deepEqual(axis_range(figure, "yaxis"), [-5, 9]);
    });

    it("ranges both sides of a mirrored stack of values over the running totals of both", () => {
        const figure = graph_to_figure(
            mirrored_stack_graph([
                [-2, 1],
                [-4, 0],
                [3, 3],
                [1, 1],
            ]),
        ).figure;
        assert.deepEqual(axis_range(figure, "yaxis"), [4, -4]);
        assert.deepEqual(axis_range(figure, "yaxis2"), [-4, 4]);
    });

    it("titles the value axis of a single separate sub-graph by its series", () => {
        const figure = changed_series_figure((graph) => {
            graph.configuration.sub_graphs.separate = true;
            (graph.data.series[1] as SeriesData).is_shown = false;
        });
        const yaxis = figure.layout.yaxis as Record<string, Record<string, unknown>>;
        assert.equal(yaxis.title?.text, "A");
        assert.equal(figure.data[0]?.showlegend, false);
    });
});

// The figure of the valid bars graph, changed.
function changed_figure(change: (graph: BarsGraph) => void): PlotlyFigure {
    const graph = bars_graph();
    change(graph);
    return graph_to_figure(graph).figure;
}

describe("graph_to_figure of a bars graph", () => {
    it("shows the zero of the values for a bar axis at its zero position, unless the range is explicit", () => {
        const positive = (graph: BarsGraph): void => {
            graph.data.values.vector = new Float64Array([1, 2, 3, 4]);
        };
        const zero_layout = changed_figure(positive).layout;
        assert.deepEqual((zero_layout.yaxis as PlotlyObject).range, [0, 4]);
        assert.equal((zero_layout.yaxis as PlotlyObject).zeroline, true);

        const minimum_layout = changed_figure((graph) => {
            positive(graph);
            graph.configuration.bar_axis.position = "MinimumPosition";
        }).layout;
        assert.deepEqual((minimum_layout.yaxis as PlotlyObject).range, [1, 4]);
        assert.equal((minimum_layout.xaxis as PlotlyObject).showline, true);

        const explicit_layout = changed_figure((graph) => {
            positive(graph);
            graph.configuration.value_axis.scale.minimum = 2;
        }).layout;
        assert.deepEqual((explicit_layout.yaxis as PlotlyObject).range, [2, 4]);
    });

    it("names the bars by their positions in the data", () => {
        const figure = changed_figure((graph) => {
            graph.data.bars.mask = [true, false, true, true];
            graph.data.bars.order = [3, 2, 1, 0];
        });
        assert.deepEqual(figure.data[0]?.x, ["4", "3", "1"]);
        assert.deepEqual(figure.data[0].y, [2, 1, -1]);
    });

    it("grows the bars of a Log2Base axis from far below it", () => {
        const figure = changed_figure((graph) => {
            graph.data.values.vector = new Float64Array([1, 2, 4, 8]);
            graph.configuration.value_axis.scale.log_base = "Log2Base";
        });
        assert.equal(figure.data[0]?.base, -1e6);
        assert.deepEqual(figure.data[0].y, [1e6, 1e6 + 1, 1e6 + 2, 1e6 + 3]);
    });

    it("titles only the annotations which have a title", () => {
        const figure = changed_figure((graph) => {
            graph.data.annotations = [annotation([1, 2, 3, 4]), annotation([4, 3, 2, 1], "Titled")];
        });
        const annotations = figure.layout.annotations as Record<string, unknown>[];
        assert.deepEqual(
            annotations.map((plotly_annotation) => plotly_annotation.text),
            ["Titled"],
        );
        assert.equal(annotations[0]?.yref, "y2 domain");
        const margin = figure.layout.margin as Record<string, number>;
        const plot_height = 450 - (margin.t as number) - (margin.b as number);
        // The annotations are in reading order, so the first one is on top, next to the data.
        assert.deepEqual((figure.layout.yaxis as Record<string, unknown>).domain, [18 / plot_height, 34 / plot_height]);
        assert.deepEqual((figure.layout.yaxis2 as Record<string, unknown>).domain, [0, 16 / plot_height]);
    });

    it("sizes the legend of an annotation for an entry per category of its shown bars, except the empty one", () => {
        // The figure of an annotation of some values, of a palette of some categories (the empty one grey, the others
        // black), shown in a legend unless not `is_legend_shown`, with the bars of a mask (if any).
        const figure_of = (
            values: string[],
            categories: string[],
            is_legend_shown = true,
            mask: boolean[] | null = null,
        ): PlotlyFigure =>
            changed_figure((graph) => {
                const answers = annotation(values, "Answer");
                answers.colors.palette = new CategoricalPalette({
                    categories,
                    colors: categories.map((category) => (category === "" ? "grey" : "black")),
                });
                answers.colors.legend.show = is_legend_shown;
                graph.data.annotations = [answers];
                graph.data.bars.mask = mask;
            });
        // The names of the entries of the legend of a figure.
        const legend_names = (figure: PlotlyFigure): unknown[] =>
            figure.data.filter((trace) => trace.showlegend === true).map((trace) => trace.name);
        // The entries are in the order of the palette. A key which no shown bar has gets no entry.
        const figure = figure_of(["yes", "", "no", "yes"], ["no", "A key of no bar", "", "yes"]);
        assert.deepEqual(legend_names(figure), ["no", "yes"]);
        assert.deepEqual(
            without_revisions(figure).layout,
            without_revisions(figure_of(["yes", "yes", "no", "yes"], ["no", "yes"])).layout,
        );
        // A category of only hidden bars gets no entry.
        const mask = [true, false, true, true];
        const masked = figure_of(["yes", "maybe", "no", "yes"], ["yes", "maybe", "no"], true, mask);
        assert.deepEqual(legend_names(masked), ["yes", "no"]);
        // An annotation whose shown bars are all of the empty key has no legend.
        const empty_values = ["", "", "", ""];
        assert.deepEqual(
            without_revisions(figure_of(empty_values, [""])),
            without_revisions(figure_of(empty_values, [""], false)),
        );
        const hidden_values = ["maybe", "", "", ""];
        const hidden_mask = [false, true, true, true];
        assert.deepEqual(
            without_revisions(figure_of(hidden_values, ["maybe", ""], true, hidden_mask)),
            without_revisions(figure_of(hidden_values, ["maybe", ""], false, hidden_mask)),
        );
    });

    it("draws the bars and annotation entries of the empty value of automatic colors in its color", () => {
        // The figure of bars, and of an annotation shown in a legend, both of some values, of automatic colors, and the
        // colors and the hover texts of the bars, then of the entries of the annotation.
        const drawn_of = (
            values: string[],
            palette: AutomaticColors,
        ): [PlotlyFigure, [unknown[], unknown[]], [unknown[], unknown[]]] => {
            const graph = bars_graph();
            graph.data.bars.names = ["w", "x", "y", "z"];
            graph.data.colors.vector = values;
            graph.configuration.colors.palette = palette;
            const answers = annotation(values, "Answer");
            answers.colors.palette = palette;
            answers.colors.legend.show = true;
            graph.data.annotations = [answers];
            const hover_per_trace = new Map<number, TraceHover>();
            const figure = graph_to_labeled_figure(graph, {}, null, hover_per_trace).figure;
            // The colors and the hover texts of the bars of a trace.
            const drawn = (trace_index: number): [unknown[], unknown[]] => {
                const colors = (figure.data[trace_index]?.marker as { color: unknown[] }).color;
                return [colors, colors.map((_color, bar_index) => hover_per_trace.get(trace_index)?.(bar_index).text)];
            };
            // The bars are the first trace, and the entries of the annotation are the last.
            return [figure, drawn(0), drawn(figure.data.length - 1)];
        };
        // Both have the same non-empty values, so the same automatic colors. The empty value takes none of them.
        const [, [[foo_color, , bar_color]]] = drawn_of(["Foo", "Foo", "Bar", "Foo"], new AutomaticColors());
        for (const [palette, empty_color] of [
            [new AutomaticColors(), EMPTY_CATEGORY_COLOR],
            [new AutomaticColors({ empty_color: "black" }), "black"],
        ] as const) {
            const [figure, ...drawn] = drawn_of(["", "Foo", "Bar", ""], palette);
            const expected: [unknown[], unknown[]] = [
                [empty_color, foo_color, bar_color, empty_color],
                ["w", "x", "y", "z"],
            ];
            assert.deepEqual(drawn, [expected, expected]);
            assert.deepEqual(
                figure.data.filter((trace) => trace.showlegend === true).map((trace) => trace.name),
                ["Bar", "Foo"],
            );
        }
    });

    it("draws the annotation entries of series bars of the empty value of automatic colors in its color", () => {
        const graph = series_bars_graph();
        graph.data.bars.names = ["w", "x", "y", "z"];
        const answers = annotation(["", "Foo", "Bar", ""]);
        answers.colors.palette = new AutomaticColors();
        graph.data.annotations = [answers];
        const hover_per_trace = new Map<number, TraceHover>();
        const figure = graph_to_labeled_figure(graph, {}, null, hover_per_trace).figure;
        const trace_index = figure.data.length - 1;
        const colors = (figure.data[trace_index]?.marker as { color: unknown[] }).color;
        assert.deepEqual(
            colors.map((color) => color === EMPTY_CATEGORY_COLOR),
            [true, false, false, true],
        );
        assert.deepEqual(
            colors.map((_color, bar_index) => hover_per_trace.get(trace_index)?.(bar_index).text),
            ["w", "x", "y", "z"],
        );
    });

    it("rejects a shown bar or annotation entry of the empty value of automatic colors without an empty color", () => {
        const palette = new AutomaticColors({ empty_color: null });
        assert_valid((graph) => {
            graph.data.colors.vector = ["", "Foo", "Bar", ""];
            graph.configuration.colors.palette = palette;
            const answers = annotation(["", "Foo", "Bar", ""]);
            answers.colors.palette = palette;
            graph.data.annotations = [answers];
            graph.data.bars.mask = [false, true, true, false];
        });
        assert_invalid(
            (graph) => {
                graph.data.colors.vector = ["Foo", "Foo", "Bar", ""];
                graph.configuration.colors.palette = palette;
            },
            "graph.data.colors.vector[3]",
            "empty graph.data.colors.vector[3]\nfor graph.configuration.colors.palette.empty_color: null",
        );
        assert_invalid(
            (graph) => {
                const answers = annotation(["Foo", "Foo", "Bar", ""]);
                answers.colors.palette = palette;
                graph.data.annotations = [answers];
            },
            "graph.data.annotations[0].values.vector[3]",
            "empty graph.data.annotations[0].values.vector[3]\n" +
                "for graph.data.annotations[0].colors.palette.empty_color: null",
        );
    });

    it("slants the titles of the annotations as the ticks of the value axis", () => {
        for (const [values_orientation, ticks_angle, xanchor, yanchor] of [
            ["VerticalValues", null, "right", "middle"],
            ["VerticalValues", 45, "right", "top"],
            ["VerticalValues", -45, "right", "bottom"],
            ["HorizontalValues", null, "center", "top"],
            ["HorizontalValues", 45, "left", "top"],
            ["HorizontalValues", -45, "right", "top"],
        ] as const) {
            const figure = changed_figure((graph) => {
                graph.data.annotations = [annotation([1, 2, 3, 4], "Annotation")];
                graph.configuration.values_orientation = values_orientation;
                graph.configuration.value_axis.ticks_angle = ticks_angle;
            });
            const [plotly_annotation] = figure.layout.annotations as Record<string, unknown>[];
            assert.equal(plotly_annotation?.xanchor, xanchor, `${values_orientation} ${String(ticks_angle)}`);
            assert.equal(plotly_annotation.yanchor, yanchor, `${values_orientation} ${String(ticks_angle)}`);
        }
    });

    it("keeps the title of an annotation clear of the tick labels of the value axis", () => {
        // The pixels between the start of the plot and the start of the data, below the annotation of 16 + 2.
        function data_start(change: (graph: BarsGraph) => void): number {
            const figure = changed_figure((graph) => {
                graph.data.annotations = [annotation([1, 2, 3, 4], "A")];
                change(graph);
            });
            const margin = figure.layout.margin as Record<string, number>;
            const plot_height = 450 - (margin.t as number) - (margin.b as number);
            const [domain_start] = (figure.layout.yaxis2 as Record<string, number[]>).domain as number[];
            return Math.round((domain_start as number) * plot_height);
        }

        // The title reaches 6 pixels below the middle of its annotation, and the tick label of -1 at the start of the
        // data reaches 6 pixels below it. With the clearance of 2, they need 14 pixels, 4 more than the 10 between the
        // middle of the annotation and the data.
        assert.equal(
            data_start(() => undefined),
            18 + 4,
        );
        assert.equal(
            data_start((graph) => {
                (graph.data.annotations[0] as AnnotationData).values.title = null;
            }),
            18,
        );
        assert.equal(
            data_start((graph) => {
                graph.configuration.value_axis.show_ticks = false;
            }),
            18,
        );
    });

    it("has no gaps between the bars at a gap of 0", () => {
        const figure = changed_figure((graph) => {
            graph.configuration.bars.gap = 0;
        });
        assert.equal(figure.layout.bargap, 0);
    });

    it("rejects a size too small for the annotations and the gaps between the bars", () => {
        assert.throws(
            () =>
                changed_figure((graph) => {
                    graph.data.annotations = [annotation([1, 2, 3, 4])];
                    graph.configuration.figure.size.height = 130;
                }),
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, "graph.configuration.figure.size.height");
                assert.equal(
                    error.message,
                    "too low graph.configuration.figure.size.height: 130\nmargins: 26\n" +
                        "1 annotations of 16 + 2: 18\nleave a net data height of: 86\nwhich is less than: 100",
                );
                return true;
            },
        );
    });
});
