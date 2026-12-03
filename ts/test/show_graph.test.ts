import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { PlotlyFigure, PlotlyObject } from "../src/render/common.ts";
import { type DrawnGraph, graph_to_figure } from "../src/render/graphs.ts";
import { type PlotlyLibrary, show_graph } from "../src/render/show_graph.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import { HeatmapGraph, PointsGraph } from "../src/schema/types.ts";
import { read_graph_input, read_graph_placement, read_invalid_fixture, wire_case_value } from "./parity_fixtures.ts";

// A call of the stub Plotly: its name and its arguments.
type PlotlyCall = readonly [string, ...unknown[]];

// A stub Plotly, which records its calls.
function stub_plotly(calls: PlotlyCall[]): PlotlyLibrary {
    return {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        newPlot: (_element: HTMLElement, figure: PlotlyFigure) => {
            calls.push(["newPlot", figure]);
            return Promise.resolve();
        },
        react: (_element: HTMLElement, figure: PlotlyFigure) => {
            calls.push(["react", figure]);
            return Promise.resolve();
        },
        purge: () => {
            calls.push(["purge"]);
        },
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

// A stub element of a page: its client size and position, the parts of the figure Plotly drew in it (each named by its
// selector), and the handlers of Plotly's events.
class StubElement {
    client_width: number;
    client_height: number;
    readonly handlers = new Map<string, Handler[]>();
    readonly parts = new Map<string, { readonly selector: string }>([
        ["g.hoverlayer", { selector: "g.hoverlayer" }],
        ["svg.main-svg", { selector: "svg.main-svg" }],
    ]);

    constructor(width: number, height: number) {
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
});

afterEach(() => {
    for (const name of ["ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame", "Plotly"]) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the globals of a page.
        delete page_globals[name];
    }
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

describe("show_graph", () => {
    it("draws the figure at the element's client size", () => {
        const calls: PlotlyCall[] = [];
        const graph = fixture_graph("points");
        const element = new StubElement(640, 480);
        show_graph(element.element, graph, { plotly: stub_plotly(calls) });
        assert.deepEqual(calls, [["newPlot", graph_to_figure(graph, { size: { width: 640, height: 480 } })]]);
        assert.equal(the_observer().observed, element);
    });

    it("draws with the global Plotly by default, and fails without it", () => {
        const graph = fixture_graph("points");
        const element = new StubElement(640, 480);
        assert.throws(
            () => show_graph(element.element, graph),
            new Error("can't show a graph without plotly.js: no plotly option, and no global Plotly"),
        );
        const calls: PlotlyCall[] = [];
        page_globals["Plotly"] = stub_plotly(calls);
        show_graph(element.element, graph);
        assert.deepEqual(
            calls.map(([name]) => name),
            ["newPlot"],
        );
    });

    it("propagates an invalid graph's error", () => {
        const calls: PlotlyCall[] = [];
        const graph = wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit"));
        assert.ok(graph instanceof PointsGraph);
        assert.throws(
            () => show_graph(new StubElement(640, 480).element, graph, { plotly: stub_plotly(calls) }),
            InvalidGraphError,
        );
        assert.deepEqual(calls, []);
    });

    it("draws the figure again at most once per animation frame, when the client size changes", () => {
        const calls: PlotlyCall[] = [];
        const graph = fixture_graph("points.continuous.log2.legend.width");
        const element = new StubElement(640, 480);
        show_graph(element.element, graph, { plotly: stub_plotly(calls) });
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
        const figure = graph_to_figure(graph, { size: { width: 640, height: 520 } });
        assert.deepEqual(calls.slice(1), [["react", figure]]);
        assert.deepEqual([figure.layout["width"], figure.layout["height"]], [900, 520]);
    });

    it("stops when closed", () => {
        const calls: PlotlyCall[] = [];
        const element = new StubElement(640, 480);
        const shown = show_graph(element.element, fixture_graph("points"), { plotly: stub_plotly(calls) });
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
        assert.throws(() => {
            shown.close();
        }, new Error("can't close a shown graph twice"));
    });

    describe("of a heatmap", () => {
        const name = "heatmap.hovers.both.gaps";
        // The hover label of a trace, as Plotly gives it in a hover event.
        const hoverlabel = {
            font: { family: "Arial, sans-serif", size: 13, weight: "normal", style: "normal", variant: "normal" },
            align: "left",
            namelength: 15,
        };

        // Show the heatmap in an element.
        function shown_heatmap(calls: PlotlyCall[], element: StubElement): ReturnType<typeof show_graph> {
            const graph = fixture_graph(name);
            assert.ok(graph instanceof HeatmapGraph);
            return show_graph(element.element, graph, {
                placement: read_graph_placement(name),
                plotly: stub_plotly(calls),
            });
        }

        // A hover event of the cell of a (0-based) row and column of the heatmap.
        function cell_hover_event(row_index: number, column_index: number): unknown {
            return {
                points: [
                    {
                        pointNumber: [row_index, column_index],
                        bbox: { x0: 110, x1: 150, y0: 40, y1: 80 },
                        fullData: { hoverlabel },
                    },
                ],
            };
        }

        it("shows the hover of a cell in a label which Plotly draws", () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            shown_heatmap(calls, element);
            element.emit("plotly_hover", cell_hover_event(0, 0));
            const hover_layer = element.parts.get("g.hoverlayer");
            assert.deepEqual(calls.slice(1), [
                ["loneUnhover", hover_layer],
                [
                    "loneHover",
                    {
                        x0: 100,
                        x1: 140,
                        y0: 20,
                        y1: 60,
                        text: "XA<br>X<br>R:X<br>A<br>C:A",
                        color: undefined,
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
                ],
            ]);
        });

        it("shows no label for a cell without a hover", () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            shown_heatmap(calls, element);
            element.emit("plotly_hover", cell_hover_event(1, 0));
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "loneUnhover"],
            );
        });

        it("hides the label when the cell is no longer hovered, or the figure is drawn again", () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            shown_heatmap(calls, element);
            element.emit("plotly_unhover", {});
            element.client_width = 700;
            the_observer().trigger();
            run_frames();
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "loneUnhover", "loneUnhover", "react"],
            );
        });

        it("rejects a hover which isn't of one cell", () => {
            const element = new StubElement(640, 480);
            shown_heatmap([], element);
            for (const event of [
                { points: [] },
                { points: [{ pointNumber: 3 }] },
                { points: [{ pointNumber: [1] }] },
            ]) {
                assert.throws(() => {
                    element.emit("plotly_hover", event);
                }, new Error("a hover of a heatmap graph which isn't of one cell"));
            }
        });

        it("requires the hover layer of Plotly's figure", () => {
            const element = new StubElement(640, 480);
            shown_heatmap([], element);
            element.parts.delete("g.hoverlayer");
            assert.throws(() => {
                element.emit("plotly_unhover", {});
            }, new Error("no g.hoverlayer in the figure Plotly drew"));
        });

        it("stops showing the hovers when closed", () => {
            const calls: PlotlyCall[] = [];
            const element = new StubElement(640, 480);
            shown_heatmap(calls, element).close();
            element.emit("plotly_hover", cell_hover_event(0, 0));
            element.emit("plotly_unhover", {});
            assert.deepEqual(
                calls.map(([call_name]) => call_name),
                ["newPlot", "purge"],
            );
        });
    });
});
