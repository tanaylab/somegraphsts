import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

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
    validate_mask_is_not_empty,
    validate_matrix_dimension,
    validate_matrix_entries,
    validate_matrix_is_finite,
    validate_matrix_is_not_empty,
    validate_matrix_size,
    validate_order_is_permutation,
    validate_tree,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
    vector_number_type,
    type Where,
} from "../src/render/validations.ts";
import { Matrix, type MatrixLayout, type TreeArrays } from "../src/schema_support.ts";
import { work_beats } from "./work_beats.ts";

// Where the values of the tests are.
const WHERE: Where = ["data", "lines", 1, "x"];
const OTHER_WHERE: Where = ["data", "lines", 2, "x"];

// Check that a validation throws an `InvalidGraphError` of a path and a message.
function assert_invalid(validation: () => void, path: string, message: string): void {
    assert.throws(validation, (error: unknown) => {
        assert.ok(error instanceof InvalidGraphError);
        assert.equal(error.path, path);
        assert.equal(error.message, message);
        return true;
    });
}

describe("InvalidGraphError", () => {
    it("has the path and the message", () => {
        const error = new InvalidGraphError(WHERE, "wrong");
        assert.ok(error instanceof Error);
        assert.equal(error.name, "InvalidGraphError");
        assert.equal(error.path, "graph.data.lines[1].x");
        assert.equal(error.message, "wrong");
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

describe("number_text", () => {
    it("writes an integer as is", () => {
        assert.equal(number_text(-3, "integer"), "-3");
    });

    it("writes a float as Julia does", () => {
        assert.equal(number_text(-1, "float32"), "-1.0");
        assert.equal(number_text(0, "float32"), "0.0");
        assert.equal(number_text(-0, "float64"), "-0.0");
        assert.equal(number_text(0.1, "float32"), "0.1");
        assert.equal(number_text(Math.fround(0.1), "float32"), "0.1");
        assert.equal(number_text(Math.fround(0.1), "float64"), "0.10000000149011612");
        assert.equal(number_text(1.5e-4, "float32"), "0.00015");
        assert.equal(number_text(1e-5, "float32"), "1.0e-5");
        assert.equal(number_text(1.25e-5, "float64"), "1.25e-5");
        assert.equal(number_text(123456, "float32"), "123456.0");
        assert.equal(number_text(999999, "float32"), "999999.0");
        assert.equal(number_text(1e6, "float32"), "1.0e6");
        assert.equal(number_text(1234567, "float64"), "1.234567e6");
        assert.equal(number_text(12345678, "float32"), "1.2345678e7");
    });

    it("writes the floats which aren't finite as Julia does", () => {
        assert.equal(number_text(NaN, "float32"), "NaN");
        assert.equal(number_text(Infinity, "float64"), "Inf");
        assert.equal(number_text(-Infinity, "float32"), "-Inf");
    });

    it("knows the type of the numbers of a vector", () => {
        assert.equal(vector_number_type(new Float64Array(1)), "float64");
        assert.equal(vector_number_type(new Float32Array(1)), "float32");
        assert.equal(vector_number_type(new Int32Array(1)), "float32");
    });
});

describe("the bounds", () => {
    it("accept a missing value", () => {
        validate_is_at_least(WHERE, null, 0, "integer");
        validate_is_above(WHERE, null, 0, "integer");
        validate_is_at_most(WHERE, null, 0, "integer");
        validate_is_finite(WHERE, null, "float32");
    });

    it("accept a value within them", () => {
        validate_is_at_least(WHERE, 0, 0, "integer");
        validate_is_above(WHERE, 0.5, 0, "float32");
        validate_is_at_most(WHERE, 1, 1, "integer");
        validate_is_finite(WHERE, -1e30, "float32");
    });

    it("reject a value beyond them", () => {
        assert_invalid(
            () => {
                validate_is_at_least(WHERE, -1, 0, "float32");
            },
            "graph.data.lines[1].x",
            "too low graph.data.lines[1].x: -1.0\nis not at least: 0",
        );
        assert_invalid(
            () => {
                validate_is_above(WHERE, 0, 0, "integer");
            },
            "graph.data.lines[1].x",
            "too low graph.data.lines[1].x: 0\nis not above: 0",
        );
        assert_invalid(
            () => {
                validate_is_above(WHERE, -1, 0, "float32", "(an expression)");
            },
            "graph.data.lines[1].x",
            "too low (an expression): -1.0\nis not above: 0",
        );
        assert_invalid(
            () => {
                validate_is_at_most(WHERE, 2, 1, "integer");
            },
            "graph.data.lines[1].x",
            "too high graph.data.lines[1].x: 2\nis not at most: 1",
        );
        assert_invalid(
            () => {
                validate_is_finite(WHERE, -Infinity, "float32");
            },
            "graph.data.lines[1].x",
            "non-finite graph.data.lines[1].x: -Inf",
        );
    });
});

describe("the colors", () => {
    it("are those Plotly accepts", () => {
        assert.ok(is_color("red"));
        assert.ok(is_color(" RED "));
        assert.ok(is_color("#f00"));
        assert.ok(is_color("oklch(0.6 0.2 30)"));
        assert.ok(!is_color("f00"));
        assert.ok(!is_color("Oobleck"));
        assert.ok(!is_color(""));
    });

    it("are validated if specified", () => {
        validate_is_color(WHERE, null);
        validate_is_color(WHERE, "lightgrey");
        assert_invalid(
            () => {
                validate_is_color(WHERE, "Oobleck");
            },
            "graph.data.lines[1].x",
            "invalid graph.data.lines[1].x: Oobleck",
        );
    });
});

describe("validate_is_range", () => {
    it("accepts a missing limit", () => {
        validate_is_range(WHERE, null, OTHER_WHERE, 0, "float32");
        validate_is_range(WHERE, 1, OTHER_WHERE, null, "float32");
    });

    it("accepts a non-empty range", () => {
        validate_is_range(WHERE, 0, OTHER_WHERE, 1, "float32");
    });

    it("rejects an empty range", () => {
        assert_invalid(
            () => {
                validate_is_range(WHERE, 1, OTHER_WHERE, 1, "float32");
            },
            "graph.data.lines[1].x",
            "range low limit graph.data.lines[1].x: 1.0\nis not below high limit graph.data.lines[2].x: 1.0",
        );
    });
});

describe("the vectors", () => {
    it("have the expected length", () => {
        validate_vector_length(WHERE, null, OTHER_WHERE, 3);
        validate_vector_length(WHERE, [1, 2, 3], OTHER_WHERE, 3);
        assert_invalid(
            () => {
                validate_vector_length(WHERE, new Float32Array(2), OTHER_WHERE, 3);
            },
            "graph.data.lines[1].x",
            "invalid length of graph.data.lines[1].x: 2\nis different from length of graph.data.lines[2].x: 3",
        );
    });

    it("aren't empty", () => {
        validate_vector_is_not_empty(WHERE, ["a"]);
        assert_invalid(
            () => {
                validate_vector_is_not_empty(WHERE, []);
            },
            "graph.data.lines[1].x",
            "empty vector graph.data.lines[1].x",
        );
    });

    it("are masked by a mask which shows something", () => {
        validate_mask_is_not_empty(WHERE, null);
        validate_mask_is_not_empty(WHERE, [false, true]);
        assert_invalid(
            () => {
                validate_mask_is_not_empty(WHERE, [false, false]);
            },
            "graph.data.lines[1].x",
            "all entries hidden by graph.data.lines[1].x",
        );
    });

    it("validate the entries which the mask shows", () => {
        const validated: [string, string, number][] = [];
        const validation = (entry: string, entry_where: Where, index: number) => {
            validated.push([entry, location(entry_where), index]);
        };
        validate_vector_entries(WHERE, null, null, validation);
        validate_vector_entries(WHERE, ["a", "b", "c"], [true, false, true], validation);
        assert.deepEqual(validated, [
            ["a", "graph.data.lines[1].x[0]", 0],
            ["c", "graph.data.lines[1].x[2]", 2],
        ]);
        validate_vector_entries(WHERE, ["d"], null, validation);
        assert.deepEqual(validated.at(-1), ["d", "graph.data.lines[1].x[0]", 0]);
    });

    it("of numbers are finite", () => {
        validate_vector_is_finite(WHERE, null);
        validate_vector_is_finite(WHERE, ["NaN"]);
        validate_vector_is_finite(WHERE, new Float32Array([1, 2]));
        assert_invalid(
            () => {
                validate_vector_is_finite(WHERE, new Float64Array([1, NaN, Infinity]));
            },
            "graph.data.lines[1].x[1]",
            "non-finite graph.data.lines[1].x[1]: NaN",
        );
    });

    it("hold strings in an array, and numbers in a typed array", () => {
        assert.ok(is_string_vector(["a"]));
        assert.ok(!is_string_vector(new Float32Array(1)));
    });
});

describe("the orders", () => {
    it("list each index once", () => {
        validate_order_is_permutation(WHERE, null);
        validate_order_is_permutation(WHERE, new Int32Array([]));
        validate_order_is_permutation(WHERE, new Int32Array([2, 0, 1]));
    });

    it("reject an index past the entries", () => {
        assert_invalid(
            () => {
                validate_order_is_permutation(WHERE, new Int32Array([0, 3, 1]));
            },
            "graph.data.lines[1].x[1]",
            "too high graph.data.lines[1].x[1]: 3\nis not at most: 2",
        );
    });

    it("reject a negative index", () => {
        assert_invalid(
            () => {
                validate_order_is_permutation(WHERE, new Int32Array([0, -1]));
            },
            "graph.data.lines[1].x[1]",
            "too low graph.data.lines[1].x[1]: -1\nis not at least: 0",
        );
    });

    it("reject a repeated index", () => {
        assert_invalid(
            () => {
                validate_order_is_permutation(WHERE, new Int32Array([1, 0, 1]));
            },
            "graph.data.lines[1].x[2]",
            "invalid graph.data.lines[1].x[2]: 1\nis a repeat of graph.data.lines[1].x[0]: 1",
        );
    });
});

// A tree of 3 leaves: the first two leaves are merged, then the third leaf joins them.
function tree_of_three(changes: Partial<TreeArrays> = {}): TreeArrays {
    return {
        lefts: new Int32Array([0, 3]),
        rights: new Int32Array([1, 2]),
        heights: new Float32Array([1, 2]),
        sizes: new Int32Array([2, 3]),
        order: new Int32Array([0, 1, 2]),
        ...changes,
    };
}

describe("the trees", () => {
    it("are valid", () => {
        validate_tree(WHERE, null);
        validate_tree(WHERE, tree_of_three());
        validate_tree(
            WHERE,
            tree_of_three({
                lefts: new Int32Array([0, 2]),
                rights: new Int32Array([1, 3]),
                order: new Int32Array([2, 0, 1]),
            }),
        );
    });

    it("list the leaves in the left-first order of the merges", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ order: new Int32Array([2, 0, 1]) }));
            },
            "graph.data.lines[1].x",
            "invalid graph.data.lines[1].x.order: expected the left-first order of the merges, " +
                "with leaf 2 at position 2",
        );
    });

    it("list each leaf once", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ order: new Int32Array([0, 1, 0]) }));
            },
            "graph.data.lines[1].x.order[2]",
            "invalid graph.data.lines[1].x.order[2]: 0\nis a repeat of graph.data.lines[1].x.order[0]: 0",
        );
    });

    it("merge each node once", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ lefts: new Int32Array([0, 0]) }));
            },
            "graph.data.lines[1].x",
            "invalid graph.data.lines[1].x: expected merge 1 to join two earlier nodes which no other merge joins",
        );
    });

    it("count the leaves of each merge", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ sizes: new Int32Array([2, 2]) }));
            },
            "graph.data.lines[1].x",
            "invalid graph.data.lines[1].x.sizes: expected the size of merge 1 to be the number of leaves under it",
        );
    });

    it("have finite heights", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ heights: new Float32Array([1, Number.NaN]) }));
            },
            "graph.data.lines[1].x.heights[1]",
            "non-finite graph.data.lines[1].x.heights[1]: NaN",
        );
    });

    it("have heights of at least 0", () => {
        validate_tree(WHERE, tree_of_three({ heights: new Float32Array([0, 0]) }));
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ heights: new Float32Array([-1, 2]) }));
            },
            "graph.data.lines[1].x.heights[0]",
            "too low graph.data.lines[1].x.heights[0]: -1.0\nis not at least: 0",
        );
    });

    it("have merges at least as high as the merges they join", () => {
        assert_invalid(
            () => {
                validate_tree(WHERE, tree_of_three({ heights: new Float64Array([2, 1.5]) }));
            },
            "graph.data.lines[1].x.heights[1]",
            "too low graph.data.lines[1].x.heights[1]: 1.5\nis not at least graph.data.lines[1].x.heights[0]: 2.0",
        );
    });

    it("may list merges in any order of their heights", () => {
        validate_tree(WHERE, {
            lefts: new Int32Array([0, 2, 4]),
            rights: new Int32Array([1, 3, 5]),
            heights: new Float32Array([3, 1, 4]),
            sizes: new Int32Array([2, 2, 4]),
            order: new Int32Array([0, 1, 2, 3]),
        });
    });
});

// Where the matrices of the tests are.
const MATRIX_WHERE: Where = ["data", "entries", "matrix"];

// The matrix `[[0, 1, 2], [3, 4, 5]]` in a layout, with some entries replaced, each given as `[row, column, value]`.
function matrix_of_six(
    layout: MatrixLayout,
    replaced: readonly (readonly [number, number, number])[] = [],
): Matrix<Float32Array> {
    const rows = [new Float32Array([0, 1, 2]), new Float32Array([3, 4, 5])];
    for (const [row, column, value] of replaced) {
        (rows[row] as Float32Array)[column] = value;
    }
    if (layout === "row_major") {
        return Matrix.from_rows(rows);
    }
    return Matrix.from_columns([0, 1, 2].map((column) => rows.map((row) => row[column] as number)));
}

describe("the matrices", () => {
    it("aren't empty", () => {
        validate_matrix_is_not_empty(MATRIX_WHERE, { rows: 2, columns: 3 });
        assert_invalid(
            () => {
                validate_matrix_is_not_empty(MATRIX_WHERE, { rows: 0, columns: 3 });
            },
            "graph.data.entries.matrix",
            "empty matrix graph.data.entries.matrix size: (0, 3)",
        );
        assert_invalid(
            () => {
                validate_matrix_is_not_empty(MATRIX_WHERE, { rows: 3, columns: 0 });
            },
            "graph.data.entries.matrix",
            "empty matrix graph.data.entries.matrix size: (3, 0)",
        );
    });

    it("have the expected size", () => {
        validate_matrix_size(WHERE, null, MATRIX_WHERE, { rows: 2, columns: 3 });
        validate_matrix_size(WHERE, { rows: 2, columns: 3 }, MATRIX_WHERE, { rows: 2, columns: 3 });
        for (const size of [
            { rows: 3, columns: 3 },
            { rows: 2, columns: 2 },
        ]) {
            assert_invalid(
                () => {
                    validate_matrix_size(WHERE, size, MATRIX_WHERE, { rows: 2, columns: 3 });
                },
                "graph.data.lines[1].x",
                `invalid size of graph.data.lines[1].x: (${String(size.rows)}, ${String(size.columns)})\n` +
                    "is different from size of graph.data.entries.matrix: (2, 3)",
            );
        }
    });

    it("have the expected length along a dimension", () => {
        validate_matrix_dimension(WHERE, null, "rows", MATRIX_WHERE, 2);
        validate_matrix_dimension(WHERE, { rows: 2, columns: 7 }, "rows", MATRIX_WHERE, 2);
        validate_matrix_dimension(WHERE, { rows: 7, columns: 3 }, "columns", MATRIX_WHERE, 3);
        assert_invalid(
            () => {
                validate_matrix_dimension(WHERE, { rows: 2, columns: 7 }, "columns", MATRIX_WHERE, 3);
            },
            "graph.data.lines[1].x",
            "invalid columns count of graph.data.lines[1].x: 7\n" +
                "is different from length of graph.data.entries.matrix: 3",
        );
    });

    it("validate their entries row by row, whatever their layout", () => {
        for (const layout of ["row_major", "column_major"] as const) {
            const validated: [number, string, number, number][] = [];
            validate_matrix_entries(MATRIX_WHERE, null, () => {
                assert.fail("validated an entry of no matrix");
            });
            validate_matrix_entries(MATRIX_WHERE, matrix_of_six(layout), (value, value_where, row, column) => {
                validated.push([value, location(value_where), row, column]);
            });
            assert.deepEqual(validated, [
                [0, "graph.data.entries.matrix[0, 0]", 0, 0],
                [1, "graph.data.entries.matrix[0, 1]", 0, 1],
                [2, "graph.data.entries.matrix[0, 2]", 0, 2],
                [3, "graph.data.entries.matrix[1, 0]", 1, 0],
                [4, "graph.data.entries.matrix[1, 1]", 1, 1],
                [5, "graph.data.entries.matrix[1, 2]", 1, 2],
            ]);
        }
    });

    it("of numbers are finite, the first non-finite one row by row, whatever their layout", () => {
        validate_matrix_is_finite(MATRIX_WHERE, null);
        for (const layout of ["row_major", "column_major"] as const) {
            validate_matrix_is_finite(MATRIX_WHERE, matrix_of_six(layout));
            // Column by column, the first non-finite entry would be [1, 0].
            assert_invalid(
                () => {
                    validate_matrix_is_finite(
                        MATRIX_WHERE,
                        matrix_of_six(layout, [
                            [0, 2, NaN],
                            [1, 0, Infinity],
                        ]),
                    );
                },
                "graph.data.entries.matrix[0, 2]",
                "non-finite graph.data.entries.matrix[0, 2]: NaN",
            );
        }
    });
});

describe("the validations of many entries", () => {
    // The number of entries of each test, more than the units of work between 2 attempts to beat.
    const N_ENTRIES = 20_000;

    it("beat while they validate the entries of a vector", async () => {
        const vector = new Float32Array(N_ENTRIES);
        assert.ok(
            (await work_beats(() => {
                validate_vector_entries(WHERE, vector, null, () => undefined);
            })) >= 1,
        );
        assert.ok(
            (await work_beats(() => {
                validate_vector_is_finite(WHERE, vector);
            })) >= 1,
        );
    });

    it("beat while they validate an order", async () => {
        const order = Int32Array.from({ length: N_ENTRIES }, (_value, index) => index);
        assert.ok(
            (await work_beats(() => {
                validate_order_is_permutation(WHERE, order);
            })) >= 1,
        );
    });

    it("beat while they validate the merges of a tree", async () => {
        // Each merge joins the next leaf to the merge before it.
        const n_merges = N_ENTRIES - 1;
        const tree: TreeArrays = {
            lefts: Int32Array.from({ length: n_merges }, (_value, merge) => (merge === 0 ? 0 : N_ENTRIES + merge - 1)),
            rights: Int32Array.from({ length: n_merges }, (_value, merge) => merge + 1),
            heights: Float32Array.from({ length: n_merges }, (_value, merge) => merge),
            sizes: Int32Array.from({ length: n_merges }, (_value, merge) => merge + 2),
            order: Int32Array.from({ length: N_ENTRIES }, (_value, index) => index),
        };
        assert.ok(
            (await work_beats(() => {
                validate_tree(WHERE, tree);
            })) >= 1,
        );
    });

    it("beat while they validate the entries of a matrix", async () => {
        const matrix = new Matrix({
            values: new Float32Array(N_ENTRIES),
            rows: 200,
            columns: 100,
            layout: "row_major",
        });
        assert.ok(
            (await work_beats(() => {
                validate_matrix_entries(MATRIX_WHERE, matrix, () => undefined);
            })) >= 1,
        );
        assert.ok(
            (await work_beats(() => {
                validate_matrix_is_finite(MATRIX_WHERE, matrix);
            })) >= 1,
        );
    });
});
