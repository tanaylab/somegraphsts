// Showing the graph of a page which `graph_to_html` wrote: reading its messages and its fonts, and showing the graph in
// the element which fills the window.

import { type BundledFont, from_wire } from "../schema/types.ts";
import type { Wire } from "../wire.ts";
import { used_fonts } from "./bundled_fonts.ts";
import type { DrawnGraph } from "./graphs.ts";
import {
    FONTS_ELEMENT_ID,
    GRAPH_ELEMENT_ID,
    GRAPH_MESSAGE_ID,
    page_fonts_bytes,
    page_message_wire,
    PLACEMENT_MESSAGE_ID,
} from "./pages.ts";
import { show_error, show_graph, type ShowGraphOptions, type ShownGraph } from "./show_graph.ts";

// The graph of a page, and the options to show it with: its placement, and the bytes of its fonts.
interface PageGraph {
    readonly graph: DrawnGraph;
    readonly options: ShowGraphOptions;
}

/**
 * Show the graph of a page which {@link graph_to_html} wrote, in the element which fills the window. The page calls
 * this when it loads. It reads the graph and its placement from the page, then shows the graph through
 * {@link show_graph}. A standalone page holds the bytes of each bundled font which the figure uses, so these fonts are
 * loaded from these bytes. A small page holds none, so they are loaded from their URLs.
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
        show_error(element, error);
        throw error;
    }
    return show_graph(element, page_graph.graph, page_graph.options);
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
