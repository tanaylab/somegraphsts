import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyObject, PointHover, TraceHover } from "../src/render/common.ts";
import { cumulative_curve } from "../src/render/distributions.ts";
import { graph_to_figure, graph_to_labeled_figure, validate_graph } from "../src/render/graphs.ts";
import {
    type DistributionData,
    DistributionGraph,
    DistributionsGraph,
    type DistributionStyle,
    NumberFormat,
    VectorHoverTexts,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";

// A valid distribution graph of a style: 4 values, from 1 to 3.
function distribution_graph(style: DistributionStyle = "CurveDistribution"): DistributionGraph {
    return new DistributionGraph({
        data: { distribution: { values: { vector: new Float64Array([1, 2, 2, 3]) } } },
        configuration: { distribution: { style } },
    });
}

// Check that changing a valid distribution graph of a style makes it invalid, with an error at a path, of a message.
function assert_invalid(
    style: DistributionStyle,
    change: (graph: DistributionGraph) => void,
    path: string,
    message: string,
): void {
    const graph = distribution_graph(style);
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

// The figure of a valid distribution graph of a style, changed, as JSON.
function changed_figure(
    style: DistributionStyle,
    change: (graph: DistributionGraph) => void,
): { readonly data: PlotlyObject[]; readonly layout: PlotlyObject } {
    const graph = distribution_graph(style);
    change(graph);
    return JSON.parse(JSON.stringify(graph_to_figure(graph).figure)) as { data: PlotlyObject[]; layout: PlotlyObject };
}

// A valid distributions graph of a style, with vertical values, in separate sub-graphs or overlaid: `Foo` of 4 values
// from 1 to 3, and `Bar` of 3 values from 2 to 4.
function distributions_graph(style: DistributionStyle, is_separate: boolean): DistributionsGraph {
    return new DistributionsGraph({
        data: {
            distributions: [
                { name: "Foo", values: { vector: new Float64Array([1, 2, 2, 3]) } },
                { name: "Bar", values: { vector: new Float64Array([2, 3, 4]) } },
            ],
        },
        configuration: {
            distribution: { style, values_orientation: "VerticalValues" },
            sub_graphs: { separate: is_separate },
        },
    });
}

// Check that validating a distributions graph fails, with an error at a path, of a message.
function assert_invalid_distributions(graph: DistributionsGraph, path: string, message: string): void {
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

// The figure of a valid distributions graph of a style, in separate sub-graphs or overlaid, changed, as JSON.
function changed_distributions_figure(
    style: DistributionStyle,
    is_separate: boolean,
    change: (graph: DistributionsGraph) => void,
): { readonly data: PlotlyObject[]; readonly layout: PlotlyObject } {
    const graph = distributions_graph(style, is_separate);
    change(graph);
    return JSON.parse(JSON.stringify(graph_to_figure(graph).figure)) as { data: PlotlyObject[]; layout: PlotlyObject };
}

describe("validate_graph of a distribution graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(distribution_graph());
    });

    describe("of the data", () => {
        it("requires numeric finite values", () => {
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.data.distribution.values.vector = null;
                },
                "graph.data.distribution.values.vector",
                "must specify graph.data.distribution.values.vector",
            );
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.data.distribution.values.vector = new Float32Array([1, NaN]);
                },
                "graph.data.distribution.values.vector[1]",
                "non-finite graph.data.distribution.values.vector[1]: NaN",
            );
        });

        it("requires some values", () => {
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.data.distribution.values.vector = new Float32Array();
                },
                "graph.data.distribution.values.vector",
                "empty vector graph.data.distribution.values.vector",
            );
        });

        it("requires a name per value", () => {
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.data.distribution.points.names = ["a"];
                },
                "graph.data.distribution.points.names",
                "invalid length of graph.data.distribution.points.names: 1\n" +
                    "is different from length of graph.data.distribution.values.vector: 4",
            );
        });

        it("requires hover formats only of numbers", () => {
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.data.distribution.points.hover_lines = [
                        new VectorHoverValues({
                            values: ["a", "b", "c", "d"],
                            hover_format: new NumberFormat({ sigdigits: 2 }),
                        }),
                    ];
                },
                "graph.data.distribution.points.hover_lines[0].hover_format",
                "can't specify graph.data.distribution.points.hover_lines[0].hover_format\n" +
                    "for the strings in graph.data.distribution.points.hover_lines[0].values",
            );
        });
    });

    describe("of the configuration", () => {
        it("requires a solid line", () => {
            assert_invalid(
                "CurveDistribution",
                (graph) => {
                    graph.configuration.distribution.line.style = null;
                },
                "graph.configuration.distribution.line.style",
                "unsupported graph.configuration.distribution.line.style: null",
            );
        });

        it("requires the offsets of the cumulative bands to be fractions", () => {
            assert_invalid(
                "CumulativeDistribution",
                (graph) => {
                    graph.configuration.cumulative_bands.low.offset = -0.5;
                },
                "graph.configuration.cumulative_bands.low.offset",
                "too low graph.configuration.cumulative_bands.low.offset: -0.5\nis not at least: 0",
            );
            assert_invalid(
                "CumulativeDistribution",
                (graph) => {
                    graph.configuration.cumulative_bands.high.offset = 1.5;
                },
                "graph.configuration.cumulative_bands.high.offset",
                "too high graph.configuration.cumulative_bands.high.offset: 1.5\nis not at most: 1",
            );
        });
    });

    describe("of the data and the configuration", () => {
        it("requires the data's cumulative bands only of a cumulative curve", () => {
            assert_invalid(
                "ViolinDistribution",
                (graph) => {
                    graph.data.cumulative_bands.middle_offset = 0.5;
                },
                "graph.data.cumulative_bands",
                "specified graph.data.cumulative_bands\n" +
                    "for non-cumulative graph.configuration.distribution.style: ViolinDistribution",
            );
        });

        it("requires the offsets of the data's cumulative bands to be fractions", () => {
            assert_invalid(
                "CumulativeDistribution",
                (graph) => {
                    graph.data.cumulative_bands.low_offset = -0.5;
                },
                "graph.data.cumulative_bands.low_offset",
                "too low graph.data.cumulative_bands.low_offset: -0.5\nis not at least: 0",
            );
            assert_invalid(
                "CumulativeDistribution",
                (graph) => {
                    graph.data.cumulative_bands.middle_offset = 2;
                },
                "graph.data.cumulative_bands.middle_offset",
                "too high graph.data.cumulative_bands.middle_offset: 2.0\nis not at most: 1",
            );
        });

        it("rejects hovers of a style which draws no points", () => {
            for (const style of ["BoxDistribution", "HistogramDistribution"] as const) {
                const style_text = `for graph.configuration.distribution.style: ${style}`;
                assert_invalid(
                    style,
                    (graph) => {
                        graph.data.distribution.hover = "Hover";
                    },
                    "graph.data.distribution.hover",
                    `no effect for specified graph.data.distribution.hover\n${style_text}`,
                );
                assert_invalid(
                    style,
                    (graph) => {
                        graph.data.distribution.points.names = ["a", "b", "c", "d"];
                    },
                    "graph.data.distribution.points.names",
                    `no effect for specified graph.data.distribution.points.names\n${style_text}`,
                );
                assert_invalid(
                    style,
                    (graph) => {
                        graph.data.distribution.points.hover_lines = [
                            new VectorHoverTexts({ texts: ["a", "b", "c", "d"] }),
                        ];
                    },
                    "graph.data.distribution.points.hover_lines",
                    `no effect for specified graph.data.distribution.points.hover_lines\n${style_text}`,
                );
            }
        });

        it("accepts hovers of a style which draws points", () => {
            const graph = distribution_graph("BoxOutliersDistribution");
            graph.data.distribution.hover = "Hover";
            validate_graph(graph);
        });
    });
});

describe("cumulative_curve", () => {
    it("counts the values up to each, in ascending order, with their indices", () => {
        assert.deepEqual(
            cumulative_curve([3, 1, 2], {
                is_descending: false,
                is_normalized: false,
                is_percent: false,
            }),
            { scaled_values: [1, 2, 3], cumulative_values: [1, 2, 3], value_indices: [1, 2, 0] },
        );
    });

    it("collapses a run of equal values to its ends, keeping their order", () => {
        assert.deepEqual(
            cumulative_curve([2, 1, 2, 2, 3, 2, 1], {
                is_descending: false,
                is_normalized: false,
                is_percent: false,
            }),
            {
                scaled_values: [1, 1, 2, 2, 3],
                cumulative_values: [1, 2, 3, 6, 7],
                value_indices: [1, 6, 0, 5, 4],
            },
        );
    });

    it("keeps a single value", () => {
        assert.deepEqual(cumulative_curve([5], { is_descending: false, is_normalized: false, is_percent: false }), {
            scaled_values: [5],
            cumulative_values: [1],
            value_indices: [0],
        });
    });

    it("counts the values down to each, when descending", () => {
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], { is_descending: true, is_normalized: false, is_percent: false })
                .cumulative_values,
            [4, 3, 2, 1],
        );
    });

    it("counts fractions or percents of the values", () => {
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], { is_descending: false, is_normalized: true, is_percent: false })
                .cumulative_values,
            [0.25, 0.5, 0.75, 1],
        );
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], { is_descending: true, is_normalized: true, is_percent: true })
                .cumulative_values,
            [100, 75, 50, 25],
        );
    });
});

describe("the hovers of the distribution graphs", () => {
    // The hover of each of the first `n_points` points of a trace of the figure of a graph.
    function points_hovers(
        graph: DistributionGraph | DistributionsGraph,
        trace_index: number,
        n_points: number,
    ): PointHover[] {
        const hover_per_trace = new Map<number, TraceHover>();
        graph_to_labeled_figure(graph, {}, null, hover_per_trace);
        const trace_hover = hover_per_trace.get(trace_index);
        assert.ok(trace_hover !== undefined);
        return Array.from({ length: n_points }, (_value, point_index) => trace_hover(point_index));
    }

    // A distribution graph of a style, whose shown values have hovers: its hover, then the names of its points.
    function hovered_graph(style: DistributionStyle): DistributionGraph {
        const graph = distribution_graph(style);
        const distribution = graph.data.distribution;
        distribution.values.vector = new Float64Array([3, 1, 2, 1]);
        distribution.hover = "D";
        distribution.points.names = ["a", "b", "c", "d"];
        distribution.points.mask = [true, false, true, true];
        distribution.color = "green";
        return graph;
    }

    it("are of the shown values of a violin, a curve or a box, in the color of the line", () => {
        for (const style of ["ViolinDistribution", "CurveDistribution", "BoxOutliersDistribution"] as const) {
            assert.deepEqual(
                points_hovers(hovered_graph(style), 0, 3),
                ["D<br>a", "D<br>c", "D<br>d"].map((text) => ({ text, color: "green" })),
                style,
            );
        }
    });

    it("are of the points of a cumulative curve, in ascending order", () => {
        assert.deepEqual(
            points_hovers(hovered_graph("CumulativeDistribution"), 0, 3),
            ["D<br>d", "D<br>c", "D<br>a"].map((text) => ({ text, color: "green" })),
        );
    });

    it("are in the default color of each trace without a color", () => {
        const graph = distributions_graph("ViolinDistribution", true);
        graph.data.distributions.forEach((distribution, index) => {
            distribution.hover = `H${String(index)}`;
        });
        assert.deepEqual(
            [points_hovers(graph, 0, 1), points_hovers(graph, 1, 1)],
            [[{ text: "H0", color: "#1f77b4" }], [{ text: "H1", color: "#ff7f0e" }]],
        );
    });
});

describe("graph_to_figure of a distribution graph", () => {
    it("computes the distribution of the values beyond an explicit range of the value axis", () => {
        const styles = ["CurveDistribution", "BoxDistribution", "HistogramDistribution", "CumulativeDistribution"];
        for (const style of styles as DistributionStyle[]) {
            const figure = changed_figure(style, (graph) => {
                graph.configuration.value_axis.scale.minimum = 1.5;
                graph.configuration.value_axis.scale.maximum = 2.5;
            });
            const xs = Object.values(figure.data[0]?.x as Record<string, number>);
            if (style === "CumulativeDistribution") {
                assert.equal(Math.min(...xs), 1);
                assert.equal(Math.max(...xs), 3);
            } else {
                assert.deepEqual(xs, [1, 2, 2, 3]);
            }
            assert.deepEqual((figure.layout.xaxis as PlotlyObject).range, [1.5, 2.5]);
        }
    });

    it("fills a curve, a violin or a box in the color of its line, or by Plotly's default", () => {
        for (const style of ["CurveDistribution", "ViolinDistribution", "BoxDistribution"] as const) {
            const colored = changed_figure(style, (graph) => {
                graph.configuration.distribution.line.color = "red";
            });
            assert.equal(colored.data[0]?.fillcolor, "#FF000080");
            assert.equal(changed_figure(style, () => undefined).data[0]?.fillcolor, undefined);
        }
    });

    it("fills an unfilled curve, violin or box with no color", () => {
        for (const style of ["CurveBoxDistribution", "ViolinBoxDistribution", "BoxOutliersDistribution"] as const) {
            const figure = changed_figure(style, (graph) => {
                graph.configuration.distribution.line.is_filled = false;
                graph.configuration.distribution.line.color = "red";
            });
            assert.equal(figure.data[0]?.fillcolor, "rgba(0,0,0,0)");
        }
    });

    it("keeps the given end of the density range of a histogram", () => {
        const minimum_figure = changed_figure("HistogramDistribution", (graph) => {
            graph.configuration.density_axis.scale.minimum = 1;
        });
        assert.deepEqual((minimum_figure.layout.yaxis as PlotlyObject).range, [1, null]);
        const maximum_figure = changed_figure("HistogramDistribution", (graph) => {
            graph.configuration.density_axis.scale.maximum = 3;
        });
        assert.deepEqual((maximum_figure.layout.yaxis as PlotlyObject).range, [null, 3]);
        const picked_figure = changed_figure("HistogramDistribution", () => undefined);
        assert.equal((picked_figure.layout.yaxis as PlotlyObject).range, undefined);
    });

    it("places the cumulative bands at fractions of the counts", () => {
        // The offset of the middle cumulative band in the figure of a cumulative curve of 4 values, changed.
        function middle_band_offset(change: (graph: DistributionGraph) => void): unknown {
            const figure = changed_figure("CumulativeDistribution", (graph) => {
                graph.data.cumulative_bands.middle_offset = 0.5;
                change(graph);
            });
            return (figure.layout.shapes as PlotlyObject[])[0]?.y0;
        }
        assert.equal(
            middle_band_offset(() => undefined),
            2,
        );
        assert.equal(
            middle_band_offset((graph) => {
                graph.configuration.distribution.normalize = true;
            }),
            0.5,
        );
        assert.equal(
            middle_band_offset((graph) => {
                graph.configuration.distribution.normalize = true;
                graph.configuration.density_axis.scale.percent = true;
            }),
            50,
        );
    });
});

describe("validate_graph of a distributions graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(distributions_graph("CurveDistribution", true));
    });

    it("requires some values of each distribution", () => {
        const graph = distributions_graph("CurveDistribution", true);
        (graph.data.distributions[1] as DistributionData).values.vector = new Float64Array();
        assert_invalid_distributions(
            graph,
            "graph.data.distributions[1].values.vector",
            "empty vector graph.data.distributions[1].values.vector",
        );
    });

    it("requires the order to list each distribution once", () => {
        const repeating_graph = distributions_graph("CurveDistribution", true);
        repeating_graph.data.order = [0, 0];
        assert_invalid_distributions(
            repeating_graph,
            "graph.data.order[1]",
            "invalid graph.data.order[1]: 0\nis a repeat of graph.data.order[0]: 0",
        );
        const overflowing_graph = distributions_graph("CurveDistribution", true);
        overflowing_graph.data.order = [0, 2];
        assert_invalid_distributions(
            overflowing_graph,
            "graph.data.order[1]",
            "too high graph.data.order[1]: 2\nis not at most: 1",
        );
    });

    it("requires the shown distributions to share the title of their values", () => {
        const graph = distributions_graph("CurveDistribution", true);
        (graph.data.distributions[0] as DistributionData).values.title = "Foo";
        (graph.data.distributions[1] as DistributionData).values.title = "Bar";
        assert_invalid_distributions(
            graph,
            "graph.data.distributions[1].values.title",
            "conflicting graph.data.distributions[1].values.title: Bar\n" +
                "is different from graph.data.distributions[0].values.title: Foo",
        );
    });

    it("ignores the title of the values of a hidden distribution", () => {
        const figure = changed_distributions_figure("CurveDistribution", true, (graph) => {
            (graph.data.distributions[0] as DistributionData).values.title = "Foo";
            const hidden = graph.data.distributions[1] as DistributionData;
            hidden.values.title = "Bar";
            hidden.is_shown = false;
        });
        assert.equal(figure.data.length, 1);
        assert.equal(((figure.layout.yaxis as PlotlyObject).title as PlotlyObject).text, "Foo");
    });

    it("rejects hovers of a style which draws no points", () => {
        const graph = distributions_graph("BoxDistribution", true);
        (graph.data.distributions[1] as DistributionData).hover = "Hover";
        assert_invalid_distributions(
            graph,
            "graph.data.distributions[1].hover",
            "no effect for specified graph.data.distributions[1].hover\n" +
                "for graph.configuration.distribution.style: BoxDistribution",
        );
    });
});

describe("graph_to_figure of a distributions graph", () => {
    it("draws each distribution in a separate sub-graph, with a density axis of its own", () => {
        const figure = changed_distributions_figure("ViolinDistribution", true, (graph) => {
            graph.data.value_bands.middle_offset = 2;
            graph.configuration.value_bands.middle.line.style = "SolidLine";
        });
        assert.deepEqual(
            figure.data.map((trace) => [trace.name, trace.xaxis, trace.x0, trace.scalegroup]),
            [
                ["Foo", undefined, 0, "Distributions"],
                ["Bar", "x2", 0, "Distributions"],
            ],
        );
        const first_domain = (figure.layout.xaxis as PlotlyObject).domain as number[];
        const second_domain = (figure.layout.xaxis2 as PlotlyObject).domain as number[];
        assert.equal(first_domain[0], 0);
        assert.ok((first_domain[1] as number) < (second_domain[0] as number));
        assert.equal(second_domain[1], 1);
        assert.deepEqual(
            (figure.layout.shapes as PlotlyObject[]).map((shape) => [shape.xref, shape.y0]),
            [
                ["x domain", 2],
                ["x2 domain", 2],
            ],
        );
    });

    it("overlays the distributions on one density axis", () => {
        const figure = changed_distributions_figure("ViolinDistribution", false, (graph) => {
            graph.data.density_axis_title = "Density";
        });
        assert.deepEqual(
            figure.data.map((trace) => [trace.xaxis, trace.yaxis, trace.x, trace.opacity]),
            [
                ["x", "y", ["X", "X", "X", "X"], undefined],
                ["x", "y", ["X", "X", "X"], undefined],
            ],
        );
        assert.equal((figure.layout.xaxis as PlotlyObject).domain, undefined);
        assert.equal(((figure.layout.xaxis as PlotlyObject).title as PlotlyObject).text, "Density");
        assert.equal(figure.layout.xaxis2, undefined);
    });

    it("overlays histograms half-transparently, keeping the given end of their density range", () => {
        const figure = changed_distributions_figure("HistogramDistribution", false, (graph) => {
            graph.configuration.density_axis.scale.minimum = 1;
        });
        assert.deepEqual(
            figure.data.map((trace) => [trace.x, trace.opacity]),
            [
                [undefined, 0.5],
                [undefined, 0.5],
            ],
        );
        assert.equal(figure.layout.barmode, "overlay");
        assert.deepEqual((figure.layout.xaxis as PlotlyObject).range, [1, null]);
    });

    it("counts a cumulative curve up to its own values, or overlaid, up to the most values", () => {
        const separate_figure = changed_distributions_figure("CumulativeDistribution", true, () => undefined);
        assert.deepEqual((separate_figure.layout.xaxis as PlotlyObject).range, [0, 4]);
        assert.deepEqual((separate_figure.layout.xaxis2 as PlotlyObject).range, [0, 3]);
        const overlaid_figure = changed_distributions_figure("CumulativeDistribution", false, () => undefined);
        assert.deepEqual((overlaid_figure.layout.xaxis as PlotlyObject).range, [0, 4]);
        assert.deepEqual(
            overlaid_figure.data.map((trace) => trace.xaxis),
            ["x", "x"],
        );
    });

    it("draws the shown distributions in their order", () => {
        const figure = changed_distributions_figure("CurveDistribution", true, (graph) => {
            graph.data.order = [1, 0];
        });
        assert.deepEqual(
            figure.data.map((trace) => trace.name),
            ["Bar", "Foo"],
        );
        const hidden_figure = changed_distributions_figure("CurveDistribution", true, (graph) => {
            (graph.data.distributions[0] as DistributionData).is_shown = false;
        });
        assert.deepEqual(
            hidden_figure.data.map((trace) => [trace.name, trace.xaxis]),
            [["Bar", undefined]],
        );
        assert.equal(hidden_figure.layout.xaxis2, undefined);
    });

    it("names the separate sub-graphs past the density tick labels, and titles the series axis past the names", () => {
        const figure = changed_distributions_figure("CumulativeDistribution", true, (graph) => {
            graph.data.series_axis_title = "Series";
        });
        const annotations = figure.layout.annotations as PlotlyObject[];
        assert.deepEqual(
            annotations.map((annotation) => [annotation.text, annotation.xref, annotation.yref, annotation.yanchor]),
            [
                ["Foo", "x domain", "y domain", "top"],
                ["Bar", "x2 domain", "y domain", "top"],
                ["Series", "paper", "y domain", "bottom"],
            ],
        );
        const names_shift = (annotations[0] as PlotlyObject).yshift as number;
        assert.ok(names_shift < 0);
        assert.ok(((annotations[2] as PlotlyObject).yshift as number) < names_shift);
    });

    it("names the separate sub-graphs beside a vertical series axis, standing up", () => {
        const figure = changed_distributions_figure("ViolinDistribution", true, (graph) => {
            graph.configuration.distribution.values_orientation = "HorizontalValues";
            graph.configuration.series_axis.title = "Series";
        });
        assert.deepEqual(
            (figure.layout.annotations as PlotlyObject[]).map((annotation) => [
                annotation.text,
                annotation.xref,
                annotation.yref,
                annotation.textangle,
                annotation.xshift === undefined,
            ]),
            [
                ["Foo", "x domain", "y domain", -90, true],
                ["Bar", "x domain", "y2 domain", -90, true],
                ["Series", "x domain", "paper", -90, false],
            ],
        );
    });

    it("names only the named separate sub-graphs, unless the series axis shows no names", () => {
        const unnamed_figure = changed_distributions_figure("ViolinDistribution", true, (graph) => {
            (graph.data.distributions[0] as DistributionData).name = null;
        });
        assert.deepEqual(
            (unnamed_figure.layout.annotations as PlotlyObject[]).map((annotation) => annotation.text),
            ["Bar"],
        );
        const nameless_figure = changed_distributions_figure("ViolinDistribution", true, (graph) => {
            graph.configuration.series_axis.show_ticks = false;
        });
        assert.equal(nameless_figure.layout.annotations, undefined);
    });

    it("shows only the named overlaid distributions in the legend", () => {
        const figure = changed_distributions_figure("ViolinDistribution", false, (graph) => {
            (graph.data.distributions[1] as DistributionData).name = null;
        });
        assert.equal(figure.layout.showlegend, true);
        assert.deepEqual(
            figure.data.map((trace) => [trace.name, trace.showlegend]),
            [
                ["Foo", undefined],
                [undefined, false],
            ],
        );
        const nameless_figure = changed_distributions_figure("ViolinDistribution", false, (graph) => {
            for (const distribution of graph.data.distributions) {
                distribution.name = null;
            }
        });
        assert.equal(nameless_figure.layout.showlegend, false);
        assert.equal(nameless_figure.layout.legend2, undefined);
        assert.deepEqual(
            nameless_figure.data.map((trace) => trace.showlegend),
            [undefined, undefined],
        );
    });

    it("requires each separate sub-graph to be at least its minimal size along the density axis", () => {
        const graph = distributions_graph("CurveDistribution", true);
        graph.configuration.sub_graphs.minimal_size = 300;
        graph.configuration.figure.size.width = 400;
        assert.throws(
            () => graph_to_figure(graph),
            (error: unknown) => {
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(error.path, "graph.configuration.figure.size.width");
                assert.match(error.message, /^too low graph\.configuration\.figure\.size\.width: 400\n/);
                assert.match(error.message, /\n1 gaps between graphs of 10: 10\n/);
                assert.match(error.message, /\nwhich is less than: 600$/);
                return true;
            },
        );
    });
});
