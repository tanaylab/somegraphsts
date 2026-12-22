// The hand-written part of the wire form of the classes of the schema, which the generated module (`schema/types.ts`)
// imports: the state of a writer and of a reader, the table of the binary buffers, the encoding and the decoding of a
// buffer, and the envelope of a message.
//
// A message is `{"version": ..., "buffers": [...], "value": ...}`. Its `buffers` describe the binary buffers sent
// beside it, in order: `{"dtype": ..., "length": ...}` for a vector, and `{"dtype": ..., "rows": ..., "columns": ...,
// "layout": ...}` for a matrix. A reference to a buffer is `{"$buffer": index}`. A reference of indices may add their
// `"base"` (0 or 1) when it is read. Values are little-endian. Indices are written 0-based.

import { count_work } from "./heartbeats.ts";
import {
    check_array,
    check_number,
    type ElementPath,
    type IntegerArray,
    InvalidGraphError,
    Matrix,
    matrix_paths,
    type MatrixLayout,
    type MatrixValues,
    range_error,
    vector_paths,
} from "./schema_support.ts";
import { type SchemaCheck, validate_message } from "./validation.ts";

/** A JSON value of a message, as written to the wire. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** The wire form of a value. */
export interface Wire {
    /** The text of the message: `{"version": ..., "buffers": [...], "value": ...}`. */
    readonly json: string;
    /** The binary buffers the message refers to, in order. */
    readonly buffers: Uint8Array[];
}

/** The options of the wire functions (e.g. `to_wire`). */
export interface WireOptions {
    /** The name of the value in error paths. It is `"value"` if it isn't given. */
    readonly name?: string;
}

/** How to read a type of the schema from the wire: its schema check, and its reader. */
export interface WireType<Value> {
    /** The schema check of the type (e.g. `check_points_graph`). */
    readonly check: SchemaCheck;
    /** Read a value of the type, which passed the check, at a path. */
    readonly read: (json: unknown, reader: WireReader, path: string) => Value;
}

// The description of a binary buffer: a vector, or a matrix.
type BufferDescription =
    | { readonly dtype: string; readonly length: number }
    | { readonly dtype: string; readonly rows: number; readonly columns: number; readonly layout: MatrixLayout };

// The constructors of the typed arrays of the numeric dtypes.
type TypedArrayConstructor =
    | Float32ArrayConstructor
    | Float64ArrayConstructor
    | Int8ArrayConstructor
    | Int16ArrayConstructor
    | Int32ArrayConstructor
    | Uint8ArrayConstructor
    | Uint16ArrayConstructor
    | Uint32ArrayConstructor;

// The numeric dtypes, and the typed array of each.
const NUMBER_DTYPES: readonly (readonly [string, TypedArrayConstructor])[] = [
    ["float32", Float32Array],
    ["float64", Float64Array],
    ["int8", Int8Array],
    ["int16", Int16Array],
    ["int32", Int32Array],
    ["uint8", Uint8Array],
    ["uint16", Uint16Array],
    ["uint32", Uint32Array],
];

// Whether the platform stores numbers little-endian, as the wire does.
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

// A lone surrogate, which UTF-8 can't encode.
const LONE_SURROGATE = /\p{Cs}/u;

// Fail unless the platform is little-endian, since buffers are views of the memory of typed arrays.
function check_little_endian(): void {
    if (!IS_LITTLE_ENDIAN) {
        throw new Error("the wire needs a little-endian platform"); // UNTESTED
    }
}

/**
 * Check a number of a single field on the wire, which must be finite.
 *
 * @param value The number, which passed its field's check.
 * @param path The path of the number.
 * @returns The number.
 */
export function finite_number(value: number, path: string): number {
    if (!Number.isFinite(value)) {
        throw range_error(path, "a finite number", value);
    }
    return value;
}

/**
 * An array of numbers written inline, as a JSON array. Its numbers must be finite.
 *
 * @param values The numbers, which passed their field's check.
 * @param path The path of the array.
 * @returns The numbers.
 */
export function inline_numbers(values: ArrayLike<number>, path: string): number[] {
    const numbers = Array.from(values);
    numbers.forEach((number, index) => finite_number(number, `${path}[${String(index)}]`));
    return numbers;
}

/**
 * The numbers of an inline array which can't be a buffer, so its numbers are JSON's doubles. They are kept as such, in
 * a `Float64Array`.
 *
 * @param json The array.
 * @param path The path of the array.
 * @returns The numbers.
 */
export function float64_numbers(json: unknown, path: string): Float64Array {
    return Float64Array.from(check_array(json, path, check_number));
}

/**
 * Check that an array written to the wire isn't empty.
 *
 * @param values The array.
 * @param path The path of the array.
 * @returns The array.
 */
export function non_empty<Values extends ArrayLike<unknown>>(values: Values, path: string): Values {
    if (values.length === 0) {
        throw range_error(path, "a non-empty array", values);
    }
    return values;
}

/**
 * Fail on a `kind` which isn't a member of a union. The schema check rejects such a kind before it is read, so this is
 * an internal error.
 *
 * @param path The path of the value.
 * @param kind The kind.
 * @param name The name of the union.
 * @returns Never.
 */
export function unknown_kind(path: string, kind: unknown, name: string): never {
    throw new Error(`internal error: ${path}.kind: not a kind of ${name}: ${JSON.stringify(kind)}`);
}

/**
 * The state of writing a value to the wire: the binary buffers written so far, and their descriptions. The same values
 * (the same object, written as the same dtype and shape) are written once, and their references share the buffer.
 */
export class WireWriter {
    readonly #descriptions: BufferDescription[] = [];
    readonly #buffers: Uint8Array[] = [];
    // The index of the buffer of each values object, by the text of its description.
    readonly #indices = new Map<object, Map<string, number>>();

    /** Construct a writer with no buffers. */
    constructor() {
        check_little_endian();
    }

    /**
     * Write a vector as a buffer of its own dtype.
     *
     * @param values The values, which passed their field's check.
     * @param path The path of the vector.
     * @returns The reference to the buffer.
     */
    vector(values: MatrixValues, path: string): Json {
        return this.#reference(values, path, null, false);
    }

    /**
     * Write a vector of integers as a buffer of its own dtype. A `Float64Array` (of integers) is written as `int32`.
     *
     * @param values The integers, which passed their field's check.
     * @param path The path of the vector.
     * @returns The reference to the buffer.
     */
    integer_vector(values: IntegerArray, path: string): Json {
        return this.#reference(values, path, null, true);
    }

    /**
     * Write a matrix as a buffer of its own dtype, in its own layout.
     *
     * @param matrix The matrix, which passed its field's check.
     * @param path The path of the matrix.
     * @returns The reference to the buffer.
     */
    matrix(matrix: Matrix, path: string): Json {
        return this.#reference(matrix.values, path, matrix, false);
    }

    /**
     * Write a matrix of integers as a buffer of its own dtype, in its own layout. A `Float64Array` (of integers) is
     * written as `int32`.
     *
     * @param matrix The matrix, which passed its field's check.
     * @param path The path of the matrix.
     * @returns The reference to the buffer.
     */
    integer_matrix(matrix: Matrix<IntegerArray>, path: string): Json {
        return this.#reference(matrix.values, path, matrix, true);
    }

    /**
     * The wire form of a written value, in its envelope.
     *
     * @param version The version of the schema.
     * @param value The JSON of the value.
     * @returns The text of the message, and the buffers.
     */
    message(version: string, value: Json): Wire {
        return { json: JSON.stringify({ version, buffers: this.#descriptions, value }), buffers: this.#buffers };
    }

    // The reference to the buffer of the values of a vector, or of a matrix. A new buffer is written if these values
    // weren't written with the same description.
    #reference(values: MatrixValues, path: string, matrix: Matrix | null, is_integer: boolean): Json {
        non_empty(values, path);
        const dtype = dtype_of(values, is_integer);
        const description: BufferDescription =
            matrix === null
                ? { dtype, length: values.length }
                : { dtype, rows: matrix.rows, columns: matrix.columns, layout: matrix.layout };
        const key = JSON.stringify(description);
        let indices = this.#indices.get(values);
        if (indices === undefined) {
            indices = new Map();
            this.#indices.set(values, indices);
        }
        let index = indices.get(key);
        if (index === undefined) {
            const paths =
                matrix === null ? vector_paths(path) : matrix_paths(path, matrix.rows, matrix.columns, matrix.layout);
            index = this.#buffers.length;
            this.#buffers.push(encoded(values, dtype, paths));
            this.#descriptions.push(description);
            indices.set(key, index);
        }
        return { $buffer: index };
    }
}

/**
 * The dtype of the buffer of some values. A `Float64Array` of integers is written as `int32`. An array is of `string`
 * or of `bool` by its first element, so an empty one is of `bool`.
 *
 * @param values The values.
 * @param is_integer Whether the values are integers.
 * @returns The dtype.
 */
export function dtype_of(values: MatrixValues, is_integer: boolean): string {
    if (Array.isArray(values)) {
        return typeof values[0] === "string" ? "string" : "bool";
    }
    if (is_integer && values instanceof Float64Array) {
        return "int32";
    }
    const entry = NUMBER_DTYPES.find(([, type]) => values instanceof type);
    if (entry === undefined) {
        throw new Error(`internal error: values of no dtype: ${values.constructor.name}`); // UNTESTED
    }
    return entry[0];
}

// The bytes of the buffer of some (non-empty) values of a dtype. A typed array of its own dtype is a view of its
// memory. Floats must be finite, and strings must be UTF-8 without a NUL.
function encoded(values: MatrixValues, dtype: string, paths: ElementPath): Uint8Array {
    switch (dtype) {
        case "string":
            return encoded_strings(values as string[], paths);
        case "bool":
            return Uint8Array.from(values as boolean[], (flag) => (flag ? 1 : 0));
        case "int32":
            if (values instanceof Float64Array) {
                return bytes_of(Int32Array.from(values));
            }
            return bytes_of(values as Int32Array);
        case "float32":
        case "float64":
            (values as Float32Array | Float64Array).forEach((number, index) => {
                finite_number(number, paths(index));
            });
            return bytes_of(values as Float32Array | Float64Array);
        default:
            return bytes_of(values as Exclude<MatrixValues, string[] | boolean[]>);
    }
}

// The bytes of the memory of a typed array.
function bytes_of(values: ArrayBufferView): Uint8Array {
    return new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
}

// The bytes of a buffer of strings: each is UTF-8, with a NUL after it.
function encoded_strings(values: readonly string[], paths: ElementPath): Uint8Array {
    values.forEach((text, index) => {
        if (text.includes("\0")) {
            throw range_error(paths(index), "a string without a NUL", text);
        }
        if (LONE_SURROGATE.test(text)) {
            throw range_error(paths(index), "a string without a lone surrogate", text);
        }
    });
    return UTF8_ENCODER.encode(values.map((text) => `${text}\0`).join(""));
}

/**
 * The state of reading a value from the wire: the binary buffers and their descriptions, and the values of each buffer
 * read so far. The message passed its schema check, so each reference is to a buffer of the right rank, dtype and size.
 * Each buffer is decoded once, and the references which read it the same way share its values.
 */
export class WireReader {
    readonly #descriptions: readonly BufferDescription[];
    readonly #bytes: readonly Uint8Array[];
    readonly #values: (MatrixValues | undefined)[];
    // The (0-based) indices of each buffer of 1-based indices, by its index.
    readonly #rebased = new Map<number, IntegerArray>();

    /**
     * Construct a reader of the buffers of a message.
     *
     * @param descriptions The descriptions of the buffers, from the message.
     * @param buffers The binary buffers.
     */
    constructor(descriptions: readonly unknown[], buffers: readonly ArrayBufferView[]) {
        check_little_endian();
        this.#descriptions = descriptions as BufferDescription[];
        this.#bytes = buffers.map(bytes_of);
        this.#values = new Array<MatrixValues | undefined>(buffers.length);
    }

    /**
     * The values of a vector: an inline array as it is, or the values of the buffer a reference refers to.
     *
     * @param json The array, or the reference.
     * @returns The values.
     */
    vector(json: unknown): unknown {
        if (Array.isArray(json)) {
            return json;
        }
        return this.#decoded((json as { $buffer: number }).$buffer);
    }

    /**
     * The values of a vector of indices: an inline array as it is, or the 0-based indices of the buffer a reference
     * refers to. A reference of 1-based indices (`"base": 1`) has its indices shifted, which must be at least 1.
     *
     * @param json The array, or the reference.
     * @param path The path of the vector.
     * @returns The values.
     */
    indices(json: unknown, path: string): unknown {
        if (Array.isArray(json)) {
            return json;
        }
        const { $buffer: index, base } = json as { $buffer: number; base?: number };
        const values = this.#decoded(index) as IntegerArray;
        if (base !== 1) {
            return values;
        }
        let rebased = this.#rebased.get(index);
        if (rebased === undefined) {
            const below = values.findIndex((value) => value < 1);
            if (below >= 0) {
                throw range_error(`${path}[${String(below)}]`, "a (1-based) index", values[below]);
            }
            rebased = (values as Int32Array).map((value) => value - 1);
            this.#rebased.set(index, rebased);
        }
        return rebased;
    }

    /**
     * The values of a matrix: an inline array of rows as it is, or a {@link Matrix} of the buffer a reference refers
     * to, in the buffer's layout.
     *
     * @param json The array of rows, or the reference.
     * @returns The array of rows, or the matrix.
     */
    matrix(json: unknown): unknown {
        if (Array.isArray(json)) {
            return json;
        }
        const index = (json as { $buffer: number }).$buffer;
        const { rows, columns, layout } = this.#descriptions[index] as {
            rows: number;
            columns: number;
            layout: MatrixLayout;
        };
        return new Matrix({ values: this.#decoded(index), rows, columns, layout });
    }

    // The values of a buffer, decoded once.
    #decoded(index: number): MatrixValues {
        let values = this.#values[index];
        if (values === undefined) {
            const description = this.#descriptions[index] as BufferDescription;
            const n_values = "length" in description ? description.length : description.rows * description.columns;
            values = decoded(this.#bytes[index] as Uint8Array, description.dtype, n_values);
            this.#values[index] = values;
        }
        return values;
    }
}

// The values of the bytes of a buffer of a dtype, whose size passed the schema check. Numbers are a typed array of the
// dtype: a view of the bytes if they are aligned for it, and otherwise a copy.
function decoded(bytes: Uint8Array, dtype: string, n_values: number): MatrixValues {
    switch (dtype) {
        case "string": {
            const text = UTF8_DECODER.decode(bytes);
            count_work(bytes.length);
            const texts: string[] = [];
            for (let start = 0; start < text.length;) {
                const end = text.indexOf("\0", start);
                texts.push(text.slice(start, end));
                count_work(1 + end - start);
                start = end + 1;
            }
            return texts;
        }
        case "bool": {
            const flags = Array.from(bytes, (byte) => byte === 1);
            count_work(bytes.length);
            return flags;
        }
        default: {
            const entry = NUMBER_DTYPES.find(([name]) => name === dtype);
            if (entry === undefined) {
                throw new Error(`internal error: an unknown dtype passed the schema check: ${dtype}`); // UNTESTED
            }
            const type = entry[1];
            if (bytes.byteOffset % type.BYTES_PER_ELEMENT === 0) {
                return new type(bytes.buffer as ArrayBuffer, bytes.byteOffset, n_values);
            }
            return new type(bytes.slice().buffer, 0, n_values);
        }
    }
}

/**
 * Read a value from its wire form: parse the message, check it against the schema, and read its value.
 *
 * @param type The check and the reader of the type of the value.
 * @param json The text of the message.
 * @param buffers The binary buffers the message refers to.
 * @param name The name of the value in error paths.
 * @param version The version of the schema, which the message must have.
 * @returns The value.
 * @throws {InvalidGraphError} If the message doesn't fit the type.
 */
export function value_from_wire<Value>(
    type: WireType<Value>,
    json: string,
    buffers: readonly ArrayBufferView[],
    name: string,
    version: string,
): Value {
    const message: unknown = JSON.parse(json);
    const [problem] = validate_message(type.check, version, message, buffers, name, 0);
    if (problem !== undefined) {
        throw new InvalidGraphError(null, `${problem.path}: ${problem.message}`);
    }
    const { buffers: descriptions, value } = message as { buffers: unknown[]; value: unknown };
    return type.read(value, new WireReader(descriptions, buffers), name);
}
