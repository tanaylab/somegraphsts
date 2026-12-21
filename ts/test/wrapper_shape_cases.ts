// The cases of the wrapper shape's fixture, which every language's graph objects pass. Each case gives a graph, with
// its configuration, the function to call, and its arguments. It expects the fields of the result. A case which must be
// refused has `"error": true` in its file.

import "./plotly_globals.ts";
import "./text_measurer.ts";
// The package sets the renderer, which a graph's compile calls.
import "../src/index.ts";

import { HeatmapGraph, PointsGraph, type SchemaTypes } from "../src/schema/types.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";
import { puts_graph, type PutsGraph, read_puts_graph } from "./puts_and_copies_cases.ts";

/** The directory of the wrapper shape's fixture. */
export const WRAPPER_SHAPE_FIXTURE = fixture_directory("wrapper_shape");

/** A size of a call: a width and a height in pixels, each `null` if it isn't given. */
export interface WrapperShapeSize {
    /** The width, if given. */
    readonly width: number | null;
    /** The height, if given. */
    readonly height: number | null;
}

/** What a case gives: the function, the graph with its configuration, and the size, if the call gives one. */
export interface WrapperShapeInputs {
    /** The function: a graph's `compile`. */
    readonly function: "compile";
    /** The graph. */
    readonly graph: PutsGraph;
    /** The size of the call. Without it, the call gives no size. */
    readonly size?: WrapperShapeSize;
}

/** What a case expects: the kind of the graph of the result, and the size of the whole figure. */
export interface WrapperShapeExpected {
    /** The kind of the graph. */
    readonly graph_kind: string;
    /** The width and the height of the whole figure, in pixels. */
    readonly figure_size: { readonly width: number; readonly height: number };
}

/** A case of the fixture: its inputs, and the message of the error which TS raises if it must be refused. */
export interface WrapperShapeCase {
    /** The name of the case, and of its file. */
    readonly name: string;
    /** What the case gives. */
    readonly inputs: WrapperShapeInputs;
    /** The message of TS's error, if the case must be refused. */
    readonly error?: string;
}

// A small points graph, whose figure needn't grow to fit it.
const POINTS_DATA = { x: { vector: [1, 2, 3] }, y: { vector: [4, 5, 6] } } as const;

/**
 * The cases of the fixture.
 *
 * @returns The cases.
 */
export function wrapper_shape_cases(): WrapperShapeCase[] {
    const points = new PointsGraph({ data: POINTS_DATA });
    const sized_points = new PointsGraph({
        data: POINTS_DATA,
        configuration: { figure: { size: { width: 600, height: 400 } } },
    });
    const data_sized_points = new PointsGraph({
        data: POINTS_DATA,
        configuration: { figure: { data_size: { height: 300 } } },
    });
    const heatmap = new HeatmapGraph({
        data: {
            entries: {
                matrix: [
                    [1, 2],
                    [3, 4],
                    [5, 6],
                ],
            },
        },
    });
    return [
        compile_case("compile.default", points),
        compile_case("compile.width", points, { width: 800, height: null }),
        compile_case("compile.height", points, { width: null, height: 500 }),
        compile_case("compile.width_and_height", points, { width: 800, height: 500 }),
        compile_case("compile.configured_size", sized_points),
        {
            ...compile_case("compile.width_of_configured_size", sized_points, { width: 800, height: null }),
            error: "can't specify the width of the size: 800\nfor graph.configuration.figure.size.width: 600",
        },
        {
            ...compile_case("compile.height_of_configured_data_size", data_sized_points, { width: null, height: 500 }),
            error: "can't specify the height of the size: 500\nfor graph.configuration.figure.data_size.height: 300",
        },
        compile_case("compile.heatmap", heatmap),
    ];
}

// A case which compiles a graph, with the size of the call if it gives one.
function compile_case(name: string, graph: SchemaTypes["Graph"], size?: WrapperShapeSize): WrapperShapeCase {
    const inputs: WrapperShapeInputs = { function: "compile", graph: puts_graph(graph, true) };
    return { name, inputs: size === undefined ? inputs : { ...inputs, size } };
}

/**
 * The content of the file of a case: its inputs, and what it expects, or `error: true`.
 *
 * @param wrapper_shape_case The case.
 * @returns The content of its file.
 */
export async function wrapper_shape_file(
    wrapper_shape_case: WrapperShapeCase,
): Promise<FixtureFile<WrapperShapeInputs, WrapperShapeExpected>> {
    if (wrapper_shape_case.error !== undefined) {
        return { inputs: wrapper_shape_case.inputs, error: true };
    }
    return { inputs: wrapper_shape_case.inputs, expected: await wrapper_shape_result(wrapper_shape_case.inputs) };
}

/**
 * Run a case: make its graph, call its function, and return the fields of the result.
 *
 * @param inputs The inputs of the case.
 * @returns The kind of the graph of the result, and the size of the whole figure.
 */
export async function wrapper_shape_result(inputs: WrapperShapeInputs): Promise<WrapperShapeExpected> {
    const graph = read_puts_graph(inputs.graph);
    const graph_figure = await graph.compile(inputs.size === undefined ? {} : { size: inputs.size });
    const { width, height } = graph_figure.sizes.figure;
    return { graph_kind: graph_figure.graph_kind, figure_size: { width, height } };
}
