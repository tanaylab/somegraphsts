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
        const problem = BAD_ENTRIES.get(metric);
        if (problem === undefined) {
            throw new Error(`internal error: a bad entry for the ${metric} distances`); // UNTESTED
        }
        throw new Error(`can't compute the ${metric} distances: the entry at index ${String(bad_entry)} is ${problem}`);
    }
    return new Float32Array(module.exports.memory.buffer, distances_offset, distances_length).slice();
}

/** A level of groups of the entries, which constrains their clustering (see {@link cluster}). */
export interface ClusteringLevel {
    /** The code of the group of each entry. The host maps the names (or numbers) of the groups to these codes. */
    readonly codes: Int32Array;
    /** Whether the groups are numbered, so placed in the ascending order of their codes, rather than named. */
    readonly is_numbered: boolean;
}

/** The merges of a hierarchical clustering, in the layout of the schema's `Tree` (without its order). */
export interface TreeMerges {
    /** The left node of each merge, whose lowest leaf is lower. */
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
