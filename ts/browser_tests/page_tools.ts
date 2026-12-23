// The code which the browser tests share. The tests of the standalone and the small pages share their fixtures, what a
// page drew, and the error box it shows (which the tests of a graph's `show` also read). The tests of the small pages
// and of the notebook outputs share how a test serves the files of the CDN. The tests of `show` share
// how a test page shows a graph, and how the mouse acts on the figure, as the user does. The tests of the export page
// share the local server of their fonts.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

import { cdn_file } from "../../scripts/small_page.ts";
import type * as somegraphs_module from "../src/index.ts";
import type { PlotlyObject, Range, Size } from "../src/render/common.ts";
import { type DrawnGraph, point_labels_annotations, validate_graph } from "../src/render/graphs.ts";
import { set_text_measurer } from "../src/render/text_widths.ts";
import { BundledFont, type FontConfiguration, PixelSize, type PointsGraph } from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import {
    read_graph_input,
    read_invalid_fixture,
    read_placement_input,
    wire_case_message,
    wire_case_value,
    type WireMessage,
} from "../test/parity_fixtures.ts";

/** The root of the repository. */
export const ROOT = join(import.meta.dirname, "..", "..");

/** The content type of a script, as jsDelivr serves it. */
export const SCRIPT_TYPE = "application/javascript; charset=utf-8";

/** A file which a page loads from jsDelivr, which the tests serve from its local copy. */
export interface ServedFile {
    /** The file's URL on jsDelivr. */
    readonly url: string;
    /** The bytes of the file. */
    readonly body: Buffer;
    /** The file's content type, as jsDelivr serves it. */
    readonly content_type: string;
}

/**
 * The local copy of a file of an npm package, served at its jsDelivr URL.
 *
 * @param package_directory The directory of the package, with its package.json.
 * @param path The path of the file in the package.
 * @param content_type The file's content type.
 * @returns The served file.
 */
export function served_file(package_directory: string, path: string, content_type: string): ServedFile {
    const url = cdn_file(package_directory, path).url;
    return { url, body: readFileSync(join(package_directory, path)), content_type };
}

/** The files which a small page loads, by their names. */
export const CDN_FILES: ReadonlyMap<string, ServedFile> = new Map([
    ["plotly", served_file(join(ROOT, "ts", "node_modules", "plotly.js-dist-min"), "plotly.min.js", SCRIPT_TYPE)],
    ["somegraphs", served_file(join(ROOT, "dist", "js"), "somegraphs.iife.js", SCRIPT_TYPE)],
]);

/** What a page did after it was opened, as it does it. */
export interface OpenedPage {
    /** The URLs which the page requested, but its own. */
    readonly requests: string[];
    /** The errors which the page threw. */
    readonly errors: Error[];
    /** The texts of the errors which the page logged. */
    readonly logged_errors: string[];
}

/**
 * Open a page from its URL. Serve the files of the CDN which are given, with the CORS header of jsDelivr, which makes
 * the browser check their integrity. Abort any other request.
 *
 * @param page The page.
 * @param url The URL of the page.
 * @param files The files of the CDN to serve.
 * @returns What the page does, as it does it.
 */
export async function open_page(page: Page, url: string, files: readonly ServedFile[]): Promise<OpenedPage> {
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

/** A fixture of each kind of graph, by its kind. */
export const KIND_FIXTURES: readonly (readonly [string, string])[] = [
    ["points", "points"],
    ["points with labels", "points.labels"],
    ["line", "line"],
    ["lines", "lines"],
    ["bars", "bars.vertical"],
    ["series bars", "series_bars.vertical"],
    ["distribution", "distribution.name"],
    ["distributions", "distributions.hovers"],
    ["heatmap", "heatmap.names"],
];

/**
 * The graph of a fixture.
 *
 * @param name The fixture's name.
 * @returns The graph.
 */
export function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

/**
 * A points graph which bundles a font of Lato, and draws all its texts in it.
 *
 * @param font The font.
 * @returns The graph.
 */
export function lato_graph(font: BundledFont): DrawnGraph {
    const graph = fixture_graph("points");
    graph.configuration.figure.font_family = "Lato, sans-serif";
    graph.configuration.figure.fonts = [font];
    return graph;
}

/**
 * A local HTTP server of font files, as a test of an export driver serves them. Its replies allow any origin, so a page
 * loaded over `file://` can read them. A file which it doesn't serve is missing.
 */
export interface FontServer {
    /**
     * The URL of a file on the server.
     *
     * @param name The file's name.
     * @returns The URL.
     */
    url(name: string): string;
    /**
     * The bundled font of a served file, with the integrity of its bytes.
     *
     * @param name The file's name.
     * @param family The font's family.
     * @returns The font.
     */
    font(name: string, family: string): BundledFont;
    /** Stop the server. */
    close(): Promise<void>;
}

/**
 * Start a local server of font files.
 *
 * @param paths The paths of the files to serve, by their names.
 * @returns The server.
 */
export async function started_font_server(paths: Readonly<Record<string, string>>): Promise<FontServer> {
    const bodies = new Map(Object.entries(paths).map(([name, path]) => [name, readFileSync(path)]));
    const server = createServer((request, response) => {
        const body = bodies.get((request.url ?? "").slice(1));
        response.writeHead(body === undefined ? 404 : 200, { "Access-Control-Allow-Origin": "*" });
        response.end(body);
    });
    await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = server.address() as AddressInfo;
    const url = (name: string): string => `http://127.0.0.1:${String(port)}/${name}`;
    return {
        url,
        font: (name, family) => {
            const body = bodies.get(name);
            if (body === undefined) {
                throw new Error(`the font server doesn't serve: ${name}`);
            }
            const integrity = `sha384-${createHash("sha384").update(body).digest("base64")}`;
            return new BundledFont({ family, url: url(name), integrity });
        },
        close: () =>
            new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error === undefined) {
                        resolve();
                    } else {
                        reject(error);
                    }
                });
            }),
    };
}

/**
 * The size of the figure which Plotly drew in the page, from its SVG.
 *
 * @param page The page.
 * @returns The width and the height, or null before the figure is drawn.
 */
export async function drawn_size(page: Page): Promise<readonly [number, number] | null> {
    return page.evaluate(() => {
        const svg = document.querySelector("#somegraphs-graph svg.main-svg");
        return svg === null ? null : ([Number(svg.getAttribute("width")), Number(svg.getAttribute("height"))] as const);
    });
}

/**
 * Where the page's `<body>` says the data of its graph is drawn: its `data-left`, `data-top`, `data-width` and
 * `data-height`.
 *
 * @param page The page.
 * @returns The attributes, or null for each which the body doesn't have.
 */
export async function body_data_area(page: Page): Promise<readonly (string | null)[]> {
    return page.evaluate(() =>
        ["data-left", "data-top", "data-width", "data-height"].map((name) => document.body.getAttribute(name)),
    );
}

/**
 * The area which Plotly drew the plot of the main subplot of the figure in (the `xy` subplot's area of drags), from the
 * figure's top-left corner, as texts of numbers.
 *
 * @param page The page.
 * @returns The left, the top, the width and the height.
 */
export async function drawn_plot_area(page: Page): Promise<readonly (string | null)[]> {
    return page.evaluate(() => {
        const area = document.querySelector("#somegraphs-graph .draglayer .xy .nsewdrag");
        return ["x", "y", "width", "height"].map((name) => area?.getAttribute(name) ?? null);
    });
}

/**
 * The size of the page's window.
 *
 * @param page The page.
 * @returns The width and the height.
 */
export async function window_size(page: Page): Promise<readonly [number, number]> {
    return page.evaluate(() => [window.innerWidth, window.innerHeight] as const);
}

/**
 * Record the sources which the page gives its images, as its window's `image_sources`. Call it before the page loads.
 *
 * @param page The page.
 */
export async function record_image_sources(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const sources: string[] = [];
        (window as unknown as { image_sources: string[] }).image_sources = sources;
        const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
        Object.defineProperty(HTMLImageElement.prototype, "src", {
            get(this: HTMLImageElement): unknown {
                return descriptor?.get?.call(this);
            },
            set(this: HTMLImageElement, source: string) {
                sources.push(source);
                descriptor?.set?.call(this, source);
            },
        });
    });
}

/**
 * The fonts which the SVGs of the page's images hold (see {@link record_image_sources}).
 *
 * @param page The page.
 * @returns The MIME type and the bytes in base64 of each font, in the order of the images.
 */
export async function image_svg_fonts(page: Page): Promise<string[][]> {
    const sources = await page.evaluate(() => (window as unknown as { image_sources: string[] }).image_sources);
    const svg_prefix = "data:image/svg+xml;charset=utf-8,";
    return sources
        .filter((source) => source.startsWith(svg_prefix))
        .flatMap((source) =>
            [
                ...decodeURIComponent(source.slice(svg_prefix.length)).matchAll(
                    /src: url\(data:([^;]+);base64,([^)]*)\)/g,
                ),
            ].map(([, type, bytes]) => [type ?? "", bytes ?? ""]),
        );
}

/**
 * Choose an entry of the download menu of the graph of a standalone or a small page.
 *
 * @param page The page.
 * @param label The entry's label.
 */
export async function choose_download_entry(page: Page, label: string): Promise<void> {
    await page.locator("#somegraphs-graph").hover();
    await page.locator('#somegraphs-graph .modebar-btn[data-title="Download plot"]').click();
    await page.getByRole("menuitem", { name: label, exact: true }).click();
}

/**
 * Download a file by an entry of the download menu of the graph of a standalone or a small page.
 *
 * @param page The page.
 * @param label The entry's label.
 * @returns The file's name and its text.
 */
export async function downloaded_text(page: Page, label: string): Promise<{ name: string; text: string }> {
    const download = page.waitForEvent("download");
    await choose_download_entry(page, label);
    const downloaded = await download;
    return { name: downloaded.suggestedFilename(), text: readFileSync(await downloaded.path(), "utf8") };
}

/**
 * The alerts which the page shows from now on, as it shows them. Each is accepted as it opens, since it blocks the page
 * until then.
 *
 * @param page The page.
 * @returns The type and the message of each alert.
 */
export function recorded_alerts(page: Page): (readonly [string, string])[] {
    const alerts: (readonly [string, string])[] = [];
    page.on("dialog", (dialog) => {
        alerts.push([dialog.type(), dialog.message()]);
        void dialog.accept();
    });
    return alerts;
}

/**
 * Normalize the newlines of a script's text as the HTML parser does: each CR LF and each other CR becomes an LF.
 *
 * @param text The text.
 * @returns The text as an inline script element holds it.
 */
export function parsed_script_text(text: string): string {
    return text.replaceAll(/\r\n?/g, "\n");
}

/**
 * The font faces of the page.
 *
 * @param page The page.
 * @returns The family and the status of each face.
 */
export async function font_faces(page: Page): Promise<string[][]> {
    return page.evaluate(() => {
        const faces: string[][] = [];
        document.fonts.forEach((face) => faces.push([face.family, face.status]));
        return faces;
    });
}

// A font which Chromium drew a text with: its family, its PostScript name, and whether it is a web font.
interface DrawnFont {
    readonly family: string;
    readonly postscript_name: string;
    readonly is_web_font: boolean;
}

// The fonts which Chromium drew the texts which a CSS selector picks with. This uses Chromium's DevTools protocol.
async function drawn_fonts(page: Page, selector: string): Promise<DrawnFont[]> {
    const session = await page.context().newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const document_node = await session.send("DOM.getDocument", { depth: -1 });
    const texts = await session.send("DOM.querySelectorAll", { nodeId: document_node.root.nodeId, selector });
    const fonts: DrawnFont[] = [];
    for (const node_id of texts.nodeIds) {
        for (const font of (await session.send("CSS.getPlatformFontsForNode", { nodeId: node_id })).fonts) {
            fonts.push({
                family: font.familyName,
                postscript_name: font.postScriptName,
                is_web_font: font.isCustomFont,
            });
        }
    }
    await session.detach();
    return fonts;
}

/**
 * The PostScript names of the fonts (e.g. `Lato-Bold`) which Chromium drew the texts which a CSS selector picks with,
 * each once. This uses Chromium's DevTools protocol.
 *
 * @param page The page.
 * @param selector The CSS selector of the texts.
 * @returns The names.
 */
export async function drawn_postscript_names(page: Page, selector: string): Promise<string[]> {
    return [...new Set((await drawn_fonts(page, selector)).map((font) => font.postscript_name))];
}

/**
 * Expect the page to have loaded Lato as its only font face, and to draw the figure's texts in it. Only Chromium tells
 * which fonts drew the texts (through its DevTools protocol). In another engine, the page must have the font of
 * "12px Lato" without loading anything.
 *
 * @param page The page.
 * @param browser_name The name of the page's browser engine.
 */
export async function expect_drawn_in_lato(page: Page, browser_name: string): Promise<void> {
    expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
    if (browser_name === "chromium") {
        const fonts = await drawn_fonts(page, "#somegraphs-graph svg text");
        expect([...new Set(fonts.map((font) => `${font.family}${font.is_web_font ? " (web font)" : ""}`))]).toEqual([
            "Lato (web font)",
        ]);
    } else {
        expect(await page.evaluate(() => document.fonts.check("12px Lato"))).toBe(true);
    }
}

/** The name of the fixture of a graph which can't be drawn. */
export const INVALID_FIXTURE = "points.invalid.continuous.explicit";

/**
 * The graph which can't be drawn, of {@link INVALID_FIXTURE}.
 *
 * @returns The graph.
 */
export function invalid_graph(): DrawnGraph {
    return wire_case_value(read_invalid_fixture(INVALID_FIXTURE)) as DrawnGraph;
}

/**
 * The lines of the error box which shows the error of a graph which can't be drawn: the title, the kind, the path (if
 * any) and the message.
 *
 * @param graph The graph.
 * @returns The lines.
 */
export function invalid_graph_lines(graph: DrawnGraph): string[] {
    try {
        validate_graph(graph);
    } catch (error) {
        if (error instanceof InvalidGraphError) {
            const path_lines = error.path === null ? [] : [`Field: ${error.path}`];
            return ["This graph can't be drawn", "The graph is invalid.", ...path_lines, error.message];
        }
        throw error;
    }
    throw new Error("the graph can be drawn");
}

/** An error box which a page shows (see `show_error`). */
export interface ErrorBox {
    /** The text of each line of the box: its title, the kind of the error, the path (if any), and the message. */
    readonly lines: readonly string[];
    /** The tag and the inline style of the box, and of each element in it, in order. */
    readonly nodes: readonly (readonly [string, string | null])[];
    /** The computed colors of the box: of its background, and of its text. */
    readonly colors: readonly [string, string];
    /** The computed `white-space` of the message. */
    readonly message_white_space: string;
}

/**
 * The error box which an element of the page shows: the box itself, or the box which a layer over a figure holds.
 *
 * @param page The page.
 * @param selector The CSS selector of the element. By default, the graph element of a page which `graph_to_html` wrote.
 * @returns The box, or null if the element shows none.
 */
export async function shown_error_box(page: Page, selector = "#somegraphs-graph"): Promise<ErrorBox | null> {
    return page.evaluate((element_selector) => {
        const element = document.querySelector(element_selector);
        const box = [...(element?.querySelectorAll("div") ?? [])].find(
            (node) => node.firstElementChild?.textContent === "This graph can't be drawn",
        );
        if (box === undefined) {
            return null;
        }
        const box_style = getComputedStyle(box);
        const message = box.lastElementChild;
        return {
            lines: [...box.children].map((line) => line.textContent),
            nodes: [box, ...box.querySelectorAll("*")].map(
                (node) => [node.tagName, node.getAttribute("style")] as const,
            ),
            colors: [box_style.backgroundColor, box_style.color] as const,
            message_white_space: message === null ? "" : getComputedStyle(message).whiteSpace,
        };
    }, selector);
}

/**
 * A message of a value which the page reads with `from_wire`: the name of its type, its JSON text, and the bytes of
 * its buffers.
 */
export interface PageMessage {
    /** The name of the value's type. */
    readonly type: keyof somegraphs_module.SchemaTypes;
    /** The JSON text of the value. */
    readonly json: string;
    /** The bytes of each of its buffers. */
    readonly buffers: readonly (readonly number[])[];
}

/** A call of the plotly.js which the page gives a graph's `show`: its name, and the JSON of its figure (if any). */
export type PlotlyCall = readonly [string, string];

/**
 * What a test keeps in the page: the element which shows the graph, the graph and its placement, the calls of
 * plotly.js, the plotly.js which records them, and the shown graph.
 */
export interface TestState {
    /** The element which shows the graph. */
    readonly element: HTMLElement;
    /** The shown graph. */
    readonly graph: somegraphs_module.DrawnGraph;
    /** The placement of a heatmap graph, if any. */
    readonly placement: somegraphs_module.HeatmapGraphPlacement | undefined;
    /**
     * The calls of plotly.js so far, as the user sees them. A react while the element is hidden, right after a draw
     * while it is hidden, is seen as part of that draw: the call keeps the draw's name, and has the react's figure.
     */
    readonly calls: PlotlyCall[];
    /** All the calls of plotly.js so far. */
    readonly all_calls: PlotlyCall[];
    /** The plotly.js which records the calls. */
    readonly plotly: somegraphs_module.PlotlyLibrary;
    /** What the graph's `show` returned. */
    readonly shown: somegraphs_module.ShownGraph;
    /** The selections which the `on_selection` of the graph's `show` got so far, if the test records them. */
    readonly selections: (somegraphs_module.SelectionData | null)[];
    /** The names of the host's buttons which the user clicked so far, in order, if the test has such buttons. */
    readonly clicks: string[];
}

/**
 * The plotly.js of the page: the parts which a graph's `show` uses, and the relayout by which a test acts as the user
 * does.
 */
export interface PagePlotly extends somegraphs_module.PlotlyLibrary {
    /**
     * Change the layout of the figure which an element shows.
     *
     * @param element The element.
     * @param update The changes of the layout.
     * @returns When the figure is drawn.
     */
    relayout(element: HTMLElement, update: PlotlyObject): Promise<unknown>;
}

/** The page's window, with the bundle, plotly.js and the state of the test. */
export interface TestWindow {
    /** The published bundle. */
    readonly somegraphs: typeof somegraphs_module;
    /**
     * The figure which a graph's `show` draws in an element of a size: the figure of its `compile` for the size along
     * each free dimension, without the `meta` of its layout (see `page.html`).
     */
    readonly shown_figure: (
        graph: somegraphs_module.DrawnGraph,
        size?: { readonly width: number; readonly height: number },
    ) => Promise<somegraphs_module.PlotlyFigure>;
    /** The pinned plotly.js. */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly Plotly: PagePlotly;
    /** The state of the test. */
    test_state: TestState;
}

// An element which Plotly drew a figure in, with the internals of Plotly which place the cells of a heatmap.
interface PlotlyInternals {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullData: readonly {
        readonly type: string;
        readonly hoverinfo: string;
        readonly x: readonly number[];
        readonly y: readonly number[];
        readonly xaxis: string;
        readonly yaxis: string;
    }[];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout: Readonly<
        Record<string, { readonly _offset: number; readonly l2p: (value: number) => number } | undefined>
    >;
}

/**
 * The group of a trace which Plotly drew, which holds the trace's calculated points. The first one has the trace, with
 * its index and its name.
 */
export interface PlotlyTraceGroup {
    /** The calculated points. */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: readonly { readonly trace: { readonly index: number; readonly name: string } }[];
}

// A point which Plotly drew, which holds its calculated point, with the point's number in its trace.
interface PlotlyDrawnPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: { readonly i: number };
}

/** The id of the element of a test which shows the graph. */
export const TEST_ELEMENT_ID = "test-graph";

/** The width of each character of a text which is measured by its length, in units of the font size. */
export const LENGTH_WIDTH = 0.6;

/**
 * The width of a text in a font, measured by its length. A page and the tests in Node both measure with it, so the
 * renderer lays out the same figure in both.
 *
 * @param text The text.
 * @param font The font.
 * @returns The width in pixels.
 */
export function length_text_width(text: string, font: FontConfiguration): number {
    return text.length * font.size * LENGTH_WIDTH;
}

/**
 * The page's message of the value of a wire case.
 *
 * @param wire_case The wire case.
 * @returns The message.
 */
export function page_message(wire_case: Parameters<typeof wire_case_message>[0]): PageMessage {
    const message: WireMessage = wire_case_message(wire_case);
    return {
        type: wire_case.type,
        json: message.json,
        buffers: message.buffers.map((buffer) =>
            Array.from(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)),
        ),
    };
}

/**
 * Show the graph of a fixture in a new element of a size, with a plotly.js which records its calls. The `edit_input`
 * (if any) changes the wire case of the graph first. If the page `is_measured_by_length`, it measures the width of each
 * text by its length (see {@link length_text_width}), as the tests can in Node. The `base_path` (if any) is the option
 * of the graph's `show`. If the page `is_recording_selections`, the `on_selection` of `show` records the selections in
 * the test's state. Each of the `button_names` (if any) is the name and the title of a button of the host, whose clicks
 * the test's state records.
 *
 * @param page The page.
 * @param name The fixture's name.
 * @param size The size of the element.
 * @param options The edit of the wire case, whether texts are measured by their lengths, the base path, whether the
 *     selections are recorded, and the names of the host's buttons.
 */
export async function show_fixture(
    page: Page,
    name: string,
    size: { width: number; height: number },
    options: {
        readonly edit_input?: (input: ReturnType<typeof read_graph_input>) => void;
        readonly is_measured_by_length?: boolean;
        readonly base_path?: string;
        readonly is_recording_selections?: boolean;
        readonly button_names?: readonly string[];
    } = {},
): Promise<void> {
    const graph_input = read_graph_input(name);
    options.edit_input?.(graph_input);
    const graph_message = page_message(graph_input);
    const placement_message = name.startsWith("heatmap") ? page_message(read_placement_input(name)) : null;
    const length_width = (options.is_measured_by_length ?? false) ? LENGTH_WIDTH : null;
    const base_path = options.base_path ?? null;
    const is_recording_selections = options.is_recording_selections ?? false;
    const button_names = options.button_names ?? null;
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    await page.evaluate(
        async ({
            graph_message,
            placement_message,
            size,
            length_width,
            base_path,
            is_recording_selections,
            button_names,
            element_id,
        }) => {
            const test_window = window as unknown as TestWindow;
            const { somegraphs, Plotly: plotly } = test_window;
            if (length_width !== null) {
                somegraphs.set_text_measurer((text, font) => text.length * font.size * length_width);
            }
            const value_of = (message: PageMessage) =>
                somegraphs.from_wire(
                    message.type,
                    message.json,
                    message.buffers.map((bytes) => Uint8Array.from(bytes)),
                );
            const graph = value_of(graph_message) as somegraphs_module.DrawnGraph;
            const placement =
                placement_message === null
                    ? undefined
                    : (value_of(placement_message) as somegraphs_module.HeatmapGraphPlacement);
            const element = document.createElement("div");
            element.id = element_id;
            element.style.width = `${String(size.width)}px`;
            element.style.height = `${String(size.height)}px`;
            document.body.append(element);
            const calls: PlotlyCall[] = [];
            const all_calls: PlotlyCall[] = [];
            // Whether the latest call drew while the element was hidden.
            let is_last_drawn_hidden = false;
            // Record a call, in all the calls, and in the calls as the user sees them (see `TestState.calls`).
            const record = (call: PlotlyCall, plot_element: HTMLElement): void => {
                all_calls.push(call);
                const is_hidden = getComputedStyle(plot_element).visibility === "hidden";
                const last_call = calls.at(-1);
                if (call[0] === "react" && is_hidden && is_last_drawn_hidden && last_call !== undefined) {
                    calls[calls.length - 1] = [last_call[0], call[1]];
                } else {
                    calls.push(call);
                }
                is_last_drawn_hidden = is_hidden && call[0] !== "purge";
            };
            // The JSON text of a figure, without the configuration of the download button which `show` adds.
            const recorded_json = (figure: object & { readonly config?: object }): string => {
                const config = Object.entries(figure.config ?? {}).filter(
                    ([key]) => key !== "modeBarButtonsToRemove" && key !== "modeBarButtonsToAdd",
                );
                return JSON.stringify({ ...figure, config: Object.fromEntries(config) });
            };
            const recording_plotly: somegraphs_module.PlotlyLibrary = {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: (plot_element, figure) => {
                    record(["newPlot", recorded_json(figure)], plot_element);
                    return plotly.newPlot(plot_element, figure);
                },
                react: (plot_element, figure) => {
                    record(["react", recorded_json(figure)], plot_element);
                    return plotly.react(plot_element, figure);
                },
                purge: (plot_element) => {
                    record(["purge", ""], plot_element);
                    plotly.purge(plot_element);
                },
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                toImage: (plot_element, image_options) => plotly.toImage(plot_element, image_options),
                Fx: plotly.Fx,
            };
            const options: somegraphs_module.ShowOptions = { plotly: recording_plotly };
            if (placement !== undefined) {
                options.placement = placement;
            }
            if (base_path !== null) {
                options.base_path = base_path;
            }
            const selections: (somegraphs_module.SelectionData | null)[] = [];
            if (is_recording_selections) {
                options.on_selection = (selection) => {
                    selections.push(selection);
                };
            }
            const clicks: string[] = [];
            if (button_names !== null) {
                options.buttons = button_names.map((button_name) => ({
                    name: button_name,
                    title: button_name,
                    icon: { width: 10, height: 10, path: "M2 2h6v6h-6z" },
                    on_click: () => {
                        clicks.push(button_name);
                    },
                }));
            }
            const shown = await graph.show(element, options);
            test_window.test_state = {
                element,
                graph,
                placement,
                calls,
                all_calls,
                plotly: recording_plotly,
                shown,
                selections,
                clicks,
            };
        },
        {
            graph_message,
            placement_message,
            size,
            length_width,
            base_path,
            is_recording_selections,
            button_names,
            element_id: TEST_ELEMENT_ID,
        },
    );
    await page.waitForFunction(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        return element.querySelector("svg.main-svg") !== null;
    });
}

/**
 * Show a graph (and its placement, if any) in the element of the test, which shows a graph already, as an update of
 * an editor does. Keep it as the test's graph if it is shown.
 *
 * @param page The page.
 * @param graph_message The message of the graph.
 * @param placement_message The message of the placement of a heatmap graph, if any.
 * @returns The text of the error it threw, or null.
 */
export async function show_again(
    page: Page,
    graph_message: PageMessage,
    placement_message: PageMessage | null = null,
): Promise<string | null> {
    return page.evaluate(
        async ({ shown_graph_message, shown_placement_message }) => {
            const test_window = window as unknown as TestWindow;
            const { somegraphs, test_state } = test_window;
            const value_of = (message: PageMessage) =>
                somegraphs.from_wire(
                    message.type,
                    message.json,
                    message.buffers.map((bytes) => Uint8Array.from(bytes)),
                );
            const graph = value_of(shown_graph_message) as somegraphs_module.DrawnGraph;
            const placement =
                shown_placement_message === null
                    ? undefined
                    : (value_of(shown_placement_message) as somegraphs_module.HeatmapGraphPlacement);
            const options = placement === undefined ? {} : { placement };
            try {
                const shown = await graph.show(test_state.element, { ...options, plotly: test_state.plotly });
                test_window.test_state = { ...test_state, graph, placement, shown };
                return null;
            } catch (error) {
                return String(error);
            }
        },
        { shown_graph_message: graph_message, shown_placement_message: placement_message },
    );
}

/**
 * Wait for some animation frames of the page.
 *
 * @param page The page.
 * @param n_frames The number of frames.
 */
export async function wait_frames(page: Page, n_frames: number): Promise<void> {
    await page.evaluate(async (n_frames_left) => {
        for (let frame = 0; frame < n_frames_left; frame += 1) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
        }
    }, n_frames);
}

/**
 * Resize the element which shows the graph.
 *
 * @param page The page.
 * @param size The new size.
 */
export async function resize_element(page: Page, size: { width: number; height: number }): Promise<void> {
    await page.evaluate((new_size) => {
        const element = (window as unknown as TestWindow).test_state.element;
        element.style.width = `${String(new_size.width)}px`;
        element.style.height = `${String(new_size.height)}px`;
    }, size);
}

/**
 * The calls of plotly.js so far, as the user sees them (see `TestState.calls`).
 *
 * @param page The page.
 * @returns The calls.
 */
export async function plotly_calls(page: Page): Promise<readonly PlotlyCall[]> {
    return page.evaluate(() => (window as unknown as TestWindow).test_state.calls);
}

/**
 * All the calls of plotly.js so far, including those which the user doesn't see (see `TestState.calls`).
 *
 * @param page The page.
 * @returns The calls.
 */
export async function all_plotly_calls(page: Page): Promise<readonly PlotlyCall[]> {
    return page.evaluate(() => (window as unknown as TestWindow).test_state.all_calls);
}

/**
 * Wait until plotly.js was called some times, as the user sees the calls (see `TestState.calls`).
 *
 * @param page The page.
 * @param n_calls The number of calls.
 */
export async function wait_calls(page: Page, n_calls: number): Promise<void> {
    await page.waitForFunction(
        (n_calls_so_far) => (window as unknown as TestWindow).test_state.calls.length === n_calls_so_far,
        n_calls,
    );
}

/**
 * Move the mouse to the center of the cell of a (0-based) row and column of the heatmap's cells trace. This uses
 * Plotly's internals, which place the cells.
 *
 * @param page The page.
 * @param row_index The index of the row.
 * @param column_index The index of the column.
 */
export async function hover_cell(page: Page, row_index: number, column_index: number): Promise<void> {
    const place = await page.evaluate(
        ([row, column]) => {
            const element = (window as unknown as TestWindow).test_state.element;
            const internals = element as unknown as PlotlyInternals;
            // The other heatmaps (the annotations) are skipped by the hovers.
            const trace = internals._fullData.find((data) => data.type === "heatmap" && data.hoverinfo !== "skip");
            if (trace === undefined) {
                throw new Error("no cells trace");
            }
            const x_axis = internals._fullLayout[`xaxis${trace.xaxis.slice(1)}`];
            const y_axis = internals._fullLayout[`yaxis${trace.yaxis.slice(1)}`];
            if (x_axis === undefined || y_axis === undefined) {
                throw new Error("no axes of the cells trace");
            }
            const x = ((trace.x[column] as number) + (trace.x[column + 1] as number)) / 2;
            const y = ((trace.y[row] as number) + (trace.y[row + 1] as number)) / 2;
            const box = element.getBoundingClientRect();
            return {
                x: box.left + element.clientLeft + x_axis._offset + x_axis.l2p(x),
                y: box.top + element.clientTop + y_axis._offset + y_axis.l2p(y),
            };
        },
        [row_index, column_index] as const,
    );
    await page.mouse.move(place.x, place.y);
}

/**
 * Wait until the figure shows a hover label, or none.
 *
 * @param page The page.
 * @param is_shown Whether to wait for a label, or for none.
 */
export async function wait_label(page: Page, is_shown: boolean): Promise<void> {
    await page.waitForFunction((is_label_shown) => {
        const element = (window as unknown as TestWindow).test_state.element;
        // A shown graph draws its labels in a layer of its own (see `hover_layer` in show_graph.ts). Plotly draws its
        // own in its `g.hoverlayer`.
        const label = element.querySelector("g.somegraphs-hoverlayer g.hovertext, g.hoverlayer g.hovertext");
        return (label !== null) === is_label_shown;
    }, is_shown);
}

/**
 * Move the mouse to the center of a (0-based) point of a trace (of a 0-based index), as Plotly draws it (see
 * {@link point_place}).
 *
 * @param page The page.
 * @param trace_index The index of the trace.
 * @param point_index The index of the drawn point.
 * @returns The point's number in its trace.
 */
export async function hover_point(page: Page, trace_index: number, point_index: number): Promise<number> {
    const place = await point_place(page, trace_index, point_index);
    await page.mouse.move(place.x, place.y);
    return place.point_number;
}

/**
 * The center of a (0-based) point of a trace (of a 0-based index), as Plotly draws it, and the point's number in its
 * trace. This uses Plotly's internals: the group of each trace holds the trace's calculated points, whose first one has
 * the trace, and each drawn point holds its calculated point.
 *
 * @param page The page.
 * @param trace_index The index of the trace.
 * @param point_index The index of the drawn point.
 * @returns The center in the page's pixels, and the point's number.
 */
export async function point_place(
    page: Page,
    trace_index: number,
    point_index: number,
): Promise<{ readonly x: number; readonly y: number; readonly point_number: number }> {
    return await page.evaluate(
        ([trace, point]) => {
            const element = (window as unknown as TestWindow).test_state.element;
            const trace_group = [...element.querySelectorAll("g.trace")].find(
                (group) => (group as unknown as PlotlyTraceGroup).__data__[0]?.trace.index === trace,
            );
            const drawn_point = trace_group?.querySelectorAll(".point")[point];
            if (drawn_point === undefined) {
                throw new Error(`no point ${String(point)} of the trace ${String(trace)}`);
            }
            const box = drawn_point.getBoundingClientRect();
            const point_number = (drawn_point as unknown as PlotlyDrawnPoint).__data__.i;
            return { x: box.left + box.width / 2, y: box.top + box.height / 2, point_number };
        },
        [trace_index, point_index] as const,
    );
}

/**
 * Edit the wire case of the points.labels.categorical fixture: its legend shows a trace per category, and points of
 * both categories have labels: "Bar" (B and H), and "Foo" (A, C, E, I and K).
 *
 * @param input The wire case.
 */
export function edit_labeled_categories(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly data: { readonly points: { readonly label_directions: (string | null)[] } };
        readonly configuration: { readonly points: { readonly colors: { readonly legend: { show: boolean } } } };
    };
    value.configuration.points.colors.legend.show = true;
    value.data.points.label_directions[1] = "UpDirection";
    value.data.points.label_directions[7] = "UpDirection";
}

/**
 * The box (left, top, width and height) of each annotation which Plotly drew, by its text.
 *
 * @param page The page.
 * @returns The boxes.
 */
export async function drawn_annotations(page: Page): Promise<Record<string, readonly number[]>> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        return Object.fromEntries(
            [...element.querySelectorAll("g.annotation")].map((annotation) => {
                const box = annotation.getBoundingClientRect();
                return [annotation.textContent, [box.x, box.y, box.width, box.height]];
            }),
        );
    });
}

/**
 * The `visible` of each trace which Plotly shows (`null` if it has none).
 *
 * @param page The page.
 * @returns The `visible` of each trace.
 */
export async function traces_visibility(page: Page): Promise<readonly unknown[]> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            readonly data: readonly Record<string, unknown>[];
        };
        return element.data.map((trace) => trace["visible"] ?? null);
    });
}

/**
 * Click the entry of a trace in the legend.
 *
 * @param page The page.
 * @param name The name of the trace.
 */
export async function click_legend_entry(page: Page, name: string): Promise<void> {
    await page.locator("g.traces", { hasText: name }).click();
}

/**
 * What the page shows of the labels of the points: the element's client size, the ranges which the axes show, and the
 * offsets of the annotations.
 */
export interface ShownLabels {
    /** The element's client size. */
    readonly size: Size;
    /** The range which the x axis shows. */
    readonly xs_range: readonly [number, number];
    /** The range which the y axis shows. */
    readonly ys_range: readonly [number, number];
    /** The offsets of the annotations. */
    readonly annotations: readonly PlotlyObject[];
}

/**
 * What the page shows of the labels of the points now.
 *
 * @param page The page.
 * @returns What it shows.
 */
export async function shown_labels(page: Page): Promise<ShownLabels> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const layout = (element as unknown as { readonly layout: unknown }).layout as {
            readonly xaxis: { readonly range: readonly [number, number] };
            readonly yaxis: { readonly range: readonly [number, number] };
            readonly annotations: readonly Record<string, unknown>[];
        };
        return {
            size: { width: element.clientWidth, height: element.clientHeight },
            xs_range: [layout.xaxis.range[0], layout.xaxis.range[1]] as const,
            ys_range: [layout.yaxis.range[0], layout.yaxis.range[1]] as const,
            annotations: layout.annotations.map(({ ax, ay, xshift, yshift }) => ({ ax, ay, xshift, yshift })),
        };
    });
}

/**
 * Expect the labels of the points which the page shows to be placed for the size of the element and the (scaled)
 * `shown_ranges`. The fresh placement is made by the renderer in Node, which measures texts as the page does (see
 * {@link show_fixture}).
 *
 * @param graph The points graph.
 * @param shown What the page shows of the labels.
 * @param shown_ranges The ranges which the x and the y axes show.
 * @returns The offsets of the annotations.
 */
export function expect_labels_placed_for(
    graph: PointsGraph,
    shown: ShownLabels,
    shown_ranges: readonly [Range, Range],
): readonly PlotlyObject[] {
    set_text_measurer(length_text_width);
    const placed_annotations = point_labels_annotations(
        graph,
        { size: new PixelSize(shown.size) },
        {
            shown_ranges,
            placed: null,
            trace_per_label_annotation: new Map(),
        },
        shown.annotations,
    );
    expect(shown.annotations).toEqual(placed_annotations);
    return placed_annotations;
}

/**
 * The (scaled) range of a range of a Plotly axis.
 *
 * @param range The range of the Plotly axis.
 * @returns The scaled range.
 */
export function scaled_range([minimum, maximum]: readonly [number, number]): Range {
    return { minimum, maximum };
}

/**
 * Drag the mouse over the plot area, which zooms or pans it, from a fraction of its width and its height to another.
 *
 * @param page The page.
 * @param from The fractions of the width and the height to start at.
 * @param to The fractions of the width and the height to end at.
 */
export async function drag_plot(
    page: Page,
    from: readonly [number, number],
    to: readonly [number, number],
): Promise<void> {
    const box = await plot_area_box(page);
    await page.mouse.move(box.x + from[0] * box.width, box.y + from[1] * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0] * box.width, box.y + to[1] * box.height, { steps: 10 });
    await page.mouse.up();
}

/**
 * The time to wait before a double click, in milliseconds. Plotly counts clicks across a drag or a double click which
 * came shortly before (its `doubleClickDelay` is 500). With double clicks about 420 milliseconds apart, it emitted no
 * double click, or two, for the later one. With double clicks a second apart, it emitted one each time.
 */
export const DOUBLE_CLICK_WAIT = 1000;

/**
 * Double-click the middle of the plot area, after waiting long enough for Plotly to count only its two clicks.
 *
 * @param page The page.
 */
export async function double_click_plot(page: Page): Promise<void> {
    await page.waitForTimeout(DOUBLE_CLICK_WAIT);
    const box = await plot_area_box(page);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
}

/**
 * The box of the plot area of the main subplot (`xy`), which Plotly covers with the element of its drags.
 *
 * @param page The page.
 * @returns The box.
 */
export async function plot_area_box(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await page.locator(".draglayer .xy .nsewdrag").boundingBox();
    if (box === null) {
        throw new Error("no plot area");
    }
    return box;
}

/**
 * Turn the mouse wheel away from the user at a point of the page, some turns of 100 pixels each, as one gesture. The
 * turns are dispatched in one task, so Plotly zooms once, with one relayout. Separate `page.mouse.wheel` calls may
 * reach Plotly far enough apart, on a busy machine, that it zooms twice.
 *
 * @param page The page.
 * @param point The point, in the page's coordinates.
 * @param n_turns The number of turns.
 */
export async function wheel_at(page: Page, point: { x: number; y: number }, n_turns: number): Promise<void> {
    await page.mouse.move(point.x, point.y);
    await page.evaluate(
        ({ x, y, turns }) => {
            const target = document.elementFromPoint(x, y);
            if (target === null) {
                throw new Error("nothing at the point of the wheel");
            }
            for (let turn = 0; turn < turns; turn += 1) {
                const event_init = { deltaY: 100, clientX: x, clientY: y, bubbles: true, cancelable: true };
                target.dispatchEvent(new WheelEvent("wheel", event_init));
            }
        },
        { x: point.x, y: point.y, turns: n_turns },
    );
}

/** An edit of the wire case of a fixture. */
export type InputEdit = (input: ReturnType<typeof read_graph_input>) => void;

/**
 * The message of the graph of a fixture, after edits of its wire case.
 *
 * @param name The fixture's name.
 * @param edits The edits.
 * @returns The message.
 */
export function edited_message(name: string, edits: readonly InputEdit[]): PageMessage {
    const input = read_graph_input(name);
    for (const edit of edits) {
        edit(input);
    }
    return page_message(input);
}

/**
 * An edit of the configuration of a fixture: the background color of its figure.
 *
 * @param input The wire case.
 */
export function edit_background(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as { readonly configuration: { readonly figure: { background_color: string } } };
    value.configuration.figure.background_color = "lightyellow";
}

/**
 * An edit of the data of a fixture: the title of its figure.
 *
 * @param input The wire case.
 */
export function edit_title(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as { readonly data: { figure_title: string | null } };
    value.data.figure_title = "A title";
}
