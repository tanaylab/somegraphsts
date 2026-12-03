import "../test/plotly_globals.ts";

import { expect, type Page, test } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import type { PlotlyObject, Range, Size } from "../src/render/common.ts";
import { point_labels_offsets } from "../src/render/graphs.ts";
import { set_text_measurer } from "../src/render/text_widths.ts";
import { PointsGraph } from "../src/schema/types.ts";
import {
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
    const input = read_graph_input(name);
    edit_free_size(input);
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
// for the size of the element and the ranges which the axes show. The fresh placement is made by the renderer in Node,
// which measures texts as the page does (see `show_fixture`). Returns the offsets of the labels, as an update of the
// figure's layout.
async function expect_placed_labels(page: Page, graph: PointsGraph, n_calls: number): Promise<PlotlyObject> {
    await wait_calls(page, n_calls);
    const shown = await shown_labels(page);
    set_text_measurer(length_text_width);
    const placed_offsets = point_labels_offsets(
        graph,
        { size: shown.size },
        {
            shown_ranges: [scaled_range(shown.xs_range), scaled_range(shown.ys_range)],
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
