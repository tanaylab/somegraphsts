import "../test/plotly_globals.ts";

import { expect, type Page, test } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import type { PlotlyObject, Range, Size, TraceHover } from "../src/render/common.ts";
import { graph_to_figure, graph_to_labeled_figure, point_labels_offsets } from "../src/render/graphs.ts";
import { place_heatmap } from "../src/render/heatmap_placement.ts";
import { same_scale_shown_ranges } from "../src/render/scatters.ts";
import { set_text_measurer } from "../src/render/text_widths.ts";
import { HeatmapGraph, PointsGraph, to_wire } from "../src/schema/types.ts";
import {
    graph_fixture_names,
    read_graph_input,
    read_placement_input,
    wire_case_message,
    wire_case_value,
    type WireMessage,
} from "../test/parity_fixtures.ts";

// A message of a value which the page reads with `from_wire`: the name of its type, its JSON text, and the bytes of
// its buffers.
interface PageMessage {
    readonly type: keyof somegraphs_module.SchemaTypes;
    readonly json: string;
    readonly buffers: readonly (readonly number[])[];
}

// A call of the plotly.js which the page gives `show_graph`: its name, and the JSON of its figure or its update (if
// any).
type PlotlyCall = readonly [string, string];

// What a test keeps in the page: the element which shows the graph, the graph and its placement, the calls of
// plotly.js, and the shown graph.
interface TestState {
    readonly element: HTMLElement;
    readonly graph: somegraphs_module.DrawnGraph;
    readonly placement: somegraphs_module.HeatmapGraphPlacement | undefined;
    readonly calls: PlotlyCall[];
    readonly shown: somegraphs_module.ShownGraph;
}

// The page's window, with the bundle, plotly.js and the state of the test.
interface TestWindow {
    readonly somegraphs: typeof somegraphs_module;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly Plotly: somegraphs_module.PlotlyLibrary;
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

// The group of a trace which Plotly drew, which holds the trace's calculated points. The first one has the trace.
interface PlotlyTraceGroup {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: readonly { readonly trace: { readonly index: number } }[];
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

// The width of each character of a text which is measured by its length, in units of the font size.
const LENGTH_WIDTH = 0.6;

// The width of a text, measured by its length. A page and the tests in Node both measure with it, so the renderer lays
// out the same figure in both.
function length_text_width(text: string, font_size: number): number {
    return text.length * font_size * LENGTH_WIDTH;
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
        async ({ graph_message, placement_message, size, length_width }) => {
            const test_window = window as unknown as TestWindow;
            const { somegraphs, Plotly: plotly } = test_window;
            if (length_width !== null) {
                somegraphs.set_text_measurer((text, font_size) => text.length * font_size * length_width);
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
                relayout: (plot_element, update) => {
                    calls.push(["relayout", JSON.stringify(update)]);
                    return plotly.relayout(plot_element, update);
                },
                purge: (plot_element) => {
                    calls.push(["purge", ""]);
                    plotly.purge(plot_element);
                },
                Fx: plotly.Fx,
            };
            const options = placement === undefined ? {} : { placement };
            const shown = await somegraphs.show_graph(element, graph, { ...options, plotly: recording_plotly });
            test_window.test_state = { element, graph, placement, calls, shown };
        },
        { graph_message, placement_message, size, length_width },
    );
    await page.waitForFunction(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        return element.querySelector("svg.main-svg") !== null;
    });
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

// The middle half of a range.
function middle_half([low, high]: readonly [number, number]): readonly [number, number] {
    const quarter = (high - low) / 4;
    return [low + quarter, high - quarter];
}

// Change the layout of the shown figure with plotly.js itself, as an action of the user does.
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
// of the labels, as an update of the figure's layout.
async function expect_placed_labels(page: Page, graph: PointsGraph, n_calls: number): Promise<PlotlyObject> {
    await wait_calls(page, n_calls);
    const shown = await shown_labels(page);
    return expect_labels_placed_for(graph, shown, [scaled_range(shown.xs_range), scaled_range(shown.ys_range)]);
}

// Wait until plotly.js was called some times, and expect the labels of the points of a graph with the same scale,
// which the page shows, to be placed for the size of the element and the ranges which Plotly shows along the whole
// plot area (see `plotly_shown_ranges`). Returns the offsets of the labels, as an update of the figure's layout.
async function expect_same_scale_placed_labels(page: Page, graph: PointsGraph, n_calls: number): Promise<PlotlyObject> {
    await wait_calls(page, n_calls);
    const shown = await shown_labels(page);
    const [x_axis, y_axis] = figure_axes(graph, shown.size);
    return expect_labels_placed_for(graph, shown, await plotly_shown_ranges(page, [x_axis.domain, y_axis.domain]));
}

// Expect the labels of the points which the page shows to be placed for the size of the element and the (scaled)
// `shown_ranges`. The fresh placement is made by the renderer in Node, which measures texts as the page does (see
// `show_fixture`). Returns the offsets of the labels, as an update of the figure's layout.
function expect_labels_placed_for(
    graph: PointsGraph,
    shown: ShownLabels,
    shown_ranges: readonly [Range, Range],
): PlotlyObject {
    set_text_measurer(length_text_width);
    const placed_offsets = point_labels_offsets(
        graph,
        { size: shown.size },
        {
            shown_ranges,
            placed: null,
            trace_per_label_annotation: new Map(),
        },
    );
    const shown_offsets = Object.fromEntries(
        Object.keys(placed_offsets).map((path) => {
            const match = /^annotations\[(\d+)\]\.(\w+)$/.exec(path);
            if (match === null) {
                throw new Error(`not an attribute of an annotation: ${path}`);
            }
            return [path, (shown.annotations[Number(match[1])] as PlotlyObject)[match[2] as string]];
        }),
    );
    expect(shown_offsets).toEqual(placed_offsets);
    return placed_offsets;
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
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "relayout", "relayout"]);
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
    await resize_element(page, { width: 800, height: 500 });
    await wait_calls(page, 3);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "relayout", "react"]);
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

    await relayout_shown(page, {
        "xaxis.range": middle_half(full.xs_range),
        "yaxis.range": middle_half(full.ys_range),
    });
    expect(await expect_placed_labels(page, graph, 2)).not.toEqual(full_offsets);

    await drag_plot(page, [0.3, 0.3], [0.7, 0.6]);
    await expect_placed_labels(page, graph, 3);

    await relayout_shown(page, { dragmode: "pan" });
    await drag_plot(page, [0.5, 0.5], [0.3, 0.4]);
    await expect_placed_labels(page, graph, 4);

    // The first double click resets the axes to the figure's ranges, and the next one autoranges them.
    await double_click_plot(page);
    expect(await expect_placed_labels(page, graph, 5)).toEqual(full_offsets);
    const reset = await shown_labels(page);
    expect([reset.xs_range, reset.ys_range]).toEqual([full.xs_range, full.ys_range]);
    await double_click_plot(page);
    await expect_placed_labels(page, graph, 6);
    const autoranged = await shown_labels(page);
    expect(autoranged.xs_range).not.toEqual(full.xs_range);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual([
        "newPlot",
        "relayout",
        "relayout",
        "relayout",
        "relayout",
        "relayout",
    ]);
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

    const full = await shown_labels(page);
    await relayout_shown(page, {
        "xaxis.range": middle_half(full.xs_range),
        "yaxis.range": middle_half(full.ys_range),
    });
    await wait_calls(page, 2);
    expect(await shown_hover_texts(page)).toEqual(["A", "C", "E", "I", "K"]);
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
    const full = await shown_labels(page);
    await relayout_shown(page, {
        "xaxis.range": middle_half(full.xs_range),
        "yaxis.range": middle_half(full.ys_range),
    });
    await wait_calls(page, 2);
    const zoomed = await shown_labels(page);
    await resize_element(page, { width: 800, height: 500 });
    await expect_placed_labels(page, graph, 3);
    const resized = await shown_labels(page);
    expect(resized.size).toEqual({ width: 800, height: 500 });
    expect([resized.xs_range, resized.ys_range]).toEqual([zoomed.xs_range, zoomed.ys_range]);
    expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "relayout", "react"]);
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
            somegraphs.set_text_measurer((text, font_size) => text.length * font_size * length_width);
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
        const full = await shown_labels(page);

        await relayout_shown(page, {
            "xaxis.range": middle_half(full.xs_range),
            "yaxis.range": middle_half(full.ys_range),
        });
        expect(await expect_same_scale_placed_labels(page, graph, 2)).not.toEqual(full_offsets);

        await double_click_plot(page);
        expect(await expect_same_scale_placed_labels(page, graph, 3)).toEqual(full_offsets);
        expect((await plotly_calls(page)).map(([name]) => name)).toEqual(["newPlot", "relayout", "relayout"]);
    });
}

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
    expect(names.length).toBe(75);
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
