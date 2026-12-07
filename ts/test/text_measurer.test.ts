import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { BundledFont, type BundledFontOptions, FigureConfiguration, PointsGraph } from "../src/schema/types.ts";
import {
    ARIMO_PATH,
    bundle_lato,
    harfbuzz_text_width,
    LATO_FONT,
    LATO_PATH,
    LATO_URL,
    register_fonts,
} from "./text_measurer.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// The width of "Hello World" at 12 pixels in Liberation Sans, which Chromium measures (to 2 decimals).
const HELLO_WORLD_ARIAL_WIDTH = 61.8;

describe("harfbuzz_text_width", () => {
    it("measures the default family and the families with Arial's metrics in Arimo", () => {
        const width = harfbuzz_text_width("Hello World", 12, FONT_FAMILY);
        assert.ok(Math.abs(width - HELLO_WORLD_ARIAL_WIDTH) < 0.01, String(width));
        for (const family of ["Arial", '"Liberation Sans"', "arimo", "Helvetica", "Nimbus  Sans", "SANS-SERIF"]) {
            assert.equal(harfbuzz_text_width("Hello World", 12, family), width, family);
        }
        assert.equal(harfbuzz_text_width("Hello World", 24, "Unknown, sans-serif"), 2 * width);
    });

    it("measures an unregistered bundled family in the next name of the list", () => {
        assert.equal(
            harfbuzz_text_width("Hello World", 12, "Lato, sans-serif"),
            harfbuzz_text_width("Hello World", 12, FONT_FAMILY),
        );
    });

    it("fails on a list none of whose names has a font", () => {
        assert.throws(
            () => harfbuzz_text_width("a", 12, "Unknown, serif"),
            /^Error: no font of the font family: Unknown, serif$/,
        );
        assert.throws(() => harfbuzz_text_width("a", 12, '"Arial'), /^Error: invalid font family: "Arial$/);
    });

    it("measures a registered family in its font", () => {
        register_fonts([LATO_FONT]);
        const width = harfbuzz_text_width("Hello World", 12, "Lato, sans-serif");
        assert.notEqual(width, harfbuzz_text_width("Hello World", 12, FONT_FAMILY));
        assert.equal(harfbuzz_text_width("Hello World", 12, '"LATO"'), width);
        register_fonts([LATO_FONT]);
        assert.equal(harfbuzz_text_width("Hello World", 12, "Lato"), width);
    });

    it("registers a local font by its file URL, with or without its integrity", () => {
        const url = pathToFileURL(ARIMO_PATH).href;
        const digest = createHash("sha256").update(readFileSync(ARIMO_PATH)).digest("base64");
        register_fonts([
            new BundledFont({ family: "Local Arimo", url }),
            new BundledFont({ family: "Hashed Arimo", url, integrity: `sha256-${digest}` }),
        ]);
        const width = harfbuzz_text_width("Hello World", 12, FONT_FAMILY);
        assert.equal(harfbuzz_text_width("Hello World", 12, '"Local Arimo"'), width);
        assert.equal(harfbuzz_text_width("Hello World", 12, "Hashed Arimo, serif"), width);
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
            register({ family: "X", url: LATO_URL });
        }, /^Error: no integrity of the font URL: https:\/\/cdn\.jsdelivr\.net\/.*\.woff2$/);
        assert.throws(() => {
            register({ family: "X", url: LATO_URL, integrity: "sha384-AAAA" });
        }, /^Error: the font of the URL: .*\nisn't of the integrity: sha384-AAAA$/);
        assert.throws(
            () => {
                register({ family: "lato", url: pathToFileURL(ARIMO_PATH).href });
            },
            new RegExp(`^Error: the font family: lato\\nis bundled from both: ${LATO_PATH}\\nand: ${ARIMO_PATH}$`),
        );
    });
});

describe("bundle_lato", () => {
    it("bundles Lato in a graph, and measures its family in it", () => {
        const graph = new PointsGraph();
        bundle_lato(graph);
        const figure = graph.configuration.figure;
        assert.equal(figure.font_family, "Lato, sans-serif");
        assert.deepEqual(figure.fonts, [LATO_FONT]);
        assert.notEqual(
            harfbuzz_text_width("Hello World", 12, figure.font_family),
            harfbuzz_text_width("Hello World", 12, FONT_FAMILY),
        );
    });
});
