// The fonts which a figure bundles: which of them its texts use, listing these in a compiled figure, fetching their
// files, and loading them into a page, so the page measures and draws the figure's texts in them. A font which can't
// be fetched or loaded is a `FontLoadError`.

import { beat } from "../heartbeats.ts";
import { sha2_digest } from "../numerics.ts";
import { BundledFont, type BundledFontOptions, FontConfiguration } from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import { face_name, type PlotlyFigure } from "./common.ts";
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

// The key of a compiled figure's `layout.meta` which holds the fonts it bundles and uses.
const FONTS_META_KEY = "some_graphs_fonts";

/**
 * A figure whose layout's `meta` holds the fonts which it bundles and uses, under `some_graphs_fonts`, with the fields
 * of a `BundledFont`. So rendering the figure loads them (see {@link figure_fonts}).
 *
 * @param figure The figure.
 * @param fonts The fonts (see {@link used_fonts}).
 * @returns The figure with the fonts.
 */
export function figure_with_fonts(figure: PlotlyFigure, fonts: readonly BundledFont[]): PlotlyFigure {
    const meta = { ...(figure.layout["meta"] as Record<string, unknown> | undefined) };
    meta[FONTS_META_KEY] = fonts.map((font) => ({
        family: font.family,
        url: font.url,
        integrity: font.integrity,
        is_bold: font.is_bold,
        is_italic: font.is_italic,
    }));
    return { ...figure, layout: { ...figure.layout, meta } };
}

/**
 * The fonts of a figure's layout, as a graph's `compile` writes them (see `figure_with_fonts`).
 *
 * @param layout The figure's layout.
 * @returns The fonts, or none if the layout holds none.
 * @throws {InvalidGraphError} If the layout's fonts aren't an array.
 */
export function figure_fonts(layout: unknown): BundledFont[] {
    const meta = (layout as { readonly meta?: Record<string, unknown> } | null)?.meta;
    const fonts = meta?.[FONTS_META_KEY];
    if (fonts === undefined) {
        return [];
    }
    if (!Array.isArray(fonts)) {
        throw new InvalidGraphError(null, `the figure's layout.meta.${FONTS_META_KEY} isn't an array`);
    }
    return fonts.map((font) => new BundledFont(font as BundledFontOptions));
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
 * The bytes of the file of a font which a figure bundles, fetched from its URL, and checked against the font's
 * integrity (see `is_of_integrity`). The page can read them only if the server allows the page's origin (e.g. by
 * `Access-Control-Allow-Origin: *`). The page beats (see `beat`) per chunk of the file as it arrives.
 *
 * @param font The font.
 * @returns The bytes.
 * @throws {FontLoadError} If the fetch fails (e.g. offline), the bytes aren't of the integrity, or the fetch's status
 *     isn't OK.
 */
export async function fetched_font(font: BundledFont): Promise<Uint8Array<ArrayBuffer>> {
    let response: Response;
    try {
        response = await fetch(font.url, { mode: "cors" });
    } catch (error) {
        throw new FontLoadError(`can't fetch the font: ${font.url}\n${String(error)}`, { cause: error });
    }
    if (!response.ok) {
        throw new FontLoadError(`can't fetch the font: ${font.url}\nits status is ${String(response.status)}`);
    }
    const bytes = await beating_body(response);
    if (!is_of_integrity(font, bytes)) {
        throw new FontLoadError(
            `can't fetch the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`,
        );
    }
    return bytes;
}

// The bytes of the body of a response, with a beat (see `beat`) after each chunk of them which arrives.
async function beating_body(response: Response): Promise<Uint8Array<ArrayBuffer>> {
    const chunks: Uint8Array[] = [];
    let n_bytes = 0;
    if (response.body !== null) {
        const reader = response.body.getReader();
        for (let read = await reader.read(); !read.done; read = await reader.read()) {
            chunks.push(read.value);
            n_bytes += read.value.length;
            beat();
        }
    }
    const bytes = new Uint8Array(n_bytes);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }
    return bytes;
}

/**
 * Whether the bytes of a font are of its integrity. The digest is computed in WebAssembly (see `sha2_digest`), so this
 * works in any page, including one which isn't a secure context (e.g. served over `http` from another host).
 *
 * @param font The font, whose integrity is valid (see `validate_bundled_fonts`).
 * @param bytes The bytes.
 * @returns Whether the digest of the bytes is the integrity's.
 */
export function is_of_integrity(font: BundledFont, bytes: Uint8Array): boolean {
    // A valid integrity is `sha<bits>-<base64 digest>`.
    const [algorithm = "", digest = ""] = font.integrity.split("-");
    const actual = sha2_digest(bytes, Number(algorithm.slice(3)));
    return btoa(String.fromCharCode(...actual)) === digest;
}

// A face of a family which the page holds or is loading: the URL of its font, and its loading, which adds it to the
// page and gives it.
interface PageFace {
    readonly url: string;
    readonly loading: Promise<FontFace>;
}

// The faces which the page holds or is loading, by their family's name in lower case and their face's name.
const page_faces = new Map<string, PageFace>();

/**
 * Load fonts which a figure bundles, and add them to the page's fonts (`document.fonts`). Each is added as the face of
 * its family which it is: bold or not, and italic or not. A font whose bytes are given is loaded from them, if they
 * are of its integrity (see `is_of_integrity`). Otherwise, it is fetched (see {@link fetched_font}).
 *
 * The page loads each face once. A face which the page holds or is loading isn't loaded again, and a face which
 * failed to load is loaded again by a later call. Each face is added once it is loaded, and then the widths measured
 * so far are forgotten, as they may be of other fonts. By default, a face can't be loaded from another URL than the
 * one the page loaded it from, as the page would then hold 2 faces of one name. A page which draws many graphs (e.g.
 * the export page) may instead replace the face: the old face is removed from the page, and the new one is loaded.
 *
 * @param fonts The fonts.
 * @param given_bytes The bytes of some of the fonts, by their URLs.
 * @param is_replacing_changed_faces Whether to replace a face which the page loaded from another URL.
 * @throws {FontLoadError} If a font can't be fetched or loaded, its given bytes aren't of its integrity, or the page
 *     loaded its face from another URL (unless it is replacing such faces).
 */
export async function load_fonts(
    fonts: readonly BundledFont[],
    given_bytes: ReadonlyMap<string, Uint8Array<ArrayBuffer>> | undefined,
    is_replacing_changed_faces = false,
): Promise<void> {
    await Promise.all(
        fonts.map(async (font) => page_face(font, given_bytes?.get(font.url), is_replacing_changed_faces).loading),
    );
}

/** Forget the faces which the page holds, so each is loaded again. For the tests, whose pages are stubs. */
export function forget_page_faces(): void {
    page_faces.clear();
}

// The face of a font which the page holds or is loading. It starts loading it if the page has no face of its name, or
// (if it is replacing changed faces) has one from another URL.
function page_face(
    font: BundledFont,
    bytes: Uint8Array<ArrayBuffer> | undefined,
    is_replacing_changed_faces: boolean,
): PageFace {
    const key = `${font.family.toLowerCase()}\n${face_name(font)}`;
    const known = page_faces.get(key);
    if (known?.url === font.url) {
        return known;
    }
    if (known !== undefined && !is_replacing_changed_faces) {
        throw new FontLoadError(
            `can't load the font: ${font.url}\n` +
                `the page loaded the ${face_name(font)} face of the font family: ${font.family}\n` +
                `from: ${known.url}`,
        );
    }
    const face: PageFace = { url: font.url, loading: replaced_face(known, font, bytes) };
    page_faces.set(key, face);
    face.loading.catch(() => {
        if (page_faces.get(key) === face) {
            page_faces.delete(key);
        }
    });
    return face;
}

// Load the face of a font, add it to the page, and forget the widths measured so far. A face it replaces (if any) is
// first removed from the page, once that one is loaded or failed, so the page never holds both.
async function replaced_face(
    replaced: PageFace | undefined,
    font: BundledFont,
    bytes: Uint8Array<ArrayBuffer> | undefined,
): Promise<FontFace> {
    const replaced_font_face = await replaced?.loading.catch(() => undefined);
    if (replaced_font_face !== undefined) {
        document.fonts.delete(replaced_font_face);
    }
    const face = await loaded_face(font, bytes);
    document.fonts.add(face);
    forget_text_widths();
    return face;
}

// The loaded face of a font, from its bytes if they are given. Given bytes are checked against the font's integrity.
async function loaded_face(font: BundledFont, bytes: Uint8Array<ArrayBuffer> | undefined): Promise<FontFace> {
    if (bytes !== undefined && !is_of_integrity(font, bytes)) {
        throw new FontLoadError(
            `can't load the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`,
        );
    }
    const face = new FontFace(font.family, bytes ?? (await fetched_font(font)), {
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
