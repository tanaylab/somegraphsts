// Showing a graph in a page: loading the bundled fonts its figure uses, drawing its figure with Plotly at the size of
// an element, drawing it again whenever the element is resized, showing the hover of the hovered point, hiding the
// labels of the points of a hidden trace, and placing the labels of the points again for the ranges which a zoom or a
// pan shows. Also showing why a graph can't be drawn, in a box in the element.

import { HeatmapGraph, type HeatmapGraphPlacement } from "../schema/types.ts";
import { FontLoadError, load_fonts, used_fonts } from "./bundled_fonts.ts";
import type { PlotlyFigure, PlotlyObject, PlotlyPointNumber, PointHover, Range, Size, TraceHover } from "./common.ts";
import { error_box } from "./error_box.ts";
import {
    type DrawnGraph,
    graph_to_labeled_figure,
    type GraphToFigureOptions,
    point_labels_annotations,
    validate_graph,
} from "./graphs.ts";
import { place_heatmap } from "./heatmap_placement.ts";
import { place_point_labels } from "./label_placement.ts";
import { are_same_ranges, type PointLabels, type PointLabelsPlacer } from "./scatters.ts";
import { InvalidGraphError } from "./validations.ts";

/**
 * The parts of plotly.js which {@link show_graph} uses. A page gets them from a plotly.js bundle (e.g.
 * `plotly.js-dist-min`), which defines the global `Plotly`.
 */
export interface PlotlyLibrary {
    /**
     * Draw a figure in an element.
     *
     * @param element The element.
     * @param figure The figure.
     * @returns When the figure is drawn.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    newPlot(element: HTMLElement, figure: PlotlyFigure): Promise<unknown>;
    /**
     * Draw a figure in an element which shows a figure already, changing only what differs. A figure without a
     * `config` keeps the configuration of the shown figure, and a figure without `frames` keeps its frames.
     *
     * @param element The element.
     * @param figure The figure.
     * @returns When the figure is drawn.
     */
    react(
        element: HTMLElement,
        figure: Pick<PlotlyFigure, "data" | "layout"> & Partial<Pick<PlotlyFigure, "config" | "frames">>,
    ): Promise<unknown>;
    /**
     * Remove the figure from an element, with its event handlers.
     *
     * @param element The element.
     */
    purge(element: HTMLElement): void;
    /** Plotly's hover labels. */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly Fx: {
        /**
         * Draw a hover label of Plotly, given its text and its place.
         *
         * @param item The text, the place and the style of the label.
         * @param options Where to draw the label.
         * @returns The label.
         */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        loneHover(item: PlotlyObject, options: PlotlyObject): unknown;
        /**
         * Remove the hover labels which `loneHover` drew in a container.
         *
         * @param container The container.
         */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
        loneUnhover(container: Element): void;
    };
}

/** The options of {@link show_graph}. */
export interface ShowGraphOptions {
    /**
     * The placement of the rows and the columns of a heatmap graph (see {@link GraphToFigureOptions}). Without it, a
     * heatmap graph is placed by {@link place_heatmap}.
     */
    placement?: HeatmapGraphPlacement;
    /** The plotly.js which draws the figure. By default, the global `Plotly`. */
    plotly?: PlotlyLibrary;
    /**
     * The bytes of the files of some of the fonts which the figure bundles (see `FigureConfiguration.fonts`), by their
     * URLs. These fonts are loaded from their bytes, rather than from their URLs.
     */
    fonts?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

/** A graph which {@link show_graph} shows in an element. */
export interface ShownGraph {
    /**
     * Stop showing the graph: stop watching the element's size and the hovers, and remove the figure, with the error
     * box over it (if any).
     *
     * @throws {Error} If the graph is closed already, or another {@link show_graph} in its element replaced it.
     */
    close(): void;
}

// A hover label of Plotly: its colors and its font (Plotly's `hoverlabel` of a trace).
interface PlotlyHoverLabel {
    readonly bgcolor?: string;
    readonly bordercolor?: string;
    readonly align?: string;
    readonly namelength?: number;
    readonly font: {
        readonly family?: string;
        readonly size?: number;
        readonly color?: string;
        readonly weight?: string | number;
        readonly style?: string;
        readonly variant?: string;
    };
}

// A point of a Plotly hover event: the (0-based) index of its trace, its number in its trace, the box it covers in
// pixels (offset by the element's position, see `show_hover_label`), and its trace with Plotly's defaults.
interface PlotlyHoverPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly curveNumber: number;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly pointNumber: PlotlyPointNumber;
    readonly bbox: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly fullData: { readonly hoverlabel: PlotlyHoverLabel };
}

// A Plotly hover event.
interface PlotlyHoverEvent {
    readonly points: readonly PlotlyHoverPoint[];
}

// The handler of a Plotly event, whose argument depends on the event.
type PlotlyEventHandler = (event: never) => void;

// An element which Plotly drew a figure in: Plotly makes it an emitter of its events, and keeps in it the traces and
// the layout it shows, as changed since (e.g. by a click on the legend, or a zoom).
interface PlotlyElement extends HTMLElement {
    readonly data: readonly PlotlyObject[];
    readonly layout: PlotlyObject;
    on(event_name: string, handler: PlotlyEventHandler): void;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    removeListener(event_name: string, handler: PlotlyEventHandler): void;
}

// The path of an attribute of Plotly's layout which sets the range of an axis (e.g. `xaxis.range[0]`, `yaxis2.range`
// or `xaxis.autorange`), with the name of the axis.
const AXIS_RANGE_PATH = /^([xy]axis\d*)\.(?:range(?:\[[01]\])?|autorange)$/;

// The kinds of errors, as an error box says them (see `show_error`).
const INVALID_GRAPH_KIND = "The graph is invalid.";
const FONT_LOAD_KIND = "A font of the graph can't be loaded.";
const INTERNAL_KIND = "Internal error.";

// The style of the layer which holds an error box over a figure. The layer covers the element's padding box, above
// every part of Plotly's figure, and dims the figure under it. The element is isolated while it shows the layer, so the
// layer's z-index applies only inside the element.
const ERROR_LAYER_STYLE =
    "position: absolute; inset: 0; z-index: 2147483647; box-sizing: border-box; padding: 8px; overflow: hidden; " +
    "color-scheme: light dark; background-color: color-mix(in srgb, Canvas 70%, transparent);";

// The graph which each element shows (see `show_graph`), as the function which stops showing it when another graph
// replaces it.
const shown_graphs = new WeakMap<HTMLElement, () => void>();

// The number of the latest call of `show_graph` on each element, counting from 1.
const latest_calls = new WeakMap<HTMLElement, number>();

// The error of closing a shown graph which another `show_graph` replaced.
const REPLACED_ERROR_MESSAGE = "can't close a shown graph which another show_graph replaced";

// The shown graph of a call of `show_graph` which a later call on its element made stale before it drew anything.
const STALE_GRAPH: ShownGraph = {
    close(): void {
        throw new Error(REPLACED_ERROR_MESSAGE);
    },
};

// The error box which an element shows (see `show_error`): the node in the element (the box, or the layer which holds
// it over a figure), and, for a layer, the inline position and isolation of the element before it, to restore.
interface ShownError {
    readonly node: HTMLElement;
    readonly element_style: { readonly position: string; readonly isolation: string } | null;
}

// The error box which each element shows.
const shown_errors = new WeakMap<HTMLElement, ShownError>();

/**
 * Show a graph in an element of a page, with Plotly. First, the graph is validated, and the fonts which its figure
 * bundles (see `FigureConfiguration.fonts`) and its texts use (see `BundledFont`) are loaded into the page: from their
 * bytes if the options give them, else from their URLs. An `https:` font is fetched, and checked against its
 * integrity. A `file:` font is loaded from its file, without a check, since a page can't fetch a `file:` URL. A heatmap
 * graph without a placement in the options is placed by {@link place_heatmap}. Then the graph is drawn, measuring its
 * texts in these fonts.
 *
 * Each dimension which the graph's configuration leaves free (it gives neither its `size` nor its `data_size`) is of
 * the element's client size (inside its borders), but never less than the graph needs (see the `size` of
 * {@link GraphToFigureOptions}). A dimension which the configuration gives keeps its size. The element may hold
 * nothing else.
 *
 * The figure is drawn again whenever the element's client size changes, at most once per animation frame. A trace
 * which a click on the legend hid stays hidden when the figure is drawn again.
 *
 * The label of a point of a points graph is shown only while the trace of its point is shown. Hiding or showing a
 * label doesn't move the other labels.
 *
 * A zoom, a pan or a reset of the axes keeps the margins and everything else, as in Plotly. Only the labels of the
 * points move: they are placed again for the ranges which the axes show. When the figure is drawn again, each axis
 * which the user zoomed, panned or reset keeps the range it shows, and the labels are placed for it. The labels are
 * placed again only when the size of the data area or the ranges differ from those of their last placement.
 *
 * The traces of the figure have no hovers (see `graph_to_figure`). Instead, the hover of the point, bar or cell
 * closest to the mouse is built when it is hovered, and shown in a label which Plotly draws itself, as it would draw it
 * for the point. The label is filled with the color the point is drawn in, as Plotly's own label is. A point without a
 * hover shows no label. The labels of the points (their names in boxes) are the one exception: the figure holds the
 * hover text of each, and Plotly shows it when the label is hovered. Placing the labels again keeps their hover texts.
 *
 * Any failure (validating the graph, loading a font, placing a heatmap, or drawing) is shown in the element by
 * {@link show_error}, then thrown.
 *
 * The element may show a graph already, from an earlier call. The new graph replaces it only once its figure is built:
 * then the earlier graph is closed (see {@link ShownGraph}), and the new one is drawn. If the new graph fails before
 * that, the earlier one stays, dimmed under the error box. It still follows the element's size, and closing it removes
 * the box too. The next call which succeeds removes the box and replaces the graph. The error box of an element which
 * shows no graph is also removed by the next call which succeeds.
 *
 * Only the latest call on an element changes it. A call is stale if a later call on the same element started before
 * this one drew. A stale call draws nothing, and shows no error box. If it succeeds, it gives a shown graph which is
 * replaced already, so closing it throws. If it fails, it still throws its error. A call which drew its figure before a
 * later call started keeps the figure: the later call replaces it, or shows its error box over it.
 *
 * @param element The element.
 * @param graph The graph.
 * @param options The options: the placement of a heatmap graph, the plotly.js to draw with, and the bytes of fonts.
 * @returns The shown graph, to close when it is no longer shown.
 * @throws {InvalidGraphError} If the graph can't be drawn (or placed, see {@link place_heatmap}).
 * @throws {FontLoadError} If a font can't be fetched or loaded (e.g. offline, or its bytes aren't of its integrity).
 * @throws {Error} If the memory of WebAssembly can't grow to place a heatmap graph, or Plotly fails to draw.
 */
export async function show_graph(
    element: HTMLElement,
    graph: DrawnGraph,
    options: ShowGraphOptions = {},
): Promise<ShownGraph> {
    const call = (latest_calls.get(element) ?? 0) + 1;
    latest_calls.set(element, call);
    // Whether a later call on the element started since this one did.
    const is_stale = (): boolean => latest_calls.get(element) !== call;
    try {
        validate_graph(graph);
        await load_fonts(used_fonts(graph), options.fonts);
        const placed_options =
            graph instanceof HeatmapGraph && options.placement === undefined
                ? { ...options, placement: await place_heatmap(graph) }
                : options;
        // Nothing awaits between this check and the drawing, so no later call can start in between.
        if (is_stale()) {
            return STALE_GRAPH;
        }
        return await show_graph_placing_labels(element, graph, placed_options, place_point_labels);
    } catch (error) {
        if (!is_stale()) {
            show_error(element, error);
        }
        throw error;
    }
}

/**
 * Show a graph in an element of a page, with Plotly (see {@link show_graph}), once its fonts are loaded, placing the
 * labels of its points by a given function. This replaces the graph which the element shows, if any, once the figure is
 * built, and removes the element's error box. It shows no error itself. This is internal: the tests count the
 * placements through it.
 *
 * @param element The element.
 * @param graph The graph.
 * @param options The options: the placement of a heatmap graph, and the plotly.js to draw with.
 * @param place The function which places the labels of the points.
 * @returns The shown graph, once it is drawn, to close when it is no longer shown.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 * @throws {Error} If Plotly fails to draw.
 */
export async function show_graph_placing_labels(
    element: HTMLElement,
    graph: DrawnGraph,
    options: ShowGraphOptions,
    place: PointLabelsPlacer,
): Promise<ShownGraph> {
    const plotly = options.plotly ?? global_plotly();
    const replaced_graph = shown_graphs.get(element);
    if (replaced_graph === undefined) {
        // A box without a graph under it is in the element's flow, so it is removed before the element is measured.
        hide_error(element);
    }
    const placement = options.placement;
    const figure_options: GraphToFigureOptions = placement === undefined ? {} : { placement };
    let shown_size = client_size(element);
    // The labels of the points of a points graph: the function which places them, the ranges they are placed for,
    // their last placement, and the (0-based) index of the trace of each in the shown figure, by the index of its
    // annotation.
    const labels: PointLabels = {
        place,
        shown_ranges: [null, null],
        placed: null,
        trace_per_label_annotation: new Map(),
    };
    // The hover of each trace with hovers in the shown figure, by the trace's (0-based) index.
    const hover_per_trace = new Map<number, TraceHover>();
    const sized_figure = (size: Size): PlotlyFigure => {
        labels.trace_per_label_annotation.clear();
        hover_per_trace.clear();
        return graph_to_labeled_figure(graph, { ...figure_options, size }, labels, hover_per_trace);
    };
    const first_figure = sized_figure(shown_size);
    replaced_graph?.();
    hide_error(element);
    const drawn = plotly.newPlot(element, first_figure);
    const plotly_element = element as PlotlyElement;

    // Whether a hover label is shown.
    let is_hover_shown = false;
    const hide_hover = (): void => {
        if (is_hover_shown) {
            plotly.Fx.loneUnhover(hover_layer(element));
            is_hover_shown = false;
        }
    };
    // Show the hover of the hovered point, which is the first (the closest) of the event's points. A point of a trace
    // without hovers, or whose hover is empty, shows no label.
    const show_hover = (event: PlotlyHoverEvent): void => {
        hide_hover();
        const point = event.points[0];
        if (point === undefined) {
            return;
        }
        const trace_hover = hover_per_trace.get(point.curveNumber);
        if (trace_hover === undefined) {
            return;
        }
        const hover = trace_hover(point.pointNumber);
        if (hover.text !== "") {
            show_hover_label(plotly, plotly_element, point, hover);
            is_hover_shown = true;
        }
    };
    const handlers: (readonly [string, PlotlyEventHandler])[] = [
        ["plotly_hover", show_hover],
        ["plotly_unhover", hide_hover],
    ];
    // Show other annotations in the figure, with the same traces and the rest of the shown layout (e.g. the ranges
    // which a zoom shows). Plotly's react draws only the annotations whose offsets differ, without computing the traces
    // again. Showing or hiding an annotation computes the traces again, and plots the whole figure.
    const show_annotations = (annotations: PlotlyObject[]): void => {
        void plotly.react(element, {
            data: [...plotly_element.data],
            layout: { ...plotly_element.layout, annotations },
        });
    };
    // Show each label of a point only while Plotly shows its trace. A click on the legend hides or shows traces by a
    // restyle.
    const show_labels_of_shown_traces = (): void => {
        const annotations = plotly_element.layout["annotations"] as readonly PlotlyObject[];
        let changed_annotations: PlotlyObject[] | null = null;
        for (const [annotation_index, trace_index] of labels.trace_per_label_annotation) {
            const is_shown = is_trace_shown(plotly_element.data[trace_index] as PlotlyObject);
            const annotation = annotations[annotation_index] as PlotlyObject;
            if ((annotation["visible"] ?? true) !== is_shown) {
                changed_annotations ??= [...annotations];
                changed_annotations[annotation_index] = { ...annotation, visible: is_shown };
            }
        }
        if (changed_annotations !== null) {
            show_annotations(changed_annotations);
        }
    };
    handlers.push(["plotly_restyle", show_labels_of_shown_traces]);
    // The axes whose range the user changed by a zoom, a pan or a reset. A resize keeps their ranges.
    const changed_axes = new Set<string>();
    // The range to place the labels for along an axis. It is the range the axis shows if the user changed it, and else
    // `null` (the figure's range).
    const kept_axis_range = (axis: string): Range | null =>
        changed_axes.has(axis) ? labels_range(plotly_element.layout, axis) : null;
    // Place the labels of the points again when a relayout changes the ranges which the axes show. Moving, showing or
    // hiding the labels emits no relayout.
    const follow_axes_ranges = (event: PlotlyObject): void => {
        let has_ranges = false;
        for (const path of Object.keys(event)) {
            const axis = AXIS_RANGE_PATH.exec(path)?.[1];
            if (axis !== undefined) {
                changed_axes.add(axis);
                has_ranges = true;
            }
        }
        const placed = labels.placed;
        if (!has_ranges || placed === null) {
            return;
        }
        const xs_range = labels_range(plotly_element.layout, "xaxis");
        const ys_range = labels_range(plotly_element.layout, "yaxis");
        if (!are_same_ranges(placed.xs_range, xs_range) || !are_same_ranges(placed.ys_range, ys_range)) {
            labels.shown_ranges = [xs_range, ys_range];
            const annotations = plotly_element.layout["annotations"] as readonly PlotlyObject[];
            show_annotations(
                point_labels_annotations(graph, { ...figure_options, size: shown_size }, labels, annotations),
            );
        }
    };
    handlers.push(["plotly_relayout", follow_axes_ranges]);
    for (const [event_name, handler] of handlers) {
        plotly_element.on(event_name, handler);
    }

    // Resizes are drawn once per animation frame, at the client size of its time.
    let frame_request: number | null = null;
    const draw_resized = (): void => {
        frame_request = null;
        const size = client_size(element);
        if (size.width !== shown_size.width || size.height !== shown_size.height) {
            shown_size = size;
            hide_hover();
            if (labels.placed !== null) {
                labels.shown_ranges = [kept_axis_range("xaxis"), kept_axis_range("yaxis")];
            }
            const figure = sized_figure(size);
            keep_traces_visibility(figure, plotly_element.data, labels.trace_per_label_annotation);
            keep_axes_ranges(figure, plotly_element.layout, changed_axes);
            void plotly.react(element, figure);
        }
    };
    const observer = new ResizeObserver(() => {
        frame_request ??= requestAnimationFrame(draw_resized);
    });
    observer.observe(element);

    // Whether the graph is closed, and whether it was closed by another graph which replaced it.
    let is_closed = false;
    let is_replaced = false;
    const stop = (): void => {
        is_closed = true;
        observer.disconnect();
        if (frame_request !== null) {
            cancelAnimationFrame(frame_request);
            frame_request = null;
        }
        for (const [event_name, handler] of handlers) {
            plotly_element.removeListener(event_name, handler);
        }
        plotly.purge(element);
    };
    const replace = (): void => {
        is_replaced = true;
        stop();
    };
    shown_graphs.set(element, replace);
    const shown_graph: ShownGraph = {
        close(): void {
            if (is_replaced) {
                throw new Error(REPLACED_ERROR_MESSAGE);
            }
            if (is_closed) {
                throw new Error("can't close a shown graph twice");
            }
            shown_graphs.delete(element);
            hide_error(element);
            stop();
        },
    };
    try {
        await drawn;
    } catch (error) {
        // Another graph may have replaced this one while Plotly drew it.
        if (shown_graphs.get(element) === replace) {
            shown_graph.close();
        }
        throw error;
    }
    return shown_graph;
}

/**
 * Show why a graph can't be drawn, in a box in an element. {@link show_graph} shows its own errors this way. A host may
 * show its own errors (e.g. of a data source) in the same box.
 *
 * The box has the title "This graph can't be drawn", then the kind of the error, then its message. The kind is an
 * invalid graph (an {@link InvalidGraphError}, whose box also shows its `path`), a font which can't be loaded (a
 * {@link FontLoadError}), or an internal error (any other error). The message is in a monospace block, which keeps its
 * line breaks, scrolls, and can be selected and copied. The box is plain DOM with inline styles. It needs neither
 * Plotly nor the page's styles. Its colors are the system colors of the user's color scheme (light or dark).
 *
 * If the element shows a graph (see {@link show_graph}), the graph stays, dimmed, under a layer which holds the box.
 * The layer covers only the element. While the layer is shown, the element is positioned (`position: relative`, unless
 * it is positioned already) and isolated (`isolation: isolate`). Otherwise, the box replaces whatever the element
 * holds. Either way, the box is at most the element's size, and scrolls inside it. A box which the element shows
 * already is replaced. The next {@link show_graph} in the element which succeeds removes the box, as does closing the
 * graph under it. This includes a {@link show_graph} which started before this, and finishes after it: its graph
 * replaces the box, or its own error box does.
 *
 * @param element The element.
 * @param error The error (any thrown value).
 */
export function show_error(element: HTMLElement, error: unknown): void {
    hide_error(element);
    const path = error instanceof InvalidGraphError ? error.path : null;
    const box = error_box(error_kind(error), path, error instanceof Error ? error.message : String(error));
    if (!shown_graphs.has(element)) {
        element.replaceChildren(box);
        shown_errors.set(element, { node: box, element_style: null });
        return;
    }
    const layer = document.createElement("div");
    layer.setAttribute("style", ERROR_LAYER_STYLE);
    layer.append(box);
    shown_errors.set(element, {
        node: layer,
        element_style: { position: element.style.position, isolation: element.style.isolation },
    });
    if (getComputedStyle(element).position === "static") {
        element.style.position = "relative";
    }
    element.style.isolation = "isolate";
    element.append(layer);
}

// The kind of an error, as an error box says it.
function error_kind(error: unknown): string {
    if (error instanceof InvalidGraphError) {
        return INVALID_GRAPH_KIND;
    }
    if (error instanceof FontLoadError) {
        return FONT_LOAD_KIND;
    }
    return INTERNAL_KIND;
}

// Remove the error box which an element shows, if any, and restore the element's style.
function hide_error(element: HTMLElement): void {
    const shown_error = shown_errors.get(element);
    if (shown_error === undefined) {
        return;
    }
    shown_errors.delete(element);
    shown_error.node.remove();
    if (shown_error.element_style !== null) {
        element.style.position = shown_error.element_style.position;
        element.style.isolation = shown_error.element_style.isolation;
    }
}

// The global `Plotly` of the page.
function global_plotly(): PlotlyLibrary {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    const plotly = (globalThis as { Plotly?: PlotlyLibrary }).Plotly;
    if (plotly === undefined) {
        throw new Error("can't show a graph without plotly.js: no plotly option, and no global Plotly");
    }
    return plotly;
}

// The client size of an element (inside its borders), in whole pixels.
function client_size(element: HTMLElement): Size {
    return { width: element.clientWidth, height: element.clientHeight };
}

// Whether Plotly shows a trace: a click on the legend hides it (`"legendonly"`), and `false` hides it entirely.
function is_trace_shown(trace: PlotlyObject): boolean {
    const visible = trace["visible"];
    switch (visible) {
        case undefined:
        case true:
            return true;
        case false:
        case "legendonly":
            return false;
        default:
            throw new Error(`invalid visible of a Plotly trace: ${JSON.stringify(visible)}`);
    }
}

// Give the traces of a `figure` the visibility of the `shown_traces`, which Plotly shows (as a click on the legend
// changed them), and hide the label of each point whose trace is hidden (see `trace_per_label_annotation`).
function keep_traces_visibility(
    figure: PlotlyFigure,
    shown_traces: readonly PlotlyObject[],
    trace_per_label_annotation: ReadonlyMap<number, number>,
): void {
    if (shown_traces.length !== figure.data.length) {
        throw new Error("internal error: the figure drawn again has another number of traces"); // UNTESTED
    }
    shown_traces.forEach((shown_trace, trace_index) => {
        const visible = shown_trace["visible"];
        if (visible !== undefined) {
            (figure.data[trace_index] as PlotlyObject)["visible"] = visible;
        }
    });
    const annotations = figure.layout["annotations"] as readonly PlotlyObject[];
    for (const [annotation_index, trace_index] of trace_per_label_annotation) {
        if (!is_trace_shown(figure.data[trace_index] as PlotlyObject)) {
            (annotations[annotation_index] as PlotlyObject)["visible"] = false;
        }
    }
}

// The range which an axis shows in Plotly's `layout`. Plotly keeps it there, also when it computes it (autorange).
function layout_axis_range(layout: PlotlyObject, axis: string): readonly [number, number] {
    const range = (layout[axis] as PlotlyObject | undefined)?.["range"];
    if (!Array.isArray(range) || range.length !== 2 || typeof range[0] !== "number" || typeof range[1] !== "number") {
        throw new Error(`invalid range of the Plotly ${axis}: ${JSON.stringify(range)}`);
    }
    return [range[0], range[1]];
}

// The (scaled) range which an axis of a points graph shows in Plotly's `layout`, to place the labels of the points for.
// The axes of a points graph aren't reversed.
function labels_range(layout: PlotlyObject, axis: string): Range {
    const [minimum, maximum] = layout_axis_range(layout, axis);
    if (!(minimum < maximum)) {
        throw new Error(`can't place the labels of the points for an empty or reversed range of the Plotly ${axis}`);
    }
    return { minimum, maximum };
}

// Give each of the `changed_axes` of a `figure` (which the user zoomed, panned or reset) the range which it shows in
// Plotly's `shown_layout`.
function keep_axes_ranges(figure: PlotlyFigure, shown_layout: PlotlyObject, changed_axes: ReadonlySet<string>): void {
    for (const axis of changed_axes) {
        const figure_axis = figure.layout[axis] as PlotlyObject | undefined;
        if (figure_axis === undefined) {
            throw new Error(`internal error: the figure drawn again has no ${axis}`); // UNTESTED
        }
        figure_axis["range"] = [...layout_axis_range(shown_layout, axis)];
        figure_axis["autorange"] = false;
    }
}

// The layer of the hover labels of the figure Plotly drew in an element.
function hover_layer(element: HTMLElement): Element {
    return plotly_part(element, "g.hoverlayer");
}

// A part of the figure Plotly drew in an element, by its CSS selector.
function plotly_part(element: HTMLElement, selector: string): Element {
    const part = element.querySelector(selector);
    if (part === null) {
        throw new Error(`no ${selector} in the figure Plotly drew`);
    }
    return part;
}

// Show the `hover` of a hovered `point` in a label which Plotly draws as it would draw its own label for the point: in
// the box the point covers, with the colors and the font of the point's trace. As in Plotly, the label is filled with
// the trace's `bgcolor` if it has one, else with the point's color (if any), else with Plotly's default. The event's
// box is offset by the element's position (Plotly adds its `offsetLeft` and `clientLeft`, and its `offsetTop` and
// `clientTop`), which the label's box isn't.
function show_hover_label(
    plotly: PlotlyLibrary,
    element: HTMLElement,
    point: PlotlyHoverPoint,
    hover: PointHover,
): void {
    const left = element.offsetLeft + element.clientLeft;
    const top = element.offsetTop + element.clientTop;
    const label = point.fullData.hoverlabel;
    plotly.Fx.loneHover(
        {
            x0: point.bbox.x0 - left,
            x1: point.bbox.x1 - left,
            y0: point.bbox.y0 - top,
            y1: point.bbox.y1 - top,
            text: hover.text,
            color: label.bgcolor ?? hover.color ?? undefined,
            borderColor: label.bordercolor,
            fontFamily: label.font.family,
            fontSize: label.font.size,
            fontColor: label.font.color,
            fontWeight: label.font.weight,
            fontStyle: label.font.style,
            fontVariant: label.font.variant,
            nameLength: label.namelength,
            textAlign: label.align,
        },
        { container: hover_layer(element), outerContainer: plotly_part(element, "svg.main-svg"), gd: element },
    );
}
