import "../test/plotly_globals.ts";

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Page } from "@playwright/test";

import { cdn_file } from "../../scripts/small_page.ts";
import type * as somegraphs_module from "../src/index.ts";
import type { DrawnGraph } from "../src/render/graphs.ts";
import { graph_to_html, type GraphToHtmlOptions, page_message } from "../src/render/pages.ts";
import { PointsGraph } from "../src/schema/types.ts";
import { read_fixture } from "../test/fixture_files.ts";
import { read_graph_placement } from "../test/parity_fixtures.ts";
import { read_puts_graph } from "../test/puts_and_copies_cases.ts";
import { LATO_FONTS, LATO_WOFF2_PATHS } from "../test/text_measurer.ts";
import {
    wrapper_shape_cases,
    WRAPPER_SHAPE_FIXTURE,
    type WrapperShapeExpected,
    type WrapperShapeInputs,
} from "../test/wrapper_shape_cases.ts";
import { expect, save_coverage, start_coverage, test } from "./coverage.ts";
import {
    choose_download_entry,
    downloaded_text,
    drawn_size,
    type ErrorBox,
    expect_drawn_in_lato,
    fixture_graph,
    font_faces,
    invalid_graph,
    invalid_graph_lines,
    lato_graph,
    recorded_alerts,
    ROOT,
    shown_error_box,
    window_size,
} from "./page_tools.ts";

// The template of the pages, as published.
const TEMPLATE = readFileSync(join(ROOT, "dist", "js", "somegraphs.small.html"), "utf8");

// The template of the standalone pages, as published.
const STANDALONE_TEMPLATE = readFileSync(join(ROOT, "dist", "js", "somegraphs.standalone.html"), "utf8");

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

// The PDF code and the subsetter code, beside the bundle, which only the downloads need. A page fetches them once it
// drew its graph.
const PDF_FILE = served_file(join(ROOT, "dist", "js"), "somegraphs.pdf.js", SCRIPT_TYPE);
const SUBSET_FILE = served_file(join(ROOT, "dist", "js"), "somegraphs.subset.js", SCRIPT_TYPE);
const LAZY_FILES = [PDF_FILE, SUBSET_FILE];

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

// The first 5 characters of the PDF which the bundle of a loaded page makes of an SVG without texts, or the message of
// the error if it makes none.
async function made_pdf_start(page: Page): Promise<string> {
    return page.evaluate(async () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="50" height="50"/></svg>';
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        try {
            return atob(await bundle.svg_to_pdf(svg, { width: 200, height: 100 }, [])).slice(0, 5);
        } catch (error) {
            return (error as Error).message;
        }
    });
}

// The tag and the inline style of each node of the error box which the bundle's `show_error` shows for an error without
// a path, in another page of the same browser context.
async function bundle_error_box_nodes(page: Page): Promise<ErrorBox["nodes"]> {
    const bundle_page = await page.context().newPage();
    await start_coverage(bundle_page);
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
    await save_coverage(bundle_page);
    await bundle_page.close();
    if (box === null) {
        throw new Error("show_error showed no error box");
    }
    return box.nodes;
}

// An SVG which Plotly exports, with the random id of its figure (in the ids of its `defs` and its clip paths) replaced,
// so 2 exports of one figure compare equal.
function without_figure_id(svg: string): string {
    const figure_id = /<defs id="defs-([0-9a-f]+)"/.exec(svg)?.[1];
    if (figure_id === undefined) {
        throw new Error(`an SVG without the id of its figure: ${svg.slice(0, 200)}`);
    }
    return svg.replaceAll(figure_id, "FIGURE_ID");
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
        const files = [...CDN_FILES.values(), ...LAZY_FILES];
        const opened = await open_page(page, url, files);
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        expect(await font_faces(page)).toEqual([]);

        await page.setViewportSize({ width: 900, height: 650 });
        await expect.poll(() => drawn_size(page)).toEqual([900, 650]);
        await expect.poll(() => [...opened.requests].sort()).toEqual(files.map((file) => file.url).sort());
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

test("a small page downloads itself as a small page and as a standalone page, fetching the scripts it loaded", async ({
    page,
}) => {
    const graph = fixture_graph("points");
    const options = { base_path: "figures/umap" };
    const url = await write_page("download_pages", graph, options);
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));

    expect(await downloaded_text(page, "HTML")).toEqual({
        name: "umap.html",
        text: readFileSync(join(pages_directory, "download_pages.html"), "utf8"),
    });
    const standalone_assets = {
        template: STANDALONE_TEMPLATE,
        plotly: cdn_named_file("plotly").body.toString("utf8"),
        somegraphs: cdn_named_file("somegraphs").body.toString("utf8"),
        pdf: PDF_FILE.body.toString("utf8"),
        subset: SUBSET_FILE.body.toString("utf8"),
    };
    expect(await downloaded_text(page, "Standalone HTML")).toEqual({
        name: "umap.standalone.html",
        text: await graph_to_html(graph, standalone_assets, options),
    });
    expect(new Set(opened.requests)).toEqual(
        new Set([...CDN_FILES.values(), PDF_FILE, SUBSET_FILE].map((file) => file.url)),
    );
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a graph's HTML render in a small page writes the pages which its downloads write", async ({ page }) => {
    const url = await write_page("render_pages", fixture_graph("points"));
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const rendered = await page.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        const graph = new bundle.PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        const small = await graph.render({ format: "HtmlFormat" });
        const standalone = await graph.render({ format: "StandaloneHtmlFormat" });
        return [
            [small.format, small.sizes, small.content],
            [standalone.format, standalone.sizes, standalone.content],
        ];
    });
    const graph = new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
    const standalone_assets = {
        template: STANDALONE_TEMPLATE,
        plotly: cdn_named_file("plotly").body.toString("utf8"),
        somegraphs: cdn_named_file("somegraphs").body.toString("utf8"),
        pdf: PDF_FILE.body.toString("utf8"),
        subset: SUBSET_FILE.body.toString("utf8"),
    };
    expect(rendered).toEqual([
        ["HtmlFormat", null, await graph_to_html(graph, { template: TEMPLATE }, { is_standalone: false })],
        ["StandaloneHtmlFormat", null, await graph_to_html(graph, standalone_assets)],
    ]);
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a graph's HTML render refuses a length, a figure's render refuses HTML, and a render needs plotly.js", async ({
    page,
}) => {
    const url = await write_page("render_refusals", fixture_graph("points"));
    await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const messages = await page.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        const graph = new bundle.PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        const figure = await graph.compile();
        const renders = [
            async () => await graph.render({ format: "HtmlFormat", size: { height: 300 } }),
            async () => await figure.render({ format: "StandaloneHtmlFormat" }),
            async () => {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's global.
                delete (window as { Plotly?: unknown }).Plotly;
                return await figure.render({ format: "SvgFormat" });
            },
        ];
        const failures: string[] = [];
        for (const render of renders) {
            try {
                await render();
                failures.push("rendered");
            } catch (error) {
                failures.push((error as Error).message);
            }
        }
        return failures;
    });
    expect(messages).toEqual([
        "can't specify the height of the size of an HTML render: 300\n" +
            "(the page lays out the graph at each size it is shown at)",
        "HTML renders only from a graph, not from a figure: StandaloneHtmlFormat",
        "can't render a graph without plotly.js: the page has no global Plotly",
    ]);
});

test("a graph's render in a small page gives the fields of each render case of the wrapper shape's fixture", async ({
    page,
}) => {
    const url = await write_page("render_cases", fixture_graph("points"));
    await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const render_cases = wrapper_shape_cases().filter((shape_case) => shape_case.inputs.function === "render");
    expect(render_cases.length).toBeGreaterThan(0);
    for (const shape_case of render_cases) {
        const file = read_fixture<WrapperShapeInputs, WrapperShapeExpected>(WRAPPER_SHAPE_FIXTURE, shape_case.name);
        const graph_message = page_message(read_puts_graph(file.inputs.graph).to_wire());
        const { format } = file.inputs;
        if (format === undefined) {
            throw new Error(`the render case ${shape_case.name} has no format`);
        }
        const fields = await page.evaluate(
            async ([message, format, size]) => {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
                const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
                const wire = bundle.page_message_wire(JSON.parse(message), { name: "graph" });
                const graph = bundle.from_wire("Graph", wire.json, wire.buffers, { name: "graph" });
                try {
                    const drawing = await graph.render(size === null ? { format } : { format, size });
                    return {
                        graph_kind: drawing.graph_kind,
                        figure_size:
                            drawing.sizes === null
                                ? null
                                : { width: drawing.sizes.figure.width, height: drawing.sizes.figure.height },
                        format: drawing.format,
                        content_type: typeof drawing.content === "string" ? "text" : "bytes",
                    };
                } catch (error) {
                    return { error: (error as Error).message };
                }
            },
            [graph_message, format, file.inputs.size ?? null] as const,
        );
        expect(fields, shape_case.name).toEqual("expected" in file ? file.expected : { error: shape_case.error });
    }
});

test("a graph's save in a small page downloads the file of each save case of the wrapper shape's fixture", async ({
    page,
}) => {
    const url = await write_page("save_cases", fixture_graph("points"));
    await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    const downloaded_names: string[] = [];
    page.on("download", (download) => {
        downloaded_names.push(download.suggestedFilename());
    });
    const save_cases = wrapper_shape_cases().filter((shape_case) => shape_case.inputs.function === "save");
    expect(save_cases.length).toBeGreaterThan(0);
    for (const shape_case of save_cases) {
        // Each case saves in a fresh page, since the cases save files of the same names.
        await page.reload();
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        downloaded_names.length = 0;
        const file = read_fixture<WrapperShapeInputs, WrapperShapeExpected>(WRAPPER_SHAPE_FIXTURE, shape_case.name);
        const { inputs } = file;
        const error = await page.evaluate(
            async ([message, format, size, base_path, default_format, is_saved_twice]) => {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
                const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
                const wire = bundle.page_message_wire(JSON.parse(message), { name: "graph" });
                const graph = bundle.from_wire("Graph", wire.json, wire.buffers, { name: "graph" });
                const options = {
                    ...(format === null ? {} : { format }),
                    ...(size === null ? {} : { size }),
                    ...(base_path === null ? {} : { base_path }),
                };
                try {
                    if (default_format !== null) {
                        bundle.set_figure_defaults({ format: default_format });
                    }
                    await graph.save(options);
                    if (is_saved_twice) {
                        await graph.save(options);
                    }
                    return null;
                } catch (error) {
                    return (error as Error).message;
                }
            },
            [
                page_message(read_puts_graph(inputs.graph).to_wire()),
                inputs.format ?? null,
                inputs.size ?? null,
                inputs.base_path ?? null,
                inputs.default_format ?? null,
                inputs.is_saved_twice ?? false,
            ] as const,
        );
        if ("expected" in file) {
            expect(error, shape_case.name).toBeNull();
            const file_name = "file_name" in file.expected ? file.expected.file_name : null;
            await expect.poll(() => [...downloaded_names], shape_case.name).toEqual([file_name]);
        } else {
            expect(error, shape_case.name).toEqual(shape_case.error);
        }
    }
});

test("a drawing's save in a small page downloads its content, and a save refuses a directory", async ({ page }) => {
    const url = await write_page("save_drawing", fixture_graph("points"));
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const download = page.waitForEvent("download");
    const saved = await page.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        const graph = new bundle.PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        const drawing = await graph.render({ format: "SvgFormat" });
        drawing.save({ base_path: "umap" });
        const saves: (() => unknown)[] = [
            async () => {
                await graph.save({ directory: "figures" });
            },
            () => {
                drawing.save({ base_path: "figures/umap" });
            },
            () => {
                drawing.save({ base_path: "umap" });
            },
        ];
        const failures: string[] = [];
        for (const save of saves) {
            failures.push(
                await Promise.resolve()
                    .then(save)
                    .then(
                        () => "saved",
                        (error: unknown) => (error as Error).message,
                    ),
            );
        }
        return { content: drawing.content as string, failures };
    });
    const downloaded = await download;
    expect({ name: downloaded.suggestedFilename(), text: readFileSync(await downloaded.path(), "utf8") }).toEqual({
        name: "umap.svg",
        text: saved.content,
    });
    expect(saved.failures).toEqual([
        "a page can't save into a directory: figures\n(the browser saves into its own download folder)",
        "a page can't save into a directory: the base path has a directory part: figures/umap\n" +
            "(the browser saves into its own download folder)",
        "the file was already saved by another call: umap.svg\n(pass another base_path to save another file)",
    ]);
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a graph's save of an HTML page gives the page its base path, and a render gives it none", async ({ page }) => {
    const url = await write_page("save_page_base_path", fixture_graph("points"));
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const download = page.waitForEvent("download");
    const rendered = await page.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        const graph = new bundle.PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        await graph.save({ format: "HtmlFormat", base_path: "umap" });
        return (await graph.render({ format: "HtmlFormat" })).content as string;
    });
    const downloaded = await download;
    expect(downloaded.suggestedFilename()).toBe("umap.html");
    // The JSON text of the page's base path element.
    const page_base_path = (html: string): string | undefined =>
        /<script type="application\/json" id="somegraphs-base-path">\s*(.*?)\s*<\/script>/su.exec(html)?.[1];
    expect({
        saved: page_base_path(readFileSync(await downloaded.path(), "utf8")),
        rendered: page_base_path(rendered),
    }).toEqual({ saved: '"umap"', rendered: "null" });
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a drawing's show in a small page shows it in an element, and closing it removes it and frees its URL", async ({
    page,
}) => {
    const url = await write_page("show_drawing", fixture_graph("points"));
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const shown = await page.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
        const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
        const graph = new bundle.PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        const element = document.createElement("div");
        element.style.width = "300px";
        element.style.height = "200px";
        element.textContent = "the element's text";
        document.body.append(element);
        // Whether a URL still serves its file.
        const is_served = (served_url: string | null): Promise<boolean | null> =>
            served_url === null
                ? Promise.resolve(null)
                : fetch(served_url).then(
                      (response) => response.ok,
                      () => false,
                  );
        const formats = ["PngFormat", "SvgFormat", "PdfFormat", "HtmlFormat"] as const;
        const shows = [];
        for (const format of formats) {
            const drawing = await graph.render({ format });
            const shown_drawing = drawing.show(element);
            const node = element.firstElementChild as HTMLElement;
            if (node instanceof HTMLImageElement) {
                await node.decode();
            }
            const node_url = node.getAttribute("src");
            const figure = drawing.sizes?.figure ?? null;
            shows.push({
                format,
                n_children: element.childNodes.length,
                tag: node.tagName,
                width: node.style.width,
                height: node.style.height,
                figure_size: figure === null ? null : [`${String(figure.width)}px`, `${String(figure.height)}px`],
                natural_size: node instanceof HTMLImageElement ? [node.naturalWidth, node.naturalHeight] : null,
                is_content_srcdoc: node instanceof HTMLIFrameElement && node.srcdoc === drawing.content,
                url_fragment: node_url === null ? null : node_url.replace(/^[^#]*/u, ""),
                is_url_served: await is_served(node_url),
            });
            shown_drawing.close();
            shown_drawing.close();
            shows.push({ format, n_children: element.childNodes.length, is_url_served: await is_served(node_url) });
        }
        const replaced = (await graph.render({ format: "SvgFormat" })).show(element);
        (await graph.render({ format: "PngFormat" })).show(element);
        const n_replacing_children = element.childNodes.length;
        replaced.close();
        const png_figure = (await graph.render({ format: "PngFormat" })).sizes?.figure;
        return {
            shows,
            n_replacing_children,
            n_after_closing_replaced: element.childNodes.length,
            figure_size: png_figure === undefined ? null : [png_figure.width, png_figure.height],
        };
    });
    const [width, height] = shown.figure_size ?? [0, 0];
    const pixels = [`${String(width)}px`, `${String(height)}px`];
    expect(shown.shows).toEqual([
        {
            format: "PngFormat",
            n_children: 1,
            tag: "IMG",
            width: pixels[0],
            height: pixels[1],
            figure_size: pixels,
            natural_size: [width, height],
            is_content_srcdoc: false,
            url_fragment: "",
            is_url_served: true,
        },
        { format: "PngFormat", n_children: 0, is_url_served: false },
        {
            format: "SvgFormat",
            n_children: 1,
            tag: "IMG",
            width: pixels[0],
            height: pixels[1],
            figure_size: pixels,
            natural_size: [width, height],
            is_content_srcdoc: false,
            url_fragment: "",
            is_url_served: true,
        },
        { format: "SvgFormat", n_children: 0, is_url_served: false },
        {
            format: "PdfFormat",
            n_children: 1,
            tag: "IFRAME",
            width: "100%",
            height: "100%",
            figure_size: pixels,
            natural_size: null,
            is_content_srcdoc: false,
            url_fragment: "#zoom=100",
            is_url_served: true,
        },
        { format: "PdfFormat", n_children: 0, is_url_served: false },
        {
            format: "HtmlFormat",
            n_children: 1,
            tag: "IFRAME",
            width: "100%",
            height: "100%",
            figure_size: null,
            natural_size: null,
            is_content_srcdoc: true,
            url_fragment: null,
            is_url_served: null,
        },
        { format: "HtmlFormat", n_children: 0, is_url_served: null },
    ]);
    expect(shown.n_replacing_children).toBe(1);
    expect(shown.n_after_closing_replaced).toBe(1);
    expect(opened.errors).toEqual([]);
    // Chromium logs each fetch of a freed URL: those of the closed PNG, SVG and PDF.
    expect(opened.logged_errors).toHaveLength(3);
    for (const logged_error of opened.logged_errors) {
        expect(logged_error).toMatch(/^Fetch API cannot load blob:.*\. URL scheme "blob" is not supported\.$/);
    }
});

test("a small page's download button gives the SVG which the graph's render gives at the shown size", async ({
    page,
}) => {
    const graph = fixture_graph("points");
    const url = await write_page("download_svg", graph);
    const opened = await open_page(page, url, [...CDN_FILES.values(), PDF_FILE, SUBSET_FILE]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    const [width, height] = await window_size(page);
    const downloaded = await downloaded_text(page, "SVG");
    const rendered = await page.evaluate(
        async ([message, size]) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
            const bundle = (window as unknown as { SomeGraphs: typeof somegraphs_module }).SomeGraphs;
            const wire = bundle.page_message_wire(JSON.parse(message), { name: "graph" });
            const rendered_graph = bundle.from_wire("Graph", wire.json, wire.buffers, { name: "graph" });
            return (await rendered_graph.render({ format: "SvgFormat", size })).content as string;
        },
        [page_message(graph.to_wire()), { width, height }] as const,
    );
    expect({ ...downloaded, text: without_figure_id(downloaded.text) }).toEqual({
        name: "points.svg",
        text: without_figure_id(rendered),
    });
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a small page whose bundle has no integrity shows an alert when it downloads a page", async ({ page }) => {
    const url = await write_page("no_integrity", fixture_graph("points"));
    const path = fileURLToPath(url);
    const bundle_integrity = cdn_file(join(ROOT, "dist", "js"), "somegraphs.iife.js").integrity;
    const html = readFileSync(path, "utf8");
    const page_without_integrity = html.replace(`integrity="${bundle_integrity}"`, "");
    expect(page_without_integrity).not.toEqual(html);
    writeFileSync(path, page_without_integrity);
    const opened = await open_page(page, url, [...CDN_FILES.values()]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));

    const alerts = recorded_alerts(page);
    for (const label of ["HTML", "Standalone HTML"]) {
        await choose_download_entry(page, label);
    }
    const message =
        "The graph can't be downloaded: the script element which loaded SomeGraphs has no integrity, so it can't " +
        "write a page";
    await expect
        .poll(() => alerts)
        .toEqual([
            ["alert", message],
            ["alert", message],
        ]);
    expect(opened.errors).toEqual([]);
});

test("a small page whose bundle can't be fetched again shows an alert when it downloads a standalone page", async ({
    page,
}) => {
    const opened = await open_page(page, await write_page("refetch", fixture_graph("points")), [...CDN_FILES.values()]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    // The latest route of a URL handles its requests. The body of the 404 isn't of the bundle's integrity.
    await page.route(cdn_named_file("somegraphs").url, (route) =>
        route.fulfill({ status: 404, body: "not found", headers: { "Access-Control-Allow-Origin": "*" } }),
    );
    const alerts = recorded_alerts(page);
    await choose_download_entry(page, "Standalone HTML");
    await expect.poll(() => alerts).toEqual([["alert", "The graph can't be downloaded: Failed to fetch"]]);
    expect(opened.errors).toEqual([]);
});

for (const [name, file] of [
    ["PDF code", PDF_FILE],
    ["subsetter code", SUBSET_FILE],
] as const) {
    // The files beside the bundle, with this one tampered with.
    const files = [
        ...CDN_FILES.values(),
        ...[PDF_FILE, SUBSET_FILE].map((served) => (served === file ? tampered_file(served) : served)),
    ];
    const page_name = name.replace(" ", "_").toLowerCase();

    test(`a small page whose ${name} is tampered with shows an alert when it downloads a standalone page`, async ({
        page,
    }) => {
        const opened = await open_page(page, await write_page(`tampered_${page_name}`, fixture_graph("points")), files);
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        const alerts = recorded_alerts(page);
        await choose_download_entry(page, "Standalone HTML");
        await expect.poll(() => alerts).toEqual([["alert", "The graph can't be downloaded: Failed to fetch"]]);
        expect(opened.requests).toContain(file.url);
        expect(opened.errors).toEqual([]);
    });

    test(`a small page whose ${name} is tampered with makes no PDF, and loads the code again for the next PDF`, async ({
        page,
    }) => {
        const url = await write_page(`tampered_pdf_${page_name}`, fixture_graph("points"));
        const opened = await open_page(page, url, files);
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
        expect(await made_pdf_start(page)).toBe(`can't load the ${name}: ${file.url}`);
        // The latest route of a URL handles its requests.
        await page.route(file.url, (route) =>
            route.fulfill({
                body: file.body,
                contentType: file.content_type,
                headers: { "Access-Control-Allow-Origin": "*" },
            }),
        );
        expect(await made_pdf_start(page)).toBe("%PDF-");
        expect(opened.errors).toEqual([]);
    });
}

test("a small page makes PDFs with the code beside its bundle, loaded once and checked by its integrity", async ({
    page,
}) => {
    const opened = await open_page(page, await write_page("pdf", fixture_graph("points")), [
        ...CDN_FILES.values(),
        PDF_FILE,
        SUBSET_FILE,
    ]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    expect(await made_pdf_start(page)).toBe("%PDF-");
    expect(await made_pdf_start(page)).toBe("%PDF-");
    for (const file of [PDF_FILE, SUBSET_FILE]) {
        expect(opened.requests.filter((request_url) => request_url === file.url)).toHaveLength(1);
    }
    expect(opened.errors).toEqual([]);
});

test("a small page fetches its bundled font, checking its integrity, and draws its texts in it", async ({
    page,
    browserName: browser_name,
}) => {
    const url = await write_page("bundled_font", lato_graph(LATO_FONTS.regular));
    const files = [...CDN_FILES.values(), LATO_FILE, ...LAZY_FILES];
    const opened = await open_page(page, url, files);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect_drawn_in_lato(page, browser_name);
    await expect.poll(() => [...opened.requests].sort()).toEqual(files.map((file) => file.url).sort());
    expect(opened.errors).toEqual([]);
    expect(opened.logged_errors).toEqual([]);
});

test("a small page fetches the code of its downloads after its fonts, the subsetter code at a high priority", async ({
    page,
}) => {
    const url = await write_page("lazy_code", lato_graph(LATO_FONTS.regular));
    const opened = await open_page(page, url, [...CDN_FILES.values(), LATO_FILE, ...LAZY_FILES]);
    await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));
    await expect
        .poll(() => page.evaluate(() => ["SomeGraphsPdf", "SomeGraphsSubset"].map((name) => name in window)))
        .toEqual([true, true]);
    const font_index = opened.requests.indexOf(LATO_FILE.url);
    expect(font_index).toBeGreaterThanOrEqual(0);
    for (const file of LAZY_FILES) {
        expect(opened.requests.indexOf(file.url)).toBeGreaterThan(font_index);
    }
    const priorities = await page.evaluate(
        (urls) => urls.map((src) => document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)?.fetchPriority),
        LAZY_FILES.map((file) => file.url),
    );
    expect(priorities).toEqual(["auto", "high"]);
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
    const font = LATO_FONTS.regular;
    const message = `can't fetch the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`;
    expect((await shown_error_box(page))?.lines[2]).toBe(message);
    // The page throws the error it shows. WebKit prefixes the message of the thrown error with its name.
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
