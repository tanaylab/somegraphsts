import "./plotly_globals.ts";
import "./text_measurer.ts";
// The package sets the graph operations, which a graph's `show` calls.
import "../src/index.ts";

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { FontLoadError } from "../src/render/bundled_fonts.ts";
import { type DrawnGraph, graph_to_figure, type GraphToFigureOptions } from "../src/render/graphs.ts";
import {
    BASE_PATH_ELEMENT_ID,
    FONTS_ELEMENT_ID,
    GRAPH_ELEMENT_ID,
    GRAPH_MESSAGE_ID,
    page_fonts,
    page_message,
    PLACEMENT_MESSAGE_ID,
} from "../src/render/pages.ts";
import type { GraphFigure } from "../src/render/results.ts";
import type { PlotlyLibrary } from "../src/render/show_graph.ts";
import { show_page } from "../src/render/show_page.ts";
import { PixelSize, to_wire } from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { create_stub_element, StubNode } from "./dom_stubs.ts";
import {
    fetch_event,
    font_events,
    install_font_stubs,
    LATO_BYTES,
    LATO_FACES_BYTES,
    remove_font_stubs,
    STUB_FONT_SET,
} from "./font_stubs.ts";
import { read_graph_input, read_graph_placement, read_invalid_fixture, wire_case_value } from "./parity_fixtures.ts";
import { LATO_FONTS } from "./text_measurer.ts";

// The calls of Plotly by a test's page, in order.
const events: string[] = [];

// A stub element of a page: its text and its nodes (as a stub node's), and its client size.
class StubElement extends StubNode {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientWidth = 640;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientHeight = 480;

    constructor(text = "") {
        super("div", text);
    }

    // Plotly's events, which a heatmap's hovers and the labels of points listen to.
    on(): void {
        // Nothing is emitted.
    }

    // The layout which Plotly shows, which has no ranges here.
    readonly layout = {};

    // The parts of the figure, of which Plotly draws none here.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    querySelectorAll(): readonly unknown[] {
        return [];
    }
}

// The elements of the stub page, by their ids.
const elements = new Map<string, StubElement>();

// The icon of the download button of `show_graph`: an arrow down into a tray.
const DOWNLOAD_ICON = {
    width: 1000,
    height: 1000,
    path: "M440 100h120v380h180l-240 280-240-280h180z M100 640h120v140h560v-140h120v260h-800z",
};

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
    toImage: () => Promise.reject(new Error("the stub Plotly exports no images")),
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

// The `data-*` attributes of the stub page's `<body>`, by their names in its `dataset`.
let body_dataset: Record<string, string> = {};

beforeEach(() => {
    events.length = 0;
    elements.clear();
    body_dataset = {};
    page_globals["document"] = {
        title: "",
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
        getElementById: (id: string) => elements.get(id) ?? null,
        fonts: STUB_FONT_SET,
        createElement: create_stub_element,
        body: { dataset: body_dataset },
    };
    page_globals["Plotly"] = STUB_PLOTLY;
    page_globals["ResizeObserver"] = StubResizeObserver;
    install_font_stubs();
});

afterEach(() => {
    for (const name of ["document", "Plotly", "ResizeObserver"]) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the globals of a page.
        delete page_globals[name];
    }
    remove_font_stubs();
});

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// A points graph which bundles the regular face of Lato.
function lato_graph(): DrawnGraph {
    const graph = fixture_graph("points");
    graph.configuration.figure.fonts = [LATO_FONTS.regular];
    return graph;
}

// Fill the stub page with the elements of a page which holds a graph (or `null`) and its placement (or `null`), the
// fonts of a standalone page, if given, and the base path of its downloads (`null` by default). Return the element of
// the graph.
function fill_page(
    graph_message: string,
    placement_message: string,
    fonts_text?: string,
    base_path_text = "null",
): StubElement {
    const element = new StubElement();
    elements.set(GRAPH_ELEMENT_ID, element);
    elements.set(GRAPH_MESSAGE_ID, new StubElement(`\n    ${graph_message}\n    `));
    elements.set(PLACEMENT_MESSAGE_ID, new StubElement(placement_message));
    elements.set(BASE_PATH_ELEMENT_ID, new StubElement(`\n    ${base_path_text}\n    `));
    if (fonts_text !== undefined) {
        elements.set(FONTS_ELEMENT_ID, new StubElement(`\n    ${fonts_text}\n    `));
    }
    return element;
}

// The figure of a graph at the stub element's size, with its sizes.
function element_figure(graph: DrawnGraph, options: GraphToFigureOptions = {}): GraphFigure {
    return graph_to_figure(graph, { ...options, size: new PixelSize({ width: 640, height: 480 }) });
}

// The event of drawing a graph at the stub element's size. `show_graph` replaces Plotly's download button by its own,
// whose `click` function the JSON text omits.
function drawn_event(graph: DrawnGraph, options: GraphToFigureOptions = {}): string {
    const figure = element_figure(graph, options).figure;
    const download_config = {
        modeBarButtonsToRemove: ["toImage"],
        modeBarButtonsToAdd: [{ name: "download", title: "Download plot", icon: DOWNLOAD_ICON }],
    };
    return `newPlot ${JSON.stringify({ ...figure, config: { ...figure.config, ...download_config } })}`;
}

// Expect `show_page` to fail with an error, which the element of the graph shows in an error box. Return the kind of
// the error, as the box says it.
async function expect_shown_error(
    element: StubElement,
    expected: Error | (new (...args: never[]) => Error),
): Promise<string> {
    let thrown: unknown = null;
    await assert.rejects(async () => {
        try {
            await show_page();
        } catch (error) {
            thrown = error;
            throw error;
        }
    }, expected);
    assert.ok(thrown instanceof Error);
    assert.equal(element.children.length, 1);
    const lines = (element.children[0] as StubNode).children.map((child) => child.textContent);
    assert.equal(lines[0], "This graph can't be drawn");
    assert.equal(lines.at(-1), thrown.message);
    return lines[1] as string;
}

describe("show_page", () => {
    it("shows the page's graph", async () => {
        const graph = fixture_graph("points");
        fill_page(page_message(to_wire(graph)), "null");
        await show_page();
        assert.deepEqual(events, [drawn_event(graph)]);
    });

    it("shows a heatmap graph with its placement", async () => {
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        fill_page(page_message(to_wire(graph)), page_message(to_wire(placement)));
        await show_page();
        assert.deepEqual(events, [drawn_event(graph, { placement })]);
    });

    it("keeps where the data is drawn in the page's body", async () => {
        const name = "heatmap.annotations.dendogram";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        fill_page(page_message(to_wire(graph)), page_message(to_wire(placement)));
        assert.deepEqual(body_dataset, {});
        const shown_graph = await show_page();
        const { left, top, width, height } = element_figure(graph, { placement }).sizes.used_data;
        assert.deepEqual(body_dataset, {
            left: String(left),
            top: String(top),
            width: String(width),
            height: String(height),
        });
        assert.notDeepEqual([left, top], [shown_graph.sizes.plot.left, shown_graph.sizes.plot.top]);
    });

    it("loads the fonts of a standalone page from their bytes in the page", async () => {
        const graph = lato_graph();
        fill_page(page_message(to_wire(graph)), "null", page_fonts(new Map([[LATO_FONTS.regular.url, LATO_BYTES]])));
        await show_page();
        assert.deepEqual(font_events, [
            `face Lato (normal normal) of ${String(LATO_BYTES.length)} bytes`,
            "load Lato",
            "add Lato",
        ]);
        assert.deepEqual(events, [drawn_event(graph)]);
    });

    it("loads only the fonts which the figure uses, of which a standalone page holds the bytes", async () => {
        const graph = fixture_graph("points");
        graph.configuration.figure.fonts = Object.values(LATO_FONTS);
        const fonts = new Map([
            [LATO_FONTS.regular.url, LATO_FACES_BYTES.regular],
            [LATO_FONTS.bold.url, LATO_FACES_BYTES.bold],
        ]);
        fill_page(page_message(to_wire(graph)), "null", page_fonts(fonts));
        await show_page();
        assert.deepEqual(
            font_events.sort(),
            [
                `face Lato (bold normal) of ${String(LATO_FACES_BYTES.bold.length)} bytes`,
                `face Lato (normal normal) of ${String(LATO_FACES_BYTES.regular.length)} bytes`,
                "load Lato",
                "load Lato",
                "add Lato",
                "add Lato",
            ].sort(),
        );
        assert.deepEqual(events, [drawn_event(graph)]);
    });

    it("loads the fonts of a small page from their URLs", async () => {
        const graph = lato_graph();
        fill_page(page_message(to_wire(graph)), "null");
        await show_page();
        assert.deepEqual(font_events, [
            fetch_event(LATO_FONTS.regular.url),
            `face Lato (normal normal) of ${String(LATO_BYTES.length)} bytes`,
            "load Lato",
            "add Lato",
        ]);
        assert.deepEqual(events, [drawn_event(graph)]);
    });

    it("shows the error of a font which can't be loaded", async () => {
        globalThis.fetch = () => Promise.resolve(new Response("not found", { status: 404 }));
        const element = fill_page(page_message(to_wire(lato_graph())), "null");
        assert.equal(
            await expect_shown_error(
                element,
                new FontLoadError(`can't fetch the font: ${LATO_FONTS.regular.url}\nits status is 404`),
            ),
            "A font of the graph can't be loaded.",
        );
        assert.deepEqual(events, []);
    });

    it("shows the error of a standalone page whose bytes of a font aren't of its integrity", async () => {
        const tampered = Uint8Array.from(LATO_BYTES);
        tampered[0] = (tampered[0] as number) ^ 1;
        const font = LATO_FONTS.regular;
        const element = fill_page(
            page_message(to_wire(lato_graph())),
            "null",
            page_fonts(new Map([[font.url, tampered]])),
        );
        assert.equal(
            await expect_shown_error(
                element,
                new FontLoadError(
                    `can't load the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`,
                ),
            ),
            "A font of the graph can't be loaded.",
        );
        assert.deepEqual(font_events, []);
        assert.deepEqual(events, []);
    });

    it("shows the error of a standalone page without the bytes of a font, or with fonts of another shape", async () => {
        const graph_message = page_message(to_wire(lato_graph()));
        await expect_shown_error(
            fill_page(graph_message, "null", "{}"),
            new Error(`the page has no bytes of the font: ${LATO_FONTS.regular.url}`),
        );
        await expect_shown_error(
            fill_page(graph_message, "null", "[]"),
            new Error('the fonts of the page aren\'t {"<url>": "<base64>", ...}'),
        );
        assert.deepEqual(font_events, []);
        assert.deepEqual(events, []);
    });

    it("shows the error of an invalid graph", async () => {
        const graph = wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit"));
        const element = fill_page(page_message(to_wire(graph)), "null");
        assert.equal(await expect_shown_error(element, InvalidGraphError), "The graph is invalid.");
    });

    it("shows the error of a page without a graph, or with a message of another shape", async () => {
        assert.equal(
            await expect_shown_error(fill_page("null", "null"), new Error("the page has no graph")),
            "Internal error.",
        );
        await expect_shown_error(
            fill_page(page_message(to_wire(fixture_graph("points"))), "[]"),
            new Error('the placement of the page isn\'t {"message": ..., "buffers": [<base64>, ...]}'),
        );
        assert.deepEqual(events, []);
    });

    it("takes the base path of the page's downloads, and shows the error of one of another type", async () => {
        const graph_message = page_message(to_wire(fixture_graph("points")));
        fill_page(graph_message, "null", undefined, '"figures/umap"');
        await show_page();
        assert.deepEqual(events, [drawn_event(fixture_graph("points"))]);
        events.length = 0;
        await expect_shown_error(
            fill_page(graph_message, "null", undefined, "7"),
            new Error("the base path of the page isn't a string or null: 7"),
        );
        assert.deepEqual(events, []);
    });

    it("titles a page without a title by its figure's title as plain text, or else by default", async () => {
        const page_document = page_globals["document"] as { title: string };
        const titles: string[] = [];
        for (const figure_title of ["<b>Cells</b> &amp; genes<br>(UMAP)", null, " <br> "]) {
            const graph = fixture_graph("points");
            graph.data.figure_title = figure_title;
            fill_page(page_message(to_wire(graph)), "null");
            page_document.title = "";
            await show_page();
            titles.push(page_document.title);
        }
        assert.deepEqual(titles, ["Cells & genes (UMAP)", "SomeGraphs graph", "SomeGraphs graph"]);

        fill_page(page_message(to_wire(fixture_graph("points"))), "null");
        page_document.title = "Given";
        await show_page();
        assert.equal(page_document.title, "Given");

        page_document.title = "";
        await expect_shown_error(fill_page("null", "null"), new Error("the page has no graph"));
        assert.equal(page_document.title, "SomeGraphs graph");
    });

    it("fails without the element of the graph", async () => {
        await assert.rejects(show_page(), new Error(`the page has no element #${GRAPH_ELEMENT_ID}`));
    });
});
