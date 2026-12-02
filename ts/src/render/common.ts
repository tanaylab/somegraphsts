// The parts shared by all the kinds of graphs: the named color scales, the validation of the configurations and data
// which every kind of graph may have, the Plotly figure, angles in degrees, and the texts of hover lines.

import type {
    AxisConfiguration,
    BandConfiguration,
    BandsConfiguration,
    CategoricalPalette,
    ColorsConfiguration,
    ContinuousPalette,
    FigureConfiguration,
    LegendConfiguration,
    LineConfiguration,
    MarginsConfiguration,
    ScaleConfiguration,
    SizesConfiguration,
    VectorEntitiesData,
    VectorHoverLine,
} from "../schema/types.ts";
import {
    InvalidGraphError,
    is_color,
    is_string_vector,
    location,
    number_text,
    validate_is_above,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_is_finite,
    validate_is_range,
    validate_vector_entries,
    validate_vector_is_not_empty,
    validate_vector_length,
    type Where,
} from "./validations.ts";

/** A continuous color scale: the value of each of its colors, in non-decreasing order, from 0 to 1. */
export type ContinuousColors = readonly (readonly [number, string])[];

/**
 * A continuous color scale of colors which are evenly spaced from 0 to 1.
 *
 * @param colors The colors.
 * @returns The color scale.
 */
export function continuous_colors_scale(colors: readonly string[]): ContinuousColors {
    return colors.map((color, index) => [index / (colors.length - 1), color]);
}

/**
 * The color scales which a {@link NamedPalette} names. Its name may add suffixes, which change the scale (see
 * {@link NamedPalette}).
 */
export const NAMED_COLOR_SCALES: ReadonlyMap<string, ContinuousColors> = new Map([
    [
        "Twilight",
        continuous_colors_scale([
            "#e2d9e2",
            "#9ebbc9",
            "#6785be",
            "#5e43a5",
            "#421257",
            "#471340",
            "#8e2c50",
            "#ba6657",
            "#ceac94",
            "#e2d9e2",
        ]),
    ],
    [
        "IceFire",
        continuous_colors_scale([
            "#000000",
            "#001f4d",
            "#003786",
            "#0e58a8",
            "#217eb8",
            "#30a4ca",
            "#54c8df",
            "#9be4ef",
            "#e1e9d1",
            "#f3d573",
            "#e7b000",
            "#da8200",
            "#c65400",
            "#ac2301",
            "#820000",
            "#4c0000",
            "#000000",
        ]),
    ],
    [
        "Edge",
        continuous_colors_scale([
            "#313131",
            "#3d019d",
            "#3810dc",
            "#2d47f9",
            "#2593ff",
            "#2adef6",
            "#60fdfa",
            "#aefdff",
            "#f3f3f1",
            "#fffda9",
            "#fafd5b",
            "#f7da29",
            "#ff8e25",
            "#f8432d",
            "#d90d39",
            "#97023d",
            "#313131",
        ]),
    ],
    [
        "Phase",
        continuous_colors_scale([
            "rgb(167, 119, 12)",
            "rgb(197, 96, 51)",
            "rgb(217, 67, 96)",
            "rgb(221, 38, 163)",
            "rgb(196, 59, 224)",
            "rgb(153, 97, 244)",
            "rgb(95, 127, 228)",
            "rgb(40, 144, 183)",
            "rgb(15, 151, 136)",
            "rgb(39, 153, 79)",
            "rgb(119, 141, 17)",
            "rgb(167, 119, 12)",
        ]),
    ],
    [
        "HSV",
        continuous_colors_scale([
            "#ff0000",
            "#ffa700",
            "#afff00",
            "#08ff00",
            "#00ff9f",
            "#00b7ff",
            "#0010ff",
            "#9700ff",
            "#ff00bf",
            "#ff0000",
        ]),
    ],
    [
        "mrybm",
        continuous_colors_scale([
            "#f884f7",
            "#f968c4",
            "#ea4388",
            "#cf244b",
            "#b51a15",
            "#bd4304",
            "#cc6904",
            "#d58f04",
            "#cfaa27",
            "#a19f62",
            "#588a93",
            "#2269c4",
            "#3e3ef0",
            "#6b4ef9",
            "#956bfa",
            "#cd7dfe",
            "#f884f7",
        ]),
    ],
    [
        "mygbm",
        continuous_colors_scale([
            "#ef55f1",
            "#fb84ce",
            "#fbafa1",
            "#fcd471",
            "#f0ed35",
            "#c6e516",
            "#96d310",
            "#61c10b",
            "#31ac28",
            "#439064",
            "#3d719a",
            "#284ec8",
            "#2e21ea",
            "#6324f5",
            "#9139fa",
            "#c543fa",
            "#ef55f1",
        ]),
    ],
    [
        "Blackbody",
        [
            [0, "rgb(0,0,0)"],
            [0.2, "rgb(230,0,0)"],
            [0.4, "rgb(230,210,0)"],
            [0.7, "rgb(255,255,255)"],
            [1, "rgb(160,200,255)"],
        ],
    ],
    ["Bluered", continuous_colors_scale(["rgb(0,0,255)", "rgb(255,0,0)"])],
    [
        "Blues",
        [
            [0, "rgb(5,10,172)"],
            [0.35, "rgb(40,60,190)"],
            [0.5, "rgb(70,100,245)"],
            [0.6, "rgb(90,120,245)"],
            [0.7, "rgb(106,137,247)"],
            [1, "rgb(220,220,220)"],
        ],
    ],
    [
        "Cividis",
        continuous_colors_scale([
            "rgb(0,32,76)",
            "rgb(0,42,102)",
            "rgb(0,52,110)",
            "rgb(39,63,108)",
            "rgb(60,74,107)",
            "rgb(76,85,107)",
            "rgb(91,95,109)",
            "rgb(104,106,112)",
            "rgb(117,117,117)",
            "rgb(131,129,120)",
            "rgb(146,140,120)",
            "rgb(161,152,118)",
            "rgb(176,165,114)",
            "rgb(192,177,109)",
            "rgb(209,191,102)",
            "rgb(225,204,92)",
            "rgb(243,219,79)",
            "rgb(255,233,69)",
        ]),
    ],
    [
        "Earth",
        [
            [0, "rgb(0,0,130)"],
            [0.1, "rgb(0,180,180)"],
            [0.2, "rgb(40,210,40)"],
            [0.4, "rgb(230,230,50)"],
            [0.6, "rgb(120,70,20)"],
            [1, "rgb(255,255,255)"],
        ],
    ],
    [
        "Electric",
        [
            [0, "rgb(0,0,0)"],
            [0.15, "rgb(30,0,100)"],
            [0.4, "rgb(120,0,100)"],
            [0.6, "rgb(160,90,0)"],
            [0.8, "rgb(230,200,0)"],
            [1, "rgb(255,250,220)"],
        ],
    ],
    [
        "Greens",
        continuous_colors_scale([
            "rgb(0,68,27)",
            "rgb(0,109,44)",
            "rgb(35,139,69)",
            "rgb(65,171,93)",
            "rgb(116,196,118)",
            "rgb(161,217,155)",
            "rgb(199,233,192)",
            "rgb(229,245,224)",
            "rgb(247,252,245)",
        ]),
    ],
    ["Greys", continuous_colors_scale(["rgb(0,0,0)", "rgb(255,255,255)"])],
    [
        "Hot",
        [
            [0, "rgb(0,0,0)"],
            [0.3, "rgb(230,0,0)"],
            [0.6, "rgb(255,210,0)"],
            [1, "rgb(255,255,255)"],
        ],
    ],
    [
        "Jet",
        [
            [0, "rgb(0,0,131)"],
            [0.125, "rgb(0,60,170)"],
            [0.375, "rgb(5,255,255)"],
            [0.625, "rgb(255,255,0)"],
            [0.875, "rgb(250,0,0)"],
            [1, "rgb(128,0,0)"],
        ],
    ],
    [
        "Picnic",
        continuous_colors_scale([
            "rgb(0,0,255)",
            "rgb(51,153,255)",
            "rgb(102,204,255)",
            "rgb(153,204,255)",
            "rgb(204,204,255)",
            "rgb(255,255,255)",
            "rgb(255,204,255)",
            "rgb(255,153,255)",
            "rgb(255,102,204)",
            "rgb(255,102,102)",
            "rgb(255,0,0)",
        ]),
    ],
    [
        "Portland",
        continuous_colors_scale([
            "rgb(12,51,131)",
            "rgb(10,136,186)",
            "rgb(242,211,56)",
            "rgb(242,143,56)",
            "rgb(217,30,30)",
        ]),
    ],
    [
        "Rainbow",
        continuous_colors_scale([
            "rgb(150,0,90)",
            "rgb(0,0,200)",
            "rgb(0,25,255)",
            "rgb(0,152,255)",
            "rgb(44,255,150)",
            "rgb(151,255,0)",
            "rgb(255,234,0)",
            "rgb(255,111,0)",
            "rgb(255,0,0)",
        ]),
    ],
    [
        "RdBu",
        [
            [0, "rgb(5,10,172)"],
            [0.35, "rgb(106,137,247)"],
            [0.5, "rgb(190,190,190)"],
            [0.6, "rgb(220,170,132)"],
            [0.7, "rgb(230,145,90)"],
            [1, "rgb(178,10,28)"],
        ],
    ],
    ["BuWtRd", continuous_colors_scale(["rgb(5,10,172)", "rgb(255,255,255)", "rgb(178,10,28)"])],
    ["WtYlOrRdDm", continuous_colors_scale(["white", "yellow", "orange", "darkred", "dimgray"])],
    [
        "Reds",
        [
            [0, "rgb(220,220,220)"],
            [0.2, "rgb(245,195,157)"],
            [0.4, "rgb(245,160,105)"],
            [1, "rgb(178,10,28)"],
        ],
    ],
    [
        "Viridis",
        [
            [0, "#440154"],
            [16 / 255, "#48186a"],
            [32 / 255, "#472d7b"],
            [48 / 255, "#424086"],
            [64 / 255, "#3b528b"],
            [80 / 255, "#33638d"],
            [96 / 255, "#2c728e"],
            [112 / 255, "#26828e"],
            [128 / 255, "#21918c"],
            [144 / 255, "#1fa088"],
            [160 / 255, "#28ae80"],
            [176 / 255, "#3fbc73"],
            [192 / 255, "#5ec962"],
            [208 / 255, "#84d44b"],
            [224 / 255, "#addc30"],
            [240 / 255, "#d8e219"],
            [1, "#fde725"],
        ],
    ],
    [
        "YlGnBu",
        continuous_colors_scale([
            "rgb(8,29,88)",
            "rgb(37,52,148)",
            "rgb(34,94,168)",
            "rgb(29,145,192)",
            "rgb(65,182,196)",
            "rgb(127,205,187)",
            "rgb(199,233,180)",
            "rgb(237,248,217)",
            "rgb(255,255,217)",
        ]),
    ],
    [
        "YlOrRd",
        continuous_colors_scale([
            "rgb(128,0,38)",
            "rgb(189,0,38)",
            "rgb(227,26,28)",
            "rgb(252,78,42)",
            "rgb(253,141,60)",
            "rgb(254,178,76)",
            "rgb(254,217,118)",
            "rgb(255,237,160)",
            "rgb(255,255,204)",
        ]),
    ],
]);

/**
 * Validate the margins of a figure.
 *
 * @param where Where the margins are.
 * @param margins The margins.
 */
export function validate_margins_configuration(where: Where, margins: MarginsConfiguration): void {
    for (const [field, value] of [
        ["left", margins.left],
        ["right", margins.right],
        ["bottom", margins.bottom],
        ["top", margins.top],
    ] as const) {
        validate_is_at_least([...where, field], value, 0, "integer");
    }
}

/**
 * Validate the configuration of a figure. A dimension may be given by its `size` or its `data_size`, not both.
 *
 * @param where Where the configuration is.
 * @param figure The configuration.
 */
export function validate_figure_configuration(where: Where, figure: FigureConfiguration): void {
    validate_margins_configuration([...where, "margins"], figure.margins);
    for (const [field, size] of [
        ["size", figure.size],
        ["data_size", figure.data_size],
    ] as const) {
        validate_size([...where, field], size);
    }
    for (const dimension of ["width", "height"] as const) {
        if (figure.size[dimension] !== null && figure.data_size[dimension] !== null) {
            throw new InvalidGraphError(
                [...where, "size", dimension],
                `can't specify both ${location([...where, "size", dimension])}\n` +
                    `and ${location([...where, "data_size", dimension])}`,
            );
        }
    }
    validate_size([...where, "minimal_net_data_size"], figure.minimal_net_data_size);
    validate_is_above([...where, "title_font_size"], figure.title_font_size, 0, "integer");
    validate_is_at_least([...where, "legends_gap"], figure.legends_gap, 0, "integer");
    validate_is_color([...where, "background_color"], figure.background_color);
    validate_is_color([...where, "paper_color"], figure.paper_color);
}

// Validate that the dimensions of a size (if they are specified) are positive.
function validate_size(where: Where, size: { readonly width: number | null; readonly height: number | null }): void {
    validate_is_above([...where, "width"], size.width, 0, "integer");
    validate_is_above([...where, "height"], size.height, 0, "integer");
}

/**
 * Validate the configuration of a scale. A `log_regularization` requires a `log_base`, and with a `log_base`, the
 * explicit `minimum` and `maximum` must have a log.
 *
 * @param where Where the configuration is.
 * @param scale The configuration.
 */
export function validate_scale_configuration(where: Where, scale: ScaleConfiguration): void {
    for (const [field, value] of [
        ["minimum", scale.minimum],
        ["maximum", scale.maximum],
        ["log_regularization", scale.log_regularization],
    ] as const) {
        validate_is_finite([...where, field], value, "float32");
    }

    validate_is_range([...where, "minimum"], scale.minimum, [...where, "maximum"], scale.maximum, "float32");

    const regularization_where = [...where, "log_regularization"];
    if (scale.log_base === null) {
        if (scale.log_regularization !== 0) {
            throw new InvalidGraphError(
                regularization_where,
                `non-zero non-log ${location(regularization_where)}: ` +
                    number_text(scale.log_regularization, "float32"),
            );
        }
    } else {
        validate_is_at_least(regularization_where, scale.log_regularization, 0, "float32");
        for (const [field, value] of [
            ["minimum", scale.minimum],
            ["maximum", scale.maximum],
        ] as const) {
            if (value !== null) {
                validate_is_above(
                    [...where, field],
                    value + scale.log_regularization,
                    0,
                    "float32",
                    `${location(where)}.(${field} + log_regularization)`,
                );
            }
        }
    }

    validate_is_at_least([...where, "ticks_digits"], scale.ticks_digits, 0, "integer");
}

/**
 * Whether a scale configuration is left at its defaults (except for the `ticks_digits`).
 *
 * @param scale The configuration.
 * @returns Whether it is.
 */
export function is_default_scale(scale: ScaleConfiguration): boolean {
    return (
        scale.minimum === null &&
        scale.maximum === null &&
        scale.include_hidden &&
        scale.log_base === null &&
        scale.log_regularization === 0 &&
        !scale.percent
    );
}

/**
 * Validate the configuration of an axis. Its `position_value` is given exactly for a `ValuePosition`.
 *
 * @param where Where the configuration is.
 * @param axis The configuration.
 */
export function validate_axis_configuration(where: Where, axis: AxisConfiguration): void {
    validate_scale_configuration([...where, "scale"], axis.scale);

    const position_value_where = [...where, "position_value"];
    if (axis.position === "ValuePosition") {
        if (axis.position_value === null) {
            throw new InvalidGraphError(
                position_value_where,
                `must specify ${location(position_value_where)} for a ValuePosition`,
            );
        }
        validate_is_finite(position_value_where, axis.position_value, "float32");
    } else if (axis.position_value !== null) {
        throw new InvalidGraphError(
            position_value_where,
            `can't specify ${location(position_value_where)} w/o a ValuePosition`,
        );
    }

    const ticks_angle_where = [...where, "ticks_angle"];
    validate_is_finite(ticks_angle_where, axis.ticks_angle, "float32");
    validate_is_at_least(ticks_angle_where, axis.ticks_angle, -90, "float32");
    validate_is_at_most(ticks_angle_where, axis.ticks_angle, 90, "float32");

    validate_is_above([...where, "ticks_font_size"], axis.ticks_font_size, 0, "integer");
    validate_is_color([...where, "grid_color"], axis.grid_color);
    validate_is_above([...where, "title_font_size"], axis.title_font_size, 0, "integer");
}

/**
 * Validate the configuration of a line.
 *
 * @param where Where the configuration is.
 * @param line The configuration.
 */
export function validate_line_configuration(where: Where, line: LineConfiguration): void {
    validate_is_above([...where, "width"], line.width, 0, "float32");
    validate_is_color([...where, "color"], line.color);
}

/**
 * Validate the configuration of a band. Along a log scale axis, its offset must be positive.
 *
 * @param where Where the configuration is.
 * @param band The configuration.
 * @param axis The configuration of the axis of the band's offset.
 */
export function validate_band_configuration(where: Where, band: BandConfiguration, axis: AxisConfiguration): void {
    const offset_where = [...where, "offset"];
    validate_is_finite(offset_where, band.offset, "float32");
    if (axis.scale.log_base !== null) {
        validate_is_above(offset_where, band.offset, 0, "float32");
    }
    validate_line_configuration([...where, "line"], band.line);
}

/**
 * Validate the configuration of bands. The offsets which are specified must be in order.
 *
 * @param where Where the configuration is.
 * @param bands The configuration.
 * @param axis The configuration of the axis of the bands' offsets.
 */
export function validate_bands_configuration(where: Where, bands: BandsConfiguration, axis: AxisConfiguration): void {
    for (const [field, band] of [
        ["low", bands.low],
        ["middle", bands.middle],
        ["high", bands.high],
    ] as const) {
        validate_band_configuration([...where, field], band, axis);
    }
    for (const [low_field, high_field] of [
        ["low", "middle"],
        ["middle", "high"],
        ["low", "high"],
    ] as const) {
        validate_is_range(
            [...where, low_field, "offset"],
            bands[low_field].offset,
            [...where, high_field, "offset"],
            bands[high_field].offset,
            "float32",
        );
    }
}

// The default font sizes of a legend, which can be changed only if it is shown.
const LEGEND_FONT_SIZES = [
    ["font_size", 12],
    ["title_font_size", 14],
] as const;

/**
 * Validate the configuration of a legend. Only a legend which is shown may specify its fields, or change the defaults
 * of its font sizes.
 *
 * @param where Where the configuration is.
 * @param legend The configuration.
 */
export function validate_legend_configuration(where: Where, legend: LegendConfiguration): void {
    const unless_shown = (field: string) =>
        new InvalidGraphError(
            [...where, field],
            `can't specify ${location([...where, field])} w/o ${location([...where, "show"])}`,
        );
    for (const [field, value] of [
        ["width", legend.width],
        ["height", legend.height],
        ["column", legend.column],
        ["order", legend.order],
    ] as const) {
        if (value !== null && !legend.show) {
            throw unless_shown(field);
        }
    }

    for (const [field, default_size] of LEGEND_FONT_SIZES) {
        const size = legend[field];
        if (size !== default_size && !legend.show) {
            throw unless_shown(field);
        }
        validate_is_above([...where, field], size, 0, "integer");
    }

    validate_is_above([...where, "width"], legend.width, 0, "integer");
    const height_where = [...where, "height"];
    validate_is_finite(height_where, legend.height, "float32");
    validate_is_above(height_where, legend.height, 0, "float32");
    validate_is_at_most(height_where, legend.height, 1, "float32");
    validate_is_at_least([...where, "column"], legend.column, 1, "integer");
    validate_is_finite([...where, "order"], legend.order, "float32");
}

/**
 * Validate the configuration of sizes. Sizes aren't shown as percents, nor with ticks. A `fixed` size excludes the
 * `scale` and a shown `legend`. Otherwise the `smallest` size and the `span` must be positive.
 *
 * @param where Where the configuration is.
 * @param sizes The configuration.
 */
export function validate_sizes_configuration(where: Where, sizes: SizesConfiguration): void {
    validate_scale_configuration([...where, "scale"], sizes.scale);
    validate_legend_configuration([...where, "legend"], sizes.legend);

    const percent_where = [...where, "scale", "percent"];
    if (sizes.scale.percent) {
        throw new InvalidGraphError(
            percent_where,
            `unsupported ${location(percent_where)}\n(sizes are not shown as percents)`,
        );
    }
    const ticks_digits_where = [...where, "scale", "ticks_digits"];
    if (sizes.scale.ticks_digits !== null) {
        throw new InvalidGraphError(
            ticks_digits_where,
            `unsupported ${location(ticks_digits_where)}\n(sizes are shown without ticks)`,
        );
    }

    if (sizes.fixed !== null) {
        const fixed_where = [...where, "fixed"];
        validate_is_finite(fixed_where, sizes.fixed, "float32");
        validate_is_above(fixed_where, sizes.fixed, 0, "float32");
        if (!is_default_scale(sizes.scale)) {
            throw both_specified(fixed_where, [...where, "scale"]);
        }
        if (sizes.legend.show) {
            throw both_specified(fixed_where, [...where, "legend", "show"]);
        }
    } else {
        for (const [field, value] of [
            ["smallest", sizes.smallest],
            ["span", sizes.span],
        ] as const) {
            validate_is_finite([...where, field], value, "float32");
            validate_is_above([...where, field], value, 0, "float32");
        }
    }
}

// The error of two fields which can't both be specified.
function both_specified(where: Where, other_where: Where): InvalidGraphError {
    return new InvalidGraphError(where, `can't specify both ${location(where)}\nand ${location(other_where)}`);
}

/**
 * Whether a colors configuration's scale uses any of the fields which apply only to numeric colors: the `minimum`, the
 * `maximum`, the `log_base` or `percent`.
 *
 * @param colors The configuration.
 * @returns Whether it does.
 */
export function is_numeric_scale(colors: ColorsConfiguration): boolean {
    const scale = colors.scale;
    return scale.minimum !== null || scale.maximum !== null || scale.log_base !== null || scale.percent;
}

/**
 * The text naming the fields of a colors configuration's scale which apply only to numeric colors, in messages.
 *
 * @param where Where the colors configuration is.
 * @returns The text.
 */
export function numeric_scale_text(where: Where): string {
    return `${location([...where, "scale"])}.(minimum,maximum,log_base,percent)`;
}

/**
 * Validate the configuration of colors. A `fixed` color excludes a `palette`, a numeric scale and a shown `legend`. A
 * palette must be valid, and a categorical palette excludes a numeric scale.
 *
 * @param where Where the configuration is.
 * @param colors The configuration.
 */
export function validate_colors_configuration(where: Where, colors: ColorsConfiguration): void {
    validate_scale_configuration([...where, "scale"], colors.scale);
    validate_legend_configuration([...where, "legend"], colors.legend);

    const palette_where = [...where, "palette"];
    const palette = colors.palette;
    if (colors.fixed !== null) {
        const fixed_where = [...where, "fixed"];
        if (palette !== null) {
            throw both_specified(fixed_where, palette_where);
        }
        if (is_numeric_scale(colors)) {
            throw new InvalidGraphError(
                fixed_where,
                `can't specify both ${location(fixed_where)}\nand any of ${numeric_scale_text(where)}`,
            );
        }
        if (colors.legend.show) {
            throw both_specified(fixed_where, [...where, "legend", "show"]);
        }
        validate_is_color(fixed_where, colors.fixed);
    }

    switch (palette?.kind) {
        case undefined:
        case "AutomaticColors":
            break;
        case "NamedPalette":
            validate_named_palette([...palette_where, "name"], palette.name);
            break;
        case "ContinuousPalette":
            validate_continuous_palette(where, palette, colors.scale);
            break;
        case "CategoricalPalette":
            validate_categorical_palette(palette_where, palette);
            if (is_numeric_scale(colors)) {
                throw new InvalidGraphError(
                    palette_where,
                    `can't specify both categorical ${location(palette_where)}\n` +
                        `and any of ${numeric_scale_text(where)}`,
                );
            }
            break;
    }
}

// The suffixes of a named palette whose parameters are two fractions: zero (`z`) and center (`c`).
const FRACTIONS_SUFFIXES: ReadonlySet<string> = new Set(["z", "c"]);

// The suffixes of a named palette whose parameters are a fraction and a color: overflow (`o`) and underflow (`u`).
const FRACTION_COLOR_SUFFIXES: ReadonlySet<string> = new Set(["o", "u"]);

/**
 * Validate the name of a named palette: a name of {@link NAMED_COLOR_SCALES}, then its suffixes (see
 * {@link NamedPalette}).
 *
 * @param where Where the name is.
 * @param name The name.
 */
export function validate_named_palette(where: Where, name: string): void {
    const [scale_name = "", ...suffixes] = name.split("_");
    if (!NAMED_COLOR_SCALES.has(scale_name)) {
        throw new InvalidGraphError(where, `invalid ${location(where)}: ${scale_name}`);
    }
    for (const suffix of suffixes) {
        if (!is_palette_suffix(suffix.split(":"))) {
            throw new InvalidGraphError(where, `invalid ${location(where)}: ${name}`);
        }
    }
}

// Whether the parts of a suffix of a named palette (split by `:`) are a valid suffix.
function is_palette_suffix(parts: readonly string[]): boolean {
    const [kind, first, second] = parts;
    if (kind === undefined || first === undefined || second === undefined || parts.length !== 3) {
        return parts.length === 1 && kind === "r";
    }
    if (FRACTIONS_SUFFIXES.has(kind)) {
        return is_fraction(first) && is_fraction(second);
    }
    return FRACTION_COLOR_SUFFIXES.has(kind) && is_fraction(first) && is_color(second);
}

// Whether a text is a number from 0 up to (and not including) 1.
function is_fraction(text: string): boolean {
    const number = text.trim() === "" ? NaN : Number(text);
    return number >= 0 && number < 1;
}

// Validate the continuous palette of a colors configuration (`where`): its values are in non-decreasing order, over a
// non-empty range, which along a log scale has a log, and each has a valid color.
function validate_continuous_palette(where: Where, palette: ContinuousPalette, scale: ScaleConfiguration): void {
    const values_where = [...where, "palette", "values"];
    const colors_where = [...where, "palette", "colors"];
    const values = palette.values;
    validate_vector_is_not_empty(values_where, values);
    validate_vector_length(colors_where, palette.colors, values_where, values.length);
    validate_vector_entries(values_where, values, null, (value, value_where, index) => {
        const next_value = values[index + 1];
        if (next_value !== undefined && value > next_value) {
            throw new InvalidGraphError(
                value_where,
                `palette value ${location(value_where)}: ${number_text(value, "float32")}\n` +
                    `is above value ${location([...values_where, index + 1])}: ${number_text(next_value, "float32")}`,
            );
        }
    });
    validate_vector_entries(colors_where, palette.colors, null, (color, color_where) => {
        validate_is_color(color_where, color);
    });
    const last_index = values.length - 1;
    const first_value = values[0] ?? null;
    validate_is_range(
        [...values_where, 0],
        first_value,
        [...values_where, last_index],
        values[last_index] ?? null,
        "float32",
    );
    if (scale.log_base !== null && first_value !== null) {
        validate_is_above(
            [...values_where, 0],
            first_value + scale.log_regularization,
            0,
            "float32",
            `${location(where)}.(palette.values[0] + scale.log_regularization)`,
        );
    }
}

// Validate a categorical palette: it has some keys, each key once, and a valid color for each.
function validate_categorical_palette(where: Where, palette: CategoricalPalette): void {
    const keys_where = [...where, "keys"];
    const colors_where = [...where, "colors"];
    if (palette.keys.length === 0) {
        throw new InvalidGraphError(where, `empty dict ${location(where)}`);
    }
    validate_vector_length(colors_where, palette.colors, keys_where, palette.keys.length);
    validate_vector_entries(keys_where, palette.keys, null, (key, key_where, index) => {
        if (palette.keys.indexOf(key) !== index) {
            throw new InvalidGraphError(key_where, `duplicate key ${location(key_where)}: ${key}`);
        }
    });
    validate_vector_entries(colors_where, palette.colors, null, (color, color_where) => {
        validate_is_color(color_where, color);
    });
}

/**
 * Validate that each of the hover lines of entities has an entry per entity.
 *
 * @param where Where the entities are.
 * @param hover_lines The hover lines of the entities.
 * @param base_where Where the vector which has an entry per entity is.
 * @param n_entities The number of entities.
 */
export function validate_hover_lines_length(
    where: Where,
    hover_lines: readonly VectorHoverLine[],
    base_where: Where,
    n_entities: number,
): void {
    hover_lines.forEach((line, index) => {
        const entries = line.kind === "VectorHoverTexts" ? line.texts : line.values;
        validate_vector_length([...where, "hover_lines", index], entries, base_where, n_entities);
    });
}

/**
 * Validate the `order` of entities which the graph lays out by it: it has an entry per entity.
 *
 * @param where Where the entities are.
 * @param entities The entities.
 * @param base_where Where the vector which has an entry per entity is.
 * @param n_entities The number of entities.
 */
export function validate_entities_order(
    where: Where,
    entities: VectorEntitiesData,
    base_where: Where,
    n_entities: number,
): void {
    validate_vector_length([...where, "order"], entities.order, base_where, n_entities);
}

/** A Plotly object: a trace, the layout, or a part of them, as JSON. */
export type PlotlyObject = Record<string, unknown>;

/** A Plotly figure, as JSON: its traces, its layout, its configuration and its (empty) frames. */
export interface PlotlyFigure {
    /** The traces. */
    readonly data: PlotlyObject[];
    /** The layout. */
    readonly layout: PlotlyObject;
    /** The configuration of the figure's behavior in a page. */
    readonly config: PlotlyObject;
    /** The frames of an animation (none). */
    readonly frames: PlotlyObject[];
}

/** Plotly's default width of a figure, in pixels. */
export const PLOTLY_DEFAULT_WIDTH = 700;

/** Plotly's default height of a figure, in pixels. */
export const PLOTLY_DEFAULT_HEIGHT = 450;

/** A range of values: its `minimum` and its `maximum`. */
export interface Range {
    /** The lowest value. */
    readonly minimum: number;
    /** The highest value. */
    readonly maximum: number;
}

/** A size in pixels, which may be fractional. */
export interface Size {
    /** The width. */
    readonly width: number;
    /** The height. */
    readonly height: number;
}

/**
 * The sine of an angle in degrees, as Julia's `sind` computes it: exactly 0, 1 or -1 at the multiples of 90.
 *
 * @param degrees The angle.
 * @returns The sine.
 */
export function sind(degrees: number): number {
    const reduced = degrees % 360;
    const magnitude = Math.abs(reduced);
    const sign = Math.sign(reduced);
    if (reduced === 0) {
        return reduced;
    } else if (magnitude < 45) {
        return Math.sin(radians(reduced));
    } else if (magnitude <= 135) {
        return sign * Math.cos(radians(90 - magnitude));
    } else if (magnitude === 180) {
        return sign * 0;
    } else if (magnitude < 225) {
        return Math.sin(radians((180 - magnitude) * sign));
    } else if (magnitude <= 315) {
        return -sign * Math.cos(radians(270 - magnitude));
    } else {
        return Math.sin(radians(reduced - sign * 360));
    }
}

/**
 * The cosine of an angle in degrees, as Julia's `cosd` computes it: exactly 0, 1 or -1 at the multiples of 90.
 *
 * @param degrees The angle.
 * @returns The cosine.
 */
export function cosd(degrees: number): number {
    const magnitude = Math.abs(degrees % 360);
    if (magnitude <= 45) {
        return Math.cos(radians(magnitude));
    } else if (magnitude < 135) {
        return Math.sin(radians(90 - magnitude));
    } else if (magnitude <= 225) {
        return -Math.cos(radians(180 - magnitude));
    } else if (magnitude < 315) {
        return Math.sin(radians(magnitude - 270));
    } else {
        return Math.cos(radians(360 - magnitude));
    }
}

/**
 * The angle in degrees of a direction, as Julia's `atand` computes it: from the X axis toward the Y axis, from -180 to
 * 180.
 *
 * @param y The Y of the direction.
 * @param x The X of the direction.
 * @returns The angle.
 */
export function atand(y: number, x: number): number {
    return Math.atan2(y, x) * (180 / Math.PI);
}

// An angle in degrees, in radians.
function radians(degrees: number): number {
    return degrees * (Math.PI / 180);
}

/**
 * The hover text of each entry: its hover lines joined by `<br>`, in their order, or `null` if there are none. A line
 * which the hover of an entry already has is not added again (e.g. when the same property both annotates and groups
 * the entities).
 *
 * @param hover_lines The hover lines.
 * @returns The text of each entry.
 */
export function hover_lines_texts(hover_lines: readonly VectorHoverLine[]): string[] | null {
    let joined_texts: string[] | null = null;
    for (const line of hover_lines) {
        joined_texts = joined_hover_texts(joined_texts, hover_line_texts(line));
    }
    return joined_texts;
}

// The text of each entry of a hover line: its text, or its value prefixed by the line's title (if any). Only values
// which are strings without a format are shown as text.
function hover_line_texts(line: VectorHoverLine): readonly string[] {
    if (line.kind === "VectorHoverTexts") {
        return line.texts;
    }
    const values = line.values;
    if (!is_string_vector(values) || line.hover_format !== null) {
        throw new Error("not implemented: hover values which are numbers, or have a hover_format");
    }
    const title = line.title;
    return title === null ? values : values.map((value) => `${title}: ${value}`);
}

// The hover text of each entry with the `texts` of one more line added below the `joined_texts` of the lines before it,
// unless the entry already has that line.
function joined_hover_texts(joined_texts: readonly string[] | null, texts: readonly string[]): string[] {
    if (joined_texts === null) {
        return [...texts];
    }
    return texts.map((text, index) => {
        const joined_text = joined_texts[index] as string;
        return joined_text.split("<br>").includes(text) ? joined_text : `${joined_text}<br>${text}`;
    });
}
