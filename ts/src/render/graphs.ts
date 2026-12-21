// The graphs of every kind which is drawn: validating a graph, and drawing it as a Plotly figure, by its kind.

import type { CompileOptions } from "../renderer.ts";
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
import type { NumberArray } from "../schema_support.ts";
import { any_bars_graph_to_figure, bars_axis_facts, validate_any_bars_graph } from "./bars.ts";
import { figure_with_fonts, used_fonts } from "./bundled_fonts.ts";
import {
    type AxisFacts,
    irrelevant_axis_field_reason,
    type LaidOutFigure,
    PLOTLY_DEFAULT_HEIGHT,
    PLOTLY_DEFAULT_WIDTH,
    type PlotlyFigure,
    type PlotlyObject,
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
import { InvalidGraphError, location } from "./validations.ts";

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
function not_drawn_graph_error(): Error {
    return new Error(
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
 * @param path The names of the fields leading to the field, joined by dots.
 * @returns Whether the graph draws the field.
 * @throws {Error} If the `path` is in an axis, but isn't a leaf field of the axis.
 */
export function is_relevant_field(configuration: AbstractGraphConfiguration, path: string): boolean {
    const [axis_field = "", ...axis_path_fields] = path.split(".");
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
 * The Plotly figure of a graph, after validating it, with its sizes.
 *
 * The sizes (see {@link GraphSizes}) are those which the figure is laid out for, in whole pixels. A dimension which the
 * layout doesn't state (it is `null`) is laid out at Plotly's default size, grown if the graph needs more. Plotly draws
 * such a dimension at its own size, but the sizes hold the one it is laid out for. With the same scale, the `used_data`
 * is the part of the data area which the plot is laid out in (see below). Plotly may shrink it again after a zoom.
 *
 * In all of them, a `Log10Base` axis is a Plotly log axis. Vertical, horizontal and diagonal bands are lines across the
 * plot, and the fills between them, which are shapes of the layout. The legends and color bars are placed in the side
 * panel, right of the plot.
 *
 * The traces have no hovers: Plotly draws no hover label for them (the `hoverinfo` of every trace is `none`), and the
 * figure holds no hover texts for them. A page which shows the graph by {@link show_graph} shows the hover of the
 * hovered point, bar or cell, as described below. The labels of the points of a points graph are the one exception
 * (see below).
 *
 * Each trace has a `uid`: the hex of a key of what it draws (its role, its item and its part). The layout's
 * `uirevision` is the hex of a key of the graph's kind, the scale configuration of each of its axes, the orientation of
 * its values (if it has one), its whole data, and the `range` and the `autorange` of each axis of the layout. So
 * editing the figure's title, or a title which the data gives, changes the `uirevision`. So does an edit of any field
 * of the scale of an axis (e.g. its `percent` or its `minimum`), and any other configuration edit which moves the
 * ranges of the axes (e.g. an axis at its `ZeroPosition`). Any other configuration edit (e.g. an axis' title, or a
 * palette) doesn't. The ranges of a heatmap with gaps depend on the figure's size, and so does its `uirevision`. When
 * a figure of the same `uirevision` replaces the shown one, Plotly keeps the user's zoom, and keeps each trace which
 * the user hid hidden, by its `uid` (see {@link show_graph}).
 *
 * The layout's `datarevision` is the hex of a key of the contents of every array of scalars and every typed array in
 * the figure's traces and layout, each with its path. An array which holds objects or arrays (e.g. the annotations of
 * the layout) is walked into, rather than hashed whole. So 2 figures of the same data and the same configuration have
 * the same `datarevision`, as do 2 figures whose labels of points are placed differently. Any change to the contents
 * of an array of data changes it (e.g. new colors after an edit of a palette). When a figure of the same
 * `datarevision` replaces the shown one, Plotly doesn't compute its data again, and ignores which of its arrays are new
 * objects. No trace attribute is a typed array, which Plotly would compare by identity whatever the `datarevision`.
 * The hash of each array is computed once for its life, so an array is never changed in place once it is in a graph,
 * or in a figure.
 *
 * In the scatter graphs (points, line and lines), with the same scale, Plotly keeps one unit the same length on both
 * axes. When both axes have explicit ranges and the figure's size is known (configured in both dimensions, or given by
 * the options), the plot area is laid out in the size Plotly would shrink it to, at its left and top.
 *
 * In a points graph, each shown point is a marker. A point outside the explicit range of an axis is clamped to the
 * plot's border, as an arrow pointing toward its real place. The hover of a point shows its name and its hover lines.
 * The `customdata` of each marker is the (1-based) index of its point, so a selection can be mapped back to the points.
 *
 * A border is a larger marker under its point, so it sticks out around it by its own size. An edge is a line between 2
 * points, drawn under the points or over them. Sizes data scales the sizes of the points, borders or edges. If all the
 * borders (or all the edges) are hidden, they aren't drawn at all: no traces, no legend and no color bar.
 *
 * Categorical colors are a trace per category, which a categorical legend may show. Numeric colors are on a color
 * axis, which a color bar may show. Sizes data may be shown in a legend of sizes.
 *
 * A selection is a Plotly selection, which outlines it and highlights the points inside it.
 *
 * A shown point with a label direction has a label: its name in a box, which is an annotation of the layout. The labels
 * are placed so they hide each other and the markers as little as possible. A label hovers as its point does. Its
 * annotation holds its point's hover text, which Plotly shows on the point's color when the label is hovered.
 *
 * In a line graph, the line goes through the shown points, in the order of the data. A hidden point is left out, so the
 * line goes straight between the shown points around it. The points may be shown as markers. The hover of a point
 * shows its name and its hover lines. A filled line is filled down to the bottom of the plot. On a `Log2Base` Y axis,
 * it is filled down to a hidden line far below the plot. A line without a style isn't drawn, but its points and its
 * fill are.
 *
 * A lines graph draws each shown line as in a line graph, in the order of the data's `order` (if any), so later lines
 * are drawn over earlier ones. The hover of a point is the line's hover followed by the point's. The names of the lines
 * may be shown in a legend. Stacked lines are drawn on top of each other, in the order. Each line is given a point at
 * every X of every line: interpolated between its own points, or 0 before its first point and after its last one,
 * where it steps between 0 and its value at the same X. The Xs of a stacked line can't decrease. A stacked line which
 * repeats an X steps there, and so do the lines above it. Stacking fractions shows each line's part of the total (or
 * its percent, on a percent Y axis), so the Y axis spans 0 to 1 (or 100). A filled stacked line is filled down to the
 * line under it.
 *
 * A bars graph draws a bar per shown bar, in the order of the bars' `order` (if any), along the axis of the names of
 * the bars. The values may be vertical or horizontal. By default, a bar grows from 0, which the value axis then shows;
 * on a `Log2Base` axis, from the bottom of the plot. The hover of a bar shows its name and its hover lines. The
 * colors of the bars are as for the points of a points graph, except that a bars graph has no categorical legend. The
 * value bands are lines across the plot, and the fills between them. Each annotation shows a color per bar, along the
 * bars, at the start of the value axis, with its title. A categorical annotation may have a legend of its own, and a
 * numeric one a color bar.
 *
 * A series bars graph draws each shown series as a bars graph draws its bars, in the order of the data's `order` (if
 * any). The bars of a series are in its color. A bar which the shared mask or its series' mask hides is left out. The
 * hover of a bar is the series' hover, then the shared hover of the bar, then the series' hover of the bar. By
 * default, the series are groups of bars side by side. The names of the series may be shown in a legend; only the
 * named series are in it. Stacked series are drawn on top of each other, in the order. Stacking fractions shows each
 * bar's part of the total of its position (or its percent, on a percent value axis), so the value axis spans 0 to 1 (or
 * 100). Separate sub-graphs draw each series on a value axis of its own, titled by its name. Mirrored series are pairs,
 * whose 1st series grows away from the 2nd one, on two value axes of the same range. A pair with a hidden side still
 * draws its other side. When all the pairs share the same two value axes, the annotations are between them.
 *
 * A distribution graph draws the values of its distribution which its mask shows, along the value axis, in its style.
 * Plotly computes the density of a curve or a violin, the quartiles and outliers of a box, and the bins of a
 * histogram. A cumulative curve is a line through the values in ascending order. Each point is at the count of the
 * values up to it (or down to it, if descending), maybe as a fraction or a percent. A run of equal values is drawn by
 * its two ends. A filled cumulative curve is filled down to the value axis. An unfilled curve, violin or box has a fill
 * of no color. The hovers are shown only on the values drawn as points: along a cumulative curve, and on the outliers
 * of a box. So a box without outliers or a histogram can't have hovers. The density axis shows the counts of a
 * histogram or of a cumulative curve, and has no ticks otherwise. Plotly picks whatever end of the density range of a
 * histogram isn't given. On a `Log10Base` value axis, Plotly is given the log values, on a hidden linear axis, so it
 * computes the distribution of the logs. A twin Plotly log axis over it shows the ticks of the real values. The
 * cumulative bands are lines across the plot at fractions of the counts, and the fills between them.
 *
 * A distributions graph draws each shown distribution as a distribution graph draws its distribution, in the order of
 * the data's `order` (if any), on a shared value axis. The densities of all the distributions have the same scale. By
 * default, each distribution is a separate sub-graph along the density axis, with a density axis of its own. The value
 * bands are drawn in each sub-graph. The name of each distribution is shown beside its sub-graph. The series axis may
 * have a title, past the names. Overlaid distributions share one density axis, and are drawn over each other, in the
 * order. Overlaid histograms are half-transparent. The names of overlaid distributions may be shown in a legend; only
 * the named distributions are in it. The box styles can't be overlaid.
 *
 * A heatmap graph draws a rectangle of color per cell of its matrix. Its rows are along the vertical axis, and its
 * columns along the horizontal one. Each side shows its shown entries in the order of the placement. The `origin` says
 * at which end of each axis the first entry is. The names of the entries (if any) label them. Alternating names put
 * every other label on the far side of the plot, and each label has its tick mark on its own side. Each annotation of a
 * side shows a color per entry, beside the heatmap, at the near side of the plot. A side which shows a dendrogram draws
 * the placement's tree of its shown entries at the far side of the plot, in the order the entries are shown. A
 * dendrogram's line without a style isn't drawn. A gap between the groups (or the subgroups) of a side is blank,
 * across the heatmap and the side's annotations. The colors are Float32 values on a color axis, which caps them
 * at its range, and which a color bar may show. The `z` of the heatmap trace is an array of its rows, each a
 * `Float32Array` of the colors of its cells, with `NaN` in the gaps. So the figure isn't plain JSON. The hover of a
 * cell shows its hover lines, then the hovers of its row and of its column. The hover of an entry's color in an
 * annotation shows the entry's hover.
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
    figure.layout["uirevision"] = figure_uirevision(graph, figure.layout);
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
// the `autorange` of each axis of the layout, in the order of the layout's keys. Plotly keeps the user's zoom and
// hidden traces while the `uirevision` stays the same.
function figure_uirevision(graph: DrawnGraph, layout: PlotlyObject): string {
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
        const range = (axis_layout["range"] ?? null) as readonly (number | null)[] | null;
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
 * @param figure The figure.
 * @returns The `datarevision`.
 * @throws {Error} If an array of the figure holds a value which is neither a scalar nor an object.
 */
export function figure_datarevision(figure: PlotlyFigure): string {
    const builder = new KeyBuilder();
    write_figure_arrays(builder, "data", figure.data);
    write_figure_arrays(builder, "layout", figure.layout);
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
            throw new Error(`invalid ${field} of the size of a figure: ${String(length)}`);
        }
    }
}
