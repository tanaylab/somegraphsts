// The keys of the costly results of rendering. A key is a hash of the inputs a result was computed from, so a result is
// reused only when its key matches. It covers each input a builder was given, in order. An array contributes its kind,
// its length and the hash of its contents.
//
// The hash of an array is computed once for its life, when a key first needs it, and kept with the array. So an array
// is never changed in place once it is in a graph or a figure: a change in place doesn't change its hash.

import { hash_bytes, hash_strings } from "../numerics.ts";
import type { Matrix, MatrixLayout, MatrixValues, NumberArray, TreeArrays } from "../schema_support.ts";
import { dtype_of } from "../wire.ts";

// The tag of each kind of input of a key, which comes before its value.
const NULL_TAG = 0;
const NUMBER_TAG = 1;
const STRING_TAG = 2;
const BOOLEAN_TAG = 3;
const ARRAY_TAG = 4;
const MATRIX_TAG = 5;
const TREE_TAG = 6;
const STRUCT_TAG = 7;
const LIST_TAG = 8;
const SCALARS_TAG = 9;

// The code of each layout of a matrix in a key.
const LAYOUT_CODES: Readonly<Record<MatrixLayout, number>> = {
    row_major: 0,
    column_major: 1,
};

// The number of bytes of the buffer of a new builder.
const INITIAL_KEY_BYTES = 256;

/** A scalar of an array of a Plotly figure, which {@link KeyBuilder.scalars} writes. */
export type KeyScalar = number | string | boolean | null;

// The hash of the contents of each array which a key needed, by the array.
const hash_per_array = new WeakMap<object, bigint>();

/**
 * The hash of the contents of an array: the bytes of a typed array, the strings of an array of strings (see
 * `hash_strings`), a byte for each element of an array of booleans (1 for true, 0 for false), the bytes of the Float64
 * values of an array of numbers, or else each element as a key writes it. It is computed on the first request only,
 * and kept for the array's life, so an array changed in place keeps its old hash.
 *
 * @param values The array.
 * @returns The hash of its contents.
 */
export function array_hash(values: MatrixValues | readonly KeyScalar[]): bigint {
    let hash = hash_per_array.get(values);
    if (hash === undefined) {
        hash = contents_hash(values);
        hash_per_array.set(values, hash);
    }
    return hash;
}

// The hash of the contents of an array (see `array_hash`).
function contents_hash(values: MatrixValues | readonly KeyScalar[]): bigint {
    if (!Array.isArray(values)) {
        return hash_bytes(values as NumberArray);
    }
    const scalars = values as readonly KeyScalar[];
    if (scalars.every((value) => typeof value === "string")) {
        return hash_strings(scalars);
    }
    if (scalars.every((value) => typeof value === "boolean")) {
        return hash_bytes(Uint8Array.from(scalars, (flag) => (flag ? 1 : 0)));
    }
    if (scalars.every((value) => typeof value === "number")) {
        return hash_bytes(Float64Array.from(scalars));
    }
    const builder = new KeyBuilder();
    for (const value of scalars) {
        builder.scalar(value);
    }
    return builder.key();
}

/**
 * The builder of a key. It writes each input it is given into one buffer. Each input starts with a tag of its kind, and
 * an input of no value (`null`) is just a tag. The key is the hash of the buffer.
 */
export class KeyBuilder {
    #bytes = new Uint8Array(INITIAL_KEY_BYTES);
    #view = new DataView(this.#bytes.buffer);
    #n_bytes = 0;

    /**
     * Write a number, by its Float64 bits (so -0 isn't 0).
     *
     * @param value The number, or `null`.
     */
    number(value: number | null): void {
        if (value === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(NUMBER_TAG);
            const offset = this.#take(Float64Array.BYTES_PER_ELEMENT);
            this.#view.setFloat64(offset, value, true);
        }
    }

    /**
     * Write a string: its length, then its UTF-16 code units.
     *
     * @param value The string, or `null`.
     */
    string(value: string | null): void {
        if (value === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(STRING_TAG);
            this.#text(value);
        }
    }

    /**
     * Write a boolean.
     *
     * @param value The boolean, or `null`.
     */
    boolean(value: boolean | null): void {
        if (value === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(BOOLEAN_TAG);
            this.#byte(value ? 1 : 0);
        }
    }

    /**
     * Write a scalar of an array of a Plotly figure, as {@link KeyBuilder.number}, {@link KeyBuilder.string} or
     * {@link KeyBuilder.boolean} writes it.
     *
     * @param value The scalar (see {@link KeyScalar}).
     * @throws {Error} If the value isn't a scalar.
     */
    scalar(value: unknown): void {
        if (value === null) {
            this.#byte(NULL_TAG);
        } else if (typeof value === "number") {
            this.number(value);
        } else if (typeof value === "string") {
            this.string(value);
        } else if (typeof value === "boolean") {
            this.boolean(value);
        } else {
            throw new Error(`internal error: a key of a value which isn't a scalar: ${typeof value}`);
        }
    }

    /**
     * Write an array: its kind (its dtype, as the wire names it), its length and the hash of its contents (see
     * {@link array_hash}).
     *
     * @param values The array, or `null`.
     */
    array(values: MatrixValues | null): void {
        if (values === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(ARRAY_TAG);
            this.#array_fields(values);
        }
    }

    /**
     * Write an array of scalars of a Plotly figure: its length and the hash of its contents (see {@link array_hash}).
     *
     * @param values The array.
     */
    scalars(values: readonly KeyScalar[]): void {
        this.#byte(SCALARS_TAG);
        this.#uint32(values.length);
        this.#hash(array_hash(values));
    }

    /**
     * Write a matrix: its numbers of rows and columns, its layout, then its values as an array.
     *
     * @param matrix The matrix, or `null`.
     */
    matrix(matrix: Matrix | null): void {
        if (matrix === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(MATRIX_TAG);
            this.#uint32(matrix.rows);
            this.#uint32(matrix.columns);
            this.#byte(LAYOUT_CODES[matrix.layout]);
            this.#array_fields(matrix.values);
        }
    }

    /**
     * Write the arrays of a tree, each as an array: its lefts, rights, heights, sizes and order.
     *
     * @param tree The tree, or `null`.
     */
    tree(tree: TreeArrays | null): void {
        if (tree === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(TREE_TAG);
            this.#array_fields(tree.lefts);
            this.#array_fields(tree.rights);
            this.#array_fields(tree.heights);
            this.#array_fields(tree.sizes);
            this.#array_fields(tree.order);
        }
    }

    /**
     * Write the start of a struct: its name. Its fields are written after it.
     *
     * @param name The name of the struct, or `null` for no struct.
     */
    struct(name: string | null): void {
        if (name === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(STRUCT_TAG);
            this.#text(name);
        }
    }

    /**
     * Write the start of a list of inputs: its length. Its inputs are written after it.
     *
     * @param length The length of the list, or `null` for no list.
     */
    list(length: number | null): void {
        if (length === null) {
            this.#byte(NULL_TAG);
        } else {
            this.#byte(LIST_TAG);
            this.#uint32(length);
        }
    }

    /**
     * The key of what was written.
     *
     * @returns The hash of the buffer, as an unsigned 64-bit integer.
     */
    key(): bigint {
        return hash_bytes(this.#bytes.subarray(0, this.#n_bytes));
    }

    /**
     * The key of what was written, as text.
     *
     * @returns The hash of the buffer, as 16 lower case hexadecimal digits.
     */
    hex(): string {
        return this.key().toString(16).padStart(16, "0");
    }

    // Write the kind, the length and the hash of the contents of an array.
    #array_fields(values: MatrixValues): void {
        this.#text(dtype_of(values, false));
        this.#uint32(values.length);
        this.#hash(array_hash(values));
    }

    // Write a hash, as an unsigned 64-bit integer.
    #hash(hash: bigint): void {
        const offset = this.#take(BigUint64Array.BYTES_PER_ELEMENT);
        this.#view.setBigUint64(offset, hash, true);
    }

    // Write the length of a text, then its UTF-16 code units.
    #text(text: string): void {
        this.#uint32(text.length);
        const offset = this.#take(text.length * Uint16Array.BYTES_PER_ELEMENT);
        for (let index = 0; index < text.length; index += 1) {
            this.#view.setUint16(offset + index * Uint16Array.BYTES_PER_ELEMENT, text.charCodeAt(index), true);
        }
    }

    // Write a 32-bit count.
    #uint32(count: number): void {
        const offset = this.#take(Uint32Array.BYTES_PER_ELEMENT);
        this.#view.setUint32(offset, count, true);
    }

    // Write a byte.
    #byte(byte: number): void {
        const offset = this.#take(1);
        this.#view.setUint8(offset, byte);
    }

    // Take room for some bytes at the end of the buffer, and give its offset. A buffer which is too small grows to at
    // least twice its size, with a new view, so a writer takes its room before it reads the view.
    #take(n_bytes: number): number {
        const offset = this.#n_bytes;
        this.#n_bytes += n_bytes;
        if (this.#n_bytes > this.#bytes.length) {
            const bytes = new Uint8Array(Math.max(2 * this.#bytes.length, this.#n_bytes));
            bytes.set(this.#bytes);
            this.#bytes = bytes;
            this.#view = new DataView(bytes.buffer);
        }
        return offset;
    }
}
