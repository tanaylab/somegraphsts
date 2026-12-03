// Fixed pseudo-random inputs for checking that the WebAssembly build gives the same bits as the native C build. This
// must generate the very same values and sizes as c/test/determinism_inputs.h. Run directly with the name of a C test,
// it prints the bit patterns of what the test's function gives for these inputs, in the same format as the test's
// `--print`.
import { pairwise_distances, sum_float32 } from "../src/numerics.ts";
import type { HeatmapMetric } from "../src/schema/types.ts";

export const DETERMINISM_MAX_VALUES = 1000;
export const DETERMINISM_STEP = 37;

// The sizes of the matrices of the distances: each number of entries with each number of features.
const DETERMINISM_N_ENTRIES: readonly number[] = [1, 2, 7, 20];
const DETERMINISM_N_FEATURES: readonly number[] = [1, 2, 3, 4, 5, 37, 100];

// The metrics, in the order of the C `enum somegraphs_metric`.
const METRICS: readonly HeatmapMetric[] = ["EuclideanMetric", "CorrelationMetric", "CosineMetric", "ManhattanMetric"];

// The index of the bad entry, in the message of the error of `pairwise_distances`.
const BAD_ENTRY = /: the entry at index (\d+) is /;

// A 32-bit linear congruential generator (Numerical Recipes constants). Each value uses the top 24 bits, which a
// Float32 holds exactly, scaled to [-1, 1).
export function determinism_inputs(n_values: number): Float32Array {
    const values = new Float32Array(n_values);
    let state = 12345;
    for (let index = 0; index < n_values; index += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        values[index] = ((state >>> 8) / 16777216) * 2 - 1;
    }
    return values;
}

// The bit pattern of a Float64, as 16 hex digits.
function float64_bits_hex(value: number): string {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return view.getBigUint64(0).toString(16).padStart(16, "0");
}

// The bit pattern of a Float32, as 8 hex digits.
function float32_bits_hex(value: number): string {
    const view = new DataView(new ArrayBuffer(4));
    view.setFloat32(0, value);
    return view.getUint32(0).toString(16).padStart(8, "0");
}

// Print the bit pattern of the sum of each input, as `test_sum --print` does.
async function print_sums(): Promise<void> {
    for (let n_values = 0; n_values <= DETERMINISM_MAX_VALUES; n_values += DETERMINISM_STEP) {
        console.log(`${String(n_values)} ${float64_bits_hex(await sum_float32(determinism_inputs(n_values)))}`);
    }
}

// Print the result and the bit patterns of the distances of each metric for each size, as `test_distances --print`
// does. The result is -1, or the index of the bad entry.
async function print_distances(): Promise<void> {
    for (const metric of METRICS) {
        for (const n_entries of DETERMINISM_N_ENTRIES) {
            for (const n_features of DETERMINISM_N_FEATURES) {
                const values = determinism_inputs(n_entries * n_features);
                let line = `${metric} ${String(n_entries)} ${String(n_features)}`;
                try {
                    const distances = await pairwise_distances(values, n_entries, n_features, metric);
                    line += ` -1${Array.from(distances, (distance) => ` ${float32_bits_hex(distance)}`).join("")}`;
                } catch (error) {
                    const bad_entry = error instanceof Error ? BAD_ENTRY.exec(error.message)?.[1] : undefined;
                    if (bad_entry === undefined) {
                        throw error;
                    }
                    line += ` ${bad_entry}`;
                }
                console.log(line);
            }
        }
    }
}

if (import.meta.main) {
    const [test_name, ...extra] = process.argv.slice(2);
    if (test_name === "test_sum" && extra.length === 0) {
        await print_sums();
    } else if (test_name === "test_distances" && extra.length === 0) {
        await print_distances();
    } else {
        throw new Error("usage: node ts/test/determinism.ts test_sum|test_distances");
    }
}
