import "../test/plotly_globals.ts";

import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { page_message, page_message_wire } from "../src/render/pages.ts";
import { from_wire, type GraphSizes, to_wire } from "../src/schema/types.ts";
import { read_graph_figure } from "../test/parity_fixtures.ts";
import { fixture_graph, invalid_graph, invalid_graph_lines, ROOT } from "./page_tools.ts";

// The export page of the package, as a driver loads it: over file://, from the package's directory.
const EXPORT_PAGE_URL = pathToFileURL(join(ROOT, "dist", "js", "somegraphs.export.html")).href;

// The size of the free dimensions of the figures of the tests.
const SIZE = { width: 640, height: 480 } as const;

// The first bytes of every PNG.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// The reply of a call which failed.
interface ErrorReply {
    readonly error: { readonly kind: string; readonly message: string };
}

// The reply of a compile.
interface CompileReply {
    readonly figure: string;
    readonly sizes: string;
}

// The reply of a render of a graph.
interface RenderGraphReply {
    readonly format: string;
    readonly content: string;
    readonly sizes: string;
}

// The reply of a render of a figure.
interface RenderFigureReply {
    readonly format: string;
    readonly content: string;
}

// The calls of the export page, as the tests make them.
interface ExportWindow {
    readonly somegraphs_missing_features: readonly string[];
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the page's global.
    readonly SomeGraphsExport: {
        compile(graph_message: unknown, size: typeof SIZE): Promise<CompileReply | ErrorReply>;
        render_graph(graph_message: unknown, format: string, size: typeof SIZE): Promise<RenderGraphReply | ErrorReply>;
        render_figure(figure: string, format: string, size: typeof SIZE): Promise<RenderFigureReply | ErrorReply>;
    };
}

// A trace of a figure as JSON holds it, with its `z` as Plotly's typed array of Float32 values (if any). A transposed
// `z` holds the matrix column by column.
interface HeatmapTrace {
    readonly z?: { readonly dtype: string; readonly bdata: string; readonly shape: string };
    readonly transpose?: boolean;
}

// The rows of the matrix of the `z` of a trace.
function z_rows(trace: HeatmapTrace): number[][] {
    const z = trace.z;
    if (z === undefined) {
        throw new Error("the trace has no z");
    }
    expect(z.dtype).toBe("f4");
    // A copy of the bytes, since a buffer's bytes may be unaligned for Float32 values.
    const values = new Float32Array(Uint8Array.from(Buffer.from(z.bdata, "base64")).buffer);
    const [n_outer = 0, n_inner = 0] = z.shape.split(",").map(Number);
    const is_transposed = trace.transpose === true;
    const [n_rows, n_columns] = is_transposed ? [n_inner, n_outer] : [n_outer, n_inner];
    return Array.from({ length: n_rows }, (_row, row) =>
        Array.from({ length: n_columns }, (_column, column) =>
            Number(is_transposed ? values[column * n_inner + row] : values[row * n_inner + column]),
        ),
    );
}

// The parsed page message of a graph, as a driver sends it.
function graph_message(graph: DrawnGraph): unknown {
    return JSON.parse(page_message(to_wire(graph, "graph")));
}

// The sizes of a reply, from the text of their page message.
function reply_sizes(text: string): GraphSizes {
    const wire = page_message_wire(JSON.parse(text), "sizes");
    return from_wire("GraphSizes", wire.json, wire.buffers, "sizes");
}

// The reply of a call which succeeded. Fail if it failed.
function succeeded<Reply extends object>(reply: Reply | ErrorReply): Reply {
    if ("error" in reply) {
        throw new Error(`the call failed (${reply.error.kind}): ${reply.error.message}`);
    }
    return reply;
}

// The error of a call which failed. Fail if it succeeded.
function failed(reply: object): ErrorReply["error"] {
    if (!("error" in reply)) {
        throw new Error("the call succeeded");
    }
    return (reply as ErrorReply).error;
}

// The width and the height of a PNG, from its base64 content. Fail unless it is a PNG.
function png_size(content: string): readonly [number, number] {
    const bytes = Buffer.from(content, "base64");
    expect(Array.from(bytes.subarray(0, PNG_SIGNATURE.length))).toEqual(PNG_SIGNATURE);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

// Open the export page, and wait until it defines its calls.
async function open_export_page(page: Page): Promise<void> {
    await page.goto(EXPORT_PAGE_URL);
    await page.waitForFunction(() => "SomeGraphsExport" in window);
}

test.describe("the export page", () => {
    test.beforeEach(async ({ page }) => {
        await open_export_page(page);
    });

    test("misses no feature", async ({ page }) => {
        const missing = await page.evaluate(() => (window as unknown as ExportWindow).somegraphs_missing_features);
        expect(missing).toEqual([]);
    });

    test("compiles a heatmap with its matrix as Plotly's typed array", async ({ page }) => {
        const message = graph_message(fixture_graph("heatmap.names"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile(message, size),
                [message, SIZE] as const,
            ),
        );
        const figure = JSON.parse(reply.figure) as { data: HeatmapTrace[] };
        const expected = read_graph_figure("heatmap.names") as { data: HeatmapTrace[] };
        expect(figure.data.length).toBe(expected.data.length);
        const heatmap_index = expected.data.findIndex((trace) => trace.z !== undefined);
        const trace = figure.data[heatmap_index] as HeatmapTrace;
        expect(trace.transpose).toBeUndefined();
        expect(z_rows(trace)).toEqual(z_rows(expected.data[heatmap_index] as HeatmapTrace));
        const sizes = reply_sizes(reply.sizes);
        expect([sizes.figure.width, sizes.figure.height]).toEqual([SIZE.width, SIZE.height]);
    });

    test("renders a graph as a PNG of its figure's size", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "png", size),
                [message, SIZE] as const,
            ),
        );
        expect(reply.format).toBe("png");
        const sizes = reply_sizes(reply.sizes);
        expect(png_size(reply.content)).toEqual([sizes.figure.width, sizes.figure.height]);
    });

    test("renders a graph as an SVG of its figure's size", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = succeeded(
            await page.evaluate(
                async ([message, size]) =>
                    (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "svg", size),
                [message, SIZE] as const,
            ),
        );
        expect(reply.format).toBe("svg");
        expect(reply.content).toMatch(/^<svg [^>]*width="640" height="480"/);
    });

    test("renders a compiled figure as a PNG of its size", async ({ page }) => {
        const message = graph_message(fixture_graph("heatmap.names"));
        const reply = await page.evaluate(
            async ([message, size]) => {
                const calls = (window as unknown as ExportWindow).SomeGraphsExport;
                const compiled = await calls.compile(message, size);
                if ("error" in compiled) {
                    return compiled;
                }
                return calls.render_figure(compiled.figure, "png", size);
            },
            [message, SIZE] as const,
        );
        expect(png_size(succeeded(reply).content)).toEqual([SIZE.width, SIZE.height]);
    });

    test("replies an invalid graph's error", async ({ page }) => {
        const graph = invalid_graph();
        const message = graph_message(graph);
        const reply = await page.evaluate(
            async ([message, size]) =>
                (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "png", size),
            [message, SIZE] as const,
        );
        expect(failed(reply)).toEqual({ kind: "invalid_graph", message: invalid_graph_lines(graph)[3] });
    });

    test("replies an internal error for a malformed message", async ({ page }) => {
        const reply = await page.evaluate(
            async ([size]) => (window as unknown as ExportWindow).SomeGraphsExport.compile({ graph: 1 }, size),
            [SIZE] as const,
        );
        const error = failed(reply);
        expect(error.kind).toBe("internal");
        expect(error.message).toContain(`the graph of the page isn't {"message": ..., "buffers": [<base64>, ...]}`);
    });

    test("replies an internal error for a format which isn't of a static drawing", async ({ page }) => {
        const message = graph_message(fixture_graph("points"));
        const reply = await page.evaluate(
            async ([message, size]) =>
                (window as unknown as ExportWindow).SomeGraphsExport.render_graph(message, "jpeg", size),
            [message, SIZE] as const,
        );
        const error = failed(reply);
        expect(error.kind).toBe("internal");
        expect(error.message).toContain("not a format of a static drawing: jpeg");
    });
});
