import "../test/plotly_globals.ts";

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Page } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import {
    graph_to_html,
    type GraphToHtmlOptions,
    type PageAssets,
    placeholder,
    PLACEHOLDER_NAMES,
} from "../src/render/pages.ts";
import { FontConfiguration, PointsGraph } from "../src/schema/types.ts";
import { read_graph_placement } from "../test/parity_fixtures.ts";
import { harfbuzz_text_width, LATO_FONTS, LATO_WOFF2_PATHS, register_fonts } from "../test/text_measurer.ts";
import { expect, test } from "./coverage.ts";
import {
    body_data_area,
    choose_download_entry,
    downloaded_text,
    drawn_plot_area,
    drawn_postscript_names,
    drawn_size,
    expect_drawn_in_lato,
    fixture_graph,
    font_faces,
    image_svg_fonts,
    invalid_graph,
    invalid_graph_lines,
    KIND_FIXTURES,
    lato_graph,
    parsed_script_text,
    record_image_sources,
    ROOT,
    shown_error_box,
    window_size,
} from "./page_tools.ts";

// The assets of the pages: the published template, classic-script bundle, PDF code and subsetter code, and the pinned
// plotly.js.
const ASSETS = {
    template: readFileSync(join(ROOT, "dist", "js", "somegraphs.standalone.html"), "utf8"),
    plotly: readFileSync(join(ROOT, "ts", "node_modules", "plotly.js-dist-min", "plotly.min.js"), "utf8"),
    somegraphs: readFileSync(join(ROOT, "dist", "js", "somegraphs.iife.js"), "utf8"),
    pdf: readFileSync(join(ROOT, "dist", "js", "somegraphs.pdf.js"), "utf8"),
    subset: readFileSync(join(ROOT, "dist", "js", "somegraphs.subset.js"), "utf8"),
} satisfies PageAssets;

// The template of the small pages, as published.
const SMALL_TEMPLATE = readFileSync(join(ROOT, "dist", "js", "somegraphs.small.html"), "utf8");

// The most a width which HarfBuzz gives may differ from Chromium's, in pixels, at a font size of 2000 pixels.
const WIDTH_TOLERANCE = 1e-3;

// The font size of the comparison with HarfBuzz: Lato's units per em, so a pixel is a font unit.
const FONT_UNITS_SIZE = 2000;

// The directory of the pages which the tests write.
let pages_directory = "";

test.beforeAll(() => {
    pages_directory = mkdtempSync(join(tmpdir(), "somegraphs-pages-"));
});

test.afterAll(() => {
    rmSync(pages_directory, { recursive: true });
});

// Write the standalone page of a graph. Return its URL.
async function write_page(
    name: string,
    graph: DrawnGraph,
    options: GraphToHtmlOptions = {},
    assets: PageAssets = ASSETS,
): Promise<string> {
    const path = join(pages_directory, `${name}.html`);
    writeFileSync(path, await graph_to_html(graph, assets, options));
    return pathToFileURL(path).href;
}

// Open a page from its URL, with every other request blocked. Return the other requests it attempts, as it attempts
// them, and the errors it throws.
async function open_offline(page: Page, url: string): Promise<{ requests: string[]; errors: Error[] }> {
    const requests: string[] = [];
    const errors: Error[] = [];
    page.on("request", (request) => {
        if (request.url() !== url) {
            requests.push(request.url());
        }
    });
    page.on("pageerror", (error) => {
        errors.push(error);
    });
    await page.route("**/*", (route) => (route.request().url() === url ? route.continue() : route.abort()));
    await page.goto(url);
    return { requests, errors };
}

test("the published scripts hold no placeholder of the page template, and the bundle not the tests' measurer", () => {
    for (const name of PLACEHOLDER_NAMES) {
        expect(ASSETS.somegraphs.includes(placeholder(name))).toBe(false);
        expect(ASSETS.pdf.includes(placeholder(name))).toBe(false);
        expect(ASSETS.subset.includes(placeholder(name))).toBe(false);
    }
    expect(ASSETS.somegraphs).not.toContain("harfbuzz");
});

test("the published standalone template holds the integrity of the bundle which the small template loads", () => {
    const data_integrity = /<script data-integrity="([^"]+)">/.exec(ASSETS.template)?.[1];
    const small_integrity = /\/somegraphs\.iife\.js"\s+integrity="([^"]+)"/.exec(SMALL_TEMPLATE)?.[1];
    expect(data_integrity).toBeDefined();
    expect(data_integrity).toBe(small_integrity);
});

test("a standalone page without a title titles itself by its figure's title as plain text", async ({ page }) => {
    const graph = fixture_graph("points");
    graph.data.figure_title = "<b>Cells</b> &amp; genes<br>(UMAP)";
    const { requests, errors } = await open_offline(page, await write_page("untitled", graph));
    await expect.poll(() => page.title()).toBe("Cells & genes (UMAP)");
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});

for (const [kind, name] of KIND_FIXTURES) {
    test(`a standalone page of ${kind} draws offline at the window's size, and again when resized`, async ({
        page,
    }) => {
        const graph = fixture_graph(name);
        if (graph instanceof PointsGraph) {
            // The labels' fixtures are of a fixed size, which the page keeps.
            graph.configuration.figure.size = { width: null, height: null };
        }
        const options = name.startsWith("heatmap") ? { placement: read_graph_placement(name) } : {};
        const { requests, errors } = await open_offline(page, await write_page(name, graph, options));
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        expect(await font_faces(page)).toEqual([]);

        await page.setViewportSize({ width: 900, height: 650 });
        await expect.poll(() => drawn_size(page)).toEqual([900, 650]);
        expect(requests).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test("a standalone page's body holds where the data is drawn, and follows a resize", async ({ page }) => {
    const graph = fixture_graph("points");
    graph.configuration.figure.size = { width: null, height: null };
    const { requests, errors } = await open_offline(page, await write_page("data_area", graph));
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    // The data of a points graph is drawn in its whole plot.
    await expect.poll(() => body_data_area(page)).toEqual(await drawn_plot_area(page));
    const first_area = await body_data_area(page);
    expect(first_area.every((value) => value !== null && /^\d+$/.test(value))).toBe(true);

    await page.setViewportSize({ width: 900, height: 650 });
    await expect.poll(() => drawn_size(page)).toEqual([900, 650]);
    await expect.poll(() => body_data_area(page)).not.toEqual(first_area);
    expect(await body_data_area(page)).toEqual(await drawn_plot_area(page));
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});

test("a standalone page shows the error of an invalid graph in an error box, and throws it", async ({ page }) => {
    const graph = invalid_graph();
    const { requests, errors } = await open_offline(page, await write_page("invalid", graph));
    await expect.poll(() => errors.length).toBe(1);
    const lines = invalid_graph_lines(graph);
    expect((errors[0] as Error).message).toBe(lines.at(-1));
    const box = await shown_error_box(page);
    expect(box?.lines).toEqual(lines);
    expect(box?.message_white_space).toBe("pre");
    expect(await drawn_size(page)).toBeNull();
    expect(requests).toEqual([]);
});

test("a standalone page with a bundled font draws its texts in it, offline", async ({
    page,
    browserName: browser_name,
}) => {
    const fonts = new Map([[LATO_FONTS.regular.url, new Uint8Array(readFileSync(LATO_WOFF2_PATHS.regular))]]);
    const url = await write_page("bundled_font", lato_graph(LATO_FONTS.regular), {}, { ...ASSETS, fonts });
    const { requests, errors } = await open_offline(page, url);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect_drawn_in_lato(page, browser_name);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});

test("a standalone page whose bytes of a font aren't of its integrity shows the error in an error box", async ({
    page,
}) => {
    const font = LATO_FONTS.regular;
    const bytes = new Uint8Array(readFileSync(LATO_WOFF2_PATHS.regular));
    bytes[0] = (bytes[0] as number) ^ 1;
    const url = await write_page(
        "tampered_font",
        lato_graph(font),
        {},
        { ...ASSETS, fonts: new Map([[font.url, bytes]]) },
    );
    const { requests, errors } = await open_offline(page, url);
    await expect.poll(() => errors.length).toBe(1);
    const message = `can't load the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`;
    expect((errors[0] as Error).message).toBe(message);
    const box = await shown_error_box(page);
    expect(box?.lines).toEqual(["This graph can't be drawn", "A font of the graph can't be loaded.", message]);
    expect(await drawn_size(page)).toBeNull();
    expect(await font_faces(page)).toEqual([]);
    expect(requests).toEqual([]);
});

test("a standalone page downloads a PNG named by its base path, with the bytes of its bundled font, offline", async ({
    page,
}) => {
    const lato_bytes = readFileSync(LATO_WOFF2_PATHS.regular);
    const fonts = new Map([[LATO_FONTS.regular.url, new Uint8Array(lato_bytes)]]);
    const url = await write_page(
        "download_font",
        lato_graph(LATO_FONTS.regular),
        { base_path: "figures/umap" },
        { ...ASSETS, fonts },
    );
    await record_image_sources(page);
    const { requests, errors } = await open_offline(page, url);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const download = page.waitForEvent("download");
    await choose_download_entry(page, "PNG");
    expect((await download).suggestedFilename()).toBe("umap.png");
    expect(await image_svg_fonts(page)).toEqual([["font/woff2", lato_bytes.toString("base64")]]);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});

test("a standalone page downloads itself as a standalone page and as a small page, offline", async ({ page }) => {
    const lato_bytes = readFileSync(LATO_WOFF2_PATHS.regular);
    const fonts = new Map([[LATO_FONTS.regular.url, new Uint8Array(lato_bytes)]]);
    const graph = lato_graph(LATO_FONTS.regular);
    const options = { base_path: "figures/umap" };
    const url = await write_page("download_pages", graph, options, { ...ASSETS, fonts });
    const { requests, errors } = await open_offline(page, url);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));

    // The page holds the scripts as the HTML parser reads them.
    const standalone_assets = {
        ...ASSETS,
        plotly: parsed_script_text(ASSETS.plotly),
        somegraphs: parsed_script_text(ASSETS.somegraphs),
        pdf: parsed_script_text(ASSETS.pdf),
        subset: parsed_script_text(ASSETS.subset),
        fonts,
    };
    expect(await downloaded_text(page, "Standalone HTML")).toEqual({
        name: "umap.standalone.html",
        text: await graph_to_html(graph, standalone_assets, options),
    });
    // The small template which the build published holds the integrity of the same bundle.
    expect(await downloaded_text(page, "HTML")).toEqual({
        name: "umap.html",
        text: await graph_to_html(graph, { template: SMALL_TEMPLATE }, { ...options, is_standalone: false }),
    });
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});

test("a page downloaded from a standalone page shows its graph, offline", async ({ page }) => {
    const url = await write_page("download_source", fixture_graph("points"));
    await open_offline(page, url);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const path = join(pages_directory, "downloaded.html");
    writeFileSync(path, (await downloaded_text(page, "Standalone HTML")).text);

    const downloaded_page = await page.context().newPage();
    const { requests, errors } = await open_offline(downloaded_page, pathToFileURL(path).href);
    await expect.poll(() => drawn_size(downloaded_page)).toEqual(await window_size(downloaded_page));
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    await downloaded_page.close();
});

test("a standalone page bundling Lato's regular and bold faces draws its bold title in the bold face", async ({
    page,
    browserName: browser_name,
}) => {
    const title = "Bold Title";
    const graph = lato_graph(LATO_FONTS.regular);
    graph.configuration.figure.fonts = [LATO_FONTS.regular, LATO_FONTS.bold];
    graph.data.figure_title = title;
    const title_font = graph.configuration.figure.title_font;
    expect(title_font.is_bold).toBe(true);
    const fonts = new Map(
        (["regular", "bold"] as const).map(
            (face) => [LATO_FONTS[face].url, new Uint8Array(readFileSync(LATO_WOFF2_PATHS[face]))] as const,
        ),
    );
    const { requests, errors } = await open_offline(
        page,
        await write_page("bold_font", graph, {}, { ...ASSETS, fonts }),
    );
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    expect(
        await page.evaluate(() => {
            const faces: string[][] = [];
            document.fonts.forEach((face) => faces.push([face.family, face.weight, face.style, face.status]));
            return faces;
        }),
    ).toEqual([
        ["Lato", "normal", "normal", "loaded"],
        ["Lato", "bold", "normal", "loaded"],
    ]);

    // The page measures a bold text as HarfBuzz shapes it in Lato's bold face, which is wider than its regular face.
    // The widths are compared at Lato's units per em, as in the tests of the text widths.
    const measured_width = await page.evaluate(
        ([text, font]) => {
            const context = document.createElement("canvas").getContext("2d");
            if (context === null) {
                throw new Error("no 2D context");
            }
            context.font = font;
            return context.measureText(text).width;
        },
        [title, `bold ${String(FONT_UNITS_SIZE)}px Lato`] as const,
    );
    register_fonts([LATO_FONTS.regular, LATO_FONTS.bold]);
    const bold_font = new FontConfiguration({ size: FONT_UNITS_SIZE, is_bold: true });
    const bold_width = harfbuzz_text_width(title, bold_font, "Lato");
    const regular_width = harfbuzz_text_width(title, new FontConfiguration({ size: FONT_UNITS_SIZE }), "Lato");
    expect(Math.abs(measured_width - bold_width)).toBeLessThan(WIDTH_TOLERANCE);
    expect(bold_width - regular_width).toBeGreaterThan(100);

    // Only Chromium tells which font drew the title (through its DevTools protocol).
    if (browser_name === "chromium") {
        expect(await drawn_postscript_names(page, "#somegraphs-graph svg text.gtitle")).toEqual(["Lato-Bold"]);
    }
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});
