// What TS gives for the parity fixtures (see `parity_fixtures.ts`): the figure of each graph with its sizes and the
// hover texts of its points, the placement of each heatmap, and the error of each invalid graph. `make parity_fixture`
// records them in the files of the fixtures (see `scripts/record_parity_fixture.ts`), and the parity tests compare them
// with these files.

import "./plotly_globals.ts";

import type { PlotlyFigure, TraceHover } from "../src/render/common.ts";
import {
    type DrawnGraph,
    graph_to_figure,
    graph_to_labeled_figure,
    type GraphToFigureOptions,
    validate_graph,
} from "../src/render/graphs.ts";
import { HeatmapGraph, PixelSize } from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { json_figure, json_sizes } from "./figure_comparison.ts";
import { entries_order_placement, read_graph_placement } from "./parity_fixtures.ts";
import { bundle_lato } from "./text_measurer.ts";

/**
 * The fixtures which are drawn at a given size, though their configuration leaves it free: Plotly's default size. A
 * same-scale graph with both ranges given fits its data to a known size.
 */
export const DRAWN_SIZES: Readonly<Record<string, PixelSize>> = {
    "points.same_scale.page": new PixelSize({ width: 700, height: 450 }),
};

/** What TS draws for the fixture of a graph. */
export interface ParityDrawing {
    /** The figure, as TS draws it. */
    readonly plotly_figure: PlotlyFigure;
    /** The figure, as JSON holds it (see `json_figure`). */
    readonly figure: unknown;
    /** The sizes of the figure, as JSON holds them (see `json_sizes`). */
    readonly sizes: unknown;
    /** The hover text of each point of each trace whose hovers the page builds, by the trace's index. */
    readonly hovers: Readonly<Record<string, readonly string[]>>;
}

/**
 * Draw the fixture of a graph. A heatmap is drawn with the placement of its fixture.
 *
 * @param name The name of the fixture.
 * @param graph The graph of the fixture.
 * @returns What TS draws.
 */
export function parity_drawing(name: string, graph: DrawnGraph): ParityDrawing {
    bundle_lato(graph);
    const drawn_size = DRAWN_SIZES[name];
    const options: GraphToFigureOptions = {
        ...(graph instanceof HeatmapGraph ? { placement: read_graph_placement(name) } : {}),
        ...(drawn_size === undefined ? {} : { size: drawn_size }),
    };
    const hover_per_trace = new Map<number, TraceHover>();
    const { figure, sizes } = graph_to_labeled_figure(graph, options, null, hover_per_trace);
    return {
        plotly_figure: figure,
        figure: json_figure(figure),
        sizes: json_sizes(sizes),
        hovers: hover_texts(figure, hover_per_trace),
    };
}

// The hover text of each point of each trace whose hovers the page builds, by the trace's index. The cells of a heatmap
// are left out, since their hovers are by row and column.
function hover_texts(
    figure: PlotlyFigure,
    hover_per_trace: ReadonlyMap<number, TraceHover>,
): Record<string, readonly string[]> {
    return Object.fromEntries(
        Array.from(hover_per_trace)
            .filter(([trace_index]) => figure.data[trace_index]?.["type"] !== "heatmap")
            .map(([trace_index, trace_hover]) => [
                String(trace_index),
                Array.from(
                    { length: n_trace_points(figure, trace_index) },
                    (_value, point_index) => trace_hover(point_index).text,
                ),
            ]),
    );
}

// The number of points of a trace: the length of its `x`, or of its `y` if it has no `x`.
function n_trace_points(figure: PlotlyFigure, trace_index: number): number {
    const trace = figure.data[trace_index];
    const values = trace?.["x"] ?? trace?.["y"];
    if (!Array.isArray(values) && !ArrayBuffer.isView(values)) {
        throw new Error(`no points in the trace ${String(trace_index)}`);
    }
    return (values as ArrayLike<unknown>).length;
}

/** The error which TS gives for an invalid graph. */
export interface ParityError {
    /** The function which throws it: `validate`, or `graph_to_figure` when the graph is valid but can't be drawn. */
    readonly thrown_by: "validate" | "graph_to_figure";
    /** The message of the error. */
    readonly message: string;
    /** Where the problem is in the graph, or `null` if it isn't at a place in the graph (see `InvalidGraphError`). */
    readonly path: string | null;
}

/**
 * The error which TS gives for the fixture of an invalid graph. A heatmap which is valid is drawn with each side in
 * the order of its entries (see `entries_order_placement`).
 *
 * @param name The name of the fixture.
 * @param graph The graph of the fixture.
 * @returns The error.
 * @throws {Error} If TS accepts the graph.
 */
export function parity_error(name: string, graph: DrawnGraph): ParityError {
    bundle_lato(graph);
    const validation_error = thrown_error(() => {
        validate_graph(graph);
    });
    if (validation_error !== null) {
        return { thrown_by: "validate", ...validation_error };
    }
    const options: GraphToFigureOptions =
        graph instanceof HeatmapGraph ? { placement: entries_order_placement(graph) } : {};
    const drawing_error = thrown_error(() => graph_to_figure(graph, options));
    if (drawing_error !== null) {
        return { thrown_by: "graph_to_figure", ...drawing_error };
    }
    throw new Error(`TS accepts the invalid graph of the fixture ${name}`);
}

// The message and the path of the `InvalidGraphError` which an action throws, or `null` if it throws none.
function thrown_error(action: () => unknown): { readonly message: string; readonly path: string | null } | null {
    try {
        action();
    } catch (error) {
        if (error instanceof InvalidGraphError) {
            return { message: error.message, path: error.path };
        }
        throw error;
    }
    return null;
}
