// The measurer of texts in Node: HarfBuzz (Chromium's shaper) shapes the texts with its default features, in a font of
// their family list. Importing this module sets it as the measurer of `text_width`. The names of the list are tried in
// order. A family which a graph bundles (see `register_fonts`) is measured in its bundled font. A family with Arial's
// metrics (Arial, Liberation Sans, Arimo, Helvetica or Nimbus Sans), and `sans-serif`, are measured in the pinned Arimo
// (the TTF of `@expo-google-fonts/arimo`), whose advances and kerning are those of Liberation Sans. A list with no such
// name fails. As Chromium does, each word is shaped alone, so no kerning or ligature crosses a space or a soft hyphen.
// Chromium also splits a text into runs by script, while this shapes each word as one run, so the width of a word
// which mixes scripts may differ slightly from Chromium's.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as harfbuzz from "harfbuzzjs";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { font_family_names, set_text_measurer } from "../src/render/text_widths.ts";
import { BundledFont } from "../src/schema/types.ts";

// The directory of the installed packages.
const NODE_MODULES = join(import.meta.dirname, "..", "node_modules");

/** The path of the TTF of Lato 2.015, which HarfBuzz shapes with. */
export const LATO_PATH = join(NODE_MODULES, "lato-webfont", "fonts", "Lato-Regular.ttf");

/** The path of the WOFF2 of Lato 2.015, which jsDelivr serves at {@link LATO_URL}. */
export const LATO_WOFF2_PATH = join(NODE_MODULES, "lato-webfont", "fonts", "Lato-Regular.woff2");

/** The jsDelivr URL of the WOFF2 of Lato 2.015. */
export const LATO_URL = "https://cdn.jsdelivr.net/npm/lato-webfont@2.15.1/fonts/Lato-Regular.woff2";

/** The bundled Lato 2.015, from its jsDelivr URL, with the Subresource Integrity hash of its WOFF2. */
export const LATO_FONT = new BundledFont({
    family: "Lato",
    url: LATO_URL,
    integrity: "sha384-VCFRSXDFRau0iTtQjvYgz/RNKq4MEkomvm25OXwNqSj3yDtEZB21K/r2onMdSXlc",
});

/** The path of the TTF of Arimo, which stands in for the families with Arial's metrics. */
export const ARIMO_PATH = join(NODE_MODULES, "@expo-google-fonts", "arimo", "400Regular", "Arimo_400Regular.ttf");

// A font which HarfBuzz shapes with, and its units per em.
interface ShapingFont {
    readonly font: harfbuzz.Font;
    readonly upem: number;
}

// The font of a TTF or OTF file, which HarfBuzz shapes with.
function shaping_font(path: string): ShapingFont {
    const face = new harfbuzz.Face(new harfbuzz.Blob(readFileSync(path)));
    return { font: new harfbuzz.Font(face), upem: face.upem };
}

// The local files of the font URLs which tests bundle: the file which the URL serves (whose hash its integrity is),
// and the TTF of the same font, which HarfBuzz shapes with (it can't read a WOFF2).
const SERVED_FONTS: ReadonlyMap<string, { readonly served_path: string; readonly shaped_path: string }> = new Map([
    [LATO_URL, { served_path: LATO_WOFF2_PATH, shaped_path: LATO_PATH }],
]);

// The names of the families with Arial's metrics, in lower case.
const ARIAL_METRICS_FAMILIES: ReadonlySet<string> = new Set([
    "arial",
    "liberation sans",
    "arimo",
    "helvetica",
    "nimbus sans",
]);

// The font of the families with Arial's metrics, and of `sans-serif`.
const ARIAL_METRICS_FONT = shaping_font(ARIMO_PATH);

// The bundled fonts, by the name of their family in lower case, with the path of the file they were read from.
const bundled_fonts = new Map<string, { readonly path: string; readonly font: ShapingFont }>();

/**
 * Register the fonts which a graph bundles, so their families are measured in them. An `https:` URL must be one whose
 * file is installed (Lato 2.015's jsDelivr URL), with its integrity. A `file:` URL must be of a TTF or an OTF. A given
 * integrity must be the hash of the file which the URL serves. A family is bundled from one file only.
 *
 * @param fonts The fonts.
 * @throws {Error} If a font can't be registered.
 */
export function register_fonts(fonts: readonly BundledFont[]): void {
    for (const { family, url, integrity } of fonts) {
        let served_path: string;
        let shaped_path: string;
        if (url.startsWith("file:")) {
            served_path = fileURLToPath(url);
            shaped_path = served_path;
        } else {
            const served = SERVED_FONTS.get(url);
            if (served === undefined) {
                throw new Error(`no local file of the font URL: ${url}`);
            }
            if (integrity === null) {
                throw new Error(`no integrity of the font URL: ${url}`);
            }
            ({ served_path, shaped_path } = served);
        }
        if (integrity !== null) {
            const [algorithm = "", digest = ""] = integrity.split("-");
            if (createHash(algorithm).update(readFileSync(served_path)).digest("base64") !== digest) {
                throw new Error(`the font of the URL: ${url}\nisn't of the integrity: ${integrity}`);
            }
        }
        const key = family.toLowerCase();
        const bundled = bundled_fonts.get(key);
        if (bundled === undefined) {
            bundled_fonts.set(key, { path: shaped_path, font: shaping_font(shaped_path) });
        } else if (bundled.path !== shaped_path) {
            throw new Error(`the font family: ${family}\nis bundled from both: ${bundled.path}\nand: ${shaped_path}`);
        }
    }
}

/**
 * Make a graph bundle Lato 2.015, and give all its texts this family, as SomeGraphs.jl measured its figures in Lato.
 *
 * @param graph The graph.
 */
export function bundle_lato(graph: DrawnGraph): void {
    const figure = graph.configuration.figure;
    figure.font_family = "Lato, sans-serif";
    figure.fonts = [LATO_FONT];
    register_fonts(figure.fonts);
}

// The font which a family list is measured in: that of its first name which has one.
function family_font(font_family: string): ShapingFont {
    const names = font_family_names(font_family);
    if (names === null) {
        throw new Error(`invalid font family: ${font_family}`);
    }
    for (const { name, is_generic } of names) {
        const key = name.toLowerCase();
        if (is_generic) {
            if (key === "sans-serif") {
                return ARIAL_METRICS_FONT;
            }
        } else {
            const bundled = bundled_fonts.get(key);
            if (bundled !== undefined) {
                return bundled.font;
            }
            if (ARIAL_METRICS_FAMILIES.has(key)) {
                return ARIAL_METRICS_FONT;
            }
        }
    }
    throw new Error(`no font of the font family: ${font_family}`);
}

// The boundaries of the parts of a text which are shaped alone: before and after each space and soft hyphen.
const WORD_BOUNDARY = /(?=[ ­])|(?<=[ ­])/;

const buffer = new harfbuzz.Buffer();

/**
 * The width in pixels of a text, at a font size in pixels, in a font family list, as HarfBuzz shapes its words.
 *
 * @param text The text to measure.
 * @param font_size The font size in pixels.
 * @param font_family The font family list.
 * @returns The width of the text in pixels.
 * @throws {Error} If no name of the list has a font.
 */
export function harfbuzz_text_width(text: string, font_size: number, font_family: string): number {
    const { font, upem } = family_font(font_family);
    let font_units = 0;
    for (const part of text.split(WORD_BOUNDARY)) {
        buffer.clearContents();
        buffer.addText(part);
        buffer.guessSegmentProperties();
        harfbuzz.shape(font, buffer);
        font_units += buffer.getGlyphPositions().reduce((sum, position) => sum + position.xAdvance, 0);
    }
    return (font_units * font_size) / upem;
}

set_text_measurer(harfbuzz_text_width);
