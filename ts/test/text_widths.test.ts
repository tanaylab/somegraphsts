import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { set_text_measurer, text_width } from "../src/render/text_widths.ts";
import { FigureConfiguration, FontConfiguration } from "../src/schema/types.ts";

// The default font family of a figure.
const FONT_FAMILY = new FigureConfiguration().font_family;

// A regular font of 12 pixels.
const FONT_12 = new FontConfiguration({ size: 12 });

// A regular font of 10 pixels.
const FONT_10 = new FontConfiguration({ size: 10 });

// The globals of a browser which the canvas measurer uses.
const browser_globals = globalThis as unknown as Record<string, unknown>;

// The texts which a measurer measured, each with its font and family, or its canvas's font.
const measured: string[] = [];

// The style of a font as a measurer records it: `b` if it is bold and `i` if it is italic, else `-` for each.
function font_style(font: FontConfiguration): string {
    return `${font.is_bold ? "b" : "-"}${font.is_italic ? "i" : "-"}`;
}

// A measurer which records what it measures. A text's width is its length times the font size.
function recording_measurer(text: string, font: FontConfiguration, font_family: string): number {
    measured.push(`${text} ${String(font.size)}${font_style(font)} ${font_family}`);
    return text.length * font.size;
}

// A stub 2D context of a canvas, which records what it measures. A text's width is its length.
class StubContext {
    font = "";

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    measureText(text: string): { width: number } {
        measured.push(`${text} ${this.font}`);
        return { width: text.length };
    }
}

// A stub canvas, whose 2D context is a stub or null.
class StubCanvas {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    getContext(): StubContext | null {
        return has_context ? new StubContext() : null;
    }
}

// Whether a stub canvas has a 2D context.
let has_context = true;

afterEach(() => {
    measured.length = 0;
    has_context = true;
    set_text_measurer(null);
    for (const name of ["document", "OffscreenCanvas"]) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the globals of a browser.
        delete browser_globals[name];
    }
});

describe("text_width", () => {
    it("measures with the measurer which is set, each text, font and family once", () => {
        set_text_measurer(recording_measurer);
        const bold = new FontConfiguration({ size: 12, is_bold: true });
        const italic = new FontConfiguration({ size: 12, is_italic: true });
        const bold_italic = new FontConfiguration({ size: 12, is_bold: true, is_italic: true });
        for (let pass = 0; pass < 2; pass += 1) {
            assert.equal(text_width("ab", FONT_12, "A"), 24);
            assert.equal(text_width("ab", FONT_10, "A"), 20);
            assert.equal(text_width("ab", FONT_12, "B"), 24);
            assert.equal(text_width("ab", bold, "A"), 24);
            assert.equal(text_width("ab", italic, "A"), 24);
            assert.equal(text_width("ab", bold_italic, "A"), 24);
        }
        assert.deepEqual(measured, ["ab 12-- A", "ab 10-- A", "ab 12-- B", "ab 12b- A", "ab 12-i A", "ab 12bi A"]);
    });

    it("keeps apart a family and a text which spell the same key otherwise", () => {
        set_text_measurer(recording_measurer);
        text_width("b c", FONT_12, "a");
        text_width("c", FONT_12, "a b");
        text_width('" c', FONT_12, 'a"');
        assert.deepEqual(measured, ["b c 12-- a", "c 12-- a b", '" c 12-- a"']);
    });

    it("measures again after a measurer is set", () => {
        set_text_measurer(recording_measurer);
        text_width("ab", FONT_12, "A");
        set_text_measurer(recording_measurer);
        text_width("ab", FONT_12, "A");
        assert.deepEqual(measured, ["ab 12-- A", "ab 12-- A"]);
    });

    it("empties the cache when it is full", () => {
        set_text_measurer(recording_measurer);
        for (let index = 0; index <= 100_000; index += 1) {
            text_width(String(index), FONT_12, "A");
        }
        text_width("0", FONT_12, "A");
        assert.equal(measured.length, 100_002);
        assert.equal(measured.at(-1), "0 12-- A");
    });

    it("measures by default with a canvas of the document, in the font and the family", () => {
        browser_globals["document"] = {
            // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
            createElement: (name: string) => {
                assert.equal(name, "canvas");
                return new StubCanvas();
            },
        };
        const font = new FontConfiguration({ size: 14 });
        assert.equal(text_width("abc", font, FONT_FAMILY), 3);
        assert.equal(text_width("abc", font, "Lato, sans-serif"), 3);
        assert.equal(text_width("abc", new FontConfiguration({ size: 14, is_bold: true }), "Lato"), 3);
        assert.equal(text_width("abc", new FontConfiguration({ size: 14, is_italic: true }), "Lato"), 3);
        assert.equal(text_width("abc", new FontConfiguration({ size: 14, is_bold: true, is_italic: true }), "Lato"), 3);
        assert.deepEqual(measured, [
            `abc 14px ${FONT_FAMILY}`,
            "abc 14px Lato, sans-serif",
            "abc bold 14px Lato",
            "abc italic 14px Lato",
            "abc italic bold 14px Lato",
        ]);
    });

    it("measures by default with an offscreen canvas without a document", () => {
        browser_globals["OffscreenCanvas"] = StubCanvas;
        assert.equal(text_width("abcd", new FontConfiguration({ size: 9 }), FONT_FAMILY), 4);
        assert.deepEqual(measured, [`abcd 9px ${FONT_FAMILY}`]);
    });

    it("fails by default without a canvas", () => {
        const error = new Error(
            "can't measure texts without a canvas: set a text measurer first (see set_text_measurer)",
        );
        assert.throws(() => text_width("a", FONT_12, FONT_FAMILY), error);
        browser_globals["OffscreenCanvas"] = StubCanvas;
        has_context = false;
        assert.throws(() => text_width("a", FONT_12, FONT_FAMILY), error);
    });
});
