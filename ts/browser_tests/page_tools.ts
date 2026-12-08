// The code which the tests of the standalone and the small pages share: their fixtures, what a page drew, and the error
// box it shows (which the tests of `show_graph` also read).
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

import { type DrawnGraph, validate_graph } from "../src/render/graphs.ts";
import { InvalidGraphError } from "../src/render/validations.ts";
import type { BundledFont } from "../src/schema/types.ts";
import { read_graph_input, read_invalid_fixture, wire_case_value } from "../test/parity_fixtures.ts";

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

// A font which Chromium drew a text with: its family, its PostScript name, and whether it is a web font.
interface DrawnFont {
    readonly family: string;
    readonly postscript_name: string;
    readonly is_web_font: boolean;
}

// The fonts which Chromium drew the texts which a CSS selector picks with. This uses Chromium's DevTools protocol.
async function drawn_fonts(page: Page, selector: string): Promise<DrawnFont[]> {
    const session = await page.context().newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const document_node = await session.send("DOM.getDocument", { depth: -1 });
    const texts = await session.send("DOM.querySelectorAll", { nodeId: document_node.root.nodeId, selector });
    const fonts: DrawnFont[] = [];
    for (const node_id of texts.nodeIds) {
        for (const font of (await session.send("CSS.getPlatformFontsForNode", { nodeId: node_id })).fonts) {
            fonts.push({
                family: font.familyName,
                postscript_name: font.postScriptName,
                is_web_font: font.isCustomFont,
            });
        }
    }
    await session.detach();
    return fonts;
}

/**
 * The PostScript names of the fonts (e.g. `Lato-Bold`) which Chromium drew the texts which a CSS selector picks with,
 * each once. This uses Chromium's DevTools protocol.
 *
 * @param page The page.
 * @param selector The CSS selector of the texts.
 * @returns The names.
 */
export async function drawn_postscript_names(page: Page, selector: string): Promise<string[]> {
    return [...new Set((await drawn_fonts(page, selector)).map((font) => font.postscript_name))];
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
        const fonts = await drawn_fonts(page, "#somegraphs-graph svg text");
        expect([...new Set(fonts.map((font) => `${font.family}${font.is_web_font ? " (web font)" : ""}`))]).toEqual([
            "Lato (web font)",
        ]);
    } else {
        expect(await page.evaluate(() => document.fonts.check("12px Lato"))).toBe(true);
    }
}

/** The name of the fixture of a graph which can't be drawn. */
export const INVALID_FIXTURE = "points.invalid.continuous.explicit";

/**
 * The graph which can't be drawn, of {@link INVALID_FIXTURE}.
 *
 * @returns The graph.
 */
export function invalid_graph(): DrawnGraph {
    return wire_case_value(read_invalid_fixture(INVALID_FIXTURE)) as DrawnGraph;
}

/**
 * The lines of the error box which shows the error of a graph which can't be drawn: the title, the kind, the path and
 * the message.
 *
 * @param graph The graph.
 * @returns The lines.
 */
export function invalid_graph_lines(graph: DrawnGraph): string[] {
    try {
        validate_graph(graph);
    } catch (error) {
        if (error instanceof InvalidGraphError) {
            return ["This graph can't be drawn", "The graph is invalid.", `Field: ${error.path}`, error.message];
        }
        throw error;
    }
    throw new Error("the graph can be drawn");
}

/** An error box which a page shows (see `show_error`). */
export interface ErrorBox {
    /** The text of each line of the box: its title, the kind of the error, the path (if any), and the message. */
    readonly lines: readonly string[];
    /** The tag and the inline style of the box, and of each element in it, in order. */
    readonly nodes: readonly (readonly [string, string | null])[];
    /** The computed colors of the box: of its background, and of its text. */
    readonly colors: readonly [string, string];
    /** The computed `white-space` of the message. */
    readonly message_white_space: string;
}

/**
 * The error box which an element of the page shows: the box itself, or the box which a layer over a figure holds.
 *
 * @param page The page.
 * @param selector The CSS selector of the element. By default, the graph element of a page which `graph_to_html` wrote.
 * @returns The box, or null if the element shows none.
 */
export async function shown_error_box(page: Page, selector = "#somegraphs-graph"): Promise<ErrorBox | null> {
    return page.evaluate((element_selector) => {
        const element = document.querySelector(element_selector);
        const box = [...(element?.querySelectorAll("div") ?? [])].find(
            (node) => node.firstElementChild?.textContent === "This graph can't be drawn",
        );
        if (box === undefined) {
            return null;
        }
        const box_style = getComputedStyle(box);
        const message = box.lastElementChild;
        return {
            lines: [...box.children].map((line) => line.textContent),
            nodes: [box, ...box.querySelectorAll("*")].map(
                (node) => [node.tagName, node.getAttribute("style")] as const,
            ),
            colors: [box_style.backgroundColor, box_style.color] as const,
            message_white_space: message === null ? "" : getComputedStyle(message).whiteSpace,
        };
    }, selector);
}
