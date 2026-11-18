// Bindings of the numeric functions of the SomeGraphs WebAssembly module (built from the C sources in ../../c).

import { SOMEGRAPHS_WASM_BASE64 } from "./generated/somegraphs_wasm.ts";

const PAGE_SIZE = 65536;

// The exports of the WebAssembly module.
interface SomeGraphsExports {
    memory: WebAssembly.Memory;
    somegraphs_sum_f32(values: number, n_values: number): number;
}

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
