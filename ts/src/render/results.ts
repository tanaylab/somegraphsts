// The results of the graphs' calls: the Plotly figure which compiling a graph gives, and the drawing which rendering a
// graph gives.

import { type DrawingSaveOptions, type FigureRenderOptions, graph_operations } from "../graph_operations.ts";
import { count_work } from "../heartbeats.ts";
import { DEFAULT_BASE_PATHS, type DrawingFormat, type GraphSizes } from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import type { PlotlyFigure } from "./common.ts";
import type { DrawnGraph } from "./graphs.ts";
import { base64 } from "./pages.ts";
import { save_drawing } from "./saves.ts";
import { show_drawing, type ShownDrawing } from "./shown_drawings.ts";

/** The name of the kind of a graph, as the wire's tag has it (e.g. `"HeatmapGraph"`). */
export type GraphKind = DrawnGraph["kind"];

// The key of a compiled figure's `layout.meta` which holds the kind of its graph.
const KIND_META_KEY = "some_graphs_kind";

/**
 * A figure whose layout's `meta` holds the kind of its graph, under `some_graphs_kind`. So a figure read back from its
 * JSON knows its graph's kind (see {@link figure_graph_kind}).
 *
 * @param figure The figure.
 * @param graph_kind The kind of the compiled graph.
 * @returns The figure with the kind.
 */
export function figure_with_kind(figure: PlotlyFigure, graph_kind: GraphKind): PlotlyFigure {
    const meta = { ...(figure.layout["meta"] as Record<string, unknown> | undefined) };
    meta[KIND_META_KEY] = graph_kind;
    return { ...figure, layout: { ...figure.layout, meta } };
}

/**
 * The kind of the graph of a figure's layout, as a graph's `compile` writes it in the layout's `meta`, under
 * `some_graphs_kind`. The export page reads it to render a figure which a wrapper gives as JSON.
 *
 * @param layout The figure's layout.
 * @returns The kind of the compiled graph.
 * @throws {InvalidGraphError} If the layout holds no kind of a graph.
 */
export function figure_graph_kind(layout: unknown): GraphKind {
    const meta = (layout as { readonly meta?: Record<string, unknown> } | null)?.meta;
    const kind = meta?.[KIND_META_KEY];
    if (typeof kind !== "string" || !Object.hasOwn(DEFAULT_BASE_PATHS, kind)) {
        throw new InvalidGraphError(
            null,
            `the figure's layout.meta.${KIND_META_KEY} isn't the kind of a graph: ${String(kind)}`,
        );
    }
    return kind as GraphKind;
}

/** The fields of a new {@link GraphFigure}. */
export interface GraphFigureOptions {
    /** The figure. */
    figure: PlotlyFigure;
    /** The sizes of the figure. */
    sizes: GraphSizes;
    /** The kind of the compiled graph. */
    graph_kind: GraphKind;
}

/**
 * A graph compiled to a Plotly figure, with its sizes, as a graph's `compile` gives it. "The figure" in the usage page
 * says what it holds.
 */
export class GraphFigure {
    /** The figure. */
    readonly figure: PlotlyFigure;
    /** The sizes of the figure, in whole pixels, as it is laid out. */
    readonly sizes: GraphSizes;
    /** The kind of the compiled graph (e.g. `"HeatmapGraph"`). */
    readonly graph_kind: GraphKind;

    /**
     * Construct a {@link GraphFigure} from its fields.
     *
     * @param options The fields.
     */
    constructor(options: GraphFigureOptions) {
        this.figure = options.figure;
        this.sizes = options.sizes;
        this.graph_kind = options.graph_kind;
    }

    /**
     * The figure as the JSON text which Plotly reads. Each array of typed arrays of one type and one length (the rows
     * of a matrix) is written as Plotly's `{"dtype": ..., "bdata": <base64>, "shape": ...}`.
     *
     * @returns The JSON text.
     * @throws {Error} If the figure holds another typed array.
     */
    to_json(): string {
        return JSON.stringify(this.figure, (_key, value: unknown) => {
            count_work(typeof value === "string" ? 1 + value.length : 1);
            if (ArrayBuffer.isView(value)) {
                throw new Error("a figure holds a typed array which isn't a row of a matrix"); // UNTESTED
            }
            if (Array.isArray(value) && value.length > 0 && is_matrix_rows(value)) {
                return plotly_matrix(value);
            }
            return value;
        });
    }

    /**
     * Render the figure as a static drawing, at its own size (the `figure` of its sizes), as Plotly exports it. The
     * drawing's texts are in the fonts which the figure's `layout.meta` lists (see a graph's `compile`). A PNG and an
     * SVG hold where the graph's data is drawn.
     *
     * @param options The options: the format, which is a PNG, an SVG or a PDF.
     * @returns The drawing.
     * @throws {InvalidGraphError} If the format is HTML, since HTML renders only from a graph.
     * @throws {FontLoadError} If a font can't be fetched or loaded.
     */
    render(options: FigureRenderOptions): Promise<Drawing> {
        return graph_operations().render_figure(this, options);
    }
}

/** The fields of a new {@link Drawing}. */
export interface DrawingOptions {
    /** The format. */
    format: DrawingFormat;
    /** What a file of the format holds: bytes for a PNG or a PDF, and text for the other formats. */
    content: Uint8Array | string;
    /** The sizes of the drawn figure, or `null` for an HTML page. */
    sizes: GraphSizes | null;
    /** The kind of the drawn graph. */
    graph_kind: GraphKind;
}

/** A graph rendered in a format. */
export class Drawing {
    /** The format. */
    readonly format: DrawingFormat;
    /** What a file of the format holds: bytes for a PNG or a PDF, and text for the other formats. */
    readonly content: Uint8Array | string;
    /**
     * The sizes of the drawn figure, in whole pixels. An HTML page has none, since it lays out the graph at the size
     * it is shown at.
     */
    readonly sizes: GraphSizes | null;
    /** The kind of the drawn graph (e.g. `"HeatmapGraph"`). */
    readonly graph_kind: GraphKind;

    /**
     * Construct a {@link Drawing} from its fields.
     *
     * @param options The fields.
     * @throws {InvalidGraphError} If the content isn't bytes for a PNG or a PDF, or text for another format. Or if the
     * sizes are given for an HTML page, or missing for another format.
     */
    constructor(options: DrawingOptions) {
        const is_html = options.format === "HtmlFormat" || options.format === "StandaloneHtmlFormat";
        const is_bytes = options.format === "PngFormat" || options.format === "PdfFormat";
        if (is_bytes !== options.content instanceof Uint8Array) {
            throw new InvalidGraphError(
                null,
                `the content of a drawing of ${options.format} must be ${is_bytes ? "bytes" : "text"}`,
            );
        }
        if (is_html !== (options.sizes === null)) {
            throw new InvalidGraphError(
                null,
                `a drawing of ${options.format} must ${is_html ? "have no" : "have"} sizes`,
            );
        }
        this.format = options.format;
        this.content = options.content;
        this.sizes = options.sizes;
        this.graph_kind = options.graph_kind;
    }

    /**
     * Save the drawing: the browser downloads its file, as the download button does. The file's name is the base
     * path, plus the suffix of the format (`.png`, `.svg`, `.pdf`, `.html` or `.standalone.html`). Saving the same
     * name twice in a page is an error. Pass another base path to save another file.
     *
     * @param options The options: the base path.
     * @throws {InvalidGraphError} If a directory is given, if the base path has a directory part or ends with the
     * suffix of a format, or if this page already saved a file of the name.
     */
    save(options: DrawingSaveOptions = {}): void {
        save_drawing(this, options);
    }

    /**
     * Show the drawing in an element of a page, which may hold nothing else. A PNG and an SVG show as an image at the
     * drawing's figure size. A PDF shows in the browser's PDF viewer, in a frame which fills the element. The viewer
     * shows the page at 100%, which is the figure's size, with its PDF toolbar and margins around it. An HTML page
     * shows in a frame which fills the element, since it lays out the graph at the size it is shown at. Showing another
     * drawing in the element replaces it.
     *
     * @param element The element.
     * @returns The shown drawing, to close when it is no longer shown.
     */
    show(element: HTMLElement): ShownDrawing {
        return show_drawing(this, element);
    }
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

// Whether an array holds typed arrays of one type and one length.
function is_matrix_rows(values: readonly unknown[]): values is ArrayBufferView[] {
    const first = values[0];
    if (!ArrayBuffer.isView(first) || first instanceof DataView) {
        return false;
    }
    return values.every(
        (row) =>
            ArrayBuffer.isView(row) && row.constructor === first.constructor && row.byteLength === first.byteLength,
    );
}

// Plotly's form of the typed rows of a matrix (see `is_matrix_rows`).
function plotly_matrix(rows: readonly ArrayBufferView[]): Record<string, string> {
    const first = rows[0] as ArrayBufferView & ArrayLike<number>;
    const dtype = PLOTLY_DTYPES.get(first.constructor);
    if (dtype === undefined) {
        throw new Error(`a figure holds a typed array of no Plotly dtype: ${first.constructor.name}`); // UNTESTED
    }
    const bytes = new Uint8Array(rows.reduce((total, row) => total + row.byteLength, 0));
    let offset = 0;
    for (const row of rows) {
        bytes.set(new Uint8Array(row.buffer, row.byteOffset, row.byteLength), offset);
        offset += row.byteLength;
    }
    return { dtype, bdata: base64(bytes), shape: `${String(rows.length)},${String(first.length)}` };
}
