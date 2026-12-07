import "../test/plotly_globals.ts";

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import {
    graph_to_html,
    type GraphToHtmlOptions,
    type PageAssets,
    placeholder,
    PLACEHOLDER_NAMES,
} from "../src/render/pages.ts";
import { PointsGraph } from "../src/schema/types.ts";
import { read_graph_placement } from "../test/parity_fixtures.ts";
import { LATO_FONT, LATO_WOFF2_PATH } from "../test/text_measurer.ts";
import {
    drawn_size,
    expect_drawn_in_lato,
    fixture_graph,
    font_faces,
    invalid_graph,
    invalid_graph_lines,
    KIND_FIXTURES,
    lato_graph,
    ROOT,
    shown_error_box,
    window_size,
} from "./page_tools.ts";

// The assets of the pages: the published template and classic-script bundle, and the pinned plotly.js.
const ASSETS = {
    template: readFileSync(join(ROOT, "dist", "js", "somegraphs.standalone.html"), "utf8"),
    plotly: readFileSync(join(ROOT, "ts", "node_modules", "plotly.js-dist-min", "plotly.min.js"), "utf8"),
    somegraphs: readFileSync(join(ROOT, "dist", "js", "somegraphs.iife.js"), "utf8"),
} satisfies PageAssets;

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

test("the published bundle holds no placeholder of the page template, and no code of the tests' measurer", () => {
    for (const name of PLACEHOLDER_NAMES) {
        expect(ASSETS.somegraphs.includes(placeholder(name))).toBe(false);
    }
    expect(ASSETS.somegraphs).not.toContain("harfbuzz");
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
    const fonts = new Map([[LATO_FONT.url, new Uint8Array(readFileSync(LATO_WOFF2_PATH))]]);
    const url = await write_page("bundled_font", lato_graph(LATO_FONT), {}, { ...ASSETS, fonts });
    const { requests, errors } = await open_offline(page, url);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect_drawn_in_lato(page, browser_name);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
});
