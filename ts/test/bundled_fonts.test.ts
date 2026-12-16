import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { used_fonts } from "../src/render/bundled_fonts.ts";
import { BundledFont, HeatmapGraph, PointsGraph } from "../src/schema/types.ts";
import { LATO_FONTS } from "./text_measurer.ts";

// A points graph which bundles fonts.
function fonts_graph(fonts: readonly BundledFont[]): PointsGraph {
    const graph = new PointsGraph();
    graph.configuration.figure.fonts = [...fonts];
    return graph;
}

describe("used_fonts", () => {
    it("uses the regular face, and the bold face of the default titles", () => {
        assert.deepEqual(used_fonts(fonts_graph(Object.values(LATO_FONTS))), [LATO_FONTS.regular, LATO_FONTS.bold]);
        assert.deepEqual(used_fonts(fonts_graph([LATO_FONTS.regular])), [LATO_FONTS.regular]);
        assert.deepEqual(used_fonts(fonts_graph([LATO_FONTS.bold])), [LATO_FONTS.bold]);
        assert.deepEqual(used_fonts(fonts_graph([])), []);
    });

    it("uses the italic faces only when a font is italic", () => {
        const graph = fonts_graph([LATO_FONTS.regular, LATO_FONTS.italic, LATO_FONTS.bold_italic]);
        assert.deepEqual(used_fonts(graph), [LATO_FONTS.regular]);
        graph.configuration.x_axis.ticks_font.is_italic = true;
        assert.deepEqual(used_fonts(graph), [LATO_FONTS.regular, LATO_FONTS.italic]);
        graph.configuration.figure.title_font.is_italic = true;
        assert.deepEqual(used_fonts(graph), [LATO_FONTS.regular, LATO_FONTS.italic, LATO_FONTS.bold_italic]);
    });

    it("uses the faces of the fonts of the parts which aren't shown", () => {
        const graph = fonts_graph([LATO_FONTS.regular, LATO_FONTS.bold_italic]);
        assert.equal(graph.data.y.title, null);
        graph.configuration.y_axis.title_font.is_italic = true;
        assert.deepEqual(used_fonts(graph), [LATO_FONTS.regular, LATO_FONTS.bold_italic]);

        const heatmap = new HeatmapGraph();
        heatmap.configuration.figure.fonts = [LATO_FONTS.regular, LATO_FONTS.italic];
        heatmap.configuration.rows.annotations_font.is_italic = true;
        heatmap.configuration.rows.annotations_font.is_bold = false;
        assert.deepEqual(used_fonts(heatmap), [LATO_FONTS.regular, LATO_FONTS.italic]);
    });

    it("uses the faces in all the families, in the order the figure bundles them", () => {
        const other_font = new BundledFont({
            family: "Other",
            url: "https://fonts.example/other.ttf",
            integrity: LATO_FONTS.regular.integrity,
        });
        const graph = fonts_graph([LATO_FONTS.italic, other_font, LATO_FONTS.regular, other_font]);
        assert.deepEqual(used_fonts(graph), [other_font, LATO_FONTS.regular, other_font]);
    });
});
