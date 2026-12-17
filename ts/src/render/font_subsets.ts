// The subsets of fonts which the export page embeds in the SVGs it exports (see `svg_with_fonts`). Only the export
// entry bundles this, with HarfBuzz's subsetter and wawoff2's WOFF2 decoder, both in WebAssembly.

import harfbuzz_subset_wasm from "harfbuzzjs/dist/harfbuzz-subset.wasm";

import woff2_decoder from "../generated/woff2_decoder.cjs";

// HarfBuzz's memory mode of a blob whose bytes it may change, and which doesn't own them.
const HB_MEMORY_MODE_WRITABLE = 2;

// The exports of harfbuzz-subset.wasm which this calls.
interface HarfbuzzSubsetExports {
    memory: WebAssembly.Memory;
    _initialize(): void;
    malloc(n_bytes: number): number;
    free(pointer: number): void;
    hb_blob_create(data: number, length: number, mode: number, user_data: number, destroy: number): number;
    hb_blob_destroy(blob: number): void;
    hb_blob_get_data(blob: number, length: number): number;
    hb_blob_get_length(blob: number): number;
    hb_face_create(blob: number, index: number): number;
    hb_face_destroy(face: number): void;
    hb_face_reference_blob(face: number): number;
    hb_set_add(set: number, code_point: number): void;
    hb_subset_input_create_or_fail(): number;
    hb_subset_input_destroy(input: number): void;
    hb_subset_input_unicode_set(input: number): number;
    hb_subset_or_fail(face: number, input: number): number;
}

// The subsetter, once it is ready. The page makes it once in its life.
let harfbuzz_subset: Promise<HarfbuzzSubsetExports> | undefined;

// The WOFF2 decoder, once it is ready.
const woff2_ready = new Promise<void>((resolve) => {
    if (woff2_decoder.calledRun === true) {
        resolve(); // UNTESTED
    } else {
        woff2_decoder.onRuntimeInitialized = resolve;
    }
});

/**
 * The subset of a font which holds only the glyphs of the characters of a text. A WOFF2 font is decoded first. A WOFF
 * font, or bytes which can't be decoded or subset, are given back as they are.
 *
 * @param bytes The bytes of the font's file.
 * @param text The text, whose characters the subset holds.
 * @returns The bytes of the subset, a TrueType (or OpenType) font.
 */
export async function subset_font(bytes: Uint8Array, text: string): Promise<Uint8Array> {
    const font = is_woff2(bytes) ? await decoded_woff2(bytes) : bytes;
    const harfbuzz = await harfbuzz_exports();
    const font_pointer = harfbuzz.malloc(font.length);
    new Uint8Array(harfbuzz.memory.buffer).set(font, font_pointer);
    const blob = harfbuzz.hb_blob_create(font_pointer, font.length, HB_MEMORY_MODE_WRITABLE, 0, 0);
    const face = harfbuzz.hb_face_create(blob, 0);
    harfbuzz.hb_blob_destroy(blob);
    const input = harfbuzz.hb_subset_input_create_or_fail();
    const unicodes = harfbuzz.hb_subset_input_unicode_set(input);
    for (const character of new Set(text)) {
        harfbuzz.hb_set_add(unicodes, character.codePointAt(0) ?? 0);
    }
    const subset_face = harfbuzz.hb_subset_or_fail(face, input);
    harfbuzz.hb_subset_input_destroy(input);
    let subset = bytes;
    if (subset_face !== 0) {
        const subset_blob = harfbuzz.hb_face_reference_blob(subset_face);
        const data = harfbuzz.hb_blob_get_data(subset_blob, 0);
        subset = new Uint8Array(harfbuzz.memory.buffer, data, harfbuzz.hb_blob_get_length(subset_blob)).slice();
        harfbuzz.hb_blob_destroy(subset_blob);
        harfbuzz.hb_face_destroy(subset_face);
    }
    harfbuzz.hb_face_destroy(face);
    harfbuzz.free(font_pointer);
    return subset;
}

// The exports of the subsetter, made once.
function harfbuzz_exports(): Promise<HarfbuzzSubsetExports> {
    harfbuzz_subset ??= WebAssembly.instantiate(harfbuzz_subset_wasm, {}).then(({ instance }) => {
        const exports = instance.exports as unknown as HarfbuzzSubsetExports;
        exports._initialize();
        return exports;
    });
    return harfbuzz_subset;
}

// Whether the bytes are of a WOFF2 font: they start with `wOF2`.
function is_woff2(bytes: Uint8Array): boolean {
    return bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32;
}

// The TrueType font of a WOFF2 font, or the bytes as they are if they can't be decoded.
async function decoded_woff2(bytes: Uint8Array): Promise<Uint8Array> {
    await woff2_ready;
    const decoded = woff2_decoder.decompress(bytes);
    return decoded === false ? bytes : decoded;
}
