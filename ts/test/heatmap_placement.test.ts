import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { place_heatmap } from "../src/render/heatmap_placement.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import {
    HeatmapGraph,
    type HeatmapGraphPlacement,
    type HeatmapLinkage,
    type SidePlacement,
    Tree,
} from "../src/schema/types.ts";
import { Matrix } from "../src/schema_support.ts";
import { graph_fixture_names, read_graph_input, read_graph_placement, wire_case_value } from "./parity_fixtures.ts";

// The most the height of a merge may differ from SomeGraphs.jl's, relative to it. SomeGraphs.jl's distances are up to
// about 6e-5 off, since they are computed in the form |a|^2 + |b|^2 - 2 a.b.
const HEIGHT_TOLERANCE = 1e-4;

// The fixtures whose placement differs from the one SomeGraphs.jl captured, with why.
const EXPECTED_DIFFERENCES: Readonly<Record<string, string>> = {
    "heatmap.subgroups.gaps":
        "The fixture was captured with Slanter's clamp of the Lance-Williams distances to the lesser of the 2 they " +
        "replace, which merges the farthest subgroups (S1 with S3, and S4 with S6). Our clustering keeps the exact " +
        "distances, as Slanter does since 7989314. Our order is then the order of SomeGraphs.jl 33e95415 with " +
        "Slanter 7989314. Its tree still differs in the group numbered 1: the Ward distances of S4 to S5 and of S5 " +
        "to S6 tie exactly (0.0009999275, squared, from either implementation's distances). Our tie rule merges the " +
        "subgroups whose lowest leaf is lowest (S4 with S5). Slanter's nearest-neighbour chain starts from the first " +
        "slot of the group, which holds S6, and keeps the first of equally near trees by slot, so it merges S5 " +
        "with S6.",
};

// The clusters of a tree: the leaves under each merge (sorted, as text), with the merge's height.
function tree_clusters(tree: Tree): Map<string, number> {
    const n_leaves = tree.order.length;
    const leaves_per_merge: number[][] = [];
    const clusters = new Map<string, number>();
    for (let merge = 0; merge < tree.lefts.length; merge += 1) {
        const leaves = [tree.lefts[merge] as number, tree.rights[merge] as number].flatMap((node) =>
            node < n_leaves ? [node] : (leaves_per_merge[node - n_leaves] as number[]),
        );
        leaves.sort((left, right) => left - right);
        leaves_per_merge.push(leaves);
        clusters.set(leaves.join(","), tree.heights[merge] as number);
    }
    return clusters;
}

// The first difference between the placement of a side and the captured one, or `null` if they are the same: the
// orders, and the trees as clusters with heights within the tolerance, and their linkages.
function side_difference(side: string, placed: SidePlacement, captured: SidePlacement): string | null {
    if (Array.from(placed.order).join(",") !== Array.from(captured.order).join(",")) {
        return `the ${side}' order ${Array.from(placed.order).join(",")} isn't ${Array.from(captured.order).join(",")}`;
    }
    if (placed.hclust === null || captured.hclust === null) {
        return placed.hclust === captured.hclust ? null : `the ${side} have a tree in only one placement`;
    }
    if (placed.hclust.linkage !== captured.hclust.linkage) {
        return `the ${side}' linkage ${placed.hclust.linkage} isn't ${captured.hclust.linkage}`;
    }
    const placed_clusters = tree_clusters(placed.hclust);
    for (const [cluster, height] of tree_clusters(captured.hclust)) {
        const placed_height = placed_clusters.get(cluster);
        if (placed_height === undefined) {
            return `the ${side}' tree has no cluster of ${cluster}`;
        }
        if (Math.abs(placed_height - height) > HEIGHT_TOLERANCE * Math.abs(height)) {
            return `the ${side}' cluster of ${cluster} is at ${String(placed_height)}, not ${String(height)}`;
        }
    }
    return null;
}

// The first difference between a placement and the captured one, or `null` if they are the same.
function placement_difference(placed: HeatmapGraphPlacement, captured: HeatmapGraphPlacement): string | null {
    return (
        side_difference("rows", placed.rows, captured.rows) ??
        side_difference("columns", placed.columns, captured.columns)
    );
}

describe("place_heatmap of the heatmap graphs of SomeGraphs.jl", () => {
    const names = graph_fixture_names().filter((name) => read_graph_input(name).type === "HeatmapGraph");

    it("has all the captured placements", () => {
        assert.equal(names.length, 75);
    });

    for (const name of names) {
        it(`places ${name} as SomeGraphs.jl did, unless listed`, async () => {
            const graph = wire_case_value(read_graph_input(name));
            assert.ok(graph instanceof HeatmapGraph);
            const difference = placement_difference(await place_heatmap(graph), read_graph_placement(name));
            if (EXPECTED_DIFFERENCES[name] === undefined) {
                assert.equal(difference, null);
            } else {
                assert.notEqual(difference, null);
            }
        });
    }

    it("lists only the fixtures", () => {
        for (const name of Object.keys(EXPECTED_DIFFERENCES)) {
            assert.ok(names.includes(name), name);
        }
    });
});

// The rows of the entries of the heatmaps of the tests: 4 rows by 3 columns, all positive.
const ENTRIES_ROWS = [
    [1, 2, 9],
    [2, 3, 8],
    [9, 8, 1],
    [8, 9, 2],
];

// A heatmap graph of the entries of the tests.
function heatmap_graph(): HeatmapGraph {
    return new HeatmapGraph({ data: { entries: { matrix: ENTRIES_ROWS } } });
}

// A square heatmap graph of 4 rows on a line, by 4 columns.
function square_heatmap_graph(): HeatmapGraph {
    return new HeatmapGraph({
        data: {
            entries: {
                matrix: [
                    [0, 1, 2, 3],
                    [1, 2, 3, 4],
                    [10, 11, 12, 13],
                    [11, 12, 13, 14],
                ],
            },
        },
    });
}

// A tree of the 4 rows of the square heatmap graph: the first 2 rows, the last 2 rows, then both, in the given order
// with each pair reversed.
function given_tree(): Tree {
    return new Tree({
        lefts: [1, 3, 4],
        rights: [0, 2, 5],
        heights: new Float64Array([0.1, 0.1, 0.30000000000000004]),
        sizes: [2, 2, 4],
        order: [1, 0, 3, 2],
        linkage: "single",
    });
}

// The arrays of a placement, for `assert.deepEqual`, since the classes keep their arrays in private fields.
function placement_arrays(placement: HeatmapGraphPlacement): unknown {
    const side_arrays = (side: SidePlacement): unknown => ({
        order: Array.from(side.order),
        hclust:
            side.hclust === null
                ? null
                : {
                      lefts: Array.from(side.hclust.lefts),
                      rights: Array.from(side.hclust.rights),
                      heights: Array.from(side.hclust.heights),
                      sizes: Array.from(side.hclust.sizes),
                      linkage: side.hclust.linkage,
                  },
    });
    return { rows: side_arrays(placement.rows), columns: side_arrays(placement.columns) };
}

describe("place_heatmap", () => {
    it("validates the graph first", async () => {
        const graph = heatmap_graph();
        graph.configuration.rows.dendogram_size = -1;
        await assert.rejects(place_heatmap(graph), InvalidGraphError);
    });

    it("names the linkage of a computed tree as Clustering.jl does", async () => {
        const names: Readonly<Record<HeatmapLinkage, string>> = {
            SingleLinkage: "single",
            AverageLinkage: "average",
            CompleteLinkage: "complete",
            WardLinkage: "ward",
            WardPreSquaredLinkage: "ward_presquared",
        };
        for (const [linkage, name] of Object.entries(names)) {
            const graph = heatmap_graph();
            graph.configuration.rows.tree_source = "ClusteredTree";
            graph.configuration.rows.linkage = linkage as HeatmapLinkage;
            graph.configuration.columns.tree_source = "OrderTree";
            assert.equal((await place_heatmap(graph)).rows.hclust?.linkage, name);
        }
        assert.equal((await place_heatmap(heatmap_graph())).columns.hclust, null);
    });

    it("keeps the heights and the linkage of a given tree, and of a copy of it", async () => {
        const graph = square_heatmap_graph();
        graph.data.rows.arrangement.hclust = given_tree();
        graph.configuration.columns.tree_source = "SameTree";
        graph.configuration.columns.order_source = "RCompatibleTreeReorder";
        const placement = await place_heatmap(graph);
        for (const side of ["rows", "columns"] as const) {
            const tree = placement[side].hclust;
            assert.ok(tree !== null);
            assert.deepEqual(tree.heights, new Float64Array([0.1, 0.1, 0.30000000000000004]));
            assert.equal(tree.linkage, "single");
        }
        assert.deepEqual(Array.from(placement.rows.order), [1, 0, 3, 2]);
        assert.deepEqual(Array.from(placement.columns.order), [0, 1, 2, 3]);
    });

    it("reorders the branches of a given tree by Gruvaeus and Wainer", async () => {
        const graph = square_heatmap_graph();
        graph.data.rows.arrangement.hclust = given_tree();
        graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
        // Reversing both pairs makes the rows 1 and 2, the nearest of the 4 choices, meet in the middle.
        const placement = await place_heatmap(graph);
        assert.deepEqual(Array.from(placement.rows.order), [0, 1, 2, 3]);
        assert.deepEqual(Array.from(placement.rows.hclust?.lefts ?? []), [0, 2, 4]);
    });

    it("leaves out the hidden entries which don't take part, and joins them last to the root", async () => {
        const masked = (is_hidden_included: boolean): HeatmapGraph => {
            const graph = heatmap_graph();
            graph.configuration.rows.tree_source = "ClusteredTree";
            graph.configuration.rows.include_hidden = is_hidden_included;
            graph.data.rows.entities.mask = [true, false, true, true];
            return graph;
        };
        const unmasked = heatmap_graph();
        unmasked.configuration.rows.tree_source = "ClusteredTree";
        assert.deepEqual(
            placement_arrays(await place_heatmap(masked(true))),
            placement_arrays(await place_heatmap(unmasked)),
        );
        const tree = (await place_heatmap(masked(false))).rows.hclust;
        assert.ok(tree !== null);
        assert.equal(tree.order[3], 1);
        assert.equal(tree.rights[2], 1);
        assert.equal(tree.lefts[2], 5);
        assert.equal(tree.heights[2], Math.max(tree.heights[0] as number, tree.heights[1] as number));
    });

    it("keeps a given order without a tree, whatever is hidden", async () => {
        const graph = heatmap_graph();
        graph.data.rows.entities.order = [2, 0, 3, 1];
        graph.data.rows.entities.mask = [false, true, true, true];
        graph.configuration.rows.include_hidden = false;
        assert.deepEqual(Array.from((await place_heatmap(graph)).rows.order), [2, 0, 3, 1]);
    });

    it("orders the entries by their order_by values, stably", async () => {
        const graph = heatmap_graph();
        graph.data.rows.arrangement.order_by.vector = new Float32Array([2, 1, 2, 0]);
        assert.deepEqual(Array.from((await place_heatmap(graph)).rows.order), [3, 1, 0, 2]);
    });

    it("places by the order of numbered groups, and by the identity of named groups", async () => {
        const grouped = (groups: Float32Array | string[]): HeatmapGraph => {
            const graph = heatmap_graph();
            graph.configuration.rows.tree_source = "ClusteredTree";
            graph.configuration.rows.groups_gap = 0;
            graph.data.rows.arrangement.groups.vector = groups;
            return graph;
        };
        const numbered = await place_heatmap(grouped(new Float32Array([1, 0, 1, 0])));
        assert.deepEqual(
            placement_arrays(await place_heatmap(grouped(new Float32Array([100, -5, 100, -5])))),
            placement_arrays(numbered),
        );
        assert.deepEqual(Array.from(numbered.rows.order).slice(0, 2).sort(), [1, 3]);
        assert.deepEqual(
            placement_arrays(await place_heatmap(grouped(["b", "a", "b", "a"]))),
            placement_arrays(await place_heatmap(grouped(["x", "y", "x", "y"]))),
        );
    });

    it("refuses a side to cluster which needs more memory than WebAssembly has", async () => {
        const n_rows = 32768;
        const graph = new HeatmapGraph({
            data: {
                entries: {
                    matrix: new Matrix({
                        values: Float32Array.from({ length: n_rows }, (_value, index) => index),
                        rows: n_rows,
                        columns: 1,
                    }),
                },
            },
        });
        graph.configuration.rows.tree_source = "ClusteredTree";
        await assert.rejects(place_heatmap(graph), (error: unknown) => {
            assert.ok(error instanceof InvalidGraphError);
            assert.equal(error.path, "graph.configuration.rows.tree_source");
            assert.match(
                error.message,
                new RegExp(
                    "^too many rows for heatmap graph.configuration.rows.tree_source: ClusteredTree\n" +
                        "32768 rows need \\d+ bytes of WebAssembly memory, more than 4294967296\n" +
                        "use a slanted or given order, or fewer rows$",
                ),
            );
            return true;
        });
    });

    it("places a slanted side of any size", async () => {
        const n_rows = 40000;
        const graph = new HeatmapGraph({
            data: {
                entries: {
                    matrix: new Matrix({
                        values: Float32Array.from({ length: 2 * n_rows }, (_value, index) => (index * 7) % 13),
                        rows: n_rows,
                        columns: 2,
                    }),
                },
            },
        });
        graph.configuration.rows.order_source = "SlantedOrder";
        const order = (await place_heatmap(graph)).rows.order;
        assert.equal(new Set(order).size, n_rows);
    });
});
