// The bar graphs: the bars graph (a single series of bars) and the series bars graph (several series of bars). Both may
// have annotations of the bars. This validates them, then draws them as Plotly figures.

import {
    type AnnotationData,
    type AnnotationSize,
    type AxisConfiguration,
    type BarsConfiguration,
    BarsGraph,
    type BarsGraphConfiguration,
    type BarsGraphData,
    type MaybePixelSize,
    ScaleConfiguration,
    type SeriesBarsGraph,
    type ValuesOrientation,
} from "../schema/types.ts";
import type { NumberArray } from "../schema_support.ts";
import {
    is_categorical_axis,
    type MaybeRange,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    type Size,
    validate_annotation_data,
    validate_annotation_size,
    validate_axis_configuration,
    validate_bands_configuration,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_unpositioned_axis,
} from "./common.ts";
import { text_width } from "./text_widths.ts";
import {
    add_labels,
    add_pixel_patch,
    add_pixel_scalar,
    add_sub_graph_domain_pixel_patch,
    axis_screen_ticks_angle,
    AXIS_TITLE_STANDOFF,
    categorical_legend_labels,
    CATEGORICAL_LEGEND_ORDER,
    collect_hidden_range,
    collect_range,
    configured_colors,
    type ConfiguredColors,
    type DataSizing,
    default_data_sizing,
    displayed_annotations,
    entities_hovers,
    final_scaled_range,
    finalize_layout,
    least_plot_pixel_size,
    legend_side_panel_item,
    masked_values,
    numeric_values,
    type PixelPatches,
    type PixelsSpent,
    place_side_panel,
    PLOTLY_ANNOTATION_PADDING,
    plotly_axis,
    plotly_axis_values,
    plotly_figure,
    plotly_layout,
    plotly_legend,
    plotly_sub_graph_axes,
    plotly_sub_graph_domain,
    plotly_title,
    type PlotlyLayout,
    push_horizontal_bands_shapes,
    push_vertical_bands_shapes,
    scale_axis_values,
    scaled_zero,
    set_layout_axis,
    set_layout_colorscale,
    set_layout_legend,
    set_layout_margins,
    set_layout_pixel_patches,
    type SidePanelItem,
    SidesContent,
    sub_graphs_overheads,
    type SubGraph,
    tick_labels_gap,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
} from "./utilities.ts";
import {
    InvalidGraphError,
    location,
    validate_is_at_least,
    validate_mask_is_not_empty,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
    type Where,
} from "./validations.ts";

/** A bar graph: a bars graph or a series bars graph. */
export type AnyBarsGraph = BarsGraph | SeriesBarsGraph;

/**
 * Validate a bar graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_any_bars_graph(graph: AnyBarsGraph): void {
    if (!(graph instanceof BarsGraph)) {
        throw new Error("not implemented");
    }
    validate_bars_graph_data(["data"], graph.data);
    validate_bars_graph_configuration(["configuration"], graph.configuration);
    validate_bars_graph(graph);
}

/**
 * The Plotly figure of a bar graph, after validating it (see `graph_to_figure`).
 *
 * @param graph The graph.
 * @returns The figure.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function any_bars_graph_to_figure(graph: AnyBarsGraph): PlotlyFigure {
    validate_any_bars_graph(graph);
    // Only a bars graph passes the validation.
    return bars_graph_to_figure(graph as BarsGraph);
}

// Validate the configuration of the bars: the gap between them is at least 0.
function validate_bars_configuration(where: Where, bars: BarsConfiguration): void {
    validate_is_at_least([...where, "gap"], bars.gap, 0, "integer");
}

// Validate the configuration of the bar axis (in the configuration `where`), which shows the names of the bars. So only
// the fields which apply to an axis of names may be specified, and it can't be at a `ValuePosition`.
function validate_bar_axis(where: Where, bar_axis: AxisConfiguration): void {
    const bar_axis_where = [...where, "bar_axis"];
    validate_axis_configuration(bar_axis_where, bar_axis);

    if (!is_categorical_axis(bar_axis)) {
        throw new InvalidGraphError(
            bar_axis_where,
            `specified numeric or grid fields of ${location(bar_axis_where)}\n` +
                "(only show_ticks, ticks_angle, title and position apply to the names of the bars)",
        );
    }
    if (bar_axis.position === "ValuePosition") {
        const position_where = [...bar_axis_where, "position"];
        throw new InvalidGraphError(position_where, `unsupported ${location(position_where)}: ValuePosition`);
    }
}

// Validate the configuration of a bars graph. The value axis isn't positioned. A bars graph has no legend of its own,
// so only continuous colors may be shown (in a color bar).
function validate_bars_graph_configuration(where: Where, configuration: BarsGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_axis_configuration([...where, "value_axis"], configuration.value_axis);
    validate_unpositioned_axis([...where, "value_axis"], configuration.value_axis);
    validate_bar_axis(where, configuration.bar_axis);
    validate_bands_configuration([...where, "value_bands"], configuration.value_bands, configuration.value_axis);
    validate_colors_configuration([...where, "colors"], configuration.colors);
    validate_bars_configuration([...where, "bars"], configuration.bars);
    validate_annotation_size([...where, "annotations"], configuration.annotations);

    if (configuration.colors.legend.show && configuration.colors.palette?.kind === "CategoricalPalette") {
        const show_where = [...where, "colors", "legend", "show"];
        throw new InvalidGraphError(
            show_where,
            `can't specify ${location(show_where)}\n` +
                `for a categorical ${location([...where, "colors", "palette"])}`,
        );
    }
}

// Validate the data of a bars graph. The values are required, numeric and finite. Every per-bar vector has an entry
// per bar, and so does each annotation. The order of the annotations has an entry per annotation.
function validate_bars_graph_data(where: Where, data: BarsGraphData): void {
    const values_where = [...where, "values", "vector"];
    const values = validate_numeric_values(values_where, data.values.vector, true);
    validate_vector_is_not_empty(values_where, values);
    const n_bars = values.length;

    const bars_where = [...where, "bars"];
    validate_vector_length([...bars_where, "names"], data.bars.names, values_where, n_bars);
    validate_hover_lines_length(bars_where, data.bars.hover_lines, values_where, n_bars);
    validate_hover_formats(bars_where, data.bars.hover_lines);
    validate_vector_length([...bars_where, "mask"], data.bars.mask, values_where, n_bars);
    validate_mask_is_not_empty([...bars_where, "mask"], data.bars.mask);
    validate_entities_order(bars_where, data.bars, values_where, n_bars, { is_ordered: true });
    const colors_where = [...where, "colors", "vector"];
    validate_vector_length(colors_where, data.colors.vector, values_where, n_bars);
    validate_vector_is_finite(colors_where, data.colors.vector);

    const annotations_where = [...where, "annotations"];
    validate_vector_entries(annotations_where, data.annotations, null, (annotation, annotation_where) => {
        validate_annotation_data(annotation_where, annotation, values_where, n_bars);
    });
    validate_vector_length(
        [...where, "annotations_order"],
        data.annotations_order,
        annotations_where,
        data.annotations.length,
    );
}

// Validate the combination of the data and the configuration of a bars graph. Along a log scale value axis, the values
// plus the axis' log regularization must be above zero.
function validate_bars_graph(graph: BarsGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;
    validate_values(
        ["data", "values", "vector"],
        numeric_values(data.values),
        ["configuration", "value_axis"],
        configuration.value_axis,
    );
    validate_colors(
        ["data", "colors", "vector"],
        data.colors.vector,
        ["configuration", "colors"],
        configuration.colors,
        data.bars.mask,
    );
    validate_graph_bands("value_bands", configuration.value_bands, data.value_bands, configuration.value_axis);
}

// The sizing of the data area of a bars graph. The annotations are stacked along the value axis, outside the data area.
// The gaps between the bars are along the bar axis.
function bars_data_sizing(graph: BarsGraph): DataSizing {
    const configuration = graph.configuration;
    const overheads = sub_graphs_overheads({
        n_annotations: displayed_annotations(graph.data.annotations, graph.data.annotations_order).length,
        annotation_size: configuration.annotations,
    });
    const gaps = bars_gaps(graph);
    const is_vertical = configuration.values_orientation === "VerticalValues";
    return {
        ...default_data_sizing(configuration.figure),
        overheads: is_vertical ? { width: [], height: overheads } : { width: overheads, height: [] },
        gaps: is_vertical ? { width: gaps, height: [] } : { width: [], height: gaps },
    };
}

// The number of positions of the bars of a bars graph along the bar axis: one per shown bar.
function n_bar_positions(graph: BarsGraph): number {
    const mask = graph.data.bars.mask;
    return mask === null
        ? (graph.data.values.vector as NumberArray).length
        : mask.filter((is_shown) => is_shown).length;
}

// The pixels of the gaps between the bars of a bars graph, along the bar axis. Plotly puts half a gap on each side of
// each position.
function bars_gaps(graph: BarsGraph): PixelsSpent {
    const gap = graph.configuration.bars.gap;
    const n_positions = n_bar_positions(graph);
    if (gap === 0) {
        return [];
    }
    return [[`${String(n_positions)} gaps between bars of ${String(gap)}`, n_positions * gap]];
}

// The Plotly figure of a valid bars graph (see `graph_to_figure`).
function bars_graph_to_figure(graph: BarsGraph): PlotlyFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const value_scale = configuration.value_axis.scale;
    const annotations_data = displayed_annotations(data.annotations, data.annotations_order);
    const implicit_values_range: MaybeRange = { minimum: null, maximum: null };

    // The values were validated to be numeric.
    const values = numeric_values(data.values) as NumberArray;
    const n_bars = values.length;
    const mask = data.bars.mask;
    const order = data.bars.order;

    // Default names are given before masking, so hidden bars don't shift the names of the rest.
    const default_names = data.bars.names ?? Array.from({ length: n_bars }, (_value, index) => String(index + 1));
    const names = masked_values(default_names, mask, order);
    const entries_hovers = entities_hovers(data.bars, configuration.bar_axis.title);
    const hovers = masked_values(entries_hovers, mask, order);

    const next_colors_scale_index = { value: 1 };
    const colors = configured_colors({
        colors_configuration: configuration.colors,
        colors_title: data.colors.title ?? configuration.colors.title,
        colors_values: data.colors.vector,
        next_colors_scale_index,
        mask,
    });

    const traces: PlotlyObject[] = [];
    push_bar_trace(traces, {
        sub_graph: bars_sub_graph(1, annotations_data.length, configuration.annotations),
        basis_sub_graph: null,
        values: masked_values(values, mask, order),
        value_scale,
        values_orientation: configuration.values_orientation,
        color:
            masked_values<string | number>(colors.final_colors_values, mask, order) ??
            colors.colors_configuration.fixed,
        hovers,
        names,
        name: null,
        implicit_values_range,
        colors_scale_index: colors.colors_scale_index,
    });

    collect_hidden_range(implicit_values_range, value_scale, scale_axis_values(value_scale, values, false), mask);
    collect_zero_range(implicit_values_range, configuration.value_axis, configuration.bar_axis);

    const has_legend_only_traces = { value: false };
    const annotations_colors = push_annotations_traces(traces, {
        names: default_names,
        is_grid_shown: configuration.value_axis.show_grid,
        values_orientation: configuration.values_orientation,
        next_colors_scale_index,
        has_legend_only_traces,
        next_legend_index: { value: 0 },
        annotations_data,
        annotation_size: configuration.annotations,
        entries_hovers,
        mask,
        order: masked_values(
            Array.from({ length: n_bars }, (_value, index) => index),
            mask,
            order,
        ),
    });

    const sizing = bars_data_sizing(graph);
    // Each pass of the layout records its own pixel patches; the last pass is the final one.
    const final_pixel_patches: { value: PixelPatches | null } = { value: null };
    const layout = finalize_layout(configuration.figure, sizing, (size, plot_size) => {
        const pixel_patches: PixelPatches = { scalars: {}, patches: [] };
        final_pixel_patches.value = pixel_patches;
        return bars_layout(graph, {
            size,
            plot_size,
            sides_content: new SidesContent(least_plot_pixel_size(sizing), plot_size),
            has_tick_names: data.bars.names !== null,
            has_hovers: hovers !== null,
            implicit_values_range,
            colors,
            annotations_data,
            annotations_colors,
            has_legend_only_traces: has_legend_only_traces.value,
            pixel_patches,
        });
    });
    set_layout_pixel_patches(layout, final_pixel_patches.value);

    return plotly_figure(traces, layout);
}

// The sub-graph of the bars of a bars graph (`index` 1) or of one of its annotations (the negated 1-based `index` of
// the annotation), among its `n_annotations` of an `annotation_size`. A bars graph has a single graph.
function bars_sub_graph(index: number, n_annotations: number, annotation_size: AnnotationSize): SubGraph {
    return { index, n_graphs: 1, graphs_gap: null, is_mirrored: false, n_annotations, annotation_size };
}

// Widen a range to include zero, which is where a bar is measured from, for a `ZeroPosition` of the `bar_axis`. So a
// bar graph whose values are all far from zero still shows their sizes rather than their differences. A log scale never
// reaches zero, so there a bar is measured from the smallest value shown.
function collect_zero_range(
    scaled_range: MaybeRange,
    value_axis: AxisConfiguration,
    bar_axis: AxisConfiguration,
): void {
    if (bar_axis.position === "ZeroPosition" && value_axis.scale.log_base === null) {
        collect_range(scaled_range, [0]);
    }
}

// Plotly grows a bar from zero, which is the scaled value of 1 on a `Log2Base` axis. A base far below any scaled value
// grows it from the bottom of the axis instead. Plotly still hovers the value (the base plus the length of the bar).
const FAR_BARS_BASE = -1.0e6;

// Push the Plotly trace of bars of `values` along the value axis (whose scale is the `value_scale`), whose scaled
// values are collected into the `implicit_values_range`. The bars are placed by their `names` along the other axis.
// They are drawn in the axes of the `sub_graph` (along the values axis) and of the `basis_sub_graph` (if any, along the
// other axis). The bars have a `color` (if any): a single color, a color per bar, or a value per bar on the Plotly
// color axis of the `colors_scale_index`. A bar's hover (if any) is its entry of the `hovers`. The trace's `name` (if
// any) names it in Plotly's hover.
function push_bar_trace(
    traces: PlotlyObject[],
    options: {
        readonly sub_graph: SubGraph;
        readonly basis_sub_graph: SubGraph | null;
        readonly values: readonly number[];
        readonly value_scale: ScaleConfiguration;
        readonly values_orientation: ValuesOrientation;
        readonly color: string | readonly (string | number)[] | null;
        readonly hovers: readonly string[] | null;
        readonly names: readonly string[];
        readonly name: string | null;
        readonly implicit_values_range: MaybeRange;
        readonly colors_scale_index: number | null;
    },
): void {
    const { sub_graph, basis_sub_graph, values, value_scale, values_orientation, hovers, names } = options;
    const [x_axis_index, x0, y_axis_index, y0] = plotly_sub_graph_axes({
        basis_sub_graph,
        values_sub_graph: sub_graph,
        values_orientation,
    });

    const scaled_values = scale_axis_values(value_scale, values, false);
    collect_range(options.implicit_values_range, scaled_values);

    let plotly_values = plotly_axis_values(value_scale, scaled_values);
    let base: number | null = null;
    if (value_scale.log_base === "Log2Base") {
        base = FAR_BARS_BASE;
        plotly_values = plotly_values.map((plotly_value) => plotly_value - FAR_BARS_BASE);
    }

    const is_vertical = values_orientation === "VerticalValues";
    traces.push({
        type: "bar",
        x: is_vertical ? names : plotly_values,
        y: is_vertical ? plotly_values : names,
        x0,
        y0,
        base,
        xaxis: plotly_axis("x", x_axis_index, { is_short: true }),
        yaxis: plotly_axis("y", y_axis_index, { is_short: true }),
        name: options.name,
        orientation: is_vertical ? "v" : "h",
        marker: { color: options.color, coloraxis: plotly_axis("color", options.colors_scale_index) },
        customdata: hovers,
        hovertemplate: hovers === null ? null : "%{customdata}<extra></extra>",
        hoverinfo: hovers === null ? "none" : null,
        showlegend: false,
    });
}

// Push the traces of the annotations (see `push_annotation_traces`), and return the configured colors of each.
function push_annotations_traces(
    traces: PlotlyObject[],
    options: {
        readonly names: readonly string[];
        readonly is_grid_shown: boolean;
        readonly values_orientation: ValuesOrientation;
        readonly next_colors_scale_index: { value: number };
        readonly has_legend_only_traces: { value: boolean };
        readonly next_legend_index: { value: number };
        readonly annotations_data: readonly AnnotationData[];
        readonly annotation_size: AnnotationSize;
        readonly entries_hovers: readonly string[] | null;
        readonly mask: readonly boolean[] | null;
        readonly order: readonly number[];
    },
): ConfiguredColors[] {
    const { annotations_data } = options;
    return annotations_data.map((annotation_data, annotation_index) =>
        push_annotation_traces(traces, {
            ...options,
            annotation_index: annotation_index + 1,
            n_annotations: annotations_data.length,
            annotation_data,
        }),
    );
}

// Push the traces of one annotation (of a 1-based `annotation_index`): a bar of the annotation's color for each shown
// entry, and the legend-only traces of its categorical legend (if it is shown), each a Plotly legend of its own. The
// annotation's values, the `entries_hovers` and the `names` cover all the entries. The `order` selects the shown
// entries, in the order they are shown in, and the `mask` (if any) marks them.
function push_annotation_traces(
    traces: PlotlyObject[],
    options: {
        readonly names: readonly string[];
        readonly is_grid_shown: boolean;
        readonly values_orientation: ValuesOrientation;
        readonly annotation_index: number;
        readonly n_annotations: number;
        readonly annotation_data: AnnotationData;
        readonly annotation_size: AnnotationSize;
        readonly entries_hovers: readonly string[] | null;
        readonly next_colors_scale_index: { value: number };
        readonly has_legend_only_traces: { value: boolean };
        readonly next_legend_index: { value: number };
        readonly mask: readonly boolean[] | null;
        readonly order: readonly number[];
    },
): ConfiguredColors {
    const { annotation_data, order, entries_hovers, next_legend_index } = options;
    const annotation_title = annotation_data.values.title ?? annotation_data.colors.title;
    // The annotations were validated to have values.
    const annotation_values = annotation_data.values.vector as NumberArray | readonly string[];

    const colors = configured_colors({
        colors_configuration: annotation_data.colors,
        colors_title: annotation_title,
        colors_values: annotation_values,
        next_colors_scale_index: options.next_colors_scale_index,
        mask: options.mask,
    });

    const final_categorical_palette = colors.final_categorical_palette;
    if (colors.is_shown_in_legend && final_categorical_palette !== null) {
        next_legend_index.value += 1;
        const legend = plotly_legend(next_legend_index.value);
        for (const [value, color] of final_categorical_palette) {
            options.has_legend_only_traces.value = true;
            push_annotation_legend_trace(traces, { color, value, legend });
        }
    }

    // The annotation has values, so it has a color per entry.
    const final_colors_values = colors.final_colors_values as readonly (string | number)[];
    push_bar_trace(traces, {
        sub_graph: bars_sub_graph(-options.annotation_index, options.n_annotations, options.annotation_size),
        basis_sub_graph: null,
        values: order.map(() => 1),
        value_scale: new ScaleConfiguration({ minimum: 0, maximum: 1 }),
        values_orientation: options.values_orientation,
        color: order.map((index) => final_colors_values[index] as string | number),
        hovers: entries_hovers === null ? null : order.map((index) => entries_hovers[index] as string),
        names: order.map((index) => options.names[index] as string),
        name: annotation_title,
        implicit_values_range: { minimum: null, maximum: null },
        colors_scale_index: colors.colors_scale_index,
    });

    return colors;
}

// Push a trace which is only an entry of the categorical `legend` of an annotation: a `value` of a `color`. It is a bar
// on an axis of its own, which is too small to see.
function push_annotation_legend_trace(
    traces: PlotlyObject[],
    options: { readonly color: string; readonly value: string; readonly legend: string },
): void {
    traces.push({
        type: "bar",
        x: [0],
        y: [0],
        x0: 0,
        y0: 0,
        xaxis: "x99",
        yaxis: "y99",
        name: options.value,
        marker: { color: options.color },
        legend: options.legend,
        showlegend: true,
        hoverinfo: "skip",
    });
}

// The layout of a bars graph of a figure `size`, for a plot of `plot_size` pixels: the figure, the value bands, the
// axis of the values and the axis of the names of the bars, the annotations, and the side panel. The content of the
// sides is added to the `sides_content`. The side panel holds one legend per categorical annotation (in the order of
// their traces), then the color bars.
function bars_layout(
    graph: BarsGraph,
    options: {
        readonly size: MaybePixelSize;
        readonly plot_size: Size;
        readonly sides_content: SidesContent;
        readonly has_tick_names: boolean;
        readonly has_hovers: boolean;
        readonly implicit_values_range: MaybeRange;
        readonly colors: ConfiguredColors;
        readonly annotations_data: readonly AnnotationData[];
        readonly annotations_colors: readonly ConfiguredColors[];
        readonly has_legend_only_traces: boolean;
        readonly pixel_patches: PixelPatches;
    },
): PlotlyLayout {
    const { plot_size, sides_content, colors, annotations_data, annotations_colors, pixel_patches } = options;
    const data = graph.data;
    const configuration = graph.configuration;
    const value_axis = configuration.value_axis;
    const bar_axis = configuration.bar_axis;
    const figure = configuration.figure;
    const is_vertical = configuration.values_orientation === "VerticalValues";
    const value_axis_letter = is_vertical ? "y" : "x";
    const bar_axis_letter = is_vertical ? "x" : "y";
    const scaled_values_range = final_scaled_range(options.implicit_values_range, value_axis.scale);
    // The annotations are placed along the value axis.
    const pixel_length = is_vertical ? plot_size.height : plot_size.width;
    const n_annotations = annotations_data.length;
    const annotation_size = configuration.annotations;

    // The value axis comes after the axes of the annotations.
    const shapes: PlotlyObject[] = [];
    const values_ref = plotly_axis(value_axis_letter, 1 + n_annotations, { is_short: true, is_forced: true }) as string;
    if (is_vertical) {
        push_horizontal_bands_shapes(
            shapes,
            value_axis,
            scaled_values_range,
            data.value_bands,
            configuration.value_bands,
            values_ref,
        );
    } else {
        push_vertical_bands_shapes(
            shapes,
            value_axis,
            scaled_values_range,
            data.value_bands,
            configuration.value_bands,
            values_ref,
        );
    }

    // Each categorical annotation shown in a legend has a legend of its own.
    const legends = annotations_data.flatMap((annotation_data, annotation_index) => {
        const annotation_colors = annotations_colors[annotation_index] as ConfiguredColors;
        return annotation_colors.is_shown_in_legend && annotation_colors.final_categorical_palette !== null
            ? [
                  {
                      title: annotation_colors.colors_title,
                      labels: categorical_legend_labels(annotation_colors),
                      legend_configuration: annotation_data.colors.legend,
                  },
              ]
            : [];
    });

    const layout = plotly_layout(figure, {
        size: options.size,
        sides_content,
        title: data.figure_title,
        has_legend: legends.length > 0,
        has_hovers: options.has_hovers,
        shapes,
    });

    // Plotly's gap is a fraction of each position of the bars, whose number divides the bar axis.
    const bars_gap_rate = configuration.bars.gap * n_bar_positions(graph);
    layout.bargap = bars_gap_rate / (is_vertical ? plot_size.width : plot_size.height);
    if (bars_gap_rate > 0) {
        const scalar = is_vertical ? "width" : "height";
        add_pixel_scalar(pixel_patches, scalar, bar_axis_letter);
        add_pixel_patch(pixel_patches, { path: "bargap", scalar, base: 0, rate: bars_gap_rate });
    }

    const value_axis_name = plotly_axis(value_axis_letter, 1 + n_annotations) as string;
    const value_sub_graph = bars_sub_graph(1, n_annotations, annotation_size);
    set_layout_axis(layout, value_axis_name, value_axis, {
        sides_content,
        title: data.values.title ?? value_axis.title,
        range: scaled_values_range,
        line_place: null,
        domain: plotly_sub_graph_domain(value_sub_graph, pixel_length),
    });
    add_sub_graph_domain_pixel_patch(pixel_patches, { axis: value_axis_name, sub_graph: value_sub_graph });

    // The line of a `ZeroPosition` of the bar axis is Plotly's zero line of the value axis. Where 0 can't be shown, it
    // is the bar axis' own line at the plot's edge, as for a `MinimumPosition`.
    const zero = scaled_zero(value_axis.scale);
    const is_zero_shown = zero !== null && scaled_values_range.minimum <= zero && zero <= scaled_values_range.maximum;
    if (bar_axis.position === "ZeroPosition" && is_zero_shown) {
        (layout[value_axis_name] as PlotlyObject).zeroline = true;
    }
    const is_edge_line =
        bar_axis.position === "MinimumPosition" || (bar_axis.position === "ZeroPosition" && !is_zero_shown);

    const show_tick_names = options.has_tick_names && bar_axis.show_ticks;
    const is_vertical_bar_axis = bar_axis_letter === "y";
    const bar_axis_screen_ticks_angle = axis_screen_ticks_angle(bar_axis.ticks_angle, is_vertical_bar_axis);
    const bar_axis_title = plotly_title(bar_axis.title);
    if (bar_axis_title !== null) {
        bar_axis_title.standoff = AXIS_TITLE_STANDOFF;
        bar_axis_title.font = { size: bar_axis.title_font_size };
    }
    layout[`${bar_axis_letter}axis`] = {
        showgrid: false,
        showticklabels: show_tick_names,
        tickangle: show_tick_names && bar_axis_screen_ticks_angle !== 0 ? bar_axis_screen_ticks_angle : null,
        tickfont: show_tick_names ? { size: bar_axis.ticks_font_size } : null,
        title: bar_axis_title,
        automargin: true,
        showline: is_edge_line ? true : null,
    };

    // The bars may be in any order, so each place may hold the widest name.
    const bars_names = data.bars.names;
    const is_names_shown = show_tick_names && bars_names !== null;
    const font_size = bar_axis.ticks_font_size;
    const widest = is_names_shown
        ? bars_names.reduce((width, name) => Math.max(width, text_width(name, font_size)), 0)
        : 0;
    const n_names = is_names_shown ? bars_names.length : 0;
    add_labels(sides_content, {
        widths: Array.from({ length: n_names }, () => widest),
        positions: Array.from({ length: n_names }, (_value, index) => (index + 0.5) / n_names),
        height: is_names_shown ? font_size : 0,
        screen_angle: bar_axis_screen_ticks_angle,
        is_vertical_axis: is_vertical_bar_axis,
        gap: is_names_shown ? tick_labels_gap(font_size, is_vertical_bar_axis) : 0,
        title_height: bar_axis.title === null ? 0 : bar_axis.title_font_size,
        standoff: AXIS_TITLE_STANDOFF,
    });

    layout.annotations = [];
    annotations_data.forEach((annotation_data, annotation_index) => {
        const annotation_axis_name = plotly_axis(value_axis_letter, annotation_index + 1) as string;
        const sub_graph = bars_sub_graph(-(annotation_index + 1), n_annotations, annotation_size);
        push_plotly_annotation(layout.annotations as PlotlyObject[], {
            values_sub_graph: sub_graph,
            values_orientation: configuration.values_orientation,
            title: annotation_data.values.title ?? annotation_data.colors.title,
            ticks_angle: value_axis.ticks_angle,
            font_size: value_axis.ticks_font_size,
            sides_content,
            pixel_length,
        });
        set_layout_axis(layout, annotation_axis_name, value_axis, {
            sides_content,
            title: null,
            range: { minimum: 0, maximum: 1 },
            line_place: null,
            domain: plotly_sub_graph_domain(sub_graph, pixel_length),
            is_tick_axis: false,
            is_plotly_log: false,
        });
        add_sub_graph_domain_pixel_patch(pixel_patches, { axis: annotation_axis_name, sub_graph });
    });

    const side_panel_items: SidePanelItem[] = [];
    legends.forEach(({ title, labels, legend_configuration }, legend_index) => {
        set_layout_legend(layout, legend_index + 1, title);
        side_panel_items.push(
            legend_side_panel_item({
                legend: plotly_legend(legend_index + 1),
                labels,
                title,
                legend_configuration,
                default_order: CATEGORICAL_LEGEND_ORDER,
                sides_content,
            }),
        );
    });

    for (const configured of [colors, ...annotations_colors]) {
        if (configured.colors_scale_index !== null) {
            set_layout_colorscale({
                layout,
                colors_scale_index: configured.colors_scale_index,
                colors_configuration: configured.colors_configuration,
                scaled_colors_palette: configured.scaled_colors_palette,
                // Numeric colors have a range.
                range: configured.final_colors_range as Range,
                title: configured.colors_title,
                is_scale_shown: configured.is_scale_shown,
                side_panel_items,
                sides_content,
            });
        }
    }

    if (options.has_legend_only_traces) {
        layout.xaxis99 = { domain: [0, 0.001], showgrid: false, showticklabels: false };
        layout.yaxis99 = { domain: [0, 0.001], showgrid: false, showticklabels: false };
    }

    place_side_panel(layout, figure, side_panel_items, { sides_content, pixel_patches });
    set_layout_margins(layout, figure, sides_content);
    return layout;
}

// Push the title of an annotation (if any) as a Plotly annotation, next to its strip, whose sub-graph is the
// `values_sub_graph` along the values axis (which is vertical for `VerticalValues`), of `pixel_length` pixels. The
// label lines up with the tick labels of the vertical axis (left of a horizontal strip) or of the horizontal axis
// (below a vertical strip), so it is rotated and anchored like them, by the `ticks_angle` of the value axis. Unless
// this is set, the label below a vertical strip stands up, so labels of narrow strips side by side don't overlap. The
// label is added to the `sides_content`.
function push_plotly_annotation(
    plotly_annotations: PlotlyObject[],
    options: {
        readonly values_sub_graph: SubGraph;
        readonly values_orientation: ValuesOrientation;
        readonly title: string | null;
        readonly ticks_angle: number | null;
        readonly font_size: number;
        readonly sides_content: SidesContent;
        readonly pixel_length: number;
    },
): void {
    const { values_sub_graph, values_orientation, title, ticks_angle, font_size } = options;
    if (title === null) {
        return;
    }
    const [x_axis_index, , y_axis_index] = plotly_sub_graph_axes({
        basis_sub_graph: null,
        values_sub_graph,
        values_orientation,
    });
    const is_vertical_axis = values_orientation === "VerticalValues";
    const default_screen_angle = is_vertical_axis ? 0 : -90;
    const screen_angle =
        ticks_angle === null ? default_screen_angle : axis_screen_ticks_angle(ticks_angle, is_vertical_axis);

    // The label is at the middle of its annotation, along the values axis.
    const [domain_start, domain_end] = plotly_sub_graph_domain(values_sub_graph, options.pixel_length) ?? [0, 1];
    add_labels(options.sides_content, {
        widths: [text_width(title, font_size)],
        positions: [(domain_start + domain_end) / 2],
        height: font_size,
        screen_angle,
        is_vertical_axis,
        gap: PLOTLY_ANNOTATION_PADDING,
    });

    plotly_annotations.push({
        text: title,
        font: { size: font_size },
        textangle: screen_angle === 0 ? null : screen_angle,
        x: is_vertical_axis ? 0 : 0.5,
        y: is_vertical_axis ? 0.5 : 0,
        xanchor: is_vertical_axis
            ? "right"
            : slanted_label_anchor(screen_angle, {
                  negative_anchor: "right",
                  positive_anchor: "left",
                  straight_anchor: "center",
              }),
        yanchor: is_vertical_axis
            ? slanted_label_anchor(screen_angle, {
                  negative_anchor: "top",
                  positive_anchor: "bottom",
                  straight_anchor: "middle",
              })
            : "top",
        xref: `${plotly_axis("x", x_axis_index, { is_short: true, is_forced: true }) as string} domain`,
        yref: `${plotly_axis("y", y_axis_index, { is_short: true, is_forced: true }) as string} domain`,
        showarrow: false,
    });
}

// The anchor of a label at the `screen_angle` (clockwise): the `negative_anchor` for a label whose line rises to the
// right (e.g. -45), the `positive_anchor` for one which falls to the right (e.g. 45), and the `straight_anchor` for a
// horizontal or vertical one.
function slanted_label_anchor(
    screen_angle: number,
    options: { readonly negative_anchor: string; readonly positive_anchor: string; readonly straight_anchor: string },
): string {
    const { negative_anchor, positive_anchor, straight_anchor } = options;
    if (-90 < screen_angle && screen_angle < 0) {
        return negative_anchor;
    } else if (0 < screen_angle && screen_angle < 90) {
        return positive_anchor;
    } else {
        return straight_anchor;
    }
}
