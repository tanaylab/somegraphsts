// The parts shared by several kinds of graphs: the validation of the combination of their data and configuration, and
// the layout of their figures: the axes and their ticks, the margins which hold what is beside the plot, the hovers,
// and the Plotly figure itself.

import {
    type AxisConfiguration,
    type BandsConfiguration,
    type BandsData,
    type ColorsConfiguration,
    type FigureConfiguration,
    MaybePixelSize,
    ScaleConfiguration,
    type VectorEntitiesData,
    type VectorValuesData,
} from "../schema/types.ts";
import type { NumberArray } from "../schema_support.ts";
import {
    cosd,
    hover_lines_texts,
    is_numeric_scale,
    numeric_scale_text,
    PLOTLY_DEFAULT_HEIGHT,
    PLOTLY_DEFAULT_WIDTH,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    sind,
    type Size,
} from "./common.ts";
import { text_width } from "./text_widths.ts";
import {
    InvalidGraphError,
    is_string_vector,
    location,
    number_text,
    validate_is_above,
    validate_is_color,
    validate_is_finite,
    validate_is_range,
    validate_vector_entries,
    validate_vector_is_finite,
    vector_number_type,
    type Where,
} from "./validations.ts";

/**
 * Validate that the configuration and the data of bands (a `field` of both the graph's data and configuration) are
 * compatible. A filled middle band requires the low and the high offsets, either of which may be given by the data.
 * The offsets of the data must be in order, and along a log scale axis they must be positive.
 *
 * @param field The field of the bands in the graph's data and configuration.
 * @param bands_configuration The configuration of the bands.
 * @param bands_data The data of the bands.
 * @param axis The configuration of the axis of the bands' offsets.
 */
export function validate_graph_bands(
    field: string,
    bands_configuration: BandsConfiguration,
    bands_data: BandsData,
    axis: AxisConfiguration,
): void {
    const configuration_where = ["configuration", field];
    const data_where = ["data", field];
    if (bands_configuration.middle.line.is_filled) {
        for (const [side, data_offset] of [
            ["low", bands_data.low_offset],
            ["high", bands_data.high_offset],
        ] as const) {
            if (bands_configuration[side].offset === null && data_offset === null) {
                const is_filled_where = [...configuration_where, "middle", "line", "is_filled"];
                throw new InvalidGraphError(
                    is_filled_where,
                    `${location(is_filled_where)} requires ${location([...configuration_where, side, "offset"])} ` +
                        `or ${location([...data_where, `${side}_offset`])}`,
                );
            }
        }
    }

    const offsets = [
        ["low_offset", bands_data.low_offset],
        ["middle_offset", bands_data.middle_offset],
        ["high_offset", bands_data.high_offset],
    ] as const;
    for (const [offset_field, offset] of offsets) {
        validate_is_finite([...data_where, offset_field], offset, "float32");
    }
    for (const [low_field, high_field] of [
        ["low_offset", "middle_offset"],
        ["middle_offset", "high_offset"],
        ["low_offset", "high_offset"],
    ] as const) {
        validate_is_range(
            [...data_where, low_field],
            bands_data[low_field],
            [...data_where, high_field],
            bands_data[high_field],
            "float32",
        );
    }
    if (axis.scale.log_base !== null) {
        for (const [offset_field, offset] of offsets) {
            validate_is_above([...data_where, offset_field], offset, 0, "float32");
        }
    }
}

/**
 * Validate that colors data (if any) is valid and consistent with its configuration. Color names must be colors, and
 * the keys of a categorical palette must be in it. A palette and a numeric scale require the kind of data they apply
 * to. Entries which the mask (if any) hides aren't validated.
 *
 * @param data_where Where the colors data is.
 * @param colors_data The colors data.
 * @param configuration_where Where the colors configuration is.
 * @param colors The colors configuration.
 * @param mask The mask of the entities, if any.
 */
export function validate_colors(
    data_where: Where,
    colors_data: NumberArray | readonly string[] | null,
    configuration_where: Where,
    colors: ColorsConfiguration,
    mask: readonly boolean[] | null,
): void {
    const data_text = location(data_where);
    const configuration_text = location(configuration_where);
    if (colors.fixed !== null) {
        if (colors_data !== null) {
            throw new InvalidGraphError(
                data_where,
                `can't specify ${data_text}\nfor ${configuration_text}.fixed: ${colors.fixed}`,
            );
        }
        return;
    }

    const strings = colors_data !== null && is_string_vector(colors_data) ? colors_data : null;
    const numbers = colors_data !== null && !is_string_vector(colors_data) ? colors_data : null;

    if (colors.legend.show) {
        if (colors_data === null) {
            throw new InvalidGraphError(data_where, `must specify ${data_text}\nfor ${configuration_text}.legend.show`);
        }
        if (strings !== null && colors.palette === null) {
            throw new InvalidGraphError(
                [...configuration_where, "legend", "show"],
                `can't specify ${configuration_text}.legend.show\nfor named ${data_text}`,
            );
        }
    }

    if (is_numeric_scale(colors)) {
        if (numbers === null) {
            throw new InvalidGraphError(
                data_where,
                `must specify numeric ${data_text}\nwhen using any of ${numeric_scale_text(configuration_where)}`,
            );
        }
        const scale = colors.scale;
        if (scale.log_base !== null) {
            validate_vector_entries(data_where, numbers, mask, (value, value_where) => {
                if (scale.minimum === null || value >= scale.minimum) {
                    validate_is_above(
                        value_where,
                        value + scale.log_regularization,
                        0,
                        vector_number_type(numbers),
                        `${location(value_where)}.(value + ${configuration_text}.scale.log_regularization)`,
                    );
                }
            });
        }
    }

    const palette = colors.palette;
    switch (palette?.kind) {
        case undefined:
            validate_vector_entries(data_where, strings, mask, (color, color_where) => {
                validate_is_color(color_where, color);
            });
            break;
        case "CategoricalPalette": {
            if (strings === null) {
                validate_kind_of_data(data_where, numbers, "categorical", configuration_where);
            }
            const keys: ReadonlySet<string> = new Set(palette.keys);
            validate_vector_entries(data_where, strings, mask, (key, key_where) => {
                if (!keys.has(key)) {
                    throw new InvalidGraphError(
                        key_where,
                        `invalid ${location(key_where)}: ${key}\ndoes not exist in ${configuration_text}.palette`,
                    );
                }
            });
            break;
        }
        case "AutomaticColors":
            if (strings === null) {
                validate_kind_of_data(data_where, numbers, "automatic", configuration_where);
            }
            break;
        case "ContinuousPalette":
            if (numbers === null) {
                validate_kind_of_data(data_where, strings, "continuous", configuration_where);
            }
            break;
        case "NamedPalette":
            break;
    }
}

// Fail since colors data is missing, or holds the other kind of values (`other_data`) than the kind of palette in the
// colors configuration (`configuration_where`) requires.
function validate_kind_of_data(
    data_where: Where,
    other_data: ArrayLike<unknown> | null,
    palette_kind: "categorical" | "automatic" | "continuous",
    configuration_where: Where,
): never {
    const data_text = location(data_where);
    const palette_text = `${palette_kind} ${location(configuration_where)}.palette`;
    const values_kind = palette_kind === "continuous" ? "numeric" : "categorical";
    if (other_data === null) {
        throw new InvalidGraphError(data_where, `must specify (${values_kind}) ${data_text}\nfor ${palette_text}`);
    }
    const other_kind = palette_kind === "continuous" ? "categorical" : "numeric";
    throw new InvalidGraphError(data_where, `${other_kind} ${data_text}\nspecified for ${palette_text}`);
}

/**
 * Validate that values data (if any) is consistent with the configuration of its axis: along a log scale axis, each
 * value has a log.
 *
 * @param data_where Where the values data is.
 * @param values The values data.
 * @param axis_where Where the axis configuration is.
 * @param axis The axis configuration.
 */
export function validate_values(
    data_where: Where,
    values: NumberArray | null,
    axis_where: Where,
    axis: AxisConfiguration,
): void {
    const scale = axis.scale;
    if (values !== null && scale.log_base !== null) {
        validate_vector_entries(data_where, values, null, (value, value_where, index) => {
            validate_is_above(
                value_where,
                value + scale.log_regularization,
                0,
                vector_number_type(values),
                `${location(data_where)}.([${String(index)}] + ${location(axis_where)}.scale.log_regularization)`,
            );
        });
    }
}

/**
 * Validate that values (if they are specified, or at all if they are required) are finite numbers.
 *
 * @param where Where the values are.
 * @param values The values.
 * @param is_required Whether the values must be specified.
 * @returns The values, if they are specified.
 */
export function validate_numeric_values(
    where: Where,
    values: NumberArray | readonly string[] | null,
    is_required: true,
): NumberArray;
export function validate_numeric_values(
    where: Where,
    values: NumberArray | readonly string[] | null,
    is_required: boolean,
): NumberArray | null;
export function validate_numeric_values(
    where: Where,
    values: NumberArray | readonly string[] | null,
    is_required: boolean,
): NumberArray | null {
    if (values === null) {
        if (is_required) {
            throw new InvalidGraphError(where, `must specify ${location(where)}`);
        }
        return null;
    }
    if (is_string_vector(values)) {
        throw new InvalidGraphError(where, `non-numeric ${location(where)}`);
    }
    validate_vector_is_finite(where, values);
    return values;
}

/**
 * The values of values data which was validated to be numeric (see {@link validate_numeric_values}).
 *
 * @param values_data The values data.
 * @returns The values, if they are specified.
 */
export function numeric_values(values_data: VectorValuesData): NumberArray | null {
    const values = values_data.vector;
    if (values !== null && is_string_vector(values)) {
        throw new Error("internal error: numeric values data holds strings"); // UNTESTED
    }
    return values;
}

/** The layout of a Plotly figure while it is built: its margins, its annotations (if any), and the rest of it. */
export interface PlotlyLayout {
    /** The margins around the plot's area, in pixels. */
    margin: PlotlyMargins;
    /** The text labels placed on the figure. */
    annotations?: PlotlyObject[];
    [key: string]: unknown;
}

/** The margins of a Plotly layout: left, right, top and bottom, in whole pixels, which Plotly must not grow. */
export interface PlotlyMargins {
    /** The left margin. */
    l: number;
    /** The right margin. */
    r: number;
    /** The top margin. */
    t: number;
    /** The bottom margin. */
    b: number;
    /** Whether Plotly may grow the margins. */
    readonly autoexpand: false;
}

/**
 * How far the content beyond the plot's area reaches on each side, in pixels. This is the tick labels, the titles of
 * the axes and of the figure, and the markers which extend past the plot's border. A graph makes one of these for each
 * pass of its layout. Each part of the layout grows each side to the farthest it reaches. Each margin is then the
 * content of its side plus the configured margin (see {@link set_layout_margins}).
 *
 * The `plot_size` is the size of the plot's area in pixels which the layout pass is for. The figure's title (whose band
 * is the `title_band`) is beyond the `top_names`, so these add to each other rather than overlap.
 *
 * A label near an end of its axis may reach past that end, into the side next to it. How far it is from that end is
 * bounded from below by the `least_plot_size` of the plot's area. So the content doesn't depend on the figure's size,
 * and neither do the margins.
 */
export class SidesContent {
    /** The least size of the plot's area. */
    readonly least_plot_size: Size;
    /** The size of the plot's area in this pass of the layout. */
    readonly plot_size: Size;
    /** How far the content reaches left of the plot. */
    left = 0;
    /** How far the content reaches right of the plot. */
    right = 0;
    /** How far the content reaches above the plot. */
    top = 0;
    /** How far the content reaches below the plot. */
    bottom = 0;
    /** How far the labels on the right of the plot reach. */
    right_names = 0;
    /** How far the labels above the plot reach. */
    top_names = 0;
    /** How tall the band of the figure's title is. */
    title_band = 0;

    /**
     * Construct the empty content of the sides of a plot.
     *
     * @param least_plot_size The least size of the plot's area.
     * @param plot_size The size of the plot's area in this pass of the layout.
     */
    constructor(least_plot_size: Size, plot_size: Size) {
        this.least_plot_size = least_plot_size;
        this.plot_size = plot_size;
    }
}

// The pixels between the figure's title and the plot's area. The title's box is as tall as its font size.
const FIGURE_TITLE_GAP = 10;

/**
 * Create the layout of a Plotly figure, without its axes. The `title` (if any) is drawn below the top of the figure,
 * separated from it by the top margin. It is added to the `sides_content`. The margins themselves are set by
 * {@link set_layout_margins}.
 *
 * @param figure The configuration of the figure.
 * @param options The size of the figure in pixels (either dimension may be `null`), the content of the sides of the
 * plot, the figure's title (if any), and whether the figure has a legend and hovers.
 * @returns The layout.
 */
export function plotly_layout(
    figure: FigureConfiguration,
    options: {
        readonly size: MaybePixelSize;
        readonly sides_content: SidesContent;
        readonly title: string | null;
        readonly has_legend: boolean;
        readonly has_hovers: boolean;
    },
): PlotlyLayout {
    const { size, sides_content, title, has_legend, has_hovers } = options;
    let plotly_figure_title: PlotlyObject | null = null;
    if (title !== null) {
        plotly_figure_title = {
            text: title,
            yref: "container",
            y: 1,
            yanchor: "top",
            pad: { t: figure.margins.top },
            font: { size: figure.title_font_size },
        };
        sides_content.title_band = figure.title_font_size + FIGURE_TITLE_GAP;
    }

    // The margins are exactly as computed (see `set_layout_margins`), so the plot's area is known.
    return {
        title: plotly_figure_title,
        showlegend: has_legend,
        legend: { tracegroupgap: 0 },
        hoverlabel: { align: has_hovers ? "left" : null },
        // Lato is bundled with Kaleido, so static images always have it.
        font: { family: "Lato, sans-serif" },
        width: size.width,
        height: size.height,
        plot_bgcolor: figure.background_color,
        paper_bgcolor: figure.paper_color,
        margin: {
            l: figure.margins.left,
            r: figure.margins.right,
            t: figure.margins.top,
            b: figure.margins.bottom,
            autoexpand: false,
        },
    };
}

/**
 * Convert the axis-relative `ticks_angle` (0 = parallel to the axis, 90 or -90 = perpendicular) to the screen angle of
 * Plotly's `tickangle` (0 = horizontal). A vertical axis is parallel when standing the text up (bottom-to-top, -90). A
 * `null` angle keeps the labels horizontal, the readable orientation for numbers regardless of the axis direction.
 *
 * The screen angle is always between -90 and 90, so the text is never upside down. A label of a vertical axis at a
 * negative `ticks_angle` lies on the same line it would at `ticks_angle - 90`, but reads the other way.
 *
 * @param ticks_angle The axis-relative angle, if any.
 * @param is_vertical_axis Whether the axis is vertical.
 * @returns The screen angle.
 */
export function axis_screen_ticks_angle(ticks_angle: number | null, is_vertical_axis: boolean): number {
    if (ticks_angle === null) {
        return 0;
    } else if (!is_vertical_axis) {
        return ticks_angle;
    } else if (ticks_angle < 0) {
        return ticks_angle + 90;
    } else {
        return ticks_angle - 90;
    }
}

// How far Plotly draws tick labels of 12 pixels from a horizontal (x) or a vertical (y) axis, in pixels. In Kaleido's
// renders, their ink started 3 to 7 pixels below an x axis, and ended 1 to 5 pixels left of a y axis. A label's box is
// as tall as its font size.
const PLOTLY_X_TICK_LABELS_GAP = 7;
const PLOTLY_Y_TICK_LABELS_GAP = 5;

// How far Plotly draws tick labels of `font_size` pixels from an axis, in pixels. Below a horizontal axis this grows
// with the font size. Left of a vertical axis it doesn't (measured from 8 to 24 pixels).
function tick_labels_gap(font_size: number, is_vertical_axis: boolean): number {
    return is_vertical_axis ? PLOTLY_Y_TICK_LABELS_GAP : (PLOTLY_X_TICK_LABELS_GAP * font_size) / 12;
}

// The pixels between an axis' tick labels and its title.
const AXIS_TITLE_STANDOFF = 10;

/** Where the line of an axis is drawn across the plot (see {@link axis_line_place}). */
export interface AxisLinePlace {
    /** The fraction of the plot (from 0 to 1) along the other axis at which the line is. */
    readonly fraction: number;
    /** The distance in pixels of the line from the plot's edge, in the least plot. */
    readonly least_offset: number;
    /** The (scaled) value of the other axis at which the line is. */
    readonly value: number;
}

/**
 * Add a Plotly `axis` (e.g. `xaxis`) to a `layout`, using the `axis_configuration`. Plotly picks its ticks (of a linear
 * axis). No zero line is drawn.
 *
 * If a `line_place` is given, the line of the axis is drawn across the plot at its `fraction` of it (see
 * {@link AxisPosition}), with the ticks and labels on it. It is at least `least_offset` pixels from the plot's edge,
 * which the margins use. The title then stays at the edge of the plot, as a text label of our own, since Plotly moves
 * an axis' title with its line.
 *
 * The axis' tick labels and title are added to the `sides_content`, which the margins are computed from. The labels are
 * the widest Plotly could pick for the `range`. Plotly draws the title just beyond the labels.
 *
 * @param layout The layout.
 * @param axis The name of the Plotly axis. An axis whose name starts with `y` is vertical.
 * @param axis_configuration The configuration of the axis.
 * @param options The content of the sides of the plot, the axis' title (if any), its (scaled) range, and where its
 * line is drawn across the plot (if it is).
 */
export function set_layout_axis(
    layout: PlotlyLayout,
    axis: string,
    axis_configuration: AxisConfiguration,
    options: {
        readonly sides_content: SidesContent;
        readonly title: string | null;
        readonly range: Range;
        readonly line_place: AxisLinePlace | null;
    },
): void {
    const { sides_content, title, range, line_place } = options;
    const show_ticks = axis_configuration.show_ticks;
    const scale = axis_configuration.scale;
    const is_vertical_axis = axis.startsWith("y");
    const screen_ticks_angle = axis_screen_ticks_angle(axis_configuration.ticks_angle, is_vertical_axis);
    const font_size = axis_configuration.ticks_font_size;

    const labels = show_ticks ? axis_ticks_candidates(scale, range, font_size) : { widths: [], positions: [] };
    const labels_depth = add_labels(sides_content, {
        widths: labels.widths,
        positions: labels.positions,
        height: show_ticks ? font_size : 0,
        screen_angle: screen_ticks_angle,
        is_vertical_axis,
        gap: show_ticks ? tick_labels_gap(font_size, is_vertical_axis) : 0,
        title_height: title === null ? 0 : axis_configuration.title_font_size,
        standoff: AXIS_TITLE_STANDOFF,
        line_offset: line_place === null ? 0 : line_place.least_offset,
    });

    let plotly_axis_title: PlotlyObject | null = null;
    if (title !== null) {
        if (line_place === null) {
            plotly_axis_title = {
                text: title,
                standoff: AXIS_TITLE_STANDOFF,
                font: { size: axis_configuration.title_font_size },
            };
        } else {
            push_edge_axis_title(layout, {
                axis,
                title,
                font_size: axis_configuration.title_font_size,
                is_vertical_axis,
                shift: labels_depth + AXIS_TITLE_STANDOFF,
            });
        }
    }

    layout[axis] = {
        title: plotly_axis_title,
        automargin: true,
        range: [range.minimum, range.maximum],
        showgrid: axis_configuration.show_grid,
        gridcolor: axis_configuration.show_grid ? axis_configuration.grid_color : null,
        showticklabels: show_ticks,
        tickprefix: show_ticks ? axis_ticks_prefix(scale) : null,
        ticksuffix: show_ticks ? axis_ticks_suffix(scale) : null,
        tickformat: show_ticks ? axis_ticks_format(scale) : null,
        tickangle: show_ticks && screen_ticks_angle !== 0 ? screen_ticks_angle : null,
        tickfont: show_ticks ? { size: font_size } : null,
        zeroline: false,
        anchor: line_place === null ? null : "free",
        position: line_place === null ? null : line_place.fraction,
        showline: line_place === null ? null : true,
    };
}

// Add the `title` of an `axis` to the `layout` as a text label of `font_size` pixels at the edge of the plot, `shift`
// pixels beyond it, centered along the axis. The label is named after the axis (e.g. `xaxis title`), so it can be found
// again.
function push_edge_axis_title(
    layout: PlotlyLayout,
    options: {
        readonly axis: string;
        readonly title: string;
        readonly font_size: number;
        readonly is_vertical_axis: boolean;
        readonly shift: number;
    },
): void {
    const { axis, title, font_size, is_vertical_axis, shift } = options;
    (layout.annotations ??= []).push({
        name: `${axis} title`,
        text: title,
        font: { size: font_size },
        textangle: is_vertical_axis ? -90 : null,
        x: is_vertical_axis ? 0 : 0.5,
        y: is_vertical_axis ? 0.5 : 0,
        xanchor: is_vertical_axis ? "right" : "center",
        yanchor: is_vertical_axis ? "middle" : "top",
        xshift: is_vertical_axis ? -shift : null,
        yshift: is_vertical_axis ? null : -shift,
        xref: "paper",
        yref: "paper",
        showarrow: false,
    });
}

/** The ticks of an axis: their (scaled) values, and their labels. */
export interface PlotlyTicks {
    /** The value of each tick. */
    readonly values: number[];
    /** The label of each tick. */
    readonly labels: string[];
}

// The minus sign Plotly writes in the labels of negative ticks.
const MINUS_SIGN = "\u2212";

// The scale whose labels have SI suffixes (see `scale_value_label`).
const SI_SCALE = new ScaleConfiguration({ log_base: "Log10Base" });

// The text of a prefix or a suffix of ticks, without its HTML tags (if any).
function plain_ticks_affix(affix: string | null): string {
    return affix === null ? "" : affix.replace(/<[^>]*>/g, "");
}

/**
 * The ticks Plotly draws for a linear `scale` whose (scaled) values are in the `scaled_range`, when it aims at a
 * number of ticks: their scaled values, and their labels as far as their widths are concerned. Plotly picks a step of
 * 2, 5 or 10 times a power of 10, and each label is the wider of its plain and its SI form, since the form Plotly picks
 * isn't known. With `ticks_digits`, each label is the value with these digits instead. Negative values have Plotly's
 * minus sign.
 *
 * @param scale The configuration of the scale.
 * @param scaled_range The (scaled) range of the values.
 * @param n_ticks The number of ticks Plotly aims at.
 * @returns The ticks.
 */
export function plotly_ticks(scale: ScaleConfiguration, scaled_range: Range, n_ticks: number): PlotlyTicks {
    const prefix = plain_ticks_affix(axis_ticks_prefix(scale));
    const suffix = plain_ticks_affix(axis_ticks_suffix(scale));
    const span = scaled_range.maximum - scaled_range.minimum;
    const values: number[] = [];
    let places: number;
    if (span === 0) {
        values.push(scaled_range.minimum);
        places = single_value_places(scaled_range.minimum);
    } else {
        const rough_step = span / n_ticks;
        const power = Math.floor(Math.log10(rough_step));
        const multiplier = rough_step / 10 ** power;
        const step = (multiplier < 2 ? 2 : multiplier < 5 ? 5 : 10) * 10 ** power;
        places = Math.max(0, -Math.floor(Math.log10(step)));
        const first_index = Math.ceil(scaled_range.minimum / step - 1e-9);
        const last_index = Math.floor(scaled_range.maximum / step + 1e-9);
        for (let index = first_index; index <= last_index; index += 1) {
            values.push(index * step);
        }
    }

    const ticks_digits = scale.ticks_digits;
    const labels = values.map((value) => {
        let label: string;
        if (ticks_digits === null) {
            const plain = decimal_text(value, places);
            const si = Math.abs(value) >= 1000 ? scale_value_label(SI_SCALE, value, places) : plain;
            label = text_width(si) > text_width(plain) ? si : plain;
        } else {
            label = decimal_text(value, ticks_digits);
        }
        return `${prefix}${label.replaceAll("-", MINUS_SIGN)}${suffix}`;
    });
    return { values, labels };
}

// Every tick label Plotly could draw on a linear axis of the `scale` whose (scaled) values are in the `scaled_range`,
// whatever the axis' length: the width of each in pixels (in `font_size` pixels), and its position as a fraction of the
// range (0 at its minimum). Plotly aims at between 5 and 10 ticks (one per 40 pixels of a vertical axis, or 80 of a
// horizontal one, clamped to 4..9, plus 1). Every step it can pick for a count in that range, it also picks for a whole
// count, so trying those covers them all.
function axis_ticks_candidates(
    scale: ScaleConfiguration,
    scaled_range: Range,
    font_size: number,
): { readonly widths: number[]; readonly positions: number[] } {
    const span = scaled_range.maximum - scaled_range.minimum;
    const widths: number[] = [];
    const positions: number[] = [];
    for (let n_ticks = 5; n_ticks <= 10; n_ticks += 1) {
        const { values, labels } = plotly_ticks(scale, scaled_range, n_ticks);
        widths.push(...labels.map((label) => text_width(label, font_size)));
        positions.push(...values.map((value) => (span === 0 ? 0.5 : (value - scaled_range.minimum) / span)));
    }
    return { widths, positions };
}

/** How far a label reaches from its tick, in pixels. */
export interface LabelExtent {
    /** How far it reaches away from the axis. */
    readonly depth: number;
    /** How far it reaches before the tick, along the axis: left of an x tick, or above a y tick. */
    readonly before: number;
    /** How far it reaches after the tick, along the axis: right of an x tick, or below a y tick. */
    readonly after: number;
}

/**
 * The extent of a label drawn at a screen angle beside an axis, anchored at its tick the way Plotly anchors tick
 * labels. A horizontal or vertical label is centered on its tick. A label which rises to the right (a negative angle)
 * ends at its tick, so it hangs to the left of an x tick and below a y tick. One which falls to the right starts at its
 * tick, so it hangs to the right of an x tick and above a y tick.
 *
 * @param options The label's width and height in pixels, its screen angle (from -90 to 90), and whether the axis is
 * vertical.
 * @returns The extent.
 */
export function rotated_label_extent(options: {
    readonly width: number;
    readonly height: number;
    readonly screen_angle: number;
    readonly is_vertical_axis: boolean;
}): LabelExtent {
    const { width, height, screen_angle, is_vertical_axis } = options;
    const cosine = Math.abs(cosd(screen_angle));
    const sine = Math.abs(sind(screen_angle));
    const box_width = width * cosine + height * sine;
    const box_height = width * sine + height * cosine;
    const depth = is_vertical_axis ? box_width : box_height;
    const along = is_vertical_axis ? box_height : box_width;
    if (-90 < screen_angle && screen_angle < 0) {
        return is_vertical_axis ? { depth, before: 0, after: along } : { depth, before: along, after: 0 };
    } else if (0 < screen_angle && screen_angle < 90) {
        return is_vertical_axis ? { depth, before: along, after: 0 } : { depth, before: 0, after: along };
    } else {
        return { depth, before: along / 2, after: along / 2 };
    }
}

// Grow the `sides_content` to hold a group of labels beside a vertical (left) or horizontal (bottom) axis: each of the
// `widths` wide, at its position (a fraction of the plot's area, 0 at its bottom or left end), all `height` tall at the
// `screen_angle`, `gap` pixels from the axis, followed by a title `title_height` tall (0 for none) `standoff` pixels
// beyond them. A label near an end of the axis may reach past it, into the side next to it, by its reach along the axis
// less its distance from that end (see `SidesContent`). An axis line `line_offset` pixels into the plot takes that much
// off the labels' depth. This is how deep the labels reach beyond the plot's edge, without the title.
function add_labels(
    sides_content: SidesContent,
    options: {
        readonly widths: readonly number[];
        readonly positions: readonly number[];
        readonly height: number;
        readonly screen_angle: number;
        readonly is_vertical_axis: boolean;
        readonly gap: number;
        readonly title_height: number;
        readonly standoff: number;
        readonly line_offset: number;
    },
): number {
    const { widths, positions, height, screen_angle, is_vertical_axis, gap, title_height, standoff, line_offset } =
        options;
    const least_plot_size = sides_content.least_plot_size;
    const least_length = is_vertical_axis ? least_plot_size.height : least_plot_size.width;
    let depth = 0;
    let before = 0;
    let after = 0;
    widths.forEach((width, index) => {
        const position = positions[index] as number;
        const extent = rotated_label_extent({ width, height, screen_angle, is_vertical_axis });
        depth = Math.max(depth, extent.depth);
        // Before the tick is to its left on an x axis, and above it on a y axis, where the axis runs up from 0.
        const before_distance = (is_vertical_axis ? 1 - position : position) * least_length;
        const after_distance = (is_vertical_axis ? position : 1 - position) * least_length;
        before = Math.max(before, extent.before - before_distance);
        after = Math.max(after, extent.after - after_distance);
    });

    const labels_depth = Math.max(0, depth + gap - line_offset);
    const titled_depth = title_height > 0 ? labels_depth + standoff + title_height : labels_depth;
    if (is_vertical_axis) {
        sides_content.left = Math.max(sides_content.left, titled_depth);
        sides_content.top = Math.max(sides_content.top, before);
        sides_content.bottom = Math.max(sides_content.bottom, after);
    } else {
        sides_content.bottom = Math.max(sides_content.bottom, titled_depth);
        sides_content.left = Math.max(sides_content.left, before);
        sides_content.right = Math.max(sides_content.right, after);
    }
    return labels_depth;
}

/**
 * Grow the sides of the `sides_content` to hold markers which extend past the plot's border. A marker of a radius (in
 * pixels) at a fraction (from 0 to 1) of the plot along each axis reaches past a side by its radius less its distance
 * from that side, in the least plot.
 *
 * @param sides_content The content of the sides of the plot.
 * @param options The fraction of each marker along each axis, and its radius in pixels.
 */
export function add_markers(
    sides_content: SidesContent,
    options: {
        readonly x_fractions: readonly number[];
        readonly y_fractions: readonly number[];
        readonly radii: readonly number[];
    },
): void {
    const { x_fractions, y_fractions, radii } = options;
    const least_width = sides_content.least_plot_size.width;
    const least_height = sides_content.least_plot_size.height;
    radii.forEach((radius, index) => {
        const x_fraction = x_fractions[index] as number;
        const y_fraction = y_fractions[index] as number;
        sides_content.left = Math.max(sides_content.left, radius - x_fraction * least_width);
        sides_content.right = Math.max(sides_content.right, radius - (1 - x_fraction) * least_width);
        sides_content.bottom = Math.max(sides_content.bottom, radius - y_fraction * least_height);
        sides_content.top = Math.max(sides_content.top, radius - (1 - y_fraction) * least_height);
    });
}

/**
 * Set each margin of the `layout` to how far the `sides_content` reaches on that side, plus that side's margin in the
 * configuration of the figure. This must be called last, when the `sides_content` is complete.
 *
 * @param layout The layout.
 * @param figure The configuration of the figure.
 * @param sides_content The content of the sides of the plot.
 */
export function set_layout_margins(
    layout: PlotlyLayout,
    figure: FigureConfiguration,
    sides_content: SidesContent,
): void {
    const margins = figure.margins;
    layout.margin.l = margins.left + Math.ceil(sides_content.left);
    layout.margin.r = margins.right + Math.ceil(sides_content.right);
    const top = Math.max(sides_content.top, sides_content.top_names + sides_content.title_band);
    layout.margin.t = margins.top + Math.ceil(top);
    layout.margin.b = margins.bottom + Math.ceil(sides_content.bottom);
}

// The size of the plot's area in pixels which the configured margins leave in the figure (or in Plotly's default size),
// before the margins grow to hold the content of their sides.
function configured_plot_pixel_size(figure: FigureConfiguration): Size {
    const margins = figure.margins;
    return {
        width: (figure.size.width ?? PLOTLY_DEFAULT_WIDTH) - margins.left - margins.right,
        height: (figure.size.height ?? PLOTLY_DEFAULT_HEIGHT) - margins.top - margins.bottom,
    };
}

/**
 * The least size of the plot's area of a graph: its configured minimal net data size, since the plot holds only its
 * data.
 *
 * @param figure The configuration of the figure.
 * @returns The size in pixels.
 */
export function least_plot_pixel_size(figure: FigureConfiguration): Size {
    return { width: figure.minimal_net_data_size.width, height: figure.minimal_net_data_size.height };
}

// The left, right, top and bottom margins of a layout, in whole pixels.
type Margins = readonly [number, number, number, number];

// The most times a layout is built, while its margins don't settle.
const MAX_LAYOUT_PASSES = 4;

/**
 * Build the layout of a graph at least twice: first only to find the final margins, then for the plot's size which
 * these margins leave in the figure, which is the layout to use. The `build_layout` takes the size of the figure (as
 * the layout states it, either dimension may be `null`) and the plot's size in pixels. The figure's size is its
 * configured `size`, or the size which holds its configured `data_size`, or else Plotly's default size, grown if needed
 * to fit the least plot's size. A configured size which doesn't fit it is an error.
 *
 * @param figure The configuration of the figure.
 * @param build_layout Build the layout of the graph for a size of the figure and of the plot.
 * @returns The final layout.
 * @throws {InvalidGraphError} If a configured size is too small.
 */
export function finalize_layout(
    figure: FigureConfiguration,
    build_layout: (size: MaybePixelSize, plot_size: Size) => PlotlyLayout,
): PlotlyLayout {
    // The first pass only finds the margins, so its plot is at least the least plot.
    const least_plot_size = least_plot_pixel_size(figure);
    const configured_plot_size = configured_plot_pixel_size(figure);
    const first_plot_size = {
        width: figure.data_size.width ?? Math.max(configured_plot_size.width, least_plot_size.width),
        height: figure.data_size.height ?? Math.max(configured_plot_size.height, least_plot_size.height),
    };
    let margins = layout_margins(build_layout(figure.size, first_plot_size));

    // The margins depend a little on the figure's size, which depends on the margins, so the passes repeat until the
    // margins settle (they do at once in practice).
    let layout = build_fitting_layout(figure, margins, build_layout);
    for (let pass = 3; pass <= MAX_LAYOUT_PASSES; pass += 1) {
        const final_margins = layout_margins(layout);
        if (final_margins.every((margin, index) => margin === margins[index])) {
            break;
        }
        margins = final_margins;
        layout = build_fitting_layout(figure, margins, build_layout);
    }
    return layout;
}

// Build the layout of a graph for the size of the figure which fits the `margins`. The figure's size in the layout
// holds the dimensions which are given by the configured `data_size`.
function build_fitting_layout(
    figure: FigureConfiguration,
    margins: Margins,
    build_layout: (size: MaybePixelSize, plot_size: Size) => PlotlyLayout,
): PlotlyLayout {
    const [left, right, top, bottom] = margins;
    const figure_size = fitting_figure_size(figure, margins);
    const data_size = figure.data_size;
    const size =
        data_size.width === null && data_size.height === null
            ? figure.size
            : new MaybePixelSize({
                  width: data_size.width === null ? figure.size.width : figure_size.width,
                  height: data_size.height === null ? figure.size.height : figure_size.height,
              });
    return build_layout(size, {
        width: figure_size.width - left - right,
        height: figure_size.height - top - bottom,
    });
}

// The left, right, top and bottom margins of a layout.
function layout_margins(layout: PlotlyLayout): Margins {
    return [layout.margin.l, layout.margin.r, layout.margin.t, layout.margin.b];
}

// The size of the figure with the margins: the configured one, or the one which holds the configured data size, or
// Plotly's default one grown if needed to fit the least plot's size. A configured size which doesn't fit it is an
// error.
function fitting_figure_size(figure: FigureConfiguration, margins: Margins): Size {
    const [left, right, top, bottom] = margins;
    return {
        width: fitting_figure_length({
            length: figure.size.width,
            data_length: figure.data_size.width,
            default_length: PLOTLY_DEFAULT_WIDTH,
            margins: left + right,
            least_net_length: figure.minimal_net_data_size.width,
            field: "width",
        }),
        height: fitting_figure_length({
            length: figure.size.height,
            data_length: figure.data_size.height,
            default_length: PLOTLY_DEFAULT_HEIGHT,
            margins: top + bottom,
            least_net_length: figure.minimal_net_data_size.height,
            field: "height",
        }),
    };
}

// The length of a figure along one axis: the configured `length`, or the length which holds the configured
// `data_length` beside the `margins`, or else the `default_length` grown if needed so that the `margins` leave the
// `least_net_length`. A configured length which doesn't leave it is an error about the `field` of the sizes.
function fitting_figure_length(options: {
    readonly length: number | null;
    readonly data_length: number | null;
    readonly default_length: number;
    readonly margins: number;
    readonly least_net_length: number;
    readonly field: "width" | "height";
}): number {
    const { length, data_length, default_length, margins, least_net_length, field } = options;
    if (data_length !== null) {
        if (data_length < least_net_length) {
            throw too_small_error(["configuration", "figure", "data_size", field], {
                length: data_length,
                lines: [],
                net_length: data_length,
                least_net_length,
                field,
            });
        }
        return margins + data_length;
    }
    if (length === null) {
        return Math.max(default_length, margins + least_net_length);
    }
    if (length < margins + least_net_length) {
        throw too_small_error(["configuration", "figure", "size", field], {
            length,
            lines: [`margins: ${String(margins)}`],
            net_length: length - margins,
            least_net_length,
            field,
        });
    }
    return length;
}

// The error of a configured length (at `where`) which leaves a `net_length` less than the `least_net_length`. Its
// message lists the `lines` of what takes the space along the axis of the `field`.
function too_small_error(
    where: Where,
    options: {
        readonly length: number;
        readonly lines: readonly string[];
        readonly net_length: number;
        readonly least_net_length: number;
        readonly field: "width" | "height";
    },
): InvalidGraphError {
    const { length, lines, net_length, least_net_length, field } = options;
    return new InvalidGraphError(
        where,
        [
            `too low ${location(where)}: ${String(length)}`,
            ...lines,
            `leave a net data ${field} of: ${String(net_length)}`,
            `which is less than: ${String(least_net_length)}`,
        ].join("\n"),
    );
}

// Plotly's configuration of a figure's behavior in a page, as PlotlyBase gives it.
const PLOTLY_CONFIG = { editable: false, responsive: true, scrollZoom: true, showLink: false, staticPlot: false };

/**
 * The Plotly figure of `traces` and a `layout`. The `null` values (and the empty ones) are purged from them. The figure
 * has the configuration PlotlyBase gives it, no frames, and an empty template, since the graph is styled by the layout
 * itself.
 *
 * @param traces The traces.
 * @param layout The layout.
 * @returns The figure.
 */
export function plotly_figure(traces: readonly PlotlyObject[], layout: PlotlyLayout): PlotlyFigure {
    return {
        data: traces.map(purged_nulls),
        layout: { ...purged_nulls(layout), template: { data: {}, layout: {} } },
        config: { ...PLOTLY_CONFIG },
        frames: [],
    };
}

// An object without its `null` values (and its empty ones: an empty object, or an array of only `null`s), and so the
// objects nested in it, and in its arrays.
function purged_nulls(object: Readonly<PlotlyObject>): PlotlyObject {
    const entries = Object.entries(object).map(([key, value]) => {
        if (Array.isArray(value)) {
            return [key, value.map((item: unknown) => (is_plotly_object(item) ? purged_nulls(item) : item))] as const;
        }
        return [key, is_plotly_object(value) ? purged_nulls(value) : value] as const;
    });
    return Object.fromEntries(
        entries.filter(
            ([, value]) =>
                value !== null &&
                !(is_plotly_object(value) && Object.keys(value).length === 0) &&
                !(Array.isArray(value) && value.every((item: unknown) => item === null)),
        ),
    );
}

// Whether a value is a Plotly object (rather than an array, or a plain value).
function is_plotly_object(value: unknown): value is PlotlyObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The prefix of the ticks of a scale: the base of a `Log2Base` scale, or `null` for a linear one. A `Log10Base` scale
 * is shown on a Plotly log axis, whose ticks have no prefix.
 *
 * @param scale The configuration of the scale.
 * @returns The prefix, if any.
 */
export function axis_ticks_prefix(scale: ScaleConfiguration): string | null {
    switch (scale.log_base) {
        case "Log10Base":
            throw new Error("internal error: the prefix of the ticks of a Log10Base scale");
        case "Log2Base":
            return "<sub>2</sub>";
        case null:
            return null;
    }
}

/**
 * The suffix of the ticks of a scale: a percent sign for a `percent` scale, or `null`.
 *
 * @param scale The configuration of the scale.
 * @returns The suffix, if any.
 */
export function axis_ticks_suffix(scale: ScaleConfiguration): string | null {
    return scale.percent ? "<sub>%</sub>" : null;
}

// The Plotly `tickformat` of a linear scale, showing its `ticks_digits` (if any).
function axis_ticks_format(scale: ScaleConfiguration): string | null {
    return scale.ticks_digits === null ? null : `.${String(scale.ticks_digits)}f`;
}

// The SI suffixes for the powers of 1000, as Plotly log axes use them (with `exponentformat = "SI"`).
const SI_SUFFIXES = ["k", "M", "G", "T", "P", "E"] as const;

/**
 * The label of a value of a scale with a number of decimal places: with SI suffixes for a `Log10Base` scale, and with
 * the base as a prefix for a `Log2Base` scale.
 *
 * @param scale The configuration of the scale.
 * @param value The value.
 * @param places The number of decimal places.
 * @returns The label.
 */
export function scale_value_label(scale: ScaleConfiguration, value: number, places: number): string {
    switch (scale.log_base) {
        case "Log10Base": {
            const thousands = Math.min(Math.floor(Math.log10(Math.abs(value)) / 3), SI_SUFFIXES.length);
            if (thousands > 0) {
                const suffix = SI_SUFFIXES[thousands - 1] as string;
                return decimal_text(value / 10 ** (3 * thousands), Math.max(0, places - 3 * thousands)) + suffix;
            }
            return decimal_text(value, places);
        }
        case "Log2Base":
            return `${axis_ticks_prefix(scale) ?? ""}${decimal_text(value, places)}`;
        case null:
            return decimal_text(value, places);
    }
}

/**
 * The number of decimal places to show a single value with, which has no step to take them from: (up to) 3 significant
 * digits, without trailing zeros.
 *
 * @param value The value.
 * @returns The number of decimal places.
 */
export function single_value_places(value: number): number {
    let places = value === 0 ? 0 : Math.max(0, 2 - Math.floor(Math.log10(Math.abs(value))));
    while (places > 0 && rounded(value, places - 1) === rounded(value, places)) {
        places -= 1;
    }
    return places;
}

// A value rounded to a number of decimal places.
function rounded(value: number, places: number): number {
    return Math.round(value * 10 ** places) / 10 ** places;
}

/**
 * The text of a value with exactly a number of decimal places (never in scientific notation).
 *
 * @param value The value.
 * @param places The number of decimal places.
 * @returns The text.
 */
export function decimal_text(value: number, places: number): string {
    const digits = String(Math.round(Math.abs(value) * 10 ** places));
    const sign = value < 0 && digits !== "0" ? "-" : "";
    if (places === 0) {
        return sign + digits;
    }
    const padded = digits.padStart(places + 1, "0");
    return `${sign}${padded.slice(0, -places)}.${padded.slice(-places)}`;
}

/**
 * Scale a value by the configuration of a scale: by 100 for a `percent` scale, then to its log for a log scale. By
 * default, the value is first clamped to the explicit range of the scale (if any).
 *
 * @param scale The configuration of the scale.
 * @param value The value.
 * @param is_clamped Whether to clamp the value to the explicit range of the scale.
 * @returns The scaled value.
 */
export function scale_axis_value(scale: ScaleConfiguration, value: number, is_clamped = true): number {
    let clamped_value = value;
    if (is_clamped) {
        if (scale.minimum !== null && clamped_value < scale.minimum) {
            clamped_value = scale.minimum;
        }
        if (scale.maximum !== null && clamped_value > scale.maximum) {
            clamped_value = scale.maximum;
        }
    }
    const factor = scale.percent ? 100 : 1;
    const offset = scale.log_regularization;
    switch (scale.log_base) {
        case "Log10Base":
            return Math.log10((clamped_value + offset) * factor);
        case "Log2Base":
            return Math.log2((clamped_value + offset) * factor);
        case null:
            return clamped_value * factor + offset;
    }
}

/**
 * Scale values by the configuration of a scale (see {@link scale_axis_value}).
 *
 * @param scale The configuration of the scale.
 * @param values The values.
 * @param is_clamped Whether to clamp the values to the explicit range of the scale.
 * @returns The scaled values.
 */
export function scale_axis_values(scale: ScaleConfiguration, values: ArrayLike<number>, is_clamped = true): number[] {
    if (!scale.percent && scale.log_base === null && scale.minimum === null && scale.maximum === null) {
        return Array.from(values);
    }
    return Array.from(values, (value) => scale_axis_value(scale, value, is_clamped));
}

/**
 * Convert scaled values (see {@link scale_axis_values}) to the coordinates Plotly expects. A `Log10Base` axis is a
 * Plotly log axis, which expects the real (not log) values. Otherwise, the coordinates are the scaled values.
 *
 * @param scale The configuration of the scale.
 * @param scaled_values The scaled values.
 * @returns The coordinates.
 */
export function plotly_axis_values(scale: ScaleConfiguration, scaled_values: readonly number[]): readonly number[] {
    return scale.log_base === "Log10Base" ? scaled_values.map((value) => 10 ** value) : scaled_values;
}

/**
 * The final range of scaled values: the explicit `minimum` and `maximum` of the scale (if any), scaled, or else the
 * implicit range computed from the values. The plot spans exactly this range.
 *
 * @param implicit_scaled_range The (scaled) range of the values.
 * @param scale The configuration of the scale.
 * @returns The final range.
 */
export function final_scaled_range(implicit_scaled_range: Range, scale: ScaleConfiguration): Range {
    return {
        minimum: scale.minimum === null ? implicit_scaled_range.minimum : scale_axis_value(scale, scale.minimum, false),
        maximum: scale.maximum === null ? implicit_scaled_range.maximum : scale_axis_value(scale, scale.maximum, false),
    };
}

/**
 * The values which take part in the implicit range: all of them, unless the scale doesn't `include_hidden`, in which
 * case only those which the mask (if any) shows.
 *
 * @param scale The configuration of the scale.
 * @param values The values.
 * @param mask The mask of the values, if any.
 * @returns The values of the range.
 */
export function range_values(
    scale: ScaleConfiguration,
    values: readonly number[],
    mask: readonly boolean[] | null,
): readonly number[] {
    return mask === null || scale.include_hidden ? values : values.filter((_value, index) => mask[index]);
}

// The scaled 0 of a scale, or `null` if it is a log scale, which can't show 0.
function scaled_zero(scale: ScaleConfiguration): number | null {
    return scale.log_base === null ? scale_axis_value(scale, 0, false) : null;
}

/**
 * The (scaled) range of an axis widened to include its 0, for the line of the other axis at a `ZeroPosition`. An
 * explicit bound of the scale wins, and a log scale can't show 0, so these leave it as is.
 *
 * @param range The (scaled) range of the axis.
 * @param scale The configuration of the axis' scale.
 * @returns The range.
 */
export function zero_forced_range(range: Range, scale: ScaleConfiguration): Range {
    const zero = scaled_zero(scale);
    if (zero === null) {
        return range;
    }
    return {
        minimum: scale.minimum === null ? Math.min(range.minimum, zero) : range.minimum,
        maximum: scale.maximum === null ? Math.max(range.maximum, zero) : range.maximum,
    };
}

/**
 * Where the line of an axis is drawn across the other axis, or `null` for an `EdgePosition`. The other axis spans the
 * (scaled) `other_range` (which includes the 0 of a `ZeroPosition` if it can, see {@link zero_forced_range}), and is at
 * least `other_least_pixel_length` pixels long.
 *
 * @param axis_configuration The configuration of the axis.
 * @param options The field of the axis in the graph's configuration, the configuration of the other axis, its (scaled)
 * range, and its least length in pixels.
 * @returns Where the line is, if it is drawn across the plot.
 * @throws {InvalidGraphError} If a `ValuePosition` is outside the range of the other axis.
 */
export function axis_line_place(
    axis_configuration: AxisConfiguration,
    options: {
        readonly field: "x_axis" | "y_axis";
        readonly other_axis_configuration: AxisConfiguration;
        readonly other_range: Range;
        readonly other_least_pixel_length: number;
    },
): AxisLinePlace | null {
    const { field, other_axis_configuration, other_range, other_least_pixel_length } = options;
    let value: number;
    switch (axis_configuration.position) {
        case "EdgePosition":
            return null;
        case "MinimumPosition":
            value = other_range.minimum;
            break;
        case "ZeroPosition": {
            const zero = scaled_zero(other_axis_configuration.scale);
            value =
                zero !== null && other_range.minimum <= zero && zero <= other_range.maximum
                    ? zero
                    : other_range.minimum;
            break;
        }
        case "ValuePosition": {
            const position_value = axis_configuration.position_value;
            if (position_value === null) {
                throw new Error("internal error: a ValuePosition without a position_value"); // UNTESTED
            }
            value = scale_axis_value(other_axis_configuration.scale, position_value, false);
            break;
        }
    }

    const span = other_range.maximum - other_range.minimum;
    const fraction = span > 0 ? (value - other_range.minimum) / span : 0;
    if (!(0 <= fraction && fraction <= 1)) {
        // Only a `ValuePosition` can be outside the range.
        const where = ["configuration", field, "position_value"];
        const position_value = number_text(axis_configuration.position_value ?? Number.NaN, "float32");
        throw new InvalidGraphError(
            where,
            `invalid ${location(where)}: ${position_value}\nis outside the range of the other axis`,
        );
    }
    return { fraction, least_offset: fraction * other_least_pixel_length, value };
}

/**
 * The values in an order (if any), keeping only those which a mask (if any) shows.
 *
 * @param values The values.
 * @param mask Whether to keep each value, if any.
 * @param order The (0-based) index of each value in turn, if any.
 * @returns The kept values, in order.
 */
export function masked_values<T>(
    values: ArrayLike<T>,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): T[] {
    const indices = order === null ? Array.from(values, (_value, index) => index) : Array.from(order);
    return indices.filter((index) => mask?.[index] ?? true).map((index) => values[index] as T);
}

/**
 * The hover to show for each of some entities: its name, followed by whatever its hover lines say in addition to it.
 * The name is titled by the `names_title` (if any), as `title: name`. This is `null` if the entities have neither names
 * nor hover lines.
 *
 * @param entities The entities.
 * @param names_title The title of the names, if any.
 * @returns The hover of each entity, if any.
 */
export function entities_hovers(entities: VectorEntitiesData, names_title: string | null): string[] | null {
    const names = entities.names;
    const titled_names =
        names !== null && names_title !== null ? names.map((name) => `${names_title}: ${name}`) : names;
    return joined_hovers(titled_names, hover_lines_texts(entities.hover_lines));
}

/**
 * The hover of each entity whose hover is made of several parts (e.g. its name and its hover lines), joined by `<br>`
 * in the order given. A part which is `null` is skipped. A line which an earlier part already has is not repeated.
 * This is `null` if all the parts are.
 *
 * @param parts The hover of each entity by each part, if any.
 * @returns The joined hover of each entity, if any.
 */
export function joined_hovers(...parts: (readonly string[] | null)[]): string[] | null {
    let joined: string[] | null = null;
    for (const part of parts) {
        if (part !== null) {
            const joined_so_far: readonly string[] | null = joined;
            joined =
                joined_so_far === null
                    ? [...part]
                    : part.map((hover, index) => joined_hover(joined_so_far[index] as string, hover));
        }
    }
    return joined;
}

// The `first_hover` followed by the (non-empty) lines of the `second_hover` which it doesn't already have.
function joined_hover(first_hover: string, second_hover: string): string {
    const first_lines = first_hover.split("<br>");
    const added_lines = second_hover.split("<br>").filter((line) => line !== "" && !first_lines.includes(line));
    if (added_lines.length === 0) {
        return first_hover;
    } else if (first_hover === "") {
        return added_lines.join("<br>");
    } else {
        return `${first_hover}<br>${added_lines.join("<br>")}`;
    }
}
