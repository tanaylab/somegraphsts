import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    axis_line_place,
    axis_screen_ticks_angle,
    axis_ticks_prefix,
    decimal_text,
    entities_hovers,
    final_scaled_range,
    finalize_layout,
    joined_hovers,
    masked_values,
    numeric_values,
    plotly_axis_values,
    plotly_ticks,
    type PlotlyLayout,
    range_values,
    rotated_label_extent,
    scale_axis_value,
    scale_axis_values,
    scale_value_label,
    single_value_places,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
    zero_forced_range,
} from "../src/render/utilities.ts";
import { InvalidGraphError, type Where } from "../src/render/validations.ts";
import {
    AutomaticColors,
    AxisConfiguration,
    BandsConfiguration,
    BandsData,
    CategoricalPalette,
    ColorsConfiguration,
    type ColorsConfigurationOptions,
    ContinuousPalette,
    FigureConfiguration,
    NamedPalette,
    ScaleConfiguration,
    VectorEntitiesData,
    VectorHoverTexts,
    VectorValuesData,
} from "../src/schema/types.ts";

// Where the colors data and configuration of the tests are.
const DATA_WHERE: Where = ["data", "colors", "vector"];
const CONFIGURATION_WHERE: Where = ["configuration", "colors"];

// Check that a validation throws an `InvalidGraphError` at a path, of a message.
function assert_invalid(validation: () => void, path: string, message: string): void {
    assert.throws(validation, (error: unknown) => {
        assert.ok(error instanceof InvalidGraphError);
        assert.equal(error.path, path);
        assert.equal(error.message, message);
        return true;
    });
}

describe("validate_graph_bands", () => {
    const linear_axis = new AxisConfiguration();

    it("accepts a filled middle band between the data's offsets", () => {
        validate_graph_bands(
            "bands",
            new BandsConfiguration({ middle: { line: { is_filled: true } } }),
            new BandsData({ low_offset: 1, high_offset: 2 }),
            linear_axis,
        );
    });

    it("requires the low and high offsets for a filled middle band", () => {
        assert_invalid(
            () => {
                validate_graph_bands(
                    "bands",
                    new BandsConfiguration({ middle: { line: { is_filled: true } }, low: { offset: 1 } }),
                    new BandsData(),
                    linear_axis,
                );
            },
            "graph.configuration.bands.middle.line.is_filled",
            "graph.configuration.bands.middle.line.is_filled requires graph.configuration.bands.high.offset " +
                "or graph.data.bands.high_offset",
        );
    });

    it("requires finite offsets of the data", () => {
        assert_invalid(
            () => {
                validate_graph_bands(
                    "bands",
                    new BandsConfiguration(),
                    new BandsData({ middle_offset: NaN }),
                    linear_axis,
                );
            },
            "graph.data.bands.middle_offset",
            "non-finite graph.data.bands.middle_offset: NaN",
        );
    });

    it("requires the offsets of the data in order", () => {
        assert_invalid(
            () => {
                validate_graph_bands(
                    "bands",
                    new BandsConfiguration(),
                    new BandsData({ middle_offset: 2, high_offset: 1 }),
                    linear_axis,
                );
            },
            "graph.data.bands.middle_offset",
            "range low limit graph.data.bands.middle_offset: 2.0\n" +
                "is not below high limit graph.data.bands.high_offset: 1.0",
        );
    });

    it("requires positive offsets of the data along a log scale axis", () => {
        assert_invalid(
            () => {
                validate_graph_bands(
                    "bands",
                    new BandsConfiguration(),
                    new BandsData({ low_offset: -1 }),
                    new AxisConfiguration({ scale: { log_base: "Log10Base" } }),
                );
            },
            "graph.data.bands.low_offset",
            "too low graph.data.bands.low_offset: -1.0\nis not above: 0",
        );
    });
});

// Validate colors data with a colors configuration of some options, and a mask.
function check_colors(
    colors_data: readonly number[] | readonly string[] | Float64Array | null,
    options: ColorsConfigurationOptions,
    mask: readonly boolean[] | null = null,
): void {
    const vector = new VectorValuesData({ vector: colors_data }).vector;
    validate_colors(DATA_WHERE, vector, CONFIGURATION_WHERE, new ColorsConfiguration(options), mask);
}

// Check that colors data with a colors configuration of some options is invalid.
function assert_invalid_colors(
    colors_data: readonly number[] | readonly string[] | Float64Array | null,
    options: ColorsConfigurationOptions,
    path: string,
    message: string,
): void {
    assert_invalid(
        () => {
            check_colors(colors_data, options);
        },
        path,
        message,
    );
}

// The palettes of the tests.
const CATEGORICAL_PALETTE = new CategoricalPalette({ keys: ["a", "b"], colors: ["red", "blue"] });
const CONTINUOUS_PALETTE = new ContinuousPalette({ values: [0, 1], colors: ["red", "blue"] });

describe("validate_colors", () => {
    it("rejects data for a fixed color", () => {
        check_colors(null, { fixed: "red" });
        assert_invalid_colors(
            ["red"],
            { fixed: "red" },
            "graph.data.colors.vector",
            "can't specify graph.data.colors.vector\nfor graph.configuration.colors.fixed: red",
        );
    });

    it("requires data for a shown legend", () => {
        check_colors([1], { legend: { show: true } });
        assert_invalid_colors(
            null,
            { legend: { show: true } },
            "graph.data.colors.vector",
            "must specify graph.data.colors.vector\nfor graph.configuration.colors.legend.show",
        );
    });

    it("rejects a shown legend of color names", () => {
        check_colors(["a"], { legend: { show: true }, palette: new AutomaticColors() });
        assert_invalid_colors(
            ["red"],
            { legend: { show: true } },
            "graph.configuration.colors.legend.show",
            "can't specify graph.configuration.colors.legend.show\nfor named graph.data.colors.vector",
        );
    });

    it("requires numbers for a numeric scale", () => {
        assert_invalid_colors(
            ["red"],
            { scale: { maximum: 1 } },
            "graph.data.colors.vector",
            "must specify numeric graph.data.colors.vector\n" +
                "when using any of graph.configuration.colors.scale.(minimum,maximum,log_base,percent)",
        );
    });

    it("requires the shown values at least the minimum to have a log along a log scale", () => {
        check_colors([0, 1], { scale: { log_base: "Log10Base" } }, [false, true]);
        check_colors([0, 1], { scale: { log_base: "Log10Base", minimum: 0.5 } });
        assert_invalid_colors(
            new Float64Array([1, 0]),
            { scale: { log_base: "Log10Base" } },
            "graph.data.colors.vector[1]",
            "too low graph.data.colors.vector[1].(value + graph.configuration.colors.scale.log_regularization): 0.0\n" +
                "is not above: 0",
        );
    });

    it("requires the shown color names to be colors", () => {
        check_colors(["red", "Oobleck"], {}, [true, false]);
        assert_invalid_colors(
            ["red", "Oobleck"],
            {},
            "graph.data.colors.vector[1]",
            "invalid graph.data.colors.vector[1]: Oobleck",
        );
    });

    it("requires the shown keys of a categorical palette in it", () => {
        check_colors(["a", "c"], { palette: CATEGORICAL_PALETTE }, [true, false]);
        assert_invalid_colors(
            ["a", "c"],
            { palette: CATEGORICAL_PALETTE },
            "graph.data.colors.vector[1]",
            "invalid graph.data.colors.vector[1]: c\ndoes not exist in graph.configuration.colors.palette",
        );
    });

    it("requires strings for a categorical palette", () => {
        assert_invalid_colors(
            [1],
            { palette: CATEGORICAL_PALETTE },
            "graph.data.colors.vector",
            "numeric graph.data.colors.vector\nspecified for categorical graph.configuration.colors.palette",
        );
        assert_invalid_colors(
            null,
            { palette: CATEGORICAL_PALETTE },
            "graph.data.colors.vector",
            "must specify (categorical) graph.data.colors.vector\nfor categorical graph.configuration.colors.palette",
        );
    });

    it("requires numbers for a continuous palette", () => {
        check_colors([0.5], { palette: CONTINUOUS_PALETTE });
        assert_invalid_colors(
            ["a"],
            { palette: CONTINUOUS_PALETTE },
            "graph.data.colors.vector",
            "categorical graph.data.colors.vector\nspecified for continuous graph.configuration.colors.palette",
        );
        assert_invalid_colors(
            null,
            { palette: CONTINUOUS_PALETTE },
            "graph.data.colors.vector",
            "must specify (numeric) graph.data.colors.vector\nfor continuous graph.configuration.colors.palette",
        );
    });

    it("accepts any data for a named palette", () => {
        check_colors([0.5], { palette: new NamedPalette({ name: "Blues" }) });
    });
});

describe("validate_values", () => {
    it("requires values which have a log along a log scale axis", () => {
        const axis = new AxisConfiguration({ scale: { log_base: "Log2Base", log_regularization: 1 } });
        validate_values(["data", "x"], new Float64Array([0, 1]), ["configuration", "x_axis"], axis);
        validate_values(["data", "x"], null, ["configuration", "x_axis"], axis);
        assert_invalid(
            () => {
                validate_values(["data", "x"], new Float64Array([0, -1.5]), ["configuration", "x_axis"], axis);
            },
            "graph.data.x[1]",
            "too low graph.data.x.([1] + graph.configuration.x_axis.scale.log_regularization): -0.5\n" +
                "is not above: 0",
        );
    });
});

describe("validate_numeric_values", () => {
    it("accepts missing values which aren't required", () => {
        assert.equal(validate_numeric_values(["data", "x"], null, false), null);
    });

    it("rejects strings", () => {
        assert_invalid(
            () => {
                validate_numeric_values(["data", "x"], ["a"], false);
            },
            "graph.data.x",
            "non-numeric graph.data.x",
        );
    });
});

describe("numeric_values", () => {
    it("are the numbers of values data", () => {
        assert.equal(numeric_values(new VectorValuesData()), null);
        assert.deepEqual(numeric_values(new VectorValuesData({ vector: [1] })), new Float32Array([1]));
    });
});

describe("axis_screen_ticks_angle", () => {
    it("keeps the labels horizontal by default", () => {
        assert.equal(axis_screen_ticks_angle(null, false), 0);
        assert.equal(axis_screen_ticks_angle(null, true), 0);
    });

    it("turns the labels of a vertical axis by a right angle, never upside down", () => {
        assert.equal(axis_screen_ticks_angle(30, false), 30);
        assert.equal(axis_screen_ticks_angle(30, true), -60);
        assert.equal(axis_screen_ticks_angle(-30, true), 60);
    });
});

describe("rotated_label_extent", () => {
    // The length of a label of 20 pixels at 30 degrees along the axis it is perpendicular to.
    const LONG = 20 * Math.cos(Math.PI / 6);

    // Check the extent of a label of 20 by 10 pixels, or by 0 pixels when rotated, up to rounding errors.
    function assert_extent(screen_angle: number, is_vertical_axis: boolean, expected: readonly number[]): void {
        const height = screen_angle % 90 === 0 ? 10 : 0;
        const { depth, before, after } = rotated_label_extent({ width: 20, height, screen_angle, is_vertical_axis });
        [depth, before, after].forEach((value, index) => {
            assert.ok(Math.abs(value - (expected[index] as number)) < 1e-12, `${String(value)} at ${String(index)}`);
        });
    }

    it("centers a level label on its tick", () => {
        assert_extent(0, false, [10, 10, 10]);
        assert_extent(90, true, [10, 10, 10]);
        assert_extent(-90, false, [20, 5, 5]);
    });

    it("hangs a label which rises to the right before an x tick, and after a y tick", () => {
        assert_extent(-30, false, [10, LONG, 0]);
        assert_extent(-30, true, [LONG, 0, 10]);
    });

    it("hangs a label which falls to the right after an x tick, and before a y tick", () => {
        assert_extent(30, false, [10, 0, LONG]);
        assert_extent(30, true, [LONG, 10, 0]);
    });
});

describe("plotly_ticks", () => {
    const linear_scale = new ScaleConfiguration();

    it("steps by 2, 5 or 10 times a power of 10", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: -0.15, maximum: 0.25 }, 5), {
            values: [-0.1, 0, 0.1, 0.2],
            labels: ["\u22120.1", "0.0", "0.1", "0.2"],
        });
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: 0, maximum: 20_000 }, 5).labels, [
            "0",
            "5000",
            "10000",
            "15000",
            "20000",
        ]);
    });

    it("shows a single value with up to 3 significant digits", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: 0.125, maximum: 0.125 }, 5), {
            values: [0.125],
            labels: ["0.125"],
        });
    });

    it("shows the ticks digits, the prefix and the suffix", () => {
        const scale = new ScaleConfiguration({ ticks_digits: 2, percent: true });
        assert.deepEqual(plotly_ticks(scale, { minimum: -1, maximum: 1 }, 4).labels, ["\u22121.00%", "0.00%", "1.00%"]);
        const log2_scale = new ScaleConfiguration({ log_base: "Log2Base" });
        assert.deepEqual(plotly_ticks(log2_scale, { minimum: 0, maximum: 4 }, 4).labels, ["20", "22", "24"]);
    });
});

describe("axis_ticks_prefix", () => {
    it("is the base of a Log2Base scale", () => {
        assert.equal(axis_ticks_prefix(new ScaleConfiguration()), null);
        assert.equal(axis_ticks_prefix(new ScaleConfiguration({ log_base: "Log2Base" })), "<sub>2</sub>");
    });

    it("doesn't exist for a Log10Base scale", () => {
        assert.throws(
            () => axis_ticks_prefix(new ScaleConfiguration({ log_base: "Log10Base" })),
            new Error("internal error: the prefix of the ticks of a Log10Base scale"),
        );
    });
});

describe("scale_value_label", () => {
    it("uses SI suffixes for a Log10Base scale", () => {
        const scale = new ScaleConfiguration({ log_base: "Log10Base" });
        assert.equal(scale_value_label(scale, 1200, 0), "1k");
        assert.equal(scale_value_label(scale, 3_000_000, 7), "3.0M");
        assert.equal(scale_value_label(scale, 5, 1), "5.0");
    });

    it("prefixes the base of a Log2Base scale", () => {
        assert.equal(scale_value_label(new ScaleConfiguration({ log_base: "Log2Base" }), 3, 1), "<sub>2</sub>3.0");
    });

    it("is the decimal value of a linear scale", () => {
        assert.equal(scale_value_label(new ScaleConfiguration(), -0.04, 1), "0.0");
    });
});

describe("single_value_places", () => {
    it("shows up to 3 significant digits, without trailing zeros", () => {
        assert.equal(single_value_places(0), 0);
        assert.equal(single_value_places(0.125), 3);
        assert.equal(single_value_places(1.5), 1);
        assert.equal(single_value_places(123.4), 0);
    });
});

describe("decimal_text", () => {
    it("shows exactly the decimal places", () => {
        assert.equal(decimal_text(3.14159, 2), "3.14");
        assert.equal(decimal_text(0.05, 3), "0.050");
        assert.equal(decimal_text(-12, 0), "-12");
    });
});

describe("the scaling of axis values", () => {
    it("clamps to the explicit range", () => {
        const scale = new ScaleConfiguration({ minimum: 0, maximum: 10 });
        assert.equal(scale_axis_value(scale, -5), 0);
        assert.equal(scale_axis_value(scale, 15), 10);
        assert.equal(scale_axis_value(scale, 15, false), 15);
        assert.deepEqual(scale_axis_values(scale, [-5, 5]), [0, 5]);
    });

    it("scales percents, then to logs", () => {
        const log10_scale = new ScaleConfiguration({ log_base: "Log10Base", percent: true, log_regularization: 1 });
        assert.equal(scale_axis_value(log10_scale, 9), 3);
        assert.equal(scale_axis_value(new ScaleConfiguration({ log_base: "Log2Base", log_regularization: 1 }), 7), 3);
        assert.equal(scale_axis_value(new ScaleConfiguration({ percent: true }), 0.5), 50);
    });

    it("gives Plotly the real values of a Log10Base axis", () => {
        assert.deepEqual(plotly_axis_values(new ScaleConfiguration({ log_base: "Log10Base" }), [0, 2]), [1, 100]);
        assert.deepEqual(plotly_axis_values(new ScaleConfiguration({ log_base: "Log2Base" }), [0, 2]), [0, 2]);
    });
});

describe("the ranges of axes", () => {
    it("prefer the explicit limits", () => {
        const scale = new ScaleConfiguration({ minimum: 0.5, percent: true });
        assert.deepEqual(final_scaled_range({ minimum: 10, maximum: 90 }, scale), { minimum: 50, maximum: 90 });
    });

    it("cover the hidden values unless the scale says otherwise", () => {
        const mask = [true, false, true];
        assert.deepEqual(range_values(new ScaleConfiguration(), [1, 2, 3], mask), [1, 2, 3]);
        assert.deepEqual(range_values(new ScaleConfiguration({ include_hidden: false }), [1, 2, 3], mask), [1, 3]);
    });

    it("include 0 for a zero position unless it can't", () => {
        const range = { minimum: 1, maximum: 2 };
        assert.deepEqual(zero_forced_range(range, new ScaleConfiguration()), { minimum: 0, maximum: 2 });
        assert.deepEqual(zero_forced_range(range, new ScaleConfiguration({ minimum: 1 })), range);
        assert.deepEqual(zero_forced_range(range, new ScaleConfiguration({ log_base: "Log2Base" })), range);
    });
});

describe("axis_line_place", () => {
    // Where the line of an X axis is, across a Y axis.
    function line_place(
        options: ConstructorParameters<typeof AxisConfiguration>[0],
        y_range = { minimum: -10, maximum: 10 },
    ): ReturnType<typeof axis_line_place> {
        return axis_line_place(new AxisConfiguration(options), {
            field: "x_axis",
            other_axis_configuration: new AxisConfiguration(),
            other_range: y_range,
            other_least_pixel_length: 100,
        });
    }

    it("isn't across the plot at the edge", () => {
        assert.equal(line_place({ position: "EdgePosition" }), null);
    });

    it("is at the minimum, at zero if it can be, or at a value", () => {
        assert.deepEqual(line_place({ position: "MinimumPosition" }), { fraction: 0, least_offset: 0, value: -10 });
        assert.deepEqual(line_place({ position: "ZeroPosition" }), { fraction: 0.5, least_offset: 50, value: 0 });
        assert.deepEqual(line_place({ position: "ZeroPosition" }, { minimum: 1, maximum: 2 }), {
            fraction: 0,
            least_offset: 0,
            value: 1,
        });
        assert.deepEqual(line_place({ position: "ValuePosition", position_value: 5 }), {
            fraction: 0.75,
            least_offset: 75,
            value: 5,
        });
        assert.deepEqual(line_place({ position: "ValuePosition", position_value: 5 }, { minimum: 1, maximum: 1 }), {
            fraction: 0,
            least_offset: 0,
            value: 5,
        });
    });

    it("requires a value in the range of the other axis", () => {
        assert_invalid(
            () => line_place({ position: "ValuePosition", position_value: 11 }),
            "graph.configuration.x_axis.position_value",
            "invalid graph.configuration.x_axis.position_value: 11.0\nis outside the range of the other axis",
        );
    });
});

describe("finalize_layout", () => {
    // A layout whose left margin is given, and whose other margins are 10.
    function layout_of(left: number): PlotlyLayout {
        return { margin: { l: left, r: 10, t: 10, b: 10, autoexpand: false } };
    }

    it("lays out Plotly's default size, grown to fit the least plot", () => {
        const figure = new FigureConfiguration({ minimal_net_data_size: { width: 800, height: 100 } });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, null, 800, 430],
            [null, null, 800, 430],
        ]);
    });

    it("sizes a figure to hold its data size", () => {
        const figure = new FigureConfiguration({ data_size: { width: 300 }, size: { height: 200 } });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, 200, 300, 180],
            [330, 200, 300, 180],
        ]);
    });

    it("lays out again until the margins settle, a few times at most", () => {
        for (const [lefts, n_passes] of [
            [[20, 30, 30], 3],
            [[20, 30, 40, 50, 60], 4],
        ] as const) {
            let n_layouts = 0;
            finalize_layout(new FigureConfiguration(), () => {
                n_layouts += 1;
                return layout_of(lefts[n_layouts - 1] as number);
            });
            assert.equal(n_layouts, n_passes);
        }
    });

    it("rejects a size which leaves too little of the plot", () => {
        assert_invalid(
            () => finalize_layout(new FigureConfiguration({ size: { width: 100 } }), () => layout_of(10)),
            "graph.configuration.figure.size.width",
            "too low graph.configuration.figure.size.width: 100\nmargins: 20\n" +
                "leave a net data width of: 80\nwhich is less than: 100",
        );
        assert_invalid(
            () => finalize_layout(new FigureConfiguration({ data_size: { height: 50 } }), () => layout_of(10)),
            "graph.configuration.figure.data_size.height",
            "too low graph.configuration.figure.data_size.height: 50\n" +
                "leave a net data height of: 50\nwhich is less than: 100",
        );
    });
});

describe("masked_values", () => {
    it("keeps the shown values in order", () => {
        assert.deepEqual(masked_values(["a", "b", "c"], null, null), ["a", "b", "c"]);
        assert.deepEqual(masked_values(["a", "b", "c"], [true, false, true], null), ["a", "c"]);
        assert.deepEqual(masked_values(["a", "b", "c"], [true, false, true], [2, 1, 0]), ["c", "a"]);
    });
});

describe("the hovers of entities", () => {
    it("title the names", () => {
        const entities = new VectorEntitiesData({ names: ["a", "b"] });
        assert.deepEqual(entities_hovers(entities, "T"), ["T: a", "T: b"]);
        assert.deepEqual(entities_hovers(entities, null), ["a", "b"]);
        assert.equal(entities_hovers(new VectorEntitiesData(), "T"), null);
    });

    it("add the hover lines after the names", () => {
        const entities = new VectorEntitiesData({
            names: ["a", "b"],
            hover_lines: [new VectorHoverTexts({ texts: ["x", "y<br>z"] })],
        });
        assert.deepEqual(entities_hovers(entities, null), ["a<br>x", "b<br>y<br>z"]);
    });

    it("join parts without repeating their lines", () => {
        assert.equal(joined_hovers(null, null), null);
        assert.deepEqual(joined_hovers(["a<br>b", "", "c"], null, ["b", "d<br><br>e", "c"]), ["a<br>b", "d<br>e", "c"]);
    });
});
