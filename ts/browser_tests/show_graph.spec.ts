import "../test/plotly_globals.ts";

import { expect, type Page, test } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import {
    EMPTY_CATEGORY_COLOR,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    type Size,
    type TraceHover,
} from "../src/render/common.ts";
import { graph_to_figure, graph_to_labeled_figure, point_labels_annotations } from "../src/render/graphs.ts";
import { place_heatmap } from "../src/render/heatmap_placement.ts";
import { same_scale_shown_ranges } from "../src/render/scatters.ts";
import { set_text_measurer } from "../src/render/text_widths.ts";
import { BundledFont, type FontConfiguration, HeatmapGraph, PointsGraph, to_wire } from "../src/schema/types.ts";
import {
    graph_fixture_names,
    read_graph_input,
    read_invalid_fixture,
    read_placement_input,
    wire_case_message,
    wire_case_value,
    type WireMessage,
} from "../test/parity_fixtures.ts";
import { LATO_FONTS } from "../test/text_measurer.ts";
import { INVALID_FIXTURE, invalid_graph, invalid_graph_lines, shown_error_box } from "./page_tools.ts";

// A message of a value which the page reads with `from_wire`: the name of its type, its JSON text, and the bytes of
// its buffers.
interface PageMessage {
    readonly type: keyof somegraphs_module.SchemaTypes;
    readonly json: string;
    readonly buffers: readonly (readonly number[])[];
}

// A call of the plotly.js which the page gives `show_graph`: its name, and the JSON of its figure (if any).
type PlotlyCall = readonly [string, string];

// What a test keeps in the page: the element which shows the graph, the graph and its placement, the calls of
// plotly.js, the plotly.js which records them, and the shown graph.
interface TestState {
    readonly element: HTMLElement;
    readonly graph: somegraphs_module.DrawnGraph;
    readonly placement: somegraphs_module.HeatmapGraphPlacement | undefined;
    readonly calls: PlotlyCall[];
    readonly plotly: somegraphs_module.PlotlyLibrary;
    readonly shown: somegraphs_module.ShownGraph;
}

// The plotly.js of the page: the parts which `show_graph` uses, and the relayout by which a test acts as the user does.
interface PagePlotly extends somegraphs_module.PlotlyLibrary {
    relayout(element: HTMLElement, update: PlotlyObject): Promise<unknown>;
}

// The page's window, with the bundle, plotly.js and the state of the test.
interface TestWindow {
    readonly somegraphs: typeof somegraphs_module;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly Plotly: PagePlotly;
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

// The group of a trace which Plotly drew, which holds the trace's calculated points. The first one has the trace, with
// its index and its name.
interface PlotlyTraceGroup {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: readonly { readonly trace: { readonly index: number; readonly name: string } }[];
}

// An element which Plotly drew a figure in, with the internals of Plotly which size its first legend: the legend's
// greatest height (as a fraction of the plot's height), and the plot's height in pixels.
interface PlotlyLegendInternals {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout: {
        readonly legend: { readonly maxheight: number };
        readonly _size: { readonly h: number };
    };
}

// A point which Plotly drew, which holds its calculated point, with the point's number in its trace.
interface PlotlyDrawnPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: { readonly i: number };
}

// A point of a Plotly hover event: the (0-based) index of its trace.
interface PlotlyHoverEventPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly curveNumber: number;
}

// An element which Plotly drew a figure in, as the emitter of its hover events.
interface PlotlyHoverEmitter {
    on(
        event_name: "plotly_hover",
        handler: (event: { readonly points: readonly PlotlyHoverEventPoint[] }) => void,
    ): void;
}

// A part of a hover label: its tag, its class, its inline style and the computed styles which show it.
interface LabelPart {
    readonly tag: string;
    readonly class: string | null;
    readonly style: string | null;
    readonly computed: readonly string[];
}

// A hover label: its HTML and its parts.
interface HoverLabel {
    readonly html: string;
    readonly parts: readonly LabelPart[];
}

// The heatmap fixture of the hover tests, whose rows and columns have groups with gaps between them, and hovers.
const HEATMAP = "heatmap.hovers.both.gaps";

// The id of the element of a test which shows the graph.
const TEST_ELEMENT_ID = "test-graph";

// The width of each character of a text which is measured by its length, in units of the font size.
const LENGTH_WIDTH = 0.6;

// The width of a text in a font, measured by its length. A page and the tests in Node both measure with it, so the
// renderer lays out the same figure in both.
function length_text_width(text: string, font: FontConfiguration): number {
    return text.length * font.size * LENGTH_WIDTH;
}

// The page's message of the value of a wire case.
function page_message(wire_case: Parameters<typeof wire_case_message>[0]): PageMessage {
    const message: WireMessage = wire_case_message(wire_case);
    return {
        type: wire_case.type,
        json: message.json,
        buffers: message.buffers.map((buffer) =>
            Array.from(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)),
        ),
    };
}

// Show the graph of a fixture in a new element of a size, with a plotly.js which records its calls. The `edit_input`
// (if any) changes the wire case of the graph first. If the page `is_measured_by_length`, it measures the width of each
// text by its length (see `length_text_width`), as the tests can in Node.
async function show_fixture(
    page: Page,
    name: string,
    size: { width: number; height: number },
    options: {
        readonly edit_input?: (input: ReturnType<typeof read_graph_input>) => void;
        readonly is_measured_by_length?: boolean;
    } = {},
): Promise<void> {
    const graph_input = read_graph_input(name);
    options.edit_input?.(graph_input);
    const graph_message = page_message(graph_input);
    const placement_message = name.startsWith("heatmap") ? page_message(read_placement_input(name)) : null;
    const length_width = (options.is_measured_by_length ?? false) ? LENGTH_WIDTH : null;
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    await page.evaluate(
        async ({ graph_message, placement_message, size, length_width, element_id }) => {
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
            const recording_plotly: somegraphs_module.PlotlyLibrary = {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                newPlot: (plot_element, figure) => {
                    calls.push(["newPlot", JSON.stringify(figure)]);
                    return plotly.newPlot(plot_element, figure);
                },
                react: (plot_element, figure) => {
                    calls.push(["react", JSON.stringify(figure)]);
                    return plotly.react(plot_element, figure);
                },
                purge: (plot_element) => {
                    calls.push(["purge", ""]);
                    plotly.purge(plot_element);
                },
                Fx: plotly.Fx,
            };
            const options = placement === undefined ? {} : { placement };
            const shown = await somegraphs.show_graph(element, graph, { ...options, plotly: recording_plotly });
            test_window.test_state = { element, graph, placement, calls, plotly: recording_plotly, shown };
        },
        { graph_message, placement_message, size, length_width, element_id: TEST_ELEMENT_ID },
    );
    await page.waitForFunction(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        return element.querySelector("svg.main-svg") !== null;
    });
}

// Show a graph (and its placement, if any) in the element of the test, which shows a graph already, as an update of
// an editor does. Keep it as the test's graph if it is shown. Return the text of the error it threw, or null.
async function show_again(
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
                const shown = await somegraphs.show_graph(test_state.element, graph, {
                    ...options,
                    plotly: test_state.plotly,
                });
                test_window.test_state = { ...test_state, graph, placement, shown };
                return null;
            } catch (error) {
                return String(error);
            }
        },
        { shown_graph_message: graph_message, shown_placement_message: placement_message },
    );
}

// Show a graph in a new element of a size, with the page's plotly.js, which fails. Return the text of its error.
async function show_failing(page: Page, graph_message: PageMessage, size: Size): Promise<string> {
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    return page.evaluate(
        async ({ message, element_size, element_id }) => {
            const { somegraphs } = window as unknown as TestWindow;
            const graph = somegraphs.from_wire(
                message.type,
                message.json,
                message.buffers.map((bytes) => Uint8Array.from(bytes)),
            ) as somegraphs_module.DrawnGraph;
            const element = document.createElement("div");
            element.id = element_id;
            element.style.width = `${String(element_size.width)}px`;
            element.style.height = `${String(element_size.height)}px`;
            document.body.append(element);
            try {
                await somegraphs.show_graph(element, graph);
            } catch (error) {
                return String(error);
            }
            throw new Error("showing the graph didn't fail");
        },
        { message: graph_message, element_size: size, element_id: TEST_ELEMENT_ID },
    );
}

// The brightness of a color which a browser computed (`rgb(...)`), from 0 (black) to 1 (white).
function brightness(color: string): number {
    const channels = /^rgba?\((\d+), (\d+), (\d+)/.exec(color);
    if (channels === null) {
        throw new Error(`not an rgb color: ${color}`);
    }
    return (Number(channels[1]) + Number(channels[2]) + Number(channels[3])) / (3 * 255);
}

// Wait for some animation frames of the page.
async function wait_frames(page: Page, n_frames: number): Promise<void> {
    await page.evaluate(async (n_frames_left) => {
        for (let frame = 0; frame < n_frames_left; frame += 1) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
        }
    }, n_frames);
}

// Resize the element which shows the graph.
async function resize_element(page: Page, size: { width: number; height: number }): Promise<void> {
    await page.evaluate((new_size) => {
        const element = (window as unknown as TestWindow).test_state.element;
        element.style.width = `${String(new_size.width)}px`;
        element.style.height = `${String(new_size.height)}px`;
    }, size);
}

// The calls of plotly.js so far.
async function plotly_calls(page: Page): Promise<readonly PlotlyCall[]> {
    return page.evaluate(() => (window as unknown as TestWindow).test_state.calls);
}

// Wait until plotly.js was called some times.
async function wait_calls(page: Page, n_calls: number): Promise<void> {
    await page.waitForFunction(
        (n_calls_so_far) => (window as unknown as TestWindow).test_state.calls.length === n_calls_so_far,
        n_calls,
    );
}

// The JSON of the figure of the graph for the size of its free dimensions.
async function expected_figure(page: Page, size: { width: number; height: number }): Promise<string> {
    return page.evaluate((free_size) => {
        const { somegraphs, test_state } = window as unknown as TestWindow;
        const options = test_state.placement === undefined ? {} : { placement: test_state.placement };
        return JSON.stringify(somegraphs.graph_to_figure(test_state.graph, { ...options, size: free_size }));
    }, size);
}

// The size of the figure which Plotly drew, from its SVG.
async function drawn_size(page: Page): Promise<readonly [number, number]> {
    return page.evaluate(() => {
        const svg = (window as unknown as TestWindow).test_state.element.querySelector("svg.main-svg");
        return [Number(svg?.getAttribute("width")), Number(svg?.getAttribute("height"))] as const;
    });
}

// Move the mouse to the center of the cell of a (0-based) row and column of the heatmap's cells trace. This uses
// Plotly's internals, which place the cells.
async function hover_cell(page: Page, row_index: number, column_index: number): Promise<void> {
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

// Wait until the figure shows a hover label, or none.
async function wait_label(page: Page, is_shown: boolean): Promise<void> {
    await page.waitForFunction((is_label_shown) => {
        const element = (window as unknown as TestWindow).test_state.element;
        return (element.querySelector("g.hoverlayer g.hovertext") !== null) === is_label_shown;
    }, is_shown);
}

// The hover label which the figure shows.
async function shown_label(page: Page): Promise<HoverLabel> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const label = element.querySelector("g.hoverlayer g.hovertext");
        if (label === null) {
            throw new Error("no hover label");
        }
        const properties = [
            "fill",
            "fill-opacity",
            "stroke",
            "stroke-width",
            "font-family",
            "font-size",
            "font-weight",
            "font-style",
            "opacity",
            "white-space",
        ];
        return {
            html: label.outerHTML,
            parts: [label, ...label.querySelectorAll("*")].map((part) => {
                const style = getComputedStyle(part);
                return {
                    tag: part.tagName,
                    class: part.getAttribute("class"),
                    style: part.getAttribute("style"),
                    computed: properties.map((property) => `${property}: ${style.getPropertyValue(property)}`),
                };
            }),
        };
    });
}

// Move the mouse to the center of a (0-based) point of a trace (of a 0-based index), as Plotly draws it, and return the
// point's number in its trace. This uses Plotly's internals: the group of each trace holds the trace's calculated
// points, whose first one has the trace, and each drawn point holds its calculated point.
async function hover_point(page: Page, trace_index: number, point_index: number): Promise<number> {
    const place = await page.evaluate(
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
    await page.mouse.move(place.x, place.y);
    return place.point_number;
}

// The hover texts of the points of a trace of the figure of a fixture, which the page builds when they are hovered.
function fixture_hover_texts(name: string, trace_index: number): string[] {
    set_text_measurer(length_text_width);
    const graph = wire_case_value(read_graph_input(name)) as somegraphs_module.DrawnGraph;
    const options =
        graph instanceof HeatmapGraph
            ? { placement: wire_case_value(read_placement_input(name)) as somegraphs_module.HeatmapGraphPlacement }
            : {};
    const hover_per_trace = new Map<number, TraceHover>();
    const trace = graph_to_labeled_figure(graph, options, null, hover_per_trace).data[trace_index];
    const trace_hover = hover_per_trace.get(trace_index);
    if (trace === undefined || trace_hover === undefined) {
        throw new Error(`no hovers of the trace ${String(trace_index)} of ${name}`);
    }
    const values = (trace["x"] ?? trace["y"]) as readonly unknown[];
    return values.map((_value, point_index) => trace_hover(point_index).text);
}

// Check that hovering a point of a trace of a fixture shows its hover, in a label which is the same as the label
// Plotly draws itself, for the same figure whose trace has the hover texts. The `edit_input` (if any) changes the wire
// case of the graph first, but not its hovers. Returns the point's number.
async function expect_point_label_like_plotly(
    page: Page,
    name: string,
    trace_index: number,
    point_index: number,
    edit_input?: (input: ReturnType<typeof read_graph_input>) => void,
): Promise<number> {
    const size = { width: 640, height: 480 };
    const texts = fixture_hover_texts(name, trace_index);
    await show_fixture(page, name, size, edit_input === undefined ? {} : { edit_input });
    const point_number = await hover_point(page, trace_index, point_index);
    await wait_label(page, true);
    const our_label = await shown_label(page);
    expect(our_label.html).toContain(`data-unformatted="${escaped_attribute(texts[point_number] ?? "")}"`);

    await page.mouse.move(0, 0);
    await page.evaluate(
        async ({ hovered_trace_index, hover_texts, free_size }) => {
            const { somegraphs, Plotly: plotly, test_state } = window as unknown as TestWindow;
            test_state.shown.close();
            const options = test_state.placement === undefined ? {} : { placement: test_state.placement };
            const figure = somegraphs.graph_to_figure(test_state.graph, { ...options, size: free_size });
            const trace = figure.data[hovered_trace_index];
            if (trace === undefined) {
                throw new Error("no hovered trace");
            }
            delete trace["hoverinfo"];
            trace["text"] = hover_texts;
            trace["hovertemplate"] = "%{text}<extra></extra>";
            await plotly.newPlot(test_state.element, figure);
        },
        { hovered_trace_index: trace_index, hover_texts: texts, free_size: size },
    );
    await hover_point(page, trace_index, point_index);
    await wait_label(page, true);
    expect(our_label).toEqual(await shown_label(page));
    return point_number;
}

// A text as Plotly writes it in an attribute of a label.
function escaped_attribute(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

// Edit the wire case of the points.labels.categorical fixture: its legend shows a trace per category, and points of
// both categories have labels: "Bar" (B and H), and "Foo" (A, C, E, I and K).
function edit_labeled_categories(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly data: { readonly points: { readonly label_directions: (string | null)[] } };
        readonly configuration: { readonly points: { readonly colors: { readonly legend: { show: boolean } } } };
    };
    value.configuration.points.colors.legend.show = true;
    value.data.points.label_directions[1] = "UpDirection";
    value.data.points.label_directions[7] = "UpDirection";
}

// The box (left, top, width and height) of each annotation which Plotly drew, by its text.
async function drawn_annotations(page: Page): Promise<Record<string, readonly number[]>> {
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

// The `visible` of each trace which Plotly shows (`null` if it has none).
async function traces_visibility(page: Page): Promise<readonly unknown[]> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            readonly data: readonly Record<string, unknown>[];
        };
        return element.data.map((trace) => trace["visible"] ?? null);
    });
}

// Click the entry of a trace in the legend.
async function click_legend_entry(page: Page, name: string): Promise<void> {
    await page.locator("g.traces", { hasText: name }).click();
}

// Edit the wire case of a fixture: the size of its figure is free.
function edit_free_size(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly configuration: { readonly figure: { readonly size: { width: number | null; height: number | null } } };
    };
    value.configuration.figure.size.width = null;
    value.configuration.figure.size.height = null;
}

// The points graph of a fixture, whose figure's size is free, as the tests in Node read it.
function free_points_graph(name: string): PointsGraph {
    return edited_points_graph(name, edit_free_size);
}

// The points graph of a fixture, after an edit of its wire case, as the tests in Node read it.
function edited_points_graph(
    name: string,
    edit_input: (input: ReturnType<typeof read_graph_input>) => void,
): PointsGraph {
    const input = read_graph_input(name);
    edit_input(input);
    const graph = wire_case_value(input);
    if (!(graph instanceof PointsGraph)) {
        throw new Error(`not a points graph: ${name}`);
    }
    return graph;
}

// What the page shows of the labels of the points: the element's client size, the ranges which the axes show, and the
// offsets of the annotations.
interface ShownLabels {
    readonly size: Size;
    readonly xs_range: readonly [number, number];
    readonly ys_range: readonly [number, number];
    readonly annotations: readonly PlotlyObject[];
}

// What the page shows of the labels of the points now.
async function shown_labels(page: Page): Promise<ShownLabels> {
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

// Change the layout of the shown figure with plotly.js itself. Plotly doesn't keep such a change as the user's view
// (see `zoom_middle`), so the tests change only the drag mode this way.
async function relayout_shown(page: Page, update: Record<string, unknown>): Promise<void> {
    await page.evaluate(async (layout_update) => {
        const { Plotly: plotly, test_state } = window as unknown as TestWindow;
        await plotly.relayout(test_state.element, layout_update);
    }, update);
}

// Drag the mouse over the plot area, which zooms or pans it, from a fraction of its width and its height to another.
async function drag_plot(page: Page, from: readonly [number, number], to: readonly [number, number]): Promise<void> {
    const box = await plot_area_box(page);
    await page.mouse.move(box.x + from[0] * box.width, box.y + from[1] * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0] * box.width, box.y + to[1] * box.height, { steps: 10 });
    await page.mouse.up();
}

// Zoom into the middle of the plot area, by a drag of the mouse, as the user does. Plotly keeps the zoom of the user
// (unlike a relayout which the test makes) when the figure is drawn again.
async function zoom_middle(page: Page): Promise<void> {
    await drag_plot(page, [0.25, 0.25], [0.75, 0.75]);
}

// Zoom out of the plot area, by turning the mouse wheel over its middle, as the user does. Plotly zooms out a bit for
// each turn, so all the labels stay in the plot area.
async function zoom_out_plot(page: Page): Promise<void> {
    const box = await plot_area_box(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let turn = 0; turn < 5; turn += 1) {
        await page.mouse.wheel(0, 100);
    }
}

// The time to wait before a double click, in milliseconds. Plotly counts clicks across a drag or a double click which
// came shortly before (its `doubleClickDelay` is 300). With double clicks about 420 milliseconds apart, it emitted no
// double click, or two, for the later one. With double clicks a second apart, it emitted one each time.
const DOUBLE_CLICK_WAIT = 1000;

// Double-click the middle of the plot area, after waiting long enough for Plotly to count only its two clicks.
async function double_click_plot(page: Page): Promise<void> {
    await page.waitForTimeout(DOUBLE_CLICK_WAIT);
    const box = await plot_area_box(page);
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
}

// The box of the plot area, which Plotly covers with the element of its drags.
async function plot_area_box(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await page.locator(".draglayer .nsewdrag").boundingBox();
    if (box === null) {
        throw new Error("no plot area");
    }
    return box;
}

// Wait until plotly.js was called some times, and expect the labels of the points which the page shows to be placed
// for the size of the element and the ranges which the axes show (see `expect_labels_placed_for`). Returns the offsets
// of the annotations.
async function expect_placed_labels(page: Page, graph: PointsGraph, n_calls: number): Promise<readonly PlotlyObject[]> {
    await wait_calls(page, n_calls);
    const shown = await shown_labels(page);
    return expect_labels_placed_for(graph, shown, [scaled_range(shown.xs_range), scaled_range(shown.ys_range)]);
}

// Wait until plotly.js was called some times, and expect the labels of the points of a graph with the same scale,
// which the page shows, to be placed for the size of the element and the ranges which Plotly shows along the whole
// plot area (see `plotly_shown_ranges`). Returns the offsets of the annotations.
async function expect_same_scale_placed_labels(
    page: Page,
    graph: PointsGraph,
    n_calls: number,
): Promise<readonly PlotlyObject[]> {
    await wait_calls(page, n_calls);
    const shown = await shown_labels(page);
    const [x_axis, y_axis] = figure_axes(graph, shown.size);
    return expect_labels_placed_for(graph, shown, await plotly_shown_ranges(page, [x_axis.domain, y_axis.domain]));
}

// Expect the labels of the points which the page shows to be placed for the size of the element and the (scaled)
// `shown_ranges`. The fresh placement is made by the renderer in Node, which measures texts as the page does (see
// `show_fixture`). Returns the offsets of the annotations.
function expect_labels_placed_for(
    graph: PointsGraph,
    shown: ShownLabels,
    shown_ranges: readonly [Range, Range],
): readonly PlotlyObject[] {
    set_text_measurer(length_text_width);
    const placed_annotations = point_labels_annotations(
        graph,
        { size: shown.size },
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

// The (scaled) range of a range of a Plotly axis.
function scaled_range([minimum, maximum]: readonly [number, number]): Range {
    return { minimum, maximum };
}

// An axis of a figure: the (scaled) range which it gives Plotly (explicitly, or to autorange to), and its domain.
interface FigureAxis {
    readonly range: Range;
    readonly domain: readonly [number, number];
}

// The x and the y axes of the figure of a graph for the size of its free dimensions, and the size of its plot area
// (in pixels).
function figure_axes(graph: PointsGraph, size: Size): readonly [FigureAxis, FigureAxis, Size] {
    set_text_measurer(length_text_width);
    const layout = graph_to_figure(graph, { size }).layout;
    const width = layout["width"];
    const height = layout["height"];
    if (typeof width !== "number" || typeof height !== "number") {
        throw new Error("a figure without a width and a height");
    }
    const margin = layout["margin"] as {
        readonly l: number;
        readonly r: number;
        readonly t: number;
        readonly b: number;
    };
    const [x_axis, y_axis] = (["xaxis", "yaxis"] as const).map((axis) => {
        const axis_layout = layout[axis] as PlotlyObject;
        const autorange_options = axis_layout["autorangeoptions"] as PlotlyObject | undefined;
        const range = (axis_layout["range"] ?? autorange_options?.["include"]) as readonly [number, number];
        return {
            range: scaled_range(range),
            domain: (axis_layout["domain"] ?? [0, 1]) as readonly [number, number],
        };
    }) as [FigureAxis, FigureAxis];
    return [
        x_axis,
        y_axis,
        {
            width: (width - margin.l - margin.r) * (x_axis.domain[1] - x_axis.domain[0]),
            height: (height - margin.t - margin.b) * (y_axis.domain[1] - y_axis.domain[0]),
        },
    ];
}

// The internals of Plotly which place an axis: the range it shows, and the offset (from the figure's left or top) and
// the length of its part of the plot area, in pixels.
interface PlotlyAxisInternals {
    readonly range: readonly [number, number];
    readonly _offset: number;
    readonly _length: number;
}

// The internals of Plotly which place the axes in the plot area: its offsets from the figure's left and top, its width
// and its height (in pixels), and the axes.
interface PlotlyAxesInternals {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout: {
        readonly _size: { readonly l: number; readonly t: number; readonly w: number; readonly h: number };
        readonly xaxis: PlotlyAxisInternals;
        readonly yaxis: PlotlyAxisInternals;
    };
}

// The (scaled) ranges which Plotly shows along the whole parts of the plot area of the `domains` of the x and y axes.
// With the same scale, Plotly may shrink the part of an axis (toward its high end), and show its range only there. This
// uses Plotly's internals.
async function plotly_shown_ranges(
    page: Page,
    domains: readonly [readonly [number, number], readonly [number, number]],
): Promise<readonly [Range, Range]> {
    const { size, x_axis, y_axis } = await page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as PlotlyAxesInternals;
        const full_layout = element._fullLayout;
        const axis_internals = (axis: PlotlyAxisInternals): PlotlyAxisInternals => ({
            range: [axis.range[0], axis.range[1]],
            _offset: axis._offset,
            _length: axis._length,
        });
        const { l, t, w, h } = full_layout._size;
        return {
            size: { l, t, w, h },
            x_axis: axis_internals(full_layout.xaxis),
            y_axis: axis_internals(full_layout.yaxis),
        };
    });
    const [[x_low, x_high], [y_low, y_high]] = domains;
    const [x_minimum, x_maximum] = x_axis.range;
    const x_pixels_per_unit = x_axis._length / (x_maximum - x_minimum);
    const x_offset = size.l + x_low * size.w;
    const shown_x_minimum = x_minimum - (x_axis._offset - x_offset) / x_pixels_per_unit;
    const [y_minimum, y_maximum] = y_axis.range;
    const y_pixels_per_unit = y_axis._length / (y_maximum - y_minimum);
    const y_offset = size.t + (1 - y_high) * size.h;
    const shown_y_maximum = y_maximum + (y_axis._offset - y_offset) / y_pixels_per_unit;
    return [
        { minimum: shown_x_minimum, maximum: shown_x_minimum + ((x_high - x_low) * size.w) / x_pixels_per_unit },
        { minimum: shown_y_maximum - ((y_high - y_low) * size.h) / y_pixels_per_unit, maximum: shown_y_maximum },
    ];
}

// The bounds (minimum and maximum) of the scale of an axis.
type ScaleBounds = readonly [number | null, number | null];

// The bounds of the scales of the axes in the tests of the same scale: a description, and the bounds of the x and the
// y axes.
const SAME_SCALE_BOUNDS: readonly (readonly [string, ScaleBounds, ScaleBounds])[] = [
    ["free axes", [null, null], [null, null]],
    ["a minimum of the x axis", [-20, null], [null, null]],
    ["a maximum of the y axis", [null, null], [null, 150]],
    ["both bounds of the x axis", [-10, 110], [null, null]],
    ["both bounds of both axes", [-10, 110], [0, 100]],
];

// A wide and a tall size of a figure, by a description.
const FIGURE_SHAPES: readonly (readonly [string, Size])[] = [
    ["wide", { width: 900, height: 400 }],
    ["tall", { width: 400, height: 900 }],
];

// An edit of the wire case of a fixture: its axes have the same scale, and their scales have the `x_bounds` and the
// `y_bounds`. The size of its figure is the `figure_size`, or free if it is `null`.
function same_scale_edit(
    x_bounds: ScaleBounds,
    y_bounds: ScaleBounds,
    figure_size: Size | null,
): (input: ReturnType<typeof read_graph_input>) => void {
    return (input) => {
        // The bounds of the scale of an axis.
        interface ScaleInput {
            minimum: number | null;
            maximum: number | null;
        }
        const configuration = (
            input.value as {
                readonly configuration: {
                    same_scale: boolean;
                    readonly x_axis: { readonly scale: ScaleInput };
                    readonly y_axis: { readonly scale: ScaleInput };
                    readonly figure: { readonly size: { width: number | null; height: number | null } };
                };
            }
        ).configuration;
        configuration.same_scale = true;
        [configuration.x_axis.scale.minimum, configuration.x_axis.scale.maximum] = x_bounds;
        [configuration.y_axis.scale.minimum, configuration.y_axis.scale.maximum] = y_bounds;
        configuration.figure.size.width = figure_size?.width ?? null;
        configuration.figure.size.height = figure_size?.height ?? null;
    };
}

// Expect (scaled) ranges to be within a tiny fraction of their spans of the expected ones.
function expect_close_ranges(ranges: readonly [Range, Range], expected_ranges: readonly [Range, Range]): void {
    for (const [index, range] of ranges.entries()) {
        const expected_range = expected_ranges[index] as Range;
        const tolerance = 1e-9 * (expected_range.maximum - expected_range.minimum);
        expect(Math.abs(range.minimum - expected_range.minimum)).toBeLessThanOrEqual(tolerance);
        expect(Math.abs(range.maximum - expected_range.maximum)).toBeLessThanOrEqual(tolerance);
    }
}

test("show_graph draws the figure at the element's size", async ({ page }) => {
    await show_fixture(page, "points", { width: 640, height: 480 });
    await wait_frames(page, 3);
    expect(await plotly_calls(page)).toEqual([["newPlot", await expected_figure(page, { width: 640, height: 480 })]]);
    expect(await drawn_size(page)).toEqual([640, 480]);
});

test("show_graph draws the figure again at the element's new size", async ({ page }) => {
    await show_fixture(page, "points", { width: 640, height: 480 });
    await resize_element(page, { width: 800, height: 500 });
    await wait_calls(page, 2);
    expect((await plotly_calls(page))[1]).toEqual(["react", await expected_figure(page, { width: 800, height: 500 })]);
    expect(await drawn_size(page)).toEqual([800, 500]);
});

test("show_graph keeps a dimension which the graph fixes", async ({ page }) => {
    await show_fixture(page, "points.continuous.log2.legend.width", { width: 640, height: 480 });
    expect(await drawn_size(page)).toEqual([900, 480]);
    await resize_element(page, { width: 700, height: 520 });
    await wait_calls(page, 2);
    expect((await plotly_calls(page))[1]).toEqual(["react", await expected_figure(page, { width: 700, height: 520 })]);
    expect(await drawn_size(page)).toEqual([900, 520]);
});

test("show_graph draws several resizes within an animation frame once", async ({ page }) => {
    await show_fixture(page, "points", { width: 640, height: 480 });
    await page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        for (const width of [700, 710, 720]) {
            element.style.width = `${String(width)}px`;
            // Measuring the element lays out the page at once.
            element.getBoundingClientRect();
        }
    });
    await wait_frames(page, 3);
    const calls = await plotly_calls(page);
    expect(calls.map(([name]) => name)).toEqual(["newPlot", "react"]);
    expect(calls[1]).toEqual(["react", await expected_figure(page, { width: 720, height: 480 })]);
});

test("show_graph shows the hover of a heatmap's cell in a label like Plotly's own", async ({ page }) => {
    await show_fixture(page, HEATMAP, { width: 640, height: 480 });
    await hover_cell(page, 2, 3);
    await wait_label(page, true);
    const our_label = await shown_label(page);
    expect(our_label.html).toContain('data-unformatted="YC&lt;br&gt;Y&lt;br&gt;R:Y&lt;br&gt;C&lt;br&gt;C:C"');

    // Plotly's own label, for the same figure whose cells have this text as their hover.
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
        const { somegraphs, Plotly: plotly, test_state } = window as unknown as TestWindow;
        test_state.shown.close();
        const options = test_state.placement === undefined ? {} : { placement: test_state.placement };
        const figure = somegraphs.graph_to_figure(test_state.graph, { ...options, size: { width: 640, height: 480 } });
        const cells_trace = figure.data.find((trace) => trace["type"] === "heatmap" && trace["hoverinfo"] === "none");
        if (cells_trace === undefined) {
            throw new Error("no cells trace");
        }
        const text = "YC<br>Y<br>R:Y<br>C<br>C:C";
        delete cells_trace["hoverinfo"];
        cells_trace["text"] = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => text));
        cells_trace["hovertemplate"] = "%{text}<extra></extra>";
        await plotly.newPlot(test_state.element, figure);
    });
    await hover_cell(page, 2, 3);
    await wait_label(page, true);
    expect(our_label).toEqual(await shown_label(page));
});

test("show_graph shows the hover of a heatmap's cell in the figure's font family", async ({ page }) => {
    await show_fixture(page, HEATMAP, { width: 640, height: 480 });
    await hover_cell(page, 2, 3);
    await wait_label(page, true);
    const font_family = await page.evaluate(() => {
        const { test_state } = window as unknown as TestWindow;
        const probe = document.createElement("span");
        probe.style.fontFamily = test_state.graph.configuration.figure.font_family;
        document.body.append(probe);
        const computed = getComputedStyle(probe).getPropertyValue("font-family");
        probe.remove();
        return computed;
    });
    expect(font_family).toContain("Liberation Sans");
    const texts = (await shown_label(page)).parts.filter((part) => part.tag === "text");
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
        expect(text.computed).toContain(`font-family: ${font_family}`);
    }
});

test("show_graph shows no label for a gap between a heatmap's groups", async ({ page }) => {
    await show_fixture(page, HEATMAP, { width: 640, height: 480 });
    await hover_cell(page, 2, 3);
    await wait_label(page, true);
    await hover_cell(page, 2, 2);
    await wait_label(page, false);
    await hover_cell(page, 1, 3);
    await wait_frames(page, 10);
    await wait_label(page, false);
});

test("show_graph shows the hover of a point in a label like Plotly's own", async ({ page }) => {
    await expect_point_label_like_plotly(page, "points.hovers", 0, 1);
});

test("show_graph shows the hover of a point of a color scale in a label like Plotly's own", async ({ page }) => {
    // The labels of the points could cover the hovered point.
    await expect_point_label_like_plotly(page, "points.labels.continuous", 0, 3, (input) => {
        (input.value as { data: { points: { label_directions: unknown } } }).data.points.label_directions = null;
    });
});

test("show_graph shows the hover of a translucent or a transparent point in a label like Plotly's own", async ({
    page,
}) => {
    const name = "points.hovers";
    const n_points = (wire_case_value(read_graph_input(name)) as PointsGraph).data.x.vector?.length ?? 0;
    // Every other point is red at 10% opacity, or transparent (`NO_COLOR`), and each has a blue outline.
    const edit_colors = (input: ReturnType<typeof read_graph_input>): void => {
        const value = input.value as {
            data: { points: { colors: { vector: unknown } } };
            configuration: { points: { outline_width: number; outline_color: string } };
        };
        value.data.points.colors.vector = Array.from({ length: n_points }, (_value, index) =>
            index % 2 === 0 ? "rgba(255,0,0,0.1)" : "rgba(0,0,0,0)",
        );
        value.configuration.points.outline_width = 2;
        value.configuration.points.outline_color = "blue";
    };
    // The label of a translucent point is at least 30% opaque.
    expect(await expect_point_label_like_plotly(page, name, 0, 2, edit_colors)).toBe(2);
    // The label of a transparent point is in the color of its outline.
    expect(await expect_point_label_like_plotly(page, name, 0, 1, edit_colors)).toBe(1);
    const label_path = (await shown_label(page)).parts.find((part) => part.tag === "path");
    expect(label_path?.computed).toContain("fill: rgb(0, 0, 255)");
});

test("show_graph shows the hover of a bar in a label like Plotly's own", async ({ page }) => {
    // The 2nd bar is of 0, so it has no area to hover.
    await expect_point_label_like_plotly(page, "bars.vertical.hovers", 0, 2);
});

test("show_graph shows the hover of a box's point in a label like Plotly's own", async ({ page }) => {
    await expect_point_label_like_plotly(page, "distribution.hovers.box_outliers", 0, 0);
});

test("show_graph shows the hover of an entry of a heatmap's annotation in a label like Plotly's own", async ({
    page,
}) => {
    // A categorical annotation, then a numeric one.
    await expect_point_label_like_plotly(page, "heatmap.annotations.gaps", 2, 0);
    await expect_point_label_like_plotly(page, "heatmap.annotations.gaps", 1, 1);
});

test("show_graph shows no label for an annotation of a heatmap without hovers", async ({ page }) => {
    const errors: Error[] = [];
    page.on("pageerror", (error) => {
        errors.push(error);
    });
    await show_fixture(page, "heatmap.annotations", { width: 640, height: 480 });
    // The (0-based) index of the trace of each point which Plotly's hover events gave.
    await page.evaluate(() => {
        const test_window = window as unknown as TestWindow & { hovered_traces: number[] };
        test_window.hovered_traces = [];
        const element = test_window.test_state.element as unknown as PlotlyHoverEmitter;
        element.on("plotly_hover", (event) => {
            test_window.hovered_traces.push(...event.points.map((point) => point.curveNumber));
        });
    });
    await hover_point(page, 1, 0);
    await page.waitForFunction(() => (window as unknown as { hovered_traces: number[] }).hovered_traces.length > 0);
    await wait_frames(page, 10);
    await wait_label(page, false);
    expect(await page.evaluate(() => (window as unknown as { hovered_traces: number[] }).hovered_traces)).toEqual([1]);
    expect(errors).toEqual([]);
});

// Edit the wire case of the points.categorical.legend fixture: its palette gets a `key` (in black), and its second
// point gets a `category` (if any).
function edit_palette_key(key: string, category: string | null): (input: ReturnType<typeof read_graph_input>) => void {
    return (input) => {
        const [, , categories, keys, colors] = input.buffers as unknown as { values: string[] }[];
        keys?.values.push(key);
        colors?.values.push("black");
        if (category !== null && categories !== undefined) {
            categories.values[1] = category;
        }
    };
}

// The heights in pixels of the first legend which Plotly drew: of its box, of the place which the layout keeps for it,
// and of its scroll bar (0 if it has none).
async function legend_heights(page: Page): Promise<{ box: number; kept: number; scroll_bar: number }> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const full_layout = (element as unknown as PlotlyLegendInternals)._fullLayout;
        const legend = element.querySelector("g.legend") as SVGGElement;
        return {
            box: (legend.querySelector("rect.bg") as SVGRectElement).getBoundingClientRect().height,
            kept: full_layout.legend.maxheight * full_layout._size.h,
            scroll_bar: legend.querySelector("rect.scrollbar")?.getBoundingClientRect().height ?? 0,
        };
    });
}

test("show_graph keeps a place for a categorical legend as tall as the entries which Plotly draws", async ({
    page,
}) => {
    // Neither a key of no point, nor the empty category of shown points, has an entry.
    for (const [key, category] of [
        ["Qux", null],
        ["", ""],
    ] as const) {
        await show_fixture(
            page,
            "points.categorical.legend",
            { width: 640, height: 480 },
            { edit_input: edit_palette_key(key, category) },
        );
        expect(await page.locator("g.legend g.traces").allTextContents()).toEqual(["Baz", "Bar", "Foo"]);
        const { box, kept, scroll_bar } = await legend_heights(page);
        // The kept place is a pixel taller than the box (see `LEGEND_HEIGHT_SLACK`), so the entries fit, with no blank
        // row below them.
        expect(scroll_bar).toBe(0);
        expect(kept - box).toBeCloseTo(1, 0);
    }
});

// Edit the wire case of the points.automatic fixture: its automatic colors have the default empty color, and its first
// and fifth points are of the empty value, and are hidden if `is_empty_hidden`.
function edit_empty_points(is_empty_hidden: boolean): (input: ReturnType<typeof read_graph_input>) => void {
    return (input) => {
        const value = input.value as {
            data: { points: { entities: { mask: unknown } } };
            configuration: { points: { colors: { palette: unknown } } };
        };
        value.configuration.points.colors.palette = { kind: "AutomaticColors", empty_color: EMPTY_CATEGORY_COLOR };
        const categories = (input.buffers as unknown as { values: string[] }[])[2]?.values as string[];
        categories[0] = "";
        categories[4] = "";
        if (is_empty_hidden) {
            value.data.points.entities.mask = categories.map((category) => category !== "");
        }
    };
}

// The fill of the markers of each trace which Plotly drew, by the trace's name.
async function drawn_trace_fills(page: Page): Promise<Record<string, string[]>> {
    return page.evaluate((): Record<string, string[]> => {
        const element = (window as unknown as TestWindow).test_state.element;
        return Object.fromEntries(
            [...element.querySelectorAll("g.trace")].map((group): [string, string[]] => [
                (group as unknown as PlotlyTraceGroup).__data__[0]?.trace.name as string,
                [...group.querySelectorAll(".point")].map((point) => getComputedStyle(point).fill),
            ]),
        );
    });
}

test("show_graph draws the empty value of automatic colors in grey, and the other categories in their colors", async ({
    page,
}) => {
    await show_fixture(page, "points.automatic", { width: 640, height: 480 }, { edit_input: edit_empty_points(true) });
    const hidden_fills = await drawn_trace_fills(page);
    await show_fixture(page, "points.automatic", { width: 640, height: 480 }, { edit_input: edit_empty_points(false) });
    expect(await drawn_trace_fills(page)).toEqual({
        ...hidden_fills,
        "": ["rgb(128, 128, 128)", "rgb(128, 128, 128)"],
    });
});

test("show_graph shows the labels of a trace only while the legend shows the trace", async ({ page }) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    const all_annotations = await drawn_annotations(page);
    expect(Object.keys(all_annotations).sort()).toEqual(["A", "B", "C", "E", "H", "I", "K"]);
    const foo_annotations = Object.fromEntries(
        Object.entries(all_annotations).filter(([text]) => text !== "B" && text !== "H"),
    );
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 2);
    await expect.poll(() => drawn_annotations(page)).toEqual(foo_annotations);
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 3);
    await expect.poll(() => drawn_annotations(page)).toEqual(all_annotations);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react"]);
});

test("show_graph keeps a hidden trace and its labels hidden when the figure is drawn again", async ({ page }) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 2);
    const hidden_visibility = await traces_visibility(page);
    expect(hidden_visibility).toContain("legendonly");
    // The figure drawn again shows the labels, and Plotly keeps the trace hidden, so the labels are hidden again.
    await resize_element(page, { width: 800, height: 500 });
    await wait_calls(page, 4);
    await wait_frames(page, 3);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react", "react"]);
    expect(await traces_visibility(page)).toEqual(hidden_visibility);
    expect(Object.keys(await drawn_annotations(page)).sort()).toEqual(["A", "C", "E", "I", "K"]);
});

test("show_graph places the labels again for the ranges which a zoom, a pan or a reset shows", async ({ page }) => {
    const graph = free_points_graph("points.labels");
    await show_fixture(
        page,
        "points.labels",
        { width: 640, height: 480 },
        {
            edit_input: edit_free_size,
            is_measured_by_length: true,
        },
    );
    const full_offsets = await expect_placed_labels(page, graph, 1);
    const full = await shown_labels(page);

    await zoom_middle(page);
    expect(await expect_placed_labels(page, graph, 2)).not.toEqual(full_offsets);

    await drag_plot(page, [0.3, 0.3], [0.7, 0.6]);
    await expect_placed_labels(page, graph, 3);

    // A pan moves the points and their labels together, so the labels placed again keep their offsets, and the figure
    // isn't drawn again.
    const zoomed = await shown_labels(page);
    await relayout_shown(page, { dragmode: "pan" });
    await drag_plot(page, [0.5, 0.5], [0.3, 0.4]);
    await expect.poll(async () => (await shown_labels(page)).xs_range).not.toEqual(zoomed.xs_range);
    await page.waitForTimeout(DOUBLE_CLICK_WAIT);
    expect(await expect_placed_labels(page, graph, 3)).toEqual(zoomed.annotations);

    // The first double click resets the axes to the figure's ranges, and the next one autoranges them.
    await double_click_plot(page);
    expect(await expect_placed_labels(page, graph, 4)).toEqual(full_offsets);
    const reset = await shown_labels(page);
    expect([reset.xs_range, reset.ys_range]).toEqual([full.xs_range, full.ys_range]);
    await double_click_plot(page);
    await expect_placed_labels(page, graph, 5);
    const autoranged = await shown_labels(page);
    expect(autoranged.xs_range).not.toEqual(full.xs_range);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react", "react", "react"]);
});

// Move the mouse to the center of the text of the label of a point, as Plotly draws it, by the label's text.
async function hover_point_label(page: Page, text: string): Promise<void> {
    const place = await page.evaluate((label_text) => {
        const element = (window as unknown as TestWindow).test_state.element;
        const drawn_text = [...element.querySelectorAll("g.annotation text.annotation-text")].find(
            (annotation_text) => annotation_text.textContent === label_text,
        );
        if (drawn_text === undefined) {
            throw new Error(`no label ${label_text}`);
        }
        const box = drawn_text.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }, text);
    await page.mouse.move(place.x, place.y);
}

// The hover text of each annotation which Plotly shows (`null` if it has none).
async function shown_hover_texts(page: Page): Promise<readonly unknown[]> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const layout = (element as unknown as { readonly layout: unknown }).layout as {
            readonly annotations: readonly Record<string, unknown>[];
        };
        return layout.annotations.map((annotation) => annotation["hovertext"] ?? null);
    });
}

test("show_graph shows the hover of a label of a point on the point's color, also after placing it again", async ({
    page,
}) => {
    await show_fixture(page, "points.labels", { width: 640, height: 480 });
    await hover_point_label(page, "E");
    await wait_label(page, true);
    const label = await shown_label(page);
    expect(label.html).toContain('data-unformatted="E"');
    expect(label.parts.find((part) => part.tag === "path")?.computed).toContain("fill: rgb(31, 119, 180)");
    await page.mouse.move(0, 0);
    await wait_label(page, false);

    await zoom_middle(page);
    await wait_calls(page, 2);
    expect(await shown_hover_texts(page)).toEqual(["A", "C", "E", "I", "K"]);

    // Resetting the axes shows the label in the plot area again.
    await double_click_plot(page);
    await wait_calls(page, 3);
    await hover_point_label(page, "E");
    await wait_label(page, true);
    const placed_label = await shown_label(page);
    expect(placed_label.html).toContain('data-unformatted="E"');
    expect(placed_label.parts.find((part) => part.tag === "path")?.computed).toContain("fill: rgb(31, 119, 180)");
});

// An element which Plotly drew a figure in, as the emitter of its events, with the layout it shows, and the points of
// its traces which Plotly computed and the unique id of its figure (Plotly's internals).
interface PlotlyWatchedElement {
    readonly layout: PlotlyObject;
    readonly calcdata: unknown;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout: { readonly _uid: string };
    on(event_name: string, handler: () => void): void;
}

// What drawing the figure again did: whether Plotly computed the points of the traces again (which replaces the
// element's `calcdata`), and the number of times it plotted the whole figure (each emits a `plotly_beforeplot` event).
interface Redraw {
    readonly is_calculated: boolean;
    readonly n_plots: number;
}

// What a test watches in the page: the redraw of each react of the shown graph, the names of the relayout and react
// events of the element, in order, and the number of times Plotly plotted the whole figure.
interface Watched {
    readonly redraws: Redraw[];
    readonly events: string[];
    n_plots: number;
}

// The page's window, with what the test watches.
interface WatchedWindow extends TestWindow {
    watched: Watched;
}

// Watch the reacts of the shown graph, and the events of its element (see `Watched`).
async function watch_reacts(page: Page): Promise<void> {
    await page.evaluate(() => {
        const test_window = window as unknown as WatchedWindow;
        const { test_state } = test_window;
        const element = test_state.element as unknown as PlotlyWatchedElement;
        const watched: Watched = { redraws: [], events: [], n_plots: 0 };
        test_window.watched = watched;
        element.on("plotly_beforeplot", () => {
            watched.n_plots += 1;
        });
        for (const event_name of ["plotly_relayout", "plotly_react"]) {
            element.on(event_name, () => {
                watched.events.push(event_name);
            });
        }
        const plotly = test_state.plotly;
        const react = plotly.react.bind(plotly);
        plotly.react = async (plot_element, figure) => {
            const calcdata = element.calcdata;
            const n_plots = watched.n_plots;
            await react(plot_element, figure);
            watched.redraws.push({ is_calculated: element.calcdata !== calcdata, n_plots: watched.n_plots - n_plots });
        };
    });
}

// What the test watched in the page so far, once the reacts of the shown graph made some redraws.
async function watched_redraws(page: Page, n_redraws: number): Promise<Watched> {
    await page.waitForFunction(
        (n_redraws_so_far) => (window as unknown as WatchedWindow).watched.redraws.length === n_redraws_so_far,
        n_redraws,
    );
    return page.evaluate(() => (window as unknown as WatchedWindow).watched);
}

test("show_graph moves the labels without a relayout, and without computing or plotting the traces", async ({
    page,
}) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    await watch_reacts(page);
    const full = await shown_labels(page);
    await zoom_middle(page);
    expect((await watched_redraws(page, 1)).redraws).toEqual([{ is_calculated: false, n_plots: 0 }]);
    expect((await shown_labels(page)).annotations).not.toEqual(full.annotations);

    // Hiding a label computes the points of the traces again, and plots the whole figure, as a relayout does.
    await click_legend_entry(page, "Bar");
    const watched = await watched_redraws(page, 2);
    expect(watched.redraws[1]).toEqual({ is_calculated: true, n_plots: 1 });
    expect(watched.events).toEqual(["plotly_relayout", "plotly_react", "plotly_react"]);
    await wait_frames(page, 3);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react"]);

    // A relayout of the offset or the visibility of a label computes the points of the traces again, and plots the
    // whole figure.
    const relayout_redraws = await page.evaluate(async () => {
        const { Plotly: plotly, test_state, watched: watched_so_far } = window as unknown as WatchedWindow;
        const element = test_state.element as unknown as PlotlyWatchedElement;
        const annotations = element.layout["annotations"] as readonly PlotlyObject[];
        const arrow_index = annotations.findIndex((annotation) => annotation["showarrow"] === true);
        const arrow_annotation = annotations[arrow_index];
        if (arrow_annotation === undefined) {
            throw new Error("no label with a line");
        }
        const redraws: Redraw[] = [];
        for (const update of [
            { [`annotations[${String(arrow_index)}].ax`]: (arrow_annotation["ax"] as number) + 5 },
            { [`annotations[${String(arrow_index)}].visible`]: false },
        ]) {
            const calcdata = element.calcdata;
            const n_plots = watched_so_far.n_plots;
            await plotly.relayout(test_state.element, update);
            redraws.push({ is_calculated: element.calcdata !== calcdata, n_plots: watched_so_far.n_plots - n_plots });
        }
        return redraws;
    });
    const relayout_redraw: Redraw = { is_calculated: true, n_plots: 1 };
    expect(relayout_redraws).toEqual([relayout_redraw, relayout_redraw]);
});

// The labels of the points which Plotly drew: the box of each (by its text), and the HTML of each, without the unique
// id of the figure.
async function drawn_labels(page: Page): Promise<{ boxes: Record<string, readonly number[]>; html: string[] }> {
    const boxes = await drawn_annotations(page);
    const html = await page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const uid = (element as unknown as PlotlyWatchedElement)._fullLayout._uid;
        return [...element.querySelectorAll("g.annotation")].map((annotation) =>
            annotation.outerHTML.replaceAll(uid, "<uid>"),
        );
    });
    return { boxes, html };
}

test("show_graph draws the labels after a zoom and a click on the legend as Plotly's relayout of them does", async ({
    page,
}) => {
    const size = { width: 640, height: 480 };
    await show_fixture(page, "points.labels.categorical", size, { edit_input: edit_labeled_categories });
    const full = await shown_labels(page);
    await zoom_out_plot(page);
    await wait_calls(page, 2);
    expect((await shown_labels(page)).annotations).not.toEqual(full.annotations);
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 3);
    await wait_frames(page, 3);
    const reacted = await drawn_labels(page);
    expect(Object.keys(reacted.boxes).sort()).toEqual(["A", "C", "E", "I", "K"]);

    // The same figure, drawn afresh, with the same ranges and visibility of the traces, and the same offsets and
    // visibility of the labels set by relayouts.
    await page.evaluate(async (free_size) => {
        const { somegraphs, Plotly: plotly, test_state } = window as unknown as TestWindow;
        const element = test_state.element as unknown as {
            readonly data: readonly PlotlyObject[];
            readonly layout: PlotlyObject;
        };
        const ranges: PlotlyObject = {};
        for (const axis of ["xaxis", "yaxis"]) {
            ranges[`${axis}.range`] = [...((element.layout[axis] as PlotlyObject)["range"] as number[])];
        }
        const labels_update: PlotlyObject = {};
        (element.layout["annotations"] as readonly PlotlyObject[]).forEach((annotation, annotation_index) => {
            for (const field of ["ax", "ay", "xshift", "yshift", "visible"]) {
                if (field in annotation) {
                    labels_update[`annotations[${String(annotation_index)}].${field}`] = annotation[field];
                }
            }
        });
        const traces_visibility = element.data.map((trace) => trace["visible"]);
        test_state.shown.close();
        const figure = somegraphs.graph_to_figure(test_state.graph, { size: free_size });
        traces_visibility.forEach((visible, trace_index) => {
            if (visible !== undefined) {
                (figure.data[trace_index] as PlotlyObject)["visible"] = visible;
            }
        });
        await plotly.newPlot(test_state.element, figure);
        await plotly.relayout(test_state.element, ranges);
        await plotly.relayout(test_state.element, labels_update);
    }, size);
    await wait_frames(page, 3);
    expect(await drawn_labels(page)).toEqual(reacted);
});

test("show_graph keeps the ranges which the axes show, and places the labels for them, on a resize", async ({
    page,
}) => {
    const graph = free_points_graph("points.labels");
    await show_fixture(
        page,
        "points.labels",
        { width: 640, height: 480 },
        {
            edit_input: edit_free_size,
            is_measured_by_length: true,
        },
    );
    await zoom_middle(page);
    await wait_calls(page, 2);
    const zoomed = await shown_labels(page);
    await resize_element(page, { width: 800, height: 500 });
    await expect_placed_labels(page, graph, 3);
    const resized = await shown_labels(page);
    expect(resized.size).toEqual({ width: 800, height: 500 });
    expect([resized.xs_range, resized.ys_range]).toEqual([zoomed.xs_range, zoomed.ys_range]);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react"]);
});

// An edit of the wire case of a fixture.
type InputEdit = (input: ReturnType<typeof read_graph_input>) => void;

// The message of the graph of a fixture, after edits of its wire case.
function edited_message(name: string, edits: readonly InputEdit[]): PageMessage {
    const input = read_graph_input(name);
    for (const edit of edits) {
        edit(input);
    }
    return page_message(input);
}

// An edit of the configuration of a points fixture: the background color of its figure.
function edit_background(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as { readonly configuration: { readonly figure: { background_color: string } } };
    value.configuration.figure.background_color = "lightyellow";
}

// An edit of the data of a fixture: the title of its figure.
function edit_title(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as { readonly data: { figure_title: string | null } };
    value.data.figure_title = "A title";
}

// An edit of the configuration of a points fixture: its x axis has a log scale.
function edit_log_x(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly configuration: {
            readonly x_axis: { readonly scale: { log_base: string | null; log_regularization: number } };
        };
    };
    value.configuration.x_axis.scale.log_base = "Log10Base";
    value.configuration.x_axis.scale.log_regularization = 1;
}

// An edit of the data of a points fixture: its Xs are twice as large, and so is the range of its x axis.
function edit_double_xs(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as { readonly data: { readonly x: { readonly vector: { readonly $buffer: number } } } };
    const xs_buffer = value.data.x.vector.$buffer;
    (input as { buffers: typeof input.buffers }).buffers = input.buffers.map((buffer, index) =>
        index === xs_buffer ? { ...buffer, values: buffer.values.map((x) => 2 * Number(x)) } : buffer,
    );
}

// An edit of the configuration of a points fixture: its x axis is in percents, which moves its range.
function edit_percent_x(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly configuration: { readonly x_axis: { readonly scale: { percent: boolean } } };
    };
    value.configuration.x_axis.scale.percent = true;
}

// The ranges which the axes of the shown figure show.
async function shown_ranges(page: Page): Promise<readonly [readonly [number, number], readonly [number, number]]> {
    const shown = await shown_labels(page);
    return [shown.xs_range, shown.ys_range];
}

// Zoom out of the plot of the labeled categories, and hide the "Bar" category by a click on the legend. Each moves or
// hides labels. Returns the ranges which the axes showed before.
async function zoom_and_hide_bar(page: Page): Promise<ShownLabels> {
    const full = await shown_labels(page);
    await zoom_out_plot(page);
    await wait_calls(page, 2);
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 3);
    return full;
}

// Expect the "Bar" category and its labels to be hidden, or all the categories and their labels to be shown.
async function expect_bar_hidden(page: Page, is_hidden: boolean): Promise<void> {
    expect((await traces_visibility(page)).includes("legendonly")).toBe(is_hidden);
    const texts = is_hidden ? ["A", "C", "E", "I", "K"] : ["A", "B", "C", "E", "H", "I", "K"];
    await expect.poll(async () => Object.keys(await drawn_annotations(page)).sort()).toEqual(texts);
}

test("show_graph keeps the user's zoom after a configuration edit, and places the labels for it", async ({ page }) => {
    const edits = [edit_free_size, edit_background];
    const graph = edited_points_graph("points.labels", (input) => {
        for (const edit of edits) {
            edit(input);
        }
    });
    const size = { width: 640, height: 480 };
    await show_fixture(page, "points.labels", size, { edit_input: edit_free_size, is_measured_by_length: true });
    const full_ranges = await shown_ranges(page);
    await zoom_middle(page);
    await wait_calls(page, 2);
    const zoomed = await shown_labels(page);
    expect(await show_again(page, edited_message("points.labels", edits))).toBeNull();
    // The figure drawn again places the labels for the figure's ranges, and Plotly keeps the zoom, so the labels are
    // placed again for it.
    await expect_placed_labels(page, graph, 4);
    const shown = await shown_labels(page);
    expect([shown.xs_range, shown.ys_range]).toEqual([zoomed.xs_range, zoomed.ys_range]);
    expect(shown.annotations).toEqual(zoomed.annotations);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react", "react"]);
    // The edit kept the ranges of the figure, to which a double click returns.
    await double_click_plot(page);
    await expect.poll(async () => shown_ranges(page)).toEqual(full_ranges);
});

test("show_graph keeps a hidden category and its labels hidden after a configuration edit", async ({ page }) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    await click_legend_entry(page, "Bar");
    await wait_calls(page, 2);
    const edits = [edit_labeled_categories, edit_background];
    expect(await show_again(page, edited_message("points.labels.categorical", edits))).toBeNull();
    await wait_calls(page, 4);
    await expect_bar_hidden(page, true);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react", "react"]);
});

for (const [description, edit] of [
    ["a data edit", edit_title],
    ["a data edit which moves the ranges", edit_double_xs],
    ["a change of the log base of an axis", edit_log_x],
    ["a configuration edit which moves the ranges", edit_percent_x],
] as const) {
    test(`show_graph resets the user's zoom and hidden traces after ${description}`, async ({ page }) => {
        await show_fixture(
            page,
            "points.labels.categorical",
            { width: 640, height: 480 },
            {
                edit_input: edit_labeled_categories,
            },
        );
        const full = await zoom_and_hide_bar(page);
        const zoomed = await shown_labels(page);
        expect(
            await show_again(page, edited_message("points.labels.categorical", [edit_labeled_categories, edit])),
        ).toBeNull();
        await wait_calls(page, 5);
        await wait_frames(page, 3);
        await expect_bar_hidden(page, false);
        const shown = await shown_labels(page);
        expect(shown.xs_range).not.toEqual(zoomed.xs_range);
        if (edit === edit_title) {
            expect([shown.xs_range, shown.ys_range]).toEqual([full.xs_range, full.ys_range]);
        } else {
            expect(shown.xs_range).not.toEqual(full.xs_range);
        }
        expect((await plotly_calls(page)).map(([name]) => name)).toEqual([
            "newPlot",
            "react",
            "react",
            "purge",
            "newPlot",
        ]);
        // The figure is drawn fresh, so a double click returns to its ranges.
        await zoom_middle(page);
        await expect.poll(async () => shown_ranges(page)).not.toEqual([shown.xs_range, shown.ys_range]);
        await double_click_plot(page);
        await expect.poll(async () => shown_ranges(page)).toEqual([shown.xs_range, shown.ys_range]);
    });
}

test("show_graph keeps the zoom and the hidden traces after a label update, when the figure is drawn again", async ({
    page,
}) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    await zoom_and_hide_bar(page);
    // A label update after the zoom and the click on the legend: a pan of the zoomed plot.
    await relayout_shown(page, { dragmode: "pan" });
    await drag_plot(page, [0.5, 0.5], [0.4, 0.4]);
    await wait_calls(page, 4);
    const panned = await shown_labels(page);
    const edits = [edit_labeled_categories, edit_background];
    expect(await show_again(page, edited_message("points.labels.categorical", edits))).toBeNull();
    await wait_calls(page, 6);
    await wait_frames(page, 3);
    const shown = await shown_labels(page);
    expect([shown.xs_range, shown.ys_range]).toEqual([panned.xs_range, panned.ys_range]);
    await expect_bar_hidden(page, true);
    expect((await plotly_calls(page)).length).toBe(6);
});

test("show_graph keeps the zoom and the hidden traces on a resize, and places the labels for them", async ({
    page,
}) => {
    await show_fixture(
        page,
        "points.labels.categorical",
        { width: 640, height: 480 },
        {
            edit_input: edit_labeled_categories,
        },
    );
    await zoom_and_hide_bar(page);
    const zoomed = await shown_labels(page);
    await resize_element(page, { width: 800, height: 500 });
    // The figure drawn again shows the labels of the hidden category, which are hidden again.
    await wait_calls(page, 5);
    await wait_frames(page, 3);
    const resized = await shown_labels(page);
    expect(resized.size).toEqual({ width: 800, height: 500 });
    expect([resized.xs_range, resized.ys_range]).toEqual([zoomed.xs_range, zoomed.ys_range]);
    await expect_bar_hidden(page, true);
    expect((await plotly_calls(page)).length).toBe(5);
});

test("show_graph settles after a double click on a same_scale graph with labels", async ({ page }) => {
    await show_fixture(page, "points.labels.same_scale", { width: 640, height: 480 }, { is_measured_by_length: true });
    await page.waitForTimeout(DOUBLE_CLICK_WAIT);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot"]);
    await zoom_middle(page);
    await wait_calls(page, 2);
    // The first double click resets the axes, and the next one autoranges them. Each places the labels once at most,
    // and then nothing more is drawn.
    let n_calls = 2;
    for (let index = 0; index < 2; index += 1) {
        await double_click_plot(page);
        await page.waitForTimeout(DOUBLE_CLICK_WAIT);
        const n_clicked_calls = (await plotly_calls(page)).length;
        expect(n_clicked_calls - n_calls).toBeLessThanOrEqual(1);
        await page.waitForTimeout(DOUBLE_CLICK_WAIT);
        expect((await plotly_calls(page)).length).toBe(n_clicked_calls);
        n_calls = n_clicked_calls;
    }
    expect((await plotly_calls(page)).slice(1).every(([name]) => name === "react")).toBe(true);
});

// The page's first use of the WebAssembly module places the labels, within the synchronous `graph_to_figure`, which
// compiles the module synchronously.
test("graph_to_figure places the labels of points in a page as in Node, compiling WebAssembly synchronously", async ({
    page,
}) => {
    const graph_input = read_graph_input("points.labels");
    const graph_message = page_message(graph_input);
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    const annotations = await page.evaluate(
        ({ graph_message, length_width }) => {
            const { somegraphs } = window as unknown as TestWindow;
            somegraphs.set_text_measurer((text, font) => text.length * font.size * length_width);
            const graph = somegraphs.from_wire(
                graph_message.type,
                graph_message.json,
                graph_message.buffers.map((bytes) => Uint8Array.from(bytes)),
            ) as somegraphs_module.DrawnGraph;
            return somegraphs.graph_to_figure(graph).layout.annotations;
        },
        { graph_message, length_width: LENGTH_WIDTH },
    );
    set_text_measurer(length_text_width);
    const graph = wire_case_value(graph_input) as somegraphs_module.DrawnGraph;
    const expected_annotations = graph_to_figure(graph).layout.annotations as readonly PlotlyObject[];
    expect(expected_annotations.filter((annotation) => "ax" in annotation)).toHaveLength(5);
    expect(annotations).toEqual(expected_annotations);
});

for (const [bounds_description, x_bounds, y_bounds] of SAME_SCALE_BOUNDS) {
    for (const [shape, size] of FIGURE_SHAPES) {
        for (const is_free_size of [true, false]) {
            test(`same_scale_shown_ranges gives the ranges which Plotly shows, for ${bounds_description}, in a ${
                is_free_size ? "free" : "fixed"
            } ${shape} figure`, async ({ page }) => {
                const edit_input = same_scale_edit(x_bounds, y_bounds, is_free_size ? null : size);
                const graph = edited_points_graph("points.labels", edit_input);
                await show_fixture(page, "points.labels", size, { edit_input, is_measured_by_length: true });
                const [x_axis, y_axis, plot_size] = figure_axes(graph, size);
                expect_close_ranges(
                    await plotly_shown_ranges(page, [x_axis.domain, y_axis.domain]),
                    same_scale_shown_ranges(graph.configuration, x_axis.range, y_axis.range, plot_size),
                );
            });
        }
    }

    test(`show_graph places same_scale labels for the ranges which Plotly shows, for ${bounds_description}`, async ({
        page,
    }) => {
        const edit_input = same_scale_edit(x_bounds, y_bounds, null);
        const graph = edited_points_graph("points.labels", edit_input);
        await show_fixture(
            page,
            "points.labels",
            { width: 900, height: 400 },
            { edit_input, is_measured_by_length: true },
        );
        const full_offsets = await expect_same_scale_placed_labels(page, graph, 1);

        await zoom_middle(page);
        expect(await expect_same_scale_placed_labels(page, graph, 2)).not.toEqual(full_offsets);

        await double_click_plot(page);
        expect(await expect_same_scale_placed_labels(page, graph, 3)).toEqual(full_offsets);
        expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "react", "react"]);
    });
}

test("show_graph shows the error of an invalid graph in an error box which fits its element, and throws it", async ({
    page,
}) => {
    const message = page_message(read_invalid_fixture(INVALID_FIXTURE));
    const error = await show_failing(page, message, { width: 240, height: 120 });
    const lines = invalid_graph_lines(invalid_graph());
    expect(error).toBe(`InvalidGraphError: ${lines.at(-1) ?? ""}`);
    const box = await shown_error_box(page, `#${TEST_ELEMENT_ID}`);
    expect(box?.lines).toEqual(lines);
    expect(box?.message_white_space).toBe("pre");
    const placement = await page.evaluate((element_id) => {
        const element = document.getElementById(element_id);
        const box_element = element?.firstElementChild;
        if (element === null || box_element === null || box_element === undefined) {
            throw new Error("no error box");
        }
        const element_box = element.getBoundingClientRect();
        const box_box = box_element.getBoundingClientRect();
        return {
            is_inside:
                box_box.left >= element_box.left &&
                box_box.top >= element_box.top &&
                box_box.right <= element_box.right &&
                box_box.bottom <= element_box.bottom,
            is_scrolled: box_element.scrollHeight > box_element.clientHeight,
        };
    }, TEST_ELEMENT_ID);
    expect(placement).toEqual({ is_inside: true, is_scrolled: true });
});

for (const color_scheme of ["light", "dark"] as const) {
    test(`show_graph's error box is readable in the ${color_scheme} color scheme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: color_scheme });
        await show_failing(page, page_message(read_invalid_fixture(INVALID_FIXTURE)), { width: 640, height: 480 });
        const [background, text] = (await shown_error_box(page, `#${TEST_ELEMENT_ID}`))?.colors ?? ["", ""];
        const is_dark = color_scheme === "dark";
        expect(brightness(background) < 0.5).toBe(is_dark);
        expect(brightness(text) < 0.5).toBe(!is_dark);
    });
}

test("show_graph keeps the shown figure, dimmed under an error box, when an update fails, until one succeeds", async ({
    page,
}) => {
    await show_fixture(page, "points", { width: 640, height: 480 });
    const error = await show_again(page, page_message(read_invalid_fixture(INVALID_FIXTURE)));
    expect(error).toMatch(/^InvalidGraphError: /);
    expect((await shown_error_box(page, `#${TEST_ELEMENT_ID}`))?.lines).toEqual(invalid_graph_lines(invalid_graph()));

    // The figure stays, under a layer which covers exactly the element, and dims the figure.
    expect(await drawn_size(page)).toEqual([640, 480]);
    const cover = await page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        const layer = element.lastElementChild;
        if (layer === null) {
            throw new Error("no layer");
        }
        const element_box = element.getBoundingClientRect();
        const layer_box = layer.getBoundingClientRect();
        const center = document.elementFromPoint(
            element_box.left + element_box.width / 2,
            element_box.top + element_box.height / 2,
        );
        return {
            element_box: [element_box.left, element_box.top, element_box.width, element_box.height],
            layer_box: [layer_box.left, layer_box.top, layer_box.width, layer_box.height],
            is_center_covered: center !== null && layer.contains(center),
            layer_background: getComputedStyle(layer).backgroundColor,
        };
    });
    expect(cover.layer_box).toEqual(cover.element_box);
    expect(cover.is_center_covered).toBe(true);
    expect(cover.layer_background).toMatch(/ 0\.7\)$/);

    // The element is still live: a resize draws the shown figure again, under the box.
    await resize_element(page, { width: 800, height: 500 });
    await wait_calls(page, 2);
    expect((await plotly_calls(page))[1]).toEqual(["react", await expected_figure(page, { width: 800, height: 500 })]);
    expect(await shown_error_box(page, `#${TEST_ELEMENT_ID}`)).not.toBeNull();

    // An update which succeeds removes the box, and replaces the figure, whose hovers and resizes work.
    const heatmap_message = page_message(read_graph_input(HEATMAP));
    expect(await show_again(page, heatmap_message, page_message(read_placement_input(HEATMAP)))).toBeNull();
    expect(await shown_error_box(page, `#${TEST_ELEMENT_ID}`)).toBeNull();
    expect(
        await page.evaluate(() => {
            const element = (window as unknown as TestWindow).test_state.element;
            return [element.style.position, element.style.isolation];
        }),
    ).toEqual(["", ""]);
    // The figure has other data, so it is drawn fresh.
    const heatmap_figure = await expected_figure(page, { width: 800, height: 500 });
    expect((await plotly_calls(page)).slice(2)).toEqual([
        ["purge", ""],
        ["newPlot", heatmap_figure],
    ]);
    await hover_cell(page, 2, 3);
    await wait_label(page, true);
    expect((await shown_label(page)).html).toContain(
        'data-unformatted="YC&lt;br&gt;Y&lt;br&gt;R:Y&lt;br&gt;C&lt;br&gt;C:C"',
    );
    // The heatmap has gaps, so its ranges depend on its size, but a resize keeps the `uirevision` it was drawn with.
    await resize_element(page, { width: 640, height: 480 });
    await wait_calls(page, 5);
    const resized_figure = JSON.parse(await expected_figure(page, { width: 640, height: 480 })) as PlotlyFigure;
    const uirevision = (JSON.parse(heatmap_figure) as PlotlyFigure).layout["uirevision"];
    expect(resized_figure.layout["uirevision"]).not.toEqual(uirevision);
    const [name, figure] = (await plotly_calls(page))[4] ?? ["", ""];
    expect([name, JSON.parse(figure)]).toEqual([
        "react",
        { ...resized_figure, layout: { ...resized_figure.layout, uirevision } },
    ]);
    expect(await drawn_size(page)).toEqual([640, 480]);
});

test("show_graph shows only the latest of overlapping calls on an element", async ({ page }) => {
    // The earlier call's graph bundles a font, whose request is held until the later call is shown, then fails.
    const slow_font = new BundledFont({
        family: "Slow Font",
        url: "https://fonts.example/slow.woff2",
        integrity: LATO_FONTS.regular.integrity,
    });
    let release_font: () => void = () => undefined;
    const font_held = new Promise<void>((resolve) => {
        release_font = resolve;
    });
    await page.route(slow_font.url, async (route) => {
        await font_held;
        await route.abort();
    });
    const slow_graph = wire_case_value(read_graph_input("points")) as somegraphs_module.DrawnGraph;
    slow_graph.configuration.figure.fonts = [slow_font];
    const slow_wire = to_wire(slow_graph, "graph");
    const slow_message: PageMessage = {
        type: "PointsGraph",
        json: slow_wire.json,
        buffers: slow_wire.buffers.map((buffer) => Array.from(buffer)),
    };

    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    await page.evaluate(
        async ({ earlier_message, later_message, element_id }) => {
            const overlap_window = window as unknown as TestWindow & { earlier_result: Promise<string> };
            const somegraphs = overlap_window.somegraphs;
            const value_of = (message: PageMessage) =>
                somegraphs.from_wire(
                    message.type,
                    message.json,
                    message.buffers.map((bytes) => Uint8Array.from(bytes)),
                ) as somegraphs_module.DrawnGraph;
            const element = document.createElement("div");
            element.id = element_id;
            element.style.width = "640px";
            element.style.height = "480px";
            document.body.append(element);
            overlap_window.earlier_result = somegraphs.show_graph(element, value_of(earlier_message)).then(
                () => "shown",
                (error: unknown) => String(error),
            );
            await somegraphs.show_graph(element, value_of(later_message));
        },
        {
            earlier_message: slow_message,
            later_message: page_message(read_graph_input("points.continuous.log2.legend.width")),
            element_id: TEST_ELEMENT_ID,
        },
    );
    release_font();
    const earlier_result = await page.evaluate(
        async () => (window as unknown as { earlier_result: Promise<string> }).earlier_result,
    );
    expect(earlier_result).toMatch(/^FontLoadError: can't fetch the font: https:\/\/fonts\.example\/slow\.woff2\n/);
    expect(await shown_error_box(page, `#${TEST_ELEMENT_ID}`)).toBeNull();
    // The element shows one figure: the later graph's, whose width is fixed.
    expect(
        await page.evaluate((element_id) => {
            const element = document.getElementById(element_id);
            const svg = element?.querySelector("svg.main-svg");
            return [
                element?.querySelectorAll(".plot-container").length,
                svg?.getAttribute("width"),
                svg?.getAttribute("height"),
            ];
        }, TEST_ELEMENT_ID),
    ).toEqual([1, "900", "480"]);
});

test("show_graph stops when closed", async ({ page }) => {
    await show_fixture(page, "points", { width: 640, height: 480 });
    await page.evaluate(() => {
        (window as unknown as TestWindow).test_state.shown.close();
    });
    await resize_element(page, { width: 800, height: 500 });
    await wait_frames(page, 3);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "purge"]);
    expect(
        await page.evaluate(() => (window as unknown as TestWindow).test_state.element.querySelector("svg") === null),
    ).toBe(true);
});

test("place_heatmap places the heatmaps of SomeGraphs.jl in the browser as in Node", async ({ page }) => {
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    const names = graph_fixture_names().filter((name) => read_graph_input(name).type === "HeatmapGraph");
    expect(names.length).toBe(81);
    for (const name of names) {
        const graph = wire_case_value(read_graph_input(name));
        if (!(graph instanceof HeatmapGraph)) {
            throw new Error(`the fixture ${name} isn't a heatmap graph`);
        }
        const node_wire = to_wire(await place_heatmap(graph), "placement");
        const browser_wire = await page.evaluate(
            async (graph_message) => {
                const { somegraphs } = window as unknown as TestWindow;
                const browser_graph = somegraphs.from_wire(
                    graph_message.type,
                    graph_message.json,
                    graph_message.buffers.map((bytes) => Uint8Array.from(bytes)),
                ) as somegraphs_module.HeatmapGraph;
                const wire = somegraphs.to_wire(await somegraphs.place_heatmap(browser_graph), "placement");
                return { json: wire.json, buffers: wire.buffers.map((buffer) => Array.from(buffer)) };
            },
            page_message(read_graph_input(name)),
        );
        expect(browser_wire, name).toEqual({
            json: node_wire.json,
            buffers: node_wire.buffers.map((buffer) => Array.from(buffer)),
        });
    }
});
