import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { FontLoadError } from "../src/render/bundled_fonts.ts";
import type { DrawnGraph } from "../src/render/graphs.ts";
import { place_heatmap } from "../src/render/heatmap_placement.ts";
import {
    BASE_PATH_ELEMENT_ID,
    base64,
    base64_bytes,
    FONTS_ELEMENT_ID,
    GRAPH_MESSAGE_ID,
    graph_to_html,
    page_fonts,
    page_fonts_bytes,
    page_message,
    page_message_wire,
    type PageAssets,
    PDF_ELEMENT_ID,
    placeholder,
    PLACEHOLDER_NAMES,
    PLACEMENT_MESSAGE_ID,
    plain_text,
    PLOTLY_ELEMENT_ID,
    SUBSET_ELEMENT_ID,
} from "../src/render/pages.ts";
import { BundledFont, from_wire, HeatmapGraph, PointsGraph, to_wire } from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import type { Wire } from "../src/wire.ts";
import {
    fetch_event,
    font_events,
    install_font_stubs,
    LATO_BYTES,
    LATO_FACES_BYTES,
    remove_font_stubs,
} from "./font_stubs.ts";
import { read_graph_input, read_graph_placement, wire_case_value } from "./parity_fixtures.ts";
import { LATO_FONTS } from "./text_measurer.ts";
import { work_beats } from "./work_beats.ts";

// The sources of the page templates. The small one's URLs and integrities are tokens, which don't matter here.
const TEMPLATE = readFileSync(join(import.meta.dirname, "..", "src", "render", "standalone_page.html"), "utf8");
const SMALL_TEMPLATE = readFileSync(join(import.meta.dirname, "..", "src", "render", "small_page.html"), "utf8");

// The placeholders of the small template.
const SMALL_PLACEHOLDER_NAMES: readonly string[] = ["TITLE", "NOTEBOOK_PART", "BASE_PATH", "GRAPH", "PLACEMENT"];

// The part of the page of a notebook output.
const NOTEBOOK_PART = readFileSync(join(import.meta.dirname, "..", "src", "render", "notebook_part.html"), "utf8");

// Assets with the real template, and small stand-ins for the scripts.
const ASSETS = {
    template: TEMPLATE,
    plotly: "window.Plotly = { name: 'plotly' };",
    somegraphs: "var SomeGraphs = { show_page() { return 'a $& $1 $$ replacement'; } };",
    pdf: "var SomeGraphsPdf = { pdf_of_svg() { return 'a $<name> $0 replacement'; } };",
    subset: "var SomeGraphsSubset = { subset_font() { return 'a $9 $<x> replacement'; } };",
} satisfies PageAssets;

// The bytes of a font file which the tests give.
const GIVEN_BYTES = new Uint8Array([1, 2, 3, 4, 5]);

// A font whose bytes the tests give, with their integrity.
const GIVEN_FONT = new BundledFont({
    family: "Given Font",
    url: "https://fonts.example/given_font.ttf",
    integrity: `sha256-${createHash("sha256").update(GIVEN_BYTES).digest("base64")}`,
});

beforeEach(install_font_stubs);

afterEach(remove_font_stubs);

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// A points graph with a figure title.
function titled_graph(figure_title: string): PointsGraph {
    return new PointsGraph({ data: { figure_title, x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
}

// A points graph which bundles fonts.
function fonts_graph(fonts: readonly BundledFont[]): PointsGraph {
    const graph = fixture_graph("points") as PointsGraph;
    graph.configuration.figure.fonts = [...fonts];
    return graph;
}

// The text of the element of a page which has an id.
function element_text(page: string, id: string): string {
    const match = new RegExp(`<script type="application/json" id="${id}">\\s*(.*?)\\s*</script>`, "s").exec(page);
    if (match?.[1] === undefined) {
        throw new Error(`no element #${id} in the page`);
    }
    return match[1];
}

// The title of a page.
function page_title(page: string): string | undefined {
    return /<title>(.*)<\/title>/.exec(page)?.[1];
}

// The JSON text and the bytes of the buffers of a wire form.
function wire_contents(wire: Wire): readonly [string, readonly number[][]] {
    return [wire.json, wire.buffers.map((buffer) => Array.from(buffer))];
}

// The bytes of the fonts which a page holds, by their URLs, as arrays.
function held_fonts(page: string): [string, number[]][] {
    const fonts = page_fonts_bytes(JSON.parse(element_text(page, FONTS_ELEMENT_ID)));
    return [...fonts].map(([url, bytes]) => [url, Array.from(bytes)]);
}

describe("graph_to_html", () => {
    it("fills each placeholder of the template once", async () => {
        for (const name of PLACEHOLDER_NAMES) {
            assert.equal(TEMPLATE.split(placeholder(name)).length, 2, name);
        }
        const page = await graph_to_html(fixture_graph("points"), ASSETS);
        assert.ok(!page.includes("<!--SOMEGRAPHS_"));
        assert.ok(page.startsWith("<!doctype html>\n"));
        assert.ok(page.includes(`<script id="${PLOTLY_ELEMENT_ID}">${ASSETS.plotly}</script>`));
        assert.ok(page.includes(`<script data-integrity="{{BUNDLE_INTEGRITY}}">${ASSETS.somegraphs}</script>`));
        assert.ok(page.includes(`<script id="${PDF_ELEMENT_ID}">${ASSETS.pdf}</script>`));
        assert.ok(page.includes(`<script id="${SUBSET_ELEMENT_ID}">${ASSETS.subset}</script>`));
        assert.ok(!page.includes("@font-face"));
        assert.equal(element_text(page, FONTS_ELEMENT_ID), "{}");
        assert.equal(page_title(page), "");
    });

    it("holds the part of a notebook output only in the page of one", async () => {
        const graph = fixture_graph("points");
        const file_page = await graph_to_html(graph, ASSETS);
        const notebook_page = await graph_to_html(graph, ASSETS, { notebook_part: NOTEBOOK_PART });
        assert.ok(!file_page.includes("somegraphs-notebook-image"));
        assert.equal(notebook_page.split(NOTEBOOK_PART).length, 2);
        assert.equal(
            notebook_page.replace(NOTEBOOK_PART, () => ""),
            file_page,
        );
    });

    it("holds the messages of the graph and its placement", async () => {
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        const page = await graph_to_html(graph, ASSETS, { placement });
        const graph_wire = page_message_wire(JSON.parse(element_text(page, GRAPH_MESSAGE_ID)), { name: "graph" });
        assert.deepEqual(wire_contents(graph_wire), wire_contents(to_wire(graph, { name: "graph" })));
        const placement_wire = page_message_wire(JSON.parse(element_text(page, PLACEMENT_MESSAGE_ID)), {
            name: "placement",
        });
        assert.deepEqual(wire_contents(placement_wire), wire_contents(to_wire(placement, { name: "placement" })));
        const read_graph = from_wire("Graph", graph_wire.json, graph_wire.buffers);
        assert.deepEqual(
            wire_contents(to_wire(read_graph, { name: "graph" })),
            wire_contents(to_wire(graph, { name: "graph" })),
        );
    });

    it("places a heatmap graph without a given placement, and holds the placement", async () => {
        const graph = fixture_graph("heatmap.hclust");
        assert.ok(graph instanceof HeatmapGraph);
        const page = await graph_to_html(graph, ASSETS);
        const placement_wire = page_message_wire(JSON.parse(element_text(page, PLACEMENT_MESSAGE_ID)), {
            name: "placement",
        });
        assert.deepEqual(
            wire_contents(placement_wire),
            wire_contents(to_wire(await place_heatmap(graph), { name: "placement" })),
        );
    });

    it("rejects a heatmap graph to place which can't be drawn", async () => {
        const graph = fixture_graph("heatmap.hclust");
        assert.ok(graph instanceof HeatmapGraph);
        graph.configuration.rows.dendogram_size = -1;
        await assert.rejects(graph_to_html(graph, ASSETS), InvalidGraphError);
    });

    it("holds null for the placement of a graph without one", async () => {
        const page = await graph_to_html(fixture_graph("points"), ASSETS);
        assert.equal(element_text(page, PLACEMENT_MESSAGE_ID), "null");
    });

    it("holds the base path of the downloads as a JSON string, with each < escaped, or null by default", async () => {
        const graph = fixture_graph("points");
        assert.equal(element_text(await graph_to_html(graph, ASSETS), BASE_PATH_ELEMENT_ID), "null");
        const page = await graph_to_html(graph, ASSETS, { base_path: 'figures/<the> "umap"' });
        const base_path = element_text(page, BASE_PATH_ELEMENT_ID);
        assert.equal(base_path, '"figures/\\u003cthe> \\"umap\\""');
        assert.equal(JSON.parse(base_path), 'figures/<the> "umap"');
    });

    it("escapes the title, and each < in the messages", async () => {
        const graph = titled_graph("</script><!--a & b-->");
        const page = await graph_to_html(graph, ASSETS, { title: "</script><!--a & b-->" });
        assert.equal(page_title(page), "&lt;/script&gt;&lt;!--a &amp; b--&gt;");
        const message = element_text(page, GRAPH_MESSAGE_ID);
        assert.ok(!message.includes("<"));
        assert.ok(message.includes('"figure_title":"\\u003c/script>\\u003c!--a & b-->"'));
        const wire = page_message_wire(JSON.parse(message), { name: "graph" });
        assert.equal(from_wire("PointsGraph", wire.json, wire.buffers).data.figure_title, "</script><!--a & b-->");
    });

    it("titles the page only by the given title, so the page titles itself by default", async () => {
        const graph = titled_graph("<b>Cells</b> &amp; genes<br>(UMAP)");
        assert.equal(page_title(await graph_to_html(graph, ASSETS)), "");
        assert.equal(page_title(await graph_to_html(graph, ASSETS, { title: "A <title>" })), "A &lt;title&gt;");
    });

    it("rejects a template without each placeholder once", async () => {
        const graph = fixture_graph("points");
        const title = placeholder("TITLE");
        await assert.rejects(
            graph_to_html(graph, { ...ASSETS, template: TEMPLATE.replace(title, "") }),
            new Error("not a standalone page template: it has 0 placeholders of TITLE"),
        );
        await assert.rejects(
            graph_to_html(graph, { ...ASSETS, template: TEMPLATE.replace(title, title + title) }),
            new Error("not a standalone page template: it has 2 placeholders of TITLE"),
        );
    });

    it("rejects a standalone page without one of its assets", async () => {
        const graph = fixture_graph("points");
        for (const name of ["plotly", "somegraphs", "pdf", "subset"]) {
            await assert.rejects(
                graph_to_html(graph, { ...ASSETS, [name]: undefined }),
                new Error(`a standalone page needs the ${name} asset`),
            );
        }
    });

    it("holds the bytes of each font of a standalone page: given, or fetched once", async () => {
        const graph = fonts_graph([LATO_FONTS.regular, GIVEN_FONT, LATO_FONTS.regular]);
        const page = await graph_to_html(graph, { ...ASSETS, fonts: new Map([[GIVEN_FONT.url, GIVEN_BYTES]]) });
        assert.deepEqual(held_fonts(page), [
            [LATO_FONTS.regular.url, Array.from(LATO_BYTES)],
            [GIVEN_FONT.url, Array.from(GIVEN_BYTES)],
        ]);
        assert.deepEqual(font_events, [fetch_event(LATO_FONTS.regular.url)]);

        font_events.length = 0;
        const given_page = await graph_to_html(fonts_graph([LATO_FONTS.regular]), {
            ...ASSETS,
            fonts: new Map([[LATO_FONTS.regular.url, LATO_BYTES]]),
        });
        assert.deepEqual(held_fonts(given_page), [[LATO_FONTS.regular.url, Array.from(LATO_BYTES)]]);
        assert.deepEqual(font_events, []);
    });

    it("holds the bytes of only the fonts which the figure of a standalone page uses", async () => {
        const graph = fonts_graph(Object.values(LATO_FONTS));
        const page = await graph_to_html(graph, ASSETS);
        assert.deepEqual(held_fonts(page), [
            [LATO_FONTS.regular.url, Array.from(LATO_FACES_BYTES.regular)],
            [LATO_FONTS.bold.url, Array.from(LATO_FACES_BYTES.bold)],
        ]);
        assert.deepEqual(font_events, [fetch_event(LATO_FONTS.regular.url), fetch_event(LATO_FONTS.bold.url)]);

        graph.configuration.x_axis.ticks_font.is_italic = true;
        assert.deepEqual(held_fonts(await graph_to_html(graph, ASSETS)), [
            [LATO_FONTS.regular.url, Array.from(LATO_FACES_BYTES.regular)],
            [LATO_FONTS.bold.url, Array.from(LATO_FACES_BYTES.bold)],
            [LATO_FONTS.italic.url, Array.from(LATO_FACES_BYTES.italic)],
        ]);
    });

    it("holds the given bytes of a font of a standalone page as they are, so the page checks them", async () => {
        const tampered = Uint8Array.from(LATO_BYTES);
        tampered[0] = (tampered[0] as number) ^ 1;
        const font = LATO_FONTS.regular;
        const page = await graph_to_html(fonts_graph([font]), { ...ASSETS, fonts: new Map([[font.url, tampered]]) });
        assert.deepEqual(held_fonts(page), [[font.url, Array.from(tampered)]]);
    });

    it("rejects a fetched font of a standalone page whose bytes aren't of its integrity", async () => {
        const font = new BundledFont({ family: "Lato", url: LATO_FONTS.regular.url, integrity: GIVEN_FONT.integrity });
        await assert.rejects(
            graph_to_html(fonts_graph([font]), ASSETS),
            new FontLoadError(
                `can't fetch the font: ${font.url}\nits bytes aren't of the integrity: ${font.integrity}`,
            ),
        );
    });

    it("rejects a font of a standalone page which can't be fetched", async () => {
        const font = new BundledFont({
            family: LATO_FONTS.regular.family,
            url: "https://fonts.example/missing.woff2",
            integrity: LATO_FONTS.regular.integrity,
        });
        await assert.rejects(
            graph_to_html(fonts_graph([font]), ASSETS),
            new FontLoadError(`can't fetch the font: ${font.url}\nTypeError: fetch failed`),
        );
        globalThis.fetch = () => Promise.resolve(new Response("not found", { status: 404 }));
        await assert.rejects(
            graph_to_html(fonts_graph([LATO_FONTS.regular]), ASSETS),
            new FontLoadError(`can't fetch the font: ${LATO_FONTS.regular.url}\nits status is 404`),
        );
    });

    it("rejects an invalid font of a standalone page, used or not", async () => {
        const invalid_options = { family: "A", url: "file:///fonts/a.woff2", integrity: GIVEN_FONT.integrity };
        const font = new BundledFont(invalid_options);
        await assert.rejects(graph_to_html(fonts_graph([LATO_FONTS.regular, font]), ASSETS), InvalidGraphError);
        const unused_font = new BundledFont({ ...invalid_options, is_italic: true });
        await assert.rejects(graph_to_html(fonts_graph([LATO_FONTS.regular, unused_font]), ASSETS), InvalidGraphError);
        const other_font = new BundledFont({
            family: "Lato",
            url: "https://fonts.example/italic.woff2",
            integrity: LATO_FONTS.italic.integrity,
            is_italic: true,
        });
        await assert.rejects(
            graph_to_html(fonts_graph([LATO_FONTS.regular, LATO_FONTS.italic, other_font]), ASSETS),
            new InvalidGraphError(
                ["configuration", "figure", "fonts", 2, "url"],
                `can't specify both graph.configuration.figure.fonts[1].url: ${LATO_FONTS.italic.url}\n` +
                    `and graph.configuration.figure.fonts[2].url: ${other_font.url}\n` +
                    "for the italic face of the font family: Lato",
            ),
        );
        assert.deepEqual(font_events, []);
    });

    it("fills each placeholder of the small template once, with the template alone", async () => {
        for (const name of PLACEHOLDER_NAMES) {
            const count = SMALL_PLACEHOLDER_NAMES.includes(name) ? 1 : 0;
            assert.equal(SMALL_TEMPLATE.split(placeholder(name)).length, count + 1, name);
        }
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        const page = await graph_to_html(graph, { template: SMALL_TEMPLATE }, { placement, is_standalone: false });
        assert.ok(!page.includes("<!--SOMEGRAPHS_"));
        assert.ok(page.startsWith("<!doctype html>\n"));
        assert.equal(page_title(page), "");
        const graph_wire = page_message_wire(JSON.parse(element_text(page, GRAPH_MESSAGE_ID)), { name: "graph" });
        assert.deepEqual(wire_contents(graph_wire), wire_contents(to_wire(graph, { name: "graph" })));
        const placement_wire = page_message_wire(JSON.parse(element_text(page, PLACEMENT_MESSAGE_ID)), {
            name: "placement",
        });
        assert.deepEqual(wire_contents(placement_wire), wire_contents(to_wire(placement, { name: "placement" })));
        const with_assets = await graph_to_html(
            graph,
            { ...ASSETS, template: SMALL_TEMPLATE },
            { placement, is_standalone: false },
        );
        assert.equal(with_assets, page);
    });

    it("holds no fonts in a small page, and fetches none", async () => {
        const page = await graph_to_html(
            fonts_graph([LATO_FONTS.regular, GIVEN_FONT]),
            { template: SMALL_TEMPLATE },
            { is_standalone: false },
        );
        assert.throws(
            () => element_text(page, FONTS_ELEMENT_ID),
            new Error(`no element #${FONTS_ELEMENT_ID} in the page`),
        );
        assert.deepEqual(font_events, []);
    });

    it("escapes the title of a small page, and each < in its messages", async () => {
        const graph = titled_graph("</script><!--a & b-->");
        const options = { is_standalone: false, title: "</script><!--a & b-->" };
        const page = await graph_to_html(graph, { template: SMALL_TEMPLATE }, options);
        assert.equal(page_title(page), "&lt;/script&gt;&lt;!--a &amp; b--&gt;");
        assert.equal(element_text(page, PLACEMENT_MESSAGE_ID), "null");
        assert.ok(!element_text(page, GRAPH_MESSAGE_ID).includes("<"));
    });

    it("rejects a template of the other kind", async () => {
        const graph = fixture_graph("points");
        await assert.rejects(
            graph_to_html(graph, { ...ASSETS, template: SMALL_TEMPLATE }),
            new Error("not a standalone page template: it has 0 placeholders of PLOTLY"),
        );
        await assert.rejects(
            graph_to_html(graph, { template: TEMPLATE }, { is_standalone: false }),
            new Error("not a small page template: it has 1 placeholders of PLOTLY"),
        );
    });
});

describe("page_message", () => {
    it("holds the wire JSON as is, and the buffers in base64", () => {
        const wire = { json: '{"value":"<a>"}', buffers: [new Uint8Array([1, 2, 3]), new Uint8Array([])] };
        const message = page_message(wire);
        assert.equal(message, '{"message":{"value":"\\u003ca>"},"buffers":["AQID",""]}');
        assert.deepEqual(wire_contents(page_message_wire(JSON.parse(message), { name: "graph" })), [
            '{"value":"<a>"}',
            [[1, 2, 3], []],
        ]);
    });

    it("rejects a message of another shape", () => {
        for (const message of [null, 1, "a", {}, { message: 1 }, { buffers: [] }, { message: 1, buffers: [1] }]) {
            assert.throws(
                () => page_message_wire(message, { name: "graph" }),
                new Error('the graph of the page isn\'t {"message": ..., "buffers": [<base64>, ...]}'),
            );
        }
    });
});

describe("base64", () => {
    // Bytes which differ from their neighbours.
    function varied_bytes(n_bytes: number): Uint8Array {
        return Uint8Array.from({ length: n_bytes }, (_value, index) => (index * 7919) % 256);
    }

    it("encodes and decodes any number of bytes, as Node's base64 does", () => {
        for (const n_bytes of [0, 1, 2, 3, 4, 0x3000 - 1, 0x3000, 0x3000 + 1, 1_000_003]) {
            const bytes = varied_bytes(n_bytes);
            const text = base64(bytes);
            assert.equal(text, Buffer.from(bytes).toString("base64"), String(n_bytes));
            assert.deepEqual(base64_bytes(text), bytes, String(n_bytes));
        }
    });

    it("beats while it encodes and decodes many bytes", async () => {
        const bytes = varied_bytes(20_000);
        const text = base64(bytes);
        assert.ok((await work_beats(() => base64(bytes))) >= 1);
        assert.ok((await work_beats(() => base64_bytes(text))) >= 1);
    });
});

describe("page_fonts", () => {
    it("holds the bytes of each font in base64 by its URL, with each < escaped", () => {
        const fonts = new Map([
            ["https://fonts.example/a<b>.ttf", new Uint8Array([1, 2, 3])],
            ["https://fonts.example/c.woff2", new Uint8Array([])],
        ]);
        const text = page_fonts(fonts);
        assert.equal(text, '{"https://fonts.example/a\\u003cb>.ttf":"AQID","https://fonts.example/c.woff2":""}');
        assert.deepEqual(
            [...page_fonts_bytes(JSON.parse(text))].map(([url, bytes]) => [url, Array.from(bytes)]),
            [
                ["https://fonts.example/a<b>.ttf", [1, 2, 3]],
                ["https://fonts.example/c.woff2", []],
            ],
        );
    });

    it("rejects fonts of another shape", () => {
        for (const fonts of [null, 1, "a", [], ["AQID"], { a: 1 }, { a: "AQID", b: null }]) {
            assert.throws(
                () => page_fonts_bytes(fonts),
                new Error('the fonts of the page aren\'t {"<url>": "<base64>", ...}'),
            );
        }
    });
});

describe("plain_text", () => {
    it("removes Plotly's tags, and keeps anything else", () => {
        assert.equal(plain_text("<b>a</b><I>b</I><sup>2</sup><sub>i</sub><s>s</s><u>u</u><em>e</em>"), "ab2isue");
        assert.equal(plain_text('<a href="https://x.org">link</a> <span style="color:red">red</span>'), "link red");
        assert.equal(plain_text("a<br>b<BR />c<br/>d"), "a b c<br/>d");
        assert.equal(plain_text("a\nb\r\nc\rd"), "a b c d");
        assert.equal(plain_text("<script>x</script> < y > z <p>"), "<script>x</script> < y > z <p>");
    });

    it("decodes Plotly's entities, and keeps any other", () => {
        assert.equal(
            plain_text("&amp;&lt;&gt;&nbsp;&mu;&times;&plusmn;&deg;"),
            String.fromCodePoint(0x26, 0x3c, 0x3e, 0xa0, 0x3bc, 0xd7, 0xb1, 0xb0),
        );
        assert.equal(plain_text("&#65;&#x42;&#x1F600;"), `AB${String.fromCodePoint(0x1f600)}`);
        assert.equal(
            plain_text("&quot;&constructor;&#x110000;&#X41;&AMP;"),
            "&quot;&constructor;&#x110000;&#X41;&AMP;",
        );
    });
});
