// The widths of texts in the figures' font, Lato, from the metrics of its ttf. A text is measured as Chromium draws it:
// with Lato's standard ligatures and its kerning.

import { GLYPHS, KERNING, LIGATURE_LOOKUPS, UNITS_PER_EM, WIDEST_ADVANCE } from "./lato_metrics.ts";

// The space. Chromium shapes each word separately, so no kerning crosses a space.
const SPACE = " ";

// The soft hyphen. Chromium doesn't draw it: it has no width, and no kerning or ligature crosses it.
const SOFT_HYPHEN = "\u00ad";

// Whether the tokens from an index on are the characters of a ligature.
function is_ligature_at(tokens: readonly string[], index: number, ligature: string): boolean {
    return Array.from(ligature).every((character, offset) => tokens[index + offset] === character);
}

// Apply the ligatures of a lookup to tokens (characters and earlier ligatures), left to right, longest first.
function ligated(tokens: readonly string[], lookup: Readonly<Record<string, readonly string[]>>): string[] {
    const result: string[] = [];
    let n_replaced = 0;
    for (const [index, token] of tokens.entries()) {
        if (n_replaced > 0) {
            n_replaced -= 1;
            continue;
        }
        const ligature = lookup[token]?.find((candidate) => is_ligature_at(tokens, index, candidate));
        result.push(ligature ?? token);
        n_replaced = ligature === undefined ? 0 : Array.from(ligature).length - 1;
    }
    return result;
}

// The kerning in font units between glyphs of kerning classes.
function kerning(left_class: number, right_class: number): number {
    const value = KERNING[left_class]?.[right_class];
    if (value === undefined) {
        throw new Error(`internal error: no kerning classes ${String(left_class)}, ${String(right_class)}`); // UNTESTED
    }
    return value;
}

/**
 * The width in pixels of a text written in Lato of a font size in pixels.
 *
 * This applies Lato's standard ligatures, then adds the advance of each glyph and the kerning of each pair of adjacent
 * glyphs. There is no kerning next to a space, and the soft hyphen has no width. A character Lato's metrics lack counts
 * as the widest one, without kerning.
 *
 * @param text The text to measure.
 * @param font_size The font size in pixels.
 * @returns The width of the text in pixels.
 */
export function text_width(text: string, font_size = 12): number {
    let tokens = Array.from(text);
    for (const lookup of LIGATURE_LOOKUPS) {
        tokens = ligated(tokens, lookup);
    }
    let font_units = 0;
    // The kerning class of the previous glyph as the left of a pair, unless nothing is kerned with it.
    let left_class: number | null = null;
    for (const token of tokens) {
        if (token === SOFT_HYPHEN) {
            left_class = null;
            continue;
        }
        const glyph = GLYPHS[token];
        if (glyph === undefined) {
            font_units += WIDEST_ADVANCE;
            left_class = null;
            continue;
        }
        const [advance, glyph_left_class, glyph_right_class] = glyph;
        font_units += advance;
        if (token === SPACE) {
            left_class = null;
        } else {
            if (left_class !== null) {
                font_units += kerning(left_class, glyph_right_class);
            }
            left_class = glyph_left_class;
        }
    }
    return (font_units * font_size) / UNITS_PER_EM;
}
