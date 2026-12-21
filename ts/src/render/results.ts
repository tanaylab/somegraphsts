// The results of the graphs' calls: the Plotly figure which compiling a graph gives, and the drawing which rendering a
// graph gives.

import { count_work } from "../heartbeats.ts";
import type { DrawingFormat, GraphSizes } from "../schema/types.ts";
import type { PlotlyFigure } from "./common.ts";
import type { DrawnGraph } from "./graphs.ts";
import { base64 } from "./pages.ts";

/** The name of the kind of a graph, as the wire's tag has it (e.g. `"HeatmapGraph"`). */
export type GraphKind = DrawnGraph["kind"];

/** The fields of a new {@link GraphFigure}. */
export interface GraphFigureOptions {
    /** The figure. */
    figure: PlotlyFigure;
    /** The sizes of the figure. */
    sizes: GraphSizes;
    /** The kind of the compiled graph. */
    graph_kind: GraphKind;
}

/** A graph compiled to a Plotly figure, with its sizes, as {@link graph_to_figure} gives it. */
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
     * @throws {Error} If the content isn't bytes for a PNG or a PDF, or text for another format. Or if the sizes are
     * given for an HTML page, or missing for another format.
     */
    constructor(options: DrawingOptions) {
        const is_html = options.format === "HtmlFormat" || options.format === "StandaloneHtmlFormat";
        const is_bytes = options.format === "PngFormat" || options.format === "PdfFormat";
        if (is_bytes !== options.content instanceof Uint8Array) {
            throw new Error(`the content of a drawing of ${options.format} must be ${is_bytes ? "bytes" : "text"}`);
        }
        if (is_html !== (options.sizes === null)) {
            throw new Error(`a drawing of ${options.format} must ${is_html ? "have no" : "have"} sizes`);
        }
        this.format = options.format;
        this.content = options.content;
        this.sizes = options.sizes;
        this.graph_kind = options.graph_kind;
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
