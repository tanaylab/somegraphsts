// The graphs of every kind which is drawn: validating a graph, and drawing it as a Plotly figure, by its kind.

import type { CompileOptions } from "../graph_operations.ts";
import { write_key } from "../schema/keys.ts";
import {
    type AbstractGraphConfiguration,
    AxisConfiguration,
    BarsGraph,
    DistributionGraph,
    DistributionsGraph,
    HeatmapGraph,
    type HeatmapGraphPlacement,
    LineGraph,
    LinesGraph,
    MaybePixelSize,
    type MaybePixelSizeOptions,
    PixelSize,
    PointsGraph,
    SeriesBarsGraph,
    type ValuesOrientation,
} from "../schema/types.ts";
import { InvalidGraphError, location, type NumberArray } from "../schema_support.ts";
import { any_bars_graph_to_figure, bars_axis_facts, validate_any_bars_graph } from "./bars.ts";
import { figure_with_fonts, used_fonts } from "./bundled_fonts.ts";
import {
    type AxisFacts,
    irrelevant_axis_field_reason,
    type LaidOutFigure,
    type PathOptions,
    PLOTLY_DEFAULT_HEIGHT,
    PLOTLY_DEFAULT_WIDTH,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    type TraceHover,
} from "./common.ts";
import {
    any_distribution_graph_to_figure,
    distributions_axis_facts,
    validate_any_distribution_graph,
} from "./distributions.ts";
import { place_heatmap } from "./heatmap_placement.ts";
import { heatmap_graph_to_figure, validate_heatmap_graph } from "./heatmaps.ts";
import { KeyBuilder, type KeyScalar } from "./keys.ts";
import { figure_with_kind, GraphFigure } from "./results.ts";
import {
    type AxisLine,
    type PointLabels,
    SCATTERS_AXIS_FACTS,
    scatters_graph_to_figure,
    validate_scatters_graph,
} from "./scatters.ts";

/** A graph of a kind which is drawn. */
export type DrawnGraph =
    | PointsGraph
    | LineGraph
    | LinesGraph
    | BarsGraph
    | SeriesBarsGraph
    | DistributionGraph
    | DistributionsGraph
    | HeatmapGraph;

/** The options of {@link graph_to_figure}. */
export interface GraphToFigureOptions {
    /**
     * The placement of the rows and the columns of a heatmap graph: the order of each side's entries, and the tree they
     * were placed by (if any), e.g. as {@link place_heatmap} computes it. A heatmap graph requires it, and any other
     * graph rejects it.
     */
    placement?: HeatmapGraphPlacement;
    /**
     * The size in whole pixels of the figure along each dimension which the graph's configuration leaves free (it
     * gives neither its `size` nor its `data_size`), instead of Plotly's default size. As with the default size, the
     * figure is grown if needed to fit the graph. The figure's layout then states its width and its height.
     */
    size?: PixelSize;
}

/**
 * Validate a graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_graph(graph: DrawnGraph): void {
    if (graph instanceof PointsGraph || graph instanceof LineGraph || graph instanceof LinesGraph) {
        validate_scatters_graph(graph);
    } else if (graph instanceof BarsGraph || graph instanceof SeriesBarsGraph) {
        validate_any_bars_graph(graph);
    } else if (graph instanceof DistributionGraph || graph instanceof DistributionsGraph) {
        validate_any_distribution_graph(graph);
    } else if (graph instanceof HeatmapGraph) {
        validate_heatmap_graph(graph);
    } else {
        throw not_drawn_graph_error();
    }
}

// The error for a value which isn't a graph of a kind which is drawn.
function not_drawn_graph_error(): InvalidGraphError {
    return new InvalidGraphError(
        null,
        "not a PointsGraph, LineGraph, LinesGraph, BarsGraph, SeriesBarsGraph, DistributionGraph, DistributionsGraph " +
            "or HeatmapGraph",
    );
}

/**
 * Whether a graph draws the field at the `path` (e.g., `"density_axis.ticks_font.size"`) of its configuration.
 * Specifying a field which isn't relevant is an error. Only the leaf fields of the axes are checked; any other field is
 * relevant.
 *
 * Each kind of graph says, for each of its axes, whether it has a title, whether it has ticks, whether it is numeric,
 * and whether it is positioned. The `scale` fields are relevant for a numeric axis. So are its `show_grid`, and its
 * `grid_color` if the `show_grid` is set. The `show_ticks` is relevant for an axis with ticks. If it is set, so are the
 * `ticks_angle` and the `ticks_font`, and the `scale.ticks_digits` of a numeric axis. The `position` and
 * `position_value` are relevant for a positioned axis. The `title` and `title_font` are relevant for an axis with a
 * title.
 *
 * @param configuration The configuration of the graph.
 * @param options The options: the path of the field.
 * @returns Whether the graph draws the field.
 * @throws {InvalidGraphError} If the `path` is in an axis, but isn't a leaf field of the axis.
 */
export function is_relevant_field(configuration: AbstractGraphConfiguration, options: PathOptions): boolean {
    const [axis_field = "", ...axis_path_fields] = options.path.split(".");
    const axis = (configuration as unknown as Record<string, unknown>)[axis_field];
    if (axis_path_fields.length === 0 || !(axis instanceof AxisConfiguration)) {
        return true;
    }
    const facts = axis_facts(configuration, axis_field);
    return irrelevant_axis_field_reason(axis_field, axis, axis_path_fields.join("."), facts) === null;
}

// What the graph of a `configuration` draws of the axis at its `axis_field`.
function axis_facts(configuration: AbstractGraphConfiguration, axis_field: string): AxisFacts {
    switch (configuration.kind) {
        case "PointsGraphConfiguration":
        case "LineGraphConfiguration":
        case "LinesGraphConfiguration":
            return SCATTERS_AXIS_FACTS;
        case "BarsGraphConfiguration":
        case "SeriesBarsGraphConfiguration":
            return bars_axis_facts(axis_field);
        case "DistributionGraphConfiguration":
        case "DistributionsGraphConfiguration":
            return distributions_axis_facts(configuration, axis_field);
        case "HeatmapGraphConfiguration":
            throw new Error(`internal error: no ${axis_field} in a heatmap graph`); // ONLY SEEMS TESTED
    }
}

/**
 * The Plotly figure of a graph, after validating it, with its sizes. "The figure" in the usage page says what it holds.
 *
 * @param graph The graph.
 * @param options The options: the placement of a heatmap graph, and the size of the figure's free dimensions.
 * @returns The figure, with its sizes and the graph's kind.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function graph_to_figure(graph: DrawnGraph, options: GraphToFigureOptions = {}): GraphFigure {
    const { figure, sizes } = graph_to_labeled_figure(graph, options, null, new Map());
    return new GraphFigure({ figure, sizes, graph_kind: graph.kind });
}

/**
 * Compile a graph to its Plotly figure, as a graph's `compile` does (see {@link graph_to_figure}). A heatmap graph is
 * placed first (see {@link place_heatmap}). The generated graph classes call it. A graph is known by its `kind`. The
 * figure's `layout.meta` lists the fonts which it bundles and uses (see `figure_with_fonts`), so rendering it loads
 * them. It also holds the graph's kind (see `figure_with_kind`).
 *
 * @param graph The graph.
 * @param options The options: the size of the figure's free dimensions.
 * @returns The figure, with its sizes and the graph's kind.
 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
 * graph's configuration fixes.
 */
export async function compile_graph(graph: { readonly kind: string }, options: CompileOptions): Promise<GraphFigure> {
    const drawn_graph = graph as unknown as DrawnGraph;
    const figure_options: GraphToFigureOptions = {};
    const free_size = compile_free_size(drawn_graph, options.size ?? {});
    if (free_size !== null) {
        figure_options.size = free_size;
    }
    if (drawn_graph instanceof HeatmapGraph) {
        figure_options.placement = await place_heatmap(drawn_graph);
    }
    const { figure, sizes, graph_kind } = graph_to_figure(drawn_graph, figure_options);
    const figure_with_meta = figure_with_kind(figure_with_fonts(figure, used_fonts(drawn_graph)), graph_kind);
    return new GraphFigure({ figure: figure_with_meta, sizes, graph_kind });
}

/**
 * The size of the free dimensions of a graph's figure, given the size of a compile or a render. A length left out is
 * Plotly's default.
 *
 * @param graph The graph.
 * @param size The size of the call.
 * @returns The size, or `null` if the call gives neither length.
 * @throws {InvalidGraphError} If a given length is for a dimension which the configuration fixes, by its `size` or its
 * `data_size`.
 */
export function compile_free_size(graph: DrawnGraph, size: MaybePixelSize | MaybePixelSizeOptions): PixelSize | null {
    const given = size instanceof MaybePixelSize ? size : new MaybePixelSize(size);
    const figure = graph.configuration.figure;
    for (const dimension of ["width", "height"] as const) {
        const length = given[dimension];
        if (length !== null) {
            for (const field of ["size", "data_size"] as const) {
                const fixed = figure[field][dimension];
                if (fixed !== null) {
                    const where = ["configuration", "figure", field, dimension];
                    throw new InvalidGraphError(
                        where,
                        `can't specify the ${dimension} of the size: ${String(length)}\n` +
                            `for ${location(where)}: ${String(fixed)}`,
                    );
                }
            }
        }
    }
    if (given.width === null && given.height === null) {
        return null;
    }
    return new PixelSize({
        width: given.width ?? PLOTLY_DEFAULT_WIDTH,
        height: given.height ?? PLOTLY_DEFAULT_HEIGHT,
    });
}

/**
 * Fail if the size of a call gives a length, since what the call makes lays out the graph at each size it is shown
 * at: an HTML page, or a graph shown in an element.
 *
 * @param size The size of the call.
 * @param call What the call makes, as the message names it (e.g. `an HTML render`).
 * @param reason Why it takes no length, as the message gives it.
 * @throws {InvalidGraphError} If the size gives a width or a height.
 */
export function refuse_any_size(size: MaybePixelSize | MaybePixelSizeOptions, call: string, reason: string): void {
    const given = size instanceof MaybePixelSize ? size : new MaybePixelSize(size);
    for (const dimension of ["width", "height"] as const) {
        const length = given[dimension];
        if (length !== null) {
            throw new InvalidGraphError(
                [],
                `can't specify the ${dimension} of the size of ${call}: ${String(length)}\n(${reason})`,
            );
        }
    }
}

/**
 * The Plotly figure of a graph, after validating it, with its sizes (see {@link graph_to_figure}), with the labels of
 * its points placed for the ranges which its axes show. It also gives the placement and the trace of the point of each
 * label, and the hover of each trace with hovers.
 *
 * @param graph The graph.
 * @param options The options: the placement of a heatmap graph, and the size of the figure's free dimensions.
 * @param labels If given, the labels of the points of a points graph: the ranges to place them for, and their last
 * placement, which the figure reuses if it is for the same data area. It gets their placement, and the trace of each.
 * Other graphs have no labels of points.
 * @param hover_per_trace Gets the hover of each trace with hovers, by the trace's (0-based) index. A trace without
 * hovers has no entry.
 * @param axis_lines If given, gets the line of each axis of a scatter graph which is drawn across the plot, by the axis
 * (e.g. `xaxis`). Other graphs have no such lines.
 * @returns The figure, with its sizes.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function graph_to_labeled_figure(
    graph: DrawnGraph,
    options: GraphToFigureOptions,
    labels: PointLabels | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null = null,
): LaidOutFigure {
    const graph_figure = kind_figure(graph, options, labels, hover_per_trace, axis_lines);
    const figure = graph_figure.figure;
    figure.layout["uirevision"] = figure_uirevision(graph, figure.layout, graph_figure.uirevision_range_per_axis);
    figure.layout["datarevision"] = figure_datarevision(figure);
    return graph_figure;
}

// The Plotly figure of a graph by its kind, with its sizes (see `graph_to_labeled_figure`), without its `uirevision`
// and its `datarevision`.
function kind_figure(
    graph: DrawnGraph,
    options: GraphToFigureOptions,
    labels: PointLabels | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null,
): LaidOutFigure {
    const placement = options.placement;
    const free_size = options.size ?? null;
    if (free_size !== null) {
        validate_free_size(free_size);
    }
    if (graph instanceof HeatmapGraph) {
        if (placement === undefined) {
            throw new Error("can't draw a HeatmapGraph without its placement");
        }
        return heatmap_graph_to_figure(graph, placement, free_size, hover_per_trace);
    }
    if (placement !== undefined) {
        throw new Error("can't draw a graph with a placement, unless it is a HeatmapGraph");
    }
    if (graph instanceof PointsGraph || graph instanceof LineGraph || graph instanceof LinesGraph) {
        return scatters_graph_to_figure(graph, free_size, labels, hover_per_trace, axis_lines);
    } else if (graph instanceof BarsGraph || graph instanceof SeriesBarsGraph) {
        return any_bars_graph_to_figure(graph, free_size, hover_per_trace);
    } else if (graph instanceof DistributionGraph || graph instanceof DistributionsGraph) {
        return any_distribution_graph_to_figure(graph, free_size, hover_per_trace);
    }
    throw not_drawn_graph_error();
}

// The keys of the axes of a Plotly layout.
const PLOTLY_AXIS_KEY = /^[xy]axis\d*$/;

// The `uirevision` of the figure of a valid graph, given its layout: the hex of a key of its kind, the scale
// configuration of each of its axes, the orientation of its values (if it has one), its whole data, and the `range` and
// the `autorange` of each axis of the layout, in the order of the layout's keys. An axis in the `range_per_axis` (if
// any) has that range instead of the layout's. Plotly keeps the user's zoom and hidden traces while the `uirevision`
// stays the same.
function figure_uirevision(
    graph: DrawnGraph,
    layout: PlotlyObject,
    range_per_axis: ReadonlyMap<string, Range> | undefined,
): string {
    let axes: readonly AxisConfiguration[];
    let values_orientation: ValuesOrientation | null = null;
    if (graph instanceof PointsGraph || graph instanceof LineGraph || graph instanceof LinesGraph) {
        axes = [graph.configuration.x_axis, graph.configuration.y_axis];
    } else if (graph instanceof BarsGraph || graph instanceof SeriesBarsGraph) {
        axes = [graph.configuration.value_axis, graph.configuration.bar_axis];
        values_orientation = graph.configuration.values_orientation;
    } else if (graph instanceof DistributionGraph) {
        axes = [graph.configuration.value_axis, graph.configuration.density_axis];
        values_orientation = graph.configuration.distribution.values_orientation;
    } else if (graph instanceof DistributionsGraph) {
        axes = [graph.configuration.value_axis, graph.configuration.density_axis, graph.configuration.series_axis];
        values_orientation = graph.configuration.distribution.values_orientation;
    } else {
        axes = [];
    }
    const builder = new KeyBuilder();
    builder.string(graph.kind);
    for (const axis of axes) {
        write_key(axis.scale, builder);
    }
    builder.string(values_orientation);
    write_key(graph.data, builder);
    const axes_keys = Object.keys(layout).filter((key) => PLOTLY_AXIS_KEY.test(key));
    builder.list(axes_keys.length);
    for (const axis_key of axes_keys) {
        const axis_layout = layout[axis_key] as PlotlyObject;
        const given_range = range_per_axis?.get(axis_key);
        const range =
            given_range === undefined
                ? ((axis_layout["range"] ?? null) as readonly (number | null)[] | null)
                : [given_range.minimum, given_range.maximum];
        builder.string(axis_key);
        builder.list(range === null ? null : range.length);
        for (const end of range ?? []) {
            builder.number(end);
        }
        builder.boolean((axis_layout["autorange"] ?? null) as boolean | null);
    }
    return builder.hex();
}

/**
 * The `datarevision` of a Plotly figure: the hex of a key of every array of scalars and every typed array in its traces
 * and its layout, each with its path. An array which holds objects or arrays (e.g. the annotations of the layout, or
 * the rows of the `z` of a heatmap) is walked into, rather than hashed whole. So the `datarevision` changes with the
 * contents of any of these arrays, and only with them. Moving a label changes only an offset of its annotation, which
 * keeps the `datarevision`. Plotly computes the data of the figure again only when its `datarevision` changes, and
 * otherwise ignores which arrays are new.
 *
 * The `range` of each axis of the layout is left out. Plotly compares a range by its values, and draws a new one
 * without computing the data again. So a range which follows the figure's size (see `AxisConfiguration`) keeps the
 * `datarevision`.
 *
 * @param figure The figure.
 * @returns The `datarevision`.
 * @throws {Error} If an array of the figure holds a value which is neither a scalar nor an object.
 */
export function figure_datarevision(figure: PlotlyFigure): string {
    const builder = new KeyBuilder();
    write_figure_arrays(builder, "data", figure.data);
    for (const [key, value] of Object.entries(figure.layout)) {
        const kept_value = PLOTLY_AXIS_KEY.test(key) ? { ...(value as PlotlyObject), range: undefined } : value;
        write_figure_arrays(builder, `layout.${key}`, kept_value);
    }
    return builder.hex();
}

// Write each array of scalars and each typed array which a value of a figure at a path holds to a key, after its path.
// An array which holds an object or an array is walked into: each object or array it holds is written by its own path,
// and so is each scalar.
function write_figure_arrays(builder: KeyBuilder, path: string, value: unknown): void {
    if (ArrayBuffer.isView(value)) {
        builder.string(path);
        builder.array(value as NumberArray);
    } else if (Array.isArray(value)) {
        const items = value as readonly unknown[];
        if (items.some((item) => typeof item === "object" && item !== null)) {
            items.forEach((item, index) => {
                const item_path = `${path}[${String(index)}]`;
                if (typeof item === "object" && item !== null) {
                    write_figure_arrays(builder, item_path, item);
                } else {
                    builder.string(item_path);
                    builder.scalar(item);
                }
            });
        } else {
            builder.string(path);
            builder.scalars(items as readonly KeyScalar[]);
        }
    } else if (typeof value === "object" && value !== null) {
        for (const [key, item] of Object.entries(value)) {
            write_figure_arrays(builder, `${path}.${key}`, item);
        }
    }
}

/**
 * The annotations of the figure of a points graph, with the labels of its points placed for the ranges which its axes
 * show (see {@link graph_to_labeled_figure}). They are copies of the annotations which Plotly shows. Each label gets
 * the offsets of its new placement: its `ax` and `ay` if it has a line, or else its `xshift` and `yshift`. Every other
 * attribute of a label is kept, and so is every other annotation.
 *
 * @param graph The graph, a points graph with labels.
 * @param options The options: the size of the figure's free dimensions.
 * @param labels The labels: the ranges to place them for, and their last placement. It gets their placement.
 * @param shown_annotations The annotations which Plotly shows.
 * @returns The annotations.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function point_labels_annotations(
    graph: DrawnGraph,
    options: GraphToFigureOptions,
    labels: PointLabels,
    shown_annotations: readonly PlotlyObject[],
): PlotlyObject[] {
    const layout = kind_figure(graph, options, labels, new Map(), null).figure.layout;
    if (labels.trace_per_label_annotation.size === 0) {
        throw new Error("internal error: the offsets of the labels of a graph without labels of points"); // UNTESTED
    }
    const placed_annotations = layout["annotations"] as readonly PlotlyObject[];
    if (placed_annotations.length !== shown_annotations.length) {
        throw new Error("internal error: the shown figure has another number of annotations"); // UNTESTED
    }
    const annotations = [...shown_annotations];
    for (const annotation_index of labels.trace_per_label_annotation.keys()) {
        const placed_annotation = placed_annotations[annotation_index] as PlotlyObject;
        const annotation = { ...(shown_annotations[annotation_index] as PlotlyObject) };
        const fields =
            placed_annotation["showarrow"] === true ? (["ax", "ay"] as const) : (["xshift", "yshift"] as const);
        for (const field of fields) {
            annotation[field] = placed_annotation[field];
        }
        annotations[annotation_index] = annotation;
    }
    return annotations;
}

// Validate the size of the free dimensions of a figure: each is at least 0 pixels.
function validate_free_size(free_size: PixelSize): void {
    for (const field of ["width", "height"] as const) {
        const length = free_size[field];
        if (length < 0) {
            throw new InvalidGraphError(null, `invalid ${field} of the size of a figure: ${String(length)}`);
        }
    }
}
