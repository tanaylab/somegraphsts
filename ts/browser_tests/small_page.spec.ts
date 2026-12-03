import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import { cdn_file } from "../../scripts/small_page.ts";
import type { DrawnGraph } from "../src/render/graphs.ts";
import { graph_to_html, type GraphToHtmlOptions } from "../src/render/pages.ts";
import { read_graph_placement } from "../test/parity_fixtures.ts";
import { drawn_size, fixture_graph, font_faces, graph_element_text, ROOT, window_size } from "./page_tools.ts";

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
function write_page(name: string, graph: DrawnGraph, options: GraphToHtmlOptions = {}): string {
    const path = join(pages_directory, `${name}.html`);
    writeFileSync(path, graph_to_html(graph, { template: TEMPLATE }, { ...options, is_standalone: false }));
    return pathToFileURL(path).href;
}

// Open a page from its URL. Serve the files of the CDN which are given, with the CORS header of jsDelivr, which makes
// the browser check their integrity. Abort any other request.
async function open_page(page: Page, url: string, files: readonly ServedFile[]): Promise<OpenedPage> {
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
        if (request_url === url) {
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

// Expect the loaded page to show the offline message, and to draw nothing.
async function expect_offline(page: Page, opened: OpenedPage, logged: string): Promise<void> {
    expect(await graph_element_text(page)).toBe(OFFLINE_MESSAGE);
    expect(await drawn_size(page)).toBeNull();
    expect(opened.logged_errors.join("\n")).toContain(logged);
    expect(opened.errors).toEqual([]);
}

for (const [kind, name] of KIND_FIXTURES) {
    test(`a small page of ${kind} draws with the CDN's files at the window's size, and again when resized`, async ({
        page,
    }) => {
        const options = name.startsWith("heatmap") ? { placement: read_graph_placement(name) } : {};
        const opened = await open_page(page, write_page(name, fixture_graph(name), options), [...CDN_FILES.values()]);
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

    test(`a small page whose ${name} file is tampered with shows the offline message, and draws nothing`, async ({
        page,
    }) => {
        const files = [...CDN_FILES].map(([file_name, file]) => (file_name === name ? tampered_file(file) : file));
        const opened = await open_page(page, write_page(`tampered_${name}`, fixture_graph("points")), files);
        await expect_offline(page, opened, logged);
    });

    test(`a small page whose ${name} request is aborted shows the offline message, and draws nothing`, async ({
        page,
    }) => {
        const files = [...CDN_FILES].filter(([file_name]) => file_name !== name).map(([, file]) => file);
        const opened = await open_page(page, write_page(`aborted_${name}`, fixture_graph("points")), files);
        await expect_offline(page, opened, logged);
    });
}
