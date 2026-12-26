import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PlotlyFigure, PlotlyObject, TraceHover } from "../src/render/common.ts";
import { graph_to_figure, graph_to_labeled_figure, validate_graph } from "../src/render/graphs.ts";
import { affine_values_at, heatmap_cell_hover, padded_cells, side_places } from "../src/render/heatmaps.ts";
import { text_width } from "../src/render/text_widths.ts";
import { trace_uid } from "../src/render/utilities.ts";
import { EMPTY_CATEGORY_COLOR } from "../src/schema/constants.ts";
import {
    AnnotationData,
    AutomaticColors,
    HeatmapGraph,
    type HeatmapGraphPlacement,
    MatrixHoverTexts,
    MatrixHoverValues,
    NumberFormat,
    Tree,
    VectorHoverValues,
} from "../src/schema/types.ts";
import { InvalidGraphError, Matrix } from "../src/schema_support.ts";
import { json_figure } from "./figure_comparison.ts";
import { entries_order_placement } from "./parity_fixtures.ts";

// The rows of the entries of the heatmap graph of the tests.
const ENTRIES_ROWS = [
    [0, 1, 2, 3],
    [7, 6, 5, 4],
    [8, 9, 10, 11],
];

// A text of each entry of the heatmap graph of the tests, by its value, as rows.
function cells_texts(text_of: (value: number) => string): string[][] {
    return ENTRIES_ROWS.map((row) => row.map((value) => text_of(value)));
}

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

        it("requires positive font sizes of a side", () => {
            for (const field of ["title_font", "ticks_font", "annotations_font"] as const) {
                assert_invalid(
                    (graph) => {
                        graph.configuration.columns[field].size = 0;
                    },
                    `graph.configuration.columns.${field}.size`,
                    `too low graph.configuration.columns.${field}.size: 0\nis not above: 0`,
                );
            }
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
                graph.data.rows.arrangement.arrange_by = [[3], [1], [2]];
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

        it("rejects an include_hidden of a side which copies the other side, which takes the other side's", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.order_source = "SameOrder";
                    graph.configuration.columns.include_hidden = false;
                },
                "graph.configuration.columns.include_hidden",
                "can't specify heatmap graph.configuration.columns.include_hidden\n" +
                    "for graph.configuration.columns.order_source: SameOrder",
                square_heatmap_graph(),
            );
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.tree_source = "ClusteredTree";
                    graph.configuration.columns.tree_source = "SameTree";
                    graph.configuration.columns.include_hidden = false;
                },
                "graph.configuration.columns.include_hidden",
                "can't specify heatmap graph.configuration.columns.include_hidden\n" +
                    "for graph.configuration.columns.tree_source: SameTree",
                square_heatmap_graph(),
            );
            // The other side's include_hidden applies to both sides.
            assert_valid((graph) => {
                graph.configuration.columns.order_source = "SameOrder";
                graph.configuration.rows.include_hidden = false;
            }, square_heatmap_graph());
        });

        it("requires the values of a pre-squared slant to be at least 0, the first negative one row by row", () => {
            assert_valid((graph) => {
                graph.configuration.rows.order_source = "SlantedPreSquaredOrder";
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.order_source = "SlantedPreSquaredOrder";
                    graph.data.entries.matrix = [
                        [0, 1, 2, 3],
                        [7, 6, -5, 4],
                        [-8, 9, 10, 11],
                    ];
                },
                "graph.data.entries.matrix[1, 2]",
                "too low graph.data.entries.matrix[1, 2]: -5.0\nis not at least: 0\n" +
                    "when using graph.configuration.rows.order_source: SlantedPreSquaredOrder",
            );
            // The columns slant their own values, so the negative entries don't matter.
            assert_valid((graph) => {
                graph.configuration.columns.order_source = "SlantedPreSquaredOrder";
                graph.data.columns.arrangement.arrange_by = [[0, 1, 2, 3]];
                graph.data.entries.matrix = [
                    [0, 1, 2, 3],
                    [7, 6, -5, 4],
                    [-8, 9, 10, 11],
                ];
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.order_source = "SlantedPreSquaredOrder";
                    graph.data.columns.arrangement.arrange_by = [[0, 1, -2, 3]];
                },
                "graph.data.columns.arrangement.arrange_by[0, 2]",
                "too low graph.data.columns.arrangement.arrange_by[0, 2]: -2.0\nis not at least: 0\n" +
                    "when using graph.configuration.columns.order_source: SlantedPreSquaredOrder",
            );
        });

        it("requires a slant with the same order on the other side to slant the entries", () => {
            assert_valid((graph) => {
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.configuration.columns.order_source = "SameOrder";
            }, square_heatmap_graph());
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.order_source = "SlantedOrder";
                    graph.configuration.columns.order_source = "SameOrder";
                    graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
                },
                "graph.data.rows.arrangement.arrange_by",
                "can't specify heatmap graph.data.rows.arrangement.arrange_by\n" +
                    "for graph.configuration.rows.order_source: SlantedOrder\n" +
                    "with graph.configuration.columns.order_source: SameOrder",
                square_heatmap_graph(),
            );
        });

        it("rejects a slanted and a pre-squared slanted side which slant the same entries", () => {
            assert_valid((graph) => {
                graph.configuration.rows.order_source = "SlantedPreSquaredOrder";
                graph.configuration.columns.order_source = "SlantedPreSquaredOrder";
            });
            assert_valid((graph) => {
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.configuration.columns.order_source = "SlantedPreSquaredOrder";
                graph.data.columns.arrangement.arrange_by = [[0, 1, 2, 3]];
            });
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.order_source = "SlantedOrder";
                    graph.configuration.columns.order_source = "SlantedPreSquaredOrder";
                },
                "graph.configuration.rows.order_source",
                "can't specify heatmap graph.configuration.rows.order_source: SlantedOrder\n" +
                    "with graph.configuration.columns.order_source: SlantedPreSquaredOrder\n" +
                    "for the same graph.data.entries.matrix",
            );
        });

        it("allows a tree-reorder of a given or copied tree, by its metric and arrange_by", () => {
            assert_valid((graph) => {
                graph.data.rows.arrangement.hclust = tree_of_three();
                graph.data.rows.arrangement.arrange_by = [
                    [0, 1],
                    [1, 2],
                    [2, 0],
                ];
                graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
                graph.configuration.rows.metric = "CosineMetric";
            });
            assert_valid((graph) => {
                graph.data.rows.arrangement.hclust = tree_of_three();
                graph.configuration.rows.order_source = "BandedAntiRobinsonTreeReorder";
                graph.configuration.rows.metric = "ManhattanMetric";
            });
            assert_valid((graph) => {
                graph.data.rows.arrangement.hclust = tree_of_three();
                graph.configuration.columns.tree_source = "SameTree";
                graph.configuration.columns.order_source = "RCompatibleTreeReorder";
            }, square_heatmap_graph());
            assert_invalid(
                (graph) => {
                    graph.data.rows.arrangement.hclust = tree_of_three();
                    graph.configuration.rows.order_source = "RCompatibleTreeReorder";
                    graph.configuration.rows.metric = "CosineMetric";
                },
                "graph.configuration.rows.metric",
                "can't specify heatmap graph.configuration.rows.metric\n" +
                    "without graph.configuration.rows.tree_source: ClusteredTree or OrderTree\n" +
                    "or graph.configuration.rows.order_source: " +
                    "BandedAntiRobinsonTreeReorder or GruvaeusWainerTreeReorder",
            );
            assert_invalid(
                (graph) => {
                    graph.data.rows.arrangement.hclust = tree_of_three();
                    graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
                },
                "graph.data.rows.arrangement.arrange_by",
                "no effect for specified graph.data.rows.arrangement.arrange_by",
            );
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.tree_source = "OrderTree";
                    graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
                },
                "graph.configuration.rows.order_source",
                "can't specify heatmap graph.configuration.rows.order_source: GruvaeusWainerTreeReorder\n" +
                    "for graph.configuration.rows.tree_source: OrderTree",
            );
        });

        it("allows Ward's linkage with any metric", () => {
            assert_valid((graph) => {
                graph.configuration.rows.linkage = "WardLinkage";
                graph.configuration.rows.metric = "ManhattanMetric";
                graph.configuration.rows.dendogram_size = 40;
            });
        });

        it("rejects a copied tree built around a slant which follows the copying side", () => {
            // The rows' slant follows the final order of the columns, which copy the rows' tree.
            const slanted_rows = (graph: HeatmapGraph): void => {
                graph.configuration.rows.tree_source = "OrderTree";
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.configuration.columns.tree_source = "SameTree";
            };
            assert_invalid(
                (graph) => {
                    slanted_rows(graph);
                    graph.configuration.columns.order_source = "GivenOrder";
                    graph.data.columns.entities.order = [2, 0, 1];
                },
                "graph.configuration.columns.tree_source",
                "can't specify heatmap graph.configuration.columns.tree_source: SameTree\n" +
                    "with graph.configuration.columns.order_source: GivenOrder\n" +
                    "for graph.configuration.rows.tree_source: OrderTree\n" +
                    "with graph.configuration.rows.order_source: SlantedOrder",
                square_heatmap_graph(),
            );
            // A copied layout slants in the same mode, a joint slant follows nothing, and nor does a slant of an
            // arrange_by.
            assert_valid(slanted_rows, square_heatmap_graph());
            assert_valid((graph) => {
                slanted_rows(graph);
                graph.configuration.columns.order_source = "SlantedOrder";
            }, square_heatmap_graph());
            assert_valid((graph) => {
                slanted_rows(graph);
                graph.configuration.columns.order_source = "GruvaeusWainerTreeReorder";
                graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
            }, square_heatmap_graph());
            // A clustered tree is built before its slant, so a copy of it doesn't wait for the slant.
            assert_valid((graph) => {
                slanted_rows(graph);
                graph.configuration.rows.tree_source = "ClusteredTree";
                graph.configuration.columns.order_source = "GruvaeusWainerTreeReorder";
            }, square_heatmap_graph());
        });

        it("rejects the leaves of a copied tree as the order, when the copied side's slant follows that order", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.tree_source = "ClusteredTree";
                    graph.configuration.rows.order_source = "SlantedOrder";
                    graph.configuration.columns.tree_source = "SameTree";
                    graph.configuration.columns.order_source = "GivenTreeOrder";
                },
                "graph.configuration.columns.tree_source",
                "can't specify heatmap graph.configuration.columns.tree_source: SameTree\n" +
                    "with graph.configuration.columns.order_source: GivenTreeOrder\n" +
                    "for graph.configuration.rows.tree_source: ClusteredTree\n" +
                    "with graph.configuration.rows.order_source: SlantedOrder",
                square_heatmap_graph(),
            );
            // A slant of an arrange_by follows nothing.
            assert_valid((graph) => {
                graph.configuration.rows.tree_source = "ClusteredTree";
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.data.rows.arrangement.arrange_by = [[0], [1], [2]];
                graph.configuration.columns.tree_source = "SameTree";
                graph.configuration.columns.order_source = "GivenTreeOrder";
            }, square_heatmap_graph());
        });

        it("accepts a constant entry for the correlation, and an all-zero entry for the cosine", () => {
            assert_valid((graph) => {
                graph.data.entries.matrix = [
                    [0, 1, 0, 3],
                    [5, 5, 0, 5],
                    [8, 9, 0, 11],
                ];
                graph.configuration.rows.tree_source = "ClusteredTree";
                graph.configuration.rows.metric = "CorrelationMetric";
                graph.configuration.columns.tree_source = "ClusteredTree";
                graph.configuration.columns.metric = "CosineMetric";
            });
        });

        it("accepts numbered groups and subgroups with fractions, but requires them to be finite", () => {
            for (const field of ["groups", "subgroups"] as const) {
                const set_levels = (graph: HeatmapGraph, values: readonly number[]): void => {
                    graph.configuration.rows.groups_gap = 1;
                    graph.configuration.rows.subgroups_gap = 1;
                    graph.data.rows.arrangement.groups.vector = new Float32Array([1, 1, 2]);
                    graph.data.rows.arrangement.subgroups.vector = new Float32Array([1, 2, 2]);
                    graph.data.rows.arrangement[field].vector = new Float32Array(values);
                };
                assert_valid((graph) => {
                    set_levels(graph, [7.5, 8.25, 8.25]);
                });
                assert_invalid(
                    (graph) => {
                        set_levels(graph, [1, Number.NaN, 2]);
                    },
                    `graph.data.rows.arrangement.${field}.vector[1]`,
                    `non-finite graph.data.rows.arrangement.${field}.vector[1]: NaN`,
                );
            }
        });

        it("accepts groups and subgroups which only the tick labels show", () => {
            assert_valid((graph) => {
                graph.configuration.columns.groups_gap = 0;
                graph.configuration.columns.ticks_source = "GroupsTicks";
                graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
            });
            assert_valid((graph) => {
                graph.configuration.columns.groups_gap = 0;
                graph.configuration.columns.ticks_source = "SubgroupsTicks";
                graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
                graph.data.columns.arrangement.subgroups.vector = ["c", "d", "c", "d"];
            });
        });

        it("rejects subgroups which the labels of the groups don't show", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.groups_gap = 0;
                    graph.configuration.columns.ticks_source = "GroupsTicks";
                    graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
                    graph.data.columns.arrangement.subgroups.vector = ["c", "d", "c", "d"];
                },
                "graph.data.columns.arrangement.subgroups.vector",
                "no effect for specified graph.data.columns.arrangement.subgroups.vector",
            );
        });

        it("rejects the labels of groups or subgroups without them", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.ticks_source = "GroupsTicks";
                },
                "graph.configuration.columns.ticks_source",
                "can't specify heatmap graph.configuration.columns.ticks_source: GroupsTicks\n" +
                    "without graph.data.columns.arrangement.groups.vector",
            );
            assert_invalid(
                (graph) => {
                    graph.configuration.columns.ticks_source = "SubgroupsTicks";
                    graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
                },
                "graph.configuration.columns.ticks_source",
                "can't specify heatmap graph.configuration.columns.ticks_source: SubgroupsTicks\n" +
                    "without graph.data.columns.arrangement.subgroups.vector",
            );
        });

        it("rejects the labels of groups without the tick labels", () => {
            assert_invalid(
                (graph) => {
                    graph.configuration.rows.show_ticks = false;
                    graph.configuration.rows.ticks_source = "GroupsTicks";
                    graph.data.rows.arrangement.groups.vector = ["a", "a", "b"];
                },
                "graph.configuration.rows.ticks_source",
                "can't specify graph.configuration.rows.ticks_source: GroupsTicks " +
                    "w/o graph.configuration.rows.show_ticks",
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

describe("the cells of a heatmap", () => {
    it("are Float32 rows, with NaN in each blank row or column", () => {
        const rows = padded_cells(
            [1, null, 0],
            [null, 0, 1],
            (row_index, column_index) => row_index + column_index / 10,
        );
        assert.ok(rows.every((row) => row instanceof Float32Array));
        assert.deepEqual(
            rows.map((row) => Array.from(row)),
            [
                [Number.NaN, 1, Math.fround(1.1)],
                [Number.NaN, Number.NaN, Number.NaN],
                [Number.NaN, 0, Math.fround(0.1)],
            ],
        );
    });
});

// The figure of a heatmap graph, laid out by a placement (by default, with each side in the order of its entries), as
// JSON holds it. Each row of its `z` is a plain array, with `null` in the gaps.
function heatmap_figure(
    graph: HeatmapGraph,
    placement: HeatmapGraphPlacement = entries_order_placement(graph),
): PlotlyFigure {
    return json_figure(graph_to_figure(graph, { placement }).figure) as PlotlyFigure;
}

// The heatmap trace of the figure of a heatmap graph.
function heatmap_trace(graph: HeatmapGraph): PlotlyObject {
    return heatmap_figure(graph).data[0] as PlotlyObject;
}

// A field of the layout of a figure, as a Plotly object.
function layout_object(figure: PlotlyFigure, field: string): PlotlyObject {
    return figure.layout[field] as PlotlyObject;
}

// A heatmap graph of the tests with the names of its rows and its columns.
function named_heatmap_graph(): HeatmapGraph {
    const graph = heatmap_graph();
    graph.data.rows.entities.names = ["X", "Y", "Z"];
    graph.data.columns.entities.names = ["A", "B", "C", "D"];
    return graph;
}

describe("graph_to_figure of a heatmap graph", () => {
    it("draws the entries as rows of Float32 colors", () => {
        const trace = heatmap_trace(heatmap_graph());
        assert.equal(trace.transpose, undefined);
        assert.deepEqual(trace.x, [0.5, 1.5, 2.5, 3.5, 4.5]);
        assert.deepEqual(trace.y, [0.5, 1.5, 2.5, 3.5]);
        assert.deepEqual(trace.z, ENTRIES_ROWS);

        const graph = heatmap_graph();
        graph.data.entries.matrix = new Matrix({ values: new Float64Array([0.1, 0.2, 0.3, 0.4]), rows: 2, columns: 2 });
        const rows = (
            graph_to_figure(graph, { placement: entries_order_placement(graph) }).figure.data[0] as PlotlyObject
        ).z;
        assert.ok(Array.isArray(rows) && rows.every((row) => row instanceof Float32Array));
        assert.deepEqual(
            rows.map((row) => Array.from(row)),
            [
                [0.1, 0.2],
                [0.3, 0.4],
            ].map((row) => row.map(Math.fround)),
        );
    });

    it("shows the first entry of each side at the end of its origin", () => {
        const graph = named_heatmap_graph();
        graph.configuration.origin = "HeatmapTopRight";
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "yaxis").ticktext, ["Z", "Y", "X"]);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["D", "C", "B", "A"]);
        assert.deepEqual(figure.data[0]?.z, [
            [11, 10, 9, 8],
            [4, 5, 6, 7],
            [3, 2, 1, 0],
        ]);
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
        assert.deepEqual(flipped_figure.data[0]?.z, [
            [0, 7, 8],
            [1, 6, 9],
            [2, 5, 10],
            [3, 4, 11],
        ]);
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
        assert.deepEqual(trace.z, [
            [0, 1, null, 2, 3],
            [7, 6, null, 5, 4],
            [8, 9, null, 10, 11],
        ]);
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

    it("keeps the gaps their pixels at another size of the figure", () => {
        const graph = heatmap_graph();
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        graph.configuration.figure.size.width = 1000;
        const figure = heatmap_figure(graph);
        // The plot is 1000 - 2 * 10 pixels wide, and its 4 columns share what the gap of 5 pixels leaves of it.
        const gap = 5 * (4 / (980 - 5));
        assert.deepEqual((figure.data[0] as PlotlyObject).x, [0.5, 1.5, 2.5, 2.5 + gap, 3.5 + gap, 4.5 + gap]);
        assert.deepEqual(layout_object(figure, "xaxis").range, [0.5, 4.5 + gap]);
        const [shape] = figure.layout.shapes as PlotlyObject[];
        assert.deepEqual([shape?.x0, shape?.x1], [2.5, 2.5 + gap]);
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
            {
                type: "scatter",
                uid: trace_uid("Far names", "rows", null),
                yaxis: "y3",
                xaxis: "x",
                hoverinfo: "skip",
                showlegend: false,
            },
            {
                type: "scatter",
                uid: trace_uid("Far names", "columns", null),
                xaxis: "x3",
                yaxis: "y",
                hoverinfo: "skip",
                showlegend: false,
            },
        ]);
    });

    it("holds the far names of the rows in the right margin, without a side panel", () => {
        const graph = named_heatmap_graph();
        graph.data.rows.entities.names = ["Xenon", "Yellowstone Park", "Zebra"];
        graph.configuration.rows.alternate_names = true;
        const margin = layout_object(heatmap_figure(graph), "margin");
        // The configured margin, then the far names beyond their gap of 5 pixels from the axis.
        const font_family = graph.configuration.figure.font_family;
        const ticks_font = graph.configuration.rows.ticks_font;
        assert.equal(margin.r, 10 + Math.ceil(text_width("Yellowstone Park", ticks_font, font_family) + 5));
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
        const boundaries = (figure.data[0] as PlotlyObject).x as number[];
        const gap = (boundaries[3] as number) - (boundaries[2] as number);
        assert.ok(gap > 0);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1, 3 + gap]);
        assert.deepEqual(layout_object(figure, "xaxis3").tickvals, [2, 4 + gap]);
    });

    it("labels each group at the middle of its entries, and keeps the names in the hover", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.ticks_source = "GroupsTicks";
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["a", "b"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1.5, 3.5]);
        assert.deepEqual(layout_object(figure, "yaxis").ticktext, ["X", "Y", "Z"]);
        assert.equal(heatmap_cell_hover(graph, entries_order_placement(graph), 0, 0), "X<br>A");
    });

    it("labels each run of a group which a given order splits", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.ticks_source = "GroupsTicks";
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        graph.data.columns.entities.order = [0, 2, 1, 3];
        const placement = entries_order_placement(graph);
        placement.columns.order = Int32Array.from([0, 2, 1, 3]);
        const figure = heatmap_figure(graph, placement);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["a", "b", "a", "b"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1, 2, 3, 4]);
    });

    it("labels each run of a subgroup, which ends where the run of its group ends", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.ticks_source = "SubgroupsTicks";
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        graph.data.columns.arrangement.subgroups.vector = ["c", "c", "c", "d"];
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["c", "c", "d"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1.5, 3, 4]);
    });

    it("labels numbered groups by their numbers, without the groups whose entries are all hidden", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.ticks_source = "GroupsTicks";
        graph.data.columns.arrangement.groups.vector = new Float32Array([1, 1, 2, 2]);
        graph.data.columns.entities.mask = [true, true, false, false];
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["1"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1.5]);
    });

    it("labels numbered groups with fractions by the shortest text of their type, and whole ones as integers", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.ticks_source = "GroupsTicks";
        graph.data.columns.arrangement.groups.vector = new Float32Array([7.1, 7.1, 8.25, 2]);
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["7.1", "8.25", "2"]);
    });

    it("alternates the labels of the subgroups between the two sides of the axis", () => {
        const graph = named_heatmap_graph();
        graph.configuration.columns.groups_gap = 0;
        graph.configuration.columns.alternate_names = true;
        graph.configuration.columns.ticks_source = "SubgroupsTicks";
        graph.data.columns.arrangement.groups.vector = ["a", "a", "a", "a"];
        graph.data.columns.arrangement.subgroups.vector = ["c", "d", "e", "f"];
        const figure = heatmap_figure(graph);
        assert.deepEqual(layout_object(figure, "xaxis").ticktext, ["c", "e"]);
        assert.deepEqual(layout_object(figure, "xaxis").tickvals, [1, 3]);
        assert.deepEqual(layout_object(figure, "xaxis3").ticktext, ["d", "f"]);
        assert.deepEqual(layout_object(figure, "xaxis3").tickvals, [2, 4]);
    });

    it("draws the dendrogram of a side in the order its entries are shown, whatever the origin", () => {
        // The placement's tree of the columns merges the first 2, then each next column joins them.
        const graph = heatmap_graph();
        graph.configuration.columns.dendogram_size = 30;
        const heights = [0, 1, 1, 0, null, 1, 2, 2, 0, null, 2, 3, 3, 0, null];
        const figure = heatmap_figure(graph);
        assert.deepEqual(figure.data[1], {
            type: "scatter",
            uid: trace_uid("Dendrogram", "columns", null),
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

    it("caps the colors at the range of the scale, and keeps each cell's value", () => {
        const graph = heatmap_graph();
        graph.configuration.entries.colors.scale.minimum = 2;
        graph.configuration.entries.colors.scale.maximum = 8;
        assert.deepEqual(layout_object(heatmap_figure(graph), "coloraxis"), { showscale: false, cmin: 2, cmax: 8 });
        assert.deepEqual(heatmap_trace(graph).z, ENTRIES_ROWS);
    });

    it("draws the names of the columns beyond the last of their annotations", () => {
        const graph = named_heatmap_graph();
        graph.data.columns.annotations = [
            new AnnotationData({ values: { vector: new Float32Array([1, 2, 3, 4]) } }),
            new AnnotationData({ values: { vector: new Float32Array([4, 3, 2, 1]) } }),
        ];
        const layout = heatmap_figure(graph).layout;
        const names_axis = layout.xaxis as PlotlyObject;
        assert.deepEqual(names_axis.ticktext, ["A", "B", "C", "D"]);
        // The names are anchored to the annotation at the bottom of the stack, which is below every other axis.
        const anchor = names_axis.anchor as string;
        const bottom = (axis: string): number => ((layout[axis] as PlotlyObject).domain as [number, number])[0];
        const y_axes = Object.keys(layout).filter(
            (field) => /^yaxis\d*$/.test(field) && (layout[field] as PlotlyObject).domain !== undefined,
        );
        const anchor_axis = `yaxis${anchor.slice(1)}`;
        assert.ok(y_axes.includes(anchor_axis));
        assert.equal(bottom(anchor_axis), Math.min(...y_axes.map(bottom)));
        assert.ok(y_axes.filter((axis) => bottom(axis) === bottom(anchor_axis)).length === 1);
    });

    it("draws no hover label for the cells, whose hovers the page shows", () => {
        const graph = named_heatmap_graph();
        graph.data.cells.hover_lines = [new MatrixHoverTexts({ texts: cells_texts((value) => `t${String(value)}`) })];
        const figure = heatmap_figure(graph);
        const trace = figure.data[0] as PlotlyObject;
        assert.equal(trace.hoverinfo, "none");
        assert.equal(trace.hovertemplate, undefined);
        assert.equal(trace.text, undefined);
        assert.equal(trace.meta, undefined);
        assert.equal(figure.layout.meta, undefined);
    });

    it("draws the annotation entries of the empty value of automatic colors in its color, with hovers", () => {
        // The colors and the hover texts of the entries of an annotation of the rows, of some values.
        const drawn_of = (values: string[]): [unknown[], unknown[]] => {
            const graph = named_heatmap_graph();
            const annotation = new AnnotationData({ values: { vector: values } });
            annotation.colors.palette = new AutomaticColors();
            graph.data.rows.annotations = [annotation];
            const hover_per_trace = new Map<number, TraceHover>();
            const placement = entries_order_placement(graph);
            const figure = graph_to_labeled_figure(graph, { placement }, null, hover_per_trace).figure;
            const trace_index = figure.data.length - 1;
            const colors = (figure.data[trace_index]?.marker as { color: unknown[] }).color;
            return [colors, colors.map((_color, entry_index) => hover_per_trace.get(trace_index)?.(entry_index).text)];
        };
        // Both have the same non-empty values, so the same automatic colors. The empty value takes none of them.
        const [colors, hovers] = drawn_of(["yes", "no", "no"]);
        assert.deepEqual(drawn_of(["yes", "", "no"]), [[colors[0], EMPTY_CATEGORY_COLOR, colors[2]], hovers]);
    });
});

describe("heatmap_cell_hover", () => {
    // The hover of the cell of a (0-based) row and column of the heatmap trace's `z`, of a graph laid out with each
    // side in the order of its entries.
    function cell_hover(graph: HeatmapGraph, row: number, column: number): string {
        return heatmap_cell_hover(graph, entries_order_placement(graph), row, column);
    }

    it("joins the cell's lines, then its row's hover, then its column's hover, each titled", () => {
        const graph = named_heatmap_graph();
        assert.equal(cell_hover(heatmap_graph(), 0, 0), "");
        assert.equal(cell_hover(graph, 2, 3), "Z<br>D");
        graph.configuration.rows.title = "R";
        graph.configuration.columns.title = "C";
        graph.data.cells.hover_lines = [new MatrixHoverTexts({ texts: cells_texts((value) => `t${String(value)}`) })];
        assert.equal(cell_hover(graph, 2, 3), "t11<br>R: Z<br>C: D");
        graph.data.rows.entities.names = null;
        assert.equal(cell_hover(graph, 1, 0), "t7<br>C: A");
    });

    it("gives an empty hover in a gap, and skips the hidden entries", () => {
        const graph = named_heatmap_graph();
        graph.data.rows.entities.mask = [true, false, true];
        graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
        graph.data.cells.hover_lines = [new MatrixHoverTexts({ texts: cells_texts((value) => `t${String(value)}`) })];
        assert.equal(cell_hover(graph, 1, 1), "t9<br>Z<br>B");
        assert.equal(cell_hover(graph, 1, 2), "");
        assert.equal(cell_hover(graph, 1, 3), "t10<br>Z<br>C");
    });

    it("shows a value of a line as the line's values are shown, whatever the scale of the colors", () => {
        const graph = heatmap_graph();
        const entries = graph.data.entries.matrix;
        assert.ok(entries !== null);
        graph.data.cells.hover_lines = [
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
            new MatrixHoverValues({ values: cells_texts((value) => `s${String(value)}`), title: "S" }),
            new MatrixHoverValues({ values: entries, title: "V" }),
        ];
        const hover = "W: 2.5<br>5<br>S: s5<br>V: 5";
        assert.equal(cell_hover(graph, 1, 2), hover);
        graph.configuration.entries.colors.scale.log_base = "Log2Base";
        graph.configuration.entries.colors.scale.log_regularization = 1;
        graph.configuration.entries.colors.scale.percent = true;
        assert.equal(cell_hover(graph, 1, 2), hover);
    });

    it("skips a line which the hover already has, and an empty line", () => {
        const graph = heatmap_graph();
        graph.data.cells.hover_lines = [
            new MatrixHoverTexts({ texts: cells_texts(() => "a") }),
            new MatrixHoverTexts({ texts: cells_texts(() => "") }),
            new MatrixHoverTexts({ texts: cells_texts(() => "a") }),
            new MatrixHoverTexts({ texts: cells_texts(() => "b<br>a") }),
        ];
        assert.equal(cell_hover(graph, 0, 0), "a<br>b");
    });

    it("rejects a position outside the heatmap trace", () => {
        const graph = heatmap_graph();
        assert.throws(() => cell_hover(graph, 3, 0), new Error("no position 3 in the 3 rows of the heatmap trace"));
        assert.throws(
            () => cell_hover(graph, 0, -1),
            new Error("no position -1 in the 4 columns of the heatmap trace"),
        );
    });
});
