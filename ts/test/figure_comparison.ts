// The comparison of 2 Plotly figures, as parsed JSON, for the parity of the renderer with SomeGraphs.jl. Numbers
// compare within a relative tolerance, and at a pixel path also within a pixel. So do the numbers inside a text which
// is a list of numbers or an SVG path. Everything else compares exactly.

// A pattern of the paths of pixel values, where numbers may also differ by a pixel, and why. The path is written as
// `first_difference` writes it, with `[*]` for any index (e.g. `layout.annotations[*].xshift`). It covers every path
// under it.
export interface PixelPath {
    readonly path: string;
    readonly reason: string;
}

// The pixel paths of the figures. The renderer rounds as natural JavaScript code does, and SomeGraphs.jl rounds its
// Float32 values, so a pixel value may be off by one.
export const PIXEL_PATHS: readonly PixelPath[] = [
    {
        path: "layout.margin",
        reason:
            "A margin holds texts, and is rounded up to whole pixels. The texts are measured by Chromium's kerning " +
            "of Lato. SomeGraphs.jl's table has a few more pairs (e.g. `rs`), so its texts may be a bit narrower.",
    },
];

// The first path where 2 figures differ, with the actual and the expected values there (`undefined` for a missing
// one).
export interface FigureDifference {
    readonly path: string;
    readonly actual: unknown;
    readonly expected: unknown;
}

// The relative difference within which numbers are the same: a few Float32 ulps.
const RELATIVE_TOLERANCE = 1e-6;

// The difference within which numbers at a pixel path are the same.
const PIXEL_DIFFERENCE = 1;

// A Plotly binary array: its dtype, its base64 bytes, and its shape (by default, a vector of all its values).
interface BinaryArray {
    readonly dtype: string;
    readonly bdata: string;
    readonly shape?: unknown;
}

// The type of a typed array of numbers.
interface NumbersArrayType {
    new (buffer: ArrayBuffer): ArrayLike<number>;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the typed arrays' name.
    readonly BYTES_PER_ELEMENT: number;
}

// The typed array of each Plotly dtype.
const BINARY_ARRAY_TYPES: Readonly<Record<string, NumbersArrayType>> = {
    f4: Float32Array,
    f8: Float64Array,
    i1: Int8Array,
    u1: Uint8Array,
    i2: Int16Array,
    u2: Uint16Array,
    i4: Int32Array,
    u4: Uint32Array,
};

// The first difference between an actual figure and an expected one, or `null` if they are the same. Objects are the
// same if they have the same keys, with the same values. Their keys are compared in sorted order. Arrays are the same
// if they have the same length, and the same values in the same order. A binary array is the same as another binary
// array with the same dtype, the same shape, and the same decoded values. Numbers are the same if they are equal (so
// `0` and `-0` are), both `NaN`, or within the relative tolerance. At a path which a pixel path covers, they are also
// the same if they differ by at most a pixel. Texts which are lists of numbers or SVG paths are the same if they have
// the same tokens, except that their numbers are compared as numbers (so `1.0e37` is the same as `1e+37`). Anything
// else is the same if it is identical.
export function first_difference(
    actual: unknown,
    expected: unknown,
    pixel_paths: readonly PixelPath[] = [],
): FigureDifference | null {
    return difference_at(
        actual,
        expected,
        "",
        pixel_paths.map(({ path }) => path_pattern(path)),
    );
}

// The regular expression of a pixel path: the path, with any index for each `[*]`, then either its end or a deeper part
// of the path.
function path_pattern(path: string): RegExp {
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\[\\*\\]", "\\[\\d+\\]");
    return new RegExp(`^${escaped}(?=$|[.[])`);
}

// The first difference between 2 values at a path, or `null`.
function difference_at(
    actual: unknown,
    expected: unknown,
    path: string,
    pixel_patterns: readonly RegExp[],
): FigureDifference | null {
    if (is_binary_array(actual) && is_binary_array(expected)) {
        return binary_arrays_difference(actual, expected, path, pixel_patterns);
    }
    if (is_binary_array(actual) || is_binary_array(expected)) {
        return { path, actual, expected };
    }
    if (Array.isArray(actual) && Array.isArray(expected)) {
        return arrays_difference(actual, expected, path, pixel_patterns);
    }
    if (is_object(actual) && is_object(expected)) {
        return objects_difference(actual, expected, path, pixel_patterns);
    }
    if (typeof actual === "number" && typeof expected === "number") {
        return is_same_number(actual, expected, path, pixel_patterns) ? null : { path, actual, expected };
    }
    if (typeof actual === "string" && typeof expected === "string") {
        return is_same_text(actual, expected, path, pixel_patterns) ? null : { path, actual, expected };
    }
    return actual === expected ? null : { path, actual, expected };
}

// A number in a text which is a list of numbers or an SVG path, as JavaScript or Julia writes it.
const NUMBER_TOKEN = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

// A command in an SVG path.
const PATH_COMMAND_TOKEN = /^[MLHVCSQTAZ]$/i;

// The separators of the tokens of a list of numbers or an SVG path, kept as tokens of their own.
const TOKENS_SEPARATORS = /([ ,]+)/;

// Whether 2 texts at a path are the same. If both are lists of numbers or SVG paths, their numbers are compared as
// numbers, and their other tokens exactly.
function is_same_text(actual: string, expected: string, path: string, pixel_patterns: readonly RegExp[]): boolean {
    if (actual === expected) {
        return true;
    }
    const actual_tokens = numbers_text_tokens(actual);
    const expected_tokens = numbers_text_tokens(expected);
    if (actual_tokens === null || expected_tokens === null || actual_tokens.length !== expected_tokens.length) {
        return false;
    }
    return actual_tokens.every((actual_token, index) => {
        const expected_token = expected_tokens[index] as string;
        if (NUMBER_TOKEN.test(actual_token) && NUMBER_TOKEN.test(expected_token)) {
            return is_same_number(Number(actual_token), Number(expected_token), path, pixel_patterns);
        }
        return actual_token === expected_token;
    });
}

// The tokens of a text which is a list of numbers or an SVG path, with the separators between them, or `null` for any
// other text. A single number isn't a list, so its text is compared exactly.
function numbers_text_tokens(text: string): string[] | null {
    const tokens = text.split(TOKENS_SEPARATORS);
    const is_numbers_text =
        tokens.length > 1 &&
        tokens.some((token) => NUMBER_TOKEN.test(token)) &&
        tokens.every((token, index) => index % 2 === 1 || NUMBER_TOKEN.test(token) || PATH_COMMAND_TOKEN.test(token));
    return is_numbers_text ? tokens : null;
}

// The first difference between 2 arrays at a path, or `null`.
function arrays_difference(
    actual: readonly unknown[],
    expected: readonly unknown[],
    path: string,
    pixel_patterns: readonly RegExp[],
): FigureDifference | null {
    if (actual.length !== expected.length) {
        return { path: `${path}.length`, actual: actual.length, expected: expected.length };
    }
    for (const [index, item] of actual.entries()) {
        const difference = difference_at(item, expected[index], `${path}[${String(index)}]`, pixel_patterns);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// The first difference between 2 objects at a path, or `null`.
function objects_difference(
    actual: Readonly<Record<string, unknown>>,
    expected: Readonly<Record<string, unknown>>,
    path: string,
    pixel_patterns: readonly RegExp[],
): FigureDifference | null {
    const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort();
    for (const key of keys) {
        const key_path = path === "" ? key : `${path}.${key}`;
        if (!Object.hasOwn(actual, key) || !Object.hasOwn(expected, key)) {
            return { path: key_path, actual: actual[key], expected: expected[key] };
        }
        const difference = difference_at(actual[key], expected[key], key_path, pixel_patterns);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// The first difference between 2 binary arrays at a path, or `null`. A difference of values is at the index of the
// value, in the order of the bytes.
function binary_arrays_difference(
    actual: BinaryArray,
    expected: BinaryArray,
    path: string,
    pixel_patterns: readonly RegExp[],
): FigureDifference | null {
    if (actual.dtype !== expected.dtype) {
        return { path: `${path}.dtype`, actual: actual.dtype, expected: expected.dtype };
    }
    const actual_values = decoded_values(actual, path);
    const expected_values = decoded_values(expected, path);
    const actual_shape = shape_of(actual, actual_values.length, path);
    const expected_shape = shape_of(expected, expected_values.length, path);
    if (actual_shape.join(",") !== expected_shape.join(",")) {
        return { path: `${path}.shape`, actual: actual_shape, expected: expected_shape };
    }
    return arrays_difference(Array.from(actual_values), Array.from(expected_values), path, pixel_patterns);
}

// Whether 2 numbers at a path are the same.
function is_same_number(actual: number, expected: number, path: string, pixel_patterns: readonly RegExp[]): boolean {
    if (actual === expected || (Number.isNaN(actual) && Number.isNaN(expected))) {
        return true;
    }
    const difference = Math.abs(actual - expected);
    if (difference <= RELATIVE_TOLERANCE * Math.max(Math.abs(actual), Math.abs(expected))) {
        return true;
    }
    return difference <= PIXEL_DIFFERENCE && pixel_patterns.some((pattern) => pattern.test(path));
}

// Whether a value is a Plotly binary array.
function is_binary_array(value: unknown): value is BinaryArray {
    return is_object(value) && typeof value.bdata === "string" && typeof value.dtype === "string";
}

// Whether a value is a JSON object.
function is_object(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The values of a binary array at a path, decoded from its bytes.
function decoded_values(binary_array: BinaryArray, path: string): ArrayLike<number> {
    const array_type = BINARY_ARRAY_TYPES[binary_array.dtype];
    if (array_type === undefined) {
        throw new Error(`${path}: a binary array of an unknown dtype: ${binary_array.dtype}`);
    }
    const bytes = Uint8Array.from(atob(binary_array.bdata), (character) => character.charCodeAt(0));
    if (bytes.length % array_type.BYTES_PER_ELEMENT !== 0) {
        throw new Error(`${path}: a binary array of ${String(bytes.length)} bytes of ${binary_array.dtype}`);
    }
    return new array_type(bytes.buffer);
}

// The shape of a binary array at a path, as its dimensions. Without a shape, it is a vector of its values. A shape is
// given as the text of its dimensions, separated by commas, or as an array of them.
function shape_of(binary_array: BinaryArray, n_values: number, path: string): number[] {
    const { shape } = binary_array;
    if (shape === undefined) {
        return [n_values];
    }
    if (typeof shape === "string") {
        return shape.split(",").map(Number);
    }
    if (Array.isArray(shape) && shape.every((dimension) => typeof dimension === "number")) {
        return shape;
    }
    throw new Error(`${path}: a binary array of an invalid shape: ${JSON.stringify(shape)}`);
}
