import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { buildSync } from "esbuild";

import { FigureConfiguration } from "../src/schema/types.ts";
import { harfbuzz_text_width, LATO_FONT, LATO_PATH, register_fonts } from "../test/text_measurer.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// The most a width which HarfBuzz gives may differ from Chromium's, in pixels, at a font size of 2000 pixels.
const WIDTH_TOLERANCE = 1e-3;

// The font size of the comparison with HarfBuzz: Lato's units per em, so a pixel is a font unit.
const FONT_UNITS_SIZE = 2000;

// The family of the web font of the comparison, which no system font has.
const WEB_FONT_FAMILY = "Lato 2.015 web font";

// The 2 texts whose width in Chromium differs from HarfBuzz's, by how much Chromium's exceeds HarfBuzz's, in pixels at
// the comparison's font size. Chromium doesn't apply Lato's kerning of these pairs.
const KNOWN_DIFFERENCES: ReadonlyMap<string, number> = new Map([
    [String.fromCodePoint(0xed, 0x203c), -23],
    [String.fromCodePoint(0xee, 0x203c), -19],
]);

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
    ...KNOWN_DIFFERENCES.keys(),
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

test("text_width in a page measures with the page's canvas, each text and size once", async ({ page }) => {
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
    const [first_widths, second_widths] = await page.evaluate(
        ([texts, font_family]) => {
            type TextWidth = (text: string, font_size: number, font_family: string) => number;
            const { text_width } = (window as unknown as { text_widths: { text_width: TextWidth } }).text_widths;
            return [
                texts.map((text) => text_width(text, 12, font_family)),
                texts.map((text) => text_width(text, 12, font_family)),
            ];
        },
        [MEASURED_TEXTS, FONT_FAMILY] as const,
    );
    expect(first_widths).toEqual(await measured_widths(page, MEASURED_TEXTS, `12px ${FONT_FAMILY}`));
    expect(second_widths).toEqual(first_widths);
});

test("HarfBuzz measures as Chromium does in Lato 2.015, except for 2 known pairs", async ({ page }) => {
    const base64 = readFileSync(LATO_PATH).toString("base64");
    await page.setContent(
        `<!doctype html><style>@font-face { font-family: "${WEB_FONT_FAMILY}"; ` +
            `src: url("data:font/ttf;base64,${base64}") format("truetype"); }</style><body></body>`,
    );
    const font = `${String(FONT_UNITS_SIZE)}px "${WEB_FONT_FAMILY}"`;
    const statuses = await page.evaluate(
        async (page_font) => (await document.fonts.load(page_font)).map((face) => face.status),
        font,
    );
    expect(statuses).toEqual(["loaded"]);
    const widths = await measured_widths(page, MEASURED_TEXTS, font);
    register_fonts([LATO_FONT]);
    const differences = MEASURED_TEXTS.map(
        (text, index) =>
            [text, (widths[index] as number) - harfbuzz_text_width(text, FONT_UNITS_SIZE, LATO_FONT.family)] as const,
    ).filter(([text, difference]) => Math.abs(difference - (KNOWN_DIFFERENCES.get(text) ?? 0)) >= WIDTH_TOLERANCE);
    expect(differences).toEqual([]);
});
