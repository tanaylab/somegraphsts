// The measurer of texts in Node: HarfBuzz (Chromium's shaper) shapes the texts with its default features, in the pinned
// Lato 2.015 (the TTF of `lato-webfont`). Importing this module sets it as the measurer of `text_width`. As Chromium
// does, each word is shaped alone, so no kerning or ligature crosses a space or a soft hyphen. Chromium also splits a
// text into runs by script, while this shapes each word as one run, so the width of a word which mixes scripts may
// differ slightly from Chromium's.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as harfbuzz from "harfbuzzjs";

import { set_text_measurer } from "../src/render/text_widths.ts";

/** The path of the font which the texts are measured in. */
export const LATO_PATH = join(import.meta.dirname, "..", "node_modules", "lato-webfont", "fonts", "Lato-Regular.ttf");

// The boundaries of the parts of a text which are shaped alone: before and after each space and soft hyphen.
const WORD_BOUNDARY = /(?=[ \u00ad])|(?<=[ \u00ad])/;

const face = new harfbuzz.Face(new harfbuzz.Blob(readFileSync(LATO_PATH)));
const font = new harfbuzz.Font(face);
const buffer = new harfbuzz.Buffer();

/**
 * The width in pixels of a text written in Lato 2.015, at a font size in pixels, as HarfBuzz shapes its words.
 *
 * @param text The text to measure.
 * @param font_size The font size in pixels.
 * @returns The width of the text in pixels.
 */
export function harfbuzz_text_width(text: string, font_size: number): number {
    let font_units = 0;
    for (const part of text.split(WORD_BOUNDARY)) {
        buffer.clearContents();
        buffer.addText(part);
        buffer.guessSegmentProperties();
        harfbuzz.shape(font, buffer);
        font_units += buffer.getGlyphPositions().reduce((sum, position) => sum + position.xAdvance, 0);
    }
    return (font_units * font_size) / face.upem;
}

set_text_measurer(harfbuzz_text_width);
