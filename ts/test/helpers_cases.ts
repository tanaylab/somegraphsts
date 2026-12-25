// The cases of the helpers' fixture, which every language's helpers pass. A case of a helper gives the function, its
// object (if it has one) and its other arguments. It expects what the function returns. A case of a constant gives its
// name, and expects its value. A number which isn't finite is written as `"NaN"`, `"Inf"` or `"-Inf"`, since JSON has
// no such number. A hover format, a configuration or a graph is a value of a wire message. A categorical palette is
// its `keys` and its `colors`, in order. A case which must be refused has `"error": "invalid"` in its file.

import "./plotly_globals.ts";
// The package sets the graph operations, which a heatmap graph's `data_size` and `cell_size` call.
import "../src/index.ts";

import {
    categorical_palette,
    DEFAULT_HOVER_FORMAT,
    EMPTY_CATEGORY_COLOR,
    is_relevant_field,
    is_specified_field,
    log_hover_format,
    NAMED_COLOR_SCALES,
    number_format,
    number_text,
    percent_format,
    percent_text,
    scientific_format,
    scientific_text,
} from "../src/index.ts";
import {
    type AbstractGraphConfiguration,
    BarsGraph,
    HeatmapGraph,
    type HoverFormat,
    LogFormat,
    NumberFormat,
    PointsGraph,
    type SchemaTypes,
} from "../src/schema/types.ts";
import type { Json } from "../src/wire.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";
import { inline_wire_value, puts_graph, type PutsGraph, read_puts_graph, read_wire } from "./puts_and_copies_cases.ts";

/** The directory of the helpers' fixture. */
export const HELPERS_FIXTURE = fixture_directory("helpers");

/** The helpers which the fixture tests. `data_size` and `cell_size` are methods of a heatmap graph. */
export type HelpersFunction =
    | "number_text"
    | "percent_text"
    | "scientific_text"
    | "number_format"
    | "percent_format"
    | "scientific_format"
    | "log_hover_format"
    | "categorical_palette"
    | "is_specified_field"
    | "is_relevant_field"
    | "data_size"
    | "cell_size";

/** The constants which the fixture holds. */
export type HelpersConstant = "DEFAULT_HOVER_FORMAT" | "EMPTY_CATEGORY_COLOR" | "NAMED_COLOR_SCALES";

/** What a case of a helper gives: the function, its object (if it has one) and its other arguments. */
export interface HelperInputs {
    /** The function. */
    readonly function: HelpersFunction;
    /**
     * The object: the value of a number text (`"NaN"`, `"Inf"` or `"-Inf"` if it isn't finite), the hover format of
     * `log_hover_format`, the values of `categorical_palette`, the configuration of a graph of a field's helper, or
     * the heatmap graph of a size's helper. The formats have none.
     */
    readonly object?: Json | PutsGraph;
    /** The other arguments, by their names. */
    readonly arguments: Json;
}

/** What a case of a constant gives: its name. */
export interface ConstantInputs {
    /** The name of the constant. */
    readonly constant: HelpersConstant;
}

/** What a case gives. */
export type HelpersInputs = HelperInputs | ConstantInputs;

/** What a case expects: what the function returns, or the value of the constant. */
export type HelpersExpected = Json;

/** A case of the fixture: its inputs, and the message of the error which TS raises if it must be refused. */
export interface HelpersCase {
    /** The name of the case, and of its file. */
    readonly name: string;
    /** What the case gives. */
    readonly inputs: HelpersInputs;
    /** The message of TS's error, if the case must be refused. */
    readonly error?: string;
}

// A heatmap graph of 3 rows and 4 columns, whose columns are in 2 groups, so the default `groups_gap` of 5 pixels lies
// between them. Its second row may be hidden by its mask.
function grouped_heatmap_graph(is_masked = false): PutsGraph {
    const graph = new HeatmapGraph({
        data: {
            entries: {
                matrix: [
                    [1, 2, 3, 4],
                    [5, 6, 7, 8],
                    [9, 10, 11, 12],
                ],
            },
        },
    });
    graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
    if (is_masked) {
        graph.data.rows.entities.mask = [true, false, true];
    }
    return puts_graph(graph);
}

// The configuration of a points graph, whose `x_axis` has a title and a log scale, and whose `y_axis` has no ticks.
function points_configuration(): Json {
    return inline_wire_value(
        new PointsGraph({
            configuration: {
                x_axis: { title: "X", scale: { log_base: "Log10Base" } },
                y_axis: { show_ticks: false },
            },
        }).configuration,
    );
}

// The configuration of a bars graph, whose bar axis isn't numeric, and whose value axis isn't positioned.
function bars_configuration(): Json {
    return inline_wire_value(new BarsGraph().configuration);
}

/**
 * The cases of the fixture.
 *
 * @returns The cases.
 */
export function helpers_cases(): HelpersCase[] {
    return [
        ...number_text_cases(),
        ...format_cases(),
        ...palette_cases(),
        ...field_cases(),
        ...size_cases(),
        constant_case("DEFAULT_HOVER_FORMAT"),
        constant_case("EMPTY_CATEGORY_COLOR"),
        constant_case("NAMED_COLOR_SCALES"),
    ];
}

// The cases of `number_text`, `percent_text` and `scientific_text`.
function number_text_cases(): HelpersCase[] {
    return [
        helper_case("number_text.digits", "number_text", 0.012345, { digits: 2 }),
        helper_case("number_text.sigdigits", "number_text", 0.012345, { sigdigits: 3 }),
        helper_case("number_text.trailing_zeros", "number_text", 25, { sigdigits: 3 }),
        helper_case("number_text.no_exponent", "number_text", 1234, { sigdigits: 3 }),
        helper_case("number_text.zero", "number_text", 0, { sigdigits: 3 }),
        helper_case("number_text.separated", "number_text", 12345.6789, { digits: 4 }),
        helper_case("number_text.separated_fraction", "number_text", 0.000123, { sigdigits: 3 }),
        helper_case("number_text.whole_groups", "number_text", 123.456, { digits: 3 }),
        helper_case("number_text.not_separated", "number_text", 12345.6789, { digits: 4, separated: false }),
        helper_case("number_text.tie", "number_text", 0.125, { digits: 2 }),
        helper_case("number_text.negative_tie", "number_text", -2.5, { digits: 0 }),
        helper_case("number_text.no_negative_zero", "number_text", -0.001, { digits: 2 }),
        helper_case("number_text.large", "number_text", 1e21, { digits: 0, separated: false }),
        helper_case("number_text.nan", "number_text", "NaN", { digits: 2 }),
        helper_case("number_text.inf", "number_text", "Inf", { sigdigits: 3 }),
        helper_case("number_text.negative_inf", "number_text", "-Inf", { digits: 2 }),
        refused_case(
            "number_text.both_digits",
            helper_inputs("number_text", 1, { digits: 2, sigdigits: 3 }),
            "number_text: not exactly one of digits and sigdigits",
        ),
        refused_case(
            "number_text.no_digits",
            helper_inputs("number_text", 1, {}),
            "number_text: not exactly one of digits and sigdigits",
        ),
        refused_case(
            "number_text.negative_digits",
            helper_inputs("number_text", 1, { digits: -1 }),
            "number_text.digits: expected an integer of at least 0, got number: -1",
        ),
        refused_case(
            "number_text.fractional_digits",
            helper_inputs("number_text", 1, { digits: 1.5 }),
            "number_text.digits: expected an integer, got number: 1.5",
        ),
        refused_case(
            "number_text.too_few_sigdigits",
            helper_inputs("number_text", 1, { sigdigits: 0 }),
            "number_text.sigdigits: expected an integer of at least 1, got number: 0",
        ),
        helper_case("percent_text.digits", "percent_text", 0.25, { digits: 1 }),
        helper_case("percent_text.sigdigits", "percent_text", 0.00123, { sigdigits: 3 }),
        helper_case("percent_text.nan", "percent_text", "NaN", { digits: 1 }),
        helper_case("percent_text.negative_inf", "percent_text", "-Inf", { digits: 1 }),
        refused_case(
            "percent_text.both_digits",
            helper_inputs("percent_text", 1, { digits: 2, sigdigits: 3 }),
            "percent_text: not exactly one of digits and sigdigits",
        ),
        helper_case("scientific_text.digits", "scientific_text", 0.012345, { digits: 2 }),
        helper_case("scientific_text.zero", "scientific_text", 0, { digits: 2 }),
        helper_case("scientific_text.separated", "scientific_text", -123456789, { digits: 5 }),
        helper_case("scientific_text.not_separated", "scientific_text", 123456789, { digits: 5, separated: false }),
        helper_case("scientific_text.large_exponent", "scientific_text", 1.5e200, { digits: 1 }),
        helper_case("scientific_text.inf", "scientific_text", "Inf", { digits: 2 }),
        helper_case("scientific_text.nan", "scientific_text", "NaN", { digits: 2 }),
        helper_case("scientific_text.negative_inf", "scientific_text", "-Inf", { digits: 2 }),
        refused_case(
            "scientific_text.negative_digits",
            helper_inputs("scientific_text", 1, { digits: -1 }),
            "scientific_text.digits: expected an integer of at least 0, got number: -1",
        ),
    ];
}

// The cases of `number_format`, `percent_format`, `scientific_format` and `log_hover_format`.
function format_cases(): HelpersCase[] {
    const hover_format = inline_wire_value(new NumberFormat({ digits: 2 }));
    return [
        helper_case("number_format.digits", "number_format", undefined, { digits: 2 }),
        helper_case("number_format.sigdigits", "number_format", undefined, { sigdigits: 3, separated: false }),
        refused_case(
            "number_format.no_digits",
            helper_inputs("number_format", undefined, {}),
            "number_format: not exactly one of digits and sigdigits",
        ),
        helper_case("percent_format.sigdigits", "percent_format", undefined, { sigdigits: 2 }),
        refused_case(
            "percent_format.both_digits",
            helper_inputs("percent_format", undefined, { digits: 1, sigdigits: 2 }),
            "percent_format: not exactly one of digits and sigdigits",
        ),
        helper_case("scientific_format.digits", "scientific_format", undefined, { digits: 3 }),
        helper_case("scientific_format.not_separated", "scientific_format", undefined, { digits: 1, separated: false }),
        refused_case(
            "scientific_format.negative_digits",
            helper_inputs("scientific_format", undefined, { digits: -1 }),
            "scientific_format.digits: expected an integer of at least 0, got number: -1",
        ),
        helper_case("log_hover_format.no_log_base", "log_hover_format", hover_format, { log_base: null }),
        helper_case("log_hover_format.log2", "log_hover_format", hover_format, { log_base: "Log2Base" }),
        helper_case("log_hover_format.log10_percent", "log_hover_format", hover_format, {
            log_base: "Log10Base",
            percent: true,
        }),
        refused_case(
            "log_hover_format.has_exponent",
            helper_inputs(
                "log_hover_format",
                inline_wire_value(new LogFormat({ format: new NumberFormat({ digits: 2 }), log_base: "Log2Base" })),
                { log_base: "Log10Base" },
            ),
            "log_hover_format.hover_format: has an exponent already",
        ),
    ];
}

// The cases of `categorical_palette`.
function palette_cases(): HelpersCase[] {
    const sixteen_values = Array.from({ length: 16 }, (_, index) => `v${String(index).padStart(2, "0")}`);
    return [
        helper_case("categorical_palette.default", "categorical_palette", ["c", "a", "b", "a"], {}),
        helper_case("categorical_palette.hsv_16", "categorical_palette", sixteen_values, {}),
        helper_case("categorical_palette.named", "categorical_palette", ["x", "y", "z"], { palette: "Viridis" }),
        helper_case("categorical_palette.suffixes", "categorical_palette", ["x", "y", "z"], {
            palette: "RdBu_r_c:0.2:0.2",
        }),
        helper_case("categorical_palette.empty", "categorical_palette", ["b", "", "a"], {}),
        helper_case("categorical_palette.empty_color", "categorical_palette", ["b", "", "a"], {
            empty_color: "black",
        }),
        helper_case("categorical_palette.no_empty_color", "categorical_palette", ["b", "a"], { empty_color: null }),
        // TS refuses these palettes only when it draws them.
        helper_case("categorical_palette.empty_without_color", "categorical_palette", ["b", ""], {
            empty_color: null,
        }),
        helper_case("categorical_palette.unknown_palette", "categorical_palette", ["a"], { palette: "Purples" }),
        helper_case("categorical_palette.continuous", "categorical_palette", ["b", "a"], {
            palette: [
                [0, "red"],
                [10, "blue"],
            ],
        }),
    ];
}

// The cases of `is_specified_field` and `is_relevant_field`.
function field_cases(): HelpersCase[] {
    const points = points_configuration();
    const bars = bars_configuration();
    return [
        helper_case("is_specified_field.default", "is_specified_field", points, { path: "y_axis.title" }),
        helper_case("is_specified_field.specified", "is_specified_field", points, { path: "x_axis.title" }),
        helper_case("is_specified_field.nested", "is_specified_field", points, { path: "x_axis.scale.log_base" }),
        refused_case(
            "is_specified_field.no_field",
            helper_inputs("is_specified_field", points, { path: "x_axis.color" }),
            "not a field of the configuration: x_axis.color",
        ),
        helper_case("is_relevant_field.not_an_axis", "is_relevant_field", points, { path: "figure.width" }),
        helper_case("is_relevant_field.ticks", "is_relevant_field", points, { path: "x_axis.ticks_angle" }),
        helper_case("is_relevant_field.hidden_ticks", "is_relevant_field", points, { path: "y_axis.ticks_angle" }),
        helper_case("is_relevant_field.numeric", "is_relevant_field", bars, { path: "value_axis.scale.log_base" }),
        helper_case("is_relevant_field.not_numeric", "is_relevant_field", bars, { path: "bar_axis.scale.log_base" }),
        helper_case("is_relevant_field.not_positioned", "is_relevant_field", bars, { path: "value_axis.position" }),
        refused_case(
            "is_relevant_field.not_a_leaf",
            helper_inputs("is_relevant_field", points, { path: "x_axis.scale" }),
            "not a leaf field of an axis: x_axis.scale",
        ),
    ];
}

// The cases of a heatmap graph's `data_size` and `cell_size`.
function size_cases(): HelpersCase[] {
    const graph = grouped_heatmap_graph();
    return [
        helper_case("data_size.gaps", "data_size", graph, { cell_size: { width: 10, height: 0.5 } }),
        helper_case("data_size.masked", "data_size", grouped_heatmap_graph(true), {
            cell_size: { width: 2.5, height: 0.3 },
        }),
        helper_case("data_size.left_out", "data_size", graph, { cell_size: { width: null, height: 7 } }),
        refused_case(
            "data_size.zero",
            helper_inputs("data_size", graph, { cell_size: { width: 0, height: null } }),
            "too low cell_size.width: 0.0\nis not above: 0",
        ),
        helper_case("cell_size.gaps", "cell_size", graph, { data_size: { width: 45, height: 2 } }),
        helper_case("cell_size.masked", "cell_size", grouped_heatmap_graph(true), {
            data_size: { width: 100, height: 50 },
        }),
        refused_case(
            "cell_size.zero",
            helper_inputs("cell_size", graph, { data_size: { width: 45, height: 0 } }),
            "too low data_size.height: 0\nis not above: 0",
        ),
    ];
}

// The inputs of a case of a helper. The formats have no `object`.
function helper_inputs(
    helper: HelpersFunction,
    object: Json | PutsGraph | undefined,
    helper_arguments: Json,
): HelperInputs {
    return object === undefined
        ? { function: helper, arguments: helper_arguments }
        : { function: helper, object, arguments: helper_arguments };
}

// A case which calls a helper.
function helper_case(
    name: string,
    helper: HelpersFunction,
    object: Json | PutsGraph | undefined,
    helper_arguments: Json,
): HelpersCase {
    return { name, inputs: helper_inputs(helper, object, helper_arguments) };
}

// A case which must be refused, with the message of TS's error.
function refused_case(name: string, inputs: HelperInputs, error: string): HelpersCase {
    return { name, inputs, error };
}

// A case which holds the value of a constant.
function constant_case(constant: HelpersConstant): HelpersCase {
    return { name: `constant.${constant.toLowerCase()}`, inputs: { constant } };
}

/**
 * The content of the file of a case: its inputs, and what it expects, or `error: "invalid"`.
 *
 * @param helpers_case The case.
 * @returns The content of its file.
 */
export async function helpers_file(helpers_case: HelpersCase): Promise<FixtureFile<HelpersInputs, HelpersExpected>> {
    if (helpers_case.error !== undefined) {
        return { inputs: helpers_case.inputs, error: "invalid" };
    }
    return { inputs: helpers_case.inputs, expected: await helpers_result(helpers_case.inputs) };
}

/**
 * Run a case: call its helper, or take the value of its constant.
 *
 * @param inputs The inputs of the case.
 * @returns What the helper returns, or the value of the constant, as written in a file.
 */
export async function helpers_result(inputs: HelpersInputs): Promise<HelpersExpected> {
    if ("constant" in inputs) {
        return constant_value(inputs.constant);
    }
    const { object } = inputs;
    const options = inputs.arguments as never;
    switch (inputs.function) {
        case "number_text":
            return number_text(fixture_number(object), options);
        case "percent_text":
            return percent_text(fixture_number(object), options);
        case "scientific_text":
            return scientific_text(fixture_number(object), options);
        case "number_format":
            return inline_wire_value(number_format(options));
        case "percent_format":
            return inline_wire_value(percent_format(options));
        case "scientific_format":
            return inline_wire_value(scientific_format(options));
        case "log_hover_format":
            return inline_wire_value(log_hover_format(read_hover_format(object), options));
        case "categorical_palette":
            return inline_wire_value(categorical_palette(object as readonly string[], options));
        case "is_specified_field":
            return is_specified_field(read_configuration(object), options);
        case "is_relevant_field":
            return is_relevant_field(read_configuration(object), options);
        case "data_size":
            return inline_wire_value(await read_heatmap_graph(object).data_size(options));
        case "cell_size":
            return inline_wire_value(await read_heatmap_graph(object).cell_size(options));
    }
}

// The value of a constant, as written in a file.
function constant_value(constant: HelpersConstant): Json {
    switch (constant) {
        case "DEFAULT_HOVER_FORMAT":
            return inline_wire_value(DEFAULT_HOVER_FORMAT);
        case "EMPTY_CATEGORY_COLOR":
            return EMPTY_CATEGORY_COLOR;
        case "NAMED_COLOR_SCALES":
            return Object.fromEntries(
                [...NAMED_COLOR_SCALES.keys()]
                    .sort()
                    .map((name) => [name, NAMED_COLOR_SCALES.get(name)?.map(([value, color]) => [value, color]) ?? []]),
            );
    }
}

// The number which a case gives, as `"NaN"`, `"Inf"` or `"-Inf"` if it isn't finite.
function fixture_number(value: unknown): number {
    switch (value) {
        case "NaN":
            return Number.NaN;
        case "Inf":
            return Number.POSITIVE_INFINITY;
        case "-Inf":
            return Number.NEGATIVE_INFINITY;
        default:
            return value as number;
    }
}

// The hover format which an object of a case gives.
function read_hover_format(object: unknown): HoverFormat {
    const json = object as { kind: keyof SchemaTypes };
    return read_wire(json.kind, json as unknown as Json) as HoverFormat;
}

// The configuration of a graph which an object of a case gives.
function read_configuration(object: unknown): AbstractGraphConfiguration {
    const json = object as { kind: keyof SchemaTypes };
    return read_wire(json.kind, json as unknown as Json) as AbstractGraphConfiguration;
}

// The heatmap graph which an object of a case gives.
function read_heatmap_graph(object: unknown): HeatmapGraph {
    return read_puts_graph(object as PutsGraph) as HeatmapGraph;
}
