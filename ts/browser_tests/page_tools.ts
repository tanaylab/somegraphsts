// The code which the tests of the standalone and the small pages share: their fixtures, and what a page drew.
import { join } from "node:path";

import type { Page } from "@playwright/test";

import type { DrawnGraph } from "../src/render/graphs.ts";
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

/**
 * The text of the page's graph element.
 *
 * @param page The page.
 * @returns The text, or undefined without the element.
 */
export async function graph_element_text(page: Page): Promise<string | undefined> {
    return page.evaluate(() => document.getElementById("somegraphs-graph")?.textContent);
}
