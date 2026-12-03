// Stubs of a page's fonts, for the tests of the fonts which a figure bundles: `fetch`, which serves Lato 2.015's URL
// from its local file and fails for any other URL; `FontFace`, whose faces load unless their family is
// `BROKEN_FAMILY`; and the page's font set (`document.fonts`). Each records what it is asked to do in `font_events`.

import { readFileSync } from "node:fs";

import { LATO_FONT, LATO_WOFF2_PATH } from "./text_measurer.ts";

/** The bytes of the WOFF2 of Lato 2.015, which the stub `fetch` serves at its URL. */
export const LATO_BYTES = new Uint8Array(readFileSync(LATO_WOFF2_PATH));

/** The family of the faces which fail to load. */
export const BROKEN_FAMILY = "Broken";

/** What the stubs were asked to do, in order. */
export const font_events: string[] = [];

// A stub `FontFace`, which records its source.
class StubFontFace {
    readonly family: string;

    constructor(family: string, source: string | Uint8Array) {
        this.family = family;
        const source_text = typeof source === "string" ? source : `of ${String(source.length)} bytes`;
        font_events.push(`face ${family} ${source_text}`);
    }

    load(): Promise<this> {
        font_events.push(`load ${this.family}`);
        return this.family === BROKEN_FAMILY
            ? Promise.reject(new DOMException("not a font", "SyntaxError"))
            : Promise.resolve(this);
    }
}

/** A stub of the page's font set, which records the faces added to it. */
export const STUB_FONT_SET = {
    add(face: StubFontFace): void {
        font_events.push(`add ${face.family}`);
    },
};

// A stub `fetch`, which serves Lato's URL, and fails for any other URL.
function stub_fetch(url: string, options?: RequestInit): Promise<Response> {
    font_events.push(`fetch ${url} ${JSON.stringify(options)}`);
    return url === LATO_FONT.url
        ? Promise.resolve(new Response(LATO_BYTES))
        : Promise.reject(new TypeError("fetch failed"));
}

// The globals which the stubs replace.
const page_globals = globalThis as unknown as Record<string, unknown>;
const real_fetch = globalThis.fetch;

/** Replace `fetch` and `FontFace` by their stubs, and forget the events so far. */
export function install_font_stubs(): void {
    font_events.length = 0;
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
