import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import type { Page } from "@playwright/test";

import type * as PdfCode from "../src/render/pdf_code.ts";
import { expect, test } from "./coverage.ts";

// The PDF code, as a page loads it.
const PDF_CODE_URL = "/dist/js/somegraphs.pdf.js";

// The bytes of Lato's regular and bold TrueType fonts.
const LATO_FONTS = join(import.meta.dirname, "..", "node_modules", "lato-webfont", "fonts");
const LATO_REGULAR = [...readFileSync(join(LATO_FONTS, "Lato-Regular.ttf"))];
const LATO_BOLD = [...readFileSync(join(LATO_FONTS, "Lato-Bold.ttf"))];

// The result of making a PDF in the page: its bytes, or the message of the error.
type PdfResult = { readonly bytes: number[] } | { readonly error: string };

// Open a page with the PDF code.
async function load_pdf_code(page: Page): Promise<void> {
    await page.goto("/ts/browser_tests/page.html");
    await page.addScriptTag({ url: PDF_CODE_URL });
}

// Make the PDF of an SVG of 200 x 100 pixels, with Lato's regular and bold faces, in the page.
async function made_pdf(page: Page, svg_text: string): Promise<PdfResult> {
    return await page.evaluate(
        async ([text, regular, bold]) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- the PDF code's global.
            const { pdf_of_svg } = (window as unknown as { SomeGraphsPdf: typeof PdfCode }).SomeGraphsPdf;
            const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
            try {
                const bytes = await pdf_of_svg(svg as unknown as SVGSVGElement, 200, 100, [
                    { family: "Lato", is_bold: false, is_italic: false, bytes: new Uint8Array(regular) },
                    { family: "Lato", is_bold: true, is_italic: false, bytes: new Uint8Array(bold) },
                ]);
                return { bytes: [...bytes] };
            } catch (error) {
                return { error: (error as Error).message };
            }
        },
        [svg_text, LATO_REGULAR, LATO_BOLD] as const,
    );
}

// The bytes of a PDF which was made.
function pdf_bytes(result: PdfResult): Buffer {
    if ("error" in result) {
        throw new Error(`no PDF was made: ${result.error}`);
    }
    return Buffer.from(result.bytes);
}

// The text of the content streams of a PDF, inflated.
function content_text(bytes: Buffer): string {
    const text = bytes.toString("latin1");
    const contents: string[] = [];
    for (const match of text.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
        try {
            contents.push(inflateSync(Buffer.from(match[1] ?? "", "latin1")).toString("latin1"));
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

test("the PDF code takes the first family of a list which has a font", async ({ page }) => {
    await load_pdf_code(page);
    const text = pdf_bytes(await made_pdf(page, svg_of(texts_in("Nope, 'Lato'")))).toString("latin1");
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Regular/);
    expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Lato-Bold/);
});

test("the PDF code refuses a text without a font of its families", async ({ page }) => {
    await load_pdf_code(page);
    expect(await made_pdf(page, svg_of(texts_in("Nope, sans-serif")))).toEqual({
        error: "the PDF has no font of the families: Nope, sans-serif",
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

test("the PDF code refuses an SVG which it can't draw", async ({ page }) => {
    await load_pdf_code(page);
    expect(await made_pdf(page, svg_of('<polyline points="1 2 3" stroke="black"/>'))).toEqual({
        error: "can't make the PDF: SvgElemPolyline: uneven number of coordinates",
    });
});
