// Bindings of the numeric functions of the SomeGraphs WebAssembly module (built from the C sources in ../../c).

import { SOMEGRAPHS_WASM_BASE64 } from "./generated/somegraphs_wasm.ts";

const PAGE_SIZE = 65536;

// The exports of the WebAssembly module.
interface SomeGraphsExports {
    memory: WebAssembly.Memory;
    somegraphs_sum_f32(values: number, nValues: number): number;
}

// The module's exports, and the offset of the scratch region past the module's own data, which every call reuses.
interface SomeGraphsModule {
    exports: SomeGraphsExports;
    scratchOffset: number;
}

let modulePromise: Promise<SomeGraphsModule> | null = null;

// The module, instantiating it on the first use.
function loadedModule(): Promise<SomeGraphsModule> {
    if (modulePromise === null) {
        const text = atob(SOMEGRAPHS_WASM_BASE64);
        const bytes = new Uint8Array(text.length);
        for (let index = 0; index < text.length; index += 1) {
            bytes[index] = text.charCodeAt(index);
        }
        modulePromise = WebAssembly.instantiate(bytes).then((source) => {
            const exports = source.instance.exports as unknown as SomeGraphsExports;
            return { exports, scratchOffset: exports.memory.buffer.byteLength };
        });
    }
    return modulePromise;
}

// Give the byte offset of a scratch region of (at least) `nBytes`, growing the memory only if it is too small.
function scratch(module: SomeGraphsModule, nBytes: number): number {
    const nMissingBytes = module.scratchOffset + nBytes - module.exports.memory.buffer.byteLength;
    if (nMissingBytes > 0) {
        module.exports.memory.grow(Math.ceil(nMissingBytes / PAGE_SIZE));
    }
    return module.scratchOffset;
}

/**
 * Sum Float32 values in the SomeGraphs WebAssembly module.
 *
 * The sum is accumulated in Float64, in a fixed order, so it is the same in every browser and on every server.
 *
 * @param values The values to sum.
 * @returns The sum of the values.
 */
export async function sumFloat32(values: Float32Array): Promise<number> {
    const module = await loadedModule();
    const offset = scratch(module, values.byteLength);
    new Float32Array(module.exports.memory.buffer, offset, values.length).set(values);
    return module.exports.somegraphs_sum_f32(offset, values.length);
}
