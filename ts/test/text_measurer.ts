// The measurer of texts in Node: HarfBuzz (Chromium's shaper) shapes the texts with its default features, in a font of
// their family list. Importing this module sets it as the measurer of `text_width`. The names of the list are tried in
// order. A family which a graph bundles (see `register_fonts`) is measured in its bundled font. A family with Arial's
// metrics (Arial, Liberation Sans, Arimo, Helvetica or Nimbus Sans), and `sans-serif`, are measured in the pinned Arimo
// (the TTFs of `@expo-google-fonts/arimo`), whose advances and kerning are those of Liberation Sans. A list with no
// such name fails. As Chromium does, each word is shaped alone, so no kerning or ligature crosses a space or a soft
// hyphen. Chromium also splits a text into runs by script, while this shapes each word as one run, so the width of a
// word which mixes scripts may differ slightly from Chromium's.
//
// A bold or italic text is shaped in the matching face of its font. Arimo and the bundled Lato 2.015 have all 4 faces
// (regular, bold, italic and bold italic), from the same packages as their regular faces. A font bundled from a `file:`
// URL has one file, which shapes all its faces.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as harfbuzz from "harfbuzzjs";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { font_family_names, set_text_measurer } from "../src/render/text_widths.ts";
import { BundledFont, type FontConfiguration } from "../src/schema/types.ts";

// The directory of the installed packages.
const NODE_MODULES = join(import.meta.dirname, "..", "node_modules");

/** The paths of the files of the 4 faces of a font: regular, bold, italic and bold italic. */
export interface FacesPaths {
    /** The path of the regular face. */
    readonly regular: string;
    /** The path of the bold face. */
    readonly bold: string;
    /** The path of the italic face. */
    readonly italic: string;
    /** The path of the bold italic face. */
    readonly bold_italic: string;
}

// The path of a TTF of Lato 2.015, by the name of its face (e.g. `Bold`).
function lato_face_path(face: string): string {
    return join(NODE_MODULES, "lato-webfont", "fonts", `Lato-${face}.ttf`);
}

/** The paths of the TTFs of the faces of Lato 2.015, which HarfBuzz shapes with. */
export const LATO_PATHS: FacesPaths = {
    regular: lato_face_path("Regular"),
    bold: lato_face_path("Bold"),
    italic: lato_face_path("Italic"),
    bold_italic: lato_face_path("BoldItalic"),
};

/** The path of the TTF of the regular face of Lato 2.015. */
export const LATO_PATH = LATO_PATHS.regular;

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

// The path of a TTF of Arimo, by the name of its face (e.g. `700Bold`).
function arimo_face_path(face: string): string {
    return join(NODE_MODULES, "@expo-google-fonts", "arimo", face, `Arimo_${face}.ttf`);
}

/** The paths of the TTFs of the faces of Arimo, which stands in for the families with Arial's metrics. */
export const ARIMO_PATHS: FacesPaths = {
    regular: arimo_face_path("400Regular"),
    bold: arimo_face_path("700Bold"),
    italic: arimo_face_path("400Regular_Italic"),
    bold_italic: arimo_face_path("700Bold_Italic"),
};

/** The path of the TTF of the regular face of Arimo. */
export const ARIMO_PATH = ARIMO_PATHS.regular;

// A font which HarfBuzz shapes with, and its units per em.
interface ShapingFont {
    readonly font: harfbuzz.Font;
    readonly upem: number;
}

// The fonts of the 4 faces of a font, which HarfBuzz shapes with.
interface ShapingFaces {
    readonly regular: ShapingFont;
    readonly bold: ShapingFont;
    readonly italic: ShapingFont;
    readonly bold_italic: ShapingFont;
}

// The font of a TTF or OTF file, which HarfBuzz shapes with.
function shaping_font(path: string): ShapingFont {
    const face = new harfbuzz.Face(new harfbuzz.Blob(readFileSync(path)));
    return { font: new harfbuzz.Font(face), upem: face.upem };
}

// The fonts of the files of the faces of a font. A file of several faces is read once.
function shaping_faces(paths: FacesPaths): ShapingFaces {
    const fonts = new Map<string, ShapingFont>();
    const font_of = (path: string): ShapingFont => {
        let font = fonts.get(path);
        if (font === undefined) {
            font = shaping_font(path);
            fonts.set(path, font);
        }
        return font;
    };
    return {
        regular: font_of(paths.regular),
        bold: font_of(paths.bold),
        italic: font_of(paths.italic),
        bold_italic: font_of(paths.bold_italic),
    };
}

// The face of the fonts which shapes a text in a font: bold, italic, both, or neither.
function shaping_face(faces: ShapingFaces, font: FontConfiguration): ShapingFont {
    if (font.is_bold) {
        return font.is_italic ? faces.bold_italic : faces.bold;
    }
    return font.is_italic ? faces.italic : faces.regular;
}

// The local files of the font URLs which tests bundle: the file which the URL serves (whose hash its integrity is),
// and the TTFs of the faces of the same font, which HarfBuzz shapes with (it can't read a WOFF2).
const SERVED_FONTS: ReadonlyMap<string, { readonly served_path: string; readonly shaped_paths: FacesPaths }> = new Map([
    [LATO_URL, { served_path: LATO_WOFF2_PATH, shaped_paths: LATO_PATHS }],
]);

// The names of the families with Arial's metrics, in lower case.
const ARIAL_METRICS_FAMILIES: ReadonlySet<string> = new Set([
    "arial",
    "liberation sans",
    "arimo",
    "helvetica",
    "nimbus sans",
]);

// The faces of the families with Arial's metrics, and of `sans-serif`.
const ARIAL_METRICS_FACES = shaping_faces(ARIMO_PATHS);

// The bundled fonts, by the name of their family in lower case, with the path of the file of the regular face they were
// read from.
const bundled_fonts = new Map<string, { readonly path: string; readonly faces: ShapingFaces }>();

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
        let shaped_paths: FacesPaths;
        if (url.startsWith("file:")) {
            served_path = fileURLToPath(url);
            shaped_paths = { regular: served_path, bold: served_path, italic: served_path, bold_italic: served_path };
        } else {
            const served = SERVED_FONTS.get(url);
            if (served === undefined) {
                throw new Error(`no local file of the font URL: ${url}`);
            }
            if (integrity === null) {
                throw new Error(`no integrity of the font URL: ${url}`);
            }
            ({ served_path, shaped_paths } = served);
        }
        if (integrity !== null) {
            const [algorithm = "", digest = ""] = integrity.split("-");
            if (createHash(algorithm).update(readFileSync(served_path)).digest("base64") !== digest) {
                throw new Error(`the font of the URL: ${url}\nisn't of the integrity: ${integrity}`);
            }
        }
        const key = family.toLowerCase();
        const bundled = bundled_fonts.get(key);
        const shaped_path = shaped_paths.regular;
        if (bundled === undefined) {
            bundled_fonts.set(key, { path: shaped_path, faces: shaping_faces(shaped_paths) });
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

// The faces which a family list is measured in: those of its first name which has them.
function family_faces(font_family: string): ShapingFaces {
    const names = font_family_names(font_family);
    if (names === null) {
        throw new Error(`invalid font family: ${font_family}`);
    }
    for (const { name, is_generic } of names) {
        const key = name.toLowerCase();
        if (is_generic) {
            if (key === "sans-serif") {
                return ARIAL_METRICS_FACES;
            }
        } else {
            const bundled = bundled_fonts.get(key);
            if (bundled !== undefined) {
                return bundled.faces;
            }
            if (ARIAL_METRICS_FAMILIES.has(key)) {
                return ARIAL_METRICS_FACES;
            }
        }
    }
    throw new Error(`no font of the font family: ${font_family}`);
}

// The boundaries of the parts of a text which are shaped alone: before and after each space and soft hyphen.
const WORD_BOUNDARY = /(?=[ ­])|(?<=[ ­])/;

const buffer = new harfbuzz.Buffer();

/**
 * The width in pixels of a text, in a font (its size in pixels, and whether it is bold and whether it is italic), in a
 * font family list, as HarfBuzz shapes its words in the matching face.
 *
 * @param text The text to measure.
 * @param font The font.
 * @param font_family The font family list.
 * @returns The width of the text in pixels.
 * @throws {Error} If no name of the list has a font.
 */
export function harfbuzz_text_width(text: string, font: FontConfiguration, font_family: string): number {
    const { font: face_font, upem } = shaping_face(family_faces(font_family), font);
    let font_units = 0;
    for (const part of text.split(WORD_BOUNDARY)) {
        buffer.clearContents();
        buffer.addText(part);
        buffer.guessSegmentProperties();
        harfbuzz.shape(face_font, buffer);
        font_units += buffer.getGlyphPositions().reduce((sum, position) => sum + position.xAdvance, 0);
    }
    return (font_units * font.size) / upem;
}

set_text_measurer(harfbuzz_text_width);
