import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    numeric_values,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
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
    NamedPalette,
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
