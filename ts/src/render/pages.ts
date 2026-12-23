// Writing a graph as an HTML page (standalone or small), which shows it through `show_page`: the page templates'
// placeholders, the messages which hold the graph and its placement, the bytes of the bundled fonts which its figure
// uses, and the page's title.

import { count_work } from "../heartbeats.ts";
import { HeatmapGraph, type HeatmapGraphPlacement, to_wire } from "../schema/types.ts";
import type { Wire, WireOptions } from "../wire.ts";
import { fetched_font, used_fonts } from "./bundled_fonts.ts";
import { validate_bundled_fonts } from "./common.ts";
import type { DrawnGraph } from "./graphs.ts";
import { place_heatmap } from "./heatmap_placement.ts";

/** The id of the element of a page which shows its graph. */
export const GRAPH_ELEMENT_ID = "somegraphs-graph";

/** The id of the element of a page which holds the message of its graph. */
export const GRAPH_MESSAGE_ID = "somegraphs-graph-message";

/** The id of the element of a page which holds the message of its placement, or `null`. */
export const PLACEMENT_MESSAGE_ID = "somegraphs-placement-message";

/**
 * The id of the element of a standalone page which holds the bytes of the bundled fonts which its graph's figure uses
 * (see {@link page_fonts}). A small page has no such element.
 */
export const FONTS_ELEMENT_ID = "somegraphs-fonts";

/**
 * The id of the script element of a standalone page which holds the text of plotly.js. A small page has no such
 * element.
 */
export const PLOTLY_ELEMENT_ID = "somegraphs-plotly";

/**
 * The id of the script element of a standalone page which holds the text of the PDF code. A small page has no such
 * element.
 */
export const PDF_ELEMENT_ID = "somegraphs-pdf";

/**
 * The id of the script element of a standalone page which holds the text of the subsetter code. A small page has no
 * such element.
 */
export const SUBSET_ELEMENT_ID = "somegraphs-subset";

/**
 * The id of the element of a page which holds the base path of the files which its download button writes (see
 * `ShowOptions.base_path`), as a JSON string, or `null` for the graph kind's default.
 */
export const BASE_PATH_ELEMENT_ID = "somegraphs-base-path";

/**
 * The names of the placeholders of the page templates, each in a comment `<!--SOMEGRAPHS_<name>-->`. The standalone
 * template holds them all. The small template holds only `TITLE`, `NOTEBOOK_PART`, `BASE_PATH`, `GRAPH` and
 * `PLACEMENT`.
 */
export const PLACEHOLDER_NAMES = [
    "TITLE",
    "PLOTLY",
    "BUNDLE",
    "PDF",
    "SUBSET",
    "NOTEBOOK_PART",
    "FONTS",
    "BASE_PATH",
    "GRAPH",
    "PLACEMENT",
] as const;

// The name of a placeholder of the page templates.
type PlaceholderName = (typeof PLACEHOLDER_NAMES)[number];

// The number of bytes encoded at once, when encoding base64 (a multiple of 3, so the texts of the chunks join).
const BASE64_CHUNK_SIZE = 0x3000;

// The number of base64 characters decoded at once (a multiple of 4).
const BASE64_TEXT_CHUNK_SIZE = 0x100000;

// The tags of Plotly's texts (`<br>` and its styles), which it draws as line breaks and styles, rather than as text.
const PLOTLY_TAGS: ReadonlySet<string> = new Set(["br", "sup", "sub", "s", "u", "b", "i", "a", "span", "em"]);

// Plotly's split of a text into tags and the texts between them, and its match of a tag's name.
const TEXT_PARTS = /(<[^<>]*>)/;
const TAG = /<(\/?)([^ >]*)(\s+(.*))?>/i;

// The entities which Plotly decodes in texts: numeric ones, and some named ones, by their code points.
const ENTITY = /&(#\d+|#x[\da-fA-F]+|[a-z]+);/g;
const NAMED_ENTITIES: ReadonlyMap<string, number> = new Map([
    ["mu", 0x3bc],
    ["amp", 0x26],
    ["lt", 0x3c],
    ["gt", 0x3e],
    ["nbsp", 0xa0],
    ["times", 0xd7],
    ["plusmn", 0xb1],
    ["deg", 0xb0],
]);

// A line break, which Plotly draws as a space.
const LINE_BREAK = /\r\n?|\n/g;

/**
 * The files of a page. A standalone page holds them all, so it shows its graph offline, e.g. from a `file://` URL. A
 * small page needs only its template, and ignores the other files: it loads them from jsDelivr.
 */
export interface PageAssets {
    /**
     * The page template: the text of `somegraphs.standalone.html` for a standalone page, or of `somegraphs.small.html`
     * for a small page. Both are beside the bundles in the package.
     */
    readonly template: string;
    /**
     * The text of a plotly.js 4.x bundle which defines the global `Plotly`, e.g. `plotly.min.js` of the
     * `plotly.js-dist-min` package. A standalone page requires it. The page holds it as it is, in a script element (see
     * the usage page). The build checks that `plotly.min.js` of the pinned version can be there.
     */
    readonly plotly?: string;
    /**
     * The text of `somegraphs.iife.js`, the bundle of this package which defines the global `SomeGraphs`. A standalone
     * page requires it. The page holds it as it is, in a script element, and the build checks that it can be there.
     */
    readonly somegraphs?: string;
    /**
     * The text of `somegraphs.pdf.js`, the PDF code of this package which defines the global `SomeGraphsPdf`. A
     * standalone page requires it. The page holds it as it is, in a script element, and the build checks that it can be
     * there.
     */
    readonly pdf?: string;
    /**
     * The text of `somegraphs.subset.js`, the subsetter code of this package which defines the global
     * `SomeGraphsSubset`. A standalone page requires it. The page holds it as it is, in a script element, and the build
     * checks that it can be there.
     */
    readonly subset?: string;
    /**
     * The bytes of the files of some of the fonts which the graph's figure bundles (see `FigureConfiguration.fonts`),
     * by their URLs. A standalone page fetches those which aren't given.
     */
    readonly fonts?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

/** The options of {@link graph_to_html}. */
export interface GraphToHtmlOptions {
    /**
     * The placement of the rows and the columns of a heatmap graph (see {@link ShowOptions}). Without it, a heatmap
     * graph is placed by {@link place_heatmap}.
     */
    placement?: HeatmapGraphPlacement;
    /**
     * Whether the page is standalone (the default): it holds all its assets, so it works offline. Otherwise, the page
     * is small: it loads plotly.js and the bundle from jsDelivr, so it needs an internet connection.
     */
    is_standalone?: boolean;
    /**
     * The title of the page, as plain text. By default, the page has none, and titles itself when it opens (see
     * {@link show_page}): by the figure's title as plain text (see `plain_text`), or "SomeGraphs graph" if it has none.
     */
    title?: string;
    /**
     * The base path of the files which the page's download button writes (see `ShowOptions.base_path`). A
     * wrapper's save gives its own base path, so the downloads of a saved page have the saved file's name. By default,
     * the graph kind's default base path.
     */
    base_path?: string;
    /**
     * The text of `somegraphs.notebook_part.html`, for the page of a notebook output (see "The notebook templates" in
     * the usage page). By default, the page is for a file, and holds no such part.
     */
    notebook_part?: string;
}

/**
 * Write a graph as an HTML page, which shows it filling the window. When the page loads, it calls {@link show_page},
 * which shows the graph by its `show`. Any error (e.g. an {@link InvalidGraphError}) is shown in the page, in the error
 * box of {@link show_error}.
 *
 * A standalone page holds all its assets, so it works offline. These include the bytes of each font which the figure
 * bundles (see `FigureConfiguration.fonts`) and its texts use (see `BundledFont`). They are fetched, unless they are
 * given. Fetched bytes are checked against the font's integrity, and given ones aren't. The page checks the bytes of
 * each font against its integrity when it loads them (see "Showing a graph" in the usage page).
 *
 * A small page loads plotly.js and the bundle from jsDelivr, each at the exact version which this package's build
 * pinned, and checks each by its subresource integrity. Without them (e.g. offline), it shows an error box which asks
 * for the standalone page instead. The box looks as that of {@link show_error}, since the template holds a copy of its
 * code. A small page holds no font: it loads the figure's used fonts from their URLs when it shows the graph.
 *
 * A figure which bundles no fonts is drawn with the browser's own fonts, and the layout measures its texts in the same
 * fonts.
 *
 * A heatmap graph without a placement in the options is placed by {@link place_heatmap}, which validates it first. The
 * page holds the placement, so it doesn't place the graph again.
 *
 * This fills the placeholders of the page template, as every other language fills them (see the usage page). The graph
 * and its placement are checked as {@link to_wire} checks them, and the fonts of a standalone page as a graph's `show`
 * checks them. The page validates the graph when it shows it.
 *
 * @param graph The graph.
 * @param assets The files of the page. A small page needs only the template.
 * @param options The options: the placement of a heatmap graph, whether the page is standalone, its title, the base
 * path of its downloads, and the part of the page of a notebook output.
 * @returns The page's HTML, to be written as UTF-8.
 * @throws {InvalidGraphError} If a font of a standalone page is invalid, or a heatmap graph to place can't be drawn.
 * @throws {FontLoadError} If a font of a standalone page can't be fetched, or its fetched bytes aren't of its
 * integrity.
 * @throws {Error} If a standalone page lacks a script of its assets, or the template doesn't hold each placeholder of
 * its kind once (and none of the other kind). Also if the memory of WebAssembly can't grow to place a heatmap graph.
 */
export async function graph_to_html(
    graph: DrawnGraph,
    assets: PageAssets,
    options: GraphToHtmlOptions = {},
): Promise<string> {
    const placement =
        graph instanceof HeatmapGraph && options.placement === undefined
            ? await place_heatmap(graph)
            : options.placement;
    const is_standalone = options.is_standalone ?? true;
    const values: Partial<Record<PlaceholderName, string>> = {
        TITLE: options.title === undefined ? "" : escaped_html(options.title),
        NOTEBOOK_PART: options.notebook_part ?? "",
        BASE_PATH: JSON.stringify(options.base_path ?? null).replaceAll("<", "\\u003c"),
        GRAPH: page_message(to_wire(graph, { name: "graph" })),
        PLACEMENT: placement === undefined ? "null" : page_message(to_wire(placement, { name: "placement" })),
    };
    if (is_standalone) {
        values.PLOTLY = needed_asset("plotly", assets.plotly);
        values.BUNDLE = needed_asset("somegraphs", assets.somegraphs);
        values.PDF = needed_asset("pdf", assets.pdf);
        values.SUBSET = needed_asset("subset", assets.subset);
        values.FONTS = page_fonts(await font_bytes(graph, assets.fonts));
    }
    const kind = is_standalone ? "standalone" : "small";
    let page = assets.template;
    for (const name of PLACEHOLDER_NAMES) {
        const value = values[name];
        const parts = page.split(placeholder(name));
        if (parts.length !== (value === undefined ? 1 : 2)) {
            throw new Error(`not a ${kind} page template: it has ${String(parts.length - 1)} placeholders of ${name}`);
        }
        if (value !== undefined) {
            page = parts.join(value);
        }
    }
    return page;
}

/**
 * The placeholder of a name in the page templates. The bundle builds it from the name, so the bundle's text holds no
 * placeholder.
 *
 * @param name The name.
 * @returns The placeholder: the comment `<!--SOMEGRAPHS_<name>-->`.
 */
export function placeholder(name: string): string {
    return `<!--SOMEGRAPHS_${name}-->`;
}

// An asset which a standalone page requires. Fail if it is missing.
function needed_asset(name: string, asset: string | undefined): string {
    if (asset === undefined) {
        throw new Error(`a standalone page needs the ${name} asset`);
    }
    return asset;
}

// The bytes of the fonts of a standalone page, by their URLs: of the bundled fonts which its graph's figure uses, given
// or fetched. Fail if a bundled font is invalid (used or not).
async function font_bytes(
    graph: DrawnGraph,
    given_bytes: ReadonlyMap<string, Uint8Array<ArrayBuffer>> | undefined,
): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
    validate_bundled_fonts(["configuration", "figure", "fonts"], graph.configuration.figure.fonts);
    const bytes_per_url = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const font of used_fonts(graph)) {
        const bytes = given_bytes?.get(font.url) ?? bytes_per_url.get(font.url) ?? (await fetched_font(font));
        bytes_per_url.set(font.url, bytes);
    }
    return bytes_per_url;
}

/**
 * The text of a message of a page: `{"message": <wire JSON>, "buffers": [<base64>, ...]}`, holding the JSON of a
 * value's wire form as is, and its binary buffers in base64. Each `<` is written as its JSON escape (a backslash, then
 * `u003c`), so the text can be in a script element.
 *
 * @param wire The value's wire form.
 * @returns The text.
 */
export function page_message(wire: Wire): string {
    const buffers = wire.buffers.map((buffer) => `"${base64(buffer)}"`);
    return `{"message":${wire.json},"buffers":[${buffers.join(",")}]}`.replaceAll("<", "\\u003c");
}

/**
 * The wire form of a parsed message of a page (see {@link page_message}).
 *
 * @param message The parsed message.
 * @param options The name of the message in errors.
 * @returns The wire form.
 */
export function page_message_wire(message: unknown, options: Required<WireOptions>): Wire {
    if (!is_page_message(message)) {
        throw new Error(`the ${options.name} of the page isn't {"message": ..., "buffers": [<base64>, ...]}`);
    }
    return {
        json: JSON.stringify(message.message),
        buffers: message.buffers.map(base64_bytes),
    };
}

/**
 * The text of the fonts of a standalone page: `{"<url>": "<base64>", ...}`, holding the bytes of each font in base64,
 * by its URL. Each `<` is written as its JSON escape, as in {@link page_message}.
 *
 * @param fonts The bytes of the fonts, by their URLs.
 * @returns The text.
 */
export function page_fonts(fonts: ReadonlyMap<string, Uint8Array>): string {
    const entries = [...fonts].map(([url, bytes]) => [url, base64(bytes)] as const);
    return JSON.stringify(Object.fromEntries(entries)).replaceAll("<", "\\u003c");
}

/**
 * The bytes of the fonts of a standalone page, by their URLs, from their parsed text (see {@link page_fonts}).
 *
 * @param fonts The parsed text.
 * @returns The bytes of the fonts, by their URLs.
 */
export function page_fonts_bytes(fonts: unknown): Map<string, Uint8Array<ArrayBuffer>> {
    if (
        typeof fonts !== "object" ||
        fonts === null ||
        Array.isArray(fonts) ||
        !Object.values(fonts).every((text) => typeof text === "string")
    ) {
        throw new Error('the fonts of the page aren\'t {"<url>": "<base64>", ...}');
    }
    return new Map(Object.entries(fonts as Record<string, string>).map(([url, text]) => [url, base64_bytes(text)]));
}

// Whether a parsed JSON value has the shape of a message of a page.
function is_page_message(message: unknown): message is { readonly message: unknown; readonly buffers: string[] } {
    if (typeof message !== "object" || message === null || !("message" in message) || !("buffers" in message)) {
        return false;
    }
    const buffers: unknown = message.buffers;
    return Array.isArray(buffers) && buffers.every((buffer) => typeof buffer === "string");
}

/**
 * The bytes of a base64 text.
 *
 * @param text The base64 text.
 * @returns Its bytes.
 */
export function base64_bytes(text: string): Uint8Array<ArrayBuffer> {
    const n_padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
    const bytes = new Uint8Array(Math.floor((text.length * 3) / 4) - n_padding);
    let offset = 0;
    for (let start = 0; start < text.length; start += BASE64_TEXT_CHUNK_SIZE) {
        const binary = atob(text.slice(start, start + BASE64_TEXT_CHUNK_SIZE));
        for (let index = 0; index < binary.length; index += 1) {
            bytes[offset + index] = binary.charCodeAt(index);
        }
        offset += binary.length;
        count_work(binary.length);
    }
    return bytes;
}

/**
 * The base64 of some bytes.
 *
 * @param bytes The bytes.
 * @returns Their base64.
 */
export function base64(bytes: Uint8Array): string {
    let text = "";
    for (let start = 0; start < bytes.length; start += BASE64_CHUNK_SIZE) {
        const chunk = bytes.subarray(start, start + BASE64_CHUNK_SIZE);
        text += btoa(String.fromCharCode(...chunk));
        count_work(chunk.length);
    }
    return text;
}

// A text in HTML: with `&`, `<` and `>` escaped.
function escaped_html(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * The plain text of a text which Plotly draws. Plotly's tags are removed, except that `<br>` is a space, as is a line
 * break. Plotly's entities are decoded. Anything else is kept, as Plotly draws it as text.
 *
 * @param text The text.
 * @returns The plain text.
 */
export function plain_text(text: string): string {
    return text
        .replace(LINE_BREAK, " ")
        .split(TEXT_PARTS)
        .map((part) => {
            const tag = TAG.exec(part)?.[2]?.toLowerCase();
            if (tag === "br") {
                return " ";
            }
            if (tag !== undefined && PLOTLY_TAGS.has(tag)) {
                return "";
            }
            return part.replace(ENTITY, decoded_entity);
        })
        .join("");
}

// The character of an entity which Plotly decodes, or the entity as is.
function decoded_entity(entity: string, name: string): string {
    let code_point: number | undefined;
    if (name.startsWith("#x")) {
        code_point = Number.parseInt(name.slice(2), 16);
    } else if (name.startsWith("#")) {
        code_point = Number.parseInt(name.slice(1), 10);
    } else {
        code_point = NAMED_ENTITIES.get(name);
    }
    return code_point === undefined || code_point > 0x10ffff ? entity : String.fromCodePoint(code_point);
}
