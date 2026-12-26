// The export entry: the calls which a driver makes in the export page (`somegraphs.export.html`), in a headless
// browser, to validate a graph, to compile it, to render it as a static drawing, and to place a heatmap graph (see the
// usage page). It is a classic script of its own, which defines the global `SomeGraphsExport`. It uses the renderer
// through the bundle's global `SomeGraphs`, which the page loads before it. So users' pages never hold it. The page
// also loads the subsetter code before it, and the bundle loads the PDF code when the page first makes a PDF.

import type * as SomeGraphsModule from "../index.ts";
import type { StaticFormat } from "./drawings.ts";

declare global {
    // The bundle, which the page loads before this.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
    var SomeGraphs: typeof SomeGraphsModule;
    // The calls of the export page, which this defines.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- a global, named as the bundle's.
    var SomeGraphsExport: ExportCalls;
}

/** The kinds of the errors of a call (see {@link ExportError}). */
type ExportErrorKind = "invalid_graph" | "font_load" | "internal";

/**
 * The reply of a call which failed. A call never throws: its reply is its result, or this. The `kind` says which error
 * the wrapper raises: `invalid_graph` for an {@link SomeGraphsModule.InvalidGraphError}, `font_load` for a
 * {@link SomeGraphsModule.FontLoadError}, and `internal` for any other error. The message of an `internal` error holds
 * its JS stack.
 */
interface ExportError {
    readonly error: { readonly kind: ExportErrorKind; readonly message: string };
}

/**
 * The reply of a compile: the JSON text of the figure, with each typed array written as Plotly's
 * `{"dtype": ..., "bdata": <base64>}` (and the rows of a matrix as one, with its `"shape"`), and the text of the page
 * message of its sizes (see `page_message`). The figure's `layout.meta.some_graphs_fonts` lists the fonts which it
 * bundles and uses, with the fields of a `BundledFont`, so rendering it loads them.
 */
interface CompileReply {
    readonly figure: string;
    readonly sizes: string;
}

/**
 * The reply of a render of a graph: the drawing's format and content, and the text of the page message of its sizes.
 * The content of a PNG or a PDF is its bytes in base64. The content of an SVG is its text. A PNG and an SVG hold where
 * the graph's data is drawn (the `used_data` of its sizes), as SomeGraphs.jl's images do.
 */
interface RenderGraphReply {
    readonly format: StaticFormat;
    readonly content: string;
    readonly sizes: string;
}

/** The reply of a render of a figure: the drawing's format and content, as for {@link RenderGraphReply}. */
interface RenderFigureReply {
    readonly format: StaticFormat;
    readonly content: string;
}

/**
 * The reply of a placement of a heatmap graph: the text of the page message of the placement of its rows and its
 * columns (a `HeatmapGraphPlacement`), whose orders are 0-based.
 */
interface PlaceHeatmapReply {
    readonly placement: string;
}

/** The reply of a validation of a valid graph: an empty object. */
type ValidateReply = Record<string, never>;

/**
 * The calls of the export page. A call carries only the URLs of the fonts which a graph or a figure bundles, never
 * their bytes: the page loads each font from its URL, once in its life. It replaces a face whose font changed (see
 * `load_fonts`).
 */
interface ExportCalls {
    /**
     * Validate a graph, as a graph's `validate` does: the values it holds, then its data against its configuration. It
     * lays nothing out, and loads no font.
     *
     * @param graph_message The page message of the graph (see `page_message`), parsed.
     */
    validate(graph_message: unknown): Promise<ValidateReply | ExportError>;
    /**
     * Compile a graph to its figure, with its sizes. The graph's fonts are loaded first, and a heatmap graph is placed.
     *
     * @param graph_message The page message of the graph (see `page_message`), parsed.
     * @param size The size of the figure's free dimensions, as a graph's `compile` takes it. A length which is `null`
     * or left out is Plotly's default.
     */
    compile(graph_message: unknown, size: SomeGraphsModule.MaybePixelSizeOptions): Promise<CompileReply | ExportError>;
    /**
     * Render a graph as a static drawing, as a graph's `render` does: as a page shows it, at the size of the figure's
     * free dimensions, as Plotly exports it.
     *
     * @param graph_message The page message of the graph, parsed.
     * @param format The drawing's format, which must be a static one.
     * @param size The size of the figure's free dimensions, as for {@link ExportCalls.compile}.
     */
    render_graph(
        graph_message: unknown,
        format: SomeGraphsModule.DrawingFormat,
        size: SomeGraphsModule.MaybePixelSizeOptions,
    ): Promise<RenderGraphReply | ExportError>;
    /**
     * Render a figure which {@link ExportCalls.compile} gave as a static drawing, as a figure's `render` does: at the
     * size of the whole figure (the `figure` of its sizes). The figure's `layout.meta.some_graphs_kind` names the kind
     * of its graph.
     *
     * @param figure The JSON text of the figure.
     * @param format The drawing's format, which must be a static one.
     * @param sizes The text of the page message of the figure's sizes, as the compile gave it.
     */
    render_figure(
        figure: string,
        format: SomeGraphsModule.DrawingFormat,
        sizes: string,
    ): Promise<RenderFigureReply | ExportError>;
    /**
     * Place the rows and the columns of a heatmap graph, as a compile or a render of it does. The page keeps the
     * placements of the sides it placed last, so this reuses the placement of a graph which it just compiled or
     * rendered.
     *
     * @param graph_message The page message of the heatmap graph, parsed.
     */
    place_heatmap(graph_message: unknown): Promise<PlaceHeatmapReply | ExportError>;
}

// The formats of a static drawing.
const STATIC_FORMATS: ReadonlySet<string> = new Set<StaticFormat>(["PngFormat", "SvgFormat", "PdfFormat"]);

// Validate a graph (see `ExportCalls.validate`). The validation awaits nothing, but every call replies by a promise.
function validate(graph_message: unknown): Promise<ValidateReply | ExportError> {
    try {
        message_graph(graph_message).validate();
        return Promise.resolve({});
    } catch (error) {
        return Promise.resolve(export_error(error));
    }
}

// Compile a graph (see `ExportCalls.compile`).
async function compile(
    graph_message: unknown,
    size: SomeGraphsModule.MaybePixelSizeOptions,
): Promise<CompileReply | ExportError> {
    try {
        const graph = message_graph(graph_message);
        await load_replacing_fonts(SomeGraphs.used_fonts(graph));
        const figure = await graph.compile({ size });
        return {
            figure: figure.to_json(),
            sizes: SomeGraphs.page_message(SomeGraphs.to_wire(figure.sizes, { name: "sizes" })),
        };
    } catch (error) {
        return export_error(error);
    }
}

// Render a graph (see `ExportCalls.render_graph`).
async function render_graph(
    graph_message: unknown,
    format: SomeGraphsModule.DrawingFormat,
    size: SomeGraphsModule.MaybePixelSizeOptions,
): Promise<RenderGraphReply | ExportError> {
    try {
        check_format(format);
        const graph = message_graph(graph_message);
        // A graph's `render` loads the fonts too, but it never replaces a face.
        await load_replacing_fonts(SomeGraphs.used_fonts(graph));
        const drawing = await graph.render({ format, size });
        return {
            format,
            content: reply_content(drawing.content),
            sizes: SomeGraphs.page_message(SomeGraphs.to_wire(drawing_sizes(drawing), { name: "sizes" })),
        };
    } catch (error) {
        return export_error(error);
    }
}

// Render a figure (see `ExportCalls.render_figure`).
async function render_figure(
    figure: string,
    format: SomeGraphsModule.DrawingFormat,
    sizes: string,
): Promise<RenderFigureReply | ExportError> {
    try {
        check_format(format);
        const wire = SomeGraphs.page_message_wire(JSON.parse(sizes), { name: "sizes" });
        const graph_sizes = SomeGraphs.from_wire("GraphSizes", wire.json, wire.buffers, { name: "sizes" });
        const parsed = JSON.parse(figure) as SomeGraphsModule.PlotlyFigure;
        const graph_figure = new SomeGraphs.GraphFigure({
            figure: parsed,
            sizes: graph_sizes,
            graph_kind: SomeGraphs.figure_graph_kind(parsed.layout),
        });
        // A figure's `render` loads the fonts too, but it never replaces a face.
        await load_replacing_fonts(SomeGraphs.figure_fonts(parsed.layout));
        const drawing = await graph_figure.render({ format });
        return { format, content: reply_content(drawing.content) };
    } catch (error) {
        return export_error(error);
    }
}

// Place a heatmap graph (see `ExportCalls.place_heatmap`).
async function place_heatmap(graph_message: unknown): Promise<PlaceHeatmapReply | ExportError> {
    try {
        const graph = message_graph(graph_message);
        if (!(graph instanceof SomeGraphs.HeatmapGraph)) {
            throw new Error(`can't place a ${graph.kind}, only a HeatmapGraph`);
        }
        const placement = await SomeGraphs.place_heatmap(graph);
        return { placement: SomeGraphs.page_message(SomeGraphs.to_wire(placement, { name: "placement" })) };
    } catch (error) {
        return export_error(error);
    }
}

// The graph of a parsed page message.
function message_graph(graph_message: unknown): SomeGraphsModule.Graph {
    const wire = SomeGraphs.page_message_wire(graph_message, { name: "graph" });
    return SomeGraphs.from_wire("Graph", wire.json, wire.buffers, { name: "graph" });
}

// Load fonts into the page. The page draws many graphs, so a face whose font changed is replaced.
async function load_replacing_fonts(fonts: readonly SomeGraphsModule.BundledFont[]): Promise<void> {
    await SomeGraphs.load_fonts(fonts, undefined, true);
}

// Fail unless a format is of a static drawing.
function check_format(format: string): asserts format is StaticFormat {
    if (!STATIC_FORMATS.has(format)) {
        throw new Error(`not a format of a static drawing: ${format}`);
    }
}

// The content of a drawing in a reply: the bytes of a PNG or a PDF in base64, or the text of an SVG.
function reply_content(content: Uint8Array | string): string {
    return typeof content === "string" ? content : SomeGraphs.base64(content);
}

// The sizes of a static drawing.
function drawing_sizes(drawing: SomeGraphsModule.Drawing): SomeGraphsModule.GraphSizes {
    if (drawing.sizes === null) {
        throw new Error(`a drawing of ${drawing.format} has no sizes`); // UNTESTED
    }
    return drawing.sizes;
}

// The reply of a call which failed with an error.
function export_error(error: unknown): ExportError {
    if (error instanceof SomeGraphs.InvalidGraphError) {
        return { error: { kind: "invalid_graph", message: error.message } };
    }
    if (error instanceof SomeGraphs.FontLoadError) {
        return { error: { kind: "font_load", message: error.message } };
    }
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    return { error: { kind: "internal", message } };
}

globalThis.SomeGraphsExport = { validate, compile, render_graph, render_figure, place_heatmap };

// The types of the calls, for the test page's script.
export type {
    CompileReply,
    ExportError,
    PlaceHeatmapReply,
    RenderFigureReply,
    RenderGraphReply,
    StaticFormat,
    ValidateReply,
};
