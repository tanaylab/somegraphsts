// Fixed pseudo-random inputs for checking that the WebAssembly build gives the same bits as the native C build. This
// must generate the very same values as c/test/determinism_inputs.h. Run directly, it prints the bit pattern of the sum
// of each input, in the same format as `test_sum --print`.
import { sumFloat32 } from "../src/numerics.ts";

export const DETERMINISM_MAX_VALUES = 1000;
export const DETERMINISM_STEP = 37;

// A 32-bit linear congruential generator (Numerical Recipes constants). Each value uses the top 24 bits, which a
// Float32 holds exactly, scaled to [-1, 1).
export function determinismInputs(nValues: number): Float32Array {
    const values = new Float32Array(nValues);
    let state = 12345;
    for (let index = 0; index < nValues; index += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        values[index] = ((state >>> 8) / 16777216) * 2 - 1;
    }
    return values;
}

// The bit pattern of a Float64, as 16 hex digits.
function bitsHex(value: number): string {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return view.getBigUint64(0).toString(16).padStart(16, "0");
}

if (import.meta.main) {
    for (let nValues = 0; nValues <= DETERMINISM_MAX_VALUES; nValues += DETERMINISM_STEP) {
        console.log(`${String(nValues)} ${bitsHex(await sumFloat32(determinismInputs(nValues)))}`);
    }
}
