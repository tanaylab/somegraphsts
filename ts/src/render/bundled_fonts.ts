// The fonts which a figure bundles: which of them its texts use, fetching their files, and loading them into a page, so
// the page measures and draws the figure's texts in them. A font which can't be fetched or loaded is a
// `FontLoadError`.

import { type BundledFont, FontConfiguration } from "../schema/types.ts";
import { face_name } from "./common.ts";
import type { DrawnGraph } from "./graphs.ts";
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
 * The fonts which a graph's figure bundles and its texts use, in all their families (as all the texts are in the
 * figure's `font_family`). The texts use the regular face (the hover labels are in it), and the face of each font of
 * the graph's configuration (see `FontConfiguration`), whether its part is shown or not.
 *
 * @param graph The graph.
 * @returns The used fonts, in the order the figure bundles them.
 */
export function used_fonts(graph: DrawnGraph): BundledFont[] {
    const faces = new Set([face_name({ is_bold: false, is_italic: false })]);
    add_used_faces(graph.configuration, faces);
    return graph.configuration.figure.fonts.filter((font) => faces.has(face_name(font)));
}

// Add the name of the face of each font of a configuration to a set: of the configuration itself if it is a font, and
// of the values it holds, recursively. The fields of a value of the schema are its own properties and the getters of
// its class.
function add_used_faces(value: unknown, faces: Set<string>): void {
    if (value instanceof FontConfiguration) {
        faces.add(face_name(value));
    } else if (Array.isArray(value)) {
        for (const element of value) {
            add_used_faces(element, faces);
        }
    } else if (typeof value === "object" && value !== null && !ArrayBuffer.isView(value)) {
        const fields = value as Readonly<Record<string, unknown>>;
        for (const name of Object.keys(value)) {
            add_used_faces(fields[name], faces);
        }
        for (
            let prototype: unknown = Object.getPrototypeOf(value);
            prototype !== null && prototype !== Object.prototype;
            prototype = Object.getPrototypeOf(prototype)
        ) {
            for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(prototype))) {
                if (descriptor.get !== undefined) {
                    add_used_faces(fields[name], faces);
                }
            }
        }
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
 * Load fonts which a figure bundles, and add them to the page's fonts (`document.fonts`). Each is added as the face of
 * its family which it is: bold or not, and italic or not. A font whose bytes are given is loaded from them. Otherwise,
 * an `https:` font is fetched (see {@link fetched_font}), and a `file:` font is loaded from its URL (a page can't fetch
 * a `file:` URL, so its integrity isn't checked). Once all are added, the widths measured so far are forgotten, as
 * they may be of other fonts.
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
    const face = new FontFace(font.family, source, {
        weight: font.is_bold ? "bold" : "normal",
        style: font.is_italic ? "italic" : "normal",
    });
    try {
        await face.load();
    } catch (error) {
        throw new FontLoadError(`can't load the font: ${font.url}\n${String(error)}`, { cause: error });
    }
    return face;
}
