import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { text_width } from "../src/render/text_widths.ts";

// Lato has 2000 units per em, so at this font size a width is in font units. The expected widths are Chromium's.
const FONT_UNITS = 2000;

describe("text_width", () => {
    it("measures the empty text as zero", () => {
        assert.equal(text_width(""), 0);
    });

    it("adds the advances of the characters", () => {
        assert.equal(text_width("A", FONT_UNITS), 1354);
        assert.equal(text_width("V", FONT_UNITS), 1354);
    });

    it("adds the kerning of a pair", () => {
        assert.equal(text_width("AV", FONT_UNITS), 2600);
        assert.equal(text_width("To", FONT_UNITS), 2071);
    });

    it("applies a ligature", () => {
        assert.equal(text_width("fi", FONT_UNITS), 1145);
        assert.equal(text_width("ffi", FONT_UNITS), 1775);
    });

    it("applies the ligature lookups in order", () => {
        assert.equal(text_width("tfi", FONT_UNITS), 1862);
        assert.equal(text_width("tff", FONT_UNITS), 2076);
        assert.equal(text_width("ttfi", FONT_UNITS), 2511);
    });

    it("kerns no pair with a space", () => {
        assert.equal(text_width(" A", FONT_UNITS), 1866);
        assert.equal(text_width("A ", FONT_UNITS), 1866);
    });

    it("kerns pairs with a no-break space", () => {
        assert.equal(text_width("\u00a0A", FONT_UNITS), 1799);
        assert.equal(text_width("A\u00a0", FONT_UNITS), 1799);
    });

    it("gives the soft hyphen no width, kerning or ligature", () => {
        assert.equal(text_width("\u00ad", FONT_UNITS), 0);
        assert.equal(text_width("A\u00adV", FONT_UNITS), 2708);
        assert.equal(text_width("f\u00adi", FONT_UNITS), 1181);
    });

    it("counts an unknown character as the widest one, without kerning", () => {
        assert.equal(text_width("\u4e00", FONT_UNITS), 2327);
        assert.equal(text_width("T\u4e00o", FONT_UNITS), 1181 + 2327 + 1134);
    });

    it("scales with the font size", () => {
        assert.equal(text_width("AV"), 15.6);
        assert.equal(text_width("AV", 24), 31.2);
    });
});
