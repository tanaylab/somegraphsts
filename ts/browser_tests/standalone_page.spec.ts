import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page, test } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import { UNITS_PER_EM } from "../src/render/lato_metrics.ts";
import {
    graph_to_html,
    type GraphToHtmlOptions,
    type PageAssets,
    placeholder,
    PLACEHOLDER_NAMES,
} from "../src/render/pages.ts";
import { text_width } from "../src/render/text_widths.ts";
import { PointsGraph } from "../src/schema/types.ts";
import {
    read_graph_input,
    read_graph_placement,
    read_invalid_fixture,
    wire_case_value,
} from "../test/parity_fixtures.ts";

// The root of the repository.
const ROOT = join(import.meta.dirname, "..", "..");

// The assets of the pages: the published template and classic-script bundle, the pinned plotly.js, and the font.
const ASSETS: PageAssets = {
    template: readFileSync(join(ROOT, "dist", "js", "somegraphs.standalone.html"), "utf8"),
    plotly: readFileSync(join(ROOT, "ts", "node_modules", "plotly.js-dist-min", "plotly.min.js"), "utf8"),
    somegraphs: readFileSync(join(ROOT, "dist", "js", "somegraphs.iife.js"), "utf8"),
    lato: readFileSync(join(ROOT, "fonts", "Lato-Regular.ttf")),
};

// A fixture of each kind of graph, by its kind.
const KIND_FIXTURES: readonly (readonly [string, string])[] = [
    ["points", "points"],
    ["points with labels", "points.labels"],
    ["line", "line"],
    ["lines", "lines"],
    ["bars", "bars.vertical"],
    ["series bars", "series_bars.vertical"],
    ["distribution", "distribution.name"],
    ["distributions", "distributions.hovers"],
    ["heatmap", "heatmap.names"],
];

// The most a width which `measureText` gives may differ from `text_width`, in font units.
const WIDTH_TOLERANCE = 1e-3;

// The 2 pairs whose `measureText` width differs from `text_width`: by how much `measureText` exceeds `text_width`, in
// font units.
const KNOWN_DIFFERENCES: ReadonlyMap<string, number> = new Map([
    [String.fromCodePoint(0xed, 0x203c), -23],
    [String.fromCodePoint(0xee, 0x203c), -19],
]);

// The texts of the measureText check: words, numbers, mixed case, punctuation, kerning pairs, ligatures, the soft
// hyphen, and each character of the Latin-1 range alone and between letters.
const SOFT_HYPHEN = String.fromCodePoint(0xad);
const LATIN_1 = Array.from({ length: 0x100 - 0xa0 }, (_value, index) => String.fromCodePoint(0xa0 + index));
const MEASURED_TEXTS: readonly string[] = [
    "Hello",
    "world",
    "The quick brown fox jumps over the lazy dog",
    "gene expression",
    "UMAP 1",
    "0",
    "50",
    "100",
    "3.14159",
    "-1.5e-10",
    "1,234,567",
    `${String.fromCodePoint(0x2212)}42`,
    "MiXeD CaSe",
    "McLuffy",
    "iPhone",
    "(a, b) [c; d] {e: f}",
    `"quoted" 'single'`,
    "a/b\\c 50% #1 @home & co.",
    "x*y+z=w ~`!?_|^<>",
    "AV To Ta WA Yo LT P. F, r. y.",
    "AVAWAY",
    "fi ffi fl ff ft tt ti",
    "office affine fluffy often attic",
    `hy${SOFT_HYPHEN}phen`,
    `f${SOFT_HYPHEN}i`,
    `A${SOFT_HYPHEN}V`,
    LATIN_1.join(""),
    ...LATIN_1,
    ...LATIN_1.map((character) => `A${character}V`),
    ...LATIN_1.map((character) => `f${character}T`),
    ...KNOWN_DIFFERENCES.keys(),
];

// The directory of the pages which the tests write.
let pages_directory = "";

test.beforeAll(() => {
    pages_directory = mkdtempSync(join(tmpdir(), "somegraphs-pages-"));
});

test.afterAll(() => {
    rmSync(pages_directory, { recursive: true });
});

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// Write the standalone page of a graph. Return its URL.
function write_page(name: string, graph: DrawnGraph, options: GraphToHtmlOptions = {}): string {
    const path = join(pages_directory, `${name}.html`);
    writeFileSync(path, graph_to_html(graph, ASSETS, options));
    return pathToFileURL(path).href;
}

// Open a page from its URL, with every other request blocked. Return the other requests it attempts, as it attempts
// them, and the errors it throws.
async function open_offline(page: Page, url: string): Promise<{ requests: string[]; errors: Error[] }> {
    const requests: string[] = [];
    const errors: Error[] = [];
    page.on("request", (request) => {
        if (request.url() !== url) {
            requests.push(request.url());
        }
    });
    page.on("pageerror", (error) => {
        errors.push(error);
    });
    await page.route("**/*", (route) => (route.request().url() === url ? route.continue() : route.abort()));
    await page.goto(url);
    return { requests, errors };
}

// The size of the figure which Plotly drew in the page, from its SVG, or null before it is drawn.
async function drawn_size(page: Page): Promise<readonly [number, number] | null> {
    return page.evaluate(() => {
        const svg = document.querySelector("#somegraphs-graph svg.main-svg");
        return svg === null ? null : ([Number(svg.getAttribute("width")), Number(svg.getAttribute("height"))] as const);
    });
}

// The size of the page's window.
async function window_size(page: Page): Promise<readonly [number, number]> {
    return page.evaluate(() => [window.innerWidth, window.innerHeight] as const);
}

// The font faces of the page: the family and the status of each.
async function font_faces(page: Page): Promise<string[][]> {
    return page.evaluate(() => {
        const faces: string[][] = [];
        document.fonts.forEach((face) => faces.push([face.family, face.status]));
        return faces;
    });
}

// The fonts which Chromium drew the figure's texts with, each as its family and whether it is a web font. This uses
// Chromium's DevTools protocol.
async function drawn_fonts(page: Page): Promise<string[]> {
    const session = await page.context().newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const document_node = await session.send("DOM.getDocument", { depth: -1 });
    const texts = await session.send("DOM.querySelectorAll", {
        nodeId: document_node.root.nodeId,
        selector: "#somegraphs-graph svg text",
    });
    const fonts = new Set<string>();
    for (const node_id of texts.nodeIds) {
        for (const font of (await session.send("CSS.getPlatformFontsForNode", { nodeId: node_id })).fonts) {
            fonts.add(`${font.familyName}${font.isCustomFont ? " (web font)" : ""}`);
        }
    }
    await session.detach();
    return [...fonts];
}

test("the published bundle holds no placeholder of the page template", () => {
    for (const name of PLACEHOLDER_NAMES) {
        expect(ASSETS.somegraphs.includes(placeholder(name))).toBe(false);
    }
});

for (const [kind, name] of KIND_FIXTURES) {
    test(`a standalone page of ${kind} draws offline at the window's size, and again when resized`, async ({
        page,
    }) => {
        const graph = fixture_graph(name);
        if (graph instanceof PointsGraph) {
            // The labels' fixtures are of a fixed size, which the page keeps.
            graph.configuration.figure.size = { width: null, height: null };
        }
        const options = name.startsWith("heatmap") ? { placement: read_graph_placement(name) } : {};
        const { requests, errors } = await open_offline(page, write_page(name, graph, options));
        await expect.poll(() => drawn_size(page)).toEqual(await window_size(page));

        expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
        expect(await drawn_fonts(page)).toEqual(["Lato (web font)"]);

        await page.setViewportSize({ width: 900, height: 650 });
        await expect.poll(() => drawn_size(page)).toEqual([900, 650]);
        expect(requests).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test("a standalone page shows the error of an invalid graph", async ({ page }) => {
    const graph = wire_case_value(read_invalid_fixture("points.invalid.continuous.explicit")) as DrawnGraph;
    const { requests, errors } = await open_offline(page, write_page("invalid", graph));
    await expect.poll(() => errors.length).toBe(1);
    const error = errors[0] as Error;
    expect(error.message).not.toBe("");
    const shown = await page.evaluate(() => document.getElementById("somegraphs-graph")?.textContent);
    expect(shown).toBe(`InvalidGraphError: ${error.message}`);
    expect(await drawn_size(page)).toBeNull();
    expect(requests).toEqual([]);
});

test("text_width equals measureText in the standalone page's Lato, except for 2 known pairs", async ({ page }) => {
    const { requests } = await open_offline(page, write_page("measure", fixture_graph("points")));
    await expect.poll(() => drawn_size(page)).not.toBeNull();
    const font = `${String(UNITS_PER_EM)}px Lato`;
    const widths = await page.evaluate(
        ([texts, canvas_font]) => {
            const context = document.createElement("canvas").getContext("2d");
            if (context === null) {
                throw new Error("no 2D context");
            }
            context.font = canvas_font;
            return texts.map((text) => context.measureText(text).width);
        },
        [MEASURED_TEXTS, font] as const,
    );
    // At a font size of one em, a pixel is a font unit.
    const differences = MEASURED_TEXTS.map(
        (text, index) => [text, (widths[index] as number) - text_width(text, UNITS_PER_EM)] as const,
    );
    const unknown = differences.filter(
        ([text, difference]) => Math.abs(difference - (KNOWN_DIFFERENCES.get(text) ?? 0)) >= WIDTH_TOLERANCE,
    );
    expect(unknown).toEqual([]);
    expect(requests).toEqual([]);
});
