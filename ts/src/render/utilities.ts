// The parts shared by several kinds of graphs: the validation of the combination of their data and configuration, the
// colors of their entities, and the layout of their figures: the axes and their ticks, the legends and color bars of
// the side panel, the margins which hold what is beside the plot, the hovers, and the Plotly figure itself.

import plotly_color from "plotly.js/src/components/color/index.js";

import { count_work } from "../heartbeats.ts";
import {
    type AnnotationData,
    type AnnotationSize,
    type AxisConfiguration,
    type BandConfiguration,
    type BandsConfiguration,
    type BandsData,
    type ColorsConfiguration,
    type FigureConfiguration,
    FontConfiguration,
    GraphSizes,
    LegendConfiguration,
    type LineStyle,
    MaybePixelSize,
    type PixelSize,
    ScaleConfiguration,
    type SizesConfiguration,
    type ValuesOrientation,
    type VectorEntitiesData,
    type VectorValuesData,
} from "../schema/types.ts";
import { InvalidGraphError, location, Matrix, matrix_entry, type NumberArray, type Where } from "../schema_support.ts";
import {
    categorical_colors_dict,
    categorical_palette,
    type ContinuousColors,
    cosd,
    ensure_cached_scale,
    float32_text,
    hover_lines_text,
    is_numeric_scale,
    type MaybeRange,
    numeric_scale_text,
    palette_segment,
    parts_hover,
    PLOTLY_DEFAULT_HEIGHT,
    PLOTLY_DEFAULT_WIDTH,
    type PlotlyFigure,
    type PlotlyObject,
    type Range,
    sind,
    type Size,
} from "./common.ts";
import { KeyBuilder } from "./keys.ts";
import { text_width } from "./text_widths.ts";
import {
    has_no_log,
    is_string_vector,
    number_text,
    validate_has_log,
    validate_is_above,
    validate_is_color,
    validate_is_finite,
    validate_is_range,
    validate_vector_entries,
    validate_vector_is_finite,
    vector_number_type,
} from "./validations.ts";

/**
 * Validate that the configuration and the data of bands (a `field` of both the graph's data and configuration) are
 * compatible. A filled middle band requires the low and the high offsets, either of which may be given by the data.
 * The offsets of the data must be in order, and along a log scale axis (if any) they must be positive.
 *
 * @param field The field of the bands in the graph's data and configuration.
 * @param bands_configuration The configuration of the bands.
 * @param bands_data The data of the bands.
 * @param axis The configuration of the axis of the bands' offsets, if any.
 */
export function validate_graph_bands(
    field: string,
    bands_configuration: BandsConfiguration,
    bands_data: BandsData,
    axis: AxisConfiguration | null = null,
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
    if (axis !== null && axis.scale.log_base !== null) {
        for (const [offset_field, offset] of offsets) {
            validate_is_above([...data_where, offset_field], offset, 0, "float32");
        }
    }
}

/**
 * Validate that colors data (if any) is valid and consistent with its configuration. Color names must be colors, and
 * the keys of a categorical palette must be in it. A value of automatic colors without an `empty_color` can't be
 * empty. A palette and a numeric scale require the kind of data they apply to. Entries which the mask (if any) hides
 * aren't validated, except that along a log scale every value at least the scale's `minimum` must have a log.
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
        validate_log_values(data_where, numbers, configuration_where, colors.scale);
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
            if (palette.empty_color === null) {
                validate_vector_entries(data_where, strings, mask, (key, key_where) => {
                    if (key === "") {
                        throw new InvalidGraphError(
                            key_where,
                            `empty ${location(key_where)}\nfor ${configuration_text}.palette.empty_color: null`,
                        );
                    }
                });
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

/**
 * Validate that sizes data (if any) is consistent with its configuration: along a log scale, each value has a log.
 *
 * @param data_where Where the sizes data is.
 * @param sizes_data The sizes data.
 * @param configuration_where Where the sizes configuration is.
 * @param sizes The sizes configuration.
 */
export function validate_sizes(
    data_where: Where,
    sizes_data: NumberArray | null,
    configuration_where: Where,
    sizes: SizesConfiguration,
): void {
    if (sizes_data !== null) {
        validate_log_values(data_where, sizes_data, configuration_where, sizes.scale);
    }
}

/**
 * Validate that a matrix of colors data is consistent with its colors configuration: along a log scale, each value
 * has a log, unless the scale clamps it to its `minimum`.
 *
 * @param data_where Where the colors data is.
 * @param colors_data The colors data.
 * @param configuration_where Where the colors configuration is.
 * @param colors The colors configuration.
 */
export function validate_matrix_colors(
    data_where: Where,
    colors_data: Matrix<NumberArray>,
    configuration_where: Where,
    colors: ColorsConfiguration,
): void {
    validate_log_values(data_where, colors_data, configuration_where, colors.scale);
}

// Validate that along a log `scale` (of the configuration at `configuration_where`), each of the `values` (at
// `data_where`) has a log, unless the scale clamps it to its `minimum`. The values of hidden entities are scaled too,
// so they also must have a log. A matrix is validated row by row.
function validate_log_values(
    data_where: Where,
    values: NumberArray | Matrix<NumberArray>,
    configuration_where: Where,
    scale: ScaleConfiguration,
): void {
    if (scale.log_base !== null) {
        const type = vector_number_type(values instanceof Matrix ? values.values : values);
        const scale_where = [...configuration_where, "scale"];
        // Whether a value has no log, and isn't clamped to the scale's minimum. Only such a value builds its path.
        const is_invalid = (value: number): boolean =>
            (scale.minimum === null || value >= scale.minimum) && has_no_log(value, scale.log_regularization);
        if (values instanceof Matrix) {
            for (let row = 0; row < values.rows; row += 1) {
                for (let column = 0; column < values.columns; column += 1) {
                    const value = matrix_entry(values, row, column);
                    if (is_invalid(value)) {
                        validate_has_log(
                            [...data_where, row, column],
                            value,
                            scale_where,
                            scale.log_regularization,
                            type,
                        );
                    }
                }
            }
        } else {
            for (let index = 0; index < values.length; index += 1) {
                const value = values[index] as number;
                if (is_invalid(value)) {
                    validate_has_log([...data_where, index], value, scale_where, scale.log_regularization, type);
                }
            }
        }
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
        // Only a value with no log builds its path.
        for (let index = 0; index < values.length; index += 1) {
            const value = values[index] as number;
            if (has_no_log(value, scale.log_regularization)) {
                validate_has_log(
                    [...data_where, index],
                    value,
                    [...axis_where, "scale"],
                    scale.log_regularization,
                    vector_number_type(values),
                );
            }
        }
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

// The pixels between the figure's title and the plot's area.
const FIGURE_TITLE_GAP = 10;

// How far Plotly moves the baseline of a top-anchored title down from its top, as a fraction of its font size (its
// `CAP_SHIFT`). Plotly does this only for a title of one line. Each line of a longer title gets its own position, which
// drops the shift, so the first line would reach above the title's top.
const PLOTLY_CAP_SHIFT = 0.7;

/**
 * Create the layout of a Plotly figure, without its axes. The `title` (if any) is drawn below the top of the figure,
 * separated from it by the top margin. It may have several lines, joined by `<br>`. It is added to the
 * `sides_content`. The margins themselves are set by {@link set_layout_margins}.
 *
 * @param figure The configuration of the figure.
 * @param options The size of the figure in pixels (either dimension may be `null`), the content of the sides of the
 * plot, the figure's title (if any), whether the figure has a legend and hovers, and its shapes.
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
        readonly shapes: readonly PlotlyObject[];
    },
): PlotlyLayout {
    const { size, sides_content, title, has_legend, has_hovers, shapes } = options;
    let plotly_figure_title: PlotlyObject | null = null;
    if (title !== null) {
        const title_font = figure.title_font;
        plotly_figure_title = {
            text: title,
            yref: "container",
            y: 1,
            yanchor: "top",
            // Shift a title of several lines down the way Plotly shifts a title of one line (see `PLOTLY_CAP_SHIFT`).
            pad: {
                t:
                    n_text_lines(title) === 1
                        ? figure.margins.top
                        : figure.margins.top + PLOTLY_CAP_SHIFT * title_font.size,
            },
            font: plotly_font(title_font),
        };
        sides_content.title_band = text_size(title, title_font, figure.font_family).height + FIGURE_TITLE_GAP;
    }

    // The margins are exactly as computed (see `set_layout_margins`), so the plot's area is known.
    return {
        title: plotly_figure_title,
        showlegend: has_legend,
        legend: { tracegroupgap: 0 },
        // Plotly's hover labels don't inherit the layout's font family.
        hoverlabel: { align: has_hovers ? "left" : null, font: { family: figure.font_family } },
        // The page shows the hover of the point closest to the mouse (see `show_graph`).
        hovermode: "closest",
        shapes,
        font: { family: figure.font_family },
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
 * The Plotly form of a title (of the figure, an axis, a color bar, ...), if any. Plotly ignores a title given as a
 * plain string, so it is given as the `text` of the title.
 *
 * @param title The title, if any.
 * @returns The Plotly title, if any.
 */
export function plotly_title(title: string | null): PlotlyObject | null {
    return title === null ? null : { text: title };
}

/**
 * The Plotly font of a text: its size, and always its weight and its style. The family is the layout's.
 *
 * @param font The configuration of the font.
 * @returns The Plotly font.
 */
export function plotly_font(font: FontConfiguration): PlotlyObject {
    return { size: font.size, weight: font.is_bold ? "bold" : "normal", style: font.is_italic ? "italic" : "normal" };
}

// Plotly breaks a text into lines at each match of this (its `BR_TAG_ALL`). So `<br>` breaks a line but `<br/>`
// doesn't.
const TEXT_LINE_BREAK = /<br(?:\s+.*)?>/gi;

// The height of a line of a Plotly text, as a multiple of its font size.
const TEXT_LINE_HEIGHT = 1.3;

// The number of lines Plotly draws of a `text`.
function n_text_lines(text: string): number {
    return text.includes("<") ? (text.match(TEXT_LINE_BREAK)?.length ?? 0) + 1 : 1;
}

/**
 * The size in pixels of a text in a font, in a font family (see {@link text_width}). The text may have several lines,
 * joined by `<br>`. The width is that of the widest line. The height of a line is the font's size. Each other line adds
 * 1.3 times that, which is Plotly's line spacing.
 *
 * @param text The text.
 * @param font The font.
 * @param font_family The font family.
 * @returns The size of the text in pixels.
 */
export function text_size(text: string, font: FontConfiguration, font_family: string): Size {
    const n_lines = n_text_lines(text);
    const width =
        n_lines === 1
            ? text_width(text, font, font_family)
            : Math.max(...text.split(TEXT_LINE_BREAK).map((line) => text_width(line, font, font_family)));
    return { width, height: font.size * (1 + (n_lines - 1) * TEXT_LINE_HEIGHT) };
}

/**
 * The name of the Plotly legend of an index: `legend` for 1, and `legend2`, `legend3`, etc. for the rest. A trace is
 * shown in a legend by giving this name as its `legend`.
 *
 * @param index The (1-based) index of the legend.
 * @returns The name.
 */
export function plotly_legend(index: number): string {
    return index === 1 ? "legend" : `legend${String(index)}`;
}

/**
 * What the entries of a legend stand for. `"traces"` entries are groups of the data (e.g. the points of a category, a
 * line, a series or a distribution). A click on such an entry hides or shows its group, and a double click shows only
 * its group (or all groups again). `"symbols"` entries are colors or sizes inside traces (e.g. the categories of an
 * annotation, or the sizes of points). No click on such a legend (on an entry or on its title) changes anything.
 */
export type LegendKind = "traces" | "symbols";

/**
 * Set the Plotly legend of an index (see {@link plotly_legend}) in a layout, with its title (if any), and what a click
 * on it does by its kind (see {@link LegendKind}). Its place is set by {@link place_side_panel}.
 *
 * @param layout The layout.
 * @param index The (1-based) index of the legend.
 * @param title The title of the legend, if any.
 * @param kind What the entries of the legend stand for.
 */
export function set_layout_legend(layout: PlotlyLayout, index: number, title: string | null, kind: LegendKind): void {
    layout[plotly_legend(index)] =
        kind === "traces"
            ? { title: plotly_title(title), itemdoubleclick: "toggleothers", tracegroupgap: 0 }
            : {
                  title: plotly_title(title),
                  itemclick: false,
                  itemdoubleclick: false,
                  titleclick: false,
                  tracegroupgap: 0,
              };
}

/**
 * The name of the Plotly axis of a kind (e.g. `color`) and an index (if any): `coloraxis` for 1, and `coloraxis2`,
 * `coloraxis3`, etc. for the rest. The short name, by which a trace refers to an axis, is just the kind and the index
 * (e.g. `x2`), and there is none for the 1st axis, which is the default. A forced name is given even without an index
 * (as for the 1st axis), and the short forced name of the 1st axis is just the kind (e.g. `x`).
 *
 * @param prefix The kind of the axis.
 * @param index The (1-based) index of the axis, if any.
 * @param options Whether to give the short name, and whether to force a name (by default, neither).
 * @returns The name, if any.
 */
export function plotly_axis(
    prefix: string,
    index: number | null,
    options: { readonly is_short?: boolean; readonly is_forced?: boolean } = {},
): string | null {
    const is_short = options.is_short ?? false;
    const is_forced = options.is_forced ?? false;
    if (index === null && !is_forced) {
        return null;
    }
    if (index === null || index === 1) {
        if (!is_short) {
            return `${prefix}axis`;
        }
        return is_forced ? prefix : null;
    }
    return is_short ? `${prefix}${String(index)}` : `${prefix}axis${String(index)}`;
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

/**
 * How far Plotly draws tick labels of a font size from an axis, in pixels. Below a horizontal axis this grows with the
 * font size. Left of a vertical axis it doesn't (measured from 8 to 24 pixels).
 *
 * @param font_size The font size of the labels, in pixels.
 * @param is_vertical_axis Whether the axis is vertical.
 * @returns The gap in pixels.
 */
export function tick_labels_gap(font_size: number, is_vertical_axis: boolean): number {
    return is_vertical_axis ? PLOTLY_Y_TICK_LABELS_GAP : (PLOTLY_X_TICK_LABELS_GAP * font_size) / 12;
}

/**
 * How far the text of a Plotly annotation is from its anchor, in pixels: its `borderpad` plus its `borderwidth` (1 each
 * in Plotly 4.1.1).
 */
export const PLOTLY_ANNOTATION_PADDING = 2;

/** The pixels between an axis' tick labels and its title. */
export const AXIS_TITLE_STANDOFF = 10;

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
 * Add a Plotly `axis` (e.g. `xaxis`) to a `layout`, using the `axis_configuration`. The `ticks_values` and the
 * `ticks_labels` (if any) give explicit ticks; otherwise Plotly picks its ticks. Unless `is_tick_axis`, no ticks are
 * shown at all. No zero line is drawn. If `is_reversed`, the axis runs backwards (right to left, or top to bottom). The
 * `domain` (if any) is the part of the plot's area the axis spans. If `is_far_side`, the axis is on the far side of the
 * plot: right of it for a vertical axis, above it for a horizontal one (see {@link SidesContent}).
 *
 * If `is_fixed_range`, the user can't zoom or pan the axis. This is for an axis which only lays out a part of the graph
 * (e.g. the size of an annotation, or the height of a dendrogram).
 *
 * If `is_plotly_log`, a `Log10Base` axis is a Plotly log axis, which picks its own ticks for the real (not log) values.
 * The coordinates on such an axis must be given by {@link plotly_axis_values}. The `range` is still the scaled (log)
 * range.
 *
 * If a `line_place` is given, the line of the axis is drawn across the plot at its `fraction` of it (see
 * {@link AxisPosition}), with the ticks and labels on it. It is at least `least_offset` pixels from the plot's edge,
 * which the margins use. The title then stays at the edge of the plot, as a text label of our own, since Plotly moves
 * an axis' title with its line.
 *
 * The axis' tick labels and title are added to the `sides_content`, which the margins are computed from. The labels are
 * the `ticks_labels`, placed along the `labels_range` by their `ticks_values`, or else the widest Plotly could pick for
 * the `labels_range`. This is the `range` by default. Plotly picks whatever end of the range is `null` (or the whole
 * range, if there is none). The `labels_range` must then be the widest range Plotly may pick. Plotly draws the title
 * just beyond the labels.
 *
 * @param layout The layout.
 * @param axis The name of the Plotly axis. An axis whose name starts with `y` is vertical.
 * @param axis_configuration The configuration of the axis.
 * @param options The content of the sides of the plot, the figure's font family, the axis' title (if any), its (scaled)
 * range (if any, either of whose ends may be `null`), the (scaled) range of its tick labels (by default, its range),
 * the values and the labels of its explicit ticks (by default, none), where its line is drawn across the plot (if it
 * is), its domain (by default, the whole plot), whether it has ticks (by default, it does), whether it is reversed (by
 * default, it isn't), whether a `Log10Base` axis is a Plotly log axis (by default, it is), whether it is on the far
 * side of the plot (by default, it isn't), and whether the user can't zoom or pan it (by default, they can).
 */
export function set_layout_axis(
    layout: PlotlyLayout,
    axis: string,
    axis_configuration: AxisConfiguration,
    options: {
        readonly sides_content: SidesContent;
        readonly font_family: string;
        readonly title: string | null;
        readonly range: Readonly<MaybeRange> | null;
        readonly labels_range?: Range;
        readonly ticks_values?: readonly number[] | null;
        readonly ticks_labels?: readonly string[] | null;
        readonly line_place: AxisLinePlace | null;
        readonly domain?: readonly [number, number] | null;
        readonly is_tick_axis?: boolean;
        readonly is_reversed?: boolean;
        readonly is_plotly_log?: boolean;
        readonly is_far_side?: boolean;
        readonly is_fixed_range?: boolean;
    },
): void {
    const { sides_content, font_family, title, range, line_place } = options;
    const ticks_values = options.ticks_values ?? null;
    const ticks_labels = options.ticks_labels ?? null;
    const is_far_side = options.is_far_side ?? false;
    const is_fixed_range = options.is_fixed_range ?? false;
    const labels_range =
        options.labels_range ??
        (range === null || range.minimum === null || range.maximum === null
            ? null
            : { minimum: range.minimum, maximum: range.maximum });
    const domain = options.domain ?? null;
    const is_reversed = options.is_reversed ?? false;
    const show_ticks = (options.is_tick_axis ?? true) && axis_configuration.show_ticks;
    const scale = axis_configuration.scale;
    const is_log_axis = (options.is_plotly_log ?? true) && scale.log_base === "Log10Base";
    const is_vertical_axis = axis.startsWith("y");
    const screen_ticks_angle = axis_screen_ticks_angle(axis_configuration.ticks_angle, is_vertical_axis);
    const ticks_font = axis_configuration.ticks_font;

    let labels: { readonly widths: readonly number[]; readonly positions: readonly number[] } = {
        widths: [],
        positions: [],
    };
    if (show_ticks) {
        if (labels_range === null) {
            throw new Error(`internal error: the tick labels of ${axis} without a range`); // UNTESTED
        }
        if (ticks_labels === null) {
            labels = axis_ticks_candidates(scale, labels_range, ticks_font, font_family);
        } else {
            // Plotly shows the labels only at their values, and the range places these.
            if (ticks_values === null) {
                throw new Error(`internal error: the tick labels of ${axis} without their values`); // UNTESTED
            }
            const { minimum, maximum } = labels_range;
            labels = {
                widths: ticks_labels.map((label) => text_size(label, ticks_font, font_family).width),
                positions: ticks_values.map((value) => (value - minimum) / (maximum - minimum)),
            };
        }
    }
    const [domain_start, domain_end] = domain ?? [0, 1];
    const labels_depth = add_labels(sides_content, {
        widths: labels.widths,
        positions: labels.positions.map(
            (position) => domain_start + (is_reversed ? 1 - position : position) * (domain_end - domain_start),
        ),
        height: show_ticks ? ticks_font.size : 0,
        screen_angle: screen_ticks_angle,
        is_vertical_axis,
        gap: show_ticks ? tick_labels_gap(ticks_font.size, is_vertical_axis) : 0,
        title_height: title === null ? 0 : text_size(title, axis_configuration.title_font, font_family).height,
        standoff: AXIS_TITLE_STANDOFF,
        line_offset: line_place === null ? 0 : line_place.least_offset,
        is_far_side,
    });

    let plotly_axis_title: PlotlyObject | null = null;
    if (title !== null) {
        if (line_place === null) {
            plotly_axis_title = {
                text: title,
                standoff: AXIS_TITLE_STANDOFF,
                font: plotly_font(axis_configuration.title_font),
            };
        } else {
            push_edge_axis_title(layout, {
                axis,
                title,
                font: axis_configuration.title_font,
                domain,
                is_vertical_axis,
                shift: labels_depth + AXIS_TITLE_STANDOFF,
            });
        }
    }

    // Plotly runs an axis backwards when its range is given in descending order.
    layout[axis] = {
        title: plotly_axis_title,
        automargin: true,
        type: is_log_axis ? "log" : null,
        range: range === null ? null : is_reversed ? [range.maximum, range.minimum] : [range.minimum, range.maximum],
        showgrid: axis_configuration.show_grid,
        gridcolor: axis_configuration.show_grid ? axis_configuration.grid_color : null,
        showticklabels: show_ticks,
        tickprefix: show_ticks && !is_log_axis ? axis_ticks_prefix(scale) : null,
        ticksuffix: show_ticks ? axis_ticks_suffix(scale) : null,
        exponentformat: show_ticks && is_log_axis ? "SI" : null,
        tickformat: show_ticks && !is_log_axis ? axis_ticks_format(scale) : null,
        labelalias: show_ticks && is_log_axis ? log_axis_ticks_aliases(scale) : null,
        tickvals: show_ticks ? ticks_values : null,
        ticktext: show_ticks ? ticks_labels : null,
        tickangle: show_ticks && screen_ticks_angle !== 0 ? screen_ticks_angle : null,
        tickfont: show_ticks ? plotly_font(ticks_font) : null,
        zeroline: false,
        domain,
        anchor: line_place === null ? null : "free",
        position: line_place === null ? null : line_place.fraction,
        showline: line_place === null ? null : true,
        side: is_far_side ? (is_vertical_axis ? "right" : "top") : null,
        fixedrange: is_fixed_range ? true : null,
    };
}

// Add the `title` of an `axis` to the `layout` as a text label in the `font` at the edge of the plot, `shift` pixels
// beyond it, centered along the axis' `domain` (if any, else the whole plot). The label is named after the axis (e.g.
// `xaxis title`), so it can be found again.
function push_edge_axis_title(
    layout: PlotlyLayout,
    options: {
        readonly axis: string;
        readonly title: string;
        readonly font: FontConfiguration;
        readonly domain: readonly [number, number] | null;
        readonly is_vertical_axis: boolean;
        readonly shift: number;
    },
): void {
    const { axis, title, font, domain, is_vertical_axis, shift } = options;
    const center = domain === null ? 0.5 : (domain[0] + domain[1]) / 2;
    (layout.annotations ??= []).push({
        name: `${axis} title`,
        text: title,
        font: plotly_font(font),
        textangle: is_vertical_axis ? -90 : null,
        x: is_vertical_axis ? 0 : center,
        y: is_vertical_axis ? center : 0,
        xanchor: is_vertical_axis ? "right" : "center",
        yanchor: is_vertical_axis ? "middle" : "top",
        xshift: is_vertical_axis ? -shift : null,
        yshift: is_vertical_axis ? null : -shift,
        xref: "paper",
        yref: "paper",
        showarrow: false,
    });
}

/**
 * Add the 1st Plotly axis of a letter to a `layout`, for a `Log10Base` axis whose traces must be given the scaled (log)
 * values. This is needed when Plotly computes something from the values (such as a histogram), since it would compute
 * it from the real values on a Plotly log axis.
 *
 * The 1st axis is a hidden linear axis, which the traces use. A twin Plotly log axis (at the `twin_index`) is drawn
 * over it, with the same range, so it shows the ticks of the real values. Plotly only draws it where a trace uses it
 * (see {@link push_twin_log_axis_traces}). The twin axis' labels and title are added to the `sides_content` (see
 * {@link set_layout_axis}).
 *
 * @param layout The layout.
 * @param options The letter of the axes, the (1-based) index of the twin axis, the configuration of the axis, its title
 * (if any), its (scaled) range, the content of the sides of the plot, and the figure's font family.
 */
export function set_layout_twin_log_axis(
    layout: PlotlyLayout,
    options: {
        readonly letter: "x" | "y";
        readonly twin_index: number;
        readonly axis_configuration: AxisConfiguration;
        readonly title: string | null;
        readonly range: Range;
        readonly sides_content: SidesContent;
        readonly font_family: string;
    },
): void {
    const { letter, twin_index, axis_configuration, title, range, sides_content, font_family } = options;

    const axis = plotly_axis(letter, 1) as string;
    set_layout_axis(layout, axis, axis_configuration, {
        sides_content,
        font_family,
        title: null,
        range,
        line_place: null,
        is_tick_axis: false,
        is_plotly_log: false,
    });
    const plotly_hidden_axis = layout[axis] as PlotlyObject;
    plotly_hidden_axis.showgrid = false;
    plotly_hidden_axis.gridcolor = null;

    const twin_axis = plotly_axis(letter, twin_index) as string;
    set_layout_axis(layout, twin_axis, axis_configuration, {
        sides_content,
        font_family,
        title,
        range,
        line_place: null,
    });
    const plotly_twin_axis = layout[twin_axis] as PlotlyObject;
    plotly_twin_axis.overlaying = letter;
    // Plotly gives an overlaying axis the ticks of the axis it overlays, unless told to pick its own.
    plotly_twin_axis.tickmode = "auto";
    plotly_twin_axis.side = letter === "x" ? "bottom" : "left";
}

/**
 * Push to the `traces` an empty trace on the twin Plotly log axis (see {@link set_layout_twin_log_axis}) for each of
 * the cross axes (of the other letter), since Plotly only draws an axis (and its grid) in the sub-graphs where a trace
 * uses it. The `uid` of each trace is of the letter and of its cross axis, by its (1-based) index.
 *
 * @param traces The traces.
 * @param options The letter of the axes, the (1-based) index of the twin axis, and the number of the cross axes (by
 * default, 1).
 */
export function push_twin_log_axis_traces(
    traces: PlotlyObject[],
    options: { readonly letter: "x" | "y"; readonly twin_index: number; readonly n_cross_axes?: number },
): void {
    const { letter, twin_index } = options;
    const n_cross_axes = options.n_cross_axes ?? 1;
    const other_letter = letter === "x" ? "y" : "x";
    for (let cross_axis_index = 1; cross_axis_index <= n_cross_axes; cross_axis_index += 1) {
        traces.push({
            type: "scatter",
            uid: trace_uid(`Twin ${letter} log axis`, cross_axis_index, null),
            [`${letter}axis`]: plotly_axis(letter, twin_index, { is_short: true }),
            [`${other_letter}axis`]: plotly_axis(other_letter, cross_axis_index, { is_short: true, is_forced: true }),
            hoverinfo: "skip",
            showlegend: false,
        });
    }
}

/**
 * A part of the side panel (a legend or a color bar), before it is placed (see {@link pack_side_panel_parts}).
 */
export interface SidePanelPart {
    /** The width in pixels. */
    readonly width: number;
    /** The height, as a fraction of the plot's height. */
    readonly height: number;
    /** The (1-based) column the part is pinned to, if any. */
    readonly column: number | null;
    /** The order in its column, from the top. Ties keep the order of the parts. */
    readonly order: number;
    /**
     * Whether the part holds the entries of a legend which continue from the previous column. Such a part is at the
     * top of its column, and its column comes right after the previous one.
     */
    readonly is_continuation: boolean;
}

/**
 * Something to place in the side panel: the Plotly legend of a name, or the color bar of the Plotly color axis of a
 * name, with its title (if any), and its part for packing it. A legend split into columns has an item per column.
 */
export interface SidePanelItem {
    /** The part for packing the item. */
    readonly part: SidePanelPart;
    /** The name of the Plotly legend, if the item is one. */
    readonly legend: string | null;
    /** The name of the Plotly color axis whose color bar the item is, if it is one. */
    readonly color_axis: string | null;
    /** The title, if any. */
    readonly title: string | null;
    /** The font of a legend's entries (a color bar's fonts are set with it). */
    readonly font: FontConfiguration;
    /** The font of a legend's title. */
    readonly title_font: FontConfiguration;
    /** The labels of all the entries of a legend (none for a color bar). */
    readonly labels: readonly string[];
    /** The number of the entries of a legend in the item's column (zero for a color bar). */
    readonly n_entries: number;
}

/**
 * Set a Plotly color axis (whose name is given by its index, see {@link plotly_axis}) in a layout, as the colors
 * configuration specifies. A shown scale is a color bar, which is pushed to the `side_panel_items` to be placed by
 * {@link place_side_panel}.
 *
 * A Plotly color bar shows the ticks of its (scaled) values. For a `Log10Base` scale these are the log values, so a
 * shown `Log10Base` scale gets its own ticks instead, which show the real values. They are chosen the way Plotly
 * chooses the ticks of a log axis.
 *
 * A color bar's length is a fraction of the plot's area, so its ticks depend on the plot's height. This height is the
 * `plot_size` of the `sides_content`.
 *
 * @param options The layout, the (1-based) index of the color axis, the colors configuration, the continuous palette
 * scaled to the range of the values (for a continuous palette), the (scaled) range of the values, the title (if any),
 * whether the scale is shown, the items of the side panel, the content of the sides of the plot, and the figure's font
 * family.
 */
export function set_layout_colorscale(options: {
    readonly layout: PlotlyLayout;
    readonly colors_scale_index: number;
    readonly colors_configuration: ColorsConfiguration;
    readonly scaled_colors_palette: ContinuousColors | null;
    readonly range: Range;
    readonly title: string | null;
    readonly is_scale_shown: boolean;
    readonly side_panel_items: SidePanelItem[];
    readonly sides_content: SidesContent;
    readonly font_family: string;
}): void {
    const {
        layout,
        colors_scale_index,
        colors_configuration,
        scaled_colors_palette,
        range,
        title,
        is_scale_shown,
        side_panel_items,
        sides_content,
        font_family,
    } = options;

    let colorscale: ContinuousColors | null;
    const palette = colors_configuration.palette;
    switch (palette?.kind) {
        case undefined:
            colorscale = null;
            break;
        case "NamedPalette":
            colorscale = ensure_cached_scale(palette.name);
            break;
        case "ContinuousPalette":
            colorscale = scaled_colors_palette;
            break;
        case "CategoricalPalette":
        case "AutomaticColors":
            throw new Error(`internal error: a color scale of a ${palette.kind}`);
    }

    const color_axis = plotly_axis("color", colors_scale_index) as string;
    let colorbar: PlotlyObject | null = null;
    if (is_scale_shown) {
        const legend_configuration = colors_configuration.legend;
        const scale = colors_configuration.scale;
        const plotly_colorbar_title = plotly_title(title);
        if (plotly_colorbar_title !== null) {
            plotly_colorbar_title.font = plotly_font(legend_configuration.title_font);
        }
        colorbar = { title: plotly_colorbar_title, tickfont: plotly_font(legend_configuration.font) };
        if (scale.log_base === "Log10Base") {
            const ticks = log10_plotly_ticks(
                range,
                colors_scale_n_ticks(colors_configuration, sides_content),
                scale.ticks_digits,
                legend_configuration.font.size,
            );
            const ticks_suffix = axis_ticks_suffix(scale);
            colorbar.tickmode = "array";
            colorbar.tickvals = ticks.values;
            // The digits between the powers of 10 stay bare, so a small "2" doesn't read as "2%".
            colorbar.ticktext = ticks.labels.map((label) =>
                ticks_suffix === null || is_minor_log_tick_label(label) ? label : label + ticks_suffix,
            );
        } else {
            colorbar.tickprefix = axis_ticks_prefix(scale);
            colorbar.ticksuffix = axis_ticks_suffix(scale);
            colorbar.tickformat = axis_ticks_format(scale);
        }
        side_panel_items.push(
            colors_scale_side_panel_item({
                color_axis,
                colors_configuration,
                ticks_range: range,
                title,
                sides_content,
                font_family,
            }),
        );
    }

    layout[color_axis] = {
        showscale: is_scale_shown,
        colorscale,
        cmin: range.minimum,
        cmax: range.maximum,
        colorbar,
    };
}

// Plotly aims at a tick per this many pixels along a vertical axis.
const PLOTLY_VERTICAL_PIXELS_PER_TICK = 40;

// The powers of 10 which Plotly labels without an SI prefix on a log axis (from 0.001 to 1000), as exponents.
const PLAIN_LOG_TICKS_EXPONENTS: readonly number[] = [-3, -2, -1, 0, 1, 2, 3];

// The ticks of a `Log10Base` scale whose (log) values are in the `scaled_range`, when Plotly aims at `n_ticks` ticks:
// the log values of the ticks, and their labels, which show the real values (with SI suffixes). They are chosen the way
// plotly.js 4.1.1 chooses the ticks of a log axis (`calcTicks` and `autoTicks`), from the same candidates as the legend
// of sizes, in the range widened as Plotly widens it. With `ticks_digits`, the powers of 10 which Plotly labels without
// an SI prefix show these digits. The labels are `font_size` pixels.
function log10_plotly_ticks(
    scaled_range: Range,
    n_ticks: number,
    ticks_digits: number | null,
    font_size: number,
): PlotlyTicks {
    const scaled_minimum = scaled_range.minimum;
    const scaled_maximum = scaled_range.maximum;
    const decades = scaled_maximum - scaled_minimum;
    const rough_step = decades / n_ticks;
    const ticks_range = plotly_ticks_range(scaled_range);
    let are_digits = false;

    let chosen: readonly ScaledTick[];
    if (decades === 0) {
        chosen = [[scaled_minimum, single_value_places(10 ** scaled_minimum)]];
    } else if (rough_step > 0.7) {
        // Every k-th power of 10. The candidates are the digits, then 1, 2 and 5, then every power, every 2nd, etc.
        const candidates = log10_candidates(ticks_range.minimum, ticks_range.maximum);
        chosen = candidates[Math.min(1 + Math.ceil(rough_step), candidates.length - 1)] as ScaledTick[];
    } else if (decades < 1) {
        // Linear steps of the real values.
        const linear_minimum = 10 ** scaled_minimum;
        const linear_maximum = 10 ** scaled_maximum;
        const { values, places } = linear_ticks(
            10 ** ticks_range.minimum,
            10 ** ticks_range.maximum,
            (linear_maximum - linear_minimum) / (1.5 * n_ticks),
        );
        chosen = values.map((value) => [Math.log10(value), places] as const);
    } else {
        // Every digit, or only 1, 2 and 5, in each decade.
        chosen = log10_candidates(ticks_range.minimum, ticks_range.maximum)[rough_step > 0.3 ? 1 : 0] as ScaledTick[];
        are_digits = true;
    }

    const labels = chosen.map(([scaled_value, places]) => {
        // As Plotly does, digits other than the powers of 10 are labeled by just the digit, in a smaller font.
        const exponent = Math.round(scaled_value);
        if (are_digits && fractional_part(scaled_value + 0.01) >= 0.1) {
            return minor_log_tick_label(Math.round(10 ** fractional_part(scaled_value)), font_size);
        } else if (
            ticks_digits !== null &&
            Math.abs(scaled_value - exponent) < 1e-6 &&
            PLAIN_LOG_TICKS_EXPONENTS.includes(exponent) &&
            exponent >= -ticks_digits
        ) {
            return decimal_text(10 ** exponent, ticks_digits);
        } else {
            return scale_value_label(SI_SCALE, 10 ** scaled_value, places);
        }
    });
    return { values: chosen.map(([scaled_value]) => scaled_value), labels };
}

// The fractional part of a value, from 0 up to 1 (also for a negative value).
function fractional_part(value: number): number {
    return value - Math.floor(value);
}

// The font size of the labels of the digits between the powers of 10 on a log axis whose other labels are `font_size`
// pixels (75% of it, as Plotly draws them).
function minor_log_tick_font_size(font_size: number): number {
    return Math.round((3 * font_size) / 4);
}

// The text after the label of a digit between the powers of 10 on a log axis. The text before it gives its font size.
const MINOR_LOG_TICK_SUFFIX = "</span>";

// The label of a `digit` between the powers of 10 on a log axis whose other labels are `font_size` pixels.
function minor_log_tick_label(digit: number, font_size: number): string {
    const style = `font-size:${String(minor_log_tick_font_size(font_size))}px`;
    return `<span style="${style}">${String(digit)}${MINOR_LOG_TICK_SUFFIX}`;
}

// Whether a tick `label` is of a digit between the powers of 10 on a log axis (see `minor_log_tick_label`).
function is_minor_log_tick_label(label: string): boolean {
    return label.endsWith(MINOR_LOG_TICK_SUFFIX);
}

// The width in pixels of a tick `label` in the `font` of the `font_family`, at its own font size (a digit between the
// powers of 10 on a log axis is smaller).
function tick_label_pixel_width(label: string, font: FontConfiguration, font_family: string): number {
    if (is_minor_log_tick_label(label)) {
        const digit = label.slice(-MINOR_LOG_TICK_SUFFIX.length - 1, -MINOR_LOG_TICK_SUFFIX.length);
        const minor_font = new FontConfiguration({
            size: minor_log_tick_font_size(font.size),
            is_bold: font.is_bold,
            is_italic: font.is_italic,
        });
        return text_size(digit, minor_font, font_family).width;
    }
    return text_size(label, font, font_family).width;
}

/** Where a part of the side panel is placed (see {@link pack_side_panel_parts}). */
export interface SidePanelPlace {
    /** The (1-based) column. */
    readonly column: number;
    /** The offset in pixels from the plot's right edge to the part's left edge. */
    readonly x_offset: number;
    /** The top of the part, as a fraction of the plot's height (from its bottom). */
    readonly y_top: number;
}

// The most parts of the side panel for which every split of them into columns is searched.
const SIDE_PANEL_EXACT_PARTS = 12;

// How much floating point noise is ignored when comparing layouts and heights.
const SIDE_PANEL_EPSILON = 1e-9;

/**
 * Pack the parts of the side panel into columns. Each non-empty column takes the `horizontal_gap` (pixels) and the
 * width of its widest part. An empty column (left by the pins) takes no space. The parts of a column, with the
 * `vertical_gap` (a fraction of the plot's height) between them, fit in its height (unless pinned there). They are
 * placed from the top, by their `order`. The columns without pinned parts are placed from the left by the smallest
 * `order` of their parts. A part which continues a legend is at the top of its column, and its column comes right
 * after the previous column of the legend. A column holds at most one such part.
 *
 * The split into columns has the least total wasted area (the narrowest panel), then the least sum of squared waste
 * per column (the most even), then the fewest columns. It is found by searching every split, unless there are too many
 * parts. Then it is found by placing the tallest parts first, each in the first column with room.
 *
 * @param parts The parts.
 * @param horizontal_gap The gap between the columns, in pixels.
 * @param vertical_gap The gap between the parts of a column, as a fraction of the plot's height.
 * @returns The place of each part (in the same order), and the width of the whole panel in pixels.
 */
export function pack_side_panel_parts(
    parts: readonly SidePanelPart[],
    horizontal_gap: number,
    vertical_gap: number,
): { readonly places: SidePanelPlace[]; readonly width: number } {
    if (parts.length === 0) {
        return { places: [], width: 0 };
    }
    const column_per_part =
        parts.length <= SIDE_PANEL_EXACT_PARTS
            ? best_side_panel_columns(parts, vertical_gap)
            : first_fit_side_panel_columns(parts, vertical_gap);
    return side_panel_places(parts, ordered_side_panel_columns(column_per_part, parts), horizontal_gap, vertical_gap);
}

// The column of each part, with the columns which hold no pinned part ordered from left to right by the smallest
// `order` of their parts (ties by their first part). A column holding a part which continues a legend is ordered by
// that part instead, so it comes right after the previous column of the legend. They take the places of these columns
// between the pinned ones.
function ordered_side_panel_columns(column_per_part: readonly number[], parts: readonly SidePanelPart[]): number[] {
    const pinned_columns = new Set(parts.map((part) => part.column).filter((column) => column !== null));
    const free_columns = [...new Set(column_per_part)]
        .filter((column) => !pinned_columns.has(column))
        .sort((left, right) => left - right);
    const key_of_column = (column: number): readonly [number, number] =>
        side_panel_column_key(
            parts,
            column_per_part.flatMap((part_column, index) => (part_column === column ? [index] : [])),
        );
    const ordered_free_columns = [...free_columns].sort((left, right) => {
        const [left_order, left_first] = key_of_column(left);
        const [right_order, right_first] = key_of_column(right);
        return left_order - right_order || left_first - right_first;
    });
    const new_column_per_old_column = new Map(
        ordered_free_columns.map((column, index) => [column, free_columns[index] as number]),
    );
    return column_per_part.map((column) => new_column_per_old_column.get(column) ?? column);
}

// The key ordering a column holding the parts of these `part_indices` (in increasing order): the `order` and index of
// its part which continues a legend (if any), or else the smallest `order` of its parts and the index of its first one.
function side_panel_column_key(
    parts: readonly SidePanelPart[],
    part_indices: readonly number[],
): readonly [number, number] {
    const continuation_index = part_indices.find((index) => (parts[index] as SidePanelPart).is_continuation);
    if (continuation_index === undefined) {
        return [
            Math.min(...part_indices.map((index) => (parts[index] as SidePanelPart).order)),
            part_indices[0] as number,
        ];
    }
    return [(parts[continuation_index] as SidePanelPart).order, continuation_index];
}

// The columns of the pinned parts (and zero for the others), and how many columns they take.
function pinned_side_panel_columns(parts: readonly SidePanelPart[]): {
    readonly column_per_part: number[];
    readonly n_columns: number;
} {
    const column_per_part = parts.map((part) => part.column ?? 0);
    return { column_per_part, n_columns: Math.max(...column_per_part) };
}

// The height of a column holding parts of these `heights` with the `vertical_gap` between them.
function side_panel_column_height(heights: readonly number[], vertical_gap: number): number {
    return heights.length === 0
        ? 0
        : heights.reduce((sum, height) => sum + height, 0) + vertical_gap * (heights.length - 1);
}

// The ranking of a split into columns: the total wasted area, the sum of the squared waste per column, and the number
// of (non-empty) columns, to be minimized in this order.
type SidePanelRanking = readonly [number, number, number];

// The ranking of a split of the `parts` into columns.
function side_panel_ranking(parts: readonly SidePanelPart[], column_per_part: readonly number[]): SidePanelRanking {
    let total_waste = 0;
    let total_squared_waste = 0;
    let n_columns = 0;
    for (const column of new Set(column_per_part)) {
        const column_parts = parts.filter((_part, index) => column_per_part[index] === column);
        const column_width = Math.max(...column_parts.map((part) => part.width));
        const waste = column_width - column_parts.reduce((sum, part) => sum + part.width * part.height, 0);
        total_waste += waste;
        total_squared_waste += waste ** 2;
        n_columns += 1;
    }
    return [total_waste, total_squared_waste, n_columns];
}

// Whether the `ranking` is better than the `best_ranking` (if any), ignoring floating point noise.
function is_better_side_panel_ranking(ranking: SidePanelRanking, best_ranking: SidePanelRanking | null): boolean {
    if (best_ranking === null) {
        return true;
    }
    for (const [index, value] of ranking.entries()) {
        const best_value = best_ranking[index] as number;
        if (value < best_value - SIDE_PANEL_EPSILON) {
            return true;
        } else if (value > best_value + SIDE_PANEL_EPSILON) {
            return false;
        }
    }
    return false;
}

// The state of the search for the best split of the parts of the side panel into columns: the column of each part so
// far (zero for an unplaced one), and the best split found so far with its ranking.
interface SidePanelSearch {
    readonly parts: readonly SidePanelPart[];
    readonly vertical_gap: number;
    readonly unpinned_indices: readonly number[];
    readonly total_area: number;
    readonly column_per_part: number[];
    best_column_per_part: number[] | null;
    best_ranking: SidePanelRanking | null;
}

// The column of each part in the best split, searching every split.
function best_side_panel_columns(parts: readonly SidePanelPart[], vertical_gap: number): number[] {
    const { column_per_part, n_columns } = pinned_side_panel_columns(parts);
    const search: SidePanelSearch = {
        parts,
        vertical_gap,
        unpinned_indices: unpinned_side_panel_indices(column_per_part),
        total_area: parts.reduce((sum, part) => sum + part.width * part.height, 0),
        column_per_part,
        best_column_per_part: null,
        best_ranking: null,
    };
    search_side_panel_columns(search, 0, n_columns);
    // Each part is at most as tall as the plot, so it fits in a column of its own.
    if (search.best_column_per_part === null) {
        throw new Error("internal error: no split of the side panel into columns");
    }
    return search.best_column_per_part;
}

// The indices of the parts which aren't pinned to a column.
function unpinned_side_panel_indices(column_per_part: readonly number[]): number[] {
    return column_per_part.flatMap((column, index) => (column === 0 ? [index] : []));
}

// Place the unpinned parts from the `next_unpinned` one on, given the `n_columns` used so far. Each goes in turn into
// any column with room for it, or into a new column after the last.
function search_side_panel_columns(search: SidePanelSearch, next_unpinned: number, n_columns: number): void {
    const { parts, column_per_part } = search;

    // Adding parts never narrows a column, so the waste of the columns so far is a lower bound of the final waste.
    const best_ranking = search.best_ranking;
    if (best_ranking !== null) {
        let partial_width = 0;
        for (const column of new Set(column_per_part)) {
            if (column !== 0) {
                partial_width += Math.max(
                    ...parts.filter((_part, index) => column_per_part[index] === column).map((part) => part.width),
                );
            }
        }
        if (partial_width - search.total_area > best_ranking[0] + SIDE_PANEL_EPSILON) {
            return;
        }
    }

    const part_index = search.unpinned_indices[next_unpinned];
    if (part_index === undefined) {
        const ranking = side_panel_ranking(parts, column_per_part);
        if (is_better_side_panel_ranking(ranking, search.best_ranking)) {
            search.best_ranking = ranking;
            search.best_column_per_part = [...column_per_part];
        }
        return;
    }

    for (let column = 1; column <= n_columns + 1; column += 1) {
        if (has_side_panel_room(parts, column_per_part, column, part_index, search.vertical_gap)) {
            column_per_part[part_index] = column;
            search_side_panel_columns(search, next_unpinned + 1, Math.max(n_columns, column));
            column_per_part[part_index] = 0;
        }
    }
}

// Whether the `column` has room for the part of the `part_index`, given the `column_per_part` so far. The parts of the
// column and this one, with the `vertical_gap` between them, must fit in its height, and at most one of them may
// continue a legend from the previous column.
function has_side_panel_room(
    parts: readonly SidePanelPart[],
    column_per_part: readonly number[],
    column: number,
    part_index: number,
    vertical_gap: number,
): boolean {
    const part = parts[part_index] as SidePanelPart;
    const column_parts = parts.filter((_part, index) => column_per_part[index] === column);
    if (part.is_continuation && column_parts.some((column_part) => column_part.is_continuation)) {
        return false;
    }
    const heights = column_parts.map((column_part) => column_part.height);
    heights.push(part.height);
    return side_panel_column_height(heights, vertical_gap) <= 1 + SIDE_PANEL_EPSILON;
}

// The column of each part, placing the tallest unpinned parts first, each in the first column with room for it.
function first_fit_side_panel_columns(parts: readonly SidePanelPart[], vertical_gap: number): number[] {
    const pinned = pinned_side_panel_columns(parts);
    const column_per_part = pinned.column_per_part;
    let n_columns = pinned.n_columns;
    const unpinned_indices = unpinned_side_panel_indices(column_per_part).sort(
        (left, right) => (parts[right] as SidePanelPart).height - (parts[left] as SidePanelPart).height,
    );
    for (const part_index of unpinned_indices) {
        for (let column = 1; column <= n_columns + 1; column += 1) {
            if (has_side_panel_room(parts, column_per_part, column, part_index, vertical_gap)) {
                column_per_part[part_index] = column;
                n_columns = Math.max(n_columns, column);
                break;
            }
        }
    }
    return column_per_part;
}

// The place of each part given its column, and the width of the whole panel.
function side_panel_places(
    parts: readonly SidePanelPart[],
    column_per_part: readonly number[],
    horizontal_gap: number,
    vertical_gap: number,
): { readonly places: SidePanelPlace[]; readonly width: number } {
    const x_offset_per_column = new Map<number, number>();
    let panel_width = 0;
    for (const column of [...new Set(column_per_part)].sort((left, right) => left - right)) {
        x_offset_per_column.set(column, panel_width + horizontal_gap);
        panel_width +=
            horizontal_gap +
            Math.max(...parts.filter((_part, index) => column_per_part[index] === column).map((part) => part.width));
    }

    // The parts of each column are stacked from the top by their `order`, after the part which continues a legend (if
    // any). The sort is stable, so ties keep their order.
    const y_top_per_column = new Map<number, number>();
    const places: SidePanelPlace[] = new Array<SidePanelPlace>(parts.length);
    const ordered_indices = parts
        .map((_part, index) => index)
        .sort((left_index, right_index) => {
            const left = parts[left_index] as SidePanelPart;
            const right = parts[right_index] as SidePanelPart;
            return Number(right.is_continuation) - Number(left.is_continuation) || left.order - right.order;
        });
    for (const part_index of ordered_indices) {
        const part = parts[part_index] as SidePanelPart;
        const column = column_per_part[part_index] as number;
        const y_top = y_top_per_column.get(column) ?? 1;
        places[part_index] = { column, x_offset: x_offset_per_column.get(column) as number, y_top };
        y_top_per_column.set(column, y_top - part.height - vertical_gap);
    }

    return { places, width: panel_width };
}

// The sizes of a Plotly legend, in pixels, as measured in Kaleido's renders (with fonts of 8 to 24 pixels): the width
// before a label (the symbol) and after it (the padding, rounded up), the width beyond a wider title, the least height
// of a row's text, the height of a row beyond its text, and the height of the padding. A row's text (and each line of
// the title) is `TEXT_LINE_HEIGHT` times as tall as its font size.
const PLOTLY_LEGEND_LABEL_EXTRA_WIDTH = 46;
const PLOTLY_LEGEND_TITLE_EXTRA_WIDTH = 6;
const PLOTLY_LEGEND_LEAST_ROW_TEXT_HEIGHT = 16;
const PLOTLY_LEGEND_ROW_EXTRA_HEIGHT = 3;
const PLOTLY_LEGEND_EXTRA_HEIGHT = 10;

// The sizes of a Plotly color bar, in pixels: its thickness, the width beyond its widest tick label, and the width
// beyond a wider title of 14 pixels (which grows with the title's font size).
const PLOTLY_COLORS_SCALE_THICKNESS = 30;
const PLOTLY_COLORS_SCALE_TICKS_EXTRA_WIDTH = 2;
const PLOTLY_COLORS_SCALE_TITLE_EXTRA_WIDTH = 2;

// The width in pixels of a Plotly legend of entries with these `labels` and the `title` (if any), with the fonts of
// the `legend_configuration`, in the `font_family`.
function legend_pixel_width(
    labels: readonly string[],
    title: string | null,
    legend_configuration: LegendConfiguration,
    font_family: string,
): number {
    let width =
        Math.max(0, ...labels.map((label) => text_size(label, legend_configuration.font, font_family).width)) +
        PLOTLY_LEGEND_LABEL_EXTRA_WIDTH;
    if (title !== null) {
        width = Math.max(
            width,
            text_size(title, legend_configuration.title_font, font_family).width + PLOTLY_LEGEND_TITLE_EXTRA_WIDTH,
        );
    }
    // Plotly rounds the legend's box up to whole pixels.
    return Math.ceil(width);
}

// The natural height in pixels of a Plotly legend of `n_entries` and the `title` (if any), with the font sizes of the
// `legend_configuration`. Each line of the title is a row of its own.
function legend_pixel_height(
    n_entries: number,
    title: string | null,
    legend_configuration: LegendConfiguration,
): number {
    const row_height =
        Math.max(TEXT_LINE_HEIGHT * legend_configuration.font.size, PLOTLY_LEGEND_LEAST_ROW_TEXT_HEIGHT) +
        PLOTLY_LEGEND_ROW_EXTRA_HEIGHT;
    const title_height =
        title === null ? 0 : n_text_lines(title) * TEXT_LINE_HEIGHT * legend_configuration.title_font.size;
    return Math.ceil(row_height * n_entries + title_height + PLOTLY_LEGEND_EXTRA_HEIGHT);
}

// The width in pixels of a Plotly color bar with these `tick_labels` and the `title` (if any), with the fonts of the
// `legend_configuration`, in the `font_family`.
function colors_scale_pixel_width(
    tick_labels: readonly string[],
    title: string | null,
    legend_configuration: LegendConfiguration,
    font_family: string,
): number {
    const font = legend_configuration.font;
    let width =
        PLOTLY_COLORS_SCALE_THICKNESS +
        Math.max(0, ...tick_labels.map((label) => tick_label_pixel_width(label, font, font_family))) +
        PLOTLY_COLORS_SCALE_TICKS_EXTRA_WIDTH;
    if (title !== null) {
        const title_font = legend_configuration.title_font;
        width = Math.max(
            width,
            text_size(title, title_font, font_family).width +
                (PLOTLY_COLORS_SCALE_TITLE_EXTRA_WIDTH * title_font.size) / 14,
        );
    }
    return width;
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
 * The ticks Plotly draws for a `scale` whose (scaled) values are in the `scaled_range`, when it aims at a number of
 * ticks: their scaled values, and their labels as far as their widths are concerned. This holds for a color bar and
 * for an axis. For a `Log10Base` scale they follow Plotly's rules for a log axis (see `log10_plotly_ticks`). For the
 * rest, Plotly picks the ticks of a linear axis (a step of 2, 5 or 10 times a power of 10). It shows each value with 2
 * more decimals than the step's leading digit needs, less any trailing zeros. In its SI form, every label of the axis
 * has the same power of 1000, from the larger end of the range (see `LINEAR_SI_SUFFIXES`). Each label is the wider of
 * its plain and its SI form. With `ticks_digits`, each label is the value with these digits instead. Negative values
 * have Plotly's minus sign.
 *
 * @param scale The configuration of the scale.
 * @param scaled_range The (scaled) range of the values.
 * @param n_ticks The number of ticks Plotly aims at.
 * @param font The font of the labels.
 * @param font_family The font family of the labels.
 * @returns The ticks.
 */
export function plotly_ticks(
    scale: ScaleConfiguration,
    scaled_range: Range,
    n_ticks: number,
    font: FontConfiguration,
    font_family: string,
): PlotlyTicks {
    const suffix = plain_ticks_affix(axis_ticks_suffix(scale));
    if (scale.log_base === "Log10Base") {
        const log10_ticks = log10_plotly_ticks(scaled_range, n_ticks, scale.ticks_digits, font.size);
        return {
            values: log10_ticks.values,
            labels: log10_ticks.labels.map((label) => (is_minor_log_tick_label(label) ? label : label + suffix)),
        };
    }

    const prefix = plain_ticks_affix(axis_ticks_prefix(scale));
    const span = scaled_range.maximum - scaled_range.minimum;
    let values: number[];
    let places: number;
    if (span === 0) {
        values = [scaled_range.minimum];
        places = single_value_places(scaled_range.minimum);
    } else {
        const ticks_range = plotly_ticks_range(scaled_range);
        const ticks = linear_ticks(ticks_range.minimum, ticks_range.maximum, span / n_ticks);
        values = ticks.values;
        // Plotly's `tickround`, which may be negative.
        places = 2 - Math.floor(Math.log10(ticks.step) + 0.01);
    }

    const largest = Math.max(Math.abs(scaled_range.minimum), Math.abs(scaled_range.maximum));
    const range_exponent = largest === 0 ? 0 : Math.floor(Math.log10(largest) + 0.01);
    let si_thousands = range_exponent > 3 ? Math.round((range_exponent - 1) / 3) : 0;
    if (si_thousands > LINEAR_SI_SUFFIXES.length) {
        si_thousands = 0;
    }

    const ticks_digits = scale.ticks_digits;
    const labels = values.map((value) => {
        let label: string;
        if (ticks_digits === null) {
            const plain = decimal_text(value, fewest_places(value, Math.max(0, places)));
            let si = plain;
            if (si_thousands > 0 && value !== 0) {
                const mantissa = value / 10 ** (3 * si_thousands);
                const mantissa_places = fewest_places(mantissa, Math.max(0, places + 3 * si_thousands));
                si = decimal_text(mantissa, mantissa_places) + (LINEAR_SI_SUFFIXES[si_thousands - 1] as string);
            }
            label = text_size(si, font, font_family).width > text_size(plain, font, font_family).width ? si : plain;
        } else {
            label = decimal_text(value, ticks_digits);
        }
        return `${prefix}${label.replaceAll("-", MINUS_SIGN)}${suffix}`;
    });
    return { values, labels };
}

// How much Plotly widens the range of an axis (by this fraction of its span, past each end) when it picks its ticks,
// so a tick which the rounding of the range left just outside it is still drawn.
const PLOTLY_TICKS_RANGE_EPSILON = 0.0001;

// The `range` of an axis, widened as Plotly widens it when it picks its ticks.
function plotly_ticks_range(range: Range): Range {
    const delta = (range.maximum - range.minimum) * PLOTLY_TICKS_RANGE_EPSILON;
    return { minimum: range.minimum - delta, maximum: range.maximum + delta };
}

// The ticks Plotly picks between a `minimum` and a `maximum` (of a range already widened by `plotly_ticks_range`) for
// a `rough_step`: the multiples of a step of 2, 5 or 10 times a power of 10 (rounding the rough step up, as Plotly's
// `roundUp`), the step, and the decimal places the step needs.
function linear_ticks(
    minimum: number,
    maximum: number,
    rough_step: number,
): { readonly values: number[]; readonly step: number; readonly places: number } {
    const power = Math.floor(Math.log10(rough_step));
    const multiplier = rough_step / 10 ** power;
    const step = (multiplier < 2 ? 2 : multiplier < 5 ? 5 : 10) * 10 ** power;
    const first_index = Math.ceil(minimum / step);
    const last_index = Math.floor(maximum / step);
    const values: number[] = [];
    for (let index = first_index; index <= last_index; index += 1) {
        values.push(index * step);
    }
    return { values, step, places: Math.max(0, -Math.floor(Math.log10(step))) };
}

/**
 * The labels of the ticks Plotly draws (see {@link plotly_ticks}).
 *
 * @param scale The configuration of the scale.
 * @param scaled_range The (scaled) range of the values.
 * @param n_ticks The number of ticks Plotly aims at.
 * @param font The font of the labels.
 * @param font_family The font family of the labels.
 * @returns The labels.
 */
export function plotly_tick_labels(
    scale: ScaleConfiguration,
    scaled_range: Range,
    n_ticks: number,
    font: FontConfiguration,
    font_family: string,
): string[] {
    return plotly_ticks(scale, scaled_range, n_ticks, font, font_family).labels;
}

// Every tick label Plotly could draw on an axis of the `scale` whose (scaled) values are in the `scaled_range`,
// whatever the axis' length: the width of each in pixels (in the `font` of the `font_family`), and its position as a
// fraction of the range (0 at its minimum). Plotly aims at between 5 and 10 ticks (one per 40 pixels of a vertical
// axis, or 80 of a horizontal one, clamped to 4..9, plus 1). Every step it can pick for a count in that range, it also
// picks for a whole count, so trying those covers them all.
function axis_ticks_candidates(
    scale: ScaleConfiguration,
    scaled_range: Range,
    font: FontConfiguration,
    font_family: string,
): { readonly widths: number[]; readonly positions: number[] } {
    const span = scaled_range.maximum - scaled_range.minimum;
    const widths: number[] = [];
    const positions: number[] = [];
    for (let n_ticks = 5; n_ticks <= 10; n_ticks += 1) {
        const { values, labels } = plotly_ticks(scale, scaled_range, n_ticks, font, font_family);
        widths.push(...labels.map((label) => tick_label_pixel_width(label, font, font_family)));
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

/**
 * How far the tick labels of an axis showing a scaled range reach back past the start of its data (left of an x axis,
 * below a y axis), in pixels: the most that any label Plotly may pick reaches from its tick toward the start, at the
 * axis' angle, less its tick's distance from the start along the least length of the data (a lower bound, as for
 * {@link add_labels}). It is 0 if none reaches past the start.
 *
 * @param axis_configuration The configuration of the axis.
 * @param scaled_range The (scaled) range the axis shows.
 * @param options Whether the axis is vertical, the least length of its data in pixels, and the font family of its tick
 * labels.
 * @returns The reach in pixels.
 */
export function tick_labels_reach_before_start(
    axis_configuration: AxisConfiguration,
    scaled_range: Range,
    options: { readonly is_vertical_axis: boolean; readonly least_length: number; readonly font_family: string },
): number {
    const { is_vertical_axis, least_length, font_family } = options;
    if (!axis_configuration.show_ticks) {
        return 0;
    }
    const ticks_font = axis_configuration.ticks_font;
    const { widths, positions } = axis_ticks_candidates(
        axis_configuration.scale,
        scaled_range,
        ticks_font,
        font_family,
    );
    const screen_angle = axis_screen_ticks_angle(axis_configuration.ticks_angle, is_vertical_axis);
    let reach = 0;
    widths.forEach((width, index) => {
        const extent = rotated_label_extent({ width, height: ticks_font.size, screen_angle, is_vertical_axis });
        const reach_toward_start = is_vertical_axis ? extent.after : extent.before;
        reach = Math.max(reach, reach_toward_start - (positions[index] as number) * least_length);
    });
    return reach;
}

/** A point in screen pixels: x to the right, and y down. */
export type ScreenPoint = readonly [number, number];

// How far the baseline of an x tick label is from the axis' line beyond the label's font size, in pixels (measured
// with Plotly 4.1.1).
const PLOTLY_X_TICK_LABELS_BASELINE = 1;

// How far the end of a y tick label is from the axis' line, in pixels: half the line's width (Plotly's
// `labelStandoff`).
const PLOTLY_Y_TICK_LABELS_END = 0.5;

// How far the baseline of a y tick label is below its tick, as a fraction of the label's font size (Plotly's
// `MID_SHIFT`).
const PLOTLY_Y_TICK_LABELS_BASELINE = 0.35;

// The center of the box of a tick label `width` pixels wide and `font_size` tall, drawn at a slanted `screen_angle`
// (not 0, 90 or -90) beside an axis (vertical if `is_vertical_axis`). It is relative to the label's tick on the axis'
// line. Plotly puts a point of the label's baseline at a fixed offset from its tick. This point is the start of the
// text for a positive angle on an x axis, and its end otherwise. Plotly then rotates the label about the point half a
// font above this one.
function slanted_tick_label_center(options: {
    readonly width: number;
    readonly font_size: number;
    readonly screen_angle: number;
    readonly is_vertical_axis: boolean;
}): ScreenPoint {
    const { width, font_size, screen_angle, is_vertical_axis } = options;
    if (screen_angle === -90 || screen_angle === 0 || screen_angle === 90) {
        throw new Error(`internal error: a slanted tick label at ${String(screen_angle)}`); // UNTESTED
    }
    let pivot: ScreenPoint;
    let text_sign: number;
    if (is_vertical_axis) {
        pivot = [-PLOTLY_Y_TICK_LABELS_END, (PLOTLY_Y_TICK_LABELS_BASELINE - 0.5) * font_size];
        text_sign = -1;
    } else {
        pivot = [0, PLOTLY_X_TICK_LABELS_BASELINE + font_size / 2];
        text_sign = screen_angle > 0 ? 1 : -1;
    }
    const half_text = (text_sign * width) / 2;
    return [pivot[0] + half_text * cosd(screen_angle), pivot[1] + half_text * sind(screen_angle)];
}

// The shifts of a second box along the `step` (a unit vector in screen pixels) during which it is closer than the
// `clearance` to a first box. Both boxes are `height` tall and drawn at the same slanted `screen_angle`. The first is
// `first_width` wide around its `first_center`, and the second is `second_width` wide around its `second_center`. The
// shifts form an open interval. This is `null` if the boxes are never that close.
function slanted_boxes_overlap_shifts(options: {
    readonly first_center: ScreenPoint;
    readonly first_width: number;
    readonly second_center: ScreenPoint;
    readonly second_width: number;
    readonly height: number;
    readonly screen_angle: number;
    readonly step: ScreenPoint;
    readonly clearance: number;
}): readonly [number, number] | null {
    const { first_center, second_center, screen_angle, step, clearance } = options;
    const along: ScreenPoint = [cosd(screen_angle), sind(screen_angle)];
    const across: ScreenPoint = [-sind(screen_angle), cosd(screen_angle)];
    const delta: ScreenPoint = [second_center[0] - first_center[0], second_center[1] - first_center[1]];
    let low = -Infinity;
    let high = Infinity;
    for (const [direction, half_size] of [
        [along, (options.first_width + options.second_width) / 2 + clearance],
        [across, options.height + clearance],
    ] as const) {
        const slope = step[0] * direction[0] + step[1] * direction[1];
        if (slope === 0) {
            throw new Error(`internal error: a step along the side of a box at ${String(screen_angle)}`); // UNTESTED
        }
        const position = delta[0] * direction[0] + delta[1] * direction[1];
        const first_end = (-half_size - position) / slope;
        const second_end = (half_size - position) / slope;
        low = Math.max(low, Math.min(first_end, second_end));
        high = Math.min(high, Math.max(first_end, second_end));
    }
    return low < high ? [low, high] : null;
}

/**
 * The shifts of the data of an axis during which a slanted tick label is closer than a clearance to a label beside the
 * start of the data. A shift moves the data away from the label. The label is drawn at the same angle as the tick
 * labels. Its center is relative to the start of the data on the axis' line. Each tick label Plotly may pick is placed
 * along the least length of the data (a lower bound, as for {@link add_labels}).
 *
 * @param axis_configuration The configuration of the axis.
 * @param scaled_range The (scaled) range the axis shows.
 * @param options Whether the axis is vertical, the least length of its data in pixels, the center of the label, its
 * width in pixels, the clearance in pixels, and the font family of the tick labels.
 * @returns The intervals of the shifts (each open), one per tick label which may come that close.
 */
export function slanted_tick_labels_overlap_shifts(
    axis_configuration: AxisConfiguration,
    scaled_range: Range,
    options: {
        readonly is_vertical_axis: boolean;
        readonly least_length: number;
        readonly label_center: ScreenPoint;
        readonly label_width: number;
        readonly clearance: number;
        readonly font_family: string;
    },
): (readonly [number, number])[] {
    const { is_vertical_axis, least_length, label_center, label_width, clearance, font_family } = options;
    const overlap_shifts: (readonly [number, number])[] = [];
    if (axis_configuration.show_ticks) {
        const font_size = axis_configuration.ticks_font.size;
        const screen_angle = axis_screen_ticks_angle(axis_configuration.ticks_angle, is_vertical_axis);
        const step: ScreenPoint = is_vertical_axis ? [0, -1] : [1, 0];
        const { widths, positions } = axis_ticks_candidates(
            axis_configuration.scale,
            scaled_range,
            axis_configuration.ticks_font,
            font_family,
        );
        widths.forEach((width, index) => {
            const tick_distance = (positions[index] as number) * least_length;
            const [center_x, center_y] = slanted_tick_label_center({
                width,
                font_size,
                screen_angle,
                is_vertical_axis,
            });
            const overlap = slanted_boxes_overlap_shifts({
                first_center: label_center,
                first_width: label_width,
                second_center: [center_x + tick_distance * step[0], center_y + tick_distance * step[1]],
                second_width: width,
                height: font_size,
                screen_angle,
                step,
                clearance,
            });
            if (overlap !== null) {
                overlap_shifts.push(overlap);
            }
        });
    }
    return overlap_shifts;
}

/**
 * Grow the `sides_content` to hold a group of labels beside a vertical (left) or horizontal (bottom) axis: each of the
 * `widths` wide, at its position (a fraction of the plot's area, 0 at its bottom or left end), all `height` tall at the
 * `screen_angle`, `gap` pixels from the axis, followed by a title `title_height` tall (0 for none) `standoff` pixels
 * beyond them. A label near an end of the axis may reach past it, into the side next to it, by its reach along the
 * axis less its distance from that end (see {@link SidesContent}). An axis line `line_offset` pixels into the plot
 * takes that much off the labels' depth. Labels on the far side of the plot (right of a vertical axis, or above a
 * horizontal one) grow the `right_names` or the `top_names` instead of the `left` or the `bottom`.
 *
 * @param sides_content The content of the sides of the plot.
 * @param options The width of each label, its position, the labels' height, their screen angle, whether the axis is
 * vertical, the gap from the axis, the title's height (by default 0), the standoff of the title (by default 0), the
 * offset of the axis line (by default 0), and whether the labels are on the far side of the plot (by default, they
 * aren't).
 * @returns How deep the labels reach beyond the plot's edge, without the title.
 */
export function add_labels(
    sides_content: SidesContent,
    options: {
        readonly widths: readonly number[];
        readonly positions: readonly number[];
        readonly height: number;
        readonly screen_angle: number;
        readonly is_vertical_axis: boolean;
        readonly gap: number;
        readonly title_height?: number;
        readonly standoff?: number;
        readonly line_offset?: number;
        readonly is_far_side?: boolean;
    },
): number {
    const { widths, positions, height, screen_angle, is_vertical_axis, gap } = options;
    const title_height = options.title_height ?? 0;
    const standoff = options.standoff ?? 0;
    const line_offset = options.line_offset ?? 0;
    const is_far_side = options.is_far_side ?? false;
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
        if (is_far_side) {
            sides_content.right_names = Math.max(sides_content.right_names, titled_depth);
        } else {
            sides_content.left = Math.max(sides_content.left, titled_depth);
        }
        sides_content.top = Math.max(sides_content.top, before);
        sides_content.bottom = Math.max(sides_content.bottom, after);
    } else {
        if (is_far_side) {
            sides_content.top_names = Math.max(sides_content.top_names, titled_depth);
        } else {
            sides_content.bottom = Math.max(sides_content.bottom, titled_depth);
        }
        sides_content.left = Math.max(sides_content.left, before);
        sides_content.right = Math.max(sides_content.right, after);
    }
    return labels_depth;
}

/**
 * Grow the sides of the `sides_content` to hold markers which extend past the plot's border. A marker of a radius (in
 * pixels) at a fraction (from 0 to 1) of the plot along each axis reaches past a side by its radius less its distance
 * from that side, in the least plot. Without `y_fractions` (e.g., when Plotly stacks the values), the markers may be
 * anywhere along the y axis.
 *
 * @param sides_content The content of the sides of the plot.
 * @param options The fraction of each marker along each axis (if known along the y axis), and its radius in pixels.
 */
export function add_markers(
    sides_content: SidesContent,
    options: {
        readonly x_fractions: readonly number[];
        readonly y_fractions: readonly number[] | null;
        readonly radii: readonly number[];
    },
): void {
    const { x_fractions, y_fractions, radii } = options;
    const least_width = sides_content.least_plot_size.width;
    const least_height = sides_content.least_plot_size.height;
    radii.forEach((radius, index) => {
        const x_fraction = x_fractions[index] as number;
        sides_content.left = Math.max(sides_content.left, radius - x_fraction * least_width);
        sides_content.right = Math.max(sides_content.right, radius - (1 - x_fraction) * least_width);
        const y_fraction = y_fractions === null ? null : (y_fractions[index] as number);
        sides_content.bottom = Math.max(
            sides_content.bottom,
            y_fraction === null ? radius : radius - y_fraction * least_height,
        );
        sides_content.top = Math.max(
            sides_content.top,
            y_fraction === null ? radius : radius - (1 - y_fraction) * least_height,
        );
    });
    count_work(radii.length);
}

/** The default order in a column of the side panel of a categorical legend (see {@link LegendConfiguration}). */
export const CATEGORICAL_LEGEND_ORDER = 1;

// The default order in a column of the side panel of a color bar (see `LegendConfiguration`).
const COLORS_SCALE_ORDER = 2;

/** The default order in a column of the side panel of a legend of sizes (see {@link LegendConfiguration}). */
export const SIZES_LEGEND_ORDER = 3;

// The default height of a color bar, as a fraction of the plot's height.
const COLORS_SCALE_DEFAULT_HEIGHT = 0.5;

// How far down our title label of a legend is from the legend's top, in pixels, to be exactly where Plotly draws its
// own title (measured in Kaleido's renders).
const LEGEND_TITLE_Y_SHIFT = -5;

// The pixels a legend's height (as a fraction of the plot's height) gets beyond its entries. Plotly adds a scroll bar
// when the entries are taller than this height, and converting the fraction back to pixels may round below them.
const LEGEND_HEIGHT_SLACK = 1;

// The number of ticks Plotly aims at on the color bar of the `colors_configuration` (from its length in pixels).
function colors_scale_n_ticks(colors_configuration: ColorsConfiguration, sides_content: SidesContent): number {
    const pixel_length =
        (colors_configuration.legend.height ?? COLORS_SCALE_DEFAULT_HEIGHT) * sides_content.plot_size.height;
    return Math.min(Math.max(pixel_length / PLOTLY_VERTICAL_PIXELS_PER_TICK, 4), 9) + 1;
}

/**
 * The side panel items of a Plotly legend of entries with some labels and a title (if any), as its configuration says.
 * A legend taller than the plot is split into columns (unless its height is configured), with an item per column. Each
 * column but the last is as tall as the plot. Only the first column has the title. Unless its height is configured, or
 * capped at the plot's height, the last column is as tall as its entries. Every column is as wide as the widest label,
 * since the entries of each column are known only when the figure is made (see {@link plotly_figure}).
 *
 * @param options The name of the legend, the labels of its entries, its title (if any), its configuration (if any, else
 * the default one), its order in its column unless configured otherwise, the content of the sides of the plot, and the
 * figure's font family.
 * @returns The items, one per column.
 */
export function legend_side_panel_items(options: {
    readonly legend: string;
    readonly labels: readonly string[];
    readonly title: string | null;
    readonly legend_configuration: LegendConfiguration | null;
    readonly default_order: number;
    readonly sides_content: SidesContent;
    readonly font_family: string;
}): SidePanelItem[] {
    const { legend, labels, title, default_order, sides_content, font_family } = options;
    const legend_configuration = options.legend_configuration ?? new LegendConfiguration();
    const plot_height = sides_content.plot_size.height;
    const n_entries_per_column =
        legend_configuration.height === null
            ? legend_n_entries_per_column(labels.length, title, legend_configuration, plot_height)
            : [labels.length];
    const n_columns = n_entries_per_column.length;
    const first_column = legend_configuration.column;

    return n_entries_per_column.map((n_entries, column_index) => {
        const column_title = column_index === 0 ? title : null;
        let height = 1;
        if (column_index === n_columns - 1) {
            const natural_pixel_height =
                legend_pixel_height(n_entries, column_title, legend_configuration) + LEGEND_HEIGHT_SLACK;
            height = legend_configuration.height ?? Math.min(natural_pixel_height / plot_height, 1);
        }
        return {
            part: {
                width:
                    legend_configuration.width ??
                    legend_pixel_width(labels, column_title, legend_configuration, font_family),
                height,
                column: first_column === null ? null : first_column + column_index,
                order: legend_configuration.order ?? default_order,
                is_continuation: column_index > 0,
            },
            legend,
            color_axis: null,
            title: column_title,
            font: legend_configuration.font,
            title_font: legend_configuration.title_font,
            labels,
            n_entries,
        };
    });
}

// The number of entries in each column of a Plotly legend of `n_entries` and the `title` (if any), with the font sizes
// of the `legend_configuration`, in a plot of `plot_height` pixels. A legend which fits in this height has one column.
// Otherwise each column but the last holds as many entries as fit (at least one), and only the first column has the
// title.
function legend_n_entries_per_column(
    n_entries: number,
    title: string | null,
    legend_configuration: LegendConfiguration,
    plot_height: number,
): number[] {
    const does_fit = (n_column_entries: number, column_title: string | null): boolean =>
        legend_pixel_height(n_column_entries, column_title, legend_configuration) + LEGEND_HEIGHT_SLACK <= plot_height;

    const n_entries_per_column: number[] = [];
    let n_left_entries = n_entries;
    let column_title = title;
    while (n_left_entries > 1 && !does_fit(n_left_entries, column_title)) {
        let n_column_entries = 1;
        while (does_fit(n_column_entries + 1, column_title)) {
            n_column_entries += 1;
        }
        n_entries_per_column.push(n_column_entries);
        n_left_entries -= n_column_entries;
        column_title = null;
    }
    n_entries_per_column.push(n_left_entries);
    return n_entries_per_column;
}

// The side panel item of the color bar of the Plotly `color_axis` of a `colors_configuration`, whose (scaled) values
// are in the `ticks_range`, with the `title` (if any), in the `font_family`.
function colors_scale_side_panel_item(options: {
    readonly color_axis: string;
    readonly colors_configuration: ColorsConfiguration;
    readonly ticks_range: Range;
    readonly title: string | null;
    readonly sides_content: SidesContent;
    readonly font_family: string;
}): SidePanelItem {
    const { color_axis, colors_configuration, ticks_range, title, sides_content, font_family } = options;
    const legend_configuration = colors_configuration.legend;
    const tick_labels = plotly_tick_labels(
        colors_configuration.scale,
        ticks_range,
        colors_scale_n_ticks(colors_configuration, sides_content),
        legend_configuration.font,
        font_family,
    );
    return {
        part: {
            width:
                legend_configuration.width ??
                colors_scale_pixel_width(tick_labels, title, legend_configuration, font_family),
            height: legend_configuration.height ?? COLORS_SCALE_DEFAULT_HEIGHT,
            column: legend_configuration.column,
            order: legend_configuration.order ?? COLORS_SCALE_ORDER,
            is_continuation: false,
        },
        legend: null,
        color_axis,
        title,
        font: legend_configuration.font,
        title_font: legend_configuration.title_font,
        labels: [],
        n_entries: 0,
    };
}

/**
 * Place the legends and color bars of the items in the side panel to the right of the plot, as described in
 * {@link FigureConfiguration}, and add its width to the right of the `sides_content`. This must be called after
 * everything else was added to the layout, and before {@link set_layout_margins}.
 *
 * Plotly can't place a legend at a pixel offset, so a legend is anchored at the plot's right edge, with its entries
 * indented to its column, and a transparent background. Plotly doesn't indent the legend's title, so this is drawn as a
 * text label above the legend's (transparent) title. A color bar is placed at its column by its padding.
 *
 * A legend taller than the plot has an item per column. Each column after the first is a Plotly legend of its own, and
 * {@link plotly_figure} moves the entries of each column to its legend.
 *
 * @param layout The layout.
 * @param figure The configuration of the figure.
 * @param items The items of the side panel.
 * @param options The content of the sides of the plot.
 */
export function place_side_panel(
    layout: PlotlyLayout,
    figure: FigureConfiguration,
    items: readonly SidePanelItem[],
    options: { readonly sides_content: SidesContent },
): void {
    const { sides_content } = options;
    if (items.length === 0) {
        return;
    }

    const { places, width } = pack_side_panel_parts(
        items.map((item) => item.part),
        figure.legends_gap,
        figure.legends_gap / sides_content.plot_size.height,
    );
    // The side panel is beyond the names on the far side of the plot, if any.
    const panel_offset = sides_content.right_names;
    sides_content.right = Math.max(sides_content.right, panel_offset + width);

    const annotations = (layout.annotations ??= []);

    const legend_per_item = add_legends_columns(layout, items);
    items.forEach((item, index) => {
        const place = places[index] as SidePanelPlace;
        const legend_name = legend_per_item[index] as string | null;
        if (legend_name !== null) {
            const legend = layout[legend_name] as PlotlyObject;
            legend.x = 1;
            legend.xanchor = "left";
            legend.y = place.y_top;
            legend.yanchor = "top";
            legend.indentation = panel_offset + place.x_offset;
            legend.bgcolor = NO_COLOR;
            legend.font = plotly_font(item.font);
            legend.maxheight = item.part.height;
            if (item.title !== null) {
                // The transparent title is in the visible label's font, so Plotly sizes the legend for that label.
                legend.title = { text: item.title, font: { ...plotly_font(item.title_font), color: NO_COLOR } };
                annotations.push({
                    text: item.title,
                    showarrow: false,
                    x: 1,
                    xref: "paper",
                    xanchor: "left",
                    xshift: panel_offset + place.x_offset,
                    y: place.y_top,
                    yref: "paper",
                    yanchor: "top",
                    yshift: LEGEND_TITLE_Y_SHIFT,
                    font: plotly_font(item.title_font),
                    align: "left",
                });
            }
        } else {
            const color_axis = layout[item.color_axis as string] as PlotlyObject;
            const colorbar = color_axis.colorbar as PlotlyObject;
            colorbar.x = 1;
            colorbar.xanchor = "left";
            colorbar.xpad = panel_offset + place.x_offset;
            colorbar.y = place.y_top;
            colorbar.yanchor = "top";
            colorbar.ypad = 0;
            colorbar.len = item.part.height;
            colorbar.lenmode = "fraction";
            colorbar.thickness = PLOTLY_COLORS_SCALE_THICKNESS;
        }
    });
}

// The key of a layout's `meta` holding the `SplitLegend` of each Plotly legend split into columns, from
// `add_legends_columns` to `plotly_figure`, which removes it.
const SPLIT_LEGENDS_KEY = "some_graphs_split_legends";

// A legend split into columns: the `labels` of its entries, and the Plotly legend and number of entries of each of its
// `columns`.
interface SplitLegend {
    readonly labels: ReadonlySet<string>;
    readonly columns: [string, number][];
}

// Add a Plotly legend to the `layout` for each column of a legend after its first, numbered after the legends of the
// layout. It has the settings of the legend's first column, without the title. Record the `SplitLegend` of each split
// legend in the layout's `meta`, for `plotly_figure`. Return the Plotly legend of each of the `items` (`null` for a
// color bar).
function add_legends_columns(layout: PlotlyLayout, items: readonly SidePanelItem[]): (string | null)[] {
    let n_legends = n_layout_legends(layout);
    const legend_per_item: (string | null)[] = [];
    const split_legends = new Map<string, SplitLegend>();
    for (const item of items) {
        const legend = item.legend;
        if (legend === null) {
            legend_per_item.push(null);
        } else {
            let column_legend = legend;
            if (item.part.is_continuation) {
                n_legends += 1;
                column_legend = plotly_legend(n_legends);
                const column_settings = { ...(layout[legend] as PlotlyObject) };
                delete column_settings.title;
                layout[column_legend] = column_settings;
            } else {
                split_legends.set(legend, { labels: new Set(item.labels), columns: [] });
            }
            (split_legends.get(legend) as SplitLegend).columns.push([column_legend, item.n_entries]);
            legend_per_item.push(column_legend);
        }
    }

    for (const [legend, split_legend] of split_legends) {
        if (split_legend.columns.length === 1) {
            split_legends.delete(legend);
        }
    }
    if (split_legends.size > 0) {
        layout.meta = { ...(layout.meta as PlotlyObject | undefined), [SPLIT_LEGENDS_KEY]: split_legends };
    }
    return legend_per_item;
}

// The number of the Plotly legends in a `layout`, which are numbered from 1 (see `plotly_legend`).
function n_layout_legends(layout: PlotlyLayout): number {
    let n_legends = 0;
    for (const key of Object.keys(layout)) {
        const legend_digits = /^legend([0-9]*)$/.exec(key)?.[1];
        if (legend_digits !== undefined) {
            n_legends = Math.max(n_legends, legend_digits === "" ? 1 : Number(legend_digits));
        }
    }
    return n_legends;
}

// Move the entries of each legend which is split into columns (see `add_legends_columns`) in the `traces` of the
// `layout` to the Plotly legends of their columns, in the order Plotly shows them. An entry is a trace of the legend
// which is shown in it, and whose name is one of the legend's labels.
function move_legend_entries(
    traces: readonly PlotlyObject[],
    layout: PlotlyLayout,
    split_legends: ReadonlyMap<string, SplitLegend>,
): void {
    for (const [legend, split_legend] of split_legends) {
        const legend_traces = traces.filter((trace) => (trace.legend ?? "legend") === legend);
        const entry_traces = legend_traces.filter(
            (trace) =>
                trace.showlegend !== false && typeof trace.name === "string" && split_legend.labels.has(trace.name),
        );
        if (is_plotly_reversed_legend(legend_traces, layout)) {
            entry_traces.reverse();
        }
        const n_columns_entries = split_legend.columns.reduce((total, [, n_entries]) => total + n_entries, 0);
        if (entry_traces.length !== n_columns_entries) {
            throw new Error(`internal error: the entries of ${legend} don't fill its columns`); // UNTESTED
        }
        let n_moved_entries = 0;
        for (const [column_legend, n_entries] of split_legend.columns) {
            for (const trace of entry_traces.slice(n_moved_entries, n_moved_entries + n_entries)) {
                trace.legend = column_legend;
            }
            n_moved_entries += n_entries;
        }
    }
}

// Whether Plotly shows the entries of a legend of these `traces` (all the traces whose legend it is) in reverse order.
// This is the default `traceorder` of Plotly, which reverses a legend holding a stacked bar, or a line filled to the
// previous one, so its entries are in the order of the stack.
function is_plotly_reversed_legend(traces: readonly PlotlyObject[], layout: PlotlyLayout): boolean {
    const is_stacked_bars = layout.barmode === "stack";
    return traces.some(
        (trace) => (is_stacked_bars && trace.type === "bar") || trace.fill === "tonextx" || trace.fill === "tonexty",
    );
}

/**
 * Set each margin of the `layout` to how far the `sides_content` reaches on that side, plus that side's margin in the
 * configuration of the figure. The names on the far side of the plot count in the right and the top margins, with or
 * without a side panel beyond them. This must be called last, when the `sides_content` is complete.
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
    layout.margin.r = margins.right + Math.ceil(Math.max(sides_content.right, sides_content.right_names));
    const top = Math.max(sides_content.top, sides_content.top_names + sides_content.title_band);
    layout.margin.t = margins.top + Math.ceil(top);
    layout.margin.b = margins.bottom + Math.ceil(sides_content.bottom);
}

// The size of the plot's area in pixels which the configured margins leave in the figure (or in its free size, see
// `free_figure_size`), before the margins grow to hold the content of their sides.
function configured_plot_pixel_size(figure: FigureConfiguration, free_size: PixelSize | null): Size {
    const margins = figure.margins;
    const default_size = free_figure_size(free_size);
    return {
        width: (figure.size.width ?? default_size.width) - margins.left - margins.right,
        height: (figure.size.height ?? default_size.height) - margins.top - margins.bottom,
    };
}

// The size of a figure along the dimensions which its configuration leaves free: the given `free_size`, if any, or
// else Plotly's default size.
function free_figure_size(free_size: PixelSize | null): Size {
    return free_size ?? { width: PLOTLY_DEFAULT_WIDTH, height: PLOTLY_DEFAULT_HEIGHT };
}

/** Pixels which a graph spends along one screen axis, each with what it is (for an error message). */
export type PixelsSpent = readonly (readonly [string, number])[];

/**
 * How a graph sizes its data area. The `overheads` are the pixels which it spends beside its data area along each
 * screen axis, on annotations and dendrograms. They don't depend on the plot's size. The `gaps` are the pixels of the
 * gaps within its data area along each screen axis, between groups of entries or between sub-graphs. They don't depend
 * on the plot's size either. The `least_net_size` is the least size of the net data area: the data area less its
 * `gaps`. The `leading_overheads` are the part of the `overheads` before the data area: left of it (the `width`) and
 * above it (the `height`). The rest are right of it and below it.
 */
export interface DataSizing {
    /** The pixels spent beside the data area, along the width and along the height. */
    readonly overheads: { readonly width: PixelsSpent; readonly height: PixelsSpent };
    /** The pixels of the overheads left of the data area (the width) and above it (the height). */
    readonly leading_overheads: Size;
    /** The pixels of the gaps within the data area, along the width and along the height. */
    readonly gaps: { readonly width: PixelsSpent; readonly height: PixelsSpent };
    /** The least size of the net data area. */
    readonly least_net_size: Size;
}

/**
 * The default sizing of the data area of a graph: no overheads, no gaps, and the configured minimal net data size.
 *
 * @param figure The configuration of the figure.
 * @returns The sizing.
 */
export function default_data_sizing(figure: FigureConfiguration): DataSizing {
    return {
        overheads: { width: [], height: [] },
        leading_overheads: { width: 0, height: 0 },
        gaps: { width: [], height: [] },
        least_net_size: { width: figure.minimal_net_data_size.width, height: figure.minimal_net_data_size.height },
    };
}

/**
 * The total of the pixels spent along an axis.
 *
 * @param spent The pixels spent.
 * @returns The total.
 */
export function spent_pixels(spent: PixelsSpent): number {
    return spent.reduce((total, [, pixels]) => total + pixels, 0);
}

/**
 * The least size of the plot's area of a graph: its overheads, its gaps and its least net data size.
 *
 * @param sizing The sizing of the graph's data area.
 * @returns The size in pixels.
 */
export function least_plot_pixel_size(sizing: DataSizing): Size {
    const { overheads, gaps, least_net_size } = sizing;
    return {
        width: spent_pixels(overheads.width) + spent_pixels(gaps.width) + least_net_size.width,
        height: spent_pixels(overheads.height) + spent_pixels(gaps.height) + least_net_size.height,
    };
}

// The left, right, top and bottom margins of a layout, in whole pixels.
type Margins = readonly [number, number, number, number];

// The most times a layout is built, while its margins don't settle.
const MAX_LAYOUT_PASSES = 4;

/**
 * Validate that the configured data size of a graph (if any) holds the gaps and the least net size of its data area.
 * Unlike a configured size of the figure, this doesn't depend on the margins.
 *
 * @param figure The configuration of the figure.
 * @param sizing The sizing of the graph's data area.
 * @throws {InvalidGraphError} If a configured data size is too small.
 */
export function validate_data_size(figure: FigureConfiguration, sizing: DataSizing): void {
    for (const field of ["width", "height"] as const) {
        const data_length = figure.data_size[field];
        const gaps = sizing.gaps[field];
        const gaps_length = spent_pixels(gaps);
        const least_net_length = sizing.least_net_size[field];
        if (data_length !== null && data_length < gaps_length + least_net_length) {
            throw too_small_error(["configuration", "figure", "data_size", field], {
                length: data_length,
                lines: [],
                spent: gaps,
                net_length: data_length - gaps_length,
                least_net_length,
                field,
            });
        }
    }
}

/**
 * Build the layout of a graph at least twice: first only to find the final margins, then for the plot's size which
 * these margins leave in the figure, which is the layout to use. The `build_layout` takes the size of the figure (as
 * the layout states it, either dimension may be `null`) and the plot's size in pixels. The figure's size is its
 * configured `size`, or the size which holds its configured `data_size` beside the overheads of its data area, or else
 * the `free_size` (or Plotly's default size), grown if needed to fit the least plot's size. A configured size or data
 * size which doesn't fit it is an error. The final layout states every dimension, except one which is of Plotly's
 * default size.
 *
 * The sizes of the final layout are those of its figure. The plot's area is the figure less the final margins. The data
 * area is the plot's area less the overheads. It starts after the leading overheads. Its data uses all of it. The net
 * data area is the data area less the gaps. The minimal figure holds the final margins and the least plot's size.
 *
 * @param figure The configuration of the figure.
 * @param sizing The sizing of the graph's data area.
 * @param free_size The size of the figure along the dimensions which its configuration leaves free, if any.
 * @param build_layout Build the layout of the graph for a size of the figure and of the plot.
 * @returns The final layout, and its sizes.
 * @throws {InvalidGraphError} If a configured size or data size is too small.
 */
export function finalize_layout(
    figure: FigureConfiguration,
    sizing: DataSizing,
    free_size: PixelSize | null,
    build_layout: (size: MaybePixelSize, plot_size: Size) => PlotlyLayout,
): readonly [PlotlyLayout, GraphSizes] {
    validate_data_size(figure, sizing);

    // The first pass only finds the margins, so its plot is at least the least plot.
    const least_plot_size = least_plot_pixel_size(sizing);
    const configured_plot_size = configured_plot_pixel_size(figure, free_size);
    const data_width = figure.data_size.width;
    const data_height = figure.data_size.height;
    const first_plot_size = {
        width:
            data_width === null
                ? Math.max(configured_plot_size.width, least_plot_size.width)
                : spent_pixels(sizing.overheads.width) + data_width,
        height:
            data_height === null
                ? Math.max(configured_plot_size.height, least_plot_size.height)
                : spent_pixels(sizing.overheads.height) + data_height,
    };
    let margins = layout_margins(build_layout(figure.size, first_plot_size));

    // The margins depend a little on the figure's size, which depends on the margins, so the passes repeat until the
    // margins settle (they do at once in practice).
    let [layout, figure_size] = build_fitting_layout(figure, sizing, free_size, margins, build_layout);
    for (let pass = 3; pass <= MAX_LAYOUT_PASSES; pass += 1) {
        const final_margins = layout_margins(layout);
        if (final_margins.every((margin, index) => margin === margins[index])) {
            break;
        }
        margins = final_margins;
        [layout, figure_size] = build_fitting_layout(figure, sizing, free_size, margins, build_layout);
    }
    return [layout, layout_sizes(layout, figure_size, sizing)];
}

// Build the layout of a graph for the size of the figure which fits the `margins`, and give it with this size. The
// figure's size in the layout holds the configured `size`, and the dimensions which are given by the configured
// `data_size` or by the `free_size`.
function build_fitting_layout(
    figure: FigureConfiguration,
    sizing: DataSizing,
    free_size: PixelSize | null,
    margins: Margins,
    build_layout: (size: MaybePixelSize, plot_size: Size) => PlotlyLayout,
): readonly [PlotlyLayout, Size] {
    const [left, right, top, bottom] = margins;
    const figure_size = fitting_figure_size(figure, sizing, free_size, margins);
    const stated_length = (field: "width" | "height") =>
        free_size === null && figure.data_size[field] === null ? figure.size[field] : figure_size[field];
    const size = new MaybePixelSize({ width: stated_length("width"), height: stated_length("height") });
    const layout = build_layout(size, {
        width: figure_size.width - left - right,
        height: figure_size.height - top - bottom,
    });
    return [layout, figure_size];
}

// The sizes of the final `layout` of a graph, whose figure is of the `figure_size`, with the `sizing` of its data area
// (see `finalize_layout`).
function layout_sizes(layout: PlotlyLayout, figure_size: Size, sizing: DataSizing): GraphSizes {
    const [left, right, top, bottom] = layout_margins(layout);
    const plot_width = figure_size.width - left - right;
    const plot_height = figure_size.height - top - bottom;
    const data = {
        left: left + sizing.leading_overheads.width,
        top: top + sizing.leading_overheads.height,
        width: plot_width - spent_pixels(sizing.overheads.width),
        height: plot_height - spent_pixels(sizing.overheads.height),
    };
    const least_plot_size = least_plot_pixel_size(sizing);
    return new GraphSizes({
        figure: { width: figure_size.width, height: figure_size.height },
        plot: { left, top, width: plot_width, height: plot_height },
        data,
        used_data: data,
        net_data: {
            width: data.width - spent_pixels(sizing.gaps.width),
            height: data.height - spent_pixels(sizing.gaps.height),
        },
        minimal: { width: left + right + least_plot_size.width, height: top + bottom + least_plot_size.height },
    });
}

// The left, right, top and bottom margins of a layout.
function layout_margins(layout: PlotlyLayout): Margins {
    return [layout.margin.l, layout.margin.r, layout.margin.t, layout.margin.b];
}

// The size of the figure with the margins: the configured one, or the one which holds the configured data size beside
// the margins and the overheads, or the free one (see `free_figure_size`) grown if needed to fit the least plot's size.
// A configured size which doesn't fit it is an error.
function fitting_figure_size(
    figure: FigureConfiguration,
    sizing: DataSizing,
    free_size: PixelSize | null,
    margins: Margins,
): Size {
    const [left, right, top, bottom] = margins;
    const { overheads, gaps, least_net_size } = sizing;
    const default_size = free_figure_size(free_size);
    return {
        width: fitting_figure_length({
            length: figure.size.width,
            data_length: figure.data_size.width,
            default_length: default_size.width,
            margins: left + right,
            overheads: overheads.width,
            gaps: gaps.width,
            least_net_length: least_net_size.width,
            field: "width",
        }),
        height: fitting_figure_length({
            length: figure.size.height,
            data_length: figure.data_size.height,
            default_length: default_size.height,
            margins: top + bottom,
            overheads: overheads.height,
            gaps: gaps.height,
            least_net_length: least_net_size.height,
            field: "height",
        }),
    };
}

// The length of a figure along one axis: the configured `length`, or the length which holds the configured
// `data_length` beside the `margins` and the `overheads`, or else the `default_length` grown if needed so that the
// `margins`, the `overheads` and the `gaps` leave the `least_net_length`. A configured `length` which doesn't leave it
// is an error about the `field` of the sizes, which lists what takes the space along its axis. A configured
// `data_length` was already validated (see `validate_data_size`).
function fitting_figure_length(options: {
    readonly length: number | null;
    readonly data_length: number | null;
    readonly default_length: number;
    readonly margins: number;
    readonly overheads: PixelsSpent;
    readonly gaps: PixelsSpent;
    readonly least_net_length: number;
    readonly field: "width" | "height";
}): number {
    const { length, data_length, default_length, margins, overheads, gaps, least_net_length, field } = options;
    const overheads_length = spent_pixels(overheads);
    const gaps_length = spent_pixels(gaps);
    if (data_length !== null) {
        return margins + overheads_length + data_length;
    }
    const spent_length = margins + overheads_length + gaps_length;
    if (length === null) {
        return Math.max(default_length, spent_length + least_net_length);
    }
    if (length < spent_length + least_net_length) {
        throw too_small_error(["configuration", "figure", "size", field], {
            length,
            lines: [`margins: ${String(margins)}`],
            spent: [...overheads, ...gaps],
            net_length: length - spent_length,
            least_net_length,
            field,
        });
    }
    return length;
}

// The error of a configured length (at `where`) which leaves a `net_length` less than the `least_net_length`. Its
// message lists the `lines`, then what was `spent` along the axis of the `field`.
function too_small_error(
    where: Where,
    options: {
        readonly length: number;
        readonly lines: readonly string[];
        readonly spent: PixelsSpent;
        readonly net_length: number;
        readonly least_net_length: number;
        readonly field: "width" | "height";
    },
): InvalidGraphError {
    const { length, lines, spent, net_length, least_net_length, field } = options;
    return new InvalidGraphError(
        where,
        [
            `too low ${location(where)}: ${String(length)}`,
            ...lines,
            ...spent.map(([name, pixels]) => `${name}: ${String(pixels)}`),
            `leave a net data ${field} of: ${String(net_length)}`,
            `which is less than: ${String(least_net_length)}`,
        ].join("\n"),
    );
}

// Plotly's configuration of a figure's behavior in a page, as PlotlyBase gives it, without the button of the Plotly
// toolbar which uploads the figure to Plotly Cloud. A double click resets the axes, as the Plotly toolbar's button
// does, rather than alternate with fitting them to the data. A click on an end of an axis opens no box to type the end
// in. The graph's configuration sets an axis' range. In a notebook, the box's Enter also moves the focus into the
// cell's code.
const PLOTLY_CONFIG = {
    doubleClick: "reset",
    editable: false,
    responsive: true,
    scrollZoom: true,
    showAxisRangeEntryBoxes: false,
    showLink: false,
    showSendToCloud: false,
    staticPlot: false,
};

// The empty template of every figure. It is one object, since Plotly draws the whole figure again when a `react` gives
// it another template object, even an equal one.
const PLOTLY_TEMPLATE = { data: {}, layout: {} };

/**
 * The Plotly figure of `traces` and a `layout`. The `null` values (and the empty ones) are purged from them. The figure
 * shares their arrays, and their typed arrays, except for an array which holds an object or a missing value (see
 * {@link MISSING_VALUE}), whose copy is purged too. The figure has the configuration PlotlyBase gives it (without the
 * button which uploads the figure to Plotly Cloud, with a double click which resets the axes, and without the boxes
 * which type the ends of an axis), no frames, and an empty template, since the graph is styled by the layout itself.
 * Every figure has the same template object. The entries of a legend split into columns (by {@link place_side_panel})
 * are moved to the Plotly legends of their columns.
 *
 * @param traces The traces.
 * @param layout The layout.
 * @returns The figure.
 */
export function plotly_figure(traces: readonly PlotlyObject[], layout: PlotlyLayout): PlotlyFigure {
    const data = traces.map(purged_nulls);
    let figure_layout = layout;
    const meta = layout.meta as PlotlyObject | undefined;
    const split_legends = meta?.[SPLIT_LEGENDS_KEY] as ReadonlyMap<string, SplitLegend> | undefined;
    if (meta !== undefined && split_legends !== undefined) {
        move_legend_entries(data, layout, split_legends);
        const other_meta = Object.fromEntries(Object.entries(meta).filter(([key]) => key !== SPLIT_LEGENDS_KEY));
        figure_layout = { ...layout, meta: Object.keys(other_meta).length === 0 ? null : other_meta };
    }
    return {
        data,
        layout: { ...purged_nulls(figure_layout), template: PLOTLY_TEMPLATE },
        config: { ...PLOTLY_CONFIG },
        frames: [],
    };
}

/**
 * The `uid` of a Plotly trace: the hex of a key of what identifies the thing the trace draws. Plotly keeps what the
 * user did to a trace (e.g. hid it by a click on the legend) by its `uid` when the figure is drawn again. So the `uid`
 * stays the same as long as the trace draws the same thing.
 *
 * @param role What the trace draws (e.g. `"Points"` or `"Line"`).
 * @param item The item it draws, if the role has several: a category by its name, or a line, a series or a
 * distribution by its (0-based) index in the graph's data.
 * @param part The part of the item it draws, if the item has several traces (e.g. `"clamped"` or `"outline"`).
 * @returns The `uid`.
 */
export function trace_uid(role: string, item: string | number | null, part: string | null): string {
    const builder = new KeyBuilder();
    builder.string(role);
    if (typeof item === "number") {
        builder.number(item);
    } else {
        builder.string(item);
    }
    builder.string(part);
    return builder.hex();
}

/**
 * A missing value in an array of a Plotly object. Unlike `null`, it isn't purged by {@link plotly_figure}, which makes
 * it `null`. So an array of only missing values stays in the figure (e.g. the coordinates of a trace which is only an
 * entry of a legend).
 */
export const MISSING_VALUE: unique symbol = Symbol("missing");

// An object without its `null` values (and its empty ones: an empty object, or an array of only `null`s), and so the
// objects nested in it, and in its arrays. A missing value in an array becomes `null`. An array which holds no object
// and no missing value is shared, and so is a typed array.
function purged_nulls(object: Readonly<PlotlyObject>): PlotlyObject {
    const purged: PlotlyObject = {};
    for (const [key, value] of Object.entries(object)) {
        const purged_value = purged_value_of(value);
        if (purged_value !== null) {
            purged[key] = purged_value;
        }
    }
    return purged;
}

// A value of a Plotly object without its `null` values (see `purged_nulls`), or `null` if it is empty.
function purged_value_of(value: unknown): unknown {
    if (Array.isArray(value)) {
        const items = value as readonly unknown[];
        let purged_items: readonly unknown[] | null = items;
        if (items.every((item) => item === null)) {
            purged_items = null;
        } else if (items.some((item) => item === MISSING_VALUE || is_plotly_object(item))) {
            purged_items = items.map((item) =>
                item === MISSING_VALUE ? null : is_plotly_object(item) ? purged_nulls(item) : item,
            );
        }
        count_work(items.length);
        return purged_items;
    }
    if (is_plotly_object(value)) {
        const purged = purged_nulls(value);
        return Object.keys(purged).length === 0 ? null : purged;
    }
    return value;
}

/**
 * Whether a value is a Plotly object (rather than an array, a typed array, or a plain value).
 *
 * @param value The value.
 * @returns Whether it is a Plotly object.
 */
export function is_plotly_object(value: unknown): value is PlotlyObject {
    return typeof value === "object" && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value);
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

// The Plotly `labelalias` of a log axis of the `scale`, showing its `ticks_digits` (if any). Each key is the label
// Plotly gives a power of 10 without an SI prefix, with the ticks suffix. It maps to the same power with the digits.
// Powers which the digits can't show (e.g. 0.001 with 2 digits) keep their labels.
function log_axis_ticks_aliases(scale: ScaleConfiguration): Record<string, string> | null {
    const ticks_digits = scale.ticks_digits;
    if (ticks_digits === null) {
        return null;
    }
    const suffix = axis_ticks_suffix(scale) ?? "";
    return Object.fromEntries(
        PLAIN_LOG_TICKS_EXPONENTS.filter((exponent) => exponent >= -ticks_digits).map((exponent) => [
            decimal_text(10 ** exponent, Math.max(0, -exponent)) + suffix,
            decimal_text(10 ** exponent, ticks_digits) + suffix,
        ]),
    );
}

/**
 * Scale sizes values by the configuration of sizes, to pixel sizes. The mask (if any) marks the shown entities. The
 * hidden ones are left out of the implicit range of the sizes unless the scale `include_hidden` is set.
 *
 * @param sizes_configuration The configuration of the sizes.
 * @param values The sizes values, if any.
 * @param mask The mask of the entities, if any.
 * @returns The pixel size of each value, if there are values.
 */
export function scale_size_values(
    sizes_configuration: SizesConfiguration,
    values: ArrayLike<number> | null,
    mask: readonly boolean[] | null,
): number[] | null {
    if (values === null) {
        return null;
    }
    const sizes_mapping = new SizesMapping(sizes_configuration, values, mask);
    return scale_axis_values(sizes_configuration.scale, values).map((scaled_value) =>
        sizes_mapping.pixel_size(scaled_value),
    );
}

// How the scaled values of sizes map to pixel sizes, for a specific sizes data: the scaled ends of the range of the
// values, whether all the values are the same, and whether some were clamped to the explicit `minimum` or `maximum` of
// the scale.
class SizesMapping {
    readonly sizes_configuration: SizesConfiguration;
    readonly scaled_minimum_value: number;
    readonly scaled_maximum_value: number;
    readonly is_single_value: boolean;
    readonly is_minimum_clamped: boolean;
    readonly is_maximum_clamped: boolean;

    // The mapping of the sizes `values` by the `sizes_configuration`, whose `mask` (if any) marks the shown entities.
    constructor(sizes_configuration: SizesConfiguration, values: ArrayLike<number>, mask: readonly boolean[] | null) {
        const scale = sizes_configuration.scale;
        const all_values = Array.from(values);
        const ranged_values = range_values(scale, all_values, mask);

        let minimum_value: number;
        if (scale.minimum === null) {
            minimum_value = ranged_values.reduce((minimum, value) => Math.min(minimum, value));
            this.is_minimum_clamped = false;
        } else {
            minimum_value = scale.minimum;
            this.is_minimum_clamped = all_values.some((value) => value < minimum_value);
        }

        let maximum_value: number;
        if (scale.maximum === null) {
            maximum_value = ranged_values.reduce((maximum, value) => Math.max(maximum, value));
            this.is_maximum_clamped = false;
        } else {
            maximum_value = scale.maximum;
            this.is_maximum_clamped = all_values.some((value) => value > maximum_value);
        }

        this.is_single_value = maximum_value === minimum_value;
        if (this.is_single_value) {
            maximum_value += 1;
        }

        this.sizes_configuration = sizes_configuration;
        this.scaled_minimum_value = scale_axis_value(scale, minimum_value, false);
        this.scaled_maximum_value = scale_axis_value(scale, maximum_value, false);
    }

    // The pixel size of a scaled value of sizes.
    pixel_size(scaled_value: number): number {
        const sizes_configuration = this.sizes_configuration;
        return (
            sizes_configuration.smallest +
            (sizes_configuration.span * (scaled_value - this.scaled_minimum_value)) /
                (this.scaled_maximum_value - this.scaled_minimum_value)
        );
    }
}

/** An entry of the legend of sizes (see {@link sizes_legend_entries}). */
export interface SizesLegendEntry {
    /** The size of the entry's symbol, in pixels. */
    readonly pixel_size: number;
    /** The label of the entry. */
    readonly label: string;
}

// The least difference in pixels between the sizes of consecutive entries of the legend of sizes.
const SIZES_LEGEND_MINIMAL_PIXELS_GAP = 1;

// The most entries in the legend of sizes (not counting the ends added for clamped values).
const SIZES_LEGEND_MAXIMAL_ENTRIES = 6;

// The least entries in the legend of sizes, unless even the next finer candidate has sizes too close.
const SIZES_LEGEND_MINIMAL_ENTRIES = 3;

// How far past the ends of its (log) range the legend of sizes of a `Log10Base` scale may have an entry.
const SIZES_LEGEND_LOG_SLACK = 1e-9;

/**
 * The entries of the legend of the sizes values, as mapped by the configuration of sizes (see
 * {@link scale_size_values}). Each is drawn with a symbol of its pixel size, labeled the way the ticks of an axis with
 * the same scale are: the value for a linear or a `Log10Base` scale, and the log value (the power) for a `Log2Base`
 * scale.
 *
 * The entries are "nice" values, chosen the way ticks are. For a linear scale these are multiples of a step of 1, 2 or
 * 5 times a power of 10. For a `Log10Base` scale these are the digits, or 1, 2 and 5, or the powers of 10 (or of 100
 * etc.). If the range is too small for these, it uses linear steps instead. For a `Log2Base` scale, these are linear
 * steps of the log values. This uses the finest step whose entries are at least 1 pixel apart, with no more than 6
 * entries. If that gives fewer than 3 entries, it uses the next finer step instead, if its entries are at least 1 pixel
 * apart (it has at most 8 entries). If fewer than 2 such values fit in the range, the entries are the ends of the
 * range. If all the values are the same, there is a single entry.
 *
 * If a value was clamped to the `minimum` (or `maximum`) of the scale, the end of the legend is at that value, prefixed
 * by a less-than-or-equal sign (or a greater-than-or-equal sign). It replaces the nearest entry if that is less than 1
 * pixel away, and is added to the entries otherwise.
 *
 * @param sizes_configuration The configuration of the sizes.
 * @param values The sizes values.
 * @param mask The mask of the entities, if any.
 * @returns The entries, in increasing order of size.
 */
export function sizes_legend_entries(
    sizes_configuration: SizesConfiguration,
    values: ArrayLike<number>,
    mask: readonly boolean[] | null,
): SizesLegendEntry[] {
    const sizes_mapping = new SizesMapping(sizes_configuration, values, mask);
    const scale = sizes_configuration.scale;
    const scaled_minimum = sizes_mapping.scaled_minimum_value;
    const scaled_maximum = sizes_mapping.scaled_maximum_value;

    if (sizes_mapping.is_single_value) {
        const places = single_value_places(legend_value(scale, scaled_minimum));
        return [sizes_legend_entry(sizes_mapping, scaled_minimum, places)];
    }

    // Each candidate has at least 2 entries. A decade holds at least 2 of the 1, 2 and 5 times the powers of 10.
    const candidates = sizes_legend_candidates(sizes_mapping);
    let chosen_index: number | null = null;
    for (const [index, candidate] of candidates.entries()) {
        if (candidate.length <= SIZES_LEGEND_MAXIMAL_ENTRIES && is_sizes_legend_distinct(sizes_mapping, candidate)) {
            chosen_index = index;
            break;
        }
    }

    // Too few entries say little about the range, so the next finer candidate is used instead, if its sizes are
    // distinct. It has at most 8 entries, so it isn't held to the maximal number of entries.
    if (
        chosen_index !== null &&
        chosen_index > 0 &&
        (candidates[chosen_index] as ScaledTick[]).length < SIZES_LEGEND_MINIMAL_ENTRIES &&
        is_sizes_legend_distinct(sizes_mapping, candidates[chosen_index - 1] as ScaledTick[])
    ) {
        chosen_index -= 1;
    }

    let chosen: readonly ScaledTick[];
    if (chosen_index === null) {
        // Too few nice values fit in the range, so show its ends, rounded to the decimal place of their difference.
        const difference = legend_value(scale, scaled_maximum) - legend_value(scale, scaled_minimum);
        const places = Math.max(0, -Math.floor(Math.log10(difference)));
        chosen = [
            [scaled_minimum, places],
            [scaled_maximum, places],
        ];
    } else {
        chosen = candidates[chosen_index] as ScaledTick[];
    }

    const entries = chosen.map(([scaled_value, places]) => sizes_legend_entry(sizes_mapping, scaled_value, places));
    if (sizes_mapping.is_minimum_clamped) {
        clamp_sizes_legend_end(entries, {
            sizes_mapping,
            scaled_value: scaled_minimum,
            places: (chosen[0] as ScaledTick)[1],
            prefix: "\u2264 ",
            is_first: true,
        });
    }
    if (sizes_mapping.is_maximum_clamped) {
        clamp_sizes_legend_end(entries, {
            sizes_mapping,
            scaled_value: scaled_maximum,
            places: (chosen[chosen.length - 1] as ScaledTick)[1],
            prefix: "\u2265 ",
            is_first: false,
        });
    }
    return entries;
}

// Whether the sizes of the entries of a `candidate` of the legend of sizes are distinct: each is at least 1 pixel more
// than the previous one.
function is_sizes_legend_distinct(sizes_mapping: SizesMapping, candidate: readonly ScaledTick[]): boolean {
    const pixel_sizes = candidate.map(([scaled_value]) => sizes_mapping.pixel_size(scaled_value));
    return pixel_sizes.every(
        (pixel_size, index) =>
            index === 0 || pixel_size - (pixel_sizes[index - 1] as number) >= SIZES_LEGEND_MINIMAL_PIXELS_GAP,
    );
}

// The candidate entries of the legend of sizes, from the finest to the coarsest. Each is the scaled values of the
// entries, and the number of decimal places to show for each.
function sizes_legend_candidates(sizes_mapping: SizesMapping): ScaledTick[][] {
    const scaled_minimum = sizes_mapping.scaled_minimum_value;
    const scaled_maximum = sizes_mapping.scaled_maximum_value;
    if (sizes_mapping.sizes_configuration.scale.log_base === "Log10Base") {
        // Within less than a decade, linear steps of the real values are nicer (as Plotly does for its log axes).
        if (scaled_maximum - scaled_minimum >= 1) {
            // A tiny slack keeps the powers of 10 at the ends, whose logs may be off by an ulp.
            return log10_candidates(scaled_minimum - SIZES_LEGEND_LOG_SLACK, scaled_maximum + SIZES_LEGEND_LOG_SLACK);
        }
        return linear_candidates_of(10 ** scaled_minimum, 10 ** scaled_maximum).map((candidate) =>
            candidate.map(([value, places]) => [Math.log10(value), places] as const),
        );
    }
    // Linear steps of the scaled values: the values themselves, or the log values of a `Log2Base` scale.
    return linear_candidates_of(scaled_minimum, scaled_maximum);
}

// The relative precision of a float32.
const FLOAT32_EPSILON = 2 ** -23;

// Candidates of multiples of steps of 1, 2 or 5 times a power of 10, in a range, from the finest to the coarsest (until
// there are less than 2 multiples in the range).
function linear_candidates_of(minimum_value: number, maximum_value: number): ScaledTick[][] {
    const candidates: ScaledTick[][] = [];
    for (let power = Math.floor(Math.log10(maximum_value - minimum_value)) - 3; ; power += 1) {
        for (const multiplier of [1, 2, 5]) {
            const step = multiplier * 10 ** power;
            // The values are float32, so a multiple within their precision counts as in the range.
            const first_index = Math.ceil((minimum_value - Math.abs(minimum_value) * FLOAT32_EPSILON) / step);
            const last_index = Math.floor((maximum_value + Math.abs(maximum_value) * FLOAT32_EPSILON) / step);
            if (last_index - first_index + 1 < 2) {
                return candidates;
            }
            const places = Math.max(0, -power);
            const candidate: ScaledTick[] = [];
            for (let index = first_index; index <= last_index; index += 1) {
                candidate.push([index * step, places]);
            }
            candidates.push(candidate);
        }
    }
}

// The SI suffixes for the powers of 1000, as Plotly log axes use them (with `exponentformat = "SI"`).
const SI_SUFFIXES = ["k", "M", "G", "T", "P", "E"] as const;

// The SI suffixes for the powers of 1000, as Plotly linear axes use them, up to 10^12. Their default `exponentformat`
// is "B", which writes "B" for 10^9. Beyond 10^14 they write powers of 10 instead.
const LINEAR_SI_SUFFIXES = ["k", "M", "B", "T"] as const;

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

// A "nice" scaled value of a scale (a tick), and the number of decimal places to show its value with.
type ScaledTick = readonly [number, number];

// Candidates of "nice" values of a `Log10Base` scale (the digits, then 1, 2 and 5, then the powers of 10, then of 100,
// etc.) in a range of log values, from the finest to the coarsest (until there are less than 2 values in the range).
function log10_candidates(scaled_minimum: number, scaled_maximum: number): ScaledTick[][] {
    const candidates: ScaledTick[][] = [];
    const first_power = Math.floor(scaled_minimum);
    const last_power = Math.ceil(scaled_maximum);
    const is_in_range = (value: number) => scaled_minimum <= value && value <= scaled_maximum;

    for (const multipliers of [
        [1, 2, 3, 4, 5, 6, 7, 8, 9],
        [1, 2, 5],
    ]) {
        const candidate: ScaledTick[] = [];
        for (let power = first_power; power <= last_power; power += 1) {
            for (const multiplier of multipliers) {
                const value = Math.log10(multiplier) + power;
                if (is_in_range(value)) {
                    candidate.push([value, Math.max(0, -power)]);
                }
            }
        }
        candidates.push(candidate);
    }

    for (let powers_step = 1; ; powers_step += 1) {
        const candidate: ScaledTick[] = [];
        for (let power = first_power; power <= last_power; power += 1) {
            if (power % powers_step === 0 && is_in_range(power)) {
                candidate.push([power, Math.max(0, -power)]);
            }
        }
        if (candidate.length < 2) {
            return candidates;
        }
        candidates.push(candidate);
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
    return fewest_places(value, value === 0 ? 0 : Math.max(0, 2 - Math.floor(Math.log10(Math.abs(value)))));
}

// The fewest decimal places, up to `places`, which show a `value` as rounding it to `places` would. These are the
// `places` less the trailing zeros of the rounded value.
function fewest_places(value: number, places: number): number {
    let fewest = places;
    while (fewest > 0 && rounded(value, fewest - 1) === rounded(value, fewest)) {
        fewest -= 1;
    }
    return fewest;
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

// The value shown for a scaled value of sizes: the real value for a linear or a `Log10Base` scale, and the log value
// for a `Log2Base` scale, the same as the ticks of an axis with the same scale.
function legend_value(scale: ScaleConfiguration, scaled_value: number): number {
    return scale.log_base === "Log10Base" ? 10 ** scaled_value : scaled_value;
}

// The entry of the legend of sizes of a scaled value, whose label shows a number of decimal `places`.
function sizes_legend_entry(sizes_mapping: SizesMapping, scaled_value: number, places: number): SizesLegendEntry {
    const scale = sizes_mapping.sizes_configuration.scale;
    return {
        pixel_size: sizes_mapping.pixel_size(scaled_value),
        label: scale_value_label(scale, legend_value(scale, scaled_value), places),
    };
}

// Make an end of the legend of sizes (the 1st entry if `is_first`, the last otherwise) be at a clamped value, with a
// `prefix`. If the nearest entry is too close to it, it is replaced. Otherwise, the end is added next to it.
function clamp_sizes_legend_end(
    entries: SizesLegendEntry[],
    options: {
        readonly sizes_mapping: SizesMapping;
        readonly scaled_value: number;
        readonly places: number;
        readonly prefix: string;
        readonly is_first: boolean;
    },
): void {
    const { sizes_mapping, scaled_value, places, prefix, is_first } = options;
    const nearest_index = is_first ? 0 : entries.length - 1;
    const entry = sizes_legend_entry(sizes_mapping, scaled_value, places);
    const end_entry = { pixel_size: entry.pixel_size, label: prefix + entry.label };

    if (
        Math.abs((entries[nearest_index] as SizesLegendEntry).pixel_size - end_entry.pixel_size) <
        SIZES_LEGEND_MINIMAL_PIXELS_GAP
    ) {
        entries[nearest_index] = end_entry;
    } else if (is_first) {
        entries.unshift(end_entry);
    } else {
        entries.push(end_entry);
    }
}

/**
 * The Plotly `dash` of a line of a style, or `null` for a solid line.
 *
 * @param line_style The style of the line.
 * @returns The Plotly `dash`, if any.
 */
export function plotly_line_dash(line_style: LineStyle): string | null {
    switch (line_style) {
        case "SolidLine":
            return null;
        case "DashLine":
            return "dash";
        case "DotLine":
            return "dot";
        case "DashDotLine":
            return "dashdot";
    }
}

// How many spans of a range the far range extends past each of its ends.
const FAR_RANGE_SPANS = 1000;

/**
 * How many spans of a range the far range of a trace extends past each of its ends. Plotly moves the points of a trace
 * line which are more than 20 plot sizes off the plot, which skews a fill down to them, and the plot shows at least
 * the range.
 */
export const FAR_TRACE_RANGE_SPANS = 10;

// The largest exponent of a far range on a Plotly log axis, whose values are given as 10 to the exponent.
const FAR_RANGE_LOG10_EXPONENT = 37;

/**
 * The `range` extended far past both its ends by a number of spans, so shapes (or traces) reaching them still reach
 * the plot's edges when Plotly widens the axis or the user zooms out. On a Plotly log axis (of the `scale`) it is
 * clamped to the exponents a `Float32` can hold, even if the `range` itself reaches past them.
 *
 * @param range The range.
 * @param scale The configuration of the scale of the axis.
 * @param options How many spans of the range it extends past each of its ends (by default, 1000), and whether a
 * `Log10Base` axis is a Plotly log axis (by default, it is).
 * @returns The far range.
 */
export function far_range(
    range: Range,
    scale: ScaleConfiguration,
    options: { readonly spans?: number; readonly is_plotly_log?: boolean } = {},
): Range {
    const spans = options.spans ?? FAR_RANGE_SPANS;
    const span = range.maximum - range.minimum;
    const minimum = range.minimum - spans * span;
    const maximum = range.maximum + spans * span;
    if (!(options.is_plotly_log ?? true) || scale.log_base !== "Log10Base") {
        return { minimum, maximum };
    }
    const clamped = (exponent: number): number =>
        Math.min(Math.max(exponent, -FAR_RANGE_LOG10_EXPONENT), FAR_RANGE_LOG10_EXPONENT);
    return { minimum: clamped(minimum), maximum: clamped(maximum) };
}

/**
 * Push the shapes of vertical bands, whose offsets are values of the X axis. A band whose offset is given (by the data
 * or the configuration) is a line across the whole plot, if it has a style. The low band may fill the plot left of
 * its line, the high band right of its line, and the middle band between the low and the high lines. The fills reach
 * far past the `scaled_values_range`, so they reach the plot's edges even if the axis is widened. The shapes are in
 * the layout rather than in the traces, so the fills can be below the traces.
 *
 * A graph of sub-graphs pushes the bands once per sub-graph, across its own axis (the `cross_ref`), so they don't
 * stretch across the gaps between the sub-graphs.
 *
 * @param shapes The shapes of the layout.
 * @param axis_configuration The configuration of the X axis.
 * @param scaled_values_range The (scaled) range of the values of the X axis.
 * @param bands_data The data of the bands.
 * @param bands_configuration The configuration of the bands.
 * @param options Where the bands are, and how their offsets are scaled (see {@link StraightBandsOptions}).
 */
export function push_vertical_bands_shapes(
    shapes: PlotlyObject[],
    axis_configuration: AxisConfiguration,
    scaled_values_range: Range,
    bands_data: BandsData,
    bands_configuration: BandsConfiguration,
    options: StraightBandsOptions = {},
): void {
    push_straight_bands_shapes(shapes, {
        ...options,
        values_letter: "x",
        axis_configuration,
        scaled_values_range,
        bands_data,
        bands_configuration,
    });
}

/**
 * Where vertical or horizontal bands are, and how their offsets are scaled (see {@link push_vertical_bands_shapes}).
 */
export interface StraightBandsOptions {
    /** The short name of the Plotly axis of the offsets (see {@link plotly_axis}), by default `x` or `y`. */
    readonly values_ref?: string;
    /** The Plotly reference of what the bands stretch across, by default the whole other axis (e.g. `y domain`). */
    readonly cross_ref?: string;
    /** The factor of the scaled offsets (by default, 1), e.g. the number of values when the offsets are fractions. */
    readonly bands_scale?: number;
    /** Whether a `Log10Base` axis of the offsets is a Plotly log axis (by default, it is). */
    readonly is_plotly_log?: boolean;
}

/**
 * Push the shapes of horizontal bands, whose offsets are values of the Y axis (see
 * {@link push_vertical_bands_shapes}). The low band may fill the plot below its line, and the high band above it.
 *
 * @param shapes The shapes of the layout.
 * @param axis_configuration The configuration of the Y axis.
 * @param scaled_values_range The (scaled) range of the values of the Y axis.
 * @param bands_data The data of the bands.
 * @param bands_configuration The configuration of the bands.
 * @param options Where the bands are, and how their offsets are scaled (see {@link StraightBandsOptions}).
 */
export function push_horizontal_bands_shapes(
    shapes: PlotlyObject[],
    axis_configuration: AxisConfiguration,
    scaled_values_range: Range,
    bands_data: BandsData,
    bands_configuration: BandsConfiguration,
    options: StraightBandsOptions = {},
): void {
    push_straight_bands_shapes(shapes, {
        ...options,
        values_letter: "y",
        axis_configuration,
        scaled_values_range,
        bands_data,
        bands_configuration,
    });
}

// Push the shapes of bands whose offsets are values of the `values_letter` axis (`x` for vertical bands, `y` for
// horizontal ones), which stretch across the other axis.
function push_straight_bands_shapes(
    shapes: PlotlyObject[],
    options: StraightBandsOptions & {
        readonly values_letter: "x" | "y";
        readonly axis_configuration: AxisConfiguration;
        readonly scaled_values_range: Range;
        readonly bands_data: BandsData;
        readonly bands_configuration: BandsConfiguration;
    },
): void {
    const { values_letter, axis_configuration, scaled_values_range, bands_data, bands_configuration } = options;
    const scale = axis_configuration.scale;
    const cross_letter = values_letter === "x" ? "y" : "x";
    const values_ref = options.values_ref ?? values_letter;
    const cross_ref = options.cross_ref ?? `${cross_letter} domain`;
    const bands_scale = options.bands_scale ?? 1;
    const is_plotly_log = options.is_plotly_log ?? true;
    // The coordinates of a shape from a `low` to a `high` scaled value, across the other axis.
    const coordinates = (low: number, high: number): PlotlyObject => ({
        [`${values_letter}0`]: plotly_axis_value(scale, low, is_plotly_log),
        [`${values_letter}1`]: plotly_axis_value(scale, high, is_plotly_log),
        [`${values_letter}ref`]: values_ref,
        [`${cross_letter}0`]: 0,
        [`${cross_letter}1`]: 1,
        [`${cross_letter}ref`]: cross_ref,
    });
    const scaled_offset = (offset: number | null): number | null =>
        offset === null ? null : scale_axis_value(scale, offset) * bands_scale;

    const far_scaled_values_range = far_range(scaled_values_range, scale, { is_plotly_log });
    const { low, middle, high } = bands_configuration;
    const scaled_low_offset = scaled_offset(bands_data.low_offset ?? low.offset);
    const scaled_middle_offset = scaled_offset(bands_data.middle_offset ?? middle.offset);
    const scaled_high_offset = scaled_offset(bands_data.high_offset ?? high.offset);

    for (const [band_configuration, scaled_band_offset] of [
        [low, scaled_low_offset],
        [middle, scaled_middle_offset],
        [high, scaled_high_offset],
    ] as const) {
        if (scaled_band_offset !== null) {
            push_band_line_shape(shapes, band_configuration, coordinates(scaled_band_offset, scaled_band_offset));
        }
    }

    if (scaled_low_offset !== null && low.line.is_filled) {
        shapes.push(band_fill_shape("rect", low, coordinates(far_scaled_values_range.minimum, scaled_low_offset)));
    }
    if (scaled_low_offset !== null && scaled_high_offset !== null && middle.line.is_filled) {
        shapes.push(band_fill_shape("rect", middle, coordinates(scaled_low_offset, scaled_high_offset)));
    }
    if (scaled_high_offset !== null && high.line.is_filled) {
        shapes.push(band_fill_shape("rect", high, coordinates(scaled_high_offset, far_scaled_values_range.maximum)));
    }
}

// Push the shape of the line of a band at its `coordinates`, if its line has a style.
function push_band_line_shape(
    shapes: PlotlyObject[],
    band_configuration: BandConfiguration,
    coordinates: PlotlyObject,
): void {
    const line = band_configuration.line;
    if (line.style !== null) {
        shapes.push({
            type: "line",
            line: { color: line.color, width: line.width, dash: plotly_line_dash(line.style) },
            ...coordinates,
        });
    }
}

// The shape of the fill of a band of a `type` (`rect` or `path`) at its `coordinates`, below the traces.
function band_fill_shape(
    type: "rect" | "path",
    band_configuration: BandConfiguration,
    coordinates: PlotlyObject,
): PlotlyObject {
    return {
        type,
        layer: "below",
        fillcolor: band_fill_color(band_configuration.line.color),
        line: { width: 0 },
        ...coordinates,
    };
}

// A side or a corner of the plot, where the line of a diagonal band enters or leaves it.
type Side = "Left" | "BottomLeft" | "Bottom" | "Right" | "TopRight" | "Top";

// A point in the scaled values of the axes.
interface ScaledPoint {
    readonly x: number;
    readonly y: number;
}

// Where the line of a diagonal band enters or leaves the plot: the point, and the side it is on.
interface BandPoint {
    readonly point: ScaledPoint;
    readonly side: Side;
}

// Where the line of a diagonal band enters the plot, and where it leaves it.
type BandPoints = readonly [BandPoint, BandPoint];

/**
 * Push the shapes of diagonal bands, whose offsets are along the diagonal of the plot (where X = Y). A band whose
 * offset is given (by the data or the configuration) is a line where Y = X + offset (in the scaled values), if it has
 * a style. The low band may fill the plot below and right of its line, the high band above and left of its line, and
 * the middle band between the low and the high lines. The lines and fills reach far past the `x_scaled_values_range`
 * and the `y_scaled_values_range`, so they reach the plot's edges even if the axes are widened. Both axes have the
 * same scale.
 *
 * @param shapes The shapes of the layout.
 * @param axis_configuration The configuration of the axes.
 * @param x_scaled_values_range The (scaled) range of the values of the X axis.
 * @param y_scaled_values_range The (scaled) range of the values of the Y axis.
 * @param bands_data The data of the bands.
 * @param bands_configuration The configuration of the bands.
 */
export function push_diagonal_bands_shapes(
    shapes: PlotlyObject[],
    axis_configuration: AxisConfiguration,
    x_scaled_values_range: Range,
    y_scaled_values_range: Range,
    bands_data: BandsData,
    bands_configuration: BandsConfiguration,
): void {
    const scale = axis_configuration.scale;
    const far_x_scaled_values_range = far_range(x_scaled_values_range, scale);
    const far_y_scaled_values_range = far_range(y_scaled_values_range, scale);
    const { low, middle, high } = bands_configuration;
    const band_points = (data_offset: number | null, band_configuration: BandConfiguration): BandPoints | null =>
        push_diagonal_bands_line(shapes, {
            scale,
            x_scaled_values_range: far_x_scaled_values_range,
            y_scaled_values_range: far_y_scaled_values_range,
            offset: data_offset ?? band_configuration.offset,
            band_configuration,
        });

    const low_band_points = band_points(bands_data.low_offset, low);
    band_points(bands_data.middle_offset, middle);
    const high_band_points = band_points(bands_data.high_offset, high);
    const path_parts = (): PathParts => new PathParts(scale, far_x_scaled_values_range, far_y_scaled_values_range);

    if (low_band_points !== null && low.line.is_filled) {
        shapes.push(band_fill_shape("path", low, diagonal_bands_low_fill(path_parts(), low_band_points)));
    }
    if (low_band_points !== null && high_band_points !== null && middle.line.is_filled) {
        shapes.push(
            band_fill_shape(
                "path",
                middle,
                diagonal_bands_middle_fill(path_parts(), low_band_points, high_band_points),
            ),
        );
    }
    if (high_band_points !== null && high.line.is_filled) {
        shapes.push(band_fill_shape("path", high, diagonal_bands_high_fill(path_parts(), high_band_points)));
    }
}

// Push the shape of the line of a diagonal band at an `offset` (if any), within the scaled values ranges. Return where
// the line enters and leaves them, if it does.
function push_diagonal_bands_line(
    shapes: PlotlyObject[],
    options: {
        readonly scale: ScaleConfiguration;
        readonly x_scaled_values_range: Range;
        readonly y_scaled_values_range: Range;
        readonly offset: number | null;
        readonly band_configuration: BandConfiguration;
    },
): BandPoints | null {
    const { scale, x_scaled_values_range, y_scaled_values_range, offset, band_configuration } = options;
    if (offset === null) {
        return null;
    }
    const scaled_offset = scale_axis_offset(scale, offset);
    const start_point = start_diagonal_band_point(x_scaled_values_range, y_scaled_values_range, scaled_offset);
    const end_point = end_diagonal_band_point(x_scaled_values_range, y_scaled_values_range, scaled_offset);
    if (start_point === null || end_point === null) {
        return null;
    }
    push_band_line_shape(shapes, band_configuration, {
        x0: plotly_axis_value(scale, start_point.point.x),
        x1: plotly_axis_value(scale, end_point.point.x),
        xref: "x",
        y0: plotly_axis_value(scale, start_point.point.y),
        y1: plotly_axis_value(scale, end_point.point.y),
        yref: "y",
    });
    return [start_point, end_point];
}

// Where the line of a diagonal band at a `scaled_offset` enters the scaled values ranges: at the bottom, the left, or
// their corner.
function start_diagonal_band_point(
    x_scaled_values_range: Range,
    y_scaled_values_range: Range,
    scaled_offset: number,
): BandPoint | null {
    const bottom = { x: y_scaled_values_range.minimum - scaled_offset, y: y_scaled_values_range.minimum };
    const left = { x: x_scaled_values_range.minimum, y: x_scaled_values_range.minimum + scaled_offset };
    const is_bottom_in_bounds = is_in_bounds(x_scaled_values_range, y_scaled_values_range, bottom);
    const is_left_in_bounds = is_in_bounds(x_scaled_values_range, y_scaled_values_range, left);
    if (is_bottom_in_bounds) {
        return { point: bottom, side: is_left_in_bounds ? "BottomLeft" : "Bottom" };
    } else if (is_left_in_bounds) {
        return { point: left, side: "Left" };
    } else {
        return null;
    }
}

// Where the line of a diagonal band at a `scaled_offset` leaves the scaled values ranges: at the top, the right, or
// their corner.
function end_diagonal_band_point(
    x_scaled_values_range: Range,
    y_scaled_values_range: Range,
    scaled_offset: number,
): BandPoint | null {
    const top = { x: y_scaled_values_range.maximum - scaled_offset, y: y_scaled_values_range.maximum };
    const right = { x: x_scaled_values_range.maximum, y: x_scaled_values_range.maximum + scaled_offset };
    const is_top_in_bounds = is_in_bounds(x_scaled_values_range, y_scaled_values_range, top);
    const is_right_in_bounds = is_in_bounds(x_scaled_values_range, y_scaled_values_range, right);
    if (is_top_in_bounds) {
        return { point: top, side: is_right_in_bounds ? "TopRight" : "Top" };
    } else if (is_right_in_bounds) {
        return { point: right, side: "Right" };
    } else {
        return null;
    }
}

// The distance of a diagonal band from the X = Y line, in scaled values, for an `offset` in the data's units. On a log
// scale the offset is a fold, which a `percent` scale doesn't change, so it's just its log. On a linear scale it's
// scaled by 100 for a `percent` scale, as values are. Unlike a value, it isn't clamped, and has no log regularization.
function scale_axis_offset(scale: ScaleConfiguration, offset: number): number {
    switch (scale.log_base) {
        case "Log10Base":
            return Math.log10(offset);
        case "Log2Base":
            return Math.log2(offset);
        case null:
            return scale.percent ? offset * 100 : offset;
    }
}

// Whether a `point` is within the scaled values ranges.
function is_in_bounds(x_scaled_values_range: Range, y_scaled_values_range: Range, point: ScaledPoint): boolean {
    return (
        x_scaled_values_range.minimum <= point.x &&
        point.x <= x_scaled_values_range.maximum &&
        y_scaled_values_range.minimum <= point.y &&
        point.y <= y_scaled_values_range.maximum
    );
}

// The path of the fill of the low diagonal band, below and right of its line at the `band_points`.
function diagonal_bands_low_fill(path_parts: PathParts, band_points: BandPoints): PlotlyObject {
    path_parts.to_bottom_right();
    if (band_points[0].side === "Left") {
        path_parts.to_bottom_left();
    }
    path_parts.to_start_point(band_points);
    path_parts.to_end_point(band_points);
    if (band_points[1].side === "Top") {
        path_parts.to_top_right();
    }
    return path_parts.coordinates();
}

// The path of the fill of the high diagonal band, above and left of its line at the `band_points`.
function diagonal_bands_high_fill(path_parts: PathParts, band_points: BandPoints): PlotlyObject {
    path_parts.to_top_left();
    if (band_points[0].side === "Bottom") {
        path_parts.to_bottom_left();
    }
    path_parts.to_start_point(band_points);
    path_parts.to_end_point(band_points);
    if (band_points[1].side === "Right") {
        path_parts.to_top_right();
    }
    return path_parts.coordinates();
}

// The path of the fill of the middle diagonal band, between the lines of the low and the high bands at their
// `low_band_points` and `high_band_points`.
function diagonal_bands_middle_fill(
    path_parts: PathParts,
    low_band_points: BandPoints,
    high_band_points: BandPoints,
): PlotlyObject {
    path_parts.to_start_point(high_band_points);
    path_parts.to_end_point(high_band_points);
    if (high_band_points[1].side === "Top" && low_band_points[1].side === "Right") {
        path_parts.to_top_right();
    }
    path_parts.to_end_point(low_band_points);
    path_parts.to_start_point(low_band_points);
    if (high_band_points[0].side === "Left" && low_band_points[0].side === "Bottom") {
        path_parts.to_bottom_left();
    }
    return path_parts.coordinates();
}

// The parts of a Plotly SVG path through scaled points, written as Plotly coordinates of the `scale`. Its corners are
// those of the scaled values ranges.
class PathParts {
    readonly scale: ScaleConfiguration;
    readonly x_scaled_values_range: Range;
    readonly y_scaled_values_range: Range;
    readonly parts: string[] = [];

    // The empty path of the `scale`, whose corners are those of the scaled values ranges.
    constructor(scale: ScaleConfiguration, x_scaled_values_range: Range, y_scaled_values_range: Range) {
        this.scale = scale;
        this.x_scaled_values_range = x_scaled_values_range;
        this.y_scaled_values_range = y_scaled_values_range;
    }

    // Continue the path to a scaled point (or start it there).
    to_point(x: number, y: number): void {
        this.parts.push(
            this.parts.length === 0 ? "M" : "L",
            float32_text(plotly_axis_value(this.scale, x)),
            float32_text(plotly_axis_value(this.scale, y)),
        );
    }

    // Continue the path to where a band's line enters the plot.
    to_start_point(band_points: BandPoints): void {
        this.to_point(band_points[0].point.x, band_points[0].point.y);
    }

    // Continue the path to where a band's line leaves the plot.
    to_end_point(band_points: BandPoints): void {
        this.to_point(band_points[1].point.x, band_points[1].point.y);
    }

    // Continue the path to the bottom left corner.
    to_bottom_left(): void {
        this.to_point(this.x_scaled_values_range.minimum, this.y_scaled_values_range.minimum);
    }

    // Continue the path to the bottom right corner.
    to_bottom_right(): void {
        this.to_point(this.x_scaled_values_range.maximum, this.y_scaled_values_range.minimum);
    }

    // Continue the path to the top left corner.
    to_top_left(): void {
        this.to_point(this.x_scaled_values_range.minimum, this.y_scaled_values_range.maximum);
    }

    // Continue the path to the top right corner.
    to_top_right(): void {
        this.to_point(this.x_scaled_values_range.maximum, this.y_scaled_values_range.maximum);
    }

    // The coordinates of a shape of the closed path.
    coordinates(): PlotlyObject {
        return { path: [...this.parts, "Z"].join(" "), xref: "x", yref: "y" };
    }
}

// The fill of a band whose line has the `line_color` (black, as Plotly draws a shape's line, by default).
function band_fill_color(line_color: string | null): string {
    return fill_color(line_color ?? "black");
}

/**
 * The fill of a line of a color: the same color, twice as transparent, as an upper case hex color with its opacity.
 *
 * @param line_color The color of the line.
 * @returns The color of the fill.
 */
export function fill_color(line_color: string): string {
    const { r, g, b, alpha } = plotly_color.parse(line_color);
    const bytes = [r, g, b, alpha * 0.5].map((channel) =>
        Math.round(channel * 255)
            .toString(16)
            .toUpperCase()
            .padStart(2, "0"),
    );
    return `#${bytes.join("")}`;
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
    const scaled_values =
        !scale.percent && scale.log_base === null && scale.minimum === null && scale.maximum === null
            ? Array.from(values)
            : Array.from(values, (value) => scale_axis_value(scale, value, is_clamped));
    count_work(values.length);
    return scaled_values;
}

/**
 * Convert a scaled value (see {@link scale_axis_value}) to the coordinate Plotly expects. A `Log10Base` axis is (by
 * default) a Plotly log axis, which expects the real (not log) value. Otherwise, the coordinate is the scaled value.
 *
 * @param scale The configuration of the scale.
 * @param scaled_value The scaled value.
 * @param is_plotly_log Whether a `Log10Base` axis is a Plotly log axis.
 * @returns The coordinate.
 */
export function plotly_axis_value(scale: ScaleConfiguration, scaled_value: number, is_plotly_log = true): number {
    return is_plotly_log && scale.log_base === "Log10Base" ? 10 ** scaled_value : scaled_value;
}

/**
 * Convert scaled values (see {@link scale_axis_values}) to the coordinates Plotly expects (see
 * {@link plotly_axis_value}).
 *
 * @param scale The configuration of the scale.
 * @param scaled_values The scaled values.
 * @returns The coordinates.
 */
export function plotly_axis_values(scale: ScaleConfiguration, scaled_values: readonly number[]): readonly number[] {
    return scale.log_base === "Log10Base"
        ? scaled_values.map((scaled_value) => plotly_axis_value(scale, scaled_value))
        : scaled_values;
}

/**
 * Convert a coordinate which Plotly gives (e.g. of a selection) back to a value in the units of the data. This inverts
 * {@link plotly_axis_value} of {@link scale_axis_value}, without the clamp, for an axis whose `Log10Base` scale is a
 * Plotly log axis.
 *
 * @param scale The configuration of the scale.
 * @param coordinate The coordinate.
 * @returns The value.
 */
export function axis_data_value(scale: ScaleConfiguration, coordinate: number): number {
    const factor = scale.percent ? 100 : 1;
    const offset = scale.log_regularization;
    switch (scale.log_base) {
        case "Log10Base":
            return coordinate / factor - offset;
        case "Log2Base":
            return 2 ** coordinate / factor - offset;
        case null:
            return (coordinate - offset) / factor;
    }
}

/**
 * The final range of scaled values: the explicit `minimum` and `maximum` of the scale (if any), scaled, or else the
 * implicit range computed from the values. The plot spans exactly this range.
 *
 * @param implicit_scaled_range The (scaled) range of the values, which covers at least one value.
 * @param scale The configuration of the scale.
 * @returns The final range.
 */
export function final_scaled_range(
    implicit_scaled_range: Range | Readonly<MaybeRange>,
    scale: ScaleConfiguration,
): Range {
    const { minimum, maximum } = implicit_scaled_range;
    if (minimum === null || maximum === null) {
        throw new Error("internal error: an implicit range which covers no value"); // UNTESTED
    }
    return {
        minimum: scale.minimum === null ? minimum : scale_axis_value(scale, scale.minimum, false),
        maximum: scale.maximum === null ? maximum : scale_axis_value(scale, scale.maximum, false),
    };
}

/**
 * The annotations which are drawn, in the order they are drawn in: reordered by the `order` (if any), leaving out the
 * ones which aren't `is_shown`. A hidden annotation gives up its place, so the rest of the row closes up.
 *
 * @param annotations The annotations.
 * @param order The (0-based) indices of the annotations, in the order they are drawn in, if any.
 * @returns The drawn annotations, in order.
 */
export function displayed_annotations(
    annotations: readonly AnnotationData[],
    order: ArrayLike<number> | null,
): AnnotationData[] {
    const ordered_indices = order === null ? annotations.map((_annotation, index) => index) : Array.from(order);
    return ordered_indices
        .map((index) => annotations[index] as AnnotationData)
        .filter((annotation) => annotation.is_shown);
}

/**
 * The indices of the parts (e.g. lines) which are shown, in the order of the ordered indices.
 *
 * @param ordered_indices The (0-based) indices of the parts, in order.
 * @param parts The parts.
 * @returns The indices of the shown parts, in order.
 */
export function shown_indices(
    ordered_indices: ArrayLike<number>,
    parts: readonly { readonly is_shown: boolean }[],
): number[] {
    return Array.from(ordered_indices).filter((index) => (parts[index] as { readonly is_shown: boolean }).is_shown);
}

/**
 * Expand a range to cover some values.
 *
 * @param range The range.
 * @param values The values.
 */
export function collect_range(range: MaybeRange, values: readonly number[]): void {
    for (const value of values) {
        if (range.minimum === null || value < range.minimum) {
            range.minimum = value;
        }
        if (range.maximum === null || value > range.maximum) {
            range.maximum = value;
        }
    }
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

/**
 * Expand an implicit range to cover the hidden (scaled) values (those which the mask, if any, hides), if the scale
 * does `include_hidden`. The shown values are collected by whatever draws them.
 *
 * @param range The range.
 * @param scale The configuration of the scale.
 * @param scaled_values The (scaled) values.
 * @param mask The mask of the values, if any.
 */
export function collect_hidden_range(
    range: MaybeRange,
    scale: ScaleConfiguration,
    scaled_values: readonly number[],
    mask: readonly boolean[] | null,
): void {
    if (mask !== null && scale.include_hidden) {
        collect_range(
            range,
            scaled_values.filter((_value, index) => mask[index] === false),
        );
    }
}

/**
 * One sub-graph out of a set of `n_graphs` adjacent graphs along some axis, each with an axis of its own. If the
 * `graphs_gap` is `null`, the sub-graphs are drawn on top of each other, so they share one axis. Otherwise, they are
 * drawn side by side with this gap (in pixels) between them.
 *
 * If `is_mirrored`, the sub-graphs are paired (an odd one and the even one following it), and the `graphs_gap` is only
 * between the pairs. The two sub-graphs of a pair are adjacent, meeting at the axis they share. The `n_graphs` is then
 * even.
 *
 * The `n_annotations` (of the other axis) are each `annotation_size` along this axis. A negative `index` is the negated
 * (1-based) index of an annotation, rather than of a sub-graph. The annotations are in reading order: left to right
 * along a horizontal axis, and top to bottom if `is_vertical`. The `extra_data_gap` widens the gap between the
 * annotations and the data beyond the annotations' own gap (e.g. so a tick label of the data's axis doesn't reach the
 * annotations).
 *
 * The `dendogram_size` (of the other axis, if any) is along this axis, at the far end of it. An `index` of 0 is the
 * dendrogram, rather than a sub-graph.
 */
export interface SubGraph {
    /** The (1-based) index of the sub-graph, the negated (1-based) index of an annotation, or 0 for the dendrogram. */
    readonly index: number;
    /** The number of sub-graphs. */
    readonly n_graphs: number;
    /** The pixels between the sub-graphs, or `null` if they are drawn on top of each other. */
    readonly graphs_gap: number | null;
    /** Whether the sub-graphs are paired. */
    readonly is_mirrored: boolean;
    /** The number of annotations. */
    readonly n_annotations: number;
    /** The size of each annotation, and the gap after it, in pixels (if there are annotations). */
    readonly annotation_size: AnnotationSize | null;
    /** Whether the axis is vertical, so the first annotation is at its top (by default, false). */
    readonly is_vertical?: boolean;
    /** The extra pixels between the annotations and the data (by default, 0). */
    readonly extra_data_gap?: number;
    /** The size of the dendrogram, in pixels (by default, 0 for none). */
    readonly dendogram_size?: number;
}

/** A set of sub-graphs along an axis, but for the index of one of them (see {@link SubGraph}). */
export type SubGraphs = Omit<SubGraph, "index">;

/**
 * The number of gaps between sub-graphs. Mirrored, the gap is only between the pairs, so there is one less gap than
 * there are pairs. Otherwise there is one between each two sub-graphs.
 *
 * @param n_graphs The number of sub-graphs.
 * @param is_mirrored Whether the sub-graphs are paired.
 * @returns The number of gaps.
 */
export function n_sub_graph_gaps(n_graphs: number, is_mirrored: boolean): number {
    return is_mirrored ? n_graphs / 2 - 1 : n_graphs - 1;
}

/**
 * The pixels which a set of sub-graphs along one axis spends beside its data area, on annotations and a dendrogram,
 * each with what it is (see {@link DataSizing}).
 *
 * @param options The number of annotations, the size of each annotation and the gap after it (if there are
 * annotations), the extra gap between the annotations and the data (0, the default, for none), and the size of the
 * dendrogram (0, the default, for none).
 * @returns The pixels spent.
 */
export function sub_graphs_overheads(options: {
    readonly n_annotations: number;
    readonly annotation_size: AnnotationSize | null;
    readonly extra_data_gap?: number;
    readonly dendogram_size?: number;
}): PixelsSpent {
    const { n_annotations, annotation_size, extra_data_gap = 0, dendogram_size = 0 } = options;
    const overheads: (readonly [string, number])[] = [];
    if (n_annotations > 0 && annotation_size !== null) {
        const { size, gap } = annotation_size;
        overheads.push([
            `${String(n_annotations)} annotations of ${String(size)} + ${String(gap)}`,
            n_annotations * (size + gap),
        ]);
        if (extra_data_gap > 0) {
            overheads.push(["gap of the annotations from the first tick label", extra_data_gap]);
        }
    }
    if (dendogram_size > 0) {
        overheads.push(["dendogram", dendogram_size]);
    }
    return overheads;
}

/**
 * The pixels of the gaps between a set of sub-graphs along one axis, within the data area (see {@link DataSizing}).
 *
 * @param options The number of sub-graphs, the pixels between them (or `null` if they are drawn on top of each other),
 * and whether they are paired.
 * @returns The pixels spent.
 */
export function sub_graphs_gaps(options: {
    readonly n_graphs: number;
    readonly graphs_gap: number | null;
    readonly is_mirrored: boolean;
}): PixelsSpent {
    const { n_graphs, graphs_gap, is_mirrored } = options;
    const n_gaps = n_sub_graph_gaps(n_graphs, is_mirrored);
    if (graphs_gap === null || graphs_gap === 0 || n_gaps === 0) {
        return [];
    }
    return [[`${String(n_gaps)} gaps between graphs of ${String(graphs_gap)}`, n_gaps * graphs_gap]];
}

/**
 * The Plotly domain of a sub-graph: the part of the plot's area its axis spans, as fractions of it, or `null` for the
 * whole of it. The sub-graphs share what the annotations and the dendrogram leave of the plot's area. The annotations
 * are at its start, and the dendrogram at its end. A mirrored pair of sub-graphs meets in the middle. When they are the
 * only two, the annotations are in that middle (the spine of the butterfly) instead.
 *
 * @param sub_graph The sub-graph.
 * @param pixel_length The length of the plot's area along the axis, in pixels.
 * @returns The domain, if any.
 */
export function plotly_sub_graph_domain(sub_graph: SubGraph, pixel_length: number): [number, number] | null {
    const offsets = sub_graph_offsets(sub_graph, 1, 1 / pixel_length);
    if (offsets === null) {
        return null;
    }
    // Accumulating the offsets of many sub-graphs can drift past the edges of the figure by an epsilon.
    const [start_offset, end_offset] = offsets;
    return [Math.max(start_offset, 0), Math.min(end_offset, 1)];
}

// The start and end offsets of the domain of a `sub_graph` along an axis (see `plotly_sub_graph_domain`), or `null` if
// it spans the whole axis. The whole axis is `whole` long, and each pixel is `pixel` long. The offsets are linear in
// both. So for a plot of length `L` they are the offsets of `whole = 1` and `pixel = 1 / L`, and they are affine in
// `1 / L`: their base is the offsets of `whole = 1` and `pixel = 0`, and their rate is those of `whole = 0` and
// `pixel = 1`.
function sub_graph_offsets(sub_graph: SubGraph, whole: number, pixel: number): [number, number] | null {
    const { n_annotations, annotation_size, is_mirrored } = sub_graph;
    let index = sub_graph.index;
    let n_graphs = sub_graph.n_graphs;
    if (sub_graph.graphs_gap === null) {
        n_graphs = 1;
        index = Math.min(index, 1);
    }

    const dendogram_size = sub_graph.dendogram_size ?? 0;
    if (n_graphs === 1 && n_annotations === 0 && dendogram_size === 0) {
        return null;
    }

    const annotation_length = (annotation_size?.size ?? 0) * pixel;
    const annotation_gap = (annotation_size?.gap ?? 0) * pixel;
    const graphs_gap = (sub_graph.graphs_gap ?? 0) * pixel;
    const dendogram_length = dendogram_size * pixel;
    const annotations_length = (annotation_gap + annotation_length) * n_annotations;
    const is_spine = is_mirrored && n_graphs === 2 && n_annotations > 0;

    if (index === 0) {
        return [whole - dendogram_length, whole];
    }

    if (index > 0) {
        let start_offset =
            n_annotations === 0 || is_spine ? 0 : annotations_length + (sub_graph.extra_data_gap ?? 0) * pixel;
        let graphs_total_length =
            whole - start_offset - n_sub_graph_gaps(n_graphs, is_mirrored) * graphs_gap - dendogram_length;
        if (is_spine) {
            graphs_total_length -= annotations_length;
        }
        const graph_length = graphs_total_length / n_graphs;

        // Mirrored, only the pairs before this sub-graph contribute a gap; otherwise every sub-graph before it does.
        const n_gaps_before = is_mirrored ? Math.floor((index - 1) / 2) : index - 1;
        start_offset += (index - 1) * graph_length + n_gaps_before * graphs_gap;
        if (is_spine && index === 2) {
            start_offset += annotations_length;
        }
        return [start_offset, start_offset + graph_length];
    }

    // Half a gap on each side of the band of annotations of a spine, so that it sits evenly between the two sides.
    let start_offset = is_spine ? (whole - annotations_length) / 2 + annotation_gap / 2 : 0;
    const stack_position = annotation_stack_position(-index, n_annotations, sub_graph.is_vertical ?? false);
    start_offset += (stack_position - 1) * (annotation_gap + annotation_length);
    return [start_offset, start_offset + annotation_length];
}

/**
 * The (1-based) position of the (1-based) `annotation_index` of the `n_annotations`, counted from the start of their
 * axis. The annotations are in reading order. A Plotly domain grows upward, so on a vertical axis the first annotation
 * is the last from the start.
 *
 * @param annotation_index The (1-based) index of the annotation.
 * @param n_annotations The number of annotations.
 * @param is_vertical Whether the axis is vertical.
 * @returns The (1-based) position of the annotation from the start of the axis.
 */
export function annotation_stack_position(
    annotation_index: number,
    n_annotations: number,
    is_vertical: boolean,
): number {
    return is_vertical ? n_annotations - annotation_index + 1 : annotation_index;
}

/**
 * The anchor of a names axis drawn across a stack of `n_annotations` annotations, whose axes have the `axis_letter`.
 * The names belong outside everything, so this is the axis of the annotation at the start of the axis (see
 * `annotation_stack_position`). This is `null` when that annotation is the 1st one, since Plotly anchors an axis to the
 * 1st axis of the other direction by default.
 *
 * @param axis_letter The letter of the axes of the annotations.
 * @param n_annotations The number of annotations.
 * @param is_vertical Whether the annotations are stacked along a vertical axis.
 * @returns The short name of the axis of the annotation at the start of the axis, or `null` for Plotly's default.
 */
export function annotations_names_anchor(
    axis_letter: string,
    n_annotations: number,
    is_vertical: boolean,
): string | null {
    return is_vertical && n_annotations > 1 ? plotly_axis(axis_letter, n_annotations, { is_short: true }) : null;
}

/** The coefficients of a domain which is affine in a scalar: each end is `base + rate * scalar`. */
export interface DomainCoefficients {
    /** The base of the start and of the end. */
    readonly base: readonly [number, number];
    /** The rate of the start and of the end. */
    readonly rate: readonly [number, number];
}

/**
 * The coefficients of the domain of a sub-graph (see {@link plotly_sub_graph_domain}), which is affine in `1 / L`,
 * where `L` is the plot's length along its axis. This is `null` for a sub-graph without a domain, which spans the
 * whole plot.
 *
 * @param sub_graph The sub-graph.
 * @returns The coefficients, if any.
 */
export function sub_graph_domain_coefficients(sub_graph: SubGraph): DomainCoefficients | null {
    const base = sub_graph_offsets(sub_graph, 1, 0);
    const rate = sub_graph_offsets(sub_graph, 0, 1);
    return base === null || rate === null ? null : { base, rate };
}

/**
 * The (1-based) indices of the Plotly X and Y axes of a sub-graph, and the zero of each (if any). The sub-graph of the
 * values (if any) is along the values axis, and the sub-graph of the basis (if any) is along the other axis.
 *
 * @param options The sub-graph along the basis axis (if any), the sub-graph along the values axis (if any, by default
 * none), and which axis is the values axis.
 * @returns The index of the X axis (if any), its zero (if any), the index of the Y axis (if any) and its zero (if any).
 */
export function plotly_sub_graph_axes(options: {
    readonly basis_sub_graph: SubGraph | null;
    readonly values_sub_graph?: SubGraph | null;
    readonly values_orientation: ValuesOrientation;
}): readonly [number | null, number | null, number | null, number | null] {
    const [basis_axis_index, basis_zero] = plotly_sub_graph_axis(options.basis_sub_graph);
    const [values_axis_index, values_zero] = plotly_sub_graph_axis(options.values_sub_graph ?? null);
    return options.values_orientation === "VerticalValues"
        ? [basis_axis_index, basis_zero, values_axis_index, values_zero]
        : [values_axis_index, values_zero, basis_axis_index, basis_zero];
}

// The (1-based) index of the Plotly axis of a sub-graph (if any), and its zero (if any). The annotations' axes come
// first, then the sub-graphs' axes, then the dendrogram's axis. Sub-graphs side by side have a zero of their own.
function plotly_sub_graph_axis(sub_graph: SubGraph | null): readonly [number | null, number | null] {
    if (sub_graph === null) {
        return [null, null];
    }
    const { index, n_annotations } = sub_graph;
    if (index < 0) {
        return [-index, null];
    }
    if (index === 0) {
        return [n_annotations + sub_graph.n_graphs + 1, null];
    }
    const is_drawn_apart = sub_graph.graphs_gap !== null && sub_graph.n_graphs > 1;
    return [n_annotations + (sub_graph.graphs_gap === null ? 1 : index), is_drawn_apart ? 0 : null];
}

/**
 * The scaled 0 of a scale, or `null` if it is a log scale, which can't show 0.
 *
 * @param scale The configuration of the scale.
 * @returns The scaled 0, if any.
 */
export function scaled_zero(scale: ScaleConfiguration): number | null {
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
 * The title shared by the values data of a role (e.g. `x`) of the entries of a field (e.g. the `x` of each of the
 * `lines`): the one title among them, if any. An entry without values data (e.g. a hidden one) takes no part.
 *
 * @param where Where the entries are.
 * @param role The role of the values data in each entry.
 * @param values_datas The values data of the role of each entry, or `null` for an entry which takes no part.
 * @returns The shared title, if any.
 * @throws {InvalidGraphError} If two entries have different titles.
 */
export function shared_values_title(
    where: Where,
    role: string,
    values_datas: readonly (VectorValuesData | null)[],
): string | null {
    let title: string | null = null;
    let title_index = 0;
    for (const [index, values_data] of values_datas.entries()) {
        const entry_title = values_data?.title ?? null;
        if (entry_title !== null) {
            if (title === null) {
                title = entry_title;
                title_index = index;
            } else if (entry_title !== title) {
                const title_where = [...where, index, role, "title"];
                throw new InvalidGraphError(
                    title_where,
                    `conflicting ${location(title_where)}: ${entry_title}\n` +
                        `is different from ${location([...where, title_index, role, "title"])}: ${title}`,
                );
            }
        }
    }
    return title;
}

/**
 * The values (if any) in an order (if any), keeping only those which a mask (if any) shows.
 *
 * @param values The values, if any.
 * @param mask Whether to keep each value, if any.
 * @param order The (0-based) index of each value in turn, if any.
 * @returns The kept values, in order, if there are values.
 */
export function masked_values<T>(
    values: ArrayLike<T>,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): T[];
export function masked_values<T>(
    values: ArrayLike<T> | null,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): T[] | null;
export function masked_values<T>(
    values: ArrayLike<T> | null,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): T[] | null {
    if (values === null) {
        return null;
    }
    const indices = order === null ? Array.from(values, (_value, index) => index) : Array.from(order);
    const shown_values = indices.filter((index) => mask?.[index] ?? true).map((index) => values[index] as T);
    count_work(indices.length);
    return shown_values;
}

/**
 * The (0-based) indices of the entities which a mask (if any) shows, in an order (if any). These are the
 * {@link masked_values} of the indices of all the entities.
 *
 * @param n_entities The number of entities.
 * @param mask Whether each entity is shown, if any.
 * @param order The order of the entities, if any.
 * @returns The indices of the shown entities.
 */
export function masked_indices(
    n_entities: number,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): number[] {
    return masked_values(
        Array.from({ length: n_entities }, (_value, index) => index),
        mask,
        order,
    );
}

/** The hover of an entity, by its (0-based) index, which is built when it is needed. */
export type EntityHover = (index: number) => string;

/**
 * The hover to show for each of some entities: its name, followed by whatever its hover lines say in addition to it.
 * The name is titled by the `names_title` (if any), as `title: name`. This is `null` if the entities have neither names
 * nor hover lines.
 *
 * @param entities The entities.
 * @param names_title The title of the names, if any.
 * @returns The hover of each entity, if any.
 */
export function entities_hover(entities: VectorEntitiesData, names_title: string | null): EntityHover | null {
    const names = entities.names;
    const hover_lines = entities.hover_lines;
    if (names === null && hover_lines.length === 0) {
        return null;
    }
    return (index) => {
        const name = names === null ? null : (names[index] as string);
        const titled_name = name !== null && names_title !== null ? `${names_title}: ${name}` : name;
        // The entities have names or hover lines.
        return parts_hover(titled_name, hover_lines_text(hover_lines, index)) as string;
    };
}

/**
 * The hover of each of the entities which a mask (if any) shows, in an order (if any), by its (0-based) position among
 * them (see {@link masked_indices}). This is `null` if the entities have no hover.
 *
 * @param hover The hover of each entity, by its (0-based) index, if any.
 * @param n_entities The number of entities.
 * @param mask Whether each entity is shown, if any.
 * @param order The order of the entities, if any.
 * @returns The hover of each shown entity, if any.
 */
export function masked_hover(
    hover: EntityHover | null,
    n_entities: number,
    mask: readonly boolean[] | null,
    order: ArrayLike<number> | null,
): EntityHover | null {
    if (hover === null) {
        return null;
    }
    const indices = masked_indices(n_entities, mask, order);
    return (position) => hover(indices[position] as number);
}

/** Colors data after applying its configuration (see {@link configured_colors}). */
export interface ConfiguredColors {
    /** The title of the colors, if any. */
    readonly colors_title: string | null;
    /** The configuration of the colors. */
    readonly colors_configuration: ColorsConfiguration;
    /** The (1-based) index of the Plotly color axis of numeric colors (see {@link plotly_axis}). */
    readonly colors_scale_index: number | null;
    /** The colors data, if any. */
    readonly original_color_values: NumberArray | readonly string[] | null;
    /** The color of each entity, if there is colors data: a color, or a scaled value on the color axis. */
    readonly final_colors_values: readonly string[] | readonly number[] | null;
    /** The (scaled) range of the color axis of numeric colors. */
    readonly final_colors_range: Range | null;
    /** The palette of categorical colors: as configured, or (for `AutomaticColors`) as picked automatically. */
    readonly final_categorical_palette: ReadonlyMap<string, string> | null;
    /** The continuous palette of numeric colors, with its values scaled to the color axis (from 0 to 1), if any. */
    readonly scaled_colors_palette: ContinuousColors | null;
    /** Whether the categorical colors are shown in a legend. */
    readonly is_shown_in_legend: boolean;
    /** The labels of the entries of the categorical legend of an annotation (see `push_annotation_traces`), or none. */
    readonly legend_labels: readonly string[];
    /** Whether the color axis is shown as a color bar. */
    readonly is_scale_shown: boolean;
}

/** The color of an entity with no categorical color. Plotly rejects an empty color, so this is a transparent one. */
export const NO_COLOR = "rgba(0,0,0,0)";

/**
 * Apply the colors configuration to the colors data. The mask (if any) marks the shown entities. The hidden ones get no
 * categorical color, and are left out of the implicit range of the color scale unless the scale `include_hidden` is
 * set. An empty categorical value gets the color of the empty value in the palette, which is the `empty_color` of
 * `AutomaticColors`. If the palette has none, it gets no color. Numeric colors take the next index of a Plotly color
 * axis. They are clamped to the explicit range of the scale, unless they are the entries of a heatmap, whose color axis
 * caps them at its range itself.
 *
 * @param options The configuration of the colors, their title (if any), the colors data (if any), the (1-based) index
 * of the next Plotly color axis (which this advances if it takes it), the mask of the entities (if any), and whether
 * numeric colors are clamped (by default, they are).
 * @returns The configured colors.
 */
export function configured_colors(options: {
    readonly colors_configuration: ColorsConfiguration;
    readonly colors_title: string | null;
    readonly colors_values: NumberArray | readonly string[] | null;
    readonly next_colors_scale_index: { value: number };
    readonly mask: readonly boolean[] | null;
    readonly is_clamped?: boolean;
}): ConfiguredColors {
    const { colors_configuration, colors_title, colors_values, next_colors_scale_index, mask } = options;
    const is_clamped = options.is_clamped ?? true;
    const scale = colors_configuration.scale;
    const palette = colors_configuration.palette;
    let colors_scale_index: number | null = null;
    let final_colors_values: readonly string[] | readonly number[] | null = null;
    let final_colors_range: Range | null = null;
    let final_categorical_palette: ReadonlyMap<string, string> | null = null;
    let scaled_colors_palette: ContinuousColors | null = null;
    let is_shown_in_legend = false;
    let is_scale_shown = false;

    if (colors_values !== null && is_string_vector(colors_values)) {
        is_shown_in_legend = colors_configuration.legend.show;

        // Automatic colors are resolved here to an explicit categorical palette, so a graph which draws the final
        // colors directly (unlike scatters, which draw a trace per category and let Plotly pick) gets valid colors.
        switch (palette?.kind) {
            case undefined:
                final_colors_values = colors_values;
                break;
            case "AutomaticColors":
                // Without an empty color, only the hidden entities may have an empty value, which needs no color.
                final_categorical_palette = categorical_palette(
                    palette.empty_color === null ? non_empty_strings(colors_values) : colors_values,
                    { empty_color: palette.empty_color },
                );
                break;
            case "CategoricalPalette":
                final_categorical_palette = categorical_colors_dict(palette);
                break;
            case "ContinuousPalette":
            case "NamedPalette":
                throw new Error(`internal error: categorical colors of a ${palette.kind}`);
        }
        if (final_categorical_palette !== null) {
            final_colors_values = categorical_final_colors(
                final_categorical_palette,
                colors_values,
                final_categorical_palette.get("") ?? NO_COLOR,
                mask,
            );
        }
    } else if (colors_values !== null) {
        is_scale_shown = colors_configuration.legend.show;
        colors_scale_index = next_colors_scale_index.value;
        next_colors_scale_index.value += 1;

        const scaled_values = scale_axis_values(scale, colors_values, is_clamped);
        final_colors_values = scaled_values;
        if (palette?.kind === "ContinuousPalette") {
            const scaled_palette_values = scale_axis_values(scale, palette.values);
            const implicit_scaled_colors_range = {
                minimum: scaled_palette_values[0] as number,
                maximum: scaled_palette_values[scaled_palette_values.length - 1] as number,
            };
            final_colors_range = final_scaled_range(implicit_scaled_colors_range, scale);

            // The validation rejects a palette which the scale clamps to a single value.
            const span = implicit_scaled_colors_range.maximum - implicit_scaled_colors_range.minimum;
            const final_palette_values = scaled_palette_values.map(
                (value) => (value - implicit_scaled_colors_range.minimum) / span,
            );
            final_palette_values[0] = 0;
            final_palette_values[final_palette_values.length - 1] = 1;
            scaled_colors_palette = final_palette_values.map((value, index) => [
                value,
                palette.colors[index] as string,
            ]);
        } else {
            // The validation rejects non-finite data, and values without a log along a log scale.
            const ranged_values = range_values(scale, scaled_values, mask);
            final_colors_range = final_scaled_range(
                {
                    minimum: ranged_values.reduce((minimum, value) => Math.min(minimum, value)),
                    maximum: ranged_values.reduce((maximum, value) => Math.max(maximum, value)),
                },
                scale,
            );
        }
    }

    return {
        colors_title,
        colors_configuration,
        colors_scale_index,
        original_color_values: colors_values,
        final_colors_values,
        final_colors_range,
        final_categorical_palette,
        scaled_colors_palette,
        is_shown_in_legend,
        legend_labels: [],
        is_scale_shown,
    };
}

// The `strings` which are not empty.
function non_empty_strings(strings: readonly string[]): string[] {
    return strings.filter((string) => string !== "");
}

// The final color of each of the `colors_values`: no color if the `mask` hides it, the `empty_value_color` if it is
// empty, and its color in the `palette` otherwise.
function categorical_final_colors(
    palette: ReadonlyMap<string, string>,
    colors_values: readonly string[],
    empty_value_color: string,
    mask: readonly boolean[] | null,
): string[] {
    return colors_values.map((color, index) => {
        if (!(mask?.[index] ?? true)) {
            return NO_COLOR;
        } else if (color === "") {
            return empty_value_color;
        } else {
            return palette.get(color) as string;
        }
    });
}

/**
 * The color Plotly draws for a value on a color axis with a continuous palette over a range (the value and the range
 * scaled, as Plotly gets them). Plotly clamps the value to the range (see {@link plotly_colors_range}). It blends the
 * palette's colors linearly in RGB, and rounds each channel.
 *
 * @param palette The continuous palette, with its values from 0 to 1.
 * @param value The (scaled) value.
 * @param range The (scaled) range of the color axis.
 * @returns The lower case hex color.
 */
export function plotly_continuous_color(palette: ContinuousColors, value: number, range: Range): string {
    const [minimum, maximum] = plotly_colors_range(range);
    const fraction = Math.min(Math.max((value - minimum) / (maximum - minimum), 0), 1);
    const [low_color, high_color, blend] = palette_segment(palette, fraction);
    const low_rgb = plotly_color.parse(low_color);
    const high_rgb = plotly_color.parse(high_color);
    const channels = (["r", "g", "b"] as const).map((channel) => {
        const low_channel = Math.round(low_rgb[channel] * 255);
        const high_channel = Math.round(high_rgb[channel] * 255);
        const blended_channel = Math.round(low_channel + (high_channel - low_channel) * blend);
        return blended_channel.toString(16).padStart(2, "0");
    });
    return `#${channels.join("")}`;
}

/**
 * The minimum and maximum of a color axis' range as Plotly uses them: it widens an empty range by 0.5 on each side.
 *
 * @param range The (scaled) range of the color axis.
 * @returns The minimum and the maximum.
 */
export function plotly_colors_range(range: Range): readonly [number, number] {
    if (range.minimum === range.maximum) {
        return [range.minimum - 0.5, range.maximum + 0.5];
    }
    return [range.minimum, range.maximum];
}

/**
 * The name of the color scale Plotly uses for a color axis of a range which has no color scale of its own: its `Reds`
 * if the (widened, see {@link plotly_colors_range}) range is all at or above 0, its `Blues` if all below, and its
 * `RdBu` if it spans 0.
 *
 * @param range The (scaled) range of the color axis.
 * @returns The name of the color scale.
 */
export function plotly_default_colors_scale_name(range: Range): string {
    const [minimum, maximum] = plotly_colors_range(range);
    if (minimum * maximum < 0) {
        return "RdBu";
    } else if (minimum >= 0) {
        return "Reds";
    }
    return "Blues";
}

/**
 * The color Plotly draws for a (scaled) value on the color axis of numeric colors: by their continuous palette, or
 * their named palette, or else Plotly's default scale for their range (see {@link plotly_default_colors_scale_name}).
 *
 * @param colors The configured numeric colors.
 * @param value The (scaled) value.
 * @returns The lower case hex color.
 */
export function numeric_color(colors: ConfiguredColors, value: number): string {
    const range = colors.final_colors_range;
    if (range === null) {
        throw new Error("internal error: a numeric color without a range of the colors"); // UNTESTED
    }
    const configured_palette = colors.colors_configuration.palette;
    const palette =
        colors.scaled_colors_palette ??
        ensure_cached_scale(
            configured_palette?.kind === "NamedPalette"
                ? configured_palette.name
                : plotly_default_colors_scale_name(range),
        );
    return plotly_continuous_color(palette, value, range);
}

// Plotly's default colors, which it gives in turn to each trace that doesn't specify one, by the trace's index.
const PLOTLY_DEFAULT_COLORS = [
    "#1f77b4",
    "#ff7f0e",
    "#2ca02c",
    "#d62728",
    "#9467bd",
    "#8c564b",
    "#e377c2",
    "#7f7f7f",
    "#bcbd22",
    "#17becf",
] as const;

/**
 * The default color which Plotly gives a trace that doesn't specify one: the next of its default colors, by the
 * trace's index.
 *
 * @param trace_index The (0-based) index of the trace.
 * @returns The color.
 */
export function plotly_default_color(trace_index: number): string {
    return PLOTLY_DEFAULT_COLORS[trace_index % PLOTLY_DEFAULT_COLORS.length] as string;
}

/**
 * The color which Plotly draws an entity of a trace in, by the trace's color: a single color, or a color per entity.
 * The color of an entity is a color, or a (scaled) value on the color axis of the `colors` (see
 * {@link numeric_color}). A trace without a color is drawn in Plotly's default color for its index.
 *
 * @param trace_color The color of the trace, if any.
 * @param index The (0-based) index of the entity in the trace's color per entity.
 * @param trace_index The (0-based) index of the trace.
 * @param colors The configured colors of a color per entity, if any.
 * @returns The color.
 */
export function drawn_color(
    trace_color: string | ArrayLike<string | number> | null,
    index: number,
    trace_index: number,
    colors: ConfiguredColors | null,
): string {
    if (trace_color === null) {
        return plotly_default_color(trace_index);
    } else if (typeof trace_color === "string") {
        return trace_color;
    }
    const color = trace_color[index];
    if (typeof color === "string") {
        return color;
    } else if (color === undefined || colors === null) {
        throw new Error("internal error: no color of an entity of a trace"); // UNTESTED
    }
    return numeric_color(colors, color);
}

// The least opacity of the hover label of a point of a scatter trace with markers, so it isn't too transparent.
const LEAST_LABEL_OPACITY = 0.3;

/** Plotly's default width of the line of a scatter trace (in pixels), when its width isn't set. */
export const PLOTLY_LINE_WIDTH = 2;

/** What Plotly draws of a point of a scatter trace, which gives the color of the point's hover label. */
export interface ScatterPointLook {
    /** Whether the trace draws markers, a line, or both. */
    readonly mode: "markers" | "lines" | "lines+markers";
    /** The color of the point's marker, if the trace draws markers. */
    readonly marker_color: string | null;
    /** The color of the outline of the point's marker, if the trace draws markers. */
    readonly outline_color: string | null;
    /** The width of the outline of the point's marker in pixels, 0 if it has none. */
    readonly outline_width: number;
    /** The color of the trace's line, if the trace draws one. */
    readonly line_color: string | null;
    /** The width of the trace's line in pixels, 0 if it isn't drawn. */
    readonly line_width: number;
    /** Whether the trace is filled. */
    readonly is_filled: boolean;
}

/**
 * The color of the hover label of a point of a scatter trace, as Plotly picks it (its `getTraceColor` of scatter
 * traces). A trace which draws markers gives the color of the point's marker. If the marker is transparent, it gives
 * the color of its outline instead, if the outline has a width and isn't transparent. Either is made at least 30%
 * opaque.
 * Without either, or for a trace without markers, it gives the color of the line, if it is drawn and isn't
 * transparent. A trace with markers and a line also needs the line to have a width. Otherwise it gives the fill color,
 * which Plotly makes the line's color at half its opacity. A trace which isn't filled gives no color, so the label is
 * in Plotly's default color.
 *
 * @param look What Plotly draws of the point.
 * @returns The color of the label, if any.
 */
export function scatter_label_color(look: ScatterPointLook): string | null {
    const { mode, marker_color, outline_color, line_color } = look;
    const fill_color = look.is_filled && line_color !== null ? plotly_color.addOpacity(line_color, 0.5) : null;
    if (mode === "lines") {
        return line_color !== null && plotly_color.opacity(line_color) > 0 ? line_color : fill_color;
    }
    let color: string | null = null;
    if (marker_color !== null && plotly_color.opacity(marker_color) > 0) {
        color = marker_color;
    } else if (outline_color !== null && plotly_color.opacity(outline_color) > 0 && look.outline_width > 0) {
        color = outline_color;
    }
    if (color !== null) {
        return plotly_color.opacity(color) < LEAST_LABEL_OPACITY
            ? plotly_color.addOpacity(color, LEAST_LABEL_OPACITY)
            : color;
    }
    const is_line_drawn =
        mode === "lines+markers" && line_color !== null && plotly_color.opacity(line_color) > 0 && look.line_width > 0;
    return is_line_drawn ? line_color : fill_color;
}

/**
 * The labels of the entries of a categorical legend of some colors, which lists only what is drawn: the categories of
 * the shown entities, except the empty one, in the order of the colors' final palette. A key of the palette which no
 * shown entity has gets no entry.
 *
 * @param colors The configured colors.
 * @param values The categorical value of each entity.
 * @param order The indices of the shown entities.
 * @returns The labels.
 */
export function categorical_legend_labels(
    colors: ConfiguredColors,
    values: readonly string[],
    order: ArrayLike<number>,
): string[] {
    const palette = colors.final_categorical_palette;
    if (palette === null) {
        throw new Error("internal error: a categorical legend without a categorical palette");
    }
    const shown_categories = new Set<string>();
    for (let position = 0; position < order.length; position += 1) {
        const value = values[order[position] as number] as string;
        if (value !== "") {
            shown_categories.add(value);
        }
    }
    return [...palette.keys()].filter((key) => shown_categories.has(key));
}
