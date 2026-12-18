// The cases of the page fixture, whose files `make page_fixture` writes in scripts/test/pages. Every language's page
// writer passes them (see "Pages" in ts/usage.md). Together, they cover each rule of filling the page templates.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { base64, base64_bytes, type GraphToHtmlOptions, type PageAssets } from "../src/render/pages.ts";
import { BundledFont, from_wire, type PointsGraph, to_wire } from "../src/schema/types.ts";
import type { Wire } from "../src/wire.ts";
import { read_graph_input, read_graph_placement, wire_case_value } from "./parity_fixtures.ts";

/** The directory of the files of the page fixture. */
export const PAGE_FIXTURE = join(import.meta.dirname, "..", "..", "scripts", "test", "pages");

/** A case of the page fixture: a graph, the files of its page, and the options of its writing. */
export interface PageCase {
    /** The name of the case, which names its file. */
    readonly name: string;
    /** The graph. */
    readonly graph: DrawnGraph;
    /** The files of the page. */
    readonly assets: PageAssets;
    /** The options of the writing. A heatmap graph always has its placement. */
    readonly options: GraphToHtmlOptions;
}

/** A wire form in a file of the page fixture: its JSON text, and its buffers in base64. */
export interface FixtureWire {
    readonly json: string;
    readonly buffers: readonly string[];
}

/** The inputs of a case in its file: all that a page writer of any language needs. */
export interface PageFixtureInputs {
    /** The text of the page template. */
    readonly template: string;
    /** Whether the page is standalone, or small. */
    readonly is_standalone: boolean;
    /** The title of the page, or null for none. */
    readonly title: string | null;
    /** The base path of the page's downloads, or null for the default. */
    readonly base_path: string | null;
    /** The wire form of the graph. */
    readonly graph: FixtureWire;
    /** The wire form of the placement of a heatmap graph, or null for a graph of another kind. */
    readonly placement: FixtureWire | null;
    /** The bytes of each font which the figure bundles, in base64, by its URL. Empty for a small page. */
    readonly fonts: Readonly<Record<string, string>>;
    /** The text of plotly.js, or null for a small page. */
    readonly plotly: string | null;
    /** The text of the bundle, or null for a small page. */
    readonly bundle: string | null;
}

/** The content of the file of a case: its inputs, and the exact text of its page. */
export interface PageFixtureFile {
    readonly inputs: PageFixtureInputs;
    readonly expected: string;
}

// The page templates, as the sources hold them. The filling doesn't depend on their URLs and integrities.
const STANDALONE_TEMPLATE = readFileSync(
    join(import.meta.dirname, "..", "src", "render", "standalone_page.html"),
    "utf8",
);
const SMALL_TEMPLATE = readFileSync(join(import.meta.dirname, "..", "src", "render", "small_page.html"), "utf8");

// Stand-ins for the scripts of a standalone page. Each holds the patterns which a JavaScript replacement string
// expands, so a filling which expands them fails.
const PLOTLY = "window.Plotly = { name: 'plotly $& $1 $$' };";
const BUNDLE = 'var SomeGraphs = { show_page() { return "a $\' $` replacement"; } };';

// A character outside ASCII, which the sources write as an escape.
const E_ACUTE = String.fromCodePoint(0xe9);

// A font of the figure of a standalone page, with the bytes of its file. The bytes give base64 with `+` and `/`.
function fixture_font(face: string, url: string, bytes: readonly number[]): [BundledFont, Uint8Array<ArrayBuffer>] {
    const font_bytes = Uint8Array.from(bytes);
    const font = new BundledFont({
        family: "Fixture Font",
        url,
        integrity: `sha256-${createHash("sha256").update(font_bytes).digest("base64")}`,
        is_bold: face === "bold",
        is_italic: face === "italic",
    });
    return [font, font_bytes];
}

// The fonts of the figure of the standalone case. The figure uses the regular and the bold faces, and not the italic
// one. It lists the regular font twice, by the same URL. The regular font's URL holds `<`, `"`, `\` and a character
// outside ASCII, which the fonts text writes by the pinned JSON form.
const [ITALIC_FONT, ITALIC_BYTES] = fixture_font("italic", "https://fonts.example/italic.ttf", [1, 2, 3]);
const [BOLD_FONT, BOLD_BYTES] = fixture_font("bold", "https://fonts.example/bold.woff2", [0xfb, 0xff, 0xbf, 4]);
const [REGULAR_FONT, REGULAR_BYTES] = fixture_font(
    "regular",
    `https://fonts.example/<regular>/"caf${E_ACUTE}"\\.ttf`,
    [0xff, 0xfe, 0xfd, 0xfc, 0xfb],
);

// The graph of a parity fixture.
function parity_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// A points graph whose figure title holds the texts which a page message escapes.
function titled_graph(): PointsGraph {
    const graph = parity_graph("points") as PointsGraph;
    graph.data.figure_title = `</script><!--a & b--> caf${E_ACUTE}`;
    return graph;
}

// A points graph which bundles the fixture's fonts.
function fonts_graph(): PointsGraph {
    const graph = parity_graph("points") as PointsGraph;
    graph.configuration.figure.fonts = [ITALIC_FONT, REGULAR_FONT, BOLD_FONT, REGULAR_FONT];
    return graph;
}

// The assets of a standalone page, with the bytes of all the fixture's fonts.
const STANDALONE_ASSETS: PageAssets = {
    template: STANDALONE_TEMPLATE,
    plotly: PLOTLY,
    somegraphs: BUNDLE,
    fonts: new Map([
        [ITALIC_FONT.url, ITALIC_BYTES],
        [BOLD_FONT.url, BOLD_BYTES],
        [REGULAR_FONT.url, REGULAR_BYTES],
    ]),
};

// The assets of a small page.
const SMALL_ASSETS: PageAssets = { template: SMALL_TEMPLATE };

/** The cases of the page fixture. */
export function page_cases(): PageCase[] {
    return [
        {
            name: "small.points",
            graph: parity_graph("points"),
            assets: SMALL_ASSETS,
            options: { is_standalone: false },
        },
        {
            name: "small.escapes",
            graph: titled_graph(),
            assets: SMALL_ASSETS,
            options: {
                is_standalone: false,
                title: "A & <B> $& $1 $$",
                base_path: `figures/<the> "umap" \\ caf${E_ACUTE}`,
            },
        },
        {
            name: "small.heatmap",
            graph: parity_graph("heatmap.hclust"),
            assets: SMALL_ASSETS,
            options: {
                is_standalone: false,
                placement: read_graph_placement("heatmap.hclust"),
                base_path: "heatmaps/clustered",
            },
        },
        {
            name: "standalone.fonts",
            graph: fonts_graph(),
            assets: STANDALONE_ASSETS,
            options: { title: "Fonts </title>", base_path: "fonts" },
        },
        {
            name: "standalone.heatmap",
            graph: parity_graph("heatmap.hclust"),
            assets: STANDALONE_ASSETS,
            options: { placement: read_graph_placement("heatmap.hclust") },
        },
    ];
}

// The wire form of a value in a file of the page fixture.
function fixture_wire(wire: Wire): FixtureWire {
    return { json: wire.json, buffers: wire.buffers.map((buffer) => base64(buffer)) };
}

/**
 * The inputs of a case in its file.
 *
 * @param page_case The case.
 * @returns The inputs.
 */
export function page_fixture_inputs(page_case: PageCase): PageFixtureInputs {
    const is_standalone = page_case.options.is_standalone ?? true;
    const fonts: [string, Uint8Array][] = is_standalone ? [...(page_case.assets.fonts ?? [])] : [];
    return {
        template: page_case.assets.template,
        is_standalone,
        title: page_case.options.title ?? null,
        base_path: page_case.options.base_path ?? null,
        graph: fixture_wire(to_wire(page_case.graph, "graph")),
        placement:
            page_case.options.placement === undefined
                ? null
                : fixture_wire(to_wire(page_case.options.placement, "placement")),
        fonts: Object.fromEntries(fonts.map(([url, bytes]) => [url, base64(bytes)])),
        plotly: is_standalone ? (page_case.assets.plotly ?? null) : null,
        bundle: is_standalone ? (page_case.assets.somegraphs ?? null) : null,
    };
}

/**
 * A case, from its inputs in its file. This is what a page writer of another language does with them.
 *
 * @param name The name of the case.
 * @param inputs The inputs.
 * @returns The case.
 */
export function page_case_of_inputs(name: string, inputs: PageFixtureInputs): PageCase {
    const graph = from_wire("Graph", inputs.graph.json, inputs.graph.buffers.map(base64_bytes));
    const options: GraphToHtmlOptions = { is_standalone: inputs.is_standalone };
    if (inputs.placement !== null) {
        options.placement = from_wire(
            "HeatmapGraphPlacement",
            inputs.placement.json,
            inputs.placement.buffers.map(base64_bytes),
        );
    }
    if (inputs.title !== null) {
        options.title = inputs.title;
    }
    if (inputs.base_path !== null) {
        options.base_path = inputs.base_path;
    }
    const assets: PageAssets = {
        template: inputs.template,
        ...(inputs.plotly === null ? {} : { plotly: inputs.plotly }),
        ...(inputs.bundle === null ? {} : { somegraphs: inputs.bundle }),
        fonts: new Map(Object.entries(inputs.fonts).map(([url, text]) => [url, base64_bytes(text)])),
    };
    return { name, graph, assets, options };
}

/**
 * The text of the file of a case. Each character outside ASCII is written as its JSON escape, so the file is ASCII.
 * The JSON text holds no control character but its line breaks, since its strings escape them.
 *
 * @param file The content of the file.
 * @returns The text.
 */
export function page_fixture_text(file: PageFixtureFile): string {
    const json = JSON.stringify(file, null, 4).replace(/[^\n -~]/g, (character) => {
        return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
    });
    return `${json}\n`;
}
