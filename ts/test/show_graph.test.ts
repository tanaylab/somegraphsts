import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { FontLoadError, load_fonts } from "../src/render/bundled_fonts.ts";
import type { PlotlyFigure, PlotlyObject, Range, Size } from "../src/render/common.ts";
import {
    type DrawnGraph,
    figure_datarevision,
    graph_to_figure,
    graph_to_labeled_figure,
    type GraphToFigureOptions,
    point_labels_annotations,
} from "../src/render/graphs.ts";
import { place_heatmap } from "../src/render/heatmap_placement.ts";
import { place_point_labels } from "../src/render/label_placement.ts";
import type { PointLabelsPlacer } from "../src/render/scatters.ts";
import {
    type PlotlyLibrary,
    show_error,
    show_graph,
    show_graph_placing_labels,
    type ShowOptions,
} from "../src/render/show_graph.ts";
import { set_text_measurer, text_width } from "../src/render/text_widths.ts";
import {
    BundledFont,
    FontConfiguration,
    type GraphSizes,
    HeatmapGraph,
    MaybePixelSize,
    NamedPalette,
    PixelSize,
    PointsGraph,
} from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { create_stub_element, stub_computed_style, StubNode } from "./dom_stubs.ts";
import { json_sizes } from "./figure_comparison.ts";
import {
    BROKEN_FAMILY,
    fetch_event,
    font_events,
    install_font_stubs,
    LATO_BYTES,
    LATO_FACES_BYTES,
    remove_font_stubs,
    STUB_FONT_SET,
} from "./font_stubs.ts";
import { read_graph_input, read_graph_placement, read_invalid_fixture, wire_case_value } from "./parity_fixtures.ts";
import { type FacesPaths, harfbuzz_text_width, LATO_FONTS } from "./text_measurer.ts";

// A call of the stub Plotly: its name and its arguments.
type PlotlyCall = readonly [string, ...unknown[]];

// A figure which Plotly's react draws.
type ReactFigure = Parameters<PlotlyLibrary["react"]>[1];

// The error of getting the sizes of a shown graph which a later call replaced.
const REPLACED_SIZES_ERROR = new InvalidGraphError(
    null,
    "can't get the sizes of a shown graph which another show replaced",
);

// The figure of a graph at the client size of its element, with the other options of `graph_to_figure`.
function element_figure(graph: DrawnGraph, size: Size, options: GraphToFigureOptions = {}): PlotlyFigure {
    return graph_to_figure(graph, { ...options, size: new PixelSize(size) }).figure;
}

// The keys of the configuration of a figure which `show_graph` adds for its download button.
const DOWNLOAD_CONFIG_KEYS = ["modeBarButtonsToRemove", "modeBarButtonsToAdd"];

// A copy of a figure which a stub Plotly is given, without the configuration of its download button, after checking
// it: it replaces Plotly's download button by its own. The button is the same object in every figure which the stub
// Plotly is given, so it is recorded in the stub's `download_buttons`.
function recorded_figure<T extends ReactFigure>(figure: T, download_buttons: unknown[]): T {
    const config = figure.config ?? {};
    assert.deepEqual(config["modeBarButtonsToRemove"], ["toImage"]);
    const buttons = config["modeBarButtonsToAdd"] as readonly PlotlyObject[];
    assert.equal(buttons.length, 1);
    const button = buttons[0] as PlotlyObject;
    assert.equal(button["name"], "download");
    assert.equal(button["title"], "Download plot");
    if (!download_buttons.includes(button)) {
        download_buttons.push(button);
    }
    assert.equal(download_buttons.length, 1);
    const recorded_config = Object.fromEntries(
        Object.entries(config).filter(([key]) => !DOWNLOAD_CONFIG_KEYS.includes(key)),
    );
    return structuredClone({ ...figure, config: recorded_config });
}

// A stub Plotly, which records its calls, with a copy of each figure as it was given (see `recorded_figure`). As
// Plotly, it keeps the traces and the layout it shows in the element, which are the objects it was given. It keeps the
// user's view (see `StubElement`) only through a react of the same `uirevision`: it gives each axis the range which the
// user changed, and each trace the visibility which the user changed, by its `uid`. Any other draw forgets the user's
// view.
function stub_plotly(calls: PlotlyCall[]): PlotlyLibrary {
    const show_figure = (element: HTMLElement, figure: ReactFigure, is_reacting: boolean): void => {
        const stub_element = element as unknown as StubElement;
        if (is_reacting && figure.layout["uirevision"] === stub_element.layout["uirevision"]) {
            for (const [axis, range] of stub_element.user_ranges) {
                Object.assign(figure.layout[axis] as PlotlyObject, { range: [...range], autorange: false });
            }
            for (const trace of figure.data) {
                const uid = trace["uid"] as string;
                if (stub_element.user_visibles.has(uid)) {
                    trace["visible"] = stub_element.user_visibles.get(uid);
                }
            }
        } else {
            stub_element.user_ranges.clear();
            stub_element.user_visibles.clear();
        }
        stub_element.data = figure.data;
        stub_element.layout = figure.layout;
    };
    const download_buttons: unknown[] = [];
    return {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        newPlot: (element: HTMLElement, figure: PlotlyFigure) => {
            calls.push(["newPlot", recorded_figure(figure, download_buttons)]);
            show_figure(element, figure, false);
            return Promise.resolve();
        },
        react: (element: HTMLElement, figure: ReactFigure) => {
            calls.push(["react", recorded_figure(figure, download_buttons)]);
            show_figure(element, figure, true);
            return Promise.resolve();
        },
        purge: () => {
            calls.push(["purge"]);
        },
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        toImage: () => Promise.reject(new Error("the stub Plotly exports no images")),
        Fx: {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
            loneHover: (item: PlotlyObject, options: PlotlyObject) => {
                calls.push(["loneHover", item, options]);
            },
            // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
            loneUnhover: (container: Element) => {
                calls.push(["loneUnhover", container]);
            },
        },
    };
}

// The handler of a Plotly event.
type Handler = (event: unknown) => void;

// A stub part of a figure which Plotly drew: its inline style, and its handler of a press of the mouse (`null` for a
// part which Plotly disabled).
class StubPart {
    readonly style = { pointerEvents: "" };
    onmousedown: (() => void) | null = () => undefined;
}

// A subplot which Plotly computed (internal to Plotly): its axes, and the name of the subplot it is drawn over, if it
// is of an axis which overlays another (else `undefined`).
interface StubPlot {
    readonly xaxis: PlotlyObject;
    readonly yaxis: PlotlyObject;
    readonly mainplot: string | undefined;
}

// The axes of a subplot which Plotly computed for a lone subplot.
const LONE_PLOT: StubPlot = { xaxis: {}, yaxis: {}, mainplot: undefined };

// A stub subplot of a figure which Plotly drew: its name, the subplot which Plotly computed, and its drag boxes (in
// a `.draglayer > g` whose class is the name): that of its plot area (its `.nsewdrag`, if any), and the others (of its
// axes and its corners).
class StubSubplot {
    readonly name: string;
    readonly plot: StubPlot;
    readonly plot_area: StubPart | null;
    readonly other_drag_boxes: readonly StubPart[];

    constructor(name: string, plot: StubPlot, plot_area: StubPart | null, other_drag_boxes: readonly StubPart[]) {
        this.name = name;
        this.plot = plot;
        this.plot_area = plot_area;
        this.other_drag_boxes = other_drag_boxes;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    getAttribute(attribute: string): string | null {
        return attribute === "class" ? this.name : null;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    querySelectorAll(selector: string): readonly StubPart[] {
        switch (selector) {
            case ".drag:not(.nsewdrag)":
                return this.other_drag_boxes;
            case ".drag":
                return [...(this.plot_area === null ? [] : [this.plot_area]), ...this.other_drag_boxes];
            default:
                throw new Error(`no drag boxes of the stub subplot by: ${selector}`);
        }
    }
}

// Show the drag boxes of some subplots in a stub element, with the subplots which Plotly computed for them.
function show_subplots(element: StubElement, subplots: readonly StubSubplot[]): void {
    element.subplots = subplots;
    Object.assign(element, {
        _fullLayout: { _plots: Object.fromEntries(subplots.map((subplot) => [subplot.name, subplot.plot])) },
    });
}

// A stub of an SVG element which a shown graph adds to the figure Plotly drew: its namespace, its tag and its classes.
class StubAddedElement {
    readonly namespace: string;
    readonly tag: string;
    readonly classes: string[] = [];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly classList = {
        add: (name: string): void => {
            this.classes.push(name);
        },
        contains: (name: string): boolean => this.classes.includes(name),
    };

    constructor(namespace: string, tag: string) {
        this.namespace = namespace;
        this.tag = tag;
    }
}

// A stub of Plotly's layer of the hover labels: the element after it (the layer of a shown graph's labels, once added),
// and its document, which creates that element.
class StubHoverLayer {
    readonly selector = "g.hoverlayer";
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    nextElementSibling: StubAddedElement | null = null;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly ownerDocument = {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
        createElementNS: (namespace: string, tag: string): StubAddedElement => new StubAddedElement(namespace, tag),
    };

    after(element: StubAddedElement): void {
        this.nextElementSibling = element;
    }
}

// A stub element of a page: its client size and position, the parts of the figure Plotly drew in it (each named by its
// selector), its subplots, the traces and the layout Plotly shows in it, the user's view (the range of each axis which
// the user changed, and the visibility of each trace which the user changed, by its `uid`), and the handlers of
// Plotly's events. It holds the nodes of an error box as a stub node does.
class StubElement extends StubNode {
    // The inline style of the element: the parts which an error box sets, and the visibility which a draw sets.
    override readonly style = { position: "", isolation: "", visibility: "" };
    client_width: number;
    client_height: number;
    subplots: readonly StubSubplot[] = [];
    data: PlotlyObject[] = [];
    layout: PlotlyObject = {};
    readonly user_ranges = new Map<string, readonly [number, number]>();
    readonly user_visibles = new Map<string, unknown>();
    readonly handlers = new Map<string, Handler[]>();
    readonly hover_layer = new StubHoverLayer();
    readonly parts = new Map<string, { readonly selector: string }>([
        ["g.hoverlayer", this.hover_layer],
        ["svg.main-svg", { selector: "svg.main-svg" }],
    ]);

    constructor(width: number, height: number) {
        super("div");
        this.client_width = width;
        this.client_height = height;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    get clientWidth(): number {
        return this.client_width;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    get clientHeight(): number {
        return this.client_height;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly offsetLeft = 7;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientLeft = 3;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly offsetTop = 15;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    readonly clientTop = 5;

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    querySelector(selector: string): unknown {
        return this.parts.get(selector) ?? null;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    querySelectorAll(selector: string): readonly unknown[] {
        return selector === ".draglayer > g" ? this.subplots : [];
    }

    on(event_name: string, handler: Handler): void {
        this.handlers.set(event_name, [...(this.handlers.get(event_name) ?? []), handler]);
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    removeListener(event_name: string, handler: Handler): void {
        this.handlers.set(
            event_name,
            (this.handlers.get(event_name) ?? []).filter((listed) => listed !== handler),
        );
    }

    // Call the handlers of a Plotly event.
    emit(event_name: string, event: unknown): void {
        for (const handler of this.handlers.get(event_name) ?? []) {
            handler(event);
        }
    }

    // The element, as the DOM type.
    get element(): HTMLElement {
        return this as unknown as HTMLElement;
    }
}

// The stub `ResizeObserver`s, which the tests trigger.
const observers: StubResizeObserver[] = [];

// A stub `ResizeObserver`.
class StubResizeObserver {
    readonly callback: () => void;
    observed: unknown = null;

    constructor(callback: () => void) {
        this.callback = callback;
        observers.push(this);
    }

    observe(element: unknown): void {
        this.observed = element;
    }

    disconnect(): void {
        this.observed = null;
    }

    // Report a resize of the observed element, if any.
    trigger(): void {
        if (this.observed !== null) {
            this.callback();
        }
    }
}

// The requested animation frames, by their request's number.
const frames = new Map<number, () => void>();
let n_frame_requests = 0;

// Run the requested animation frames.
function run_frames(): void {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) {
        callback();
    }
}

// The globals of a page which `show_graph` uses.
const page_globals = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
    observers.length = 0;
    frames.clear();
    page_globals["ResizeObserver"] = StubResizeObserver;
    page_globals["requestAnimationFrame"] = (callback: () => void) => {
        n_frame_requests += 1;
        frames.set(n_frame_requests, callback);
        return n_frame_requests;
    };
    page_globals["cancelAnimationFrame"] = (request: number) => {
        frames.delete(request);
    };
    page_globals["document"] = { fonts: STUB_FONT_SET, createElement: create_stub_element };
    page_globals["getComputedStyle"] = stub_computed_style;
    install_font_stubs();
});

afterEach(() => {
    for (const name of [
        "ResizeObserver",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "Plotly",
        "document",
        "getComputedStyle",
    ]) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the globals of a page.
        delete page_globals[name];
    }
    remove_font_stubs();
});

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// The only stub `ResizeObserver`.
function the_observer(): StubResizeObserver {
    assert.equal(observers.length, 1);
    return observers[0] as StubResizeObserver;
}

// Expect the calls of the stub Plotly to be a single react, of the built `figure` with the `annotations`. A label
// update reacts with the figure as it was built, never with what Plotly shows.
function assert_annotations_react(
    calls: readonly PlotlyCall[],
    figure: PlotlyFigure,
    annotations: readonly PlotlyObject[],
): void {
    assert.deepEqual(calls, [["react", { ...figure, layout: { ...figure.layout, annotations } }]]);
}

// Wait until the promises of the draws so far settle, and what follows them is done.
async function settled(): Promise<void> {
    await new Promise((resolve) => {
        setImmediate(resolve);
    });
}

describe("show_graph", () => {
    it("draws the figure at the element's client size", async () => {
        const calls: PlotlyCall[] = [];
        const graph = fixture_graph("points");
        const element = new StubElement(640, 480);
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        assert.deepEqual(calls, [["newPlot", element_figure(graph, { width: 640, height: 480 })]]);
        assert.equal(the_observer().observed, element);
    });

    it("leaves the drags to the plot areas, after every draw, except where Plotly disabled them", async () => {
        const element = new StubElement(640, 480);
        // A lone subplot, which an axis of names on its far side overlays (and matches).
        const lone_axes = { xaxis: {}, yaxis: {} };
        const plot_area = new StubPart();
        const axis_drag_box = new StubPart();
        const corner = new StubPart();
        const disabled = new StubPart();
        disabled.style.pointerEvents = "all";
        disabled.onmousedown = null;
        const names_plot_area = new StubPart();
        const names_drag_box = new StubPart();
        show_subplots(element, [
            new StubSubplot("xy", { ...lone_axes, mainplot: undefined }, plot_area, [axis_drag_box, corner, disabled]),
            new StubSubplot(
                "xy2",
                { xaxis: lone_axes.xaxis, yaxis: { overlaying: "y", matches: "y" }, mainplot: "xy" },
                names_plot_area,
                [names_drag_box],
            ),
        ]);
        await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly([]) });
        const pointer_events = (): string[] =>
            [plot_area, axis_drag_box, corner, disabled, names_plot_area, names_drag_box].map(
                (drag_box) => drag_box.style.pointerEvents,
            );
        assert.deepEqual(pointer_events(), ["", "none", "none", "all", "", "none"]);
        axis_drag_box.style.pointerEvents = "";
        element.emit("plotly_relayout", { "xaxis.range": [0, 1] });
        assert.deepEqual(pointer_events(), ["", "none", "none", "all", "", "none"]);
    });

    it("leaves the drags of a twin axis to the axis it overlays, except where Plotly disabled them", async () => {
        const element = new StubElement(640, 480);
        const x_axis = {};
        const twin_plot_area = new StubPart();
        const twin_drag_box = new StubPart();
        const disabled_drag_box = new StubPart();
        disabled_drag_box.style.pointerEvents = "all";
        disabled_drag_box.onmousedown = null;
        show_subplots(element, [
            new StubSubplot("xy", { xaxis: x_axis, yaxis: {}, mainplot: undefined }, null, []),
            new StubSubplot("xy2", { xaxis: x_axis, yaxis: { overlaying: "y" }, mainplot: "xy" }, twin_plot_area, [
                twin_drag_box,
                disabled_drag_box,
            ]),
        ]);
        await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly([]) });
        assert.deepEqual(
            [twin_plot_area, twin_drag_box, disabled_drag_box].map((drag_box) => drag_box.style.pointerEvents),
            ["none", "none", "all"],
        );
    });

    it("fails on drag boxes of a subplot which Plotly didn't compute", async () => {
        const element = new StubElement(640, 480);
        element.subplots = [new StubSubplot("xy", LONE_PLOT, null, [])];
        await assert.rejects(
            show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly([]) }),
            new Error("no Plotly subplot of the drag boxes of: xy"),
        );
    });

    it("keeps a twin axis at the range of the axis it overlays, in one draw, and draws nothing if it is", async () => {
        const calls: PlotlyCall[] = [];
        const graph = fixture_graph("distribution.histogram.vertical.log10");
        const element = new StubElement(640, 480);
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        const figure = element_figure(graph, { width: 640, height: 480 });
        assert.deepEqual(calls, [["newPlot", figure]]);
        const twin_layout = figure.layout["yaxis2"] as PlotlyObject;
        assert.equal(twin_layout["overlaying"], "y");
        // A drag of an end of the hidden linear axis moves it alone, and a zoom moves both axes.
        const [low, high] = twin_layout["range"] as readonly [number, number];
        const gestures: readonly (readonly [string, readonly string[], readonly [number, number]])[] = [
            ["a drag", ["yaxis"], [low, high + 1]],
            ["a zoom", ["yaxis", "yaxis2"], [low + 0.1, high - 0.1]],
        ];
        for (const [gesture, axes, range] of gestures) {
            const n_calls: number = calls.length;
            for (const axis of axes) {
                (element.layout[axis] as PlotlyObject)["range"] = [...range];
                element.user_ranges.set(axis, range);
            }
            element.emit("plotly_relayout", { "yaxis.range": [...range] });
            await settled();
            assert.deepEqual(
                calls.slice(n_calls),
                [["react", { ...figure, layout: { ...figure.layout, yaxis2: { ...twin_layout, range: [...range] } } }]],
                gesture,
            );
            element.emit("plotly_relayout", { "xaxis.range": [0, 1] });
            await settled();
            assert.equal(calls.length, n_calls + 1, gesture);
        }
    });

    it("draws with the global Plotly by default, and fails without it", async () => {
        const graph = fixture_graph("points");
        const element = new StubElement(640, 480);
        await assert.rejects(
            show_graph(element.element, graph),
            new Error("can't show a graph without plotly.js: no plotly option, and no global Plotly"),
        );
        const calls: PlotlyCall[] = [];
        page_globals["Plotly"] = stub_plotly(calls);
        await show_graph(element.element, graph);
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot"],
        );
    });

    it("propagates an invalid graph's error, before loading its fonts", async () => {
        const calls: PlotlyCall[] = [];
        const graph = wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit"));
        assert.ok(graph instanceof PointsGraph);
        graph.configuration.figure.fonts = [LATO_FONTS.regular];
        await assert.rejects(
            show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly(calls) }),
            InvalidGraphError,
        );
        assert.deepEqual(calls, []);
        assert.deepEqual(font_events, []);
    });

    it("draws the figure again at most once per animation frame, when the client size changes", async () => {
        const calls: PlotlyCall[] = [];
        const graph = fixture_graph("points.continuous.log2.legend.width");
        const element = new StubElement(640, 480);
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        const observer = the_observer();
        observer.trigger();
        run_frames();
        assert.equal(calls.length, 1);
        for (const height of [500, 510, 520]) {
            element.client_height = height;
            observer.trigger();
        }
        assert.equal(frames.size, 1);
        run_frames();
        const figure = element_figure(graph, { width: 640, height: 520 });
        assert.deepEqual(calls.slice(1), [["react", figure]]);
        assert.deepEqual([figure.layout["width"], figure.layout["height"]], [900, 520]);
    });

    it("stops when closed", async () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        const shown = await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
        const observer = the_observer();
        element.client_width = 700;
        observer.trigger();
        shown.close();
        assert.equal(frames.size, 0);
        observer.trigger();
        run_frames();
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot", "purge"],
        );
        assert.throws(
            () => {
                shown.close();
            },
            new InvalidGraphError(null, "can't close a shown graph twice"),
        );
    });

    it("draws a graph shown next by the same plotly.js over the shown one, if it keeps the user's view", async () => {
        const calls: PlotlyCall[] = [];
        const plotly = stub_plotly(calls);
        const element = new StubElement(640, 480);
        const graph = fixture_graph("points");
        const shown = await show_graph(element.element, graph, { plotly });
        const [observer] = observers;
        const next_graph = fixture_graph("points") as PointsGraph;
        next_graph.configuration.x_axis.title = "An X title";
        const next_shown = await show_graph(element.element, next_graph, { plotly });
        assert.deepEqual(calls, [
            ["newPlot", element_figure(graph, { width: 640, height: 480 })],
            ["react", element_figure(next_graph, { width: 640, height: 480 })],
        ]);
        assert.equal(observer?.observed, null);
        assert.equal(observers[1]?.observed, element);
        assert.throws(
            () => {
                shown.close();
            },
            new InvalidGraphError(null, "can't close a shown graph which another show replaced"),
        );
        assert.throws(() => shown.sizes, REPLACED_SIZES_ERROR);
        next_shown.close();
        assert.deepEqual(calls.slice(2), [["purge"]]);
    });

    it("draws a graph shown next by another plotly.js after removing the shown one", async () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
        await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot", "purge", "newPlot"],
        );
    });

    it("draws a graph shown next fresh, after removing the shown one, if its data or its ranges differ", async () => {
        const name = "points.continuous.log10.legend";
        // Each edit of the shown graph, and whether the graph shown next keeps the user's view.
        const edits: readonly (readonly [(graph: PointsGraph) => void, boolean])[] = [
            [
                (graph) => {
                    graph.data.figure_title = "A title";
                },
                false,
            ],
            [
                (graph) => {
                    graph.configuration.x_axis.scale.percent = true;
                },
                false,
            ],
            [
                (graph) => {
                    graph.configuration.y_axis.scale.minimum = -10;
                },
                false,
            ],
            [
                (graph) => {
                    graph.configuration.x_axis.title = "An X title";
                },
                true,
            ],
            [
                (graph) => {
                    graph.configuration.points.colors.palette = new NamedPalette({ name: "Blues" });
                },
                true,
            ],
        ];
        for (const [edit, is_view_kept] of edits) {
            const calls: PlotlyCall[] = [];
            const plotly = stub_plotly(calls);
            const element = new StubElement(640, 480);
            const shown = await show_graph(element.element, fixture_graph(name), { plotly });
            const next_graph = fixture_graph(name) as PointsGraph;
            edit(next_graph);
            await show_graph(element.element, next_graph, { plotly });
            const next_figure = element_figure(next_graph, { width: 640, height: 480 });
            assert.deepEqual(
                calls.slice(1),
                is_view_kept ? [["react", next_figure]] : [["purge"], ["newPlot", next_figure]],
            );
            assert.throws(
                () => {
                    shown.close();
                },
                new InvalidGraphError(null, "can't close a shown graph which another show replaced"),
            );
        }
    });

    it("draws a graph shown next fresh after an edit of the scales of free axes of the same scale", async () => {
        // A points graph with the same scale, whose axes are free, so Plotly autoranges them.
        const same_scale_graph = (): PointsGraph => {
            const graph = new PointsGraph({ data: { x: { vector: [1, 10, 100] }, y: { vector: [1, 2, 3] } } });
            graph.configuration.same_scale = true;
            return graph;
        };
        const calls: PlotlyCall[] = [];
        const plotly = stub_plotly(calls);
        const element = new StubElement(640, 480);
        await show_graph(element.element, same_scale_graph(), { plotly });
        // The same scale requires the same `percent` of both axes.
        const next_graph = same_scale_graph();
        next_graph.configuration.x_axis.scale.percent = true;
        next_graph.configuration.y_axis.scale.percent = true;
        await show_graph(element.element, next_graph, { plotly });
        const next_figure = element_figure(next_graph, { width: 640, height: 480 });
        for (const axis of ["xaxis", "yaxis"]) {
            const axis_layout = next_figure.layout[axis] as PlotlyObject;
            assert.deepEqual([axis_layout["range"] ?? null, axis_layout["autorange"]], [null, true], axis);
        }
        assert.deepEqual(calls.slice(1), [["purge"], ["newPlot", next_figure]]);
    });

    it("keeps the uirevision of the shown figure on a resize, also when the ranges depend on the size", async () => {
        const calls: PlotlyCall[] = [];
        const name = "heatmap.gaps";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        const element = new StubElement(640, 480);
        await show_graph(element.element, graph, { plotly: stub_plotly(calls), placement });
        const uirevision = element_figure(graph, { width: 640, height: 480 }, { placement }).layout["uirevision"];
        element.client_width = 800;
        the_observer().trigger();
        run_frames();
        const resized_figure = element_figure(graph, { width: 800, height: 480 }, { placement });
        assert.notEqual(resized_figure.layout["uirevision"], uirevision);
        assert.deepEqual(calls.slice(1), [
            ["react", { ...resized_figure, layout: { ...resized_figure.layout, uirevision } }],
        ]);
    });

    it("gives Plotly a copy of each object it may change, with the shared template and data arrays", async () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        const graph = fixture_graph("points.labels");
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        const drawn_layout = element.layout;
        const drawn_trace = element.data[0] as PlotlyObject;
        const drawn_x_axis = drawn_layout["xaxis"] as PlotlyObject;
        const [low, high] = drawn_x_axis["range"] as readonly [number, number];
        // A zoom, which Plotly writes into the layout it was given.
        drawn_x_axis["range"] = [low, (low + high) / 2];
        element.user_ranges.set("xaxis", [low, (low + high) / 2]);
        element.emit("plotly_relayout", { "xaxis.range": [low, (low + high) / 2] });
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot", "react"],
        );
        const [, reacted] = calls[1] as readonly [string, PlotlyFigure];
        assert.deepEqual((reacted.layout["xaxis"] as PlotlyObject)["range"], [low, high]);
        assert.notEqual(element.layout, drawn_layout);
        assert.notEqual(element.layout["xaxis"], drawn_x_axis);
        assert.notEqual(element.layout["annotations"], drawn_layout["annotations"]);
        assert.equal(element.layout["template"], drawn_layout["template"]);
        const trace = element.data[0] as PlotlyObject;
        assert.notEqual(trace, drawn_trace);
        assert.notEqual(trace["marker"], drawn_trace["marker"]);
        assert.equal(trace["x"], drawn_trace["x"]);
        assert.equal(trace["customdata"], drawn_trace["customdata"]);
    });

    it("gives Plotly the same ticks of the layout when it places the labels again", async () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        // A color bar with log ticks, which the layout holds.
        const graph = fixture_graph("points.continuous.log10.legend") as PointsGraph;
        graph.data.points.entities.names = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
        graph.data.points.label_directions = Array.from({ length: 11 }, () => "UpDirection" as const);
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        const drawn_colorbar = (element.layout["coloraxis"] as PlotlyObject)["colorbar"] as PlotlyObject;
        const drawn_ticks_values = drawn_colorbar["tickvals"];
        const drawn_ticks_labels = drawn_colorbar["ticktext"];
        assert.ok(Array.isArray(drawn_ticks_values));
        assert.ok(Array.isArray(drawn_ticks_labels));
        const drawn_x_axis = element.layout["xaxis"] as PlotlyObject;
        const [low, high] = drawn_x_axis["range"] as readonly [number, number];
        drawn_x_axis["range"] = [low, (low + high) / 2];
        element.user_ranges.set("xaxis", [low, (low + high) / 2]);
        element.emit("plotly_relayout", { "xaxis.range": [low, (low + high) / 2] });
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot", "react"],
        );
        const colorbar = (element.layout["coloraxis"] as PlotlyObject)["colorbar"] as PlotlyObject;
        assert.notEqual(colorbar, drawn_colorbar);
        assert.equal(colorbar["tickvals"], drawn_ticks_values);
        assert.equal(colorbar["ticktext"], drawn_ticks_labels);
    });

    it("keeps the datarevision of its arrays when it places the labels again, and after a resize", async () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        const graph = fixture_graph("points.labels");
        await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        const [, drawn] = calls[0] as readonly [string, PlotlyFigure];
        const drawn_x_axis = element.layout["xaxis"] as PlotlyObject;
        const [low, high] = drawn_x_axis["range"] as readonly [number, number];
        drawn_x_axis["range"] = [low, (low + high) / 2];
        element.user_ranges.set("xaxis", [low, (low + high) / 2]);
        element.emit("plotly_relayout", { "xaxis.range": [low, (low + high) / 2] });
        await settled();
        element.client_width = 800;
        the_observer().trigger();
        run_frames();
        await settled();
        const figures = calls.map(([, figure]) => figure as PlotlyFigure);
        // The resized figure places the line of the y axis for the whole x range, so it is moved again for the zoom.
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot", "react", "react", "react"],
        );
        const [, labeled] = figures as [PlotlyFigure, PlotlyFigure];
        assert.notDeepEqual(labeled.layout["annotations"], drawn.layout["annotations"]);
        assert.equal(labeled.layout["datarevision"], drawn.layout["datarevision"]);
        for (const figure of figures) {
            assert.equal(figure_datarevision(figure), figure.layout["datarevision"]);
        }
    });

    it("renders a snapshot of the graph, without a change while the fonts load or a heatmap is placed", async () => {
        for (const name of ["points.labels", "heatmap.annotations.dendogram"]) {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            const graph = fixture_graph(name);
            const placement = graph instanceof HeatmapGraph ? { placement: await place_heatmap(graph) } : {};
            const figure = element_figure(graph, { width: 640, height: 480 }, placement);
            const shown = show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            graph.data.figure_title = "Another title";
            graph.configuration.figure.background_color = "#eeeeee";
            await shown;
            assert.deepEqual(calls, [["newPlot", figure]], name);
        }
    });

    describe("with errors", () => {
        // A graph which can't be drawn.
        function invalid_graph(): DrawnGraph {
            return wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit")) as DrawnGraph;
        }

        // The error which showing a graph in an element throws.
        async function thrown_error(element: StubElement, graph: DrawnGraph, options: ShowOptions): Promise<unknown> {
            try {
                await show_graph(element.element, graph, options);
            } catch (error) {
                return error;
            }
            assert.fail("showing the graph didn't fail");
        }

        // The text of each line of the error box which a node holds.
        function box_lines(box: StubNode | undefined): string[] {
            return (box?.children ?? []).map((child) => child.textContent);
        }

        // The inline style of a node.
        function style_of(node: StubNode | undefined): string {
            return node?.attributes.get("style") ?? "";
        }

        // A stub Plotly which records its calls, and fails to draw.
        function failing_plotly(calls: PlotlyCall[]): PlotlyLibrary {
            return {
                ...stub_plotly(calls),
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: () => {
                    calls.push(["newPlot"]);
                    return Promise.reject(new Error("can't draw"));
                },
            };
        }

        it("shows the error in the element, and throws it, and a graph shown next removes it", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            element.textContent = "the element's text";
            const error = await thrown_error(element, invalid_graph(), { plotly: stub_plotly(calls) });
            assert.ok(error instanceof InvalidGraphError && error.path !== null);
            assert.equal(element.children.length, 1);
            assert.deepEqual(box_lines(element.children[0]), [
                "This graph can't be drawn",
                "The graph is invalid.",
                `Field: ${error.path}`,
                error.message,
            ]);
            assert.deepEqual(calls, []);
            const graph = fixture_graph("points");
            const shown = await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            assert.deepEqual(element.children, []);
            assert.deepEqual(calls, [["newPlot", element_figure(graph, { width: 640, height: 480 })]]);
            shown.close();
        });

        it("refuses a given length of the size, shows the error in the element, and throws it", async () => {
            const cases = [
                [{ width: 300 }, "width", 300],
                [new MaybePixelSize({ height: 200 }), "height", 200],
            ] as const;
            for (const [size, dimension, length] of cases) {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                const error = await thrown_error(element, fixture_graph("points"), {
                    plotly: stub_plotly(calls),
                    size,
                });
                assert.ok(error instanceof InvalidGraphError);
                assert.equal(
                    error.message,
                    `can't specify the ${dimension} of the size of a shown graph: ${String(length)}\n` +
                        "(it is laid out at each size of its element)",
                );
                assert.equal(element.children.length, 1);
                assert.deepEqual(calls, []);
            }
        });

        it("keeps the shown graph, dimmed under the error box, until a graph shown next replaces it", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            const graph = fixture_graph("points");
            const shown = await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const error = await thrown_error(element, invalid_graph(), { plotly: stub_plotly(calls) });
            assert.ok(error instanceof InvalidGraphError && error.path !== null);
            assert.equal(element.children.length, 1);
            const layer = element.children[0];
            assert.match(style_of(layer), /^position: absolute; inset: 0; z-index: 2147483647; /);
            assert.match(style_of(layer), / background-color: color-mix\(in srgb, Canvas 70%, transparent\);$/);
            assert.deepEqual(box_lines(layer?.children[0]).slice(1, 3), [
                "The graph is invalid.",
                `Field: ${error.path}`,
            ]);
            assert.deepEqual(element.style, { position: "relative", isolation: "isolate", visibility: "" });

            // The graph under the box still follows the element's size.
            const [observer] = observers;
            element.client_height = 500;
            observer?.trigger();
            run_frames();
            assert.deepEqual(calls, [
                ["newPlot", element_figure(graph, { width: 640, height: 480 })],
                ["react", element_figure(graph, { width: 640, height: 500 })],
            ]);

            const next_graph = fixture_graph("points.continuous.log2.legend.width");
            const next_shown = await show_graph(element.element, next_graph, { plotly: stub_plotly(calls) });
            assert.deepEqual(calls.slice(2), [
                ["purge"],
                ["newPlot", element_figure(next_graph, { width: 640, height: 500 })],
            ]);
            assert.deepEqual(element.children, []);
            assert.deepEqual(element.style, { position: "", isolation: "", visibility: "" });
            assert.equal(observer?.observed, null);
            assert.equal(observers[1]?.observed, element);
            assert.throws(
                () => {
                    shown.close();
                },
                new InvalidGraphError(null, "can't close a shown graph which another show replaced"),
            );
            next_shown.close();
            assert.deepEqual(calls.slice(4), [["purge"]]);
        });

        it("keeps a positioned element's position, and closing the graph under the box removes the box", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            element.style.position = "absolute";
            element.style.isolation = "auto";
            const shown = await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
            show_error(element.element, new Error("the error of a host"));
            assert.deepEqual(element.style, { position: "absolute", isolation: "isolate", visibility: "" });
            assert.deepEqual(box_lines(element.children[0]?.children[0]), [
                "This graph can't be drawn",
                "Internal error.",
                "the error of a host",
            ]);
            shown.close();
            assert.deepEqual(element.children, []);
            assert.deepEqual(element.style, { position: "absolute", isolation: "auto", visibility: "" });
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "purge"],
            );
        });

        it("closes a graph which Plotly fails to draw, and shows the error alone", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            const shown = await show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
            const error = await thrown_error(element, fixture_graph("points"), { plotly: failing_plotly(calls) });
            assert.deepEqual(error, new Error("can't draw"));
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "purge", "newPlot", "purge"],
            );
            assert.deepEqual(box_lines(element.children[0]), [
                "This graph can't be drawn",
                "Internal error.",
                "can't draw",
            ]);
            assert.deepEqual(element.style, { position: "", isolation: "", visibility: "" });
            assert.deepEqual(
                observers.map((observer) => observer.observed),
                [null, null],
            );
            assert.throws(
                () => {
                    shown.close();
                },
                new InvalidGraphError(null, "can't close a shown graph which another show replaced"),
            );
        });

        it("closes a graph which Plotly fails to draw over the shown one, and shows the error alone", async () => {
            const calls: PlotlyCall[] = [];
            const plotly: PlotlyLibrary = {
                ...stub_plotly(calls),
                react: () => {
                    calls.push(["react"]);
                    return Promise.reject(new Error("can't draw"));
                },
            };
            const element = new StubElement(640, 480);
            const shown = await show_graph(element.element, fixture_graph("points"), { plotly });
            const error = await thrown_error(element, fixture_graph("points"), { plotly });
            assert.deepEqual(error, new Error("can't draw"));
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react", "purge"],
            );
            assert.deepEqual(box_lines(element.children[0]), [
                "This graph can't be drawn",
                "Internal error.",
                "can't draw",
            ]);
            assert.deepEqual(
                observers.map((observer) => observer.observed),
                [null, null],
            );
            assert.throws(
                () => {
                    shown.close();
                },
                new InvalidGraphError(null, "can't close a shown graph which another show replaced"),
            );
            await show_graph(element.element, fixture_graph("points"), { plotly });
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react", "purge", "newPlot"],
            );
        });

        describe("of overlapping calls on an element", () => {
            // A font whose fetch waits until the test settles it.
            const HELD_FONT = new BundledFont({
                family: "Held Font",
                url: "https://fonts.example/held.woff2",
                integrity: LATO_FONTS.regular.integrity,
            });

            // The error of closing a shown graph which a later call replaced.
            const REPLACED_ERROR = new InvalidGraphError(null, "can't close a shown graph which another show replaced");

            // A fetch which waits until the test settles it: with the font's bytes, or with a failure.
            interface HeldFetch {
                readonly resolve: () => void;
                readonly reject: () => void;
            }

            // Make each `fetch` wait until the test settles it.
            function hold_fetch(): HeldFetch {
                let resolve_fetch: (response: Response) => void = () => undefined;
                let reject_fetch: (error: Error) => void = () => undefined;
                const response = new Promise<Response>((resolve, reject) => {
                    resolve_fetch = resolve;
                    reject_fetch = reject;
                });
                globalThis.fetch = () => response;
                return {
                    resolve: () => {
                        resolve_fetch(new Response(LATO_BYTES));
                    },
                    reject: () => {
                        reject_fetch(new TypeError("fetch failed"));
                    },
                };
            }

            // A held font of another family, which the page doesn't hold when the held font is loaded.
            const OTHER_HELD_FONT = new BundledFont({
                family: "Other Held Font",
                url: "https://fonts.example/other_held.woff2",
                integrity: LATO_FONTS.regular.integrity,
            });

            // A points graph which bundles a held font.
            function held_font_graph(font: BundledFont = HELD_FONT): DrawnGraph {
                const graph = fixture_graph("points");
                graph.configuration.figure.fonts = [font];
                return graph;
            }

            it("changes nothing for an earlier call which fails after a later one succeeds, and throws", async () => {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                const held = hold_fetch();
                const earlier = show_graph(element.element, held_font_graph(), { plotly: stub_plotly(calls) });
                const graph = fixture_graph("points.continuous.log2.legend.width");
                const later = await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
                held.reject();
                await assert.rejects(
                    earlier,
                    new FontLoadError(`can't fetch the font: ${HELD_FONT.url}\nTypeError: fetch failed`),
                );
                assert.deepEqual(calls, [["newPlot", element_figure(graph, { width: 640, height: 480 })]]);
                assert.deepEqual(element.children, []);
                assert.deepEqual(element.style, { position: "", isolation: "", visibility: "" });
                later.close();
                assert.deepEqual(calls.slice(1), [["purge"]]);
            });

            it("draws nothing for an earlier call which succeeds after a later one succeeds", async () => {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                const held = hold_fetch();
                const earlier = show_graph(element.element, held_font_graph(), { plotly: stub_plotly(calls) });
                const graph = fixture_graph("points.continuous.log2.legend.width");
                const later = await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
                held.resolve();
                const earlier_shown = await earlier;
                assert.deepEqual(calls, [["newPlot", element_figure(graph, { width: 640, height: 480 })]]);
                assert.deepEqual(element.children, []);
                assert.throws(() => {
                    earlier_shown.close();
                }, REPLACED_ERROR);
                assert.throws(() => earlier_shown.sizes, REPLACED_SIZES_ERROR);
                later.close();
                assert.deepEqual(calls.slice(1), [["purge"]]);
            });

            it("draws nothing for an earlier call which succeeds after a later one fails", async () => {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                const held = hold_fetch();
                const earlier = show_graph(element.element, held_font_graph(), { plotly: stub_plotly(calls) });
                await assert.rejects(
                    show_graph(element.element, invalid_graph(), { plotly: stub_plotly(calls) }),
                    InvalidGraphError,
                );
                held.resolve();
                const earlier_shown = await earlier;
                assert.deepEqual(calls, []);
                assert.equal(element.children.length, 1);
                assert.deepEqual(box_lines(element.children[0]).slice(0, 2), [
                    "This graph can't be drawn",
                    "The graph is invalid.",
                ]);
                assert.throws(() => {
                    earlier_shown.close();
                }, REPLACED_ERROR);
            });

            it("replaces a host's error box by a call which started before it, and finishes after it", async () => {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                const held = hold_fetch();
                const showing = show_graph(element.element, held_font_graph(), { plotly: stub_plotly(calls) });
                show_error(element.element, new Error("the error of a host"));
                assert.equal(box_lines(element.children[0])[2], "the error of a host");
                held.resolve();
                const shown = await showing;
                assert.equal(element.children.length, 0);
                assert.deepEqual(
                    calls.map(([name]) => name),
                    ["newPlot"],
                );

                const failing_held = hold_fetch();
                const failing = show_graph(element.element, held_font_graph(OTHER_HELD_FONT), {
                    plotly: stub_plotly(calls),
                });
                show_error(element.element, new Error("another error of a host"));
                failing_held.reject();
                await assert.rejects(failing, FontLoadError);
                assert.equal(element.children.length, 1);
                assert.deepEqual(box_lines(element.children[0]?.children[0]).slice(1, 2), [
                    "A font of the graph can't be loaded.",
                ]);
                shown.close();
                assert.deepEqual(element.children, []);
            });
        });

        it("fails with what Plotly throws when it is called, as an error, and shows it", async () => {
            const calls: PlotlyCall[] = [];
            const plotly: PlotlyLibrary = {
                ...stub_plotly(calls),
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: () => {
                    // eslint-disable-next-line @typescript-eslint/only-throw-error -- Plotly may throw any value.
                    throw "can't draw";
                },
            };
            const element = new StubElement(640, 480);
            const error = await thrown_error(element, fixture_graph("points"), { plotly });
            assert.deepEqual(error, new Error("can't draw"));
            assert.deepEqual(box_lines(element.children[0]), [
                "This graph can't be drawn",
                "Internal error.",
                "can't draw",
            ]);
        });

        it("fails a draw which waits for a pending draw with what Plotly rejects it with, as an error", async () => {
            const calls: PlotlyCall[] = [];
            let release_first = (): void => undefined;
            const held = new Promise<void>((resolve) => {
                release_first = resolve;
            });
            const stub = stub_plotly(calls);
            const plotly: PlotlyLibrary = {
                ...stub,
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: async (plot_element: HTMLElement, figure: PlotlyFigure) => {
                    const drawn = stub.newPlot(plot_element, figure);
                    await held;
                    return drawn;
                },
                react: () => {
                    calls.push(["react"]);
                    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- any value.
                    return Promise.reject("can't draw");
                },
            };
            const element = new StubElement(640, 480);
            const first = show_graph(element.element, fixture_graph("points"), { plotly });
            await settled();
            // The same plotly.js and the same view, so the graph shown next is drawn over the first, once it is drawn.
            const next = thrown_error(element, fixture_graph("points"), { plotly });
            await settled();
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot"],
            );
            release_first();
            await first;
            assert.deepEqual(await next, new Error("can't draw"));
            await settled();
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react", "purge"],
            );
            assert.deepEqual(box_lines(element.children[0]), [
                "This graph can't be drawn",
                "Internal error.",
                "can't draw",
            ]);
        });
    });

    describe("of a graph with the same scale, drawn fresh", () => {
        // The ranges which Plotly shows on the autoranged axes of `points.same_scale` in a 640 x 480 element. It
        // lengthens the x axis, which moves the line of the y axis (at x = 0) into the plot.
        const LENGTHENED_RANGES: Readonly<Record<string, readonly [number, number]>> = {
            xaxis: [-12.5, 112.5],
            yaxis: [0, 100],
        };

        // A stub Plotly (see `stub_plotly`) which records the inline visibility of the element at each draw. It gives
        // each autoranged axis its range of the `ranges` (if any), as Plotly does. Its draws fail if they are given.
        function drawing_plotly(
            calls: PlotlyCall[],
            visibilities: string[],
            ranges: Readonly<Record<string, readonly [number, number]>>,
            failing: { readonly is_new_plot_failing?: boolean; readonly is_react_failing?: boolean } = {},
        ): PlotlyLibrary {
            const plotly = stub_plotly(calls);
            const draw = async (
                name: string,
                is_failing: boolean,
                element: HTMLElement,
                plotly_draw: () => Promise<unknown>,
            ): Promise<void> => {
                const stub_element = element as unknown as StubElement;
                visibilities.push(stub_element.style.visibility);
                if (is_failing) {
                    calls.push([name]);
                    throw new Error("can't draw");
                }
                await plotly_draw();
                for (const [axis, range] of Object.entries(ranges)) {
                    const axis_layout = stub_element.layout[axis] as PlotlyObject;
                    if (axis_layout["autorange"] === true) {
                        axis_layout["range"] = [...range];
                    }
                }
            };
            return {
                ...plotly,
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: (element: HTMLElement, figure: PlotlyFigure) =>
                    draw("newPlot", failing.is_new_plot_failing ?? false, element, () =>
                        plotly.newPlot(element, figure),
                    ),
                react: (element: HTMLElement, figure: ReactFigure) =>
                    draw("react", failing.is_react_failing ?? false, element, () => plotly.react(element, figure)),
            };
        }

        // The title of the error box which an element shows, if any.
        function box_title(element: StubElement): string | undefined {
            return element.children[0]?.children[0]?.textContent;
        }

        it("hides the element while it draws a graph with axis lines in the plot, until it redraws it", async () => {
            const calls: PlotlyCall[] = [];
            const visibilities: string[] = [];
            const element = new StubElement(640, 480);
            element.style.visibility = "visible";
            await show_graph(element.element, fixture_graph("points.same_scale"), {
                plotly: drawing_plotly(calls, visibilities, LENGTHENED_RANGES),
            });
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react"],
            );
            assert.deepEqual(visibilities, ["hidden", "hidden"]);
            assert.equal(element.style.visibility, "visible");
            assert.equal(((calls[1]?.[1] as PlotlyFigure).layout["yaxis"] as PlotlyObject)["position"], 0.1);
        });

        it("hides the element only while it draws fresh a graph with the same scale, which it may redraw", async () => {
            for (const [name, ranges, expected_visibilities] of [
                // Plotly keeps the ranges, so nothing is drawn again.
                ["points.same_scale", {}, ["hidden"]],
                // Without the same scale, the element isn't hidden.
                ["points.position.zero", {}, [""]],
                ["points.labels", {}, [""]],
            ] as const) {
                const calls: PlotlyCall[] = [];
                const visibilities: string[] = [];
                const element = new StubElement(640, 480);
                await show_graph(element.element, fixture_graph(name), {
                    plotly: drawing_plotly(calls, visibilities, ranges),
                });
                assert.deepEqual(visibilities, expected_visibilities, name);
                assert.equal(element.style.visibility, "", name);
            }
            // A graph shown next which keeps the user's view is drawn over the shown one, so the element isn't hidden.
            const calls: PlotlyCall[] = [];
            const visibilities: string[] = [];
            const element = new StubElement(640, 480);
            const plotly = drawing_plotly(calls, visibilities, LENGTHENED_RANGES);
            await show_graph(element.element, fixture_graph("points.same_scale"), { plotly });
            await show_graph(element.element, fixture_graph("points.same_scale"), { plotly });
            await settled();
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react", "react", "react"],
            );
            assert.deepEqual(visibilities, ["hidden", "hidden", "", ""]);
        });

        it("shows the element again, with the error box, when Plotly fails to draw the graph fresh", async () => {
            const calls: PlotlyCall[] = [];
            const visibilities: string[] = [];
            const element = new StubElement(640, 480);
            const plotly = drawing_plotly(calls, visibilities, LENGTHENED_RANGES, { is_new_plot_failing: true });
            await assert.rejects(show_graph(element.element, fixture_graph("points.same_scale"), { plotly }), {
                message: "can't draw",
            });
            await settled();
            assert.deepEqual(visibilities, ["hidden"]);
            assert.equal(element.style.visibility, "");
            assert.equal(box_title(element), "This graph can't be drawn");
        });

        it("shows the element again, with the error box, when Plotly fails to draw the graph again", async () => {
            const calls: PlotlyCall[] = [];
            const visibilities: string[] = [];
            const element = new StubElement(640, 480);
            const plotly = drawing_plotly(calls, visibilities, LENGTHENED_RANGES, { is_react_failing: true });
            await assert.rejects(show_graph(element.element, fixture_graph("points.same_scale"), { plotly }), {
                message: "can't draw",
            });
            await settled();
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "react", "purge"],
            );
            assert.deepEqual(visibilities, ["hidden", "hidden"]);
            assert.equal(element.style.visibility, "");
            assert.equal(box_title(element), "This graph can't be drawn");
        });

        it("keeps the element hidden until a graph shown next while it is drawn is drawn too", async () => {
            const calls: PlotlyCall[] = [];
            const visibilities: string[] = [];
            const element = new StubElement(640, 480);
            const first_plotly = drawing_plotly(calls, visibilities, LENGTHENED_RANGES);
            let release_first = (): void => undefined;
            const held = new Promise<void>((resolve) => {
                release_first = resolve;
            });
            const first = show_graph(element.element, fixture_graph("points.same_scale"), {
                plotly: {
                    ...first_plotly,
                    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                    newPlot: async (plot_element: HTMLElement, figure: PlotlyFigure) => {
                        const drawn = first_plotly.newPlot(plot_element, figure);
                        await held;
                        return drawn;
                    },
                },
            });
            await settled();
            assert.deepEqual(visibilities, ["hidden"]);
            // Another plotly.js, so the graph shown next is drawn fresh, once the first draw is done.
            const next = show_graph(element.element, fixture_graph("points.same_scale"), {
                plotly: drawing_plotly(calls, visibilities, LENGTHENED_RANGES),
            });
            await settled();
            release_first();
            await first;
            assert.equal(element.style.visibility, "hidden");
            await next;
            await settled();
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot", "purge", "newPlot", "react"],
            );
            assert.deepEqual(visibilities, ["hidden", "hidden", "hidden"]);
            assert.equal(element.style.visibility, "");
        });
    });

    describe("of a graph which bundles fonts", () => {
        // The bytes of a font which the tests give.
        const GIVEN_BYTES = new Uint8Array([1, 2, 3]);

        // A font whose bytes the tests give, with their integrity.
        const GIVEN_FONT = new BundledFont({
            family: "Given Font",
            url: "https://fonts.example/given.woff2",
            integrity: `sha256-${createHash("sha256").update(GIVEN_BYTES).digest("base64")}`,
        });

        // A points graph which bundles fonts.
        function fonts_graph(fonts: readonly BundledFont[]): PointsGraph {
            const graph = fixture_graph("points");
            assert.ok(graph instanceof PointsGraph);
            graph.configuration.figure.fonts = [...fonts];
            return graph;
        }

        // A stub Plotly which records its calls, and also records drawing a figure as a font event.
        function recording_plotly(calls: PlotlyCall[]): PlotlyLibrary {
            const plotly = stub_plotly(calls);
            return {
                ...plotly,
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: (element, figure) => {
                    font_events.push("newPlot");
                    return plotly.newPlot(element, figure);
                },
            };
        }

        // Expect showing a graph which bundles a font to fail with an error, drawing nothing and adding no font.
        async function expect_font_error(
            font: BundledFont,
            error: Error,
            fonts?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>,
        ): Promise<void> {
            const calls: PlotlyCall[] = [];
            const options = { plotly: stub_plotly(calls), ...(fonts === undefined ? {} : { fonts }) };
            await assert.rejects(show_graph(new StubElement(640, 480).element, fonts_graph([font]), options), error);
            assert.deepEqual(calls, []);
            assert.ok(!font_events.some((event) => event.startsWith("add ")));
        }

        it("loads the fonts into the page before drawing: from given bytes, or fetched", async () => {
            const calls: PlotlyCall[] = [];
            const graph = fonts_graph([LATO_FONTS.regular, GIVEN_FONT]);
            await show_graph(new StubElement(640, 480).element, graph, {
                plotly: recording_plotly(calls),
                fonts: new Map([[GIVEN_FONT.url, GIVEN_BYTES]]),
            });
            const is_ordered = (event: string): boolean => event.startsWith("add ") || event === "newPlot";
            assert.deepEqual(
                font_events.filter((event) => !is_ordered(event)).sort(),
                [
                    fetch_event(LATO_FONTS.regular.url),
                    `face Lato (normal normal) of ${String(LATO_BYTES.length)} bytes`,
                    "face Given Font (normal normal) of 3 bytes",
                    "load Lato",
                    "load Given Font",
                ].sort(),
            );
            // Each face is added once it is loaded, and all of them before the drawing.
            const ordered_events = font_events.filter(is_ordered);
            assert.deepEqual(ordered_events.slice(0, -1).sort(), ["add Given Font", "add Lato"]);
            assert.equal(ordered_events.at(-1), "newPlot");
            assert.deepEqual(calls, [["newPlot", element_figure(graph, { width: 640, height: 480 })]]);
        });

        it("loads only the faces which the texts use, each with its weight and style", async () => {
            // The events of making the faces of the fonts, sorted.
            const face_events = (): string[] => font_events.filter((event) => event.startsWith("face ")).sort();
            // The event of making a face of Lato, with its weight and style.
            const lato_event = (descriptors: string, face: keyof FacesPaths): string =>
                `face Lato (${descriptors}) of ${String(LATO_FACES_BYTES[face].length)} bytes`;
            const graph = fonts_graph(Object.values(LATO_FONTS));
            await show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) });
            assert.deepEqual(face_events(), [
                lato_event("bold normal", "bold"),
                lato_event("normal normal", "regular"),
            ]);

            // The figure's title isn't shown (the graph has none), but its face is still used. It is the only face
            // which the page doesn't hold already.
            font_events.length = 0;
            assert.equal(graph.data.figure_title, null);
            graph.configuration.figure.title_font.is_italic = true;
            await show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) });
            assert.deepEqual(face_events(), [lato_event("bold italic", "bold_italic")]);
        });

        it("loads each face into the page once, also for graphs shown at once", async () => {
            const graph = fonts_graph([LATO_FONTS.regular]);
            await Promise.all([
                show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) }),
                show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) }),
            ]);
            await show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) });
            assert.deepEqual(
                font_events.filter((event) => !event.startsWith("load ")),
                [
                    fetch_event(LATO_FONTS.regular.url),
                    `face Lato (normal normal) of ${String(LATO_BYTES.length)} bytes`,
                    "add Lato",
                ],
            );
        });

        it("loads a face again after it failed to load", async () => {
            globalThis.fetch = () => Promise.resolve(new Response("not found", { status: 404 }));
            await expect_font_error(
                LATO_FONTS.regular,
                new FontLoadError(`can't fetch the font: ${LATO_FONTS.regular.url}\nits status is 404`),
            );
            install_font_stubs();
            await show_graph(new StubElement(640, 480).element, fonts_graph([LATO_FONTS.regular]), {
                plotly: stub_plotly([]),
            });
            assert.ok(font_events.includes("add Lato"));
        });

        it("fails, drawing nothing, if the page loaded a face of the font from another URL", async () => {
            const element = new StubElement(640, 480);
            const calls: PlotlyCall[] = [];
            await show_graph(element.element, fonts_graph([LATO_FONTS.regular]), { plotly: stub_plotly(calls) });
            // The family's name is compared ignoring case.
            const other_font = new BundledFont({
                family: "lato",
                url: GIVEN_FONT.url,
                integrity: GIVEN_FONT.integrity,
            });
            await assert.rejects(
                show_graph(element.element, fonts_graph([other_font]), {
                    plotly: stub_plotly(calls),
                    fonts: new Map([[other_font.url, GIVEN_BYTES]]),
                }),
                new FontLoadError(
                    `can't load the font: ${other_font.url}\n` +
                        "the page loaded the regular face of the font family: lato\n" +
                        `from: ${LATO_FONTS.regular.url}`,
                ),
            );
            assert.deepEqual(
                calls.map(([name]) => name),
                ["newPlot"],
            );
        });

        it("replaces a face whose font changed, if asked to, removing the old face first", async () => {
            await load_fonts([LATO_FONTS.regular], undefined);
            const other_font = new BundledFont({
                family: "lato",
                url: GIVEN_FONT.url,
                integrity: GIVEN_FONT.integrity,
            });
            font_events.length = 0;
            await load_fonts([other_font], new Map([[other_font.url, GIVEN_BYTES]]), true);
            assert.deepEqual(font_events, [
                "delete Lato",
                "face lato (normal normal) of 3 bytes",
                "load lato",
                "add lato",
            ]);
            font_events.length = 0;
            await load_fonts([other_font], undefined, true);
            assert.deepEqual(font_events, []);
        });

        it("fails, drawing nothing, if a font can't be fetched or loaded, or its given bytes are wrong", async () => {
            const missing_font = new BundledFont({
                family: "Missing Font",
                url: "https://fonts.example/missing.woff2",
                integrity: LATO_FONTS.regular.integrity,
            });
            await expect_font_error(
                missing_font,
                new FontLoadError(`can't fetch the font: ${missing_font.url}\nTypeError: fetch failed`),
            );
            const broken_font = new BundledFont({
                family: BROKEN_FAMILY,
                url: GIVEN_FONT.url,
                integrity: GIVEN_FONT.integrity,
            });
            await expect_font_error(
                broken_font,
                new FontLoadError(`can't load the font: ${broken_font.url}\nSyntaxError: not a font`),
                new Map([[broken_font.url, GIVEN_BYTES]]),
            );
            await expect_font_error(
                GIVEN_FONT,
                new FontLoadError(
                    `can't load the font: ${GIVEN_FONT.url}\n` +
                        `its bytes aren't of the integrity: ${GIVEN_FONT.integrity}`,
                ),
                new Map([[GIVEN_FONT.url, new Uint8Array([1])]]),
            );
            globalThis.fetch = () => Promise.resolve(new Response("not found", { status: 404 }));
            await expect_font_error(
                LATO_FONTS.regular,
                new FontLoadError(`can't fetch the font: ${LATO_FONTS.regular.url}\nits status is 404`),
            );
        });

        it("forgets the widths measured so far when it loads fonts, and only then", async () => {
            let n_measured = 0;
            set_text_measurer((text, font, font_family) => {
                n_measured += 1;
                return harfbuzz_text_width(text, font, font_family);
            });
            try {
                // Measure a probe, and count its measurements after showing a graph.
                const probe_font = new FontConfiguration();
                const probe_measurements = async (graph: PointsGraph): Promise<number> => {
                    text_width("probe", probe_font, "sans-serif");
                    await show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly([]) });
                    const n_measured_before = n_measured;
                    text_width("probe", probe_font, "sans-serif");
                    return n_measured - n_measured_before;
                };
                assert.equal(await probe_measurements(fonts_graph([])), 0);
                assert.equal(await probe_measurements(fonts_graph([LATO_FONTS.regular])), 1);
                // The page holds the face already, so the widths are kept.
                assert.equal(await probe_measurements(fonts_graph([LATO_FONTS.regular])), 0);
            } finally {
                set_text_measurer(harfbuzz_text_width);
            }
        });
    });

    describe("of points with labels", () => {
        // A points graph whose legend shows a trace per category, with labels of points of both categories: "Bar" (B
        // and H), and "Foo" (A, C, E, I and K).
        function labeled_categories_graph(): PointsGraph {
            const graph = fixture_graph("points.labels.categorical");
            assert.ok(graph instanceof PointsGraph);
            graph.configuration.points.colors.legend.show = true;
            const label_directions = [...(graph.data.points.label_directions ?? [])];
            label_directions[1] = "UpDirection";
            label_directions[7] = "UpDirection";
            graph.data.points.label_directions = label_directions;
            return graph;
        }

        // The (0-based) index of the trace of a category in a figure.
        function category_trace(figure: PlotlyFigure, category: string): number {
            const trace_index = figure.data.findIndex((trace) => trace["name"] === category);
            assert.notEqual(trace_index, -1);
            return trace_index;
        }

        // The (0-based) indices of the annotations of some labels in a figure.
        function labels_annotations(figure: PlotlyFigure, labels: readonly string[]): number[] {
            const annotations = figure.layout["annotations"] as readonly PlotlyObject[];
            return annotations.flatMap((annotation, index) =>
                labels.includes(annotation["text"] as string) ? [index] : [],
            );
        }

        // Change the visibility of a trace, as a click on the legend does.
        function restyle_trace(element: StubElement, trace_index: number, visible: unknown): void {
            const trace = element.data[trace_index] as PlotlyObject;
            trace["visible"] = visible;
            element.user_visibles.set(trace["uid"] as string, visible);
            element.emit("plotly_restyle", [{ visible: [visible] }, [trace_index]]);
        }

        // The annotations of a figure, with some of them shown or hidden.
        function visible_annotations(
            figure: PlotlyFigure,
            annotation_indices: readonly number[],
            is_visible: boolean,
        ): PlotlyObject[] {
            return (figure.layout["annotations"] as readonly PlotlyObject[]).map((annotation, annotation_index) =>
                annotation_indices.includes(annotation_index) ? { ...annotation, visible: is_visible } : annotation,
            );
        }

        it("shows the labels of a trace only while the trace is shown", async () => {
            const calls: PlotlyCall[] = [];
            const graph = labeled_categories_graph();
            const element = new StubElement(640, 480);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, { width: 640, height: 480 });
            const bar_trace = category_trace(figure, "Bar");
            const bar_annotations = labels_annotations(figure, ["B", "H"]);
            assert.equal(bar_annotations.length, 2);

            restyle_trace(element, bar_trace, "legendonly");
            assert_annotations_react(calls.slice(1), figure, visible_annotations(figure, bar_annotations, false));
            // Each draw is done before the next click (see `request_draw`).
            await settled();
            restyle_trace(element, bar_trace, false);
            assert.equal(calls.length, 2);
            restyle_trace(element, bar_trace, true);
            assert_annotations_react(calls.slice(2), figure, visible_annotations(figure, bar_annotations, true));
            restyle_trace(element, category_trace(figure, "Foo"), undefined);
            assert.equal(calls.length, 3);
            await settled();
            assert.equal(calls.length, 3);
        });

        it("hides the labels of a trace which Plotly keeps hidden when the figure is drawn again", async () => {
            const calls: PlotlyCall[] = [];
            const graph = labeled_categories_graph();
            const element = new StubElement(640, 480);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, { width: 700, height: 480 });
            const bar_trace = category_trace(figure, "Bar");
            restyle_trace(element, bar_trace, "legendonly");
            element.client_width = 700;
            the_observer().trigger();
            run_frames();
            await settled();
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react", "react", "react"],
            );
            assert.deepEqual(calls[2], ["react", figure]);
            const bar_annotations = labels_annotations(figure, ["B", "H"]);
            assert_annotations_react(calls.slice(3), figure, visible_annotations(figure, bar_annotations, false));
            assert.equal((element.data[bar_trace] as PlotlyObject)["visible"], "legendonly");
        });

        it("rejects an invalid visibility of a trace", async () => {
            const element = new StubElement(640, 480);
            await show_graph(element.element, labeled_categories_graph(), { plotly: stub_plotly([]) });
            assert.throws(() => {
                restyle_trace(element, 0, "maybe");
            }, new Error('invalid visible of a Plotly trace: "maybe"'));
        });

        it("stops following the legend and the axes' ranges when closed", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            (await show_graph(element.element, labeled_categories_graph(), { plotly: stub_plotly(calls) })).close();
            restyle_trace(element, 0, "legendonly");
            (element.layout["xaxis"] as PlotlyObject)["range"] = [1, 2];
            element.emit("plotly_relayout", { "xaxis.range": [1, 2] });
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "purge"],
            );
        });
    });

    describe("of points with labels, when the axes show other ranges", () => {
        const size: Size = { width: 640, height: 480 };
        const other_size: Size = { width: 700, height: 520 };

        // The graph of a fixture of points, whose figure's size is free unless it `is_fixed_size`.
        function points_graph(name: string, is_fixed_size = false): PointsGraph {
            const graph = fixture_graph(name);
            assert.ok(graph instanceof PointsGraph);
            if (!is_fixed_size) {
                graph.configuration.figure.size.width = null;
                graph.configuration.figure.size.height = null;
            }
            return graph;
        }

        // The range of an axis of a figure.
        function figure_range(figure: PlotlyFigure, axis: string): readonly [number, number] {
            return (figure.layout[axis] as PlotlyObject)["range"] as readonly [number, number];
        }

        // The middle half of a range.
        function middle_half([low, high]: readonly [number, number]): readonly [number, number] {
            const quarter = (high - low) / 4;
            return [low + quarter, high - quarter];
        }

        // The (scaled) range of a range of a Plotly axis.
        function scaled_range([minimum, maximum]: readonly [number, number]): Range {
            return { minimum, maximum };
        }

        // Show other ranges on some axes, as a zoom, a pan or a reset does: Plotly changes them in the layout which it
        // shows in the element, keeps them as the user's view, and then emits the `event` of the relayout.
        function relayout_ranges(
            element: StubElement,
            ranges: Readonly<Record<string, readonly [number, number]>>,
            event: PlotlyObject,
        ): void {
            for (const [axis, range] of Object.entries(ranges)) {
                (element.layout[axis] as PlotlyObject)["range"] = [...range];
                element.user_ranges.set(axis, range);
            }
            element.emit("plotly_relayout", event);
        }

        // Zoom into the middle half of both axes, as a drag of a box does.
        function zoom_middle(element: StubElement, figure: PlotlyFigure): readonly [Range, Range] {
            const xs = middle_half(figure_range(figure, "xaxis"));
            const ys = middle_half(figure_range(figure, "yaxis"));
            relayout_ranges(
                element,
                { xaxis: xs, yaxis: ys },
                { "xaxis.range[0]": xs[0], "xaxis.range[1]": xs[1], "yaxis.range[0]": ys[0], "yaxis.range[1]": ys[1] },
            );
            return [scaled_range(xs), scaled_range(ys)];
        }

        // A `figure` whose lines of some axes are moved to their `position_per_axis`, as Plotly shows them once a zoom
        // or a pan changes the range of the other axis. A line is at the edge of the plot (0 or 1) while its value of
        // the other axis is outside the range shown.
        function with_line_positions(figure: PlotlyFigure, position_per_axis: Record<string, number>): PlotlyFigure {
            const layout = { ...figure.layout };
            for (const [axis, position] of Object.entries(position_per_axis)) {
                layout[axis] = { ...(layout[axis] as PlotlyObject), position };
            }
            return { ...figure, layout };
        }

        // A `resized` figure whose zoomed `axes` keep their ranges in the `shown` figure, as a resize draws it. So
        // Plotly keeps the user's ranges.
        function with_kept_ranges(resized: PlotlyFigure, shown: PlotlyFigure, axes: readonly string[]): PlotlyFigure {
            const layout = { ...resized.layout };
            for (const axis of axes) {
                layout[axis] = { ...(layout[axis] as PlotlyObject), range: [...figure_range(shown, axis)] };
            }
            const kept = { ...resized, layout };
            layout["datarevision"] = figure_datarevision(kept);
            return kept;
        }

        // The annotations of a `shown` figure of a graph, with its labels placed afresh for a size of its figure and
        // the (scaled) ranges which its axes show (`null` for those of the figure).
        function fresh_annotations(
            graph: PointsGraph,
            figure_size: Size,
            shown_ranges: readonly [Range | null, Range | null],
            shown: ReactFigure,
        ): PlotlyObject[] {
            return point_labels_annotations(
                graph,
                { size: new PixelSize(figure_size) },
                { shown_ranges, placed: null, trace_per_label_annotation: new Map() },
                shown.layout["annotations"] as readonly PlotlyObject[],
            );
        }

        // The number of placements of labels which `counting_place` made so far.
        let n_counted_placements = 0;

        // Place labels as `place_point_labels` does, and count the placement.
        const counting_place: PointLabelsPlacer = (inputs) => {
            n_counted_placements += 1;
            return place_point_labels(inputs);
        };

        // Show a graph in an element, with the stub Plotly, placing its labels by `counting_place`. The graph is drawn
        // (and its labels are placed) at once, before the promise of the shown graph resolves.
        function show_counted(element: StubElement, graph: PointsGraph, calls: PlotlyCall[]): void {
            void show_graph_placing_labels(element.element, graph, { plotly: stub_plotly(calls) }, counting_place);
        }

        // The result of an action, and the number of placements of labels it made.
        function counting_placements<Result>(action: () => Result): readonly [Result, number] {
            const n_placements_before = n_counted_placements;
            const result = action();
            return [result, n_counted_placements - n_placements_before];
        }

        // The names of the attributes whose values differ between the annotations of a `shown` figure and other
        // `annotations`, sorted.
        function changed_fields(shown: ReactFigure, annotations: readonly PlotlyObject[]): string[] {
            const shown_annotations = shown.layout["annotations"] as readonly PlotlyObject[];
            assert.equal(annotations.length, shown_annotations.length);
            const fields = new Set<string>();
            annotations.forEach((annotation, annotation_index) => {
                const shown_annotation = shown_annotations[annotation_index] as PlotlyObject;
                for (const field of new Set([...Object.keys(annotation), ...Object.keys(shown_annotation)])) {
                    if (!isDeepStrictEqual(annotation[field], shown_annotation[field])) {
                        fields.add(field);
                    }
                }
            });
            return [...fields].sort();
        }

        it("places the labels again for the ranges which a zoom or a pan shows", async () => {
            for (const [name, fields] of [
                ["points.labels", ["ax", "ay"]],
                ["points.labels.!line", ["xshift", "yshift"]],
            ] as const) {
                const calls: PlotlyCall[] = [];
                const graph = points_graph(name);
                const element = new StubElement(size.width, size.height);
                const [, n_shown_placements] = counting_placements(() => {
                    show_counted(element, graph, calls);
                });
                assert.equal(n_shown_placements, 1);
                await settled();
                const figure = element_figure(graph, size);

                const [[xs_range, ys_range], n_zoomed_placements] = counting_placements(() =>
                    zoom_middle(element, figure),
                );
                assert.equal(n_zoomed_placements, 1);
                // The zoom hides the minimums of both axes, so both lines move to the edges of the plot.
                const edged = with_line_positions(figure, { xaxis: 0, yaxis: 0 });
                const zoomed_annotations = fresh_annotations(graph, size, [xs_range, ys_range], figure);
                assert_annotations_react(calls.slice(1), edged, zoomed_annotations);
                assert.deepEqual(changed_fields(figure, zoomed_annotations), fields);

                await settled();
                const zoomed = { ...figure, layout: { ...figure.layout, annotations: zoomed_annotations } };
                const span = xs_range.maximum - xs_range.minimum;
                const panned_xs = [xs_range.minimum + span / 2, xs_range.maximum + span / 2] as const;
                const [, n_panned_placements] = counting_placements(() => {
                    relayout_ranges(element, { xaxis: panned_xs }, { "xaxis.range": [...panned_xs] });
                });
                assert.equal(n_panned_placements, 1);
                assert_annotations_react(
                    calls.slice(2),
                    edged,
                    fresh_annotations(graph, size, [scaled_range(panned_xs), ys_range], zoomed),
                );
            }
        });

        it("places no labels for a relayout which changes no range", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            show_counted(element, graph, calls);
            await settled();
            const figure = element_figure(graph, size);
            zoom_middle(element, figure);
            const [, n_placements] = counting_placements(() => {
                element.emit("plotly_relayout", { "annotations[0].ax": 5, "annotations[0].visible": false });
                element.emit("plotly_relayout", { dragmode: "pan" });
                element.emit("plotly_relayout", { "xaxis.range": (element.layout["xaxis"] as PlotlyObject)["range"] });
            });
            assert.equal(n_placements, 0);
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react"],
            );
        });

        it("draws nothing again when the labels placed again keep their offsets", () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            let n_placements = 0;
            // Place each label at the same offsets, whatever the ranges.
            const fixed_place: PointLabelsPlacer = (inputs) => {
                n_placements += 1;
                const n_labels = inputs.standoff_per_label.length;
                return [new Array<number>(n_labels).fill(10), new Array<number>(n_labels).fill(-10)];
            };
            void show_graph_placing_labels(element.element, graph, { plotly: stub_plotly(calls) }, fixed_place);
            zoom_middle(element, element_figure(graph, size));
            assert.equal(n_placements, 2);
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot"],
            );
        });

        it("places the labels for the full ranges on a reset", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, size);
            zoom_middle(element, figure);
            await settled();
            relayout_ranges(
                element,
                { xaxis: figure_range(figure, "xaxis"), yaxis: figure_range(figure, "yaxis") },
                { "xaxis.autorange": true, "yaxis.autorange": true },
            );
            assert_annotations_react(calls.slice(2), figure, figure.layout["annotations"] as PlotlyObject[]);
        });

        it("places no labels when a resize keeps the data area", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels", true);
            const element = new StubElement(size.width, size.height);
            show_counted(element, graph, calls);
            await settled();
            element.client_width = other_size.width;
            element.client_height = other_size.height;
            the_observer().trigger();
            const [, n_placements] = counting_placements(run_frames);
            assert.equal(n_placements, 0);
            assert.deepEqual(calls.slice(1), [["react", element_figure(graph, other_size)]]);
        });

        it("places the labels again when a resize changes the data area", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            show_counted(element, graph, calls);
            await settled();
            element.client_width = other_size.width;
            the_observer().trigger();
            const [, n_placements] = counting_placements(run_frames);
            assert.equal(n_placements, 1);
            const resized_size = { width: other_size.width, height: size.height };
            assert.deepEqual(calls.slice(1), [["react", element_figure(graph, resized_size)]]);
        });

        it("places the labels for the ranges which Plotly keeps when a resize draws the figure again", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            show_counted(element, graph, calls);
            await settled();
            const figure = element_figure(graph, size);
            const xs = middle_half(figure_range(figure, "xaxis"));
            relayout_ranges(element, { xaxis: xs }, { "xaxis.range": [...xs] });
            await settled();
            element.client_width = other_size.width;
            element.client_height = other_size.height;
            the_observer().trigger();
            const [, n_placements] = counting_placements(run_frames);
            assert.equal(n_placements, 1);
            const built_figure = graph_to_labeled_figure(
                graph,
                { size: new PixelSize(other_size) },
                { shown_ranges: [scaled_range(xs), null], placed: null, trace_per_label_annotation: new Map() },
                new Map(),
            ).figure;
            const resized_figure = with_kept_ranges(built_figure, figure, ["xaxis"]);
            assert.deepEqual(calls.slice(2), [["react", resized_figure]]);
            assert.deepEqual((element.layout["xaxis"] as PlotlyObject)["range"], xs);
            // The resized figure places the line of the y axis for the whole x range, so it is moved again for the
            // zoom, which hides the minimum of the x axis.
            await settled();
            assert.deepEqual(calls.slice(3), [["react", with_line_positions(resized_figure, { yaxis: 0 })]]);

            const ys = middle_half(figure_range(resized_figure, "yaxis"));
            relayout_ranges(element, { yaxis: ys }, { "yaxis.range[0]": ys[0], "yaxis.range[1]": ys[1] });
            assert_annotations_react(
                calls.slice(4),
                with_line_positions(resized_figure, { xaxis: 0, yaxis: 0 }),
                fresh_annotations(graph, other_size, [scaled_range(xs), scaled_range(ys)], resized_figure),
            );
        });

        it("keeps the hover texts of the labels when it places them again", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            show_counted(element, graph, calls);
            await settled();
            // The hover text and the hover label of each annotation which Plotly shows.
            const shown_hovers = (): unknown[] =>
                (element.layout["annotations"] as readonly PlotlyObject[]).map((annotation) => [
                    annotation["hovertext"],
                    annotation["hoverlabel"],
                ]);
            const label_hovers = ["A", "C", "E", "I", "K"].map((name) => [name, { bgcolor: "#1f77b4" }]);
            assert.deepEqual(shown_hovers(), label_hovers);

            zoom_middle(element, element_figure(graph, size));
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react"],
            );
            assert.deepEqual(shown_hovers(), label_hovers);
            await settled();

            element.client_width = other_size.width;
            the_observer().trigger();
            const [, n_placements] = counting_placements(run_frames);
            assert.equal(n_placements, 1);
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react", "react"],
            );
            assert.deepEqual(shown_hovers(), label_hovers);
        });

        it("draws a graph without labels again with its figure, whose ranges Plotly keeps", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, size);
            const ys = middle_half(figure_range(figure, "yaxis"));
            relayout_ranges(element, { yaxis: ys }, { "yaxis.range[0]": ys[0], "yaxis.range[1]": ys[1] });
            // The zoom hides the minimum of the y axis, so the line of the x axis moves to the edge of the plot.
            assert.deepEqual(calls.slice(1), [["react", with_line_positions(figure, { xaxis: 0 })]]);
            await settled();
            element.client_width = other_size.width;
            the_observer().trigger();
            run_frames();
            await settled();
            const built_figure = element_figure(graph, { width: other_size.width, height: size.height });
            const resized_figure = with_kept_ranges(built_figure, figure, ["yaxis"]);
            assert.deepEqual(calls.slice(2), [
                ["react", resized_figure],
                ["react", with_line_positions(resized_figure, { xaxis: 0 })],
            ]);
            assert.deepEqual((element.layout["yaxis"] as PlotlyObject)["range"], ys);
        });

        it("places the labels for the ranges which Plotly keeps in a graph shown next", async () => {
            const calls: PlotlyCall[] = [];
            const plotly = stub_plotly(calls);
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly });
            const figure = element_figure(graph, size);
            const zoomed_ranges = zoom_middle(element, figure);
            const next_graph = points_graph("points.labels");
            next_graph.configuration.figure.font_family = "Arimo, sans-serif";
            await show_graph(element.element, next_graph, { plotly });
            await settled();
            const next_figure = element_figure(next_graph, size);
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react", "react", "react"],
            );
            assert.deepEqual(calls[2], ["react", next_figure]);
            // The zoom hides the minimums of both axes, so both lines move to the edges of the plot.
            assert_annotations_react(
                calls.slice(3),
                with_line_positions(next_figure, { xaxis: 0, yaxis: 0 }),
                fresh_annotations(next_graph, size, zoomed_ranges, next_figure),
            );

            const data_graph = points_graph("points.labels");
            data_graph.data.figure_title = "Another title";
            await show_graph(element.element, data_graph, { plotly });
            await settled();
            assert.deepEqual(calls.slice(4), [["purge"], ["newPlot", element_figure(data_graph, size)]]);
            assert.deepEqual(element.layout["xaxis"], element_figure(data_graph, size).layout["xaxis"]);
        });

        // A stub Plotly whose drawing calls (`newPlot` and `react`) are pending until `resolve_draws`. It records each
        // call (`purge` too) which starts while a drawing call is pending.
        function deferred_plotly(calls: PlotlyCall[]): {
            readonly plotly: PlotlyLibrary;
            readonly overlaps: string[];
            readonly resolve_draws: () => void;
        } {
            const stub = stub_plotly(calls);
            const pending: (() => void)[] = [];
            const overlaps: string[] = [];
            const record = (call_name: string): void => {
                if (pending.length > 0) {
                    overlaps.push(`${call_name} while ${String(pending.length)} pending`);
                }
            };
            const deferred = (call_name: string, draw: () => Promise<unknown>): Promise<unknown> => {
                record(call_name);
                void draw();
                return new Promise((resolve) => {
                    pending.push(() => {
                        resolve(undefined);
                    });
                });
            };
            return {
                plotly: {
                    ...stub,
                    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                    newPlot: (element, figure) => deferred("newPlot", () => stub.newPlot(element, figure)),
                    react: (element, figure) => deferred("react", () => stub.react(element, figure)),
                    purge: (element) => {
                        record("purge");
                        stub.purge(element);
                    },
                },
                overlaps,
                resolve_draws: () => {
                    for (const resolve of pending.splice(0)) {
                        resolve();
                    }
                },
            };
        }

        // What happens while the label update of a zoom is pending: another zoom, a click on the legend, a resize, or
        // a graph shown next.
        const OVERLAPPING_ACTIONS: readonly (readonly [
            string,
            (element: StubElement, plotly: PlotlyLibrary) => void,
        ])[] = [
            [
                "another zoom",
                (element) => {
                    const xs = (element.layout["xaxis"] as PlotlyObject)["range"] as readonly [number, number];
                    relayout_ranges(element, { xaxis: middle_half(xs) }, { "xaxis.range": [...middle_half(xs)] });
                },
            ],
            [
                "a click on the legend",
                (element) => {
                    const trace = element.data[0] as PlotlyObject;
                    trace["visible"] = "legendonly";
                    element.user_visibles.set(trace["uid"] as string, "legendonly");
                    element.emit("plotly_restyle", [{ visible: ["legendonly"] }, [0]]);
                },
            ],
            [
                "a resize",
                (element) => {
                    element.client_width = other_size.width;
                    the_observer().trigger();
                    run_frames();
                },
            ],
            [
                "a graph shown next",
                (element, plotly) => {
                    const next_graph = points_graph("points.labels");
                    next_graph.configuration.figure.background_color = "lightyellow";
                    void show_graph(element.element, next_graph, { plotly });
                },
            ],
        ];

        for (const [description, action] of OVERLAPPING_ACTIONS) {
            // Plotly may show the ranges of an earlier figure when a call starts while another is pending. The draw
            // which the action needs waits, and is done once the pending one is.
            it(`starts no Plotly call while another is pending, on ${description} after a zoom`, async () => {
                const calls: PlotlyCall[] = [];
                const { plotly, overlaps, resolve_draws } = deferred_plotly(calls);
                const graph = points_graph("points.labels");
                const element = new StubElement(size.width, size.height);
                const shown = show_graph(element.element, graph, { plotly });
                await settled();
                resolve_draws();
                await shown;
                zoom_middle(element, element_figure(graph, size));
                const drawn_names = (): string[] => calls.map(([call_name]) => call_name);
                assert.deepEqual(drawn_names(), ["newPlot", "react"]);
                action(element, plotly);
                await settled();
                assert.deepEqual(drawn_names(), ["newPlot", "react"]);
                for (let round = 0; round < 3; round += 1) {
                    await settled();
                    resolve_draws();
                }
                assert.ok(drawn_names().length > 2);
                assert.deepEqual(overlaps, []);
            });
        }

        it("keeps the line of an axis across the plot at its value of the other axis, or at the edge", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.position.zero");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, size);
            const x_axis = figure.layout["xaxis"] as PlotlyObject;
            assert.equal(x_axis["anchor"], "free");
            assert.equal(calls.length, 1);
            // The x axis is at the 0 of the y axis.
            const gestures: readonly (readonly [readonly [number, number], number])[] = [
                [[-10, 40], 0.2],
                [[10, 40], 0],
                [[-40, -10], 1],
                [figure_range(figure, "yaxis"), x_axis["position"] as number],
            ];
            for (const [ys, position] of gestures) {
                const n_calls: number = calls.length;
                relayout_ranges(element, { yaxis: ys }, { "yaxis.range": [...ys] });
                await settled();
                assert.equal(calls.length, n_calls + 1);
                const react_layout = (calls[n_calls] as PlotlyCall)[1] as PlotlyFigure;
                assert.equal((react_layout.layout["xaxis"] as PlotlyObject)["position"], position);
            }
            // A zoom of the x axis keeps the line of the x axis. It hides the 0 of the x axis, so the line of the y
            // axis moves to the edge of the plot.
            relayout_ranges(element, { xaxis: [20, 30] }, { "xaxis.range": [20, 30] });
            await settled();
            assert.equal(calls.length, 6);
            const zoomed_layout = ((calls[5] as PlotlyCall)[1] as PlotlyFigure).layout;
            assert.equal((zoomed_layout["xaxis"] as PlotlyObject)["position"], x_axis["position"]);
            assert.equal((zoomed_layout["yaxis"] as PlotlyObject)["position"], 0);
        });

        it("places the line of an axis along the domain which Plotly computed for the other axis", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.position.zero");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            // With the same scale, Plotly may shrink the domain of an axis, and keep it only in its computed layout.
            Object.assign(element, { _fullLayout: { yaxis: { domain: [0.5, 1] } } });
            relayout_ranges(element, { yaxis: [-10, 40] }, { "yaxis.range": [-10, 40] });
            await settled();
            assert.equal(calls.length, 2);
            assert.equal(
                (((calls[1] as PlotlyCall)[1] as PlotlyFigure).layout["xaxis"] as PlotlyObject)["position"],
                0.6,
            );
        });

        it("draws once, with the latest ranges, for several zooms while a draw is pending", async () => {
            const calls: PlotlyCall[] = [];
            const { plotly, overlaps, resolve_draws } = deferred_plotly(calls);
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            const shown = show_graph(element.element, graph, { plotly });
            await settled();
            resolve_draws();
            await shown;
            const figure = element_figure(graph, size);
            let xs = figure_range(figure, "xaxis");
            zoom_middle(element, figure);
            assert.equal(calls.length, 2);
            for (let zoom = 0; zoom < 3; zoom += 1) {
                xs = middle_half(xs);
                relayout_ranges(element, { xaxis: xs }, { "xaxis.range": [...xs] });
            }
            assert.equal(calls.length, 2);
            for (let round = 0; round < 3; round += 1) {
                await settled();
                resolve_draws();
            }
            assert.equal(calls.length, 3);
            const ys = middle_half(figure_range(figure, "yaxis"));
            const latest_annotations = fresh_annotations(graph, size, [scaled_range(xs), scaled_range(ys)], figure);
            const edged = with_line_positions(figure, { xaxis: 0, yaxis: 0 });
            assert_annotations_react(calls.slice(2), edged, latest_annotations);
            assert.deepEqual(overlaps, []);
        });

        it("places the labels for a reversed range of an axis, and keeps them for an empty one", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly(calls) });
            const figure = element_figure(graph, size);
            const reversed_xs = [...figure_range(figure, "xaxis")].reverse() as [number, number];
            relayout_ranges(element, { xaxis: reversed_xs }, { "xaxis.range": [...reversed_xs] });
            const reversed_annotations = fresh_annotations(graph, size, [scaled_range(reversed_xs), null], figure);
            // The line of the y axis is at the minimum of the x axis, which is now near the right edge of the plot, at
            // the mirror of its place in the figure.
            const reversed_layout = ((calls[1] as PlotlyCall)[1] as PlotlyFigure).layout;
            const position = (reversed_layout["yaxis"] as PlotlyObject)["position"] as number;
            const shown_position = (figure.layout["yaxis"] as PlotlyObject)["position"] as number;
            assert.ok(shown_position > 0);
            assert.ok(Math.abs(position - (1 - shown_position)) < 1e-12);
            const reversed_figure = with_line_positions(figure, { yaxis: position });
            assert_annotations_react(calls.slice(1), reversed_figure, reversed_annotations);
            await settled();
            assert.equal(calls.length, 2);
            relayout_ranges(element, { xaxis: [5, 5] }, { "xaxis.range": [5, 5] });
            await settled();
            assert.equal(calls.length, 2);
        });

        it("rejects an invalid range of an axis", async () => {
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            await show_graph(element.element, graph, { plotly: stub_plotly([]) });
            (element.layout["xaxis"] as PlotlyObject)["range"] = ["a", 1];
            assert.throws(() => {
                element.emit("plotly_relayout", { "xaxis.autorange": true });
            }, new Error('invalid range of the Plotly xaxis: ["a",1]'));
        });

        it("gives the drawn figure's sizes after its first draw, and after a resize which changes them", async () => {
            const calls: PlotlyCall[] = [];
            const graph = points_graph("points.labels");
            const element = new StubElement(size.width, size.height);
            // The sizes which `on_sizes` got, as JSON.
            const reported: unknown[] = [];
            const on_sizes = (sizes: GraphSizes): void => {
                reported.push(json_sizes(sizes));
            };
            const shown = await show_graph(element.element, graph, { plotly: stub_plotly(calls), on_sizes });
            // The sizes of the figure of the graph at a size, as JSON.
            const sizes_at = (figure_size: Size): unknown =>
                json_sizes(graph_to_figure(graph, { size: new PixelSize(figure_size) }).sizes);
            assert.deepEqual(reported, [sizes_at(size)]);
            assert.deepEqual(json_sizes(shown.sizes), sizes_at(size));

            // A zoom draws the figure again, with the labels placed again, and the same sizes.
            zoom_middle(element, element_figure(graph, size));
            await settled();
            assert.equal(calls.length, 2);
            assert.equal(reported.length, 1);

            element.client_width = other_size.width;
            the_observer().trigger();
            run_frames();
            const resized_size = { width: other_size.width, height: size.height };
            // The sizes are those of the drawn figure: of the figure before the resize, until the resize is drawn.
            assert.deepEqual(json_sizes(shown.sizes), sizes_at(size));
            await settled();
            assert.deepEqual(reported, [sizes_at(size), sizes_at(resized_size)]);
            assert.deepEqual(json_sizes(shown.sizes), sizes_at(resized_size));

            shown.close();
            assert.throws(
                () => shown.sizes,
                new InvalidGraphError(null, "can't get the sizes of a closed shown graph"),
            );
        });

        it("doesn't give the sizes again after a resize which keeps them", async () => {
            const calls: PlotlyCall[] = [];
            // The figure's width is configured.
            const graph = points_graph("points.continuous.log2.legend.width", true);
            const element = new StubElement(size.width, size.height);
            const reported: GraphSizes[] = [];
            const shown = await show_graph(element.element, graph, {
                plotly: stub_plotly(calls),
                on_sizes: (sizes) => {
                    reported.push(sizes);
                },
            });
            element.client_width = other_size.width;
            the_observer().trigger();
            run_frames();
            await settled();
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "react"],
            );
            assert.equal(reported.length, 1);
            assert.notEqual(shown.sizes, reported[0]);
            assert.deepEqual(json_sizes(shown.sizes), json_sizes(reported[0] as GraphSizes));
        });
    });

    describe("of hovers", () => {
        const name = "heatmap.hovers.both.gaps";
        // The hover label of a trace, as Plotly gives it in a hover event.
        const hoverlabel = {
            font: { family: "Arial, sans-serif", size: 13, weight: "normal", style: "normal", variant: "normal" },
            align: "left",
            namelength: 15,
        };

        // Show the graph of a fixture in an element.
        function shown_fixture(
            fixture_name: string,
            calls: PlotlyCall[],
            element: StubElement,
        ): ReturnType<typeof show_graph> {
            const graph = fixture_graph(fixture_name);
            const placement = graph instanceof HeatmapGraph ? { placement: read_graph_placement(fixture_name) } : {};
            return show_graph(element.element, graph, { ...placement, plotly: stub_plotly(calls) });
        }

        // A hover event of a point, by the (0-based) index of its trace and its number in its trace, whose trace has a
        // hover label (by default, the `hoverlabel`).
        function hover_event(
            trace_index: number,
            point_number: unknown,
            trace_hoverlabel: object = hoverlabel,
        ): unknown {
            return {
                points: [
                    {
                        curveNumber: trace_index,
                        pointNumber: point_number,
                        bbox: { x0: 110, x1: 150, y0: 40, y1: 80 },
                        fullData: { hoverlabel: trace_hoverlabel },
                    },
                ],
            };
        }

        // A hover event of the cell of a (0-based) row and column of the heatmap.
        function cell_hover_event(row_index: number, column_index: number): unknown {
            return hover_event(0, [row_index, column_index]);
        }

        // The call which draws Plotly's label of the hovered point of a `hover_event`, of a text and a color, in the
        // layer of the shown graph's labels after Plotly's own.
        function lone_hover_call(element: StubElement, text: string, color: string | undefined): PlotlyCall {
            const hover_layer = element.hover_layer.nextElementSibling;
            assert.deepEqual(
                [hover_layer?.namespace, hover_layer?.tag, hover_layer?.classes],
                ["http://www.w3.org/2000/svg", "g", ["somegraphs-hoverlayer"]],
            );
            return [
                "loneHover",
                {
                    x0: 100,
                    x1: 140,
                    y0: 20,
                    y1: 60,
                    text,
                    color,
                    borderColor: undefined,
                    fontFamily: "Arial, sans-serif",
                    fontSize: 13,
                    fontColor: undefined,
                    fontWeight: "normal",
                    fontStyle: "normal",
                    fontVariant: "normal",
                    nameLength: 15,
                    textAlign: "left",
                },
                { container: hover_layer, outerContainer: element.parts.get("svg.main-svg"), gd: element },
            ];
        }

        it("shows the hover of a cell in a label which Plotly draws", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture(name, calls, element);
            element.emit("plotly_hover", cell_hover_event(0, 0));
            assert.deepEqual(calls.slice(1), [lone_hover_call(element, "XA<br>X<br>R:X<br>A<br>C:A", undefined)]);
        });

        it("shows the hover of a point, a bar or a box's point in a label of its color", async () => {
            for (const [fixture_name, text] of [
                ["points.hovers", "H: 2"],
                ["bars.vertical.hovers", "Bar<br>H: 2"],
                ["distribution.hovers.box_outliers", "Distribution<br>V: 2"],
            ] as const) {
                const calls: PlotlyCall[] = [];
                const element = new StubElement(640, 480);
                await shown_fixture(fixture_name, calls, element);
                element.emit("plotly_hover", hover_event(0, 1));
                // Without colors, Plotly draws the first trace in its first default color.
                assert.deepEqual(calls.slice(1), [lone_hover_call(element, text, "#1f77b4")], fixture_name);
            }
        });

        it("shows the hover of an entry of an annotation of a heatmap in a label of its color", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture("heatmap.annotations.gaps", calls, element);
            element.emit("plotly_hover", hover_event(2, 0));
            assert.deepEqual(calls.slice(1), [lone_hover_call(element, "X", "black")]);
        });

        it("fills the label with the color of the trace's hover label, if it has one", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture("points.hovers", calls, element);
            element.emit("plotly_hover", hover_event(0, 1, { ...hoverlabel, bgcolor: "red" }));
            assert.deepEqual(calls.slice(1), [lone_hover_call(element, "H: 2", "red")]);
        });

        it("shows the first of several points", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture("points.hovers", calls, element);
            const [first_point] = (hover_event(0, 2) as { points: unknown[] }).points;
            const [second_point] = (hover_event(0, 1) as { points: unknown[] }).points;
            element.emit("plotly_hover", { points: [first_point, second_point] });
            assert.deepEqual(calls.slice(1), [lone_hover_call(element, "H: 3", "#1f77b4")]);
        });

        it("shows no label for a hover without points, or of a trace without hovers", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture("heatmap.annotations", calls, element);
            element.emit("plotly_hover", { points: [] });
            // An annotation without hovers.
            element.emit("plotly_hover", hover_event(1, 0));
            element.emit("plotly_unhover", {});
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot"],
            );
        });

        it("shows no label for a cell without a hover", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture(name, calls, element);
            element.emit("plotly_hover", cell_hover_event(1, 0));
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot"],
            );
        });

        it("hides the label when the point is no longer hovered, or the figure is drawn again", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            await shown_fixture(name, calls, element);
            element.emit("plotly_hover", cell_hover_event(0, 0));
            element.emit("plotly_unhover", {});
            element.emit("plotly_unhover", {});
            element.emit("plotly_hover", cell_hover_event(0, 0));
            element.emit("plotly_hover", cell_hover_event(1, 0));
            element.emit("plotly_hover", cell_hover_event(0, 0));
            element.client_width = 700;
            the_observer().trigger();
            run_frames();
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                [
                    "newPlot",
                    "loneHover",
                    "loneUnhover",
                    "loneHover",
                    "loneUnhover",
                    "loneHover",
                    "loneUnhover",
                    "react",
                ],
            );
        });

        it("rejects an invalid number of a hovered point", async () => {
            const element = new StubElement(640, 480);
            await shown_fixture(name, [], element);
            for (const point_number of [3, [1], [0, -1]]) {
                assert.throws(
                    () => {
                        element.emit("plotly_hover", hover_event(0, point_number));
                    },
                    new Error(`invalid number of a hovered cell of a heatmap: ${JSON.stringify(point_number)}`),
                );
            }
            const points_element = new StubElement(640, 480);
            await shown_fixture("points.hovers", [], points_element);
            assert.throws(() => {
                points_element.emit("plotly_hover", hover_event(0, [0, 1]));
            }, new Error("invalid number of a hovered point: [0,1]"));
        });

        it("requires the hover layer of Plotly's figure", async () => {
            const element = new StubElement(640, 480);
            await shown_fixture(name, [], element);
            element.parts.delete("g.hoverlayer");
            assert.throws(() => {
                element.emit("plotly_hover", cell_hover_event(0, 0));
            }, new Error("no g.hoverlayer in the figure Plotly drew"));
        });

        it("stops showing the hovers when closed", async () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            (await shown_fixture(name, calls, element)).close();
            element.emit("plotly_hover", cell_hover_event(0, 0));
            element.emit("plotly_unhover", {});
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "purge"],
            );
        });

        it("places the heatmap without a given placement, as place_heatmap does", async () => {
            const graph = fixture_graph(name);
            assert.ok(graph instanceof HeatmapGraph);
            const placed_calls: PlotlyCall[] = [];
            const placed_element = new StubElement(640, 480);
            await show_graph(placed_element.element, graph, { plotly: stub_plotly(placed_calls) });
            const given_calls: PlotlyCall[] = [];
            const given_element = new StubElement(640, 480);
            const placement = await place_heatmap(graph);
            await show_graph(given_element.element, graph, { placement, plotly: stub_plotly(given_calls) });
            assert.deepEqual(placed_calls, given_calls);
            // The hovers use the computed placement.
            placed_element.emit("plotly_hover", cell_hover_event(0, 0));
            given_element.emit("plotly_hover", cell_hover_event(0, 0));
            assert.equal(placed_calls.length, 2);
            assert.deepEqual(placed_calls[1]?.[1], given_calls[1]?.[1]);
        });
    });
});
