// The parts shared by all the kinds of graphs: the named color scales and the palettes, the validation of the
// configurations and data which every kind of graph may have, the Plotly figure, angles in degrees, and the texts of
// hover lines.

import plotly_color from "plotly.js/src/components/color/index.js";

import {
    type AbstractGraphConfiguration,
    type AnnotationData,
    type AnnotationSize,
    type AxisConfiguration,
    type BandConfiguration,
    type BandsConfiguration,
    type BundledFont,
    CategoricalPalette,
    type ColorsConfiguration,
    ComputedCategoricalPalette,
    type ComputedCategoricalPaletteOptions,
    type ContinuousPalette,
    type FigureConfiguration,
    type FontConfiguration,
    type GraphSizes,
    type HoverFormat,
    LegendConfiguration,
    type LineConfiguration,
    type MarginsConfiguration,
    type MatrixHoverLine,
    NamedPalette,
    NumberFormat,
    type NumericPalette,
    type Palette,
    type ScaleConfiguration,
    type SizesConfiguration,
    type SubGraphsConfiguration,
    type VectorEntitiesData,
    type VectorHoverLine,
} from "../schema/types.ts";
import { InvalidGraphError, location, type NumberArray, type Where } from "../schema_support.ts";
import * as number_texts from "./number_texts.ts";
import {
    is_color,
    is_string_vector,
    type MatrixSize,
    number_text,
    validate_has_log,
    validate_is_above,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_is_finite,
    validate_is_font_family,
    validate_is_range,
    validate_matrix_size,
    validate_order_is_permutation,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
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

// The color scales of the named palettes which were used so far, by their full names (with their suffixes).
const CACHED_COLOR_SCALES = new Map<string, ContinuousColors>();

/**
 * The color scale of a valid named palette: the scale of {@link NAMED_COLOR_SCALES} its name starts with, changed by
 * each of its suffixes in turn (see {@link NamedPalette}). The scale of each name is computed once.
 *
 * @param name The name of the palette.
 * @returns The color scale.
 */
export function ensure_cached_scale(name: string): ContinuousColors {
    let scale = CACHED_COLOR_SCALES.get(name);
    if (scale === undefined) {
        const [scale_name = "", ...suffixes] = name.split("_");
        scale = NAMED_COLOR_SCALES.get(scale_name);
        if (scale === undefined) {
            throw new Error(`internal error: an invalid named palette: ${name}`);
        }
        for (const suffix of suffixes) {
            scale = suffixed_colors_scale(scale, name, suffix.split(":"));
        }
        CACHED_COLOR_SCALES.set(name, scale);
    }
    return scale;
}

// The color `scale` changed by a suffix of the `name` of a valid named palette, as the `parts` of the suffix (split by
// `:`).
function suffixed_colors_scale(scale: ContinuousColors, name: string, parts: readonly string[]): ContinuousColors {
    const [kind, first = "", second = ""] = parts;
    switch (kind) {
        case "r":
            return reverse_colors_scale(scale);
        case "z":
            return zero_colors_scale(scale, Number(first), Number(second));
        case "c":
            return center_colors_scale(scale, Number(first), Number(second));
        case "o":
            return overflow_colors_scale(scale, Number(first), second);
        case "u":
            return underflow_colors_scale(scale, Number(first), second);
        default:
            throw new Error(`internal error: an invalid named palette: ${name}`);
    }
}

// The color scale in reverse: each value is one minus its value.
function reverse_colors_scale(scale: ContinuousColors): ContinuousColors {
    return scale.map(([value, color]): readonly [number, string] => [1 - value, color]).reverse();
}

// A tiny difference between values of a color scale, which makes 2 entries of it a sharp step between their colors.
const COLORS_SCALE_STEP = 1e-6;

// The color scale with the bottom `value_fraction` of the values white, and the rest of them colored by the top of the
// scale from its `color_fraction`.
function zero_colors_scale(scale: ContinuousColors, value_fraction: number, color_fraction: number): ContinuousColors {
    const result: [number, string][] = [
        [0, "white"],
        [value_fraction - COLORS_SCALE_STEP, "white"],
    ];

    // The first entry of a scale is at 0, which is at most the color fraction.
    let [previous_value, previous_color] = scale[0] as readonly [number, string];
    let is_first = true;
    for (const [value, color] of scale) {
        if (value <= color_fraction) {
            previous_value = value;
            previous_color = color;
            continue;
        }

        if (is_first) {
            is_first = false;
            const alpha = (color_fraction - previous_value) / (value - previous_value);
            // If the color fraction is exactly at the previous entry, its color starts the colored values.
            result.push([
                value_fraction,
                alpha > COLORS_SCALE_STEP
                    ? cut_color(previous_value, previous_color, value, color, alpha)
                    : previous_color,
            ]);
        }

        result.push([((value - color_fraction) * (1 - value_fraction)) / (1 - color_fraction) + value_fraction, color]);
    }

    return with_ends(result);
}

// The color scale with the middle `value_fraction` of the values white, and the rest of them colored by the scale
// without its middle `color_fraction`.
function center_colors_scale(
    scale: ContinuousColors,
    value_fraction: number,
    color_fraction: number,
): ContinuousColors {
    const result: [number, string][] = [];
    const low_value_fraction = 0.5 - value_fraction / 2;
    const high_value_fraction = 0.5 + value_fraction / 2;
    const low_color_fraction = 0.5 - color_fraction / 2;
    const high_color_fraction = 0.5 + color_fraction / 2;

    // The first entry of a scale is at 0, which is below the middle color fraction.
    let [previous_value, previous_color] = scale[0] as readonly [number, string];
    let is_first_in_middle = true;
    let is_first_in_high = true;
    for (const [value, color] of scale) {
        if (value <= low_color_fraction) {
            previous_value = value;
            previous_color = color;
            result.push([(value * low_value_fraction) / low_color_fraction, color]);
            continue;
        }

        if (is_first_in_middle) {
            is_first_in_middle = false;
            const alpha = (low_color_fraction - previous_value) / (value - previous_value);
            // If the color fraction is exactly at the previous entry, it was already placed at the value fraction.
            if (alpha > COLORS_SCALE_STEP) {
                result.push([low_value_fraction, cut_color(previous_value, previous_color, value, color, alpha)]);
            }
            result.push([low_value_fraction + COLORS_SCALE_STEP, "white"]);
            result.push([high_value_fraction - COLORS_SCALE_STEP, "white"]);
        }

        if (value < high_color_fraction) {
            previous_value = value;
            previous_color = color;
            continue;
        }

        if (is_first_in_high) {
            is_first_in_high = false;
            const alpha = (high_color_fraction - previous_value) / (value - previous_value);
            if (alpha > COLORS_SCALE_STEP) {
                result.push([high_value_fraction, cut_color(previous_value, previous_color, value, color, alpha)]);
            }
        }

        result.push([
            ((value - high_color_fraction) * (1 - high_value_fraction)) / (1 - high_color_fraction) +
                high_value_fraction,
            color,
        ]);
    }

    return with_ends(result);
}

// The color at a cut of a color scale, an `alpha` of the way from its entry at the `low_value` (of the `low_color`) to
// its next entry, at the `high_value` (of the `high_color`). A cut in a sharp step (see `COLORS_SCALE_STEP`) takes the
// color above it, so a color such as `transparent` isn't blended away.
function cut_color(
    low_value: number,
    low_color: string,
    high_value: number,
    high_color: string,
    alpha: number,
): string {
    return high_value - low_value < 2 * COLORS_SCALE_STEP ? high_color : blended_color(low_color, high_color, alpha);
}

// The color scale for the bottom of the values, from 0 up to one minus the `value_fraction`, and the `overflow_color`
// for the rest of them.
function overflow_colors_scale(
    scale: ContinuousColors,
    value_fraction: number,
    overflow_color: string,
): ContinuousColors {
    return with_ends([
        ...scale.map(([value, color]): [number, string] => [value * (1 - value_fraction), color]),
        [1 - value_fraction + COLORS_SCALE_STEP, overflow_color],
        [1, overflow_color],
    ]);
}

// The `underflow_color` for the bottom `value_fraction` of the values, and the color scale for the rest of them.
function underflow_colors_scale(
    scale: ContinuousColors,
    value_fraction: number,
    underflow_color: string,
): ContinuousColors {
    return with_ends([
        [0, underflow_color],
        [value_fraction - COLORS_SCALE_STEP, underflow_color],
        ...scale.map(([value, color]): [number, string] => [value * (1 - value_fraction) + value_fraction, color]),
    ]);
}

// The color scale, with its first value exactly 0 and its last value exactly 1.
function with_ends(scale: [number, string][]): ContinuousColors {
    const first = scale[0] as [number, string];
    const last = scale[scale.length - 1] as [number, string];
    first[0] = 0;
    last[0] = 1;
    return scale;
}

/**
 * The colors of a categorical palette by their categories, in the palette's order.
 *
 * @param palette The palette.
 * @returns The color of each category.
 */
export function categorical_colors_dict(palette: CategoricalPalette): ReadonlyMap<string, string> {
    return new Map(palette.categories.map((category, index) => [category, palette.colors[index] as string]));
}

/**
 * The color of the entities whose categorical value is empty, by default. The `HSV` color scale of a computed palette
 * holds only fully saturated colors, and this isn't one of them.
 */
export const EMPTY_CATEGORY_COLOR = "grey";

/**
 * A categorical palette of some values, whose colors are taken from a color scale when the graph is drawn (see
 * {@link ComputedCategoricalPalette}). It is only checked then.
 *
 * @param values The values, in any order, possibly repeated.
 * @param options The options: the color scale (by default, the named palette `HSV`), and the color of the empty value
 * (by default, {@link EMPTY_CATEGORY_COLOR}).
 * @returns The palette.
 */
export function categorical_palette(
    values: readonly string[],
    options: Omit<ComputedCategoricalPaletteOptions, "categories"> = {},
): ComputedCategoricalPalette {
    return new ComputedCategoricalPalette({ ...options, categories: [...values] });
}

/**
 * Whether a palette gives each category its color: a {@link CategoricalPalette}, or a
 * {@link ComputedCategoricalPalette} (but not {@link AutomaticColors}, whose colors Plotly picks).
 *
 * @param palette The palette (if any).
 * @returns Whether it is categorical.
 */
export function is_categorical_palette(
    palette: Palette | null,
): palette is CategoricalPalette | ComputedCategoricalPalette {
    return palette?.kind === "CategoricalPalette" || palette?.kind === "ComputedCategoricalPalette";
}

/** A palette as it is drawn: any {@link Palette} but a {@link ComputedCategoricalPalette}. */
export type DrawnPalette = Exclude<Palette, ComputedCategoricalPalette>;

/**
 * A palette as it is drawn: a valid {@link ComputedCategoricalPalette} is replaced by its {@link CategoricalPalette},
 * and any other palette is itself.
 *
 * @param palette The palette (if any).
 * @returns The drawn palette (if any).
 */
export function drawn_palette(palette: Palette | null): DrawnPalette | null {
    if (!(palette instanceof ComputedCategoricalPalette)) {
        return palette;
    }
    const colors = computed_categorical_colors(
        palette.categories,
        numeric_palette_scale(palette.palette),
        palette.empty_color,
    );
    return new CategoricalPalette({ categories: [...colors.keys()], colors: [...colors.values()] });
}

/**
 * The colors of some categories, taken from a color scale: each of the (unique) non-empty categories, sorted by their
 * UTF-16 code units, gets the color of the scale at `index / n`, where `index` (from 1) is its place among the `n` of
 * them, so the colors of a cyclical scale (such as `HSV`) don't repeat. The empty category, if it is one of them, gets
 * the `empty_color`, after the others.
 *
 * @param categories The categories, in any order, possibly repeated.
 * @param scale The color scale.
 * @param empty_color The color of the empty category, which is `null` only if it isn't one of the categories.
 * @returns The color of each category.
 */
export function computed_categorical_colors(
    categories: readonly string[],
    scale: ContinuousColors,
    empty_color: string | null,
): ReadonlyMap<string, string> {
    const unique_categories = new Set(categories);
    const has_empty = unique_categories.delete("");
    const sorted_categories = [...unique_categories].sort();
    const fraction = 1 / sorted_categories.length;
    const colors = new Map(
        sorted_categories.map((category, index) => [category, interpolate_color(scale, (index + 1) * fraction)]),
    );
    if (has_empty) {
        colors.set("", empty_color as string);
    }
    return colors;
}

// The color scale of a valid numeric palette: the scale of a named palette, or a continuous palette with its values
// stretched to be from 0 to 1.
function numeric_palette_scale(palette: NumericPalette): ContinuousColors {
    if (palette instanceof NamedPalette) {
        return ensure_cached_scale(palette.name);
    }
    const values = palette.values;
    const first_value = values[0] as number;
    const span = (values[values.length - 1] as number) - first_value;
    return with_ends(
        Array.from(values, (value, index): [number, string] => [
            (value - first_value) / span,
            palette.colors[index] as string,
        ]),
    );
}

// The color at a `value` (from 0 to 1) of a continuous color `scale`, blended in linear sRGB.
function interpolate_color(scale: ContinuousColors, value: number): string {
    const [low_color, high_color, fraction] = palette_segment(scale, value);
    return blended_color(low_color, high_color, fraction);
}

/**
 * The entries of a continuous color scale around a value: the color of the entry at or below it, the color of the
 * entry at or above it, and the fraction of the way from the first to the second. At an entry, both colors are its
 * color, and the fraction is 0.
 *
 * @param scale The color scale.
 * @param value The value, from 0 to 1.
 * @returns The low color, the high color, and the fraction.
 */
export function palette_segment(scale: ContinuousColors, value: number): readonly [string, string, number] {
    const high_index = scale.findIndex(([entry_value]) => entry_value >= value);
    const [high_value, high_color] = scale[high_index] as readonly [number, string];
    if (high_value === value) {
        return [high_color, high_color, 0];
    }
    const [low_value, low_color] = scale[high_index - 1] as readonly [number, string];
    return [low_color, high_color, (value - low_value) / (high_value - low_value)];
}

// The color which is a `fraction` of the way from the `low_color` to the `high_color`, blended in linear sRGB (which
// gives the same bytes as blending in the CIE XYZ color space, a linear map of it), as an upper case hex color. A blend
// of a color with itself is that color, as it is given.
function blended_color(low_color: string, high_color: string, fraction: number): string {
    if (low_color === high_color) {
        return low_color;
    }
    const high_linear = linear_rgb(high_color);
    return linear_rgb_hex(
        linear_rgb(low_color).map((low, index) => low * (1 - fraction) + (high_linear[index] as number) * fraction),
    );
}

// A color which Plotly accepts, in linear sRGB.
function linear_rgb(color: string): readonly number[] {
    const { r, g, b } = plotly_color.parse(color);
    return [r, g, b].map((channel) => (channel > 0.04045 ? ((channel + 0.055) / 1.055) ** 2.4 : channel / 12.92));
}

// The upper case hex sRGB color of a linear sRGB color, with each channel clamped to its gamut.
function linear_rgb_hex(linear_channels: readonly number[]): string {
    const channels = linear_channels.map((linear) => {
        const channel = linear > 0.0031308 ? 1.055 * linear ** (1 / 2.4) - 0.055 : 12.92 * linear;
        const byte = Math.round(Math.min(Math.max(channel, 0), 1) * 255);
        return byte.toString(16).toUpperCase().padStart(2, "0");
    });
    return `#${channels.join("")}`;
}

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
 * Validate the configuration of the font of a text. Its `size` is positive.
 *
 * @param where Where the configuration is.
 * @param font The configuration.
 */
export function validate_font_configuration(where: Where, font: FontConfiguration): void {
    validate_is_above([...where, "size"], font.size, 0, "integer");
}

/**
 * Whether the configuration of the font of a text is left at the default of its field.
 *
 * @param font The configuration.
 * @param default_font The default of its field.
 * @returns Whether it is.
 */
export function is_default_font(font: FontConfiguration, default_font: FontConfiguration): boolean {
    return (
        font.size === default_font.size &&
        font.is_bold === default_font.is_bold &&
        font.is_italic === default_font.is_italic
    );
}

/**
 * The name of the face of a font: `regular`, `bold`, `italic` or `bold italic`.
 *
 * @param font Whether the font is bold, and whether it is italic (e.g. a `FontConfiguration` or a `BundledFont`).
 * @returns The name.
 */
export function face_name(font: { readonly is_bold: boolean; readonly is_italic: boolean }): string {
    if (font.is_bold) {
        return font.is_italic ? "bold italic" : "bold";
    }
    return font.is_italic ? "italic" : "regular";
}

/**
 * Validate the configuration of a figure. A dimension may be given by its `size` or its `data_size`, not both. The
 * `font_family` is a CSS font-family list, and the `fonts` are valid (see {@link validate_bundled_fonts}).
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
    validate_font_configuration([...where, "title_font"], figure.title_font);
    validate_is_at_least([...where, "legends_gap"], figure.legends_gap, 0, "integer");
    validate_is_color([...where, "background_color"], figure.background_color);
    validate_is_color([...where, "paper_color"], figure.paper_color);
    validate_is_font_family([...where, "font_family"], figure.font_family);
    validate_bundled_fonts([...where, "fonts"], figure.fonts);
}

/**
 * Validate the fonts which a figure bundles. Each font's `family` isn't empty. Its `url` is an `http:` or an `https:`
 * URL. Its `integrity` is a Subresource Integrity hash of one SHA-256, SHA-384 or SHA-512 digest. A face of a family
 * (whose name is compared ignoring case) is bundled from one URL only, which the fonts may repeat.
 *
 * @param where Where the fonts are.
 * @param fonts The fonts.
 */
export function validate_bundled_fonts(where: Where, fonts: readonly BundledFont[]): void {
    // The index of the first font of each face of each family, by the family's name in lower case and the face's name.
    const face_indices = new Map<string, number>();
    fonts.forEach((font, index) => {
        validate_bundled_font([...where, index], font);
        const key = `${font.family.toLowerCase()}\n${face_name(font)}`;
        const face_index = face_indices.get(key);
        if (face_index === undefined) {
            face_indices.set(key, index);
            return;
        }
        const face_url = (fonts[face_index] as BundledFont).url;
        if (face_url !== font.url) {
            const url_where = [...where, index, "url"];
            throw new InvalidGraphError(
                url_where,
                `can't specify both ${location([...where, face_index, "url"])}: ${face_url}\n` +
                    `and ${location(url_where)}: ${font.url}\n` +
                    `for the ${face_name(font)} face of the font family: ${font.family}`,
            );
        }
    });
}

// A Subresource Integrity hash: one SHA-256, SHA-384 or SHA-512 digest, in padded base64.
const INTEGRITY_HASH = /^(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==)$/;

// Validate a font which a figure bundles (see `validate_bundled_fonts`).
function validate_bundled_font(where: Where, font: BundledFont): void {
    const family_where = [...where, "family"];
    if (font.family.trim() === "") {
        throw new InvalidGraphError(family_where, `empty ${location(family_where)}`);
    }

    const url_where = [...where, "url"];
    const protocol = URL.canParse(font.url) ? new URL(font.url).protocol : null;
    if (protocol !== "http:" && protocol !== "https:") {
        throw new InvalidGraphError(
            url_where,
            `unsupported ${location(url_where)}: ${font.url}\nis not an http: or an https: URL`,
        );
    }

    const integrity_where = [...where, "integrity"];
    if (!INTEGRITY_HASH.test(font.integrity)) {
        throw new InvalidGraphError(
            integrity_where,
            `invalid ${location(integrity_where)}: ${font.integrity}\n` +
                "is not a sha256, sha384 or sha512 Subresource Integrity hash",
        );
    }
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
            validate_has_log([...where, field], value, where, scale.log_regularization, "float32");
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

    validate_ticks_angle([...where, "ticks_angle"], axis.ticks_angle);

    validate_font_configuration([...where, "ticks_font"], axis.ticks_font);
    validate_is_color([...where, "grid_color"], axis.grid_color);
    validate_font_configuration([...where, "title_font"], axis.title_font);
}

/**
 * Validate the angle of the tick labels of an axis (if it is specified): a finite angle from -90 to 90 degrees.
 *
 * @param where Where the angle is.
 * @param ticks_angle The angle.
 */
export function validate_ticks_angle(where: Where, ticks_angle: number | null): void {
    validate_is_finite(where, ticks_angle, "float32");
    validate_is_at_least(where, ticks_angle, -90, "float32");
    validate_is_at_most(where, ticks_angle, 90, "float32");
}

/**
 * What a graph draws of one of its axes. Each fact holds unless the reason it doesn't is given: whether the axis has a
 * title, whether it has ticks, whether it is numeric (has a scale and a grid), and whether it is positioned.
 */
export interface AxisFacts {
    /** Why the axis has no title (by default, none: it has one). */
    readonly no_title_reason?: string | null;
    /** Why the axis has no ticks (by default, none: it has them). */
    readonly no_ticks_reason?: string | null;
    /** Why the axis isn't numeric (by default, none: it is). */
    readonly not_numeric_reason?: string | null;
    /** Why the axis isn't positioned (by default, none: it is). */
    readonly not_positioned_reason?: string | null;
}

/** Why an axis which isn't positioned has no position. */
export const NOT_POSITIONED_REASON = "for an axis which isn't positioned";

/** The paths of the leaf fields of the configuration of an axis, in their order in the schema. */
export const AXIS_FIELD_PATHS: readonly string[] = [
    "scale.minimum",
    "scale.maximum",
    "scale.include_hidden",
    "scale.log_base",
    "scale.log_regularization",
    "scale.percent",
    "scale.ticks_digits",
    "position",
    "position_value",
    "show_ticks",
    "ticks_angle",
    "ticks_font.size",
    "ticks_font.is_bold",
    "ticks_font.is_italic",
    "show_grid",
    "grid_color",
    "title",
    "title_font.size",
    "title_font.is_bold",
    "title_font.is_italic",
];

// The value of the field at the dotted `path` in a `value`.
function field_value(value: object, path: string): unknown {
    let field_value: unknown = value;
    for (const field of path.split(".")) {
        if (typeof field_value !== "object" || field_value === null || !(field in field_value)) {
            throw new InvalidGraphError(null, `not a field of the configuration: ${path}`);
        }
        field_value = (field_value as Record<string, unknown>)[field];
    }
    return field_value;
}

// The default configuration of the same kind of graph as a `configuration`.
function default_configuration(configuration: AbstractGraphConfiguration): AbstractGraphConfiguration {
    const configuration_class = configuration.constructor as new () => AbstractGraphConfiguration;
    return new configuration_class();
}

/** The options of {@link is_specified_field} and `is_relevant_field`. */
export interface PathOptions {
    /** The names of the fields leading to a field of a configuration, joined by dots. */
    readonly path: string;
}

/**
 * Whether the field at the `path` (e.g., `"density_axis.ticks_font.size"`) of the configuration of a graph is
 * specified. That is, whether it differs from the same field of the default configuration of the same kind of graph.
 *
 * @param configuration The configuration.
 * @param options The options: the path of the field.
 * @returns Whether it is specified.
 * @throws {InvalidGraphError} If the configuration has no field at the `path`.
 */
export function is_specified_field(configuration: AbstractGraphConfiguration, options: PathOptions): boolean {
    const { path } = options;
    return !Object.is(field_value(configuration, path), field_value(default_configuration(configuration), path));
}

/**
 * Why a graph doesn't draw a leaf field of one of its axes (see `is_relevant_field`), or `null` if it does.
 *
 * @param axis_field The field of the axis in the configuration of the graph (e.g., `"density_axis"`).
 * @param axis The configuration of the axis.
 * @param axis_path The names of the fields leading to the field in the axis, joined by dots.
 * @param facts What the graph draws of the axis.
 * @returns Why the graph doesn't draw the field, or `null` if it does.
 * @throws {InvalidGraphError} If the `axis_path` isn't a leaf field of an axis.
 */
export function irrelevant_axis_field_reason(
    axis_field: string,
    axis: AxisConfiguration,
    axis_path: string,
    facts: AxisFacts,
): string | null {
    const hidden_ticks_reason = axis.show_ticks ? null : `for graph.configuration.${axis_field}.show_ticks: false`;
    const hidden_grid_reason = axis.show_grid ? null : `for graph.configuration.${axis_field}.show_grid: false`;

    if (axis_path === "scale.ticks_digits") {
        return facts.no_ticks_reason ?? hidden_ticks_reason ?? facts.not_numeric_reason ?? null;
    } else if (axis_path.startsWith("scale.")) {
        return facts.not_numeric_reason ?? null;
    } else if (axis_path === "position" || axis_path === "position_value") {
        return facts.not_positioned_reason ?? null;
    } else if (axis_path === "show_ticks") {
        return facts.no_ticks_reason ?? null;
    } else if (axis_path === "ticks_angle" || axis_path.startsWith("ticks_font.")) {
        return facts.no_ticks_reason ?? hidden_ticks_reason;
    } else if (axis_path === "show_grid") {
        return facts.not_numeric_reason ?? null;
    } else if (axis_path === "grid_color") {
        return facts.not_numeric_reason ?? hidden_grid_reason;
    } else if (axis_path === "title" || axis_path.startsWith("title_font.")) {
        return facts.no_title_reason ?? null;
    } else {
        throw new InvalidGraphError(null, `not a leaf field of an axis: ${axis_field}.${axis_path}`);
    }
}

/**
 * Validate that a graph draws each specified field (see {@link is_specified_field}) of one of its axes (see
 * {@link irrelevant_axis_field_reason}), in the order of the fields. This is done after the rules of the axis' values.
 *
 * @param where Where the configuration of the graph is.
 * @param configuration The configuration of the graph.
 * @param axis_field The field of the axis in the configuration.
 * @param facts What the graph draws of the axis.
 */
export function validate_axis_fields(
    where: Where,
    configuration: AbstractGraphConfiguration,
    axis_field: string,
    facts: AxisFacts,
): void {
    const axis = field_value(configuration, axis_field) as AxisConfiguration;
    const defaults = default_configuration(configuration);
    for (const axis_path of AXIS_FIELD_PATHS) {
        const path = `${axis_field}.${axis_path}`;
        if (!Object.is(field_value(configuration, path), field_value(defaults, path))) {
            const reason = irrelevant_axis_field_reason(axis_field, axis, axis_path, facts);
            if (reason !== null) {
                const field_where = [...where, ...path.split(".")];
                throw new InvalidGraphError(field_where, `no effect for specified ${location(field_where)}\n${reason}`);
            }
        }
    }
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
 * Validate the configuration of a band. Along a log scale axis (if any), its offset must be positive.
 *
 * @param where Where the configuration is.
 * @param band The configuration.
 * @param axis The configuration of the axis of the band's offset, if any.
 */
export function validate_band_configuration(
    where: Where,
    band: BandConfiguration,
    axis: AxisConfiguration | null = null,
): void {
    const offset_where = [...where, "offset"];
    validate_is_finite(offset_where, band.offset, "float32");
    if (axis !== null && axis.scale.log_base !== null) {
        validate_is_above(offset_where, band.offset, 0, "float32");
    }
    validate_line_configuration([...where, "line"], band.line);
}

/**
 * Validate the configuration of bands. The offsets which are specified must be in order.
 *
 * @param where Where the configuration is.
 * @param bands The configuration.
 * @param axis The configuration of the axis of the bands' offsets, if any.
 */
export function validate_bands_configuration(
    where: Where,
    bands: BandsConfiguration,
    axis: AxisConfiguration | null = null,
): void {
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

// The configuration of a legend left at its defaults. Its fonts can be changed only if it is shown.
const DEFAULT_LEGEND = new LegendConfiguration();

/**
 * Validate the configuration of a legend. Only a legend which is shown may specify its fields, or change the defaults
 * of its fonts.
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

    for (const field of ["font", "title_font"] as const) {
        const font = legend[field];
        if (!is_default_font(font, DEFAULT_LEGEND[field]) && !legend.show) {
            throw unless_shown(field);
        }
        validate_font_configuration([...where, field], font);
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
 * palette must be valid, and a categorical palette excludes a numeric scale. Only the points colors of a points graph
 * can be `by_density`, which excludes a `fixed` color and a categorical palette.
 *
 * @param where Where the configuration is.
 * @param colors The configuration.
 * @param can_be_by_density Whether these are the points colors of a points graph.
 */
export function validate_colors_configuration(
    where: Where,
    colors: ColorsConfiguration,
    can_be_by_density = false,
): void {
    validate_scale_configuration([...where, "scale"], colors.scale);
    validate_legend_configuration([...where, "legend"], colors.legend);

    const palette_where = [...where, "palette"];
    const palette = colors.palette;
    if (colors.by_density) {
        const by_density_where = [...where, "by_density"];
        if (!can_be_by_density) {
            throw new InvalidGraphError(by_density_where, `can't specify ${location(by_density_where)}`);
        }
        if (colors.fixed !== null) {
            throw both_specified(by_density_where, [...where, "fixed"]);
        }
        if (
            palette?.kind === "CategoricalPalette" ||
            palette?.kind === "ComputedCategoricalPalette" ||
            palette?.kind === "AutomaticColors"
        ) {
            throw new InvalidGraphError(
                palette_where,
                `can't specify both categorical ${location(palette_where)}\nand ${location(by_density_where)}`,
            );
        }
    }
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
            break;
        case "AutomaticColors":
            if (palette.empty_color !== null) {
                validate_is_color([...palette_where, "empty_color"], palette.empty_color);
            }
            break;
        case "NamedPalette":
            validate_named_palette([...palette_where, "name"], palette.name);
            break;
        case "ContinuousPalette":
            validate_continuous_palette(where, palette, colors.scale);
            break;
        case "CategoricalPalette":
        case "ComputedCategoricalPalette":
            if (palette.kind === "CategoricalPalette") {
                validate_categorical_palette(palette_where, palette);
            } else {
                validate_computed_categorical_palette(palette_where, palette);
            }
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
// non-empty range, which along a log scale has a log, and each has a valid color. The scale's `minimum` is below the
// range's end, and its `maximum` is above the range's start.
function validate_continuous_palette(where: Where, palette: ContinuousPalette, scale: ScaleConfiguration): void {
    const values_where = [...where, "palette", "values"];
    validate_continuous_palette_entries([...where, "palette"], palette);
    const values = palette.values;
    const last_index = values.length - 1;
    const first_value = values[0] as number;
    const last_value = values[last_index] as number;

    // A scale which clamps all the palette's values to its `minimum` or `maximum` leaves no range of colors.
    const minimum_where = [...where, "scale", "minimum"];
    if (scale.minimum !== null && scale.minimum >= last_value) {
        throw new InvalidGraphError(
            minimum_where,
            `range low limit ${location(minimum_where)}: ${number_text(scale.minimum, "float32")}\n` +
                `is not below palette value ${location([...values_where, last_index])}: ` +
                number_text(last_value, "float32"),
        );
    }
    const maximum_where = [...where, "scale", "maximum"];
    if (scale.maximum !== null && scale.maximum <= first_value) {
        throw new InvalidGraphError(
            maximum_where,
            `range high limit ${location(maximum_where)}: ${number_text(scale.maximum, "float32")}\n` +
                `is not above palette value ${location([...values_where, 0])}: ${number_text(first_value, "float32")}`,
        );
    }
    if (scale.log_base !== null) {
        validate_has_log([...values_where, 0], first_value, [...where, "scale"], scale.log_regularization, "float32");
    }
}

// Validate the entries of a continuous palette (`where`): its values are in non-decreasing order, over a non-empty
// range, and each has a valid color.
function validate_continuous_palette_entries(where: Where, palette: ContinuousPalette): void {
    const values_where = [...where, "values"];
    const colors_where = [...where, "colors"];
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
    const last_value = values[last_index] ?? null;
    validate_is_range([...values_where, 0], first_value, [...values_where, last_index], last_value, "float32");
}

// Validate a categorical palette: it has some categories, each once, and a valid color for each.
function validate_categorical_palette(where: Where, palette: CategoricalPalette): void {
    const categories_where = [...where, "categories"];
    const colors_where = [...where, "colors"];
    if (palette.categories.length === 0) {
        throw new InvalidGraphError(where, `empty dict ${location(where)}`);
    }
    validate_vector_length(colors_where, palette.colors, categories_where, palette.categories.length);
    validate_vector_entries(categories_where, palette.categories, null, (category, category_where, index) => {
        if (palette.categories.indexOf(category) !== index) {
            throw new InvalidGraphError(category_where, `duplicate category ${location(category_where)}: ${category}`);
        }
    });
    validate_vector_entries(colors_where, palette.colors, null, (color, color_where) => {
        validate_is_color(color_where, color);
    });
}

// Validate a computed categorical palette: it has some categories, a valid color scale, and a valid `empty_color`,
// which is `null` only if no category is empty.
function validate_computed_categorical_palette(where: Where, palette: ComputedCategoricalPalette): void {
    const categories_where = [...where, "categories"];
    validate_vector_is_not_empty(categories_where, palette.categories);
    const scale_where = [...where, "palette"];
    const scale = palette.palette;
    if (scale instanceof NamedPalette) {
        validate_named_palette([...scale_where, "name"], scale.name);
    } else {
        validate_continuous_palette_entries(scale_where, scale);
    }
    const empty_color_where = [...where, "empty_color"];
    if (palette.empty_color !== null) {
        validate_is_color(empty_color_where, palette.empty_color);
    } else {
        const empty_index = palette.categories.indexOf("");
        if (empty_index >= 0) {
            const empty_where = [...categories_where, empty_index];
            throw new InvalidGraphError(
                empty_where,
                `empty ${location(empty_where)}\nfor ${location(empty_color_where)}: null`,
            );
        }
    }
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
 * Validate that each of the hover lines of the cells of a matrix has an entry per cell.
 *
 * @param where Where the cells are.
 * @param hover_lines The hover lines of the cells.
 * @param base_where Where the matrix which has an entry per cell is.
 * @param expected_size The size of that matrix.
 */
export function validate_hover_lines_size(
    where: Where,
    hover_lines: readonly MatrixHoverLine[],
    base_where: Where,
    expected_size: MatrixSize,
): void {
    hover_lines.forEach((line, index) => {
        const entries = line.kind === "MatrixHoverTexts" ? line.texts : line.values;
        validate_matrix_size([...where, "hover_lines", index], entries, base_where, expected_size);
    });
}

/**
 * Validate that at least one of the parts of a graph (series, distributions, lines) is shown.
 *
 * @param where Where the parts are.
 * @param parts The parts.
 */
export function validate_some_are_shown(where: Where, parts: readonly { readonly is_shown: boolean }[]): void {
    if (!parts.some((part) => part.is_shown)) {
        throw new InvalidGraphError(where, `no is_shown ${location(where)}`);
    }
}

/**
 * Validate the hover formats of the hover lines of some entities, or of the cells of a matrix. Only numbers have a
 * format. A fixed number of digits is at least 0, and a number of significant digits is at least 1. A number or a
 * percent format has exactly one of these.
 *
 * @param where Where the entities or the cells are.
 * @param hover_lines The hover lines of the entities or the cells.
 */
export function validate_hover_formats(
    where: Where,
    hover_lines: readonly (VectorHoverLine | MatrixHoverLine)[],
): void {
    hover_lines.forEach((line, index) => {
        if ((line.kind === "VectorHoverValues" || line.kind === "MatrixHoverValues") && line.hover_format !== null) {
            const line_where = [...where, "hover_lines", index];
            const format_where = [...line_where, "hover_format"];
            const values = line.kind === "VectorHoverValues" ? line.values : line.values.values;
            if (is_string_vector(values)) {
                const values_where = [...line_where, "values"];
                throw new InvalidGraphError(
                    format_where,
                    `can't specify ${location(format_where)}\nfor the strings in ${location(values_where)}`,
                );
            }
            validate_hover_format(format_where, line.hover_format);
        }
    });
}

// Validate the numbers of digits of a hover format.
function validate_hover_format(where: Where, hover_format: HoverFormat): void {
    switch (hover_format.kind) {
        case "LogFormat":
            validate_hover_format([...where, "format"], hover_format.format);
            break;
        case "ScientificFormat":
            validate_is_at_least([...where, "digits"], hover_format.digits, 0, "integer");
            break;
        case "NumberFormat":
        case "PercentFormat": {
            const digits_where = [...where, "digits"];
            const sigdigits_where = [...where, "sigdigits"];
            if (hover_format.digits !== null && hover_format.sigdigits !== null) {
                throw both_specified(digits_where, sigdigits_where);
            }
            if (hover_format.digits === null && hover_format.sigdigits === null) {
                throw new InvalidGraphError(
                    digits_where,
                    `must specify ${location(digits_where)}\nor ${location(sigdigits_where)}`,
                );
            }
            validate_is_at_least(digits_where, hover_format.digits, 0, "integer");
            validate_is_at_least(sigdigits_where, hover_format.sigdigits, 1, "integer");
            break;
        }
    }
}

/**
 * Validate the `order` of entities. Where the graph lays the entities out by it, it lists each entity exactly once.
 * Where the graph would ignore it, it is rejected.
 *
 * @param where Where the entities are.
 * @param entities The entities.
 * @param base_where Where the vector which has an entry per entity is.
 * @param n_entities The number of entities.
 * @param options Whether the graph lays the entities out by their order.
 */
export function validate_entities_order(
    where: Where,
    entities: VectorEntitiesData,
    base_where: Where,
    n_entities: number,
    options: { readonly is_ordered: boolean },
): void {
    const order_where = [...where, "order"];
    if (options.is_ordered) {
        validate_vector_length(order_where, entities.order, base_where, n_entities);
        validate_order_is_permutation(order_where, entities.order);
    } else if (entities.order !== null) {
        throw new InvalidGraphError(order_where, `no effect for specified ${location(order_where)}`);
    }
}

/**
 * Validate the annotations of the entries of an axis, and their order (if any), which lists each annotation exactly
 * once.
 *
 * @param where Where the data which holds the `annotations` and their `annotations_order` is.
 * @param data The annotations and their order.
 * @param base_where Where the vector which has an entry per entry of the axis is.
 * @param n_entries The number of entries of the axis.
 * @param mask The mask of the shown entries of the axis, if any.
 */
export function validate_annotations(
    where: Where,
    data: { readonly annotations: readonly AnnotationData[]; readonly annotations_order: ArrayLike<number> | null },
    base_where: Where,
    n_entries: number,
    mask: readonly boolean[] | null,
): void {
    const annotations_where = [...where, "annotations"];
    validate_vector_entries(annotations_where, data.annotations, null, (annotation, annotation_where) => {
        validate_annotation_data(annotation_where, annotation, base_where, n_entries, mask);
    });
    const order_where = [...where, "annotations_order"];
    validate_vector_length(order_where, data.annotations_order, annotations_where, data.annotations.length);
    validate_order_is_permutation(order_where, data.annotations_order);
}

// Validate an annotation (at `where`) of the `n_entries` of an axis. The vector at `base_where` has that many entries.
// The annotation's colors are part of its data, and can't be `fixed`. It has a finite value per entry. Without a
// palette, string values are colors. A value of a shown entry (by the `mask`, if any) of automatic colors without an
// `empty_color` can't be empty.
function validate_annotation_data(
    where: Where,
    annotation: AnnotationData,
    base_where: Where,
    n_entries: number,
    mask: readonly boolean[] | null,
): void {
    validate_colors_configuration([...where, "colors"], annotation.colors);

    const fixed_where = [...where, "colors", "fixed"];
    if (annotation.colors.fixed !== null) {
        throw new InvalidGraphError(fixed_where, `can't specify ${location(fixed_where)}`);
    }

    const values_where = [...where, "values", "vector"];
    const values = annotation.values.vector;
    if (values === null) {
        throw new InvalidGraphError(values_where, `must specify ${location(values_where)}`);
    }

    validate_vector_length(values_where, values, base_where, n_entries);
    validate_vector_is_finite(values_where, values);

    // Plotly silently draws an invalid color name black.
    const palette = annotation.colors.palette;
    if (palette === null && is_string_vector(values)) {
        validate_vector_entries(values_where, values, null, (color, color_where) => {
            validate_is_color(color_where, color);
        });
    } else if (palette?.kind === "AutomaticColors" && palette.empty_color === null && is_string_vector(values)) {
        validate_vector_entries(values_where, values, mask, (value, value_where) => {
            if (value === "") {
                const empty_color_where = [...where, "colors", "palette", "empty_color"];
                throw new InvalidGraphError(
                    value_where,
                    `empty ${location(value_where)}\nfor ${location(empty_color_where)}: null`,
                );
            }
        });
    }
}

/**
 * Validate the sizes of the annotations of an axis: each is some pixels, and the gap after it is at least 0.
 *
 * @param where Where the sizes are.
 * @param annotation_size The sizes.
 */
export function validate_annotation_size(where: Where, annotation_size: AnnotationSize): void {
    validate_is_above([...where, "size"], annotation_size.size, 0, "integer");
    validate_is_at_least([...where, "gap"], annotation_size.gap, 0, "integer");
}

// The default pixels of the sub-graphs, which can be changed only if they are separate.
const SUB_GRAPHS_PIXELS = [
    ["gap", 10],
    ["minimal_size", 10],
] as const;

/**
 * Validate the configuration of sub-graphs. Only separate sub-graphs may change the defaults of their gap and least
 * size, which are at least 0.
 *
 * @param where Where the configuration is.
 * @param sub_graphs The configuration.
 */
export function validate_sub_graphs_configuration(where: Where, sub_graphs: SubGraphsConfiguration): void {
    for (const [field, default_pixels] of SUB_GRAPHS_PIXELS) {
        if (sub_graphs[field] !== default_pixels && !sub_graphs.separate) {
            const field_where = [...where, field];
            throw new InvalidGraphError(
                field_where,
                `can't specify ${location(field_where)} w/o ${location([...where, "separate"])}`,
            );
        }
    }
    validate_is_at_least([...where, "gap"], sub_graphs.gap, 0, "integer");
    validate_is_at_least([...where, "minimal_size"], sub_graphs.minimal_size, 0, "integer");
}

/**
 * The pixels between separate sub-graphs, or `null` if they aren't separate.
 *
 * @param sub_graphs The configuration of the sub-graphs.
 * @returns The pixels, if any.
 */
export function sub_graphs_gap(sub_graphs: SubGraphsConfiguration): number | null {
    return sub_graphs.separate ? sub_graphs.gap : null;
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

/** The Plotly figure of a graph, as it is laid out, with its sizes. */
export interface LaidOutFigure {
    /** The figure. */
    readonly figure: PlotlyFigure;
    /** The sizes of the figure, in whole pixels, as it is laid out. */
    readonly sizes: GraphSizes;
    /**
     * The (scaled) range of each axis of a scatter graph (e.g. `xaxis`) which its `uirevision` covers: the range before
     * it is padded by the radius of the markers in pixels, so it doesn't depend on the figure's size. Other graphs have
     * none, and their `uirevision` covers the ranges of the layout.
     */
    readonly uirevision_range_per_axis?: ReadonlyMap<string, Range>;
}

/**
 * The number of a hovered point in Plotly's hover event: its (0-based) index in its trace, or the (0-based) row and
 * column of a heatmap's cell.
 */
export type PlotlyPointNumber = number | readonly number[];

/** The hover of a point of a trace: its text, and the color which fills its label. */
export interface PointHover {
    /** The text, which is empty if the point has no hover. */
    readonly text: string;
    /** The color which the point is drawn in, or `null` for the color which Plotly gives a label by default. */
    readonly color: string | null;
}

/** The hover of each point of a trace, built when the point is hovered, by the point's number. */
export type TraceHover = (point_number: PlotlyPointNumber) => PointHover;

/**
 * The (0-based) index of a hovered point in its trace, by the point's number in Plotly's hover event.
 *
 * @param point_number The point's number.
 * @param n_points The number of points of the trace.
 * @returns The index.
 * @throws {Error} Unless the number is an index of a point of the trace.
 */
export function hovered_point_index(point_number: PlotlyPointNumber, n_points: number): number {
    if (typeof point_number !== "number" || !Number.isInteger(point_number) || point_number < 0) {
        throw new Error(`invalid number of a hovered point: ${JSON.stringify(point_number)}`);
    }
    if (point_number >= n_points) {
        throw new Error(`no point ${String(point_number)} in the ${String(n_points)} points of the hovered trace`);
    }
    return point_number;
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

/** A range of values which is collected from them: its `minimum` and its `maximum`, `null` until it covers a value. */
export interface MaybeRange {
    /** The lowest value, if any. */
    minimum: number | null;
    /** The highest value, if any. */
    maximum: number | null;
}

/** A size in pixels, which may be fractional. */
export interface Size {
    /** The width. */
    readonly width: number;
    /** The height. */
    readonly height: number;
}

/**
 * The integer nearest a number, as Julia's `round(Int, value)` computes it: a number halfway between two integers is
 * rounded to the even one.
 *
 * @param value The number.
 * @returns The integer.
 */
export function round_to_even(value: number): number {
    const rounded = Math.round(value);
    return rounded - value === 0.5 && rounded % 2 !== 0 ? rounded - 1 : rounded;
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

// The most significant digits a `Float32` value needs to read back as itself.
const FLOAT32_MAXIMAL_DIGITS = 9;

/**
 * The shortest text of a number which reads back as the same `Float32` value, as Julia writes its `Float32` values, but
 * in JavaScript's notation (e.g. `6664.87`, `100100` or `1e+37`). A number beyond the range of a `Float32` is written
 * in full. This is the text of a number inside a text which Plotly parses, such as an SVG path.
 *
 * @param value The number.
 * @returns Its text.
 */
export function float32_text(value: number): string {
    const float32_value = Math.fround(value);
    if (!Number.isFinite(float32_value)) {
        return String(value);
    }
    for (let digits = 1; digits < FLOAT32_MAXIMAL_DIGITS; digits += 1) {
        const short_value = Number(float32_value.toPrecision(digits));
        if (Math.fround(short_value) === float32_value) {
            return String(short_value);
        }
    }
    return String(Number(float32_value.toPrecision(FLOAT32_MAXIMAL_DIGITS)));
}

/**
 * The hover text of an entry: its hover lines joined by `<br>`, in their order, or `null` if there are none. A line
 * which the hover of the entry already has is not added again (e.g. when the same property both annotates and groups
 * the entities), and neither is an empty line (see {@link parts_hover}).
 *
 * @param hover_lines The hover lines.
 * @param index The (0-based) index of the entry.
 * @returns The text of the entry.
 */
export function hover_lines_text(hover_lines: readonly VectorHoverLine[], index: number): string | null {
    return parts_hover(...hover_lines.map((line) => hover_line_text(line, index)));
}

// The text of an entry of a hover line: its text, or its value as text, prefixed by the line's title (if any).
function hover_line_text(line: VectorHoverLine, index: number): string {
    if (line.kind === "VectorHoverTexts") {
        return line.texts[index] as string;
    }
    // The value alone, in an array of the type of the line's values, so it is shown as they are.
    return hover_values_texts(line.values.slice(index, index + 1), line.title, line.hover_format)[0] as string;
}

/**
 * The text of each value of a hover line of values: the value as text (see {@link DEFAULT_HOVER_FORMAT}), prefixed by
 * the line's title (if any).
 *
 * @param values The values.
 * @param title The title of the line, if any.
 * @param hover_format The format of the values, if any.
 * @returns The text of each value.
 */
export function hover_values_texts(
    values: NumberArray | readonly string[],
    title: string | null,
    hover_format: HoverFormat | null,
): readonly string[] {
    const texts = hover_strings(values, hover_format);
    return title === null ? texts : texts.map((text) => `${title}: ${text}`);
}

/**
 * The format of a value of a hover when no `hover_format` is given, for a floating point value: 3 significant digits.
 * An integer value is shown in full.
 */
export const DEFAULT_HOVER_FORMAT = new NumberFormat({ sigdigits: 3 });

// The values as the strings a hover shows, by the `hover_format` if there is one. Strings (which have no format) are
// shown as they are. Without a format, a floating point value is shown by the `DEFAULT_HOVER_FORMAT`, and an integer
// value in full.
function hover_strings(values: NumberArray | readonly string[], hover_format: HoverFormat | null): readonly string[] {
    if (is_string_vector(values)) {
        return values;
    } else if (hover_format !== null) {
        return Array.from(values, (value) => hover_text(value, hover_format));
    } else if (values instanceof Float32Array || values instanceof Float64Array) {
        return Array.from(values, (value) => hover_text(value, DEFAULT_HOVER_FORMAT));
    } else {
        return Array.from(values, String);
    }
}

// The text of a `value` by a `hover_format`. A `LogFormat` adds the exponent of a positive value in its base, with 2
// digits after the decimal point, marked as the ticks of a `Log2Base` axis are (e.g. `4.00 (<sub>2</sub>2.00)` for 4).
function hover_text(value: number, hover_format: HoverFormat): string {
    switch (hover_format.kind) {
        case "NumberFormat":
            return number_texts.number_text(value, hover_format);
        case "PercentFormat":
            return number_texts.percent_text(value, hover_format);
        case "ScientificFormat":
            return number_texts.scientific_text(value, hover_format);
        case "LogFormat": {
            const text = hover_text(value, hover_format.format);
            const log_base = hover_format.log_base;
            if (log_base === null || value <= 0) {
                return text;
            }
            const base = log_base === "Log2Base" ? 2 : 10;
            const scale = hover_format.percent ? 100 : 1;
            const exponent = number_texts.number_text(Math.log(scale * value) / Math.log(base), {
                digits: 2,
                separated: false,
            });
            return `${text} (<sub>${String(base)}</sub>${exponent})`;
        }
    }
}

/**
 * The hover of an entity which is made of several parts (e.g. its name and its hover lines), joined by `<br>` in the
 * order given. A part which is `null` is skipped. A line which an earlier part already has is not repeated, and an
 * empty line isn't added. This is `null` if all the parts are.
 *
 * @param parts The hover of the entity by each part, if any.
 * @returns The joined hover of the entity, if any.
 */
export function parts_hover(...parts: (string | null)[]): string | null {
    let joined: string | null = null;
    for (const part of parts) {
        if (part !== null) {
            joined = joined === null ? part : joined_hover(joined, part);
        }
    }
    return joined;
}

/**
 * A hover followed by the lines of a second hover which it doesn't already have. An empty line isn't added.
 *
 * @param first_hover The hover.
 * @param second_hover The hover whose lines are added.
 * @returns The joined hover.
 */
export function joined_hover(first_hover: string, second_hover: string): string {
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
