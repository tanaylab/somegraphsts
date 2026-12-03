// Showing a graph in a page: drawing its figure with Plotly at the size of an element, drawing it again whenever the
// element is resized, and showing the hover of a heatmap's cell.

import { HeatmapGraph, type HeatmapGraphPlacement } from "../schema/types.ts";
import type { PlotlyFigure, PlotlyObject, Size } from "./common.ts";
import { type DrawnGraph, graph_to_figure, type GraphToFigureOptions } from "./graphs.ts";
import { heatmap_cell_hover } from "./heatmaps.ts";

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
     * Draw a figure in an element which shows a figure already, changing only what differs.
     *
     * @param element The element.
     * @param figure The figure.
     * @returns When the figure is drawn.
     */
    react(element: HTMLElement, figure: PlotlyFigure): Promise<unknown>;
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
    /** The placement of the rows and the columns of a heatmap graph (see {@link GraphToFigureOptions}). */
    placement?: HeatmapGraphPlacement;
    /** The plotly.js which draws the figure. By default, the global `Plotly`. */
    plotly?: PlotlyLibrary;
}

/** A graph which {@link show_graph} shows in an element. */
export interface ShownGraph {
    /** Stop showing the graph: stop watching the element's size and the hovers, and remove the figure. */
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

// A point of a Plotly hover event: its index in its trace (a row and a column for a heatmap), the box it covers in
// pixels (offset by the element's position, see `show_hover_label`), and its trace with Plotly's defaults.
interface PlotlyHoverPoint {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly pointNumber: unknown;
    readonly bbox: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    readonly fullData: { readonly hoverlabel: PlotlyHoverLabel };
}

// A Plotly hover event.
interface PlotlyHoverEvent {
    readonly points: readonly PlotlyHoverPoint[];
}

// An element which Plotly drew a figure in: Plotly makes it an emitter of its events.
interface PlotlyElement extends HTMLElement {
    on(event_name: string, handler: (event: PlotlyHoverEvent) => void): void;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    removeListener(event_name: string, handler: (event: PlotlyHoverEvent) => void): void;
}

/**
 * Show a graph in an element of a page, with Plotly. Each dimension which the graph's configuration leaves free (it
 * gives neither its `size` nor its `data_size`) is of the element's client size (inside its borders), but never less
 * than the graph needs (see the `size` of {@link GraphToFigureOptions}). A dimension which the configuration gives
 * keeps its size. The element may hold nothing else.
 *
 * The figure is drawn again whenever the element's client size changes, at most once per animation frame.
 *
 * Plotly draws no hover label for the cells of a heatmap graph. Instead, the hover of the hovered cell (see
 * `heatmap_cell_hover`) is shown in a label which Plotly draws itself, as it would draw it for the cell. A cell
 * without a hover shows no label.
 *
 * @param element The element.
 * @param graph The graph.
 * @param options The options: the placement of a heatmap graph, and the plotly.js to draw with.
 * @returns The shown graph, to close when it is no longer shown.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function show_graph(element: HTMLElement, graph: DrawnGraph, options: ShowGraphOptions = {}): ShownGraph {
    const plotly = options.plotly ?? global_plotly();
    const placement = options.placement;
    const figure_options: GraphToFigureOptions = placement === undefined ? {} : { placement };
    let shown_size = client_size(element);
    void plotly.newPlot(element, graph_to_figure(graph, { ...figure_options, size: shown_size }));
    const plotly_element = element as PlotlyElement;

    const is_heatmap = graph instanceof HeatmapGraph;
    const hide_cell_hover = (): void => {
        if (is_heatmap) {
            plotly.Fx.loneUnhover(hover_layer(element));
        }
    };
    const handlers: (readonly [string, (event: PlotlyHoverEvent) => void])[] = [];
    if (graph instanceof HeatmapGraph) {
        // Drawing the figure required the placement.
        const heatmap_placement = placement as HeatmapGraphPlacement;
        const show_cell_hover = (event: PlotlyHoverEvent): void => {
            hide_cell_hover();
            const point = event.points[0];
            const position = point?.pointNumber;
            if (point === undefined || !Array.isArray(position) || position.length !== 2) {
                throw new Error("a hover of a heatmap graph which isn't of one cell");
            }
            const [row_index, column_index] = position as [number, number];
            const text = heatmap_cell_hover(graph, heatmap_placement, row_index, column_index);
            if (text !== "") {
                show_hover_label(plotly, plotly_element, point, text);
            }
        };
        handlers.push(["plotly_hover", show_cell_hover], ["plotly_unhover", hide_cell_hover]);
    }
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
            hide_cell_hover();
            void plotly.react(element, graph_to_figure(graph, { ...figure_options, size }));
        }
    };
    const observer = new ResizeObserver(() => {
        frame_request ??= requestAnimationFrame(draw_resized);
    });
    observer.observe(element);

    let is_closed = false;
    return {
        close(): void {
            if (is_closed) {
                throw new Error("can't close a shown graph twice");
            }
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
        },
    };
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

// Show the `text` of a hovered `point` in a label which Plotly draws as it would draw its own label for the point: in
// the box the point covers, with the colors and the font of the point's trace. The event's box is offset by the
// element's position (Plotly adds its `offsetLeft` and `clientLeft`, and its `offsetTop` and `clientTop`), which the
// label's box isn't.
function show_hover_label(plotly: PlotlyLibrary, element: HTMLElement, point: PlotlyHoverPoint, text: string): void {
    const left = element.offsetLeft + element.clientLeft;
    const top = element.offsetTop + element.clientTop;
    const label = point.fullData.hoverlabel;
    plotly.Fx.loneHover(
        {
            x0: point.bbox.x0 - left,
            x1: point.bbox.x1 - left,
            y0: point.bbox.y0 - top,
            y1: point.bbox.y1 - top,
            text,
            color: label.bgcolor,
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
