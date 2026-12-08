// The measurer of texts in Node: HarfBuzz (Chromium's shaper) shapes the texts with its default features, in a font of
// their family list. Importing this module sets it as the measurer of `text_width`. The names of the list are tried in
// order. A family which a graph bundles (see `register_fonts`) is measured in its bundled faces. A family with Arial's
// metrics (Arial, Liberation Sans, Arimo, Helvetica or Nimbus Sans), and `sans-serif`, are measured in the pinned Arimo
// (the TTFs of `@expo-google-fonts/arimo`), whose advances and kerning are those of Liberation Sans. A list with no
// such name fails. As Chromium does, each word is shaped alone, so no kerning or ligature crosses a space or a soft
// hyphen. Chromium also splits a text into runs by script, while this shapes each word as one run, so the width of a
// word which mixes scripts may differ slightly from Chromium's.
//
// A bold or italic text is shaped in the matching face of its font. Arimo has all 4 faces (regular, bold, italic and
// bold italic). A bundled family has the faces which the graph bundles, each from its own file. A text in a face which
// its bundled family lacks fails, since the browser would synthesize that face.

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

/** The fields of the 4 faces in a {@link FacesPaths}. */
export const FACE_FIELDS: readonly (keyof FacesPaths)[] = ["regular", "bold", "italic", "bold_italic"];

// The paths of the files of the faces of Lato 2.015 of an extension (e.g. `ttf`).
function lato_faces_paths(extension: string): FacesPaths {
    const face_path = (face: string): string =>
        join(NODE_MODULES, "lato-webfont", "fonts", `Lato-${face}.${extension}`);
    return {
        regular: face_path("Regular"),
        bold: face_path("Bold"),
        italic: face_path("Italic"),
        bold_italic: face_path("BoldItalic"),
    };
}

/** The paths of the TTFs of the faces of Lato 2.015, which HarfBuzz shapes with. */
export const LATO_PATHS = lato_faces_paths("ttf");

/** The path of the TTF of the regular face of Lato 2.015. */
export const LATO_PATH = LATO_PATHS.regular;

/** The paths of the WOFF2s of the faces of Lato 2.015, which jsDelivr serves at the URLs of {@link LATO_FONTS}. */
export const LATO_WOFF2_PATHS = lato_faces_paths("woff2");

// The jsDelivr URL of the directory of the fonts of Lato 2.015.
const LATO_FONTS_URL = "https://cdn.jsdelivr.net/npm/lato-webfont@2.15.1/fonts";

/** The bundled faces of Lato 2.015, from their jsDelivr URLs, with the Subresource Integrity hashes of their WOFF2s. */
export const LATO_FONTS: Readonly<Record<keyof FacesPaths, BundledFont>> = {
    regular: new BundledFont({
        family: "Lato",
        url: `${LATO_FONTS_URL}/Lato-Regular.woff2`,
        integrity: "sha384-VCFRSXDFRau0iTtQjvYgz/RNKq4MEkomvm25OXwNqSj3yDtEZB21K/r2onMdSXlc",
    }),
    bold: new BundledFont({
        family: "Lato",
        url: `${LATO_FONTS_URL}/Lato-Bold.woff2`,
        integrity: "sha384-g1E6HEZ0105iXr/duX4Fe+ZtNiq41nl8m6O+AqhlgV+AshpVklS4V6HyAHyYtagL",
        is_bold: true,
    }),
    italic: new BundledFont({
        family: "Lato",
        url: `${LATO_FONTS_URL}/Lato-Italic.woff2`,
        integrity: "sha384-SH2aJ+8bxUnRfbhafTo6RuQwGk+eB9orvmhuqMcLp++aGnoWZlJf36wNjNc+jQpN",
        is_italic: true,
    }),
    bold_italic: new BundledFont({
        family: "Lato",
        url: `${LATO_FONTS_URL}/Lato-BoldItalic.woff2`,
        integrity: "sha384-Pvocp54EsENZR8YjP6ig3cALaqnq5aLRklL0zgXfSUOr23np93YcGkwmI7IkA40P",
        is_bold: true,
        is_italic: true,
    }),
};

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

// A face of a font which HarfBuzz shapes with: the path of its file, its font, and its units per em.
interface ShapingFace {
    readonly path: string;
    readonly font: harfbuzz.Font;
    readonly upem: number;
}

// The faces of a font which HarfBuzz shapes with, by their fields in a `FacesPaths`. A bundled family may lack some.
type ShapingFaces = ReadonlyMap<keyof FacesPaths, ShapingFace>;

// The faces which HarfBuzz shapes with, by the paths of their files, so each file is read once.
const shaping_faces = new Map<string, ShapingFace>();

// The face of a TTF or OTF file, which HarfBuzz shapes with.
function shaping_face(path: string): ShapingFace {
    let face = shaping_faces.get(path);
    if (face === undefined) {
        const harfbuzz_face = new harfbuzz.Face(new harfbuzz.Blob(readFileSync(path)));
        face = { path, font: new harfbuzz.Font(harfbuzz_face), upem: harfbuzz_face.upem };
        shaping_faces.set(path, face);
    }
    return face;
}

// The field in a `FacesPaths` of the face of a font: bold, italic, both, or neither.
function face_field(font: { readonly is_bold: boolean; readonly is_italic: boolean }): keyof FacesPaths {
    if (font.is_bold) {
        return font.is_italic ? "bold_italic" : "bold";
    }
    return font.is_italic ? "italic" : "regular";
}

// The local files of the font URLs which tests bundle: the file which the URL serves (whose hash its integrity is),
// and the TTF of the same face, which HarfBuzz shapes with (it can't read a WOFF2).
const SERVED_FONTS: ReadonlyMap<string, { readonly served_path: string; readonly shaped_path: string }> = new Map(
    FACE_FIELDS.map((field) => [
        LATO_FONTS[field].url,
        { served_path: LATO_WOFF2_PATHS[field], shaped_path: LATO_PATHS[field] },
    ]),
);

// The names of the families with Arial's metrics, in lower case.
const ARIAL_METRICS_FAMILIES: ReadonlySet<string> = new Set([
    "arial",
    "liberation sans",
    "arimo",
    "helvetica",
    "nimbus sans",
]);

// The faces of the families with Arial's metrics, and of `sans-serif`.
const ARIAL_METRICS_FACES: ShapingFaces = new Map(
    FACE_FIELDS.map((field) => [field, shaping_face(ARIMO_PATHS[field])]),
);

// The bundled faces, by the name of their family in lower case.
const bundled_families = new Map<string, Map<keyof FacesPaths, ShapingFace>>();

/**
 * Register the fonts which a graph bundles, so their families are measured in them. Each font is the face of its family
 * which it is (bold or not, and italic or not). An `https:` URL must be one whose file is installed (the jsDelivr URL
 * of a face of Lato 2.015), with its integrity. A `file:` URL must be of a TTF or an OTF. A given integrity must be the
 * hash of the file which the URL serves. A face of a family is bundled from one file only.
 *
 * @param fonts The fonts.
 * @throws {Error} If a font can't be registered.
 */
export function register_fonts(fonts: readonly BundledFont[]): void {
    for (const font of fonts) {
        const { family, url, integrity } = font;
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
        let faces = bundled_families.get(key);
        if (faces === undefined) {
            faces = new Map();
            bundled_families.set(key, faces);
        }
        const field = face_field(font);
        const bundled = faces.get(field);
        if (bundled === undefined) {
            faces.set(field, shaping_face(shaped_path));
        } else if (bundled.path !== shaped_path) {
            throw new Error(
                `the ${field} face of the font family: ${family}\nis bundled from both: ${bundled.path}\n` +
                    `and: ${shaped_path}`,
            );
        }
    }
}

/**
 * Make a graph bundle the 4 faces of Lato 2.015, and give all its texts this family, as SomeGraphs.jl measured its
 * figures in Lato.
 *
 * @param graph The graph.
 */
export function bundle_lato(graph: DrawnGraph): void {
    const figure = graph.configuration.figure;
    figure.font_family = "Lato, sans-serif";
    figure.fonts = Object.values(LATO_FONTS);
    register_fonts(figure.fonts);
}

// The faces which a family list is measured in: those of its first name which has them, with this name.
function family_faces(font_family: string): { readonly name: string; readonly faces: ShapingFaces } {
    const names = font_family_names(font_family);
    if (names === null) {
        throw new Error(`invalid font family: ${font_family}`);
    }
    for (const { name, is_generic } of names) {
        const key = name.toLowerCase();
        if (is_generic) {
            if (key === "sans-serif") {
                return { name, faces: ARIAL_METRICS_FACES };
            }
        } else {
            const bundled = bundled_families.get(key);
            if (bundled !== undefined) {
                return { name, faces: bundled };
            }
            if (ARIAL_METRICS_FAMILIES.has(key)) {
                return { name, faces: ARIAL_METRICS_FACES };
            }
        }
    }
    throw new Error(`no font of the font family: ${font_family}`);
}

// The boundaries of the parts of a text which are shaped alone: before and after each space and soft hyphen.
const WORD_BOUNDARY = /(?=[ \u00ad])|(?<=[ \u00ad])/;

const buffer = new harfbuzz.Buffer();

/**
 * The width in pixels of a text, in a font (its size in pixels, and whether it is bold and whether it is italic), in a
 * font family list, as HarfBuzz shapes its words in the matching face.
 *
 * @param text The text to measure.
 * @param font The font.
 * @param font_family The font family list.
 * @returns The width of the text in pixels.
 * @throws {Error} If no name of the list has a font, or its family is bundled without the face of the font.
 */
export function harfbuzz_text_width(text: string, font: FontConfiguration, font_family: string): number {
    const { name, faces } = family_faces(font_family);
    const field = face_field(font);
    const face = faces.get(field);
    if (face === undefined) {
        throw new Error(`no ${field} face of the font family: ${name}`);
    }
    let font_units = 0;
    for (const part of text.split(WORD_BOUNDARY)) {
        buffer.clearContents();
        buffer.addText(part);
        buffer.guessSegmentProperties();
        harfbuzz.shape(face.font, buffer);
        font_units += buffer.getGlyphPositions().reduce((sum, position) => sum + position.xAdvance, 0);
    }
    return (font_units * font.size) / face.upem;
}

set_text_measurer(harfbuzz_text_width);
