// Bindings of the numeric functions of the SomeGraphs WebAssembly module (built from the C sources in ../../c).

import { SOMEGRAPHS_WASM_BASE64 } from "./generated/somegraphs_wasm.ts";
import { beat, count_work } from "./heartbeats.ts";
import type { HeatmapLinkage, HeatmapMetric, OrderSource, TreeSource } from "./schema/types.ts";
import { InvalidGraphError, type Matrix, type NumberArray, type TreeArrays } from "./schema_support.ts";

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
    ): void;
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
        groups_level: number,
        groups: number,
        subgroups_level: number,
        subgroups: number,
        workspace: number,
        order: number,
    ): void;
    somegraphs_banded_anti_robinson_order_f32(
        values: number,
        n_entries: number,
        n_features: number,
        metric: number,
        lefts: number,
        rights: number,
        sizes: number,
        groups_level: number,
        groups: number,
        subgroups_level: number,
        subgroups: number,
        workspace: number,
        order: number,
    ): void;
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
    somegraphs_heatmap_workspace_size(
        n_rows: number,
        n_columns: number,
        rows: number,
        columns: number,
        n_placed_entries: number,
    ): bigint;
    somegraphs_place_heatmap_f32(
        entries: number,
        n_rows: number,
        n_columns: number,
        rows: number,
        columns: number,
        workspace: number,
        failure_where: number,
    ): number;
    somegraphs_place_heatmap_side_f32(
        entries: number,
        n_rows: number,
        n_columns: number,
        rows: number,
        columns: number,
        side_index: number,
        workspace: number,
        failure_where: number,
    ): number;
    somegraphs_place_heatmap_dependent_side_f32(
        entries: number,
        n_rows: number,
        n_columns: number,
        rows: number,
        columns: number,
        side_index: number,
        workspace: number,
        failure_where: number,
    ): number;
    somegraphs_point_labels_workspace_size(n_labels: number, n_places: number, n_markers: number): bigint;
    somegraphs_place_point_labels(
        n_labels: number,
        x_per_label: number,
        y_per_label: number,
        standoff_per_label: number,
        shape_per_label: number,
        n_shapes: number,
        n_places: number,
        ax_per_place: number,
        ay_per_place: number,
        cost_per_place: number,
        half_width_per_shape: number,
        half_height_per_shape: number,
        n_markers: number,
        x_per_marker: number,
        y_per_marker: number,
        radius_per_marker: number,
        plot_width: number,
        plot_height: number,
        workspace: number,
        ax_per_label: number,
        ay_per_label: number,
    ): void;
    somegraphs_points_density_workspace_size(n_points: number): bigint;
    somegraphs_points_density_f32(xs: number, ys: number, n_points: number, workspace: number, densities: number): void;
    somegraphs_hash64(bytes: number, n_bytes: number): bigint;
    somegraphs_sha2(bytes: number, n_bytes: number, n_digest_bits: number, digest: number): number;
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
const GRUVAEUS_WAINER_WORKSPACE_PER_ENTRY = 5;

// The number of Float64 values of the workspace of `somegraphs_banded_anti_robinson_order_f32` per entry, beyond one
// per feature. The workspace also holds the matrix of the Float32 distances, with one more row.
const BANDED_ANTI_ROBINSON_WORKSPACE_PER_ENTRY = 6;

// The number of 64-bit values of the workspace of `somegraphs_positions_order` per entry.
const POSITIONS_WORKSPACE_PER_ENTRY = 4;

// The module's exports, and the offset of the scratch region past the module's own data, which every call reuses.
interface SomeGraphsModule {
    exports: SomeGraphsExports;
    scratch_offset: number;
}

// The one instance of the module, once it is compiled.
let compiled: SomeGraphsModule | null = null;

// The module, compiling and instantiating it synchronously on its first use, so every function shares one instance,
// and the synchronous ones need no setup. Its long kernels beat through its one import, `env.beat`.
function compiled_module(): SomeGraphsModule {
    if (compiled === null) {
        const text = atob(SOMEGRAPHS_WASM_BASE64);
        const bytes = new Uint8Array(text.length);
        for (let index = 0; index < text.length; index += 1) {
            bytes[index] = text.charCodeAt(index);
        }
        const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { beat } });
        const exports = instance.exports as unknown as SomeGraphsExports;
        compiled = { exports, scratch_offset: exports.memory.buffer.byteLength };
    }
    return compiled;
}

// The module, for the functions whose API is asynchronous.
function loaded_module(): Promise<SomeGraphsModule> {
    return Promise.resolve(compiled_module());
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
 * An entry which is constant (for the correlation) or all zeros (for the cosine) is flat. Two flat entries are at
 * distance 0, and a flat entry is at distance 1 from any other entry.
 *
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_entries The number of entries.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances.
 * @returns The entries by entries matrix of the distances.
 * @throws If there aren't `n_entries` times `n_features` values.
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
    module.exports.somegraphs_pairwise_distances_f32(
        values_offset,
        n_entries,
        n_features,
        METRIC_CODES[metric],
        workspace_offset,
        distances_offset,
    );
    return new Float32Array(module.exports.memory.buffer, distances_offset, distances_length).slice();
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
        throw new InvalidGraphError(
            null,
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
 * Numbered groups and subgroups keep the order of their codes, which the given order must already have. A merge whose
 * nodes they order keeps that order, also when a node around it is reversed. Any other merge may also swap its nodes.
 * The tree must nest the levels, as {@link cluster} does.
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @param order The current order of the leaves, which must keep the leaves of each merge contiguous.
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances.
 * @param groups The groups of the entries, if any.
 * @param subgroups The subgroups of the entries, if any, nested in the groups.
 * @returns The tree with the node of each merge which comes first on its left, and its order.
 * @throws If there aren't `n_entries - 1` merges (none for no entries), `n_entries` leaves in the order, `n_entries`
 *     times `n_features` values, or `n_entries` codes of each level. Also if there are subgroups without groups.
 */
export async function gruvaeus_wainer_order(
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array,
    values: Float32Array,
    n_features: number,
    metric: HeatmapMetric,
    groups: ClusteringLevel | null = null,
    subgroups: ClusteringLevel | null = null,
): Promise<OrderedTree> {
    const workspace_values = n_entries * (n_features + GRUVAEUS_WAINER_WORKSPACE_PER_ENTRY);
    return reordered_tree(
        "somegraphs_gruvaeus_wainer_order_f32",
        workspace_values,
        merges,
        n_entries,
        order,
        values,
        n_features,
        metric,
        groups,
        subgroups,
    );
}

/**
 * Order the branches of a tree by the banded anti-Robinson method of Earle and Hurley (2015), in the SomeGraphs
 * WebAssembly module.
 *
 * The cost of an order adds the distance of each 2 leaves at most a fifth of the leaves apart (at least 2), weighted
 * more the nearer they are. Each pass visits the merges from the root down, and keeps the move of each which lowers
 * the cost the most, if any. Below 300 leaves, a move reverses the merge, its first node, its second node, or some of
 * these together. From 300 leaves, a move reverses the merge, or swaps its nodes (see
 * `somegraphs_banded_anti_robinson_order_f32` in the C API). This is R's `DendSer`, and Slanter's `ehclust` with
 * `branchorder = :banded_anti_robinson`, which start from the order of {@link gruvaeus_wainer_order}. The distances
 * between all the leaves are computed, so this needs memory for the matrix of their Float32 distances.
 *
 * Numbered groups and subgroups keep the order of their codes, as in {@link gruvaeus_wainer_order}.
 *
 * @param merges The merges of the tree, which must be valid (see `check_tree`).
 * @param n_entries The number of entries (leaves).
 * @param order The current order of the leaves, which must keep the leaves of each merge contiguous.
 * @param values The entries by features matrix of the values, which must be finite.
 * @param n_features The number of features of each entry.
 * @param metric The metric of the distances.
 * @param groups The groups of the entries, if any.
 * @param subgroups The subgroups of the entries, if any, nested in the groups.
 * @returns The tree with the node of each merge which comes first on its left, and its order.
 * @throws As {@link gruvaeus_wainer_order} does.
 */
export async function banded_anti_robinson_order(
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array,
    values: Float32Array,
    n_features: number,
    metric: HeatmapMetric,
    groups: ClusteringLevel | null = null,
    subgroups: ClusteringLevel | null = null,
): Promise<OrderedTree> {
    const workspace_values =
        n_entries * (n_features + BANDED_ANTI_ROBINSON_WORKSPACE_PER_ENTRY) + (n_entries * (n_entries + 1)) / 2;
    return reordered_tree(
        "somegraphs_banded_anti_robinson_order_f32",
        workspace_values,
        merges,
        n_entries,
        order,
        values,
        n_features,
        metric,
        groups,
        subgroups,
    );
}

// The exports of the module which reorder the branches of a tree by the distances between its leaves.
type ReorderExport = "somegraphs_gruvaeus_wainer_order_f32" | "somegraphs_banded_anti_robinson_order_f32";

// Reorder the branches of a tree by the distances between its leaves (see `gruvaeus_wainer_order`), by an export of
// the module whose workspace takes some Float64 values.
async function reordered_tree(
    reorder: ReorderExport,
    workspace_values: number,
    merges: TreeMerges,
    n_entries: number,
    order: Uint32Array,
    values: Float32Array,
    n_features: number,
    metric: HeatmapMetric,
    groups: ClusteringLevel | null,
    subgroups: ClusteringLevel | null,
): Promise<OrderedTree> {
    check_tree_sizes(merges, n_entries, order);
    if (!Number.isInteger(n_features) || n_features < 0 || values.length !== n_entries * n_features) {
        throw new Error(
            `can't order a tree of ${String(n_entries)} entries by ${String(n_features)} features ` +
                `given ${String(values.length)} values`,
        );
    }
    check_levels(n_entries, groups, subgroups);
    const module = await loaded_module();
    const workspace_bytes = workspace_values * Float64Array.BYTES_PER_ELEMENT;
    const codes_bytes = n_entries * Int32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(
        module,
        workspace_bytes + tree_bytes(n_entries) + values.byteLength + 2 * codes_bytes,
    );
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, order);
    const values_offset = workspace_offset + workspace_bytes + tree_bytes(n_entries);
    const groups_offset = values_offset + values.byteLength;
    const subgroups_offset = groups_offset + codes_bytes;
    new Float32Array(module.exports.memory.buffer, values_offset, values.length).set(values);
    write_levels(module, groups_offset, groups, subgroups_offset, subgroups);
    module.exports[reorder](
        values_offset,
        n_entries,
        n_features,
        METRIC_CODES[metric],
        offsets.lefts,
        offsets.rights,
        offsets.sizes,
        level_code(groups),
        groups_offset,
        level_code(subgroups),
        subgroups_offset,
        workspace_offset,
        offsets.order,
    );
    return written_tree(module, offsets, merges, n_entries);
}

// Check the levels of the entries of a tree: the codes of each level are one per entry, and subgroups have groups.
function check_levels(n_entries: number, groups: ClusteringLevel | null, subgroups: ClusteringLevel | null): void {
    for (const [name, level] of [
        ["groups", groups],
        ["subgroups", subgroups],
    ] as const) {
        if (level !== null && level.codes.length !== n_entries) {
            throw new Error(
                `can't order a tree of ${String(n_entries)} entries given ${String(level.codes.length)} ${name}`,
            );
        }
    }
    if (groups === null && subgroups !== null) {
        throw new Error("can't order a tree by subgroups without groups");
    }
}

// Write the codes of the levels of the entries, if any, to the module's memory.
function write_levels(
    module: SomeGraphsModule,
    groups_offset: number,
    groups: ClusteringLevel | null,
    subgroups_offset: number,
    subgroups: ClusteringLevel | null,
): void {
    const buffer = module.exports.memory.buffer;
    if (groups !== null) {
        new Int32Array(buffer, groups_offset, groups.codes.length).set(groups.codes);
    }
    if (subgroups !== null) {
        new Int32Array(buffer, subgroups_offset, subgroups.codes.length).set(subgroups.codes);
    }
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
    if (targets !== null && targets.length !== n_entries) {
        throw new Error(`can't order a tree of ${String(n_entries)} entries given ${String(targets.length)} targets`);
    }
    check_levels(n_entries, groups, subgroups);
    if (targets !== null && !is_permutation(targets, n_entries)) {
        throw new Error(`can't order a tree of ${String(n_entries)} entries given targets which aren't a permutation`);
    }
    const module = await loaded_module();
    const workspace_bytes = POSITIONS_WORKSPACE_PER_ENTRY * n_entries * BigUint64Array.BYTES_PER_ELEMENT;
    const codes_bytes = n_entries * Int32Array.BYTES_PER_ELEMENT;
    const workspace_offset = scratch(module, workspace_bytes + tree_bytes(n_entries) + 3 * codes_bytes);
    const offsets = copy_tree(module, workspace_offset + workspace_bytes, merges, n_entries, order);
    const targets_offset = workspace_offset + workspace_bytes + tree_bytes(n_entries);
    const groups_offset = targets_offset + codes_bytes;
    const subgroups_offset = groups_offset + codes_bytes;
    if (targets !== null) {
        new Uint32Array(module.exports.memory.buffer, targets_offset, n_entries).set(targets);
    }
    write_levels(module, groups_offset, groups, subgroups_offset, subgroups);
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

// The values of the C `enum somegraphs_tree_source`, by the tree sources, and for no tree.
const TREE_SOURCE_CODES: Readonly<Record<TreeSource, number>> = {
    GivenTree: 1,
    ClusteredTree: 2,
    OrderTree: 3,
    SameTree: 4,
};
const NO_TREE = 0;

// The values of the C `enum somegraphs_order_source`, by the order sources.
const ORDER_SOURCE_CODES: Readonly<Record<OrderSource, number>> = {
    GivenTreeOrder: 0,
    BandedAntiRobinsonTreeReorder: 1,
    GruvaeusWainerTreeReorder: 2,
    RCompatibleTreeReorder: 3,
    GivenOrder: 4,
    EntryOrder: 5,
    SlantedOrder: 6,
    SlantedPreSquaredOrder: 7,
    SameOrder: 8,
};

// The index of each field of the C `struct somegraphs_heatmap_side`, which takes 32 bits in WebAssembly.
const SIDE_FIELDS = {
    arrange_by: 0,
    mask: 1,
    given_order: 2,
    groups: 3,
    subgroups: 4,
    given_lefts: 5,
    given_rights: 6,
    given_heights: 7,
    given_sizes: 8,
    given_tree_order: 9,
    order: 10,
    lefts: 11,
    rights: 12,
    heights: 13,
    sizes: 14,
    tree_source: 15,
    order_source: 16,
    linkage: 17,
    metric: 18,
    n_arrange_by_features: 19,
    groups_level: 20,
    subgroups_level: 21,
    is_hidden_included: 22,
} as const;

// The number of 32-bit fields of the C `struct somegraphs_heatmap_side`.
const SIDE_FIELDS_COUNT = 23;

// The values of the C `enum somegraphs_placement_failure`.
const NEGATIVE_WEIGHT_FAILURE = 1;

// The most bytes of the memory of a WebAssembly module, whose addresses are 32 bits.
const MAX_MEMORY_BYTES = 2 ** 32;

// The alignment of every buffer of a placement, which the workspace needs.
const PLACEMENT_ALIGNMENT = 8;

/** The data and the choices of a side (the rows or the columns) of a heatmap, for {@link place_heatmap_arrays}. */
export interface HeatmapSideInputs {
    /** Where the tree comes from, or `null` for no tree. */
    readonly tree_source: TreeSource | null;
    /** Where the order comes from. */
    readonly order_source: OrderSource;
    /** The linkage of a built tree (clustered, or around the target order). */
    readonly linkage: HeatmapLinkage;
    /** The metric of the distances of a built tree, or of a Gruvaeus-Wainer order. */
    readonly metric: HeatmapMetric;
    /**
     * The side's `arrange_by` matrix, or `null` to use the entries. The rows' matrix is the rows by the features. The
     * columns' matrix is the features by the columns.
     */
    readonly arrange_by: Matrix<NumberArray> | null;
    /** Whether each entry is shown, or `null` if all are. */
    readonly mask: readonly boolean[] | null;
    /** Whether the hidden entries take part in the placement (the schema's `include_hidden`). */
    readonly is_hidden_included: boolean;
    /** The given order (for `GivenOrder`): the entry at each position. */
    readonly given_order: ArrayLike<number> | null;
    /** The groups of the entries, if any. Only a clustered tree uses them. */
    readonly groups: ClusteringLevel | null;
    /** The subgroups of the entries, if any, nested in the groups. */
    readonly subgroups: ClusteringLevel | null;
    /** The given tree (for `GivenTree`), whose order is the left-first order of its merges. */
    readonly given_tree: TreeArrays | null;
}

/** The entries of a heatmap, and the data and the choices of its sides, for {@link place_heatmap_arrays}. */
export interface HeatmapInputs {
    /** The rows by columns matrix of the entries, which must be finite. */
    readonly entries: Matrix<NumberArray>;
    /** The rows. */
    readonly rows: HeatmapSideInputs;
    /** The columns. */
    readonly columns: HeatmapSideInputs;
}

/** The placement of a side of a heatmap (see {@link place_heatmap_arrays}). */
export interface SidePlacementArrays {
    /** The entry at each position. */
    readonly order: Uint32Array;
    /** The merges of the side's tree, whose left-first order is the order, or `null` if it has no tree. */
    readonly tree: TreeMerges | null;
}

/** The placements of the rows and the columns of a heatmap (see {@link place_heatmap_arrays}). */
export interface HeatmapPlacementArrays {
    /** The placement of the rows. */
    readonly rows: SidePlacementArrays;
    /** The placement of the columns. */
    readonly columns: SidePlacementArrays;
}

/** The memory which the placement of a heatmap needs (see {@link place_heatmap_arrays}). */
export interface HeatmapMemory {
    /** The bytes of the module's memory which the placement needs, from its start. */
    readonly n_bytes: number;
    /** The most bytes of the module's memory. */
    readonly max_bytes: number;
    /** The number of the rows, and of the columns, which take part in the placement. */
    readonly n_placed_entries: readonly [number, number];
}

// The sides of a heatmap.
const HEATMAP_SIDES = ["rows", "columns"] as const;

// A side of a heatmap.
type HeatmapSide = (typeof HEATMAP_SIDES)[number];

// The byte offsets of the buffers of a side of a heatmap in the WebAssembly memory (0 for none).
interface SideOffsets {
    readonly struct: number;
    readonly mask: number;
    readonly arrange_by: number;
    readonly given_order: number;
    readonly groups: number;
    readonly subgroups: number;
    readonly given_lefts: number;
    readonly given_rights: number;
    readonly given_heights: number;
    readonly given_sizes: number;
    readonly given_tree_order: number;
    readonly order: number;
    readonly lefts: number;
    readonly rights: number;
    readonly heights: number;
    readonly sizes: number;
}

// The byte offsets of the inputs and the outputs of the placement of a heatmap in the WebAssembly memory.
interface HeatmapOffsets {
    readonly entries: number;
    readonly sides: Readonly<Record<HeatmapSide, SideOffsets>>;
    readonly workspace: number;
    readonly failure_where: number;
}

// The module which placed a heatmap (or one of its sides), and where the placement is in its memory.
interface PlacedHeatmap {
    readonly module: SomeGraphsModule;
    readonly offsets: HeatmapOffsets;
}

/**
 * Place the rows and the columns of a heatmap in the SomeGraphs WebAssembly module: the final order of each side, and
 * its tree if it has one (see `somegraphs_place_heatmap_f32` in the C API).
 *
 * The sources of the sides must be resolved and valid. A side whose hidden entries don't take part leaves them out of
 * its own placement and of the other side's data, and puts them last. A side which copies the other side is placed
 * after it, and so is a side which slants the entries alone. The memory of the module grows only when it is too small:
 * first for the sides' masks, which the size of the workspace depends on, then once for everything else. The entries
 * are copied into it once, and the matrices of the distances never leave it.
 *
 * @param inputs The entries, and the data and the choices of the sides.
 * @param check_memory Given the memory which the placement needs, fail if it shouldn't take place, before the memory
 *     grows.
 * @returns The placements of the rows and the columns.
 * @throws If the data of a side doesn't fit its number of entries. Also if the placement needs more memory than the
 *     module can have, or the memory can't grow. Also if a pre-squared value of a slant is negative.
 */
export async function place_heatmap_arrays(
    inputs: HeatmapInputs,
    check_memory: ((memory: HeatmapMemory) => void) | null = null,
): Promise<HeatmapPlacementArrays> {
    const { entries } = inputs;
    const placed = await placed_heatmap(inputs, check_memory, (module, offsets) =>
        module.exports.somegraphs_place_heatmap_f32(
            offsets.entries,
            entries.rows,
            entries.columns,
            offsets.sides.rows.struct,
            offsets.sides.columns.struct,
            offsets.workspace,
            offsets.failure_where,
        ),
    );
    return {
        rows: written_side(placed.module, inputs.rows, placed.offsets.sides.rows, entries.rows),
        columns: written_side(placed.module, inputs.columns, placed.offsets.sides.columns, entries.columns),
    };
}

/**
 * Place one independent side of a heatmap in the SomeGraphs WebAssembly module: its final order, and its tree if it
 * has one (see `somegraphs_place_heatmap_side_f32` in the C API). This is the placement which
 * {@link place_heatmap_arrays} gives the side, and it needs the same memory.
 *
 * A side is independent unless it copies the other side's order or tree, or slants the entries (rather than an
 * `arrange_by` matrix) while the other side doesn't copy its order.
 *
 * @param inputs The entries, and the data and the choices of the sides.
 * @param side The side to place, which must be independent.
 * @param check_memory Given the memory which the placement needs, fail if it shouldn't take place, before the memory
 *     grows.
 * @returns The placement of the side.
 * @throws As {@link place_heatmap_arrays} does. Also if the side is dependent, or both sides are (the module traps).
 */
export async function place_heatmap_side_arrays(
    inputs: HeatmapInputs,
    side: HeatmapSide,
    check_memory: ((memory: HeatmapMemory) => void) | null = null,
): Promise<SidePlacementArrays> {
    const { entries } = inputs;
    const placed = await placed_heatmap(inputs, check_memory, (module, offsets) =>
        module.exports.somegraphs_place_heatmap_side_f32(
            offsets.entries,
            entries.rows,
            entries.columns,
            offsets.sides.rows.struct,
            offsets.sides.columns.struct,
            HEATMAP_SIDES.indexOf(side),
            offsets.workspace,
            offsets.failure_where,
        ),
    );
    return written_side(placed.module, inputs[side], placed.offsets.sides[side], entries[side]);
}

/**
 * Place one dependent side of a heatmap in the SomeGraphs WebAssembly module, given the placement of the other side:
 * the side's final order, and its tree if it has one (see `somegraphs_place_heatmap_dependent_side_f32` in the C API).
 * This is the placement which {@link place_heatmap_arrays} gives the side, when it gives the other side that
 * placement. It needs the same memory.
 *
 * @param inputs The entries, and the data and the choices of the sides.
 * @param side The side to place, which must be dependent, while the other side is independent (see
 *     {@link place_heatmap_side_arrays}).
 * @param other_placement The placement of the other side, as {@link place_heatmap_side_arrays} or
 *     {@link place_heatmap_arrays} gives it.
 * @param check_memory Given the memory which the placement needs, fail if it shouldn't take place, before the memory
 *     grows.
 * @returns The placement of the side.
 * @throws As {@link place_heatmap_arrays} does. Also if the placement of the other side doesn't fit its entries, or
 *     has a tree while the other side has none (or the other way around). Also if the side is independent, or both
 *     sides are dependent (the module traps).
 */
export async function place_heatmap_dependent_side_arrays(
    inputs: HeatmapInputs,
    side: HeatmapSide,
    other_placement: SidePlacementArrays,
    check_memory: ((memory: HeatmapMemory) => void) | null = null,
): Promise<SidePlacementArrays> {
    const { entries } = inputs;
    const other = side === "rows" ? "columns" : "rows";
    check_side_placement(other, inputs[other], other_placement, entries[other]);
    const placed = await placed_heatmap(inputs, check_memory, (module, offsets) => {
        write_side_placement(module, other_placement, offsets.sides[other]);
        return module.exports.somegraphs_place_heatmap_dependent_side_f32(
            offsets.entries,
            entries.rows,
            entries.columns,
            offsets.sides.rows.struct,
            offsets.sides.columns.struct,
            HEATMAP_SIDES.indexOf(side),
            offsets.workspace,
            offsets.failure_where,
        );
    });
    return written_side(placed.module, inputs[side], placed.offsets.sides[side], entries[side]);
}

// Place a heatmap, or one of its sides, in the SomeGraphs WebAssembly module (see `place_heatmap_arrays`). The inputs
// are written into its memory, then an entry of the C API is called, which returns the C
// `enum somegraphs_placement_failure`. Fail on a failure.
async function placed_heatmap(
    inputs: HeatmapInputs,
    check_memory: ((memory: HeatmapMemory) => void) | null,
    place: (module: SomeGraphsModule, offsets: HeatmapOffsets) => number,
): Promise<PlacedHeatmap> {
    const { entries } = inputs;
    for (const side of HEATMAP_SIDES) {
        check_side_inputs(side, inputs[side], entries[side]);
    }
    const module = await loaded_module();
    let end = module.scratch_offset;
    const take = (n_bytes: number): number => {
        const offset = end;
        end += Math.ceil(n_bytes / PLACEMENT_ALIGNMENT) * PLACEMENT_ALIGNMENT;
        return offset;
    };
    // What the size of the workspace depends on comes first: the structs of the sides and their masks.
    const structs = { rows: take(SIDE_FIELDS_COUNT * 4), columns: take(SIDE_FIELDS_COUNT * 4) };
    const masks = {
        rows: inputs.rows.mask === null ? 0 : take(entries.rows),
        columns: inputs.columns.mask === null ? 0 : take(entries.columns),
    };
    const n_placed_offset = take(2 * Uint32Array.BYTES_PER_ELEMENT);
    const entries_offset = take(entries.values.length * Float32Array.BYTES_PER_ELEMENT);
    const offsets = {
        rows: side_offsets(inputs.rows, entries.rows, structs.rows, masks.rows, take),
        columns: side_offsets(inputs.columns, entries.columns, structs.columns, masks.columns, take),
    };
    const failure_offset = take(2 * Uint32Array.BYTES_PER_ELEMENT);
    const workspace_offset = end;

    grow_memory(module, n_placed_offset + 2 * Uint32Array.BYTES_PER_ELEMENT);
    for (const side of HEATMAP_SIDES) {
        write_side_struct(module, side, inputs[side], offsets[side]);
        const mask = inputs[side].mask;
        if (mask !== null) {
            new Uint8Array(module.exports.memory.buffer, offsets[side].mask, mask.length).set(
                mask.map((is_shown) => (is_shown ? 1 : 0)),
            );
        }
    }
    const workspace_bytes = Number(
        module.exports.somegraphs_heatmap_workspace_size(
            entries.rows,
            entries.columns,
            structs.rows,
            structs.columns,
            n_placed_offset,
        ),
    );
    const n_placed = new Uint32Array(module.exports.memory.buffer, n_placed_offset, 2);
    const [n_placed_rows = 0, n_placed_columns = 0] = n_placed;
    const memory: HeatmapMemory = {
        n_bytes: workspace_offset + workspace_bytes,
        max_bytes: MAX_MEMORY_BYTES,
        n_placed_entries: [n_placed_rows, n_placed_columns],
    };
    check_memory?.(memory);
    if (memory.n_bytes > MAX_MEMORY_BYTES) {
        throw new Error(
            `can't place a heatmap of ${String(entries.rows)} rows by ${String(entries.columns)} columns: it needs ` +
                `${String(memory.n_bytes)} bytes of WebAssembly memory, more than ${String(MAX_MEMORY_BYTES)}`,
        );
    }
    grow_memory(module, memory.n_bytes);

    write_row_major(entries, new Float32Array(module.exports.memory.buffer, entries_offset, entries.values.length));
    for (const side of HEATMAP_SIDES) {
        write_side_data(module, inputs[side], offsets[side]);
    }
    const heatmap_offsets: HeatmapOffsets = {
        entries: entries_offset,
        sides: offsets,
        workspace: workspace_offset,
        failure_where: failure_offset,
    };
    const failure = place(module, heatmap_offsets);
    if (failure !== 0) {
        const [side_index = 0, index = 0] = new Uint32Array(module.exports.memory.buffer, failure_offset, 2);
        throw placement_failure_error(failure, HEATMAP_SIDES[side_index] ?? "rows", index);
    }
    return { module, offsets: heatmap_offsets };
}

// Fail unless the data of a side fits its number of entries.
function check_side_inputs(side: HeatmapSide, side_inputs: HeatmapSideInputs, n_entries: number): void {
    const n_merges = Math.max(n_entries - 1, 0);
    const lengths: [string, number | undefined, number][] = [
        ["mask", side_inputs.mask?.length, n_entries],
        ["given order", side_inputs.given_order?.length, n_entries],
        ["groups", side_inputs.groups?.codes.length, n_entries],
        ["subgroups", side_inputs.subgroups?.codes.length, n_entries],
        ["arrange_by", side_inputs.arrange_by?.[side], n_entries],
        ["given tree's order", side_inputs.given_tree?.order.length, n_entries],
        ["given tree's lefts", side_inputs.given_tree?.lefts.length, n_merges],
        ["given tree's rights", side_inputs.given_tree?.rights.length, n_merges],
        ["given tree's heights", side_inputs.given_tree?.heights.length, n_merges],
        ["given tree's sizes", side_inputs.given_tree?.sizes.length, n_merges],
    ];
    for (const [name, length, expected_length] of lengths) {
        if (length !== undefined && length !== expected_length) {
            throw new Error(
                `can't place the ${String(n_entries)} heatmap ${side} given ${String(length)} entries of the ${name}`,
            );
        }
    }
}

// Fail unless the placement of a side fits its number of entries, and has a tree exactly when the side has one.
function check_side_placement(
    side: HeatmapSide,
    side_inputs: HeatmapSideInputs,
    placement: SidePlacementArrays,
    n_entries: number,
): void {
    const n_merges = Math.max(n_entries - 1, 0);
    const tree = placement.tree;
    const is_tree_fitting =
        tree === null
            ? side_inputs.tree_source === null
            : side_inputs.tree_source !== null &&
              [tree.lefts, tree.rights, tree.heights, tree.sizes].every((values) => values.length === n_merges);
    if (placement.order.length !== n_entries || !is_tree_fitting) {
        throw new Error(`can't place a heatmap given a placement of its ${side} which doesn't fit them`);
    }
}

// Take the buffers of a side of a heatmap, beside its struct and its mask (see `place_heatmap_arrays`).
function side_offsets(
    side_inputs: HeatmapSideInputs,
    n_entries: number,
    struct: number,
    mask: number,
    take: (n_bytes: number) => number,
): SideOffsets {
    const entries_bytes = n_entries * Uint32Array.BYTES_PER_ELEMENT;
    const merges_bytes = Math.max(n_entries - 1, 0) * Uint32Array.BYTES_PER_ELEMENT;
    const given_tree = side_inputs.given_tree;
    const has_tree = side_inputs.tree_source !== null;
    const arrange_by = side_inputs.arrange_by;
    return {
        struct,
        mask,
        arrange_by: arrange_by === null ? 0 : take(arrange_by.values.length * Float32Array.BYTES_PER_ELEMENT),
        given_order: side_inputs.given_order === null ? 0 : take(entries_bytes),
        groups: side_inputs.groups === null ? 0 : take(entries_bytes),
        subgroups: side_inputs.subgroups === null ? 0 : take(entries_bytes),
        given_lefts: given_tree === null ? 0 : take(merges_bytes),
        given_rights: given_tree === null ? 0 : take(merges_bytes),
        given_heights: given_tree === null ? 0 : take(merges_bytes),
        given_sizes: given_tree === null ? 0 : take(merges_bytes),
        given_tree_order: given_tree === null ? 0 : take(entries_bytes),
        order: take(entries_bytes),
        lefts: has_tree ? take(merges_bytes) : 0,
        rights: has_tree ? take(merges_bytes) : 0,
        heights: has_tree ? take(merges_bytes) : 0,
        sizes: has_tree ? take(merges_bytes) : 0,
    };
}

// Grow the memory of the module to hold at least some bytes.
function grow_memory(module: SomeGraphsModule, n_bytes: number): void {
    const n_missing_bytes = n_bytes - module.exports.memory.buffer.byteLength;
    if (n_missing_bytes > 0) {
        try {
            module.exports.memory.grow(Math.ceil(n_missing_bytes / PAGE_SIZE));
        } catch (error) {
            const message = `can't grow the WebAssembly memory to ${String(n_bytes)} bytes`; // UNTESTED
            throw new Error(message, { cause: error }); // UNTESTED
        }
    }
}

// Write the struct of a side of a heatmap into the WebAssembly memory.
function write_side_struct(
    module: SomeGraphsModule,
    side: HeatmapSide,
    side_inputs: HeatmapSideInputs,
    offsets: SideOffsets,
): void {
    const arrange_by = side_inputs.arrange_by;
    const words = new Uint32Array(module.exports.memory.buffer, offsets.struct, SIDE_FIELDS_COUNT);
    words[SIDE_FIELDS.tree_source] =
        side_inputs.tree_source === null ? NO_TREE : TREE_SOURCE_CODES[side_inputs.tree_source];
    words[SIDE_FIELDS.order_source] = ORDER_SOURCE_CODES[side_inputs.order_source];
    words[SIDE_FIELDS.linkage] = LINKAGE_CODES[side_inputs.linkage];
    words[SIDE_FIELDS.metric] = METRIC_CODES[side_inputs.metric];
    words[SIDE_FIELDS.arrange_by] = offsets.arrange_by;
    words[SIDE_FIELDS.n_arrange_by_features] =
        arrange_by === null ? 0 : arrange_by[side === "rows" ? "columns" : "rows"];
    words[SIDE_FIELDS.mask] = offsets.mask;
    words[SIDE_FIELDS.is_hidden_included] = side_inputs.is_hidden_included ? 1 : 0;
    words[SIDE_FIELDS.given_order] = offsets.given_order;
    words[SIDE_FIELDS.groups_level] = level_code(side_inputs.groups);
    words[SIDE_FIELDS.groups] = offsets.groups;
    words[SIDE_FIELDS.subgroups_level] = level_code(side_inputs.subgroups);
    words[SIDE_FIELDS.subgroups] = offsets.subgroups;
    words[SIDE_FIELDS.given_lefts] = offsets.given_lefts;
    words[SIDE_FIELDS.given_rights] = offsets.given_rights;
    words[SIDE_FIELDS.given_heights] = offsets.given_heights;
    words[SIDE_FIELDS.given_sizes] = offsets.given_sizes;
    words[SIDE_FIELDS.given_tree_order] = offsets.given_tree_order;
    words[SIDE_FIELDS.order] = offsets.order;
    words[SIDE_FIELDS.lefts] = offsets.lefts;
    words[SIDE_FIELDS.rights] = offsets.rights;
    words[SIDE_FIELDS.heights] = offsets.heights;
    words[SIDE_FIELDS.sizes] = offsets.sizes;
}

// Write the values of a matrix into a Float32 array, row by row.
function write_row_major(matrix: Matrix<NumberArray>, target: Float32Array): void {
    if (matrix.layout === "row_major") {
        target.set(matrix.values);
        return;
    }
    for (let row = 0; row < matrix.rows; row += 1) {
        for (let column = 0; column < matrix.columns; column += 1) {
            target[row * matrix.columns + column] = matrix.values[column * matrix.rows + row] as number;
        }
    }
}

// Write the data of a side of a heatmap (beside its struct and its mask) into the WebAssembly memory.
function write_side_data(module: SomeGraphsModule, side_inputs: HeatmapSideInputs, offsets: SideOffsets): void {
    const buffer = module.exports.memory.buffer;
    const { arrange_by, given_order, groups, subgroups, given_tree } = side_inputs;
    if (arrange_by !== null) {
        write_row_major(arrange_by, new Float32Array(buffer, offsets.arrange_by, arrange_by.values.length));
    }
    if (given_order !== null) {
        new Uint32Array(buffer, offsets.given_order, given_order.length).set(given_order);
    }
    if (groups !== null) {
        new Int32Array(buffer, offsets.groups, groups.codes.length).set(groups.codes);
    }
    if (subgroups !== null) {
        new Int32Array(buffer, offsets.subgroups, subgroups.codes.length).set(subgroups.codes);
    }
    if (given_tree !== null) {
        new Uint32Array(buffer, offsets.given_lefts, given_tree.lefts.length).set(given_tree.lefts);
        new Uint32Array(buffer, offsets.given_rights, given_tree.rights.length).set(given_tree.rights);
        new Float32Array(buffer, offsets.given_heights, given_tree.heights.length).set(given_tree.heights);
        new Uint32Array(buffer, offsets.given_sizes, given_tree.sizes.length).set(given_tree.sizes);
        new Uint32Array(buffer, offsets.given_tree_order, given_tree.order.length).set(given_tree.order);
    }
}

// The placement of a side of a heatmap which `somegraphs_place_heatmap_f32` wrote into the WebAssembly memory.
function written_side(
    module: SomeGraphsModule,
    side_inputs: HeatmapSideInputs,
    offsets: SideOffsets,
    n_entries: number,
): SidePlacementArrays {
    const buffer = module.exports.memory.buffer;
    const n_merges = Math.max(n_entries - 1, 0);
    return {
        order: new Uint32Array(buffer, offsets.order, n_entries).slice(),
        tree:
            side_inputs.tree_source === null
                ? null
                : {
                      lefts: new Uint32Array(buffer, offsets.lefts, n_merges).slice(),
                      rights: new Uint32Array(buffer, offsets.rights, n_merges).slice(),
                      heights: new Float32Array(buffer, offsets.heights, n_merges).slice(),
                      sizes: new Uint32Array(buffer, offsets.sizes, n_merges).slice(),
                  },
    };
}

// Write the placement of a side of a heatmap into the side's outputs in the WebAssembly memory (the inverse of
// `written_side`).
function write_side_placement(module: SomeGraphsModule, placement: SidePlacementArrays, offsets: SideOffsets): void {
    const buffer = module.exports.memory.buffer;
    new Uint32Array(buffer, offsets.order, placement.order.length).set(placement.order);
    const tree = placement.tree;
    if (tree !== null) {
        new Uint32Array(buffer, offsets.lefts, tree.lefts.length).set(tree.lefts);
        new Uint32Array(buffer, offsets.rights, tree.rights.length).set(tree.rights);
        new Float32Array(buffer, offsets.heights, tree.heights.length).set(tree.heights);
        new Uint32Array(buffer, offsets.sizes, tree.sizes.length).set(tree.sizes);
    }
}

// The error of a failure of the placement of a heatmap (or of one of its sides) in the C API, of a side, at an index.
function placement_failure_error(failure: number, side: HeatmapSide, index: number): Error {
    if (failure === NEGATIVE_WEIGHT_FAILURE) {
        return new InvalidGraphError(
            null,
            `can't slant the pre-squared values of the heatmap ${side}: ` +
                `the value at index ${String(index)} is negative`,
        );
    }
    return new Error(`internal error: the failure ${String(failure)} of placing a heatmap`); // UNTESTED
}

/** The candidate places of the labels of one shape, for {@link place_point_labels_arrays}. */
export interface LabelPlaces {
    /** Half the width of the box of the labels. */
    readonly half_width: number;
    /** Half the height of the box of the labels. */
    readonly half_height: number;
    /** The horizontal offset, in whole pixels, of the center of the box of each place from its point. */
    readonly ax_per_place: Int32Array;
    /** The vertical offset, in whole pixels (down), of the center of the box of each place from its point. */
    readonly ay_per_place: Int32Array;
    /** The cost of each place of turning away from the direction of the labels, and of lengthening their lines. */
    readonly cost_per_place: Float64Array;
}

/**
 * The labels of points, the markers and the plot area, for {@link place_point_labels_arrays}. All are in pixels from
 * the top left of the plot area.
 */
export interface PointLabelsArrays {
    /** The X of the point of each label. */
    readonly x_per_label: ArrayLike<number>;
    /** The Y of the point of each label. */
    readonly y_per_label: ArrayLike<number>;
    /** The distance from its point at which the line of each label starts, as in its shape. */
    readonly standoff_per_label: ArrayLike<number>;
    /** The index of the shape of each label in the `places_per_shape`. */
    readonly shape_per_label: ArrayLike<number>;
    /** The candidate places of each shape, all with the same number of places. */
    readonly places_per_shape: readonly LabelPlaces[];
    /** The X of the center of each marker. */
    readonly x_per_marker: ArrayLike<number>;
    /** The Y of the center of each marker. */
    readonly y_per_marker: ArrayLike<number>;
    /** The radius of each marker. */
    readonly radius_per_marker: ArrayLike<number>;
    /** The width of the plot area. */
    readonly plot_width: number;
    /** The height of the plot area. */
    readonly plot_height: number;
}

/**
 * Place the labels of points in the SomeGraphs WebAssembly module: choose one of the candidate places of each label
 * (see `somegraphs_place_point_labels` in the C API). The module is compiled on its first use, so this needs no setup.
 *
 * The inputs must be valid (see `place_point_labels`): finite, so every label has a place of a finite cost. The memory
 * of the module grows only when it is too small.
 *
 * @param inputs The labels, their shapes, the markers and the plot area.
 * @returns The `ax` and the `ay` of the place of each label.
 * @throws If the shapes have different numbers of places. Also if the placement needs more memory than the module can
 *     have, or the memory can't grow.
 */
export function place_point_labels_arrays(inputs: PointLabelsArrays): readonly [Int32Array, Int32Array] {
    const { places_per_shape } = inputs;
    const n_labels = inputs.x_per_label.length;
    const n_shapes = places_per_shape.length;
    const n_places = places_per_shape[0]?.ax_per_place.length ?? 0;
    const n_markers = inputs.x_per_marker.length;
    for (const places of places_per_shape) {
        const lengths = [places.ax_per_place.length, places.ay_per_place.length, places.cost_per_place.length];
        if (lengths.some((length) => length !== n_places)) {
            throw new Error(`internal error: shapes of labels with ${String(lengths)} places, not ${String(n_places)}`);
        }
    }

    const module = compiled_module();
    let end = module.scratch_offset;
    const take = (n_bytes: number): number => {
        const offset = end;
        end += Math.ceil(n_bytes / PLACEMENT_ALIGNMENT) * PLACEMENT_ALIGNMENT;
        return offset;
    };
    const per_label_bytes = n_labels * Float64Array.BYTES_PER_ELEMENT;
    const per_marker_bytes = n_markers * Float64Array.BYTES_PER_ELEMENT;
    const offsets = {
        x_per_label: take(per_label_bytes),
        y_per_label: take(per_label_bytes),
        standoff_per_label: take(per_label_bytes),
        shape_per_label: take(n_labels * Uint32Array.BYTES_PER_ELEMENT),
        ax_per_place: take(n_shapes * n_places * Int32Array.BYTES_PER_ELEMENT),
        ay_per_place: take(n_shapes * n_places * Int32Array.BYTES_PER_ELEMENT),
        cost_per_place: take(n_shapes * n_places * Float64Array.BYTES_PER_ELEMENT),
        half_width_per_shape: take(n_shapes * Float64Array.BYTES_PER_ELEMENT),
        half_height_per_shape: take(n_shapes * Float64Array.BYTES_PER_ELEMENT),
        x_per_marker: take(per_marker_bytes),
        y_per_marker: take(per_marker_bytes),
        radius_per_marker: take(per_marker_bytes),
        ax_per_label: take(n_labels * Int32Array.BYTES_PER_ELEMENT),
        ay_per_label: take(n_labels * Int32Array.BYTES_PER_ELEMENT),
    };
    const workspace_offset = end;
    const n_bytes =
        workspace_offset + Number(module.exports.somegraphs_point_labels_workspace_size(n_labels, n_places, n_markers));
    if (n_bytes > MAX_MEMORY_BYTES) {
        throw new Error(
            `can't place ${String(n_labels)} labels: they need ${String(n_bytes)} bytes of WebAssembly memory, ` +
                `more than ${String(MAX_MEMORY_BYTES)}`,
        );
    }
    grow_memory(module, n_bytes);

    const buffer = module.exports.memory.buffer;
    new Float64Array(buffer, offsets.x_per_label, n_labels).set(inputs.x_per_label);
    new Float64Array(buffer, offsets.y_per_label, n_labels).set(inputs.y_per_label);
    new Float64Array(buffer, offsets.standoff_per_label, n_labels).set(inputs.standoff_per_label);
    new Uint32Array(buffer, offsets.shape_per_label, n_labels).set(inputs.shape_per_label);
    const ax_per_place = new Int32Array(buffer, offsets.ax_per_place, n_shapes * n_places);
    const ay_per_place = new Int32Array(buffer, offsets.ay_per_place, n_shapes * n_places);
    const cost_per_place = new Float64Array(buffer, offsets.cost_per_place, n_shapes * n_places);
    const half_width_per_shape = new Float64Array(buffer, offsets.half_width_per_shape, n_shapes);
    const half_height_per_shape = new Float64Array(buffer, offsets.half_height_per_shape, n_shapes);
    places_per_shape.forEach((places, shape_index) => {
        ax_per_place.set(places.ax_per_place, shape_index * n_places);
        ay_per_place.set(places.ay_per_place, shape_index * n_places);
        cost_per_place.set(places.cost_per_place, shape_index * n_places);
        half_width_per_shape[shape_index] = places.half_width;
        half_height_per_shape[shape_index] = places.half_height;
    });
    new Float64Array(buffer, offsets.x_per_marker, n_markers).set(inputs.x_per_marker);
    new Float64Array(buffer, offsets.y_per_marker, n_markers).set(inputs.y_per_marker);
    new Float64Array(buffer, offsets.radius_per_marker, n_markers).set(inputs.radius_per_marker);

    module.exports.somegraphs_place_point_labels(
        n_labels,
        offsets.x_per_label,
        offsets.y_per_label,
        offsets.standoff_per_label,
        offsets.shape_per_label,
        n_shapes,
        n_places,
        offsets.ax_per_place,
        offsets.ay_per_place,
        offsets.cost_per_place,
        offsets.half_width_per_shape,
        offsets.half_height_per_shape,
        n_markers,
        offsets.x_per_marker,
        offsets.y_per_marker,
        offsets.radius_per_marker,
        inputs.plot_width,
        inputs.plot_height,
        workspace_offset,
        offsets.ax_per_label,
        offsets.ay_per_label,
    );
    return [
        new Int32Array(buffer, offsets.ax_per_label, n_labels).slice(),
        new Int32Array(buffer, offsets.ay_per_label, n_labels).slice(),
    ];
}

/**
 * Compute the density of the points around each point in the SomeGraphs WebAssembly module, divided by the largest, so
 * the densest point has 1 (see `somegraphs_points_density_f32` in the C API). The module is compiled on its first use,
 * so this needs no setup. The memory of the module grows only when it is too small.
 *
 * @param xs The X of each point, which must be finite.
 * @param ys The Y of each point, which must be finite.
 * @returns The density of each point.
 * @throws If there aren't as many Ys as Xs. Also if the density needs more memory than the module can have, or the
 *     memory can't grow.
 */
export function points_density(xs: ArrayLike<number>, ys: ArrayLike<number>): Float32Array {
    const n_points = xs.length;
    if (ys.length !== n_points) {
        throw new Error(`internal error: ${String(ys.length)} Ys of ${String(n_points)} points`);
    }
    const module = compiled_module();
    const per_point_bytes = Math.ceil((n_points * Float32Array.BYTES_PER_ELEMENT) / 8) * 8;
    const xs_offset = module.scratch_offset;
    const ys_offset = xs_offset + per_point_bytes;
    const densities_offset = ys_offset + per_point_bytes;
    const workspace_offset = densities_offset + per_point_bytes;
    const n_bytes = workspace_offset + Number(module.exports.somegraphs_points_density_workspace_size(n_points));
    if (n_bytes > MAX_MEMORY_BYTES) {
        throw new Error(
            `can't compute the density of ${String(n_points)} points: it needs ${String(n_bytes)} bytes of ` +
                `WebAssembly memory, more than ${String(MAX_MEMORY_BYTES)}`,
        );
    }
    grow_memory(module, n_bytes);
    const buffer = module.exports.memory.buffer;
    new Float32Array(buffer, xs_offset, n_points).set(xs);
    new Float32Array(buffer, ys_offset, n_points).set(ys);
    module.exports.somegraphs_points_density_f32(xs_offset, ys_offset, n_points, workspace_offset, densities_offset);
    return new Float32Array(buffer, densities_offset, n_points).slice();
}

/**
 * Hash the bytes of a typed array (or of any other view of memory) by xxHash64 in the SomeGraphs WebAssembly module
 * (see `somegraphs_hash64` in the C API). The module is compiled on its first use, so this needs no setup.
 *
 * The bytes are copied into the memory of the module, which grows only when it is too small. Multi-byte values are
 * hashed in the platform's byte order.
 *
 * @param bytes The view of the bytes.
 * @returns The hash of the bytes, as an unsigned 64-bit integer.
 * @throws If the memory can't grow to hold the bytes.
 */
export function hash_bytes(bytes: ArrayBufferView): bigint {
    const module = compiled_module();
    const offset = module.scratch_offset;
    grow_memory(module, offset + bytes.byteLength);
    new Uint8Array(module.exports.memory.buffer, offset, bytes.byteLength).set(
        new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    return hashed(module, offset, bytes.byteLength);
}

/**
 * Hash strings by xxHash64 in the SomeGraphs WebAssembly module, in one call (see `somegraphs_hash64` in the C API).
 * The module is compiled on its first use, so this needs no setup.
 *
 * The hashed code units are the number of strings, then the length and the UTF-16 code units of each string. A number
 * takes 2 code units (32 bits). They are written into the memory of the module, which grows only when it is too small.
 *
 * @param strings The strings.
 * @returns The hash of the strings, as an unsigned 64-bit integer.
 * @throws If the memory can't grow to hold the code units.
 */
export function hash_strings(strings: readonly string[]): bigint {
    let n_units = 2;
    for (const text of strings) {
        n_units += 2 + text.length;
    }
    const module = compiled_module();
    const offset = module.scratch_offset;
    grow_memory(module, offset + n_units * Uint16Array.BYTES_PER_ELEMENT);
    const units = new Uint16Array(module.exports.memory.buffer, offset, n_units);
    let slot = write_count(units, 0, strings.length);
    for (const text of strings) {
        slot = write_count(units, slot, text.length);
        for (let index = 0; index < text.length; index += 1) {
            units[slot + index] = text.charCodeAt(index);
        }
        slot += text.length;
        count_work(1 + text.length);
    }
    return hashed(module, offset, n_units * Uint16Array.BYTES_PER_ELEMENT);
}

// Write a count as 2 code units at a slot (the low 16 bits first), and give the slot after them.
function write_count(units: Uint16Array, slot: number, count: number): number {
    units[slot] = count & 0xffff;
    units[slot + 1] = count >>> 16;
    return slot + 2;
}

// The hash of some bytes of the memory of the module, as an unsigned 64-bit integer.
function hashed(module: SomeGraphsModule, offset: number, n_bytes: number): bigint {
    const hash = BigInt.asUintN(64, module.exports.somegraphs_hash64(offset, n_bytes));
    count_work(n_bytes);
    return hash;
}

// The most bytes of a SHA-2 digest (of SHA-512).
const MAX_DIGEST_BYTES = 64;

/**
 * Digest the bytes of a typed array (or of any other view of memory) by SHA-256, SHA-384 or SHA-512 in the SomeGraphs
 * WebAssembly module (see `somegraphs_sha2` in the C API). These are the digests of subresource integrity. The module
 * is compiled on its first use, so this needs no setup.
 *
 * The bytes are copied into the memory of the module, which grows only when it is too small.
 *
 * @param bytes The view of the bytes.
 * @param n_digest_bits The bits of the digest: 256, 384 or 512.
 * @returns The digest.
 * @throws If the bits of the digest aren't 256, 384 or 512, or the memory can't grow to hold the bytes.
 */
export function sha2_digest(bytes: ArrayBufferView, n_digest_bits: number): Uint8Array<ArrayBuffer> {
    const module = compiled_module();
    const offset = module.scratch_offset;
    const digest_offset = offset + bytes.byteLength;
    grow_memory(module, digest_offset + MAX_DIGEST_BYTES);
    new Uint8Array(module.exports.memory.buffer, offset, bytes.byteLength).set(
        new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    const n_digest_bytes = module.exports.somegraphs_sha2(offset, bytes.byteLength, n_digest_bits, digest_offset);
    if (n_digest_bytes === 0) {
        throw new Error(`no SHA-2 digest has ${String(n_digest_bits)} bits`);
    }
    count_work(bytes.byteLength);
    return new Uint8Array(module.exports.memory.buffer, digest_offset, n_digest_bytes).slice();
}
