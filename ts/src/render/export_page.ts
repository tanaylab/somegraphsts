// The export entry: the calls which a driver makes in the export page (`somegraphs.export.html`), in a headless
// browser, to compile a graph and to render it as a static drawing (see the usage page). It is a classic script of its
// own, which defines the global `SomeGraphsExport`. It uses the renderer through the bundle's global `SomeGraphs`,
// which the page loads before it. So users' pages never hold it.

import type * as SomeGraphsModule from "../index.ts";
import type { PlotlyFigure } from "./common.ts";

declare global {
    // The bundle, which the page loads before this.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the bundle's global.
    var SomeGraphs: typeof SomeGraphsModule;
    // The calls of the export page, which this defines.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- a global, named as the bundle's.
    var SomeGraphsExport: ExportCalls;
}

/**
 * The formats of a static drawing. Plotly makes a PNG or an SVG. A PDF takes 2 steps: the call shows the SVG alone in
 * the page, with a printed page of the figure's size, and then the driver prints the page.
 */
type DrawingFormat = "png" | "svg" | "pdf";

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
 * The content of a PNG is its bytes in base64. The content of an SVG is its text. A PNG and an SVG hold where the
 * graph's data is drawn (the `used_data` of its sizes), as SomeGraphs.jl's images do. The content of a PDF is empty:
 * the page shows the drawing, and the driver prints the page.
 */
interface RenderGraphReply {
    readonly format: DrawingFormat;
    readonly content: string;
    readonly sizes: string;
}

/** The reply of a render of a figure: the drawing's format and content, as for {@link RenderGraphReply}. */
interface RenderFigureReply {
    readonly format: DrawingFormat;
    readonly content: string;
}

/** The size of a figure in pixels, as the calls take it. */
interface CallSize {
    readonly width: number;
    readonly height: number;
}

/**
 * The calls of the export page. A call carries only the URLs of the fonts which a graph or a figure bundles, never
 * their bytes: the page loads each font from its URL, once in its life. It replaces a face whose font changed (see
 * `load_fonts`).
 */
interface ExportCalls {
    /**
     * Compile a graph to its figure, with its sizes. The graph's fonts are loaded first, and a heatmap graph is placed.
     *
     * @param graph_message The page message of the graph (see `page_message`), parsed.
     * @param size The size of the figure's free dimensions.
     */
    compile(graph_message: unknown, size: CallSize): Promise<CompileReply | ExportError>;
    /**
     * Render a graph as a static drawing, as a page shows it: drawn by `show_graph` in the page's graph element, at
     * the size of the figure's free dimensions, then exported by Plotly.
     *
     * @param graph_message The page message of the graph, parsed.
     * @param format The drawing's format.
     * @param size The size of the figure's free dimensions.
     */
    render_graph(
        graph_message: unknown,
        format: DrawingFormat,
        size: CallSize,
    ): Promise<RenderGraphReply | ExportError>;
    /**
     * Render a figure which {@link ExportCalls.compile} gave as a static drawing, at the size of the whole figure (the
     * `figure` of its sizes).
     *
     * @param figure The JSON text of the figure.
     * @param format The drawing's format.
     * @param sizes The text of the page message of the figure's sizes, as the compile gave it.
     */
    render_figure(figure: string, format: DrawingFormat, sizes: string): Promise<RenderFigureReply | ExportError>;
}

// A figure as Plotly's `toImage` takes it, or the element in which it is drawn.
type ExportedFigure = HTMLElement | { readonly data: unknown; readonly layout: unknown };

// The part of plotly.js which the calls use.
interface PlotlyExporter {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    toImage(
        figure_or_element: ExportedFigure,
        options: { readonly format: "svg"; readonly width: number; readonly height: number },
    ): Promise<string>;
}

// The dtype of each typed array, as Plotly names it in a figure.
const PLOTLY_DTYPES: ReadonlyMap<unknown, string> = new Map<unknown, string>([
    [Float32Array, "f4"],
    [Float64Array, "f8"],
    [Int8Array, "i1"],
    [Uint8Array, "u1"],
    [Int16Array, "i2"],
    [Uint16Array, "u2"],
    [Int32Array, "i4"],
    [Uint32Array, "u4"],
]);

// The formats of a static drawing.
const DRAWING_FORMATS: ReadonlySet<string> = new Set<DrawingFormat>(["png", "svg", "pdf"]);

// The start of the data URL of an SVG which Plotly's `toImage` gives.
const SVG_DATA_URL_PREFIX = "data:image/svg+xml,";

// The start of the data URL of a PNG which a canvas gives.
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

// The XML namespace of SVG.
const SVG_XML_NAMESPACE = "http://www.w3.org/2000/svg";

// The XML namespace of the attributes which say where the data is drawn in an SVG, as SomeGraphs.jl names it.
const SOME_GRAPHS_XML_NAMESPACE = "https://github.com/tanaylab/SomeGraphs.jl";

// The length of the signature and of the header (`IHDR`) chunk which start every PNG.
const PNG_HEADER_LENGTH = 8 + 4 + 4 + 13 + 4;

// The key of a compiled figure's `layout.meta` which holds the fonts it bundles and uses.
const FONTS_META_KEY = "some_graphs_fonts";

// The element of the page in which a graph is drawn.
const GRAPH_ELEMENT_ID = "somegraphs-graph";

// The image of the page which shows a drawing alone, for printing it to a PDF.
const DRAWING_ELEMENT_ID = "somegraphs-drawing";

// The style of the page which holds the size of its printed page.
const PAGE_SIZE_ELEMENT_ID = "somegraphs-page-size";

// Compile a graph (see `ExportCalls.compile`).
async function compile(graph_message: unknown, size: CallSize): Promise<CompileReply | ExportError> {
    try {
        const graph = message_graph(graph_message);
        const fonts = SomeGraphs.used_fonts(graph);
        await load_replacing_fonts(fonts);
        const options: SomeGraphsModule.GraphToFigureOptions = { size: pixel_size(size) };
        if (graph instanceof SomeGraphs.HeatmapGraph) {
            options.placement = await SomeGraphs.place_heatmap(graph);
        }
        const { figure, sizes } = SomeGraphs.graph_to_figure(graph, options);
        return {
            figure: figure_json(with_fonts(figure, fonts)),
            sizes: SomeGraphs.page_message(SomeGraphs.to_wire(sizes, "sizes")),
        };
    } catch (error) {
        return export_error(error);
    }
}

// Render a graph (see `ExportCalls.render_graph`).
async function render_graph(
    graph_message: unknown,
    format: DrawingFormat,
    size: CallSize,
): Promise<RenderGraphReply | ExportError> {
    try {
        check_format(format);
        show_graph_element();
        const graph = message_graph(graph_message);
        const element = page_element(GRAPH_ELEMENT_ID, HTMLElement);
        element.style.width = `${String(size.width)}px`;
        element.style.height = `${String(size.height)}px`;
        // `show_graph` loads the fonts too, but it never replaces a face.
        const fonts = SomeGraphs.used_fonts(graph);
        await load_replacing_fonts(fonts);
        const shown = await SomeGraphs.show_graph(element, graph);
        let sizes: SomeGraphsModule.GraphSizes;
        let svg: string;
        try {
            sizes = shown.sizes;
            svg = await exported_svg(element, sizes.figure);
        } finally {
            shown.close();
        }
        const content = await drawing_content(svg, format, sizes, fonts);
        return { format, content, sizes: SomeGraphs.page_message(SomeGraphs.to_wire(sizes, "sizes")) };
    } catch (error) {
        return export_error(error);
    }
}

// Render a figure (see `ExportCalls.render_figure`).
async function render_figure(
    figure: string,
    format: DrawingFormat,
    sizes: string,
): Promise<RenderFigureReply | ExportError> {
    try {
        check_format(format);
        show_graph_element();
        const wire = SomeGraphs.page_message_wire(JSON.parse(sizes), "sizes");
        const graph_sizes = SomeGraphs.from_wire("GraphSizes", wire.json, wire.buffers, "sizes");
        const parsed = JSON.parse(figure) as { readonly data: unknown; readonly layout: unknown };
        const fonts = figure_fonts(parsed.layout);
        await load_replacing_fonts(fonts);
        const svg = await exported_svg(parsed, graph_sizes.figure);
        return { format, content: await drawing_content(svg, format, graph_sizes, fonts) };
    } catch (error) {
        return export_error(error);
    }
}

// The graph of a parsed page message.
function message_graph(graph_message: unknown): SomeGraphsModule.Graph {
    const wire = SomeGraphs.page_message_wire(graph_message, "graph");
    return SomeGraphs.from_wire("Graph", wire.json, wire.buffers, "graph");
}

// A size of the calls as a pixel size.
function pixel_size(size: CallSize): SomeGraphsModule.PixelSize {
    return new SomeGraphs.PixelSize({ width: size.width, height: size.height });
}

// Load fonts into the page. The page draws many graphs, so a face whose font changed is replaced.
async function load_replacing_fonts(fonts: readonly SomeGraphsModule.BundledFont[]): Promise<void> {
    await SomeGraphs.load_fonts(fonts, undefined, true);
}

// A figure whose layout's `meta` holds the fonts which it bundles and uses, so rendering it loads them.
function with_fonts(figure: PlotlyFigure, fonts: readonly SomeGraphsModule.BundledFont[]): PlotlyFigure {
    const meta = { ...(figure.layout["meta"] as Record<string, unknown> | undefined) };
    meta[FONTS_META_KEY] = fonts.map((font) => ({
        family: font.family,
        url: font.url,
        integrity: font.integrity,
        is_bold: font.is_bold,
        is_italic: font.is_italic,
    }));
    return { ...figure, layout: { ...figure.layout, meta } };
}

// The fonts of a figure's layout, as `with_fonts` writes them (none if it has none).
function figure_fonts(layout: unknown): SomeGraphsModule.BundledFont[] {
    const meta = (layout as { readonly meta?: Record<string, unknown> } | null)?.meta;
    const fonts = meta?.[FONTS_META_KEY];
    if (fonts === undefined) {
        return [];
    }
    if (!Array.isArray(fonts)) {
        throw new Error(`the figure's layout.meta.${FONTS_META_KEY} isn't an array`);
    }
    return fonts.map((font) => new SomeGraphs.BundledFont(font as SomeGraphsModule.BundledFontOptions));
}

// Fail unless a format is of a static drawing.
function check_format(format: string): void {
    if (!DRAWING_FORMATS.has(format)) {
        throw new Error(`not a format of a static drawing: ${format}`);
    }
}

// An element of the page, of a class.
function page_element<T extends HTMLElement>(id: string, element_class: new () => T): T {
    const element = document.getElementById(id);
    if (!(element instanceof element_class)) {
        throw new Error(`the export page has no ${element_class.name} #${id}`);
    }
    return element;
}

// Show the page's graph element, rather than a drawing alone (see `show_drawing_alone`).
function show_graph_element(): void {
    page_element(PAGE_SIZE_ELEMENT_ID, HTMLStyleElement).textContent = "";
    const drawing = page_element(DRAWING_ELEMENT_ID, HTMLImageElement);
    drawing.hidden = true;
    drawing.removeAttribute("src");
    page_element(GRAPH_ELEMENT_ID, HTMLElement).hidden = false;
}

// Show an SVG alone in the page, with a printed page of its size and no margins, for the driver to print it to a PDF.
async function show_drawing_alone(svg: string, size: CallSize): Promise<void> {
    page_element(GRAPH_ELEMENT_ID, HTMLElement).hidden = true;
    page_element(PAGE_SIZE_ELEMENT_ID, HTMLStyleElement).textContent =
        `@page { size: ${String(size.width)}px ${String(size.height)}px; margin: 0; }`;
    const drawing = page_element(DRAWING_ELEMENT_ID, HTMLImageElement);
    drawing.width = size.width;
    drawing.height = size.height;
    drawing.src = svg_data_url(svg);
    drawing.hidden = false;
    await drawing.decode();
}

// The data URL of an SVG.
function svg_data_url(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// The content of a drawing, from the SVG which Plotly made for it: an SVG or a PNG with where the data is drawn, or
// nothing for a PDF, whose SVG the page then shows alone. An image can't use the page's fonts, so the SVG of a PNG or a
// PDF holds its fonts.
async function drawing_content(
    svg: string,
    format: DrawingFormat,
    sizes: SomeGraphsModule.GraphSizes,
    fonts: readonly SomeGraphsModule.BundledFont[],
): Promise<string> {
    switch (format) {
        case "svg":
            return with_svg_data_area(svg, sizes.used_data);
        case "png":
            return with_png_data_area(
                await rasterized(await with_font_faces(svg, fonts), sizes.figure),
                sizes.used_data,
            );
        case "pdf":
            await show_drawing_alone(await with_font_faces(svg, fonts), sizes.figure);
            return "";
    }
}

// The base64 of a PNG of an SVG, drawn at a size.
async function rasterized(svg: string, size: CallSize): Promise<string> {
    const image = new Image(size.width, size.height);
    image.src = svg_data_url(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (context === null) {
        throw new Error("the export page can't draw on a canvas");
    }
    context.drawImage(image, 0, 0, size.width, size.height);
    const url = canvas.toDataURL("image/png");
    if (!url.startsWith(PNG_DATA_URL_PREFIX)) {
        throw new Error(`the canvas gave no PNG data URL: ${url.slice(0, 40)}`);
    }
    return url.slice(PNG_DATA_URL_PREFIX.length);
}

// An SVG which holds the bytes of its fonts, in `@font-face` rules of a `<style>` at the start of its root.
async function with_font_faces(svg: string, fonts: readonly SomeGraphsModule.BundledFont[]): Promise<string> {
    if (fonts.length === 0) {
        return svg;
    }
    const rules = await Promise.all(
        fonts.map(async (font) => {
            const bytes = await font_bytes(font);
            const font_weight = font.is_bold ? "bold" : "normal";
            const font_style = font.is_italic ? "italic" : "normal";
            return (
                `@font-face { font-family: ${css_string(font.family)};` +
                ` font-weight: ${font_weight}; font-style: ${font_style};` +
                ` src: url(data:${font_type(bytes, font)};base64,${SomeGraphs.base64(bytes)}); }`
            );
        }),
    );
    const svg_document = new DOMParser().parseFromString(svg, "image/svg+xml");
    if (svg_document.documentElement.localName !== "svg") {
        throw new Error(`Plotly gave an SVG which can't be parsed: ${svg.slice(0, 40)}`);
    }
    const style = svg_document.createElementNS(SVG_XML_NAMESPACE, "style");
    style.textContent = rules.join("\n");
    svg_document.documentElement.prepend(style);
    return new XMLSerializer().serializeToString(svg_document);
}

// The bytes of the file of each font which the page fetched, by its URL. The page fetches a font once in its life.
const font_bytes_by_url = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

// The bytes of the file of a font. A `file:` font is read from its file, so the page must be allowed to read files.
function font_bytes(font: SomeGraphsModule.BundledFont): Promise<Uint8Array<ArrayBuffer>> {
    let bytes = font_bytes_by_url.get(font.url);
    if (bytes === undefined) {
        bytes = SomeGraphs.fetched_font(font).catch((error: unknown) => {
            font_bytes_by_url.delete(font.url);
            throw error;
        });
        font_bytes_by_url.set(font.url, bytes);
    }
    return bytes;
}

// The MIME type of a font's file, by its signature.
function font_type(bytes: Uint8Array, font: SomeGraphsModule.BundledFont): string {
    const signature = String.fromCharCode(...bytes.subarray(0, 4));
    switch (signature) {
        case "wOF2":
            return "font/woff2";
        case "wOFF":
            return "font/woff";
        case "OTTO":
            return "font/otf";
        case "\0\x01\0\0":
        case "true":
            return "font/ttf";
        default:
            throw new SomeGraphs.FontLoadError(`the file isn't of a font: ${font.url}`);
    }
}

// A text as a CSS string.
function css_string(text: string): string {
    return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

// The names of the values which say where the data is drawn, and the values, as SomeGraphs.jl writes them.
function data_area_entries(data: SomeGraphsModule.PixelRectangle): [string, number][] {
    return [
        ["data-left", data.left],
        ["data-top", data.top],
        ["data-width", data.width],
        ["data-height", data.height],
    ];
}

// An SVG with where the data is drawn as attributes of its root.
function with_svg_data_area(svg: string, data: SomeGraphsModule.PixelRectangle): string {
    if (!svg.startsWith("<svg ")) {
        throw new Error(`Plotly gave an SVG which doesn't start with its root: ${svg.slice(0, 40)}`);
    }
    const attributes = data_area_entries(data)
        .map(([name, value]) => ` sg:${name}="${String(value)}"`)
        .join("");
    return `<svg xmlns:sg="${SOME_GRAPHS_XML_NAMESPACE}"${attributes} ${svg.slice("<svg ".length)}`;
}

// The base64 of a PNG with where the data is drawn as text (`tEXt`) chunks right after its header.
function with_png_data_area(png: string, data: SomeGraphsModule.PixelRectangle): string {
    const bytes = SomeGraphs.base64_bytes(png);
    if (new TextDecoder().decode(bytes.subarray(12, 16)) !== "IHDR") {
        throw new Error("Plotly gave a PNG which doesn't start with its header");
    }
    const encoder = new TextEncoder();
    const chunks = data_area_entries(data).map(([name, value]) => {
        // The chunk's type, its keyword, a zero byte, and its text.
        const type_and_data = encoder.encode(`tEXtsg:${name}\0${String(value)}`);
        const chunk = new Uint8Array(4 + type_and_data.length + 4);
        const view = new DataView(chunk.buffer);
        view.setUint32(0, type_and_data.length - 4);
        chunk.set(type_and_data, 4);
        view.setUint32(4 + type_and_data.length, png_crc32(type_and_data));
        return chunk;
    });
    const with_chunks = new Uint8Array(bytes.length + chunks.reduce((total, chunk) => total + chunk.length, 0));
    with_chunks.set(bytes.subarray(0, PNG_HEADER_LENGTH), 0);
    let offset = PNG_HEADER_LENGTH;
    for (const chunk of chunks) {
        with_chunks.set(chunk, offset);
        offset += chunk.length;
    }
    with_chunks.set(bytes.subarray(PNG_HEADER_LENGTH), offset);
    return SomeGraphs.base64(with_chunks);
}

// The CRC-32 which PNG uses (as zlib does) of the bytes of a chunk's type and data.
function png_crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}

// The text of the SVG which Plotly exports: from a drawn element, or from a figure, at a size.
async function exported_svg(figure_or_element: ExportedFigure, size: CallSize): Promise<string> {
    // Plotly draws the figure again to export it, so the draw is announced. A drawn element holds its figure's `data`.
    SomeGraphs.announce_draw(
        figure_or_element instanceof HTMLElement
            ? { data: (figure_or_element as unknown as { readonly data?: unknown }).data }
            : figure_or_element,
    );
    const url = await global_plotly().toImage(figure_or_element, {
        format: "svg",
        width: size.width,
        height: size.height,
    });
    if (!url.startsWith(SVG_DATA_URL_PREFIX)) {
        throw new Error(`Plotly gave no SVG data URL: ${url.slice(0, 40)}`);
    }
    return decodeURIComponent(url.slice(SVG_DATA_URL_PREFIX.length));
}

// The global plotly.js, which the page loads.
function global_plotly(): PlotlyExporter {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    const plotly = (globalThis as { Plotly?: PlotlyExporter }).Plotly;
    if (plotly === undefined) {
        throw new Error("the export page has no global Plotly");
    }
    return plotly;
}

// The JSON text of a figure, with each typed array written as Plotly's `{"dtype": ..., "bdata": ...}`. An array of
// typed arrays of one type and one length (the rows of a matrix) is written as one, with its `"shape"`.
function figure_json(figure: PlotlyFigure): string {
    return JSON.stringify(figure, (_key, value: unknown) => {
        if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
            return plotly_typed_array([value], null);
        }
        if (Array.isArray(value) && value.length > 0 && is_matrix_rows(value)) {
            return plotly_typed_array(value, [value.length, (value[0] as ArrayLike<number>).length]);
        }
        return value;
    });
}

// Whether an array holds typed arrays of one type and one length.
function is_matrix_rows(values: readonly unknown[]): boolean {
    const first = values[0];
    if (!ArrayBuffer.isView(first) || first instanceof DataView) {
        return false;
    }
    return values.every(
        (row) =>
            ArrayBuffer.isView(row) && row.constructor === first.constructor && row.byteLength === first.byteLength,
    );
}

// Plotly's form of the rows of a typed array: of one array with no shape, or of the rows of a matrix with its shape.
function plotly_typed_array(rows: readonly ArrayBufferView[], shape: readonly number[] | null): Record<string, string> {
    const first = rows[0] as ArrayBufferView;
    const dtype = PLOTLY_DTYPES.get(first.constructor);
    if (dtype === undefined) {
        throw new Error(`a figure holds a typed array of no Plotly dtype: ${first.constructor.name}`);
    }
    const bytes = new Uint8Array(rows.reduce((total, row) => total + row.byteLength, 0));
    let offset = 0;
    for (const row of rows) {
        bytes.set(new Uint8Array(row.buffer, row.byteOffset, row.byteLength), offset);
        offset += row.byteLength;
    }
    const encoded: Record<string, string> = { dtype, bdata: SomeGraphs.base64(bytes) };
    if (shape !== null) {
        encoded["shape"] = shape.join(",");
    }
    return encoded;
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

globalThis.SomeGraphsExport = { compile, render_graph, render_figure };

// The types of the calls, for the test page's script.
export type { CallSize, CompileReply, DrawingFormat, ExportError, RenderFigureReply, RenderGraphReply };
