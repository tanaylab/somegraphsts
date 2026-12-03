// The widths of texts in the figures' font family. In a browser, a canvas measures them in whatever font the browser
// draws the family with, fallbacks included. Elsewhere (e.g. in Node), a text measurer must be set first.

/** The font family of the figures' texts, as CSS gives it. */
export const FONT_FAMILY = "Lato, sans-serif";

/**
 * A function which measures the width in pixels of a text written in the figures' font family ({@link FONT_FAMILY}),
 * at a font size in pixels.
 */
export type TextMeasurer = (text: string, font_size: number) => number;

// The most widths the cache holds. A full cache is emptied.
const MAX_CACHED_WIDTHS = 100_000;

// The measurer of the texts, once it is chosen.
let text_measurer: TextMeasurer | null = null;

// The widths measured so far, by the font size and the text.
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
    cached_widths.clear();
}

/**
 * The width in pixels of a text written in the figures' font family, at a font size in pixels. The width of each text
 * and size is measured once (see {@link set_text_measurer}).
 *
 * @param text The text to measure.
 * @param font_size The font size in pixels.
 * @returns The width of the text in pixels.
 * @throws {Error} If no measurer is set, and there is no canvas to measure with.
 */
export function text_width(text: string, font_size = 12): number {
    const key = `${String(font_size)} ${text}`;
    let width = cached_widths.get(key);
    if (width === undefined) {
        text_measurer ??= canvas_text_measurer();
        width = text_measurer(text, font_size);
        if (cached_widths.size >= MAX_CACHED_WIDTHS) {
            cached_widths.clear();
        }
        cached_widths.set(key, width);
    }
    return width;
}

// A measurer which uses the `measureText` of a canvas: one of the page's document if there is one, else an
// `OffscreenCanvas`. Fail if there is neither.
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
    return (text, font_size) => {
        context.font = `${String(font_size)}px ${FONT_FAMILY}`;
        return context.measureText(text).width;
    };
}
