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
    type DistributionStyle,
    type MaybePixelSize,
} from "../schema/types.ts";
import {
    is_default_axis,
    joined_hovers,
    type MaybeRange,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    validate_axis_configuration,
    validate_bands_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_line_configuration,
    validate_unpositioned_axis,
} from "./common.ts";
import {
    add_labels,
    AXIS_TITLE_STANDOFF,
    collect_hidden_range,
    collect_range,
    default_data_sizing,
    entities_hovers,
    fill_color,
    final_scaled_range,
    finalize_layout,
    least_plot_pixel_size,
    masked_values,
    NO_COLOR,
    numeric_values,
    plotly_axis,
    plotly_figure,
    plotly_layout,
    plotly_sub_graph_axes,
    plotly_title,
    type PlotlyLayout,
    push_horizontal_bands_shapes,
    push_twin_log_axis_traces,
    push_vertical_bands_shapes,
    scale_axis_value,
    scale_axis_values,
    set_layout_axis,
    set_layout_margins,
    set_layout_twin_log_axis,
    SidesContent,
    type SubGraph,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
} from "./utilities.ts";
import {
    InvalidGraphError,
    location,
    number_text,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_mask_is_not_empty,
    validate_vector_is_not_empty,
    validate_vector_length,
    type Where,
} from "./validations.ts";

/** A distribution graph: a distribution graph or a distributions graph. */
export type AnyDistributionGraph = DistributionGraph | DistributionsGraph;

/**
 * Validate a distribution graph before it is drawn: its data, its configuration, and their combination. Drawing a
 * distributions graph is not implemented.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_any_distribution_graph(graph: AnyDistributionGraph): void {
    if (!(graph instanceof DistributionGraph)) {
        throw new Error("not implemented: drawing a DistributionsGraph");
    }
    validate_distribution_graph_data(["data"], graph.data);
    validate_distribution_graph_configuration(["configuration"], graph.configuration);
    validate_distribution_graph(graph);
}

/**
 * The Plotly figure of a distribution graph, after validating it (see `graph_to_figure`). Drawing a distributions
 * graph is not implemented.
 *
 * @param graph The graph.
 * @returns The figure.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function any_distribution_graph_to_figure(graph: AnyDistributionGraph): PlotlyFigure {
    validate_any_distribution_graph(graph);
    return distribution_graph_to_figure(graph as DistributionGraph);
}

// The styles which are drawn as a Plotly box.
const BOX_STYLES: ReadonlySet<DistributionStyle> = new Set(["BoxDistribution", "BoxOutliersDistribution"]);

// The styles which draw a box (inside a curve or a violin, or on its own).
const BOXED_STYLES: ReadonlySet<DistributionStyle> = new Set([
    "BoxDistribution",
    "ViolinBoxDistribution",
    "CurveBoxDistribution",
]);

// The styles which draw only the positive half of a violin.
const CURVE_STYLES: ReadonlySet<DistributionStyle> = new Set(["CurveDistribution", "CurveBoxDistribution"]);

// The styles whose density axis has a scale: the bin counts of a histogram, or the counts of a cumulative curve.
const DENSITY_STYLES: ReadonlySet<DistributionStyle> = new Set(["HistogramDistribution", "CumulativeDistribution"]);

// The (1-based) index of the twin Plotly log axis of a `Log10Base` value axis (see `set_layout_twin_log_axis`).
const TWIN_LOG_AXIS_INDEX = 2;

// Validate the configuration of the distribution. Plotly draws only solid lines. A histogram has neither a line nor an
// unfilled bar. Only a histogram or a cumulative curve may be normalized, and only a cumulative curve may descend.
function validate_distribution_configuration(where: Where, distribution: DistributionConfiguration): void {
    const line_where = [...where, "line"];
    const line = distribution.line;
    validate_line_configuration(line_where, line);

    if (line.style !== "SolidLine") {
        const style_where = [...line_where, "style"];
        throw new InvalidGraphError(style_where, `unsupported ${location(style_where)}: ${line.style ?? "nothing"}`);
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

// Validate the configuration of a distribution graph. No axis is positioned. The density axis can't be a log axis. It
// is left at its default, except for a histogram or a cumulative curve, and its percent requires normalizing. Only a
// cumulative curve has cumulative bands, whose offsets are fractions.
function validate_distribution_graph_configuration(where: Where, configuration: DistributionGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_distribution_configuration([...where, "distribution"], configuration.distribution);
    validate_axis_configuration([...where, "value_axis"], configuration.value_axis);
    validate_bands_configuration([...where, "value_bands"], configuration.value_bands, configuration.value_axis);
    validate_axis_configuration([...where, "density_axis"], configuration.density_axis);
    const cumulative_bands_where = [...where, "cumulative_bands"];
    validate_bands_configuration(cumulative_bands_where, configuration.cumulative_bands);
    for (const side of ["low", "middle", "high"] as const) {
        validate_is_fraction([...cumulative_bands_where, side, "offset"], configuration.cumulative_bands[side].offset);
    }

    const density_axis = configuration.density_axis;
    if (density_axis.scale.log_base !== null) {
        const log_base_where = [...where, "density_axis", "scale", "log_base"];
        throw new InvalidGraphError(
            log_base_where,
            `unsupported ${location(log_base_where)}: ${density_axis.scale.log_base}`,
        );
    }

    validate_unpositioned_axis([...where, "value_axis"], configuration.value_axis);
    validate_unpositioned_axis([...where, "density_axis"], density_axis);

    const style = configuration.distribution.style;
    const style_text = `${location([...where, "distribution", "style"])}: ${style}`;
    if (!DENSITY_STYLES.has(style) && !is_default_axis(density_axis)) {
        const density_axis_where = [...where, "density_axis"];
        throw new InvalidGraphError(density_axis_where, `specified ${location(density_axis_where)}\nfor ${style_text}`);
    }

    if (density_axis.scale.percent && !configuration.distribution.normalize) {
        const percent_where = [...where, "density_axis", "scale", "percent"];
        throw new InvalidGraphError(
            percent_where,
            `specified ${location(percent_where)}\n` + `without ${location([...where, "distribution", "normalize"])}`,
        );
    }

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

// The hovers of the `n_values` drawn values of a distribution, if any: its `hover` (if any) followed by the hovers of
// its points, whose names are titled by the `points_title` (if any).
function displayed_hovers(
    distribution: DistributionData,
    n_values: number,
    points_title: string | null,
): string[] | null {
    const hover = distribution.hover;
    const points = distribution.points;
    return joined_hovers(
        hover === null ? null : Array.from({ length: n_values }, () => hover),
        masked_values(entities_hovers(points, points_title), points.mask, null),
    );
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

// The Plotly figure of a valid distribution graph (see `graph_to_figure`).
function distribution_graph_to_figure(graph: DistributionGraph): PlotlyFigure {
    const configuration = graph.configuration;
    const distribution = graph.data.distribution;
    const implicit_values_range: MaybeRange = { minimum: null, maximum: null };

    const values = displayed_values(distribution);
    const hovers = displayed_hovers(distribution, values.length, configuration.distribution.points_title);
    const line = configuration.distribution.line;
    const traces = [
        distribution_trace({
            values,
            hovers,
            name: distribution.name ?? "Trace",
            color: distribution.color ?? line.color,
            width: line.width,
            is_filled: line.is_filled,
            configuration,
            sub_graph: null,
            implicit_values_range,
        }),
    ];
    collect_hidden_values_range(implicit_values_range, configuration.value_axis, distribution);

    if (configuration.value_axis.scale.log_base === "Log10Base") {
        const [value_axis_letter] = axes_letters(configuration.distribution);
        push_twin_log_axis_traces(traces, { letter: value_axis_letter, twin_index: TWIN_LOG_AXIS_INDEX });
    }

    const sizing = default_data_sizing(configuration.figure);
    const layout = finalize_layout(configuration.figure, sizing, (size, plot_size) =>
        distribution_layout(graph, {
            size,
            sides_content: new SidesContent(least_plot_pixel_size(sizing), plot_size),
            implicit_values_range,
            has_hovers: hovers !== null,
        }),
    );
    return plotly_figure(traces, layout);
}

// The Plotly `histnorm` of the density axis of a histogram: counts (`null`), fractions or percents. Other styles have
// none.
function histogram_density_histnorm(configuration: DistributionGraphConfiguration): string | null {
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
function histogram_density_labels_range(configuration: DistributionGraphConfiguration, n_values: number): Range {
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
    /** The hover of each point, if any. */
    readonly hovers: string[] | null;
}

/**
 * The cumulative curve of some (scaled) values: the values in ascending order, each with the count of the values up to
 * it (from 1 to the number of values), or down to it if `is_descending` (from that number down to 1). The counts may
 * be fractions of the number of values, or percents. Equal values keep their order, and so do their hovers (if any).
 * The points of a run of 3 or more equal values are collapsed to the run's first and last points, which the curve's
 * line joins anyway.
 *
 * @param scaled_values The (scaled) values.
 * @param hovers The hover of each value, if any.
 * @param options Whether the counts descend, and whether they are fractions or percents of the number of values.
 * @returns The points of the curve.
 */
export function cumulative_curve(
    scaled_values: readonly number[],
    hovers: readonly string[] | null,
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
        hovers:
            hovers === null
                ? null
                : kept_positions.map((position) => hovers[permutation[position] as number] as string),
    };
}

// The Plotly trace of a distribution of `values`, whose scaled values are collected into the `implicit_values_range`,
// as the configuration's style draws it. The `hovers` (if any) are those of the values. They are shown on the values
// drawn as points: along a cumulative curve, or the outliers of a box. A histogram has no hovers. The trace's `name`
// names it, it has the `color` (if any) and the line `width` (if any), and it is filled if `is_filled`. It is drawn in
// the axes of the `sub_graph` (if any) along the density axis.
function distribution_trace(options: {
    readonly values: readonly number[];
    readonly hovers: readonly string[] | null;
    readonly name: string;
    readonly color: string | null;
    readonly width: number | null;
    readonly is_filled: boolean;
    readonly configuration: DistributionGraphConfiguration;
    readonly sub_graph: SubGraph | null;
    readonly implicit_values_range: MaybeRange;
}): PlotlyObject {
    const { values, hovers, name, color, width, is_filled, configuration } = options;
    const distribution = configuration.distribution;
    const style = distribution.style;
    const is_vertical = distribution.values_orientation === "VerticalValues";

    const scaled_values = scale_axis_values(configuration.value_axis.scale, values, false);
    collect_range(options.implicit_values_range, scaled_values);

    const [x_axis_index, x0, y_axis_index, y0] = plotly_sub_graph_axes({
        basis_sub_graph: options.sub_graph,
        values_orientation: distribution.values_orientation,
    });
    const axes = {
        xaxis: plotly_axis("x", x_axis_index, { is_short: true }),
        yaxis: plotly_axis("y", y_axis_index, { is_short: true }),
        x0,
        y0,
    };

    if (style === "CumulativeDistribution") {
        const curve = cumulative_curve(scaled_values, hovers, {
            is_descending: distribution.cumulative_descending,
            is_normalized: distribution.normalize,
            is_percent: configuration.density_axis.scale.percent,
        });
        return {
            type: "scatter",
            x: is_vertical ? curve.cumulative_values : curve.scaled_values,
            y: is_vertical ? curve.scaled_values : curve.cumulative_values,
            ...axes,
            mode: "lines",
            name,
            text: curve.hovers,
            hovertemplate: curve.hovers === null ? null : "%{text}<extra></extra>",
            hoverinfo: curve.hovers === null ? "none" : null,
            line: { color, width },
            fill: is_filled ? (is_vertical ? "tozerox" : "tozeroy") : "none",
        };
    }

    const is_histogram = style === "HistogramDistribution";
    // Only the values drawn as points have hovers, so a histogram (which draws none) has no hover.
    const points_hovers = is_histogram ? null : hovers;
    let fillcolor: string | null = null;
    if (!is_histogram) {
        // Plotly fills a box or a violin by default, so an unfilled one is filled with no color.
        fillcolor = !is_filled ? NO_COLOR : color === null ? null : fill_color(color);
    }
    return {
        type: BOX_STYLES.has(style) ? "box" : is_histogram ? "histogram" : "violin",
        x: is_vertical ? null : scaled_values,
        y: is_vertical ? scaled_values : null,
        ...axes,
        histnorm: histogram_density_histnorm(configuration),
        orientation: is_histogram ? null : is_vertical ? "v" : "h",
        side: CURVE_STYLES.has(style) ? "positive" : null,
        box: { visible: BOXED_STYLES.has(style) },
        boxpoints: style === "BoxOutliersDistribution" ? "outliers" : style === "BoxDistribution" ? false : null,
        name,
        text: points_hovers,
        // The hover is the text alone, on the points alone, without Plotly's statistics of the whole distribution.
        hovertemplate: points_hovers === null ? null : "%{text}<extra></extra>",
        hoveron: points_hovers === null ? null : "points",
        hoverinfo: points_hovers === null ? "none" : null,
        // A histogram has neither a line nor a fill color, only the color of its bars.
        line: { color: is_histogram ? null : color, width: is_histogram ? null : width },
        fillcolor,
        marker: { color: is_histogram ? color : null },
        spanmode: "hard",
    };
}

// The layout of a distribution graph for a size of the figure (either dimension may be `null`), given the content of
// the sides of its plot, the implicit (scaled) range of its values, and whether it has hovers.
function distribution_layout(
    graph: DistributionGraph,
    options: {
        readonly size: MaybePixelSize;
        readonly sides_content: SidesContent;
        readonly implicit_values_range: Readonly<MaybeRange>;
        readonly has_hovers: boolean;
    },
): PlotlyLayout {
    const { size, sides_content, has_hovers } = options;
    const configuration = graph.configuration;
    const distribution = graph.data.distribution;
    const value_axis = configuration.value_axis;
    const density_axis = configuration.density_axis;
    const style = configuration.distribution.style;
    const is_vertical = configuration.distribution.values_orientation === "VerticalValues";
    const [value_axis_letter, density_axis_letter] = axes_letters(configuration.distribution);
    const density_axis_name = `${density_axis_letter}axis`;
    const scaled_values_range = final_scaled_range(options.implicit_values_range, value_axis.scale);

    // The value bands are on the value axis Plotly is given the values of, which is linear even for a `Log10Base`
    // axis, whose ticks are those of its twin log axis.
    const shapes: PlotlyObject[] = [];
    const push_value_bands_shapes = is_vertical ? push_horizontal_bands_shapes : push_vertical_bands_shapes;
    push_value_bands_shapes(
        shapes,
        value_axis,
        scaled_values_range,
        graph.data.value_bands,
        configuration.value_bands,
        {
            is_plotly_log: false,
        },
    );

    const layout = plotly_layout(configuration.figure, {
        size,
        sides_content,
        title: graph.data.figure_title,
        has_legend: false,
        has_hovers,
        shapes,
    });

    // A histogram's bins touch.
    if (style === "HistogramDistribution") {
        layout.bargap = 0;
        layout.barmode = "overlay";
    }

    // Plotly computes the distribution (bins, densities, quartiles) from the values it is given. So it must be given
    // the scaled (log) values, even when showing the ticks of the real values.
    const value_axis_title = distribution.values.title ?? value_axis.title;
    if (value_axis.scale.log_base === "Log10Base") {
        set_layout_twin_log_axis(layout, {
            letter: value_axis_letter,
            twin_index: TWIN_LOG_AXIS_INDEX,
            axis_configuration: value_axis,
            title: value_axis_title,
            range: scaled_values_range,
            sides_content,
        });
    } else {
        set_layout_axis(layout, `${value_axis_letter}axis`, value_axis, {
            sides_content,
            title: value_axis_title,
            range: scaled_values_range,
            line_place: null,
        });
    }

    const density_scale = density_axis.scale;
    const density_range = {
        minimum: density_scale.minimum === null ? null : scale_axis_value(density_scale, density_scale.minimum),
        maximum: density_scale.maximum === null ? null : scale_axis_value(density_scale, density_scale.maximum),
    };
    const density_axis_title = distribution.name ?? density_axis.title;
    const n_values = displayed_values(distribution).length;

    if (style === "CumulativeDistribution") {
        // The offsets of the cumulative bands are fractions, so they are scaled by the number of values for counts. A
        // percent scale scales them itself.
        let cumulative_maximum = n_values;
        let bands_scale = n_values;
        if (density_scale.percent) {
            cumulative_maximum = 100;
            bands_scale = 1;
        } else if (configuration.distribution.normalize) {
            cumulative_maximum = 1;
            bands_scale = 1;
        }
        const cumulative_range = {
            minimum: density_range.minimum ?? 0,
            maximum: density_range.maximum ?? cumulative_maximum,
        };
        set_layout_axis(layout, density_axis_name, density_axis, {
            sides_content,
            title: density_axis_title,
            range: cumulative_range,
            line_place: null,
        });
        const push_cumulative_bands_shapes = is_vertical ? push_vertical_bands_shapes : push_horizontal_bands_shapes;
        push_cumulative_bands_shapes(
            shapes,
            density_axis,
            cumulative_range,
            graph.data.cumulative_bands,
            configuration.cumulative_bands,
            { bands_scale },
        );
    } else if (style === "HistogramDistribution") {
        // Plotly picks whatever end of the range isn't given, from the bins it computes.
        const labels_range = histogram_density_labels_range(configuration, n_values);
        set_layout_axis(layout, density_axis_name, density_axis, {
            sides_content,
            title: density_axis_title,
            range: density_range,
            labels_range: {
                minimum: density_range.minimum ?? labels_range.minimum,
                maximum: density_range.maximum ?? labels_range.maximum,
            },
            line_place: null,
        });
    } else {
        set_layout_tickless_density_axis(layout, density_axis_name, {
            title: distribution.name,
            title_font_size: density_axis.title_font_size,
            sides_content,
        });
    }

    set_layout_margins(layout, configuration.figure, sides_content);
    return layout;
}

// Set the Plotly density `axis` of a style which shows no density ticks (anything but a histogram or a cumulative
// curve), with its `title` (if any) of `title_font_size` pixels, and add the title to the `sides_content`.
function set_layout_tickless_density_axis(
    layout: PlotlyLayout,
    axis: string,
    options: { readonly title: string | null; readonly title_font_size: number; readonly sides_content: SidesContent },
): void {
    const { title, title_font_size, sides_content } = options;
    const plotly_axis_title = plotly_title(title);
    if (plotly_axis_title !== null) {
        plotly_axis_title.standoff = AXIS_TITLE_STANDOFF;
        plotly_axis_title.font = { size: title_font_size };
    }
    layout[axis] = { showticklabels: false, title: plotly_axis_title, automargin: true };
    add_labels(sides_content, {
        widths: [],
        positions: [],
        height: 0,
        screen_angle: 0,
        is_vertical_axis: axis.startsWith("y"),
        gap: 0,
        title_height: title === null ? 0 : title_font_size,
        standoff: AXIS_TITLE_STANDOFF,
    });
}
