// The distribution graphs: the distribution graph (a single distribution) and the distributions graph (several
// distributions). This validates them, then draws them as Plotly figures.

import {
    type AxisConfiguration,
    type DistributionConfiguration,
    type DistributionData,
    DistributionGraph,
    type DistributionGraphConfiguration,
    type DistributionGraphData,
    type DistributionsGraph,
    type DistributionsGraphConfiguration,
    type DistributionsGraphData,
    type DistributionStyle,
    type FontConfiguration,
    type MaybePixelSize,
    type PixelSize,
} from "../schema/types.ts";
import { InvalidGraphError, location, type Where } from "../schema_support.ts";
import {
    type AxisFacts,
    hovered_point_index,
    type LaidOutFigure,
    type MaybeRange,
    NOT_POSITIONED_REASON,
    parts_hover,
    type PlotlyObject,
    type Range,
    type Size,
    sub_graphs_gap,
    type TraceHover,
    validate_axis_configuration,
    validate_axis_fields,
    validate_bands_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_line_configuration,
    validate_some_are_shown,
    validate_sub_graphs_configuration,
} from "./common.ts";
import {
    add_labels,
    axis_screen_ticks_angle,
    AXIS_TITLE_STANDOFF,
    CATEGORICAL_LEGEND_ORDER,
    collect_hidden_range,
    collect_range,
    type DataSizing,
    default_data_sizing,
    entities_hover,
    type EntityHover,
    fill_color,
    final_scaled_range,
    finalize_layout,
    least_plot_pixel_size,
    legend_side_panel_items,
    masked_hover,
    masked_values,
    NO_COLOR,
    numeric_values,
    place_side_panel,
    PLOTLY_ANNOTATION_PADDING,
    plotly_axis,
    plotly_default_color,
    plotly_figure,
    plotly_font,
    plotly_layout,
    plotly_legend,
    PLOTLY_LINE_WIDTH,
    plotly_sub_graph_axes,
    plotly_sub_graph_domain,
    plotly_title,
    type PlotlyLayout,
    push_horizontal_bands_shapes,
    push_twin_log_axis_traces,
    push_vertical_bands_shapes,
    rotated_label_extent,
    scale_axis_value,
    scale_axis_values,
    scatter_label_color,
    set_layout_axis,
    set_layout_legend,
    set_layout_margins,
    set_layout_twin_log_axis,
    shared_values_title,
    shown_indices,
    SidesContent,
    sub_graphs_gaps,
    type SubGraph,
    text_size,
    trace_uid,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
} from "./utilities.ts";
import {
    number_text,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_mask_is_not_empty,
    validate_order_is_permutation,
    validate_vector_entries,
    validate_vector_is_not_empty,
    validate_vector_length,
} from "./validations.ts";

/** A distribution graph: a distribution graph or a distributions graph. */
export type AnyDistributionGraph = DistributionGraph | DistributionsGraph;

// The configuration of a distribution graph or of a distributions graph.
type AnyDistributionGraphConfiguration = DistributionGraphConfiguration | DistributionsGraphConfiguration;

/**
 * Validate a distribution graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_any_distribution_graph(graph: AnyDistributionGraph): void {
    if (graph instanceof DistributionGraph) {
        validate_distribution_graph_data(["data"], graph.data);
        validate_distribution_graph_configuration(["configuration"], graph.configuration);
        validate_distribution_graph(graph);
    } else {
        validate_distributions_graph_data(["data"], graph.data);
        validate_distributions_graph_configuration(["configuration"], graph.configuration);
        validate_distributions_graph(graph);
    }
}

/**
 * The Plotly figure of a distribution graph, after validating it, with its sizes (see `graph_to_figure`).
 *
 * @param graph The graph.
 * @param free_size The size of the figure along the dimensions which its configuration leaves free, if any.
 * @param hover_per_trace Gets the hover of each trace with hovers, by the trace's (0-based) index.
 * @returns The figure, with its sizes.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function any_distribution_graph_to_figure(
    graph: AnyDistributionGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    validate_any_distribution_graph(graph);
    return graph instanceof DistributionGraph
        ? distribution_graph_to_figure(graph, free_size, hover_per_trace)
        : distributions_graph_to_figure(graph, free_size, hover_per_trace);
}

// The styles which are drawn as a Plotly box.
const BOX_STYLES: ReadonlySet<DistributionStyle> = new Set(["BoxDistribution", "BoxOutliersDistribution"]);

// The styles which draw a box (inside a curve or a violin, or on its own).
const BOXED_STYLES: ReadonlySet<DistributionStyle> = new Set([
    "BoxDistribution",
    "ViolinBoxDistribution",
    "CurveBoxDistribution",
]);

// The styles which draw a box of any kind (with or without outliers, on its own or inside a curve or a violin). These
// can't be overlaid.
const ANY_BOX_STYLES: ReadonlySet<DistributionStyle> = new Set([...BOX_STYLES, ...BOXED_STYLES]);

// The styles which draw only the positive half of a violin.
const CURVE_STYLES: ReadonlySet<DistributionStyle> = new Set(["CurveDistribution", "CurveBoxDistribution"]);

// The styles whose density axis has a scale: the bin counts of a histogram, or the counts of a cumulative curve.
const DENSITY_STYLES: ReadonlySet<DistributionStyle> = new Set(["HistogramDistribution", "CumulativeDistribution"]);

// The (1-based) index of the twin Plotly log axis of a `Log10Base` value axis (see `set_layout_twin_log_axis`).
const TWIN_LOG_AXIS_INDEX = 2;

// The Plotly scale group of the traces of a distributions graph, so Plotly scales their densities alike.
const DISTRIBUTIONS_SCALE_GROUP = "Distributions";

// Validate the configuration of the distribution. Plotly draws only solid lines. A histogram has neither a line nor an
// unfilled bar. Only a histogram or a cumulative curve may be normalized, and only a cumulative curve may descend.
function validate_distribution_configuration(where: Where, distribution: DistributionConfiguration): void {
    const line_where = [...where, "line"];
    const line = distribution.line;
    validate_line_configuration(line_where, line);

    if (line.style !== "SolidLine") {
        const style_where = [...line_where, "style"];
        throw new InvalidGraphError(style_where, `unsupported ${location(style_where)}: ${line.style ?? "null"}`);
    }

    const style_text = `${location([...where, "style"])}: ${distribution.style}`;
    if (distribution.style === "HistogramDistribution") {
        if (line.width !== null) {
            const width_where = [...line_where, "width"];
            throw new InvalidGraphError(
                width_where,
                `unsupported ${location(width_where)}: ${number_text(line.width, "float32")}\nfor ${style_text}`,
            );
        }
        if (!line.is_filled) {
            const is_filled_where = [...line_where, "is_filled"];
            throw new InvalidGraphError(
                is_filled_where,
                `unsupported ${location(is_filled_where)}: false\nfor ${style_text}`,
            );
        }
    }

    if (distribution.normalize && !DENSITY_STYLES.has(distribution.style)) {
        const normalize_where = [...where, "normalize"];
        throw new InvalidGraphError(normalize_where, `specified ${location(normalize_where)}\nfor ${style_text}`);
    }

    if (distribution.cumulative_descending && distribution.style !== "CumulativeDistribution") {
        const descending_where = [...where, "cumulative_descending"];
        throw new InvalidGraphError(
            descending_where,
            `specified ${location(descending_where)}\nfor non-cumulative ${style_text}`,
        );
    }
}

// Validate the configuration of a distribution graph. Only a cumulative curve has cumulative bands, whose offsets are
// fractions. The axes are as `validate_distribution_axes` requires.
function validate_distribution_graph_configuration(where: Where, configuration: DistributionGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_distribution_configuration([...where, "distribution"], configuration.distribution);
    validate_distribution_axes(where, configuration);
    validate_bands_configuration([...where, "value_bands"], configuration.value_bands, configuration.value_axis);
    const cumulative_bands_where = [...where, "cumulative_bands"];
    validate_bands_configuration(cumulative_bands_where, configuration.cumulative_bands);
    for (const side of ["low", "middle", "high"] as const) {
        validate_is_fraction([...cumulative_bands_where, side, "offset"], configuration.cumulative_bands[side].offset);
    }
    validate_density_percent(where, configuration);

    const style = configuration.distribution.style;
    const style_text = `${location([...where, "distribution", "style"])}: ${style}`;
    const cumulative_bands = configuration.cumulative_bands;
    if (
        style !== "CumulativeDistribution" &&
        (cumulative_bands.low.offset !== null ||
            cumulative_bands.middle.offset !== null ||
            cumulative_bands.high.offset !== null)
    ) {
        throw new InvalidGraphError(
            cumulative_bands_where,
            `specified ${location(cumulative_bands_where)}\nfor non-cumulative ${style_text}`,
        );
    }
}

/**
 * What a distribution graph or a distributions graph draws of one of its axes. No axis is positioned. The density axis
 * of a style other than a histogram or a cumulative curve has no ticks and isn't numeric. With separate sub-graphs, it
 * has no title either. The series axis of a distributions graph shows the names of separate sub-graphs, so it isn't
 * numeric, and an overlay doesn't draw it.
 *
 * @param configuration The configuration of the graph.
 * @param axis_field The field of the axis in the configuration.
 * @returns What the graph draws of the axis.
 */
export function distributions_axis_facts(
    configuration: AnyDistributionGraphConfiguration,
    axis_field: string,
): AxisFacts {
    const is_separate = configuration.kind === "DistributionsGraphConfiguration" && configuration.sub_graphs.separate;
    switch (axis_field) {
        case "value_axis":
            return { not_positioned_reason: NOT_POSITIONED_REASON };
        case "density_axis": {
            const style = configuration.distribution.style;
            const no_scale_reason = DENSITY_STYLES.has(style)
                ? null
                : `for graph.configuration.distribution.style: ${style}`;
            return {
                no_title_reason: is_separate ? "with graph.configuration.sub_graphs.separate" : null,
                no_ticks_reason: no_scale_reason,
                not_numeric_reason: no_scale_reason,
                not_positioned_reason: NOT_POSITIONED_REASON,
            };
        }
        case "series_axis": {
            if (is_separate) {
                return {
                    not_numeric_reason: "for the cross-series names",
                    not_positioned_reason: NOT_POSITIONED_REASON,
                };
            }
            const overlay_reason = "for overlay (no graph.configuration.sub_graphs.separate)";
            return {
                no_title_reason: overlay_reason,
                no_ticks_reason: overlay_reason,
                not_numeric_reason: overlay_reason,
                not_positioned_reason: NOT_POSITIONED_REASON,
            };
        }
        default:
            throw new Error(`internal error: no ${axis_field} in a distribution graph`); // ONLY SEEMS TESTED
    }
}

// Validate the value axis and the density axis of the configuration of a distribution graph or a distributions graph
// (see `distributions_axis_facts`). The density axis can't be a log axis.
function validate_distribution_axes(where: Where, configuration: AnyDistributionGraphConfiguration): void {
    validate_axis_configuration([...where, "value_axis"], configuration.value_axis);
    validate_axis_fields(where, configuration, "value_axis", distributions_axis_facts(configuration, "value_axis"));

    const density_axis = configuration.density_axis;
    validate_axis_configuration([...where, "density_axis"], density_axis);
    if (density_axis.scale.log_base !== null) {
        const log_base_where = [...where, "density_axis", "scale", "log_base"];
        throw new InvalidGraphError(
            log_base_where,
            `unsupported ${location(log_base_where)}: ${density_axis.scale.log_base}`,
        );
    }
    validate_axis_fields(where, configuration, "density_axis", distributions_axis_facts(configuration, "density_axis"));
}

// Validate that the density axis of the configuration of a distribution graph or a distributions graph is in percents
// only when normalizing.
function validate_density_percent(where: Where, configuration: AnyDistributionGraphConfiguration): void {
    if (configuration.density_axis.scale.percent && !configuration.distribution.normalize) {
        const percent_where = [...where, "density_axis", "scale", "percent"];
        throw new InvalidGraphError(
            percent_where,
            `specified ${location(percent_where)}\n` + `without ${location([...where, "distribution", "normalize"])}`,
        );
    }
}

// Validate the configuration of a distributions graph. The box styles can't be overlaid. The value axis and the density
// axis are as `validate_distribution_axes` requires. The series axis has only the fields it draws (see
// `distributions_axis_facts`).
function validate_distributions_graph_configuration(
    where: Where,
    configuration: DistributionsGraphConfiguration,
): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_distribution_configuration([...where, "distribution"], configuration.distribution);

    const sub_graphs_where = [...where, "sub_graphs"];
    validate_sub_graphs_configuration(sub_graphs_where, configuration.sub_graphs);
    const separate_text = `(no ${location([...sub_graphs_where, "separate"])})`;
    if (!configuration.sub_graphs.separate && ANY_BOX_STYLES.has(configuration.distribution.style)) {
        throw new InvalidGraphError(
            [...sub_graphs_where, "separate"],
            `overlay ${separate_text} for box distributions`,
        );
    }

    validate_distribution_axes(where, configuration);
    validate_bands_configuration([...where, "value_bands"], configuration.value_bands, configuration.value_axis);
    validate_density_percent(where, configuration);

    validate_axis_configuration([...where, "series_axis"], configuration.series_axis);
    validate_axis_fields(where, configuration, "series_axis", distributions_axis_facts(configuration, "series_axis"));
}

// Validate that an offset (if it is specified) is a fraction, from 0 to 1.
function validate_is_fraction(where: Where, offset: number | null): void {
    validate_is_at_least(where, offset, 0, "float32");
    validate_is_at_most(where, offset, 1, "float32");
}

// Validate the data of a distribution. The values are required, numeric and finite. The names, each hover line and
// the mask have an entry per value. The mask of a shown distribution shows some value. The values aren't ordered.
function validate_distribution_data(where: Where, distribution: DistributionData): void {
    const values_where = [...where, "values", "vector"];
    const values = validate_numeric_values(values_where, distribution.values.vector, true);
    validate_vector_is_not_empty(values_where, values);
    const n_values = values.length;

    const points_where = [...where, "points"];
    const points = distribution.points;
    validate_vector_length([...points_where, "names"], points.names, values_where, n_values);
    validate_hover_lines_length(points_where, points.hover_lines, values_where, n_values);
    validate_hover_formats(points_where, points.hover_lines);
    validate_vector_length([...points_where, "mask"], points.mask, values_where, n_values);
    if (distribution.is_shown) {
        validate_mask_is_not_empty([...points_where, "mask"], points.mask);
    }
    validate_entities_order(points_where, points, values_where, n_values, { is_ordered: false });

    validate_is_color([...where, "color"], distribution.color);
}

// Validate the data of a distribution graph, whose distribution must be shown.
function validate_distribution_graph_data(where: Where, data: DistributionGraphData): void {
    const distribution_where = [...where, "distribution"];
    validate_distribution_data(distribution_where, data.distribution);
    if (!data.distribution.is_shown) {
        throw new InvalidGraphError(distribution_where, `not is_shown ${location(distribution_where)}`);
    }
}

// Validate the data of a distributions graph. There are some distributions, each valid, and some of them are shown.
// The order (if any) lists each distribution once. The shown distributions share the title of their values (see
// `distributions_value_axis_title`).
function validate_distributions_graph_data(where: Where, data: DistributionsGraphData): void {
    const distributions_where = [...where, "distributions"];
    validate_vector_is_not_empty(distributions_where, data.distributions);
    validate_vector_length([...where, "order"], data.order, distributions_where, data.distributions.length);
    validate_order_is_permutation([...where, "order"], data.order);
    validate_vector_entries(distributions_where, data.distributions, null, (distribution, distribution_where) => {
        validate_distribution_data(distribution_where, distribution);
    });
    validate_some_are_shown(distributions_where, data.distributions);
    distributions_value_axis_title(data);
}

// Validate the combination of the data and the configuration of a distribution graph. Along a log scale value axis,
// the values plus the axis' log regularization must be above zero. Only a cumulative curve has cumulative bands, whose
// offsets are fractions. A style without points has no hovers.
function validate_distribution_graph(graph: DistributionGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;
    validate_values(
        ["data", "distribution", "values", "vector"],
        numeric_values(data.distribution.values),
        ["configuration", "value_axis"],
        configuration.value_axis,
    );
    validate_graph_bands("value_bands", configuration.value_bands, data.value_bands, configuration.value_axis);

    const cumulative_bands = data.cumulative_bands;
    validate_graph_bands("cumulative_bands", configuration.cumulative_bands, cumulative_bands);
    const style = configuration.distribution.style;
    if (
        style !== "CumulativeDistribution" &&
        (cumulative_bands.low_offset !== null ||
            cumulative_bands.middle_offset !== null ||
            cumulative_bands.high_offset !== null)
    ) {
        const cumulative_bands_where = ["data", "cumulative_bands"];
        throw new InvalidGraphError(
            cumulative_bands_where,
            `specified ${location(cumulative_bands_where)}\n` +
                `for non-cumulative ${location(["configuration", "distribution", "style"])}: ${style}`,
        );
    }
    for (const offset_field of ["low_offset", "middle_offset", "high_offset"] as const) {
        validate_is_fraction(["data", "cumulative_bands", offset_field], cumulative_bands[offset_field]);
    }

    validate_pointless_hovers(["data", "distribution"], data.distribution, style);
}

// Validate the combination of the data and the configuration of a distributions graph. Along a log scale value axis,
// the values plus the axis' log regularization must be above zero. A style without points has no hovers. The data has
// at most one of a title of the density axis and of the series axis, and an overlay has no series axis to title.
function validate_distributions_graph(graph: DistributionsGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;
    const style = configuration.distribution.style;
    data.distributions.forEach((distribution, distribution_index) => {
        const distribution_where = ["data", "distributions", distribution_index];
        validate_values(
            [...distribution_where, "values", "vector"],
            numeric_values(distribution.values),
            ["configuration", "value_axis"],
            configuration.value_axis,
        );
        validate_pointless_hovers(distribution_where, distribution, style);
    });
    validate_graph_bands("value_bands", configuration.value_bands, data.value_bands, configuration.value_axis);

    const density_axis_title = data.density_axis_title;
    const series_axis_title = data.series_axis_title;
    const density_title_where = ["data", "density_axis_title"];
    const series_title_where = ["data", "series_axis_title"];
    if (density_axis_title !== null && series_axis_title !== null) {
        throw new InvalidGraphError(
            density_title_where,
            `can't specify both ${location(density_title_where)}: ${density_axis_title}\n` +
                `and ${location(series_title_where)}: ${series_axis_title}`,
        );
    }
    if (series_axis_title !== null && !configuration.sub_graphs.separate) {
        throw new InvalidGraphError(
            series_title_where,
            `can't specify ${location(series_title_where)}: ${series_axis_title}\n` +
                `for overlay (no ${location(["configuration", "sub_graphs", "separate"])})`,
        );
    }
}

// The title of the value axis of a distributions graph: the title of the values shared by its shown distributions, if
// any. The hidden distributions aren't drawn, so their titles don't count.
function distributions_value_axis_title(data: DistributionsGraphData): string | null {
    return shared_values_title(
        ["data", "distributions"],
        "values",
        data.distributions.map((distribution) => (distribution.is_shown ? distribution.values : null)),
    );
}

// The (0-based) indices of the distributions of a distributions graph which are drawn, in the order they are drawn in:
// reordered by the `order` (if any), leaving out the ones which aren't `is_shown`.
function displayed_distributions(data: DistributionsGraphData): number[] {
    const distributions = data.distributions;
    return shown_indices(data.order ?? distributions.map((_distribution, index) => index), distributions);
}

// Validate that a distribution whose `style` draws no points (which are what show hovers) has no hovers: neither its
// own `hover`, nor names nor hover lines of its points. A box without outliers and a histogram draw no points.
function validate_pointless_hovers(where: Where, distribution: DistributionData, style: DistributionStyle): void {
    if (style !== "BoxDistribution" && style !== "HistogramDistribution") {
        return;
    }
    const points = distribution.points;
    for (const [field_where, is_specified] of [
        [[...where, "hover"], distribution.hover !== null],
        [[...where, "points", "names"], points.names !== null],
        [[...where, "points", "hover_lines"], points.hover_lines.length > 0],
    ] as const) {
        if (is_specified) {
            throw new InvalidGraphError(
                field_where,
                `no effect for specified ${location(field_where)}\n` +
                    `for ${location(["configuration", "distribution", "style"])}: ${style}`,
            );
        }
    }
}

// The values of a distribution which are drawn: those which its mask (if any) shows.
function displayed_values(distribution: DistributionData): number[] {
    // The values were validated to be numeric.
    return masked_values(numeric_values(distribution.values) as ArrayLike<number>, distribution.points.mask, null);
}

// The hover of each drawn value of a distribution, by its (0-based) position among them, if any: its `hover` (if any)
// followed by the hover of its point, whose name is titled by the `points_title` (if any).
function displayed_hover(distribution: DistributionData, points_title: string | null): EntityHover | null {
    const hover = distribution.hover;
    const points = distribution.points;
    const point_hover = masked_hover(
        entities_hover(points, points_title),
        // The values were validated to be numeric.
        (numeric_values(distribution.values) as ArrayLike<number>).length,
        points.mask,
        null,
    );
    if (hover === null && point_hover === null) {
        return null;
    }
    return (position) => parts_hover(hover, point_hover?.(position) ?? null) as string;
}

// Collect the hidden (scaled) values of a distribution into the implicit range of the `value_axis`, if the axis
// includes them.
function collect_hidden_values_range(
    implicit_values_range: MaybeRange,
    value_axis: AxisConfiguration,
    distribution: DistributionData,
): void {
    const scale = value_axis.scale;
    collect_hidden_range(
        implicit_values_range,
        scale,
        scale_axis_values(scale, numeric_values(distribution.values) as ArrayLike<number>, false),
        distribution.points.mask,
    );
}

// The letter of the Plotly axes of the values (`x` for horizontal values, `y` for vertical ones) and of the density.
function axes_letters(distribution: DistributionConfiguration): readonly ["x" | "y", "x" | "y"] {
    return distribution.values_orientation === "VerticalValues" ? ["y", "x"] : ["x", "y"];
}

// The Plotly figure of a valid distribution graph, with its sizes (see `graph_to_figure`).
function distribution_graph_to_figure(
    graph: DistributionGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    const configuration = graph.configuration;
    const distribution = graph.data.distribution;
    const implicit_values_range: MaybeRange = { minimum: null, maximum: null };

    const values = displayed_values(distribution);
    const hover = displayed_hover(distribution, configuration.distribution.points_title);
    const line = configuration.distribution.line;
    const traces = [
        distribution_trace({
            values,
            hover,
            hover_per_trace,
            trace_index: 0,
            distribution_index: null,
            name: distribution.name ?? "Trace",
            color: distribution.color ?? line.color,
            width: line.width,
            is_filled: line.is_filled,
            configuration,
            sub_graph: null,
            implicit_values_range,
            scale_group: null,
            is_one_of_many: false,
            has_legend: false,
        }),
    ];
    collect_hidden_values_range(implicit_values_range, configuration.value_axis, distribution);

    return distribution_figure(graph, free_size, traces, {
        implicit_values_range,
        values_title: distribution.values.title,
        legend_labels: [],
        has_hovers: hover !== null,
    });
}

// The Plotly figure of a valid distributions graph, with its sizes (see `graph_to_figure`).
function distributions_graph_to_figure(
    graph: DistributionsGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const is_separate = configuration.sub_graphs.separate;
    const implicit_values_range: MaybeRange = { minimum: null, maximum: null };
    const distributions_indices = displayed_distributions(data);
    const n_distributions = distributions_indices.length;
    const line = configuration.distribution.line;

    // Only the named distributions of an overlay are shown in its legend. Separate sub-graphs are named on their own.
    const legend_labels = is_separate
        ? []
        : distributions_indices.flatMap((distribution_index) => {
              const name = (data.distributions[distribution_index] as DistributionData).name;
              return name === null ? [] : [name];
          });

    let has_hovers = false;
    const traces = distributions_indices.map((distribution_index, position) => {
        const distribution = data.distributions[distribution_index] as DistributionData;
        const values = displayed_values(distribution);
        const hover = displayed_hover(distribution, configuration.distribution.points_title);
        has_hovers ||= hover !== null;
        const trace = distribution_trace({
            values,
            hover,
            hover_per_trace,
            trace_index: position,
            distribution_index,
            name: distribution.name,
            color: distribution.color ?? line.color,
            width: line.width,
            is_filled: line.is_filled,
            configuration,
            sub_graph: distribution_sub_graph(configuration, position + 1, n_distributions),
            implicit_values_range,
            scale_group: DISTRIBUTIONS_SCALE_GROUP,
            is_one_of_many: !is_separate,
            has_legend: legend_labels.length > 0,
        });
        collect_hidden_values_range(implicit_values_range, configuration.value_axis, distribution);
        return trace;
    });

    return distribution_figure(graph, free_size, traces, {
        implicit_values_range,
        values_title: distributions_value_axis_title(data),
        legend_labels,
        has_hovers,
    });
}

// The sub-graph (of a 1-based `index`) of a distribution among the `n_distributions` drawn distributions of a
// distributions graph, along the density axis. Separate sub-graphs are side by side. Otherwise, they are drawn on top
// of each other.
function distribution_sub_graph(
    configuration: DistributionsGraphConfiguration,
    index: number,
    n_distributions: number,
): SubGraph {
    return {
        index,
        n_graphs: n_distributions,
        graphs_gap: sub_graphs_gap(configuration.sub_graphs),
        is_mirrored: false,
        n_annotations: 0,
        annotation_size: null,
    };
}

// The number of density axes of a distribution graph: one per drawn distribution of separate sub-graphs, or else one.
function n_density_axes(graph: AnyDistributionGraph): number {
    if (graph instanceof DistributionGraph || !graph.configuration.sub_graphs.separate) {
        return 1;
    }
    return displayed_distributions(graph.data).length;
}

// The sizing of the data area of a distributions graph. The sub-graphs are placed along the density axis, with the gaps
// between them inside the data area. Each separate sub-graph is at least the `minimal_size` along the density axis.
function distributions_data_sizing(graph: DistributionsGraph): DataSizing {
    const configuration = graph.configuration;
    const sub_graphs = configuration.sub_graphs;
    const n_distributions = displayed_distributions(graph.data).length;
    const gaps = sub_graphs_gaps({
        n_graphs: n_distributions,
        graphs_gap: sub_graphs_gap(sub_graphs),
        is_mirrored: false,
    });
    const least_density_length = sub_graphs.separate ? n_distributions * sub_graphs.minimal_size : 0;
    const { width, height } = configuration.figure.minimal_net_data_size;
    const is_vertical = configuration.distribution.values_orientation === "VerticalValues";
    return {
        overheads: { width: [], height: [] },
        leading_overheads: { width: 0, height: 0 },
        gaps: is_vertical ? { width: gaps, height: [] } : { width: [], height: gaps },
        least_net_size: is_vertical
            ? { width: Math.max(width, least_density_length), height }
            : { width, height: Math.max(height, least_density_length) },
    };
}

// The Plotly figure of the `traces` of a distribution graph, with its layout (see `distribution_layout`) for the final
// size of the figure (see `finalize_layout` for the `free_size`), and its sizes. A `Log10Base` value axis adds the
// traces of its twin log axis.
function distribution_figure(
    graph: AnyDistributionGraph,
    free_size: PixelSize | null,
    traces: PlotlyObject[],
    options: Omit<DistributionLayoutOptions, "size" | "plot_size" | "sides_content">,
): LaidOutFigure {
    const configuration = graph.configuration;
    if (configuration.value_axis.scale.log_base === "Log10Base") {
        const [value_axis_letter] = axes_letters(configuration.distribution);
        push_twin_log_axis_traces(traces, {
            letter: value_axis_letter,
            twin_index: TWIN_LOG_AXIS_INDEX,
            n_cross_axes: n_density_axes(graph),
        });
    }

    const sizing =
        graph instanceof DistributionGraph
            ? default_data_sizing(configuration.figure)
            : distributions_data_sizing(graph);
    const [layout, sizes] = finalize_layout(configuration.figure, sizing, free_size, (size, plot_size) =>
        distribution_layout(graph, {
            ...options,
            size,
            plot_size,
            sides_content: new SidesContent(least_plot_pixel_size(sizing), plot_size),
        }),
    );
    return { figure: plotly_figure(traces, layout), sizes };
}

// The Plotly `histnorm` of the density axis of a histogram: counts (`null`), fractions or percents. Other styles have
// none.
function histogram_density_histnorm(configuration: AnyDistributionGraphConfiguration): string | null {
    if (configuration.distribution.style !== "HistogramDistribution") {
        return null;
    } else if (configuration.density_axis.scale.percent) {
        return "percent";
    } else if (configuration.distribution.normalize) {
        return "probability";
    } else {
        return null;
    }
}

// The widest range Plotly may pick for the density axis of a histogram, for its labels: up to the `n_values` (the
// values in a distribution), or up to 1 or 100 when the counts are fractions or percents.
function histogram_density_labels_range(configuration: AnyDistributionGraphConfiguration, n_values: number): Range {
    switch (histogram_density_histnorm(configuration)) {
        case "percent":
            return { minimum: 0, maximum: 100 };
        case "probability":
            return { minimum: 0, maximum: 1 };
        default:
            return { minimum: 0, maximum: n_values };
    }
}

/** The points of a cumulative curve (see {@link cumulative_curve}). */
export interface CumulativeCurve {
    /** The (scaled) value of each point, in ascending order. */
    readonly scaled_values: number[];
    /** The cumulative count (or fraction, or percent) of each point. */
    readonly cumulative_values: number[];
    /** The (0-based) index among the values of the value of each point. */
    readonly value_indices: number[];
}

/**
 * The cumulative curve of some (scaled) values: the values in ascending order, each with the count of the values up to
 * it (from 1 to the number of values), or down to it if `is_descending` (from that number down to 1). The counts may
 * be fractions of the number of values, or percents. Equal values keep their order. The points of a run of 3 or more
 * equal values are collapsed to the run's first and last points, which the curve's line joins anyway.
 *
 * @param scaled_values The (scaled) values.
 * @param options Whether the counts descend, and whether they are fractions or percents of the number of values.
 * @returns The points of the curve.
 */
export function cumulative_curve(
    scaled_values: readonly number[],
    options: { readonly is_descending: boolean; readonly is_normalized: boolean; readonly is_percent: boolean },
): CumulativeCurve {
    const { is_descending, is_normalized, is_percent } = options;
    const n_values = scaled_values.length;
    // Sorting is stable, so equal values keep their order.
    const permutation = Array.from({ length: n_values }, (_value, index) => index).sort(
        (left, right) => (scaled_values[left] as number) - (scaled_values[right] as number),
    );
    const sorted_values = permutation.map((index) => scaled_values[index] as number);

    const kept_positions = sorted_values
        .map((_value, position) => position)
        .filter(
            (position) =>
                position === 0 ||
                position === n_values - 1 ||
                sorted_values[position - 1] !== sorted_values[position] ||
                sorted_values[position] !== sorted_values[position + 1],
        );

    const cumulative_value = (position: number): number => {
        const count = is_descending ? n_values - position : position + 1;
        if (is_percent) {
            return (count * 100) / n_values;
        } else if (is_normalized) {
            return count / n_values;
        } else {
            return count;
        }
    };

    return {
        scaled_values: kept_positions.map((position) => sorted_values[position] as number),
        cumulative_values: kept_positions.map(cumulative_value),
        value_indices: kept_positions.map((position) => permutation[position] as number),
    };
}

// The Plotly trace (of a 0-based `trace_index`) of a distribution of `values`, whose scaled values are collected into
// the `implicit_values_range`, as the configuration's style draws it. The trace's `name` names it (if any), it has the
// `color` (if any) and the line `width` (if any), and it is filled if `is_filled`. It is drawn in the axes of the
// `sub_graph` (if any) along the density axis. The traces of a `scale_group` (if any) have densities of the same scale.
// If `is_one_of_many`, the trace is overlaid with others. All of them are then at the same place across the density
// axis, and overlaid histograms are half-transparent. In a graph which `has_legend`, a trace without a name is left out
// of the legend. Plotly draws no hover label for a value. If there is a `hover` of the values (by their position), the
// `hover_per_trace` gets the hover of the trace instead, whose label is in the trace's color. The hovers are shown on
// the values drawn as points: along a cumulative curve, or the outliers of a box. A histogram has no hovers. The `uid`
// of the trace is of its distribution, by its `distribution_index` (if any).
function distribution_trace(options: {
    readonly values: readonly number[];
    readonly hover: EntityHover | null;
    readonly hover_per_trace: Map<number, TraceHover>;
    readonly trace_index: number;
    readonly distribution_index: number | null;
    readonly name: string | null;
    readonly color: string | null;
    readonly width: number | null;
    readonly is_filled: boolean;
    readonly configuration: AnyDistributionGraphConfiguration;
    readonly sub_graph: SubGraph | null;
    readonly implicit_values_range: MaybeRange;
    readonly scale_group: string | null;
    readonly is_one_of_many: boolean;
    readonly has_legend: boolean;
}): PlotlyObject {
    const { values, hover, name, color, width, is_filled, configuration, is_one_of_many } = options;
    const distribution = configuration.distribution;
    // The color of the line of a curve, which Plotly also gives the points of a box or a violin.
    const line_color = color ?? plotly_default_color(options.trace_index);
    const style = distribution.style;
    const is_vertical = distribution.values_orientation === "VerticalValues";

    const scaled_values = scale_axis_values(configuration.value_axis.scale, values, false);
    collect_range(options.implicit_values_range, scaled_values);

    const [x_axis_index, x0, y_axis_index, y0] = plotly_sub_graph_axes({
        basis_sub_graph: options.sub_graph,
        values_orientation: distribution.values_orientation,
    });
    const axes = {
        xaxis: plotly_axis("x", x_axis_index, { is_short: true, is_forced: is_one_of_many }),
        yaxis: plotly_axis("y", y_axis_index, { is_short: true, is_forced: is_one_of_many }),
        x0,
        y0,
    };
    const showlegend = options.has_legend && name === null ? false : null;
    const uid = trace_uid("Distribution", options.distribution_index, null);

    if (style === "CumulativeDistribution") {
        const curve = cumulative_curve(scaled_values, {
            is_descending: distribution.cumulative_descending,
            is_normalized: distribution.normalize,
            is_percent: configuration.density_axis.scale.percent,
        });
        if (hover !== null) {
            const value_indices = curve.value_indices;
            const label_color = scatter_label_color({
                mode: "lines",
                marker_color: null,
                outline_color: null,
                outline_width: 0,
                line_color,
                line_width: width ?? PLOTLY_LINE_WIDTH,
                is_filled,
            });
            options.hover_per_trace.set(options.trace_index, (point_number) => ({
                text: hover(value_indices[hovered_point_index(point_number, value_indices.length)] as number),
                color: label_color,
            }));
        }
        return {
            type: "scatter",
            uid,
            x: is_vertical ? curve.cumulative_values : curve.scaled_values,
            y: is_vertical ? curve.scaled_values : curve.cumulative_values,
            ...axes,
            mode: "lines",
            name,
            showlegend,
            hoverinfo: "none",
            line: { color, width },
            fill: is_filled ? (is_vertical ? "tozerox" : "tozeroy") : "none",
        };
    }

    const is_histogram = style === "HistogramDistribution";
    // Only the values drawn as points have hovers, so a histogram (which draws none) has no hover.
    const points_hover = is_histogram ? null : hover;
    if (points_hover !== null) {
        options.hover_per_trace.set(options.trace_index, (point_number) => ({
            text: points_hover(hovered_point_index(point_number, values.length)),
            color: line_color,
        }));
    }
    let fillcolor: string | null = null;
    if (!is_histogram) {
        // Plotly fills a box or a violin by default, so an unfilled one is filled with no color.
        fillcolor = !is_filled ? NO_COLOR : color === null ? null : fill_color(color);
    }
    // Overlaid, all the distributions are at one place across the density axis, so Plotly draws them over each other.
    // A histogram has no such place, since Plotly overlays it by the layout's `barmode`.
    const overlaid_places = is_one_of_many && !is_histogram ? scaled_values.map(() => (is_vertical ? "X" : "Y")) : null;
    return {
        type: BOX_STYLES.has(style) ? "box" : is_histogram ? "histogram" : "violin",
        uid,
        x: is_vertical ? overlaid_places : scaled_values,
        y: is_vertical ? scaled_values : overlaid_places,
        ...axes,
        histnorm: histogram_density_histnorm(configuration),
        orientation: is_histogram ? null : is_vertical ? "v" : "h",
        side: CURVE_STYLES.has(style) ? "positive" : null,
        box: { visible: BOXED_STYLES.has(style) },
        boxpoints: style === "BoxOutliersDistribution" ? "outliers" : style === "BoxDistribution" ? false : null,
        name,
        showlegend,
        // The hover is on the points alone, without Plotly's statistics of the whole distribution.
        hoveron: points_hover === null ? null : "points",
        hoverinfo: "none",
        // A histogram has neither a line nor a fill color, only the color of its bars.
        line: { color: is_histogram ? null : color, width: is_histogram ? null : width },
        fillcolor,
        marker: { color: is_histogram ? color : null },
        // Overlaid histograms are half-transparent, like the fills of the other styles.
        opacity: is_histogram && is_one_of_many ? 0.5 : null,
        scalegroup: options.scale_group,
        spanmode: "hard",
    };
}

// What the layout of a distribution graph is built from (see `distribution_layout`). The `values_title` is the title of
// the values given in the data, if any. The `legend_labels` are those of the legend of an overlay (empty if there is
// none).
interface DistributionLayoutOptions {
    readonly size: MaybePixelSize;
    readonly plot_size: Size;
    readonly sides_content: SidesContent;
    readonly implicit_values_range: Readonly<MaybeRange>;
    readonly values_title: string | null;
    readonly legend_labels: readonly string[];
    readonly has_hovers: boolean;
}

// The layout of a distribution graph of a figure `size`, for a plot of `plot_size` pixels: the figure, the value bands,
// the value axis, the density axes, the names of the separate sub-graphs of a distributions graph, and the legend of an
// overlay. The content of the sides is added to the `sides_content`.
function distribution_layout(graph: AnyDistributionGraph, options: DistributionLayoutOptions): PlotlyLayout {
    const { size, plot_size, sides_content, legend_labels } = options;
    const configuration = graph.configuration;
    const value_axis = configuration.value_axis;
    const style = configuration.distribution.style;
    const is_vertical = configuration.distribution.values_orientation === "VerticalValues";
    const [value_axis_letter, density_axis_letter] = axes_letters(configuration.distribution);
    const scaled_values_range = final_scaled_range(options.implicit_values_range, value_axis.scale);
    // The sub-graphs are placed along the density axis.
    const pixel_length = is_vertical ? plot_size.width : plot_size.height;

    // Only the density axis is split per sub-graph. The value axis is shared, so the value bands are pushed once per
    // sub-graph. Each stretches across its own density axis, and not across the gaps between the sub-graphs. The bands
    // are on the value axis Plotly is given the values of. This is linear even for a `Log10Base` axis, whose ticks are
    // those of its twin log axis.
    const shapes: PlotlyObject[] = [];
    const push_value_bands_shapes = is_vertical ? push_horizontal_bands_shapes : push_vertical_bands_shapes;
    for (let density_axis_index = 1; density_axis_index <= n_density_axes(graph); density_axis_index += 1) {
        const density_ref = plotly_axis(density_axis_letter, density_axis_index, { is_short: true, is_forced: true });
        push_value_bands_shapes(
            shapes,
            value_axis,
            scaled_values_range,
            graph.data.value_bands,
            configuration.value_bands,
            { cross_ref: `${density_ref as string} domain`, is_plotly_log: false },
        );
    }

    const has_legend = legend_labels.length > 0;
    const layout = plotly_layout(configuration.figure, {
        size,
        sides_content,
        title: graph.data.figure_title,
        has_legend,
        has_hovers: options.has_hovers,
        shapes,
    });

    // A histogram's bins touch, and overlaid histograms are drawn over each other rather than side by side.
    if (style === "HistogramDistribution") {
        layout.bargap = 0;
        layout.barmode = "overlay";
    }

    // Plotly computes the distribution (bins, densities, quartiles) from the values it is given. So it must be given
    // the scaled (log) values, even when showing the ticks of the real values.
    const value_axis_title = options.values_title ?? value_axis.title;
    const font_family = configuration.figure.font_family;
    if (value_axis.scale.log_base === "Log10Base") {
        set_layout_twin_log_axis(layout, {
            letter: value_axis_letter,
            twin_index: TWIN_LOG_AXIS_INDEX,
            axis_configuration: value_axis,
            title: value_axis_title,
            range: scaled_values_range,
            sides_content,
            font_family,
        });
    } else {
        set_layout_axis(layout, `${value_axis_letter}axis`, value_axis, {
            sides_content,
            font_family,
            title: value_axis_title,
            range: scaled_values_range,
            line_place: null,
        });
    }

    if (graph instanceof DistributionGraph) {
        set_layout_distribution_density_axis(layout, graph, { sides_content, shapes });
    } else {
        set_layout_distributions_density_axes(layout, graph, { sides_content, pixel_length });
        if (graph.configuration.sub_graphs.separate) {
            push_series_annotations(layout, graph, { sides_content, pixel_length });
        }
    }

    if (has_legend) {
        set_layout_legend(layout, 1, null, "traces");
        const items = legend_side_panel_items({
            legend: plotly_legend(1),
            labels: legend_labels,
            title: null,
            legend_configuration: null,
            default_order: CATEGORICAL_LEGEND_ORDER,
            sides_content,
            font_family,
        });
        place_side_panel(layout, configuration.figure, items, { sides_content });
    }

    set_layout_margins(layout, configuration.figure, sides_content);
    return layout;
}

// The (scaled) range of the density axis given by its configuration. Either end may be `null`, for Plotly to pick.
function configured_density_range(density_axis: AxisConfiguration): MaybeRange {
    const density_scale = density_axis.scale;
    return {
        minimum: density_scale.minimum === null ? null : scale_axis_value(density_scale, density_scale.minimum),
        maximum: density_scale.maximum === null ? null : scale_axis_value(density_scale, density_scale.maximum),
    };
}

// The (scaled) range of the density axis of a cumulative curve of `n_values`: whatever the configuration gives, and
// otherwise from 0 up to the number of values, or up to 1 or 100 when the counts are fractions or percents.
function cumulative_density_range(configuration: AnyDistributionGraphConfiguration, n_values: number): Range {
    const density_range = configured_density_range(configuration.density_axis);
    let cumulative_maximum = n_values;
    if (configuration.density_axis.scale.percent) {
        cumulative_maximum = 100;
    } else if (configuration.distribution.normalize) {
        cumulative_maximum = 1;
    }
    return { minimum: density_range.minimum ?? 0, maximum: density_range.maximum ?? cumulative_maximum };
}

// The (scaled) range of the tick labels of the density axis of a histogram whose distributions have at most `n_values`.
// Plotly picks whatever end of the range isn't given, from the bins it computes, so it is the widest it may pick.
function histogram_density_axis_labels_range(
    configuration: AnyDistributionGraphConfiguration,
    density_range: MaybeRange,
    n_values: number,
): Range {
    const labels_range = histogram_density_labels_range(configuration, n_values);
    return {
        minimum: density_range.minimum ?? labels_range.minimum,
        maximum: density_range.maximum ?? labels_range.maximum,
    };
}

// Set the Plotly density axis of a distribution graph, titled by the name of the distribution (if any), or else by the
// configured title. A cumulative curve has the cumulative bands, which are added to the `shapes`. A histogram or a
// cumulative curve has density ticks, and the other styles have none.
function set_layout_distribution_density_axis(
    layout: PlotlyLayout,
    graph: DistributionGraph,
    options: { readonly sides_content: SidesContent; readonly shapes: PlotlyObject[] },
): void {
    const { sides_content, shapes } = options;
    const configuration = graph.configuration;
    const distribution = graph.data.distribution;
    const density_axis = configuration.density_axis;
    const style = configuration.distribution.style;
    const is_vertical = configuration.distribution.values_orientation === "VerticalValues";
    const [, density_axis_letter] = axes_letters(configuration.distribution);
    const density_axis_name = `${density_axis_letter}axis`;
    const density_axis_title = distribution.name ?? density_axis.title;
    const n_values = displayed_values(distribution).length;

    if (style === "CumulativeDistribution") {
        const cumulative_range = cumulative_density_range(configuration, n_values);
        set_layout_axis(layout, density_axis_name, density_axis, {
            sides_content,
            font_family: configuration.figure.font_family,
            title: density_axis_title,
            range: cumulative_range,
            line_place: null,
        });
        // The offsets of the cumulative bands are fractions, so they are scaled by the number of values for counts. A
        // percent scale scales them itself.
        const is_count = !density_axis.scale.percent && !configuration.distribution.normalize;
        const push_cumulative_bands_shapes = is_vertical ? push_vertical_bands_shapes : push_horizontal_bands_shapes;
        push_cumulative_bands_shapes(
            shapes,
            density_axis,
            cumulative_range,
            graph.data.cumulative_bands,
            configuration.cumulative_bands,
            { bands_scale: is_count ? n_values : 1 },
        );
    } else if (style === "HistogramDistribution") {
        const density_range = configured_density_range(density_axis);
        set_layout_axis(layout, density_axis_name, density_axis, {
            sides_content,
            font_family: configuration.figure.font_family,
            title: density_axis_title,
            range: density_range,
            labels_range: histogram_density_axis_labels_range(configuration, density_range, n_values),
            line_place: null,
        });
    } else {
        set_layout_tickless_density_axis(layout, density_axis_name, {
            title: density_axis_title,
            title_font: density_axis.title_font,
            font_family: configuration.figure.font_family,
            sides_content,
            domain: null,
        });
    }
}

// Set the Plotly density axes of a distributions graph. Separate sub-graphs have one each, with its domain and no
// title, since the names of the distributions title them (see `push_series_annotations`). An overlay has one, titled by
// the data's `density_axis_title` (if any), or else by the configured title. A histogram or a cumulative curve has
// density ticks, and the other styles have none. The density range of a cumulative curve covers the values of its
// distribution, or overlaid, those of the distribution with the most values. So does the widest range of a histogram's
// labels.
function set_layout_distributions_density_axes(
    layout: PlotlyLayout,
    graph: DistributionsGraph,
    options: {
        readonly sides_content: SidesContent;
        readonly pixel_length: number;
    },
): void {
    const { sides_content, pixel_length } = options;
    const configuration = graph.configuration;
    const density_axis = configuration.density_axis;
    const style = configuration.distribution.style;
    const [, density_axis_letter] = axes_letters(configuration.distribution);
    const is_separate = configuration.sub_graphs.separate;
    const title = is_separate ? null : (graph.data.density_axis_title ?? density_axis.title);
    const density_range = configured_density_range(density_axis);

    const distributions = graph.data.distributions;
    const n_values_per_distribution = displayed_distributions(graph.data).map(
        (distribution_index) => displayed_values(distributions[distribution_index] as DistributionData).length,
    );
    const n_distributions = n_values_per_distribution.length;
    const most_n_values = Math.max(...n_values_per_distribution);

    for (let density_axis_index = 1; density_axis_index <= n_density_axes(graph); density_axis_index += 1) {
        const axis = plotly_axis(density_axis_letter, density_axis_index) as string;
        const sub_graph = distribution_sub_graph(configuration, density_axis_index, n_distributions);
        const domain = plotly_sub_graph_domain(sub_graph, pixel_length);
        if (style === "CumulativeDistribution") {
            const n_values = is_separate
                ? (n_values_per_distribution[density_axis_index - 1] as number)
                : most_n_values;
            set_layout_axis(layout, axis, density_axis, {
                sides_content,
                font_family: configuration.figure.font_family,
                title,
                range: cumulative_density_range(configuration, n_values),
                line_place: null,
                domain,
            });
        } else if (style === "HistogramDistribution") {
            set_layout_axis(layout, axis, density_axis, {
                sides_content,
                font_family: configuration.figure.font_family,
                title,
                range: density_range,
                labels_range: histogram_density_axis_labels_range(configuration, density_range, most_n_values),
                line_place: null,
                domain,
            });
        } else {
            set_layout_tickless_density_axis(layout, axis, {
                title,
                title_font: density_axis.title_font,
                font_family: configuration.figure.font_family,
                sides_content,
                domain,
            });
        }
    }
}

// Push the names of the separate sub-graphs of a distributions graph as Plotly annotations, and the title of the
// series axis. Each name is placed along the series axis at the middle of its sub-graph, rotated by the `ticks_angle`
// of the `series_axis` (by default parallel to the axis, as an axis title would be). The names go past the density tick
// labels (of a histogram or a cumulative curve), which are the farthest content on their side so far. The title is
// placed once, past the names, centered along the whole series axis. It is the data's `series_axis_title`, or else its
// `density_axis_title`, or else the configured title of the series axis. The names and the title are added to the
// `sides_content`.
function push_series_annotations(
    layout: PlotlyLayout,
    graph: DistributionsGraph,
    options: { readonly sides_content: SidesContent; readonly pixel_length: number },
): void {
    const { sides_content, pixel_length } = options;
    const configuration = graph.configuration;
    const series_axis = configuration.series_axis;
    const is_vertical = configuration.distribution.values_orientation === "VerticalValues";
    const [value_axis_letter, density_axis_letter] = axes_letters(configuration.distribution);
    // The series axis is along the density axis.
    const is_vertical_series_axis = !is_vertical;
    const names = displayed_distributions(graph.data).map(
        (distribution_index) => (graph.data.distributions[distribution_index] as DistributionData).name,
    );

    const ticks_font = series_axis.ticks_font;
    const screen_angle = axis_screen_ticks_angle(series_axis.ticks_angle ?? 0, is_vertical_series_axis);

    const has_density_labels =
        configuration.density_axis.show_ticks && DENSITY_STYLES.has(configuration.distribution.style);
    const density_labels_depth = has_density_labels ? (is_vertical ? sides_content.bottom : sides_content.left) : 0;
    const names_shift = has_density_labels ? -density_labels_depth : null;
    const value_ref = `${value_axis_letter} domain`;

    const plotly_annotations = (layout.annotations ??= []);
    const names_widths: number[] = [];
    const names_positions: number[] = [];
    if (series_axis.show_ticks) {
        names.forEach((name, position) => {
            if (name === null) {
                return;
            }
            const index = position + 1;
            const density_axis = plotly_axis(density_axis_letter, index, { is_short: true, is_forced: true }) as string;
            const density_ref = `${density_axis} domain`;
            plotly_annotations.push({
                text: name,
                font: plotly_font(ticks_font),
                textangle: screen_angle === 0 ? null : screen_angle,
                x: is_vertical ? 0.5 : 0,
                xref: is_vertical ? density_ref : value_ref,
                xanchor: is_vertical ? "center" : "right",
                xshift: is_vertical ? null : names_shift,
                y: is_vertical ? 0 : 0.5,
                yref: is_vertical ? value_ref : density_ref,
                yanchor: is_vertical ? "top" : "middle",
                yshift: is_vertical ? names_shift : null,
                showarrow: false,
                automargin: true,
            });

            // Each name is at the middle of its distribution's sub-graph.
            const sub_graph = distribution_sub_graph(configuration, index, names.length);
            const [domain_start, domain_end] = plotly_sub_graph_domain(sub_graph, pixel_length) ?? [0, 1];
            names_widths.push(text_size(name, ticks_font, configuration.figure.font_family).width);
            names_positions.push((domain_start + domain_end) / 2);
        });
    }

    const data = graph.data;
    const series_title = data.series_axis_title ?? data.density_axis_title ?? series_axis.title;
    const is_named = names_widths.length > 0;
    const names_height = is_named ? ticks_font.size : 0;
    const names_gap = is_named ? PLOTLY_ANNOTATION_PADDING : 0;
    const names_depth =
        names_gap +
        rotated_label_extent({
            width: Math.max(0, ...names_widths),
            height: names_height,
            screen_angle,
            is_vertical_axis: is_vertical_series_axis,
        }).depth;
    const series_title_height =
        series_title === null
            ? 0
            : text_size(series_title, series_axis.title_font, configuration.figure.font_family).height;
    add_labels(sides_content, {
        widths: names_widths,
        positions: names_positions,
        height: names_height,
        screen_angle,
        is_vertical_axis: is_vertical_series_axis,
        gap: density_labels_depth + names_gap,
        title_height: series_title_height,
        standoff: AXIS_TITLE_STANDOFF,
    });

    if (series_title !== null) {
        // The title is a text label, placed past the names.
        const title_font = series_axis.title_font;
        const names_clearance = density_labels_depth + names_depth + AXIS_TITLE_STANDOFF + series_title_height;
        plotly_annotations.push({
            text: series_title,
            font: plotly_font(title_font),
            textangle: is_vertical ? null : -90,
            x: is_vertical ? 0.5 : 0,
            xref: is_vertical ? "paper" : value_ref,
            xanchor: is_vertical ? "center" : "left",
            xshift: is_vertical ? null : -names_clearance,
            y: is_vertical ? 0 : 0.5,
            yref: is_vertical ? value_ref : "paper",
            yanchor: is_vertical ? "bottom" : "middle",
            yshift: is_vertical ? -names_clearance : null,
            showarrow: false,
            automargin: true,
        });
    }
}

// Set the Plotly density `axis` of a style which shows no density ticks (anything but a histogram or a cumulative
// curve), with its `title` (if any) in the `title_font` of the `font_family`, and its `domain` (if any, else the whole
// plot), and add the title to the `sides_content`. The axis only lays out the distributions' widths, so the user can't
// zoom or pan it.
function set_layout_tickless_density_axis(
    layout: PlotlyLayout,
    axis: string,
    options: {
        readonly title: string | null;
        readonly title_font: FontConfiguration;
        readonly font_family: string;
        readonly sides_content: SidesContent;
        readonly domain: readonly [number, number] | null;
    },
): void {
    const { title, title_font, font_family, sides_content } = options;
    const plotly_axis_title = plotly_title(title);
    if (plotly_axis_title !== null) {
        plotly_axis_title.standoff = AXIS_TITLE_STANDOFF;
        plotly_axis_title.font = plotly_font(title_font);
    }
    layout[axis] = {
        showticklabels: false,
        title: plotly_axis_title,
        automargin: true,
        domain: options.domain,
        fixedrange: true,
    };
    add_labels(sides_content, {
        widths: [],
        positions: [],
        height: 0,
        screen_angle: 0,
        is_vertical_axis: axis.startsWith("y"),
        gap: 0,
        title_height: title === null ? 0 : text_size(title, title_font, font_family).height,
        standoff: AXIS_TITLE_STANDOFF,
    });
}
