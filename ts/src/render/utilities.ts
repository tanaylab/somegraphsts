// The parts shared by several kinds of graphs: the validation of the combination of their data and configuration.

import type {
    AxisConfiguration,
    BandsConfiguration,
    BandsData,
    ColorsConfiguration,
    VectorValuesData,
} from "../schema/types.ts";
import type { NumberArray } from "../schema_support.ts";
import { is_numeric_scale, numeric_scale_text } from "./common.ts";
import {
    InvalidGraphError,
    is_string_vector,
    location,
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
