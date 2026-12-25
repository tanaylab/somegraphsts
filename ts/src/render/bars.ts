// The bar graphs: the bars graph (a single series of bars) and the series bars graph (several series of bars). Both may
// have annotations of the bars. This validates them, then draws them as Plotly figures.

import {
    type AnnotationData,
    type AxisConfiguration,
    type BarsConfiguration,
    BarsGraph,
    type BarsGraphConfiguration,
    type BarsGraphData,
    type FontConfiguration,
    type LegendConfiguration,
    type MaybePixelSize,
    type PixelSize,
    ScaleConfiguration,
    type SeriesBarsGraph,
    type SeriesBarsGraphConfiguration,
    type SeriesBarsGraphData,
    type SeriesData,
    type ValuesOrientation,
} from "../schema/types.ts";
import { InvalidGraphError, location, type NumberArray, type Where } from "../schema_support.ts";
import {
    type AxisFacts,
    cosd,
    hovered_point_index,
    is_categorical_palette,
    type LaidOutFigure,
    type MaybeRange,
    NOT_POSITIONED_REASON,
    parts_hover,
    type PlotlyObject,
    type Range,
    sind,
    type Size,
    sub_graphs_gap,
    type TraceHover,
    validate_annotation_size,
    validate_annotations,
    validate_axis_configuration,
    validate_axis_fields,
    validate_bands_configuration,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_font_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_some_are_shown,
    validate_sub_graphs_configuration,
} from "./common.ts";
import {
    add_labels,
    annotation_stack_position,
    annotations_names_anchor,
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
    drawn_color,
    entities_hover,
    type EntityHover,
    final_scaled_range,
    finalize_layout,
    least_plot_pixel_size,
    legend_side_panel_items,
    type LegendKind,
    masked_hover,
    masked_indices,
    masked_values,
    numeric_values,
    type PixelsSpent,
    place_side_panel,
    PLOTLY_ANNOTATION_PADDING,
    plotly_axis,
    plotly_axis_values,
    plotly_figure,
    plotly_font,
    plotly_layout,
    plotly_legend,
    plotly_sub_graph_axes,
    plotly_sub_graph_domain,
    plotly_title,
    type PlotlyLayout,
    push_horizontal_bands_shapes,
    push_vertical_bands_shapes,
    rotated_label_extent,
    scale_axis_value,
    scale_axis_values,
    scaled_zero,
    type ScreenPoint,
    set_layout_axis,
    set_layout_colorscale,
    set_layout_legend,
    set_layout_margins,
    shared_values_title,
    type SidePanelItem,
    SidesContent,
    slanted_tick_labels_overlap_shifts,
    spent_pixels,
    sub_graphs_gaps,
    sub_graphs_overheads,
    type SubGraph,
    type SubGraphs,
    text_size,
    tick_labels_gap,
    tick_labels_reach_before_start,
    trace_uid,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
} from "./utilities.ts";
import {
    number_text,
    validate_is_at_least,
    validate_is_color,
    validate_mask_is_not_empty,
    validate_order_is_permutation,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
    vector_number_type,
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
    if (graph instanceof BarsGraph) {
        validate_bars_graph_data(["data"], graph.data);
        validate_bars_graph_configuration(["configuration"], graph.configuration);
        validate_bars_graph(graph);
    } else {
        validate_series_bars_graph_data(["data"], graph.data);
        validate_series_bars_graph_configuration(["configuration"], graph.configuration);
        validate_series_bars_graph(graph);
    }
}

/**
 * The Plotly figure of a bar graph, after validating it, with its sizes (see `graph_to_figure`).
 *
 * @param graph The graph.
 * @param free_size The size of the figure along the dimensions which its configuration leaves free, if any.
 * @param hover_per_trace Gets the hover of each trace with hovers, by the trace's (0-based) index.
 * @returns The figure, with its sizes.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function any_bars_graph_to_figure(
    graph: AnyBarsGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    validate_any_bars_graph(graph);
    return graph instanceof BarsGraph
        ? bars_graph_to_figure(graph, free_size, hover_per_trace)
        : series_bars_graph_to_figure(graph, free_size, hover_per_trace);
}

// Validate the configuration of the bars: the gap between them is at least 0.
function validate_bars_configuration(where: Where, bars: BarsConfiguration): void {
    validate_is_at_least([...where, "gap"], bars.gap, 0, "integer");
}

/**
 * What a bars graph or a series bars graph draws of one of its axes: the value axis isn't positioned, and the bar axis
 * shows the names of the bars, so it isn't numeric.
 *
 * @param axis_field The field of the axis in the configuration of the graph.
 * @returns What the graph draws of the axis.
 */
export function bars_axis_facts(axis_field: string): AxisFacts {
    switch (axis_field) {
        case "value_axis":
            return { not_positioned_reason: NOT_POSITIONED_REASON };
        case "bar_axis":
            return { not_numeric_reason: "for the names of the bars" };
        default:
            throw new Error(`internal error: no ${axis_field} in a bars graph`); // ONLY SEEMS TESTED
    }
}

// Validate the axes of the configuration of a bars graph or a series bars graph (see `bars_axis_facts`). The bar axis
// can't be at a `ValuePosition`.
function validate_bars_axes(where: Where, configuration: BarsGraphConfiguration | SeriesBarsGraphConfiguration): void {
    validate_axis_configuration([...where, "value_axis"], configuration.value_axis);
    validate_axis_fields(where, configuration, "value_axis", bars_axis_facts("value_axis"));

    const bar_axis_where = [...where, "bar_axis"];
    validate_axis_configuration(bar_axis_where, configuration.bar_axis);
    if (configuration.bar_axis.position === "ValuePosition") {
        const position_where = [...bar_axis_where, "position"];
        throw new InvalidGraphError(position_where, `unsupported ${location(position_where)}: ValuePosition`);
    }
    validate_axis_fields(where, configuration, "bar_axis", bars_axis_facts("bar_axis"));
}

// Validate the configuration of a bars graph. A bars graph has no legend of its own, so only continuous colors may be
// shown (in a color bar).
function validate_bars_graph_configuration(where: Where, configuration: BarsGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_bars_axes(where, configuration);
    validate_bands_configuration([...where, "value_bands"], configuration.value_bands, configuration.value_axis);
    validate_colors_configuration([...where, "colors"], configuration.colors);
    validate_bars_configuration([...where, "bars"], configuration.bars);
    validate_annotation_size([...where, "annotations"], configuration.annotations);
    validate_font_configuration([...where, "annotations_font"], configuration.annotations_font);

    if (configuration.colors.legend.show && is_categorical_palette(configuration.colors.palette)) {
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

    validate_annotations(where, data, values_where, n_bars, data.bars.mask);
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

// The sizing of the data area of a bars graph. The annotations are stacked along the value axis, outside the data area,
// with their extra gap from the data (see `annotations_extra_gap`). The gaps between the bars are along the bar axis.
function bars_data_sizing(graph: BarsGraph): DataSizing {
    const configuration = graph.configuration;
    const overheads = sub_graphs_overheads({
        n_annotations: displayed_annotations(graph.data.annotations, graph.data.annotations_order).length,
        annotation_size: configuration.annotations,
        extra_data_gap: annotations_extra_gap(graph),
    });
    const gaps = bars_gaps(graph);
    const is_vertical = configuration.values_orientation === "VerticalValues";
    return {
        ...default_data_sizing(configuration.figure),
        overheads: is_vertical ? { width: [], height: overheads } : { width: overheads, height: [] },
        leading_overheads: annotations_leading_overheads(overheads, is_vertical),
        gaps: is_vertical ? { width: gaps, height: [] } : { width: [], height: gaps },
    };
}

// The leading overheads of a bar graph, whose `overheads` are its annotations along the value axis (see `DataSizing`).
// The annotations are at the start of the value axis: left of the bars if it is horizontal, else below them.
function annotations_leading_overheads(overheads: PixelsSpent, is_vertical: boolean): Size {
    return { width: is_vertical ? 0 : spent_pixels(overheads), height: 0 };
}

// The number of positions of the bars of a bar graph along the bar axis. For a bars graph, one per shown bar. For a
// series bars graph, one per entry which at least one shown series shows.
function n_bar_positions(graph: AnyBarsGraph): number {
    if (graph instanceof BarsGraph) {
        const mask = graph.data.bars.mask;
        return mask === null
            ? (graph.data.values.vector as NumberArray).length
            : mask.filter((is_shown) => is_shown).length;
    }

    const n_entries = series_n_bars(graph.data);
    const is_shown_per_entry = Array.from({ length: n_entries }, () => false);
    for (const series of graph.data.series) {
        if (series.is_shown) {
            const series_mask = combined_mask(graph.data.bars.mask, series.bars.mask);
            if (series_mask === null) {
                return n_entries;
            }
            series_mask.forEach((is_shown, index) => {
                is_shown_per_entry[index] ||= is_shown;
            });
        }
    }
    return is_shown_per_entry.filter((is_shown) => is_shown).length;
}

// The pixels of the gaps between the bars of a bar graph, along the bar axis. Plotly puts half a gap on each side of
// each position.
function bars_gaps(graph: AnyBarsGraph): PixelsSpent {
    const gap = graph.configuration.bars.gap;
    const n_positions = n_bar_positions(graph);
    if (gap === 0) {
        return [];
    }
    return [[`${String(n_positions)} gaps between bars of ${String(gap)}`, n_positions * gap]];
}

// The Plotly figure of a valid bars graph, with its sizes (see `graph_to_figure`).
function bars_graph_to_figure(
    graph: BarsGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const value_scale = configuration.value_axis.scale;
    const annotations_data = displayed_annotations(data.annotations, data.annotations_order);
    const sub_graphs = bars_sub_graphs(graph, annotations_data.length);

    // The values were validated to be numeric.
    const values = numeric_values(data.values) as NumberArray;
    const n_bars = values.length;
    const mask = data.bars.mask;
    const order = data.bars.order;

    // Default names are given before masking, so hidden bars don't shift the names of the rest.
    const default_names = data.bars.names ?? Array.from({ length: n_bars }, (_value, index) => String(index + 1));
    const names = masked_values(default_names, mask, order);
    const entry_hover = entities_hover(data.bars, configuration.bar_axis.title);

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
        uid: trace_uid("Bars", null, null),
        sub_graph: bars_sub_graph(1, sub_graphs),
        basis_sub_graph: null,
        values: masked_values(values, mask, order),
        value_scale,
        values_orientation: configuration.values_orientation,
        color:
            masked_values<string | number>(colors.final_colors_values, mask, order) ??
            colors.colors_configuration.fixed,
        colors,
        hover: masked_hover(entry_hover, n_bars, mask, order),
        hover_per_trace,
        names,
        name: null,
        is_shown_in_legend: false,
    });

    const has_legend_only_traces = { value: false };
    const annotations_colors = push_annotations_traces(traces, {
        names: default_names,
        is_grid_shown: configuration.value_axis.show_grid,
        values_orientation: configuration.values_orientation,
        next_colors_scale_index,
        has_legend_only_traces,
        next_legend_index: { value: 0 },
        annotations_data,
        sub_graphs,
        entry_hover,
        hover_per_trace,
        mask,
        order: masked_indices(n_bars, mask, order),
    });

    return bars_figure(graph, free_size, traces, {
        has_hovers: entry_hover !== null,
        series_legend_labels: [],
        implicit_values_range: implicit_value_ranges(graph).common,
        specific_scaled_ranges: null,
        colors,
        annotations_data,
        annotations_colors,
        has_legend_only_traces: has_legend_only_traces.value,
    });
}

// The Plotly figure of the `traces` of a bar graph, with its layout (see `bars_layout`) for the final size of the
// figure (see `finalize_layout` for the `free_size`), and its sizes.
function bars_figure(
    graph: AnyBarsGraph,
    free_size: PixelSize | null,
    traces: readonly PlotlyObject[],
    options: Omit<BarsLayoutOptions, "size" | "plot_size" | "sides_content" | "has_tick_names">,
): LaidOutFigure {
    const sizing = graph instanceof BarsGraph ? bars_data_sizing(graph) : series_bars_data_sizing(graph);
    const [layout, sizes] = finalize_layout(graph.configuration.figure, sizing, free_size, (size, plot_size) =>
        bars_layout(graph, {
            ...options,
            size,
            plot_size,
            sides_content: new SidesContent(least_plot_pixel_size(sizing), plot_size),
            has_tick_names: graph.data.bars.names !== null,
        }),
    );
    return { figure: plotly_figure(traces, layout), sizes };
}

// The sub-graphs of a bar graph along its value axis, with `n_annotations` and their extra gap from the data (see
// `annotations_extra_gap`). A bars graph has a single graph. A series bars graph has a value axis per series or per
// side of a pair (see `series_arrangement`).
function bars_sub_graphs(graph: AnyBarsGraph, n_annotations: number): SubGraphs {
    const annotation_size = graph.configuration.annotations;
    const is_vertical = graph.configuration.values_orientation === "VerticalValues";
    const extra_data_gap = annotations_extra_gap(graph);
    if (graph instanceof BarsGraph) {
        return {
            n_graphs: 1,
            graphs_gap: null,
            is_mirrored: false,
            n_annotations,
            annotation_size,
            is_vertical,
            extra_data_gap,
        };
    }
    const configuration = graph.configuration;
    return {
        n_graphs: series_arrangement(graph).n_axes,
        graphs_gap: value_axes_gap(configuration),
        is_mirrored: configuration.mirrored,
        n_annotations,
        annotation_size,
        is_vertical,
        extra_data_gap,
    };
}

// The pixels between a tick label of the value axis and the annotations, at the least.
const TICK_LABEL_CLEARANCE = 2;

// The pixels the annotations of a bar graph keep from its data, beyond their own gaps. They keep each annotation's
// label at least `TICK_LABEL_CLEARANCE` from the tick labels of the value axis. A straight label (horizontal or
// vertical) reaches toward the data. The tick labels reach back past the start of the data (see
// `tick_labels_reach_before_start`). Both reaches and the clearance must fit between the label's annotation and the
// data. A slanted label is parallel to the tick labels, so it may also sit beside them (see
// `slanted_tick_labels_overlap_shifts`). This is 0 without annotations, or when the graph is mirrored.
function annotations_extra_gap(graph: AnyBarsGraph): number {
    const configuration = graph.configuration;
    const annotations_data = displayed_annotations(graph.data.annotations, graph.data.annotations_order);
    if (annotations_data.length === 0 || (!(graph instanceof BarsGraph) && graph.configuration.mirrored)) {
        return 0;
    }
    const font_family = configuration.figure.font_family;
    const ranges = implicit_value_ranges(graph);
    const first_range = ranges.specific === null ? ranges.common : (ranges.specific[0] as MaybeRange);
    const value_axis = configuration.value_axis;
    const scaled_range = final_scaled_range(first_range, value_axis.scale);
    const is_vertical_axis = configuration.values_orientation === "VerticalValues";
    const least_size = least_net_data_size(graph);
    let least_length = is_vertical_axis ? least_size.height : least_size.width;
    if (ranges.specific !== null) {
        least_length /= ranges.specific.length;
    }

    const annotations_font = configuration.annotations_font;
    const font_size = annotations_font.size;
    const screen_angle = annotation_label_screen_angle(value_axis.ticks_angle, is_vertical_axis);
    const is_straight = screen_angle === -90 || screen_angle === 0 || screen_angle === 90;
    const ticks_reach = is_straight
        ? tick_labels_reach_before_start(value_axis, scaled_range, { is_vertical_axis, least_length, font_family })
        : 0;
    const annotation_size = configuration.annotations;
    const n_annotations = annotations_data.length;
    let extra_gap = 0;
    const overlap_shifts: (readonly [number, number])[] = [];
    annotations_data.forEach((annotation_data, annotation_index) => {
        const title = annotation_data.values.title ?? annotation_data.colors.title;
        if (title === null) {
            return;
        }
        const width = text_size(title, annotations_font, font_family).width;
        const stack_position = annotation_stack_position(annotation_index + 1, n_annotations, is_vertical_axis);
        // How far the data starts from the middle of the annotation, before any extra gap.
        const distance =
            (n_annotations - stack_position + 1) * (annotation_size.size + annotation_size.gap) -
            annotation_size.size / 2;
        if (is_straight) {
            const extent = rotated_label_extent({ width, height: font_size, screen_angle, is_vertical_axis });
            const label_reach = is_vertical_axis ? extent.before : extent.after;
            extra_gap = Math.max(extra_gap, label_reach + ticks_reach + TICK_LABEL_CLEARANCE - distance);
        } else {
            const anchor: ScreenPoint = is_vertical_axis ? [0, distance] : [-distance, 0];
            const [center_x, center_y] = slanted_annotation_label_center({
                width,
                font_size,
                screen_angle,
                is_vertical_axis,
            });
            overlap_shifts.push(
                ...slanted_tick_labels_overlap_shifts(value_axis, scaled_range, {
                    is_vertical_axis,
                    least_length,
                    label_center: [anchor[0] + center_x, anchor[1] + center_y],
                    label_width: width,
                    clearance: TICK_LABEL_CLEARANCE,
                    font_family,
                }),
            );
        }
    });

    // The least extra gap outside all the overlaps.
    overlap_shifts.sort(([first_low, first_high], [second_low, second_high]) =>
        first_low === second_low ? first_high - second_high : first_low - second_low,
    );
    for (const [low_shift, high_shift] of overlap_shifts) {
        if (low_shift < extra_gap && extra_gap < high_shift) {
            extra_gap = high_shift;
        }
    }
    return Math.ceil(extra_gap);
}

// The screen angle of the label of an annotation. The label lines up with the tick labels of the value axis, which is
// vertical if `is_vertical_axis`. The label is rotated like these tick labels. If their `ticks_angle` isn't set, a
// label beside a vertical axis is horizontal. A label below a horizontal axis then stands up, so the labels of narrow
// annotations side by side don't overlap.
function annotation_label_screen_angle(ticks_angle: number | null, is_vertical_axis: boolean): number {
    if (ticks_angle === null) {
        return is_vertical_axis ? 0 : -90;
    }
    return axis_screen_ticks_angle(ticks_angle, is_vertical_axis);
}

// The center of the label of an annotation, `width` pixels wide and `font_size` tall, drawn at a slanted `screen_angle`
// beside a value axis (vertical if `is_vertical_axis`). It is relative to the label's anchor. Plotly rotates the
// label's box (with its padding), and places the bounding box of the result by the anchors `push_plotly_annotation`
// gives it. The label is in the middle of this bounding box.
function slanted_annotation_label_center(options: {
    readonly width: number;
    readonly font_size: number;
    readonly screen_angle: number;
    readonly is_vertical_axis: boolean;
}): ScreenPoint {
    const { width, font_size, screen_angle, is_vertical_axis } = options;
    const box_width = Math.round(width + 2 * PLOTLY_ANNOTATION_PADDING);
    const box_height = Math.round(font_size + 2 * PLOTLY_ANNOTATION_PADDING);
    const cosine = Math.abs(cosd(screen_angle));
    const sine = Math.abs(sind(screen_angle));
    const half_x_size = (box_width * cosine + box_height * sine) / 2;
    const half_y_size = (box_width * sine + box_height * cosine) / 2;
    if (is_vertical_axis) {
        return [-half_x_size, screen_angle < 0 ? half_y_size : -half_y_size];
    }
    return [screen_angle > 0 ? half_x_size : -half_x_size, half_y_size];
}

// The sub-graph of a value axis (of a 1-based `index`) or of an annotation (the negated 1-based `index` of the
// annotation), among the `sub_graphs` of a bar graph.
function bars_sub_graph(index: number, sub_graphs: SubGraphs): SubGraph {
    return { index, ...sub_graphs };
}

// Validate the configuration of a series bars graph. Stacking can't be combined with separate sub-graphs, nor with a
// log scale value axis.
function validate_series_bars_graph_configuration(where: Where, configuration: SeriesBarsGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_bars_axes(where, configuration);
    validate_bars_configuration([...where, "bars"], configuration.bars);
    validate_annotation_size([...where, "annotations"], configuration.annotations);
    validate_font_configuration([...where, "annotations_font"], configuration.annotations_font);
    validate_sub_graphs_configuration([...where, "sub_graphs"], configuration.sub_graphs);

    const stacking_where = [...where, "stacking"];
    if (configuration.stacking !== null && configuration.sub_graphs.separate) {
        // SomeGraphs.jl's message ends with a newline.
        throw new InvalidGraphError(
            stacking_where,
            `can't specify both ${location(stacking_where)}\n` +
                `and ${location([...where, "sub_graphs", "separate"])}\n`,
        );
    }
    if (configuration.stacking !== null && configuration.value_axis.scale.log_base !== null) {
        throw new InvalidGraphError(
            stacking_where,
            `can't specify both ${location(stacking_where)} ` +
                `and ${location([...where, "value_axis", "scale", "log_base"])}`,
        );
    }
}

// Validate one series of a series bars graph. Its values are required, numeric, finite and not empty. Every per-bar
// vector of its bars has an entry per bar. Its bars can't have an order, since they line up with the shared bars. Its
// color (if any) is a color.
function validate_series_data(where: Where, series: SeriesData): void {
    const values_where = [...where, "values", "vector"];
    const values = validate_numeric_values(values_where, series.values.vector, true);
    validate_vector_is_not_empty(values_where, values);
    const n_bars = values.length;

    const bars_where = [...where, "bars"];
    validate_vector_length([...bars_where, "names"], series.bars.names, values_where, n_bars);
    validate_hover_lines_length(bars_where, series.bars.hover_lines, values_where, n_bars);
    validate_hover_formats(bars_where, series.bars.hover_lines);
    validate_vector_length([...bars_where, "mask"], series.bars.mask, values_where, n_bars);
    validate_entities_order(bars_where, series.bars, values_where, n_bars, { is_ordered: false });
    validate_is_color([...where, "color"], series.color);
}

// Validate the data of a series bars graph. There are some series, each valid, all with the same number of bars, and
// some of them are shown. Every per-bar vector of the shared bars has an entry per bar, and so does each annotation.
// The shared mask and each shown series show some bars. The orders of the series and of the annotations have an entry
// per series and per annotation. The series share the title of their values.
function validate_series_bars_graph_data(where: Where, data: SeriesBarsGraphData): void {
    const series_where = [...where, "series"];
    validate_vector_is_not_empty(series_where, data.series);
    validate_vector_entries(series_where, data.series, null, (series, entry_where) => {
        validate_series_data(entry_where, series);
    });

    const first_values_where = [...series_where, 0, "values", "vector"];
    const n_bars = series_n_bars(data);
    data.series.forEach((series, series_index) => {
        validate_vector_length(
            [...series_where, series_index, "values", "vector"],
            series.values.vector,
            first_values_where,
            n_bars,
        );
    });

    validate_vector_length([...where, "order"], data.order, series_where, data.series.length);
    validate_order_is_permutation([...where, "order"], data.order);
    validate_some_are_shown(series_where, data.series);

    const bars_where = [...where, "bars"];
    const mask_where = [...bars_where, "mask"];
    validate_vector_length([...bars_where, "names"], data.bars.names, first_values_where, n_bars);
    validate_hover_lines_length(bars_where, data.bars.hover_lines, first_values_where, n_bars);
    validate_hover_formats(bars_where, data.bars.hover_lines);
    validate_vector_length(mask_where, data.bars.mask, first_values_where, n_bars);
    validate_mask_is_not_empty(mask_where, data.bars.mask);
    data.series.forEach((series, series_index) => {
        if (series.is_shown) {
            const shared_mask = data.bars.mask;
            if (shared_mask === null) {
                validate_mask_is_not_empty([...series_where, series_index, "bars", "mask"], series.bars.mask);
            } else if (!(combined_mask(shared_mask, series.bars.mask) as readonly boolean[]).includes(true)) {
                throw new InvalidGraphError(
                    mask_where,
                    `all entries hidden by ${location(mask_where)} & series[${String(series_index)}].bars.mask`,
                );
            }
        }
    });
    validate_entities_order(bars_where, data.bars, first_values_where, n_bars, { is_ordered: true });

    validate_annotations(where, data, first_values_where, n_bars, data.bars.mask);

    shared_values_title(
        series_where,
        "values",
        data.series.map((series) => series.values),
    );
}

// The number of bars of each series of the data of a series bars graph, which was validated to have some series of
// numeric values.
function series_n_bars(data: SeriesBarsGraphData): number {
    return ((data.series[0] as SeriesData).values.vector as NumberArray).length;
}

// Validate the combination of the data and the configuration of a series bars graph. Along a log scale value axis,
// the values plus the axis' log regularization must be above zero. Stacking fractions requires non-negative (scaled)
// values. Stacking adds up the series bar by bar, so the bars of one series can't be masked on their own. Separate
// sub-graphs title each value axis by the name of its series, so the series can't also have a title of their values.
// Mirrored, the series are pairs, so there is an even number of them. Stacking values requires non-negative values,
// except in the lowest series of each value axis (see `validate_stacked_values`).
function validate_series_bars_graph(graph: SeriesBarsGraph): void {
    const configuration = graph.configuration;
    const stacking_where = ["configuration", "stacking"];
    graph.data.series.forEach((series, series_index) => {
        const series_where = ["data", "series", series_index];
        const values_where = [...series_where, "values", "vector"];
        // The values were validated to be numeric.
        const values = numeric_values(series.values) as NumberArray;
        validate_values(values_where, values, ["configuration", "value_axis"], configuration.value_axis);

        if (configuration.stacking === "StackFractions") {
            validate_vector_entries(values_where, values, null, (value, value_where) => {
                const scaled_value = scale_axis_value(configuration.value_axis.scale, value);
                if (scaled_value < 0) {
                    throw new InvalidGraphError(
                        value_where,
                        `too low scaled ${location(value_where)}: ${number_text(scaled_value, "float64")}\n` +
                            "is not at least: 0\n" +
                            `when using ${location(stacking_where)}: StackFractions`,
                    );
                }
            });
        }

        if (configuration.stacking !== null && series.bars.mask !== null) {
            const mask_where = [...series_where, "bars", "mask"];
            throw new InvalidGraphError(
                mask_where,
                `can't specify both ${location(mask_where)}\nand ${location(stacking_where)}`,
            );
        }
    });

    const arrangement = series_arrangement(graph);
    if (
        series_value_axis_title(graph) !== null &&
        arrangement.series_indices.some(
            (series_index) => (graph.data.series[series_index] as SeriesData).name !== null,
        ) &&
        configuration.sub_graphs.separate
    ) {
        throw new InvalidGraphError(
            ["data", "series"],
            "can't specify both graph.data.series[*].values.title and graph.data.series[*].name\n" +
                `together with ${location(["configuration", "sub_graphs", "separate"])}`,
        );
    }

    const n_series = graph.data.series.length;
    if (configuration.mirrored && n_series % 2 !== 0) {
        const series_where = ["data", "series"];
        throw new InvalidGraphError(
            series_where,
            `odd number of ${location(series_where)}: ${String(n_series)}\n` +
                `when using ${location(["configuration", "mirrored"])}`,
        );
    }

    if (configuration.stacking === "StackValues") {
        validate_stacked_values(graph, arrangement);
    }
}

// Validate the values of a series bars graph (whose series have an `arrangement`) which stacks its values. Each bar of
// a stack starts where the bar below it ends, so only the lowest series of each value axis (the first one drawn on it)
// may have negative values. Every value of every other series must be at least 0, including the values of hidden bars
// and of hidden series.
function validate_stacked_values(graph: SeriesBarsGraph, arrangement: SeriesArrangement): void {
    const { series_indices, axis_indices } = arrangement;
    const lowest_series_indices = series_indices.filter(
        (_series_index, position) => axis_indices.indexOf(axis_indices[position] as number) === position,
    );
    graph.data.series.forEach((series, series_index) => {
        if (!lowest_series_indices.includes(series_index)) {
            const values_where = ["data", "series", series_index, "values", "vector"];
            // The values were validated to be numeric.
            const values = numeric_values(series.values) as NumberArray;
            validate_vector_entries(values_where, values, null, (value, value_where) => {
                if (value < 0) {
                    throw new InvalidGraphError(
                        value_where,
                        `too low ${location(value_where)}: ${number_text(value, vector_number_type(values))}\n` +
                            "is not at least: 0\n" +
                            `when using ${location(["configuration", "stacking"])}: StackValues`,
                    );
                }
            });
        }
    });
}

// How the series of a series bars graph are laid out: the (0-based) indices of the series which are drawn, in the
// order they are drawn in, the (1-based) value axis each of them is drawn on, and the number of value axes.
interface SeriesArrangement {
    readonly series_indices: readonly number[];
    readonly axis_indices: readonly number[];
    readonly n_axes: number;
}

// Lay out the series of a series bars graph: reorder them by the `order`, then leave out the ones which aren't
// `is_shown`. Separate sub-graphs have a value axis per shown series, and otherwise they share one.
//
// Mirrored, the series are paired by adjacent positions in the order, and the pairing is what `is_shown` may not
// disturb. Hiding one side leaves the other where it is, and a pair is left out only when neither of its sides is
// shown. Each side of a pair has a value axis. Separate sub-graphs have a pair of value axes per shown pair, and
// otherwise all the pairs share one pair of them.
function series_arrangement(graph: SeriesBarsGraph): SeriesArrangement {
    const series = graph.data.series;
    const order = graph.data.order;
    const ordered_indices = order === null ? series.map((_series, index) => index) : Array.from(order);
    const is_separate = graph.configuration.sub_graphs.separate;
    const is_shown = (series_index: number) => (series[series_index] as SeriesData).is_shown;

    const series_indices: number[] = [];
    const axis_indices: number[] = [];

    if (!graph.configuration.mirrored) {
        for (const series_index of ordered_indices) {
            if (is_shown(series_index)) {
                series_indices.push(series_index);
                axis_indices.push(is_separate ? series_indices.length : 1);
            }
        }
        return { series_indices, axis_indices, n_axes: is_separate ? series_indices.length : 1 };
    }

    let n_pairs = 0;
    for (let pair_position = 0; pair_position < Math.floor(ordered_indices.length / 2); pair_position += 1) {
        const sides_indices = ordered_indices.slice(2 * pair_position, 2 * pair_position + 2);
        if (sides_indices.some(is_shown)) {
            n_pairs += 1;
            sides_indices.forEach((side_index, side) => {
                if (is_shown(side_index)) {
                    series_indices.push(side_index);
                    axis_indices.push(is_separate ? 2 * (n_pairs - 1) + side + 1 : side + 1);
                }
            });
        }
    }
    return { series_indices, axis_indices, n_axes: is_separate ? 2 * n_pairs : 2 };
}

// The title of the values shared by the series of a series bars graph, if any.
function series_value_axis_title(graph: SeriesBarsGraph): string | null {
    return shared_values_title(
        ["data", "series"],
        "values",
        graph.data.series.map((series) => series.values),
    );
}

// The combination of the mask shared by all the series and the mask of one series (if any).
function combined_mask(
    shared_mask: readonly boolean[] | null,
    series_mask: readonly boolean[] | null,
): readonly boolean[] | null {
    if (shared_mask === null) {
        return series_mask;
    } else if (series_mask === null) {
        return shared_mask;
    } else {
        return shared_mask.map((is_shown, index) => is_shown && series_mask[index] === true);
    }
}

// Whether the annotations of a series bars graph (whose series have an `arrangement`) are the spine between the two
// sides of a mirrored graph (see `plotly_sub_graph_domain`), which is inside its data area.
function is_annotations_spine(graph: SeriesBarsGraph, arrangement: SeriesArrangement): boolean {
    return (
        graph.configuration.mirrored &&
        arrangement.n_axes === 2 &&
        displayed_annotations(graph.data.annotations, graph.data.annotations_order).length > 0
    );
}

// The sizing of the data area of a series bars graph. The annotations are stacked along the value axis, outside the
// data area (with their extra gap from the data, see `annotations_extra_gap`) unless they are the spine between the two
// sides of a mirrored graph. The value axes are placed along the value axis, with the gaps between them inside the data
// area. The gaps between the bars are along the bar axis. The least net size is `least_net_data_size`.
function series_bars_data_sizing(graph: SeriesBarsGraph): DataSizing {
    const configuration = graph.configuration;
    const arrangement = series_arrangement(graph);
    const annotations_overheads = sub_graphs_overheads({
        n_annotations: displayed_annotations(graph.data.annotations, graph.data.annotations_order).length,
        annotation_size: configuration.annotations,
        extra_data_gap: annotations_extra_gap(graph),
    });
    const is_spine = is_annotations_spine(graph, arrangement);
    const overheads = is_spine ? [] : annotations_overheads;
    const value_axes_gaps = [
        ...sub_graphs_gaps({
            n_graphs: arrangement.n_axes,
            graphs_gap: sub_graphs_gap(configuration.sub_graphs),
            is_mirrored: configuration.mirrored,
        }),
        ...(is_spine ? annotations_overheads : []),
    ];
    const bar_gaps = bars_gaps(graph);

    const is_vertical = configuration.values_orientation === "VerticalValues";
    return {
        overheads: is_vertical ? { width: [], height: overheads } : { width: overheads, height: [] },
        leading_overheads: annotations_leading_overheads(overheads, is_vertical),
        gaps: is_vertical ? { width: bar_gaps, height: value_axes_gaps } : { width: value_axes_gaps, height: bar_gaps },
        least_net_size: least_net_data_size(graph),
    };
}

// The least size of the net data area of a bar graph: the configured minimal net data size. Each separate sub-graph of
// a series bars graph (a series, or a pair of series if mirrored) is at least the `minimal_size` along the value axis.
function least_net_data_size(graph: AnyBarsGraph): Size {
    const configuration = graph.configuration;
    const { width, height } = default_data_sizing(configuration.figure).least_net_size;
    if (graph instanceof BarsGraph || !graph.configuration.sub_graphs.separate) {
        return { width, height };
    }
    const n_axes = series_arrangement(graph).n_axes;
    const n_sub_graphs = graph.configuration.mirrored ? n_axes / 2 : n_axes;
    const least_value_length = n_sub_graphs * graph.configuration.sub_graphs.minimal_size;
    return configuration.values_orientation === "VerticalValues"
        ? { width, height: Math.max(height, least_value_length) }
        : { width: Math.max(width, least_value_length), height };
}

// The value axis of the other side of the same pair (of a 1-based `value_axis_index`), which shows the same range, so
// that both sides are drawn to the same scale.
function mirror_value_axis_index(value_axis_index: number): number {
    return value_axis_index + (value_axis_index % 2 === 1 ? 1 : -1);
}

// The (1-based) value axes whose ranges cover the values drawn on a value axis (of a 1-based `value_axis_index`).
// Mirrored, this is both sides of its pair.
function range_axes_indices(value_axis_index: number, is_mirrored: boolean): number[] {
    return is_mirrored ? [value_axis_index, mirror_value_axis_index(value_axis_index)] : [value_axis_index];
}

// The pixels between the value axes of a series bars graph, or `null` if they are drawn on top of each other.
// Mirrored, the two axes of a pair are adjacent whether or not the pairs are separate sub-graphs, so their gap is an
// explicit zero, which keeps them apart.
function value_axes_gap(configuration: SeriesBarsGraphConfiguration): number | null {
    const gap = sub_graphs_gap(configuration.sub_graphs);
    return configuration.mirrored ? (gap ?? 0) : gap;
}

// The Plotly figure of a valid series bars graph, with its sizes (see `graph_to_figure`).
function series_bars_graph_to_figure(
    graph: SeriesBarsGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const value_scale = configuration.value_axis.scale;
    const bar_axis_title = configuration.bar_axis.title;
    const stacking = configuration.stacking;
    const { series_indices, axis_indices, n_axes } = series_arrangement(graph);
    const annotations_data = displayed_annotations(data.annotations, data.annotations_order);
    const sub_graphs = bars_sub_graphs(graph, annotations_data.length);
    const n_bars = series_n_bars(data);
    const shared_mask = data.bars.mask;
    const shared_order = data.bars.order;

    // Default names are given before masking, so hidden bars don't shift the names of the rest.
    const default_names = data.bars.names ?? Array.from({ length: n_bars }, (_value, index) => String(index + 1));
    const shared_hover = entities_hover(data.bars, bar_axis_title);

    // Stacked fractions divide each series by the totals of the (scaled) values of the shown bars of its axis. An axis
    // without shown series (one side of a mirrored pair) has none.
    const total_scaled_values_per_axis: (number[] | null)[] = Array.from({ length: n_axes }, () => null);

    // Only named series are shown in the legend, which separate sub-graphs don't have.
    const is_legend_shown =
        !configuration.sub_graphs.separate &&
        series_indices.some((series_index) => (data.series[series_index] as SeriesData).name !== null);
    let has_hovers = false;

    const traces: PlotlyObject[] = [];
    const series_bar_traces: BarTrace[] = [];
    for (const [position, series_index] of series_indices.entries()) {
        const series = data.series[series_index] as SeriesData;
        const axis_index = axis_indices[position] as number;
        const series_mask = combined_mask(shared_mask, series.bars.mask);
        // The values were validated to be numeric.
        const all_values = numeric_values(series.values) as NumberArray;
        const values = masked_values(all_values, series_mask, shared_order);

        const series_hover = series.hover;
        const series_bar_hover = entities_hover(series.bars, bar_axis_title);
        const bar_hover =
            series_hover === null && shared_hover === null && series_bar_hover === null
                ? null
                : (index: number): string =>
                      parts_hover(
                          series_hover,
                          shared_hover?.(index) ?? null,
                          series_bar_hover?.(index) ?? null,
                      ) as string;
        has_hovers ||= bar_hover !== null;

        const bar_trace = push_bar_trace(traces, {
            uid: trace_uid("Series", series_index, null),
            sub_graph: bars_sub_graph(axis_index, sub_graphs),
            basis_sub_graph: null,
            values,
            value_scale,
            values_orientation: configuration.values_orientation,
            color: series.color,
            colors: null,
            hover: masked_hover(bar_hover, all_values.length, series_mask, shared_order),
            hover_per_trace,
            names: masked_values(default_names, series_mask, shared_order),
            name: series.name,
            is_shown_in_legend: is_legend_shown && series.name !== null,
        });
        series_bar_traces.push(bar_trace);

        if (stacking === "StackFractions") {
            const total_scaled_values = total_scaled_values_per_axis[axis_index - 1] ?? null;
            if (total_scaled_values === null) {
                total_scaled_values_per_axis[axis_index - 1] = [...bar_trace.scaled_values];
            } else {
                bar_trace.scaled_values.forEach((scaled_value, index) => {
                    total_scaled_values[index] = (total_scaled_values[index] as number) + scaled_value;
                });
            }
        }
    }

    // Each bar is its part of the total of its axis (or its percent, on a percent value axis). A total of 0 leaves its
    // bars as they are.
    if (stacking === "StackFractions") {
        const fraction_scale = value_scale.percent ? 100 : 1;
        const values_key = configuration.values_orientation === "VerticalValues" ? "y" : "x";
        series_bar_traces.forEach(({ trace, scaled_values }, position) => {
            const total_scaled_values = total_scaled_values_per_axis[
                (axis_indices[position] as number) - 1
            ] as readonly number[];
            trace[values_key] = scaled_values.map((scaled_value, index) => {
                const total_scaled_value = total_scaled_values[index] as number;
                return (scaled_value / (total_scaled_value === 0 ? 1 : total_scaled_value)) * fraction_scale;
            });
        });
    }

    const has_legend_only_traces = { value: false };
    const annotations_colors = push_annotations_traces(traces, {
        names: default_names,
        is_grid_shown: configuration.value_axis.show_grid,
        values_orientation: configuration.values_orientation,
        next_colors_scale_index: { value: 1 },
        has_legend_only_traces,
        next_legend_index: { value: is_legend_shown ? 1 : 0 },
        annotations_data,
        sub_graphs,
        entry_hover: shared_hover,
        hover_per_trace,
        mask: shared_mask,
        order: masked_indices(n_bars, shared_mask, shared_order),
    });

    const series_legend_labels = is_legend_shown
        ? series_indices.flatMap((series_index) => {
              const name = (data.series[series_index] as SeriesData).name;
              return name === null ? [] : [name];
          })
        : [];

    const ranges = implicit_value_ranges(graph);
    return bars_figure(graph, free_size, traces, {
        has_hovers,
        series_legend_labels,
        implicit_values_range: ranges.common,
        specific_scaled_ranges: ranges.specific,
        colors: null,
        annotations_data,
        annotations_colors,
        has_legend_only_traces: has_legend_only_traces.value,
    });
}

// The implicit ranges of the scaled values of the value axes of a bar graph, before an explicit range of the axis
// applies: the `common` one, and (for a series bars graph with several value axes) the `specific` one of each axis.
interface ImplicitValueRanges {
    readonly common: MaybeRange;
    readonly specific: MaybeRange[] | null;
}

// The implicit ranges of the scaled values of the value axes of a bar graph (see `ImplicitValueRanges`). They cover the
// shown values, the hidden ones (unless the axis' scale leaves them out), and 0 if the bar axis' line is at zero (see
// `collect_zero_range`). Each series of a series bars graph is covered by the range of its axis (and, mirrored, of the
// axis facing it). Stacked values start where the bar below them ends, so the ranges cover the running totals of each
// axis. Stacked fractions cover 0 to 1 (or 100%).
function implicit_value_ranges(graph: AnyBarsGraph): ImplicitValueRanges {
    const configuration = graph.configuration;
    const value_scale = configuration.value_axis.scale;
    let common: MaybeRange = { minimum: null, maximum: null };
    let specific: MaybeRange[] | null = null;

    if (graph instanceof BarsGraph) {
        // The values were validated to be numeric.
        const values = numeric_values(graph.data.values) as NumberArray;
        const mask = graph.data.bars.mask;
        const shown_values = masked_values(values, mask, graph.data.bars.order);
        collect_range(common, scale_axis_values(value_scale, shown_values, false));
        collect_hidden_range(common, value_scale, scale_axis_values(value_scale, values, false), mask);
    } else {
        const stacking = graph.configuration.stacking;
        const is_mirrored = graph.configuration.mirrored;
        const { series_indices, axis_indices, n_axes } = series_arrangement(graph);
        const shared_mask = graph.data.bars.mask;
        const shared_order = graph.data.bars.order;
        const specific_ranges: MaybeRange[] | null =
            n_axes === 1 ? null : Array.from({ length: n_axes }, () => ({ minimum: null, maximum: null }));
        specific = specific_ranges;

        if (stacking === "StackFractions") {
            const fraction_scale = value_scale.percent ? 100 : 1;
            common = { minimum: 0, maximum: fraction_scale };
            specific_ranges?.forEach((_range, axis_position) => {
                specific_ranges[axis_position] = { minimum: 0, maximum: fraction_scale };
            });
        } else {
            // The running totals of the (scaled) values of the shown bars, and of all the bars, of the stacked series
            // of each axis. An axis without shown series (one side of a mirrored pair) has none.
            const total_scaled_values_per_axis: (number[] | null)[] = Array.from({ length: n_axes }, () => null);
            const all_total_scaled_values_per_axis: (number[] | null)[] = Array.from({ length: n_axes }, () => null);
            for (const [position, series_index] of series_indices.entries()) {
                const series = graph.data.series[series_index] as SeriesData;
                const axis_index = axis_indices[position] as number;
                const series_mask = combined_mask(shared_mask, series.bars.mask);
                // The values were validated to be numeric.
                const all_values = numeric_values(series.values) as NumberArray;
                const values = masked_values(all_values, series_mask, shared_order);
                const scaled_values = scale_axis_values(value_scale, values, false);
                const all_scaled_values = scale_axis_values(value_scale, all_values, false);
                const ranges = [
                    common,
                    ...(specific_ranges === null
                        ? []
                        : range_axes_indices(axis_index, is_mirrored).map(
                              (range_axis_index) => specific_ranges[range_axis_index - 1] as MaybeRange,
                          )),
                ];

                if (stacking === null) {
                    for (const range of ranges) {
                        collect_range(range, scaled_values);
                        collect_hidden_range(range, value_scale, all_scaled_values, series_mask);
                    }
                } else {
                    const total_scaled_values = total_scaled_values_per_axis[axis_index - 1] ?? null;
                    const all_total_scaled_values = all_total_scaled_values_per_axis[axis_index - 1] ?? null;
                    if (total_scaled_values === null || all_total_scaled_values === null) {
                        total_scaled_values_per_axis[axis_index - 1] = [...scaled_values];
                        all_total_scaled_values_per_axis[axis_index - 1] = [...all_scaled_values];
                    } else {
                        scaled_values.forEach((scaled_value, index) => {
                            total_scaled_values[index] = (total_scaled_values[index] as number) + scaled_value;
                        });
                        all_scaled_values.forEach((scaled_value, index) => {
                            all_total_scaled_values[index] = (all_total_scaled_values[index] as number) + scaled_value;
                        });
                    }
                    for (const range of ranges) {
                        collect_range(range, total_scaled_values_per_axis[axis_index - 1] as number[]);
                        collect_hidden_range(
                            range,
                            value_scale,
                            all_total_scaled_values_per_axis[axis_index - 1] as number[],
                            shared_mask,
                        );
                    }
                }
            }
        }
    }

    collect_zero_range(common, configuration.value_axis, configuration.bar_axis);
    for (const specific_range of specific ?? []) {
        collect_zero_range(specific_range, configuration.value_axis, configuration.bar_axis);
    }
    return { common, specific };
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

// Push the Plotly trace of bars of `values` along the value axis (whose scale is the `value_scale`). The bars are
// placed along the other axis at their numeric `positions` (if any, e.g. the entries of a heatmap with gaps), each 1
// unit wide, else by their `names` (if any), else by their (1-based) indices. They are drawn in the axes of the
// `sub_graph` (along the values axis) and of the `basis_sub_graph` (if any, along the other axis). The bars have a
// `color` (if any): a single color, a color per bar, or a value per bar on the Plotly color axis of the `colors` (if
// any). The trace's `name` (if any) names it in the legend if it `is_shown_in_legend`. Plotly draws no hover label for
// a bar. If there is a `hover` of the bars (by their position), the `hover_per_trace` gets the hover of the trace
// instead, whose label is in the color of the hovered bar. The trace has the `uid` (see `trace_uid`).
function push_bar_trace(
    traces: PlotlyObject[],
    options: {
        readonly uid: string;
        readonly sub_graph: SubGraph;
        readonly basis_sub_graph: SubGraph | null;
        readonly values: readonly number[];
        readonly value_scale: ScaleConfiguration;
        readonly values_orientation: ValuesOrientation;
        readonly color: string | readonly (string | number)[] | null;
        readonly colors: ConfiguredColors | null;
        readonly hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly names: readonly string[] | null;
        readonly positions?: readonly number[] | null;
        readonly name: string | null;
        readonly is_shown_in_legend: boolean;
    },
): BarTrace {
    const { sub_graph, basis_sub_graph, values, value_scale, values_orientation, color, colors, hover } = options;
    const trace_index = traces.length;
    if (hover !== null) {
        options.hover_per_trace.set(trace_index, (point_number) => {
            const position = hovered_point_index(point_number, values.length);
            return { text: hover(position), color: drawn_color(color, position, trace_index, colors) };
        });
    }
    const positions = options.positions ?? null;
    const bar_positions =
        positions ?? options.names ?? Array.from({ length: values.length }, (_value, index) => String(index + 1));
    const [x_axis_index, x0, y_axis_index, y0] = plotly_sub_graph_axes({
        basis_sub_graph,
        values_sub_graph: sub_graph,
        values_orientation,
    });

    const scaled_values = scale_axis_values(value_scale, values, false);
    let plotly_values = plotly_axis_values(value_scale, scaled_values);
    let base: number | null = null;
    if (value_scale.log_base === "Log2Base") {
        base = FAR_BARS_BASE;
        plotly_values = plotly_values.map((plotly_value) => plotly_value - FAR_BARS_BASE);
    }

    const is_vertical = values_orientation === "VerticalValues";
    const trace = {
        type: "bar",
        uid: options.uid,
        x: is_vertical ? bar_positions : plotly_values,
        y: is_vertical ? plotly_values : bar_positions,
        x0,
        y0,
        base,
        xaxis: plotly_axis("x", x_axis_index, { is_short: true }),
        yaxis: plotly_axis("y", y_axis_index, { is_short: true }),
        name: options.name,
        // Plotly would widen bars which have gaps between them.
        width: positions === null ? null : 1,
        orientation: is_vertical ? "v" : "h",
        marker: { color, coloraxis: plotly_axis("color", colors?.colors_scale_index ?? null) },
        hoverinfo: "none",
        showlegend: options.is_shown_in_legend,
    };
    traces.push(trace);
    return { trace, scaled_values };
}

// A trace of bars which was pushed, and the scaled values of its bars.
interface BarTrace {
    readonly trace: PlotlyObject;
    readonly scaled_values: readonly number[];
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
        readonly sub_graphs: SubGraphs;
        readonly entry_hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly mask: readonly boolean[] | null;
        readonly order: readonly number[];
    },
): ConfiguredColors[] {
    const { annotations_data } = options;
    return annotations_data.map((annotation_data, annotation_index) =>
        push_annotation_traces(traces, {
            ...options,
            role: "Annotation",
            annotation_index: annotation_index + 1,
            annotation_data,
        }),
    );
}

/**
 * Push the traces of one annotation (of a 1-based `annotation_index` among the `sub_graphs`): a bar of the annotation's
 * color for each shown entry, and the legend-only traces of its categorical legend (if it is shown), each a Plotly
 * legend of its own. The legend has an entry for each category of the shown entries, except the empty one (see
 * `categorical_legend_labels`). It is shown only if it has an entry, and only then takes a Plotly legend's index. The
 * bars are pushed last. The annotation's values, the `entry_hover` and the `names` (if any) cover all the entries. The
 * `order` selects the shown entries, in the order they are shown in, and the `mask` (if any) marks them. The bars are
 * placed along the `basis_sub_graph` (if any) by their `positions` (if any, in the order they are shown in) or else by
 * their names (see `push_bar_trace`). If the entries have a hover, the `hover_per_trace` gets the hover of the bars.
 * The `uid` of the bars is of the `role` and the annotation's index. The `uid` of a legend-only trace is of the role's
 * legend, the annotation's index and the trace's value.
 *
 * @param traces The traces.
 * @param options The role of the annotations (see `trace_uid`), the names of the entries (if any), whether the grid is
 * shown, the orientation of the values, the (1-based) index of the annotation, its data, the sub-graphs along its
 * values axis, the sub-graph of the basis (by default, none), the hover of the entries (if any), the hover of each
 * trace, the next index of a Plotly color axis and of a Plotly legend, whether some trace is only an entry of a legend,
 * the mask (if any) and the order of the shown entries, and the positions of the shown entries (by default, none).
 * @returns The configured colors of the annotation, with the labels of its legend.
 */
export function push_annotation_traces(
    traces: PlotlyObject[],
    options: {
        readonly role: string;
        readonly names: readonly string[] | null;
        readonly is_grid_shown: boolean;
        readonly values_orientation: ValuesOrientation;
        readonly annotation_index: number;
        readonly annotation_data: AnnotationData;
        readonly sub_graphs: SubGraphs;
        readonly basis_sub_graph?: SubGraph | null;
        readonly entry_hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly next_colors_scale_index: { value: number };
        readonly has_legend_only_traces: { value: boolean };
        readonly next_legend_index: { value: number };
        readonly mask: readonly boolean[] | null;
        readonly order: readonly number[];
        readonly positions?: readonly number[] | null;
    },
): ConfiguredColors {
    const { annotation_data, order, entry_hover, next_legend_index } = options;
    const annotation_title = annotation_data.values.title ?? annotation_data.colors.title;
    // The annotations were validated to have values.
    const annotation_values = annotation_data.values.vector as NumberArray | readonly string[];

    const configured = configured_colors({
        colors_configuration: annotation_data.colors,
        colors_title: annotation_title,
        colors_values: annotation_values,
        next_colors_scale_index: options.next_colors_scale_index,
        mask: options.mask,
    });
    const legend_labels =
        configured.is_shown_in_legend && configured.final_categorical_palette !== null
            ? // A categorical palette colors string values.
              categorical_legend_labels(configured, annotation_values as readonly string[], order)
            : [];
    // An annotation's legend is shown only if it has an entry.
    const colors = { ...configured, legend_labels, is_shown_in_legend: legend_labels.length > 0 };

    if (legend_labels.length > 0) {
        next_legend_index.value += 1;
        const legend = plotly_legend(next_legend_index.value);
        options.has_legend_only_traces.value = true;
        // A categorical legend has labels, so the colors have a categorical palette.
        const final_categorical_palette = colors.final_categorical_palette as ReadonlyMap<string, string>;
        for (const value of legend_labels) {
            push_annotation_legend_trace(traces, {
                uid: trace_uid(`${options.role} legend`, options.annotation_index, value),
                color: final_categorical_palette.get(value) as string,
                value,
                legend,
            });
        }
    }

    // The annotation has values, so it has a color per entry.
    const final_colors_values = colors.final_colors_values as readonly (string | number)[];
    const names = options.names;
    push_bar_trace(traces, {
        uid: trace_uid(options.role, options.annotation_index, null),
        sub_graph: bars_sub_graph(-options.annotation_index, options.sub_graphs),
        basis_sub_graph: options.basis_sub_graph ?? null,
        values: order.map(() => 1),
        value_scale: new ScaleConfiguration({ minimum: 0, maximum: 1 }),
        values_orientation: options.values_orientation,
        color: order.map((index) => final_colors_values[index] as string | number),
        colors,
        hover: entry_hover === null ? null : (position) => entry_hover(order[position] as number),
        hover_per_trace: options.hover_per_trace,
        names: names === null ? null : order.map((index) => names[index] as string),
        positions: options.positions ?? null,
        name: annotation_title,
        is_shown_in_legend: false,
    });

    return colors;
}

// Push a trace which is only an entry of the categorical `legend` of an annotation: a `value` of a `color`. It is a bar
// on an axis of its own, which is too small to see. The trace has the `uid` (see `trace_uid`).
function push_annotation_legend_trace(
    traces: PlotlyObject[],
    options: { readonly uid: string; readonly color: string; readonly value: string; readonly legend: string },
): void {
    traces.push({
        type: "bar",
        uid: options.uid,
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

// What the layout of a bar graph is built from (see `bars_layout`). The `series_legend_labels` are those of the legend
// of the series (empty if there is none). The `specific_scaled_ranges` are the implicit ranges of each value axis, if
// there are several. The `colors` are those of the bars, if they have colors of their own.
interface BarsLayoutOptions {
    readonly size: MaybePixelSize;
    readonly plot_size: Size;
    readonly sides_content: SidesContent;
    readonly has_tick_names: boolean;
    readonly has_hovers: boolean;
    readonly series_legend_labels: readonly string[];
    readonly implicit_values_range: MaybeRange;
    readonly specific_scaled_ranges: readonly MaybeRange[] | null;
    readonly colors: ConfiguredColors | null;
    readonly annotations_data: readonly AnnotationData[];
    readonly annotations_colors: readonly ConfiguredColors[];
    readonly has_legend_only_traces: boolean;
}

// The title of the values given in the data of a bar graph, if any. The bar axis is titled by the configuration alone,
// since its names are entities rather than values, and have no title of their own.
function data_value_axis_title(graph: AnyBarsGraph): string | null {
    return graph instanceof BarsGraph ? graph.data.values.title : series_value_axis_title(graph);
}

// The layout of a bar graph of a figure `size`, for a plot of `plot_size` pixels: the figure, the value bands (of a
// bars graph), the value axes and the axis of the names of the bars, the annotations, and the side panel. The content
// of the sides is added to the `sides_content`. The side panel holds the legend of the series (if any), then one legend
// per categorical annotation (in the order of their traces), then the color bars.
function bars_layout(graph: AnyBarsGraph, options: BarsLayoutOptions): PlotlyLayout {
    const { plot_size, sides_content, colors, annotations_data, annotations_colors } = options;
    const data = graph.data;
    const configuration = graph.configuration;
    const value_axis = configuration.value_axis;
    const bar_axis = configuration.bar_axis;
    const figure = configuration.figure;
    const is_vertical = configuration.values_orientation === "VerticalValues";
    const value_axis_letter = is_vertical ? "y" : "x";
    const bar_axis_letter = is_vertical ? "x" : "y";
    const scaled_values_range = final_scaled_range(options.implicit_values_range, value_axis.scale);
    const specific_scaled_ranges =
        options.specific_scaled_ranges?.map((specific_scaled_range) =>
            final_scaled_range(specific_scaled_range, value_axis.scale),
        ) ?? null;
    // The sub-graphs and annotations are placed along the value axis.
    const pixel_length = is_vertical ? plot_size.height : plot_size.width;
    const n_annotations = annotations_data.length;
    const sub_graphs = bars_sub_graphs(graph, n_annotations);

    // The value axis comes after the axes of the annotations.
    const shapes: PlotlyObject[] = [];
    if (graph instanceof BarsGraph) {
        const values_ref = plotly_axis(value_axis_letter, 1 + n_annotations, {
            is_short: true,
            is_forced: true,
        }) as string;
        const push_bands_shapes = is_vertical ? push_horizontal_bands_shapes : push_vertical_bands_shapes;
        push_bands_shapes(
            shapes,
            value_axis,
            scaled_values_range,
            graph.data.value_bands,
            graph.configuration.value_bands,
            { values_ref },
        );
    }

    // The series have a legend of their own, and so does each categorical annotation shown in a legend.
    const legends: SidePanelLegend[] = [];
    if (options.series_legend_labels.length > 0) {
        legends.push({ title: null, labels: options.series_legend_labels, legend_configuration: null, kind: "traces" });
    }
    legends.push(...annotations_legends(annotations_data, annotations_colors));

    const layout = plotly_layout(figure, {
        size: options.size,
        sides_content,
        title: data.figure_title,
        has_legend: legends.length > 0,
        has_hovers: options.has_hovers,
        shapes,
    });

    if (!(graph instanceof BarsGraph)) {
        switch (graph.configuration.stacking) {
            case null:
                break;
            case "StackValues":
                layout.barmode = "stack";
                break;
            case "StackFractions":
                layout.barmode = "relative";
                break;
        }
    }

    // Plotly's gap is a fraction of each position of the bars, whose number divides the bar axis.
    const bars_gap_rate = configuration.bars.gap * n_bar_positions(graph);
    layout.bargap = bars_gap_rate / (is_vertical ? plot_size.width : plot_size.height);

    // Only a value axis of its own (in separate sub-graphs, even a single one) is titled by its series. When the series
    // share their axes, they are named in the legend instead.
    const values_title = data_value_axis_title(graph) ?? value_axis.title;
    const series_index_per_axis: (number | null)[] = Array.from({ length: sub_graphs.n_graphs }, () => null);
    if (!(graph instanceof BarsGraph) && graph.configuration.sub_graphs.separate) {
        const arrangement = series_arrangement(graph);
        arrangement.series_indices.forEach((series_index, position) => {
            series_index_per_axis[(arrangement.axis_indices[position] as number) - 1] = series_index;
        });
    }

    const value_axes_names: string[] = [];
    series_index_per_axis.forEach((series_index, axis_position) => {
        const value_axis_name = plotly_axis(value_axis_letter, axis_position + 1 + n_annotations) as string;
        value_axes_names.push(value_axis_name);
        const sub_graph = bars_sub_graph(axis_position + 1, sub_graphs);
        const series_name =
            series_index === null ? null : ((data as SeriesBarsGraphData).series[series_index] as SeriesData).name;
        set_layout_axis(layout, value_axis_name, value_axis, {
            sides_content,
            font_family: figure.font_family,
            title: series_name ?? values_title,
            range: specific_scaled_ranges?.[axis_position] ?? scaled_values_range,
            line_place: null,
            domain: plotly_sub_graph_domain(sub_graph, pixel_length),
            // Mirrored, the 1st axis of each pair grows away from the shared bar axis, which is to its right.
            is_reversed: sub_graphs.is_mirrored && axis_position % 2 === 0,
        });
    });

    // The line of a `ZeroPosition` of the bar axis is Plotly's zero line of each value axis, at the zero of every
    // sub-graph. Where 0 can't be shown, it is the bar axis' own line at the plot's edge, as for a `MinimumPosition`.
    const zero = scaled_zero(value_axis.scale);
    const is_zero_shown = zero !== null && scaled_values_range.minimum <= zero && zero <= scaled_values_range.maximum;
    if (bar_axis.position === "ZeroPosition" && is_zero_shown) {
        for (const value_axis_name of value_axes_names) {
            (layout[value_axis_name] as PlotlyObject).zeroline = true;
        }
    }
    const is_edge_line =
        bar_axis.position === "MinimumPosition" || (bar_axis.position === "ZeroPosition" && !is_zero_shown);

    // The names of the bars belong outside everything, beyond the annotations (see `annotations_names_anchor`). A
    // mirrored pair puts its annotations in the spine, so there the names are anchored to the 1st of the two sides.
    const bar_axis_anchor =
        sub_graphs.is_mirrored && sub_graphs.n_graphs === 2 && n_annotations > 0
            ? plotly_axis(value_axis_letter, 1 + n_annotations, { is_short: true, is_forced: true })
            : annotations_names_anchor(value_axis_letter, n_annotations, value_axis_letter === "y");

    const show_tick_names = options.has_tick_names && bar_axis.show_ticks;
    const is_vertical_bar_axis = bar_axis_letter === "y";
    const bar_axis_screen_ticks_angle = axis_screen_ticks_angle(bar_axis.ticks_angle, is_vertical_bar_axis);
    const bar_axis_title = plotly_title(bar_axis.title);
    if (bar_axis_title !== null) {
        bar_axis_title.standoff = AXIS_TITLE_STANDOFF;
        bar_axis_title.font = plotly_font(bar_axis.title_font);
    }
    layout[`${bar_axis_letter}axis`] = {
        showgrid: false,
        showticklabels: show_tick_names,
        tickangle: show_tick_names && bar_axis_screen_ticks_angle !== 0 ? bar_axis_screen_ticks_angle : null,
        tickfont: show_tick_names ? plotly_font(bar_axis.ticks_font) : null,
        title: bar_axis_title,
        automargin: true,
        anchor: bar_axis_anchor,
        showline: is_edge_line ? true : null,
    };

    // The bars may be in any order, so each place may hold the widest name.
    const bars_names = data.bars.names;
    const is_names_shown = show_tick_names && bars_names !== null;
    const font_size = bar_axis.ticks_font.size;
    const widest = is_names_shown
        ? bars_names.reduce(
              (width, name) => Math.max(width, text_size(name, bar_axis.ticks_font, figure.font_family).width),
              0,
          )
        : 0;
    const n_names = is_names_shown ? bars_names.length : 0;
    add_labels(sides_content, {
        widths: Array.from({ length: n_names }, () => widest),
        positions: Array.from({ length: n_names }, (_value, index) => (index + 0.5) / n_names),
        height: is_names_shown ? font_size : 0,
        screen_angle: bar_axis_screen_ticks_angle,
        is_vertical_axis: is_vertical_bar_axis,
        gap: is_names_shown ? tick_labels_gap(font_size, is_vertical_bar_axis) : 0,
        title_height:
            bar_axis.title === null ? 0 : text_size(bar_axis.title, bar_axis.title_font, figure.font_family).height,
        standoff: AXIS_TITLE_STANDOFF,
    });

    layout.annotations = [];
    set_layout_annotations(layout, {
        annotations_data,
        sub_graphs,
        values_orientation: configuration.values_orientation,
        axis_configuration: value_axis,
        annotations_font: configuration.annotations_font,
        sides_content,
        font_family: figure.font_family,
        pixel_length,
    });

    const side_panel_items: SidePanelItem[] = [];
    set_layout_legends(layout, legends, { side_panel_items, sides_content, font_family: figure.font_family });
    set_layout_colors_scales(layout, [...(colors === null ? [] : [colors]), ...annotations_colors], {
        side_panel_items,
        sides_content,
        font_family: figure.font_family,
    });
    if (options.has_legend_only_traces) {
        set_layout_legend_only_axes(layout);
    }

    place_side_panel(layout, figure, side_panel_items, { sides_content });
    set_layout_margins(layout, figure, sides_content);
    return layout;
}

/**
 * A legend in the side panel: its title (if any), its labels, its configuration (if any), and what its entries stand
 * for.
 */
export interface SidePanelLegend {
    /** The title, if any. */
    readonly title: string | null;
    /** The labels. */
    readonly labels: readonly string[];
    /** The configuration, if any. */
    readonly legend_configuration: LegendConfiguration | null;
    /** What the entries stand for: the series (`"traces"`), or the colors of an annotation (`"symbols"`). */
    readonly kind: LegendKind;
}

/**
 * The legend of each categorical annotation which is shown in a legend, in the order of the annotations. A legend has
 * the labels of the annotation's colors (see `push_annotation_traces`). An annotation without labels has no legend.
 *
 * @param annotations_data The data of the annotations.
 * @param annotations_colors The configured colors of each annotation.
 * @returns The legends.
 */
export function annotations_legends(
    annotations_data: readonly AnnotationData[],
    annotations_colors: readonly ConfiguredColors[],
): SidePanelLegend[] {
    return annotations_data.flatMap((annotation_data, annotation_index) => {
        const annotation_colors = annotations_colors[annotation_index] as ConfiguredColors;
        const labels = annotation_colors.legend_labels;
        if (labels.length === 0) {
            return [];
        }
        return [
            {
                title: annotation_colors.colors_title,
                labels,
                legend_configuration: annotation_data.colors.legend,
                kind: "symbols",
            },
        ];
    });
}

/**
 * Add to a layout the annotations along the values axis: the axis of each, and its title (if any) as a Plotly
 * annotation (see `push_plotly_annotation`). The axis of an annotation has no ticks, spans its sub-graph (see
 * {@link SubGraph}), and can't be zoomed or panned. The `layout.annotations` must already be an array.
 *
 * @param layout The layout.
 * @param options The data of the annotations, the sub-graphs along the values axis, the orientation of the values, the
 * configuration of the axes of the annotations (whose ticks angle is also of their titles), the font of their titles,
 * the content of the sides of the plot, the figure's font family, and the length of the plot along the values axis in
 * pixels.
 */
export function set_layout_annotations(
    layout: PlotlyLayout,
    options: {
        readonly annotations_data: readonly AnnotationData[];
        readonly sub_graphs: SubGraphs;
        readonly values_orientation: ValuesOrientation;
        readonly axis_configuration: AxisConfiguration;
        readonly annotations_font: FontConfiguration;
        readonly sides_content: SidesContent;
        readonly font_family: string;
        readonly pixel_length: number;
    },
): void {
    const { values_orientation, axis_configuration, annotations_font, sides_content, font_family, pixel_length } =
        options;
    const values_letter = values_orientation === "VerticalValues" ? "y" : "x";
    options.annotations_data.forEach((annotation_data, annotation_index) => {
        const annotation_axis_name = plotly_axis(values_letter, annotation_index + 1) as string;
        const sub_graph = bars_sub_graph(-(annotation_index + 1), options.sub_graphs);
        push_plotly_annotation(layout.annotations as PlotlyObject[], {
            values_sub_graph: sub_graph,
            values_orientation,
            title: annotation_data.values.title ?? annotation_data.colors.title,
            ticks_angle: axis_configuration.ticks_angle,
            font: annotations_font,
            sides_content,
            font_family,
            pixel_length,
        });
        set_layout_axis(layout, annotation_axis_name, axis_configuration, {
            sides_content,
            font_family,
            title: null,
            range: { minimum: 0, maximum: 1 },
            line_place: null,
            domain: plotly_sub_graph_domain(sub_graph, pixel_length),
            is_tick_axis: false,
            is_plotly_log: false,
            is_fixed_range: true,
        });
    });
}

/**
 * Add to a layout the legends of the side panel, in order, as the Plotly legends of their (1-based) indices. Each is
 * pushed to the `side_panel_items` to be placed by `place_side_panel`.
 *
 * @param layout The layout.
 * @param legends The legends.
 * @param options The items of the side panel, the content of the sides of the plot, and the figure's font family.
 */
export function set_layout_legends(
    layout: PlotlyLayout,
    legends: readonly SidePanelLegend[],
    options: {
        readonly side_panel_items: SidePanelItem[];
        readonly sides_content: SidesContent;
        readonly font_family: string;
    },
): void {
    const { side_panel_items, sides_content, font_family } = options;
    legends.forEach(({ title, labels, legend_configuration, kind }, legend_index) => {
        set_layout_legend(layout, legend_index + 1, title, kind);
        side_panel_items.push(
            ...legend_side_panel_items({
                legend: plotly_legend(legend_index + 1),
                labels,
                title,
                legend_configuration,
                default_order: CATEGORICAL_LEGEND_ORDER,
                sides_content,
                font_family,
            }),
        );
    });
}

/**
 * Add to a layout the Plotly color axis of each of some configured colors which have one, in order (see
 * `set_layout_colorscale`).
 *
 * @param layout The layout.
 * @param configured_colors_list The configured colors.
 * @param options The items of the side panel, the content of the sides of the plot, and the figure's font family.
 */
export function set_layout_colors_scales(
    layout: PlotlyLayout,
    configured_colors_list: readonly ConfiguredColors[],
    options: {
        readonly side_panel_items: SidePanelItem[];
        readonly sides_content: SidesContent;
        readonly font_family: string;
    },
): void {
    for (const configured of configured_colors_list) {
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
                side_panel_items: options.side_panel_items,
                sides_content: options.sides_content,
                font_family: options.font_family,
            });
        }
    }
}

/**
 * Add to a layout the axes of the traces which are only entries of a legend (see `push_annotation_legend_trace`). They
 * are too small to see, and can't be zoomed or panned.
 *
 * @param layout The layout.
 */
export function set_layout_legend_only_axes(layout: PlotlyLayout): void {
    layout.xaxis99 = { domain: [0, 0.001], showgrid: false, showticklabels: false, fixedrange: true };
    layout.yaxis99 = { domain: [0, 0.001], showgrid: false, showticklabels: false, fixedrange: true };
}

// Push the title of an annotation (if any) as a Plotly annotation, next to the annotation, whose sub-graph is the
// `values_sub_graph` along the values axis (which is vertical for `VerticalValues`), of `pixel_length` pixels. The
// label lines up with the tick labels of the vertical axis (left of a horizontal annotation) or of the horizontal axis
// (below a vertical annotation), so it is rotated and anchored like them, by the `ticks_angle` of the value axis (see
// `annotation_label_screen_angle`). The label is in the `font`. It is added to the `sides_content`, measured in the
// `font_family`.
function push_plotly_annotation(
    plotly_annotations: PlotlyObject[],
    options: {
        readonly values_sub_graph: SubGraph;
        readonly values_orientation: ValuesOrientation;
        readonly title: string | null;
        readonly ticks_angle: number | null;
        readonly font: FontConfiguration;
        readonly sides_content: SidesContent;
        readonly font_family: string;
        readonly pixel_length: number;
    },
): void {
    const { values_sub_graph, values_orientation, title, ticks_angle, font, font_family } = options;
    if (title === null) {
        return;
    }
    const [x_axis_index, , y_axis_index] = plotly_sub_graph_axes({
        basis_sub_graph: null,
        values_sub_graph,
        values_orientation,
    });
    const is_vertical_axis = values_orientation === "VerticalValues";
    const screen_angle = annotation_label_screen_angle(ticks_angle, is_vertical_axis);

    // The label is at the middle of its annotation, along the values axis.
    const [domain_start, domain_end] = plotly_sub_graph_domain(values_sub_graph, options.pixel_length) ?? [0, 1];
    add_labels(options.sides_content, {
        widths: [text_size(title, font, font_family).width],
        positions: [(domain_start + domain_end) / 2],
        height: font.size,
        screen_angle,
        is_vertical_axis,
        gap: PLOTLY_ANNOTATION_PADDING,
    });

    plotly_annotations.push({
        text: title,
        font: plotly_font(font),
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
