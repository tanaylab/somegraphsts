import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    type ContinuousColors,
    EMPTY_CATEGORY_COLOR,
    type MaybeRange,
    type PlotlyObject,
} from "../src/render/common.ts";
import { set_text_measurer, text_width } from "../src/render/text_widths.ts";
import {
    add_markers,
    axis_data_value,
    axis_line_place,
    axis_screen_ticks_angle,
    axis_ticks_prefix,
    categorical_legend_labels,
    collect_hidden_range,
    collect_range,
    configured_colors,
    type ConfiguredColors,
    type DataSizing,
    decimal_text,
    default_data_sizing,
    displayed_annotations,
    entities_hover,
    far_range,
    FAR_TRACE_RANGE_SPANS,
    fill_color,
    final_scaled_range,
    finalize_layout,
    least_plot_pixel_size,
    legend_side_panel_items,
    masked_hover,
    masked_values,
    MISSING_VALUE,
    n_sub_graph_gaps,
    NO_COLOR,
    numeric_values,
    pack_side_panel_parts,
    place_side_panel,
    plotly_axis,
    plotly_axis_value,
    plotly_axis_values,
    plotly_colors_range,
    plotly_continuous_color,
    plotly_default_colors_scale_name,
    plotly_figure,
    plotly_legend,
    plotly_line_dash,
    plotly_sub_graph_axes,
    plotly_sub_graph_domain,
    plotly_ticks,
    type PlotlyLayout,
    push_twin_log_axis_traces,
    push_vertical_bands_shapes,
    range_values,
    rotated_label_extent,
    scale_axis_value,
    scale_axis_values,
    scale_size_values,
    scale_value_label,
    scatter_label_color,
    type ScatterPointLook,
    set_layout_axis,
    set_layout_colorscale,
    set_layout_legend,
    set_layout_twin_log_axis,
    shared_values_title,
    shown_indices,
    type SidePanelItem,
    type SidePanelPart,
    SidesContent,
    single_value_places,
    sizes_legend_entries,
    slanted_tick_labels_overlap_shifts,
    sub_graph_domain_coefficients,
    sub_graphs_gaps,
    sub_graphs_overheads,
    type SubGraph,
    text_size,
    tick_labels_reach_before_start,
    trace_uid,
    validate_colors,
    validate_graph_bands,
    validate_matrix_colors,
    validate_numeric_values,
    validate_sizes,
    validate_values,
    zero_forced_range,
} from "../src/render/utilities.ts";
import { InvalidGraphError, type Where } from "../src/render/validations.ts";
import {
    AnnotationData,
    AnnotationSize,
    AutomaticColors,
    AxisConfiguration,
    BandsConfiguration,
    BandsData,
    CategoricalPalette,
    ColorsConfiguration,
    type ColorsConfigurationOptions,
    ContinuousPalette,
    FigureConfiguration,
    FontConfiguration,
    LegendConfiguration,
    NamedPalette,
    PixelSize,
    ScaleConfiguration,
    SizesConfiguration,
    type SizesConfigurationOptions,
    VectorEntitiesData,
    VectorHoverTexts,
    VectorValuesData,
} from "../src/schema/types.ts";
import { Matrix } from "../src/schema_support.ts";
import { first_difference } from "./figure_comparison.ts";
import { harfbuzz_text_width } from "./text_measurer.ts";
import { work_beats } from "./work_beats.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// A regular font of 12 pixels.
const FONT_12 = new FontConfiguration({ size: 12 });

// Where the colors data and configuration of the tests are.
const DATA_WHERE: Where = ["data", "colors", "vector"];
const CONFIGURATION_WHERE: Where = ["configuration", "colors"];

// Check that numbers are within a relative 1e-6 of the expected ones.
function assert_close(actual: readonly (readonly number[])[], expected: readonly (readonly number[])[]): void {
    assert.equal(first_difference(actual, expected), null);
}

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

    it("accepts any finite offsets of the data without an axis", () => {
        validate_graph_bands("bands", new BandsConfiguration(), new BandsData({ low_offset: -1 }));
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

    it("requires the values at least the minimum to have a log along a log scale", () => {
        check_colors([0, 1], { scale: { log_base: "Log10Base", minimum: 0.5 } }, [false, true]);
        assert_invalid_colors(
            new Float64Array([1, 0]),
            { scale: { log_base: "Log10Base" } },
            "graph.data.colors.vector[1]",
            "too low (graph.data.colors.vector[1] + graph.configuration.colors.scale.log_regularization): 0.0\n" +
                "is not above: 0",
        );
    });

    it("requires the hidden values to have a log along a log scale", () => {
        assert_invalid(
            () => {
                check_colors([0, 1], { scale: { log_base: "Log10Base" } }, [false, true]);
            },
            "graph.data.colors.vector[0]",
            "too low (graph.data.colors.vector[0] + graph.configuration.colors.scale.log_regularization): 0.0\n" +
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

    it("requires a shown value of automatic colors without an empty color to be non-empty", () => {
        const palette = new AutomaticColors({ empty_color: null });
        check_colors(["a", ""], { palette }, [true, false]);
        check_colors(["a", ""], { palette: new AutomaticColors() });
        assert_invalid_colors(
            ["a", ""],
            { palette },
            "graph.data.colors.vector[1]",
            "empty graph.data.colors.vector[1]\nfor graph.configuration.colors.palette.empty_color: null",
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
            "too low (graph.data.x[1] + graph.configuration.x_axis.scale.log_regularization): -0.5\n" +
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

describe("tick_labels_reach_before_start", () => {
    // The reach of the tick labels of a vertical axis of a range, along a least length of its data.
    function reach(axis: AxisConfiguration, minimum: number, maximum: number, least_length: number): number {
        return tick_labels_reach_before_start(
            axis,
            { minimum, maximum },
            { is_vertical_axis: true, least_length, font_family: FONT_FAMILY },
        );
    }

    it("reaches half a level label below a tick at the start", () => {
        assert.equal(reach(new AxisConfiguration(), -1, 2, 100), 6);
    });

    it("reaches less by the distance of the first tick from the start", () => {
        // The first tick (-1) is 1/16 of the range above its start.
        assert.equal(reach(new AxisConfiguration(), -1.25, 2.75, 50), 6 - 50 / 16);
        assert.equal(reach(new AxisConfiguration(), -1.25, 2.75, 100), 0);
    });

    it("doesn't reach without tick labels", () => {
        assert.equal(reach(new AxisConfiguration({ show_ticks: false }), -1, 2, 100), 0);
    });
});

describe("slanted_tick_labels_overlap_shifts", () => {
    // The shifts of the data of a horizontal axis with labels at 45 degrees, during which they come closer than 2
    // pixels to a label 30 pixels wide around a center.
    function overlap_shifts(axis: AxisConfiguration, label_center: readonly [number, number]): number[][] {
        return slanted_tick_labels_overlap_shifts(
            axis,
            { minimum: 0, maximum: 1 },
            {
                is_vertical_axis: false,
                least_length: 100,
                label_center,
                label_width: 30,
                clearance: 2,
                font_family: FONT_FAMILY,
            },
        ).map((shifts) => [...shifts]);
    }

    const slanted_axis = new AxisConfiguration({ ticks_angle: 45 });

    it("overlaps a label at the start until the data moves away from it", () => {
        const shifts = overlap_shifts(slanted_axis, [0, 10]);
        assert.ok(shifts.some(([low, high]) => (low as number) < 0 && 0 < (high as number)));
    });

    it("doesn't overlap a label far before the start, however far the data moves away from it", () => {
        const shifts = overlap_shifts(slanted_axis, [-500, 10]);
        assert.ok(shifts.length > 0);
        assert.ok(shifts.every(([, high]) => (high as number) < 0));
    });

    it("doesn't overlap without tick labels", () => {
        assert.deepEqual(overlap_shifts(new AxisConfiguration({ ticks_angle: 45, show_ticks: false }), [0, 10]), []);
    });
});

describe("plotly_ticks", () => {
    const linear_scale = new ScaleConfiguration();

    it("steps by 2, 5 or 10 times a power of 10", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: -0.15, maximum: 0.25 }, 5, FONT_12, FONT_FAMILY), {
            values: [-0.1, 0, 0.1, 0.2],
            labels: ["\u22120.1", "0", "0.1", "0.2"],
        });
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: 0, maximum: 20_000 }, 5, FONT_12, FONT_FAMILY).labels, [
            "0",
            "5000",
            "10000",
            "15000",
            "20000",
        ]);
    });

    it("drops the trailing zeros of the decimals, as Plotly does", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: -1, maximum: 1 }, 5, FONT_12, FONT_FAMILY).labels, [
            "\u22121",
            "\u22120.5",
            "0",
            "0.5",
            "1",
        ]);
    });

    it("writes the SI labels of an axis with the power of 1000 of the range, and the decimals Plotly needs", () => {
        assert.deepEqual(
            plotly_ticks(linear_scale, { minimum: 10_000, maximum: 10_100 }, 5, FONT_12, FONT_FAMILY).labels,
            ["10000", "10.05k", "10100"],
        );
    });

    it("writes only the plain labels beyond 10^14", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: 0, maximum: 2e15 }, 4, FONT_12, FONT_FAMILY).labels, [
            "0",
            "1000000000000000",
            "2000000000000000",
        ]);
    });

    it("picks the wider of the plain and the SI labels in their font and family", () => {
        const measured_fonts = new Set<string>();
        set_text_measurer((text, font, font_family) => {
            const style = `${font.is_italic ? "italic " : ""}${font.is_bold ? "bold " : ""}`;
            measured_fonts.add(`${style}${String(font.size)}px ${font_family}`);
            return harfbuzz_text_width(text, font, font_family);
        });
        try {
            const font = new FontConfiguration({ size: 17, is_bold: true, is_italic: true });
            plotly_ticks(linear_scale, { minimum: 0, maximum: 20_000 }, 5, font, "Arimo");
        } finally {
            set_text_measurer(harfbuzz_text_width);
        }
        assert.deepEqual([...measured_fonts], ["italic bold 17px Arimo"]);
    });

    it("keeps a tick within 1e-4 of the span past the range, as Plotly does", () => {
        assert.deepEqual(
            plotly_ticks(linear_scale, { minimum: 0.005, maximum: 99.995 }, 5, FONT_12, FONT_FAMILY).labels,
            ["0", "20", "40", "60", "80", "100"],
        );
        assert.deepEqual(
            plotly_ticks(linear_scale, { minimum: 0.02, maximum: 99.98 }, 5, FONT_12, FONT_FAMILY).labels,
            ["20", "40", "60", "80"],
        );
        const log10_scale = new ScaleConfiguration({ log_base: "Log10Base" });
        const range = { minimum: Math.log10(43), maximum: Math.fround(Math.log10(150)) };
        assert.equal(plotly_ticks(log10_scale, range, 8, FONT_12, FONT_FAMILY).labels.at(-1), "150");
        const decades = { minimum: 0, maximum: 4 - 3e-4 };
        assert.deepEqual(plotly_ticks(log10_scale, decades, 5, FONT_12, FONT_FAMILY).labels.at(-1), "10k");
    });

    it("shows a single value with up to 3 significant digits", () => {
        assert.deepEqual(plotly_ticks(linear_scale, { minimum: 0.125, maximum: 0.125 }, 5, FONT_12, FONT_FAMILY), {
            values: [0.125],
            labels: ["0.125"],
        });
    });

    it("shows the ticks digits, the prefix and the suffix", () => {
        const scale = new ScaleConfiguration({ ticks_digits: 2, percent: true });
        assert.deepEqual(plotly_ticks(scale, { minimum: -1, maximum: 1 }, 4, FONT_12, FONT_FAMILY).labels, [
            "\u22121.00%",
            "0.00%",
            "1.00%",
        ]);
        const log2_scale = new ScaleConfiguration({ log_base: "Log2Base" });
        assert.deepEqual(plotly_ticks(log2_scale, { minimum: 0, maximum: 4 }, 4, FONT_12, FONT_FAMILY).labels, [
            "20",
            "22",
            "24",
        ]);
    });

    describe("of a Log10Base scale", () => {
        const log10_scale = new ScaleConfiguration({ log_base: "Log10Base" });

        // The label of a digit between the powers of 10, in a font of 9 pixels.
        function digit(text: string): string {
            return `<span style="font-size:9px">${text}</span>`;
        }

        // The log values of the digits 2 to 9 of a decade.
        const DIGITS_LOGS = [2, 3, 4, 5, 6, 7, 8, 9].map(Math.log10);

        // Check the ticks of a range of a Log10Base scale, with the values within rounding errors.
        function assert_log10_ticks(
            scale: ScaleConfiguration,
            options: { readonly range: [number, number]; readonly n_ticks: number; readonly font_size?: number },
            expected: { readonly values: readonly number[]; readonly labels: readonly string[] },
        ): void {
            const [minimum, maximum] = options.range;
            const ticks = plotly_ticks(
                scale,
                { minimum, maximum },
                options.n_ticks,
                new FontConfiguration({ size: options.font_size ?? 12 }),
                FONT_FAMILY,
            );
            assert.deepEqual(ticks.labels, expected.labels);
            assert.equal(ticks.values.length, expected.values.length);
            ticks.values.forEach((value, index) => {
                assert.ok(Math.abs(value - (expected.values[index] as number)) < 1e-12, String(value));
            });
        }

        it("shows a single value", () => {
            assert_log10_ticks(log10_scale, { range: [0, 0], n_ticks: 5 }, { values: [0], labels: ["1"] });
        });

        it("shows every k-th power of 10 over many decades", () => {
            assert_log10_ticks(
                log10_scale,
                { range: [-2, 6], n_ticks: 5 },
                { values: [-2, 0, 2, 4, 6], labels: ["0.01", "1", "100", "10k", "1M"] },
            );
        });

        it("steps linearly within a decade", () => {
            assert_log10_ticks(
                log10_scale,
                { range: [0, 0.5], n_ticks: 5 },
                { values: [1, 1.5, 2, 2.5, 3].map(Math.log10), labels: ["1.0", "1.5", "2.0", "2.5", "3.0"] },
            );
        });

        it("shows 1, 2 and 5, or every digit, in each of a few decades", () => {
            assert_log10_ticks(
                log10_scale,
                { range: [0, 2], n_ticks: 5 },
                {
                    values: [0, Math.log10(2), Math.log10(5), 1, 1 + Math.log10(2), 1 + Math.log10(5), 2],
                    labels: ["1", digit("2"), digit("5"), "10", digit("2"), digit("5"), "100"],
                },
            );
            assert_log10_ticks(
                log10_scale,
                { range: [0, 1.2], n_ticks: 5 },
                {
                    values: [0, ...DIGITS_LOGS, 1],
                    labels: ["1", ...DIGITS_LOGS.map((_value, index) => digit(String(index + 2))), "10"],
                },
            );
        });

        it("shows the ticks digits of the plain powers of 10", () => {
            const digits = DIGITS_LOGS.map((_value, index) => digit(String(index + 2)));
            assert_log10_ticks(
                new ScaleConfiguration({ log_base: "Log10Base", ticks_digits: 2 }),
                { range: [-1, 2], n_ticks: 10 },
                {
                    values: [-1, 0, 1, 2].flatMap((power) =>
                        power === 2 ? [2] : [power, ...DIGITS_LOGS.map((value) => power + value)],
                    ),
                    labels: ["0.10", ...digits, "1.00", ...digits, "10.00", ...digits, "100.00"],
                },
            );
        });

        it("adds the suffix, except to the digits, which are smaller", () => {
            assert_log10_ticks(
                new ScaleConfiguration({ log_base: "Log10Base", percent: true }),
                { range: [0, 1.2], n_ticks: 5, font_size: 16 },
                {
                    values: [0, ...DIGITS_LOGS, 1],
                    labels: [
                        "1%",
                        ...DIGITS_LOGS.map(
                            (_value, index) => `<span style="font-size:12px">${String(index + 2)}</span>`,
                        ),
                        "10%",
                    ],
                },
            );
        });
    });
});

describe("the legends", () => {
    it("are named by their index, and take the clicks of their kind", () => {
        assert.equal(plotly_legend(1), "legend");
        assert.equal(plotly_legend(3), "legend3");
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        set_layout_legend(layout, 2, "Title", "traces");
        assert.deepEqual(layout.legend2, {
            title: { text: "Title" },
            itemdoubleclick: "toggleothers",
            tracegroupgap: 0,
        });
        set_layout_legend(layout, 3, null, "symbols");
        assert.deepEqual(layout.legend3, {
            title: null,
            itemclick: false,
            itemdoubleclick: false,
            titleclick: false,
            tracegroupgap: 0,
        });
    });

    it("are as wide as their labels or their title", () => {
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
        const legend_configuration = new LegendConfiguration({ show: true });
        const item = (title: string | null) =>
            legend_side_panel_items({
                legend: "legend",
                labels: ["a", "bb"],
                title,
                legend_configuration,
                default_order: 1,
                sides_content,
                font_family: FONT_FAMILY,
            })[0] as SidePanelItem;
        assert.equal(item(null).part.width, Math.ceil(text_width("bb", FONT_12, FONT_FAMILY) + 46));
        assert.equal(
            item("A much longer title").part.width,
            Math.ceil(
                text_width("A much longer title", new FontConfiguration({ size: 14, is_bold: true }), FONT_FAMILY) + 6,
            ),
        );
        // 2 rows of 16 + 3 pixels, a title of 1.3 * 14 pixels, the padding of 10 pixels, and a slack of 1 pixel, of the
        // plot's 400 pixels.
        assert.equal(item("Title").part.height, (Math.ceil(2 * 19 + 18.2 + 10) + 1) / 400);
    });

    it("have the default configuration unless configured", () => {
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
        const items = (legend_configuration: LegendConfiguration | null) =>
            legend_side_panel_items({
                legend: "legend",
                labels: ["a", "bb"],
                title: null,
                legend_configuration,
                default_order: 1,
                sides_content,
                font_family: FONT_FAMILY,
            });
        assert.deepEqual(items(null), items(new LegendConfiguration()));
    });

    // A legend taller than the plot is split into columns, and only the first has the title.
    it("are split into columns when taller than the plot", () => {
        const columns = (n_entries: number, title: string | null, plot_height: number, height: number | null = null) =>
            legend_side_panel_items({
                legend: "legend",
                labels: Array.from({ length: n_entries }, (_label, index) => `L${String(index)}`),
                title,
                legend_configuration: new LegendConfiguration({ height }),
                default_order: 1,
                sides_content: new SidesContent({ width: 100, height: 10 }, { width: 400, height: plot_height }),
                font_family: FONT_FAMILY,
            });
        const n_entries_of = (items: readonly SidePanelItem[]) => items.map((item) => item.n_entries);
        assert.deepEqual(n_entries_of(columns(4, null, 100)), [4]);
        assert.deepEqual(n_entries_of(columns(10, "Title", 100)), [3, 4, 3]);
        assert.deepEqual(n_entries_of(columns(3, null, 10)), [1, 1, 1]);
        assert.deepEqual(n_entries_of(columns(10, "Title", 100, 1)), [10]);

        const items = columns(10, "Title", 100);
        assert.deepEqual(
            items.map((item) => item.title),
            ["Title", null, null],
        );
        assert.deepEqual(
            items.map((item) => item.part.is_continuation),
            [false, true, true],
        );
        // 3 rows of 16 + 3 pixels, the padding of 10 pixels, and a slack of 1 pixel, of the plot's 100 pixels.
        assert.deepEqual(
            items.map((item) => item.part.height),
            [1, 1, (Math.ceil(3 * 19 + 10) + 1) / 100],
        );
    });

    // A legend split into columns which is pinned to a column takes it and the ones after it.
    it("take the columns after a pinned one", () => {
        const items = legend_side_panel_items({
            legend: "legend",
            labels: ["a", "b", "c"],
            title: null,
            legend_configuration: new LegendConfiguration({ column: 2 }),
            default_order: 1,
            sides_content: new SidesContent({ width: 100, height: 10 }, { width: 400, height: 10 }),
            font_family: FONT_FAMILY,
        });
        assert.deepEqual(
            items.map((item) => item.part.column),
            [2, 3, 4],
        );
    });
});

describe("the axes", () => {
    it("are named by their index, if any", () => {
        assert.equal(plotly_axis("color", null), null);
        assert.equal(plotly_axis("color", 1), "coloraxis");
        assert.equal(plotly_axis("color", 2), "coloraxis2");
    });

    it("have short names, which a trace refers to them by", () => {
        assert.equal(plotly_axis("x", null, { is_short: true }), null);
        assert.equal(plotly_axis("x", 1, { is_short: true }), null);
        assert.equal(plotly_axis("x", 2, { is_short: true }), "x2");
    });

    it("have forced names, even for the default axis", () => {
        assert.equal(plotly_axis("x", null, { is_forced: true }), "xaxis");
        assert.equal(plotly_axis("x", null, { is_short: true, is_forced: true }), "x");
        assert.equal(plotly_axis("x", 1, { is_short: true, is_forced: true }), "x");
        assert.equal(plotly_axis("x", 3, { is_short: true, is_forced: true }), "x3");
    });

    // The layout of one axis of a configuration, set with some options.
    function axis_layout(
        axis_configuration: AxisConfiguration,
        options: Partial<Parameters<typeof set_layout_axis>[3]>,
    ): PlotlyLayout {
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
        set_layout_axis(layout, "xaxis2", axis_configuration, {
            sides_content,
            font_family: FONT_FAMILY,
            title: null,
            range: { minimum: 0, maximum: 2 },
            line_place: null,
            ...options,
        });
        return layout;
    }

    it("may span a domain of the plot, backwards", () => {
        const axis = axis_layout(new AxisConfiguration(), { domain: [0.5, 1], is_reversed: true }).xaxis2;
        assert.deepEqual((axis as Record<string, unknown>).domain, [0.5, 1]);
        assert.deepEqual((axis as Record<string, unknown>).range, [2, 0]);
    });

    it("may have no ticks", () => {
        const axis = axis_layout(new AxisConfiguration(), { is_tick_axis: false }).xaxis2 as Record<string, unknown>;
        assert.equal(axis.showticklabels, false);
        assert.equal(axis.tickfont, null);
    });

    it("may be a linear axis (with no ticks) of a Log10Base scale", () => {
        const configuration = new AxisConfiguration({ scale: { log_base: "Log10Base" } });
        assert.equal((axis_layout(configuration, {}).xaxis2 as Record<string, unknown>).type, "log");
        const options = { is_plotly_log: false, is_tick_axis: false };
        assert.equal((axis_layout(configuration, options).xaxis2 as Record<string, unknown>).type, null);
    });

    it("title a line across the plot at the middle of their domain", () => {
        const layout = axis_layout(new AxisConfiguration(), {
            title: "Title",
            domain: [0.5, 1],
            line_place: { fraction: 0.5, least_offset: 50, value: 1 },
        });
        assert.equal(layout.annotations?.[0]?.x, 0.75);
    });

    it("may leave its range, or an end of it, for Plotly to pick", () => {
        const labels_range = { minimum: 0, maximum: 100 };
        const partial = axis_layout(new AxisConfiguration(), { range: { minimum: 0, maximum: null }, labels_range });
        assert.deepEqual((partial.xaxis2 as Record<string, unknown>).range, [0, null]);
        const picked = axis_layout(new AxisConfiguration(), { range: null, labels_range });
        assert.equal((picked.xaxis2 as Record<string, unknown>).range, null);
    });

    it("has the labels of its labels range", () => {
        // How far the tick labels of a vertical axis reach left of the plot, for a labels range.
        function labels_depth(labels_range: { readonly minimum: number; readonly maximum: number }): number {
            const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
            const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
            set_layout_axis(layout, "yaxis", new AxisConfiguration(), {
                sides_content,
                font_family: FONT_FAMILY,
                title: null,
                range: null,
                labels_range,
                line_place: null,
            });
            return sides_content.left;
        }
        assert.ok(labels_depth({ minimum: 0, maximum: 100_000 }) > labels_depth({ minimum: 0, maximum: 1 }));
    });
});

describe("the twin log axis", () => {
    // The layout of a twin log axis of a letter, with its sides content.
    function twin_layout(letter: "x" | "y"): [PlotlyLayout, SidesContent] {
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
        set_layout_twin_log_axis(layout, {
            letter,
            twin_index: 2,
            axis_configuration: new AxisConfiguration({ scale: { log_base: "Log10Base" } }),
            title: "Title",
            range: { minimum: 0, maximum: 2 },
            sides_content,
            font_family: FONT_FAMILY,
        });
        return [layout, sides_content];
    }

    it("is a hidden linear axis, with a Plotly log axis over it", () => {
        const [layout, sides_content] = twin_layout("y");
        const axis = layout.yaxis as Record<string, unknown>;
        assert.equal(axis.type, null);
        assert.equal(axis.showticklabels, false);
        assert.equal(axis.showgrid, false);
        assert.equal(axis.gridcolor, null);
        assert.equal(axis.title, null);
        const twin_axis = layout.yaxis2 as Record<string, unknown>;
        assert.equal(twin_axis.type, "log");
        assert.deepEqual(twin_axis.range, [0, 2]);
        assert.equal(twin_axis.overlaying, "y");
        assert.equal(twin_axis.tickmode, "auto");
        assert.equal(twin_axis.side, "left");
        assert.deepEqual((twin_axis.title as Record<string, unknown>).text, "Title");
        assert.ok(sides_content.left > 0);
    });

    it("is at the bottom of a horizontal axis", () => {
        const [layout, sides_content] = twin_layout("x");
        assert.equal((layout.xaxis2 as Record<string, unknown>).side, "bottom");
        assert.ok(sides_content.bottom > 0);
    });

    it("has an empty trace per cross axis", () => {
        const traces: PlotlyObject[] = [];
        push_twin_log_axis_traces(traces, { letter: "x", twin_index: 2 });
        push_twin_log_axis_traces(traces, { letter: "y", twin_index: 3, n_cross_axes: 2 });
        assert.deepEqual(traces, [
            {
                type: "scatter",
                uid: trace_uid("Twin x log axis", 1, null),
                xaxis: "x2",
                yaxis: "y",
                hoverinfo: "skip",
                showlegend: false,
            },
            {
                type: "scatter",
                uid: trace_uid("Twin y log axis", 1, null),
                yaxis: "y3",
                xaxis: "x",
                hoverinfo: "skip",
                showlegend: false,
            },
            {
                type: "scatter",
                uid: trace_uid("Twin y log axis", 2, null),
                yaxis: "y3",
                xaxis: "x2",
                hoverinfo: "skip",
                showlegend: false,
            },
        ]);
        assert.equal(new Set(traces.map((trace) => trace["uid"])).size, traces.length);
    });
});

describe("the shapes of straight bands", () => {
    // The shapes of bands of some data offsets, along the values of an axis, with some options.
    function bands_shapes(
        bands_data: BandsData,
        axis: AxisConfiguration,
        options: Parameters<typeof push_vertical_bands_shapes>[5],
    ): PlotlyObject[] {
        const shapes: PlotlyObject[] = [];
        const bands = new BandsConfiguration({ low: { line: { is_filled: true } } });
        push_vertical_bands_shapes(shapes, axis, { minimum: 0, maximum: 1 }, bands_data, bands, options);
        return shapes;
    }

    it("stretch across the whole other axis by default", () => {
        const shapes = bands_shapes(new BandsData({ middle_offset: 0.5 }), new AxisConfiguration(), {});
        assert.deepEqual(shapes, [
            {
                type: "line",
                line: { color: null, width: null, dash: null },
                x0: 0.5,
                x1: 0.5,
                xref: "x",
                y0: 0,
                y1: 1,
                yref: "y domain",
            },
        ]);
    });

    it("stretch across the domain of an axis, at the scaled offsets", () => {
        const shapes = bands_shapes(new BandsData({ low_offset: 0.25 }), new AxisConfiguration(), {
            values_ref: "x2",
            cross_ref: "y3 domain",
            bands_scale: 4,
        });
        assert.deepEqual(
            shapes.map(({ x0, x1, xref, yref }) => [x0, x1, xref, yref]),
            [
                [1, 1, "x2", "y3 domain"],
                [-1000, 1, "x2", "y3 domain"],
            ],
        );
    });

    it("are at the log values of a linear axis of a Log10Base scale", () => {
        const axis = new AxisConfiguration({ scale: { log_base: "Log10Base" } });
        const log_shapes = bands_shapes(new BandsData({ low_offset: 10 }), axis, {});
        assert.deepEqual(
            log_shapes.map(({ x0, x1 }) => [x0, x1]),
            [
                [10, 10],
                [1e-37, 10],
            ],
        );
        const linear_shapes = bands_shapes(new BandsData({ low_offset: 10 }), axis, { is_plotly_log: false });
        assert.deepEqual(
            linear_shapes.map(({ x0, x1 }) => [x0, x1]),
            [
                [1, 1],
                [-1000, 1],
            ],
        );
    });
});

describe("fill_color", () => {
    it("is the color, twice as transparent", () => {
        assert.equal(fill_color("red"), "#FF000080");
        assert.equal(fill_color("rgba(0, 0, 255, 0.5)"), "#0000FF40");
    });
});

describe("the sub-graphs", () => {
    // A sub-graph of an index, out of some, with gaps of 10 pixels (if they are side by side), maybe mirrored, with 2
    // annotations (of 16 pixels and a gap of 2) or none, along a horizontal axis or a vertical one.
    function sub_graph(
        index: number,
        n_graphs: number,
        options: {
            readonly is_side_by_side?: boolean;
            readonly is_mirrored?: boolean;
            readonly n_annotations?: number;
            readonly is_vertical?: boolean;
        },
    ): SubGraph {
        return {
            index,
            n_graphs,
            graphs_gap: (options.is_side_by_side ?? true) ? 10 : null,
            is_mirrored: options.is_mirrored ?? false,
            n_annotations: options.n_annotations ?? 0,
            annotation_size: new AnnotationSize(),
            is_vertical: options.is_vertical ?? false,
        };
    }

    it("have gaps between them, or between their pairs", () => {
        assert.equal(n_sub_graph_gaps(3, false), 2);
        assert.equal(n_sub_graph_gaps(4, true), 1);
        assert.deepEqual(sub_graphs_gaps({ n_graphs: 4, graphs_gap: 10, is_mirrored: true }), [
            ["1 gaps between graphs of 10", 10],
        ]);
        assert.deepEqual(sub_graphs_gaps({ n_graphs: 3, graphs_gap: 10, is_mirrored: false }), [
            ["2 gaps between graphs of 10", 20],
        ]);
        assert.deepEqual(sub_graphs_gaps({ n_graphs: 3, graphs_gap: null, is_mirrored: false }), []);
        assert.deepEqual(sub_graphs_gaps({ n_graphs: 3, graphs_gap: 0, is_mirrored: false }), []);
        assert.deepEqual(sub_graphs_gaps({ n_graphs: 2, graphs_gap: 10, is_mirrored: true }), []);
    });

    it("spend pixels on their annotations", () => {
        assert.deepEqual(sub_graphs_overheads({ n_annotations: 2, annotation_size: new AnnotationSize() }), [
            ["2 annotations of 16 + 2", 36],
        ]);
        assert.deepEqual(sub_graphs_overheads({ n_annotations: 0, annotation_size: null }), []);
    });

    it("spend pixels on their dendrogram", () => {
        assert.deepEqual(
            sub_graphs_overheads({ n_annotations: 1, annotation_size: new AnnotationSize(), dendogram_size: 40 }),
            [
                ["1 annotations of 16 + 2", 18],
                ["dendogram", 40],
            ],
        );
        assert.deepEqual(sub_graphs_overheads({ n_annotations: 0, annotation_size: null, dendogram_size: 0 }), []);
    });

    it("span the whole plot when there is one with no annotations", () => {
        assert.equal(plotly_sub_graph_domain(sub_graph(1, 1, {}), 400), null);
        assert.equal(plotly_sub_graph_domain(sub_graph(2, 3, { is_side_by_side: false }), 400), null);
    });

    it("share what the annotations leave of the plot", () => {
        assert_close(
            [
                plotly_sub_graph_domain(sub_graph(-1, 2, { n_annotations: 2 }), 400) as [number, number],
                plotly_sub_graph_domain(sub_graph(-2, 2, { n_annotations: 2 }), 400) as [number, number],
                plotly_sub_graph_domain(sub_graph(1, 2, { n_annotations: 2 }), 400) as [number, number],
                plotly_sub_graph_domain(sub_graph(2, 2, { n_annotations: 2 }), 400) as [number, number],
            ],
            [
                [0, 16 / 400],
                [18 / 400, 34 / 400],
                [36 / 400, 36 / 400 + 354 / 800],
                [36 / 400 + 374 / 800, 1],
            ],
        );
    });

    it("have the annotations between the sides of a single mirrored pair", () => {
        assert_close(
            [
                plotly_sub_graph_domain(sub_graph(1, 2, { is_mirrored: true, n_annotations: 2 }), 400) as [
                    number,
                    number,
                ],
                plotly_sub_graph_domain(sub_graph(-1, 2, { is_mirrored: true, n_annotations: 2 }), 400) as [
                    number,
                    number,
                ],
                plotly_sub_graph_domain(sub_graph(2, 2, { is_mirrored: true, n_annotations: 2 }), 400) as [
                    number,
                    number,
                ],
            ],
            [
                [0, 364 / 800],
                [364 / 800 + 1 / 400, 364 / 800 + 17 / 400],
                [436 / 800, 1],
            ],
        );
    });

    it("have the first annotation of a vertical axis at the top", () => {
        assert_close(
            [
                plotly_sub_graph_domain(sub_graph(-1, 2, { n_annotations: 2, is_vertical: true }), 400) as [
                    number,
                    number,
                ],
                plotly_sub_graph_domain(sub_graph(-2, 2, { n_annotations: 2, is_vertical: true }), 400) as [
                    number,
                    number,
                ],
                plotly_sub_graph_domain(
                    sub_graph(-1, 2, { is_mirrored: true, n_annotations: 2, is_vertical: true }),
                    400,
                ) as [number, number],
            ],
            [
                [18 / 400, 34 / 400],
                [0, 16 / 400],
                [364 / 800 + 19 / 400, 364 / 800 + 35 / 400],
            ],
        );
    });

    it("have gaps only between mirrored pairs", () => {
        assert_close(
            [1, 2, 3, 4].map(
                (index) => plotly_sub_graph_domain(sub_graph(index, 4, { is_mirrored: true }), 400) as [number, number],
            ),
            [
                [0, 390 / 1600],
                [390 / 1600, 780 / 1600],
                [820 / 1600, 1210 / 1600],
                [1210 / 1600, 1],
            ],
        );
    });

    it("have domains which are affine in the inverse of the plot's length", () => {
        assert.equal(sub_graph_domain_coefficients(sub_graph(1, 1, {})), null);
        assert.deepEqual(sub_graph_domain_coefficients(sub_graph(1, 1, { n_annotations: 2 })), {
            base: [0, 1],
            rate: [36, 0],
        });
    });

    it("are drawn in the axes of the annotations, then of the sub-graphs", () => {
        const values_sub_graph = sub_graph(2, 3, { n_annotations: 2 });
        const basis_sub_graph = sub_graph(-1, 1, { n_annotations: 2 });
        assert.deepEqual(
            plotly_sub_graph_axes({ basis_sub_graph, values_sub_graph, values_orientation: "VerticalValues" }),
            [1, null, 4, 0],
        );
        assert.deepEqual(
            plotly_sub_graph_axes({
                basis_sub_graph: null,
                values_sub_graph: sub_graph(2, 3, { is_side_by_side: false }),
                values_orientation: "HorizontalValues",
            }),
            [1, null, null, null],
        );
        assert.deepEqual(
            plotly_sub_graph_axes({ basis_sub_graph: sub_graph(2, 3, {}), values_orientation: "VerticalValues" }),
            [2, 0, null, null],
        );
    });

    it("leave out the hidden annotations", () => {
        const annotations = ["a", "b", "c"].map(
            (title) => new AnnotationData({ values: { title }, is_shown: title !== "b" }),
        );
        assert.deepEqual(
            displayed_annotations(annotations, null).map((annotation) => annotation.values.title),
            ["a", "c"],
        );
        assert.deepEqual(
            displayed_annotations(annotations, [2, 1, 0]).map((annotation) => annotation.values.title),
            ["c", "a"],
        );
    });
});

describe("pack_side_panel_parts", () => {
    // A part of a width, a height and an order, maybe pinned to a column, which may continue a legend.
    function part(
        width: number,
        height: number,
        order: number,
        column: number | null = null,
        is_continuation = false,
    ): SidePanelPart {
        return { width, height, column, order, is_continuation };
    }

    // Check the column, offset and top of the place of each part, and the width of the panel (the tops within the
    // rounding errors of SomeGraphs.jl's `Float32`s).
    function assert_packed(
        parts: readonly SidePanelPart[],
        expected_places: readonly (readonly [number, number, number])[],
        expected_width: number,
    ): void {
        const { places, width } = pack_side_panel_parts(parts, 10, 0.05);
        assert.equal(width, expected_width);
        assert.equal(places.length, expected_places.length);
        places.forEach((place, index) => {
            const [column, x_offset, y_top] = expected_places[index] as readonly number[];
            assert.equal(place.column, column, `column of ${String(index)}`);
            assert.equal(place.x_offset, x_offset, `x_offset of ${String(index)}`);
            assert.ok(Math.abs(place.y_top - (y_top as number)) < 1e-6, `y_top of ${String(index)}`);
        });
    }

    it("places nothing in an empty panel", () => {
        assert.deepEqual(pack_side_panel_parts([], 10, 0.05), { places: [], width: 0 });
    });

    it("finds the narrowest split into columns", () => {
        assert_packed(
            [part(100, 0.6, 1), part(50, 0.3, 2), part(80, 0.5, 3)],
            [
                [1, 10, 1],
                [1, 10, 0.35],
                [2, 120, 1],
            ],
            200,
        );
    });

    it("keeps searching after a worse split", () => {
        // The first split found puts the third part with the first, the second is narrower, and the third is wider.
        assert_packed(
            [part(10, 0.5, 1), part(100, 0.5, 2), part(100, 0.4, 3)],
            [
                [1, 10, 1],
                [2, 30, 1],
                [2, 30, 0.45],
            ],
            130,
        );
        // Both splits are as narrow, and the first found is the more even.
        assert_packed(
            [part(20, 0.6, 1), part(10, 0.6, 2), part(5, 0.3, 3)],
            [
                [1, 10, 1],
                [2, 40, 1],
                [1, 10, 0.35],
            ],
            50,
        );
    });

    it("keeps the pinned parts in their columns, and orders the other columns by their parts", () => {
        assert_packed(
            [part(100, 0.6, 1, 2), part(50, 0.3, 2), part(80, 0.5, 3), part(60, 0.9, 0)],
            [
                [2, 80, 1],
                [3, 190, 1],
                [3, 190, 0.65],
                [1, 10, 1],
            ],
            270,
        );
        assert_packed(
            [part(100, 0.9, 3), part(50, 0.9, 1), part(80, 0.2, 2)],
            [
                [3, 160, 1],
                [1, 10, 1],
                [2, 70, 1],
            ],
            260,
        );
    });

    it("places the tallest of many parts first, each in the first column with room", () => {
        const parts = Array.from({ length: 13 }, (_value, index) =>
            part(10 * (index + 1), 0.12 * (((index + 1) % 4) + 1), index + 1),
        );
        assert_packed(
            parts,
            [
                [1, 10, 1],
                [2, 110, 1],
                [2, 110, 0.59],
                [1, 10, 0.71],
                [1, 10, 0.54],
                [3, 150, 1],
                [3, 150, 0.59],
                [4, 230, 1],
                [1, 10, 0.25],
                [5, 370, 1],
                [5, 370, 0.59],
                [4, 230, 0.83],
                [4, 230, 0.66],
            ],
            480,
        );
    });

    // A part which continues a legend is at the top of its column, and its column comes right after the previous column
    // of the legend, even if another part of its column has a smaller order.
    it("places a continued legend at the top of the next column", () => {
        assert_packed(
            [part(50, 1, 1), part(50, 0.4, 1, null, true), part(50, 0.4, 0)],
            [
                [1, 10, 1],
                [2, 70, 1],
                [2, 70, 0.55],
            ],
            120,
        );
    });

    it("never places two continued legends in one column", () => {
        assert_packed(
            [part(50, 1, 1), part(50, 0.3, 1, null, true), part(50, 1, 1), part(50, 0.3, 1, null, true)],
            [
                [1, 10, 1],
                [2, 70, 1],
                [3, 130, 1],
                [4, 190, 1],
            ],
            240,
        );
    });

    it("fails on a part taller than the plot", () => {
        assert.throws(
            () => pack_side_panel_parts([part(10, 2, 1)], 10, 0.05),
            new Error("internal error: no split of the side panel into columns"),
        );
    });
});

describe("place_side_panel", () => {
    it("stacks the parts of a column, keeping their gaps exact in pixels", () => {
        const figure = new FigureConfiguration({ legends_gap: 16 });
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 512 });
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        set_layout_legend(layout, 1, "Title", "traces");
        layout.coloraxis = { colorbar: {} };
        place_side_panel(
            layout,
            figure,
            [
                {
                    part: { width: 40, height: 0.5, column: null, order: 1, is_continuation: false },
                    legend: null,
                    color_axis: "coloraxis",
                    title: null,
                    font: FONT_12,
                    title_font: new FontConfiguration({ size: 14, is_bold: true }),
                    labels: [],
                    n_entries: 0,
                },
                {
                    part: { width: 50, height: 0.25, column: null, order: 2, is_continuation: false },
                    legend: "legend",
                    color_axis: null,
                    title: "Title",
                    font: new FontConfiguration({ size: 10, is_italic: true }),
                    title_font: new FontConfiguration({ size: 20, is_bold: true }),
                    labels: ["a", "b"],
                    n_entries: 2,
                },
            ],
            { sides_content },
        );
        assert.equal(sides_content.right, 16 + 50);
        assert.deepEqual(layout.coloraxis, {
            colorbar: {
                x: 1,
                xanchor: "left",
                xpad: 16,
                y: 1,
                yanchor: "top",
                ypad: 0,
                len: 0.5,
                lenmode: "fraction",
                thickness: 30,
            },
        });
        assert.deepEqual(layout.legend, {
            title: { text: "Title", font: { size: 20, weight: "bold", style: "normal", color: NO_COLOR } },
            itemdoubleclick: "toggleothers",
            tracegroupgap: 0,
            x: 1,
            xanchor: "left",
            y: 0.46875,
            yanchor: "top",
            indentation: 16,
            bgcolor: NO_COLOR,
            font: { size: 10, weight: "normal", style: "italic" },
            maxheight: 0.25,
        });
        assert.deepEqual(layout.annotations, [
            {
                text: "Title",
                showarrow: false,
                x: 1,
                xref: "paper",
                xanchor: "left",
                xshift: 16,
                y: 0.46875,
                yref: "paper",
                yanchor: "top",
                yshift: -5,
                font: { size: 20, weight: "bold", style: "normal" },
                align: "left",
            },
        ]);
    });

    // Each column of a split legend after the first is a Plotly legend of its own, without the title, and the figure
    // moves the entries of each column to its legend, in the order Plotly shows them.
    it("moves the entries of a split legend to the legends of its columns", () => {
        const figure = new FigureConfiguration();
        const sides_content = new SidesContent({ width: 100, height: 10 }, { width: 400, height: 50 });
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        set_layout_legend(layout, 1, "Title", "traces");
        const items = legend_side_panel_items({
            legend: "legend",
            labels: ["a", "b", "c"],
            title: "Title",
            legend_configuration: null,
            default_order: 1,
            sides_content,
            font_family: FONT_FAMILY,
        });
        assert.deepEqual(
            items.map((item) => item.n_entries),
            [1, 2],
        );
        place_side_panel(layout, figure, items, { sides_content });
        assert.equal((layout.legend2 as Record<string, unknown>).title, undefined);

        const traces = [
            { name: "a", type: "scatter" },
            { name: "hidden", type: "scatter", showlegend: false },
            { name: "b", type: "scatter" },
            { name: "c", type: "scatter" },
        ];
        const plotly = plotly_figure(traces, layout);
        assert.deepEqual(
            plotly.data.map((trace) => trace.legend),
            ["legend", undefined, "legend2", "legend2"],
        );
        assert.equal(plotly.layout.meta, undefined);
        assert.deepEqual(traces[2], { name: "b", type: "scatter" });

        // Plotly shows a legend of stacked bars in reverse order, so the first column holds the last entry.
        const stacked = plotly_figure(
            traces.map((trace) => ({ ...trace, type: "bar" })),
            { ...layout, barmode: "stack" },
        );
        assert.deepEqual(
            stacked.data.map((trace) => trace.legend),
            ["legend2", undefined, "legend2", "legend"],
        );
    });
});

describe("text_size", () => {
    it("is one line of the font's size", () => {
        assert.deepEqual(text_size("", FONT_12, FONT_FAMILY), { width: 0, height: 12 });
        assert.deepEqual(text_size("Population", FONT_12, FONT_FAMILY), {
            width: text_width("Population", FONT_12, FONT_FAMILY),
            height: 12,
        });
    });

    // The width is that of the widest line, and each line after the first adds Plotly's line spacing.
    it("counts every line", () => {
        const size = text_size("ab<br>WWWWWW<BR>a<br class='x'>abc", FONT_12, FONT_FAMILY);
        assert.equal(size.width, text_width("WWWWWW", FONT_12, FONT_FAMILY));
        assert.ok(Math.abs(size.height - 12 * (1 + 3 * 1.3)) < 1e-9);
    });

    // Plotly doesn't break a line at `<br/>`.
    it("doesn't break a line at <br/>", () => {
        assert.deepEqual(text_size("W<br/>W", FONT_12, FONT_FAMILY), {
            width: text_width("W<br/>W", FONT_12, FONT_FAMILY),
            height: 12,
        });
    });
});

describe("configured_colors", () => {
    // The colors configured by some options, of some colors data, and a mask.
    function configured(
        options: ColorsConfigurationOptions,
        colors_values: readonly string[] | readonly number[],
        mask: readonly boolean[] | null = null,
    ): ConfiguredColors {
        return configured_colors({
            colors_configuration: new ColorsConfiguration(options),
            colors_title: null,
            colors_values: new VectorValuesData({ vector: colors_values }).vector,
            next_colors_scale_index: { value: 1 },
            mask,
        });
    }

    it("colors the hidden entities and the empty values of categorical colors", () => {
        const palette = new CategoricalPalette({ keys: ["a", ""], colors: ["red", "grey"] });
        const colors = configured({ palette }, ["a", "", "a"], [true, true, false]);
        assert.deepEqual(colors.final_colors_values, ["red", "grey", NO_COLOR]);
        // The legend lists the categories of the shown entities, except the empty one.
        assert.deepEqual(categorical_legend_labels(colors, ["a", "", "a"], [0, 1]), ["a"]);
        assert.deepEqual(categorical_legend_labels(colors, ["a", "", "a"], [1]), []);
        assert.deepEqual(configured({ palette: CATEGORICAL_PALETTE }, ["", "a"]).final_colors_values, [
            NO_COLOR,
            "red",
        ]);
    });

    it("colors the empty values of automatic colors by their empty color", () => {
        const values = ["b", "", "a", ""];
        const mask = [true, true, true, false];
        const [b_color, , a_color] = configured({ palette: new AutomaticColors() }, ["b", "b", "a", "a"])
            .final_colors_values as string[];
        assert.deepEqual(configured({ palette: new AutomaticColors() }, values, mask).final_colors_values, [
            b_color,
            EMPTY_CATEGORY_COLOR,
            a_color,
            NO_COLOR,
        ]);
        assert.deepEqual(
            configured({ palette: new AutomaticColors({ empty_color: "black" }) }, values, mask).final_colors_values,
            [b_color, "black", a_color, NO_COLOR],
        );
        // Without an empty color, only a hidden value may be empty.
        assert.deepEqual(
            configured({ palette: new AutomaticColors({ empty_color: null }) }, values, [true, false, true, false])
                .final_colors_values,
            [b_color, NO_COLOR, a_color, NO_COLOR],
        );
        // The legend lists its categories in the order of the palette, and only those of the shown entities.
        const automatic = configured({ palette: new AutomaticColors() }, values);
        assert.deepEqual(categorical_legend_labels(automatic, values, [0, 1, 2, 3]), ["a", "b"]);
        assert.deepEqual(categorical_legend_labels(automatic, values, [3, 0]), ["b"]);
    });

    it("fail on categorical colors of a numeric palette", () => {
        assert.throws(
            () => configured({ palette: CONTINUOUS_PALETTE }, ["a"]),
            new Error("internal error: categorical colors of a ContinuousPalette"),
        );
        assert.throws(
            () => categorical_legend_labels(configured({}, [1]), [], []),
            new Error("internal error: a categorical legend without a categorical palette"),
        );
    });

    it("takes the next color axis for numeric colors", () => {
        const next_colors_scale_index = { value: 2 };
        const colors = configured_colors({
            colors_configuration: new ColorsConfiguration(),
            colors_title: null,
            colors_values: new Float32Array([1, 3]),
            next_colors_scale_index,
            mask: null,
        });
        assert.equal(colors.colors_scale_index, 2);
        assert.equal(next_colors_scale_index.value, 3);
        assert.deepEqual(colors.final_colors_range, { minimum: 1, maximum: 3 });
    });

    it("can't be on a color scale if they are categorical", () => {
        const layout: PlotlyLayout = { margin: { l: 0, r: 0, t: 0, b: 0, autoexpand: false } };
        assert.throws(() => {
            set_layout_colorscale({
                layout,
                colors_scale_index: 1,
                colors_configuration: new ColorsConfiguration({ palette: CATEGORICAL_PALETTE }),
                scaled_colors_palette: null,
                range: { minimum: 0, maximum: 1 },
                title: null,
                is_scale_shown: false,
                side_panel_items: [],
                sides_content: new SidesContent({ width: 100, height: 100 }, { width: 100, height: 100 }),
                font_family: FONT_FAMILY,
            });
        }, new Error("internal error: a color scale of a CategoricalPalette"));
    });
});

describe("the colors Plotly draws on a color axis", () => {
    const grey_scale: ContinuousColors = [
        [0, "#000000"],
        [1, "white"],
    ];

    it("blends the palette's colors, rounding ties up", () => {
        assert.equal(plotly_continuous_color(grey_scale, 5, { minimum: 0, maximum: 10 }), "#808080");
        assert.equal(plotly_continuous_color(grey_scale, 10, { minimum: 0, maximum: 10 }), "#ffffff");
    });

    it("clamps the value to the range", () => {
        assert.equal(plotly_continuous_color(grey_scale, -5, { minimum: 0, maximum: 10 }), "#000000");
    });

    it("widens an empty range", () => {
        assert.deepEqual(plotly_colors_range({ minimum: 3, maximum: 3 }), [2.5, 3.5]);
        assert.equal(plotly_continuous_color(grey_scale, 3, { minimum: 3, maximum: 3 }), "#808080");
    });

    it("has a default scale by the sign of the range", () => {
        assert.equal(plotly_default_colors_scale_name({ minimum: 0, maximum: 2 }), "Reds");
        assert.equal(plotly_default_colors_scale_name({ minimum: -2, maximum: -1 }), "Blues");
        assert.equal(plotly_default_colors_scale_name({ minimum: -1, maximum: 2 }), "RdBu");
        assert.equal(plotly_default_colors_scale_name({ minimum: 0, maximum: 0 }), "RdBu");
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

describe("scale_size_values", () => {
    // The pixel sizes of some sizes values, by the configuration of sizes of some options.
    function scaled(options: SizesConfigurationOptions, values: readonly number[]): number[] | null {
        return scale_size_values(new SizesConfiguration(options), values, null);
    }

    it("maps the range of the values to the range of the sizes", () => {
        assert.deepEqual(scaled({}, [1, 2, 3]), [6, 12, 18]);
        assert.deepEqual(scaled({ smallest: 2 }, [1, 2, 3]), [2, 8, 14]);
        assert.deepEqual(scaled({ span: 10 }, [1, 2, 3]), [6, 11, 16]);
        assert.deepEqual(scaled({ smallest: 2, span: 10 }, [1, 2, 3]), [2, 7, 12]);
        assert.deepEqual(scaled({}, [1]), [6]);
        assert.equal(scale_size_values(new SizesConfiguration(), null, null), null);
    });

    it("maps the logs of the values along a log scale, clamped to its range", () => {
        const scale = { log_base: "Log2Base", log_regularization: 1 } as const;
        assert.deepEqual(scaled({ scale }, [0, 1, 3]), [6, 12, 18]);
        assert.deepEqual(scaled({ scale: { ...scale, minimum: 0 } }, [-1, 1, 3]), [6, 12, 18]);
        assert.deepEqual(scaled({ scale: { ...scale, maximum: 3 } }, [0, 1, 4]), [6, 12, 18]);
        assert.deepEqual(scaled({ scale, smallest: 2, span: 10 }, [0, 1, 3]), [2, 7, 12]);
    });

    it("leaves the hidden values out of the range, unless the scale includes them", () => {
        const configuration = new SizesConfiguration({ scale: { include_hidden: false } });
        assert.deepEqual(scale_size_values(configuration, [0, 1, 2], [false, true, true]), [-6, 6, 18]);
        assert.deepEqual(scale_size_values(new SizesConfiguration(), [0, 1, 2], [false, true, true]), [6, 12, 18]);
    });
});

describe("validate_sizes", () => {
    // Validate the sizes data of the points by a configuration of sizes of some options.
    function validate_points_sizes(options: SizesConfigurationOptions, values: Float32Array | null): void {
        validate_sizes(
            ["data", "points", "sizes", "vector"],
            values,
            ["configuration", "points", "sizes"],
            new SizesConfiguration(options),
        );
    }

    it("accepts the values which have a log along a log scale, or which its minimum clamps", () => {
        validate_points_sizes({ scale: { log_base: "Log10Base" } }, null);
        validate_points_sizes({}, new Float32Array([0, -1]));
        validate_points_sizes({ scale: { log_base: "Log2Base", log_regularization: 1 } }, new Float32Array([0, 1]));
        validate_points_sizes({ scale: { log_base: "Log10Base", minimum: 1 } }, new Float32Array([0, 1]));
    });

    it("requires the values (also the hidden ones) to have a log along a log scale", () => {
        assert_invalid(
            () => {
                validate_points_sizes({ scale: { log_base: "Log10Base" } }, new Float32Array([1, 0]));
            },
            "graph.data.points.sizes.vector[1]",
            "too low (graph.data.points.sizes.vector[1] + " +
                "graph.configuration.points.sizes.scale.log_regularization): 0.0\nis not above: 0",
        );
    });
});

describe("validate_matrix_colors", () => {
    // Validate a matrix of colors data, given by its rows, by a configuration of colors of some options.
    function validate_entries_colors(options: ColorsConfigurationOptions, rows: readonly number[][]): void {
        validate_matrix_colors(
            ["data", "entries", "matrix"],
            Matrix.from_rows(rows),
            ["configuration", "entries", "colors"],
            new ColorsConfiguration(options),
        );
    }

    it("accepts the values which have a log along a log scale, or which its minimum clamps", () => {
        validate_entries_colors({}, [[0, -1]]);
        validate_entries_colors({ scale: { log_base: "Log2Base", log_regularization: 1 } }, [[0, 1]]);
        validate_entries_colors({ scale: { log_base: "Log10Base", minimum: 1 } }, [[0, 1]]);
    });

    it("requires the values to have a log along a log scale, at their path, row by row", () => {
        assert_invalid(
            () => {
                validate_entries_colors({ scale: { log_base: "Log10Base" } }, [
                    [1, 1, -1],
                    [0, 1, 1],
                ]);
            },
            "graph.data.entries.matrix[0, 2]",
            "too low (graph.data.entries.matrix[0, 2] + " +
                "graph.configuration.entries.colors.scale.log_regularization): -1.0\nis not above: 0",
        );
    });
});

describe("sizes_legend_entries", () => {
    // Check the labels and the pixel sizes of the entries of the legend of some sizes values, by the configuration of
    // sizes of some options.
    function assert_entries(
        options: SizesConfigurationOptions,
        values: readonly number[],
        labels: readonly string[],
        pixel_sizes: readonly number[],
    ): void {
        const entries = sizes_legend_entries(new SizesConfiguration(options), values, null);
        assert.deepEqual(
            entries.map((entry) => entry.label),
            labels,
        );
        assert.equal(entries.length, pixel_sizes.length);
        entries.forEach((entry, index) => {
            const pixel_size = pixel_sizes[index] as number;
            assert.ok(
                Math.abs(entry.pixel_size - pixel_size) < 1e-9,
                `${String(entry.pixel_size)} at ${String(index)}`,
            );
        });
    }

    // The pixel sizes of some values, as mapped from a range of values, maybe along a log scale.
    function pixel_sizes_of(
        values: readonly number[],
        options: { readonly minimum: number; readonly maximum: number; readonly span?: number; readonly log?: boolean },
    ): number[] {
        const { minimum, maximum, span = 12, log = false } = options;
        const scaled = (value: number) => (log ? Math.log10(value) : value);
        return values.map(
            (value) => 6 + (span * (scaled(value) - scaled(minimum))) / (scaled(maximum) - scaled(minimum)),
        );
    }

    // The values from 0 to 100.
    const PERCENTS = Array.from({ length: 101 }, (_value, index) => index);

    describe("of a linear scale", () => {
        it("are multiples of a nice step", () => {
            assert_entries({}, PERCENTS, ["0", "20", "40", "60", "80", "100"], [6, 8.4, 10.8, 13.2, 15.6, 18]);
            assert_entries({}, [-5, 5], ["-4", "-2", "0", "2", "4"], [7.2, 9.6, 12, 14.4, 16.8]);
            assert_entries(
                {},
                [0.00001, 0.00005],
                ["0.00001", "0.00002", "0.00003", "0.00004", "0.00005"],
                [6, 9, 12, 15, 18],
            );
        });

        it("show the decimals of the step", () => {
            assert_entries(
                {},
                [3.2, 4.1],
                ["3.2", "3.4", "3.6", "3.8", "4.0"],
                pixel_sizes_of([3.2, 3.4, 3.6, 3.8, 4.0], { minimum: 3.2, maximum: 4.1 }),
            );
            // The common prefix of the values costs no decimal places.
            assert_entries(
                {},
                [1000.12, 1000.61],
                ["1000.2", "1000.3", "1000.4", "1000.5", "1000.6"],
                pixel_sizes_of([1000.2, 1000.3, 1000.4, 1000.5, 1000.6], { minimum: 1000.12, maximum: 1000.61 }),
            );
        });

        it("are at least 1 pixel apart", () => {
            assert_entries({ span: 3 }, PERCENTS.slice(0, 11), ["0", "5", "10"], [6, 7.5, 9]);
        });

        it("are the ends of the range if no step has entries 1 pixel apart", () => {
            assert_entries({ span: 0.5 }, [0, 10], ["0", "10"], [6, 6.5]);
        });

        it("are a single entry of a single value", () => {
            assert_entries({}, [3.14159], ["3.14"], [6]);
        });

        it("end at a clamped value", () => {
            assert_entries(
                { scale: { minimum: 20 } },
                PERCENTS,
                ["\u2264 20", "40", "60", "80", "100"],
                [6, 9, 12, 15, 18],
            );
            assert_entries(
                { scale: { minimum: 10 } },
                PERCENTS,
                ["\u2264 10", "20", "40", "60", "80", "100"],
                pixel_sizes_of([10, 20, 40, 60, 80, 100], { minimum: 10, maximum: 100 }),
            );
            assert_entries(
                { scale: { maximum: 90 } },
                PERCENTS,
                ["0", "20", "40", "60", "80", "\u2265 90"],
                pixel_sizes_of([0, 20, 40, 60, 80, 90], { minimum: 0, maximum: 90 }),
            );
            // Nothing is below the minimum, so it isn't marked as clamped.
            assert_entries(
                { scale: { minimum: 0 } },
                PERCENTS,
                ["0", "20", "40", "60", "80", "100"],
                [6, 8.4, 10.8, 13.2, 15.6, 18],
            );
        });
    });

    describe("of a Log10Base scale", () => {
        const scale = { log_base: "Log10Base" } as const;

        it("are the powers of 10", () => {
            assert_entries({ scale }, [1, 100], ["1", "10", "100"], [6, 12, 18]);
            assert_entries({ scale }, [1, 1e6], ["1", "100", "10k", "1M"], [6, 10, 14, 18]);
        });

        it("are 1, 2 and 5 times the powers of 10 if only 2 powers fit", () => {
            const values = [20, 50, 100, 200, 500, 1000, 2000];
            assert_entries(
                { scale },
                [16, 4096],
                ["20", "50", "100", "200", "500", "1k", "2k"],
                pixel_sizes_of(values, { minimum: 16, maximum: 4096, log: true }),
            );
            // These would be less than 1 pixel apart.
            assert_entries(
                { scale, span: 4 },
                [16, 4096],
                ["100", "1k"],
                pixel_sizes_of([100, 1000], { minimum: 16, maximum: 4096, span: 4, log: true }),
            );
        });

        it("are the digits within a decade", () => {
            assert_entries(
                { scale },
                [1, 5],
                ["1", "2", "3", "4", "5"],
                pixel_sizes_of([1, 2, 3, 4, 5], { minimum: 1, maximum: 5, log: true }),
            );
            assert_entries(
                { scale: { ...scale, maximum: 5 } },
                [1, 10],
                ["1", "2", "3", "4", "\u2265 5"],
                pixel_sizes_of([1, 2, 3, 4, 5], { minimum: 1, maximum: 5, log: true }),
            );
        });

        it("are linear steps within less than a decade", () => {
            assert_entries(
                { scale },
                [20, 30],
                ["20", "22", "24", "26", "28", "30"],
                pixel_sizes_of([20, 22, 24, 26, 28, 30], { minimum: 20, maximum: 30, log: true }),
            );
        });

        it("include the log regularization", () => {
            assert_entries(
                { scale: { ...scale, log_regularization: 1 } },
                PERCENTS,
                ["1", "10", "100"],
                pixel_sizes_of([1, 10, 100], { minimum: 1, maximum: 101, log: true }),
            );
        });
    });

    describe("of a Log2Base scale", () => {
        const scale = { log_base: "Log2Base" } as const;

        it("are linear steps of the powers of 2", () => {
            assert_entries(
                { scale },
                [1, 1000],
                ["<sub>2</sub>0", "<sub>2</sub>2", "<sub>2</sub>4", "<sub>2</sub>6", "<sub>2</sub>8"],
                [0, 2, 4, 6, 8].map((power) => 6 + (12 * power) / Math.log2(1000)),
            );
            assert_entries(
                { scale },
                [3, 5],
                ["<sub>2</sub>1.6", "<sub>2</sub>1.8", "<sub>2</sub>2.0", "<sub>2</sub>2.2"],
                [1.6, 1.8, 2.0, 2.2].map((power) => 6 + (12 * (power - Math.log2(3))) / (Math.log2(5) - Math.log2(3))),
            );
        });
    });
});

describe("plotly_line_dash", () => {
    it("is the dash of a line style", () => {
        assert.deepEqual((["SolidLine", "DashLine", "DotLine", "DashDotLine"] as const).map(plotly_line_dash), [
            null,
            "dash",
            "dot",
            "dashdot",
        ]);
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

    it("converts Plotly's coordinates back to the data's values, without the clamp", () => {
        for (const scale of [
            new ScaleConfiguration({ maximum: 10 }),
            new ScaleConfiguration({ percent: true }),
            new ScaleConfiguration({ log_base: "Log10Base", log_regularization: 1 }),
            new ScaleConfiguration({ log_base: "Log10Base", percent: true, log_regularization: 1 }),
            new ScaleConfiguration({ log_base: "Log2Base", log_regularization: 1 }),
            new ScaleConfiguration({ log_base: "Log2Base", percent: true }),
        ]) {
            for (const value of [0.25, 3, 40]) {
                const coordinate = plotly_axis_value(scale, scale_axis_value(scale, value, false));
                const data_value = axis_data_value(scale, coordinate);
                assert.ok(Math.abs(data_value - value) < 1e-9 * value, `${String(data_value)} != ${String(value)}`);
            }
        }
        assert.equal(
            axis_data_value(new ScaleConfiguration({ log_base: "Log10Base", log_regularization: 1 }), 100),
            99,
        );
        assert.equal(axis_data_value(new ScaleConfiguration({ log_base: "Log2Base", percent: true }), 3), 0.08);
        assert.equal(axis_data_value(new ScaleConfiguration({ percent: true }), 50), 0.5);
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

    it("are collected from values", () => {
        const range: MaybeRange = { minimum: null, maximum: null };
        collect_range(range, []);
        assert.deepEqual(range, { minimum: null, maximum: null });
        collect_range(range, [2, 1, 3]);
        assert.deepEqual(range, { minimum: 1, maximum: 3 });
        collect_range(range, [0, 2]);
        assert.deepEqual(range, { minimum: 0, maximum: 3 });
        assert.deepEqual(final_scaled_range(range, new ScaleConfiguration({ maximum: 2 })), { minimum: 0, maximum: 2 });
    });

    it("are collected from the hidden values unless the scale says otherwise", () => {
        const range: MaybeRange = { minimum: null, maximum: null };
        collect_hidden_range(range, new ScaleConfiguration(), [1, 2, 3], null);
        assert.deepEqual(range, { minimum: null, maximum: null });
        collect_hidden_range(range, new ScaleConfiguration({ include_hidden: false }), [1, 2, 3], [true, false, true]);
        assert.deepEqual(range, { minimum: null, maximum: null });
        collect_hidden_range(range, new ScaleConfiguration(), [1, 2, 3], [true, false, true]);
        assert.deepEqual(range, { minimum: 2, maximum: 2 });
    });
});

describe("shown_indices", () => {
    it("keeps the indices of the shown parts in order", () => {
        const parts = [{ is_shown: true }, { is_shown: false }, { is_shown: true }];
        assert.deepEqual(shown_indices([0, 1, 2], parts), [0, 2]);
        assert.deepEqual(shown_indices(new Int32Array([2, 1, 0]), parts), [2, 0]);
    });
});

describe("shared_values_title", () => {
    const LINES_WHERE: Where = ["data", "lines"];

    it("is the one title of the values", () => {
        const values_datas = [new VectorValuesData(), new VectorValuesData({ title: "X" }), new VectorValuesData()];
        assert.equal(shared_values_title(LINES_WHERE, "x", values_datas), "X");
        values_datas.push(new VectorValuesData({ title: "X" }));
        assert.equal(shared_values_title(LINES_WHERE, "x", values_datas), "X");
    });

    it("is none without titles", () => {
        assert.equal(shared_values_title(LINES_WHERE, "x", [new VectorValuesData()]), null);
    });

    it("rejects different titles", () => {
        assert_invalid(
            () =>
                shared_values_title(LINES_WHERE, "y", [
                    new VectorValuesData(),
                    new VectorValuesData({ title: "Foo" }),
                    new VectorValuesData({ title: "Bar" }),
                ]),
            "graph.data.lines[2].y.title",
            "conflicting graph.data.lines[2].y.title: Bar\nis different from graph.data.lines[1].y.title: Foo",
        );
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

    // The sizing of a graph whose annotations take 36 pixels of the height, and whose bars have gaps of 8 pixels along
    // the width.
    function annotated_sizing(figure: FigureConfiguration): DataSizing {
        return {
            ...default_data_sizing(figure),
            overheads: { width: [], height: [["2 annotations of 16 + 2", 36]] },
            gaps: { width: [["4 gaps between bars of 2", 8]], height: [] },
        };
    }

    it("lays out Plotly's default size, grown to fit the least plot", () => {
        const figure = new FigureConfiguration({ minimal_net_data_size: { width: 800, height: 100 } });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, default_data_sizing(figure), null, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, null, 800, 430],
            [null, null, 800, 430],
        ]);
    });

    it("lays out the free size, grown to fit the least plot, and states it", () => {
        const figure = new FigureConfiguration({ minimal_net_data_size: { width: 800, height: 100 } });
        const passes: (number | null)[][] = [];
        const free_size = new PixelSize({ width: 600, height: 300 });
        finalize_layout(figure, default_data_sizing(figure), free_size, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, null, 800, 280],
            [830, 300, 800, 280],
        ]);
    });

    it("keeps a configured size, whatever the free size", () => {
        const figure = new FigureConfiguration({ size: { height: 200 } });
        const passes: (number | null)[][] = [];
        const free_size = new PixelSize({ width: 500, height: 999 });
        finalize_layout(figure, default_data_sizing(figure), free_size, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, 200, 480, 180],
            [500, 200, 470, 180],
        ]);
    });

    it("grows the least plot by the overheads and the gaps", () => {
        const figure = new FigureConfiguration({ minimal_net_data_size: { width: 800, height: 500 } });
        const sizing = annotated_sizing(figure);
        assert.deepEqual(least_plot_pixel_size(sizing), { width: 808, height: 536 });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, sizing, null, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, null, 808, 536],
            [null, null, 808, 536],
        ]);
    });

    it("sizes a figure to hold its data size", () => {
        const figure = new FigureConfiguration({ data_size: { width: 300 }, size: { height: 200 } });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, default_data_sizing(figure), null, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, 200, 300, 180],
            [330, 200, 300, 180],
        ]);
    });

    it("sizes a figure to hold its data size beside the overheads", () => {
        const figure = new FigureConfiguration({ data_size: { width: 300, height: 200 } });
        const passes: (number | null)[][] = [];
        finalize_layout(figure, annotated_sizing(figure), null, (size, plot_size) => {
            passes.push([size.width, size.height, plot_size.width, plot_size.height]);
            return layout_of(20);
        });
        assert.deepEqual(passes, [
            [null, null, 300, 236],
            [330, 256, 300, 236],
        ]);
    });

    it("gives the sizes of the final layout, with the data area after the leading overheads", () => {
        const figure = new FigureConfiguration({ data_size: { width: 300, height: 200 } });
        const sizing: DataSizing = { ...annotated_sizing(figure), leading_overheads: { width: 0, height: 18 } };
        const [layout, sizes] = finalize_layout(figure, sizing, null, () => layout_of(20));
        assert.deepEqual(layout, layout_of(20));
        assert.deepEqual(
            [
                [sizes.figure.width, sizes.figure.height],
                [sizes.plot.left, sizes.plot.top, sizes.plot.width, sizes.plot.height],
                [sizes.data.left, sizes.data.top, sizes.data.width, sizes.data.height],
                [sizes.used_data.left, sizes.used_data.top, sizes.used_data.width, sizes.used_data.height],
                [sizes.net_data.width, sizes.net_data.height],
                [sizes.minimal.width, sizes.minimal.height],
            ],
            [
                [330, 256],
                [20, 10, 300, 236],
                [20, 28, 300, 200],
                [20, 28, 300, 200],
                [292, 200],
                [138, 156],
            ],
        );
    });

    it("lays out again until the margins settle, a few times at most", () => {
        for (const [lefts, n_passes] of [
            [[20, 30, 30], 3],
            [[20, 30, 40, 50, 60], 4],
        ] as const) {
            let n_layouts = 0;
            const figure = new FigureConfiguration();
            finalize_layout(figure, default_data_sizing(figure), null, () => {
                n_layouts += 1;
                return layout_of(lefts[n_layouts - 1] as number);
            });
            assert.equal(n_layouts, n_passes);
        }
    });

    it("rejects a size which leaves too little of the plot", () => {
        for (const [options, path, message] of [
            [
                { size: { width: 100 } },
                "graph.configuration.figure.size.width",
                "too low graph.configuration.figure.size.width: 100\nmargins: 20\n" +
                    "leave a net data width of: 80\nwhich is less than: 100",
            ],
            [
                { data_size: { height: 50 } },
                "graph.configuration.figure.data_size.height",
                "too low graph.configuration.figure.data_size.height: 50\n" +
                    "leave a net data height of: 50\nwhich is less than: 100",
            ],
        ] as const) {
            const figure = new FigureConfiguration(options);
            assert_invalid(
                () => finalize_layout(figure, default_data_sizing(figure), null, () => layout_of(10)),
                path,
                message,
            );
        }
    });

    it("lists the overheads and the gaps which leave too little of the plot", () => {
        for (const [options, path, message] of [
            [
                { size: { width: 200, height: 150 } },
                "graph.configuration.figure.size.height",
                "too low graph.configuration.figure.size.height: 150\nmargins: 20\n2 annotations of 16 + 2: 36\n" +
                    "leave a net data height of: 94\nwhich is less than: 100",
            ],
            [
                { size: { width: 120 } },
                "graph.configuration.figure.size.width",
                "too low graph.configuration.figure.size.width: 120\nmargins: 20\n4 gaps between bars of 2: 8\n" +
                    "leave a net data width of: 92\nwhich is less than: 100",
            ],
            [
                { data_size: { width: 105 } },
                "graph.configuration.figure.data_size.width",
                "too low graph.configuration.figure.data_size.width: 105\n4 gaps between bars of 2: 8\n" +
                    "leave a net data width of: 97\nwhich is less than: 100",
            ],
        ] as const) {
            const figure = new FigureConfiguration(options);
            assert_invalid(
                () => finalize_layout(figure, annotated_sizing(figure), null, () => layout_of(10)),
                path,
                message,
            );
        }
    });
});

describe("masked_values", () => {
    it("keeps the shown values in order", () => {
        assert.deepEqual(masked_values(["a", "b", "c"], null, null), ["a", "b", "c"]);
        assert.deepEqual(masked_values(["a", "b", "c"], [true, false, true], null), ["a", "c"]);
        assert.deepEqual(masked_values(["a", "b", "c"], [true, false, true], [2, 1, 0]), ["c", "a"]);
    });

    it("are none without values", () => {
        assert.equal(masked_values(null, [true, false, true], null), null);
    });
});

describe("far_range", () => {
    it("extends a range far past both its ends", () => {
        assert.deepEqual(far_range({ minimum: 1, maximum: 3 }, new ScaleConfiguration()), {
            minimum: 1 - 2000,
            maximum: 3 + 2000,
        });
        assert.deepEqual(
            far_range({ minimum: 1, maximum: 3 }, new ScaleConfiguration(), { spans: FAR_TRACE_RANGE_SPANS }),
            { minimum: 1 - 20, maximum: 3 + 20 },
        );
    });

    it("keeps the exponents of a Plotly log axis within a Float32", () => {
        const scale = new ScaleConfiguration({ log_base: "Log10Base" });
        assert.deepEqual(far_range({ minimum: -1, maximum: 1 }, scale), { minimum: -37, maximum: 37 });
        assert.deepEqual(far_range({ minimum: -1, maximum: 1 }, scale, { spans: FAR_TRACE_RANGE_SPANS }), {
            minimum: -21,
            maximum: 21,
        });
    });

    it("doesn't clamp the exponents of a linear axis of log values", () => {
        const scale = new ScaleConfiguration({ log_base: "Log10Base" });
        assert.deepEqual(far_range({ minimum: -1, maximum: 1 }, scale, { is_plotly_log: false }), {
            minimum: -2001,
            maximum: 2001,
        });
    });
});

describe("add_markers", () => {
    it("grows the sides to hold the markers", () => {
        const sides_content = new SidesContent({ width: 100, height: 200 }, { width: 400, height: 400 });
        add_markers(sides_content, { x_fractions: [0, 1], y_fractions: [0.5, 1], radii: [5, 30] });
        assert.deepEqual(
            [sides_content.left, sides_content.right, sides_content.bottom, sides_content.top],
            [5, 30, 0, 30],
        );
    });

    it("grows both the bottom and the top to hold markers anywhere along the y axis", () => {
        const sides_content = new SidesContent({ width: 100, height: 200 }, { width: 400, height: 400 });
        add_markers(sides_content, { x_fractions: [0.5], y_fractions: null, radii: [5] });
        assert.deepEqual(
            [sides_content.left, sides_content.right, sides_content.bottom, sides_content.top],
            [0, 0, 5, 5],
        );
    });
});

describe("the hovers of entities", () => {
    // The hover of each of 2 entities, if any.
    function entities_hovers(entities: VectorEntitiesData, names_title: string | null): string[] | null {
        const hover = entities_hover(entities, names_title);
        return hover === null ? null : [hover(0), hover(1)];
    }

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

    it("are by the position among the shown entities", () => {
        const entities = new VectorEntitiesData({ names: ["a", "b", "c"] });
        const hover = masked_hover(entities_hover(entities, null), 3, [true, false, true], [2, 1, 0]);
        assert.deepEqual([hover?.(0), hover?.(1)], ["c", "a"]);
        assert.equal(masked_hover(null, 3, null, null), null);
    });
});

describe("scatter_label_color", () => {
    // A point of a trace of markers, whose marker has a color and an outline of a color and a width.
    function marker_look(marker_color: string, outline_color: string, outline_width: number): ScatterPointLook {
        return {
            mode: "markers",
            marker_color,
            outline_color,
            outline_width,
            line_color: null,
            line_width: 0,
            is_filled: false,
        };
    }

    // A point of a trace of a line of a color and a width, with or without markers of a color, maybe filled.
    function line_look(
        mode: "lines" | "lines+markers",
        options: { readonly marker_color: string; readonly line_color: string; readonly line_width: number },
        is_filled: boolean,
    ): ScatterPointLook {
        return { mode, outline_color: null, outline_width: 0, is_filled, ...options };
    }

    it("is the color of a marker, at least 30% opaque", () => {
        assert.equal(scatter_label_color(marker_look("red", "black", 1)), "red");
        assert.equal(scatter_label_color(marker_look("rgba(255,0,0,0.5)", "black", 1)), "rgba(255,0,0,0.5)");
        assert.equal(scatter_label_color(marker_look("rgba(255,0,0,0.1)", "black", 1)), "rgba(255, 0, 0, 0.3)");
    });

    it("is the color of the outline of a transparent marker, if it has a width, at least 30% opaque", () => {
        assert.equal(scatter_label_color(marker_look("rgba(0,0,0,0)", "blue", 1)), "blue");
        assert.equal(scatter_label_color(marker_look("transparent", "rgba(0,0,255,0.1)", 1)), "rgba(0, 0, 255, 0.3)");
        assert.equal(scatter_label_color(marker_look("rgba(0,0,0,0)", "blue", 0)), null);
        assert.equal(scatter_label_color(marker_look("rgba(0,0,0,0)", "transparent", 1)), null);
    });

    it("is the color of a drawn line, if the markers are transparent", () => {
        const look = { marker_color: "transparent", line_color: "green", line_width: 2 };
        assert.equal(scatter_label_color(line_look("lines+markers", look, false)), "green");
        assert.equal(scatter_label_color(line_look("lines+markers", { ...look, line_width: 0 }, false)), null);
        assert.equal(
            scatter_label_color(line_look("lines+markers", { ...look, line_width: 0 }, true)),
            "rgba(0, 128, 0, 0.5)",
        );
        assert.equal(scatter_label_color(line_look("lines+markers", { ...look, marker_color: "red" }, false)), "red");
    });

    it("is the color of the line of a trace without markers, or else its fill color", () => {
        const look = { marker_color: "red", line_color: "green", line_width: 0 };
        assert.equal(scatter_label_color(line_look("lines", look, false)), "green");
        assert.equal(scatter_label_color(line_look("lines", { ...look, line_color: "transparent" }, false)), null);
        assert.equal(
            scatter_label_color(line_look("lines", { ...look, line_color: "rgba(0,128,0,0)" }, true)),
            "rgba(0, 128, 0, 0.5)",
        );
    });
});

describe("trace_uid", () => {
    it("is 16 hexadecimal digits, the same for the same role, item and part", () => {
        assert.match(trace_uid("Points", "a", null), /^[0-9a-f]{16}$/);
        assert.equal(trace_uid("Points", "a", "clamped"), trace_uid("Points", "a", "clamped"));
    });

    it("tells apart the roles, the items (a name from an index) and the parts", () => {
        const uids = [
            trace_uid("Points", "a", null),
            trace_uid("Borders", "a", null),
            trace_uid("Points", "b", null),
            trace_uid("Points", null, null),
            trace_uid("Points", "1", null),
            trace_uid("Points", 1, null),
            trace_uid("Points", "a", "clamped"),
        ];
        assert.equal(new Set(uids).size, uids.length);
    });
});

describe("plotly_figure", () => {
    it("shares the arrays and the typed arrays of the traces and the layout", () => {
        const xs = [1, 2, 3];
        const rows = [new Float32Array([1, 2]), new Float32Array([3, Number.NaN])];
        const values = new Float64Array([4, 5]);
        const tickvals = [0, 1];
        const figure = plotly_figure([{ x: xs, z: rows, marker: { size: values } }], {
            margin: { l: 1, r: 2, t: 3, b: 4, autoexpand: false },
            xaxis: { tickvals },
        });
        const trace = figure.data[0] as PlotlyObject;
        assert.equal(trace["x"], xs);
        assert.equal(trace["z"], rows);
        assert.equal((trace["marker"] as PlotlyObject)["size"], values);
        assert.equal((figure.layout["xaxis"] as PlotlyObject)["tickvals"], tickvals);
    });

    it("purges nulls and empty values, also in the objects of arrays, which are copied", () => {
        const annotations = [{ text: "a", font: { color: null } }, { text: null }];
        const figure = plotly_figure([{ x: [MISSING_VALUE, 1], y: [null, null], line: { color: null }, name: "" }], {
            margin: { l: 1, r: 2, t: 3, b: 4, autoexpand: false },
            annotations,
            shapes: [],
        });
        assert.deepEqual(figure.data, [{ x: [null, 1], name: "" }]);
        assert.deepEqual(figure.layout["annotations"], [{ text: "a" }, {}]);
        assert.deepEqual(annotations, [{ text: "a", font: { color: null } }, { text: null }]);
        assert.equal(Object.hasOwn(figure.layout, "shapes"), false);
    });
});

describe("the work on many values", () => {
    // The number of values of each test, more than the units of work between 2 attempts to beat.
    const N_VALUES = 20_000;

    it("beats while it scales, masks and purges the values, and adds the markers", async () => {
        const values = new Array<number>(N_VALUES).fill(0.5);
        const log_scale = new ScaleConfiguration({ log_base: "Log10Base" });
        assert.ok((await work_beats(() => scale_axis_values(log_scale, values))) >= 1);
        assert.ok((await work_beats(() => masked_values(values, null, null))) >= 1);
        const margin = { l: 1, r: 2, t: 3, b: 4, autoexpand: false } as const;
        assert.ok((await work_beats(() => plotly_figure([{ x: values }], { margin }))) >= 1);
        const sides_content = new SidesContent({ width: 100, height: 100 }, { width: 400, height: 400 });
        const markers = { x_fractions: values, y_fractions: values, radii: new Array<number>(N_VALUES).fill(1) };
        assert.ok(
            (await work_beats(() => {
                add_markers(sides_content, markers);
            })) >= 1,
        );
    });
});
