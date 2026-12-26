// The test script of the reference test of the export drivers (see the usage page). The test page
// (`somegraphs.export_test.html`) is the export page with this script, which runs right after the page's feature
// check. It defines the global `SomeGraphsExportTest`: the cases which every driver runs, the check of a driver's reply
// to a case, and the calls which test a driver's recovery. Its calls use the globals of the page's other scripts, which
// exist by the time a driver calls them.

import type * as SomeGraphsModule from "../index.ts";
import type {
    CompileReply,
    ExportError,
    PlaceHeatmapReply,
    RenderFigureReply,
    RenderGraphReply,
    StaticFormat,
    ValidateReply,
} from "./export_page.ts";

declare global {
    // The test calls of the test page, which this defines.
    // eslint-disable-next-line @typescript-eslint/naming-convention -- a global, named as the export page's.
    var SomeGraphsExportTest: ExportTestCalls;
    // The names of the features which the browser lacks, which the page's first script sets.
    var somegraphs_missing_features: string[];
}

/** The calls of the export page which the cases make. */
type CaseCall = "validate" | "compile" | "render_graph" | "render_figure" | "place_heatmap";

// The reply of a call of the export page which succeeded.
type CallReply = ValidateReply | CompileReply | RenderGraphReply | RenderFigureReply | PlaceHeatmapReply;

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
     * PNG must be the same. An SVG must be the same but for Plotly's random id of its figure, and the order of its
     * root's attributes. A PDF must be the same but for its creation date, and its file ID, which derives from it.
     *
     * @param case_name The name of the case.
     * @param reply The reply, as the driver got it. The reply of a call which failed is
     *     `{"error": {"kind": ..., "message": ...}}`, from the error which the driver raised.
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
}

// The size of the free dimensions of the figures of the cases.
const SIZE: SomeGraphsModule.MaybePixelSizeOptions = { width: 640, height: 480 };

// The parameters of the test page, in its fragment (e.g. `#font_url=http://127.0.0.1:8000/font.woff2`). The
// `font_url` is the URL of the test page's font, Lato's regular face, which the driver's test serves. The
// `missing_feature` fakes a missing feature, for a driver's test of an old browser.
const PAGE_PARAMETERS = new URLSearchParams(window.location.hash.slice(1));

// A font file which doesn't exist, beside the test page's font.
const MISSING_FONT_FILE = "somegraphs.export_test.missing.woff2";

// How long a slow call waits between its beats, in milliseconds.
const SLOW_BEAT_WAIT = 250;

// The token which replaces Plotly's random id of a figure in an SVG.
const PLOTLY_UID_TOKEN = "PLOTLY-UID";

// The tokens which replace the creation date of a PDF, and its file ID.
const PDF_DATE_TOKEN = "(PDF-DATE)";
const PDF_ID_TOKEN = "/ID [PDF-ID]";

// The cases, by their names, in the order in which a driver makes them.
const CASE_DEFINITIONS: ReadonlyMap<string, CaseDefinition> = new Map<string, CaseDefinition>([
    ["compile", { call: "compile", make_arguments: async () => [await points_message(), SIZE], error_kind: null }],
    ["render_graph_png", render_points_definition("PngFormat")],
    ["render_graph_svg", render_points_definition("SvgFormat")],
    ["render_graph_pdf", render_points_definition("PdfFormat")],
    [
        "render_heatmap_png",
        { call: "render_graph", make_arguments: () => [heatmap_message(), "PngFormat", SIZE], error_kind: null },
    ],
    ["place_heatmap", { call: "place_heatmap", make_arguments: () => [heatmap_message()], error_kind: null }],
    ["render_figure_png", { call: "render_figure", make_arguments: compiled_figure_arguments, error_kind: null }],
    [
        "invalid_graph",
        {
            call: "render_graph",
            make_arguments: () => [invalid_message(), "PngFormat", SIZE],
            error_kind: "invalid_graph",
        },
    ],
    [
        "missing_font",
        {
            call: "render_graph",
            make_arguments: async () => [graph_message(points_graph(await missing_font())), "PngFormat", SIZE],
            error_kind: "font_load",
        },
    ],
    ["validate", { call: "validate", make_arguments: async () => [await points_message()], error_kind: null }],
    ["validate_invalid", { call: "validate", make_arguments: () => [invalid_message()], error_kind: "invalid_graph" }],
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
            return [`the page's own call failed: ${preview(expected.error)}`]; // UNTESTED
        }
        if (!is_record(reply) || !("error" in reply)) {
            return [`the reply isn't an error: ${preview(reply)}`];
        }
        return JSON.stringify(reply["error"]) === JSON.stringify(expected.error)
            ? []
            : [`the reply's error is ${preview(reply["error"])}, not ${preview(expected.error)}`];
    }
    if (definition.error_kind !== null) {
        return [`the page's own call didn't fail with an error of the kind ${definition.error_kind}`]; // UNTESTED
    }
    if (!is_record(reply)) {
        return [`the reply isn't an object: ${preview(reply)}`]; // UNTESTED
    }
    if ("error" in reply) {
        return [`the reply is an error: ${preview(reply["error"])}`];
    }
    return reply_problems(expected, reply);
}

// The problems of the reply of a call which succeeded, against the page's own reply.
function reply_problems(expected: CallReply, reply: Record<string, unknown>): string[] {
    const problems: string[] = [];
    for (const [key, expected_value] of Object.entries(expected)) {
        const value = reply[key];
        const is_same =
            key === "content" && "format" in expected
                ? normalized_content(expected.format, value) === normalized_content(expected.format, expected_value)
                : value === expected_value;
        if (!is_same) {
            problems.push(`the reply's ${key} is ${preview(value)}, not ${preview(expected_value)}`);
        }
    }
    return problems;
}

// The content of a drawing as any render of its figure gives it, so 2 renders give the same content (see
// `normalized_svg` and `normalized_pdf`), or undefined if it isn't a string.
function normalized_content(format: StaticFormat, content: unknown): string | undefined {
    if (typeof content !== "string") {
        return undefined;
    }
    switch (format) {
        case "PngFormat":
            return content;
        case "SvgFormat":
            return normalized_svg(content);
        case "PdfFormat":
            return normalized_pdf(content);
    }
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
async function made_call(call: CaseCall, call_arguments: readonly unknown[]): Promise<CallReply | ExportError> {
    switch (call) {
        case "validate":
            return SomeGraphsExport.validate(call_arguments[0]);
        case "compile":
            return SomeGraphsExport.compile(
                call_arguments[0],
                call_arguments[1] as SomeGraphsModule.MaybePixelSizeOptions,
            );
        case "render_graph":
            return SomeGraphsExport.render_graph(
                call_arguments[0],
                call_arguments[1] as StaticFormat,
                call_arguments[2] as SomeGraphsModule.MaybePixelSizeOptions,
            );
        case "render_figure":
            return SomeGraphsExport.render_figure(
                call_arguments[0] as string,
                call_arguments[1] as StaticFormat,
                call_arguments[2] as string,
            );
        case "place_heatmap":
            return SomeGraphsExport.place_heatmap(call_arguments[0]);
    }
}

// The definition of a case which renders the points graph in a format.
function render_points_definition(format: StaticFormat): CaseDefinition {
    return {
        call: "render_graph",
        make_arguments: async () => [await points_message(), format, SIZE],
        error_kind: null,
    };
}

// The arguments of a render of the figure which the page compiles from the points graph.
async function compiled_figure_arguments(): Promise<unknown[]> {
    const reply = await SomeGraphsExport.compile(await points_message(), SIZE);
    if ("error" in reply) {
        throw new Error(`can't compile the points graph: ${reply.error.message}`); // UNTESTED
    }
    return [reply.figure, "PngFormat", reply.sizes];
}

// The parsed page message of the points graph, in the test page's font.
async function points_message(): Promise<unknown> {
    return graph_message(points_graph(await page_font()));
}

// The test page's font, fetched once in the page's life to compute its integrity.
let page_font_fetch: Promise<SomeGraphsModule.BundledFont> | undefined;

// The test page's font, from the URL in the page's fragment, with the integrity of its bytes.
function page_font(): Promise<SomeGraphsModule.BundledFont> {
    page_font_fetch ??= fetched_page_font();
    return page_font_fetch;
}

// Fetch the test page's font, and compute its integrity. Fail if the page's fragment has no `font_url`.
async function fetched_page_font(): Promise<SomeGraphsModule.BundledFont> {
    const url = PAGE_PARAMETERS.get("font_url");
    if (url === null) {
        throw new Error("the fragment of the test page has no font_url"); // UNTESTED
    }
    const response = await fetch(url, { mode: "cors" });
    if (!response.ok) {
        const status = String(response.status); // UNTESTED
        throw new Error(`can't fetch the font of the test page: ${url}\nits status is ${status}`); // UNTESTED
    }
    const digest = await crypto.subtle.digest("SHA-384", await response.arrayBuffer());
    const integrity = `sha384-${SomeGraphs.base64(new Uint8Array(digest))}`;
    return new SomeGraphs.BundledFont({ family: "Lato", url, integrity });
}

// A font whose file doesn't exist, on the server of the test page's font.
async function missing_font(): Promise<SomeGraphsModule.BundledFont> {
    const font = await page_font();
    return new SomeGraphs.BundledFont({
        family: font.family,
        url: new URL(MISSING_FONT_FILE, font.url).href,
        integrity: font.integrity,
    });
}

// A points graph whose texts are in a bundled font.
function points_graph(font: SomeGraphsModule.BundledFont): SomeGraphsModule.PointsGraph {
    const graph = new SomeGraphs.PointsGraph({
        data: {
            figure_title: "Cells",
            x: { vector: [1, 2, 3, 4], title: "UMAP 1" },
            y: { vector: [4, 3, 5, 1], title: "UMAP 2" },
        },
    });
    graph.configuration.figure.font_family = "Lato, sans-serif";
    graph.configuration.figure.fonts = [font];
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
    return JSON.parse(SomeGraphs.page_message(SomeGraphs.to_wire(graph, { name: "graph" })));
}

// An SVG as any render of its figure gives it, so 2 renders give the same text. Plotly's random id of the figure (in
// the id of its `defs`, and in about 20 other ids) is replaced by one token. The attributes of the root are sorted,
// since Plotly writes them in either of 2 orders.
function normalized_svg(svg: string): string {
    const uid = /<defs id="defs-([0-9a-z]+)"/.exec(svg)?.[1];
    const without_uid = uid === undefined ? svg : svg.replaceAll(uid, PLOTLY_UID_TOKEN);
    return without_uid.replace(/<svg\b([^>]*)>/, (root, attributes: string) => {
        const attribute_pattern = /\s+[^\s=]+="[^"]*"/g;
        if (attributes.replace(attribute_pattern, "").trim() !== "") {
            return root; // UNTESTED
        }
        const sorted = [...attributes.matchAll(attribute_pattern)].map(([attribute]) => attribute.trim()).sort();
        return `<svg ${sorted.join(" ")}>`;
    });
}

// The text of a PDF's bytes (in base64) as any render of its figure gives it, so 2 renders give the same text. Its
// creation date, and its file ID, which PDFKit derives from the date, are replaced by tokens.
function normalized_pdf(pdf: string): string {
    // The PDF's structure is ASCII. Each other byte is read as one character.
    const text = new TextDecoder("latin1").decode(SomeGraphs.base64_bytes(pdf));
    return text
        .replaceAll(/\(D:\d{14}Z\)/g, PDF_DATE_TOKEN)
        .replaceAll(/\/ID \[<[0-9a-f]+> <[0-9a-f]+>\]/g, PDF_ID_TOKEN);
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

if (PAGE_PARAMETERS.has("missing_feature")) {
    somegraphs_missing_features.push("a feature which the test page fakes as missing");
}

globalThis.SomeGraphsExportTest = { cases, check, hang, draw_past_limit, slow };
