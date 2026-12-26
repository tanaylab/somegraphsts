// The cases of the wrapper shape's fixture, which every language's graph objects pass. Each case gives a graph, with
// its configuration, the function to call, and its arguments. It expects the fields of the result, or the name of the
// saved file, or both for a show. A case which must be refused has `"error": "invalid"` in its file.

import "./plotly_globals.ts";
import "./text_measurer.ts";
// The package sets the graph operations, which a graph's compile calls.
import "../src/index.ts";

import { is_html_format, refuse_html_size } from "../src/render/rendering.ts";
import {
    claim_file_name,
    forget_saved_file_names,
    picked_format,
    saved_file_name,
    set_figure_defaults,
} from "../src/render/saves.ts";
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
 * What a case gives: the function, the graph with its configuration, the format of a render, a show or a save, and the
 * size, if the call gives one. A show or a save may give a base path, and the default format which
 * `set_figure_defaults` sets first. A show gives its directory, or the default directory which `set_figure_defaults`
 * sets first, so no case depends on whether it runs in a notebook.
 */
export interface WrapperShapeInputs {
    /** The function: a graph's `compile`, `render`, `show` or `save`. */
    readonly function: "compile" | "render" | "show" | "save";
    /** The graph. */
    readonly graph: PutsGraph;
    /** The format of a render, a show or a save. A show or a save without it uses the default format. */
    readonly format?: DrawingFormat;
    /** The size of the call. Without it, the call gives no size. */
    readonly size?: WrapperShapeSize;
    /** The base path of a show or a save. Without it, the call gives no base path. */
    readonly base_path?: string;
    /**
     * The default format which `set_figure_defaults` sets before a show or a save. Without it, the default stays a PNG.
     */
    readonly default_format?: DrawingFormat;
    /** The directory of a show, which saves nothing if it is `null`. Without it, the show gives no directory. */
    readonly directory?: string | null;
    /** The default directory which `set_figure_defaults` sets before a show which gives no directory. */
    readonly default_directory?: string | null;
    /** Whether the case shows or saves the graph a second time, which must be refused if it saves the same file. */
    readonly is_saved_twice?: boolean;
}

/**
 * What a case expects: the fields of a compile's figure or a render's drawing, the file of a save, or the fields of a
 * show's drawing and its file.
 */
export type WrapperShapeExpected = WrapperShapeFields | WrapperShapeFile | WrapperShapeShown;

/**
 * The fields of a compile's figure or a render's drawing: the kind of the graph and the size of the whole figure, and
 * for a render, the format of its drawing and the type of its content.
 */
export interface WrapperShapeFields {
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

/** The file of a save: its name, which is the base path plus the suffix of the format. */
export interface WrapperShapeFile {
    /** The name of the file. */
    readonly file_name: string;
}

/**
 * What a show gives: the fields of the drawing which it returns, and the name of the file which it saves in the
 * directory, or `null` if the directory is `null` and it saves nothing. A show displays nothing. A notebook displays a
 * drawing only when it is the value of a cell.
 */
export interface WrapperShapeShown extends WrapperShapeFields {
    /** The name of the saved file, or `null` if nothing is saved. */
    readonly file_name: string | null;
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
        show_case("show.no_directory", points, { directory: null }),
        show_case("show.directory", points, { directory: "." }),
        show_case("show.svg_base_path", points, { format: "SvgFormat", directory: ".", base_path: "umap" }),
        show_case("show.base_path_without_directory", points, { directory: null, base_path: "umap" }),
        show_case("show.default_directory", points, { default_directory: "." }),
        show_case("show.null_default_directory", points, { default_directory: null }),
        show_case("show.directory_over_default_directory", points, { directory: null, default_directory: "." }),
        show_case("show.default_format", points, { directory: null, default_format: "SvgFormat" }),
        show_case("show.width", points, { directory: null, size: { width: 800, height: null } }),
        show_case("show.html", points, { format: "HtmlFormat", directory: "." }),
        show_case("show.twice_without_directory", points, { directory: null, is_saved_twice: true }),
        {
            ...show_case("show.twice", points, { directory: ".", is_saved_twice: true }),
            error:
                "the file was already saved by another call: points.png\n" +
                "(pass another base_path to save another file)",
        },
        {
            ...show_case("show.width_of_configured_size", sized_points, {
                directory: null,
                size: { width: 800, height: null },
            }),
            error: "can't specify the width of the size: 800\nfor graph.configuration.figure.size.width: 600",
        },
        save_case("save.default", points, {}),
        save_case("save.svg", points, { format: "SvgFormat" }),
        save_case("save.base_path", points, { format: "PdfFormat", base_path: "umap" }),
        save_case("save.width", points, { size: { width: 800, height: null } }),
        save_case("save.default_format", points, { default_format: "SvgFormat" }),
        save_case("save.format_over_default_format", points, { format: "PngFormat", default_format: "SvgFormat" }),
        save_case("save.standalone_html_heatmap", heatmap, { format: "StandaloneHtmlFormat" }),
        {
            ...save_case("save.width_of_configured_size", sized_points, { size: { width: 800, height: null } }),
            error: "can't specify the width of the size: 800\nfor graph.configuration.figure.size.width: 600",
        },
        {
            ...save_case("save.base_path_with_suffix", points, { base_path: "points.png" }),
            error: "the base path ends with the suffix of a format (.png): points.png",
        },
        {
            ...save_case("save.twice", points, { is_saved_twice: true }),
            error:
                "the file was already saved by another call: points.png\n" +
                "(pass another base_path to save another file)",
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

// A case which shows a graph, with the options of the call and the defaults, if it gives them.
function show_case(
    name: string,
    graph: SchemaTypes["Graph"],
    options: Omit<WrapperShapeInputs, "function" | "graph">,
): WrapperShapeCase {
    return { name, inputs: { function: "show", graph: puts_graph(graph, true), ...options } };
}

// A case which saves a graph, with the options of the call and the default format, if it gives them.
function save_case(
    name: string,
    graph: SchemaTypes["Graph"],
    options: Omit<WrapperShapeInputs, "function" | "graph">,
): WrapperShapeCase {
    return { name, inputs: { function: "save", graph: puts_graph(graph, true), ...options } };
}

/**
 * The content of the file of a case: its inputs, and what it expects, or `error: "invalid"`.
 *
 * @param wrapper_shape_case The case.
 * @returns The content of its file.
 */
export async function wrapper_shape_file(
    wrapper_shape_case: WrapperShapeCase,
): Promise<FixtureFile<WrapperShapeInputs, WrapperShapeExpected>> {
    if (wrapper_shape_case.error !== undefined) {
        return { inputs: wrapper_shape_case.inputs, error: "invalid" };
    }
    return { inputs: wrapper_shape_case.inputs, expected: await wrapper_shape_result(wrapper_shape_case.inputs) };
}

/**
 * Run a case: make its graph, call its function, and return the fields of the result. A static render and a save need
 * a browser. So the fields of a render are derived from the graph's compile and the format, and the file of a save
 * from its format and its base path. Tests of `browser_tests/small_page.spec.ts` check that TS's render and save give
 * them. TS's show draws in a page, and a page can't name a directory, so the result of a show is derived as the
 * wrappers' show gives it: the fields of its render, and the file of its save if its directory isn't `null`.
 *
 * @param inputs The inputs of the case.
 * @returns The kind of the graph of the result and the size of the whole figure, and for a render, the format of its
 * drawing and the type of its content. Or the file of a save. Or both for a show.
 * @throws {InvalidGraphError} If TS refuses the call.
 */
export async function wrapper_shape_result(inputs: WrapperShapeInputs): Promise<WrapperShapeExpected> {
    const graph = read_puts_graph(inputs.graph);
    switch (inputs.function) {
        case "compile": {
            const graph_figure = await graph.compile(inputs.size === undefined ? {} : { size: inputs.size });
            const { width, height } = graph_figure.sizes.figure;
            return { graph_kind: graph_figure.graph_kind, figure_size: { width, height } };
        }
        case "render": {
            const { format } = inputs;
            if (format === undefined) {
                throw new Error("a render case without a format");
            }
            return await render_fields(graph, format, inputs.size);
        }
        case "show":
            return await shown_drawing(graph, inputs);
        case "save":
            return await saved_file(graph, inputs);
    }
}

// The drawing of a show of a graph and its file, in a fresh state, as `saved_file` makes it. The show's directory is
// the case's, or else the case's default directory. A case gives one of them, so it doesn't depend on whether it runs
// in a notebook.
async function shown_drawing(graph: SchemaTypes["Graph"], inputs: WrapperShapeInputs): Promise<WrapperShapeShown> {
    const directory = inputs.directory === undefined ? inputs.default_directory : inputs.directory;
    if (directory === undefined) {
        throw new Error("a show case without a directory or a default directory");
    }
    forget_saved_file_names();
    try {
        if (inputs.default_format !== undefined) {
            set_figure_defaults({ format: inputs.default_format });
        }
        const format = picked_format(inputs.format);
        const fields = await render_fields(graph, format, inputs.size);
        if (directory === null) {
            return { ...fields, file_name: null };
        }
        const file_name = saved_file_name(
            graph.kind,
            format,
            inputs.base_path === undefined ? {} : { base_path: inputs.base_path },
        );
        claim_file_name(file_name);
        if (inputs.is_saved_twice === true) {
            claim_file_name(file_name);
        }
        return { ...fields, file_name };
    } finally {
        forget_saved_file_names();
        set_figure_defaults({ format: "PngFormat" });
    }
}

// The fields of the drawing of a render of a graph in a format, with the size of the call if it gives one.
async function render_fields(
    graph: SchemaTypes["Graph"],
    format: DrawingFormat,
    size: WrapperShapeSize | undefined,
): Promise<WrapperShapeFields> {
    const content_type = format === "PngFormat" || format === "PdfFormat" ? "bytes" : "text";
    if (is_html_format(format)) {
        refuse_html_size(size ?? {});
        return { graph_kind: graph.kind, figure_size: null, format, content_type };
    }
    const graph_figure = await graph.compile(size === undefined ? {} : { size });
    const { width, height } = graph_figure.sizes.figure;
    return { graph_kind: graph_figure.graph_kind, figure_size: { width, height }, format, content_type };
}

// The file of a save of a graph, in a fresh state: no file was saved, and the default format is the case's, if it gives
// one. The size is refused as a render refuses it.
async function saved_file(graph: SchemaTypes["Graph"], inputs: WrapperShapeInputs): Promise<WrapperShapeFile> {
    forget_saved_file_names();
    try {
        if (inputs.default_format !== undefined) {
            set_figure_defaults({ format: inputs.default_format });
        }
        const format = picked_format(inputs.format);
        const file_name = saved_file_name(
            graph.kind,
            format,
            inputs.base_path === undefined ? {} : { base_path: inputs.base_path },
        );
        await render_fields(graph, format, inputs.size);
        claim_file_name(file_name);
        if (inputs.is_saved_twice === true) {
            claim_file_name(file_name);
        }
        return { file_name };
    } finally {
        forget_saved_file_names();
        set_figure_defaults({ format: "PngFormat" });
    }
}
