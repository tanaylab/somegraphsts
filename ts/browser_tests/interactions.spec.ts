// The interactions which Plotly offers on the figures a graph's `show` draws, done by the real mouse and keyboard:
// the mode bar's buttons, drags in the plot and on the axes, double clicks, the mouse wheel, the axes' range boxes,
// clicks on the legends, hovers and selections. Each test also checks that the page logs no errors, and that the figure
// settles after each interaction. The tests whose titles have `@gate` are the gate's tier: a few tests, which do
// several interactions each, in one page. The other tests are the full matrix of the interactions and the graphs.
import "../test/plotly_globals.ts";

import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import type { PlotlyPointNumber, TraceHover } from "../src/render/common.ts";
import { graph_to_labeled_figure } from "../src/render/graphs.ts";
import { set_text_measurer } from "../src/render/text_widths.ts";
import { HeatmapGraph, PixelSize, PointsGraph } from "../src/schema/types.ts";
import { read_graph_input, read_placement_input, wire_case_value } from "../test/parity_fixtures.ts";
import { expect, test } from "./coverage.ts";
import {
    click_legend_entry,
    double_click_plot,
    DOUBLE_CLICK_WAIT,
    drag_plot,
    drawn_annotations,
    edit_background,
    edit_labeled_categories,
    edited_message,
    expect_labels_placed_for,
    hover_cell,
    hover_point,
    type InputEdit,
    length_text_width,
    page_message,
    plot_area_box,
    plotly_calls,
    resize_element,
    scaled_range,
    show_again,
    show_fixture,
    shown_labels,
    TEST_ELEMENT_ID,
    type TestWindow,
    traces_visibility,
    wait_label,
    wheel_at,
} from "./page_tools.ts";

// Where the mouse hovers to show a hover: a drawn point or bar of a trace (see `hover_point`), a point on the line of a
// trace (see `hover_line_point`), or a cell of a heatmap (see `hover_cell`).
type HoverTarget =
    | { readonly kind: "point"; readonly trace: number; readonly point: number }
    | { readonly kind: "line"; readonly trace: number; readonly point: number }
    | { readonly kind: "cell"; readonly row: number; readonly column: number };

// A graph the tests act on: a description, its fixture, an edit of its wire case (if any), where to hover it, whether
// Plotly can select its points, its labels of points (none, placed for the ranges of its axes, or placed for the
// lengthened ranges of the same scale), whether lines of its axes are drawn across the plot (which follow a zoom or a
// pan), and whether its y axis has a fixed range (which no zoom or pan changes).
interface GraphCase {
    readonly description: string;
    readonly fixture: string;
    readonly edit: InputEdit | null;
    readonly hover: HoverTarget;
    readonly is_selectable: boolean;
    readonly labels: "none" | "placed" | "same_scale";
    readonly has_axis_lines: boolean;
    readonly is_y_axis_fixed: boolean;
}

// The graphs of the tests of each interaction, one of each kind.
const GRAPH_CASES: readonly GraphCase[] = [
    {
        description: "a points graph with labels",
        fixture: "points.labels.categorical",
        edit: edit_labeled_categories,
        hover: { kind: "point", trace: 1, point: 1 },
        is_selectable: true,
        labels: "placed",
        has_axis_lines: true,
        is_y_axis_fixed: false,
    },
    {
        description: "a same_scale points graph with labels",
        fixture: "points.labels.same_scale",
        edit: null,
        hover: { kind: "point", trace: 0, point: 3 },
        is_selectable: true,
        labels: "same_scale",
        has_axis_lines: true,
        is_y_axis_fixed: false,
    },
    {
        description: "a lines graph",
        fixture: "lines.hovers.lines",
        edit: null,
        hover: { kind: "line", trace: 0, point: 5 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: true,
        is_y_axis_fixed: false,
    },
    {
        description: "a bars graph",
        fixture: "bars.vertical.hovers",
        edit: null,
        hover: { kind: "point", trace: 0, point: 2 },
        is_selectable: true,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
    {
        description: "a series bars graph",
        fixture: "series_bars.vertical.hovers.both",
        edit: null,
        hover: { kind: "point", trace: 0, point: 3 },
        is_selectable: true,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
    {
        description: "a distribution graph",
        fixture: "distribution.hovers.box_outliers",
        edit: null,
        hover: { kind: "point", trace: 0, point: 0 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: true,
    },
    {
        description: "a distributions graph",
        fixture: "distributions.hovers",
        edit: null,
        hover: { kind: "line", trace: 0, point: 10 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
    {
        description: "a heatmap with names",
        fixture: "heatmap.names",
        edit: null,
        hover: { kind: "cell", row: 0, column: 0 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
    {
        description: "a heatmap with a dendrogram",
        fixture: "heatmap.names.alternate.dendogram",
        edit: null,
        hover: { kind: "cell", row: 1, column: 1 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
    {
        description: "a heatmap with gaps",
        fixture: "heatmap.hovers.both.gaps",
        edit: null,
        hover: { kind: "cell", row: 0, column: 0 },
        is_selectable: false,
        labels: "none",
        has_axis_lines: false,
        is_y_axis_fixed: false,
    },
];

// The size of the element which shows the graph.
const ELEMENT_SIZE = { width: 640, height: 480 } as const;

// The time to wait for the figure to settle, in milliseconds. It is longer than Plotly's delay of a click on the legend
// (its `doubleClickDelay` is 500), after which the click hides or shows the trace. A figure which settled draws nothing
// in a second wait as long.
const SETTLE_WAIT = 750;

// The title of each button of the mode bar of a cartesian figure, by its role.
const BUTTONS = {
    download: "Download plot",
    share: "Share chart...",
    zoom: "Zoom",
    pan: "Pan",
    box_select: "Box Select",
    lasso_select: "Lasso Select",
    zoom_in: "Zoom in",
    zoom_out: "Zoom out",
    autoscale: "Autoscale",
    reset: "Reset axes",
} as const;

// The bytes which every PNG file starts with.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Each test shows its graph in a page of its own, so the tests of this file run in parallel.
test.describe.configure({ mode: "parallel" });

// The errors which the page of each test logged: its uncaught errors, and the errors of its console.
const page_errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
    const errors: string[] = [];
    page_errors.set(page, errors);
    page.on("pageerror", (error) => {
        errors.push(`page error: ${error.message}`);
    });
    page.on("console", (message) => {
        if (message.type() === "error") {
            errors.push(`console error: ${message.text()}`);
        }
    });
});

// Each test ends with no errors in its page.
test.afterEach(async ({ page }) => {
    expect(page_errors.get(page)).toEqual([]);
    expect(await overlapping_calls(page)).toEqual([]);
});

// The calls of plotly.js which started while an earlier one was pending (see `listen_to_plotly`).
async function overlapping_calls(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as { plotly_overlaps?: string[] }).plotly_overlaps ?? []);
}

// The handler of a Plotly event, whose argument depends on the event.
type PlotlyEventHandler = (event: never) => void;

// An element which Plotly drew a figure in, as the emitter of its events.
interface PlotlyEmitter {
    on(event_name: string, handler: PlotlyEventHandler): void;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    removeListener(event_name: string, handler: PlotlyEventHandler): void;
}

// A point of a Plotly hover or selection event: the (0-based) index of its trace, its number in its trace, its x and
// y, its custom data, and its trace with Plotly's defaults.
interface PlotlyEventPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly curveNumber: number;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly pointNumber: PlotlyPointNumber;
    readonly x: number;
    readonly y: number;
    readonly customdata?: unknown;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly fullData: { readonly xaxis: string; readonly yaxis: string };
}

// A point which a selection selected: the (0-based) index of its trace, its number in its trace, its x and y, its
// custom data, and the ids of the axes of its trace.
interface SelectedPoint {
    readonly curve_number: number;
    readonly point_number: PlotlyPointNumber;
    readonly x: number;
    readonly y: number;
    readonly customdata: unknown;
    readonly xaxis: string;
    readonly yaxis: string;
}

// What Plotly's events told the test: the number of full plots (`plotly_afterplot`), relayouts and restyles, the
// (0-based) index of the trace and the number of the last hovered point, the points of each selection, and the number
// of deselections.
interface PlotlyEvents {
    n_plots: number;
    n_relayouts: number;
    n_restyles: number;
    hovered: readonly [number, PlotlyPointNumber] | null;
    selections: SelectedPoint[][];
    n_deselections: number;
}

// The page's window, with what Plotly's events told the test, and the test's handlers of these events.
interface EventsWindow extends TestWindow {
    plotly_events?: PlotlyEvents;
    plotly_handlers?: Readonly<Record<string, PlotlyEventHandler>>;
    plotly_overlaps?: string[];
}

// Listen to Plotly's events in the element which shows the graph. A figure drawn fresh (by `purge` and `newPlot`) has
// no listeners, so this is done again after each graph shown fresh. It is done once for each event. Also record each
// call of plotly.js (`newPlot`, `react`, `relayout` or `purge`) which starts while the promise of an earlier one is
// pending, from now on.
async function listen_to_plotly(page: Page): Promise<void> {
    await page.evaluate(() => {
        const test_window = window as unknown as EventsWindow;
        if (test_window.plotly_overlaps === undefined) {
            const overlaps: string[] = [];
            test_window.plotly_overlaps = overlaps;
            const plotly = test_window.Plotly as unknown as Record<string, (...args: unknown[]) => unknown>;
            let n_pending = 0;
            for (const call_name of ["newPlot", "react", "relayout", "purge"]) {
                const call = (plotly[call_name] as (...args: unknown[]) => unknown).bind(plotly);
                plotly[call_name] = (...args: unknown[]): unknown => {
                    if (n_pending > 0) {
                        overlaps.push(`${call_name} while ${String(n_pending)} pending`);
                    }
                    const result = call(...args);
                    if (result instanceof Promise) {
                        n_pending += 1;
                        const done = (): void => {
                            n_pending -= 1;
                        };
                        void result.then(done, done);
                    }
                    return result;
                };
            }
        }
        const events = (test_window.plotly_events ??= {
            n_plots: 0,
            n_relayouts: 0,
            n_restyles: 0,
            hovered: null,
            selections: [],
            n_deselections: 0,
        });
        const handlers = (test_window.plotly_handlers ??= {
            plotly_afterplot: () => {
                events.n_plots += 1;
            },
            plotly_relayout: () => {
                events.n_relayouts += 1;
            },
            plotly_restyle: () => {
                events.n_restyles += 1;
            },
            plotly_hover: (event: { readonly points: readonly PlotlyEventPoint[] }) => {
                const point = event.points[0];
                events.hovered = point === undefined ? null : [point.curveNumber, point.pointNumber];
            },
            plotly_selected: (event: { readonly points: readonly PlotlyEventPoint[] } | undefined) => {
                events.selections.push(
                    (event?.points ?? []).map((point) => ({
                        curve_number: point.curveNumber,
                        point_number: point.pointNumber,
                        x: point.x,
                        y: point.y,
                        customdata: point.customdata ?? null,
                        xaxis: point.fullData.xaxis,
                        yaxis: point.fullData.yaxis,
                    })),
                );
            },
            plotly_deselect: () => {
                events.n_deselections += 1;
            },
        });
        const element = test_window.test_state.element as unknown as PlotlyEmitter;
        for (const [event_name, handler] of Object.entries(handlers)) {
            element.removeListener(event_name, handler);
            element.on(event_name, handler);
        }
    });
}

// What Plotly's events told the test so far.
async function plotly_events(page: Page): Promise<PlotlyEvents> {
    return page.evaluate(() => {
        const events = (window as unknown as EventsWindow).plotly_events;
        if (events === undefined) {
            throw new Error("no listeners of Plotly's events");
        }
        return events;
    });
}

// What drew the figure so far: the calls of plotly.js, and Plotly's full plots, relayouts and restyles.
interface DrawCounts {
    readonly n_calls: number;
    readonly n_plots: number;
    readonly n_relayouts: number;
    readonly n_restyles: number;
}

// What drew the figure so far.
async function draw_counts(page: Page): Promise<DrawCounts> {
    const events = await plotly_events(page);
    return {
        n_calls: (await plotly_calls(page)).length,
        n_plots: events.n_plots,
        n_relayouts: events.n_relayouts,
        n_restyles: events.n_restyles,
    };
}

// Expect the figure to settle after an interaction: after a wait, nothing draws it during a second wait. Since the
// counts `before` the interaction, the page called plotly.js at most `most_calls` times, and Plotly emitted at most one
// relayout and one restyle.
async function expect_settled(page: Page, before: DrawCounts, most_calls: number): Promise<void> {
    await page.waitForTimeout(SETTLE_WAIT);
    const settled = await draw_counts(page);
    await page.waitForTimeout(SETTLE_WAIT);
    expect(await draw_counts(page)).toEqual(settled);
    expect(settled.n_calls - before.n_calls).toBeLessThanOrEqual(most_calls);
    expect(settled.n_relayouts - before.n_relayouts).toBeLessThanOrEqual(1);
    expect(settled.n_restyles - before.n_restyles).toBeLessThanOrEqual(1);
}

// The names of the calls of plotly.js after the first `n_calls`.
async function call_names_after(page: Page, n_calls: number): Promise<string[]> {
    return (await plotly_calls(page)).slice(n_calls).map(([name]) => name);
}

// Resize the element which shows the graph, wait until the figure is drawn again for the new size, and expect it to
// settle, after at most `most_new_calls` calls of plotly.js.
async function resize_and_settle(page: Page, most_new_calls: number): Promise<void> {
    const before = await draw_counts(page);
    await resize_element(page, { width: 700, height: 500 });
    await expect.poll(async () => (await plotly_calls(page)).length).toBeGreaterThan(before.n_calls);
    await expect_settled(page, before, most_new_calls);
}

// The most calls of plotly.js which an interaction with the view makes: one which places the labels and the lines of
// the axes again, if any.
function most_calls(graph_case: GraphCase): number {
    return graph_case.labels === "none" && !graph_case.has_axis_lines ? 0 : 1;
}

// The edits of the wire case of the graph which the page of each test shows, after the edit of its case (if any).
const shown_edits = new WeakMap<Page, InputEdit[]>();

// Show the graph of a case in a new element, measuring texts by their lengths, and listen to Plotly's events.
async function show_case(page: Page, graph_case: GraphCase): Promise<void> {
    const edit = graph_case.edit;
    await show_fixture(page, graph_case.fixture, ELEMENT_SIZE, {
        ...(edit === null ? {} : { edit_input: edit }),
        is_measured_by_length: true,
    });
    shown_edits.set(page, []);
    await listen_to_plotly(page);
}

// Show the graph of a case again in its element, after another edit of its wire case (see `show_again`), and listen to
// Plotly's events. The graph keeps the earlier edits.
async function show_case_again(page: Page, graph_case: GraphCase, edit: InputEdit): Promise<void> {
    const shown = [...(shown_edits.get(page) ?? []), edit];
    shown_edits.set(page, shown);
    const edits = graph_case.edit === null ? shown : [graph_case.edit, ...shown];
    const placement_message = graph_case.fixture.startsWith("heatmap")
        ? page_message(read_placement_input(graph_case.fixture))
        : null;
    expect(await show_again(page, edited_message(graph_case.fixture, edits), placement_message)).toBeNull();
    await listen_to_plotly(page);
}

// The number of data edits so far (see `data_edit`).
let n_data_edits = 0;

// An edit of the data of a fixture: a title of its figure which no earlier data edit gave. So showing it again resets
// the view, and draws it fresh.
function data_edit(): InputEdit {
    n_data_edits += 1;
    const title = `Title ${String(n_data_edits)}`;
    return (input) => {
        (input.value as { readonly data: { figure_title: string | null } }).data.figure_title = title;
    };
}

// The graph of a case, as the tests in Node read it.
function case_graph(graph_case: GraphCase): somegraphs_module.DrawnGraph {
    const input = read_graph_input(graph_case.fixture);
    graph_case.edit?.(input);
    return wire_case_value(input) as somegraphs_module.DrawnGraph;
}

// The range of each axis which the figure shows, by the axis' name (e.g. `xaxis2`). Plotly writes into the layout the
// ranges which it computes.
async function shown_ranges(page: Page): Promise<Record<string, readonly [number, number]>> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            readonly layout: Record<string, { readonly range?: readonly [number, number] } | undefined>;
        };
        const ranges: Record<string, readonly [number, number]> = {};
        for (const [key, axis] of Object.entries(element.layout)) {
            const range = axis?.range;
            if (/^[xy]axis\d*$/.test(key) && range !== undefined) {
                ranges[key] = [range[0], range[1]];
            }
        }
        return ranges;
    });
}

// The range which an axis shows.
async function axis_range(page: Page, axis: string): Promise<readonly [number, number]> {
    const range = (await shown_ranges(page))[axis];
    if (range === undefined) {
        throw new Error(`no range of the ${axis}`);
    }
    return range;
}

// The span of a range.
function span(range: readonly [number, number]): number {
    return range[1] - range[0];
}

// Expect a range to be within a tiny fraction of its span of the expected one.
function expect_close_range(range: readonly [number, number], expected_range: readonly [number, number]): void {
    const tolerance = 1e-6 * Math.abs(span(expected_range));
    expect(Math.abs(range[0] - expected_range[0])).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(range[1] - expected_range[1])).toBeLessThanOrEqual(tolerance);
}

// The axes which match another axis, by their name (e.g. `xaxis3`), with the name of the axis they match (e.g.
// `xaxis`). The far axes of heatmap names on both sides match the near ones.
async function matching_axes(page: Page): Promise<Record<string, string>> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            readonly layout: Record<string, { readonly matches?: string } | undefined>;
        };
        const matched_axes: Record<string, string> = {};
        for (const [key, axis] of Object.entries(element.layout)) {
            const matches = axis?.matches;
            if (/^[xy]axis\d*$/.test(key) && matches !== undefined) {
                matched_axes[key] = `${matches.slice(0, 1)}axis${matches.slice(1)}`;
            }
        }
        return matched_axes;
    });
}

// Expect the main axes (`xaxis` and `yaxis`) to show the ranges they showed before. Expect each axis which matches a
// main axis to show the same range as it.
async function expect_ranges_of(page: Page, ranges: Record<string, readonly [number, number]>): Promise<void> {
    for (const axis of ["xaxis", "yaxis"]) {
        expect_close_range(await axis_range(page, axis), ranges[axis] ?? [Number.NaN, Number.NaN]);
    }
    for (const [axis, matched_axis] of Object.entries(await matching_axes(page))) {
        expect_close_range(await axis_range(page, axis), ranges[matched_axis] ?? [Number.NaN, Number.NaN]);
    }
}

// Expect the labels of the points of a case (if any) to be placed for the ranges which the axes show. The labels of a
// graph with the same scale are placed for the ranges which Plotly lengthens, which the tests of `show` check.
async function expect_labels_follow(page: Page, graph_case: GraphCase): Promise<void> {
    if (graph_case.labels !== "placed") {
        return;
    }
    const graph = case_graph(graph_case);
    if (!(graph instanceof PointsGraph)) {
        throw new Error(`not a points graph: ${graph_case.fixture}`);
    }
    const shown = await shown_labels(page);
    expect_labels_placed_for(graph, shown, [scaled_range(shown.xs_range), scaled_range(shown.ys_range)]);
}

// An element which Plotly drew a figure in, with the internals of Plotly which place the points of the traces.
interface PlotlyPlaceInternals {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullData: readonly {
        readonly type: string;
        readonly mode?: string;
        readonly visible: unknown;
        readonly x: ArrayLike<number>;
        readonly y: ArrayLike<number>;
        readonly xaxis: string;
        readonly yaxis: string;
    }[];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout: Readonly<
        Record<string, { readonly _offset: number; readonly d2p: (value: number) => number } | undefined>
    >;
}

// Move the mouse to a (0-based) point of the line of a trace (of a 0-based index). This uses Plotly's internals, which
// place the points.
async function hover_line_point(page: Page, trace_index: number, point_index: number): Promise<void> {
    const place = await page.evaluate(
        ([trace_number, point]) => {
            const element = (window as unknown as TestWindow).test_state.element;
            const internals = element as unknown as PlotlyPlaceInternals;
            const trace = internals._fullData[trace_number];
            if (trace === undefined) {
                throw new Error(`no trace ${String(trace_number)}`);
            }
            const x_axis = internals._fullLayout[`xaxis${trace.xaxis.slice(1)}`];
            const y_axis = internals._fullLayout[`yaxis${trace.yaxis.slice(1)}`];
            if (x_axis === undefined || y_axis === undefined) {
                throw new Error("no axes of the trace");
            }
            const box = element.getBoundingClientRect();
            return {
                x: box.left + element.clientLeft + x_axis._offset + x_axis.d2p(trace.x[point] as number),
                y: box.top + element.clientTop + y_axis._offset + y_axis.d2p(trace.y[point] as number),
            };
        },
        [trace_index, point_index] as const,
    );
    await page.mouse.move(place.x, place.y);
}

// Move the mouse to where a case is hovered.
async function hover_target(page: Page, target: HoverTarget): Promise<void> {
    switch (target.kind) {
        case "point":
            await hover_point(page, target.trace, target.point);
            break;
        case "line":
            await hover_line_point(page, target.trace, target.point);
            break;
        case "cell":
            await hover_cell(page, target.row, target.column);
            break;
    }
}

// The hover text which the page shows for a point (by its number) of a trace (by its 0-based index) of the graph of a
// case, as the renderer builds it in Node.
function expected_hover_text(graph_case: GraphCase, trace_index: number, point_number: PlotlyPointNumber): string {
    set_text_measurer(length_text_width);
    const graph = case_graph(graph_case);
    const options =
        graph instanceof HeatmapGraph
            ? {
                  placement: wire_case_value(
                      read_placement_input(graph_case.fixture),
                  ) as somegraphs_module.HeatmapGraphPlacement,
              }
            : {};
    const hover_per_trace = new Map<number, TraceHover>();
    graph_to_labeled_figure(graph, { ...options, size: new PixelSize(ELEMENT_SIZE) }, null, hover_per_trace);
    const trace_hover = hover_per_trace.get(trace_index);
    if (trace_hover === undefined) {
        throw new Error(`no hovers of the trace ${String(trace_index)} of ${graph_case.fixture}`);
    }
    return trace_hover(point_number).text;
}

// The text of the hover label which the figure shows, as Plotly keeps it in the label.
async function shown_hover_text(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element;
        return (
            element.querySelector("g.hoverlayer g.hovertext [data-unformatted]")?.getAttribute("data-unformatted") ??
            null
        );
    });
}

// Expect hovering where a case is hovered to show the hover of the hovered point, as the renderer builds it.
async function expect_hover(page: Page, graph_case: GraphCase): Promise<void> {
    await page.mouse.move(0, 0);
    await wait_label(page, false);
    await page.evaluate(() => {
        const events = (window as unknown as EventsWindow).plotly_events;
        if (events !== undefined) {
            events.hovered = null;
        }
    });
    await hover_target(page, graph_case.hover);
    await wait_label(page, true);
    const hovered = (await plotly_events(page)).hovered;
    if (hovered === null) {
        throw new Error("no hovered point");
    }
    expect(await shown_hover_text(page)).toBe(expected_hover_text(graph_case, hovered[0], hovered[1]));
    await page.mouse.move(0, 0);
    await wait_label(page, false);
}

// The titles of the buttons of the mode bar, in their order, with the title of Plotly's logo last.
async function modebar_titles(page: Page): Promise<string[]> {
    return page.evaluate((element_id) => {
        const element = document.getElementById(element_id);
        return [...(element?.querySelectorAll(".modebar [data-title]") ?? [])].map(
            (button) => button.getAttribute("data-title") ?? "",
        );
    }, TEST_ELEMENT_ID);
}

// Click a button of the mode bar, by its title. The mouse moves over the figure first, which shows the mode bar.
async function click_modebar(page: Page, title: string): Promise<void> {
    const box = await plot_area_box(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator(`#${TEST_ELEMENT_ID} .modebar-btn[data-title="${title}"]`).click();
}

// The drag mode of the figure, as Plotly uses it.
async function drag_mode(page: Page): Promise<string> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
            readonly _fullLayout: { readonly dragmode: string };
        };
        return element._fullLayout.dragmode;
    });
}

// The bounds of a drag box of the main subplot (`xy`), by its class: `nsewdrag` covers the plot area, `ewdrag` and
// `nsdrag` the middles of the x and y axes, and `wdrag`, `edrag`, `sdrag` and `ndrag` their ends.
async function drag_box_bounds(
    page: Page,
    drag_box: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await page.locator(`#${TEST_ELEMENT_ID} .draglayer .xy .${drag_box}`).boundingBox();
    if (box === null) {
        throw new Error(`no ${drag_box}`);
    }
    return box;
}

// Drag a drag box of the main subplot (see `drag_box_bounds`) from its center by some pixels.
async function drag_at_drag_box(page: Page, drag_box: string, dx: number, dy: number): Promise<void> {
    const box = await drag_box_bounds(page, drag_box);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 10 });
    await page.mouse.up();
}

// Drag a drag box of the main subplot (see `drag_at_drag_box`) of an axis with a fixed range, and expect the figure to
// show the same ranges, without a draw.
async function expect_inert_drag_box(page: Page, drag_box: string, dx: number, dy: number): Promise<void> {
    const ranges = await shown_ranges(page);
    const before = await draw_counts(page);
    await drag_at_drag_box(page, drag_box, dx, dy);
    await expect_settled(page, before, 0);
    expect(await draw_counts(page)).toEqual(before);
    expect(await shown_ranges(page)).toEqual(ranges);
}

// Turn the mouse wheel over the middle of the plot area, away from the user, which zooms out.
async function wheel_plot(page: Page): Promise<void> {
    const box = await plot_area_box(page);
    await wheel_at(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 3);
}

// Type an end of the range of the x axis into the box which a click on the end of the axis opens, as the user does.
// The waits keep Plotly from counting the click as part of a double click.
async function type_x_range_end(page: Page, value: number): Promise<void> {
    await page.waitForTimeout(DOUBLE_CLICK_WAIT);
    const box = await drag_box_bounds(page, "edrag");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const editable = page.locator(".plugin-editable");
    await editable.waitFor();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(String(value));
    await page.keyboard.press("Enter");
    await editable.waitFor({ state: "detached" });
}

// A box of the page, in pixels: its left, top, right and bottom.
type PixelBox = readonly [number, number, number, number];

// Drag a selection over the plot area, in the box mode or the lasso mode of the mode bar, from a fraction of its width
// and its height to another. A lasso goes around the box. Returns the box in pixels.
async function drag_selection(
    page: Page,
    from: readonly [number, number],
    to: readonly [number, number],
    is_lasso: boolean,
): Promise<PixelBox> {
    const plot = await plot_area_box(page);
    const left = plot.x + from[0] * plot.width;
    const top = plot.y + from[1] * plot.height;
    const right = plot.x + to[0] * plot.width;
    const bottom = plot.y + to[1] * plot.height;
    await page.mouse.move(left, top);
    await page.mouse.down();
    if (is_lasso) {
        for (const [x, y] of [
            [right, top],
            [right, bottom],
            [left, bottom],
            [left, top + 1],
        ] as const) {
            await page.mouse.move(x, y, { steps: 10 });
        }
    } else {
        await page.mouse.move(right, bottom, { steps: 10 });
    }
    await page.mouse.up();
    return [Math.min(left, right), Math.min(top, bottom), Math.max(left, right), Math.max(top, bottom)];
}

// The points which a selection in a box of the page got wrong, with a margin in pixels: each selected point outside the
// box, and each point of a trace of markers inside it which isn't selected. This uses Plotly's internals, which place
// the points.
async function wrongly_selected(page: Page, selected: readonly SelectedPoint[], box: PixelBox): Promise<string[]> {
    return page.evaluate(
        ({ selected_points, pixel_box }) => {
            const margin = 3;
            const element = (window as unknown as TestWindow).test_state.element;
            const internals = element as unknown as PlotlyPlaceInternals;
            const element_box = element.getBoundingClientRect();
            const pixel = (axis_id: string, value: number, is_x: boolean): number => {
                const axis = internals._fullLayout[`${is_x ? "x" : "y"}axis${axis_id.slice(1)}`];
                if (axis === undefined) {
                    throw new Error(`no axis ${axis_id}`);
                }
                return (
                    (is_x ? element_box.left + element.clientLeft : element_box.top + element.clientTop) +
                    axis._offset +
                    axis.d2p(value)
                );
            };
            const [left, top, right, bottom] = pixel_box;
            // 1 if inside the box by more than the margin, -1 if outside it by more than the margin, else 0.
            const side = (x: number, y: number): number => {
                const distance = Math.min(x - left, right - x, y - top, bottom - y);
                return distance > margin ? 1 : distance < -margin ? -1 : 0;
            };
            const wrong: string[] = [];
            const selected_keys = new Set<string>();
            for (const point of selected_points) {
                selected_keys.add(`${String(point.curve_number)}:${JSON.stringify(point.point_number)}`);
                const x = pixel(point.xaxis, point.x, true);
                const y = pixel(point.yaxis, point.y, false);
                if (side(x, y) < 0) {
                    wrong.push(`selected outside: ${JSON.stringify(point)}`);
                }
            }
            internals._fullData.forEach((trace, trace_index) => {
                if (trace.type !== "scatter" || trace.visible !== true || !(trace.mode ?? "").includes("markers")) {
                    return;
                }
                for (let point_index = 0; point_index < trace.x.length; point_index += 1) {
                    const x = pixel(trace.xaxis, trace.x[point_index] as number, true);
                    const y = pixel(trace.yaxis, trace.y[point_index] as number, false);
                    const key = `${String(trace_index)}:${String(point_index)}`;
                    if (side(x, y) > 0 && !selected_keys.has(key)) {
                        wrong.push(`not selected inside: ${key}`);
                    }
                }
            });
            return wrong;
        },
        { selected_points: selected, pixel_box: box },
    );
}

// Select by a drag in the box mode or the lasso mode (whichever the mode bar shows now) over a box of the plot area,
// from a fraction of its width and its height to another (by default, over its top left), and expect Plotly to emit the
// selected points, which are those in the box. Returns the selected points.
async function expect_selection(
    page: Page,
    is_lasso: boolean,
    from: readonly [number, number] = [0.02, 0.02],
    to: readonly [number, number] = [0.7, 0.7],
): Promise<readonly SelectedPoint[]> {
    const n_selections = (await plotly_events(page)).selections.length;
    const box = await drag_selection(page, from, to, is_lasso);
    await expect.poll(async () => (await plotly_events(page)).selections.length).toBe(n_selections + 1);
    const selected = (await plotly_events(page)).selections[n_selections] ?? [];
    expect(selected.length).toBeGreaterThan(0);
    expect(await wrongly_selected(page, selected, box)).toEqual([]);
    return selected;
}

// Deselect by a double click, and expect the hover to show. While a selection is shown, Plotly emits no hover over the
// bars of a bars graph (also without `show`), so the hover is checked after the deselection.
async function expect_hover_after_deselecting(page: Page, graph_case: GraphCase): Promise<void> {
    const n_deselections = (await plotly_events(page)).n_deselections;
    await double_click_plot(page);
    await expect.poll(async () => (await plotly_events(page)).n_deselections).toBe(n_deselections + 1);
    await expect_settled(page, await draw_counts(page), 0);
    await expect_hover(page, graph_case);
}

// The selections which Plotly shows (in its layout), and the selected points of each trace (`null` if none).
async function shown_selections(page: Page): Promise<{ selections: unknown[]; selected_points: unknown[] }> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            readonly layout: { readonly selections?: unknown[] };
            readonly data: readonly { readonly selectedpoints?: unknown }[];
        };
        return {
            selections: element.layout.selections ?? [],
            selected_points: element.data.map((trace) => trace.selectedpoints ?? null),
        };
    });
}

// Reset the view by a double click, and expect the main axes to show the ranges they showed before.
async function reset_view(
    page: Page,
    graph_case: GraphCase,
    initial: Record<string, readonly [number, number]>,
): Promise<void> {
    const before = await draw_counts(page);
    await double_click_plot(page);
    await expect.poll(async () => axis_range(page, "xaxis")).toEqual(initial["xaxis"]);
    await expect_settled(page, before, most_calls(graph_case));
    await expect_ranges_of(page, initial);
    await expect_labels_follow(page, graph_case);
}

// Each step below does an interaction with a shown graph and checks it. A step starts with the view the graph was shown
// with, in the zoom mode, and ends so, unless it says otherwise.

// Expect the mode bar to have Plotly's buttons of a cartesian figure, with those of the selections if Plotly can select
// the graph's points. The download button of `show` replaces Plotly's own, after Plotly's other buttons.
async function expect_modebar_buttons(page: Page, graph_case: GraphCase): Promise<void> {
    const select_buttons = graph_case.is_selectable ? [BUTTONS.box_select, BUTTONS.lasso_select] : [];
    expect(await modebar_titles(page)).toEqual([
        BUTTONS.zoom,
        BUTTONS.pan,
        ...select_buttons,
        BUTTONS.zoom_in,
        BUTTONS.zoom_out,
        BUTTONS.autoscale,
        BUTTONS.reset,
        BUTTONS.download,
        "Produced with Plotly.js (v4.3.1)",
    ]);
}

// Zoom by a drag in the plot, then reset the zoom by a double click.
async function zoom_by_drag(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const before = await draw_counts(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeLessThan(span(initial["xaxis"] ?? [0, 0]));
    await expect_settled(page, before, most_calls(graph_case));
    const zoomed = await shown_ranges(page);
    for (const axis of graph_case.is_y_axis_fixed ? ["xaxis"] : ["xaxis", "yaxis"]) {
        const range = zoomed[axis] ?? [0, 0];
        const initial_range = initial[axis] ?? [0, 0];
        expect(span(range)).toBeLessThan(span(initial_range));
        expect(range[0]).toBeGreaterThanOrEqual(Math.min(...initial_range));
        expect(range[1]).toBeLessThanOrEqual(Math.max(...initial_range));
    }
    if (graph_case.is_y_axis_fixed) {
        expect(zoomed["yaxis"]).toEqual(initial["yaxis"]);
    }
    await expect_labels_follow(page, graph_case);
    await reset_view(page, graph_case, initial);
    await expect_hover(page, graph_case);
}

// Pan by a drag in the pan mode, then go back to the zoom mode, and reset the view.
async function pan_by_drag(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    await click_modebar(page, BUTTONS.pan);
    expect(await drag_mode(page)).toBe("pan");
    const before = await draw_counts(page);
    await drag_plot(page, [0.5, 0.5], [0.3, 0.4]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, before, most_calls(graph_case));
    // The drag moved the mouse left and up, so the plot shows larger xs and smaller ys (unless the y axis is fixed).
    const panned_x = await axis_range(page, "xaxis");
    const panned_y = await axis_range(page, "yaxis");
    const initial_x = initial["xaxis"] ?? [Number.NaN, Number.NaN];
    const initial_y = initial["yaxis"] ?? [Number.NaN, Number.NaN];
    expect(panned_x[0]).toBeGreaterThan(initial_x[0]);
    if (graph_case.is_y_axis_fixed) {
        expect(panned_y).toEqual(initial_y);
    } else {
        expect(panned_y[0]).toBeLessThan(initial_y[0]);
    }
    expect(span(panned_x)).toBeCloseTo(span(initial_x), 6);
    expect(span(panned_y)).toBeCloseTo(span(initial_y), 6);
    await expect_labels_follow(page, graph_case);
    await click_modebar(page, BUTTONS.zoom);
    expect(await drag_mode(page)).toBe("zoom");
    await reset_view(page, graph_case, initial);
}

// Zoom in and out, autoscale, and reset the axes, by the mode bar.
async function zoom_by_modebar(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const initial_x = initial["xaxis"] ?? [0, 0];
    let before = await draw_counts(page);
    await click_modebar(page, BUTTONS.zoom_in);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeLessThan(span(initial_x));
    await expect_settled(page, before, most_calls(graph_case));
    expect(span(await axis_range(page, "xaxis")) / span(initial_x)).toBeCloseTo(0.5, 6);
    await expect_labels_follow(page, graph_case);

    before = await draw_counts(page);
    await click_modebar(page, BUTTONS.zoom_out);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeGreaterThan(0.75 * span(initial_x));
    await expect_settled(page, before, most_calls(graph_case));
    await expect_ranges_of(page, initial);
    await expect_labels_follow(page, graph_case);

    await click_modebar(page, BUTTONS.zoom_out);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeGreaterThan(1.5 * span(initial_x));
    before = await draw_counts(page);
    await click_modebar(page, BUTTONS.autoscale);
    await expect
        .poll(async () =>
            page.evaluate(
                () =>
                    (
                        (window as unknown as TestWindow).test_state.element as unknown as {
                            readonly layout: { readonly xaxis: { readonly autorange?: unknown } };
                        }
                    ).layout.xaxis.autorange,
            ),
        )
        .toBe(true);
    await expect_settled(page, before, most_calls(graph_case));
    await expect_labels_follow(page, graph_case);

    before = await draw_counts(page);
    await click_modebar(page, BUTTONS.reset);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeCloseTo(span(initial_x), 6);
    await expect_settled(page, before, most_calls(graph_case));
    await expect_ranges_of(page, initial);
    await expect_labels_follow(page, graph_case);
    await expect_hover(page, graph_case);
}

// Zoom out by the mouse wheel, then reset the view.
async function zoom_by_wheel(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const initial_x = await axis_range(page, "xaxis");
    const before = await draw_counts(page);
    await wheel_plot(page);
    await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeGreaterThan(span(initial_x));
    // Each turn of the wheel relayouts, so the settling counts start after them.
    await page.waitForTimeout(SETTLE_WAIT);
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    expect((await draw_counts(page)).n_calls - before.n_calls).toBeLessThanOrEqual(3 * most_calls(graph_case));
    await expect_labels_follow(page, graph_case);
    await expect_hover(page, graph_case);
    await reset_view(page, graph_case, initial);
}

// Pan each axis alone by a drag of its middle, then reset the view.
async function drag_axes_middles(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    let before = await draw_counts(page);
    await drag_at_drag_box(page, "ewdrag", -60, 0);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, before, most_calls(graph_case));
    const x_panned = await shown_ranges(page);
    expect(span(x_panned["xaxis"] ?? [0, 0])).toBeCloseTo(span(initial["xaxis"] ?? [0, 0]), 6);
    expect(x_panned["yaxis"]).toEqual(initial["yaxis"]);
    await expect_labels_follow(page, graph_case);
    if (graph_case.is_y_axis_fixed) {
        await expect_inert_drag_box(page, "nsdrag", 0, 40);
        await reset_view(page, graph_case, initial);
        return;
    }

    before = await draw_counts(page);
    await drag_at_drag_box(page, "nsdrag", 0, 40);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(initial["yaxis"]);
    await expect_settled(page, before, most_calls(graph_case));
    const y_panned = await shown_ranges(page);
    expect(span(y_panned["yaxis"] ?? [0, 0])).toBeCloseTo(span(initial["yaxis"] ?? [0, 0]), 6);
    expect(y_panned["xaxis"]).toEqual(x_panned["xaxis"]);
    await expect_labels_follow(page, graph_case);
    await reset_view(page, graph_case, initial);
}

// Stretch each end of each axis alone by a drag of the end, then reset the view.
async function drag_axes_ends(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const initial_x = initial["xaxis"] ?? [0, 0];
    const initial_y = initial["yaxis"] ?? [0, 0];
    let before = await draw_counts(page);
    await drag_at_drag_box(page, "edrag", -40, 0);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial_x);
    await expect_settled(page, before, most_calls(graph_case));
    // With the same scale, Plotly lengthens the range of the other axis to keep the scale.
    const is_same_scale = graph_case.labels === "same_scale";
    const x_stretched = await shown_ranges(page);
    expect(x_stretched["xaxis"]?.[0]).toBe(initial_x[0]);
    expect(x_stretched["xaxis"]?.[1]).not.toBe(initial_x[1]);
    if (!is_same_scale) {
        expect(x_stretched["yaxis"]).toEqual(initial_y);
    }
    await expect_labels_follow(page, graph_case);
    if (graph_case.is_y_axis_fixed) {
        await expect_inert_drag_box(page, "ndrag", 0, 30);
        await reset_view(page, graph_case, initial);
        return;
    }

    const stretched_y = x_stretched["yaxis"] ?? [Number.NaN, Number.NaN];
    before = await draw_counts(page);
    await drag_at_drag_box(page, "ndrag", 0, 30);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(stretched_y);
    await expect_settled(page, before, most_calls(graph_case));
    const y_stretched = await shown_ranges(page);
    expect(y_stretched["yaxis"]?.[1]).not.toBe(stretched_y[1]);
    if (!is_same_scale) {
        expect(y_stretched["yaxis"]?.[0]).toBe(stretched_y[0]);
        expect(y_stretched["xaxis"]).toEqual(x_stretched["xaxis"]);
    }
    await expect_labels_follow(page, graph_case);
    await reset_view(page, graph_case, initial);
}

// Type an end of the x axis into its range box, then reset the view.
async function type_range_end(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const [low, high] = await axis_range(page, "xaxis");
    const middle = Number(((low + high) / 2).toPrecision(4));
    const before = await draw_counts(page);
    await type_x_range_end(page, middle);
    if (graph_case.labels === "same_scale") {
        // Plotly moves the range to keep the same scale, so the typed end moves only part of the way. Plotly moves
        // it after the labels are placed for the typed end, so they are placed again for the moved range (see
        // `draw_again` in show_graph.ts).
        await expect.poll(async () => (await axis_range(page, "xaxis"))[1]).toBeLessThan(high);
        await expect_settled(page, before, 2);
    } else {
        await expect.poll(async () => (await axis_range(page, "xaxis"))[1]).toBe(middle);
        await expect_settled(page, before, most_calls(graph_case));
        expect((await axis_range(page, "xaxis"))[0]).toBe(low);
    }
    await expect_labels_follow(page, graph_case);
    await reset_view(page, graph_case, initial);
}

// Type an end of the x axis into its range box past its other end, which reverses the axis, then reset the view by a
// double click. This ends with the x axis reversed if it was autoranged.
async function type_reversed_range_end(page: Page, graph_case: GraphCase): Promise<void> {
    const [low, high] = await axis_range(page, "xaxis");
    const below = Number((low - (high - low) / 2).toPrecision(4));
    const before = await draw_counts(page);
    await type_x_range_end(page, below);
    if (graph_case.labels === "same_scale") {
        // Plotly moves the reversed range to keep the same scale, and the labels are placed again for it, as for a
        // typed end (see `type_range_end`).
        await expect.poll(async () => span(await axis_range(page, "xaxis"))).toBeLessThan(0);
        await expect_settled(page, before, 2);
    } else {
        await expect.poll(async () => (await axis_range(page, "xaxis"))[1]).toBe(below);
        await expect_settled(page, before, most_calls(graph_case));
        expect((await axis_range(page, "xaxis"))[0]).toBe(low);
    }
    await expect_labels_follow(page, graph_case);
    // A double click returns to the initial range, or autoranges an axis which had none. Plotly keeps an
    // autoranged axis reversed.
    await double_click_plot(page);
    await expect
        .poll(async () => [...(await axis_range(page, "xaxis"))].sort((left, right) => left - right))
        .toEqual([low, high]);
    await expect_hover(page, graph_case);
}

// Type an end of the x axis into its range box equal to its other end, which empties its range, then reset the view by
// a double click. Plotly shows the empty range, and the labels of the points (if any) stay as they are.
async function type_empty_range_end(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const [low] = await axis_range(page, "xaxis");
    const annotations = graph_case.labels === "none" ? null : (await shown_labels(page)).annotations;
    const before = await draw_counts(page);
    await type_x_range_end(page, low);
    await expect.poll(async () => axis_range(page, "xaxis")).toEqual([low, low]);
    await expect_settled(page, before, 0);
    if (annotations !== null) {
        expect((await shown_labels(page)).annotations).toEqual(annotations);
    }
    await reset_view(page, graph_case, initial);
}

// Download the figure as a PNG by the mode bar's download menu. The file is named by the graph kind's default base
// path.
async function download_png(page: Page, graph_case: GraphCase): Promise<void> {
    const before = await draw_counts(page);
    const download = page.waitForEvent("download");
    await click_modebar(page, BUTTONS.download);
    await page.getByRole("menuitem", { name: "PNG" }).click();
    const downloaded = await download;
    const base_path = await page.evaluate(() => {
        const { somegraphs, test_state } = window as unknown as TestWindow;
        return somegraphs.DEFAULT_BASE_PATHS[test_state.graph.kind];
    });
    expect(downloaded.suggestedFilename()).toBe(`${base_path}.png`);
    const bytes = readFileSync(await downloaded.path());
    expect(bytes.length).toBeGreaterThan(1000);
    expect([...bytes.subarray(0, PNG_SIGNATURE.length)]).toEqual(PNG_SIGNATURE);
    await expect_settled(page, before, 0);
    await expect_hover(page, graph_case);
}

// Hover after a zoom, a configuration edit, a resize and a data edit. This ends with the graph resized, and drawn fresh
// by the data edit.
async function hover_after_changes(page: Page, graph_case: GraphCase): Promise<void> {
    await expect_hover(page, graph_case);
    const n_relayouts = (await draw_counts(page)).n_relayouts;
    await click_modebar(page, BUTTONS.zoom_out);
    await expect.poll(async () => (await draw_counts(page)).n_relayouts).toBe(n_relayouts + 1);
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    await expect_hover(page, graph_case);
    // A configuration edit keeps the view, so the figure is drawn by `react`.
    let n_calls = (await plotly_calls(page)).length;
    await show_case_again(page, graph_case, edit_background);
    expect(await call_names_after(page, n_calls)).not.toContain("purge");
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    await expect_hover(page, graph_case);
    await resize_and_settle(page, 1 + most_calls(graph_case));
    await expect_hover(page, graph_case);
    // A data edit resets the view, so the figure is drawn fresh.
    n_calls = (await plotly_calls(page)).length;
    await show_case_again(page, graph_case, data_edit());
    expect(await call_names_after(page, n_calls)).toContain("purge");
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    await expect_hover(page, graph_case);
}

// Resize the page's window, which keeps the figure as it is, since the element's size is fixed.
async function resize_window(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    const before = await draw_counts(page);
    await page.setViewportSize({ width: 900, height: 700 });
    await expect_settled(page, before, 0);
    expect(await draw_counts(page)).toEqual(before);
    expect(await shown_ranges(page)).toEqual(initial);
    await expect_hover(page, graph_case);
}

// Zoom, then show the graph again after a configuration edit, which keeps the zoom, then reset it by a double click.
// This ends with the graph's configuration edited.
async function zoom_then_configuration_edit(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    const zoomed = await shown_ranges(page);
    const n_calls = (await plotly_calls(page)).length;
    await show_case_again(page, graph_case, edit_background);
    expect(await call_names_after(page, n_calls)).not.toContain("purge");
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    await expect_ranges_of(page, zoomed);
    await expect_labels_follow(page, graph_case);
    await reset_view(page, graph_case, initial);
}

// Choose the pan mode, then show the graph again after a configuration edit, which keeps the pan mode, then pan, then
// show the graph again after a data edit, which draws it fresh in the zoom mode. Plotly keeps the drag mode which the
// user chose while the `uirevision` stays the same (its `modebar.uirevision` defaults to it). This ends with the graph
// drawn fresh by the data edit.
async function pan_mode_across_shows(page: Page, graph_case: GraphCase): Promise<void> {
    await click_modebar(page, BUTTONS.pan);
    expect(await drag_mode(page)).toBe("pan");
    await show_case_again(page, graph_case, edit_background);
    expect(await drag_mode(page)).toBe("pan");
    const initial = await shown_ranges(page);
    await drag_plot(page, [0.5, 0.5], [0.3, 0.4]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    const panned = await shown_ranges(page);
    expect(span(panned["xaxis"] ?? [0, 0])).toBeCloseTo(span(initial["xaxis"] ?? [0, 0]), 6);
    await show_case_again(page, graph_case, data_edit());
    expect(await drag_mode(page)).toBe("zoom");
}

// Select by a box, then deselect by a double click.
async function box_select_and_deselect(page: Page, graph_case: GraphCase): Promise<void> {
    const initial = await shown_ranges(page);
    await click_modebar(page, BUTTONS.box_select);
    expect(await drag_mode(page)).toBe("select");
    const before = await draw_counts(page);
    await expect_selection(page, false);
    await expect_settled(page, before, 0);
    expect((await shown_selections(page)).selections).toHaveLength(1);
    const n_deselections = (await plotly_events(page)).n_deselections;
    await double_click_plot(page);
    await expect.poll(async () => (await plotly_events(page)).n_deselections).toBe(n_deselections + 1);
    await expect_settled(page, await draw_counts(page), 0);
    expect((await shown_selections(page)).selections).toEqual([]);
    expect(await shown_ranges(page)).toEqual(initial);
    await expect_hover(page, graph_case);
    await click_modebar(page, BUTTONS.zoom);
}

// Select by a lasso, then deselect by a double click.
async function lasso_select_and_deselect(page: Page, graph_case: GraphCase): Promise<void> {
    await click_modebar(page, BUTTONS.lasso_select);
    expect(await drag_mode(page)).toBe("lasso");
    const before = await draw_counts(page);
    await expect_selection(page, true);
    await expect_settled(page, before, 0);
    await expect_hover_after_deselecting(page, graph_case);
    await click_modebar(page, BUTTONS.zoom);
}

// Select by a box, then zoom by the wheel and resize the element, which keep the selection. This ends with the
// selection shown, in the box selection mode, and the element resized.
async function keep_selection_on_redraw(page: Page, graph_case: GraphCase): Promise<void> {
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false);
    const selected = await shown_selections(page);
    // A zoom by the wheel places the labels again (if any), and a resize draws the figure again.
    await wheel_plot(page);
    await page.waitForTimeout(SETTLE_WAIT);
    await expect_settled(page, await draw_counts(page), most_calls(graph_case));
    expect(await shown_selections(page)).toEqual(selected);
    await resize_and_settle(page, 1 + most_calls(graph_case));
    expect(await shown_selections(page)).toEqual(selected);
    expect(await drag_mode(page)).toBe("select");
}

// Select by a box, then show the graph again after a data edit, which draws it fresh, then select by a box again, and
// deselect. This ends with the graph drawn fresh by the data edit.
async function select_after_fresh_draw(page: Page, graph_case: GraphCase): Promise<void> {
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false);
    const n_calls = (await plotly_calls(page)).length;
    await show_case_again(page, graph_case, data_edit());
    expect(await call_names_after(page, n_calls)).toContain("purge");
    expect((await shown_selections(page)).selections).toEqual([]);
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false);
    await expect_settled(page, await draw_counts(page), 0);
    await expect_hover_after_deselecting(page, graph_case);
    await click_modebar(page, BUTTONS.zoom);
}

// An interaction which a test of each graph does: the title of the test (given the graph's description), the step
// which does and checks it (see `expect_modebar_buttons`), and whether it selects points.
interface Interaction {
    readonly title: (description: string) => string;
    readonly step: (page: Page, graph_case: GraphCase) => Promise<void>;
    readonly is_selection: boolean;
}

// The interactions of the tests of each graph.
const INTERACTIONS: readonly Interaction[] = [
    {
        title: (description) => `the mode bar of ${description} has Plotly's buttons of a cartesian figure`,
        step: expect_modebar_buttons,
        is_selection: false,
    },
    {
        title: (description) => `a drag zooms ${description}, and a double click resets the zoom`,
        step: zoom_by_drag,
        is_selection: false,
    },
    {
        title: (description) => `a drag in the pan mode pans ${description}`,
        step: pan_by_drag,
        is_selection: false,
    },
    {
        title: (description) => `the mode bar zooms ${description} in and out, autoscales it, and resets its axes`,
        step: zoom_by_modebar,
        is_selection: false,
    },
    {
        title: (description) => `the mouse wheel zooms ${description} out`,
        step: zoom_by_wheel,
        is_selection: false,
    },
    {
        title: (description) => `dragging the middles of the axes of ${description} pans each axis alone`,
        step: drag_axes_middles,
        is_selection: false,
    },
    {
        title: (description) => `dragging the ends of the axes of ${description} stretches each end alone`,
        step: drag_axes_ends,
        is_selection: false,
    },
    {
        title: (description) => `typing an end of the x axis of ${description} into its range box shows it`,
        step: type_range_end,
        is_selection: false,
    },
    {
        title: (description) => `typing an end of the x axis of ${description} past its other end reverses it`,
        step: type_reversed_range_end,
        is_selection: false,
    },
    {
        title: (description) => `typing an end of the x axis of ${description} equal to its other end keeps it`,
        step: type_empty_range_end,
        is_selection: false,
    },
    {
        title: (description) => `the mode bar downloads ${description} as a PNG`,
        step: download_png,
        is_selection: false,
    },
    {
        title: (description) =>
            `${description} shows its hover after a zoom, a configuration edit, a resize and a data edit`,
        step: hover_after_changes,
        is_selection: false,
    },
    {
        title: (description) => `resizing the window keeps ${description} as it is`,
        step: resize_window,
        is_selection: false,
    },
    {
        title: (description) =>
            `${description} keeps the zoom after a configuration edit, until a double click resets it`,
        step: zoom_then_configuration_edit,
        is_selection: false,
    },
    {
        title: (description) =>
            `${description} keeps the pan mode after a configuration edit, but not after a data edit`,
        step: pan_mode_across_shows,
        is_selection: false,
    },
    {
        title: (description) =>
            `a box selection selects the points of ${description}, and a double click deselects them`,
        step: box_select_and_deselect,
        is_selection: true,
    },
    {
        title: (description) => `a lasso selection selects the points of ${description}`,
        step: lasso_select_and_deselect,
        is_selection: true,
    },
    {
        title: (description) => `${description} keeps a selection when the figure is drawn again`,
        step: keep_selection_on_redraw,
        is_selection: true,
    },
    {
        title: (description) => `a box selection of ${description} still works after a data edit draws it fresh`,
        step: select_after_fresh_draw,
        is_selection: true,
    },
];

for (const graph_case of GRAPH_CASES) {
    for (const interaction of INTERACTIONS) {
        if (interaction.is_selection && !graph_case.is_selectable) {
            continue;
        }
        test(interaction.title(graph_case.description), async ({ page }) => {
            await show_case(page, graph_case);
            await interaction.step(page, graph_case);
        });
    }
}

// The gate's tier of the tests: each does several steps in one page, on the graphs where the additions of `show`
// differ most. These are a points graph with labels placed for the ranges of its axes, a points graph with labels
// placed for the lengthened ranges of the same scale, and a heatmap with gaps, whose ranges depend on the plot's size.
const GATE_CASES = GRAPH_CASES.filter((graph_case) =>
    ["points.labels.categorical", "points.labels.same_scale", "heatmap.hovers.both.gaps"].includes(graph_case.fixture),
);

// The longest time of a test of the gate's tier, in milliseconds.
const GATE_TIMEOUT = 300_000;

// Do some steps on the graph of a case, in one page.
async function do_steps(
    page: Page,
    graph_case: GraphCase,
    steps: readonly ((page: Page, graph_case: GraphCase) => Promise<void>)[],
): Promise<void> {
    await show_case(page, graph_case);
    for (const step of steps) {
        await step(page, graph_case);
    }
}

for (const graph_case of GATE_CASES) {
    const description = graph_case.description;

    test(`@gate ${description} follows the mode bar, the drags in the plot, and the wheel`, async ({ page }) => {
        test.setTimeout(GATE_TIMEOUT);
        await do_steps(page, graph_case, [
            expect_modebar_buttons,
            zoom_by_drag,
            pan_by_drag,
            zoom_by_modebar,
            zoom_by_wheel,
            download_png,
        ]);
    });

    test(`@gate ${description} follows the drags of the axes, their range boxes, and a resize of the window`, async ({
        page,
    }) => {
        test.setTimeout(GATE_TIMEOUT);
        await do_steps(page, graph_case, [drag_axes_middles, drag_axes_ends, type_range_end, resize_window]);
    });

    test(`@gate ${description} keeps its view and its hover when shown again and resized`, async ({ page }) => {
        test.setTimeout(GATE_TIMEOUT);
        await do_steps(page, graph_case, [zoom_then_configuration_edit, pan_mode_across_shows, hover_after_changes]);
    });

    if (graph_case.is_selectable) {
        test(`@gate ${description} selects by a box and a lasso, also when drawn again`, async ({ page }) => {
            test.setTimeout(GATE_TIMEOUT);
            await do_steps(page, graph_case, [
                box_select_and_deselect,
                lasso_select_and_deselect,
                select_after_fresh_draw,
                keep_selection_on_redraw,
            ]);
        });
    }
}

// A graph with a legend which the tests click: a description, its fixture, an edit of its wire case (if any), the
// name of an entry of its legend, what the entries of the legend stand for (see `LegendKind`), the (0-based) indices of
// the traces which a click on the entry hides (none for a legend of symbols), and the texts of the labels of its points
// which stay shown then (if it has labels). A click on an entry of a legend of traces hides its group, and a double
// click shows only its group. No click on a legend of symbols changes anything.
interface LegendCase {
    readonly description: string;
    readonly fixture: string;
    readonly edit: InputEdit | null;
    readonly entry: string;
    readonly kind: "traces" | "symbols";
    readonly hidden_traces: readonly number[];
    readonly shown_labels: readonly string[] | null;
}

// The graphs of the tests of the clicks on the legend.
const LEGEND_CASES: readonly LegendCase[] = [
    {
        description: "a points graph with labels",
        fixture: "points.labels.categorical",
        edit: edit_labeled_categories,
        entry: "Bar",
        kind: "traces",
        hidden_traces: [0],
        shown_labels: ["A", "C", "E", "I", "K"],
    },
    {
        description: "a points graph with clamped points",
        fixture: "points.clamped",
        edit: null,
        entry: "Bar",
        kind: "traces",
        hidden_traces: [2, 3],
        shown_labels: null,
    },
    {
        description: "a lines graph",
        fixture: "lines.legend",
        edit: null,
        entry: "Foo",
        kind: "traces",
        hidden_traces: [0],
        shown_labels: null,
    },
    {
        description: "a bars graph with a legend of the colors of an annotation",
        fixture: "bars.vertical.categorical.legend",
        edit: null,
        entry: "yes",
        kind: "symbols",
        hidden_traces: [],
        shown_labels: null,
    },
    {
        description: "a series bars graph with a legend of the colors of an annotation",
        fixture: "series_bars.vertical.categorical.legend",
        edit: null,
        entry: "yes",
        kind: "symbols",
        hidden_traces: [],
        shown_labels: null,
    },
];

// Show the graph of a legend case in a new element, measuring texts by their lengths, and listen to Plotly's events.
async function show_legend_case(page: Page, legend_case: LegendCase): Promise<void> {
    const edit = legend_case.edit;
    await show_fixture(page, legend_case.fixture, ELEMENT_SIZE, {
        ...(edit === null ? {} : { edit_input: edit }),
        is_measured_by_length: true,
    });
    await listen_to_plotly(page);
}

// Whether Plotly shows each trace. A click on the legend hides a trace (`"legendonly"`), and another shows it (`true`).
async function shown_traces(page: Page): Promise<boolean[]> {
    return (await traces_visibility(page)).map((visible) => visible !== "legendonly" && visible !== false);
}

// Whether each trace is shown after hiding some of the traces, given whether each was shown before.
function hidden_visibility(shown: readonly boolean[], hidden_traces: readonly number[]): boolean[] {
    return shown.map((is_shown, index) => is_shown && !hidden_traces.includes(index));
}

// Expect the labels of the points (if any) which the figure shows to be those of a legend case.
async function expect_shown_labels(page: Page, texts: readonly string[] | null): Promise<void> {
    if (texts !== null) {
        await expect.poll(async () => Object.keys(await drawn_annotations(page)).sort()).toEqual(texts);
    }
}

for (const legend_case of LEGEND_CASES) {
    const description = legend_case.description;
    const most_legend_calls = legend_case.shown_labels === null ? 0 : 1;
    // The gate's tier clicks the legend of the points graph with labels.
    const tag = legend_case === LEGEND_CASES[0] ? "@gate " : "";

    test(`${tag}a click on the legend of ${description} hides a group (if any), and another shows it`, async ({
        page,
    }) => {
        await show_legend_case(page, legend_case);
        const initial = await shown_traces(page);
        const all_labels = Object.keys(await drawn_annotations(page)).sort();
        let before = await draw_counts(page);
        await click_legend_entry(page, legend_case.entry);
        const hidden = hidden_visibility(initial, legend_case.hidden_traces);
        await expect.poll(async () => shown_traces(page)).toEqual(hidden);
        await expect_settled(page, before, most_legend_calls);
        expect(await shown_traces(page)).toEqual(hidden);
        await expect_shown_labels(page, legend_case.shown_labels);
        before = await draw_counts(page);
        await page.waitForTimeout(DOUBLE_CLICK_WAIT);
        await click_legend_entry(page, legend_case.entry);
        await expect.poll(async () => shown_traces(page)).toEqual(initial);
        await expect_settled(page, before, most_legend_calls);
        await expect_shown_labels(page, legend_case.shown_labels === null ? null : all_labels);
    });

    test(`${tag}a double click on the legend of ${description} shows only a group (if any), and another all`, async ({
        page,
    }) => {
        await show_legend_case(page, legend_case);
        const initial = await shown_traces(page);
        let before = await draw_counts(page);
        await page.locator("g.traces", { hasText: legend_case.entry }).dblclick();
        await expect_settled(page, before, most_legend_calls);
        const isolated = await shown_traces(page);
        if (legend_case.kind === "symbols") {
            expect(isolated).toEqual(initial);
            return;
        }
        for (const trace_index of legend_case.hidden_traces) {
            expect(isolated[trace_index]).toBe(true);
        }
        expect(isolated.filter((is_shown, trace_index) => is_shown !== initial[trace_index]).length).toBeGreaterThan(0);
        await page.waitForTimeout(DOUBLE_CLICK_WAIT);
        before = await draw_counts(page);
        await page.locator("g.traces", { hasText: legend_case.entry }).dblclick();
        await expect_settled(page, before, most_legend_calls);
        expect(await shown_traces(page)).toEqual(initial);
    });

    test(`${description} keeps a trace which a click on the legend hid hidden on a resize`, async ({ page }) => {
        await show_legend_case(page, legend_case);
        const initial = await shown_traces(page);
        await click_legend_entry(page, legend_case.entry);
        const hidden = hidden_visibility(initial, legend_case.hidden_traces);
        await expect.poll(async () => shown_traces(page)).toEqual(hidden);
        await expect_settled(page, await draw_counts(page), most_legend_calls);
        await resize_and_settle(page, 1 + most_legend_calls);
        expect(await shown_traces(page)).toEqual(hidden);
        await expect_shown_labels(page, legend_case.shown_labels);
    });
}

// The legend group of each trace which Plotly shows (`null` if it has none).
async function traces_legend_groups(page: Page): Promise<(string | null)[]> {
    return page.evaluate(() =>
        (
            (window as unknown as TestWindow).test_state.element as unknown as {
                readonly data: readonly { readonly legendgroup?: string }[];
            }
        ).data.map((trace) => trace.legendgroup ?? null),
    );
}

// An entry of a legend which Plotly drew, which holds its trace.
interface PlotlyLegendEntry {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- d3's name.
    readonly __data__: readonly { readonly trace: { readonly legendgroup?: string } }[];
}

// Click the entry of a legend group in the legend. This uses Plotly's internals: each entry holds its trace.
async function click_legend_group(page: Page, group: string): Promise<void> {
    const place = await page.evaluate(
        ([element_id, legend_group]) => {
            const element = document.getElementById(element_id);
            const entry = [...(element?.querySelectorAll("g.traces") ?? [])].find(
                (node) => (node as unknown as PlotlyLegendEntry).__data__[0]?.trace.legendgroup === legend_group,
            );
            const box = entry?.getBoundingClientRect();
            if (box === undefined) {
                throw new Error(`no entry of the legend group ${legend_group}`);
            }
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        },
        [TEST_ELEMENT_ID, group] as const,
    );
    await page.mouse.click(place.x, place.y);
}

// Every edge of a category, and its outline, is in the category's legend group.
test("a click on the legend of the edges of a category hides all its edges and their outlines", async ({ page }) => {
    await show_fixture(page, "points.edges.categorical.legend", ELEMENT_SIZE);
    await listen_to_plotly(page);
    const groups = await traces_legend_groups(page);
    const bar_traces = groups.flatMap((group, trace_index) => (group === "Edges Bar" ? [trace_index] : []));
    expect(bar_traces.length).toBeGreaterThan(1);
    const initial = await shown_traces(page);
    const before = await draw_counts(page);
    await click_legend_group(page, "Edges Bar");
    await expect.poll(async () => shown_traces(page)).toEqual(hidden_visibility(initial, bar_traces));
    await expect_settled(page, before, 0);
});

// The points graph with labels and a legend, after a click on the legend, still shows the hover of a point of a shown
// trace.
test("@gate a points graph with labels shows its hover after a click on the legend", async ({ page }) => {
    const graph_case = GRAPH_CASES[0] as GraphCase;
    await show_case(page, graph_case);
    await click_legend_entry(page, "Bar");
    await expect.poll(async () => shown_traces(page)).toContain(false);
    await expect_settled(page, await draw_counts(page), 1);
    await expect_hover(page, graph_case);
    await expect_labels_follow(page, graph_case);
});

// The mode bar has no button which uploads the figure's data to Plotly Cloud (see `PLOTLY_CONFIG`).
test("the mode bar has no button which shares a graph", async ({ page }) => {
    await show_case(page, GRAPH_CASES[0] as GraphCase);
    expect(await modebar_titles(page)).toContain(BUTTONS.download);
    expect(await modebar_titles(page)).not.toContain(BUTTONS.share);
    expect(await page.locator(`#${TEST_ELEMENT_ID} .modebar-btn[data-title="${BUTTONS.share}"]`).count()).toBe(0);
});

// Click the title of a legend, by its text, at the annotation which shows it.
async function click_legend_title(page: Page, title: string): Promise<void> {
    const box = await page.locator(`#${TEST_ELEMENT_ID} g.annotation`, { hasText: title }).boundingBox();
    if (box === null) {
        throw new Error(`no title ${title} of a legend`);
    }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// With several legends, Plotly toggles all the entries of a legend by a click on its title.
test("a click on the title of the legend of the colors of a points graph hides all its categories", async ({
    page,
}) => {
    await show_fixture(page, "points.sizes.legend.categorical", ELEMENT_SIZE);
    await listen_to_plotly(page);
    const initial = await shown_traces(page);
    const before = await draw_counts(page);
    await click_legend_title(page, "Colors");
    await expect.poll(async () => shown_traces(page)).toEqual(hidden_visibility(initial, [0, 1, 2]));
    await expect_settled(page, before, 0);
});

// The entries of the legend of the sizes of the points can't be clicked, and neither can its title.
test("a click on the title of the legend of the sizes of a points graph changes nothing", async ({ page }) => {
    await show_fixture(page, "points.sizes.legend.categorical", ELEMENT_SIZE);
    await listen_to_plotly(page);
    const initial = await shown_traces(page);
    const before = await draw_counts(page);
    await click_legend_title(page, "Sizes");
    await expect_settled(page, before, 0);
    expect(await shown_traces(page)).toEqual(initial);
});

// Edit the wire case of the points.automatic.legend fixture: each point is of another category, so its legend has
// more entries than fit in a short plot. The legend's height is configured, so it isn't split into columns.
function edit_many_categories(input: ReturnType<typeof read_graph_input>): void {
    const categories = input.buffers[2] as unknown as { values: string[] };
    categories.values = categories.values.map((_value, index) => `Category ${String(index)}`);
    const value = input.value as {
        readonly configuration: {
            readonly points: { readonly colors: { readonly legend: { height: number | null } } };
        };
    };
    value.configuration.points.colors.legend.height = 1;
}

// The vertical translation of the entries of the first legend, which its scroll bar moves.
async function legend_scroll(page: Page): Promise<string | null> {
    return page.evaluate((element_id) => {
        const element = document.getElementById(element_id);
        return element?.querySelector("g.legend g.scrollbox")?.getAttribute("transform") ?? null;
    }, TEST_ELEMENT_ID);
}

test("the mouse wheel scrolls a legend with more entries than fit", async ({ page }) => {
    await show_fixture(
        page,
        "points.automatic.legend",
        { width: 640, height: 200 },
        { edit_input: edit_many_categories },
    );
    await listen_to_plotly(page);
    expect(await page.locator(`#${TEST_ELEMENT_ID} g.legend rect.scrollbar`).count()).toBe(1);
    const initial = await legend_scroll(page);
    const before = await draw_counts(page);
    const box = await page.locator(`#${TEST_ELEMENT_ID} g.legend rect.bg`).boundingBox();
    if (box === null) {
        throw new Error("no legend");
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => legend_scroll(page)).not.toEqual(initial);
    await expect_settled(page, before, 0);
});

// The graph which gives a selection: a points graph whose data has a box selection.
const SELECTION_FIXTURE = "points.selection.box";

test("a box selection replaces the selection which a points graph gives, also when it is drawn again", async ({
    page,
}) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    const given = await shown_selections(page);
    expect(given.selections).toHaveLength(1);
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false);
    const selected = await shown_selections(page);
    expect(selected.selections).toHaveLength(1);
    expect(selected.selections).not.toEqual(given.selections);
    await resize_element(page, { width: 700, height: 500 });
    await expect.poll(async () => (await plotly_calls(page)).length).toBe(2);
    await expect_settled(page, await draw_counts(page), 1);
    expect(await shown_selections(page)).toEqual(selected);
});

// Plotly deselects by a double click only a selection which the user made (also without `show`).
test("a double click deselects the user's selection, not the one a points graph gives, also when drawn again", async ({
    page,
}) => {
    // A `react` with the figure which gives the selection, after the user deselected, leaves a selection without
    // coordinates in Plotly's layout. Plotly does so also without `show`, but `show` reacts on each resize.
    test.fail(true, "a resize after deselecting a given selection leaves a selection without coordinates");
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    const given = await shown_selections(page);
    await click_modebar(page, BUTTONS.box_select);
    await double_click_plot(page);
    await expect_settled(page, await draw_counts(page), 0);
    expect((await plotly_events(page)).n_deselections).toBe(0);
    expect(await shown_selections(page)).toEqual(given);
    await expect_selection(page, false);
    await double_click_plot(page);
    await expect.poll(async () => (await plotly_events(page)).n_deselections).toBe(1);
    await expect_settled(page, await draw_counts(page), 0);
    expect((await shown_selections(page)).selections).toEqual([]);
    await resize_element(page, { width: 700, height: 500 });
    await expect.poll(async () => (await plotly_calls(page)).length).toBe(2);
    await expect_settled(page, await draw_counts(page), 1);
    expect((await shown_selections(page)).selections).toEqual([]);
});

// The tests of the gestures inside a drawn selection pin Plotly's behavior there, as the usage page documents it.
// Plotly gives the selection the mouse in every drag mode (https://github.com/plotly/plotly.js/issues/8242). The
// expectations of these tests change when that issue is fixed.

// A point inside the first selection which the figure draws, at fractions of the width and the height of its box, as
// fractions of the width and the height of the plot area.
async function in_selection(page: Page, at: readonly [number, number]): Promise<[number, number]> {
    const plot = await plot_area_box(page);
    const outline = await page.locator(`#${TEST_ELEMENT_ID} .selectionlayer path`).first().boundingBox();
    if (outline === null) {
        throw new Error("no drawn selection");
    }
    return [
        (outline.x + at[0] * outline.width - plot.x) / plot.width,
        (outline.y + at[1] * outline.height - plot.y) / plot.height,
    ];
}

// The index of the active selection, which a drag moves (Plotly's internals). `null` if no selection is active.
async function active_selection(page: Page): Promise<number | null> {
    return page.evaluate(() => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
            readonly _fullLayout: { readonly _activeSelectionIndex?: number };
        };
        return element._fullLayout._activeSelectionIndex ?? null;
    });
}

// Make a gesture, and expect it to change no range of the axes, and to draw nothing.
async function expect_no_view_change(page: Page, gesture: () => Promise<void>): Promise<void> {
    const ranges = await shown_ranges(page);
    const before = await draw_counts(page);
    await gesture();
    await expect_settled(page, before, 0);
    expect(await shown_ranges(page)).toEqual(ranges);
}

test("the wheel and a zoom inside the selection which a points graph gives change no axis", async ({ page }) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    const given = await shown_selections(page);
    const plot = await plot_area_box(page);
    const [x, y] = await in_selection(page, [0.5, 0.5]);
    await expect_no_view_change(page, async () => {
        await wheel_at(page, { x: plot.x + x * plot.width, y: plot.y + y * plot.height }, 3);
    });
    expect(await active_selection(page)).toBeNull();
    await expect_no_view_change(page, async () => {
        await drag_plot(page, await in_selection(page, [0.2, 0.2]), await in_selection(page, [0.8, 0.8]));
    });
    expect(await shown_selections(page)).toEqual(given);
});

test("a double click inside the selection which a points graph gives doesn't reset the axes", async ({ page }) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    // The zoom of the mode bar's button keeps the middle of the plot, so the top of the selection stays in view.
    const before = await draw_counts(page);
    await click_modebar(page, BUTTONS.zoom_in);
    await expect.poll(async () => (await draw_counts(page)).n_relayouts).toBeGreaterThan(before.n_relayouts);
    await expect_settled(page, before, 1);
    expect(await active_selection(page)).toBeNull();
    await expect_no_view_change(page, async () => {
        await page.waitForTimeout(DOUBLE_CLICK_WAIT);
        const plot = await plot_area_box(page);
        const [x, y] = await in_selection(page, [0.5, 0.2]);
        await page.mouse.dblclick(plot.x + x * plot.width, plot.y + y * plot.height);
    });
});

test("a pan inside the selection which a points graph gives changes no axis", async ({ page }) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    const given = await shown_selections(page);
    await click_modebar(page, BUTTONS.pan);
    await expect_no_view_change(page, async () => {
        await drag_plot(page, await in_selection(page, [0.7, 0.5]), await in_selection(page, [0.3, 0.5]));
    });
    expect(await shown_selections(page)).toEqual(given);
});

// The points of this graph have no hover texts, so Plotly's hover events tell which point is hovered.
test("the points inside the selection which a points graph gives are not hovered", async ({ page }) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    // The point (50, 25) is inside the selection, and the point (90, 81) is outside it.
    await hover_point(page, 0, 5);
    await page.waitForTimeout(SETTLE_WAIT);
    expect((await plotly_events(page)).hovered).toBeNull();
    const point_number = await hover_point(page, 0, 9);
    await expect.poll(async () => (await plotly_events(page)).hovered).toEqual([0, point_number]);
});

test("a click activates the selection which a points graph gives, then a zoom drag inside it moves it", async ({
    page,
}) => {
    await show_fixture(page, SELECTION_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    const given = await shown_selections(page);
    const ranges = await shown_ranges(page);
    const plot = await plot_area_box(page);
    const [x, y] = await in_selection(page, [0.5, 0.5]);
    await page.mouse.click(plot.x + x * plot.width, plot.y + y * plot.height);
    await expect.poll(async () => active_selection(page)).toBe(0);
    await drag_plot(page, await in_selection(page, [0.5, 0.5]), await in_selection(page, [0.3, 0.3]));
    await expect.poll(async () => (await shown_selections(page)).selections).not.toEqual(given.selections);
    expect((await shown_selections(page)).selections).toHaveLength(1);
    expect(await shown_ranges(page)).toEqual(ranges);
});

// The heatmap whose rows and columns have groups with gaps between them. The ranges of its axes depend on the plot's
// size.
const GAPS_CASE = GRAPH_CASES.find((graph_case) => graph_case.fixture === "heatmap.hovers.both.gaps") as GraphCase;

// The ranges of the axes of the figure of the shown graph, built for a size of the element.
async function figure_ranges(
    page: Page,
    size: { width: number; height: number },
): Promise<Record<string, readonly [number, number] | undefined>> {
    return page.evaluate(async (free_size) => {
        const { shown_figure, test_state } = window as unknown as TestWindow;
        const layout = (await shown_figure(test_state.graph, free_size)).layout;
        return Object.fromEntries(
            ["xaxis", "yaxis"].map((axis) => [axis, (layout[axis] as { range?: [number, number] }).range]),
        );
    }, size);
}

// The size of the element after the resizes of the tests of the heatmap with gaps.
const RESIZED_SIZE = { width: 800, height: 600 } as const;

// The resize draws the figure again while the label update of the zoom may be pending.
test("a resize right after a zoom keeps the zoom, and starts no Plotly call while another is pending", async ({
    page,
}) => {
    const graph_case = GRAPH_CASES[0] as GraphCase;
    await show_case(page, graph_case);
    const initial = await shown_ranges(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await resize_element(page, RESIZED_SIZE);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), 2);
    expect(await overlapping_calls(page)).toEqual([]);
    await expect_labels_follow(page, graph_case);
});

test("@gate a heatmap with gaps keeps the zoom on a resize", async ({ page }) => {
    await show_case(page, GAPS_CASE);
    const initial = await shown_ranges(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), 0);
    const zoomed = await shown_ranges(page);
    await resize_element(page, RESIZED_SIZE);
    await expect.poll(async () => (await plotly_calls(page)).length).toBe(2);
    await expect_settled(page, await draw_counts(page), 1);
    const resized = await shown_ranges(page);
    expect([resized["xaxis"], resized["yaxis"]]).toEqual([zoomed["xaxis"], zoomed["yaxis"]]);
    await page.waitForTimeout(SETTLE_WAIT);
    expect(await shown_ranges(page)).toEqual(resized);
});

// Panning the x axis alone keeps the y axis as the figure gives it, so a resize shows its range for the new size.
test("@gate a heatmap with gaps keeps a panned axis on a resize, and resizes the other one", async ({ page }) => {
    await show_case(page, GAPS_CASE);
    const initial = await shown_ranges(page);
    const new_ranges = await figure_ranges(page, RESIZED_SIZE);
    expect(new_ranges["yaxis"]).not.toEqual(initial["yaxis"]);
    await drag_at_drag_box(page, "ewdrag", -60, 0);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), 0);
    const panned = await shown_ranges(page);
    expect(panned["yaxis"]).toEqual(initial["yaxis"]);
    await resize_element(page, RESIZED_SIZE);
    await expect.poll(async () => (await plotly_calls(page)).length).toBe(2);
    await expect_settled(page, await draw_counts(page), 1);
    const resized = await shown_ranges(page);
    expect([resized["xaxis"], resized["yaxis"]]).toEqual([panned["xaxis"], new_ranges["yaxis"]]);
});

// A double click returns to the ranges of the size the graph was shown at (see "Showing a graph" in the usage page).
test("@gate a double click on a heatmap with gaps after a resize returns to the ranges it was shown with", async ({
    page,
}) => {
    await show_case(page, GAPS_CASE);
    const initial = await shown_ranges(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), 0);
    await resize_element(page, { width: 800, height: 600 });
    await expect.poll(async () => (await plotly_calls(page)).length).toBe(2);
    await expect_settled(page, await draw_counts(page), 1);
    await double_click_plot(page);
    await expect.poll(async () => axis_range(page, "xaxis")).toEqual(initial["xaxis"]);
    await expect_settled(page, await draw_counts(page), 0);
    await expect_ranges_of(page, initial);
    await expect_hover(page, GAPS_CASE);
    const reset = await shown_ranges(page);
    await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(reset["xaxis"]);
    await expect_settled(page, await draw_counts(page), 0);
    const zoomed = await shown_ranges(page);
    expect(span(zoomed["xaxis"] ?? [0, 0])).toBeLessThan(span(reset["xaxis"] ?? [0, 0]));
    expect(span(zoomed["yaxis"] ?? [0, 0])).toBeLessThan(span(reset["yaxis"] ?? [0, 0]));
});

// The fractions of the width and the height of the plot area at a point of the drag box of the middle of the x axis
// (see `drag_box_bounds`), a quarter of the way into it.
async function x_drag_box_fractions(page: Page): Promise<readonly [number, number]> {
    const plot = await plot_area_box(page);
    const drag_box = await drag_box_bounds(page, "ewdrag");
    return [
        (drag_box.x + drag_box.width / 4 - plot.x) / plot.width,
        (drag_box.y + drag_box.height / 2 - plot.y) / plot.height,
    ];
}

// A points graph whose x axis is at the zero of its y axis, inside the plot. Plotly draws the drag boxes of the x axis
// inside the plot too.
const INTERIOR_AXIS_CASE: GraphCase = {
    description: "a points graph with an axis inside the plot",
    fixture: "points.position.zero",
    edit: null,
    hover: { kind: "point", trace: 0, point: 0 },
    is_selectable: true,
    labels: "none",
    has_axis_lines: true,
    is_y_axis_fixed: false,
};

// A box selection which starts on the drag box of the x axis selects the points of the box, as one of the same box
// which starts elsewhere does.
test("a box selection which starts on an axis inside the plot selects its points", async ({ page }) => {
    await show_case(page, INTERIOR_AXIS_CASE);
    await click_modebar(page, BUTTONS.box_select);
    const drag_box = await x_drag_box_fractions(page);
    expect(drag_box[1]).toBeGreaterThan(0.1);
    expect(drag_box[1]).toBeLessThan(0.9);
    const on_drag_box = await expect_selection(page, false, drag_box, [0.98, 0.98]);
    // The selection is cleared first, so the next one doesn't start on its outline.
    await double_click_plot(page);
    await expect.poll(async () => (await plotly_events(page)).n_deselections).toBe(1);
    expect(await expect_selection(page, false, [0.98, 0.98], drag_box)).toHaveLength(on_drag_box.length);
});

// The inline `pointer-events` of each drag box of the middle or an end of an axis of the main subplot, by its class.
async function drag_boxes_pointer_events(page: Page): Promise<Record<string, string>> {
    return page.evaluate((element_id) => {
        const drag_boxes = ["ewdrag", "wdrag", "edrag", "nsdrag", "sdrag", "ndrag"];
        return Object.fromEntries(
            drag_boxes.map((drag_box) => {
                const node = document.querySelector<SVGElement>(`#${element_id} .draglayer .xy .${drag_box}`);
                return [drag_box, node?.style.pointerEvents ?? "missing"];
            }),
        );
    }, TEST_ELEMENT_ID);
}

test("@gate the drag boxes of an axis inside the plot take no drags, also after a zoom and when shown again", async ({
    page,
}) => {
    // The drag boxes of the x axis are inside the plot. Those of the y axis are beside it.
    const expected = { ewdrag: "none", wdrag: "none", edrag: "none", nsdrag: "", sdrag: "", ndrag: "" };
    await show_case(page, INTERIOR_AXIS_CASE);
    expect(await drag_boxes_pointer_events(page)).toEqual(expected);
    // Zooming in keeps the 0 of the y axis in view, and the 0 of the x axis (where the y axis is) out of view, so the
    // y axis stays at the edge of the plot.
    const before = await draw_counts(page);
    await click_modebar(page, BUTTONS.zoom_in);
    await expect.poll(async () => (await draw_counts(page)).n_relayouts).toBeGreaterThan(before.n_relayouts);
    await expect_settled(page, before, 0);
    expect(await drag_boxes_pointer_events(page)).toEqual(expected);
    await show_case_again(page, INTERIOR_AXIS_CASE, edit_background);
    await expect_settled(page, await draw_counts(page), 0);
    expect(await drag_boxes_pointer_events(page)).toEqual(expected);
    await show_case_again(page, INTERIOR_AXIS_CASE, data_edit());
    await expect_settled(page, await draw_counts(page), 0);
    expect(await drag_boxes_pointer_events(page)).toEqual(expected);
    // The y axis is at the edge of the plot, so it can still be stretched from its end.
    const initial_y = await axis_range(page, "yaxis");
    await drag_at_drag_box(page, "ndrag", 0, 30);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(initial_y);
});

// A drag box which drags only axes with a fixed range (the middle or an end of one, or a corner of a subplot whose axes
// both have one): its class, its box, and its computed `pointer-events`.
interface FixedRangeDragBox {
    readonly drag_box: string;
    readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
    readonly pointer_events: string;
}

// The names of the axes with a fixed range of the shown figure, and their drag boxes (see `FixedRangeDragBox`). This
// uses Plotly's internals, which have the axes, and the classes of the parts which Plotly draws: each subplot's group
// of drag boxes is classed by its axes (e.g. `x2y3`), and each drag box by the directions it drags (e.g. `nsdrag`,
// `swdrag`).
async function fixed_range_drag_boxes(page: Page): Promise<{ axes: string[]; drag_boxes: FixedRangeDragBox[] }> {
    return page.evaluate((element_id) => {
        const element = (window as unknown as TestWindow).test_state.element as unknown as {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
            readonly _fullLayout: Record<string, { readonly fixedrange?: unknown } | undefined>;
        };
        const axes = Object.keys(element._fullLayout).filter(
            (key) => /^[xy]axis\d*$/.test(key) && element._fullLayout[key]?.fixedrange === true,
        );
        const drag_boxes: FixedRangeDragBox[] = [];
        for (const subplot of document.querySelectorAll(`#${element_id} .draglayer > g`)) {
            const [, x_index, y_index] = /^x(\d*)y(\d*)$/.exec(subplot.getAttribute("class") ?? "") ?? [];
            for (const node of subplot.querySelectorAll<SVGElement>(".drag")) {
                const drag_box = [...node.classList].find((name) => /^[nsew]+drag$/.test(name)) ?? "";
                const directions = drag_box.replace(/drag$/, "");
                const dragged = [
                    ...(/[ew]/.test(directions) ? [`xaxis${x_index ?? ""}`] : []),
                    ...(/[ns]/.test(directions) ? [`yaxis${y_index ?? ""}`] : []),
                ];
                if (directions !== "nsew" && dragged.every((axis) => axes.includes(axis))) {
                    const { x, y, width, height } = node.getBoundingClientRect();
                    drag_boxes.push({
                        drag_box,
                        box: { x, y, width, height },
                        pointer_events: getComputedStyle(node).pointerEvents,
                    });
                }
            }
        }
        return { axes, drag_boxes };
    }, TEST_ELEMENT_ID);
}

// The graphs whose axes which only lay out a part of the graph have a fixed range: the axis of an annotation and the
// hidden axes of the legend's entries of bars, the density axis of a box, the density axes of separate violins, and
// the axes of the annotations and the dendrograms of a heatmap.
const FIXED_RANGE_FIXTURES = [
    "bars.vertical.categorical.legend",
    "distribution.box.vertical",
    "distributions.violin.vertical",
    "heatmap.annotations.dendogram",
];

for (const fixture of FIXED_RANGE_FIXTURES) {
    test(`the drag boxes of the axes of ${fixture} with a fixed range take no drags, also after a zoom`, async ({
        page,
    }) => {
        await show_fixture(page, fixture, ELEMENT_SIZE);
        await listen_to_plotly(page);
        const { axes, drag_boxes } = await fixed_range_drag_boxes(page);
        expect(drag_boxes.length).toBeGreaterThan(0);
        expect(drag_boxes.filter(({ pointer_events }) => pointer_events !== "none")).toEqual([]);
        // A drag where a drag box is moves none of the axes with a fixed range, whatever takes it.
        const ranges_of = async (): Promise<unknown[]> => {
            const ranges = await shown_ranges(page);
            return axes.map((axis) => ranges[axis]);
        };
        const fixed = await ranges_of();
        for (const { box } of drag_boxes) {
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 10 });
            await page.mouse.up();
        }
        await expect_settled(page, await draw_counts(page), 0);
        expect(await ranges_of()).toEqual(fixed);
        // A heatmap has no `xy` subplot (see `click_modebar`). The mouse over the figure's center shows the mode bar.
        const before = await draw_counts(page);
        const figure = await page.locator(`#${TEST_ELEMENT_ID}`).boundingBox();
        if (figure === null) {
            throw new Error("no figure");
        }
        await page.mouse.move(figure.x + figure.width / 2, figure.y + figure.height / 2);
        await page.locator(`#${TEST_ELEMENT_ID} .modebar-btn[data-title="${BUTTONS.zoom_in}"]`).click();
        await expect.poll(async () => (await draw_counts(page)).n_relayouts).toBeGreaterThan(before.n_relayouts);
        await expect_settled(page, before, 0);
        expect(await ranges_of()).toEqual(fixed);
        const zoomed = await fixed_range_drag_boxes(page);
        expect(zoomed.drag_boxes.filter(({ pointer_events }) => pointer_events !== "none")).toEqual([]);
    });
}

// A box in the page, in pixels.
interface PageBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

// A drag box which drags the axes of a subplot: the name of its subplot (e.g. `xy2`), its class (e.g. `swdrag`), its
// box, whether it takes events of the mouse, whether Plotly disabled it (it has no handler of a press of the mouse,
// since its axes have a fixed range), and the names of the axes it drags.
interface SubplotDragBox {
    readonly subplot: string;
    readonly drag_box: string;
    readonly box: PageBox;
    readonly is_active: boolean;
    readonly is_disabled_by_plotly: boolean;
    readonly axes: readonly string[];
}

// The drag boxes of the subplots of the shown figure (see `SubplotDragBox`). This uses the classes of the parts which
// Plotly draws (see `fixed_range_drag_boxes`).
async function subplot_drag_boxes(page: Page): Promise<SubplotDragBox[]> {
    return page.evaluate((element_id) => {
        const drag_boxes: SubplotDragBox[] = [];
        for (const subplot of document.querySelectorAll(`#${element_id} .draglayer > g`)) {
            const subplot_name = subplot.getAttribute("class") ?? "";
            const [, x_index, y_index] = /^x(\d*)y(\d*)$/.exec(subplot_name) ?? [];
            for (const node of subplot.querySelectorAll<SVGElement>(".drag")) {
                const drag_box = [...node.classList].find((name) => /^[nsew]+drag$/.test(name)) ?? "";
                const directions = drag_box.replace(/drag$/, "");
                const { left, top, right, bottom } = node.getBoundingClientRect();
                drag_boxes.push({
                    subplot: subplot_name,
                    drag_box,
                    box: { left, top, right, bottom },
                    is_active: getComputedStyle(node).pointerEvents !== "none",
                    is_disabled_by_plotly: node.onmousedown === null,
                    axes: [
                        ...(/[ew]/.test(directions) ? [`xaxis${x_index ?? ""}`] : []),
                        ...(/[ns]/.test(directions) ? [`yaxis${y_index ?? ""}`] : []),
                    ],
                });
            }
        }
        return drag_boxes;
    }, TEST_ELEMENT_ID);
}

// The name of a drag box: its subplot's, then its class (e.g. `xy2 swdrag`).
function drag_box_name(drag_box: SubplotDragBox): string {
    return `${drag_box.subplot} ${drag_box.drag_box}`;
}

// The box where the boxes of two drag boxes overlap, if they do by more than a pixel in both directions, else `null`.
function drag_boxes_overlap(drag_box: SubplotDragBox, other_drag_box: SubplotDragBox): PageBox | null {
    const left = Math.max(drag_box.box.left, other_drag_box.box.left);
    const top = Math.max(drag_box.box.top, other_drag_box.box.top);
    const right = Math.min(drag_box.box.right, other_drag_box.box.right);
    const bottom = Math.min(drag_box.box.bottom, other_drag_box.box.bottom);
    return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : null;
}

// The name of the drag box which the mouse at a point of the page would press (see `drag_box_name`), or the tag and
// the classes of the part which it would press, if it isn't a drag box.
async function pressed_drag_box(page: Page, x: number, y: number): Promise<string> {
    return page.evaluate(
        ({ x, y }) => {
            const node = document.elementFromPoint(x, y);
            if (node === null) {
                return "nothing";
            }
            const drag_box = [...node.classList].find((name) => /^[nsew]+drag$/.test(name));
            return drag_box === undefined
                ? `not a drag box: ${node.tagName} ${node.getAttribute("class") ?? ""}`
                : `${node.parentElement?.getAttribute("class") ?? ""} ${drag_box}`;
        },
        { x, y },
    );
}

// A distribution whose values have a log scale. Its log axis (`yaxis2`) is a twin axis, drawn over a hidden linear axis
// (`yaxis`) of the logs of the values.
const TWIN_FIXTURE = "distribution.histogram.vertical.log10";

// Expect the twin axis to show the range of the linear axis.
async function expect_twin_follows(page: Page): Promise<void> {
    const ranges = await shown_ranges(page);
    expect(ranges["yaxis2"]).toEqual(ranges["yaxis"]);
}

// Do a gesture which moves the linear axis, wait until it moves, and expect the figure to settle after at most one call
// of plotly.js, with the twin axis at the range of the linear axis.
async function expect_twin_follows_gesture(page: Page, gesture: () => Promise<void>): Promise<void> {
    const initial_y = await axis_range(page, "yaxis");
    const before = await draw_counts(page);
    await gesture();
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(initial_y);
    await expect_settled(page, before, 1);
    await expect_twin_follows(page);
}

test("the log axis of a distribution follows a zoom, a pan, and drags of the linear axis", async ({ page }) => {
    await show_fixture(page, TWIN_FIXTURE, ELEMENT_SIZE);
    await listen_to_plotly(page);
    await expect_twin_follows(page);
    await expect_twin_follows_gesture(page, async () => {
        await drag_plot(page, [0.3, 0.3], [0.7, 0.7]);
    });
    await click_modebar(page, BUTTONS.pan);
    await expect_twin_follows_gesture(page, async () => {
        await drag_plot(page, [0.5, 0.5], [0.4, 0.3]);
    });
    await click_modebar(page, BUTTONS.zoom);
    // The drag boxes of the twin axis lie over those of the linear axis, and take no drags.
    await expect_twin_follows_gesture(page, async () => {
        await drag_at_drag_box(page, "ndrag", 0, 30);
    });
    await expect_twin_follows_gesture(page, async () => {
        await drag_at_drag_box(page, "nsdrag", 0, 40);
    });
});

// The graphs whose subplots have drag boxes which may overlap: the graphs of the tests of each interaction, a heatmap
// with annotations and dendrograms, series bars in stacked subplots, and a distribution with a twin axis.
const OVERLAP_FIXTURES = [
    ...new Set([
        ...GRAPH_CASES.map((graph_case) => graph_case.fixture),
        "heatmap.annotations.dendogram",
        "series_bars.vertical.both",
        TWIN_FIXTURE,
    ]),
];

for (const fixture of OVERLAP_FIXTURES) {
    test(`no active drag boxes of different subplots of ${fixture} overlap`, async ({ page }) => {
        await show_fixture(page, fixture, ELEMENT_SIZE);
        const active_drag_boxes = (await subplot_drag_boxes(page)).filter((drag_box) => drag_box.is_active);
        const overlaps = active_drag_boxes.flatMap((drag_box, index) =>
            active_drag_boxes
                .slice(index + 1)
                .filter((other) => other.subplot !== drag_box.subplot && drag_boxes_overlap(drag_box, other) !== null)
                .map((other) => `${drag_box_name(drag_box)} / ${drag_box_name(other)}`),
        );
        expect(overlaps).toEqual([]);
    });
}

// The graphs whose subplots share axes, where a corner of a subplot lies over a drag box of another subplot.
const SHARED_AXES_FIXTURES = [
    "heatmap.names.alternate.dendogram",
    "heatmap.annotations.dendogram",
    "series_bars.vertical.both",
    "distributions.hovers",
];

// The pixels of each drag of a drag box, in each direction.
const DRAG_BOX_DRAG = 20;

for (const fixture of SHARED_AXES_FIXTURES) {
    test(`a drag where a drag box of ${fixture} lies over an active one drags the axes of the active one`, async ({
        page,
    }) => {
        await show_fixture(page, fixture, ELEMENT_SIZE);
        await listen_to_plotly(page);
        const drag_boxes = await subplot_drag_boxes(page);
        // The drag boxes which take no events of the mouse, unless Plotly disabled them, over active drag boxes.
        const covered = drag_boxes.flatMap((freed) =>
            freed.is_active || freed.is_disabled_by_plotly
                ? []
                : drag_boxes.flatMap((active) => {
                      const box =
                          active.is_active && active.subplot !== freed.subplot
                              ? drag_boxes_overlap(freed, active)
                              : null;
                      return box === null ? [] : [{ freed, active, box }];
                  }),
        );
        expect(covered.length).toBeGreaterThan(0);
        for (const { freed, active, box } of covered) {
            const description = `${drag_box_name(freed)} over ${drag_box_name(active)}`;
            const x = (box.left + box.right) / 2;
            const y = (box.top + box.bottom) / 2;
            expect(await pressed_drag_box(page, x, y), description).toBe(drag_box_name(active));
            // The drag moves toward the middle of the active drag box, so it stays on its axes.
            const dx = (active.box.left + active.box.right) / 2 < x ? -DRAG_BOX_DRAG : DRAG_BOX_DRAG;
            const dy = (active.box.top + active.box.bottom) / 2 < y ? -DRAG_BOX_DRAG : DRAG_BOX_DRAG;
            const ranges = await shown_ranges(page);
            const before = await draw_counts(page);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 10 });
            await page.mouse.up();
            await expect
                .poll(async () => {
                    const moved = await shown_ranges(page);
                    return active.axes.filter((axis) => String(moved[axis]) !== String(ranges[axis]));
                }, description)
                .not.toEqual([]);
            await expect_settled(page, before, 0);
            const moved = await shown_ranges(page);
            for (const axis of freed.axes.filter((axis) => !active.axes.includes(axis))) {
                expect(moved[axis], `${description}: ${axis}`).toEqual(ranges[axis]);
            }
        }
    });
}

// Where the line of the x axis is drawn, and where the 0 of the y axis is (`null` if it is out of view), in pixels from
// the top of the page. Also the top and the bottom of the plot area. This uses Plotly's internals, which place the y
// axis.
async function x_axis_line_pixels(page: Page): Promise<{
    line: number;
    zero: number | null;
    top: number;
    bottom: number;
}> {
    return page.evaluate((element_id) => {
        const element = document.getElementById(element_id) as HTMLElement;
        const line = element.querySelector(".xlines-above")?.getBoundingClientRect();
        if (line === undefined) {
            throw new Error("no line of the x axis");
        }
        const y_axis = (
            element as unknown as {
                // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
                readonly _fullLayout: {
                    readonly yaxis: {
                        readonly range: readonly [number, number];
                        readonly _offset: number;
                        readonly _length: number;
                        readonly l2p: (value: number) => number;
                    };
                };
            }
        )._fullLayout.yaxis;
        const box = element.getBoundingClientRect();
        const top = box.top + element.clientTop + y_axis._offset;
        const [low, high] = y_axis.range;
        const is_zero_shown = Math.min(low, high) <= 0 && 0 <= Math.max(low, high);
        return {
            line: line.top + line.height / 2,
            zero: is_zero_shown ? top + y_axis.l2p(0) : null,
            top,
            bottom: top + y_axis._length,
        };
    }, TEST_ELEMENT_ID);
}

// Expect the line of the x axis to be at the 0 of the y axis, or at the nearest edge of the plot if the 0 is out of
// view.
async function expect_x_axis_line_at_zero(page: Page): Promise<void> {
    const pixels = await x_axis_line_pixels(page);
    const [low, high] = await axis_range(page, "yaxis");
    const expected = pixels.zero ?? (high < 0 ? pixels.top : pixels.bottom);
    expect(Math.abs(pixels.line - expected)).toBeLessThanOrEqual(1.5);
    expect(low).not.toBe(high);
}

// The x axis of this graph is at the 0 of its y axis. Each gesture places it there, or at the nearest edge if the 0
// is out of view, in at most one draw.
test("@gate the line of an axis inside the plot follows its value through a zoom and a pan", async ({ page }) => {
    await show_case(page, INTERIOR_AXIS_CASE);
    await expect_x_axis_line_at_zero(page);
    const initial_y = await axis_range(page, "yaxis");
    let before = await draw_counts(page);
    // Stretching the top of the y axis keeps its 0 in view, and moves it.
    await drag_at_drag_box(page, "ndrag", 0, 60);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(initial_y);
    await expect_settled(page, before, 1);
    expect((await x_axis_line_pixels(page)).zero).not.toBeNull();
    await expect_x_axis_line_at_zero(page);
    // Panning the y axis up puts its 0 below the plot.
    const stretched_y = await axis_range(page, "yaxis");
    before = await draw_counts(page);
    await drag_at_drag_box(page, "nsdrag", 0, 300);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(stretched_y);
    await expect_settled(page, before, 1);
    expect((await x_axis_line_pixels(page)).zero).toBeNull();
    await expect_x_axis_line_at_zero(page);
    // Panning back shows the 0 again.
    const panned_y = await axis_range(page, "yaxis");
    before = await draw_counts(page);
    await drag_at_drag_box(page, "nsdrag", 0, -300);
    await expect.poll(async () => axis_range(page, "yaxis")).not.toEqual(panned_y);
    await expect_settled(page, before, 1);
    expect((await x_axis_line_pixels(page)).zero).not.toBeNull();
    await expect_x_axis_line_at_zero(page);
});

// With the same scale, the x range of this graph is widened below its data, but its y axis is at the left of the plot,
// so its drag box is outside the plot.
test("a box selection inside a same_scale graph widened below its data selects its points", async ({ page }) => {
    await show_fixture(page, "points.labels.same_scale.maximum", ELEMENT_SIZE);
    await listen_to_plotly(page);
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false, [0.2, 0.2], [0.9, 0.9]);
});

// With the same scale and explicit ranges on both axes, Plotly keeps the scale of an axis with a tiny range by
// shrinking the plot area along it. A typed end may give such a range, e.g. `0.001` on a log axis from -3 gives the
// range [-3, -2.9999999999999996]. The plot area then has no width to double-click, and the mode bar resets the axes.
test("a same_scale graph with explicit ranges collapses its plot area for a tiny x range, until a reset", async ({
    page,
}) => {
    await show_fixture(page, "points.same_scale", ELEMENT_SIZE, { edit_input: edit_explicit_ranges });
    await listen_to_plotly(page);
    const initial = await shown_ranges(page);
    const [low] = await axis_range(page, "xaxis");
    await type_x_range_end(page, low + 1e-15);
    await expect.poll(async () => axis_range(page, "xaxis")).toEqual([low, low + 1e-15]);
    expect(await axis_range(page, "yaxis")).toEqual(initial["yaxis"]);
    expect((await drag_box_bounds(page, "nsewdrag")).width).toBeLessThan(1);
    await click_modebar(page, BUTTONS.reset);
    await expect.poll(async () => shown_ranges(page)).toEqual(initial);
    expect((await drag_box_bounds(page, "nsewdrag")).width).toBeGreaterThan(100);
});

// Give both axes of a points graph the explicit range [0, 99].
function edit_explicit_ranges(input: ReturnType<typeof read_graph_input>): void {
    const value = input.value as {
        readonly configuration: Record<
            "x_axis" | "y_axis",
            { readonly scale: { minimum: number | null; maximum: number | null } }
        >;
    };
    for (const axis of [value.configuration.x_axis, value.configuration.y_axis]) {
        axis.scale.minimum = 0;
        axis.scale.maximum = 99;
    }
}

// Without tick labels, the margin below the plot is too small for the drag box of the x axis. Most of the drag box is
// outside the figure, where Plotly gets no events of the mouse.
test("a drag of the middle of the x axis of a graph without tick labels pans it", async ({ page }) => {
    test.fail(true, "the drag box of the x axis is mostly outside a figure without tick labels");
    await show_fixture(page, "distribution.box.horizontal.!ticks", ELEMENT_SIZE);
    await listen_to_plotly(page);
    const initial = await axis_range(page, "xaxis");
    await drag_at_drag_box(page, "ewdrag", -60, 0);
    await expect.poll(async () => axis_range(page, "xaxis")).not.toEqual(initial);
});

// The number of selections which the `on_selection` of the shown graph got so far.
async function n_reported_selections(page: Page): Promise<number> {
    return page.evaluate(() => (window as unknown as TestWindow).test_state.selections.length);
}

// The latest selection which the `on_selection` of the shown graph got, drawn by the figure of the graph with it as its
// selection (see `set_layout_selection`), or null if it was a clear. Also the selection which Plotly shows (if any).
// Each is the numbers of a Plotly selection: the limits of a box, in order, or the coordinates of a path's vertices.
async function reported_and_shown_selections(
    page: Page,
): Promise<{ reported: number[] | null; shown: number[] | null }> {
    return page.evaluate(async () => {
        interface PlotlySelection {
            readonly type: string;
            readonly x0?: number;
            readonly x1?: number;
            readonly y0?: number;
            readonly y1?: number;
            readonly path?: string;
        }
        const { shown_figure, test_state } = window as unknown as TestWindow;
        const numbers = (selection: PlotlySelection | undefined): number[] | null => {
            if (selection === undefined) {
                return null;
            }
            if (selection.type === "rect") {
                const { x0 = 0, x1 = 0, y0 = 0, y1 = 0 } = selection;
                return [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
            }
            return (selection.path?.match(/-?[\d.]+(?:e[-+]?\d+)?/g) ?? []).map(Number);
        };
        const element = test_state.element as unknown as {
            readonly layout: { readonly selections?: PlotlySelection[] };
        };
        const shown = numbers(element.layout.selections?.[0]);
        const selection = test_state.selections.at(-1) ?? null;
        if (selection === null) {
            return { reported: null, shown };
        }
        const graph = test_state.graph as somegraphs_module.PointsGraph;
        graph.data.selection = selection;
        const layout = (await shown_figure(graph)).layout as { readonly selections?: PlotlySelection[] };
        return { reported: numbers(layout.selections?.[0]), shown };
    });
}

for (const fixture of ["points.labels.categorical", "points.diagonal.percent", "points.log10", "points.log2"]) {
    test(`show gives the on_selection of ${fixture} each selection in its data's units, and a clear`, async ({
        page,
    }) => {
        await show_fixture(page, fixture, ELEMENT_SIZE, { is_recording_selections: true });
        for (const [button, is_lasso] of [
            [BUTTONS.box_select, false],
            [BUTTONS.lasso_select, true],
        ] as const) {
            await click_modebar(page, button);
            const n_reported = await n_reported_selections(page);
            await drag_selection(page, [0.2, 0.2], [0.7, 0.7], is_lasso);
            await expect.poll(async () => n_reported_selections(page)).toBe(n_reported + 1);
            const { reported, shown } = await reported_and_shown_selections(page);
            expect(reported?.length).toBe(shown?.length);
            (reported ?? []).forEach((value, index) => {
                const shown_value = shown?.[index] ?? Number.NaN;
                expect(Math.abs(value - shown_value)).toBeLessThanOrEqual(1e-5 * Math.max(1, Math.abs(shown_value)));
            });
            await double_click_plot(page);
            await expect.poll(async () => n_reported_selections(page)).toBe(n_reported + 2);
            expect((await reported_and_shown_selections(page)).reported).toBeNull();
            await page.waitForTimeout(SETTLE_WAIT);
            expect(await n_reported_selections(page)).toBe(n_reported + 2);
        }
    });
}

test("show gives the on_selection the selections after a resize draws the figure again", async ({ page }) => {
    await show_fixture(page, "points.log10", ELEMENT_SIZE, { is_recording_selections: true });
    await resize_element(page, { width: 500, height: 400 });
    await page.waitForTimeout(SETTLE_WAIT);
    await click_modebar(page, BUTTONS.box_select);
    await drag_selection(page, [0.2, 0.2], [0.7, 0.7], false);
    await expect.poll(async () => n_reported_selections(page)).toBe(1);
    expect((await reported_and_shown_selections(page)).reported).not.toBeNull();
});

test("show gives the on_selection of a graph which isn't a points graph no selection", async ({ page }) => {
    await show_fixture(page, "bars.vertical.hovers", ELEMENT_SIZE, { is_recording_selections: true });
    await listen_to_plotly(page);
    await click_modebar(page, BUTTONS.box_select);
    await expect_selection(page, false);
    await page.waitForTimeout(SETTLE_WAIT);
    expect(await n_reported_selections(page)).toBe(0);
});
