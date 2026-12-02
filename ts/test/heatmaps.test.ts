import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validate_graph } from "../src/render/graphs.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    AnnotationData,
    HeatmapGraph,
    MatrixHoverValues,
    NumberFormat,
    Tree,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { Matrix } from "../src/schema_support.ts";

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
