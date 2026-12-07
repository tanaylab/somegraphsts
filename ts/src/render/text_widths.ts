// The widths of texts in a figure's font family, and the names of a font family list. In a browser, a canvas measures
// the texts in whatever font the browser draws the family with, fallbacks included. Elsewhere (e.g. in Node), a text
// measurer must be set first.

import type { FontConfiguration } from "../schema/types.ts";

/**
 * A function which measures the width in pixels of a text, in a font (its size in pixels, and whether it is bold and
 * whether it is italic), in a font family (a CSS font-family list, as the `font_family` of a figure's configuration).
 */
export type TextMeasurer = (text: string, font: FontConfiguration, font_family: string) => number;

// The most widths the cache holds. A full cache is emptied.
const MAX_CACHED_WIDTHS = 100_000;

// The measurer of the texts, once it is chosen.
let text_measurer: TextMeasurer | null = null;

// The widths measured so far, by the font, the font family and the text.
const cached_widths = new Map<string, number>();

/**
 * Set the function which measures the widths of texts, which lay out the figures. By default, a browser's canvas
 * measures them (`measureText`), in the font the browser draws them with. Without a browser (e.g. in Node), set a
 * measurer before drawing a graph. Setting `null` restores the default.
 *
 * @param measurer The measurer, or `null` for the default one.
 */
export function set_text_measurer(measurer: TextMeasurer | null): void {
    text_measurer = measurer;
    forget_text_widths();
}

/**
 * Forget the widths measured so far, so each text is measured again. A page does this when it gains a font, which may
 * change the widths of its family.
 */
export function forget_text_widths(): void {
    cached_widths.clear();
}

/**
 * The width in pixels of a text, in a font (its size, and whether it is bold and whether it is italic), in a font
 * family (a CSS font-family list). The width of each text, font and family is measured once (see
 * {@link set_text_measurer}).
 *
 * @param text The text to measure.
 * @param font The font.
 * @param font_family The font family.
 * @returns The width of the text in pixels.
 * @throws {Error} If no measurer is set, and there is no canvas to measure with.
 */
export function text_width(text: string, font: FontConfiguration, font_family: string): number {
    const style = `${font.is_bold ? "b" : "-"}${font.is_italic ? "i" : "-"}`;
    // The family is quoted as JSON, so it ends where its closing quote is, whatever it holds.
    const key = `${String(font.size)} ${style} ${JSON.stringify(font_family)} ${text}`;
    let width = cached_widths.get(key);
    if (width === undefined) {
        text_measurer ??= canvas_text_measurer();
        width = text_measurer(text, font, font_family);
        if (cached_widths.size >= MAX_CACHED_WIDTHS) {
            cached_widths.clear();
        }
        cached_widths.set(key, width);
    }
    return width;
}

/** A name in a CSS font-family list: the name of a family, or a generic family (e.g. `sans-serif`). */
export interface FontFamilyName {
    /** The name: without its quotes, or with single spaces between its words, or a generic family in lower case. */
    readonly name: string;
    /** Whether it is a generic family. */
    readonly is_generic: boolean;
}

// The generic families of CSS, which a font-family list gives unquoted, in any case.
const GENERIC_FONT_FAMILIES: ReadonlySet<string> = new Set([
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "math",
    "emoji",
    "fangsong",
]);

// The CSS-wide keywords (and `default`), which can't be a word of an unquoted name, in any case.
const CSS_WIDE_KEYWORDS: ReadonlySet<string> = new Set([
    "inherit",
    "initial",
    "unset",
    "revert",
    "revert-layer",
    "default",
]);

// The white space of CSS.
const CSS_WHITE_SPACE = /[ \t\n\r\f]+/;

// A CSS identifier, without escapes.
const CSS_IDENTIFIER = String.raw`(?:--|-?[_a-zA-Z\u0080-\u{10FFFF}])[-\w\u0080-\u{10FFFF}]*`;

// A CSS string in double or single quotes, without escapes.
const CSS_STRING = String.raw`"([^"\\\n]*)"|'([^'\\\n]*)'`;

// A name of a font-family list, and the comma after it (or the end of the list): a quoted string, or CSS identifiers
// separated by white space.
const FONT_FAMILY_NAME = new RegExp(
    String.raw`[ \t\n\r\f]*(?:${CSS_STRING}|(${CSS_IDENTIFIER}(?:[ \t\n\r\f]+${CSS_IDENTIFIER})*))[ \t\n\r\f]*(,|$)`,
    "uy",
);

/**
 * The names of a CSS font-family list, in order, or `null` if the text isn't one. The names are separated by commas.
 * Each is a quoted string, or a sequence of CSS identifiers separated by white space, or a generic family. Neither may
 * hold escapes. A CSS-wide keyword (e.g. `inherit`) can't be a word of an unquoted name.
 *
 * @param font_family The text.
 * @returns The names, or `null`.
 */
export function font_family_names(font_family: string): FontFamilyName[] | null {
    const names: FontFamilyName[] = [];
    FONT_FAMILY_NAME.lastIndex = 0;
    for (;;) {
        const match = FONT_FAMILY_NAME.exec(font_family);
        if (match === null) {
            return null;
        }
        const [, double_quoted, single_quoted, identifiers, separator] = match;
        const quoted = double_quoted ?? single_quoted;
        if (quoted === undefined) {
            const words = (identifiers as string).split(CSS_WHITE_SPACE);
            if (words.some((word) => CSS_WIDE_KEYWORDS.has(word.toLowerCase()))) {
                return null;
            }
            const name = words.join(" ");
            const is_generic = GENERIC_FONT_FAMILIES.has(name.toLowerCase());
            names.push({ name: is_generic ? name.toLowerCase() : name, is_generic });
        } else {
            names.push({ name: quoted, is_generic: false });
        }
        if (separator === "") {
            return names;
        }
    }
}

// A measurer which uses the `measureText` of a canvas: one of the page's document if there is one, else an
// `OffscreenCanvas`. Fail if there is neither. The canvas font is the CSS `font` of the text (e.g.
// `italic bold 12px Lato`).
function canvas_text_measurer(): TextMeasurer {
    let canvas_context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
    if (typeof document !== "undefined") {
        canvas_context = document.createElement("canvas").getContext("2d");
    } else if (typeof OffscreenCanvas !== "undefined") {
        canvas_context = new OffscreenCanvas(1, 1).getContext("2d");
    }
    if (canvas_context === null) {
        throw new Error("can't measure texts without a canvas: set a text measurer first (see set_text_measurer)");
    }
    const context = canvas_context;
    return (text, font, font_family) => {
        const style = font.is_italic ? "italic " : "";
        const weight = font.is_bold ? "bold " : "";
        context.font = `${style}${weight}${String(font.size)}px ${font_family}`;
        return context.measureText(text).width;
    };
}
