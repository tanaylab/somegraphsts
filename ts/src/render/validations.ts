// The validation of a graph before it is drawn: where a value is in the graph, the error of an invalid graph, and the
// checks which the validations of the parts of the graphs share. The types and the fields of a graph are the schema's
// concern, so these only check what the schema can't express: ranges, lengths, colors, and the relations between
// fields. The messages are those of SomeGraphs.jl, with our paths.

import plotly_color from "plotly.js/src/components/color/index.js";

import { dotted_path } from "../validation.ts";

/** Where a value is in a graph: the field names and 0-based indices which lead to it from the graph. */
export type Where = readonly (string | number)[];

/**
 * The error of a graph which can't be drawn. Its message says what is wrong, naming the `path` of the problem.
 */
export class InvalidGraphError extends Error {
    /** Where the problem is, e.g. `graph.data.points.colors.vector[3]` (with 0-based indices). */
    readonly path: string;

    /**
     * Construct the error of a problem.
     *
     * @param where Where the problem is.
     * @param message What is wrong.
     */
    constructor(where: Where, message: string) {
        super(message);
        this.name = "InvalidGraphError";
        this.path = location(where);
    }
}

/**
 * The path of a value in a graph, e.g. `graph.data.lines[1].points.mask` (with 0-based indices).
 *
 * @param where Where the value is.
 * @returns The path.
 */
export function location(where: Where): string {
    return dotted_path(
        "graph",
        "",
        where.map((segment) => String(segment)),
        0,
    );
}

/** The type of a number in the messages, as SomeGraphs.jl holds it: an integer, or a float of 32 or 64 bits. */
export type NumberType = "integer" | "float32" | "float64";

// The range of the decimal exponents of the floats which Julia writes without an exponent.
const MINIMAL_PLAIN_EXPONENT = -4;
const MAXIMAL_PLAIN_EXPONENT = 5;

// The most significant digits of a float64.
const MAXIMAL_DIGITS = 17;

/**
 * The text of a number in a message, as Julia writes a number of its type. An integer is written as is. A float is
 * written with the fewest digits which give it back, always with a fraction (e.g. `1.0`), and with an exponent if it is
 * below 0.0001 or at least a million (e.g. `1.0e-5`). A float32 is first rounded to a float32.
 *
 * @param value The number.
 * @param type The type of the number.
 * @returns The text.
 */
export function number_text(value: number, type: NumberType): string {
    if (type === "integer") {
        return String(value);
    }
    const number = type === "float32" ? Math.fround(value) : value;
    if (Number.isNaN(number)) {
        return "NaN";
    }
    if (!Number.isFinite(number)) {
        return number > 0 ? "Inf" : "-Inf";
    }
    const sign = number < 0 || Object.is(number, -0) ? "-" : "";
    const magnitude = Math.abs(number);
    if (magnitude === 0) {
        return `${sign}0.0`;
    }
    let scientific = magnitude.toExponential();
    for (let n_digits = 1; n_digits < MAXIMAL_DIGITS; n_digits += 1) {
        const candidate = magnitude.toExponential(n_digits - 1);
        const parsed = Number(candidate);
        if ((type === "float32" ? Math.fround(parsed) : parsed) === magnitude) {
            scientific = candidate;
            break;
        }
    }
    const [mantissa = "", exponent_text = ""] = scientific.split("e");
    const digits = mantissa.replace(".", "");
    const exponent = Number(exponent_text);
    if (exponent < MINIMAL_PLAIN_EXPONENT || exponent > MAXIMAL_PLAIN_EXPONENT) {
        return `${sign}${digits.slice(0, 1)}.${digits.length > 1 ? digits.slice(1) : "0"}e${String(exponent)}`;
    }
    if (exponent < 0) {
        return `${sign}0.${"0".repeat(-exponent - 1)}${digits}`;
    }
    const integer_digits = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
    const fraction_digits = digits.slice(exponent + 1);
    return `${sign}${integer_digits}.${fraction_digits === "" ? "0" : fraction_digits}`;
}

/**
 * The type of the numbers of a vector of a graph, by its array: a `Float64Array` holds float64 numbers, and any other
 * array holds numbers which are float32 (or become float32 when added to one).
 *
 * @param vector The vector.
 * @returns The type of its numbers.
 */
export function vector_number_type(vector: ArrayLike<number>): NumberType {
    return vector instanceof Float64Array ? "float64" : "float32";
}

/**
 * Validate that a value (if it is specified) is at least a minimum.
 *
 * @param where Where the value is.
 * @param value The value.
 * @param minimum The minimum.
 * @param type The type of the value.
 * @param text The text of where the value is, if it isn't its path.
 */
export function validate_is_at_least(
    where: Where,
    value: number | null,
    minimum: number,
    type: NumberType,
    text: string = location(where),
): void {
    if (value !== null && value < minimum) {
        throw new InvalidGraphError(
            where,
            `too low ${text}: ${number_text(value, type)}\nis not at least: ${String(minimum)}`,
        );
    }
}

/**
 * Validate that a value (if it is specified) is above a minimum.
 *
 * @param where Where the value is.
 * @param value The value.
 * @param minimum The minimum.
 * @param type The type of the value.
 * @param text The text of where the value is, if it isn't its path (e.g. an expression of fields).
 */
export function validate_is_above(
    where: Where,
    value: number | null,
    minimum: number,
    type: NumberType,
    text: string = location(where),
): void {
    if (value !== null && value <= minimum) {
        throw new InvalidGraphError(
            where,
            `too low ${text}: ${number_text(value, type)}\nis not above: ${String(minimum)}`,
        );
    }
}

/**
 * Validate that a value (if it is specified) has a log along a log scale: the value plus the scale's log regularization
 * is above zero. The message names both, as `(value_path + scale_path.log_regularization)`.
 *
 * @param where Where the value is.
 * @param value The value.
 * @param scale_where Where the scale is.
 * @param log_regularization The log regularization of the scale.
 * @param type The type of the value.
 */
export function validate_has_log(
    where: Where,
    value: number | null,
    scale_where: Where,
    log_regularization: number,
    type: NumberType,
): void {
    validate_is_above(
        where,
        value === null ? null : value + log_regularization,
        0,
        type,
        `(${location(where)} + ${location(scale_where)}.log_regularization)`,
    );
}

/**
 * Validate that a value (if it is specified) is at most a maximum.
 *
 * @param where Where the value is.
 * @param value The value.
 * @param maximum The maximum.
 * @param type The type of the value.
 */
export function validate_is_at_most(where: Where, value: number | null, maximum: number, type: NumberType): void {
    if (value !== null && value > maximum) {
        throw new InvalidGraphError(
            where,
            `too high ${location(where)}: ${number_text(value, type)}\nis not at most: ${String(maximum)}`,
        );
    }
}

/**
 * Validate that a value (if it is specified) is neither `NaN` nor infinite. Such a value would poison whatever is
 * computed from it (an axis range, a colors scale).
 *
 * @param where Where the value is.
 * @param value The value.
 * @param type The type of the value.
 */
export function validate_is_finite(where: Where, value: number | null, type: NumberType): void {
    if (value !== null && !Number.isFinite(value)) {
        throw new InvalidGraphError(where, `non-finite ${location(where)}: ${number_text(value, type)}`);
    }
}

/**
 * Whether a text is a color which Plotly accepts.
 *
 * @param color The text.
 * @returns Whether it is a color.
 */
export function is_color(color: string): boolean {
    return plotly_color.isValid(color);
}

/**
 * Validate that a color (if it is specified) is a color which Plotly accepts.
 *
 * @param where Where the color is.
 * @param color The color.
 */
export function validate_is_color(where: Where, color: string | null): void {
    if (color !== null && !is_color(color)) {
        throw new InvalidGraphError(where, `invalid ${location(where)}: ${color}`);
    }
}

/**
 * Validate that if both a low value and a high value are specified, they define a non-empty range.
 *
 * @param low_where Where the low value is.
 * @param low_value The low value.
 * @param high_where Where the high value is.
 * @param high_value The high value.
 * @param type The type of the values.
 */
export function validate_is_range(
    low_where: Where,
    low_value: number | null,
    high_where: Where,
    high_value: number | null,
    type: NumberType,
): void {
    if (low_value !== null && high_value !== null && low_value >= high_value) {
        throw new InvalidGraphError(
            low_where,
            `range low limit ${location(low_where)}: ${number_text(low_value, type)}\n` +
                `is not below high limit ${location(high_where)}: ${number_text(high_value, type)}`,
        );
    }
}

/**
 * Validate that a vector (if it is specified) has the length of another vector.
 *
 * @param where Where the vector is.
 * @param vector The vector.
 * @param base_where Where the other vector is.
 * @param expected_length The length of the other vector.
 */
export function validate_vector_length(
    where: Where,
    vector: ArrayLike<unknown> | null,
    base_where: Where,
    expected_length: number,
): void {
    if (vector !== null && vector.length !== expected_length) {
        throw new InvalidGraphError(
            where,
            `invalid length of ${location(where)}: ${String(vector.length)}\n` +
                `is different from length of ${location(base_where)}: ${String(expected_length)}`,
        );
    }
}

/**
 * Validate that an order (if it is specified) lists each index of the ordered entries exactly once. Its length must
 * already be the number of entries.
 *
 * @param where Where the order is.
 * @param order The indices of the entries, in order.
 */
export function validate_order_is_permutation(where: Where, order: ArrayLike<number> | null): void {
    if (order === null) {
        return;
    }
    const position_per_index = new Map<number, number>();
    for (let position = 0; position < order.length; position += 1) {
        const index = order[position] as number;
        const entry_where = [...where, position];
        validate_is_at_least(entry_where, index, 0, "integer");
        validate_is_at_most(entry_where, index, order.length - 1, "integer");
        const earlier_position = position_per_index.get(index);
        if (earlier_position !== undefined) {
            throw new InvalidGraphError(
                entry_where,
                `invalid ${location(entry_where)}: ${String(index)}\n` +
                    `is a repeat of ${location([...where, earlier_position])}: ${String(index)}`,
            );
        }
        position_per_index.set(index, position);
    }
}

/**
 * Validate that a vector has at least one entry.
 *
 * @param where Where the vector is.
 * @param vector The vector.
 */
export function validate_vector_is_not_empty(where: Where, vector: ArrayLike<unknown>): void {
    if (vector.length === 0) {
        throw new InvalidGraphError(where, `empty vector ${location(where)}`);
    }
}

/**
 * Validate that a mask (if it is specified) shows at least one entry.
 *
 * @param where Where the mask is.
 * @param mask The mask.
 */
export function validate_mask_is_not_empty(where: Where, mask: readonly boolean[] | null): void {
    if (mask?.includes(true) === false) {
        throw new InvalidGraphError(where, `all entries hidden by ${location(where)}`);
    }
}

/**
 * Validate the entries of a vector (if it is specified), except those which a mask (if it is specified) hides.
 *
 * @param where Where the vector is.
 * @param vector The vector.
 * @param mask The mask.
 * @param validation Validate an entry, given where it is and its index.
 */
export function validate_vector_entries<Entry>(
    where: Where,
    vector: ArrayLike<Entry> | null,
    mask: readonly boolean[] | null,
    validation: (entry: Entry, entry_where: Where, index: number) => void,
): void {
    if (vector !== null) {
        Array.from(vector).forEach((entry, index) => {
            if (mask === null || mask[index] === true) {
                validation(entry, [...where, index], index);
            }
        });
    }
}

/**
 * Validate that no entry of a vector of numbers (if it is specified) is `NaN` or infinite. A vector of strings is
 * accepted as it is.
 *
 * @param where Where the vector is.
 * @param vector The vector.
 */
export function validate_vector_is_finite(where: Where, vector: ArrayLike<number> | readonly string[] | null): void {
    if (vector !== null && !is_string_vector(vector)) {
        const index = Array.from(vector).findIndex((value) => !Number.isFinite(value));
        if (index >= 0) {
            validate_is_finite([...where, index], vector[index] ?? null, vector_number_type(vector));
        }
    }
}

/**
 * Whether a vector of numbers or strings holds strings. The numbers of a graph are in typed arrays.
 *
 * @param vector The vector.
 * @returns Whether it holds strings.
 */
export function is_string_vector(vector: ArrayLike<number> | readonly string[]): vector is readonly string[] {
    return Array.isArray(vector);
}
