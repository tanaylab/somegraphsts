import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { fetched_font, FontLoadError, used_fonts } from "../src/render/bundled_fonts.ts";
import { BundledFont, HeatmapGraph, PointsGraph } from "../src/schema/types.ts";
import { LATO_BYTES } from "./font_stubs.ts";
import { LATO_FONTS } from "./text_measurer.ts";
import { work_beats } from "./work_beats.ts";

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

describe("fetched_font", () => {
    // The options of each fetch of the stub `fetch` of `serve_in_chunks`.
    const fetch_options: (RequestInit | undefined)[] = [];

    // Replace `fetch` by a stub which serves a body in 3 chunks (or no body), and records the options of each fetch.
    function serve_in_chunks(bytes: Uint8Array | null): void {
        fetch_options.length = 0;
        globalThis.fetch = (_url: string | URL | Request, options?: RequestInit) => {
            fetch_options.push(options);
            if (bytes === null) {
                return Promise.resolve(new Response(null));
            }
            const third = Math.ceil(bytes.length / 3);
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    for (let start = 0; start < bytes.length; start += third) {
                        controller.enqueue(bytes.slice(start, start + third));
                    }
                    controller.close();
                },
            });
            return Promise.resolve(new Response(body));
        };
    }

    const real_fetch = globalThis.fetch;
    afterEach(() => {
        globalThis.fetch = real_fetch;
    });

    it("fetches a font with its integrity in a page which doesn't beat", async () => {
        serve_in_chunks(LATO_BYTES);
        assert.deepEqual(await fetched_font(LATO_FONTS.regular), LATO_BYTES);
        assert.deepEqual(fetch_options, [{ integrity: LATO_FONTS.regular.integrity, mode: "cors" }]);
    });

    it("fetches a font without its integrity in a page which beats, and beats per chunk", async () => {
        serve_in_chunks(LATO_BYTES);
        let bytes: Uint8Array | null = null;
        assert.equal(await work_beats(async () => (bytes = await fetched_font(LATO_FONTS.regular))), 3);
        assert.deepEqual(bytes, LATO_BYTES);
        assert.deepEqual(fetch_options, [{ mode: "cors" }]);
    });

    it("fails in a page which beats if the bytes aren't of the integrity", async () => {
        const font = LATO_FONTS.regular;
        const problem = new FontLoadError(
            `can't fetch the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`,
        );
        const wrong_bytes = LATO_BYTES.slice();
        wrong_bytes[0] = (wrong_bytes[0] ?? 0) ^ 1;
        for (const bytes of [wrong_bytes, null]) {
            serve_in_chunks(bytes);
            await assert.rejects(
                work_beats(() => fetched_font(font)),
                problem,
            );
        }
    });
});
