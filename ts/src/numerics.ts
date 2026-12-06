// Bindings of the numeric functions of the SomeGraphs WebAssembly module (built from the C sources in ../../c).

import { SOMEGRAPHS_WASM_BASE64 } from "./generated/somegraphs_wasm.ts";
import type { HeatmapLinkage, HeatmapMetric } from "./schema/types.ts";

const PAGE_SIZE = 65536;

// The exports of the WebAssembly module.
interface SomeGraphsExports {
    memory: WebAssembly.Memory;
    somegraphs_sum_f32(values: number, n_values: number): number;
    somegraphs_pairwise_distances_f32(
        values: number,
        n_entries: number,
        n_features: number,
        metric: number,
        workspace: number,
        distances: number,
    ): number;
    somegraphs_cluster_f32(
        distances: number,
        n_entries: number,
        linkage: number,
        groups_level: number,
        groups: number,
        subgroups_level: number,
        subgroups: number,
        workspace: number,
        lefts: number,
        rights: number,
        heights: number,
        sizes: number,
    ): void;
    somegraphs_slant_f32(
        values: number,
        n_rows: number,
        n_columns: number,
        slant: number,
        is_pre_squared: number,
        other_positions: number,
        workspace: number,
        rows_order: number,
        columns_order: number,
        n_spins: number,
    ): number;
    somegraphs_left_first_order(
        n_entries: number,
        lefts: number,
        rights: number,
        sizes: number,
        workspace: number,
        order: number,
    ): void;
    somegraphs_r_compatible_order_f32(
        n_entries: number,
        lefts: number,
        rights: number,
        heights: number,
        sizes: number,
        workspace: number,
        order: number,
    ): void;
    somegraphs_gruvaeus_wainer_order_f32(
        values: number,
        n_entries: number,
        n_features: number,
        metric: number,
        lefts: number,
        rights: number,
        sizes: number,
        workspace: number,
        order: number,
    ): number;
    somegraphs_positions_order(
        n_entries: number,
        lefts: number,
        rights: number,
        sizes: number,
        targets: number,
        groups_level: number,
        groups: number,
        subgroups_level: number,
        subgroups: number,
        workspace: number,
        order: number,
    ): void;
}

// The values of the C `enum somegraphs_metric`, by the names of the metrics.
const METRIC_CODES: Readonly<Record<HeatmapMetric, number>> = {
    EuclideanMetric: 0,
    CorrelationMetric: 1,
    CosineMetric: 2,
    ManhattanMetric: 3,
};

// The values of the C `enum somegraphs_linkage`, by the names of the linkages.
const LINKAGE_CODES: Readonly<Record<HeatmapLinkage, number>> = {
    SingleLinkage: 0,
    AverageLinkage: 1,
    CompleteLinkage: 2,
    WardLinkage: 3,
    WardPreSquaredLinkage: 4,
};

// The values of the C `enum somegraphs_level`.
const NO_LEVEL = 0;
const NAMED_LEVEL = 1;
const NUMBERED_LEVEL = 2;

// The number of 32-bit values of the workspace of `somegraphs_cluster_f32` per entry.
const CLUSTER_WORKSPACE_PER_ENTRY = 10;

// The number of 32-bit values of the workspace of `somegraphs_left_first_order` and
// `somegraphs_r_compatible_order_f32` per entry.
const TREE_ORDER_WORKSPACE_PER_ENTRY = 2;

// The number of Float64 values of the workspace of `somegraphs_gruvaeus_wainer_order_f32` per entry, beyond one per
// feature.
const GRUVAEUS_WAINER_WORKSPACE_PER_ENTRY = 4;

// The number of 64-bit values of the workspace of `somegraphs_positions_order` per entry.
const POSITIONS_WORKSPACE_PER_ENTRY = 4;

// What makes an entry bad for each metric which can have bad entries.
const BAD_ENTRIES: ReadonlyMap<HeatmapMetric, string> = new Map([
    ["CorrelationMetric", "constant"],
    ["CosineMetric", "all zeros"],
]);

// The module's exports, and the offset of the scratch region past the module's own data, which every call reuses.
interface SomeGraphsModule {
    exports: SomeGraphsExports;
    scratch_offset: number;
}

let module_promise: Promise<SomeGraphsModule> | null = null;

// The module, instantiating it on the first use.
function loaded_module(): Promise<SomeGraphsModule> {
    if (module_promise === null) {
        const text = atob(SOMEGRAPHS_WASM_BASE64);
        const bytes = new Uint8Array(text.length);
        for (let index = 0; index < text.length; index += 1) {
            bytes[index] = text.charCodeAt(index);
        }
        module_promise = WebAssembly.instantiate(bytes).then((source) => {
            const exports = source.instance.exports as unknown as SomeGraphsExports;
            return { exports, scratch_offset: exports.memory.buffer.byteLength };
        });
    }
    return module_promise;
}

// Give the byte offset of a scratch region of (at least) `n_bytes`, growing the memory only if it is too small.
function scratch(module: SomeGraphsModule, n_bytes: number): number {
    const n_missing_bytes = module.scratch_offset + n_bytes - module.exports.memory.buffer.byteLength;
    if (n_missing_bytes > 0) {
        module.exports.memory.grow(Math.ceil(n_missing_bytes / PAGE_SIZE));
    }
    return module.scratch_offset;
}

/**
 * Sum Float32 values in the SomeGraphs WebAssembly module.
 *
 * The sum is accumulated in Float64, in a fixed order, so it is the same in every browser and on every server.
 *
 * @param values The values to sum.
 * @returns The sum of the values.
 */
export async function sum_float32(values: Float32Array): Promise<number> {
    const module = await loaded_module();
    const offset = scratch(module, values.byteLength);
    new Float32Array(module.exports.memory.buffer, offset, values.length).set(values);
    return module.exports.somegraphs_sum_f32(offset, values.length);
}

/**
 * Compute the distance between each pair of entries in the SomeGraphs WebAssembly module.
 *
 * The values are a row-major matrix of entries by features, so the features of each entry are contiguous. The columns
 * of a column-major matrix are such entries. The distances are the full symmetric matrix of entries by entries, with a
 * zero diagonal. Each distance is computed directly from the features of its 2 entries, in a fixed order, so it is the
 * same in every browser and on every server (see `somegraphs_pairwise_distances_f32` in the C API for the precision).
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances.
 * @returns The entries by entries matrix of the distances.
 * @throws If there aren't `n_entries` times `n_features` values. Also if an entry is constant (for the correlation) or
 *     all zeros (for the cosine), since it has no distance in that metric.
 */
export async function pairwise_distances(
    values: Float32Array,
    n_entries: number,
    n_features: number,
    metric: HeatmapMetric,
): Promise<Float32Array> {
    if (
        !Number.isInteger(n_entries) ||
        !Number.isInteger(n_features) ||
        n_entries < 0 ||
        n_features < 0 ||
        values.length !== n_entries * n_features
    ) {
        throw new Error(
            `can't compute the distances of ${String(n_entries)} entries by ${String(n_features)} features ` +
                `from ${String(values.length)} values`,
        );
    }
    const module = await loaded_module();
    const workspace_bytes = n_entries * (n_features + 1) * Float64Array.BYTES_PER_ELEMENT;
    const distances_length = n_entries * n_entries;
    const workspace_offset = scratch(
        module,
        workspace_bytes + values.byteLength + distances_length * Float32Array.BYTES_PER_ELEMENT,
    );
    const values_offset = workspace_offset + workspace_bytes;
    const distances_offset = values_offset + values.byteLength;
    new Float32Array(module.exports.memory.buffer, values_offset, values.length).set(values);
    const bad_entry = module.exports.somegraphs_pairwise_distances_f32(
        values_offset,
        n_entries,
        n_features,
        METRIC_CODES[metric],
        workspace_offset,
        distances_offset,
    );
    if (bad_entry >= 0) {
        throw bad_entry_error(metric, bad_entry);
    }
    return new Float32Array(module.exports.memory.buffer, distances_offset, distances_length).slice();
}

// The error of a bad entry for a metric.
function bad_entry_error(metric: HeatmapMetric, bad_entry: number): Error {
    const problem = BAD_ENTRIES.get(metric);
    if (problem === undefined) {
        return new Error(`internal error: a bad entry for the ${metric} distances`); // UNTESTED
    }
    return new Error(`can't compute the ${metric} distances: the entry at index ${String(bad_entry)} is ${problem}`);
}

/**
 * A level of groups of the entries, which constrains their clustering (see {@link cluster}) and the order of a tree
 * (see {@link positions_order}).
 */
export interface ClusteringLevel {
    /** The code of the group of each entry. The host maps the names (or numbers) of the groups to these codes. */
    readonly codes: Int32Array;
    /** Whether the groups are numbered, so placed in the ascending order of their codes, rather than named. */
    readonly is_numbered: boolean;
}

/** The merges of a hierarchical clustering, in the layout of the schema's `Tree` (without its order). */
export interface TreeMerges {
    /** The left node of each merge. In the merges of {@link cluster}, it is the one whose lowest leaf is lower. */
    readonly lefts: Uint32Array;
    /** The right node of each merge. */
    readonly rights: Uint32Array;
    /** The height of each merge. */
    readonly heights: Float32Array;
    /** The number of leaves under each merge. */
    readonly sizes: Uint32Array;
}

/**
 * Cluster entries hierarchically in the SomeGraphs WebAssembly module, given the distances between them.
 *
 * The merges are in the layout of the schema's `Tree`: the leaf `i` is the node `i`, and the merge `k` is the node
 * `n_entries + k`. They are in the order they were made. Each distance between trees is the linkage's own, updated in
 * Float32, and the height of a merge is raised if needed to the heights of the trees it joins. Of equally near trees,
 * the one whose lowest leaf is lowest is the nearest (see `somegraphs_cluster_f32` in the C API).
 *
 * The entries of each group are clustered first, then the trees of the groups. Named groups merge like any trees, and
 * numbered groups merge only with adjacent ones, in the ascending order of their codes. Subgroups are nested in the
 * groups: the entries of each subgroup are clustered first, then the subgroups of each group, then the groups. To keep
 * the entries in a given order, give each its own numbered group, whose code is its position in the order.
 *
 * @param distances The entries by entries matrix of the distances, which must be symmetric, finite and non-negative.
 * @param n_entries The number of entries.
 * @param linkage The linkage of the clustering.
 * @param groups The groups of the entries, if any.
 * @param subgroups The subgroups of the entries, if any, nested in the groups.
 * @returns The merges of the clustering.
 * @throws If there aren't `n_entries` squared distances, or `n_entries` codes of each level. Also if there are
 *     subgroups without groups.
 */
export async function cluster(
    distances: Float32Array,
    n_entries: number,
    linkage: HeatmapLinkage,
    groups: ClusteringLevel | null = null,
    subgroups: ClusteringLevel | null = null,
): Promise<TreeMerges> {
    if (!Number.isInteger(n_entries) || n_entries < 0 || distances.length !== n_entries * n_entries) {
        throw new Error(`can't cluster ${String(n_entries)} entries given ${String(distances.length)} distances`);
    }
    for (const [name, level] of [
        ["groups", groups],
        ["subgroups", subgroups],
    ] as const) {
        if (level !== null && level.codes.length !== n_entries) {
            throw new Error(`can't cluster ${String(n_entries)} entries given ${String(level.codes.length)} ${name}`);
        }
    }
    if (groups === null && subgroups !== null) {
        throw new Error("can't cluster by subgroups without groups");
    }
    const module = await loaded_module();
    const n_merges = Math.max(n_entries - 1, 0);
    const workspace_bytes = CLUSTER_WORKSPACE_PER_ENTRY * n_entries * Uint32Array.BYTES_PER_ELEMENT;
    const codes_bytes = n_entries * Int32Array.BYTES_PER_ELEMENT;
    const merges_bytes = n_merges * Uint32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(
        module,
        workspace_bytes + distances.byteLength + 2 * codes_bytes + 4 * merges_bytes,
    );
    const distances_offset = workspace_offset + workspace_bytes;
    const groups_offset = distances_offset + distances.byteLength;
    const subgroups_offset = groups_offset + codes_bytes;
    const lefts_offset = subgroups_offset + codes_bytes;
    const rights_offset = lefts_offset + merges_bytes;
    const heights_offset = rights_offset + merges_bytes;
    const sizes_offset = heights_offset + merges_bytes;
    const buffer = module.exports.memory.buffer;
    new Float32Array(buffer, distances_offset, distances.length).set(distances);
    if (groups !== null) {
        new Int32Array(buffer, groups_offset, n_entries).set(groups.codes);
    }
    if (subgroups !== null) {
        new Int32Array(buffer, subgroups_offset, n_entries).set(subgroups.codes);
    }
    module.exports.somegraphs_cluster_f32(
        distances_offset,
        n_entries,
        LINKAGE_CODES[linkage],
        level_code(groups),
        groups_offset,
        level_code(subgroups),
        subgroups_offset,
        workspace_offset,
        lefts_offset,
        rights_offset,
        heights_offset,
        sizes_offset,
    );
    return {
        lefts: new Uint32Array(buffer, lefts_offset, n_merges).slice(),
        rights: new Uint32Array(buffer, rights_offset, n_merges).slice(),
        heights: new Float32Array(buffer, heights_offset, n_merges).slice(),
        sizes: new Uint32Array(buffer, sizes_offset, n_merges).slice(),
    };
}

// The value of the C `enum somegraphs_level` of a level of groups.
function level_code(level: ClusteringLevel | null): number {
    if (level === null) {
        return NO_LEVEL;
    }
    return level.is_numbered ? NUMBERED_LEVEL : NAMED_LEVEL;
}

/**
 * Which axes of a matrix a slant orders (see {@link slant}): only the rows, only the columns, both, or both of a square
 * matrix in the same order.
 */
export type SlantAxes = "rows" | "columns" | "rows_and_columns" | "same";

// The values of the C `enum somegraphs_slant`, by the axes of the slants.
const SLANT_CODES: Readonly<Record<SlantAxes, number>> = {
    rows: 0,
    columns: 1,
    rows_and_columns: 2,
    same: 3,
};

// The number of Float64 values of the workspace of `somegraphs_slant_f32` per entry of each axis, beyond one per entry
// of the matrix.
const SLANT_WORKSPACE_PER_AXIS_ENTRY = 4;

/** The orders of a slant (see {@link slant}). */
export interface SlantOrders {
    /** The rows in their slanted order (0-based indices), or `null` if only the columns are slanted. */
    readonly rows: Uint32Array | null;
    /** The columns in their slanted order (0-based indices), or `null` if only the rows are slanted. */
    readonly columns: Uint32Array | null;
    /** The numbers of spins of the 2 phases of the slant. */
    readonly n_spins: readonly [number, number];
}

/**
 * Order the rows and/or the columns of a matrix in the SomeGraphs WebAssembly module, so its weight lies near the
 * diagonal.
 *
 * This is the slant of Slanter.jl's `slanted_orders`, with its bugs fixed (see `somegraphs_slant_f32` in the C API).
 * The weight of an entry is the square of its value, so negative values count as weight too. Pre-squared values are
 * the weights themselves, so they must be at least 0. Each entry of a slanted axis is sorted by its centre of mass over
 * the positions of the other axis. A second pass discounts the weights far from the diagonal. A one-sided slant sorts
 * against the given positions of the other axis (e.g. the order in which it is shown). A slant of both axes is
 * reversed on both if that is closer to the original order. In the same mode, both orders are the same.
 *
 * @param values The rows by columns matrix of the values, row-major, which must be finite.
 * @param n_rows The number of rows.
 * @param n_columns The number of columns.
 * @param axes Which axes the slant orders.
 * @param is_pre_squared Whether the values are the weights themselves, rather than their squares.
 * @param other_positions For a one-sided slant, the 0-based position of each entry of the other axis, if they aren't in
 *     their original order.
 * @returns The orders of the slant.
 * @throws If there aren't `n_rows` times `n_columns` values, or the same mode has a matrix which isn't square. Also if
 *     the other positions aren't a permutation of the other axis, or are given to a slant of both axes. Also if a
 *     pre-squared value is negative.
 */
export async function slant(
    values: Float32Array,
    n_rows: number,
    n_columns: number,
    axes: SlantAxes,
    is_pre_squared: boolean,
    other_positions: Uint32Array | null = null,
): Promise<SlantOrders> {
    if (
        !Number.isInteger(n_rows) ||
        !Number.isInteger(n_columns) ||
        n_rows < 0 ||
        n_columns < 0 ||
        values.length !== n_rows * n_columns
    ) {
        throw new Error(
            `can't slant ${String(n_rows)} rows by ${String(n_columns)} columns from ${String(values.length)} values`,
        );
    }
    if (axes === "same" && n_rows !== n_columns) {
        throw new Error(`can't slant the same order of ${String(n_rows)} rows and ${String(n_columns)} columns`);
    }
    const is_one_sided = axes === "rows" || axes === "columns";
    if (other_positions !== null) {
        if (!is_one_sided) {
            throw new Error(`can't slant the ${axes} given the positions of the other axis`);
        }
        const n_others = axes === "rows" ? n_columns : n_rows;
        if (!is_permutation(other_positions, n_others)) {
            throw new Error(
                `can't slant the ${axes} given positions which aren't a permutation of ${String(n_others)}`,
            );
        }
    }
    const module = await loaded_module();
    const workspace_bytes =
        (n_rows * n_columns + SLANT_WORKSPACE_PER_AXIS_ENTRY * (n_rows + n_columns)) * Float64Array.BYTES_PER_ELEMENT;
    const positions_bytes = other_positions?.byteLength ?? 0;
    const rows_bytes = n_rows * Uint32Array.BYTES_PER_ELEMENT;
    const columns_bytes = n_columns * Uint32Array.BYTES_PER_ELEMENT;
    const spins_bytes = 2 * Uint32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(
        module,
        workspace_bytes + values.byteLength + positions_bytes + rows_bytes + columns_bytes + spins_bytes,
    );
    const values_offset = workspace_offset + workspace_bytes;
    const positions_offset = values_offset + values.byteLength;
    const rows_offset = positions_offset + positions_bytes;
    const columns_offset = rows_offset + rows_bytes;
    const spins_offset = columns_offset + columns_bytes;
    const buffer = module.exports.memory.buffer;
    new Float32Array(buffer, values_offset, values.length).set(values);
    if (other_positions !== null) {
        new Uint32Array(buffer, positions_offset, other_positions.length).set(other_positions);
    }
    const negative_index = module.exports.somegraphs_slant_f32(
        values_offset,
        n_rows,
        n_columns,
        SLANT_CODES[axes],
        is_pre_squared ? 1 : 0,
        other_positions === null ? 0 : positions_offset,
        workspace_offset,
        rows_offset,
        columns_offset,
        spins_offset,
    );
    if (negative_index >= 0) {
        const row = Math.floor(negative_index / n_columns);
        const column = negative_index % n_columns;
        throw new Error(
            `can't slant the pre-squared values: the value at row ${String(row)}, column ${String(column)} is negative`,
        );
    }
    // In the same mode, the order of the rows is that of both axes.
    const columns_order_offset = axes === "same" ? rows_offset : columns_offset;
    const [spins_1 = 0, spins_2 = 0] = new Uint32Array(buffer, spins_offset, 2);
    return {
        rows: axes === "columns" ? null : new Uint32Array(buffer, rows_offset, n_rows).slice(),
        columns: axes === "rows" ? null : new Uint32Array(buffer, columns_order_offset, n_columns).slice(),
        n_spins: [spins_1, spins_2],
    };
}

// Whether some values are a permutation of the indices from 0 to `n_indices` (excluded).
function is_permutation(indices: Uint32Array, n_indices: number): boolean {
    if (indices.length !== n_indices) {
        return false;
    }
    const is_seen = new Array<boolean>(n_indices).fill(false);
    for (const index of indices) {
        if (index >= n_indices || is_seen[index] === true) {
            return false;
        }
        is_seen[index] = true;
    }
    return true;
}

// Fail unless a tree of some entries has one merge fewer (none for no entries), and its order (if given) holds each
// leaf.
function check_tree_sizes(merges: TreeMerges, n_entries: number, order: Uint32Array | null): void {
    if (!Number.isInteger(n_entries) || n_entries < 0) {
        throw new Error(`can't order a tree of ${String(n_entries)} entries`);
    }
    const n_merges = Math.max(n_entries - 1, 0);
    for (const [name, array] of [
        ["lefts", merges.lefts],
        ["rights", merges.rights],
        ["heights", merges.heights],
        ["sizes", merges.sizes],
    ] as const) {
        if (array.length !== n_merges) {
            throw new Error(`can't order a tree of ${String(n_entries)} entries given ${String(array.length)} ${name}`);
        }
    }
    if (order !== null && order.length !== n_entries) {
        throw new Error(
            `can't order a tree of ${String(n_entries)} entries given ${String(order.length)} leaves in its order`,
        );
    }
}

// The byte offsets of the arrays of a tree in the WebAssembly memory.
interface TreeOffsets {
    readonly lefts: number;
    readonly rights: number;
    readonly heights: number;
    readonly sizes: number;
    readonly order: number;
}

// The number of bytes of a tree of some entries, with its order.
function tree_bytes(n_entries: number): number {
    return (4 * Math.max(n_entries - 1, 0) + n_entries) * Uint32Array.BYTES_PER_ELEMENT;
}

// Copy a tree (with its order, if given) into the WebAssembly memory at an offset. Return the offsets of its arrays.
function copy_tree(
    module: SomeGraphsModule,
    offset: number,
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array | null,
): TreeOffsets {
    const merges_bytes = Math.max(n_entries - 1, 0) * Uint32Array.BYTES_PER_ELEMENT;
    const offsets = {
        lefts: offset,
        rights: offset + merges_bytes,
        heights: offset + 2 * merges_bytes,
        sizes: offset + 3 * merges_bytes,
        order: offset + 4 * merges_bytes,
    };
    const buffer = module.exports.memory.buffer;
    new Uint32Array(buffer, offsets.lefts, merges.lefts.length).set(merges.lefts);
    new Uint32Array(buffer, offsets.rights, merges.rights.length).set(merges.rights);
    new Float32Array(buffer, offsets.heights, merges.heights.length).set(merges.heights);
    new Uint32Array(buffer, offsets.sizes, merges.sizes.length).set(merges.sizes);
    if (order !== null) {
        new Uint32Array(buffer, offsets.order, n_entries).set(order);
    }
    return offsets;
}

// The order of a tree which a call wrote into the WebAssembly memory.
function written_order(module: SomeGraphsModule, offsets: TreeOffsets, n_entries: number): Uint32Array {
    return new Uint32Array(module.exports.memory.buffer, offsets.order, n_entries).slice();
}

/** A tree in the layout of the schema's `Tree`, whose order is the left-first order of its merges. */
export interface OrderedTree extends TreeMerges {
    /** The leaf at each position. */
    readonly order: Uint32Array;
}

// The reoriented tree, and its order, which a call wrote into the WebAssembly memory.
function written_tree(
    module: SomeGraphsModule,
    offsets: TreeOffsets,
    merges: TreeMerges,
    n_entries: number,
): OrderedTree {
    const buffer = module.exports.memory.buffer;
    return {
        lefts: new Uint32Array(buffer, offsets.lefts, merges.lefts.length).slice(),
        rights: new Uint32Array(buffer, offsets.rights, merges.rights.length).slice(),
        heights: merges.heights.slice(),
        sizes: merges.sizes.slice(),
        order: written_order(module, offsets, n_entries),
    };
}

/**
 * Order the leaves of a tree with the left node of each merge first, in the SomeGraphs WebAssembly module.
 *
 * This is the order of a clustering (see {@link cluster}), whose left node of a merge is the one whose lowest leaf is
 * lower. The other orders of the branches of a tree take or make an order which keeps the leaves of each merge
 * contiguous, so it says which node of each merge comes first. They also swap the nodes of each merge whose right node
 * comes first in their order, so their order is the left-first order of their merges.
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @returns The leaf at each position.
 * @throws If there aren't `n_entries - 1` merges (none for no entries).
 */
export async function left_first_order(merges: TreeMerges, n_entries: number): Promise<Uint32Array> {
    check_tree_sizes(merges, n_entries, null);
    const module = await loaded_module();
    const workspace_bytes = TREE_ORDER_WORKSPACE_PER_ENTRY * n_entries * Uint32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(module, workspace_bytes + tree_bytes(n_entries));
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, null);
    module.exports.somegraphs_left_first_order(
        n_entries,
        offsets.lefts,
        offsets.rights,
        offsets.sizes,
        workspace_offset,
        offsets.order,
    );
    return written_order(module, offsets, n_entries);
}

/**
 * Order the branches of a tree as R's `hclust` does, in the SomeGraphs WebAssembly module.
 *
 * The tighter node of each merge comes first: a leaf before a merge, the lower of 2 leaves, and the lower of 2 merges.
 * Of 2 equally high merges, the one made first comes first (see `somegraphs_r_compatible_order_f32` in the C API).
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @returns The tree with the node of each merge which comes first on its left, and its order.
 * @throws If there aren't `n_entries - 1` merges (none for no entries).
 */
export async function r_compatible_order(merges: TreeMerges, n_entries: number): Promise<OrderedTree> {
    check_tree_sizes(merges, n_entries, null);
    const module = await loaded_module();
    const workspace_bytes = TREE_ORDER_WORKSPACE_PER_ENTRY * n_entries * Uint32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(module, workspace_bytes + tree_bytes(n_entries));
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, null);
    module.exports.somegraphs_r_compatible_order_f32(
        n_entries,
        offsets.lefts,
        offsets.rights,
        offsets.heights,
        offsets.sizes,
        workspace_offset,
        offsets.order,
    );
    return written_tree(module, offsets, merges, n_entries);
}

/**
 * Order the branches of a tree by the heuristic of Gruvaeus and Wainer (1972), in the SomeGraphs WebAssembly module.
 *
 * Each merge keeps its first node (in the given order) first. Each of its nodes may be reversed, so the 2 leaves which
 * meet in the middle are the nearest of the 4 choices. Of equally near choices, the first of: no reversal, the first
 * node, the second node, and both, wins (see `somegraphs_gruvaeus_wainer_order_f32` in the C API). Each distance is the
 * same as the entry of {@link pairwise_distances}'s matrix, but only the distances between such leaves are computed.
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @param order The current order of the leaves, which must keep the leaves of each merge contiguous.
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances.
 * @returns The tree with the node of each merge which comes first on its left, and its order.
 * @throws If there aren't `n_entries - 1` merges (none for no entries), `n_entries` leaves in the order, or `n_entries`
 *     times `n_features` values. Also if an entry is constant (for the correlation) or all zeros (for the cosine).
 */
export async function gruvaeus_wainer_order(
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array,
    values: Float32Array,
    n_features: number,
    metric: HeatmapMetric,
): Promise<OrderedTree> {
    check_tree_sizes(merges, n_entries, order);
    if (!Number.isInteger(n_features) || n_features < 0 || values.length !== n_entries * n_features) {
        throw new Error(
            `can't order a tree of ${String(n_entries)} entries by ${String(n_features)} features ` +
                `given ${String(values.length)} values`,
        );
    }
    const module = await loaded_module();
    const workspace_bytes =
        n_entries * (n_features + GRUVAEUS_WAINER_WORKSPACE_PER_ENTRY) * Float64Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(module, workspace_bytes + tree_bytes(n_entries) + values.byteLength);
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, order);
    const values_offset = workspace_offset + workspace_bytes + tree_bytes(n_entries);
    new Float32Array(module.exports.memory.buffer, values_offset, values.length).set(values);
    const bad_entry = module.exports.somegraphs_gruvaeus_wainer_order_f32(
        values_offset,
        n_entries,
        n_features,
        METRIC_CODES[metric],
        offsets.lefts,
        offsets.rights,
        offsets.sizes,
        workspace_offset,
        offsets.order,
    );
    if (bad_entry >= 0) {
        throw bad_entry_error(metric, bad_entry);
    }
    return written_tree(module, offsets, merges, n_entries);
}

/**
 * Order the branches of a tree toward target positions of its leaves, in the SomeGraphs WebAssembly module.
 *
 * The node of each merge whose leaves have the lower mean target goes first. The means are compared exactly. Of 2
 * equal means, the node which comes first in the given order stays first. A target order is reached exactly when the
 * tree allows it.
 *
 * The target of a leaf is its rank by its group code, its subgroup code, and its base position, in this order. The base
 * position is the leaf's given target position, or without these, its position in the given order. Only numbered
 * groups and subgroups add their codes. Named ones add nothing, since the tree already keeps each of them contiguous
 * (see `somegraphs_positions_order` in the C API).
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @param order The current order of the leaves, which must keep the leaves of each merge contiguous.
 * @param targets The target position of each leaf, if any, which must be a permutation of the positions.
 * @param groups The groups of the entries, if any.
 * @param subgroups The subgroups of the entries, if any, nested in the groups.
 * @returns The tree with the node of each merge which comes first on its left, and its order.
 * @throws If there aren't `n_entries - 1` merges (none for no entries), or `n_entries` leaves in the order, targets, or
 *     codes of each level. Also if the targets aren't a permutation, or there are subgroups without groups.
 */
export async function positions_order(
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array,
    targets: Uint32Array | null,
    groups: ClusteringLevel | null = null,
    subgroups: ClusteringLevel | null = null,
): Promise<OrderedTree> {
    check_tree_sizes(merges, n_entries, order);
    for (const [name, codes] of [
        ["targets", targets],
        ["groups", groups?.codes ?? null],
        ["subgroups", subgroups?.codes ?? null],
    ] as const) {
        if (codes !== null && codes.length !== n_entries) {
            throw new Error(`can't order a tree of ${String(n_entries)} entries given ${String(codes.length)} ${name}`);
        }
    }
    if (targets !== null && !is_permutation(targets, n_entries)) {
        throw new Error(`can't order a tree of ${String(n_entries)} entries given targets which aren't a permutation`);
    }
    if (groups === null && subgroups !== null) {
        throw new Error("can't order a tree by subgroups without groups");
    }
    const module = await loaded_module();
    const workspace_bytes = POSITIONS_WORKSPACE_PER_ENTRY * n_entries * BigUint64Array.BYTES_PER_ELEMENT;
    const codes_bytes = n_entries * Int32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(module, workspace_bytes + tree_bytes(n_entries) + 3 * codes_bytes);
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, order);
    const targets_offset = workspace_offset + workspace_bytes + tree_bytes(n_entries);
    const groups_offset = targets_offset + codes_bytes;
    const subgroups_offset = groups_offset + codes_bytes;
    const buffer = module.exports.memory.buffer;
    if (targets !== null) {
        new Uint32Array(buffer, targets_offset, n_entries).set(targets);
    }
    if (groups !== null) {
        new Int32Array(buffer, groups_offset, n_entries).set(groups.codes);
    }
    if (subgroups !== null) {
        new Int32Array(buffer, subgroups_offset, n_entries).set(subgroups.codes);
    }
    module.exports.somegraphs_positions_order(
        n_entries,
        offsets.lefts,
        offsets.rights,
        offsets.sizes,
        targets === null ? 0 : targets_offset,
        level_code(groups),
        groups_offset,
        level_code(subgroups),
        subgroups_offset,
        workspace_offset,
        offsets.order,
    );
    return written_tree(module, offsets, merges, n_entries);
}
