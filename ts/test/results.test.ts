import "./plotly_globals.ts";
import "./text_measurer.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { graph_to_figure } from "../src/render/graphs.ts";
import { base64 } from "../src/render/pages.ts";
import { Drawing, figure_graph_kind, figure_with_kind, GraphFigure } from "../src/render/results.ts";
import { type DrawingFormat, type GraphSizes, PointsGraph } from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";

// The sizes of a small points graph's figure.
function points_sizes(): GraphSizes {
    return graph_to_figure(new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } })).sizes;
}

describe("GraphFigure", () => {
    it("holds the figure, its sizes and the graph's kind", () => {
        const graph_figure = graph_to_figure(
            new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } }),
        );
        assert.ok(graph_figure instanceof GraphFigure);
        assert.equal(graph_figure.graph_kind, "PointsGraph");
        assert.equal(graph_figure.sizes.figure.width, 700);
    });

    it("writes the rows of a matrix as one Plotly typed array in its JSON text", () => {
        const rows = [new Float32Array([1, 2, 3]), new Float32Array([4, 5, 6])];
        const graph_figure = new GraphFigure({
            figure: { data: [{ type: "heatmap", z: rows, x: [1, 2, 3] }], layout: {}, config: {}, frames: [] },
            sizes: points_sizes(),
            graph_kind: "HeatmapGraph",
        });
        const bytes = new Uint8Array(new Float32Array([1, 2, 3, 4, 5, 6]).buffer);
        assert.deepEqual(JSON.parse(graph_figure.to_json()), {
            data: [{ type: "heatmap", z: { dtype: "f4", bdata: base64(bytes), shape: "2,3" }, x: [1, 2, 3] }],
            layout: {},
            config: {},
            frames: [],
        });
    });
});

describe("figure_graph_kind", () => {
    it("reads the graph's kind which figure_with_kind wrote, and refuses a layout without one", () => {
        const figure = graph_to_figure(new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } }));
        assert.equal(figure_graph_kind(figure_with_kind(figure.figure, "PointsGraph").layout), "PointsGraph");
        for (const [layout, kind] of [
            [{}, "undefined"],
            [{ meta: { some_graphs_kind: "PieGraph" } }, "PieGraph"],
        ] as const) {
            assert.throws(
                () => figure_graph_kind(layout),
                new InvalidGraphError(
                    null,
                    `the figure's layout.meta.some_graphs_kind isn't the kind of a graph: ${kind}`,
                ),
            );
        }
    });
});

describe("Drawing", () => {
    it("holds bytes for a PNG or a PDF, text for the other formats, and no sizes for an HTML page", () => {
        const sizes = points_sizes();
        const drawings: [DrawingFormat, Uint8Array | string, GraphSizes | null][] = [
            ["PngFormat", new Uint8Array([1, 2]), sizes],
            ["PdfFormat", new Uint8Array([3]), sizes],
            ["SvgFormat", "<svg></svg>", sizes],
            ["HtmlFormat", "<html></html>", null],
            ["StandaloneHtmlFormat", "<html></html>", null],
        ];
        for (const [format, content, drawing_sizes] of drawings) {
            const drawing = new Drawing({ format, content, sizes: drawing_sizes, graph_kind: "LineGraph" });
            assert.deepEqual(
                [drawing.format, drawing.content, drawing.sizes, drawing.graph_kind],
                [format, content, drawing_sizes, "LineGraph"],
            );
        }
    });

    it("refuses content of the wrong type, and sizes which don't fit the format", () => {
        const sizes = points_sizes();
        const refusals: [DrawingFormat, Uint8Array | string, GraphSizes | null, string][] = [
            ["PngFormat", "text", sizes, "the content of a drawing of PngFormat must be bytes"],
            ["SvgFormat", new Uint8Array([1]), sizes, "the content of a drawing of SvgFormat must be text"],
            ["PdfFormat", new Uint8Array([1]), null, "a drawing of PdfFormat must have sizes"],
            ["HtmlFormat", "<html></html>", sizes, "a drawing of HtmlFormat must have no sizes"],
        ];
        for (const [format, content, drawing_sizes, message] of refusals) {
            assert.throws(() => new Drawing({ format, content, sizes: drawing_sizes, graph_kind: "BarsGraph" }), {
                name: "InvalidGraphError",
                message,
            });
        }
    });
});
