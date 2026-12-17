// Showing the graph of a page which `graph_to_html` wrote: reading its messages and its fonts, showing the graph in the
// element which fills the window, and keeping where its data is drawn in the page's body.

import { type BundledFont, from_wire, type GraphSizes } from "../schema/types.ts";
import type { Wire } from "../wire.ts";
import { used_fonts } from "./bundled_fonts.ts";
import type { DrawnGraph } from "./graphs.ts";
import {
    BASE_PATH_ELEMENT_ID,
    FONTS_ELEMENT_ID,
    GRAPH_ELEMENT_ID,
    GRAPH_MESSAGE_ID,
    page_fonts_bytes,
    page_message_wire,
    PLACEMENT_MESSAGE_ID,
    plain_text,
} from "./pages.ts";
import { show_error, show_graph, type ShowGraphOptions, type ShownGraph } from "./show_graph.ts";

// The title of a page whose writer gave none, and whose graph has no figure title.
const DEFAULT_TITLE = "SomeGraphs graph";

// The graph of a page, and the options to show it with: its placement, the bytes of its fonts, and the base path of
// its downloads.
interface PageGraph {
    readonly graph: DrawnGraph;
    readonly options: ShowGraphOptions;
}

/**
 * Show the graph of a page which {@link graph_to_html} wrote, in the element which fills the window. The page calls
 * this when it loads. It reads the graph, its placement and the base path of its downloads from the page, then shows
 * the graph through {@link show_graph}. A standalone page holds the bytes of each bundled font which the figure uses,
 * so these fonts are loaded from these bytes. A small page holds none, so they are loaded from their URLs.
 *
 * A page whose writer gave it no title (see `GraphToHtmlOptions.title`) is titled by its figure's title as plain text
 * (see {@link plain_text}). Its title is "SomeGraphs graph" if the figure has none, or if its graph can't be read.
 *
 * The page's `<body>` holds where the graph's data is drawn (the `used_data` of its sizes, see {@link GraphSizes}) as
 * the attributes `data-left`, `data-top`, `data-width` and `data-height`, in whole pixels from the figure's top-left
 * corner. They are set once the figure is first drawn, and again whenever a resize changes them (see the `on_sizes`
 * of {@link show_graph}).
 *
 * Any error is shown in the element by {@link show_error}, and thrown. This includes the errors of reading the page,
 * and those of {@link show_graph} (e.g. an {@link InvalidGraphError}, or a {@link FontLoadError}).
 *
 * @returns The shown graph.
 * @throws {Error} If the page can't show its graph.
 */
export async function show_page(): Promise<ShownGraph> {
    const element = page_element(GRAPH_ELEMENT_ID);
    let page_graph: PageGraph;
    try {
        page_graph = read_page_graph();
    } catch (error) {
        set_default_title(null);
        show_error(element, error);
        throw error;
    }
    set_default_title(page_graph.graph);
    return show_graph(element, page_graph.graph, { ...page_graph.options, on_sizes: set_body_data_area });
}

// Title the page, unless its writer did. The title is the plain text of the graph's figure title (see `plain_text`).
// It is "SomeGraphs graph" if the figure has no title, or if the page's graph can't be read.
function set_default_title(graph: DrawnGraph | null): void {
    if (document.title === "") {
        const title = graph?.data.figure_title ?? null;
        const text = title === null ? "" : plain_text(title).trim();
        document.title = text === "" ? DEFAULT_TITLE : text;
    }
}

// Set the `data-*` attributes of the page's `<body>` to where the graph's data is drawn: the `used_data` of its sizes.
function set_body_data_area(sizes: GraphSizes): void {
    const used_data = sizes.used_data;
    const dataset = document.body.dataset;
    dataset["left"] = String(used_data.left);
    dataset["top"] = String(used_data.top);
    dataset["width"] = String(used_data.width);
    dataset["height"] = String(used_data.height);
}

// The graph of the page, and the options to show it with.
function read_page_graph(): PageGraph {
    const graph_wire = element_wire(GRAPH_MESSAGE_ID, "graph");
    if (graph_wire === null) {
        throw new Error("the page has no graph");
    }
    const graph = from_wire("Graph", graph_wire.json, graph_wire.buffers, "graph");
    const placement_wire = element_wire(PLACEMENT_MESSAGE_ID, "placement");
    const options: ShowGraphOptions = {};
    if (placement_wire !== null) {
        options.placement = from_wire(
            "HeatmapGraphPlacement",
            placement_wire.json,
            placement_wire.buffers,
            "placement",
        );
    }
    const fonts = held_fonts(used_fonts(graph));
    if (fonts !== null) {
        options.fonts = fonts;
    }
    const base_path: unknown = JSON.parse(page_element(BASE_PATH_ELEMENT_ID).textContent);
    if (typeof base_path === "string") {
        options.base_path = base_path;
    } else if (base_path !== null) {
        throw new Error(`the base path of the page isn't a string or null: ${JSON.stringify(base_path)}`);
    }
    return { graph, options };
}

// The element of the page which has an id.
function page_element(id: string): HTMLElement {
    const element = document.getElementById(id);
    if (element === null) {
        throw new Error(`the page has no element #${id}`);
    }
    return element;
}

// The wire form of the message which an element of the page holds, or null if it holds `null`.
function element_wire(id: string, name: string): Wire | null {
    const message: unknown = JSON.parse(page_element(id).textContent);
    return message === null ? null : page_message_wire(message, name);
}

// The bytes of the fonts which a standalone page holds, by their URLs, or null for a small page. Fail if the page
// lacks the bytes of one of the given fonts (those which the figure uses).
function held_fonts(fonts: readonly BundledFont[]): ReadonlyMap<string, Uint8Array<ArrayBuffer>> | null {
    const element = document.getElementById(FONTS_ELEMENT_ID);
    if (element === null) {
        return null;
    }
    const bytes = page_fonts_bytes(JSON.parse(element.textContent));
    for (const font of fonts) {
        if (!bytes.has(font.url)) {
            throw new Error(`the page has no bytes of the font: ${font.url}`);
        }
    }
    return bytes;
}
