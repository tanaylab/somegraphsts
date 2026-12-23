import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    place_heatmap_arrays,
    place_heatmap_dependent_side_arrays,
    place_heatmap_side_arrays,
    type SidePlacementArrays,
} from "../src/numerics.ts";
import { type HeatmapPlacers, place_heatmap, place_heatmap_using } from "../src/render/heatmap_placement.ts";
import {
    HeatmapGraph,
    type HeatmapGraphPlacement,
    type HeatmapLinkage,
    type LogBase,
    type SidePlacement,
    Tree,
} from "../src/schema/types.ts";
import { InvalidGraphError, Matrix } from "../src/schema_support.ts";
import {
    graph_fixture_names,
    PLACEMENT_FIXTURES,
    read_graph_input,
    read_graph_placement,
    read_placement_input,
    wire_case_value,
} from "./parity_fixtures.ts";
import { inline_wire_value } from "./puts_and_copies_cases.ts";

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

// The first difference between the placement of a side and the recorded one, or `null` if they are the same: the
// orders, and the trees as clusters with their heights, and their linkages.
function side_difference(side: string, placed: SidePlacement, recorded: SidePlacement): string | null {
    return order_difference(side, placed, recorded) ?? tree_difference(side, placed, recorded);
}

// The difference between the order of a side and the recorded one, or `null` if they are the same.
function order_difference(side: string, placed: SidePlacement, recorded: SidePlacement): string | null {
    if (Array.from(placed.order).join(",") === Array.from(recorded.order).join(",")) {
        return null;
    }
    return `the ${side}' order ${Array.from(placed.order).join(",")} isn't ${Array.from(recorded.order).join(",")}`;
}

// The first difference between the tree of a side and the recorded one, or `null` if they are the same: as clusters
// with their heights, and their linkages. The orders of the trees aren't compared.
function tree_difference(side: string, placed: SidePlacement, recorded: SidePlacement): string | null {
    if (placed.hclust === null || recorded.hclust === null) {
        return placed.hclust === recorded.hclust ? null : `the ${side} have a tree in only one placement`;
    }
    if (placed.hclust.linkage !== recorded.hclust.linkage) {
        return `the ${side}' linkage ${placed.hclust.linkage} isn't ${recorded.hclust.linkage}`;
    }
    const placed_clusters = tree_clusters(placed.hclust);
    for (const [cluster, height] of tree_clusters(recorded.hclust)) {
        const placed_height = placed_clusters.get(cluster);
        if (placed_height === undefined) {
            return `the ${side}' tree has no cluster of ${cluster}`;
        }
        if (placed_height !== height) {
            return `the ${side}' cluster of ${cluster} is at ${String(placed_height)}, not ${String(height)}`;
        }
    }
    return null;
}

// Check that a placement is the recorded one of a fixture.
function assert_recorded_placement(placed: HeatmapGraphPlacement, name: string, directory?: string): void {
    assert.deepEqual(inline_wire_value(placed), read_placement_input(name, directory).value);
}

describe("place_heatmap of the heatmap graphs of the parity fixtures", () => {
    const names = graph_fixture_names().filter((name) => read_graph_input(name).type === "HeatmapGraph");

    it("has all the recorded placements", () => {
        assert.equal(names.length, 94);
    });

    for (const name of names) {
        it(`places ${name} as recorded`, async () => {
            const graph = wire_case_value(read_graph_input(name));
            assert.ok(graph instanceof HeatmapGraph);
            assert_recorded_placement(await place_heatmap(graph), name);
        });
    }
});

// A tree with each merge's children swapped, so its order is reversed.
function flipped_tree(tree: Tree): Tree {
    return new Tree({
        lefts: tree.rights,
        rights: tree.lefts,
        heights: tree.heights,
        sizes: tree.sizes,
        order: Array.from(tree.order).reverse(),
        linkage: tree.linkage,
    });
}

describe("place_heatmap of the placement cases", () => {
    const names = graph_fixture_names(PLACEMENT_FIXTURES);

    it("has all the recorded placements", () => {
        assert.equal(names.length, 52);
    });

    for (const name of names) {
        it(`places ${name} as recorded`, async () => {
            const graph = wire_case_value(read_graph_input(name, PLACEMENT_FIXTURES));
            assert.ok(graph instanceof HeatmapGraph);
            assert_recorded_placement(await place_heatmap(graph), name, PLACEMENT_FIXTURES);
        });
    }

    for (const name of names.filter((name) => name.startsWith("placement.linkage."))) {
        it(`orders a given tree of ${name} as R does, whatever its orientation`, async () => {
            const graph = wire_case_value(read_graph_input(name, PLACEMENT_FIXTURES));
            assert.ok(graph instanceof HeatmapGraph);
            const recorded = read_graph_placement(name, PLACEMENT_FIXTURES);
            assert.ok(recorded.rows.hclust !== null);
            graph.data.rows.arrangement.hclust = flipped_tree(recorded.rows.hclust);
            graph.configuration.rows.tree_source = null;
            graph.configuration.rows.linkage = null;
            graph.configuration.rows.metric = null;
            const placed = await place_heatmap(graph);
            assert.equal(side_difference("rows", placed.rows, recorded.rows), null);
        });
    }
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

    it("copies the final tree of the other side, after it reordered its branches", async () => {
        // The given tree is built as [1, 0, 3, 2]. Gruvaeus-Wainer reorders it to [0, 1, 2, 3], and the given order
        // reorders it toward [3, 2, 1, 0].
        for (const [change, final_order] of [
            [
                (graph: HeatmapGraph): void => {
                    graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
                },
                [0, 1, 2, 3],
            ],
            [
                (graph: HeatmapGraph): void => {
                    graph.data.rows.entities.order = [3, 2, 1, 0];
                },
                [3, 2, 1, 0],
            ],
        ] as const) {
            const graph = square_heatmap_graph();
            graph.data.rows.arrangement.hclust = given_tree();
            change(graph);
            graph.configuration.columns.tree_source = "SameTree";
            graph.configuration.columns.order_source = "GivenTreeOrder";
            const placement = await place_heatmap(graph);
            assert.deepEqual(Array.from(placement.rows.order), final_order);
            assert.deepEqual(Array.from(placement.columns.order), final_order);
            assert.deepEqual(placement.columns.hclust?.lefts, placement.rows.hclust?.lefts);
            assert.deepEqual(placement.columns.hclust?.rights, placement.rows.hclust?.rights);
        }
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

    it("keeps all the entries of a given tree whose side copies a side without its hidden entries", async () => {
        // The rows 0 and 1, then 2, then 3, so no two branches tie toward any target.
        const chain_tree = (): Tree =>
            new Tree({
                lefts: [0, 4, 5],
                rights: [1, 2, 3],
                heights: new Float64Array([0.1, 0.2, 0.30000000000000004]),
                sizes: [2, 3, 4],
                order: [0, 1, 2, 3],
                linkage: "single",
            });
        const masked = (is_hidden_included: boolean, columns_tree_source: "ClusteredTree" | null): HeatmapGraph => {
            const graph = square_heatmap_graph();
            graph.data.rows.arrangement.hclust = chain_tree();
            graph.configuration.rows.order_source = "SameOrder";
            graph.configuration.columns.tree_source = columns_tree_source;
            graph.data.columns.entities.mask = [true, true, false, true];
            graph.configuration.columns.include_hidden = is_hidden_included;
            return graph;
        };
        // The columns' own order isn't moved by hiding.
        assert.deepEqual(
            placement_arrays(await place_heatmap(masked(false, null))),
            placement_arrays(await place_heatmap(masked(true, null))),
        );
        // The hidden column comes last in the clustered order, and the given tree of all the rows is ordered toward it.
        const placement = await place_heatmap(masked(false, "ClusteredTree"));
        assert.deepEqual(Array.from(placement.columns.order), [3, 1, 0, 2]);
        assert.deepEqual(Array.from(placement.rows.order), [3, 1, 0, 2]);
        const tree = placement.rows.hclust;
        assert.ok(tree !== null);
        assert.deepEqual(tree_clusters(tree), tree_clusters(chain_tree()));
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

    // Slanter's cases of numbered levels in its Gruvaeus-Wainer order, with each point a row. Two named groups with the
    // numbered subgroups 1 to 3 may be swapped, but each keeps its order when flipped, so the nearest ends 10 and 2
    // meet. Numbered groups keep their order, but each may be flipped, so 0 and -1 meet. So may named groups.
    it("keeps the numbered levels in a Gruvaeus-Wainer order, as Slanter does", async () => {
        const rows_order = async (
            points: number[],
            groups: Float32Array | string[],
            subgroups: Float32Array | null,
        ): Promise<number[]> => {
            const graph = new HeatmapGraph({ data: { entries: { matrix: points.map((point) => [point]) } } });
            graph.configuration.rows.tree_source = "ClusteredTree";
            graph.data.rows.arrangement.groups.vector = groups;
            graph.data.rows.arrangement.subgroups.vector = subgroups;
            return Array.from((await place_heatmap(graph)).rows.order);
        };
        const named_groups = ["A", "A", "A", "B", "B", "B"];
        const subgroups = new Float32Array([1, 2, 3, 1, 2, 3]);
        assert.deepEqual(await rows_order([2, 1, 0, 12, 11, 10], named_groups, subgroups), [3, 4, 5, 0, 1, 2]);
        assert.deepEqual(await rows_order([0, 1, 2, 10, 11, 12], named_groups, subgroups), [0, 1, 2, 3, 4, 5]);
        assert.deepEqual(await rows_order([0, 10, -1, 20], new Float32Array([1, 1, 2, 2]), null), [1, 0, 2, 3]);
        assert.deepEqual(await rows_order([0, 10, -1, 20], ["A", "A", "B", "B"], null), [1, 0, 2, 3]);
    });

    it("clusters the constant rows of a correlation together, at the height 0", async () => {
        const graph = new HeatmapGraph({
            data: {
                entries: {
                    matrix: [
                        [1, 2, 3, 4],
                        [5, 5, 5, 5],
                        [4, 1, 3, 2],
                        [0, 0, 0, 0],
                        [2, 4, 1, 3],
                        [-2, -2, -2, -2],
                    ],
                },
            },
        });
        graph.configuration.rows.tree_source = "ClusteredTree";
        graph.configuration.rows.metric = "CorrelationMetric";
        const placement = await place_heatmap(graph);
        const tree = placement.rows.hclust;
        assert.ok(tree !== null);
        const clusters = tree_clusters(tree);
        assert.equal(clusters.get("1,3"), 0);
        assert.equal(clusters.get("1,3,5"), 0);
        const order = Array.from(placement.rows.order);
        const positions = [1, 3, 5].map((row) => order.indexOf(row)).sort((left, right) => left - right);
        assert.equal((positions[2] as number) - (positions[0] as number), 2);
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

    // By the values, column 2 is nearer to column 1 than to column 3. By their logs, it is nearer to column 3.
    it("clusters the entries as their colors show them, unless given an arrange_by", async () => {
        const first_merge = async (log_base: LogBase | null, is_arranged_by_entries: boolean): Promise<number[]> => {
            const entries = new Matrix({ values: Float32Array.from([1, 4, 9, 1, 4, 9, 1, 4, 9]), rows: 3, columns: 3 });
            const graph = new HeatmapGraph({ data: { entries: { matrix: entries } } });
            graph.configuration.columns.tree_source = "ClusteredTree";
            graph.configuration.entries.colors.scale.log_base = log_base;
            if (is_arranged_by_entries) {
                graph.data.columns.arrangement.arrange_by = entries;
            }
            const tree = (await place_heatmap(graph)).columns.hclust;
            assert.ok(tree !== null);
            return [tree.lefts[0] ?? -1, tree.rights[0] ?? -1].sort();
        };
        assert.deepEqual(await first_merge(null, false), [0, 1]);
        assert.deepEqual(await first_merge("Log2Base", false), [1, 2]);
        assert.deepEqual(await first_merge("Log2Base", true), [0, 1]);
    });
});

// The functions which place a heatmap as `place_heatmap` does, and record each call: `both`, a side placed `alone`, or
// a side placed `given` the other side's placement.
function counting_placers(calls: string[]): HeatmapPlacers {
    return {
        place_heatmap_arrays: (inputs, check_memory) => {
            calls.push("both");
            return place_heatmap_arrays(inputs, check_memory);
        },
        place_heatmap_side_arrays: (inputs, side, check_memory) => {
            calls.push(`${side} alone`);
            return place_heatmap_side_arrays(inputs, side, check_memory);
        },
        place_heatmap_dependent_side_arrays: (inputs, side, other_placement, check_memory) => {
            calls.push(`${side} given`);
            return place_heatmap_dependent_side_arrays(inputs, side, other_placement, check_memory);
        },
    };
}

// The functions which place each side of a heatmap from scratch, by placing both sides together.
const FROM_SCRATCH_PLACERS: HeatmapPlacers = {
    place_heatmap_arrays,
    place_heatmap_side_arrays: async (inputs, side, check_memory) =>
        (await place_heatmap_arrays(inputs, check_memory))[side],
    place_heatmap_dependent_side_arrays: async (inputs, side, _other_placement, check_memory) =>
        (await place_heatmap_arrays(inputs, check_memory))[side],
};

// Place a graph by `place_heatmap_using` with a cache, and give the calls it made (see `counting_placers`). The
// placement must be the one placed from scratch.
async function placing_calls(graph: HeatmapGraph, cache: Map<bigint, SidePlacementArrays>): Promise<string[]> {
    const calls: string[] = [];
    const placement = await place_heatmap_using(graph, cache, counting_placers(calls));
    const from_scratch = await place_heatmap_using(graph, new Map(), FROM_SCRATCH_PLACERS);
    assert.deepEqual(placement_arrays(placement), placement_arrays(from_scratch));
    return calls;
}

// A heatmap graph of the tests whose rows are clustered.
function clustered_rows_graph(): HeatmapGraph {
    const graph = heatmap_graph();
    graph.configuration.rows.tree_source = "ClusteredTree";
    return graph;
}

// A square heatmap graph of the tests whose rows are clustered, and whose columns copy the rows' order.
function copied_rows_graph(): HeatmapGraph {
    const graph = square_heatmap_graph();
    graph.configuration.rows.tree_source = "ClusteredTree";
    graph.configuration.columns.order_source = "SameOrder";
    return graph;
}

// A heatmap graph of the tests whose rows are clustered, and whose colors have a log scale with a log_regularization
// of 1.
function log_clustered_rows_graph(log_base: LogBase): HeatmapGraph {
    const graph = clustered_rows_graph();
    graph.configuration.entries.colors.scale.log_base = log_base;
    graph.configuration.entries.colors.scale.log_regularization = 1;
    return graph;
}

// A change of a heatmap graph, and the calls which place it again (see `counting_placers`), from a cache which holds
// its placement before the change.
interface ChangeCase {
    readonly name: string;
    readonly graph: () => HeatmapGraph;
    readonly change: (graph: HeatmapGraph) => void;
    readonly calls: readonly string[];
}

// The changes of what the placement of a side reads, and of what it doesn't read, by the rows of the table of
// `HeatmapSideConfiguration`.
const CHANGE_CASES: readonly ChangeCase[] = [
    {
        name: "places a side again when its sources change",
        graph: clustered_rows_graph,
        change: (graph) => {
            graph.configuration.rows.order_source = "RCompatibleTreeReorder";
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when its dendogram_size changes its sources",
        graph: heatmap_graph,
        change: (graph) => {
            graph.configuration.rows.dendogram_size = 40;
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a side whose dendogram_size changes, but not its sources",
        graph: clustered_rows_graph,
        change: (graph) => {
            graph.configuration.rows.dendogram_size = 40;
        },
        calls: [],
    },
    {
        name: "places a side again when its number of entries changes",
        graph: heatmap_graph,
        change: (graph) => {
            graph.data.entries.matrix = [...ENTRIES_ROWS, [5, 5, 5]];
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when its order changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.entities.order = [2, 0, 3, 1];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.entities.order = [3, 2, 1, 0];
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when its order_by values change",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.order_by.vector = new Float32Array([2, 1, 2, 0]);
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.order_by.vector = new Float32Array([0, 1, 2, 3]);
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when its hclust changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.hclust = given_tree();
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.hclust = flipped_tree(given_tree());
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a side whose hclust changes only its linkage, which the placement names it by",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.hclust = given_tree();
            return graph;
        },
        change: (graph) => {
            const tree = given_tree();
            graph.data.rows.arrangement.hclust = new Tree({
                lefts: tree.lefts,
                rights: tree.rights,
                heights: tree.heights,
                sizes: tree.sizes,
                order: tree.order,
                linkage: "average",
            });
        },
        calls: [],
    },
    {
        name: "places a side again when the linkage of the tree it builds changes",
        graph: clustered_rows_graph,
        change: (graph) => {
            graph.configuration.rows.linkage = "AverageLinkage";
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when the metric of its Gruvaeus-Wainer order changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.hclust = given_tree();
            graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
            return graph;
        },
        change: (graph) => {
            graph.configuration.rows.metric = "ManhattanMetric";
        },
        calls: ["rows alone"],
    },
    {
        name: "places a clustered side again when its groups change",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.configuration.rows.groups_gap = 0;
            graph.data.rows.arrangement.groups.vector = ["a", "b", "a", "b"];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.groups.vector = ["a", "a", "b", "b"];
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a clustered side whose groups are renamed",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.configuration.rows.groups_gap = 0;
            graph.data.rows.arrangement.groups.vector = ["a", "b", "a", "b"];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.groups.vector = ["x", "y", "x", "y"];
        },
        calls: [],
    },
    {
        name: "places a clustered side again when its subgroups change",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.configuration.rows.groups_gap = 0;
            graph.data.rows.arrangement.groups.vector = ["a", "a", "b", "b"];
            graph.data.rows.arrangement.subgroups.vector = ["c", "d", "c", "d"];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.subgroups.vector = ["c", "c", "d", "d"];
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a side which isn't clustered when its groups change",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.groups.vector = ["a", "b", "a", "b"];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.groups.vector = ["a", "a", "b", "b"];
        },
        calls: [],
    },
    {
        name: "places a side again when the entries it clusters change",
        graph: clustered_rows_graph,
        change: (graph) => {
            graph.data.entries.matrix = [...ENTRIES_ROWS].reverse();
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when the log_base of the colors of the entries it clusters changes",
        graph: () => log_clustered_rows_graph("Log10Base"),
        change: (graph) => {
            graph.configuration.entries.colors.scale.log_base = "Log2Base";
        },
        calls: ["rows alone"],
    },
    {
        name: "places a side again when the log_regularization of the colors of the entries it clusters changes",
        graph: () => log_clustered_rows_graph("Log2Base"),
        change: (graph) => {
            graph.configuration.entries.colors.scale.log_regularization = 2;
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses sides which don't read the entries when the log scale of their colors changes",
        graph: heatmap_graph,
        change: (graph) => {
            graph.configuration.entries.colors.scale.log_base = "Log2Base";
        },
        calls: [],
    },
    {
        name: "reuses sides which don't read the entries when they change",
        graph: heatmap_graph,
        change: (graph) => {
            graph.data.entries.matrix = [...ENTRIES_ROWS].reverse();
        },
        calls: [],
    },
    {
        name: "reuses a side which clusters its arrange_by when the entries change",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.rows.arrangement.arrange_by = [
                [1, 0],
                [0, 2],
                [3, 3],
                [0, 5],
            ];
            return graph;
        },
        change: (graph) => {
            graph.data.entries.matrix = [...ENTRIES_ROWS].reverse();
        },
        calls: [],
    },
    {
        name: "places a side again when its arrange_by changes",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.rows.arrangement.arrange_by = [
                [1, 0],
                [0, 2],
                [3, 3],
                [0, 5],
            ];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.arrangement.arrange_by = [
                [0, 5],
                [3, 3],
                [0, 2],
                [1, 0],
            ];
        },
        calls: ["rows alone"],
    },
    {
        name: "places a cut side again when its mask changes",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.rows.entities.mask = [true, false, true, true];
            graph.configuration.rows.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.rows.entities.mask = [true, true, false, true];
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a side which isn't cut when its mask changes",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.rows.entities.mask = [true, false, true, true];
            return graph;
        },
        change: (graph) => {
            graph.data.rows.entities.mask = [true, true, false, true];
        },
        calls: [],
    },
    {
        name: "places a side again when it becomes cut",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.rows.entities.mask = [true, false, true, true];
            return graph;
        },
        change: (graph) => {
            graph.configuration.rows.include_hidden = false;
        },
        calls: ["rows alone"],
    },
    {
        name: "reuses a side with an hclust, which is never cut, when its mask changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.arrangement.hclust = given_tree();
            graph.data.rows.entities.mask = [true, false, true, true];
            graph.configuration.rows.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.rows.entities.mask = [true, true, false, true];
        },
        calls: [],
    },
    {
        name: "places a side which reads the entries again when the other side's cut changes",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.data.columns.entities.mask = [true, false, true];
            graph.configuration.columns.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.columns.entities.mask = [false, true, true];
        },
        calls: ["rows alone", "columns alone"],
    },
    {
        name: "reuses a side which doesn't read the entries when the other side's cut changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.data.rows.entities.order = [2, 0, 3, 1];
            graph.data.columns.entities.mask = [true, false, true];
            graph.configuration.columns.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.columns.entities.mask = [false, true, true];
        },
        calls: ["columns alone"],
    },
    {
        name: "places a copier of a cut side again when the copied side's cut changes",
        graph: () => {
            const graph = copied_rows_graph();
            graph.data.rows.entities.mask = [true, true, false, true];
            graph.configuration.rows.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.rows.entities.mask = [true, false, true, true];
        },
        calls: ["rows alone", "columns given"],
    },
    {
        name: "reuses a copier of a cut side when its own mask changes",
        graph: () => {
            const graph = copied_rows_graph();
            graph.data.rows.entities.mask = [true, true, false, true];
            graph.configuration.rows.include_hidden = false;
            return graph;
        },
        change: (graph) => {
            graph.data.columns.entities.mask = [false, true, true, true];
        },
        calls: [],
    },
    {
        name: "places both slanted sides together when the other side's arrange_by is removed",
        graph: () => {
            const graph = heatmap_graph();
            graph.configuration.rows.order_source = "SlantedOrder";
            graph.configuration.columns.order_source = "SlantedOrder";
            graph.data.columns.arrangement.arrange_by = [
                [1, 0, 2],
                [0, 1, 1],
            ];
            return graph;
        },
        change: (graph) => {
            graph.data.columns.arrangement.arrange_by = null;
        },
        calls: ["both"],
    },
    {
        name: "reuses a side which slants its arrange_by when the other side's arrange_by changes",
        graph: () => {
            const graph = heatmap_graph();
            graph.configuration.rows.order_source = "SlantedOrder";
            graph.configuration.columns.order_source = "SlantedOrder";
            graph.data.rows.arrangement.arrange_by = [
                [1, 0],
                [0, 2],
                [3, 3],
                [0, 5],
            ];
            graph.data.columns.arrangement.arrange_by = [
                [1, 0, 2],
                [0, 1, 1],
            ];
            return graph;
        },
        change: (graph) => {
            graph.data.columns.arrangement.arrange_by = [
                [2, 0, 1],
                [1, 1, 0],
            ];
        },
        calls: ["columns alone"],
    },
    {
        name: "places a following side again when the side it follows changes",
        graph: () => {
            const graph = clustered_rows_graph();
            graph.configuration.columns.order_source = "SlantedOrder";
            return graph;
        },
        change: (graph) => {
            graph.configuration.rows.linkage = "AverageLinkage";
        },
        calls: ["rows alone", "columns given"],
    },
    {
        name: "places only a copier again when only what it reads itself changes",
        graph: () => {
            const graph = copied_rows_graph();
            graph.configuration.columns.tree_source = "ClusteredTree";
            return graph;
        },
        change: (graph) => {
            graph.configuration.columns.linkage = "AverageLinkage";
        },
        calls: ["columns given"],
    },
    {
        name: "places both sides together when a side copying a tree as built changes",
        graph: () => {
            const graph = square_heatmap_graph();
            graph.configuration.rows.tree_source = "SameTree";
            graph.configuration.rows.order_source = "RCompatibleTreeReorder";
            graph.configuration.columns.tree_source = "ClusteredTree";
            graph.configuration.columns.order_source = "SlantedOrder";
            return graph;
        },
        change: (graph) => {
            graph.configuration.rows.order_source = "GruvaeusWainerTreeReorder";
        },
        calls: ["both"],
    },
    {
        name: "places a slanted side again when the other side stops copying its order",
        graph: () => {
            const graph = square_heatmap_graph();
            graph.configuration.rows.order_source = "SlantedOrder";
            graph.configuration.columns.order_source = "SameOrder";
            return graph;
        },
        change: (graph) => {
            graph.configuration.columns.order_source = null;
        },
        calls: ["columns alone", "rows given"],
    },
    {
        name: "reuses a side which isn't slanted when the sources of the side copying it change",
        graph: copied_rows_graph,
        change: (graph) => {
            graph.configuration.columns.tree_source = "SameTree";
        },
        calls: ["columns given"],
    },
];

describe("place_heatmap_using", () => {
    for (const { name, graph, change, calls } of CHANGE_CASES) {
        it(name, async () => {
            const cache = new Map<bigint, SidePlacementArrays>();
            const changed_graph = graph();
            await placing_calls(changed_graph, cache);
            change(changed_graph);
            assert.deepEqual(await placing_calls(changed_graph, cache), calls);
        });
    }

    for (const { name, graph, calls } of [
        { name: "places independent sides alone", graph: clustered_rows_graph, calls: ["rows alone", "columns alone"] },
        {
            name: "places columns which depend on the rows given the rows' placement",
            graph: copied_rows_graph,
            calls: ["rows alone", "columns given"],
        },
        {
            name: "places rows which depend on the columns given the columns' placement",
            graph: () => {
                const graph = square_heatmap_graph();
                graph.configuration.columns.tree_source = "ClusteredTree";
                graph.configuration.rows.order_source = "SameOrder";
                return graph;
            },
            calls: ["columns alone", "rows given"],
        },
        {
            name: "places sides which both depend on each other together",
            graph: () => {
                const graph = heatmap_graph();
                graph.configuration.rows.order_source = "SlantedOrder";
                graph.configuration.columns.order_source = "SlantedOrder";
                return graph;
            },
            calls: ["both"],
        },
    ]) {
        it(`${name}, then places nothing while both sides are kept`, async () => {
            const cache = new Map<bigint, SidePlacementArrays>();
            const placed_graph = graph();
            assert.deepEqual(await placing_calls(placed_graph, cache), calls);
            assert.deepEqual(await placing_calls(placed_graph, cache), []);
        });
    }

    it("keeps 64 sides, and drops the least recently used one", async () => {
        // A heatmap graph of 1 column, whose rows have a key per number of rows, and whose column has one key.
        const column_graph = (n_rows: number): HeatmapGraph =>
            new HeatmapGraph({
                data: {
                    entries: { matrix: new Matrix({ values: new Float32Array(n_rows), rows: n_rows, columns: 1 }) },
                },
            });
        const cache = new Map<bigint, SidePlacementArrays>();
        assert.deepEqual(await placing_calls(column_graph(1), cache), ["rows alone", "columns alone"]);
        for (let n_rows = 2; n_rows < 64; n_rows += 1) {
            assert.deepEqual(await placing_calls(column_graph(n_rows), cache), ["rows alone"]);
        }
        assert.equal(cache.size, 64);
        // Reusing the single row leaves the 2 rows as the least recently used side, which the 64 rows drop.
        assert.deepEqual(await placing_calls(column_graph(1), cache), []);
        assert.deepEqual(await placing_calls(column_graph(64), cache), ["rows alone"]);
        assert.equal(cache.size, 64);
        assert.deepEqual(await placing_calls(column_graph(3), cache), []);
        assert.deepEqual(await placing_calls(column_graph(2), cache), ["rows alone"]);
    });

    it("returns copies of the placements it keeps", async () => {
        const cache = new Map<bigint, SidePlacementArrays>();
        const graph = clustered_rows_graph();
        const placement = await place_heatmap_using(graph, cache, counting_placers([]));
        const placed_arrays = placement_arrays(placement);
        placement.rows.order.fill(0);
        placement.rows.hclust?.lefts.fill(0);
        placement.rows.hclust?.heights.fill(0);
        placement.columns.order.fill(0);
        const calls: string[] = [];
        const reused = await place_heatmap_using(graph, cache, counting_placers(calls));
        assert.deepEqual(calls, []);
        assert.deepEqual(placement_arrays(reused), placed_arrays);
    });
});
