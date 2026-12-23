// Showing a graph in a page: loading the bundled fonts its figure uses, drawing its figure with Plotly at the size of
// an element, drawing it again whenever the element is resized, showing the hover of the hovered point, hiding the
// labels of the points of a hidden trace, and placing the labels of the points again for the ranges which a zoom or a
// pan shows. Plotly keeps the user's zoom and hidden traces when it draws the figure again. Drags which start inside
// the plot area stay there, also over an axis inside it. A drag box of a subplot never takes the drags of another's. A
// twin log axis follows the axis it is drawn over. Reporting the sizes of the drawn figure, and the selections which
// the user makes in a points graph. Downloading the graph as a file, from a button which replaces Plotly's own. The
// host's own buttons in the Plotly toolbar. Also showing why a graph can't be drawn, in a box in the element.

import { announce_draw } from "../heartbeats.ts";
import {
    Box,
    clone_sharing_data,
    DEFAULT_BASE_PATHS,
    type DrawingFormat,
    FILE_SUFFIXES,
    type GraphSizes,
    HeatmapGraph,
    type HeatmapGraphPlacement,
    type MaybePixelSize,
    type MaybePixelSizeOptions,
    PixelSize,
    Point,
    PointsGraph,
    SelectionData,
    to_wire,
} from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import { fetch_lazy_code } from "./bundle_script.ts";
import { FontLoadError, load_fonts, used_fonts } from "./bundled_fonts.ts";
import type {
    LaidOutFigure,
    PlotlyFigure,
    PlotlyObject,
    PlotlyPointNumber,
    PointHover,
    Range,
    TraceHover,
} from "./common.ts";
import { toggle_download_menu } from "./download_menu.ts";
import { downloaded_page_assets } from "./downloaded_pages.ts";
import { drawing_content } from "./drawings.ts";
import { error_box } from "./error_box.ts";
import {
    type DrawnGraph,
    figure_datarevision,
    graph_to_labeled_figure,
    type GraphToFigureOptions,
    point_labels_annotations,
    refuse_any_size,
    validate_graph,
} from "./graphs.ts";
import { place_heatmap } from "./heatmap_placement.ts";
import { place_point_labels } from "./label_placement.ts";
import { graph_to_html } from "./pages.ts";
import {
    DOWNLOAD_BUTTON_NAME,
    DOWNLOAD_BUTTON_TITLE,
    DOWNLOAD_ICON,
    type ShownGraphButton,
    validate_buttons,
} from "./plotly_toolbar.ts";
import { download_file, drawing_blob } from "./saves.ts";
import { are_same_ranges, type AxisLine, type PointLabels, type PointLabelsPlacer } from "./scatters.ts";
import { axis_data_value } from "./utilities.ts";

/**
 * The parts of plotly.js which a graph's `show` uses. A page gets them from a plotly.js bundle (e.g.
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
    /**
     * Export the figure which an element shows as an SVG, drawn again at a size.
     *
     * @param element The element.
     * @param options The format (always `svg`) and the size.
     * @returns The data URL of the SVG.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    toImage(
        element: HTMLElement,
        options: { readonly format: "svg"; readonly width: number; readonly height: number },
    ): Promise<string>;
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

/** The options of a graph's `show`. */
export interface ShowOptions {
    /**
     * The size of the figure. The shown graph is laid out at each size of its element, as an HTML page is at each size
     * it is shown at. So a given length is an error. Leaving it out keeps one call shape for `show`, `render` and
     * `save`.
     */
    size?: MaybePixelSize | MaybePixelSizeOptions;
    /**
     * The placement of the rows and the columns of a heatmap graph. Without it, a heatmap graph is placed by
     * {@link place_heatmap}.
     */
    placement?: HeatmapGraphPlacement;
    /** The plotly.js which draws the figure. By default, the global `Plotly`. */
    plotly?: PlotlyLibrary;
    /**
     * The bytes of the files of some of the fonts which the figure bundles (see `FigureConfiguration.fonts`), by their
     * URLs. These fonts are loaded from their bytes, rather than from their URLs.
     */
    fonts?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
    /**
     * Called with the sizes of the drawn figure (as a graph's `compile` gives them): once it is first drawn, and again
     * each time a resize draws it with other sizes.
     */
    on_sizes?: (sizes: GraphSizes) => void;
    /**
     * Called with the selection which the user made in the drawn figure of a points graph, in the units of its `x` and
     * `y` data: a box (Plotly's box select) or a polygon (its lasso select). Called with null when the user clears the
     * selection (e.g. by a double click). Other graphs have no selection.
     */
    on_selection?: (selection: SelectionData | null) => void;
    /**
     * The base path of the files which the download button writes: each file's name is its last part, plus the
     * extension of the format (e.g. `.png`). A wrapper's show gives the base path of its save, so a download and a save
     * of a graph have the same name. By default, the graph kind's default base path (see `DEFAULT_BASE_PATHS`).
     */
    base_path?: string;
    /**
     * The host's own buttons, which the Plotly toolbar shows after the download button, in their order. By default,
     * none.
     */
    buttons?: readonly ShownGraphButton[];
}

/** A graph which a graph's `show` shows in an element. */
export interface ShownGraph {
    /**
     * The sizes of the latest figure of the graph which Plotly drew (as a graph's `compile` gives them). A resize
     * changes them once its figure is drawn.
     *
     * @throws {InvalidGraphError} If the graph is closed, or another `show` in its element replaced it.
     */
    readonly sizes: GraphSizes;
    /**
     * Stop showing the graph: stop watching the element's size and the hovers, and remove the figure, with the error
     * box over it (if any).
     *
     * @throws {InvalidGraphError} If the graph is closed already, or another `show` in its element replaced it.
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

// A Plotly selected event: the `range` of a box select, or the `lassoPoints` of a lasso select, by axis (`x` and `y`),
// in the axes' coordinates. When the user clears the selection, Plotly gives the event without data, or with neither.
interface PlotlySelectedEvent {
    readonly range?: Readonly<Record<string, readonly [number, number]>>;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly lassoPoints?: Readonly<Record<string, readonly number[]>>;
}

// The handler of a Plotly event, whose argument depends on the event.
type PlotlyEventHandler = (event: never) => void;

// An element which Plotly drew a figure in: Plotly makes it an emitter of its events, and keeps in it the traces and
// the layout it shows, as changed since (e.g. by a click on the legend, or a zoom).
interface PlotlyElement extends HTMLElement {
    readonly data: readonly PlotlyObject[];
    readonly layout: PlotlyObject;
    // The layout which Plotly computed (internal to Plotly). With the same scale, Plotly may shrink the domain of an
    // axis. It keeps the shrunk domain here, but not always in the `layout`.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly _fullLayout?: PlotlyObject;
    on(event_name: string, handler: PlotlyEventHandler): void;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    removeListener(event_name: string, handler: PlotlyEventHandler): void;
}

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

// A graph which an element shows (see `show_graph`): the plotly.js which drew it, the `uirevision` of its figure, the
// function which stops showing it when another graph replaces it, the function which downloads it in a format, and the
// `on_click` of the host's buttons by their names. The graph which replaces it removes its figure from the element, if
// needed (see `DrawRequest`).
interface ElementGraph {
    readonly plotly: PlotlyLibrary;
    readonly uirevision: string;
    readonly replace: () => void;
    readonly download: (format: DrawingFormat) => void;
    readonly on_click_per_button: ReadonlyMap<string, () => void>;
}

// The graph which each element shows.
const shown_graphs = new WeakMap<HTMLElement, ElementGraph>();

// The configuration of the Plotly toolbar of a shown figure: Plotly's download button is replaced by one which shows
// the download menu of the shown graph, and the host's buttons follow it.
interface PlotlyToolbarConfig {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly modeBarButtonsToRemove: readonly string[];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly modeBarButtonsToAdd: readonly PlotlyObject[];
}

// The download button of the Plotly toolbar. Plotly draws the whole figure again when a `react` gives it a
// configuration with another function, so the button's `click` is one function.
const DOWNLOAD_BUTTON = {
    name: DOWNLOAD_BUTTON_NAME,
    title: DOWNLOAD_BUTTON_TITLE,
    icon: DOWNLOAD_ICON,
    click: click_download_button,
} as const;

// The `click` of the host's buttons, by their names. Each name has one function, for the same reason as the download
// button's `click`. It calls the `on_click` of the button of that name of the graph which the element shows.
const host_button_clicks = new Map<string, (element: HTMLElement) => void>();

// The start of the data URL of an SVG which Plotly's `toImage` gives.
const SVG_DATA_URL_PREFIX = "data:image/svg+xml,";

// A request to draw in an element (see `request_draw`): the removal of the figure which it shows (by Plotly's `purge`),
// if any, then the drawing of a figure, if any, fresh (by Plotly's `newPlot`) if `is_fresh`, else over the shown one
// (by Plotly's `react`).
interface DrawRequest {
    readonly purge: (() => void) | null;
    readonly draw: ((is_fresh: boolean) => Promise<unknown>) | null;
    readonly is_fresh: boolean;
}

// The draws of an element: whether one is pending, and the request which waits for it to settle (if any), with the
// functions which settle the promises of the requests which it merged.
interface ElementDraws {
    is_pending: boolean;
    next: {
        readonly request: DrawRequest;
        readonly settles: ((outcome: PromiseSettledResult<unknown>) => void)[];
    } | null;
}

// The draws of each element.
const element_draws = new WeakMap<HTMLElement, ElementDraws>();

// Draw in an element, with at most one call of Plotly pending in it at a time. Plotly may show the ranges of an earlier
// figure when it is called while another call is pending. A request while a draw is pending waits until it settles.
// The requests which wait are merged. When the pending draw settles, one draw runs, with the drawing of the latest
// request (which draws what is shown then). It is fresh if any merged request is fresh. It first removes the shown
// figure if any merged request removes it. The returned promise settles with the draw which runs the request.
function request_draw(element: HTMLElement, request: DrawRequest): Promise<unknown> {
    let draws = element_draws.get(element);
    if (draws === undefined) {
        draws = { is_pending: false, next: null };
        element_draws.set(element, draws);
    }
    if (!draws.is_pending) {
        return run_draw(element, draws, request);
    }
    const waiting_draws = draws;
    return new Promise((resolve, reject) => {
        const next = waiting_draws.next;
        const merged: DrawRequest =
            next === null
                ? request
                : {
                      purge: request.purge ?? next.request.purge,
                      draw: request.draw,
                      is_fresh: request.is_fresh || next.request.is_fresh,
                  };
        const settle = (outcome: PromiseSettledResult<unknown>): void => {
            if (outcome.status === "fulfilled") {
                resolve(outcome.value);
            } else {
                const reason: unknown = outcome.reason;
                reject(reason instanceof Error ? reason : new Error(String(reason)));
            }
        };
        waiting_draws.next = { request: merged, settles: [...(next?.settles ?? []), settle] };
    });
}

// Run a request to draw in an element (see `request_draw`), and when it settles, run the request which waits for it, if
// any. Plotly is called at once.
function run_draw(element: HTMLElement, draws: ElementDraws, request: DrawRequest): Promise<unknown> {
    draws.is_pending = true;
    let drawn: Promise<unknown>;
    try {
        request.purge?.();
        drawn = request.draw === null ? Promise.resolve() : request.draw(request.is_fresh);
    } catch (error) {
        drawn = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const run_next = (): void => {
        draws.is_pending = false;
        const next = draws.next;
        draws.next = null;
        if (next !== null) {
            void run_draw(element, draws, next.request).then(
                (value: unknown) => {
                    for (const settle of next.settles) {
                        settle({ status: "fulfilled", value });
                    }
                },
                (reason: unknown) => {
                    for (const settle of next.settles) {
                        settle({ status: "rejected", reason });
                    }
                },
            );
        }
    };
    void drawn.then(run_next, run_next);
    return drawn;
}

// The inline visibility of each element which first draws hide (see `hide_element`), and how many of these hide it.
const hidden_elements = new WeakMap<HTMLElement, { readonly visibility: string; n_hiding_draws: number }>();

// Hide an element (`visibility: hidden`, which keeps its layout) while a first draw draws in it. Returns the function
// which ends the hiding by this draw, to call once. The element is shown again, with its own inline visibility, once no
// draw hides it.
function hide_element(element: HTMLElement): () => void {
    let hidden = hidden_elements.get(element);
    if (hidden === undefined) {
        hidden = { visibility: element.style.visibility, n_hiding_draws: 0 };
        hidden_elements.set(element, hidden);
        element.style.visibility = "hidden";
    }
    hidden.n_hiding_draws += 1;
    const element_hidden = hidden;
    return () => {
        element_hidden.n_hiding_draws -= 1;
        if (element_hidden.n_hiding_draws === 0) {
            hidden_elements.delete(element);
            element.style.visibility = element_hidden.visibility;
        }
    };
}

// Whether a figure drawn fresh may be drawn again at once, to follow what Plotly shows (see `follow_plotly`). With the
// same scale, Plotly lengthens the ranges of the figure, which may move the lines of its axes (see `AxisLine`) and the
// labels of its points.
function may_follow_fresh_draw(
    figure: PlotlyFigure,
    axis_lines: ReadonlyMap<string, AxisLine>,
    labels: PointLabels,
): boolean {
    const y_axis_layout = figure.layout["yaxis"] as PlotlyObject | undefined;
    return y_axis_layout?.["scaleanchor"] !== undefined && (axis_lines.size > 0 || labels.placed !== null);
}

// The number of the latest call of `show_graph` on each element, counting from 1.
const latest_calls = new WeakMap<HTMLElement, number>();

// The error of closing a shown graph which another `show_graph` replaced.
const REPLACED_ERROR_MESSAGE = "can't close a shown graph which another show replaced";

// The error of getting the sizes of a shown graph which another `show_graph` replaced.
const REPLACED_SIZES_ERROR_MESSAGE = "can't get the sizes of a shown graph which another show replaced";

// The shown graph of a call of `show_graph` which a later call on its element made stale before it drew anything.
const STALE_GRAPH: ShownGraph = {
    get sizes(): GraphSizes {
        throw new InvalidGraphError(null, REPLACED_SIZES_ERROR_MESSAGE);
    },
    close(): void {
        throw new InvalidGraphError(null, REPLACED_ERROR_MESSAGE);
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
 * Show a graph in an element of a page, with Plotly, as a graph's `show` does. "Showing a graph" in the usage page
 * says how the shown graph behaves: its size, the user's view, the drags, selections and hovers, the Plotly toolbar,
 * and showing the next graph. The figure's `uirevision` and `datarevision` are those of `graph_to_figure`.
 *
 * @param element The element.
 * @param graph The graph.
 * @param options The options: the size (which may give no length), the placement of a heatmap graph, the plotly.js to
 * draw with, the bytes of fonts, the functions which get the sizes of the drawn figure and the selections, the base
 * path of the downloaded files, and the host's buttons.
 * @returns The shown graph, to close when it is no longer shown.
 * @throws {InvalidGraphError} If the graph can't be drawn (or placed, see {@link place_heatmap}), or the size gives a
 * length.
 * @throws {FontLoadError} If a font can't be fetched or loaded (e.g. offline, or its bytes aren't of its integrity).
 * @throws {Error} If the memory of WebAssembly can't grow to place a heatmap graph, or Plotly fails to draw.
 */
export async function show_graph(
    element: HTMLElement,
    graph: DrawnGraph,
    options: ShowOptions = {},
): Promise<ShownGraph> {
    const call = (latest_calls.get(element) ?? 0) + 1;
    latest_calls.set(element, call);
    // Whether a later call on the element started since this one did.
    const is_stale = (): boolean => latest_calls.get(element) !== call;
    try {
        refuse_any_size(options.size ?? {}, "a shown graph", "it is laid out at each size of its element");
        const snapshot = clone_sharing_data(graph);
        const snapshot_options: ShowOptions = { ...options };
        if (options.placement !== undefined) {
            snapshot_options.placement = clone_sharing_data(options.placement);
        }
        if (options.buttons !== undefined) {
            snapshot_options.buttons = options.buttons.map((button) => ({ ...button, icon: { ...button.icon } }));
            validate_buttons(snapshot_options.buttons);
        }
        validate_graph(snapshot);
        await load_fonts(used_fonts(snapshot), snapshot_options.fonts);
        const placed_options =
            snapshot instanceof HeatmapGraph && snapshot_options.placement === undefined
                ? { ...snapshot_options, placement: await place_heatmap(snapshot) }
                : snapshot_options;
        // Nothing awaits between this check and the drawing, so no later call can start in between.
        if (is_stale()) {
            return STALE_GRAPH;
        }
        const shown = await show_graph_placing_labels(element, snapshot, placed_options, place_point_labels);
        // The page's fonts and scripts are loaded once a graph is drawn, so the code of the downloads may load.
        fetch_lazy_code();
        return shown;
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
    options: ShowOptions,
    place: PointLabelsPlacer,
): Promise<ShownGraph> {
    const plotly = options.plotly ?? global_plotly();
    const buttons = options.buttons ?? [];
    const plotly_toolbar = plotly_toolbar_config(buttons);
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
    // The line of each axis which is drawn across the plot of the shown figure, by the axis.
    const axis_lines = new Map<string, AxisLine>();
    const sized_figure = (size: PixelSize): LaidOutFigure => {
        labels.trace_per_label_annotation.clear();
        hover_per_trace.clear();
        axis_lines.clear();
        return graph_to_labeled_figure(graph, { ...figure_options, size }, labels, hover_per_trace, axis_lines);
    };
    // The figure which Plotly shows, as it was built, and its sizes. Plotly is only given copies of it (see
    // `plotly_copy`).
    let { figure: shown_figure, sizes: shown_sizes } = sized_figure(shown_size);
    // The sizes of the latest figure which Plotly drew, if any, and the latest sizes given to the `on_sizes`, if any.
    let drawn_sizes: GraphSizes | null = null;
    let reported_sizes: GraphSizes | null = null;
    // The `uirevision` of the shown figure. A resize keeps it, so Plotly keeps the user's view, also when the ranges
    // depend on the plot's size.
    const uirevision = shown_figure.layout["uirevision"] as string;
    // An element which shows a graph of the same `uirevision`, drawn by the same plotly.js, draws the figure over it,
    // which keeps the user's view. Otherwise the figure is drawn fresh, so a double click resets the axes to its
    // ranges.
    const is_reacting = replaced_graph?.plotly === plotly && replaced_graph.uirevision === uirevision;
    replaced_graph?.replace();
    hide_error(element);
    // Draw the shown figure, fresh or over the figure which Plotly shows. Plotly is called at once. Once it drew the
    // figure, its sizes are the drawn ones.
    const draw_figure = (is_fresh: boolean): Promise<void> => {
        const sizes = shown_sizes;
        announce_draw(shown_figure);
        const drawing = is_fresh
            ? plotly.newPlot(element, plotly_copy(shown_figure, plotly_toolbar))
            : plotly.react(element, plotly_copy(shown_figure, plotly_toolbar));
        return drawing.then(() => {
            drawn_sizes = sizes;
        });
    };
    const replaced_plotly = replaced_graph?.plotly ?? null;
    // A figure drawn fresh which is drawn again at once (to follow what Plotly shows) is hidden until then, so the user
    // sees only the second draw.
    const end_hiding =
        !is_reacting && may_follow_fresh_draw(shown_figure, axis_lines, labels) ? hide_element(element) : null;
    const drawn = request_draw(element, {
        purge:
            is_reacting || replaced_plotly === null
                ? null
                : () => {
                      replaced_plotly.purge(element);
                  },
        draw: draw_figure,
        is_fresh: !is_reacting,
    });
    const plotly_element = element as PlotlyElement;
    // Whether the graph is closed, and whether it was closed by another graph which replaced it.
    let is_closed = false;
    let is_replaced = false;
    // Give the drawn sizes to the `on_sizes` (if any), unless the graph is closed, or they are the sizes it got last.
    const report_sizes = (): void => {
        if (
            options.on_sizes !== undefined &&
            !is_closed &&
            drawn_sizes !== null &&
            (reported_sizes === null || !are_same_sizes(drawn_sizes, reported_sizes))
        ) {
            reported_sizes = drawn_sizes;
            options.on_sizes(drawn_sizes);
        }
    };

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
    // Free the gestures inside the plot area from the drag boxes of the axes there, and the drag boxes of each subplot
    // from those of the others (see `disable_overlapping_drag_boxes`), unless the graph is closed.
    const free_gestures = (): void => {
        if (!is_closed) {
            disable_overlapping_drag_boxes(element);
        }
    };
    handlers.push(["plotly_relayout", free_gestures], ["plotly_afterplot", free_gestures]);
    // Give the selection which the user made to the `on_selection` (if any), unless the graph is closed. Plotly may
    // give one clear of a selection as both a selected event and a deselect event. So a clear is given once, not again
    // right after.
    const on_selection = options.on_selection;
    if (on_selection !== undefined && graph instanceof PointsGraph) {
        let is_cleared = false;
        const report_selection = (event: PlotlySelectedEvent | undefined): void => {
            const selection = event_selection(event, graph);
            if (!is_closed && !(selection === null && is_cleared)) {
                is_cleared = selection === null;
                on_selection(selection);
            }
        };
        handlers.push(
            ["plotly_selected", report_selection],
            [
                "plotly_deselect",
                () => {
                    report_selection(undefined);
                },
            ],
        );
    }
    // Draw the shown figure again (e.g. with other annotations or another size), then report its sizes if they changed,
    // and follow what Plotly shows. A label update reacts with the figure as it was built, so Plotly keeps the user's
    // zoom and hidden traces (see `plotly_copy`). The returned promise settles when this draw, and the draws which
    // follow it, do.
    const draw_again = (): Promise<void> =>
        request_draw(element, { purge: null, draw: draw_figure, is_fresh: false }).then(async () => {
            free_gestures();
            report_sizes();
            await follow_plotly();
        });
    // Place the lines of the axes which are drawn across the plot, the labels of the points, and the ranges of the twin
    // axes, for the ranges which Plotly shows. Show each label only while Plotly shows its trace. Draw these changes
    // together, if any. Plotly shows other ranges after a zoom, a pan or a reset, and when it keeps the user's zoom in
    // a figure drawn again. It shows or hides traces after a click on the legend, and when it keeps the user's hidden
    // traces. Returns the promise of the draw of these changes (see `draw_again`), or `null` if nothing changes.
    const follow_plotly = (): Promise<void> | null => {
        if (is_closed) {
            return null;
        }
        const positions = moved_axis_lines(
            axis_lines,
            shown_figure.layout,
            plotly_element.layout,
            plotly_element._fullLayout,
        );
        const twin_ranges = moved_twin_axes(shown_figure.layout, plotly_element.layout);
        const annotations = followed_annotations();
        if (positions === null && twin_ranges === null && annotations === null) {
            return null;
        }
        const layout = { ...shown_figure.layout };
        if (annotations !== null) {
            layout["annotations"] = annotations;
        }
        for (const [axis, position] of positions ?? []) {
            layout[axis] = { ...(layout[axis] as PlotlyObject), position };
        }
        // Plotly computes no data from a range, so the `datarevision` stays.
        for (const [axis, range] of twin_ranges ?? []) {
            layout[axis] = { ...(layout[axis] as PlotlyObject), range: [...range] };
        }
        shown_figure = { ...shown_figure, layout };
        return draw_again();
    };
    // The annotations of the labels of the points, placed again for the ranges which Plotly shows, and each shown only
    // while Plotly shows its trace, if any of them changes.
    const followed_annotations = (): PlotlyObject[] | null => {
        const placed = labels.placed;
        if (placed === null) {
            return null;
        }
        const shown_annotations = shown_figure.layout["annotations"] as readonly PlotlyObject[];
        // The annotations to show instead, if any change.
        let annotations: PlotlyObject[] | null = null;
        const xs_range = labels_range(plotly_element.layout, "xaxis");
        const ys_range = labels_range(plotly_element.layout, "yaxis");
        // The labels stay as they are placed while an axis shows an empty range, which has no place for them.
        if (
            xs_range !== null &&
            ys_range !== null &&
            (!are_same_ranges(placed.xs_range, xs_range) || !are_same_ranges(placed.ys_range, ys_range))
        ) {
            labels.shown_ranges = [xs_range, ys_range];
            const options = { ...figure_options, size: shown_size };
            const placed_annotations = point_labels_annotations(graph, options, labels, shown_annotations);
            // With the same scale, Plotly lengthens the figure's ranges, for which the labels are placed as they are.
            if (!are_same_offsets(placed_annotations, shown_annotations, labels.trace_per_label_annotation.keys())) {
                annotations = placed_annotations;
            }
        }
        for (const [annotation_index, trace_index] of labels.trace_per_label_annotation) {
            const is_shown = is_trace_shown(plotly_element.data[trace_index] as PlotlyObject);
            const annotation = (annotations ?? shown_annotations)[annotation_index] as PlotlyObject;
            if ((annotation["visible"] ?? true) !== is_shown) {
                annotations ??= [...shown_annotations];
                annotations[annotation_index] = { ...annotation, visible: is_shown };
            }
        }
        return annotations;
    };
    // Follow what Plotly shows after an event of Plotly. An invalid figure which Plotly shows throws here.
    const follow_plotly_event = (): void => {
        void follow_plotly();
    };
    handlers.push(["plotly_restyle", follow_plotly_event], ["plotly_relayout", follow_plotly_event]);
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
            const resized = sized_figure(size);
            const resized_figure = resized.figure;
            resized_figure.layout["uirevision"] = uirevision;
            keep_user_ranges(resized_figure.layout, shown_figure.layout, plotly_element.layout);
            // The `datarevision` covers the kept ranges too.
            resized_figure.layout["datarevision"] = figure_datarevision(resized_figure);
            shown_figure = resized_figure;
            shown_sizes = resized.sizes;
            void draw_again();
        }
    };
    const observer = new ResizeObserver(() => {
        frame_request ??= requestAnimationFrame(draw_resized);
    });
    observer.observe(element);

    const stop = (is_purged: boolean): void => {
        is_closed = true;
        observer.disconnect();
        if (frame_request !== null) {
            cancelAnimationFrame(frame_request);
            frame_request = null;
        }
        for (const [event_name, handler] of handlers) {
            plotly_element.removeListener(event_name, handler);
        }
        if (is_purged) {
            void request_draw(element, {
                purge: () => {
                    plotly.purge(element);
                },
                draw: null,
                is_fresh: false,
            });
        }
    };
    // Download the figure as it is shown, at its size, as a file of a static format, as a graph's render makes it. Or
    // download the graph as a page, which shows it afresh. A failure is shown in an alert.
    const download = async (format: DrawingFormat): Promise<void> => {
        try {
            const base_path = options.base_path ?? DEFAULT_BASE_PATHS[graph.kind];
            const name = `${base_path.split(/[/\\]/).at(-1) ?? base_path}${FILE_SUFFIXES[format]}`;
            switch (format) {
                case "SvgFormat":
                case "PngFormat":
                case "PdfFormat": {
                    const sizes = drawn_sizes ?? shown_sizes;
                    const svg = await exported_svg(plotly, plotly_element, sizes.figure);
                    const content = await drawing_content(svg, format, sizes, used_fonts(graph), options.fonts);
                    download_file(name, drawing_blob(format, content));
                    break;
                }
                case "HtmlFormat":
                case "StandaloneHtmlFormat": {
                    const is_standalone = format === "StandaloneHtmlFormat";
                    const assets = await downloaded_page_assets(is_standalone, options.fonts);
                    const page_options = { is_standalone, base_path };
                    const html = await graph_to_html(
                        graph,
                        assets,
                        placement === undefined ? page_options : { ...page_options, placement },
                    );
                    download_file(name, drawing_blob(format, html));
                    break;
                }
            }
        } catch (error) {
            alert(`The graph can't be downloaded: ${error instanceof Error ? error.message : String(error)}`);
        }
    };
    const element_graph: ElementGraph = {
        plotly,
        uirevision,
        replace: () => {
            is_replaced = true;
            stop(false);
        },
        download: (format) => {
            void download(format);
        },
        on_click_per_button: new Map(buttons.map(({ name, on_click }) => [name, on_click])),
    };
    shown_graphs.set(element, element_graph);
    const shown_graph: ShownGraph = {
        get sizes(): GraphSizes {
            if (is_replaced) {
                throw new InvalidGraphError(null, REPLACED_SIZES_ERROR_MESSAGE);
            }
            if (is_closed) {
                throw new InvalidGraphError(null, "can't get the sizes of a closed shown graph");
            }
            // The shown graph is returned only once its figure is drawn.
            return drawn_sizes as GraphSizes;
        },
        close(): void {
            if (is_replaced) {
                throw new InvalidGraphError(null, REPLACED_ERROR_MESSAGE);
            }
            if (is_closed) {
                throw new InvalidGraphError(null, "can't close a shown graph twice");
            }
            shown_graphs.delete(element);
            hide_error(element);
            stop(true);
        },
    };
    try {
        await drawn;
        free_gestures();
        report_sizes();
        const followed = follow_plotly();
        // A hidden figure is shown once it is drawn again, if it is.
        if (end_hiding !== null && followed !== null) {
            await followed;
        } else {
            void followed;
        }
    } catch (error) {
        // Another graph may have replaced this one while Plotly drew it.
        if (shown_graphs.get(element) === element_graph) {
            shown_graph.close();
        }
        throw error;
    } finally {
        end_hiding?.();
    }
    return shown_graph;
}

/**
 * Show why a graph can't be drawn, in a box in an element. A graph's `show` shows its own errors this way. A host may
 * show its own errors (e.g. of a data source) in the same box.
 *
 * The box has the title "This graph can't be drawn", then the kind of the error, then its message. The kind is an
 * invalid graph (an {@link InvalidGraphError}, whose box also shows its `path`), a font which can't be loaded (a
 * {@link FontLoadError}), or an internal error (any other error). The message is in a monospace block, which keeps its
 * line breaks, scrolls, and can be selected and copied. The box is plain DOM with inline styles. It needs neither
 * Plotly nor the page's styles. Its colors are the system colors of the user's color scheme (light or dark).
 *
 * If the element shows a graph (by a graph's `show`), the graph stays, dimmed, under a layer which holds the box.
 * The layer covers only the element. While the layer is shown, the element is positioned (`position: relative`, unless
 * it is positioned already) and isolated (`isolation: isolate`). Otherwise, the box replaces whatever the element
 * holds. Either way, the box is at most the element's size, and scrolls inside it. A box which the element shows
 * already is replaced. The next `show` in the element which succeeds removes the box, as does closing the graph under
 * it. This includes a `show` which started before this, and finishes after it: its graph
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
function client_size(element: HTMLElement): PixelSize {
    return new PixelSize({ width: element.clientWidth, height: element.clientHeight });
}

// Whether 2 sizes of a figure are the same, in each of their fields.
function are_same_sizes(sizes: GraphSizes, other_sizes: GraphSizes): boolean {
    return to_wire(sizes).json === to_wire(other_sizes).json;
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

// The keys of the arrays of a layout which hold data (the ticks of an axis or a color bar). Plotly compares them by
// identity, so a new one plots the whole figure again. Plotly doesn't write into them.
const PLOTLY_LAYOUT_DATA_ARRAYS: ReadonlySet<string> = new Set(["tickvals", "ticktext"]);

// A copy of a figure to give Plotly. Plotly writes the user's zoom and clicks on the legend into the objects it is
// given. The layout is copied whole, except its template, which every figure shares (see `plotly_figure`), and its
// arrays of data (see `PLOTLY_LAYOUT_DATA_ARRAYS`), which the copy shares. Each trace is copied with the objects it
// holds, which share their arrays (and their typed arrays) with the figure's. The configuration has the given Plotly
// toolbar (see `plotly_toolbar_config`).
function plotly_copy(figure: PlotlyFigure, plotly_toolbar: PlotlyToolbarConfig): PlotlyFigure {
    const layout_entries = Object.entries(figure.layout).map(
        ([key, value]) => [key, key === "template" ? value : copied_objects(value, true)] as const,
    );
    return {
        data: figure.data.map((trace) => copied_objects(trace, false) as PlotlyObject),
        layout: Object.fromEntries(layout_entries),
        config: { ...figure.config, ...plotly_toolbar },
        frames: [...figure.frames],
    };
}

// The configuration of the Plotly toolbar of a figure: the download button, then the host's buttons.
function plotly_toolbar_config(buttons: readonly ShownGraphButton[]): PlotlyToolbarConfig {
    return {
        modeBarButtonsToRemove: ["toImage"],
        modeBarButtonsToAdd: [
            DOWNLOAD_BUTTON,
            ...buttons.map(({ name, title, icon }) => ({
                name,
                title,
                icon: { width: icon.width, height: icon.height, path: icon.path },
                click: host_button_click(name),
            })),
        ],
    };
}

// The `click` of the host's buttons of a name (see `host_button_clicks`).
function host_button_click(name: string): (element: HTMLElement) => void {
    let click = host_button_clicks.get(name);
    if (click === undefined) {
        click = (element: HTMLElement): void => {
            shown_graphs.get(element)?.on_click_per_button.get(name)?.();
        };
        host_button_clicks.set(name, click);
    }
    return click;
}

// Show (or hide) the download menu of the graph which an element shows, under the download button which was clicked.
function click_download_button(element: HTMLElement, event: MouseEvent): void {
    const shown_graph = shown_graphs.get(element);
    if (shown_graph !== undefined && event.currentTarget instanceof Element) {
        toggle_download_menu(event.currentTarget, shown_graph.download);
    }
}

// The text of the SVG which Plotly exports of the figure an element shows, drawn again at a size.
async function exported_svg(plotly: PlotlyLibrary, element: PlotlyElement, size: PixelSize): Promise<string> {
    // Plotly draws the figure again to export it, so the draw is announced.
    announce_draw({ data: element.data });
    const url = await plotly.toImage(element, { format: "svg", width: size.width, height: size.height });
    if (!url.startsWith(SVG_DATA_URL_PREFIX)) {
        throw new Error(`Plotly gave no SVG data URL: ${url.slice(0, 40)}`); // UNTESTED
    }
    return decodeURIComponent(url.slice(SVG_DATA_URL_PREFIX.length));
}

// A copy of a value, with a copy of each object it holds. An array (but not a typed array) is copied too, with its
// elements, if `is_array_copied`, and else is shared. An array of data of a layout is always shared.
function copied_objects(value: unknown, is_array_copied: boolean): unknown {
    if (Array.isArray(value)) {
        return is_array_copied ? value.map((item: unknown) => copied_objects(item, true)) : value;
    }
    if (typeof value !== "object" || value === null || ArrayBuffer.isView(value)) {
        return value;
    }
    return Object.fromEntries(
        Object.entries(value).map(
            ([key, item]) =>
                [key, PLOTLY_LAYOUT_DATA_ARRAYS.has(key) ? item : copied_objects(item, is_array_copied)] as const,
        ),
    );
}

// The keys of the axes of a Plotly layout.
const PLOTLY_AXIS_KEY = /^[xy]axis\d*$/;

// Keep the range of each axis which the user zoomed or panned, in a figure built again for another size. Such an axis
// shows another range in Plotly's `layout` than in the `shown_layout`, and the built `layout` gets the shown range for
// it. Plotly keeps an end of the user's range only where the figure's range has the same end as before, so this keeps
// the user's range. Every other axis gets the range built for the new size.
function keep_user_ranges(layout: PlotlyObject, shown_layout: PlotlyObject, plotly_layout: PlotlyObject): void {
    for (const [axis, axis_layout] of Object.entries(layout)) {
        if (!PLOTLY_AXIS_KEY.test(axis)) {
            continue;
        }
        const shown_range = (shown_layout[axis] as PlotlyObject | undefined)?.["range"];
        const plotly_range = (plotly_layout[axis] as PlotlyObject | undefined)?.["range"];
        if (
            Array.isArray(shown_range) &&
            Array.isArray(plotly_range) &&
            (shown_range[0] !== plotly_range[0] || shown_range[1] !== plotly_range[1])
        ) {
            (axis_layout as PlotlyObject)["range"] = [...(shown_range as unknown[])];
        }
    }
}

// The positions which a zoom or a pan moves the lines of the axes drawn across the plot to (see `AxisLine`), by the
// axis, or `null` if none moves. A line stays at its value of the other axis. That value is at its fraction of the
// range which Plotly shows on the other axis (in its `plotly_layout`), along the domain of the other axis which Plotly
// computed (in its `plotly_full_layout`, if any, else in its `plotly_layout`). A value outside the range puts the line
// at the nearest edge of the plot. A line stays where it is while the other axis shows an empty range, or no range. A
// position moves only if it differs from the one in the `shown_layout` by more than a rounding error.
function moved_axis_lines(
    axis_lines: ReadonlyMap<string, AxisLine>,
    shown_layout: PlotlyObject,
    plotly_layout: PlotlyObject,
    plotly_full_layout: PlotlyObject | undefined,
): Map<string, number> | null {
    let positions: Map<string, number> | null = null;
    for (const [axis, line] of axis_lines) {
        const other_axis_layout = plotly_layout[line.other_axis] as PlotlyObject | undefined;
        const other_axis_full_layout = plotly_full_layout?.[line.other_axis] as PlotlyObject | undefined;
        const range = other_axis_layout?.["range"];
        if (!Array.isArray(range) || typeof range[0] !== "number" || typeof range[1] !== "number") {
            continue;
        }
        const [start, end] = range as unknown as readonly [number, number];
        if (start === end) {
            continue;
        }
        const [low, high] = (other_axis_full_layout?.["domain"] ??
            other_axis_layout?.["domain"] ?? [0, 1]) as readonly [number, number];
        const fraction = Math.min(Math.max((line.value - start) / (end - start), 0), 1);
        const position = low + fraction * (high - low);
        const shown_position = (shown_layout[axis] as PlotlyObject)["position"] as number;
        if (Math.abs(position - shown_position) > POSITION_TOLERANCE) {
            positions ??= new Map();
            positions.set(axis, position);
        }
    }
    return positions;
}

// The largest difference between positions of an axis line (as fractions of the plot) which is a rounding error.
const POSITION_TOLERANCE = 1e-9;

// The ranges which a zoom or a pan moves the twin axes to (see `is_twin_axis`), by the axis, or `null` if none moves.
// A twin axis shows the range which Plotly shows on the axis it overlays (in its `plotly_layout`). A twin log axis is a
// Plotly log axis, whose range is of the logs of its values, over a linear axis of these logs, so both have the same
// range. A range moves only if it differs from the one in the `shown_layout`.
function moved_twin_axes(
    shown_layout: PlotlyObject,
    plotly_layout: PlotlyObject,
): Map<string, readonly [number, number]> | null {
    let ranges: Map<string, readonly [number, number]> | null = null;
    for (const [axis, axis_layout] of Object.entries(shown_layout)) {
        if (!PLOTLY_AXIS_KEY.test(axis) || !is_twin_axis(axis_layout as PlotlyObject)) {
            continue;
        }
        // Plotly names the overlaid axis by its id (e.g. `y2` for `yaxis2`).
        const overlaid_axis = ((axis_layout as PlotlyObject)["overlaying"] as string).replace(/^([xy])/, "$1axis");
        const range = layout_axis_range(plotly_layout, overlaid_axis);
        const shown_range = layout_axis_range(shown_layout, axis);
        if (range[0] !== shown_range[0] || range[1] !== shown_range[1]) {
            ranges ??= new Map();
            ranges.set(axis, range);
        }
    }
    return ranges;
}

// The range which an axis shows in Plotly's `layout`. Plotly keeps it there, also when it computes it (autorange).
function layout_axis_range(layout: PlotlyObject, axis: string): readonly [number, number] {
    const range = (layout[axis] as PlotlyObject | undefined)?.["range"];
    if (!Array.isArray(range) || range.length !== 2 || typeof range[0] !== "number" || typeof range[1] !== "number") {
        throw new Error(`invalid range of the Plotly ${axis}: ${JSON.stringify(range)}`);
    }
    return [range[0], range[1]];
}

// The (scaled) range which an axis of a points graph shows in Plotly's `layout`, to place the labels of the points for,
// from the left (or the bottom) of the plot area to its right (or its top). The `minimum` of a reversed axis is above
// its `maximum` (see `PointLabels`). An empty range (whose ends are equal) is `null`.
function labels_range(layout: PlotlyObject, axis: string): Range | null {
    const [minimum, maximum] = layout_axis_range(layout, axis);
    return minimum === maximum ? null : { minimum, maximum };
}

// Whether some labels of points (by the indices of their annotations) have the same offsets in two lists of
// annotations (see `point_labels_annotations`).
function are_same_offsets(
    annotations: readonly PlotlyObject[],
    other_annotations: readonly PlotlyObject[],
    label_annotations: Iterable<number>,
): boolean {
    for (const annotation_index of label_annotations) {
        const annotation = annotations[annotation_index] as PlotlyObject;
        const other_annotation = other_annotations[annotation_index] as PlotlyObject;
        for (const field of ["ax", "ay", "xshift", "yshift"]) {
            if (annotation[field] !== other_annotation[field]) {
                return false;
            }
        }
    }
    return true;
}

// The CSS selector of the drag boxes which Plotly draws to drag the middle or an end of an axis.
const AXIS_DRAG_BOXES_SELECTOR = ".nsdrag, .ndrag, .sdrag, .ewdrag, .wdrag, .edrag";

// The CSS selector of the drag boxes which Plotly draws at the corners of a subplot. Each drags an end of both its
// axes.
const SUBPLOT_CORNERS_SELECTOR = ".nwdrag, .nedrag, .swdrag, .sedrag";

// A subplot which Plotly computed (internal to Plotly): its axes, as Plotly computed them, and the name of the subplot
// it is drawn over, if it is of an axis which overlays another (else `undefined`).
interface PlotlySubplot {
    readonly xaxis: PlotlyObject;
    readonly yaxis: PlotlyObject;
    readonly mainplot: string | undefined;
}

// Let the drags which start inside the plot area of a subplot zoom, pan or select there, also over the drag box
// of an axis inside it, and let no drag box of a subplot take the drags of another's. This is a workaround of Plotly,
// which has no option for it, so it relies on the classes of the parts which Plotly draws, and on the subplots which
// Plotly computed. The drag boxes of each subplot are in a `.draglayer > g`, whose class is the subplot's name (e.g.
// `xy2`).
//
// Plotly puts the drag box of an axis beside the axis' line, also when the line is inside the plot area (e.g. at the
// other axis' zero), so a drag which starts on the drag box drags only that axis. Each drag box of an axis of a subplot
// which overlaps the subplot's plot area (its `.nsewdrag`) by more than a pixel in both directions takes no events of
// the mouse. Every other drag box of an axis takes them as Plotly sets.
//
// The corners of a subplot which shares an axis with another subplot (e.g. a dendrogram and its heatmap) take no events
// of the mouse. Such a corner only drags an end of each of its axes, which their own drag boxes do too. Plotly puts it
// beside the plot area, where it may lie over a drag box of the other subplot, and take its drags. The corners of every
// other subplot take the events as Plotly sets. The subplot of an axis which overlays another has no corners, and
// shares no axis here.
//
// Every drag box of the subplot of a twin axis (see `is_twin_axis`) takes no events of the mouse. Its drag boxes lie
// over those of the axis it overlays, and would drag the twin alone. A drag there drags the axis it overlays, which the
// twin follows (see `moved_twin_axes`).
//
// A drag box which Plotly disabled (it has no handler of a press of the mouse, and takes no events of the mouse), since
// its axes have a fixed range, stays as it is.
function disable_overlapping_drag_boxes(element: HTMLElement): void {
    const subplots = plotly_subplots(element as PlotlyElement);
    const main_subplots = [...subplots.values()].filter((subplot) => subplot.mainplot === undefined);
    for (const subplot_drag_boxes of element.querySelectorAll(".draglayer > g")) {
        const name = subplot_drag_boxes.getAttribute("class") ?? "";
        const subplot = subplots.get(name);
        if (subplot === undefined) {
            throw new Error(`no Plotly subplot of the drag boxes of: ${name}`);
        }
        if (subplot.mainplot !== undefined && (is_twin_axis(subplot.xaxis) || is_twin_axis(subplot.yaxis))) {
            for (const drag_box of subplot_drag_boxes.querySelectorAll<SVGElement>(".drag")) {
                if (drag_box.onmousedown !== null) {
                    drag_box.style.pointerEvents = "none";
                }
            }
            continue;
        }
        const plot_area = subplot_drag_boxes.querySelector(".nsewdrag")?.getBoundingClientRect();
        for (const axis_drag_box of subplot_drag_boxes.querySelectorAll<SVGElement>(AXIS_DRAG_BOXES_SELECTOR)) {
            if (axis_drag_box.onmousedown === null) {
                continue;
            }
            const box = axis_drag_box.getBoundingClientRect();
            const is_inside =
                plot_area !== undefined &&
                Math.min(box.right, plot_area.right) - Math.max(box.left, plot_area.left) > 1 &&
                Math.min(box.bottom, plot_area.bottom) - Math.max(box.top, plot_area.top) > 1;
            axis_drag_box.style.pointerEvents = is_inside ? "none" : "";
        }
        const is_sharing_axis = main_subplots.some(
            (other) => other !== subplot && (other.xaxis === subplot.xaxis || other.yaxis === subplot.yaxis),
        );
        for (const corner of subplot_drag_boxes.querySelectorAll<SVGElement>(SUBPLOT_CORNERS_SELECTOR)) {
            if (corner.onmousedown !== null) {
                corner.style.pointerEvents = is_sharing_axis ? "none" : "";
            }
        }
    }
}

// The subplots which Plotly computed for the figure it drew in an element (internal to Plotly), by their names. None if
// it computed none.
function plotly_subplots(element: PlotlyElement): ReadonlyMap<string, PlotlySubplot> {
    const plots = (element._fullLayout?.["_plots"] ?? {}) as Readonly<Record<string, PlotlySubplot>>;
    return new Map(Object.entries(plots));
}

// Whether an axis of a Plotly layout (as built, or as Plotly computed it) is a twin: it is drawn over another axis,
// with ticks of its own (see `set_layout_twin_log_axis`). An axis which also matches the axis it overlays (e.g. the
// names on the far side of a heatmap) moves with it, so it isn't a twin.
function is_twin_axis(axis: PlotlyObject): boolean {
    return typeof axis["overlaying"] === "string" && axis["matches"] === undefined;
}

// The selection of a Plotly selected event in a points graph, in the units of its `x` and `y` data, or null if the
// user cleared the selection. The limits of a box are in order, also on a reversed axis.
function event_selection(event: PlotlySelectedEvent | undefined, graph: PointsGraph): SelectionData | null {
    const { range, lassoPoints: lasso_points } = event ?? {};
    const coordinates = range ?? lasso_points;
    if (coordinates === undefined) {
        return null;
    }
    const plotly_xs = coordinates["x"];
    const plotly_ys = coordinates["y"];
    if (plotly_xs === undefined || plotly_ys === undefined) {
        throw new Error(`Plotly selected in other axes than x and y: ${JSON.stringify(event)}`); // UNTESTED
    }
    const x_scale = graph.configuration.x_axis.scale;
    const y_scale = graph.configuration.y_axis.scale;
    const xs = plotly_xs.map((x) => axis_data_value(x_scale, x));
    const ys = plotly_ys.map((y) => axis_data_value(y_scale, y));
    if (range !== undefined) {
        return new SelectionData({
            box: new Box({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }),
        });
    }
    return new SelectionData({ polygon: xs.map((x, index) => new Point({ x, y: ys[index] as number })) });
}

// The class of the layer of the hover labels which `show_hover_label` draws.
const HOVER_LAYER_CLASS = "somegraphs-hoverlayer";

// The layer of the hover labels which `show_hover_label` draws in the figure Plotly drew in an element. It follows
// Plotly's own `g.hoverlayer`, and is added the first time after each fresh draw. At each move of the mouse, Plotly
// removes from its own layer every label but its own (`createHoverText` in its `hover.js`), and it emits `plotly_hover`
// only when the hovered points change. So a label in Plotly's layer would vanish while the mouse moves on its point.
function hover_layer(element: HTMLElement): Element {
    const plotly_layer = plotly_part(element, "g.hoverlayer");
    const next_layer = plotly_layer.nextElementSibling;
    if (next_layer !== null && next_layer.classList.contains(HOVER_LAYER_CLASS)) {
        return next_layer;
    }
    const layer = plotly_layer.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.classList.add(HOVER_LAYER_CLASS);
    plotly_layer.after(layer);
    return layer;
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
