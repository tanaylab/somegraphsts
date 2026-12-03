import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyFigure, PlotlyObject } from "../src/render/common.ts";
import { graph_to_figure, validate_graph } from "../src/render/graphs.ts";
import { affine_values_at, binary_cells, binary_dtype, padded_cells, side_places } from "../src/render/heatmaps.ts";
import { text_width } from "../src/render/text_widths.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    AnnotationData,
    HeatmapGraph,
    type HeatmapGraphPlacement,
    MatrixHoverTexts,
    MatrixHoverValues,
    NumberFormat,
    Tree,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { Matrix } from "../src/schema_support.ts";
import { entries_order_placement } from "./parity_fixtures.ts";

// The rows of the entries of the heatmap graph of the tests.
const ENTRIES_ROWS = [
    [0, 1, 2, 3],
    [7, 6, 5, 4],
    [8, 9, 10, 11],
];

// A valid heatmap graph: 3 rows and 4 columns.
function heatmap_graph(): HeatmapGraph {
    return new HeatmapGraph({ data: { entries: { matrix: ENTRIES_ROWS } } });
}

// A valid square heatmap graph: 3 rows and 3 columns.
function square_heatmap_graph(): HeatmapGraph {
    return new HeatmapGraph({ data: { entries: { matrix: ENTRIES_ROWS.map((row) => row.slice(0, 3)) } } });
}

// A tree of 3 leaves: the first two leaves are merged, then the third leaf joins them.
function tree_of_three(): Tree {
    return new Tree({
        lefts: [0, 3],
        rights: [1, 2],
        heights: [1, 2],
        sizes: [2, 3],
        order: [0, 1, 2],
        linkage: "ward",
    });
}

// Check that changing a valid heatmap graph makes it invalid, with an error at a path, of a message.
function assert_invalid(
    change: (graph: HeatmapGraph) => void,
    path: string,
    message: string,
    graph: HeatmapGraph = heatmap_graph(),
): void {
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

// Check that changing a valid heatmap graph leaves it valid.
function assert_valid(change: (graph: HeatmapGraph) => void, graph: HeatmapGraph = heatmap_graph()): void {
    change(graph);
    validate_graph(graph);
}

describe("validate_graph of a heatmap graph", () => {
    it("accepts a valid graph", () => {
        validate_graph(heatmap_graph());
    });

    describe("of the data", () => {
        it("requires some rows and some columns", () => {
            for (const [rows, columns] of [
                [0, 3],
                [3, 0],
            ] as const) {
                assert_invalid(
                    (graph) => {
                        graph.data.entries.matrix = new Matrix({ values: new Float32Array(0), rows, columns });
                    },
                    "graph.data.entries.matrix",
                    `empty matrix graph.data.entries.matrix size: (${String(rows)}, ${String(columns)})`,
                );
            }
        });

        it("requires finite entries, the first non-finite one row by row, whatever the layout", () => {
            assert_invalid(
                (graph) => {
                    graph.data.entries.matrix = [
                        [0, 1, 2, 3],
                        [7, 6, NaN, 4],
                        [8, 9, 10, 11],
                    ];
                },
                "graph.data.entries.matrix[1, 2]",
                "non-finite graph.data.entries.matrix[1, 2]: NaN",
            );
            // Column by column, the first non-finite entry would be [2, 0].
            assert_invalid(
                (graph) => {
                    graph.data.entries.matrix = Matrix.from_columns([
                        [0, 7, -Infinity],
                        [1, 6, 9],
                        [2, 5, 10],
                        [Infinity, 4, 11],
                    ]);
                },
                "graph.data.entries.matrix[0, 3]",
                "non-finite graph.data.entries.matrix[0, 3]: Inf",
            );
        });

        it("requires finite arrangements and annotations", () => {
            assert_invalid(
                (graph) => {
                    graph.data.rows.arrangement.arrange_by = [
                        [0, 1],
                        [2, Infinity],
                        [4, 5],
                    ];
                },
                "graph.data.rows.arrangement.arrange_by[1, 1]",
                "non-finite graph.data.rows.arrangement.arrange_by[1, 1]: Inf",
            );
            assert_invalid(
                (graph) => {
                    graph.data.rows.arrangement.groups.vector = new Float32Array([1, 1, NaN]);
                },
                "graph.data.rows.arrangement.groups.vector[2]",
                "non-finite graph.data.rows.arrangement.groups.vector[2]: NaN",
            );
            assert_invalid(
                (graph) => {
                    graph.data.rows.annotations = [
                        new AnnotationData({ values: { vector: new Float32Array([1, -Infinity, 0]) } }),
                    ];
                },
                "graph.data.rows.annotations[0].values.vector[1]",
                "non-finite graph.data.rows.annotations[0].values.vector[1]: -Inf",
            );
        });

        it("requires numeric hover values for a hover format", () => {
            assert_invalid(
                (graph) => {
                    graph.data.cells.hover_lines = [
                        new MatrixHoverValues({
                            values: ENTRIES_ROWS.map((row) => row.map(String)),
                            hover_format: new NumberFormat({ digits: 1 }),
                        }),
                    ];
                },
                "graph.data.cells.hover_lines[0].hover_format",
                "can't specify graph.data.cells.hover_lines[0].hover_format\n" +
                    "for the strings in graph.data.cells.hover_lines[0].values",
            );
            assert_invalid(
                (graph) => {
                    graph.data.columns.entities.hover_lines = [
                        new VectorHoverValues({
                            values: ["a", "b", "c", "d"],
                            hover_format: new NumberFormat({ digits: 1 }),
                        }),
                    ];
                },
                "graph.data.columns.entities.hover_lines[0].hover_format",
                "can't specify graph.data.columns.entities.hover_lines[0].hover_format\n" +
                    "for the strings in graph.data.columns.entities.hover_lines[0].values",
            );
        });
    });

    describe("of the configuration", () => {
        it("requires positive entries per pixel, and subgroups gaps of at least 0", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.max_entries_per_pixel = 0;
                },
                "graph.configuration.columns.max_entries_per_pixel",
                "too low graph.configuration.columns.max_entries_per_pixel: 0\nis not above: 0",
            );
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.subgroups_gap = -1;
                },
                "graph.configuration.rows.subgroups_gap",
                "too low graph.configuration.rows.subgroups_gap: -1\nis not at least: 0",
            );
        });

        it("configures the line of a dendrogram only for a dendrogram", () => {
            assert_valid((graph) => {
                graph.configuration.rows.dendogram_size = 40;
                graph.configuration.rows.dendogram_line.style = null;
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.dendogram_line.style = null;
                },
                "graph.configuration.rows.dendogram_line",
                "can't specify heatmap graph.configuration.rows.dendogram_line.*\n" +
                    "without graph.configuration.rows.dendogram_size",
            );
        });
    });

    describe("of the colors", () => {
        it("requires a log for each entry along a log scale, at its path", () => {
            assert_valid((graph) => {
                graph.configuration.entries.colors.scale.log_base = "Log10Base";
                graph.configuration.entries.colors.scale.minimum = 1;
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.entries.colors.scale.log_base = "Log10Base";
                },
                "graph.data.entries.matrix[0, 0]",
                "too low (graph.data.entries.matrix[0, 0] + " +
                    "graph.configuration.entries.colors.scale.log_regularization): 0.0\nis not above: 0",
            );
        });
    });

    describe("of the sources of the sides", () => {
        it("accepts what each rule allows", () => {
            assert_valid((graph) => {
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
            });
            assert_valid((graph) => {
                graph.configuration.rows.linkage = "AverageLinkage";
                graph.configuration.rows.metric = "CosineMetric";
                graph.configuration.rows.dendogram_size = 40;
                graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
            });
            assert_valid((graph) => {
                graph.configuration.columns.tree_source = "ClusteredTree";
                graph.configuration.columns.groups_gap = 0;
                graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
                graph.data.columns.arrangement.subgroups.vector = ["c", "d", "c", "d"];
            });
            assert_valid((graph) => {
                graph.configuration.columns.subgroups_gap = 3;
                graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
                graph.data.columns.arrangement.subgroups.vector = ["c", "d", "c", "d"];
            });
            assert_valid((graph) => {
                graph.data.rows.arrangement.hclust = tree_of_three();
                graph.data.rows.arrangement.order_by.vector = new Float32Array([2, 0, 1]);
            });
            assert_valid((graph) => {
                graph.data.rows.arrangement.hclust = tree_of_three();
                graph.configuration.columns.tree_source = "SameTree";
            }, square_heatmap_graph());
            assert_valid((graph) => {
                graph.data.rows.entities.order = [2, 0, 1];
                graph.configuration.columns.order_source = "SameOrder";
            }, square_heatmap_graph());
        });

        it("rejects a same source of a side without a tree on the other side", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.order_source = "SameOrder";
                    graph.configuration.columns.dendogram_size = 40;
                },
                "graph.configuration.columns.tree_source",
                "can't specify heatmap graph.configuration.columns.tree_source: SameTree\nwithout a tree for the rows",
                square_heatmap_graph(),
            );
        });
    });
});

describe("side_places", () => {
    it("places the entries 1 unit apart, from 1, without gaps", () => {
        assert.deepEqual(side_places([2, 0, 1], null), {
            padded_order: [2, 0, 1],
            centers: { base: [1, 2, 3], rate: [0, 0, 0] },
            boundaries: { base: [0.5, 1.5, 2.5, 3.5], rate: [0, 0, 0, 0] },
        });
    });

    it("pads a blank entry for each gap, as wide as its pixels times the scalar", () => {
        const places = side_places([3, 2, 1, 0], [0, 5, 0, 3]);
        assert.deepEqual(places, {
            padded_order: [3, null, 2, 1, null, 0],
            centers: { base: [1, 2, 3, 4], rate: [0, 5, 5, 8] },
            boundaries: { base: [0.5, 1.5, 1.5, 2.5, 3.5, 3.5, 4.5], rate: [0, 0, 5, 5, 5, 8, 8] },
        });
        assert.deepEqual(affine_values_at(places.centers, 0.5), [1, 4.5, 5.5, 8]);
    });
});

// The typed array of each dtype of a Plotly binary array.
const BINARY_ARRAY_TYPES: Readonly<Record<string, new (buffer: ArrayBuffer) => ArrayLike<number>>> = {
    f4: Float32Array,
    f8: Float64Array,
    i1: Int8Array,
    u1: Uint8Array,
    i2: Int16Array,
    u2: Uint16Array,
    i4: Int32Array,
    u4: Uint32Array,
};

// The dtype, the numbers and the shape of a Plotly binary array.
function decoded_binary_array(binary_array: unknown): {
    readonly dtype: string;
    readonly values: number[];
    readonly shape: unknown;
} {
    const { dtype, bdata, shape } = binary_array as { dtype: string; bdata: string; shape: unknown };
    const array_type = BINARY_ARRAY_TYPES[dtype];
    assert.ok(array_type !== undefined, `unknown dtype: ${dtype}`);
    const bytes = Uint8Array.from(atob(bdata), (character) => character.charCodeAt(0));
    return { dtype, values: Array.from(new array_type(bytes.buffer)), shape };
}

// The numbers of a Plotly binary array of `f4` values, and its shape.
function decoded_cells(binary_array: unknown): { readonly values: number[]; readonly shape: unknown } {
    const { dtype, values, shape } = decoded_binary_array(binary_array);
    assert.equal(dtype, "f4");
    return { values, shape };
}

describe("the cells of a heatmap", () => {
    it("are given column by column, with a gap value in each blank row or column", () => {
        assert.deepEqual(
            padded_cells(
                [1, null, 0],
                [null, 0, 1],
                "",
                (row_index, column_index) => `${String(row_index)}${String(column_index)}`,
            ),
            [
                ["", "", ""],
                ["10", "", "00"],
                ["11", "", "01"],
            ],
        );
    });

    it("are Float32 values in a binary array, with NaN gaps", () => {
        const binary_array = binary_cells([
            [0.1, Number.NaN],
            [2, 3],
            [4, 5],
        ]);
        assert.deepEqual(decoded_cells(binary_array), {
            values: [Math.fround(0.1), Number.NaN, 2, 3, 4, 5],
            shape: "3,2",
        });
    });

    it("are values of the dtype of their typed array in a binary array, with 0 gaps for integers", () => {
        for (const [values, dtype] of [
            [new Float32Array(1), "f4"],
            [new Float64Array(1), "f8"],
            [new Int8Array(1), "i1"],
            [new Uint8Array(1), "u1"],
            [new Int16Array(1), "i2"],
            [new Uint16Array(1), "u2"],
            [new Int32Array(1), "i4"],
            [new Uint32Array(1), "u4"],
        ] as const) {
            assert.equal(binary_dtype(values), dtype);
        }
        assert.deepEqual(
            decoded_binary_array(
                binary_cells(
                    [
                        [-1, Number.NaN],
                        [2, 3],
                    ],
                    "i4",
                ),
            ),
            { dtype: "i4", values: [-1, 0, 2, 3], shape: "2,2" },
        );
        assert.deepEqual(decoded_binary_array(binary_cells([[0.1, Number.NaN]], "f8")), {
            dtype: "f8",
            values: [0.1, Number.NaN],
            shape: "1,2",
        });
    });
});

// The figure of a heatmap graph, laid out by a placement (by default, with each side in the order of its entries).
function heatmap_figure(
    graph: HeatmapGraph,
    placement: HeatmapGraphPlacement = entries_order_placement(graph),
): PlotlyFigure {
    return JSON.parse(JSON.stringify(graph_to_figure(graph, { placement }))) as PlotlyFigure;
}

// The heatmap trace of the figure of a heatmap graph.
function heatmap_trace(graph: HeatmapGraph): PlotlyObject {
    return heatmap_figure(graph).data[0] as PlotlyObject;
}

// A field of the layout of a figure, as a Plotly object.
function layout_object(figure: PlotlyFigure, field: string): PlotlyObject {
    return figure.layout[field] as PlotlyObject;
}

// The pixel patch of a path in the layout's `meta` of a figure.
function pixel_patch(figure: PlotlyFigure, path: string): PlotlyObject | undefined {
    const pixels = (layout_object(figure, "meta").some_graphs_pixels as { patches: PlotlyObject[] }).patches;
    return pixels.find((patch) => patch.path === path);
}

// A heatmap graph of the tests with the names of its rows and its columns.
function named_heatmap_graph(): HeatmapGraph {
    const graph = heatmap_graph();
    graph.data.rows.entities.names = ["X", "Y", "Z"];
    graph.data.columns.entities.names = ["A", "B", "C", "D"];
    return graph;
}

describe("graph_to_figure of a heatmap graph", () => {
    it("draws the entries as Float32 colors, column by column", () => {
        const trace = heatmap_trace(heatmap_graph());
        assert.equal(trace.transpose, true);
        assert.deepEqual(trace.x, [0.5, 1.5, 2.5, 3.5, 4.5]);
        assert.deepEqual(trace.y, [0.5, 1.5, 2.5, 3.5]);
        assert.deepEqual(decoded_cells(trace.z), {
            values: [0, 7, 8, 1, 6, 9, 2, 5, 10, 3, 4, 11],
            shape: "4,3",
        });

        const graph = heatmap_graph();
        graph.data.entries.matrix = new Matrix({ values: new Float64Array([0.1, 0.2, 0.3, 0.4]), rows: 2, columns: 2 });
        assert.deepEqual(decoded_cells(heatmap_trace(graph).z).values, [0.1, 0.3, 0.2, 0.4].map(Math.fround));
    });

    it("shows the first entry of each side at the end of its origin", () => {
        const graph = named_heatmap_graph();
        graph.configuration.origin = "HeatmapTopRight";
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "yaxis").ticktext, ["Z", "Y", "X"]);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["D", "C", "B", "A"]);
        assert.deepEqual(decoded_cells(figure.data[0]?.z).values.slice(0, 3), [11, 4, 3]);
        for (const [origin, rows_names, columns_names] of [
            ["HeatmapTopLeft", ["Z", "Y", "X"], ["A", "B", "C", "D"]],
            ["HeatmapBottomRight", ["X", "Y", "Z"], ["D", "C", "B", "A"]],
        ] as const) {
            graph.configuration.origin = origin;
            const origin_figure = heatmap_figure(graph);
            assert.deepEqual(layout_object(origin_figure, "yaxis").ticktext, rows_names);
            assert.deepEqual(layout_object(origin_figure, "xaxis").ticktext, columns_names);
        }
    });

    it("draws the rows and the columns the same way, each along its own axis", () => {
        const graph = named_heatmap_graph();
        graph.configuration.rows.title = "R";
        const flipped_graph = new HeatmapGraph({
            data: {
                entries: { matrix: [0, 1, 2, 3].map((column) => ENTRIES_ROWS.map((row) => row[column] as number)) },
                rows: { entities: { names: ["A", "B", "C", "D"] } },
                columns: { entities: { names: ["X", "Y", "Z"] } },
            },
            configuration: { columns: { title: "R" } },
        });
        const figure = heatmap_figure(graph);
        const flipped_figure = heatmap_figure(flipped_graph);
        for (const field of ["ticktext", "tickvals", "range", "title"]) {
            assert.deepEqual(layout_object(flipped_figure, "xaxis")[field], layout_object(figure, "yaxis")[field]);
            assert.deepEqual(layout_object(flipped_figure, "yaxis")[field], layout_object(figure, "xaxis")[field]);
        }
        assert.deepEqual(flipped_figure.data[0]?.x, figure.data[0]?.y);
        assert.deepEqual(flipped_figure.data[0]?.y, figure.data[0]?.x);
        assert.deepEqual(decoded_cells(flipped_figure.data[0]?.z), {
            values: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11],
            shape: "3,4",
        });
    });

    it("leaves a blank gap between the groups, which a shape covers", () => {
        const graph = heatmap_graph();
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        const figure = heatmap_figure(graph);
        // The plot is 700 - 2 * 10 pixels wide, and its 4 columns share what the gap of 5 pixels leaves of it.
        const units_per_pixel = 4 / (680 - 5);
        const gap = 5 * units_per_pixel;
        const trace = figure.data[0] as PlotlyObject;
        assert.deepEqual(trace.x, [0.5, 1.5, 2.5, 2.5 + gap, 3.5 + gap, 4.5 + gap]);
        const cells = decoded_cells(trace.z);
        assert.equal(cells.shape, "5,3");
        assert.deepEqual(cells.values.slice(6, 9), [Number.NaN, Number.NaN, Number.NaN]);
        assert.deepEqual(layout_object(figure, "xaxis").range, [0.5, 4.5 + gap]);
        assert.deepEqual(figure.layout.shapes, [
            {
                type: "rect",
                x0: 2.5,
                x1: 2.5 + gap,
                yref: "paper",
                y0: 0,
                y1: 1,
                fillcolor: "white",
                line: { width: 0 },
                layer: "above",
            },
        ]);
    });

    it("keeps the gaps their pixels when the plot is drawn at another size", () => {
        const graph = heatmap_graph();
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        const figure = heatmap_figure(graph);
        const pixels = layout_object(figure, "meta").some_graphs_pixels as PlotlyObject;
        assert.deepEqual(pixels.scalars, {
            columns: { axis: "x", entries: 4, gap_pixels: 5, part: [1, 0] },
            width: { axis: "x" },
            height: { axis: "y" },
        });
        assert.deepEqual(pixels.patches, [
            { trace: 0, path: "x", scalar: "columns", base: [0.5, 1.5, 2.5, 2.5, 3.5, 4.5], rate: [0, 0, 0, 5, 5, 5] },
            { path: "xaxis.range", scalar: "columns", base: [0.5, 4.5], rate: [0, 5] },
            { path: "shapes[0].x0", scalar: "columns", base: 2.5, rate: 0 },
            { path: "shapes[0].y0", scalar: "height", base: 0, rate: 0 },
            { path: "shapes[0].x1", scalar: "columns", base: 2.5, rate: 5 },
            { path: "shapes[0].y1", scalar: "height", base: 1, rate: 0 },
        ]);
    });

    it("alternates the names between the two sides of each axis, each with its own tick marks", () => {
        const graph = named_heatmap_graph();
        graph.configuration.rows.alternate_names = true;
        graph.configuration.columns.alternate_names = true;
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["A", "C"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1, 3]);
        assert.deepEqual(layout_object(figure, "yaxis").ticktext, ["X", "Z"]);
        const far_x_axis = layout_object(figure, "xaxis3");
        assert.deepEqual(far_x_axis.ticktext, ["B", "D"]);
        assert.deepEqual(far_x_axis.tickvals, [2, 4]);
        assert.equal(far_x_axis.side, "top");
        assert.equal(far_x_axis.ticks, "outside");
        assert.equal(far_x_axis.overlaying, "x");
        assert.equal(far_x_axis.matches, "x");
        assert.equal(far_x_axis.anchor, "y");
        const far_y_axis = layout_object(figure, "yaxis3");
        assert.deepEqual(far_y_axis.ticktext, ["Y"]);
        assert.equal(far_y_axis.side, "right");
        assert.equal(far_y_axis.ticks, "outside");
        assert.equal(far_y_axis.anchor, "x");
        assert.deepEqual(figure.data.slice(1), [
            { type: "scatter", yaxis: "y3", xaxis: "x", hoverinfo: "skip", showlegend: false },
            { type: "scatter", xaxis: "x3", yaxis: "y", hoverinfo: "skip", showlegend: false },
        ]);
    });

    it("holds the far names of the rows in the right margin, without a side panel", () => {
        const graph = named_heatmap_graph();
        graph.data.rows.entities.names = ["Xenon", "Yellowstone Park", "Zebra"];
        graph.configuration.rows.alternate_names = true;
        const margin = layout_object(heatmap_figure(graph), "margin");
        // The configured margin, then the far names beyond their gap of 5 pixels from the axis.
        assert.equal(margin.r, 10 + Math.ceil(text_width("Yellowstone Park") + 5));
    });

    it("has no far axis of names for a single shown entry", () => {
        const graph = new HeatmapGraph({
            data: {
                entries: { matrix: [[0, 1, 2, 3]] },
                rows: { entities: { names: ["Only"] } },
                columns: { entities: { names: ["A", "B", "C", "D"] } },
            },
            configuration: { rows: { alternate_names: true } },
        });
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "yaxis").ticktext, ["Only"]);
        assert.equal(figure.layout.yaxis3, undefined);
        assert.equal(figure.data.length, 1);
        assert.equal(layout_object(figure, "margin").r, 10);
    });

    it("moves the ticks of each axis of alternating names by their own positions", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.alternate_names = true;
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        const figure = heatmap_figure(graph);
        assert.deepEqual(pixel_patch(figure, "xaxis.tickvals"), {
            path: "xaxis.tickvals",
            scalar: "columns",
            base: [1, 3],
            rate: [0, 5],
        });
        assert.deepEqual(pixel_patch(figure, "xaxis3.tickvals"), {
            path: "xaxis3.tickvals",
            scalar: "columns",
            base: [2, 4],
            rate: [0, 5],
        });
    });

    it("draws the dendrogram of a side in the order its entries are shown, whatever the origin", () => {
        // The placement's tree of the columns merges the first 2, then each next column joins them.
        const graph = heatmap_graph();
        graph.configuration.columns.dendogram_size = 30;
        const heights = [0, 1, 1, 0, null, 1, 2, 2, 0, null, 2, 3, 3, 0, null];
        const figure = heatmap_figure(graph);
        assert.deepEqual(figure.data[1], {
            type: "scatter",
            x: [1, 1, 2, 2, null, 1.5, 1.5, 3, 3, null, 2.25, 2.25, 4, 4, null],
            y: heights,
            yaxis: "y2",
            mode: "lines",
            name: "",
            line: { color: "black" },
            showlegend: false,
            hoverinfo: "skip",
        });
        assert.deepEqual(layout_object(figure, "yaxis2").range, [0, 3]);

        graph.configuration.origin = "HeatmapBottomRight";
        const reversed_trace = heatmap_figure(graph).data[1] as PlotlyObject;
        assert.deepEqual(reversed_trace.x, [4, 4, 3, 3, null, 3.5, 3.5, 2, 2, null, 2.75, 2.75, 1, 1, null]);
        assert.deepEqual(reversed_trace.y, heights);
    });

    it("draws the dendrogram of the shown entries, of a single one too", () => {
        const graph = heatmap_graph();
        graph.configuration.columns.dendogram_size = 30;
        graph.data.columns.entities.mask = [true, false, true, true];
        assert.deepEqual((heatmap_figure(graph).data[1] as PlotlyObject).x, [1, 1, 2, 2, null, 1.5, 1.5, 3, 3, null]);

        graph.data.columns.entities.mask = [false, true, false, false];
        const figure = heatmap_figure(graph);
        const trace = figure.data[1] as PlotlyObject;
        assert.equal(trace.x, undefined);
        assert.equal(trace.y, undefined);
        assert.deepEqual(layout_object(figure, "yaxis2").range, [0, 1]);
    });

    it("ranges a flat dendrogram from its base", () => {
        const graph = heatmap_graph();
        graph.configuration.columns.dendogram_size = 30;
        const placement = entries_order_placement(graph);
        const tree = placement.columns.hclust;
        assert.ok(tree !== null);
        tree.heights = [0, 0, 0];
        assert.deepEqual(layout_object(heatmap_figure(graph, placement), "yaxis2").range, [0, 1]);
    });

    it("draws no line for a dendrogram without a style", () => {
        const graph = heatmap_graph();
        graph.configuration.rows.dendogram_size = 30;
        graph.configuration.rows.dendogram_line.style = "DashLine";
        graph.configuration.rows.dendogram_line.width = 2;
        assert.deepEqual((heatmap_figure(graph).data[1] as PlotlyObject).line, {
            width: 2,
            color: "black",
            dash: "dash",
        });
        graph.configuration.rows.dendogram_line.style = null;
        assert.deepEqual((heatmap_figure(graph).data[1] as PlotlyObject).line, { width: 0, color: "black" });
    });

    it("ranges the colors over the shown cells, unless the scale includes the hidden ones", () => {
        const graph = heatmap_graph();
        graph.data.rows.entities.mask = [true, true, false];
        graph.data.columns.entities.mask = [true, true, true, false];
        graph.configuration.entries.colors.scale.include_hidden = false;
        assert.deepEqual(layout_object(heatmap_figure(graph), "coloraxis"), { showscale: false, cmin: 0, cmax: 7 });
        graph.configuration.entries.colors.scale.include_hidden = true;
        assert.deepEqual(layout_object(heatmap_figure(graph), "coloraxis"), { showscale: false, cmin: 0, cmax: 11 });
    });

    it("holds the hovers of the rows, the columns and the cells, with blank gaps", () => {
        const graph = named_heatmap_graph();
        graph.configuration.rows.title = "R";
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        graph.data.cells.hover_lines = [
            new MatrixHoverTexts({ texts: ENTRIES_ROWS.map((row) => row.map((value) => `t${String(value)}`)) }),
        ];
        const trace = heatmap_trace(graph);
        assert.equal(trace.hoverinfo, "none");
        assert.equal(trace.hovertemplate, undefined);
        assert.deepEqual((trace.meta as PlotlyObject).some_graphs_hovers, {
            rows: ["R: X", "R: Y", "R: Z"],
            columns: ["A", "B", "", "C", "D"],
            cells: [
                {
                    texts: [
                        ["t0", "t7", "t8"],
                        ["t1", "t6", "t9"],
                        ["", "", ""],
                        ["t2", "t5", "t10"],
                        ["t3", "t4", "t11"],
                    ],
                },
            ],
            z_scale: { regularization: 0, percent: false },
        });
    });

    it("holds the values of a line of numbers, the colors for a line of the entries, and the texts of strings", () => {
        const graph = named_heatmap_graph();
        graph.data.rows.entities.mask = [true, false, true];
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        const entries = graph.data.entries.matrix;
        assert.ok(entries !== null);
        graph.data.cells.hover_lines = [
            new MatrixHoverValues({ values: entries, title: "V" }),
            new MatrixHoverValues({
                values: new Matrix({
                    values: new Float64Array([0, 3.5, 4, 0.5, 3, 4.5, 1, 2.5, 5, 1.5, 2, 5.5]),
                    rows: 3,
                    columns: 4,
                    layout: "column_major",
                }),
                title: "W",
                hover_format: new NumberFormat({ digits: 1 }),
            }),
            new MatrixHoverValues({
                values: new Matrix({ values: Int32Array.from(ENTRIES_ROWS.flat()), rows: 3, columns: 4 }),
            }),
            new MatrixHoverTexts({ texts: ENTRIES_ROWS.map((row) => row.map((value) => `t${String(value)}`)) }),
            new MatrixHoverValues({
                values: ENTRIES_ROWS.map((row) => row.map((value) => `s${String(value)}`)),
                title: "S",
            }),
            new MatrixHoverValues({ values: entries, hover_format: new NumberFormat({ digits: 2 }) }),
        ];
        const trace = heatmap_trace(graph);
        // Only the first line of the entries gives the fallback hover.
        assert.equal(trace.hovertemplate, "V: %{z:.3g}<extra></extra>");
        const hovers = (trace.meta as PlotlyObject).some_graphs_hovers as { cells: PlotlyObject[] };
        assert.deepEqual(
            hovers.cells.map((line) =>
                line.values === undefined ? line : { ...line, values: decoded_binary_array(line.values) },
            ),
            [
                { z: true, title: "V", format: { kind: "NumberFormat", sigdigits: 3, separated: true } },
                {
                    values: {
                        dtype: "f8",
                        values: [0, 4, 0.5, 4.5, Number.NaN, Number.NaN, 1, 5, 1.5, 5.5],
                        shape: "5,2",
                    },
                    title: "W",
                    format: { kind: "NumberFormat", digits: 1, separated: true },
                },
                { values: { dtype: "i4", values: [0, 8, 1, 9, 0, 0, 2, 10, 3, 11], shape: "5,2" } },
                {
                    texts: [
                        ["t0", "t8"],
                        ["t1", "t9"],
                        ["", ""],
                        ["t2", "t10"],
                        ["t3", "t11"],
                    ],
                },
                {
                    texts: [
                        ["S: s0", "S: s8"],
                        ["S: s1", "S: s9"],
                        ["", ""],
                        ["S: s2", "S: s10"],
                        ["S: s3", "S: s11"],
                    ],
                },
                { z: true, format: { kind: "NumberFormat", digits: 2, separated: true } },
            ],
        );
    });

    it("shows the value of the colors in the fallback hover of a line of the entries", () => {
        // The fallback hover template of a heatmap graph whose entries are a hover line of its cells, changed.
        function fallback_template(change: (graph: HeatmapGraph, line: MatrixHoverValues) => void): unknown {
            const graph = heatmap_graph();
            const matrix = graph.data.entries.matrix;
            assert.ok(matrix !== null);
            const line = new MatrixHoverValues({ values: matrix });
            graph.data.cells.hover_lines = [line];
            change(graph, line);
            return heatmap_trace(graph).hovertemplate;
        }
        assert.equal(
            fallback_template(() => undefined),
            "%{z:.3g}<extra></extra>",
        );
        assert.equal(
            fallback_template((_graph, line) => {
                line.title = "V";
                line.hover_format = new NumberFormat({ digits: 1 });
            }),
            "V: %{z:.1f}<extra></extra>",
        );
        assert.equal(
            fallback_template((graph) => {
                graph.configuration.entries.colors.scale.percent = true;
            }),
            "%{z:.3g}%<extra></extra>",
        );
        for (const [log_base, template] of [
            ["Log2Base", "<sub>2</sub>%{z:.2f}<extra></extra>"],
            ["Log10Base", "<sub>10</sub>%{z:.2f}<extra></extra>"],
        ] as const) {
            assert.equal(
                fallback_template((graph) => {
                    graph.configuration.entries.colors.scale.log_base = log_base;
                    graph.configuration.entries.colors.scale.log_regularization = 1;
                }),
                template,
            );
        }
        assert.equal(
            fallback_template((graph, line) => {
                const matrix = new Matrix({ values: new Int32Array([1, 2, 3, 4]), rows: 2, columns: 2 });
                graph.data.entries.matrix = matrix;
                line.values = new Matrix({ values: matrix.values, rows: 2, columns: 2 });
            }),
            "%{z}<extra></extra>",
        );
        assert.equal(
            fallback_template((_graph, line) => {
                line.values = ENTRIES_ROWS;
            }),
            undefined,
        );
    });
});
