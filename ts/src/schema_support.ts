// The hand-written part of the classes of the schema, which the generated module (`schema/types.ts`) imports: the
// matrix type, the array types of the fields, and the checks and conversions which the constructors, the setters and
// the `check` walks of the classes call. It also holds the error of a caller's mistake, which every module throws.
//
// A check (`check_...`) fails unless a value already has a field's type, and returns it as is. A conversion (`to_...`)
// also converts what a field accepts besides its type: a shorthand, or an array which isn't a typed array the field
// holds. A walk (`walk_...`) checks a stored value again, and every value it holds, recursively. Each fails with an
// `InvalidGraphError`. Its message names the path of the value: `Class.field` for a constructor or a setter, and
// `value.a.b` for a walk.

import { dotted_path } from "./validation.ts";

/** The typed arrays which a number field holds as they are, without a copy. */
export type NumberArray =
    Float32Array | Float64Array | Int8Array | Int16Array | Int32Array | Uint8Array | Uint16Array | Uint32Array;

/**
 * The typed arrays which an integer or an index field holds as they are, without a copy. A `Float64Array` must hold
 * integers. An index is never negative.
 */
export type IntegerArray = Int8Array | Int16Array | Int32Array | Uint8Array | Uint16Array | Uint32Array | Float64Array;

/**
 * What a field of numbers, integers or indices accepts. A typed array which the field holds ({@link NumberArray} or
 * {@link IntegerArray}) is kept as it is. A `BigInt64Array` or a `BigUint64Array` is converted to an `Int32Array`. For
 * numbers, one with an element which doesn't fit in an int32 is converted to a `Float64Array` (which holds integers
 * exactly up to 2^53) instead. Any other array is copied into an `Int32Array`, after each element is checked. For
 * numbers, one with an element which isn't an integer that fits in an int32 is copied into a `Float32Array` instead.
 * JS can't tell `1.0` from `1`, so an array of whole floating point numbers becomes an `Int32Array` too.
 */
export type NumbersInput = ArrayLike<number> | BigInt64Array | BigUint64Array;

/** The values of a {@link Matrix}: a typed array of numbers, or an array of strings or of booleans. */
export type MatrixValues = NumberArray | string[] | boolean[];

/** The order of the values of a {@link Matrix}: row by row (`"row_major"`), or column by column (`"column_major"`). */
export type MatrixLayout = "row_major" | "column_major";

/** The fields of a new {@link Matrix}. */
export interface MatrixOptions<Values extends MatrixValues> {
    /** The values, in the order of the layout. There are `rows * columns` of them. */
    values: Values;
    /** The number of rows. */
    rows: number;
    /** The number of columns. */
    columns: number;
    /** The order of the values. The default is `"row_major"`. */
    layout?: MatrixLayout;
}

/**
 * A matrix: its values in one array, in the order of its layout. A field which holds a matrix also accepts an array of
 * rows, which becomes a `"row_major"` matrix. {@link Matrix.from_rows} and {@link Matrix.from_columns} build one from
 * nested arrays.
 */
export class Matrix<Values extends MatrixValues = MatrixValues> {
    /** The values, in the order of the layout. */
    readonly values: Values;
    /** The number of rows. */
    readonly rows: number;
    /** The number of columns. */
    readonly columns: number;
    /** The order of the values. */
    readonly layout: MatrixLayout;

    /**
     * Construct a matrix from its values, its numbers of rows and columns, and its layout.
     *
     * @param options The fields of the matrix.
     */
    constructor(options: MatrixOptions<Values>) {
        check_options(options, "Matrix", MATRIX_FIELDS);
        const layout = options.layout ?? "row_major";
        check_matrix_fields(options.values, options.rows, options.columns, layout, "Matrix");
        this.values = options.values;
        this.rows = options.rows;
        this.columns = options.columns;
        this.layout = layout;
    }

    /**
     * A `"row_major"` matrix of numbers (in a `Float32Array`) from its rows.
     *
     * @param rows The rows, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_rows(rows: readonly ArrayLike<number>[]): Matrix<Float32Array>;
    /**
     * A `"row_major"` matrix of strings from its rows.
     *
     * @param rows The rows, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_rows(rows: readonly (readonly string[])[]): Matrix<string[]>;
    /**
     * A `"row_major"` matrix of booleans from its rows.
     *
     * @param rows The rows, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_rows(rows: readonly (readonly boolean[])[]): Matrix<boolean[]>;
    static from_rows(rows: readonly ArrayLike<unknown>[]): Matrix {
        return nested_matrix(rows, "Matrix.from_rows", null, "row_major");
    }

    /**
     * A `"column_major"` matrix of numbers (in a `Float32Array`) from its columns.
     *
     * @param columns The columns, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_columns(columns: readonly ArrayLike<number>[]): Matrix<Float32Array>;
    /**
     * A `"column_major"` matrix of strings from its columns.
     *
     * @param columns The columns, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_columns(columns: readonly (readonly string[])[]): Matrix<string[]>;
    /**
     * A `"column_major"` matrix of booleans from its columns.
     *
     * @param columns The columns, which aren't empty and all have the same length.
     * @returns The matrix.
     */
    static from_columns(columns: readonly (readonly boolean[])[]): Matrix<boolean[]>;
    static from_columns(columns: readonly ArrayLike<unknown>[]): Matrix {
        return nested_matrix(columns, "Matrix.from_columns", null, "column_major");
    }
}

const MATRIX_FIELDS = ["values", "rows", "columns", "layout"];

/** A value of a class of the schema, which can check itself and every value it holds. */
export interface Checked {
    /** Check this value and every value it holds, recursively. */
    check(path: string): void;
}

/** A class of the schema. */
export type CheckedClass<Value extends Checked> = abstract new (...parameters: never[]) => Value;

/** A struct of the schema: its name, its class, its fields in schema order, and how to build it from its fields. */
export interface StructShape<Value extends Checked> {
    readonly name: string;
    readonly type: CheckedClass<Value>;
    readonly fields: readonly string[];
    readonly build: (fields: Readonly<Record<string, unknown>>) => Value;
}

/**
 * The kinds of the elements of an array shorthand, one of which the first element must be: a boolean, an integer, a
 * number, a string, or `null` (`"missing"`) for an array of nullable elements.
 */
export type ElementScalar = "boolean" | "integer" | "number" | "string" | "missing";

/**
 * A union of the schema: its name, the classes of its members, and how to build a member from each of its shorthands.
 * A scalar stands for the member with a single field of its type. An array of a rank (1 for a vector, 2 for a matrix)
 * stands for the member with a single field which holds such an array, if its first element is of one of its kinds. A
 * map (a `Map` or a plain object) stands for the member with a pair of array fields, the first of strings. A list of
 * pairs stands for the member with a pair of array fields, the first of numbers.
 */
export interface UnionShape<Value extends Checked> {
    readonly name: string;
    readonly members: readonly CheckedClass<Value>[];
    readonly scalars: readonly {
        readonly scalar: Exclude<ElementScalar, "missing">;
        readonly build: (value: unknown) => Value;
    }[];
    readonly arrays: readonly {
        readonly rank: 1 | 2;
        readonly elements: readonly ElementScalar[];
        readonly build: (value: unknown) => Value;
    }[];
    readonly map: ((keys: readonly unknown[], values: readonly unknown[]) => Value) | null;
    readonly pairs: ((firsts: readonly unknown[], seconds: readonly unknown[]) => Value) | null;
}

/** The arrays of a tree, which {@link check_tree} checks. */
export interface TreeArrays {
    readonly lefts: IntegerArray;
    readonly rights: IntegerArray;
    readonly heights: NumberArray;
    readonly sizes: IntegerArray;
    readonly order: IntegerArray;
}

// The kinds of the elements of a matrix, which are scalars.
type ElementKind = "numbers" | "integers" | "strings" | "booleans" | "numbers_or_strings";

// The name of each kind of elements (and of indices, which only a vector holds), in errors.
const KIND_NAMES: Readonly<Record<ElementKind | "indices", string>> = {
    numbers: "numbers",
    integers: "integers",
    indices: "(0-based) indices",
    strings: "strings",
    booleans: "booleans",
    numbers_or_strings: "numbers or strings",
};

/** The path of an element of an array, by its position in the array (of the values, for a matrix). */
export type ElementPath = (index: number) => string;

// The smallest magnitude which a float32 rounds to infinity.
const FLOAT32_LIMIT = 2 ** 128 - 2 ** 103;
// The range of an int32, which an integer element of an array must fit in. An index element must also be non-negative.
const INT32_MINIMUM = -(2 ** 31);
const INT32_MAXIMUM = 2 ** 31 - 1;
// The largest magnitude of a single integer: that of R's integers (whose -2^31 is its `NA`). R's indices are 1-based,
// so a (0-based) single index must be below it.
const R_INTEGER_LIMIT = 2 ** 31 - 1;
// The largest magnitude of an integer which a float64 holds exactly.
const FLOAT64_EXACT_LIMIT = 2n ** 53n;
// The number of elements of an array which an error shows.
const N_SHOWN_ELEMENTS = 8;

// The name of the type of a value, in errors: its `typeof`, `null`, or the name of its class.
function type_name(value: unknown): string {
    if (value === null) {
        return "null";
    }
    if (typeof value !== "object") {
        return typeof value;
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    const constructor: unknown = prototype === null ? undefined : (prototype as { constructor?: unknown }).constructor;
    return typeof constructor === "function" && constructor.name !== "" ? constructor.name : "Object";
}

// A short text of a value, in errors. An array shows its first elements.
function value_text(value: unknown): string {
    switch (typeof value) {
        case "string":
            return JSON.stringify(value);
        case "bigint":
            return `${value.toString()}n`;
        case "number":
        case "boolean":
        case "undefined":
            return String(value);
        case "object":
            return object_text(value);
        default:
            return typeof value;
    }
}

// A short text of an object (or null), in errors.
function object_text(value: object | null): string {
    if (value === null) {
        return "null";
    }
    if (is_array_like(value)) {
        const shown = Array.from(value).slice(0, N_SHOWN_ELEMENTS).map(value_text);
        return `[${shown.join(", ")}${value.length > N_SHOWN_ELEMENTS ? ", ..." : ""}]`;
    }
    if (value instanceof Matrix) {
        return `${String(value.rows)} x ${String(value.columns)}`;
    }
    if (value instanceof Map) {
        return `${String(value.size)} entries`;
    }
    return "{...}";
}

// The text of a failed check: where, what was expected, and what was given.
function failure_text(path: string, expected: string, value: unknown): string {
    return `${path}: expected ${expected}, got ${type_name(value)}: ${value_text(value)}`;
}

/** Where a value is in a graph: the field names and 0-based indices which lead to it from the graph. */
export type Where = readonly (string | number)[];

/**
 * The error of a caller's mistake: a graph which can't be drawn, or a wrong argument of a function. Its message says
 * what is wrong. A problem at a place in a graph has a `path`, which names that place.
 */
export class InvalidGraphError extends Error {
    /**
     * Where the problem is, e.g. `graph.data.points.colors.vector[3]` (with 0-based indices). It is `null` for a
     * problem which isn't at a place in a graph, such as a put into the wrong sink.
     */
    readonly path: string | null;

    /**
     * Construct the error of a problem.
     *
     * @param where Where the problem is in the graph, or `null` if it isn't at a place in a graph.
     * @param message What is wrong.
     */
    constructor(where: Where | null, message: string) {
        super(message);
        this.name = "InvalidGraphError";
        this.path = where === null ? null : location(where);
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

/**
 * The error of a value of the wrong kind.
 *
 * @param path The path of the value.
 * @param expected What was expected (e.g. `a number`).
 * @param value The value.
 * @returns The error, which isn't at a place in a graph.
 */
export function type_error(path: string, expected: string, value: unknown): InvalidGraphError {
    return new InvalidGraphError(null, failure_text(path, expected, value));
}

/**
 * The error of a value of the right kind, out of its range.
 *
 * @param path The path of the value.
 * @param expected What was expected (e.g. `a number which fits in a float32`).
 * @param value The value.
 * @returns The error, which isn't at a place in a graph.
 */
export function range_error(path: string, expected: string, value: unknown): InvalidGraphError {
    return new InvalidGraphError(null, failure_text(path, expected, value));
}

// A name with its indefinite article, e.g. `an Edge`.
function with_article(name: string): string {
    return /^[AEIOU]/.test(name) ? `an ${name}` : `a ${name}`;
}

/**
 * Fail unless the options of a constructor are an object whose keys are fields of the class.
 *
 * @param options The options.
 * @param name The name of the class.
 * @param fields The names of the fields of the class.
 */
export function check_options(options: unknown, name: string, fields: readonly string[]): void {
    if (typeof options !== "object" || options === null || Array.isArray(options)) {
        throw type_error(name, "an object of fields", options);
    }
    for (const key of Object.keys(options)) {
        if (!fields.includes(key)) {
            throw new InvalidGraphError(null, `${name}: unknown field: ${key}`);
        }
    }
}

/**
 * The options of a constructor, from the fields of a shorthand, which the constructor checks.
 *
 * @param fields The fields.
 * @returns The same fields, as the options.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the constructor's parameter gives it.
export function options_of<Options>(fields: Readonly<Record<string, unknown>>): Options {
    return fields as unknown as Options;
}

/**
 * Check a boolean.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The value.
 */
export function check_boolean(value: unknown, path: string): boolean {
    if (typeof value !== "boolean") {
        throw type_error(path, "a boolean", value);
    }
    return value;
}

/**
 * Check a string.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The value.
 */
export function check_string(value: unknown, path: string): string {
    if (typeof value !== "string") {
        throw type_error(path, "a string", value);
    }
    return value;
}

/**
 * Check a number, which must fit in a float32 if it is finite.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The value.
 */
export function check_number(value: unknown, path: string): number {
    if (typeof value !== "number") {
        throw type_error(path, "a number", value);
    }
    if (Number.isFinite(value) && Math.abs(value) >= FLOAT32_LIMIT) {
        throw range_error(path, "a number which fits in a float32", value);
    }
    return value;
}

/**
 * Check a single integer, which must be an integer of R.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The value.
 */
export function check_integer(value: unknown, path: string): number {
    if (typeof value !== "number") {
        throw type_error(path, "an integer", value);
    }
    if (!Number.isInteger(value)) {
        throw range_error(path, "an integer", value);
    }
    if (Math.abs(value) > R_INTEGER_LIMIT) {
        throw range_error(path, "an integer which fits in an int32", value);
    }
    return value;
}

/**
 * Check a single (0-based) index, which must be an index of R (whose indices are 1-based).
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The value.
 */
export function check_index(value: unknown, path: string): number {
    if (typeof value !== "number") {
        throw type_error(path, "a (0-based) index", value);
    }
    if (!Number.isInteger(value) || value < 0) {
        throw range_error(path, "a (0-based) index", value);
    }
    if (value >= R_INTEGER_LIMIT) {
        throw range_error(path, "an index which fits in an int32", value);
    }
    return value;
}

/**
 * Check a value of an enum.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param values The values of the enum.
 * @param name The name of the enum.
 * @returns The value.
 */
export function check_enum<Value extends string>(
    value: unknown,
    path: string,
    values: readonly Value[],
    name: string,
): Value {
    if (typeof value !== "string") {
        throw type_error(path, with_article(name), value);
    }
    if (!values.some((candidate) => candidate === value)) {
        throw range_error(path, with_article(name), value);
    }
    return value as Value;
}

/**
 * Check a value of a class: of the schema, or of the views (such as a `HeatmapSide`).
 *
 * @param value The value.
 * @param path The path of the value.
 * @param type The class.
 * @param name The name of the class.
 * @returns The value.
 */
export function check_instance<Value extends object>(
    value: unknown,
    path: string,
    type: abstract new (...parameters: never[]) => Value,
    name: string,
): Value {
    if (!(value instanceof type)) {
        throw type_error(path, with_article(name), value);
    }
    return value;
}

/**
 * Check that an argument of a function is given: a sink, which the function's walk checks.
 *
 * @param value The value.
 * @param path The path of the value (the function's name and the parameter's).
 * @returns The value.
 */
export function check_given<Value>(value: Value | undefined, path: string): Value {
    if (value === undefined) {
        throw new InvalidGraphError(null, `${path}: expected an argument`);
    }
    return value;
}

/**
 * Check a callback argument of a function.
 *
 * @param value The value.
 * @param path The path of the value (the function's name and the parameter's).
 * @returns The value.
 */
export function check_function<Value>(value: Value, path: string): Value {
    if (typeof value !== "function") {
        throw type_error(path, "a function", value);
    }
    return value;
}

/**
 * Check or convert a nullable value: `null` is kept, and anything else is checked or converted.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param check The check or the conversion of a value which isn't `null`.
 * @returns The value, or its conversion.
 */
export function check_maybe<Value>(
    value: unknown,
    path: string,
    check: (value: unknown, path: string) => Value,
): Value | null {
    return value === null ? null : check(value, path);
}

/**
 * Check an array, and each of its elements. The array is kept as it is.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param check_element The check of an element, given its path.
 * @returns The value.
 */
export function check_array<Element>(
    value: unknown,
    path: string,
    check_element: (element: unknown, path: string) => Element,
): Element[] {
    const array = checked_array(value, path);
    array.forEach((element, index) => check_element(element, element_path(path, index)));
    return array as Element[];
}

/**
 * Convert an array: each element is converted, into a new array.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param convert_element The conversion of an element, given its path.
 * @returns The converted elements.
 */
export function to_array<Element>(
    value: unknown,
    path: string,
    convert_element: (element: unknown, path: string) => Element,
): Element[] {
    return checked_array(value, path).map((element, index) => convert_element(element, element_path(path, index)));
}

// An array, which must be one.
function checked_array(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value)) {
        throw type_error(path, "an array", value);
    }
    return value as unknown[];
}

// The path of an element of a vector.
function element_path(path: string, index: number): string {
    return `${path}[${String(index)}]`;
}

/**
 * The paths of the elements of a vector, as `path[index]`.
 *
 * @param path The path of the vector.
 * @returns The path of each element.
 */
export function vector_paths(path: string): ElementPath {
    return (index) => element_path(path, index);
}

/**
 * Convert an array of numbers (see {@link NumbersInput}).
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The typed array.
 */
export function to_numbers(value: unknown, path: string): NumberArray {
    return numbers_of(value, path, vector_paths(path));
}

/**
 * Convert an array of integers (see {@link NumbersInput}).
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The typed array.
 */
export function to_integers(value: unknown, path: string): IntegerArray {
    return integers_of(value, path, vector_paths(path), false);
}

/**
 * Convert an array of (0-based) indices (see {@link NumbersInput}).
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The typed array.
 */
export function to_indices(value: unknown, path: string): IntegerArray {
    return integers_of(value, path, vector_paths(path), true);
}

/**
 * Convert an array of numbers or of strings. An array whose first element is a string must hold only strings, and is
 * kept as it is. Anything else is converted as an array of numbers (see {@link NumbersInput}).
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The typed array of numbers, or the array of strings.
 */
export function to_numbers_or_strings(value: unknown, path: string): NumberArray | string[] {
    return numbers_or_strings_of(value, path, vector_paths(path));
}

// Whether a value is an array, or a typed array.
function is_array_like(value: unknown): value is ArrayLike<unknown> {
    return Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView));
}

// Whether a value is a typed array which a number field holds.
function is_number_array(value: unknown): value is NumberArray {
    return value instanceof Float32Array || value instanceof Float64Array || is_integer_typed_array(value);
}

// Whether a value is a typed array of integers which a field of integers or indices holds.
function is_integer_typed_array(
    value: unknown,
): value is Int8Array | Int16Array | Int32Array | Uint8Array | Uint16Array | Uint32Array {
    return (
        value instanceof Int8Array ||
        value instanceof Int16Array ||
        value instanceof Int32Array ||
        value instanceof Uint8Array ||
        value instanceof Uint16Array ||
        value instanceof Uint32Array
    );
}

// Whether a value is a typed array of 64-bit integers.
function is_bigint_array(value: unknown): value is BigInt64Array | BigUint64Array {
    return value instanceof BigInt64Array || value instanceof BigUint64Array;
}

// Whether every element of a typed array of 64-bit integers fits in an int32.
function is_int32_bigints(values: BigInt64Array | BigUint64Array): boolean {
    for (const element of values) {
        if (element < BigInt(INT32_MINIMUM) || element > BigInt(INT32_MAXIMUM)) {
            return false;
        }
    }
    return true;
}

// The numbers of a field, with the paths of the elements (see `to_numbers`).
function numbers_of(value: unknown, path: string, paths: ElementPath): NumberArray {
    if (is_number_array(value)) {
        return value;
    }
    if (is_bigint_array(value)) {
        if (is_int32_bigints(value)) {
            return Int32Array.from(value, Number);
        }
        const numbers = new Float64Array(value.length);
        for (let index = 0; index < value.length; index += 1) {
            const element = value[index] as bigint;
            if (element > FLOAT64_EXACT_LIMIT || element < -FLOAT64_EXACT_LIMIT) {
                throw range_error(paths(index), "an integer which fits exactly in a float64", element);
            }
            numbers[index] = Number(element);
        }
        return numbers;
    }
    if (!is_array_like(value)) {
        throw type_error(path, "an array of numbers", value);
    }
    const numbers = Array.from({ length: value.length }, (_, index) => check_number(value[index], paths(index)));
    if (numbers.every((number) => Number.isInteger(number) && number >= INT32_MINIMUM && number <= INT32_MAXIMUM)) {
        return Int32Array.from(numbers);
    }
    return Float32Array.from(numbers);
}

// The integers or indices of a field, with the paths of the elements (see `to_integers` and `to_indices`).
function integers_of(value: unknown, path: string, paths: ElementPath, is_index: boolean): IntegerArray {
    if (is_integer_typed_array(value)) {
        if (is_index) {
            const negative = value.findIndex((element) => element < 0);
            if (negative >= 0) {
                throw range_error(paths(negative), "a (0-based) index", value[negative]);
            }
        }
        return value;
    }
    if (value instanceof Float64Array) {
        for (let index = 0; index < value.length; index += 1) {
            integer_element(value[index], paths(index), is_index);
        }
        return value;
    }
    if (is_bigint_array(value)) {
        const integers = new Int32Array(value.length);
        for (let index = 0; index < value.length; index += 1) {
            const element = value[index] as bigint;
            if (is_index && element < 0n) {
                throw range_error(paths(index), "a (0-based) index", element);
            }
            if (element < BigInt(INT32_MINIMUM) || element > BigInt(INT32_MAXIMUM)) {
                throw range_error(
                    paths(index),
                    `${is_index ? "an index" : "an integer"} which fits in an int32`,
                    element,
                );
            }
            integers[index] = Number(element);
        }
        return integers;
    }
    if (!is_array_like(value)) {
        throw type_error(path, `an array of ${KIND_NAMES[is_index ? "indices" : "integers"]}`, value);
    }
    const integers = new Int32Array(value.length);
    for (let index = 0; index < value.length; index += 1) {
        integers[index] = integer_element(value[index], paths(index), is_index);
    }
    return integers;
}

// Check an integer or an index element of an array, which must fit in an int32.
function integer_element(value: unknown, path: string, is_index: boolean): number {
    const expected = is_index ? "a (0-based) index" : "an integer";
    if (typeof value !== "number") {
        throw type_error(path, expected, value);
    }
    if (!Number.isInteger(value) || (is_index && value < 0)) {
        throw range_error(path, expected, value);
    }
    if (value < INT32_MINIMUM || value > INT32_MAXIMUM) {
        throw range_error(path, `${is_index ? "an index" : "an integer"} which fits in an int32`, value);
    }
    return value;
}

// The strings or the booleans of a field, kept as they are, with the paths of the elements.
function scalars_of(
    value: unknown,
    path: string,
    paths: ElementPath,
    check_element: (element: unknown, path: string) => unknown,
    name: string,
): unknown[] {
    if (!Array.isArray(value)) {
        throw type_error(path, `an array of ${name}`, value);
    }
    const array = value as unknown[];
    array.forEach((element, index) => check_element(element, paths(index)));
    return array;
}

// The numbers or the strings of a field, with the paths of the elements (see `to_numbers_or_strings`).
function numbers_or_strings_of(value: unknown, path: string, paths: ElementPath): NumberArray | string[] {
    if (Array.isArray(value) && typeof value[0] === "string") {
        return scalars_of(value, path, paths, check_string, KIND_NAMES.strings) as string[];
    }
    return numbers_of(value, path, paths);
}

// The values of a matrix, of a kind of elements, with the paths of the elements. Values which the field holds are kept
// as they are.
function values_of(value: unknown, path: string, kind: ElementKind, paths: ElementPath): MatrixValues {
    switch (kind) {
        case "numbers":
            return numbers_of(value, path, paths);
        case "integers":
            return integers_of(value, path, paths, false);
        case "strings":
            return scalars_of(value, path, paths, check_string, KIND_NAMES.strings) as string[];
        case "booleans":
            return scalars_of(value, path, paths, check_boolean, KIND_NAMES.booleans) as boolean[];
        case "numbers_or_strings":
            return numbers_or_strings_of(value, path, paths);
        default:
            throw new Error(`internal error: unknown elements: ${String(kind)}`); // ONLY SEEMS TESTED
    }
}

// Fail unless the fields of a matrix agree: the values are an array, the counts are non-negative integers, the layout
// is known, and there are `rows * columns` values. The fields' paths start with the prefix.
function check_matrix_fields(values: unknown, rows: unknown, columns: unknown, layout: unknown, prefix: string): void {
    if (!is_array_like(values) || is_bigint_array(values)) {
        throw type_error(`${prefix}.values`, "a typed array, a string[] or a boolean[]", values);
    }
    const n_rows = check_count(rows, `${prefix}.rows`);
    const n_columns = check_count(columns, `${prefix}.columns`);
    if (typeof layout !== "string") {
        throw type_error(`${prefix}.layout`, "a MatrixLayout", layout);
    }
    if (layout !== "row_major" && layout !== "column_major") {
        throw range_error(`${prefix}.layout`, '"row_major" or "column_major"', layout);
    }
    if (values.length !== n_rows * n_columns) {
        const expected = `${String(n_rows * n_columns)} values (${String(n_rows)} x ${String(n_columns)})`;
        throw range_error(`${prefix}.values`, expected, values);
    }
}

// Check a number of rows or columns, a non-negative integer.
function check_count(value: unknown, path: string): number {
    if (typeof value !== "number") {
        throw type_error(path, "a non-negative integer", value);
    }
    if (!Number.isInteger(value) || value < 0) {
        throw range_error(path, "a non-negative integer", value);
    }
    return value;
}

/**
 * The paths of the elements of the values of a matrix, as `path[row, column]`.
 *
 * @param path The path of the matrix.
 * @param rows The number of rows.
 * @param columns The number of columns.
 * @param layout The order of the values.
 * @returns The path of each element, by its position in the values.
 */
export function matrix_paths(path: string, rows: number, columns: number, layout: MatrixLayout): ElementPath {
    return (index) => {
        const [row, column] =
            layout === "row_major"
                ? [Math.floor(index / columns), index % columns]
                : [index % rows, Math.floor(index / rows)];
        return `${path}[${String(row)}, ${String(column)}]`;
    };
}

/**
 * The entry of a matrix at a row and a column, whatever its layout.
 *
 * @param matrix The matrix.
 * @param row The (0-based) index of the row.
 * @param column The (0-based) index of the column.
 * @returns The entry.
 */
export function matrix_entry<Values extends MatrixValues>(
    matrix: Matrix<Values>,
    row: number,
    column: number,
): Values[number] {
    const index = matrix.layout === "row_major" ? row * matrix.columns + column : column * matrix.rows + row;
    return matrix.values[index] as Values[number];
}

// The matrix of a field, of a kind of elements: a `Matrix` (kept as it is if the field holds its values, or with its
// values converted), or an array of rows (a new `"row_major"` matrix).
function matrix_of(value: unknown, path: string, kind: ElementKind): Matrix {
    if (value instanceof Matrix) {
        const matrix = value as Matrix;
        check_matrix_fields(matrix.values, matrix.rows, matrix.columns, matrix.layout, path);
        const paths = matrix_paths(path, matrix.rows, matrix.columns, matrix.layout);
        const values = values_of(matrix.values, `${path}.values`, kind, paths);
        if (values === matrix.values) {
            return matrix;
        }
        return new Matrix({ values, rows: matrix.rows, columns: matrix.columns, layout: matrix.layout });
    }
    if (Array.isArray(value)) {
        return nested_matrix(value as unknown[], path, kind, "row_major");
    }
    throw type_error(path, `a Matrix of ${KIND_NAMES[kind]} (or an array of rows)`, value);
}

// A matrix from nested arrays: rows for a `"row_major"` matrix, or columns for a `"column_major"` one. Without a kind
// of elements, the first element decides it: numbers (in a `Float32Array`), strings or booleans. An element's path is
// `path[outer, inner]`, its indices in the nested arrays.
function nested_matrix(
    nested: readonly unknown[],
    path: string,
    kind: ElementKind | null,
    layout: MatrixLayout,
): Matrix {
    const outer_name = layout === "row_major" ? "rows" : "columns";
    if (nested.length === 0) {
        throw range_error(path, `a non-empty array of ${outer_name}`, nested);
    }
    const flat: unknown[] = [];
    let n_inner = 0;
    nested.forEach((inner, outer_index) => {
        const inner_path = element_path(path, outer_index);
        if (!is_array_like(inner) || is_bigint_array(inner)) {
            throw type_error(inner_path, "an array", inner);
        }
        if (outer_index === 0) {
            n_inner = inner.length;
            if (n_inner === 0) {
                throw range_error(inner_path, "a non-empty array", inner);
            }
        } else if (inner.length !== n_inner) {
            throw range_error(inner_path, `an array of ${String(n_inner)} elements`, inner);
        }
        flat.push(...Array.from(inner));
    });
    const paths: ElementPath = (index) => `${path}[${String(Math.floor(index / n_inner))}, ${String(index % n_inner)}]`;
    const values = values_of(flat, path, kind ?? element_kind(flat[0], paths(0)), paths);
    const [rows, columns] = layout === "row_major" ? [nested.length, n_inner] : [n_inner, nested.length];
    return new Matrix({ values, rows, columns, layout });
}

// The kind of the elements of a matrix whose first element is a value.
function element_kind(value: unknown, path: string): ElementKind {
    switch (typeof value) {
        case "number":
            return "numbers";
        case "string":
            return "strings";
        case "boolean":
            return "booleans";
        default:
            throw type_error(path, "a number, a string or a boolean", value);
    }
}

/**
 * Convert a matrix of numbers: a {@link Matrix} (whose values are converted as {@link to_numbers} does), or an array
 * of rows.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The matrix.
 */
export function to_number_matrix(value: unknown, path: string): Matrix<NumberArray> {
    return matrix_of(value, path, "numbers") as Matrix<NumberArray>;
}

/**
 * Convert a matrix of integers: a {@link Matrix} (whose values are converted as {@link to_integers} does), or an array
 * of rows.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The matrix.
 */
export function to_integer_matrix(value: unknown, path: string): Matrix<IntegerArray> {
    return matrix_of(value, path, "integers") as Matrix<IntegerArray>;
}

/**
 * Convert a matrix of strings: a {@link Matrix}, or an array of rows.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The matrix.
 */
export function to_string_matrix(value: unknown, path: string): Matrix<string[]> {
    return matrix_of(value, path, "strings") as Matrix<string[]>;
}

/**
 * Convert a matrix of booleans: a {@link Matrix}, or an array of rows.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The matrix.
 */
export function to_boolean_matrix(value: unknown, path: string): Matrix<boolean[]> {
    return matrix_of(value, path, "booleans") as Matrix<boolean[]>;
}

/**
 * Convert a matrix of numbers or of strings: a {@link Matrix} (whose values are converted as
 * {@link to_numbers_or_strings} does), or an array of rows.
 *
 * @param value The value.
 * @param path The path of the value.
 * @returns The matrix.
 */
export function to_number_or_string_matrix(value: unknown, path: string): Matrix<NumberArray> | Matrix<string[]> {
    return matrix_of(value, path, "numbers_or_strings") as Matrix<NumberArray> | Matrix<string[]>;
}

/**
 * Walk a matrix: fail unless its conversion (e.g. {@link to_number_matrix}) keeps it as it is.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param convert The conversion of the field's matrix.
 * @returns The value.
 */
export function walk_matrix<Value extends Matrix>(
    value: unknown,
    path: string,
    convert: (value: unknown, path: string) => Value,
): Value {
    const converted = convert(value, path);
    if (converted !== value) {
        throw type_error(path, "a Matrix whose values the field holds", value);
    }
    return converted;
}

/**
 * Convert a struct: a value of its class, an array of its fields in order, or a plain object of its fields (as its
 * constructor takes them).
 *
 * @param value The value.
 * @param path The path of the value.
 * @param shape The struct.
 * @returns The value of the struct.
 */
export function to_struct<Value extends Checked>(value: unknown, path: string, shape: StructShape<Value>): Value {
    if (value instanceof shape.type) {
        return value;
    }
    if (Array.isArray(value) && value.length === shape.fields.length) {
        const items = value as unknown[];
        return shape.build(Object.fromEntries(shape.fields.map((name, index) => [name, items[index]])));
    }
    if (is_plain_object(value)) {
        return shape.build(value);
    }
    const n_fields = String(shape.fields.length);
    const expected = `${with_article(shape.name)} (or an array of its ${n_fields} fields, or an object of them)`;
    throw type_error(path, expected, value);
}

/**
 * Walk a struct: check its class, then the struct itself.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param shape The struct.
 * @returns The value.
 */
export function walk_struct<Value extends Checked>(value: unknown, path: string, shape: StructShape<Value>): Value {
    return walk_instance(value, path, shape.type, shape.name);
}

/**
 * Walk a value of a class: check its class, then the value itself.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param type The class.
 * @param name The name of the class.
 * @returns The value.
 */
export function walk_instance<Value extends Checked>(
    value: unknown,
    path: string,
    type: CheckedClass<Value>,
    name: string,
): Value {
    const instance = check_instance(value, path, type, name);
    instance.check(path);
    return instance;
}

/**
 * Convert a value of a union: a value of one of its members, or one of its shorthands (see {@link UnionShape}).
 *
 * @param value The value.
 * @param path The path of the value.
 * @param shape The union.
 * @returns The value of a member.
 */
export function to_union<Value extends Checked>(value: unknown, path: string, shape: UnionShape<Value>): Value {
    const member = shape.members.find((type) => value instanceof type);
    if (member !== undefined) {
        return value as Value;
    }
    for (const { scalar, build } of shape.scalars) {
        if (is_element(value, scalar)) {
            return build(value);
        }
    }
    if (shape.map !== null) {
        if (value instanceof Map) {
            const map = value as Map<unknown, unknown>;
            return shape.map([...map.keys()], [...map.values()]);
        }
        if (is_plain_object(value)) {
            return shape.map(Object.keys(value), Object.values(value));
        }
    }
    for (const { rank, elements, build } of shape.arrays) {
        if (is_array_of(value, rank, elements)) {
            return build(value);
        }
    }
    if (shape.pairs !== null && Array.isArray(value)) {
        const pairs = value as unknown[];
        if (pairs.every((pair) => Array.isArray(pair) && pair.length === 2)) {
            const items = pairs as [unknown, unknown][];
            return shape.pairs(
                items.map(([first]) => first),
                items.map(([, second]) => second),
            );
        }
    }
    throw type_error(path, `${with_article(shape.name)} (or one of its shorthands)`, value);
}

/**
 * Walk a value of a union: check it is a value of one of its members, then the value itself.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param shape The union.
 * @returns The value.
 */
export function walk_member<Value extends Checked>(value: unknown, path: string, shape: UnionShape<Value>): Value {
    const member = check_member(value, path, shape);
    member.check(path);
    return member;
}

/**
 * Check a value of a union: it must be a value of one of its members. The value itself isn't checked.
 *
 * @param value The value.
 * @param path The path of the value.
 * @param shape The union.
 * @returns The value.
 */
export function check_member<Value extends Checked>(value: unknown, path: string, shape: UnionShape<Value>): Value {
    if (!shape.members.some((type) => value instanceof type)) {
        throw type_error(path, with_article(shape.name), value);
    }
    return value as Value;
}

// Whether a value is a plain object (not an instance of a class).
function is_plain_object(value: unknown): value is Readonly<Record<string, unknown>> {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

// Whether a value is of a kind of elements.
function is_element(value: unknown, kind: ElementScalar): boolean {
    switch (kind) {
        case "boolean":
            return typeof value === "boolean";
        case "integer":
            return typeof value === "number" && Number.isInteger(value);
        case "number":
            return typeof value === "number";
        case "string":
            return typeof value === "string";
        case "missing":
            return value === null;
        default:
            throw new Error(`internal error: unknown element kind: ${String(kind)}`); // ONLY SEEMS TESTED
    }
}

// Whether a value is an array of a rank (a vector, or a matrix given as a `Matrix` or as rows), whose first element is
// of one of the kinds. An empty array has no first element, so it isn't.
function is_array_of(value: unknown, rank: 1 | 2, kinds: readonly ElementScalar[]): boolean {
    let first: unknown;
    if (rank === 1) {
        if (!is_array_like(value) || value.length === 0) {
            return false;
        }
        first = value[0];
    } else if (value instanceof Matrix) {
        const { values } = value as Matrix;
        if (values.length === 0) {
            return false;
        }
        first = values[0];
    } else {
        if (!Array.isArray(value) || value.length === 0) {
            return false;
        }
        const row: unknown = value[0];
        if (!is_array_like(row) || row.length === 0) {
            return false;
        }
        first = row[0];
    }
    return !is_array_like(first) && kinds.some((kind) => is_element(first, kind));
}

/**
 * Fail unless a tree in SciPy's linkage layout is valid: each merge joins two earlier nodes which no other merge joins,
 * its size is the number of leaves under it, and the order is the left-first order of the merges' leaves (as in
 * SciPy, R and Clustering.jl). A tree without merges has at most one leaf.
 *
 * @param tree The arrays of the tree.
 * @param path The path of the tree.
 */
export function check_tree(tree: TreeArrays, path: string): void {
    const { lefts, rights, heights, sizes, order } = tree;
    const n_merges = lefts.length;
    if (rights.length !== n_merges || heights.length !== n_merges || sizes.length !== n_merges) {
        throw new InvalidGraphError(null, `${path}: expected as many lefts, rights, heights and sizes`);
    }
    const n_leaves = order.length;
    if (n_merges === 0 ? n_leaves > 1 : n_leaves !== n_merges + 1) {
        throw new InvalidGraphError(null, `${path}: expected one more leaf in the order than merges`);
    }
    const sorted = Array.from(order).sort((left, right) => left - right);
    if (sorted.some((leaf, index) => leaf !== index)) {
        throw new InvalidGraphError(null, `${path}.order: expected a permutation of the leaves`);
    }
    const is_joined: boolean[] = new Array<boolean>(n_leaves + n_merges).fill(false);
    for (let merge = 0; merge < n_merges; merge += 1) {
        let n_merged_leaves = 0;
        for (const node of [lefts[merge] as number, rights[merge] as number]) {
            if (node >= n_leaves + merge || is_joined[node] === true) {
                throw new InvalidGraphError(
                    null,
                    `${path}: expected merge ${String(merge)} to join two earlier nodes which no other merge joins`,
                );
            }
            is_joined[node] = true;
            n_merged_leaves += node < n_leaves ? 1 : (sizes[node - n_leaves] as number);
        }
        if (sizes[merge] !== n_merged_leaves) {
            throw new InvalidGraphError(
                null,
                `${path}.sizes: expected the size of merge ${String(merge)} to be the number of leaves under it`,
            );
        }
    }
    check_left_first_order(tree, path);
}

// Fail unless the order of a valid tree is the left-first order of the merges' leaves. Each merge's leaves take a range
// of positions, the root's (the last merge's) all of them. A merge's left node takes the start of its range, and its
// right node the rest. Each merge's nodes are its earlier nodes, so going down from the root visits each merge after
// its parent.
function check_left_first_order(tree: TreeArrays, path: string): void {
    const { lefts, rights, sizes, order } = tree;
    const n_merges = lefts.length;
    const n_leaves = order.length;
    const starts: number[] = new Array<number>(n_merges).fill(0);
    for (let merge = n_merges - 1; merge >= 0; merge -= 1) {
        let start = starts[merge] as number;
        for (const node of [lefts[merge] as number, rights[merge] as number]) {
            if (node >= n_leaves) {
                starts[node - n_leaves] = start;
                start += sizes[node - n_leaves] as number;
            } else if (order[start] === node) {
                start += 1;
            } else {
                throw new InvalidGraphError(
                    null,
                    `${path}.order: expected the left-first order of the merges, with leaf ${String(node)} at ` +
                        `position ${String(start)}`,
                );
            }
        }
    }
}
