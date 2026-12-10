import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GraphSizes } from "../src/schema/types.ts";
import {
    ADDED_FIELDS,
    COLOR_PATHS,
    type ColorPath,
    DELIBERATE_DIFFERENCES,
    type DeliberateDifference,
    expected_figure,
    expected_sizes,
    type FigureDifference,
    first_difference,
    json_sizes,
    PIXEL_PATHS,
    type PixelPath,
    removed_hover_texts,
    SIZES_PIXEL_PATHS,
} from "./figure_comparison.ts";

// A Plotly binary array of some values, in the typed array of its dtype, with an optional shape.
function binary_array(dtype: string, values: ArrayBufferView, shape?: unknown): Record<string, unknown> {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const bdata = btoa(String.fromCharCode(...bytes));
    return shape === undefined ? { dtype, bdata } : { dtype, bdata, shape };
}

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

// The difference of the comparison of the figure with a changed figure, with the pixel paths.
function changed_difference(
    change: (changed: Record<string, unknown>) => void,
    pixel_paths: readonly PixelPath[] = [],
): FigureDifference | null {
    const changed = figure();
    change(changed);
    return first_difference(changed, figure(), pixel_paths);
}

// The trace of a figure at an index.
function trace(changed: Record<string, unknown>, index: number): Record<string, unknown> {
    return (changed.data as Record<string, unknown>[])[index] as Record<string, unknown>;
}

// The X coordinates of every trace, as pixel values.
const X_PIXELS: PixelPath = { path: "data[*].x", reason: "a test" };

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

describe("expected_figure of a binary z", () => {
    // The `z` of the expected trace of a trace of SomeGraphs.jl, and whether it has a `transpose`.
    function expected_z(julia_trace: Record<string, unknown>): [unknown, boolean] {
        const our_figure = { data: [], layout: {} };
        const expected = expected_figure("points", { data: [julia_trace] }, our_figure, new Set());
        const trace = (expected as { data: Record<string, unknown>[] }).data[0] as Record<string, unknown>;
        return [trace["z"], Object.hasOwn(trace, "transpose")];
    }

    it("decodes the values into rows by the shape, with null for NaN", () => {
        assert.deepEqual(expected_z({ z: binary_array("f4", new Float32Array([1, 2, 3, 4, 5, Number.NaN]), "2,3") }), [
            [
                [1, 2, 3],
                [4, 5, null],
            ],
            false,
        ]);
    });

    it("transposes the values given column by column, which lose their transpose", () => {
        const z = binary_array("f4", new Float32Array([1, 2, 3, 4, 5, 6]), "2,3");
        assert.deepEqual(expected_z({ z, transpose: true }), [
            [
                [1, 4],
                [2, 5],
                [3, 6],
            ],
            false,
        ]);
        assert.deepEqual(expected_z({ z, transpose: false }), [
            [
                [1, 2, 3],
                [4, 5, 6],
            ],
            true,
        ]);
    });

    it("takes a shape as text or as an array", () => {
        const values = new Int16Array([-1, 2, 3, 4]);
        const rows = [
            [-1, 2],
            [3, 4],
        ];
        assert.deepEqual(expected_z({ z: binary_array("i2", values, [2, 2]) }), [rows, false]);
        assert.deepEqual(expected_z({ z: binary_array("i2", values, "2,2") }), [rows, false]);
    });

    it("decodes every dtype", () => {
        const arrays: [string, ArrayBufferView, number[]][] = [
            ["f4", new Float32Array([0.5, -2]), [0.5, -2]],
            ["f8", new Float64Array([0.1, -2]), [0.1, -2]],
            ["i1", new Int8Array([-1, 2]), [-1, 2]],
            ["u1", new Uint8Array([255, 0]), [255, 0]],
            ["i2", new Int16Array([-300, 2]), [-300, 2]],
            ["u2", new Uint16Array([65_535, 1]), [65_535, 1]],
            ["i4", new Int32Array([-70_000, 2]), [-70_000, 2]],
            ["u4", new Uint32Array([4_000_000_000, 1]), [4_000_000_000, 1]],
        ];
        for (const [dtype, values, numbers] of arrays) {
            assert.deepEqual(expected_z({ z: binary_array(dtype, values, "1,2") }), [[numbers], false], dtype);
        }
    });

    it("is the same as our rows within the relative tolerance", () => {
        const [z] = expected_z({ z: binary_array("f8", new Float64Array([1, 2.000_000_1]), "1,2") });
        assert.equal(first_difference([[1, 2]], z), null);
        assert.deepEqual(first_difference([[1, 2.1]], z)?.path, "[0][1]");
    });

    it("fails on an unknown dtype", () => {
        assert.throws(
            () => expected_z({ z: { dtype: "f2", bdata: "AAAA", shape: "1,1" } }),
            /^Error: data\[0\]\.z: a binary array of an unknown dtype: f2$/,
        );
    });

    it("fails on bytes which aren't whole values", () => {
        assert.throws(
            () => expected_z({ z: binary_array("f4", new Uint8Array([1, 2, 3]), "1,1") }),
            /^Error: data\[0\]\.z: a binary array of 3 bytes of f4$/,
        );
    });

    it("fails on an invalid shape", () => {
        assert.throws(
            () => expected_z({ z: binary_array("u1", new Uint8Array([1, 2]), { rows: 2 }) }),
            /^Error: data\[0\]\.z: a binary array of an invalid shape: \{"rows":2\}$/,
        );
        assert.throws(
            () => expected_z({ z: binary_array("u1", new Uint8Array([1, 2]), ["2"]) }),
            /^Error: data\[0\]\.z: a binary array of an invalid shape: \["2"\]$/,
        );
    });

    it("fails on a shape which isn't of a matrix of its values", () => {
        for (const shape of [undefined, "2", "2,2"]) {
            assert.throws(
                () => expected_z({ z: binary_array("u1", new Uint8Array([1, 2]), shape) }),
                /^Error: data\[0\]\.z: a binary z of 2 values of the shape: \[2(,2)?\]$/,
                String(shape),
            );
        }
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

describe("first_difference of texts of numbers", () => {
    it("compares the numbers of SVG paths and lists of numbers as numbers", () => {
        assert.equal(
            first_difference({ path: "M 100100 -1e+37 L 0.1,2 Z" }, { path: "M 100100.0 -1.0e37 L 0.1000001,2.0 Z" }),
            null,
        );
        assert.equal(first_difference(["1 2.5"], ["1.0 2.5000001"]), null);
    });

    it("finds a different number in an SVG path", () => {
        assert.deepEqual(first_difference({ path: "M 1 2 Z" }, { path: "M 1 2.1 Z" }), {
            path: "path",
            actual: "M 1 2 Z",
            expected: "M 1 2.1 Z",
        });
    });

    it("compares the other tokens exactly", () => {
        for (const [actual, expected] of [
            ["M 1 2 Z", "L 1 2 Z"],
            ["M 1 2 Z", "M 1,2 Z"],
            ["M 1 2 Z", "M 1 2"],
        ]) {
            assert.deepEqual(first_difference(actual, expected), { path: "", actual, expected });
        }
    });

    it("compares other texts exactly", () => {
        for (const [actual, expected] of [
            ["1", "1.0"],
            ["x 1", "x 1.0"],
            ["M Z", "M  Z"],
        ]) {
            assert.deepEqual(first_difference(actual, expected), { path: "", actual, expected });
        }
    });
});

describe("first_difference with pixel paths", () => {
    it("allows a difference of a pixel at any index", () => {
        assert.equal(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [2, 1.5, 4];
                },
                [X_PIXELS],
            ),
            null,
        );
    });

    it("finds a difference beyond a pixel", () => {
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    trace(changed, 0).x = [2.5, 2.5, 3];
                },
                [X_PIXELS],
            ),
            { path: "data[0].x[0]", actual: 2.5, expected: 1 },
        );
    });

    it("applies only under its path", () => {
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    trace(changed, 0).y = [0.5, -0.5, null];
                },
                [X_PIXELS],
            )?.path,
            "data[0].y[0]",
        );
        assert.deepEqual(
            changed_difference(
                (changed) => {
                    changed.layout = { xaxis: { range: [0, 10.5] }, title: { text: "Title" }, showlegend: false };
                },
                [{ path: "layout.x", reason: "a test" }],
            )?.path,
            "layout.xaxis.range[1]",
        );
    });

    it("applies to the values of the rows of a matrix", () => {
        assert.equal(
            changed_difference(
                (changed) => {
                    trace(changed, 1).z = [
                        [1, 2, 3],
                        [4, 5, 7],
                    ];
                },
                [{ path: "data[1].z", reason: "a test" }],
            ),
            null,
        );
    });

    it("escapes the other characters of its path", () => {
        const pixel_path = { path: "a.b+c", reason: "a test" };
        assert.equal(first_difference({ a: { "b+c": 1 } }, { a: { "b+c": 2 } }, [pixel_path]), null);
        assert.deepEqual(first_difference({ a: { bbc: 1 } }, { a: { bbc: 2 } }, [pixel_path])?.path, "a.bbc");
    });

    it("are listed each once, with a reason", () => {
        const paths = PIXEL_PATHS.map(({ path }) => path);
        assert.equal(new Set(paths).size, paths.length);
        for (const { path, reason } of PIXEL_PATHS) {
            assert.notEqual(reason, "", path);
        }
    });
});

// The colors of every annotation's font, as color paths.
const FONT_COLORS: ColorPath = { path: "layout.annotations[*].font.color", reason: "a test" };

// The difference of comparing a color with an expected one, as a font color of an annotation, with the color paths.
function colors_difference(actual: string, expected: string, color_paths: readonly ColorPath[]): unknown {
    return first_difference(
        { layout: { annotations: [{ font: { color: actual } }] } },
        { layout: { annotations: [{ font: { color: expected } }] } },
        [],
        color_paths,
    );
}

describe("first_difference with color paths", () => {
    it("allows a difference of 1 in each channel", () => {
        assert.equal(colors_difference("#7bd151", "#7ad151", [FONT_COLORS]), null);
        assert.equal(colors_difference("#7BD252", "#7AD151", [FONT_COLORS]), null);
        assert.equal(colors_difference("#7bd15180", "#7ad1517f", [FONT_COLORS]), null);
        assert.equal(colors_difference("rgb(123, 209, 81)", "rgb(122, 210, 80)", [FONT_COLORS]), null);
        assert.equal(colors_difference("rgba(123,209,81,0.5)", "rgba(122,209,81,0.5)", [FONT_COLORS]), null);
        assert.equal(colors_difference("#808080", "#7f7f7f", [FONT_COLORS]), null);
    });

    it("finds a difference of 2 in a channel", () => {
        assert.deepEqual(colors_difference("#7cd151", "#7ad151", [FONT_COLORS]), {
            path: "layout.annotations[0].font.color",
            actual: "#7cd151",
            expected: "#7ad151",
        });
        assert.notEqual(colors_difference("rgb(124, 209, 81)", "rgb(122, 209, 81)", [FONT_COLORS]), null);
    });

    it("applies only under its path", () => {
        assert.notEqual(colors_difference("#7bd151", "#7ad151", []), null);
        assert.notEqual(
            colors_difference("#7bd151", "#7ad151", [{ path: "layout.annotations[*].bgcolor", reason: "a test" }]),
            null,
        );
    });

    it("requires the same format", () => {
        assert.notEqual(colors_difference("#7bd151", "rgb(122, 209, 81)", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("#7bd151ff", "#7ad151", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("#7BD151", "#7ad151", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("rgb(123,209,81)", "rgb(122, 209, 81)", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("rgba(123,209,81,0.5)", "rgba(122,209,81,0.4)", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("rgba(123,209,81)", "rgba(122,209,81)", [FONT_COLORS]), null);
        assert.notEqual(colors_difference("rgb(123,209,81,1)", "rgb(122,209,81,1)", [FONT_COLORS]), null);
    });

    it("compares other texts exactly", () => {
        assert.notEqual(colors_difference("red", "Red", [FONT_COLORS]), null);
        assert.equal(colors_difference("red", "red", [FONT_COLORS]), null);
    });

    it("are listed each once, with a reason", () => {
        const paths = COLOR_PATHS.map(({ path }) => path);
        assert.equal(new Set(paths).size, paths.length);
        for (const { path, reason } of COLOR_PATHS) {
            assert.notEqual(reason, "", path);
        }
    });
});

describe("expected_figure", () => {
    // The expected figure of a fixture, from a figure of SomeGraphs.jl and our figure (by default, one without traces),
    // and the deliberate differences it used.
    function expected_of(
        fixture: string,
        julia_figure: unknown,
        our_figure: unknown = { data: [], layout: {} },
    ): [unknown, Set<DeliberateDifference>] {
        const used_differences = new Set<DeliberateDifference>();
        return [expected_figure(fixture, julia_figure, our_figure, used_differences), used_differences];
    }

    // The layout of our figures: SomeGraphs.jl's layout, with the hover mode, and with the font of the hover label.
    // The font is added to SomeGraphs.jl's label, if any.
    function added_layout(
        julia_layout: Record<string, unknown> = {},
        julia_hoverlabel: Record<string, unknown> = {},
    ): Record<string, unknown> {
        return {
            ...julia_layout,
            hoverlabel: { ...julia_hoverlabel, font: { family: "Lato, sans-serif" } },
            hovermode: "closest",
        };
    }

    it("is SomeGraphs.jl's figure with the added fields for a fixture without deliberate differences", () => {
        const [expected, used_differences] = expected_of("points", figure());
        const our_figure = figure();
        our_figure["layout"] = added_layout(our_figure["layout"] as Record<string, unknown>);
        assert.deepEqual(expected, our_figure);
        assert.equal(used_differences.size, 0);
    });

    it("adds a field to an object of SomeGraphs.jl's figure which it has", () => {
        const [expected] = expected_of("points", { layout: { hoverlabel: { align: "left" } } });
        assert.deepEqual(expected, { layout: added_layout({}, { align: "left" }) });
    });

    it("replaces a value of SomeGraphs.jl's figure", () => {
        const julia_figure = { layout: { margin: { r: 15, t: 10 } } };
        const [expected, used_differences] = expected_of("distribution.box.horizontal.log10", julia_figure);
        assert.deepEqual(expected, { layout: added_layout({ margin: { r: 21, t: 10 } }) });
        assert.deepEqual(julia_figure, { layout: { margin: { r: 15, t: 10 } } });
        assert.equal(used_differences.size, 1);
    });

    it("adds a field to an object of SomeGraphs.jl's figure", () => {
        const [expected] = expected_of("distribution.box.horizontal.line", { data: [{ type: "box" }] });
        assert.deepEqual(expected, {
            data: [{ type: "box", fillcolor: "rgba(0,0,0,0)" }],
            layout: added_layout(),
        });
    });

    it("fails on an added field which SomeGraphs.jl's figure has", () => {
        assert.throws(
            () => expected_of("points", { layout: { hoverlabel: { font: { family: "Arial" } } } }),
            /^Error: points: an added field which SomeGraphs.jl's figure has: layout\.hoverlabel\.font$/,
        );
    });

    it("fails without an object of the path of an added field", () => {
        assert.throws(
            () => expected_of("points", { layout: { hoverlabel: "left" } }),
            /^Error: points: no object of layout\.hoverlabel\.font for an added field$/,
        );
    });

    it("fails without the object of the path", () => {
        assert.throws(
            () => expected_of("distribution.box.horizontal.line", { data: [] }),
            /^Error: distribution.box.horizontal.line: no data\[0\].fillcolor for a deliberate difference$/,
        );
        assert.throws(
            () => expected_of("lines.values", { data: [{ x: 1 }] }),
            /^Error: lines.values: no data\[1\].x for a deliberate difference$/,
        );
    });

    it("fails on a value which is SomeGraphs.jl's", () => {
        assert.throws(
            () => expected_of("distribution.box.horizontal.log10", { layout: { margin: { r: 21 } } }),
            /^Error: distribution\.box\.horizontal\.log10: a deliberate difference which is .* layout\.margin\.r$/,
        );
    });

    it("copies the uid of each trace, and the uirevision and datarevision of the layout, from our figure", () => {
        const our_figure = {
            data: [{ uid: "a" }, { x: [1] }, { uid: "c" }],
            layout: { uirevision: "r", datarevision: "s" },
        };
        const [expected] = expected_of("points", { data: [{ x: [1] }, { x: [2] }] }, our_figure);
        assert.deepEqual(expected, {
            data: [{ x: [1], uid: "a" }, { x: [2] }],
            layout: { ...added_layout(), uirevision: "r", datarevision: "s" },
        });
    });

    it("replaces the uid, the uirevision and the datarevision which SomeGraphs.jl's figure has with ours", () => {
        const julia_figure = { data: [{ uid: "b" }, { uid: "d" }], layout: { uirevision: "q", datarevision: 1 } };
        const our_figure = { data: [{ uid: "a" }, {}], layout: { uirevision: "r", datarevision: "s" } };
        const [expected] = expected_of("points", julia_figure, our_figure);
        assert.deepEqual(expected, {
            data: [{ uid: "a" }, { uid: "d" }],
            layout: { ...added_layout(), uirevision: "r", datarevision: "s" },
        });
    });

    it("are listed each once per fixture and path, with a reason", () => {
        const keys = DELIBERATE_DIFFERENCES.map(({ fixture, path }) => `${fixture} ${path}`);
        assert.equal(new Set(keys).size, keys.length);
        for (const { fixture, reason } of DELIBERATE_DIFFERENCES) {
            assert.notEqual(reason, "", fixture);
        }
    });

    it("adds fields listed each once, with a reason", () => {
        const paths = ADDED_FIELDS.map(({ path }) => path);
        assert.equal(new Set(paths).size, paths.length);
        for (const { path, reason } of ADDED_FIELDS) {
            assert.notEqual(reason, "", path);
        }
    });
});

describe("expected_sizes", () => {
    // The sizes of SomeGraphs.jl's figure of 700 by 450 pixels, with margins of 30 on the left, 20 on the right, 10 on
    // top and 40 at the bottom, and a data area with leading overheads of 5 by 6 pixels, and gaps of 7 by 8 pixels.
    const julia_sizes = new GraphSizes({
        figure: [700, 450],
        plot: [30, 10, 650, 400],
        data: [35, 16, 640, 390],
        used_data: [35, 16, 640, 390],
        net_data: [633, 382],
        minimal: [200, 150],
    });

    it("are SomeGraphs.jl's sizes for a fixture without deliberate differences of its margins", () => {
        assert.deepEqual(expected_sizes("points", julia_sizes, {}), json_sizes(julia_sizes));
    });

    it("carry a wider right margin or top margin into the sizes", () => {
        const julia_figure = { layout: { margin: { l: 30, r: 15, t: 4, b: 40 } } };
        assert.deepEqual(expected_sizes("distribution.box.horizontal.log10", julia_sizes, julia_figure), {
            figure: { width: 700, height: 450 },
            plot: { left: 30, top: 10, width: 644, height: 400 },
            data: { left: 35, top: 16, width: 634, height: 390 },
            used_data: { left: 35, top: 16, width: 634, height: 390 },
            net_data: { width: 627, height: 382 },
            minimal: { width: 206, height: 150 },
        });
        assert.deepEqual(expected_sizes("distribution.box.vertical.log10", julia_sizes, julia_figure), {
            figure: { width: 700, height: 450 },
            plot: { left: 30, top: 22, width: 650, height: 388 },
            data: { left: 35, top: 28, width: 640, height: 378 },
            used_data: { left: 35, top: 28, width: 640, height: 378 },
            net_data: { width: 633, height: 370 },
            minimal: { width: 200, height: 162 },
        });
    });

    it("fail without the margin in SomeGraphs.jl's figure", () => {
        assert.throws(
            () => expected_sizes("distribution.box.horizontal.log10", julia_sizes, { layout: { margin: {} } }),
            new Error("distribution.box.horizontal.log10: no layout.margin.r in SomeGraphs.jl's figure"),
        );
    });

    it("compare within a pixel in each field", () => {
        const paths = SIZES_PIXEL_PATHS.map(({ path }) => path);
        assert.deepEqual(paths, ["figure", "plot", "data", "used_data", "net_data", "minimal"]);
        for (const { path, reason } of SIZES_PIXEL_PATHS) {
            assert.notEqual(reason, "", path);
        }
        const sizes = json_sizes(julia_sizes) as Record<string, Record<string, number>>;
        (sizes["used_data"] as Record<string, number>)["width"] = 641;
        assert.equal(first_difference(sizes, json_sizes(julia_sizes), SIZES_PIXEL_PATHS), null);
        (sizes["minimal"] as Record<string, number>)["height"] = 152;
        assert.deepEqual(first_difference(sizes, json_sizes(julia_sizes), SIZES_PIXEL_PATHS), {
            path: "minimal.height",
            actual: 152,
            expected: 150,
        });
    });
});

describe("removed_hover_texts", () => {
    it("removes the hover texts of the traces whose hovers our figure leaves to the page", () => {
        const julia_figure = {
            data: [
                { customdata: [1, 2], text: ["a", "b"], hovertemplate: "%{text}<extra></extra>" },
                { customdata: ["c"], hovertemplate: "%{customdata}<extra></extra>" },
                { text: ["d"], hovertemplate: "%{text}<extra></extra>" },
                { text: ["e"], hovertemplate: "%{text}<extra></extra>", hoverinfo: "text" },
                { text: ["f"], hovertemplate: "%{x}" },
                { hoverinfo: "none" },
            ],
        };
        const our_figure = {
            data: [
                { customdata: [1, 2], hoverinfo: "none" },
                { hoverinfo: "none" },
                {},
                { hoverinfo: "none" },
                { hoverinfo: "none" },
                { hoverinfo: "none" },
            ],
        };
        assert.deepEqual(
            removed_hover_texts(julia_figure, our_figure),
            new Map([
                [0, ["a", "b"]],
                [1, ["c"]],
            ]),
        );
        assert.deepEqual(julia_figure.data.slice(0, 2), [
            { customdata: [1, 2], hoverinfo: "none" },
            { hoverinfo: "none" },
        ]);
        assert.deepEqual(julia_figure.data[2], { text: ["d"], hovertemplate: "%{text}<extra></extra>" });
    });

    it("requires the traces and their hover texts", () => {
        assert.throws(() => removed_hover_texts({}, { data: [] }), new Error("figures without traces"));
        assert.throws(
            () =>
                removed_hover_texts(
                    { data: [{ text: "a", hovertemplate: "%{text}<extra></extra>" }] },
                    { data: [{ hoverinfo: "none" }] },
                ),
            new Error("no hover texts in the text of the trace 0"),
        );
    });
});
