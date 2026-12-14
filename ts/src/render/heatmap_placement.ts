// The placement of a heatmap graph: the final order of the entries of each side, and the tree they were placed by (if
// one is needed), computed in the SomeGraphs WebAssembly module. The placement of each side is kept by a key of what it
// reads, and reused while its key is the same.

import {
    type ClusteringLevel,
    type HeatmapInputs,
    type HeatmapMemory,
    type HeatmapPlacementArrays,
    type HeatmapSideInputs,
    place_heatmap_arrays,
    place_heatmap_dependent_side_arrays,
    place_heatmap_side_arrays,
    type SidePlacementArrays,
} from "../numerics.ts";
import {
    clone_sharing_data,
    type HeatmapGraph,
    HeatmapGraphPlacement,
    type HeatmapLinkage,
    type HeatmapSideData,
    SidePlacement,
    Tree,
} from "../schema/types.ts";
import type { IntegerArray, NumberArray } from "../schema_support.ts";
import {
    arranging_matrix,
    type DependentSides,
    heatmap_dependent_sides,
    heatmap_sides_sources,
    type HeatmapSide,
    is_copy,
    is_distanced,
    is_slanted_order,
    is_tree_built,
    type SideSources,
    validate_heatmap_graph,
} from "./heatmaps.ts";
import { KeyBuilder } from "./keys.ts";
import { InvalidGraphError, is_string_vector, location } from "./validations.ts";

// The sides of a heatmap, in the order of the numbers of their placed entries.
const HEATMAP_SIDES: readonly HeatmapSide[] = ["rows", "columns"];

// The most sides whose placements a cache of `place_heatmap_using` holds.
const MAX_CACHED_SIDES = 64;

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
 * A side without an `arrange_by` is clustered and slanted by the entries as their colors show them (see
 * `ArrangementData`). With a `log_base` in the colors scale, these are the logs of the entries plus the
 * `log_regularization`.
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
 * The placement of each side is kept in memory, for the last 64 sides placed. It is reused as long as nothing it reads
 * changes (see the table of what a side's placement reads in `HeatmapSideConfiguration`). An array is known by the hash
 * of its contents, which is computed once for the array's life. So an array is never changed in place once it is in a
 * graph. A typed array given to a setter is kept, not copied, so a caller copies an array out of WebAssembly memory or
 * scratch memory before setting it.
 *
 * The graph is placed from a snapshot: a {@link clone_sharing_data} of it, taken before anything else. So the caller
 * may change the graph's structs right after the call, and the placement doesn't see the change.
 *
 * @param graph The graph.
 * @returns The placement of the rows and the columns, for {@link graph_to_figure}.
 * @throws {InvalidGraphError} If the graph can't be drawn, or a side to cluster has too many entries for the memory of
 *     WebAssembly (4 GiB). The message suggests a slanted or given order, or fewer entries.
 * @throws {Error} If the memory of WebAssembly can't grow to what the placement needs.
 */
export async function place_heatmap(graph: HeatmapGraph): Promise<HeatmapGraphPlacement> {
    return await place_heatmap_using(clone_sharing_data(graph), placement_per_side_key, WASM_PLACERS);
}

/** The functions which place a heatmap, or one of its sides (see {@link place_heatmap_using}). */
export interface HeatmapPlacers {
    /** Place both sides together, as `place_heatmap_arrays` does. */
    readonly place_heatmap_arrays: typeof place_heatmap_arrays;
    /** Place an independent side, as `place_heatmap_side_arrays` does. */
    readonly place_heatmap_side_arrays: typeof place_heatmap_side_arrays;
    /** Place a dependent side given the other side's placement, as `place_heatmap_dependent_side_arrays` does. */
    readonly place_heatmap_dependent_side_arrays: typeof place_heatmap_dependent_side_arrays;
}

// The functions which place a heatmap, or one of its sides, in the SomeGraphs WebAssembly module.
const WASM_PLACERS: HeatmapPlacers = {
    place_heatmap_arrays,
    place_heatmap_side_arrays,
    place_heatmap_dependent_side_arrays,
};

// The placements of the sides which `place_heatmap` placed or reused, by their keys, from the least recently used.
const placement_per_side_key = new Map<bigint, SidePlacementArrays>();

/**
 * Place the rows and the columns of a heatmap graph (see {@link place_heatmap}), reusing the placements of its sides
 * which a cache holds, and placing the others by given functions. This is internal: the tests count the placements
 * through it.
 *
 * Each side has a key: the side, and what its placement reads (see `HeatmapSideConfiguration`). A side which depends on
 * the other side (see `heatmap_dependent_sides`) also holds what the other side's placement reads. Both keys are built
 * before anything is awaited. A side whose key the cache holds is reused. Otherwise, an independent side is placed
 * alone, and a dependent side is placed given the other side's placement. When both sides are dependent, they are
 * reused only if the cache holds both, and are otherwise placed together. Each placed side is added to the cache.
 *
 * @param graph The graph.
 * @param cache The placements of sides by their keys, from the least recently used. A reused side becomes the last.
 *     Adding a side to a cache which holds 64 drops its first.
 * @param place The functions which place a heatmap, or one of its sides.
 * @returns The placement of the rows and the columns. Its arrays are copies, so changing them doesn't change the cache.
 * @throws As {@link place_heatmap} does.
 */
export async function place_heatmap_using(
    graph: HeatmapGraph,
    cache: Map<bigint, SidePlacementArrays>,
    place: HeatmapPlacers,
): Promise<HeatmapGraphPlacement> {
    validate_heatmap_graph(graph);
    const sources_per_side = heatmap_sides_sources(graph);
    const inputs: KeyedHeatmapInputs = {
        entries: arranging_matrix(graph),
        rows: side_inputs(graph.data.rows, graph, "rows", sources_per_side.rows),
        columns: side_inputs(graph.data.columns, graph, "columns", sources_per_side.columns),
    };
    const dependent_sides = heatmap_dependent_sides(graph, sources_per_side);
    const keys: Readonly<Record<HeatmapSide, bigint>> = {
        rows: side_key(inputs, "rows", dependent_sides),
        columns: side_key(inputs, "columns", dependent_sides),
    };
    const arrays = await placed_sides({ inputs, dependent_sides, keys, cache, place }, (memory) => {
        check_memory(sources_per_side, memory);
    });
    return new HeatmapGraphPlacement({
        rows: side_placement(graph, "rows", sources_per_side, copied_side(arrays.rows)),
        columns: side_placement(graph, "columns", sources_per_side, copied_side(arrays.columns)),
    });
}

// The inputs of the placement of a side, whose arrays a key can hold: its mask, and its given order as typed numbers.
interface KeyedSideInputs extends HeatmapSideInputs {
    readonly mask: boolean[] | null;
    readonly given_order: IntegerArray | null;
}

// The inputs of the placement of a heatmap, whose sides' arrays a key can hold.
interface KeyedHeatmapInputs extends HeatmapInputs {
    readonly rows: KeyedSideInputs;
    readonly columns: KeyedSideInputs;
}

// The key of the placement of a side of a heatmap: the side, and what its placement reads (see `write_side_reads`). A
// side which depends on the other side also holds what the other side's placement reads, which decides the other
// side's placement.
function side_key(inputs: KeyedHeatmapInputs, side: HeatmapSide, dependent_sides: DependentSides): bigint {
    const builder = new KeyBuilder();
    builder.string(side);
    write_side_reads(builder, inputs, side);
    const is_dependent = dependent_sides === side || dependent_sides === "both";
    builder.boolean(is_dependent);
    if (is_dependent) {
        write_side_reads(builder, inputs, other_side(side));
    }
    return builder.key();
}

// Write what the placement of a side of a heatmap reads, by the table of `HeatmapSideConfiguration`, as the module is
// given it. An input which the side doesn't read is written as `null`. The inputs hold a given order, a given tree,
// groups and subgroups only for the sources which read them. The cut of a side which copies the other side is the
// other side's cut.
function write_side_reads(builder: KeyBuilder, inputs: KeyedHeatmapInputs, side: HeatmapSide): void {
    const side_inputs = inputs[side];
    const other_inputs = inputs[other_side(side)];
    const is_slanted = is_slanted_order(side_inputs.order_source);
    const is_data_read = is_distanced(side_inputs) || is_slanted;
    const is_entries_read = is_data_read && side_inputs.arrange_by === null;
    const is_tied = is_copy(side_inputs) || is_slanted;
    builder.string(side_inputs.tree_source);
    builder.string(side_inputs.order_source);
    builder.number(inputs.entries[side]);
    builder.array(side_inputs.given_order);
    builder.tree(side_inputs.given_tree);
    builder.string(is_tree_built(side_inputs) ? side_inputs.linkage : null);
    builder.string(is_distanced(side_inputs) ? side_inputs.metric : null);
    write_clustering_level(builder, side_inputs.groups);
    write_clustering_level(builder, side_inputs.subgroups);
    builder.matrix(is_data_read ? side_inputs.arrange_by : null);
    builder.matrix(is_entries_read ? inputs.entries : null);
    builder.array(cut_mask(inputs, side));
    builder.array(is_entries_read ? cut_mask(inputs, other_side(side)) : null);
    builder.boolean(
        is_entries_read && is_slanted && is_slanted_order(other_inputs.order_source)
            ? other_inputs.arrange_by !== null
            : null,
    );
    builder.string(is_tied ? other_inputs.tree_source : null);
    builder.string(is_tied ? other_inputs.order_source : null);
}

// Write a level of the groups of the entries of a side: its codes, and whether they are numbered.
function write_clustering_level(builder: KeyBuilder, level: ClusteringLevel | null): void {
    builder.array(level?.codes ?? null);
    builder.boolean(level?.is_numbered ?? null);
}

// The mask which cuts a side of a heatmap, or `null` if it isn't cut. A side whose hidden entries don't take part, and
// which has no given tree, is cut by its mask. A side which copies the other side is cut as the other side is.
function cut_mask(inputs: KeyedHeatmapInputs, side: HeatmapSide): boolean[] | null {
    const owner = inputs[is_copy(inputs[side]) ? other_side(side) : side];
    return owner.is_hidden_included || owner.tree_source === "GivenTree" ? null : owner.mask;
}

// What `placed_sides` places a heatmap's sides with: the inputs, the dependent sides, the keys of the sides, the cache
// of the placements of sides by their keys, and the functions which place them.
interface SidesPlacing {
    readonly inputs: HeatmapInputs;
    readonly dependent_sides: DependentSides;
    readonly keys: Readonly<Record<HeatmapSide, bigint>>;
    readonly cache: Map<bigint, SidePlacementArrays>;
    readonly place: HeatmapPlacers;
}

// The placements of the sides of a heatmap, as the cache holds them (see `place_heatmap_using`). Both sides are looked
// up before anything is placed. A side which isn't there is placed, given the memory check, and added.
async function placed_sides(
    placing: SidesPlacing,
    check: (memory: HeatmapMemory) => void,
): Promise<HeatmapPlacementArrays> {
    const { inputs, dependent_sides, keys, cache, place } = placing;
    const cached = { rows: cached_side(cache, keys.rows), columns: cached_side(cache, keys.columns) };
    // Place an independent side alone, and add it.
    const placed_alone = async (side: HeatmapSide): Promise<SidePlacementArrays> =>
        cache_side(cache, keys[side], await place.place_heatmap_side_arrays(inputs, side, check));
    switch (dependent_sides) {
        case "neither":
            return {
                rows: cached.rows ?? (await placed_alone("rows")),
                columns: cached.columns ?? (await placed_alone("columns")),
            };
        case "rows":
        case "columns": {
            const independent_side = other_side(dependent_sides);
            const independent = cached[independent_side] ?? (await placed_alone(independent_side));
            const dependent =
                cached[dependent_sides] ??
                cache_side(
                    cache,
                    keys[dependent_sides],
                    await place.place_heatmap_dependent_side_arrays(inputs, dependent_sides, independent, check),
                );
            return dependent_sides === "rows"
                ? { rows: dependent, columns: independent }
                : { rows: independent, columns: dependent };
        }
        case "both": {
            if (cached.rows !== null && cached.columns !== null) {
                return { rows: cached.rows, columns: cached.columns };
            }
            const arrays = await place.place_heatmap_arrays(inputs, check);
            return {
                rows: cache_side(cache, keys.rows, arrays.rows),
                columns: cache_side(cache, keys.columns, arrays.columns),
            };
        }
    }
}

// The placement of a side which a cache holds by its key, or `null` if it doesn't. A side which it holds becomes its
// last, the most recently used.
function cached_side(cache: Map<bigint, SidePlacementArrays>, key: bigint): SidePlacementArrays | null {
    const placement = cache.get(key);
    if (placement === undefined) {
        return null;
    }
    cache.delete(key);
    cache.set(key, placement);
    return placement;
}

// Add the placement of a side to a cache by its key, as its last side, and return it. A cache which then holds more
// than `MAX_CACHED_SIDES` sides drops its first, the least recently used.
function cache_side(
    cache: Map<bigint, SidePlacementArrays>,
    key: bigint,
    placement: SidePlacementArrays,
): SidePlacementArrays {
    cache.delete(key);
    cache.set(key, placement);
    if (cache.size > MAX_CACHED_SIDES) {
        cache.delete(cache.keys().next().value as bigint);
    }
    return placement;
}

// A copy of the placement of a side, whose arrays are new.
function copied_side(placement: SidePlacementArrays): SidePlacementArrays {
    const { order, tree } = placement;
    return {
        order: order.slice(),
        tree:
            tree === null
                ? null
                : {
                      lefts: tree.lefts.slice(),
                      rights: tree.rights.slice(),
                      heights: tree.heights.slice(),
                      sizes: tree.sizes.slice(),
                  },
    };
}

// The inputs of the placement of a side of a valid heatmap graph, given its resolved sources. The linkage and the
// metric have their defaults. Only a clustered side has its groups, and only a given order is given.
function side_inputs(
    side_data: HeatmapSideData,
    graph: HeatmapGraph,
    side: HeatmapSide,
    sources: SideSources,
): KeyedSideInputs {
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
function given_order(side_data: HeatmapSideData): IntegerArray {
    const order = side_data.entities.order;
    if (order !== null) {
        return order;
    }
    const order_by = side_data.arrangement.order_by.vector;
    if (order_by === null || is_string_vector(order_by)) {
        throw new Error("internal error: a given order without numeric order_by values"); // UNTESTED
    }
    const indices = Array.from({ length: order_by.length }, (_value, index) => index);
    return Uint32Array.from(indices.sort((left, right) => (order_by[left] as number) - (order_by[right] as number)));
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

// The placement of a side of a valid heatmap graph, from the arrays which the module computed for it. A given tree, and
// a copy of one, keeps its heights and its linkage. A computed tree is named by its linkage.
function side_placement(
    graph: HeatmapGraph,
    side: HeatmapSide,
    sources_per_side: Readonly<Record<HeatmapSide, SideSources>>,
    arrays: SidePlacementArrays,
): SidePlacement {
    const { order, tree } = arrays;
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
