// Rendering a graph or a figure as a drawing. A graph renders as a page shows it: it is drawn in a hidden element, and
// Plotly exports the drawn figure. A figure renders as Plotly exports it. A graph also renders as an HTML page. And
// saving a graph's drawing, and showing a graph in an element.

import type { FigureRenderOptions, RenderOptions, SaveOptions } from "../graph_operations.ts";
import { announce_draw } from "../heartbeats.ts";
import { type DrawingFormat, type MaybePixelSize, type MaybePixelSizeOptions, PixelSize } from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import { figure_fonts, load_fonts, used_fonts } from "./bundled_fonts.ts";
import { PLOTLY_DEFAULT_HEIGHT, PLOTLY_DEFAULT_WIDTH, type PlotlyFigure } from "./common.ts";
import { downloaded_page_assets } from "./downloaded_pages.ts";
import { drawing_content } from "./drawings.ts";
import { compile_free_size, type DrawnGraph, refuse_any_size } from "./graphs.ts";
import { graph_to_html } from "./pages.ts";
import { Drawing, type GraphFigure } from "./results.ts";
import { picked_format, save_drawing, saved_file_name } from "./saves.ts";
import { show_graph, type ShownGraph, type ShowOptions } from "./show_graph.ts";

// The formats of an HTML page.
type HtmlFormat = Extract<DrawingFormat, "HtmlFormat" | "StandaloneHtmlFormat">;

// A figure as Plotly's `toImage` takes it, or the element in which it is drawn.
type ExportedFigure = HTMLElement | Pick<PlotlyFigure, "data" | "layout">;

// The part of plotly.js which a render uses.
interface PlotlyExporter {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    toImage(
        figure_or_element: ExportedFigure,
        options: { readonly format: "svg"; readonly width: number; readonly height: number },
    ): Promise<string>;
}

// The start of the data URL of an SVG which Plotly's `toImage` gives.
const SVG_DATA_URL_PREFIX = "data:image/svg+xml,";

/**
 * Render a graph as a drawing, as a graph's `render` does. A static drawing is of the graph as a page shows it, drawn
 * by `show_graph` in a hidden element at the size of the figure's free dimensions, then exported by Plotly (see
 * `drawing_content`). An HTML page is written by `graph_to_html`, with the assets of the page's bundle (see the
 * download button of `show_graph`). The generated graph classes call it. A graph is known by its `kind`.
 *
 * @param graph The graph.
 * @param options The options: the format, and the size of the figure's free dimensions.
 * @param base_path The base path of the files which an HTML page's download button writes, as a save gives it. By
 * default, the graph kind's default base path.
 * @returns The drawing.
 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length for a dimension which the graph's
 * configuration fixes, or any length for an HTML page.
 * @throws {FontLoadError} If a font can't be fetched or loaded.
 */
export async function render_graph(
    graph: { readonly kind: string },
    options: RenderOptions,
    base_path?: string,
): Promise<Drawing> {
    const drawn_graph = graph as unknown as DrawnGraph;
    const { format } = options;
    if (is_html_format(format)) {
        refuse_html_size(options.size ?? {});
        const is_standalone = format === "StandaloneHtmlFormat";
        const assets = await downloaded_page_assets(is_standalone, undefined);
        const html = await graph_to_html(
            drawn_graph,
            assets,
            base_path === undefined ? { is_standalone } : { is_standalone, base_path },
        );
        return new Drawing({ format, content: html, sizes: null, graph_kind: drawn_graph.kind });
    }
    const size =
        compile_free_size(drawn_graph, options.size ?? {}) ??
        new PixelSize({ width: PLOTLY_DEFAULT_WIDTH, height: PLOTLY_DEFAULT_HEIGHT });
    const element = document.createElement("div");
    element.style.position = "fixed";
    element.style.left = "0";
    element.style.top = "0";
    element.style.width = `${String(size.width)}px`;
    element.style.height = `${String(size.height)}px`;
    element.style.visibility = "hidden";
    element.style.pointerEvents = "none";
    document.body.append(element);
    try {
        const shown = await show_graph(element, drawn_graph);
        let sizes;
        let svg;
        try {
            sizes = shown.sizes;
            svg = await exported_svg(element, sizes.figure);
        } finally {
            shown.close();
        }
        const content = await drawing_content(svg, format, sizes, used_fonts(drawn_graph));
        return new Drawing({ format, content, sizes, graph_kind: drawn_graph.kind });
    } finally {
        element.remove();
    }
}

/**
 * Show a graph in an element of a page, as a graph's `show` does (see `show_graph`). The generated graph classes call
 * it. A graph is known by its `kind`.
 *
 * @param graph The graph.
 * @param element The element.
 * @param options The options (see {@link ShowOptions}).
 * @returns The shown graph, to close when it is no longer shown.
 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives any length.
 * @throws {FontLoadError} If a font can't be fetched or loaded.
 * @throws {Error} If the memory of WebAssembly can't grow to place a heatmap graph, or Plotly fails to draw.
 */
export function show_graph_object(
    graph: { readonly kind: string },
    element: HTMLElement,
    options: ShowOptions,
): Promise<ShownGraph> {
    return show_graph(element, graph as unknown as DrawnGraph, options);
}

/**
 * Render a graph as a drawing, then save the drawing, as a graph's `save` does: the browser downloads its file (see
 * `save_drawing`). The format is the given one, or else the default which `set_figure_defaults` sets. The file's name
 * is checked before the graph is rendered. The generated graph classes call it. A graph is known by its `kind`.
 *
 * @param graph The graph.
 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
 * file of the name.
 * @throws {FontLoadError} If a font can't be fetched or loaded.
 */
export async function save_graph(graph: { readonly kind: string }, options: SaveOptions): Promise<void> {
    const { format, size, ...save_options } = options;
    const picked = picked_format(format);
    saved_file_name((graph as unknown as DrawnGraph).kind, picked, save_options);
    const drawing = await render_graph(
        graph,
        size === undefined ? { format: picked } : { format: picked, size },
        save_options.base_path,
    );
    save_drawing(drawing, save_options);
}

/**
 * Render a figure as a static drawing, as a figure's `render` does: at its own size (the `figure` of its sizes), as
 * Plotly exports it (see `drawing_content`). The texts are in the fonts which the figure's `layout.meta` lists, which
 * are loaded first.
 *
 * @param figure The figure.
 * @param options The options: the format.
 * @returns The drawing.
 * @throws {InvalidGraphError} If the format is HTML, since HTML renders only from a graph.
 * @throws {FontLoadError} If a font can't be fetched or loaded.
 */
export async function render_figure(figure: GraphFigure, options: FigureRenderOptions): Promise<Drawing> {
    const { format } = options;
    if (is_html_format(format)) {
        throw new InvalidGraphError([], `HTML renders only from a graph, not from a figure: ${format}`);
    }
    const fonts = figure_fonts(figure.figure.layout);
    await load_fonts(fonts, undefined);
    const svg = await exported_svg(figure.figure, figure.sizes.figure);
    const content = await drawing_content(svg, format, figure.sizes, fonts);
    return new Drawing({ format, content, sizes: figure.sizes, graph_kind: figure.graph_kind });
}

/**
 * Whether a format is of an HTML page.
 *
 * @param format The format of a drawing.
 * @returns Whether it is `"HtmlFormat"` or `"StandaloneHtmlFormat"`.
 */
export function is_html_format(format: DrawingFormat): format is HtmlFormat {
    return format === "HtmlFormat" || format === "StandaloneHtmlFormat";
}

/**
 * Fail if the size of an HTML render gives a length, since its page lays out the graph at each size it is shown at.
 *
 * @param size The size of the render.
 * @throws {InvalidGraphError} If the size gives a width or a height.
 */
export function refuse_html_size(size: MaybePixelSize | MaybePixelSizeOptions): void {
    refuse_any_size(size, "an HTML render", "the page lays out the graph at each size it is shown at");
}

// The text of the SVG which Plotly exports, of a drawn element or of a figure, at a size.
async function exported_svg(
    figure_or_element: ExportedFigure,
    size: { readonly width: number; readonly height: number },
): Promise<string> {
    // Plotly draws the figure again to export it, so the draw is announced. A drawn element holds its figure's `data`.
    announce_draw(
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
        throw new Error(`Plotly gave no SVG data URL: ${url.slice(0, 40)}`); // UNTESTED
    }
    return decodeURIComponent(url.slice(SVG_DATA_URL_PREFIX.length));
}

// The global plotly.js of the page.
function global_plotly(): PlotlyExporter {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- plotly's name.
    const plotly = (globalThis as { Plotly?: PlotlyExporter }).Plotly;
    if (plotly === undefined) {
        throw new Error("can't render a graph without plotly.js: the page has no global Plotly");
    }
    return plotly;
}
