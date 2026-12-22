import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    check_boolean,
    check_index,
    check_integer,
    check_tree,
    InvalidGraphError,
    location,
    Matrix,
    matrix_entry,
    type MatrixOptions,
    type MatrixValues,
    range_error,
    to_boolean_matrix,
    to_integer_matrix,
    to_numbers,
    to_string_matrix,
    to_union,
    type TreeArrays,
    type_error,
    type UnionShape,
    walk_instance,
    walk_member,
    type Where,
} from "../src/schema_support.ts";

// A class which checks itself by failing, or not.
class Probe {
    readonly is_failing: boolean;

    constructor(is_failing: boolean) {
        this.is_failing = is_failing;
    }

    check(path: string): void {
        if (this.is_failing) {
            throw new InvalidGraphError(null, `${path}: failed`);
        }
    }
}

// A union of probes, whose shorthands are a boolean, an integer, and a vector of nulls.
const PROBES: UnionShape<Probe> = {
    name: "Probes",
    members: [Probe],
    scalars: [
        { scalar: "boolean", build: (value) => new Probe(value === true) },
        { scalar: "integer", build: () => new Probe(false) },
    ],
    arrays: [{ rank: 1, elements: ["missing"], build: () => new Probe(false) }],
    map: null,
    pairs: null,
};

// The arrays of a tree.
function tree_arrays(lefts: number[], rights: number[], sizes: number[], order: number[]): TreeArrays {
    return {
        lefts: new Int32Array(lefts),
        rights: new Int32Array(rights),
        heights: new Float32Array(lefts.length),
        sizes: new Int32Array(sizes),
        order: new Int32Array(order),
    };
}

describe("InvalidGraphError", () => {
    it("has the path and the message", () => {
        const where: Where = ["data", "lines", 1, "x"];
        const error = new InvalidGraphError(where, "wrong");
        assert.ok(error instanceof Error);
        assert.equal(error.name, "InvalidGraphError");
        assert.equal(error.path, "graph.data.lines[1].x");
        assert.equal(error.message, "wrong");
    });

    it("has no path for a problem which isn't at a place in a graph", () => {
        const error = new InvalidGraphError(null, "wrong");
        assert.equal(error.path, null);
        assert.equal(String(error), "InvalidGraphError: wrong");
    });
});

describe("location", () => {
    it("is the root of no fields", () => {
        assert.equal(location([]), "graph");
    });

    it("writes consecutive indices together", () => {
        assert.equal(location(["data", "entries", "matrix", 0, 2]), "graph.data.entries.matrix[0, 2]");
    });
});

describe("the support of the classes", () => {
    it("describes the given value in errors", () => {
        assert.equal(
            type_error("x", "a number", Object.create(null)).message,
            "x: expected a number, got Object: {...}",
        );
        const anonymous = new (class {
            readonly is_anonymous = true;
        })();
        assert.equal(type_error("x", "a number", anonymous).message, "x: expected a number, got Object: {...}");
        assert.equal(type_error("x", "a number", Symbol("s")).message, "x: expected a number, got symbol: symbol");
        assert.equal(type_error("x", "a number", () => 1).message, "x: expected a number, got function: function");
        assert.equal(
            type_error("x", "a number", new Map([[1, 2]])).message,
            "x: expected a number, got Map: 1 entries",
        );
        assert.equal(
            range_error("x", "a few", [1, 2, 3, 4, 5, 6, 7, 8, 9]).message,
            "x: expected a few, got Array: [1, 2, 3, 4, 5, 6, 7, 8, ...]",
        );
        const error = range_error("x", "a few", 1);
        assert.ok(error instanceof InvalidGraphError);
        assert.equal(error.path, null);
    });

    it("checks scalars", () => {
        assert.equal(check_boolean(true, "x"), true);
        assert.throws(() => check_boolean(1, "x"), /^InvalidGraphError: x: expected a boolean, got number: 1$/);
        assert.throws(() => check_integer("1", "x"), /^InvalidGraphError: x: expected an integer, got string: "1"$/);
        assert.throws(
            () => check_index(2 ** 31 - 1, "x"),
            /^InvalidGraphError: x: expected an index which fits in an int32/,
        );
        assert.throws(
            () => check_index(0.5, "x"),
            /^InvalidGraphError: x: expected a \(0-based\) index, got number: 0.5$/,
        );
    });

    it("reads an entry of a matrix by its row and column, whatever its layout", () => {
        for (const matrix of [
            Matrix.from_rows([
                ["a", "b", "c"],
                ["d", "e", "f"],
            ]),
            Matrix.from_columns([
                ["a", "d"],
                ["b", "e"],
                ["c", "f"],
            ]),
        ]) {
            assert.equal(matrix_entry(matrix, 0, 2), "c");
            assert.equal(matrix_entry(matrix, 1, 0), "d");
        }
    });

    it("builds a matrix from nested arrays", () => {
        assert.deepEqual(Matrix.from_rows([["a", "b"]]), new Matrix({ values: ["a", "b"], rows: 1, columns: 2 }));
        assert.deepEqual(
            Matrix.from_columns([[true], [false]]),
            new Matrix({ values: [true, false], rows: 1, columns: 2, layout: "column_major" }),
        );
        assert.throws(
            () => Matrix.from_rows([]),
            /^InvalidGraphError: Matrix.from_rows: expected a non-empty array of rows/,
        );
        assert.throws(
            () => Matrix.from_columns([[]]),
            /^InvalidGraphError: Matrix.from_columns\[0\]: expected a non-empty/,
        );
        assert.throws(
            () => Matrix.from_rows([3] as unknown as number[][]),
            /^InvalidGraphError: Matrix.from_rows\[0\]: expected an array, got number: 3$/,
        );
        assert.throws(
            () => Matrix.from_rows([[null]] as unknown as number[][]),
            /^InvalidGraphError: Matrix.from_rows\[0, 0\]: expected a number, a string or a boolean, got null: null$/,
        );
        assert.throws(
            () => Matrix.from_rows([[1, "a"]] as unknown as number[][]),
            /^InvalidGraphError: Matrix.from_rows\[0, 1\]: expected a number, got string: "a"$/,
        );
        assert.throws(
            () => Matrix.from_rows([["a", 1]] as unknown as string[][]),
            /^InvalidGraphError: Matrix.from_rows\[0, 1\]: expected a string, got number: 1$/,
        );
    });

    it("checks the fields of a matrix", () => {
        const matrix = (options: object) => () => new Matrix(options as MatrixOptions<MatrixValues>);
        assert.throws(
            matrix({ values: 3, rows: 1, columns: 1 }),
            /^InvalidGraphError: Matrix.values: expected a typed array/,
        );
        assert.throws(matrix({ values: new BigInt64Array(1), rows: 1, columns: 1 }), /Matrix.values: expected a typed/);
        assert.throws(
            matrix({ values: [1], rows: "1", columns: 1 }),
            /^InvalidGraphError: Matrix.rows: expected a non-negative/,
        );
        assert.throws(
            matrix({ values: [1], rows: 1, columns: -1 }),
            /^InvalidGraphError: Matrix.columns: expected a non-neg/,
        );
        assert.throws(
            matrix({ values: [1], rows: 1, columns: 1, layout: 1 }),
            /^InvalidGraphError: Matrix.layout: expected a/,
        );
        assert.throws(
            matrix({ values: [1], rows: 1, columns: 1, layout: "diagonal" }),
            /^InvalidGraphError: Matrix.layout: expected "row_major" or "column_major", got string: "diagonal"$/,
        );
        assert.throws(
            matrix({ values: [1, 2], rows: 1, columns: 1 }),
            /^InvalidGraphError: Matrix.values: expected 1 values \(1 x 1\), got Array: \[1, 2\]$/,
        );
        assert.throws(
            matrix({ values: [1], rows: 1, columns: 1, size: 1 }),
            /^InvalidGraphError: Matrix: unknown field: size$/,
        );
    });

    it("converts the values of a matrix into those of the field", () => {
        const floats = new Matrix({ values: new Float32Array([1, 2]), rows: 1, columns: 2 });
        const integers = to_integer_matrix(floats, "x");
        assert.notEqual(integers, floats);
        assert.deepEqual(integers, new Matrix({ values: new Int32Array([1, 2]), rows: 1, columns: 2 }));
        assert.deepEqual(to_boolean_matrix([[true]], "x").values, [true]);
        assert.throws(
            () => to_boolean_matrix([[1]], "x"),
            /^InvalidGraphError: x\[0, 0\]: expected a boolean, got number: 1$/,
        );
        assert.throws(
            () => to_string_matrix(floats, "x"),
            /^InvalidGraphError: x.values: expected an array of strings, got Float32Array: \[1, 2\]$/,
        );
    });

    it("converts the shorthands of a union", () => {
        assert.equal(to_union(true, "x", PROBES).is_failing, true);
        assert.equal(to_union(3, "x", PROBES).is_failing, false);
        assert.equal(to_union([null], "x", PROBES).is_failing, false);
        assert.throws(
            () => to_union([], "x", PROBES),
            /^InvalidGraphError: x: expected a Probes \(or one of its shorthands\)/,
        );
        assert.throws(() => to_union([[null]], "x", PROBES), /expected a Probes \(or one of its shorthands\)/);
        assert.throws(() => to_union(Object.create(null), "x", PROBES), /expected a Probes/);
    });

    it("tells a matrix shorthand by its first element", () => {
        const matrices: UnionShape<Probe> = {
            ...PROBES,
            scalars: [],
            arrays: [{ rank: 2, elements: ["number"], build: () => new Probe(false) }],
        };
        assert.equal(to_union(Matrix.from_rows([[1]]), "x", matrices).is_failing, false);
        assert.equal(to_union([[1]], "x", matrices).is_failing, false);
        assert.throws(
            () => to_union(new Matrix({ values: [], rows: 0, columns: 0 }), "x", matrices),
            /expected a Probes/,
        );
        assert.throws(() => to_union([[]], "x", matrices), /expected a Probes/);
        assert.throws(() => to_union([3], "x", matrices), /expected a Probes/);
        assert.throws(() => to_union([[[1]]], "x", matrices), /expected a Probes/);
        assert.throws(() => to_union([], "x", matrices), /expected a Probes/);
    });

    it("walks values of classes and of unions", () => {
        assert.throws(() => walk_instance(new Probe(true), "x", Probe, "Probe"), /^InvalidGraphError: x: failed$/);
        assert.throws(() => walk_member(3, "x", PROBES), /^InvalidGraphError: x: expected a Probes, got number: 3$/);
        assert.equal(walk_member(new Probe(false), "x", PROBES).is_failing, false);
    });

    it("converts 64-bit integers into numbers", () => {
        assert.deepEqual(
            to_numbers(new BigInt64Array([-(2n ** 31n), 2n ** 31n - 1n]), "x"),
            new Int32Array([-(2 ** 31), 2 ** 31 - 1]),
        );
        assert.deepEqual(to_numbers(new BigInt64Array([-(2n ** 31n) - 1n]), "x"), new Float64Array([-(2 ** 31) - 1]));
        assert.deepEqual(to_numbers(new BigUint64Array([2n ** 53n]), "x"), new Float64Array([2 ** 53]));
    });

    it("checks trees", () => {
        check_tree(tree_arrays([], [], [], []), "tree");
        check_tree(tree_arrays([], [], [], [0]), "tree");
        assert.throws(() => {
            check_tree(tree_arrays([0], [], [2], [0, 1]), "tree");
        }, /^InvalidGraphError: tree: expected as many lefts, rights, heights and sizes$/);
        assert.throws(() => {
            check_tree(tree_arrays([], [], [], [0, 1]), "tree");
        }, /^InvalidGraphError: tree: expected one more leaf in the order than merges$/);
        assert.throws(() => {
            check_tree(tree_arrays([0], [1], [2], [0, 0]), "tree");
        }, /^InvalidGraphError: tree.order: expected a permutation of the leaves$/);
        assert.throws(() => {
            check_tree(tree_arrays([0], [2], [2], [0, 1]), "tree");
        }, /^InvalidGraphError: tree: expected merge 0 to join two earlier nodes which no other merge joins$/);
    });

    it("checks the order of a tree is the left-first order of its merges", () => {
        const lefts = [0, 1, 4];
        const rights = [3, 2, 5];
        const sizes = [2, 2, 4];
        check_tree(tree_arrays(lefts, rights, sizes, [0, 3, 1, 2]), "tree");
        assert.throws(() => {
            check_tree(tree_arrays(lefts, rights, sizes, [0, 1, 2, 3]), "tree");
        }, /^InvalidGraphError: tree.order: expected the left-first order of the merges, with leaf 1 at position 2$/);
        assert.throws(() => {
            check_tree(tree_arrays(lefts, rights, sizes, [3, 0, 1, 2]), "tree");
        }, /^InvalidGraphError: tree.order: expected the left-first order of the merges, with leaf 0 at position 0$/);
        assert.throws(() => {
            check_tree(tree_arrays([0], [1], [2], [1, 0]), "tree");
        }, /^InvalidGraphError: tree.order: expected the left-first order of the merges, with leaf 0 at position 0$/);
    });
});
