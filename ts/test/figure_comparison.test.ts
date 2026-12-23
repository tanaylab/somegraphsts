import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type FigureDifference, first_difference } from "./figure_comparison.ts";

// A small figure, with a trace of plain arrays and a trace of a matrix as rows.
function figure(): Record<string, unknown> {
    return {
        data: [
            { type: "scatter", x: [1, 2.5, 3], y: [0.1, -0.5, null], marker: { size: 6 } },
            {
                type: "heatmap",
                z: [
                    [1, 2, 3],
                    [4, 5, 6],
                ],
            },
        ],
        layout: { xaxis: { range: [0, 10] }, title: { text: "Title" }, showlegend: false },
    };
}

// The difference of the comparison of the figure with a changed figure.
function changed_difference(change: (changed: Record<string, unknown>) => void): FigureDifference | null {
    const changed = figure();
    change(changed);
    return first_difference(changed, figure());
}

// The trace of a figure at an index.
function trace(changed: Record<string, unknown>, index: number): Record<string, unknown> {
    return (changed.data as Record<string, unknown>[])[index] as Record<string, unknown>;
}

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

describe("first_difference with the relative tolerance", () => {
    it("allows a relative difference within it", () => {
        assert.equal(first_difference([1000, -0.001], [1000.0005, -0.001_000_000_5]), null);
    });

    it("finds a relative difference beyond it", () => {
        assert.deepEqual(first_difference([1000], [1000.002]), { path: "[0]", actual: 1000, expected: 1000.002 });
    });

    it("finds any difference from 0", () => {
        assert.deepEqual(first_difference([1e-300], [0]), { path: "[0]", actual: 1e-300, expected: 0 });
    });
});
