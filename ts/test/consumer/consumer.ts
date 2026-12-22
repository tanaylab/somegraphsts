// A consumer of the packed package. It imports the package by its name, through its `exports`. The gate type-checks it
// with the bundler and the nodenext resolutions, then runs it. The usage page (usage.md) shows its regions.

// #region import
import {
    from_wire,
    InvalidGraphError,
    NamedPalette,
    PointsGraph,
    PointsGraphData,
    set_text_measurer,
    to_wire,
} from "somegraphsts";
// #endregion import

// Fail unless a condition holds.
function expect(is_true: boolean, what: string): void {
    if (!is_true) {
        throw new Error(`consumer.ts: expected ${what}`);
    }
}

// The dtype of the buffer of a vector field of a message's value.
function dtype_of(json: string, field: string): string | undefined {
    const message = JSON.parse(json) as {
        buffers: { dtype: string }[];
        value: Record<string, { vector: { $buffer: number } }>;
    };
    const index = message.value[field]?.vector.$buffer;
    return index === undefined ? undefined : message.buffers[index]?.dtype;
}

// #region build
// Each constructor takes one options object. A field which isn't given has its default.
const graph = new PointsGraph({
    data: {
        figure_title: "Cells",
        // A struct field takes its options object or a shorthand. Here y takes the tuple of its fields.
        x: { vector: [1, 2, 3], title: "UMAP 1" },
        y: [[4, 5, 6], "UMAP 2"],
    },
});
// A setter takes the same shorthands. A palette's name is a named palette.
graph.configuration.points.colors.palette = "Viridis";
graph.configuration.figure.size = [400, 300];
// #endregion build

expect(graph.configuration.points.colors.palette instanceof NamedPalette, "a named palette");
expect(graph.configuration.figure.size.width === 400, "a width of 400");

// #region wire
// The message is a JSON text and its binary buffers, which are views of the arrays, without a copy.
const wire = to_wire(graph);
const read = from_wire("PointsGraph", wire.json, wire.buffers);
// #endregion wire

expect(read.data.figure_title === "Cells", "the title read back");
expect(read.data.y.title === "UMAP 2", "the y title read back");
expect(String(read.data.x.vector) === "1,2,3", "the x vector read back");

// #region dtypes
// A typed array whose dtype the field takes is kept as is, and written in its dtype.
const counts = new Uint16Array([1, 2, 3]);
const data = new PointsGraphData({ x: [counts, null] });
// Any other array of numbers is copied into an Int32Array if each is an integer which fits in one, and into a
// Float32Array otherwise. One of integers or of indices is copied into an Int32Array.
data.y.vector = [4, 5, 6];
const { json } = to_wire(data);
// #endregion dtypes

expect(data.x.vector === counts, "the typed array kept as is");
expect(data.y.vector instanceof Int32Array, "a plain array of integers copied into an Int32Array");
expect(dtype_of(json, "x") === "uint16", "x written as uint16");
expect(dtype_of(json, "y") === "int32", "y written as int32");

// #region figure
// In a browser, a canvas measures the texts of the figure. Elsewhere, a measurer must be set first. This one counts
// each character as half the font size wide. A real one would shape the texts in the figures' font, in the face of the
// text's font (bold, italic, both or neither).
set_text_measurer((text, font) => (text.length * font.size) / 2);
// The figure is the JSON which Plotly draws: its traces, its layout, its configuration and its frames. It comes with
// its sizes in whole pixels, e.g. where its data area is.
const { figure, sizes } = await graph.compile();
// An invalid graph throws an InvalidGraphError, whose path names the problem (if it is at a place in the graph).
graph.data.y.vector = [4, 5];
let path: string | null = null;
try {
    await graph.compile();
} catch (error) {
    if (!(error instanceof InvalidGraphError)) {
        throw error;
    }
    path = error.path;
}
// #endregion figure

expect(figure.data.length === 1, "a trace of the points");
expect(figure.layout.width === 400, "the figure's width");
expect(sizes.figure.width === 400, "the width of the figure's sizes");
expect(path === "graph.data.y.vector", "the path of the problem");

// What TypeScript rejects. These are only type-checked.
export function rejected_uses(): void {
    // @ts-expect-error A number is not a palette.
    graph.configuration.points.colors.palette = 3;
    // @ts-expect-error The getter returns a palette, not its shorthand.
    const name: string = graph.configuration.points.colors.palette;
    // @ts-expect-error An unknown field.
    new PointsGraph({ dat: {} });
    // @ts-expect-error A type the schema doesn't have.
    from_wire("Nothing", wire.json, wire.buffers);
    expect(name === "", "nothing, since this never runs");
}
