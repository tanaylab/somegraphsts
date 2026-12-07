// The fonts which a figure bundles: fetching their files, and loading them into a page, so the page measures and
// draws the figure's texts in them. A font which can't be fetched or loaded is a `FontLoadError`.

import type { BundledFont } from "../schema/types.ts";
import { forget_text_widths } from "./text_widths.ts";

/**
 * The error of a font which a figure bundles, which can't be fetched or loaded. Its message names the font's URL.
 */
export class FontLoadError extends Error {
    /**
     * Construct the error of a font.
     *
     * @param message What failed.
     * @param options The error's options (e.g. its cause).
     */
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "FontLoadError";
    }
}

/**
 * The bytes of the file of a font which a figure bundles, fetched from its `https:` URL. The fetch checks them against
 * the font's integrity.
 *
 * @param font The font.
 * @returns The bytes.
 * @throws {FontLoadError} If the fetch fails (e.g. offline, or the bytes aren't of the integrity), or its status isn't
 *     OK.
 */
export async function fetched_font(font: BundledFont): Promise<Uint8Array<ArrayBuffer>> {
    let response: Response;
    try {
        response = await fetch(font.url, { integrity: font.integrity ?? "", mode: "cors" });
    } catch (error) {
        throw new FontLoadError(`can't fetch the font: ${font.url}\n${String(error)}`, { cause: error });
    }
    if (!response.ok) {
        throw new FontLoadError(`can't fetch the font: ${font.url}\nits status is ${String(response.status)}`);
    }
    return new Uint8Array(await response.arrayBuffer());
}

/**
 * Load the fonts which a figure bundles, and add them to the page's fonts (`document.fonts`). A font whose bytes are
 * given is loaded from them. Otherwise, an `https:` font is fetched (see {@link fetched_font}), and a `file:` font is
 * loaded from its URL (a page can't fetch a `file:` URL, so its integrity isn't checked). Once all are added, the
 * widths measured so far are forgotten, as they may be of other fonts.
 *
 * @param fonts The fonts.
 * @param given_bytes The bytes of some of the fonts, by their URLs.
 * @throws {FontLoadError} If a font can't be fetched or loaded.
 */
export async function load_fonts(
    fonts: readonly BundledFont[],
    given_bytes: ReadonlyMap<string, Uint8Array<ArrayBuffer>> | undefined,
): Promise<void> {
    if (fonts.length === 0) {
        return;
    }
    const faces = await Promise.all(fonts.map(async (font) => loaded_face(font, given_bytes?.get(font.url))));
    for (const face of faces) {
        document.fonts.add(face);
    }
    forget_text_widths();
}

// The loaded face of a font, from its bytes if they are given.
async function loaded_face(font: BundledFont, bytes: Uint8Array<ArrayBuffer> | undefined): Promise<FontFace> {
    let source: string | Uint8Array<ArrayBuffer>;
    if (bytes !== undefined) {
        source = bytes;
    } else if (font.url.startsWith("file:")) {
        // The URL's serialization escapes any quote.
        source = `url("${new URL(font.url).href}")`;
    } else {
        source = await fetched_font(font);
    }
    const face = new FontFace(font.family, source);
    try {
        await face.load();
    } catch (error) {
        throw new FontLoadError(`can't load the font: ${font.url}\n${String(error)}`, { cause: error });
    }
    return face;
}
