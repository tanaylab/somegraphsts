// Bindings of the numeric functions of the SomeGraphs WebAssembly module (built from the C sources in ../../c).

import { SOMEGRAPHS_WASM_BASE64 } from "./generated/somegraphs_wasm.ts";
import type { HeatmapMetric } from "./schema/types.ts";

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
}

// The values of the C `enum somegraphs_metric`, by the names of the metrics.
const METRIC_CODES: Readonly<Record<HeatmapMetric, number>> = {
    EuclideanMetric: 0,
    CorrelationMetric: 1,
    CosineMetric: 2,
    ManhattanMetric: 3,
};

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
