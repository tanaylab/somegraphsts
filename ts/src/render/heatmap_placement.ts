// The placement of a heatmap graph: the final order of the entries of each side, and the tree they were placed by (if
// one is needed), computed in the SomeGraphs WebAssembly module.

import {
    type ClusteringLevel,
    type HeatmapMemory,
    type HeatmapPlacementArrays,
    type HeatmapSideInputs,
    place_heatmap_arrays,
} from "../numerics.ts";
import {
    type HeatmapGraph,
    HeatmapGraphPlacement,
    type HeatmapLinkage,
    type HeatmapSideData,
    SidePlacement,
    Tree,
} from "../schema/types.ts";
import type { NumberArray } from "../schema_support.ts";
import { heatmap_sides_sources, type HeatmapSide, type SideSources, validate_heatmap_graph } from "./heatmaps.ts";
import { InvalidGraphError, is_string_vector, location } from "./validations.ts";

// The sides of a heatmap, in the order of the numbers of their placed entries.
const HEATMAP_SIDES: readonly HeatmapSide[] = ["rows", "columns"];

// The name of the linkage of a computed tree, as Clustering.jl's `Hclust` names it.
const LINKAGE_NAMES: Readonly<Record<HeatmapLinkage, string>> = {
    SingleLinkage: "single",
    AverageLinkage: "average",
    CompleteLinkage: "complete",
    WardLinkage: "ward",
    WardPreSquaredLinkage: "ward_presquared",
};

/**
 * Place the rows and the columns of a heatmap graph, after validating it: compute the final order of the entries of
 * each side, and the tree they were placed by, if one is needed (see `HeatmapSideConfiguration`). The placement is
 * computed in the SomeGraphs WebAssembly module, which is instantiated on the first use. It gives the same placement
 * in every browser and on every server.
 *
 * A side whose `include_hidden` is `false` leaves its hidden entries out of the placement: out of its own clustering or
 * slant, and out of the other side's data. Its hidden entries then come last in its order, each joining the root of
 * its tree at the height of the root. A given order (with no tree) isn't changed by hiding. A side which doesn't copy
 * the other side keeps its given tree as it is. A side which copies the other side (by `SameOrder` or `SameTree`) takes
 * the other side's mask and `include_hidden`, so it is cut as the other side is. Its given tree, if any, still has all
 * the entries, and is ordered toward the other side's final order of all the entries. A copied tree is the other
 * side's final tree, whose branches the copying side orders by its own order source. If the other side's slant of the
 * entries follows the copying side's final order, the copied tree is the other side's tree as it was built (clustered
 * or given) instead.
 *
 * When both sides slant the entries with the same kind of weights, they are slanted together. A slant of a side whose
 * other side copies its order slants the entries in the same mode. Otherwise a slant of the entries follows the other
 * side's final order.
 *
 * Each tree's merges are oriented so each merge's left node comes first in the side's order, which is the left-first
 * order of the merges. A computed tree's merges are in the order they were made, and its linkage is named as Julia's
 * Clustering.jl names it (e.g. `ward`). A given or copied given tree keeps its merges' order, its heights and its
 * linkage.
 *
 * @param graph The graph.
 * @returns The placement of the rows and the columns, for {@link graph_to_figure}.
 * @throws {InvalidGraphError} If the graph can't be drawn, or a side to cluster has too many entries for the memory of
 *     WebAssembly (4 GiB). The message suggests a slanted or given order, or fewer entries.
 * @throws {Error} If the memory of WebAssembly can't grow to what the placement needs.
 */
export async function place_heatmap(graph: HeatmapGraph): Promise<HeatmapGraphPlacement> {
    validate_heatmap_graph(graph);
    const entries = graph.data.entries.matrix;
    if (entries === null) {
        throw new Error("internal error: a valid heatmap graph has no entries matrix"); // UNTESTED
    }
    const sources_per_side = heatmap_sides_sources(graph);
    const arrays = await place_heatmap_arrays(
        {
            entries,
            rows: side_inputs(graph.data.rows, graph, "rows", sources_per_side.rows),
            columns: side_inputs(graph.data.columns, graph, "columns", sources_per_side.columns),
        },
        (memory) => {
            check_memory(sources_per_side, memory);
        },
    );
    return new HeatmapGraphPlacement({
        rows: side_placement(graph, "rows", sources_per_side, arrays),
        columns: side_placement(graph, "columns", sources_per_side, arrays),
    });
}

// The inputs of the placement of a side of a valid heatmap graph, given its resolved sources. The linkage and the
// metric have their defaults. Only a clustered side has its groups, and only a given order is given.
function side_inputs(
    side_data: HeatmapSideData,
    graph: HeatmapGraph,
    side: HeatmapSide,
    sources: SideSources,
): HeatmapSideInputs {
    const side_configuration = graph.configuration[side];
    const arrangement = side_data.arrangement;
    const is_clustered = sources.tree_source === "ClusteredTree";
    return {
        tree_source: sources.tree_source,
        order_source: sources.order_source,
        linkage: side_configuration.linkage ?? "WardLinkage",
        metric: side_configuration.metric ?? "EuclideanMetric",
        arrange_by: arrangement.arrange_by,
        mask: side_data.entities.mask,
        is_hidden_included: side_configuration.include_hidden,
        given_order: sources.order_source === "GivenOrder" ? given_order(side_data) : null,
        groups: is_clustered ? clustering_level(arrangement.groups.vector) : null,
        subgroups: is_clustered ? clustering_level(arrangement.subgroups.vector) : null,
        given_tree: sources.tree_source === "GivenTree" ? arrangement.hclust : null,
    };
}

// The given order of the entries of a side: the `order` of its entities, or the entries sorted stably by their
// `order_by` values.
function given_order(side_data: HeatmapSideData): ArrayLike<number> {
    const order = side_data.entities.order;
    if (order !== null) {
        return order;
    }
    const order_by = side_data.arrangement.order_by.vector;
    if (order_by === null || is_string_vector(order_by)) {
        throw new Error("internal error: a given order without numeric order_by values"); // UNTESTED
    }
    const indices = Array.from({ length: order_by.length }, (_value, index) => index);
    return indices.sort((left, right) => (order_by[left] as number) - (order_by[right] as number));
}

// The level of the groups (or subgroups) of the entries of a side, if any. Named groups get codes by their first
// appearance. Numbered groups, which are integers, get their ranks among the distinct numbers, so the codes are in the
// same order and fit in 32 bits.
function clustering_level(vector: NumberArray | readonly string[] | null): ClusteringLevel | null {
    if (vector === null) {
        return null;
    }
    const codes = new Int32Array(vector.length);
    const code_per_group = new Map<number | string, number>();
    if (is_string_vector(vector)) {
        vector.forEach((name, index) => {
            const code = code_per_group.get(name) ?? code_per_group.size;
            code_per_group.set(name, code);
            codes[index] = code;
        });
        return { codes, is_numbered: false };
    }
    const sorted_numbers = Array.from(new Set(vector)).sort((left, right) => left - right);
    sorted_numbers.forEach((number, rank) => code_per_group.set(number, rank));
    vector.forEach((number, index) => {
        codes[index] = code_per_group.get(number) as number;
    });
    return { codes, is_numbered: true };
}

// Fail if the placement needs more memory than WebAssembly has, because of a side to cluster. The error names the side
// with the most placed entries among those whose trees are built. Without one, the placement fails by itself.
function check_memory(sources_per_side: Readonly<Record<HeatmapSide, SideSources>>, memory: HeatmapMemory): void {
    if (memory.n_bytes <= memory.max_bytes) {
        return;
    }
    let largest: { readonly side: HeatmapSide; readonly n_entries: number } | null = null;
    for (const [index, side] of HEATMAP_SIDES.entries()) {
        const tree_source = sources_per_side[side].tree_source;
        const n_entries = memory.n_placed_entries[index] ?? 0;
        if (
            (tree_source === "ClusteredTree" || tree_source === "OrderTree") &&
            n_entries > (largest?.n_entries ?? -1)
        ) {
            largest = { side, n_entries };
        }
    }
    if (largest === null) {
        return; // UNTESTED
    }
    const { side, n_entries } = largest;
    const where = ["configuration", side, "tree_source"];
    throw new InvalidGraphError(
        where,
        `too many ${side} for heatmap ${location(where)}: ${String(sources_per_side[side].tree_source)}\n` +
            `${String(n_entries)} ${side} need ${String(memory.n_bytes)} bytes of WebAssembly memory, ` +
            `more than ${String(memory.max_bytes)}\n` +
            `use a slanted or given order, or fewer ${side}`,
    );
}

// The placement of a side of a valid heatmap graph, from the arrays which the module computed. A given tree, and a
// copy of one, keeps its heights and its linkage. A computed tree is named by its linkage.
function side_placement(
    graph: HeatmapGraph,
    side: HeatmapSide,
    sources_per_side: Readonly<Record<HeatmapSide, SideSources>>,
    arrays: HeatmapPlacementArrays,
): SidePlacement {
    const { order, tree } = arrays[side];
    if (tree === null) {
        return new SidePlacement({ order, hclust: null });
    }
    const tree_side = sources_per_side[side].tree_source === "SameTree" ? other_side(side) : side;
    const given_tree =
        sources_per_side[tree_side].tree_source === "GivenTree" ? graph.data[tree_side].arrangement.hclust : null;
    return new SidePlacement({
        order,
        hclust: new Tree({
            lefts: tree.lefts,
            rights: tree.rights,
            heights: given_tree?.heights ?? tree.heights,
            sizes: tree.sizes,
            order,
            linkage: given_tree?.linkage ?? LINKAGE_NAMES[graph.configuration[tree_side].linkage ?? "WardLinkage"],
        }),
    });
}

// The other side of a heatmap.
function other_side(side: HeatmapSide): HeatmapSide {
    return side === "rows" ? "columns" : "rows";
}
