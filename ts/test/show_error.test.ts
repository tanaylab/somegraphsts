import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { FontLoadError } from "../src/render/bundled_fonts.ts";
import { show_error } from "../src/render/show_graph.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { create_stub_element, StubNode } from "./dom_stubs.ts";

// The globals of a page which `show_error` uses.
const page_globals = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
    page_globals["document"] = { createElement: create_stub_element };
});

afterEach(() => {
    delete page_globals["document"];
});

// Show an error in a stub element which holds a text, and return its only child: the box.
function shown_box(error: unknown): StubNode {
    const element = new StubNode("div", "the element's text");
    show_error(element as unknown as HTMLElement, error);
    assert.equal(element.children.length, 1);
    return element.children[0] as StubNode;
}

// The tag and the text of each child of a box.
function box_lines(box: StubNode): (readonly [string, string])[] {
    return box.children.map((child) => [child.tag, child.textContent] as const);
}

// The inline style of a node.
function style_of(node: StubNode | undefined): string {
    return node?.attributes.get("style") ?? "";
}

describe("show_error", () => {
    it("shows an invalid graph's error: the title, the kind, the path, and the message with its line breaks", () => {
        const message = "the first line\n    the second line\n";
        const box = shown_box(new InvalidGraphError(["data", "xs", 3], message));
        assert.deepEqual(box_lines(box), [
            ["div", "This graph can't be drawn"],
            ["div", "The graph is invalid."],
            ["div", "Field: graph.data.xs[3]"],
            ["pre", message],
        ]);
        const path_code = box.children[2]?.children[1];
        assert.equal(path_code?.tag, "code");
        assert.match(style_of(path_code), /^font-family: ui-monospace, .*monospace;$/);
        const message_block = box.children[3];
        assert.match(style_of(message_block), /overflow: auto; white-space: pre; /);
        assert.match(style_of(message_block), /font: 13px\/1.4 ui-monospace, .*monospace;$/);
        assert.match(style_of(box), /^box-sizing: border-box; max-width: 100%; max-height: 100%; overflow: auto; /);
        assert.match(style_of(box), / color-scheme: light dark; background-color: Canvas; color: CanvasText; /);
        assert.match(style_of(box), / user-select: text;$/);
    });

    it("shows an invalid graph's error which isn't at a place in the graph, without a path", () => {
        assert.deepEqual(box_lines(shown_box(new InvalidGraphError(null, "not a sink: PointsGraph"))), [
            ["div", "This graph can't be drawn"],
            ["div", "The graph is invalid."],
            ["pre", "not a sink: PointsGraph"],
        ]);
    });

    it("shows a font's error, without a path", () => {
        const message = "can't fetch the font: https://fonts.example/a.woff2\nTypeError: fetch failed";
        assert.deepEqual(box_lines(shown_box(new FontLoadError(message))), [
            ["div", "This graph can't be drawn"],
            ["div", "A font of the graph can't be loaded."],
            ["pre", message],
        ]);
    });

    it("shows any other error, or a thrown value which isn't an error, as an internal error", () => {
        assert.deepEqual(box_lines(shown_box(new TypeError("no such thing"))), [
            ["div", "This graph can't be drawn"],
            ["div", "Internal error."],
            ["pre", "no such thing"],
        ]);
        assert.deepEqual(box_lines(shown_box("a thrown text")), [
            ["div", "This graph can't be drawn"],
            ["div", "Internal error."],
            ["pre", "a thrown text"],
        ]);
    });

    it("replaces the box which the element shows already", () => {
        const element = new StubNode("div");
        show_error(element as unknown as HTMLElement, new Error("the first error"));
        show_error(element as unknown as HTMLElement, new Error("the second error"));
        assert.equal(element.children.length, 1);
        assert.equal(element.children[0]?.children[2]?.textContent, "the second error");
        assert.deepEqual(element.style, { position: "", isolation: "" });
    });
});
