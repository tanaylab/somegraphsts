import "../test/plotly_globals.ts";

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Browser, Page } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { page_message, page_message_wire } from "../src/render/pages.ts";
import { BarsGraph, BundledFont, from_wire, LineGraph, PointsGraph, to_wire } from "../src/schema/types.ts";
import { FACE_FIELDS, LATO_PATHS } from "../test/text_measurer.ts";
import { expect, test } from "./coverage.ts";
import { fixture_graph, type FontServer, ROOT, started_font_server } from "./page_tools.ts";

// The export page of the package, as a driver loads it: over file://, from the package's directory.
const EXPORT_PAGE_URL = pathToFileURL(join(ROOT, "dist", "js", "somegraphs.export.html")).href;

// The size of the free dimensions of the figures of the tests.
const SIZE = { width: 640, height: 480 } as const;

// The resolution of the rasters of the PDFs, in pixels per inch.
const RASTER_RESOLUTION = 144;

// A pixel of the rasters differs if one of its channels differs by more than this (of 255).
const PIXEL_TOLERANCE = 16;

// The most pixels of the rasters which may differ, as a fraction of them.
const MAX_DIFFERENT_PIXELS_FRACTION = 0.005;

// The most a word's center, bottom or width may differ, in points.
const WORD_TOLERANCE = 0.5;

// The most the page's width or height may differ, in points. Chrome rounds a page's size (e.g. 375.12 points for 500
// pixels).
const PAGE_SIZE_TOLERANCE = 0.2;

// The ligatures of Lato in the texts of the cases. Chrome's PDF maps none of their glyphs to text, so its words lack
// them (e.g. "gure" for "figure").
const LIGATURES = /fi|ti/g;

// A word of a PDF, with its box in points from the page's top-left corner, as `pdftotext -bbox` gives it.
interface PdfWord {
    readonly text: string;
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

// The number of the pixels of 2 rasters which differ, and of all their pixels.
interface RasterDifference {
    readonly n_different_pixels: number;
    readonly n_pixels: number;
}

// The reply of a render of a graph, or of a call which failed.
type RenderReply =
    | { readonly format: string; readonly content: string; readonly sizes: string }
    | { readonly error: { readonly kind: string; readonly message: string } };

// The lengths of a size which a graph's configuration leaves free, in pixels.
interface FreeSize {
    readonly width?: number;
    readonly height?: number;
}

// The calls of the export page, as the tests make them.
interface ExportWindow {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the page's global.
    readonly SomeGraphsExport: {
        render_graph(graph_message: unknown, format: string, size: FreeSize): Promise<RenderReply>;
    };
}

// A render of a graph: its content, and the size of its figure, in pixels.
interface Rendered {
    readonly content: string;
    readonly figure: { readonly width: number; readonly height: number };
}

// A case of the test: its graph, and whether it bundles no italic faces.
interface ParityCase {
    readonly graph: DrawnGraph;
    readonly has_italic_faces: boolean;
}

// The local server of Lato's faces.
let font_server: FontServer | undefined;

// The cases of the test, by their names: the spike's cases, which cover labels, clamped arrows, a heatmap's image and
// dendrogram, dashes, a two-line title, clip paths and a missing italic face.
function parity_cases(): Record<string, ParityCase> {
    const points = fixture_graph("points.clamped") as PointsGraph;
    const labeled = fixture_graph("points.labels") as PointsGraph;
    points.data.points.entities.names = "ABCDEFGHIJK".split("");
    points.data.points.label_directions = (labeled.data.points.label_directions ?? []).map(
        (direction) => direction ?? "UpDirection",
    );
    const titled = fixture_graph("bars.vertical.names.lines") as BarsGraph;
    titled.data.figure_title = "A two-line<br>figure title";
    const line = fixture_graph("line") as LineGraph;
    line.configuration.y_axis.scale.maximum = 50;
    line.configuration.x_axis.scale.minimum = 15;
    return {
        line_axis_ranges: { graph: line, has_italic_faces: true },
        points_labels_clamped: { graph: points, has_italic_faces: true },
        heatmap_dendrogram_annotations: {
            graph: fixture_graph("heatmap.annotations.dendogram"),
            has_italic_faces: true,
        },
        bars_dashes: { graph: fixture_graph("bars.vertical.value_lines"), has_italic_faces: true },
        bars_multiline_titles: { graph: titled, has_italic_faces: true },
        points_labels_styled_no_italic_faces: { graph: fixture_graph("points.labels.styled"), has_italic_faces: false },
    };
}

// Lato's faces, from the font server, without the italic ones unless asked.
function lato_fonts(has_italic_faces: boolean): BundledFont[] {
    if (font_server === undefined) {
        throw new Error("the font server isn't started");
    }
    const server = font_server;
    return FACE_FIELDS.filter((field) => has_italic_faces || !field.includes("italic")).map((field) => {
        const font = server.font(field, "Lato");
        return new BundledFont({
            family: font.family,
            url: font.url,
            integrity: font.integrity,
            is_bold: field.includes("bold"),
            is_italic: field.includes("italic"),
        });
    });
}

// A render of a case's graph in Lato by the export page, as a driver asks for it: its content, and the size of its
// figure.
async function rendered(page: Page, parity_case: ParityCase, format: string): Promise<Rendered> {
    parity_case.graph.configuration.figure.font_family = "Lato, sans-serif";
    parity_case.graph.configuration.figure.fonts = lato_fonts(parity_case.has_italic_faces);
    const graph_message: unknown = JSON.parse(page_message(to_wire(parity_case.graph, { name: "graph" })));
    // The size gives only the lengths which the graph's configuration leaves free.
    const fixed_size = parity_case.graph.configuration.figure.size;
    const free_size: FreeSize = {
        ...(fixed_size.width === null ? { width: SIZE.width } : {}),
        ...(fixed_size.height === null ? { height: SIZE.height } : {}),
    };
    const reply = await page.evaluate(
        async ([message, call_format, size]) =>
            await (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, call_format, size),
        [graph_message, format, free_size] as const,
    );
    if ("error" in reply) {
        throw new Error(`the render failed (${reply.error.kind}): ${reply.error.message}`);
    }
    const wire = page_message_wire(JSON.parse(reply.sizes), { name: "sizes" });
    const sizes = from_wire("GraphSizes", wire.json, wire.buffers, { name: "sizes" });
    return { content: reply.content, figure: sizes.figure };
}

// The PDF which Chrome prints of an SVG alone in a page, on a printed page of its figure's size, with no margins, as
// drivers printed the export page.
async function chrome_pdf(browser: Browser, svg: Rendered): Promise<Buffer> {
    const { width, height } = svg.figure;
    const page = await browser.newPage();
    await page.setContent(
        `<style>html, body { margin: 0; } img { display: block; } ` +
            `@page { size: ${String(width)}px ${String(height)}px; margin: 0; }</style>` +
            `<img width="${String(width)}" height="${String(height)}" ` +
            `src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.content)}" />`,
    );
    const pdf = await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        pageRanges: "1",
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    await page.close();
    return pdf;
}

// The output of a Poppler tool. Fail loudly if it fails or is missing.
function poppler(tool: string, ...tool_arguments: string[]): string {
    const result = spawnSync(tool, tool_arguments, { encoding: "utf8" });
    if (result.error !== undefined) {
        throw new Error(
            `can't run Poppler's ${tool} (the dev-somegraphsts environment has it): ${result.error.message}`,
        );
    }
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
}

// The size of the first page of a PDF, in points.
function page_size(path: string): readonly [number, number] {
    const [, width = "", height = ""] = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(poppler("pdfinfo", path)) ?? [];
    return [Number(width), Number(height)];
}

// The words of a PDF, in reading order.
function pdf_words(path: string): PdfWord[] {
    const html = poppler("pdftotext", "-bbox", path, "-");
    const words = html.matchAll(
        /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g,
    );
    return [...words].map(([, left = "", top = "", right = "", bottom = "", text = ""]) => ({
        text,
        left: Number(left),
        top: Number(top),
        right: Number(right),
        bottom: Number(bottom),
    }));
}

// The raster of a PDF's first page as a PNG, in base64.
function raster(path: string): string {
    const prefix = path.replace(/\.pdf$/, "");
    poppler("pdftocairo", "-r", String(RASTER_RESOLUTION), "-png", "-singlefile", path, prefix);
    return readFileSync(`${prefix}.png`).toString("base64");
}

// The pixels of 2 rasters which differ, in their common top-left area, compared in the page.
async function raster_difference(page: Page, expected_png: string, actual_png: string): Promise<RasterDifference> {
    return await page.evaluate(
        async ([pngs, tolerance]) => {
            const images = await Promise.all(
                pngs.map(async (png) => {
                    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
                    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                    const context = canvas.getContext("2d");
                    if (context === null) {
                        throw new Error("no 2D context");
                    }
                    context.drawImage(bitmap, 0, 0);
                    return context.getImageData(0, 0, bitmap.width, bitmap.height);
                }),
            );
            const [expected, actual] = images as [ImageData, ImageData];
            const width = Math.min(expected.width, actual.width);
            const height = Math.min(expected.height, actual.height);
            let n_different_pixels = 0;
            for (let row = 0; row < height; row += 1) {
                for (let column = 0; column < width; column += 1) {
                    const expected_offset = (row * expected.width + column) * 4;
                    const actual_offset = (row * actual.width + column) * 4;
                    for (let channel = 0; channel < 3; channel += 1) {
                        const difference = Math.abs(
                            (expected.data[expected_offset + channel] ?? 0) -
                                (actual.data[actual_offset + channel] ?? 0),
                        );
                        if (difference > tolerance) {
                            n_different_pixels += 1;
                            break;
                        }
                    }
                }
            }
            return { n_different_pixels, n_pixels: width * height };
        },
        [[expected_png, actual_png], PIXEL_TOLERANCE] as const,
    );
}

// The pairs of the words of 2 PDFs with the same text, in the expected PDF's reading order. A word without a pair has a
// ligature, whose box lacks the ligature's glyph in Chrome's PDF, or is split differently (e.g. Chrome's "JK" of 2
// close labels "J" and "K"). Fail unless the words without a pair have the same text, but for Lato's ligatures.
function word_pairs(expected: readonly PdfWord[], actual: readonly PdfWord[]): (readonly [PdfWord, PdfWord])[] {
    const remaining = [...actual];
    const pairs: (readonly [PdfWord, PdfWord])[] = [];
    const unpaired: PdfWord[] = [];
    for (const word of expected) {
        const index = remaining.findIndex((candidate) => candidate.text === word.text);
        if (index < 0) {
            unpaired.push(word);
        } else {
            pairs.push([word, remaining.splice(index, 1)[0] as PdfWord]);
        }
    }
    const text = (words: readonly PdfWord[]): string => words.map((word) => word.text.replace(LIGATURES, "")).join("");
    expect(text(remaining)).toBe(text(unpaired));
    return pairs;
}

// The largest difference of a measure of the words of the pairs.
function max_difference(pairs: readonly (readonly [PdfWord, PdfWord])[], measure: (word: PdfWord) => number): number {
    return Math.max(0, ...pairs.map(([expected, actual]) => Math.abs(measure(actual) - measure(expected))));
}

test.beforeAll(async () => {
    font_server = await started_font_server({ ...LATO_PATHS });
});

test.afterAll(async () => {
    await font_server?.close();
});

for (const [name, parity_case] of Object.entries(parity_cases())) {
    test(`the PDF of ${name} draws as Chrome prints it`, async ({ page, browser }) => {
        await page.goto(EXPORT_PAGE_URL);
        await page.waitForFunction(() => "SomeGraphsExport" in window);
        const chrome_path = test.info().outputPath(`${name}.chrome.pdf`);
        const pdfkit_path = test.info().outputPath(`${name}.pdfkit.pdf`);
        writeFileSync(chrome_path, await chrome_pdf(browser, await rendered(page, parity_case, "SvgFormat")));
        writeFileSync(pdfkit_path, Buffer.from((await rendered(page, parity_case, "PdfFormat")).content, "base64"));

        const [chrome_width, chrome_height] = page_size(chrome_path);
        const [pdfkit_width, pdfkit_height] = page_size(pdfkit_path);
        expect(Math.abs(pdfkit_width - chrome_width)).toBeLessThanOrEqual(PAGE_SIZE_TOLERANCE);
        expect(Math.abs(pdfkit_height - chrome_height)).toBeLessThanOrEqual(PAGE_SIZE_TOLERANCE);

        const pairs = word_pairs(pdf_words(chrome_path), pdf_words(pdfkit_path));
        expect(pairs.length).toBeGreaterThan(0);
        expect(max_difference(pairs, (word) => (word.left + word.right) / 2)).toBeLessThanOrEqual(WORD_TOLERANCE);
        expect(max_difference(pairs, (word) => word.bottom)).toBeLessThanOrEqual(WORD_TOLERANCE);
        expect(max_difference(pairs, (word) => word.right - word.left)).toBeLessThanOrEqual(WORD_TOLERANCE);

        const difference = await raster_difference(page, raster(chrome_path), raster(pdfkit_path));
        expect(difference.n_different_pixels).toBeLessThanOrEqual(difference.n_pixels * MAX_DIFFERENT_PIXELS_FRACTION);
    });
}
