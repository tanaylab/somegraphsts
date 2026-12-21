// The cases of the wrapper shape's fixture, which every language's graph objects pass. Each case gives a graph, with
// its configuration, the function to call, and its arguments. It expects the fields of the result. A case which must be
// refused has `"error": true` in its file.

import "./plotly_globals.ts";
import "./text_measurer.ts";
// The package sets the renderer, which a graph's compile calls.
import "../src/index.ts";

import { is_html_format, refuse_html_size } from "../src/render/rendering.ts";
import { type DrawingFormat, HeatmapGraph, PointsGraph, type SchemaTypes } from "../src/schema/types.ts";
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

/**
 * What a case gives: the function, the graph with its configuration, the format of a render, and the size, if the call
 * gives one.
 */
export interface WrapperShapeInputs {
    /** The function: a graph's `compile` or `render`. */
    readonly function: "compile" | "render";
    /** The graph. */
    readonly graph: PutsGraph;
    /** The format of a render. */
    readonly format?: DrawingFormat;
    /** The size of the call. Without it, the call gives no size. */
    readonly size?: WrapperShapeSize;
}

/**
 * What a case expects: the kind of the graph of the result and the size of the whole figure, and for a render, the
 * format of its drawing and the type of its content.
 */
export interface WrapperShapeExpected {
    /** The kind of the graph. */
    readonly graph_kind: string;
    /**
     * The width and the height of the whole figure, in pixels. It is `null` for an HTML page, which lays out the graph
     * at each size it is shown at.
     */
    readonly figure_size: { readonly width: number; readonly height: number } | null;
    /** The format of a render's drawing. */
    readonly format?: DrawingFormat;
    /** The type of the content of a render's drawing: bytes for a PNG or a PDF, text for the other formats. */
    readonly content_type?: "bytes" | "text";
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
        render_case("render.png", points, "PngFormat"),
        render_case("render.svg_width", points, "SvgFormat", { width: 800, height: null }),
        render_case("render.pdf_configured_size", sized_points, "PdfFormat"),
        render_case("render.html", points, "HtmlFormat"),
        render_case("render.standalone_html_heatmap", heatmap, "StandaloneHtmlFormat"),
        {
            ...render_case("render.width_of_configured_size", sized_points, "PngFormat", { width: 800, height: null }),
            error: "can't specify the width of the size: 800\nfor graph.configuration.figure.size.width: 600",
        },
        {
            ...render_case("render.html_height", points, "HtmlFormat", { width: null, height: 300 }),
            error:
                "can't specify the height of the size of an HTML render: 300\n" +
                "(the page lays out the graph at each size it is shown at)",
        },
    ];
}

// A case which compiles a graph, with the size of the call if it gives one.
function compile_case(name: string, graph: SchemaTypes["Graph"], size?: WrapperShapeSize): WrapperShapeCase {
    const inputs: WrapperShapeInputs = { function: "compile", graph: puts_graph(graph, true) };
    return { name, inputs: size === undefined ? inputs : { ...inputs, size } };
}

// A case which renders a graph in a format, with the size of the call if it gives one.
function render_case(
    name: string,
    graph: SchemaTypes["Graph"],
    format: DrawingFormat,
    size?: WrapperShapeSize,
): WrapperShapeCase {
    const inputs: WrapperShapeInputs = { function: "render", graph: puts_graph(graph, true), format };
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
 * Run a case: make its graph, call its function, and return the fields of the result. A static render needs a
 * browser, so the fields of a render are derived from the graph's compile and the format. A test of
 * `browser_tests/small_page.spec.ts` checks that TS's render gives them.
 *
 * @param inputs The inputs of the case.
 * @returns The kind of the graph of the result and the size of the whole figure, and for a render, the format of its
 * drawing and the type of its content.
 * @throws {InvalidGraphError} If TS refuses the call.
 */
export async function wrapper_shape_result(inputs: WrapperShapeInputs): Promise<WrapperShapeExpected> {
    const graph = read_puts_graph(inputs.graph);
    const size_options = inputs.size === undefined ? {} : { size: inputs.size };
    if (inputs.function === "compile") {
        const graph_figure = await graph.compile(size_options);
        const { width, height } = graph_figure.sizes.figure;
        return { graph_kind: graph_figure.graph_kind, figure_size: { width, height } };
    }
    const { format } = inputs;
    if (format === undefined) {
        throw new Error("a render case without a format");
    }
    const content_type = format === "PngFormat" || format === "PdfFormat" ? "bytes" : "text";
    if (is_html_format(format)) {
        refuse_html_size(inputs.size ?? {});
        return { graph_kind: graph.kind, figure_size: null, format, content_type };
    }
    const graph_figure = await graph.compile(size_options);
    const { width, height } = graph_figure.sizes.figure;
    return { graph_kind: graph_figure.graph_kind, figure_size: { width, height }, format, content_type };
}
