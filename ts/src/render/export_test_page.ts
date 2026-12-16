// The test script of the reference test of the export drivers (see the usage page). The test page
// (`somegraphs.export_test.html`) is the export page with this script, which runs right after the page's feature
// check. It defines the global `SomeGraphsExportTest`: the cases which every driver runs, the check of a driver's reply
// to a case, and the calls which test a driver's recovery. Its calls use the globals of the page's other scripts, which
// exist by the time a driver calls them.

import type * as SomeGraphsModule from "../index.ts";
import type {
    CallSize,
    CompileReply,
    DrawingFormat,
    ExportError,
    RenderFigureReply,
    RenderGraphReply,
} from "./export_page.ts";

declare global {
    // The test calls of the test page, which this defines.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- a global, named as the export page's.
    var SomeGraphsExportTest: ExportTestCalls;
    // The names of the features which the browser lacks, which the page's first script sets.
    var somegraphs_missing_features: string[];
}

/** The calls of the export page which the cases make. */
type CaseCall = "compile" | "render_graph" | "render_figure";

/** A case of the reference test: the call which a driver makes, and its arguments, as JSON values. */
interface ReferenceCase {
    readonly name: string;
    readonly call: CaseCall;
    readonly arguments: readonly unknown[];
}

/**
 * The test calls of the test page. A driver calls them as it calls the export page's calls. The recovery calls never
 * reply in time: a driver must give up on them, as it gives up on a call which hangs or whose tab crashed.
 */
interface ExportTestCalls {
    /** The cases, in the order in which a driver makes them. */
    cases(): Promise<ReferenceCase[]>;
    /**
     * Check the reply which a driver got for a case. The page makes the case's call itself, and compares its reply. A
     * PNG must be the same, and an SVG the same but for Plotly's random id of its figure. A PDF is checked by its
     * pages, its page size and its fonts.
     *
     * @param case_name The name of the case.
     * @param reply The reply, as the driver got it. A PDF's reply also holds the printed PDF's bytes in base64, as its
     *     `pdf`. The reply of a call which failed is `{"error": {"kind": ..., "message": ...}}`, from the error which
     *     the driver raised.
     * @returns The problems of the reply, none if it is right.
     */
    check(case_name: string, reply: unknown): Promise<string[]>;
    /**
     * Work for some seconds without a beat, as a call which hangs.
     *
     * @param seconds How long to work.
     */
    hang(seconds: number): null;
    /**
     * Announce a draw of no entries, then work for some seconds without a beat, as a draw past its limit.
     *
     * @param seconds How long to work.
     */
    draw_past_limit(seconds: number): null;
    /**
     * Wait for some seconds, beating, for a driver to crash the tab meanwhile.
     *
     * @param seconds How long to wait.
     */
    slow(seconds: number): Promise<null>;
}

// A case as the test page defines it: its call, the function which makes its arguments, and what its call gives.
interface CaseDefinition {
    readonly call: CaseCall;
    readonly make_arguments: () => unknown[] | Promise<unknown[]>;
    // The kind of the error of the call, or null if it succeeds.
    readonly error_kind: ExportError["error"]["kind"] | null;
    // The names of the fonts which the printed PDF embeds, for a PDF.
    readonly pdf_font_names?: readonly string[];
}

// The size of the free dimensions of the figures of the cases.
const SIZE: CallSize = { width: 640, height: 480 };

// The test page's font file, beside it: Lato's regular face.
const FONT_FILE = "somegraphs.export_test.woff2";

// The name of the test page's font, as a PDF names it.
const FONT_NAME = "Lato-Regular";

// A font file which doesn't exist.
const MISSING_FONT_FILE = "somegraphs.export_test.missing.woff2";

// How long a slow call waits between its beats, in milliseconds.
const SLOW_BEAT_WAIT = 250;

// The token which replaces Plotly's random id of a figure in an SVG.
const PLOTLY_UID_TOKEN = "PLOTLY-UID";

// The cases, by their names, in the order in which a driver makes them.
const CASE_DEFINITIONS: ReadonlyMap<string, CaseDefinition> = new Map<string, CaseDefinition>([
    ["compile", { call: "compile", make_arguments: () => [points_message(), SIZE], error_kind: null }],
    ["render_graph_png", render_points_definition("png")],
    ["render_graph_svg", render_points_definition("svg")],
    ["render_graph_pdf", { ...render_points_definition("pdf"), pdf_font_names: [FONT_NAME] }],
    [
        "render_heatmap_png",
        { call: "render_graph", make_arguments: () => [heatmap_message(), "png", SIZE], error_kind: null },
    ],
    ["render_figure_png", { call: "render_figure", make_arguments: compiled_figure_arguments, error_kind: null }],
    [
        "invalid_graph",
        { call: "render_graph", make_arguments: () => [invalid_message(), "png", SIZE], error_kind: "invalid_graph" },
    ],
    [
        "missing_font",
        {
            call: "render_graph",
            make_arguments: () => [graph_message(points_graph(page_file_url(MISSING_FONT_FILE))), "png", SIZE],
            error_kind: "font_load",
        },
    ],
]);

// The arguments of each case, made once in the page's life.
const case_arguments = new Map<string, Promise<unknown[]>>();

// The cases (see `ExportTestCalls.cases`).
async function cases(): Promise<ReferenceCase[]> {
    return Promise.all(
        [...CASE_DEFINITIONS].map(async ([name, definition]) => ({
            name,
            call: definition.call,
            arguments: await arguments_of(name, definition),
        })),
    );
}

// Check a reply (see `ExportTestCalls.check`).
async function check(case_name: string, reply: unknown): Promise<string[]> {
    const definition = CASE_DEFINITIONS.get(case_name);
    if (definition === undefined) {
        return [`no case is named ${case_name}`];
    }
    const expected = await made_call(definition.call, await arguments_of(case_name, definition));
    if ("error" in expected) {
        if (expected.error.kind !== definition.error_kind) {
            return [`the page's own call failed: ${preview(expected.error)}`];
        }
        if (!is_record(reply) || !("error" in reply)) {
            return [`the reply isn't an error: ${preview(reply)}`];
        }
        return JSON.stringify(reply["error"]) === JSON.stringify(expected.error)
            ? []
            : [`the reply's error is ${preview(reply["error"])}, not ${preview(expected.error)}`];
    }
    if (definition.error_kind !== null) {
        return [`the page's own call didn't fail with an error of the kind ${definition.error_kind}`];
    }
    if (!is_record(reply)) {
        return [`the reply isn't an object: ${preview(reply)}`];
    }
    if ("error" in reply) {
        return [`the reply is an error: ${preview(reply["error"])}`];
    }
    return reply_problems(expected, reply, definition);
}

// The problems of the reply of a call which succeeded, against the page's own reply.
function reply_problems(
    expected: CompileReply | RenderGraphReply | RenderFigureReply,
    reply: Record<string, unknown>,
    definition: CaseDefinition,
): string[] {
    const problems: string[] = [];
    for (const [key, expected_value] of Object.entries(expected)) {
        const value = reply[key];
        const is_same =
            key === "content" && "format" in expected && expected.format === "svg"
                ? typeof value === "string" && without_plotly_uid(value) === without_plotly_uid(String(expected_value))
                : value === expected_value;
        if (!is_same) {
            problems.push(`the reply's ${key} is ${preview(value)}, not ${preview(expected_value)}`);
        }
    }
    if ("format" in expected && expected.format === "pdf") {
        problems.push(...pdf_problems(reply["pdf"], expected, definition.pdf_font_names ?? []));
    }
    return problems;
}

// The problems of a printed PDF: it has one page, of the figure's size, and embeds exactly some fonts.
function pdf_problems(
    pdf: unknown,
    expected: CompileReply | RenderGraphReply | RenderFigureReply,
    font_names: readonly string[],
): string[] {
    if (typeof pdf !== "string") {
        return [`the reply has no pdf: ${preview(pdf)}`];
    }
    if (!("sizes" in expected)) {
        return ["a PDF case must render a graph, whose reply has its sizes"];
    }
    // The PDF's structure is ASCII. Each other byte is read as one character.
    const text = new TextDecoder("latin1").decode(SomeGraphs.base64_bytes(pdf));
    if (!text.startsWith("%PDF-")) {
        return [`the pdf doesn't start as a PDF: ${preview(text.slice(0, 8))}`];
    }
    const problems: string[] = [];
    const n_pages = text.match(/\/Type\s*\/Page\b/g)?.length ?? 0;
    if (n_pages !== 1) {
        problems.push(`the pdf has ${String(n_pages)} pages, not 1`);
    }
    const wire = SomeGraphs.page_message_wire(JSON.parse(expected.sizes), "sizes");
    const figure = SomeGraphs.from_wire("GraphSizes", wire.json, wire.buffers, "sizes").figure;
    // A pixel is 3/4 of a point.
    const expected_box = [0, 0, (figure.width * 3) / 4, (figure.height * 3) / 4];
    const box = /\/MediaBox\s*\[([^\]]*)\]/.exec(text)?.[1]?.trim().split(/\s+/).map(Number);
    if (JSON.stringify(box) !== JSON.stringify(expected_box)) {
        problems.push(`the pdf's MediaBox is ${preview(box)}, not ${preview(expected_box)}`);
    }
    // A PDF names an embedded subset of a font by a tag of 6 capitals, a "+", and the font's name. A text in a face
    // which the figure doesn't bundle (e.g. bold) is drawn in a synthesized face, which the PDF embeds as another font
    // of the same name.
    const names = [...new Set([...text.matchAll(/\/FontName\s*\/[A-Z]{6}\+([\w-]+)/g)].map(([, name]) => name))].sort();
    if (JSON.stringify(names) !== JSON.stringify(font_names)) {
        problems.push(`the pdf embeds the fonts ${preview(names)}, not ${preview(font_names)}`);
    }
    return problems;
}

// The arguments of a case, made once in the page's life.
function arguments_of(name: string, definition: CaseDefinition): Promise<unknown[]> {
    let made = case_arguments.get(name);
    if (made === undefined) {
        made = Promise.resolve().then(definition.make_arguments);
        case_arguments.set(name, made);
    }
    return made;
}

// The reply of a call of the export page, with some arguments.
async function made_call(
    call: CaseCall,
    call_arguments: readonly unknown[],
): Promise<CompileReply | RenderGraphReply | RenderFigureReply | ExportError> {
    switch (call) {
        case "compile":
            return SomeGraphsExport.compile(call_arguments[0], call_arguments[1] as CallSize);
        case "render_graph":
            return SomeGraphsExport.render_graph(
                call_arguments[0],
                call_arguments[1] as DrawingFormat,
                call_arguments[2] as CallSize,
            );
        case "render_figure":
            return SomeGraphsExport.render_figure(
                call_arguments[0] as string,
                call_arguments[1] as DrawingFormat,
                call_arguments[2] as string,
            );
    }
}

// The definition of a case which renders the points graph in a format.
function render_points_definition(format: DrawingFormat): CaseDefinition {
    return { call: "render_graph", make_arguments: () => [points_message(), format, SIZE], error_kind: null };
}

// The arguments of a render of the figure which the page compiles from the points graph.
async function compiled_figure_arguments(): Promise<unknown[]> {
    const reply = await SomeGraphsExport.compile(points_message(), SIZE);
    if ("error" in reply) {
        throw new Error(`can't compile the points graph: ${reply.error.message}`);
    }
    return [reply.figure, "png", reply.sizes];
}

// The parsed page message of the points graph, in the test page's font.
function points_message(): unknown {
    return graph_message(points_graph(page_file_url(FONT_FILE)));
}

// A points graph whose texts are in Lato, from a URL.
function points_graph(font_url: string): SomeGraphsModule.PointsGraph {
    const graph = new SomeGraphs.PointsGraph({
        data: {
            figure_title: "Cells",
            x: { vector: [1, 2, 3, 4], title: "UMAP 1" },
            y: { vector: [4, 3, 5, 1], title: "UMAP 2" },
        },
    });
    graph.configuration.figure.font_family = "Lato, sans-serif";
    graph.configuration.figure.fonts = [new SomeGraphs.BundledFont({ family: "Lato", url: font_url })];
    return graph;
}

// The parsed page message of a heatmap graph, which the page places.
function heatmap_message(): unknown {
    return graph_message(
        new SomeGraphs.HeatmapGraph({
            data: {
                figure_title: "Genes",
                entries: {
                    matrix: [
                        [0, 1, 2, 3],
                        [3, 2, 1, 0],
                        [1, 3, 0, 2],
                    ],
                },
                rows: { entities: { names: ["A", "B", "C"] } },
                columns: { entities: { names: ["W", "X", "Y", "Z"] } },
            },
        }),
    );
}

// The parsed page message of a points graph which can't be drawn: its y has fewer values than its x.
function invalid_message(): unknown {
    return graph_message(new SomeGraphs.PointsGraph({ data: { x: { vector: [1, 2, 3] }, y: { vector: [4, 5] } } }));
}

// The parsed page message of a graph, as a driver sends it.
function graph_message(graph: SomeGraphsModule.Graph): unknown {
    return JSON.parse(SomeGraphs.page_message(SomeGraphs.to_wire(graph, "graph")));
}

// The URL of a file beside the page.
function page_file_url(name: string): string {
    return new URL(name, document.baseURI).href;
}

// An SVG with Plotly's random id of its figure (in the id of its `defs`, and in about 20 other ids) replaced by one
// token, so 2 renders of a figure give the same text.
function without_plotly_uid(svg: string): string {
    const uid = /<defs id="defs-([0-9a-z]+)"/.exec(svg)?.[1];
    return uid === undefined ? svg : svg.replaceAll(uid, PLOTLY_UID_TOKEN);
}

// Whether a value is a JSON object.
function is_record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The start of the JSON text of a value, for a problem.
function preview(value: unknown): string {
    // JSON has no undefined.
    const text = value === undefined ? "undefined" : JSON.stringify(value);
    return text.length > 100 ? `${text.slice(0, 100)}... (${String(text.length)} characters)` : text;
}

// Work without a beat (see `ExportTestCalls.hang`).
function hang(seconds: number): null {
    const end = performance.now() + seconds * 1000;
    while (performance.now() < end) {
        // The call only takes the time.
    }
    return null;
}

// Announce a draw, then work without a beat (see `ExportTestCalls.draw_past_limit`).
function draw_past_limit(seconds: number): null {
    SomeGraphs.announce_draw({ data: [] });
    return hang(seconds);
}

// Wait while beating (see `ExportTestCalls.slow`).
async function slow(seconds: number): Promise<null> {
    const end = performance.now() + seconds * 1000;
    while (performance.now() < end) {
        SomeGraphs.beat();
        await new Promise((resolve) => setTimeout(resolve, SLOW_BEAT_WAIT));
    }
    return null;
}

// The page loaded as `...#missing_feature` fakes a missing feature, for a driver's test of an old browser.
if (window.location.hash === "#missing_feature") {
    somegraphs_missing_features.push("a feature which the test page fakes as missing");
}

globalThis.SomeGraphsExportTest = { cases, check, hang, draw_past_limit, slow };
