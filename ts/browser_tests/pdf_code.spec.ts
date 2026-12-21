import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import type { Page } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import type * as PdfCode from "../src/render/pdf_code.ts";
import type * as SubsetCode from "../src/render/subset_code.ts";
import { expect, test } from "./coverage.ts";

// The PDF code and the subsetter code, as a page loads them.
const PDF_CODE_URL = "/dist/js/somegraphs.pdf.js";
const SUBSET_CODE_URL = "/dist/js/somegraphs.subset.js";

// A font which the tests give the PDF code, with the bytes of its file as numbers, so they pass into the page.
interface TestFont {
    readonly family: string;
    readonly is_bold: boolean;
    readonly is_italic: boolean;
    readonly bytes: readonly number[];
}

// Lato's regular and bold faces, from the files of a format.
function lato_fonts(extension: "ttf" | "woff2" | "woff"): readonly TestFont[] {
    const directory = join(import.meta.dirname, "..", "node_modules", "lato-webfont", "fonts");
    return (["Regular", "Bold"] as const).map((face) => ({
        family: "Lato",
        is_bold: face === "Bold",
        is_italic: false,
        bytes: [...readFileSync(join(directory, `Lato-${face}.${extension}`))],
    }));
}

// Lato's regular and bold TrueType faces.
const LATO_TTF_FONTS = lato_fonts("ttf");

// The result of making a PDF in the page: its bytes, or the message of the error.
type PdfResult = { readonly bytes: number[] } | { readonly error: string };

// Open a page with the PDF code, and with the subsetter code unless told otherwise.
async function load_pdf_code(page: Page, is_with_subset_code = true): Promise<void> {
    await page.goto("/ts/browser_tests/page.html");
    await page.addScriptTag({ url: PDF_CODE_URL });
    if (is_with_subset_code) {
        await page.addScriptTag({ url: SUBSET_CODE_URL });
    }
}

// Make the PDF of an SVG of 200 x 100 pixels, with some fonts (by default, Lato's regular and bold TrueType faces), in
// the page.
async function made_pdf(page: Page, svg_text: string, fonts: readonly TestFont[] = LATO_TTF_FONTS): Promise<PdfResult> {
    return await page.evaluate(
        async ([text, test_fonts]) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- the PDF code's global.
            const { pdf_of_svg } = (window as unknown as { SomeGraphsPdf: typeof PdfCode }).SomeGraphsPdf;
            // eslint-disable-next-line @typescript-eslint/naming-convention -- the subsetter code's global.
            const { decoded_font } = (window as unknown as { SomeGraphsSubset: typeof SubsetCode }).SomeGraphsSubset;
            const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
            const pdf_fonts = test_fonts.map((font) => ({ ...font, bytes: new Uint8Array(font.bytes) }));
            try {
                const pdf = await pdf_of_svg(svg as unknown as SVGSVGElement, 200, 100, pdf_fonts, decoded_font);
                return { bytes: [...pdf] };
            } catch (error) {
                return { error: (error as Error).message };
            }
        },
        [svg_text, fonts] as const,
    );
}

// The bytes of a PDF which was made.
function pdf_bytes(result: PdfResult): Buffer {
    if ("error" in result) {
        throw new Error(`no PDF was made: ${result.error}`);
    }
    return Buffer.from(result.bytes);
}

// The text of the deflated streams of a PDF, inflated, except for the files of its fonts.
function content_text(bytes: Buffer): string {
    const text = bytes.toString("latin1");
    const contents: string[] = [];
    const font_files = new Set([...text.matchAll(/\/FontFile2 (\d+) 0 R/g)].map(([, number]) => number));
    const streams = text.matchAll(/(\d+) 0 obj\n<<(?:(?!obj)[\s\S])*?>>\nstream\n([\s\S]*?)\nendstream/g);
    for (const [, number = "", stream = ""] of streams) {
        if (font_files.has(number)) {
            continue; // A font's file isn't content.
        }
        try {
            contents.push(inflateSync(Buffer.from(stream, "latin1")).toString("latin1"));
        } catch {
            // A stream which isn't deflated (e.g. a font's metrics) isn't content.
        }
    }
    return contents.join("\n");
}

// An SVG of 200 x 100 pixels with some elements.
function svg_of(elements: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${elements}</svg>`;
}

// A text in a font family list, and a bold one.
function texts_in(families: string): string {
    return (
        `<text x="10" y="30" style="font-family: ${families}; font-size: 14px">Vaz figure</text>` +
        `<text x="10" y="80" style="font-family: ${families}; font-size: 14px; font-weight: bold">Title</text>`
    );
}

// The first 5 characters of the PDF which the page's module bundle makes of an SVG without texts, or the message of the
// error if it makes none.
async function bundle_pdf_start(page: Page): Promise<string> {
    await page.waitForFunction(() => "somegraphs" in window);
    return page.evaluate(async (svg_text) => {
        const bundle = (window as unknown as { somegraphs: typeof somegraphs_module }).somegraphs;
        try {
            return atob(await bundle.svg_to_pdf(svg_text, { width: 200, height: 100 }, [])).slice(0, 5);
        } catch (error) {
            return (error as Error).message;
        }
    }, svg_of('<rect width="50" height="50"/>'));
}

test("the PDF code makes a PDF of an SVG which embeds the subsets of its fonts", async ({ page }) => {
    await load_pdf_code(page);
    const bytes = pdf_bytes(await made_pdf(page, svg_of(texts_in("Lato, sans-serif"))));
    const text = bytes.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("/MediaBox [0 0 150 75]");
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Regular/);
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Bold/);
    expect(text).not.toContain("Helvetica");
});

test("the PDF code decodes WOFF2 and WOFF fonts, and draws as with their TrueType fonts", async ({ page }) => {
    await load_pdf_code(page);
    const svg = svg_of(texts_in("Lato"));
    const ttf_pdf = pdf_bytes(await made_pdf(page, svg));
    for (const extension of ["woff2", "woff"] as const) {
        const pdf = pdf_bytes(await made_pdf(page, svg, lato_fonts(extension)));
        expect(pdf.toString("latin1")).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Regular/);
        expect(pdf.toString("latin1")).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Bold/);
        expect(content_text(pdf)).toEqual(content_text(ttf_pdf));
    }
});

test("the PDF code slants the upright face for an italic text without an italic face", async ({ page }) => {
    await load_pdf_code(page);
    const text = '<text x="10" y="30" style="font-family: Lato; font-size: 14px; font-style: italic">Slanted</text>';
    const pdf = pdf_bytes(await made_pdf(page, svg_of(text)));
    expect(pdf.toString("latin1")).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Regular/);
    expect(content_text(pdf)).toMatch(/1 0 0\.25 -1 [-\d.]+ [-\d.]+ Tm/);
});

test("the PDF code refuses a font which it can't parse", async ({ page }) => {
    await load_pdf_code(page);
    const fonts = [{ family: "Lato", is_bold: false, is_italic: false, bytes: [1, 2, 3, 4] }];
    expect(await made_pdf(page, svg_of(texts_in("Lato")), fonts)).toEqual({ error: "Unknown font format" });
});

test("the PDF code takes the first family of a list which has a font", async ({ page }) => {
    await load_pdf_code(page);
    const text = pdf_bytes(await made_pdf(page, svg_of(texts_in("Nope, 'Lato'")))).toString("latin1");
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Regular/);
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Bold/);
});

test("the PDF code draws a text without a font in the standard font of its list's first generic family", async ({
    page,
}) => {
    await load_pdf_code(page);
    for (const [generic, regular, bold] of [
        ["serif", "Times-Roman", "Times-Bold"],
        ["sans-serif", "Helvetica", "Helvetica-Bold"],
        ["monospace", "Courier", "Courier-Bold"],
    ] as const) {
        const text = pdf_bytes(await made_pdf(page, svg_of(texts_in(`Nope, ${generic}, serif`)), [])).toString(
            "latin1",
        );
        expect(text).toContain(`/BaseFont /${regular}\n`);
        expect(text).toContain(`/BaseFont /${bold}\n`);
        expect(text).not.toContain("/FontFile2");
    }
});

test("the PDF code refuses a text without a font of its families and without a generic family", async ({ page }) => {
    await load_pdf_code(page);
    expect(await made_pdf(page, svg_of(texts_in("Nope, 'sans-serif'")))).toEqual({
        error: "the PDF has no font of the families: Nope, 'sans-serif'",
    });
});

test("the PDF code writes a dash array with zero lengths as it is", async ({ page }) => {
    await load_pdf_code(page);
    const path = '<path d="M10 50 L190 50" stroke="black" stroke-dasharray="0px, 0px, 9.6px, 16.1px"/>';
    const content = content_text(pdf_bytes(await made_pdf(page, svg_of(path))));
    expect(content).toContain("[0 0 9.6 16.1] 0 d");
});

test("the PDF code draws a dash array of only zeros as no dash", async ({ page }) => {
    await load_pdf_code(page);
    const path = '<path d="M10 50 L190 50" stroke="black" stroke-dasharray="0, 0"/>';
    const content = content_text(pdf_bytes(await made_pdf(page, svg_of(path))));
    expect(content).toContain("[] 0 d");
    expect(content).not.toMatch(/\[0 0\] [0-9.]+ d/);
});

test("the PDF code draws a dash array without zeros as PDFKit does", async ({ page }) => {
    await load_pdf_code(page);
    const path = '<path d="M10 50 L190 50" stroke="black" stroke-dasharray="4, 2"/>';
    const content = content_text(pdf_bytes(await made_pdf(page, svg_of(path))));
    expect(content).toContain("[4 2] 0 d");
});

test("the bundle makes a PDF with the page's PDF code", async ({ page }) => {
    await load_pdf_code(page);
    expect(await bundle_pdf_start(page)).toBe("%PDF-");
});

test("the bundle as a module can't load the PDF code which the page lacks", async ({ page }) => {
    await page.goto("/ts/browser_tests/page.html");
    expect(await bundle_pdf_start(page)).toBe(
        "SomeGraphs wasn't loaded by the src of a classic script element, so it can't load its PDF code",
    );
});

test("the bundle as a module can't load the subsetter code which the page lacks", async ({ page }) => {
    await load_pdf_code(page, false);
    expect(await bundle_pdf_start(page)).toBe(
        "SomeGraphs wasn't loaded by the src of a classic script element, so it can't load its subsetter code",
    );
});

test("the PDF code refuses an SVG which it can't draw", async ({ page }) => {
    await load_pdf_code(page);
    expect(await made_pdf(page, svg_of('<polyline points="1 2 3" stroke="black"/>'))).toEqual({
        error: "can't make the PDF: SvgElemPolyline: uneven number of coordinates",
    });
});
