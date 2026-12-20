// The decoding of WOFF2 and WOFF fonts. A WOFF2 font is decoded by wawoff2's WOFF2 decoder in WebAssembly, and a WOFF
// font by the browser's `DecompressionStream`. Only the export entry and the PDF code bundle this.

import woff2_decoder from "../generated/woff2_decoder.cjs";

// The length of the header of a WOFF font, and of each entry of its table directory.
const WOFF_HEADER_LENGTH = 44;
const WOFF_ENTRY_LENGTH = 20;

// The length of the header of a TrueType (or OpenType) font, and of each entry of its table directory.
const SFNT_HEADER_LENGTH = 12;
const SFNT_ENTRY_LENGTH = 16;

// The WOFF2 decoder, once it is ready.
const woff2_ready = new Promise<void>((resolve) => {
    if (woff2_decoder.calledRun === true) {
        resolve(); // UNTESTED
    } else {
        woff2_decoder.onRuntimeInitialized = resolve;
    }
});

// A table of a font: its tag, its checksum, and its bytes.
interface FontTable {
    readonly tag: number;
    readonly checksum: number;
    readonly bytes: Uint8Array;
}

/**
 * The bytes of a font as a TrueType (or OpenType) font. A WOFF2 or a WOFF font is decoded. Any other bytes, and those
 * of a WOFF2 font which can't be decoded, are given back as they are.
 *
 * @param bytes The bytes of the font's file.
 * @returns The bytes of the font.
 * @throws {TypeError} If a table of a WOFF font can't be inflated.
 */
export async function decoded_font(bytes: Uint8Array): Promise<Uint8Array> {
    switch (String.fromCharCode(...bytes.subarray(0, 4))) {
        case "wOF2": {
            await woff2_ready;
            const decoded = woff2_decoder.decompress(bytes);
            // The decoded bytes are a view of the decoder's memory, which its next call overwrites. This copies them.
            return decoded === false ? bytes : decoded.slice();
        }
        case "wOFF":
            return decoded_woff(bytes);
        default:
            return bytes;
    }
}

// The TrueType (or OpenType) font of a WOFF font: its tables, each inflated if it is compressed.
async function decoded_woff(bytes: Uint8Array): Promise<Uint8Array> {
    const woff = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n_tables = woff.getUint16(12);
    const tables = await Promise.all(
        Array.from({ length: n_tables }, async (_table, index): Promise<FontTable> => {
            const entry = WOFF_HEADER_LENGTH + index * WOFF_ENTRY_LENGTH;
            const offset = woff.getUint32(entry + 4);
            const compressed_length = woff.getUint32(entry + 8);
            const table_bytes = bytes.slice(offset, offset + compressed_length);
            return {
                tag: woff.getUint32(entry),
                checksum: woff.getUint32(entry + 16),
                bytes: compressed_length < woff.getUint32(entry + 12) ? await inflated(table_bytes) : table_bytes,
            };
        }),
    );
    let font_length = SFNT_HEADER_LENGTH + n_tables * SFNT_ENTRY_LENGTH;
    const table_offsets = tables.map((table) => {
        const offset = font_length;
        // Each table starts at a multiple of 4 bytes.
        font_length += Math.ceil(table.bytes.length / 4) * 4;
        return offset;
    });
    const font_bytes = new Uint8Array(font_length);
    const font = new DataView(font_bytes.buffer);
    // The largest power of 2 which is at most the number of tables, as the header's binary search fields hold it.
    const search_tables = 2 ** Math.floor(Math.log2(n_tables));
    font.setUint32(0, woff.getUint32(4));
    font.setUint16(4, n_tables);
    font.setUint16(6, search_tables * SFNT_ENTRY_LENGTH);
    font.setUint16(8, Math.log2(search_tables));
    font.setUint16(10, (n_tables - search_tables) * SFNT_ENTRY_LENGTH);
    tables.forEach((table, index) => {
        const entry = SFNT_HEADER_LENGTH + index * SFNT_ENTRY_LENGTH;
        const offset = table_offsets[index] ?? 0;
        font.setUint32(entry, table.tag);
        font.setUint32(entry + 4, table.checksum);
        font.setUint32(entry + 8, offset);
        font.setUint32(entry + 12, table.bytes.length);
        font_bytes.set(table.bytes, offset);
    });
    return font_bytes;
}

// The bytes of a zlib stream, inflated.
async function inflated(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
