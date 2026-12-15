// Stubs of a page's fonts, for the tests of the fonts which a figure bundles: `fetch`, which serves the URLs of the
// faces of Lato 2.015 from their local files and fails for any other URL; `FontFace`, whose faces load unless their
// family is `BROKEN_FAMILY`; and the page's font set (`document.fonts`). Each records what it is asked to do in
// `font_events`.

import { readFileSync } from "node:fs";

import { forget_page_faces } from "../src/render/bundled_fonts.ts";
import { FACE_FIELDS, type FacesPaths, LATO_FONTS, LATO_WOFF2_PATHS } from "./text_measurer.ts";

/** The bytes of the WOFF2 of each face of Lato 2.015, which the stub `fetch` serves at its URL. */
export const LATO_FACES_BYTES: Readonly<Record<keyof FacesPaths, Uint8Array<ArrayBuffer>>> = {
    regular: new Uint8Array(readFileSync(LATO_WOFF2_PATHS.regular)),
    bold: new Uint8Array(readFileSync(LATO_WOFF2_PATHS.bold)),
    italic: new Uint8Array(readFileSync(LATO_WOFF2_PATHS.italic)),
    bold_italic: new Uint8Array(readFileSync(LATO_WOFF2_PATHS.bold_italic)),
};

/** The bytes of the WOFF2 of the regular face of Lato 2.015. */
export const LATO_BYTES = LATO_FACES_BYTES.regular;

// The bytes which the stub `fetch` serves, by their URLs.
const SERVED_BYTES: ReadonlyMap<string, Uint8Array<ArrayBuffer>> = new Map(
    FACE_FIELDS.map((field) => [LATO_FONTS[field].url, LATO_FACES_BYTES[field]]),
);

/** The family of the faces which fail to load. */
export const BROKEN_FAMILY = "Broken";

/** What the stubs were asked to do, in order. */
export const font_events: string[] = [];

// A stub `FontFace`, which records its source, and its weight and style.
class StubFontFace {
    readonly family: string;

    constructor(
        family: string,
        source: string | Uint8Array,
        descriptors: { readonly weight: string; readonly style: string },
    ) {
        this.family = family;
        const source_text = typeof source === "string" ? source : `of ${String(source.length)} bytes`;
        font_events.push(`face ${family} (${descriptors.weight} ${descriptors.style}) ${source_text}`);
    }

    load(): Promise<this> {
        font_events.push(`load ${this.family}`);
        return this.family === BROKEN_FAMILY
            ? Promise.reject(new DOMException("not a font", "SyntaxError"))
            : Promise.resolve(this);
    }
}

/** A stub of the page's font set, which records the faces added to it and removed from it. */
export const STUB_FONT_SET = {
    add(face: StubFontFace): void {
        font_events.push(`add ${face.family}`);
    },
    delete(face: StubFontFace): boolean {
        font_events.push(`delete ${face.family}`);
        return true;
    },
};

// A stub `fetch`, which serves the URLs of Lato's faces, and fails for any other URL.
function stub_fetch(url: string, options?: RequestInit): Promise<Response> {
    font_events.push(`fetch ${url} ${JSON.stringify(options)}`);
    const bytes = SERVED_BYTES.get(url);
    return bytes === undefined ? Promise.reject(new TypeError("fetch failed")) : Promise.resolve(new Response(bytes));
}

// The globals which the stubs replace.
const page_globals = globalThis as unknown as Record<string, unknown>;
const real_fetch = globalThis.fetch;

/** Replace `fetch` and `FontFace` by their stubs, and forget the events and the page's faces so far. */
export function install_font_stubs(): void {
    font_events.length = 0;
    forget_page_faces();
    page_globals["fetch"] = stub_fetch;
    page_globals["FontFace"] = StubFontFace;
}

/** Restore `fetch`, and remove `FontFace`. */
export function remove_font_stubs(): void {
    page_globals["fetch"] = real_fetch;
    delete page_globals["FontFace"];
}

/**
 * The event of fetching a font with its integrity, as the stub `fetch` records it.
 *
 * @param url The font's URL.
 * @param integrity The font's integrity.
 * @returns The event.
 */
export function fetch_event(url: string, integrity: string): string {
    return `fetch ${url} ${JSON.stringify({ integrity, mode: "cors" })}`;
}
