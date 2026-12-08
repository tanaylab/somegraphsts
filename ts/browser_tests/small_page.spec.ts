import "../test/plotly_globals.ts";

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import { cdn_file } from "../../scripts/small_page.ts";
import type * as somegraphs_module from "../src/index.ts";
import type { DrawnGraph } from "../src/render/graphs.ts";
import { graph_to_html, type GraphToHtmlOptions } from "../src/render/pages.ts";
import { BundledFont } from "../src/schema/types.ts";
import { read_graph_placement } from "../test/parity_fixtures.ts";
import { LATO_FONTS, LATO_WOFF2_PATHS } from "../test/text_measurer.ts";
import {
    drawn_size,
    type ErrorBox,
    expect_drawn_in_lato,
    fixture_graph,
    font_faces,
    invalid_graph,
    invalid_graph_lines,
    lato_graph,
    ROOT,
    shown_error_box,
    window_size,
} from "./page_tools.ts";

// The template of the pages, as published.
const TEMPLATE = readFileSync(join(ROOT, "dist", "js", "somegraphs.small.html"), "utf8");

// The message which a page shows without a file of the CDN.
const OFFLINE_MESSAGE = "This graph needs an internet connection; use the standalone HTML export instead.";

// The content type of a script, as jsDelivr serves it.
const SCRIPT_TYPE = "application/javascript; charset=utf-8";

// A fixture of a few kinds of graph, by their kinds.
const KIND_FIXTURES: readonly (readonly [string, string])[] = [
    ["points", "points"],
    ["bars", "bars.vertical"],
    ["heatmap", "heatmap.names"],
];

/** A file which a page loads from jsDelivr, which the tests serve from its local copy. */
interface ServedFile {
    /** The file's URL on jsDelivr. */
    readonly url: string;
    /** The bytes of the file. */
    readonly body: Buffer;
    /** The file's content type, as jsDelivr serves it. */
    readonly content_type: string;
}

// The local copy of a file of an npm package, served at its jsDelivr URL.
function served_file(package_directory: string, path: string, content_type: string): ServedFile {
    const url = cdn_file(package_directory, path).url;
    return { url, body: readFileSync(join(package_directory, path)), content_type };
}

// The files which a page loads, by their names.
const CDN_FILES: ReadonlyMap<string, ServedFile> = new Map([
    ["plotly", served_file(join(ROOT, "ts", "node_modules", "plotly.js-dist-min"), "plotly.min.js", SCRIPT_TYPE)],
    ["somegraphs", served_file(join(ROOT, "dist", "js"), "somegraphs.iife.js", SCRIPT_TYPE)],
]);

// The WOFF2 of the regular face of Lato 2.015, served at its jsDelivr URL.
const LATO_FILE: ServedFile = {
    url: LATO_FONTS.regular.url,
    body: readFileSync(LATO_WOFF2_PATHS.regular),
    content_type: "font/woff2",
};

/** What a page did after it was opened, as it does it. */
interface OpenedPage {
    /** The URLs which the page requested, but its own. */
    readonly requests: string[];
    /** The errors which the page threw. */
    readonly errors: Error[];
    /** The texts of the errors which the page logged. */
    readonly logged_errors: string[];
}

// The directory of the pages which the tests write.
let pages_directory = "";

test.beforeAll(() => {
    pages_directory = mkdtempSync(join(tmpdir(), "somegraphs-small-pages-"));
});

test.afterAll(() => {
    rmSync(pages_directory, { recursive: true });
});

// Write the small page of a graph. Return its URL.
async function write_page(name: string, graph: DrawnGraph, options: GraphToHtmlOptions = {}): Promise<string> {
    const path = join(pages_directory, `${name}.html`);
    writeFileSync(path, await graph_to_html(graph, { template: TEMPLATE }, { ...options, is_standalone: false }));
    return pathToFileURL(path).href;
}

// Open a page from its URL. Serve the files of the CDN which are given, with the CORS header of jsDelivr, which makes
// the browser check their integrity. Let the requests of the given local URLs through. Abort any other request.
async function open_page(
    page: Page,
    url: string,
    files: readonly ServedFile[],
    local_urls: readonly string[] = [],
): Promise<OpenedPage> {
    const opened: OpenedPage = { requests: [], errors: [], logged_errors: [] };
    page.on("request", (request) => {
        if (request.url() !== url) {
            opened.requests.push(request.url());
        }
    });
    page.on("pageerror", (error) => {
        opened.errors.push(error);
    });
    page.on("console", (message) => {
        if (message.type() === "error") {
            opened.logged_errors.push(message.text());
        }
    });
    await page.route("**/*", (route) => {
        const request_url = route.request().url();
        if (request_url === url || local_urls.includes(request_url)) {
            return route.continue();
        }
        const file = files.find((served) => served.url === request_url);
        return file === undefined
            ? route.abort()
            : route.fulfill({
                  body: file.body,
                  contentType: file.content_type,
                  headers: { "Access-Control-Allow-Origin": "*" },
              });
    });
    await page.goto(url);
    return opened;
}

// The file of the CDN of a name.
function cdn_named_file(name: string): ServedFile {
    const file = CDN_FILES.get(name);
    if (file === undefined) {
        throw new Error(`no file ${name} of the CDN`);
    }
    return file;
}

// A file with one byte changed.
function tampered_file(file: ServedFile): ServedFile {
    const body = Buffer.from(file.body);
    const index = Math.floor(body.length / 2);
    body[index] = (body[index] as number) ^ 1;
    return { ...file, body };
}

// The tag and the inline style of each node of the error box which the bundle's `show_error` shows for an error without
// a path, in another page of the same browser context.
async function bundle_error_box_nodes(page: Page): Promise<ErrorBox["nodes"]> {
    const bundle_page = await page.context().newPage();
    await bundle_page.goto("/ts/browser_tests/page.html");
    await bundle_page.waitForFunction(() => "somegraphs" in window);
    await bundle_page.evaluate(() => {
        const element = document.createElement("div");
        element.id = "error-element";
        document.body.append(element);
        const somegraphs = (window as unknown as { somegraphs: typeof somegraphs_module }).somegraphs;
        somegraphs.show_error(element, new Error("an error"));
    });
    const box = await shown_error_box(bundle_page, "#error-element");
    await bundle_page.close();
    if (box === null) {
        throw new Error("show_error showed no error box");
    }
    return box.nodes;
}

// Expect the loaded page to show the offline message in an error box, which looks as the box of the bundle's
// `show_error`, and to draw nothing.
async function expect_offline(page: Page, opened: OpenedPage, logged: string): Promise<void> {
    const box = await shown_error_box(page);
    expect(box?.lines).toEqual([
        "This graph can't be drawn",
        "A script of the page can't be loaded.",
        `${OFFLINE_MESSAGE}\n${logged}`,
    ]);
    expect(box?.nodes).toEqual(await bundle_error_box_nodes(page));
    expect(box?.message_white_space).toBe("pre");
    expect(await drawn_size(page)).toBeNull();
    expect(opened.logged_errors.join("\n")).toContain(logged);
    expect(opened.errors).toEqual([]);
}

for (const [kind, name] of KIND_FIXTURES) {
    test(`a small page of ${kind} draws with the CDN's files at the window's size, and again when resized`, async ({
        page,
    }) => {
        const options = name.startsWith("heatmap") ? { placement: read_graph_placement(name) } : {};
        const url = await write_page(name, fixture_graph(name), options);
        const opened = await open_page(page, url, [...CDN_FILES.values()]);
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        expect(await font_faces(page)).toEqual([]);

        await page.setViewportSize({ width: 900, height: 650 });
        await expect.poll(() => drawn_size(page)).toEqual([900, 650]);
        expect([...opened.requests].sort()).toEqual([...CDN_FILES.values()].map((file) => file.url).sort());
        expect(opened.errors).toEqual([]);
        expect(opened.logged_errors).toEqual([]);
    });
}

for (const name of CDN_FILES.keys()) {
    // The error which the page logs without the file.
    const logged = `failed to load ${cdn_named_file(name).url}`;

    test(`a small page whose ${name} file is tampered with shows the offline error box, and draws nothing`, async ({
        page,
    }) => {
        const files = [...CDN_FILES].map(([file_name, file]) => (file_name === name ? tampered_file(file) : file));
        const opened = await open_page(page, await write_page(`tampered_${name}`, fixture_graph("points")), files);
        await expect_offline(page, opened, logged);
    });

    test(`a small page whose ${name} request is aborted shows the offline error box, and draws nothing`, async ({
        page,
    }) => {
        const files = [...CDN_FILES].filter(([file_name]) => file_name !== name).map(([, file]) => file);
        const opened = await open_page(page, await write_page(`aborted_${name}`, fixture_graph("points")), files);
        await expect_offline(page, opened, logged);
    });
}

test("a small page fetches its bundled font, checking its integrity, and draws its texts in it", async ({
    page,
    browserName: browser_name,
}) => {
    const url = await write_page("bundled_font", lato_graph(LATO_FONTS.regular));
    const opened = await open_page(page, url, [...CDN_FILES.values(), LATO_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect_drawn_in_lato(page, browser_name);
    expect([...opened.requests].sort()).toEqual([...CDN_FILES.values(), LATO_FILE].map((file) => file.url).sort());
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a small page whose bundled font is tampered with shows the error in an error box, and draws nothing", async ({
    page,
}) => {
    const url = await write_page("tampered_font", lato_graph(LATO_FONTS.regular));
    const opened = await open_page(page, url, [...CDN_FILES.values(), tampered_file(LATO_FILE)]);
    await expect
        .poll(async () => (await shown_error_box(page))?.lines.slice(0, 2))
        .toEqual(["This graph can't be drawn", "A font of the graph can't be loaded."]);
    const message = (await shown_error_box(page))?.lines[2] ?? "";
    expect(message.startsWith(`can't fetch the font: ${LATO_FONTS.regular.url}\n`)).toBe(true);
    // The page throws the error it shows. WebKit also reports the failed fetch as an error of the page, and it
    // prefixes the message of the thrown error with its name.
    await expect.poll(() => opened.errors.some((error) => error.message.endsWith(message))).toBe(true);
    expect(await drawn_size(page)).toBeNull();
    expect(await font_faces(page)).toEqual([]);
});

test("a small page shows the error of an invalid graph in an error box, and throws it", async ({ page }) => {
    const graph = invalid_graph();
    const opened = await open_page(page, await write_page("invalid", graph), [...CDN_FILES.values()]);
    const lines = invalid_graph_lines(graph);
    await expect.poll(async () => (await shown_error_box(page))?.lines).toEqual(lines);
    await expect.poll(() => opened.errors.map((error) => error.message)).toEqual([lines.at(-1)]);
    expect(await drawn_size(page)).toBeNull();
});

test("the published template is the one the build writes from the sources, with the code of the error box", () => {
    const output_path = join(pages_directory, "template.html");
    const result = spawnSync(
        process.execPath,
        [
            join(ROOT, "scripts", "small_page.ts"),
            join(ROOT, "ts", "src", "render", "small_page.html"),
            join(ROOT, "ts", "node_modules", "plotly.js-dist-min"),
            join(ROOT, "dist", "js"),
            output_path,
        ],
        { encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(output_path, "utf8")).toBe(TEMPLATE);
    expect(TEMPLATE).toContain("function error_box(kind, path, message) {");
});

test("a small page loads its bundled font of a file: URL from the file, and draws its texts in it", async ({
    page,
    browserName: browser_name,
}) => {
    // WebKit refuses to load the font from where the package installed it, but not from beside the page.
    const font_path = join(pages_directory, "Lato-Regular.woff2");
    copyFileSync(LATO_WOFF2_PATHS.regular, font_path);
    const font_url = pathToFileURL(font_path).href;
    const url = await write_page("file_font", lato_graph(new BundledFont({ family: "Lato", url: font_url })));
    const opened = await open_page(page, url, [...CDN_FILES.values()], [font_url]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect_drawn_in_lato(page, browser_name);
    expect(opened.errors).toEqual([]);
});
