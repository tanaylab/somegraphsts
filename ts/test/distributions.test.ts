import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyObject } from "../src/render/common.ts";
import { cumulative_curve } from "../src/render/distributions.ts";
import { graph_to_figure, validate_graph } from "../src/render/graphs.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    DistributionGraph,
    type DistributionStyle,
    NumberFormat,
    VectorHoverTexts,
    VectorHoverValues,
} from "../src/schema/types.ts";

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
    return JSON.parse(JSON.stringify(graph_to_figure(graph))) as { data: PlotlyObject[]; layout: PlotlyObject };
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
                "unsupported graph.configuration.distribution.line.style: nothing",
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
    it("counts the values up to each, in ascending order, with their hovers", () => {
        assert.deepEqual(
            cumulative_curve([3, 1, 2], ["c", "a", "b"], {
                is_descending: false,
                is_normalized: false,
                is_percent: false,
            }),
            { scaled_values: [1, 2, 3], cumulative_values: [1, 2, 3], hovers: ["a", "b", "c"] },
        );
    });

    it("collapses a run of equal values to its ends, keeping their order", () => {
        assert.deepEqual(
            cumulative_curve([2, 1, 2, 2, 3, 2, 1], ["b1", "a1", "b2", "b3", "c", "b4", "a2"], {
                is_descending: false,
                is_normalized: false,
                is_percent: false,
            }),
            {
                scaled_values: [1, 1, 2, 2, 3],
                cumulative_values: [1, 2, 3, 6, 7],
                hovers: ["a1", "a2", "b1", "b4", "c"],
            },
        );
    });

    it("keeps a single value", () => {
        assert.deepEqual(
            cumulative_curve([5], null, { is_descending: false, is_normalized: false, is_percent: false }),
            {
                scaled_values: [5],
                cumulative_values: [1],
                hovers: null,
            },
        );
    });

    it("counts the values down to each, when descending", () => {
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], null, { is_descending: true, is_normalized: false, is_percent: false })
                .cumulative_values,
            [4, 3, 2, 1],
        );
    });

    it("counts fractions or percents of the values", () => {
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], null, { is_descending: false, is_normalized: true, is_percent: false })
                .cumulative_values,
            [0.25, 0.5, 0.75, 1],
        );
        assert.deepEqual(
            cumulative_curve([1, 2, 3, 4], null, { is_descending: true, is_normalized: true, is_percent: true })
                .cumulative_values,
            [100, 75, 50, 25],
        );
    });
});

describe("graph_to_figure of a distribution graph", () => {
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
