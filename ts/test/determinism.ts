// Fixed pseudo-random inputs for checking that the WebAssembly build gives the same bits as the native C build. This
// must generate the very same values as c/test/determinism_inputs.h. Run directly, it prints the bit pattern of the sum
// of each input, in the same format as `test_sum --print`.
import { sum_float32 } from "../src/numerics.ts";

export const DETERMINISM_MAX_VALUES = 1000;
export const DETERMINISM_STEP = 37;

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
function bits_hex(value: number): string {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return view.getBigUint64(0).toString(16).padStart(16, "0");
}

if (import.meta.main) {
    for (let n_values = 0; n_values <= DETERMINISM_MAX_VALUES; n_values += DETERMINISM_STEP) {
        console.log(`${String(n_values)} ${bits_hex(await sum_float32(determinism_inputs(n_values)))}`);
    }
}
