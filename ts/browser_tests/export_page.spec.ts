import "../test/plotly_globals.ts";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";

import type { Page } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { place_heatmap } from "../src/render/heatmap_placement.ts";
import { page_message, page_message_wire } from "../src/render/pages.ts";
import type * as SubsetCode from "../src/render/subset_code.ts";
import { BundledFont, from_wire, type GraphSizes, HeatmapGraph, PointsGraph, to_wire } from "../src/schema/types.ts";
import { read_graph_figure } from "../test/parity_fixtures.ts";
import { LATO_PATHS, LATO_WOFF2_PATHS } from "../test/text_measurer.ts";
import { expect, save_coverage, start_coverage, test } from "./coverage.ts";
import {
    fixture_graph,
    font_faces,
    type FontServer,
    invalid_graph,
    invalid_graph_lines,
    lato_graph,
    ROOT,
    started_font_server,
} from "./page_tools.ts";

// The export page of the package, as a driver loads it: over file://, from the package's directory.
const EXPORT_PAGE_URL = pathToFileURL(join(ROOT, "dist", "js", "somegraphs.export.html")).href;

// The size of the free dimensions of the figures of the tests.
const SIZE = { width: 640, height: 480 } as const;

// The first bytes of every PNG.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// The reply of a call which failed.
interface ErrorReply {
    readonly error: { readonly kind: string; readonly message: string };
}

// The reply of a compile.
interface CompileReply {
    readonly figure: string;
    readonly sizes: string;
}

// The reply of a render of a graph.
interface RenderGraphReply {
    readonly format: string;
    readonly content: string;
    readonly sizes: string;
}

// The reply of a render of a figure.
interface RenderFigureReply {
    readonly format: string;
    readonly content: string;
}

// The reply of a placement of a heatmap graph.
interface PlaceHeatmapReply {
    readonly placement: string;
}

// The calls of the export page, as the tests make them.
interface ExportWindow {
    readonly somegraphs_missing_features: readonly string[];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the page's global.
    readonly SomeGraphsExport: {
        validate(graph_message: unknown): Promise<Record<string, never> | ErrorReply>;
        compile(graph_message: unknown, size: typeof SIZE): Promise<CompileReply | ErrorReply>;
        render_graph(graph_message: unknown, format: string, size: typeof SIZE): Promise<RenderGraphReply | ErrorReply>;
        render_figure(figure: string, format: string, sizes: string): Promise<RenderFigureReply | ErrorReply>;
        place_heatmap(graph_message: unknown): Promise<PlaceHeatmapReply | ErrorReply>;
    };
    // The subsetter code, which a test replaces to count the subsets.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the page's global.
    SomeGraphsSubset: typeof SubsetCode;
}

// A trace of a figure as JSON holds it, with its `z` as Plotly's typed array of Float32 values (if any). A transposed
// `z` holds the matrix column by column.
interface HeatmapTrace {
    readonly z?: { readonly dtype: string; readonly bdata: string; readonly shape: string };
    readonly transpose?: boolean;
}

// The rows of the matrix of the `z` of a trace.
function z_rows(trace: HeatmapTrace): number[][] {
    const z = trace.z;
    if (z === undefined) {
        throw new Error("the trace has no z");
    }
    expect(z.dtype).toBe("f4");
    // A copy of the bytes, since a buffer's bytes may be unaligned for Float32 values.
    const values = new Float32Array(Uint8Array.from(Buffer.from(z.bdata, "base64")).buffer);
    const [n_outer = 0, n_inner = 0] = z.shape.split(",").map(Number);
    const is_transposed = trace.transpose === true;
    const [n_rows, n_columns] = is_transposed ? [n_inner, n_outer] : [n_outer, n_inner];
    return Array.from({ length: n_rows }, (_row, row) =>
        Array.from({ length: n_columns }, (_column, column) =>
            Number(is_transposed ? values[column * n_inner + row] : values[row * n_inner + column]),
        ),
    );
}

// The files of the local server of the fonts of the tests: the regular face of Lato, as a TTF, a WOFF2 and a WOFF, and
// its bold face as a WOFF2.
const SERVED_FONT_PATHS = {
    "lato.ttf": LATO_PATHS.regular,
    "lato.woff2": LATO_WOFF2_PATHS.regular,
    "lato.woff": LATO_PATHS.regular.replace(/\.ttf$/, ".woff"),
    "lato-bold.woff2": LATO_WOFF2_PATHS.bold,
} as const;

// The name of a file of the font server.
type ServedFontName = keyof typeof SERVED_FONT_PATHS;

// The local server of the fonts of the tests.
let font_server: FontServer | undefined;

// The data URL of a font in an SVG, with its MIME type and its bytes in base64.
const FONT_DATA_URL = /data:(font\/\w+);base64,([A-Za-z0-9+/=]+)/;

// The bytes of a file of the font server.
function served_bytes(name: ServedFontName): Buffer {
    return readFileSync(SERVED_FONT_PATHS[name]);
}

// A face of Lato, from a file of the font server, as a font of a family.
function served_font(name: ServedFontName, family = "Lato"): BundledFont {
    if (font_server === undefined) {
        throw new Error("the font server isn't started");
    }
    return font_server.font(name, family);
}

// A heatmap whose rows the page clusters by Ward's linkage, with values in [0, 1) which vary along both axes. Its rows
// have no ticks, and may be drawn many to a pixel.
function clustered_heatmap(n_rows: number, n_columns: number): HeatmapGraph {
    const matrix = Array.from({ length: n_rows }, (_, row) =>
        Array.from({ length: n_columns }, (_, column) => ((row * 7919 + column * 104729) % 1000) / 1000),
    );
    const graph = new HeatmapGraph({ data: { entries: { matrix } } });
    graph.configuration.rows.tree_source = "ClusteredTree";
    graph.configuration.rows.linkage = "WardLinkage";
    graph.configuration.rows.show_ticks = false;
    graph.configuration.rows.max_entries_per_pixel = n_rows;
    return graph;
}

// The parsed page message of a graph, as a driver sends it.
function graph_message(graph: DrawnGraph): unknown {
    return JSON.parse(page_message(to_wire(graph, { name: "graph" })));
}

// The sizes of a reply, from the text of their page message.
function reply_sizes(text: string): GraphSizes {
    const wire = page_message_wire(JSON.parse(text), { name: "sizes" });
    return from_wire("GraphSizes", wire.json, wire.buffers, { name: "sizes" });
}

// The reply of a call which succeeded. Fail if it failed.
function succeeded<Reply extends object>(reply: Reply | ErrorReply): Reply {
    if ("error" in reply) {
        throw new Error(`the call failed (${reply.error.kind}): ${reply.error.message}`);
    }
    return reply;
}

// The error of a call which failed. Fail if it succeeded.
function failed(reply: object): ErrorReply["error"] {
    if (!("error" in reply)) {
        throw new Error("the call succeeded");
    }
    return (reply as ErrorReply).error;
}

// The width and the height of a PNG, from its base64 content. Fail unless it is a PNG.
function png_size(content: string): readonly [number, number] {
    const bytes = Buffer.from(content, "base64");
    expect(Array.from(bytes.subarray(0, PNG_SIGNATURE.length))).toEqual(PNG_SIGNATURE);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

// The text (`tEXt`) chunks of a PNG, from its base64 content, by their keywords. Fail unless each chunk up to the last
// (`IEND`) has the CRC of its type and data.
function png_texts(content: string): Record<string, string> {
    const bytes = Buffer.from(content, "base64");
    const texts: Record<string, string> = {};
    let offset = PNG_SIGNATURE.length;
    let type = "";
    while (type !== "IEND") {
        const length = bytes.readUInt32BE(offset);
        const type_and_data = bytes.subarray(offset + 4, offset + 8 + length);
        type = type_and_data.subarray(0, 4).toString("latin1");
        expect(bytes.readUInt32BE(offset + 8 + length)).toBe(crc32(type_and_data));
        if (type === "tEXt") {
            const [keyword = "", text = ""] = type_and_data.subarray(4).toString("latin1").split("\0");
            texts[keyword] = text;
        }
        offset += 12 + length;
    }
    expect(offset).toBe(bytes.length);
    return texts;
}

// Where the data is drawn in a drawing of sizes (their `used_data`), as SomeGraphs.jl's images hold it: by the
// keywords of a PNG's text chunks, which are also the names of an SVG's root attributes.
function data_area(sizes: GraphSizes): Record<string, string> {
    const data = sizes.used_data;
    return {
        "sg:data-left": String(data.left),
        "sg:data-top": String(data.top),
        "sg:data-width": String(data.width),
        "sg:data-height": String(data.height),
    };
}

// The attributes of the root of an SVG, by their names.
function svg_root_attributes(svg: string): Record<string, string> {
    const root = /^<svg [^>]*>/.exec(svg)?.[0] ?? "";
    const attributes: Record<string, string> = {};
    for (const [, name = "", value = ""] of root.matchAll(/ ([\w:-]+)="([^"]*)"/g)) {
        attributes[name] = value;
    }
    return attributes;
}

// Open the export page, and wait until it defines its calls.
async function open_export_page(page: Page): Promise<void> {
    await page.goto(EXPORT_PAGE_URL);
    await page.waitForFunction(() => "SomeGraphsExport" in window);
}

test.describe("the export page", () => {
    test.beforeAll(async () => {
        font_server = await started_font_server(SERVED_FONT_PATHS);
    });

    test.afterAll(async () => {
        await font_server?.close();
    });

    test.beforeEach(async ({ page }) => {
        await open_export_page(page);
    });

    test("misses no feature", async ({ page }) => {
        const missing = await page.evaluate(() => (window as unknown as ExportWindow).somegraphs_missing_features);
        expect(missing).toEqual([]);
    });

    test("compiles a heatmap with its matrix as Plotly's typed array", async ({ page }) => {
        const message = graph_message(fixture_graph("heatmap.names"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile(message, size),
                [message, SIZE] as const,
            ),
        );
        const figure = JSON.parse(reply.figure) as { data: HeatmapTrace[] };
        const expected = read_graph_figure("heatmap.names") as { data: { readonly z?: readonly number[][] }[] };
        expect(figure.data.length).toBe(expected.data.length);
        const heatmap_index = expected.data.findIndex((trace) => trace.z !== undefined);
        const trace = figure.data[heatmap_index] as HeatmapTrace;
        expect(trace.transpose).toBeUndefined();
        expect(z_rows(trace)).toEqual(expected.data[heatmap_index]?.z);
        const sizes = reply_sizes(reply.sizes);
        expect([sizes.figure.width, sizes.figure.height]).toEqual([SIZE.width, SIZE.height]);
    });

    test("places a heatmap graph as the renderer does", async ({ page }) => {
        const graph = fixture_graph("heatmap.names");
        if (!(graph instanceof HeatmapGraph)) {
            throw new Error("the fixture heatmap.names isn't a HeatmapGraph");
        }
        const reply = succeeded(
            await page.evaluate(
                async ([message]) => (window as unknown as ExportWindow).SomeGraphsExport.place_heatmap(message),
                [graph_message(graph)] as const,
            ),
        );
        expect(reply.placement).toEqual(page_message(to_wire(await place_heatmap(graph), { name: "placement" })));
    });

    test("replies an internal error for a placement of a graph which isn't a heatmap", async ({ page }) => {
        const reply = await page.evaluate(
            async ([message]) => (window as unknown as ExportWindow).SomeGraphsExport.place_heatmap(message),
            [graph_message(fixture_graph("points"))] as const,
        );
        const error = failed(reply);
        expect(error.kind).toBe("internal");
        expect(error.message).toContain("can't place a PointsGraph, only a HeatmapGraph");
    });

    test("renders a graph as a PNG of its figure's size, which holds where the data is drawn", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
                [message, SIZE] as const,
            ),
        );
        expect(reply.format).toBe("PngFormat");
        const sizes = reply_sizes(reply.sizes);
        expect(png_size(reply.content)).toEqual([sizes.figure.width, sizes.figure.height]);
        expect(png_texts(reply.content)).toEqual(data_area(sizes));
    });

    test("renders a graph as an SVG of its figure's size, which holds where the data is drawn", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "SvgFormat", size),
                [message, SIZE] as const,
            ),
        );
        expect(reply.format).toBe("SvgFormat");
        const attributes = svg_root_attributes(reply.content);
        expect([attributes["width"], attributes["height"]]).toEqual([String(SIZE.width), String(SIZE.height)]);
        expect(attributes["xmlns:sg"]).toBe("https://github.com/tanaylab/SomeGraphs.jl");
        expect(attributes).toMatchObject(data_area(reply_sizes(reply.sizes)));
    });

    for (const format of ["PngFormat", "SvgFormat"] as const) {
        test(`renders a compiled figure in ${format} at its size, which holds where the data is drawn`, async ({
            page,
        }) => {
            const message = graph_message(fixture_graph("heatmap.names"));
            const [compiled, rendered] = await page.evaluate(
                async ([message, format, size]) => {
                    const calls = (window as unknown as ExportWindow).SomeGraphsExport;
                    const compiled = await calls.compile(message, size);
                    if ("error" in compiled) {
                        return [compiled, compiled] as const;
                    }
                    return [compiled, await calls.render_figure(compiled.figure, format, compiled.sizes)] as const;
                },
                [message, format, SIZE] as const,
            );
            const sizes = reply_sizes(succeeded(compiled).sizes);
            const content = succeeded(rendered).content;
            if (format === "PngFormat") {
                expect(png_size(content)).toEqual([SIZE.width, SIZE.height]);
                expect(png_texts(content)).toEqual(data_area(sizes));
            } else {
                expect(svg_root_attributes(content)).toMatchObject(data_area(sizes));
            }
        });
    }

    test("renders a graph as a PDF of one page of its figure's size", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PdfFormat", size),
                [message, SIZE] as const,
            ),
        );
        expect(reply.format).toBe("PdfFormat");
        const text = Buffer.from(reply.content, "base64").toString("latin1");
        expect(text.startsWith("%PDF-")).toBe(true);
        expect(text.match(/\/Type\s*\/Page\b/g)?.length).toBe(1);
        // A pixel is 3/4 of a point.
        const media_box = /\/MediaBox\s*\[([^\]]*)\]/.exec(text)?.[1]?.trim().split(/\s+/).map(Number);
        expect(media_box).toEqual([0, 0, (SIZE.width * 3) / 4, (SIZE.height * 3) / 4]);
    });

    test("draws PNGs and PDFs in the figure's bundled fonts, which an image can't take from the page", async ({
        page,
    }) => {
        // A family which no machine has, so without its bundled font, the machine's font draws the texts.
        const family_graph = (fonts: readonly BundledFont[]): unknown => {
            const graph = fixture_graph("points");
            graph.configuration.figure.font_family = "SomeGraphs Test, sans-serif";
            graph.configuration.figure.fonts = [...fonts];
            return graph_message(graph);
        };
        const bundled = family_graph([served_font("lato.ttf", "SomeGraphs Test")]);
        const render_graph = async (message: unknown, format: string): Promise<string> =>
            succeeded(
                await page.evaluate(
                    async ([message, format, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, format, size),
                    [message, format, SIZE] as const,
                ),
            ).content;
        const png = await render_graph(bundled, "PngFormat");
        expect(png).not.toEqual(await render_graph(family_graph([]), "PngFormat"));
        const compiled = succeeded(
            await page.evaluate(
                async ([message, size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile(message, size),
                [bundled, SIZE] as const,
            ),
        );
        const figure_png = succeeded(
            await page.evaluate(
                async ([figure, sizes]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_figure(figure, "PngFormat", sizes),
                [compiled.figure, compiled.sizes] as const,
            ),
        ).content;
        expect(figure_png).toEqual(png);
        const pdf = Buffer.from(await render_graph(bundled, "PdfFormat"), "base64");
        // The PDF embeds a subset of each font, named by a tag and the font's name.
        const font_names = [...pdf.toString("latin1").matchAll(/\/FontName\s*\/[A-Z]{6}\+([\w-]+)/g)].map(
            ([, name]) => name,
        );
        expect(font_names).toEqual(["Lato-Regular"]);
    });

    test("draws a PNG with the whole bundled fonts, and subsets only the fonts of an SVG", async ({ page }) => {
        const graph = fixture_graph("points");
        graph.configuration.figure.font_family = "SomeGraphs Test, sans-serif";
        graph.configuration.figure.fonts = [served_font("lato.ttf", "SomeGraphs Test")];
        const message = graph_message(graph);
        // Count the subsets which the subsetter code makes.
        await page.evaluate(() => {
            const export_window = window as unknown as ExportWindow;
            const subset_code = export_window.SomeGraphsSubset;
            const counted = window as unknown as { n_subsets: number };
            counted.n_subsets = 0;
            export_window.SomeGraphsSubset = {
                ...subset_code,
                subset_font: (bytes, text) => {
                    counted.n_subsets += 1;
                    return subset_code.subset_font(bytes, text);
                },
            };
        });
        // The number of subsets made so far, after rendering the graph in a format.
        const n_subsets_after = async (format: string): Promise<number> => {
            succeeded(
                await page.evaluate(
                    async ([message, format, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, format, size),
                    [message, format, SIZE] as const,
                ),
            );
            return page.evaluate(() => (window as unknown as { n_subsets: number }).n_subsets);
        };
        expect(await n_subsets_after("PngFormat")).toBe(0);
        expect(await n_subsets_after("SvgFormat")).toBe(1);
    });

    test("embeds in an SVG the subset of each bundled font for its texts, which draws as the whole font", async ({
        page,
    }) => {
        // The SVG of a graph whose texts are drawn only in a bundled font.
        const render_svg = async (name: ServedFontName): Promise<string> => {
            const graph = fixture_graph("points");
            graph.configuration.figure.font_family = "SomeGraphs Test, sans-serif";
            graph.configuration.figure.fonts = [served_font(name, "SomeGraphs Test")];
            return succeeded(
                await page.evaluate(
                    async ([message, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "SvgFormat", size),
                    [graph_message(graph), SIZE] as const,
                ),
            ).content;
        };
        // The PNG data URL of an SVG, drawn by the page.
        const drawn = (svg: string): Promise<string> =>
            page.evaluate(
                async ([svg, size]) => {
                    const image = new Image(size.width, size.height);
                    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
                    await image.decode();
                    const canvas = document.createElement("canvas");
                    canvas.width = size.width;
                    canvas.height = size.height;
                    canvas.getContext("2d")?.drawImage(image, 0, 0);
                    return canvas.toDataURL("image/png");
                },
                [svg, SIZE] as const,
            );

        for (const [name, type] of [
            ["lato.ttf", "font/ttf"],
            ["lato.woff2", "font/woff2"],
            ["lato.woff", "font/woff"],
        ] as const) {
            const svg = await render_svg(name);
            const [subset_url = "", subset_type, subset_base64 = ""] = FONT_DATA_URL.exec(svg) ?? [];
            expect(subset_type).toBe("font/ttf");
            const whole = served_bytes(name);
            expect(Buffer.from(subset_base64, "base64").length).toBeLessThan(whole.length / 10);
            const whole_svg = svg.replace(subset_url, `data:${type};base64,${whole.toString("base64")}`);
            const unused_svg = svg.replace('font-family: "SomeGraphs Test"', 'font-family: "Unused"');
            const subset_png = await drawn(svg);
            expect(subset_png).toEqual(await drawn(whole_svg));
            expect(subset_png).not.toEqual(await drawn(unused_svg));
        }
    });

    test("embeds in an SVG of several WOFF2 fonts the subset of each, as of the font alone", async ({ page }) => {
        // The bytes of the subsets of the fonts of an SVG of a graph which lists some of the font server's files, in
        // base64, by their families.
        const subsets_of = async (names: readonly ServedFontName[]): Promise<Record<string, string>> => {
            const graph = fixture_graph("points");
            graph.configuration.figure.font_family = "Regular Test, Bold Test, sans-serif";
            graph.configuration.figure.fonts = names.map((name) =>
                served_font(name, name === "lato-bold.woff2" ? "Bold Test" : "Regular Test"),
            );
            const svg = succeeded(
                await page.evaluate(
                    async ([message, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "SvgFormat", size),
                    [graph_message(graph), SIZE] as const,
                ),
            ).content;
            return Object.fromEntries(
                [...svg.matchAll(/font-family: "([\w ]+)";[^}]*base64,([A-Za-z0-9+/=]+)/g)].map(
                    ([, family = "", subset = ""]) => [family, subset],
                ),
            );
        };
        expect(await subsets_of(["lato.woff2", "lato-bold.woff2"])).toEqual({
            ...(await subsets_of(["lato.woff2"])),
            ...(await subsets_of(["lato-bold.woff2"])),
        });
    });

    test("compiles a graph whose figure lists its bundled font, which the page fetches from its URL", async ({
        page,
    }) => {
        const font = served_font("lato.ttf");
        const message = graph_message(lato_graph(font));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile(message, size),
                [message, SIZE] as const,
            ),
        );
        const figure = JSON.parse(reply.figure) as { layout: { meta?: Record<string, unknown> } };
        expect(figure.layout.meta?.["some_graphs_fonts"]).toEqual([
            { family: "Lato", url: font.url, integrity: font.integrity, is_bold: false, is_italic: false },
        ]);
        expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
    });

    test("renders a compiled figure in a new page, which loads the figure's fonts", async ({ page, browser }) => {
        const message = graph_message(lato_graph(served_font("lato.ttf")));
        const compiled = succeeded(
            await page.evaluate(
                async ([message, size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile(message, size),
                [message, SIZE] as const,
            ),
        );
        const new_page = await browser.newPage();
        try {
            await start_coverage(new_page);
            await open_export_page(new_page);
            expect(await font_faces(new_page)).toEqual([]);
            const reply = succeeded(
                await new_page.evaluate(
                    async ([figure, sizes]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_figure(figure, "PngFormat", sizes),
                    [compiled.figure, compiled.sizes] as const,
                ),
            );
            expect(png_size(reply.content)).toEqual([SIZE.width, SIZE.height]);
            expect(await font_faces(new_page)).toEqual([["Lato", "loaded"]]);
        } finally {
            await save_coverage(new_page);
            await new_page.close();
        }
    });

    test("replaces a face whose font changed", async ({ page }) => {
        for (const name of ["lato.ttf", "lato.woff2"] as const) {
            const message = graph_message(lato_graph(served_font(name)));
            succeeded(
                await page.evaluate(
                    async ([message, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
                    [message, SIZE] as const,
                ),
            );
            expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
        }
    });

    test("announces each draw to the driver's beat function, with the figure's number of entries", async ({
        browser,
    }) => {
        const page = await browser.newPage();
        try {
            const beats: string[] = [];
            await page.exposeFunction("somegraphs_beat", (text: string) => beats.push(text));
            await start_coverage(page);
            await open_export_page(page);
            const message = graph_message(fixture_graph("heatmap.names"));
            const [rendered, compiled] = await page.evaluate(
                async ([message, size]) => {
                    const calls = (window as unknown as ExportWindow).SomeGraphsExport;
                    const rendered = await calls.render_graph(message, "PngFormat", size);
                    const compiled = await calls.compile(message, size);
                    if ("error" in compiled) {
                        return [rendered, compiled] as const;
                    }
                    return [rendered, await calls.render_figure(compiled.figure, "PngFormat", compiled.sizes)] as const;
                },
                [message, SIZE] as const,
            );
            succeeded(rendered);
            succeeded(compiled);
            // The graph's `show` draws. Then Plotly draws again to export, and then the compiled figure is drawn to
            // export.
            const draws = beats.map((text) => JSON.parse(text) as { kind: string; n_entries: number });
            expect(draws.map((draw) => draw.kind)).toEqual(["draw", "draw", "draw"]);
            const n_entries = draws[0]?.n_entries ?? 0;
            expect(n_entries).toBeGreaterThanOrEqual(4 * 3);
            expect(draws.map((draw) => draw.n_entries)).toEqual([n_entries, n_entries, n_entries]);
        } finally {
            await save_coverage(page);
            await page.close();
        }
    });

    test("beats while it clusters the rows of a large heatmap, before it draws", async ({ browser }) => {
        const page = await browser.newPage();
        try {
            const beats: string[] = [];
            await page.exposeFunction("somegraphs_beat", (text: string) => beats.push(text));
            await start_coverage(page);
            await open_export_page(page);
            const message = graph_message(clustered_heatmap(4000, 10));
            succeeded(
                await page.evaluate(
                    async ([message, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
                    [message, SIZE] as const,
                ),
            );
            const kinds = beats.map((text) => (JSON.parse(text) as { kind: string }).kind);
            expect(kinds.indexOf("work")).toBeGreaterThanOrEqual(0);
            expect(kinds.indexOf("work")).toBeLessThan(kinds.indexOf("draw"));
        } finally {
            await save_coverage(page);
            await page.close();
        }
    });

    test("beats while it reads and draws a graph of many points, before it draws", async ({ browser }) => {
        const page = await browser.newPage();
        try {
            const beats: string[] = [];
            await page.exposeFunction("somegraphs_beat", (text: string) => beats.push(text));
            await start_coverage(page);
            await open_export_page(page);
            const values = Float32Array.from({ length: 20_000 }, (_value, index) => index);
            const message = graph_message(new PointsGraph({ data: { x: { vector: values }, y: { vector: values } } }));
            succeeded(
                await page.evaluate(
                    async ([message, size]) =>
                        (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
                    [message, SIZE] as const,
                ),
            );
            const kinds = beats.map((text) => (JSON.parse(text) as { kind: string }).kind);
            expect(kinds.indexOf("work")).toBeGreaterThanOrEqual(0);
            expect(kinds.indexOf("work")).toBeLessThan(kinds.indexOf("draw"));
        } finally {
            await save_coverage(page);
            await page.close();
        }
    });

    test("checks the bytes of a font itself, and fails for bytes which aren't of the integrity", async ({ page }) => {
        const font = served_font("lato.ttf");
        const wrong_font = new BundledFont({
            family: "Lato",
            url: font.url,
            integrity: served_font("lato.woff2").integrity,
        });
        const render = async (font: BundledFont): Promise<RenderGraphReply | ErrorReply> =>
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
                [graph_message(lato_graph(font)), SIZE] as const,
            );
        expect(failed(await render(wrong_font))).toEqual({
            kind: "font_load",
            message: `can't fetch the font: ${font.url}\nits bytes aren't of the integrity: ${wrong_font.integrity}`,
        });
        succeeded(await render(font));
        expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
    });

    test("replies an invalid graph's error", async ({ page }) => {
        const graph = invalid_graph();
        const message = graph_message(graph);
        const reply = await page.evaluate(
            async ([message, size]) =>
                (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "PngFormat", size),
            [message, SIZE] as const,
        );
        expect(failed(reply)).toEqual({ kind: "invalid_graph", message: invalid_graph_lines(graph)[3] });
    });

    test("validates a graph, replying nothing for a valid one and the error of an invalid one", async ({ page }) => {
        const validate = async (graph: DrawnGraph): Promise<Record<string, never> | ErrorReply> =>
            page.evaluate(async ([message]) => (window as unknown as ExportWindow).SomeGraphsExport.validate(message), [
                graph_message(graph),
            ] as const);
        expect(await validate(fixture_graph("points"))).toEqual({});
        expect(await validate(fixture_graph("heatmap.names"))).toEqual({});
        const graph = invalid_graph();
        expect(failed(await validate(graph))).toEqual({
            kind: "invalid_graph",
            message: invalid_graph_lines(graph)[3],
        });
    });

    test("replies an internal error for a malformed message", async ({ page }) => {
        const reply = await page.evaluate(
            async ([size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile({ graph: 1 }, size),
            [SIZE] as const,
        );
        const error = failed(reply);
        expect(error.kind).toBe("internal");
        expect(error.message).toContain(`the graph of the page isn't {"message": ..., "buffers": [<base64>, ...]}`);
    });

    test("replies an internal error for a format which isn't of a static drawing", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = await page.evaluate(
            async ([message, size]) =>
                (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "jpeg", size),
            [message, SIZE] as const,
        );
        const error = failed(reply);
        expect(error.kind).toBe("internal");
        expect(error.message).toContain("not a format of a static drawing: jpeg");
    });

    test("renders a figure which lists no fonts, and replies an error for a bad format or bad fonts", async ({
        page,
    }) => {
        const message = graph_message(fixture_graph("points"));
        const [rendered, jpeg_render, bad_fonts_render] = await page.evaluate(
            async ([message, size]) => {
                const calls = (window as unknown as ExportWindow).SomeGraphsExport;
                const compiled = await calls.compile(message, size);
                if ("error" in compiled) {
                    return [compiled, compiled, compiled] as const;
                }
                const figure = JSON.parse(compiled.figure) as { layout: { meta: Record<string, unknown> } };
                delete figure.layout.meta["some_graphs_fonts"];
                const no_fonts_figure = JSON.stringify(figure);
                figure.layout.meta["some_graphs_fonts"] = "Lato";
                const bad_fonts_figure = JSON.stringify(figure);
                return [
                    await calls.render_figure(no_fonts_figure, "PngFormat", compiled.sizes),
                    await calls.render_figure(no_fonts_figure, "jpeg", compiled.sizes),
                    await calls.render_figure(bad_fonts_figure, "PngFormat", compiled.sizes),
                ] as const;
            },
            [message, SIZE] as const,
        );
        expect(png_size(succeeded(rendered).content)).toEqual([SIZE.width, SIZE.height]);
        const jpeg_error = failed(jpeg_render);
        expect(jpeg_error.kind).toBe("internal");
        expect(jpeg_error.message).toContain("not a format of a static drawing: jpeg");
        const fonts_error = failed(bad_fonts_render);
        expect(fonts_error.kind).toBe("invalid_graph");
        expect(fonts_error.message).toContain("the figure's layout.meta.some_graphs_fonts isn't an array");
    });
});
