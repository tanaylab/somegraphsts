// The cases of the flips' fixture, which every language's flips of the axes pass. Each case gives a graph, with its
// configuration. It expects the graph with its axes flipped. A case of a graph which has no axes to flip has
// `"error": "invalid"` in its file.

import {
    BarsGraph,
    HeatmapGraph,
    LineGraph,
    LinesGraph,
    MatrixHoverTexts,
    MatrixHoverValues,
    PointsGraph,
    type SchemaTypes,
} from "../src/schema/types.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";
import { puts_graph, type PutsGraph, read_puts_graph } from "./puts_and_copies_cases.ts";

/** The directory of the flips' fixture. */
export const FLIPS_FIXTURE = fixture_directory("flips");

/** What a case gives: a graph, with its configuration. */
export interface FlipsInputs {
    /** The graph. */
    readonly graph: PutsGraph;
}

/** What a case expects: the graph with its axes flipped, with its configuration. */
export interface FlipsExpected {
    /** The flipped graph. */
    readonly graph: PutsGraph;
}

/** A case of the fixture: its inputs, and the message of the error which TS raises if it must be refused. */
export interface FlipsCase {
    /** The name of the case, and of its file. */
    readonly name: string;
    /** What the case gives. */
    readonly inputs: FlipsInputs;
    /** The message of TS's error, if the case must be refused. */
    readonly error?: string;
}

// The bands of a points or line graph on a linear scale, whose vertical and horizontal bands differ in their data and
// configuration. The low and high diagonal bands differ too, and one diagonal offset is 0.
const BANDS = {
    data: {
        vertical_bands: { low_offset: 1, high_offset: 3 },
        horizontal_bands: { middle_offset: 5 },
        diagonal_bands: { low_offset: -1, middle_offset: 0, high_offset: 2 },
    },
    configuration: {
        x_axis: { title: "X" },
        y_axis: { title: "Y" },
        vertical_bands: { middle: { offset: 2 } },
        horizontal_bands: { low: { offset: 4 } },
        diagonal_bands: { low: { offset: -0.5, line: { style: "DashLine" } }, high: { offset: 1.5 } },
    },
} as const;

/**
 * The cases of the fixture.
 *
 * @returns The cases.
 */
export function flips_cases(): FlipsCase[] {
    return [
        flip_case(
            "points_box",
            new PointsGraph({
                data: {
                    ...BANDS.data,
                    x: { vector: [1, 2, 3], title: "x" },
                    y: { vector: [4, 5, 6], title: "y" },
                    points: { label_directions: ["UpDirection", null, "AwayFromTopLeftDirection"] },
                    selection: { box: { x0: 1, x1: 2, y0: 4, y1: 6 } },
                },
                configuration: BANDS.configuration,
            }),
        ),
        flip_case(
            "points_log_diagonal_bands",
            new PointsGraph({
                data: {
                    x: { vector: [1, 10, 100] },
                    y: { vector: [2, 20, 200] },
                    diagonal_bands: { low_offset: 0.5, high_offset: 4 },
                },
                configuration: {
                    x_axis: { scale: { log_base: "Log10Base" } },
                    y_axis: { scale: { log_base: "Log10Base" } },
                    diagonal_bands: { middle: { offset: 0.25 } },
                },
            }),
        ),
        flip_case(
            "points_polygon",
            new PointsGraph({
                data: {
                    x: { vector: [1, 2, 3] },
                    y: { vector: [4, 5, 6] },
                    points: { label_directions: ["DownLeftDirection", "LeftDirection", "AnyDirection"] },
                    selection: {
                        polygon: [
                            { x: 1, y: 4 },
                            { x: 3, y: 5 },
                            { x: 2, y: 6 },
                        ],
                    },
                },
            }),
        ),
        flip_case(
            "line",
            new LineGraph({
                data: { ...BANDS.data, x: { vector: [1, 2, 3], title: "x" }, y: { vector: [4, 5, 6], title: "y" } },
                configuration: BANDS.configuration,
            }),
        ),
        flip_case(
            "lines",
            new LinesGraph({
                data: {
                    ...BANDS.data,
                    lines: [
                        { x: { vector: [1, 2] }, y: { vector: [3, 4] }, name: "first" },
                        { x: { vector: [5, 6, 7] }, y: { vector: [8, 9, 10] }, name: "second" },
                    ],
                },
                configuration: BANDS.configuration,
            }),
        ),
        flip_case(
            "heatmap",
            new HeatmapGraph({
                data: {
                    entries: {
                        matrix: [
                            [1, 2, 3],
                            [4, 5, 6],
                        ],
                        title: "entries",
                    },
                    cells: {
                        hover_lines: [
                            new MatrixHoverValues({
                                values: [
                                    [0.5, 1.5, 2.5],
                                    [3.5, 4.5, 5.5],
                                ],
                                title: "values",
                            }),
                            new MatrixHoverTexts({
                                texts: [
                                    ["a", "b", "c"],
                                    ["d", "e", "f"],
                                ],
                            }),
                        ],
                    },
                    rows: {
                        entities: { names: ["r1", "r2"] },
                        arrangement: {
                            arrange_by: [
                                [1, 2, 3, 4],
                                [5, 6, 7, 8],
                            ],
                        },
                    },
                    columns: { entities: { names: ["c1", "c2", "c3"] } },
                },
                configuration: { rows: { title: "rows" }, columns: { title: "columns" }, origin: "HeatmapBottomLeft" },
            }),
        ),
        {
            name: "bars",
            inputs: { graph: puts_graph(new BarsGraph({ data: { values: { vector: [1, 2] } } }), true) },
            error: "can't flip the axes of a BarsGraph, which has no axes to flip",
        },
    ];
}

// A case which flips the axes of a graph.
function flip_case(name: string, graph: SchemaTypes["Graph"]): FlipsCase {
    return { name, inputs: { graph: puts_graph(graph, true) } };
}

/**
 * The content of the file of a case: its inputs, and what it expects, or `error: "invalid"`.
 *
 * @param flips_case The case.
 * @returns The content of its file.
 */
export function flips_file(flips_case: FlipsCase): FixtureFile<FlipsInputs, FlipsExpected> {
    if (flips_case.error !== undefined) {
        return { inputs: flips_case.inputs, error: "invalid" };
    }
    return { inputs: flips_case.inputs, expected: flips_result(flips_case.inputs) };
}

/**
 * Run a case: make its graph, and return it with its axes flipped.
 *
 * @param inputs The inputs of the case.
 * @returns The flipped graph.
 */
export function flips_result(inputs: FlipsInputs): FlipsExpected {
    return { graph: puts_graph(read_puts_graph(inputs.graph).flip_axes(), true) };
}
