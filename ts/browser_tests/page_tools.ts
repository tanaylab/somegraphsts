// The code which the tests of the standalone and the small pages share: their fixtures, and what a page drew.
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import type { BundledFont } from "../src/schema/types.ts";
import { read_graph_input, wire_case_value } from "../test/parity_fixtures.ts";

/** The root of the repository. */
export const ROOT = join(import.meta.dirname, "..", "..");

/** A fixture of each kind of graph, by its kind. */
export const KIND_FIXTURES: readonly (readonly [string, string])[] = [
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

/**
 * The graph of a fixture.
 *
 * @param name The fixture's name.
 * @returns The graph.
 */
export function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

/**
 * A points graph which bundles a font of Lato, and draws all its texts in it.
 *
 * @param font The font.
 * @returns The graph.
 */
export function lato_graph(font: BundledFont): DrawnGraph {
    const graph = fixture_graph("points");
    graph.configuration.figure.font_family = "Lato, sans-serif";
    graph.configuration.figure.fonts = [font];
    return graph;
}

/**
 * The size of the figure which Plotly drew in the page, from its SVG.
 *
 * @param page The page.
 * @returns The width and the height, or null before the figure is drawn.
 */
export async function drawn_size(page: Page): Promise<readonly [number, number] | null> {
    return page.evaluate(() => {
        const svg = document.querySelector("#somegraphs-graph svg.main-svg");
        return svg === null ? null : ([Number(svg.getAttribute("width")), Number(svg.getAttribute("height"))] as const);
    });
}

/**
 * The size of the page's window.
 *
 * @param page The page.
 * @returns The width and the height.
 */
export async function window_size(page: Page): Promise<readonly [number, number]> {
    return page.evaluate(() => [window.innerWidth, window.innerHeight] as const);
}

/**
 * The font faces of the page.
 *
 * @param page The page.
 * @returns The family and the status of each face.
 */
export async function font_faces(page: Page): Promise<string[][]> {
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

/**
 * Expect the page to have loaded Lato as its only font face, and to draw the figure's texts in it. Only Chromium tells
 * which fonts drew the texts (through its DevTools protocol). In another engine, the page must have the font of
 * "12px Lato" without loading anything.
 *
 * @param page The page.
 * @param browser_name The name of the page's browser engine.
 */
export async function expect_drawn_in_lato(page: Page, browser_name: string): Promise<void> {
    expect(await font_faces(page)).toEqual([["Lato", "loaded"]]);
    if (browser_name === "chromium") {
        expect(await drawn_fonts(page)).toEqual(["Lato (web font)"]);
    } else {
        expect(await page.evaluate(() => document.fonts.check("12px Lato"))).toBe(true);
    }
}

/**
 * The text of the page's graph element.
 *
 * @param page The page.
 * @returns The text, or undefined without the element.
 */
export async function graph_element_text(page: Page): Promise<string | undefined> {
    return page.evaluate(() => document.getElementById("somegraphs-graph")?.textContent);
}
