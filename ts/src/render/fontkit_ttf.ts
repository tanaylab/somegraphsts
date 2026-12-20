// fontkit with only its TrueType format, which the PDF entry bundles in place of the whole fontkit (see the Makefile).
// It leaves out the WOFF, WOFF2, TTC and DFont formats, WOFF2's Brotli decoder, and the shapers of complex scripts. So
// it reads only TrueType fonts, and lays out text by the default shaper, with the font's kerning and ligatures.
//
// The build's alias of `fontkit` would also change an import of `fontkit/core`, so this imports fontkit's modules by
// the names which package.json's `imports` gives them.

import { create, registerFormat } from "#fontkit-core";
import { TTFFont } from "#fontkit-ttf-font";

registerFormat(TTFFont);

export { create };
