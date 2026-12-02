import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type FigureDifference, first_difference, type Tolerance } from "./figure_comparison.ts";

// A Plotly binary array of some values, in the typed array of its dtype, with an optional shape.
function binary_array(dtype: string, values: ArrayBufferView, shape?: unknown): Record<string, unknown> {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const bdata = btoa(String.fromCharCode(...bytes));
    return shape === undefined ? { dtype, bdata } : { dtype, bdata, shape };
}

// A small figure, with a trace of plain arrays and a trace of a binary matrix.
function figure(): Record<string, unknown> {
    return {
        data: [
            { type: "scatter", x: [1, 2.5, 3], y: [0.1, -0.5, null], marker: { size: 6 } },
            { type: "heatmap", z: binary_array("f4", new Float32Array([1, 2, 3, 4, 5, 6]), "2,3") },
        ],
        layout: { xaxis: { range: [0, 10] }, title: { text: "Title" }, showlegend: false },
    };
}

// The difference of the comparison of the figure with a changed figure, with the tolerances.
function changed_difference(
    change: (changed: Record<string, unknown>) => void,
    tolerances: readonly Tolerance[] = [],
): FigureDifference | null {
    const changed = figure();
    change(changed);
    return first_difference(changed, figure(), tolerances);
}

// The trace of a figure at an index.
function trace(changed: Record<string, unknown>, index: number): Record<string, unknown> {
    return (changed.data as Record<string, unknown>[])[index] as Record<string, unknown>;
}

// The tolerance of the X coordinates of every trace.
const X_TOLERANCE: Tolerance = { path: "data[*].x", maximal_difference: 0.01, reason: "a test" };

describe("first_difference", () => {
    it("finds no difference between the same figures", () => {
        assert.equal(first_difference(figure(), figure()), null);
    });

    it("compares the keys of objects in any order", () => {
        assert.equal(first_difference({ a: 1, b: 2 }, { b: 2, a: 1 }), null);
    });

    it("finds a different number", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 0).x = [1, 2.5, 4];
            }),
            { path: "data[0].x[2]", actual: 4, expected: 3 },
        );
    });

    it("finds the first difference in the sorted keys", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                changed.layout = { xaxis: { range: [0, 11] }, title: { text: "Other" }, showlegend: false };
            })?.path,
            "layout.title.text",
        );
    });

    it("finds a missing key", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                delete trace(changed, 0).marker;
            }),
            { path: "data[0].marker", actual: undefined, expected: { size: 6 } },
        );
    });

    it("finds an extra key", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 0).name = "extra";
            }),
            { path: "data[0].name", actual: "extra", expected: undefined },
        );
    });

    it("finds a different length", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 0).x = [1, 2.5];
            }),
            { path: "data[0].x.length", actual: 2, expected: 3 },
        );
    });

    it("finds a different kind of value", () => {
        assert.deepEqual(first_difference({ a: [1] }, { a: { 0: 1 } }), { path: "a", actual: [1], expected: { 0: 1 } });
        assert.deepEqual(first_difference({ a: "1" }, { a: 1 }), { path: "a", actual: "1", expected: 1 });
        assert.deepEqual(first_difference({ a: null }, { a: 0 }), { path: "a", actual: null, expected: 0 });
    });

    it("finds a different value at the top", () => {
        assert.deepEqual(first_difference(1, 2), { path: "", actual: 1, expected: 2 });
    });

    it("takes NaN as the same as NaN, and 0 as the same as -0", () => {
        assert.equal(first_difference([Number.NaN, 0], [Number.NaN, -0]), null);
        assert.deepEqual(first_difference([Number.NaN], [0]), { path: "[0]", actual: Number.NaN, expected: 0 });
    });
});

describe("first_difference of binary arrays", () => {
    it("finds a different decoded value at its index", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 1).z = binary_array("f4", new Float32Array([1, 2, 3, 4, 5, 7]), "2,3");
            }),
            { path: "data[1].z[5]", actual: 7, expected: 6 },
        );
    });

    it("finds a different dtype", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 1).z = binary_array("f8", new Float64Array([1, 2, 3, 4, 5, 6]), "2,3");
            }),
            { path: "data[1].z.dtype", actual: "f8", expected: "f4" },
        );
    });

    it("finds a different shape", () => {
        assert.deepEqual(
            changed_difference((changed) => {
                trace(changed, 1).z = binary_array("f4", new Float32Array([1, 2, 3, 4, 5, 6]), "3,2");
            }),
            { path: "data[1].z.shape", actual: [3, 2], expected: [2, 3] },
        );
    });

    it("takes a shape as text or as an array, and a vector without a shape", () => {
        const values = new Int16Array([-1, 2, 3]);
        assert.equal(first_difference(binary_array("i2", values, [3]), binary_array("i2", values, "3")), null);
        assert.equal(first_difference(binary_array("i2", values), binary_array("i2", values, "3")), null);
    });

    it("decodes every dtype", () => {
        const arrays: [string, ArrayBufferView][] = [
            ["f4", new Float32Array([0.5, Number.NaN])],
            ["f8", new Float64Array([0.1, -2])],
            ["i1", new Int8Array([-1, 2])],
            ["u1", new Uint8Array([255, 0])],
            ["i2", new Int16Array([-300, 2])],
            ["u2", new Uint16Array([65_535, 1])],
            ["i4", new Int32Array([-70_000, 2])],
            ["u4", new Uint32Array([4_000_000_000, 1])],
        ];
        for (const [dtype, values] of arrays) {
            assert.equal(first_difference(binary_array(dtype, values), binary_array(dtype, values)), null, dtype);
            const other = binary_array(dtype, new Uint8Array(values.byteLength));
            assert.equal(first_difference(binary_array(dtype, values), other)?.path, "[0]", dtype);
        }
    });

    it("differs from a plain array of the same values", () => {
        const binary = binary_array("f8", new Float64Array([1, 2]));
        assert.deepEqual(first_difference({ z: binary }, { z: [1, 2] }), {
            path: "z",
            actual: binary,
            expected: [1, 2],
        });
        assert.deepEqual(first_difference({ z: [1, 2] }, { z: binary }), {
            path: "z",
            actual: [1, 2],
            expected: binary,
        });
    });

    it("fails on an unknown dtype", () => {
        const binary = { dtype: "f2", bdata: "AAAA" };
        assert.throws(() => first_difference({ z: binary }, { z: binary }), /^Error: z: .* unknown dtype: f2$/);
    });

    it("fails on bytes which aren't whole values", () => {
        const binary = binary_array("f4", new Uint8Array([1, 2, 3]));
        assert.throws(() => first_difference({ z: binary }, { z: binary }), /^Error: z: .* of 3 bytes of f4$/);
    });

    it("fails on an invalid shape", () => {
        const binary = binary_array("u1", new Uint8Array([1, 2]), { rows: 2 });
        assert.throws(
            () => first_difference({ z: binary }, { z: binary }),
            /^Error: z: .* invalid shape: \{"rows":2\}$/,
        );
        const texts = binary_array("u1", new Uint8Array([1, 2]), ["2"]);
        assert.throws(() => first_difference({ z: texts }, { z: texts }), /^Error: z: .* invalid shape: \["2"\]$/);
    });
});

describe("first_difference with tolerances", () => {
    it("allows a difference within the tolerance at any index", () => {
        assert.equal(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [1.005, 2.5, 3];
                },
                [X_TOLERANCE],
            ),
            null,
        );
    });

    it("finds a difference beyond the tolerance", () => {
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [1.02, 2.5, 3];
                },
                [X_TOLERANCE],
            ),
            { path: "data[0].x[0]", actual: 1.02, expected: 1 },
        );
    });

    it("applies only under its path", () => {
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    trace(changed, 0).y = [0.105, -0.5, null];
                },
                [X_TOLERANCE],
            )?.path,
            "data[0].y[0]",
        );
        const tolerance = { path: "layout.x", maximal_difference: 1, reason: "a test" };
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    changed.layout = { xaxis: { range: [0, 10.5] }, title: { text: "Title" }, showlegend: false };
                },
                [tolerance],
            )?.path,
            "layout.xaxis.range[1]",
        );
    });

    it("applies to the values of a binary array", () => {
        const tolerance = { path: "data[1].z", maximal_difference: 0.5, reason: "a test" };
        assert.equal(
            changed_difference(
                (changed) => {
                    trace(changed, 1).z = binary_array("f4", new Float32Array([1, 2, 3, 4, 5, 6.25]), "2,3");
                },
                [tolerance],
            ),
            null,
        );
    });

    it("takes the first tolerance which covers the path", () => {
        const strict = { path: "data[0]", maximal_difference: 0, reason: "a test" };
        assert.equal(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [1.005, 2.5, 3];
                },
                [X_TOLERANCE, strict],
            ),
            null,
        );
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [1.005, 2.5, 3];
                },
                [strict, X_TOLERANCE],
            )?.path,
            "data[0].x[0]",
        );
    });

    it("escapes the other characters of its path", () => {
        const tolerance = { path: "a.b+c", maximal_difference: 1, reason: "a test" };
        assert.equal(first_difference({ a: { "b+c": 1 } }, { a: { "b+c": 2 } }, [tolerance]), null);
        assert.deepEqual(first_difference({ a: { bbc: 1 } }, { a: { bbc: 2 } }, [tolerance])?.path, "a.bbc");
    });
});
