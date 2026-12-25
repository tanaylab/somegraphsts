// Numbers as text, as SomeGraphs.jl writes them in hovers, and the hover formats which show them. Each function rounds
// the exact binary value of the number. A tie rounds away from zero (e.g. `0.125` to `0.13` with 2 digits). A value
// which rounds to zero has no sign (never `-0.00`). A value which isn't finite is `NaN`, `Inf` or `-Inf`. A large
// number has all its digits (never `1e+21`).

import {
    DIGITS_PER_GROUP,
    DIGITS_SEPARATOR,
    EXPONENT_DIGITS,
    EXPONENT_MARK,
    INFINITY_TEXT,
    NAN_TEXT,
    NEGATIVE_INFINITY_TEXT,
    PERCENT_SIGN,
} from "../schema/internal_constants.ts";
import {
    type HoverFormat,
    type LogBase,
    LogFormat,
    NumberFormat,
    PercentFormat,
    ScientificFormat,
} from "../schema/types.ts";
import { check_integer, InvalidGraphError, range_error } from "../schema_support.ts";

// The groups of digits of the integer part of a number's text: each place which whole groups follow.
const INTEGER_GROUPS = new RegExp(`(?<=[0-9])(?=(?:[0-9]{${String(DIGITS_PER_GROUP)}})+$)`, "g");

// The groups of digits of the fraction part of a number's text, the last of which may be shorter.
const FRACTION_GROUPS = new RegExp(`.{1,${String(DIGITS_PER_GROUP)}}`, "g");

/** How a number is written as text: with a fixed number of `digits`, or of significant `sigdigits`. */
export interface NumberTextOptions {
    /** The number of digits after the decimal point, if fixed. */
    readonly digits?: number | null;
    /** The number of significant digits, if not fixed. */
    readonly sigdigits?: number | null;
    /** Whether to group the digits by 3. */
    readonly separated?: boolean;
}

/**
 * A value as text. Exactly one of `digits` and `sigdigits` must be given.
 *
 * With `digits`, the text has a fixed number of digits after the decimal point (e.g. `0.01` for `0.012345` with 2
 * digits).
 *
 * With `sigdigits`, the text has that many significant digits (e.g. `0.0123` for `0.012345` with 3 digits). It has as
 * many digits after the decimal point as these need, so trailing zeros are kept (e.g. `25.0` for `25` with 3 digits).
 * It never uses scientific notation (e.g. `1230` for `1234` with 3 digits).
 *
 * If `separated` (the default), the digits are grouped by 3, with a narrow no-break space, on both sides of the decimal
 * point (e.g. `12 345.678 9`, or `0.000 123`). This is a no-op for short numbers.
 *
 * @param value The value.
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export function number_text(value: number, options: NumberTextOptions): string {
    return checked_number_text("number_text", value, options);
}

// The `number_text` of a `value`, whose `options` are checked as those of the function `name`.
function checked_number_text(name: string, value: number, options: NumberTextOptions): string {
    const { digits = null, sigdigits = null, separated = true } = options;
    check_number_digits(name, digits, sigdigits);
    const special = special_text(value);
    if (special !== null) {
        return special;
    }
    let text: string;
    if (digits !== null) {
        text = place_point(round_scaled(value, digits), digits);
    } else if (value === 0) {
        text = place_point(0n, (sigdigits as number) - 1);
    } else {
        const decimals = digits_decimals(value, sigdigits as number);
        text = place_point(round_scaled(value, decimals), decimals);
    }
    return separated ? separate_digits(text) : text;
}

// Check the numbers of digits of the options of the function `name`: exactly one of the `digits` (an integer, at least
// 0) and the `sigdigits` (an integer, at least 1).
function check_number_digits(name: string, digits: number | null, sigdigits: number | null): void {
    if ((digits === null) === (sigdigits === null)) {
        throw new InvalidGraphError(null, `${name}: not exactly one of digits and sigdigits`);
    }
    check_at_least(`${name}.digits`, digits, 0);
    check_at_least(`${name}.sigdigits`, sigdigits, 1);
}

// Check that a number of digits, if any, is an integer of at least the `minimum`.
function check_at_least(path: string, value: number | null, minimum: number): void {
    if (value !== null && check_integer(value, path) < minimum) {
        throw range_error(path, `an integer of at least ${String(minimum)}`, value);
    }
}

/**
 * A value (a fraction) as a percent: the {@link number_text} of the percent (100 times the value), with the same
 * options, followed by `%` (e.g. `25.0%` for `0.25` with 1 digit, or `0.123%` for `0.00123` with 3 significant digits).
 * A value which isn't finite has no `%`.
 *
 * @param value The value.
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export function percent_text(value: number, options: NumberTextOptions): string {
    const text = checked_number_text("percent_text", 100 * value, options);
    return Number.isFinite(value) ? `${text}${PERCENT_SIGN}` : text;
}

/** How a number is written as text in scientific notation: with a fixed number of `digits` after the decimal point. */
export interface ScientificTextOptions {
    /** The number of digits after the decimal point. */
    readonly digits: number;
    /** Whether to group the digits of the mantissa by 3. */
    readonly separated?: boolean;
}

/**
 * A value in scientific notation, with `digits` digits after the decimal point, and an exponent of at least 2 digits
 * (e.g. `1.23e-02` for `0.012345` with 2 digits). The digits of the mantissa are `separated` (by default) as in
 * {@link number_text}. Those of the exponent never are.
 *
 * @param value The value.
 * @param options The `digits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If the `digits` isn't an integer of at least 0.
 */
export function scientific_text(value: number, options: ScientificTextOptions): string {
    const { digits, separated = true } = options;
    check_at_least("scientific_text.digits", digits, 0);
    const special = special_text(value);
    if (special !== null) {
        return special;
    }
    let scaled = 0n;
    let power = 0;
    if (value !== 0) {
        const decimals = digits_decimals(value, digits + 1);
        scaled = round_scaled(value, decimals);
        power = digits - decimals;
    }
    const mantissa = place_point(scaled, digits);
    const exponent = `${power < 0 ? "-" : "+"}${String(Math.abs(power)).padStart(EXPONENT_DIGITS, "0")}`;
    return `${separated ? separate_digits(mantissa) : mantissa}${EXPONENT_MARK}${exponent}`;
}

/**
 * A {@link HoverFormat} showing each value as its {@link number_text} with these options. A fixed number of `digits`
 * suits a linear scale, and `sigdigits` suits a log scale.
 *
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export function number_format(options: NumberTextOptions): NumberFormat {
    const { digits = null, sigdigits = null, separated = true } = options;
    check_number_digits("number_format", digits, sigdigits);
    return new NumberFormat({ digits, sigdigits, separated });
}

/**
 * A {@link HoverFormat} showing each value (a fraction) as its {@link percent_text} with these options. This matches
 * an axis whose `scale.percent` is set.
 *
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export function percent_format(options: NumberTextOptions): PercentFormat {
    const { digits = null, sigdigits = null, separated = true } = options;
    check_number_digits("percent_format", digits, sigdigits);
    return new PercentFormat({ digits, sigdigits, separated });
}

/**
 * A {@link HoverFormat} showing each value as its {@link scientific_text} with these options.
 *
 * @param options The `digits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If the `digits` isn't an integer of at least 0.
 */
export function scientific_format(options: ScientificTextOptions): ScientificFormat {
    const { digits, separated = true } = options;
    check_at_least("scientific_format.digits", digits, 0);
    return new ScientificFormat({ digits, separated });
}

/** The options of {@link log_hover_format}. */
export interface LogHoverFormatOptions {
    /** The base of the exponent, or `null` for none. */
    readonly log_base: LogBase | null;
    /** Whether the exponent is of the percent (100 times the value). By default, it isn't. */
    readonly percent?: boolean;
}

/**
 * A {@link HoverFormat} showing each value by the `hover_format`, followed by its exponent in the `log_base`, marked as
 * the ticks of a `Log2Base` axis are (e.g. `4.00 (<sub>2</sub>2.00)` for 4, with a `Log2Base`). This matches an axis
 * or a color scale with this `log_base`. If `percent`, the exponent is of the percent, as for an axis whose
 * `scale.percent` is set. The exponent has 2 digits after the decimal point. A value which isn't positive has no
 * exponent. Without a `log_base`, this is just the `hover_format`, so it may wrap any hover format.
 *
 * @param hover_format How to show the value itself.
 * @param options The base of the exponent, and whether it is of the percent.
 * @returns The hover format.
 * @throws {InvalidGraphError} If the `hover_format` has an exponent already, and there is a `log_base`.
 */
export function log_hover_format(hover_format: HoverFormat, options: LogHoverFormatOptions): HoverFormat {
    const { log_base, percent = false } = options;
    if (log_base === null) {
        return hover_format;
    }
    if (hover_format.kind === "LogFormat") {
        throw new InvalidGraphError(null, "log_hover_format.hover_format: has an exponent already");
    }
    return new LogFormat({ format: hover_format, log_base, percent });
}

// The text of a `value` which isn't finite, or `null` for a finite one.
function special_text(value: number): string | null {
    if (Number.isNaN(value)) {
        return NAN_TEXT;
    } else if (!Number.isFinite(value)) {
        return value > 0 ? INFINITY_TEXT : NEGATIVE_INFINITY_TEXT;
    } else {
        return null;
    }
}

// The integer `mantissa` and `exponent` whose `mantissa * 2 ** exponent` is exactly the (finite) `value`.
function exact_parts(value: number): readonly [bigint, number] {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    const high = view.getUint32(0);
    const low = view.getUint32(4);
    const biased = (high >>> 20) & 0x7ff;
    let mantissa = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
    let exponent = -1074;
    if (biased !== 0) {
        mantissa |= 1n << 52n;
        exponent = biased - 1075;
    }
    return [high >>> 31 === 1 ? -mantissa : mantissa, exponent];
}

// The (finite) `value` times `10 ** decimals`, rounded to an integer, with ties away from zero. This is exact: it uses
// the exact rational value of the binary number.
function round_scaled(value: number, decimals: number): bigint {
    const [mantissa, exponent] = exact_parts(value);
    let numerator = mantissa;
    let denominator = 1n;
    if (decimals >= 0) {
        numerator *= 10n ** BigInt(decimals);
    } else {
        denominator *= 10n ** BigInt(-decimals);
    }
    if (exponent >= 0) {
        numerator *= 2n ** BigInt(exponent);
    } else {
        denominator *= 2n ** BigInt(-exponent);
    }
    const magnitude = numerator < 0n ? -numerator : numerator;
    let rounded = magnitude / denominator;
    if (2n * (magnitude % denominator) >= denominator) {
        rounded += 1n;
    }
    return numerator < 0n ? -rounded : rounded;
}

// The `decimals` for which the (nonzero, finite) `value` times `10 ** decimals`, rounded, has exactly `digits` digits.
// A floating estimate is corrected exactly, so it can't change the result.
function digits_decimals(value: number, digits: number): number {
    let decimals = digits - 1 - Math.floor(Math.log10(Math.abs(value)));
    for (;;) {
        const scaled = round_scaled(value, decimals);
        const magnitude = scaled < 0n ? -scaled : scaled;
        if (magnitude >= 10n ** BigInt(digits)) {
            decimals -= 1;
        } else if (magnitude < 10n ** BigInt(digits - 1)) {
            decimals += 1;
        } else {
            return decimals;
        }
    }
}

// The text of `scaled * 10 ** -decimals`: a point before the last `decimals` digits, or trailing zeros if `decimals` is
// negative. A zero has no sign.
function place_point(scaled: bigint, decimals: number): string {
    const sign = scaled < 0n ? "-" : "";
    const digits = (scaled < 0n ? -scaled : scaled).toString();
    if (decimals <= 0) {
        return sign + (digits === "0" ? digits : digits + "0".repeat(-decimals));
    }
    const padded_digits = digits.padStart(decimals + 1, "0");
    return `${sign}${padded_digits.slice(0, -decimals)}.${padded_digits.slice(-decimals)}`;
}

// The `text` of a number, with its digits grouped by 3 on both sides of the decimal point: the integer digits from the
// right, and the fraction digits from the left. What follows them (an exponent, a percent sign) is left as is.
function separate_digits(text: string): string {
    const parts = /^([+-]?)([0-9]+)(?:\.([0-9]+))?(.*)$/s.exec(text);
    if (parts === null) {
        throw new Error(`internal error: not the text of a number: ${text}`); // UNTESTED
    }
    const [, sign = "", integer = "", fraction, rest = ""] = parts;
    const grouped_integer = integer.replace(INTEGER_GROUPS, DIGITS_SEPARATOR);
    if (fraction === undefined) {
        return `${sign}${grouped_integer}${rest}`;
    }
    return `${sign}${grouped_integer}.${(fraction.match(FRACTION_GROUPS) ?? []).join(DIGITS_SEPARATOR)}${rest}`;
}
