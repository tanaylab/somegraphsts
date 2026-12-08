import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import {
    BundledFont,
    type BundledFontOptions,
    FigureConfiguration,
    FontConfiguration,
    PointsGraph,
} from "../src/schema/types.ts";
import {
    ARIMO_PATH,
    ARIMO_PATHS,
    bundle_lato,
    type FacesPaths,
    harfbuzz_text_width,
    LATO_FONTS,
    LATO_PATH,
    LATO_PATHS,
    register_fonts,
} from "./text_measurer.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// A regular font of 12 pixels.
const FONT_12 = new FontConfiguration({ size: 12 });

// A bold font of 12 pixels.
const BOLD_12 = new FontConfiguration({ size: 12, is_bold: true });

// An italic font of 12 pixels.
const ITALIC_12 = new FontConfiguration({ size: 12, is_italic: true });

// The width of "Hello World" at 12 pixels in Liberation Sans, which Chromium measures (to 2 decimals).
const HELLO_WORLD_ARIAL_WIDTH = 61.8;

// The fonts of 12 pixels of the 4 faces, by the names of their fields in a `FacesPaths`.
const FACES_FONTS: readonly (readonly [keyof FacesPaths, FontConfiguration])[] = [
    ["regular", FONT_12],
    ["bold", BOLD_12],
    ["italic", ITALIC_12],
    ["bold_italic", new FontConfiguration({ size: 12, is_bold: true, is_italic: true })],
];

// Check that a family is measured in each of the faces of the paths: as a family bundled from the file of the face (and
// named after it) measures a regular text. The faces' widths of the text differ from the regular face's.
function assert_faces(font_family: string, paths: FacesPaths): void {
    const [regular_width, ...faces_widths] = FACES_FONTS.map(([face, font]) => {
        const face_family = basename(paths[face], ".ttf");
        register_fonts([new BundledFont({ family: face_family, url: pathToFileURL(paths[face]).href })]);
        const width = harfbuzz_text_width("Hello World", font, font_family);
        assert.equal(width, harfbuzz_text_width("Hello World", FONT_12, `"${face_family}"`), face);
        return width;
    });
    for (const width of faces_widths) {
        assert.notEqual(width, regular_width);
    }
}

describe("harfbuzz_text_width", () => {
    it("measures the default family and the families with Arial's metrics in Arimo", () => {
        const width = harfbuzz_text_width("Hello World", FONT_12, FONT_FAMILY);
        assert.ok(Math.abs(width - HELLO_WORLD_ARIAL_WIDTH) < 0.01, String(width));
        for (const family of ["Arial", '"Liberation Sans"', "arimo", "Helvetica", "Nimbus  Sans", "SANS-SERIF"]) {
            assert.equal(harfbuzz_text_width("Hello World", FONT_12, family), width, family);
        }
        assert.equal(
            harfbuzz_text_width("Hello World", new FontConfiguration({ size: 24 }), "Unknown, sans-serif"),
            2 * width,
        );
    });

    it("measures a bold or italic text in the matching face of Arimo", () => {
        assert_faces(FONT_FAMILY, ARIMO_PATHS);
    });

    it("measures an unregistered bundled family in the next name of the list", () => {
        assert.equal(
            harfbuzz_text_width("Hello World", FONT_12, "Lato, sans-serif"),
            harfbuzz_text_width("Hello World", FONT_12, FONT_FAMILY),
        );
    });

    it("fails on a list none of whose names has a font", () => {
        assert.throws(
            () => harfbuzz_text_width("a", FONT_12, "Unknown, serif"),
            /^Error: no font of the font family: Unknown, serif$/,
        );
        assert.throws(() => harfbuzz_text_width("a", FONT_12, '"Arial'), /^Error: invalid font family: "Arial$/);
    });

    it("measures a registered family in its font", () => {
        register_fonts([LATO_FONTS.regular]);
        const width = harfbuzz_text_width("Hello World", FONT_12, "Lato, sans-serif");
        assert.notEqual(width, harfbuzz_text_width("Hello World", FONT_12, FONT_FAMILY));
        assert.equal(harfbuzz_text_width("Hello World", FONT_12, '"LATO"'), width);
        register_fonts([LATO_FONTS.regular]);
        assert.equal(harfbuzz_text_width("Hello World", FONT_12, "Lato"), width);
    });

    it("measures a bold or italic text of the bundled Lato in its matching face", () => {
        register_fonts(Object.values(LATO_FONTS));
        assert_faces("Lato", LATO_PATHS);
    });

    it("registers a local font by its file URL, with or without its integrity, as its own face only", () => {
        const url = pathToFileURL(ARIMO_PATH).href;
        const digest = createHash("sha256").update(readFileSync(ARIMO_PATH)).digest("base64");
        register_fonts([
            new BundledFont({ family: "Local Arimo", url }),
            new BundledFont({ family: "Hashed Arimo", url, integrity: `sha256-${digest}` }),
        ]);
        const width = harfbuzz_text_width("Hello World", FONT_12, FONT_FAMILY);
        assert.equal(harfbuzz_text_width("Hello World", FONT_12, '"Local Arimo"'), width);
        assert.equal(harfbuzz_text_width("Hello World", FONT_12, "Hashed Arimo, serif"), width);
        assert.throws(
            () => harfbuzz_text_width("Hello World", BOLD_12, '"Local Arimo"'),
            /^Error: no bold face of the font family: Local Arimo$/,
        );
        const bold_url = pathToFileURL(ARIMO_PATHS.bold).href;
        register_fonts([new BundledFont({ family: "Local Arimo", url: bold_url, is_bold: true })]);
        assert.equal(
            harfbuzz_text_width("Hello World", BOLD_12, '"Local Arimo"'),
            harfbuzz_text_width("Hello World", BOLD_12, FONT_FAMILY),
        );
        assert.throws(
            () => harfbuzz_text_width("Hello World", ITALIC_12, '"Local Arimo"'),
            /^Error: no italic face of the font family: Local Arimo$/,
        );
    });

    it("fails to register a font it can't check or read", () => {
        // Register a font, as a test of it failing.
        function register(options: BundledFontOptions): void {
            register_fonts([new BundledFont(options)]);
        }
        assert.throws(() => {
            register({ family: "X", url: "https://example.com/x.ttf", integrity: "sha384-x" });
        }, /^Error: no local file of the font URL: https:\/\/example\.com\/x\.ttf$/);
        assert.throws(() => {
            register({ family: "X", url: LATO_FONTS.regular.url });
        }, /^Error: no integrity of the font URL: https:\/\/cdn\.jsdelivr\.net\/.*\.woff2$/);
        assert.throws(() => {
            register({ family: "X", url: LATO_FONTS.regular.url, integrity: "sha384-AAAA" });
        }, /^Error: the font of the URL: .*\nisn't of the integrity: sha384-AAAA$/);
        register_fonts([LATO_FONTS.regular]);
        assert.throws(
            () => {
                register({ family: "lato", url: pathToFileURL(ARIMO_PATH).href });
            },
            new RegExp(
                `^Error: the regular face of the font family: lato\\nis bundled from both: ${LATO_PATH}\\n` +
                    `and: ${ARIMO_PATH}$`,
            ),
        );
    });
});

describe("bundle_lato", () => {
    it("bundles the faces of Lato in a graph, and measures its family in them", () => {
        const graph = new PointsGraph();
        bundle_lato(graph);
        const figure = graph.configuration.figure;
        assert.equal(figure.font_family, "Lato, sans-serif");
        assert.deepEqual(figure.fonts, Object.values(LATO_FONTS));
        assert.notEqual(
            harfbuzz_text_width("Hello World", FONT_12, figure.font_family),
            harfbuzz_text_width("Hello World", FONT_12, FONT_FAMILY),
        );
    });
});
