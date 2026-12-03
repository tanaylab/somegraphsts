// Showing the graph of a page which `graph_to_html` wrote: reading its messages, waiting for its Lato font face, and
// showing the graph in the element which fills the window.

import { from_wire } from "../schema/types.ts";
import type { Wire } from "../wire.ts";
import { GRAPH_ELEMENT_ID, GRAPH_MESSAGE_ID, page_message_wire, PLACEMENT_MESSAGE_ID } from "./pages.ts";
import { show_graph, type ShownGraph } from "./show_graph.ts";

// The font of the page which loads Lato's face. Any size loads the same face.
const LATO_FONT = "12px Lato";

/**
 * Show the graph of a page which {@link graph_to_html} wrote, in the element which fills the window. The page calls
 * this when it loads. It reads the graph and its placement from the page, waits until the page's Lato font face is
 * loaded (the figure's texts are laid out with Lato's metrics), then shows the graph through {@link show_graph}.
 *
 * Any error (e.g. an {@link InvalidGraphError}) is shown in the element, as plain text, and thrown.
 *
 * @returns The shown graph.
 * @throws {Error} If the page can't show its graph.
 */
export async function show_page(): Promise<ShownGraph> {
    const element = page_element(GRAPH_ELEMENT_ID);
    try {
        const graph_wire = element_wire(GRAPH_MESSAGE_ID, "graph");
        if (graph_wire === null) {
            throw new Error("the page has no graph");
        }
        const graph = from_wire("Graph", graph_wire.json, graph_wire.buffers, "graph");
        const placement_wire = element_wire(PLACEMENT_MESSAGE_ID, "placement");
        const placement =
            placement_wire === null
                ? null
                : from_wire("HeatmapGraphPlacement", placement_wire.json, placement_wire.buffers, "placement");
        await load_lato();
        return show_graph(element, graph, placement === null ? {} : { placement });
    } catch (error) {
        element.style.whiteSpace = "pre-wrap";
        element.textContent = String(error);
        throw error;
    }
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

// Wait until the page's Lato font face is loaded. Fail if the page has none.
async function load_lato(): Promise<void> {
    const faces = await document.fonts.load(LATO_FONT);
    if (!faces.some((face) => face.status === "loaded")) {
        throw new Error("the page has no Lato font face");
    }
}
