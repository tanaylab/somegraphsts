// The subsetter code: HarfBuzz's subsetter of fonts, and wawoff2's WOFF2 decoder, both in WebAssembly. It is its own
// classic script, `somegraphs.subset.js`, which defines the global `SomeGraphsSubset`. The export page embeds subsets
// of fonts in its SVGs, and the PDF code decodes WOFF2 fonts with this decoder. A page which makes neither never
// downloads the file.

export { subset_font } from "./font_subsets.ts";
export { decoded_font } from "./woff_fonts.ts";
