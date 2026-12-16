import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";
import { buildSync } from "esbuild";

import { FigureConfiguration, FontConfiguration } from "../src/schema/types.ts";
import { type FacesPaths, harfbuzz_text_width, LATO_FONTS, LATO_PATHS, register_fonts } from "../test/text_measurer.ts";
import { expect, test } from "./coverage.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// The most a width which HarfBuzz gives may differ from Chromium's, in pixels, at a font size of 2000 pixels.
const WIDTH_TOLERANCE = 1e-3;

// The font size of the comparison with HarfBuzz: Lato's units per em, so a pixel is a font unit.
const FONT_UNITS_SIZE = 2000;

// The family of the web font of the comparison, which no system font has.
const WEB_FONT_FAMILY = "Lato 2.015 web font";

// The texts whose width in Chromium differs from HarfBuzz's in each face, by how much Chromium's exceeds HarfBuzz's, in
// pixels at the comparison's font size. Chromium doesn't apply Lato's kerning of these pairs.
const KNOWN_DIFFERENCES: Readonly<Record<keyof FacesPaths, ReadonlyMap<string, number>>> = {
    regular: new Map([
        [String.fromCodePoint(0xed, 0x203c), -23],
        [String.fromCodePoint(0xee, 0x203c), -19],
    ]),
    bold: new Map([
        [String.fromCodePoint(0xed, 0x203c), -33],
        [String.fromCodePoint(0xee, 0x203c), -27],
    ]),
    italic: new Map([[String.fromCodePoint(0xee, 0x203c), -10]]),
    bold_italic: new Map([[String.fromCodePoint(0xee, 0x203c), -15]]),
};

// The soft hyphen, and the characters of the Latin-1 range from the no-break space.
const SOFT_HYPHEN = String.fromCodePoint(0xad);
const LATIN_1 = Array.from({ length: 0x100 - 0xa0 }, (_value, index) => String.fromCodePoint(0xa0 + index));

// The texts whose widths are compared: words, numbers, mixed case, punctuation, kerning pairs, ligatures, the soft
// hyphen, each character of the Latin-1 range alone and between letters, and texts in Greek and Cyrillic, alone and
// mixed with Latin.
const MEASURED_TEXTS: readonly string[] = [
    "Hello",
    "world",
    "The quick brown fox jumps over the lazy dog",
    "gene expression",
    "UMAP 1",
    "0",
    "50",
    "100",
    "3.14159",
    "-1.5e-10",
    "1,234,567",
    `${String.fromCodePoint(0x2212)}42`,
    "MiXeD CaSe",
    "McLuffy",
    "iPhone",
    "(a, b) [c; d] {e: f}",
    `"quoted" 'single'`,
    "a/b\\c 50% #1 @home & co.",
    "x*y+z=w ~`!?_|^<>",
    "AV To Ta WA Yo LT P. F, r. y.",
    "AVAWAY",
    "fi ffi fl ff ft tt ti",
    "office affine fluffy often attic",
    `hy${SOFT_HYPHEN}phen`,
    `f${SOFT_HYPHEN}i`,
    `A${SOFT_HYPHEN}V`,
    LATIN_1.join(""),
    ...LATIN_1,
    ...LATIN_1.map((character) => `A${character}V`),
    ...LATIN_1.map((character) => `f${character}T`),
    ...new Set(Object.values(KNOWN_DIFFERENCES).flatMap((differences) => [...differences.keys()])),
    String.fromCodePoint(0x2264, 0x20, 0x33),
    String.fromCodePoint(0x391, 0x3b8, 0x3ae, 0x3bd, 0x3b1),
    String.fromCodePoint(0x3b1, 0x3b2, 0x3b3, 0x394, 0x3bc),
    String.fromCodePoint(0x41a, 0x43b, 0x435, 0x442, 0x43a, 0x438),
    `${String.fromCodePoint(0x3b1)}-tubulin`,
    `5 ${String.fromCodePoint(0x3bc)}m`,
    `${String.fromCodePoint(0x394)}Ct`,
    `CD4 ${String.fromCodePoint(0x422)}-${String.fromCodePoint(0x43a, 0x43b, 0x435, 0x442, 0x43a, 0x438)}`,
];

// The widths of texts, which `measureText` of a canvas of the page gives in a font.
async function measured_widths(page: Page, texts: readonly string[], font: string): Promise<number[]> {
    return page.evaluate(
        ([page_texts, canvas_font]) => {
            const context = document.createElement("canvas").getContext("2d");
            if (context === null) {
                throw new Error("no 2D context");
            }
            context.font = canvas_font;
            return page_texts.map((text) => context.measureText(text).width);
        },
        [texts, font] as const,
    );
}

// The 4 faces of a font: whether each is bold and whether it is italic, the style and weight of its CSS font (as the
// canvas measurer writes them), and the field of its file in a `FacesPaths`.
const FACES: readonly {
    readonly is_bold: boolean;
    readonly is_italic: boolean;
    readonly css: string;
    readonly path_field: keyof FacesPaths;
}[] = [
    { is_bold: false, is_italic: false, css: "", path_field: "regular" },
    { is_bold: true, is_italic: false, css: "bold ", path_field: "bold" },
    { is_bold: false, is_italic: true, css: "italic ", path_field: "italic" },
    { is_bold: true, is_italic: true, css: "italic bold ", path_field: "bold_italic" },
];

test("text_width in a page measures with the page's canvas, each text and font once", async ({ page }) => {
    // The module of `text_width`, as a classic script which defines the global `text_widths`.
    const module = buildSync({
        entryPoints: [join(import.meta.dirname, "..", "src", "render", "text_widths.ts")],
        bundle: true,
        format: "iife",
        globalName: "text_widths",
        write: false,
    });
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: module.outputFiles[0]?.text ?? "" });
    for (const { is_bold, is_italic, css } of FACES) {
        const [first_widths, second_widths] = await page.evaluate(
            ([texts, font_family, font]) => {
                type TextFont = { readonly size: number; readonly is_bold: boolean; readonly is_italic: boolean };
                type TextWidth = (text: string, font: TextFont, font_family: string) => number;
                const { text_width } = (window as unknown as { text_widths: { text_width: TextWidth } }).text_widths;
                return [
                    texts.map((text) => text_width(text, font, font_family)),
                    texts.map((text) => text_width(text, font, font_family)),
                ];
            },
            [MEASURED_TEXTS, FONT_FAMILY, { size: 12, is_bold, is_italic }] as const,
        );
        expect(first_widths).toEqual(await measured_widths(page, MEASURED_TEXTS, `${css}12px ${FONT_FAMILY}`));
        expect(second_widths).toEqual(first_widths);
    }
});

test("HarfBuzz measures as Chromium does in the faces of Lato 2.015, except for known pairs", async ({ page }) => {
    const faces_rules = FACES.map(({ is_bold, is_italic, path_field }) => {
        const base64 = readFileSync(LATO_PATHS[path_field]).toString("base64");
        return (
            `@font-face { font-family: "${WEB_FONT_FAMILY}"; font-weight: ${is_bold ? "bold" : "normal"}; ` +
            `font-style: ${is_italic ? "italic" : "normal"}; ` +
            `src: url("data:font/ttf;base64,${base64}") format("truetype"); }`
        );
    });
    await page.setContent(`<!doctype html><style>${faces_rules.join("\n")}</style><body></body>`);
    register_fonts(Object.values(LATO_FONTS));
    // The unknown differences of each face: each text, and how much Chromium's width exceeds HarfBuzz's.
    const differences_per_face: Record<string, (readonly [string, number])[]> = {};
    for (const { is_bold, is_italic, css, path_field } of FACES) {
        const font = `${css}${String(FONT_UNITS_SIZE)}px "${WEB_FONT_FAMILY}"`;
        const statuses = await page.evaluate(
            async (page_font) => (await document.fonts.load(page_font)).map((face) => face.status),
            font,
        );
        expect(statuses, path_field).toEqual(["loaded"]);
        const widths = await measured_widths(page, MEASURED_TEXTS, font);
        const face_font = new FontConfiguration({ size: FONT_UNITS_SIZE, is_bold, is_italic });
        const known_differences = KNOWN_DIFFERENCES[path_field];
        differences_per_face[path_field] = MEASURED_TEXTS.map(
            (text, index) =>
                [
                    text,
                    (widths[index] as number) - harfbuzz_text_width(text, face_font, LATO_FONTS.regular.family),
                ] as const,
        ).filter(([text, difference]) => Math.abs(difference - (known_differences.get(text) ?? 0)) >= WIDTH_TOLERANCE);
    }
    expect(differences_per_face).toEqual({ regular: [], bold: [], italic: [], bold_italic: [] });
});
