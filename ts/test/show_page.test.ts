import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { type DrawnGraph, graph_to_figure, type GraphToFigureOptions } from "../src/render/graphs.ts";
import { GRAPH_ELEMENT_ID, GRAPH_MESSAGE_ID, page_message, PLACEMENT_MESSAGE_ID } from "../src/render/pages.ts";
import type { PlotlyLibrary } from "../src/render/show_graph.ts";
import { show_page } from "../src/render/show_page.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import { to_wire } from "../src/schema/types.ts";
import { read_graph_input, read_graph_placement, read_invalid_fixture, wire_case_value } from "./parity_fixtures.ts";

// What a test's page did, in order: loading a font, and calling Plotly.
const events: string[] = [];

// A stub element of a page: its text, its style, and its client size.
class StubElement {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    textContent: string;
    readonly style = { whiteSpace: "" };
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientWidth = 640;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientHeight = 480;

    constructor(text = "") {
        this.textContent = text;
    }

    // Plotly's events, which a heatmap's hovers listen to.
    on(): void {
        // Nothing is emitted.
    }
}

// The elements of the stub page, by their ids.
const elements = new Map<string, StubElement>();

// The font faces which the stub page loads for a font.
let lato_faces: readonly { readonly status: string }[] = [];

// A stub Plotly, which records its calls.
const STUB_PLOTLY: PlotlyLibrary = {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    newPlot: (_element, figure) => {
        events.push(`newPlot ${JSON.stringify(figure)}`);
        return Promise.resolve();
    },
    react: () => Promise.resolve(),
    purge: () => undefined,
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    Fx: { loneHover: () => undefined, loneUnhover: () => undefined },
};

// A stub `ResizeObserver`, which never reports a resize.
class StubResizeObserver {
    observe(): void {
        // Nothing is resized.
    }
}

// The globals of a page which `show_page` uses.
const page_globals = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
    events.length = 0;
    elements.clear();
    lato_faces = [{ status: "loaded" }];
    page_globals["document"] = {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
        getElementById: (id: string) => elements.get(id) ?? null,
        fonts: {
            load: (font: string) => {
                events.push(`load ${font}`);
                return Promise.resolve(lato_faces);
            },
        },
    };
    page_globals["Plotly"] = STUB_PLOTLY;
    page_globals["ResizeObserver"] = StubResizeObserver;
});

afterEach(() => {
    for (const name of ["document", "Plotly", "ResizeObserver"]) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the globals of a page.
        delete page_globals[name];
    }
});

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// Fill the stub page with the elements of a page which holds a graph (or `null`) and its placement (or `null`). Return
// the element of the graph.
function fill_page(graph_message: string, placement_message: string): StubElement {
    const element = new StubElement();
    elements.set(GRAPH_ELEMENT_ID, element);
    elements.set(GRAPH_MESSAGE_ID, new StubElement(`\n    ${graph_message}\n    `));
    elements.set(PLACEMENT_MESSAGE_ID, new StubElement(placement_message));
    return element;
}

// The event of drawing a graph at the stub element's size.
function drawn_event(graph: DrawnGraph, options: GraphToFigureOptions = {}): string {
    return `newPlot ${JSON.stringify(graph_to_figure(graph, { ...options, size: { width: 640, height: 480 } }))}`;
}

// Expect `show_page` to fail with an error, which the element of the graph shows.
async function expect_shown_error(
    element: StubElement,
    expected: Error | (new (...args: never[]) => Error),
): Promise<void> {
    let thrown: unknown = null;
    await assert.rejects(
        show_page().catch((error: unknown) => {
            thrown = error;
            throw error;
        }),
        expected,
    );
    assert.equal(element.textContent, String(thrown));
    assert.equal(element.style.whiteSpace, "pre-wrap");
}

describe("show_page", () => {
    it("shows the page's graph, once the Lato font face is loaded", async () => {
        const graph = fixture_graph("points");
        fill_page(page_message(to_wire(graph)), "null");
        await show_page();
        assert.deepEqual(events, ["load 12px Lato", drawn_event(graph)]);
    });

    it("shows a heatmap graph with its placement", async () => {
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        fill_page(page_message(to_wire(graph)), page_message(to_wire(placement)));
        await show_page();
        assert.deepEqual(events, ["load 12px Lato", drawn_event(graph, { placement })]);
    });

    it("shows an error without the Lato font face", async () => {
        const element = fill_page(page_message(to_wire(fixture_graph("points"))), "null");
        lato_faces = [];
        await expect_shown_error(element, new Error("the page has no Lato font face"));
        lato_faces = [{ status: "error" }];
        await expect_shown_error(element, new Error("the page has no Lato font face"));
        assert.deepEqual(events, ["load 12px Lato", "load 12px Lato"]);
    });

    it("shows the error of an invalid graph", async () => {
        const graph = wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit"));
        const element = fill_page(page_message(to_wire(graph)), "null");
        await expect_shown_error(element, InvalidGraphError);
        assert.match(element.textContent, /^InvalidGraphError: /);
    });

    it("shows the error of a page without a graph, or with a message of another shape", async () => {
        await expect_shown_error(fill_page("null", "null"), new Error("the page has no graph"));
        await expect_shown_error(
            fill_page(page_message(to_wire(fixture_graph("points"))), "[]"),
            new Error('the placement of the page isn\'t {"message": ..., "buffers": [<base64>, ...]}'),
        );
        assert.deepEqual(events, []);
    });

    it("fails without the element of the graph", async () => {
        await assert.rejects(show_page(), new Error(`the page has no element #${GRAPH_ELEMENT_ID}`));
    });
});
