import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import type { DrawnGraph } from "../src/render/graphs.ts";
import {
    GRAPH_MESSAGE_ID,
    graph_to_html,
    page_message,
    page_message_wire,
    type PageAssets,
    placeholder,
    PLACEHOLDER_NAMES,
    PLACEMENT_MESSAGE_ID,
    plain_text,
} from "../src/render/pages.ts";
import { from_wire, PointsGraph, to_wire } from "../src/schema/types.ts";
import type { Wire } from "../src/wire.ts";
import { read_graph_input, read_graph_placement, wire_case_value } from "./parity_fixtures.ts";

// The sources of the page templates. The small one's URLs and integrities are tokens, which don't matter here.
const TEMPLATE = readFileSync(join(import.meta.dirname, "..", "src", "render", "standalone_page.html"), "utf8");
const SMALL_TEMPLATE = readFileSync(join(import.meta.dirname, "..", "src", "render", "small_page.html"), "utf8");

// The placeholders of the small template.
const SMALL_PLACEHOLDER_NAMES: readonly string[] = ["TITLE", "GRAPH", "PLACEMENT"];

// Assets with the real template, and small stand-ins for the scripts.
const ASSETS = {
    template: TEMPLATE,
    plotly: "window.Plotly = { name: 'plotly' };",
    somegraphs: "var SomeGraphs = { show_page() { return 'a $& $1 $$ replacement'; } };",
} satisfies PageAssets;

// The graph of a fixture.
function fixture_graph(name: string): DrawnGraph {
    return wire_case_value(read_graph_input(name)) as DrawnGraph;
}

// A points graph with a figure title.
function titled_graph(figure_title: string): PointsGraph {
    return new PointsGraph({ data: { figure_title, x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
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

describe("graph_to_html", () => {
    it("fills each placeholder of the template once", () => {
        for (const name of PLACEHOLDER_NAMES) {
            assert.equal(TEMPLATE.split(placeholder(name)).length, 2, name);
        }
        const page = graph_to_html(fixture_graph("points"), ASSETS);
        assert.ok(!page.includes("<!--SOMEGRAPHS_"));
        assert.ok(page.startsWith("<!doctype html>\n"));
        assert.ok(page.includes(`<script>\n            ${ASSETS.plotly}\n        </script>`));
        assert.ok(page.includes(`<script>\n            ${ASSETS.somegraphs}\n        </script>`));
        assert.ok(!page.includes("@font-face"));
        assert.equal(page_title(page), "SomeGraphs graph");
    });

    it("holds the messages of the graph and its placement", () => {
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        const page = graph_to_html(graph, ASSETS, { placement });
        const graph_wire = page_message_wire(JSON.parse(element_text(page, GRAPH_MESSAGE_ID)), "graph");
        assert.deepEqual(wire_contents(graph_wire), wire_contents(to_wire(graph, "graph")));
        const placement_wire = page_message_wire(JSON.parse(element_text(page, PLACEMENT_MESSAGE_ID)), "placement");
        assert.deepEqual(wire_contents(placement_wire), wire_contents(to_wire(placement, "placement")));
        const read_graph = from_wire("Graph", graph_wire.json, graph_wire.buffers);
        assert.deepEqual(wire_contents(to_wire(read_graph, "graph")), wire_contents(to_wire(graph, "graph")));
    });

    it("holds null for the placement of a graph without one", () => {
        const page = graph_to_html(fixture_graph("points"), ASSETS);
        assert.equal(element_text(page, PLACEMENT_MESSAGE_ID), "null");
    });

    it("escapes the title, and each < in the messages", () => {
        const graph = titled_graph("</script><!--a & b-->");
        const page = graph_to_html(graph, ASSETS);
        assert.equal(page_title(page), "&lt;/script&gt;&lt;!--a &amp; b--&gt;");
        const message = element_text(page, GRAPH_MESSAGE_ID);
        assert.ok(!message.includes("<"));
        assert.ok(message.includes('"figure_title":"\\u003c/script>\\u003c!--a & b-->"'));
        const wire = page_message_wire(JSON.parse(message), "graph");
        assert.equal(from_wire("PointsGraph", wire.json, wire.buffers).data.figure_title, "</script><!--a & b-->");
    });

    it("titles the page by the figure's title as plain text, or by the given title", () => {
        const graph = titled_graph("<b>Cells</b> &amp; genes<br>(UMAP)");
        assert.equal(page_title(graph_to_html(graph, ASSETS)), "Cells &amp; genes (UMAP)");
        assert.equal(page_title(graph_to_html(graph, ASSETS, { title: "A <title>" })), "A &lt;title&gt;");
        graph.data.figure_title = " <br> ";
        assert.equal(page_title(graph_to_html(graph, ASSETS)), "SomeGraphs graph");
    });

    it("rejects a script which can't be in an inline script element", () => {
        const graph = fixture_graph("points");
        for (const script of ["a('</script>')", "a('</SCRIPT')", "a('<!--', '<script>')", "a('<!--\n<Script/')"]) {
            assert.throws(
                () => graph_to_html(graph, { ...ASSETS, plotly: script }),
                new Error("the plotly script of the assets can't be in an inline script element"),
            );
            assert.throws(
                () => graph_to_html(graph, { ...ASSETS, somegraphs: script }),
                new Error("the somegraphs script of the assets can't be in an inline script element"),
            );
        }
        for (const script of ["a('<!--')", "a('<script>')", "a('<!--', '<scripts')", "a('<script>', '<!--')"]) {
            graph_to_html(graph, { ...ASSETS, plotly: script });
        }
    });

    it("rejects a template without each placeholder once", () => {
        const graph = fixture_graph("points");
        const title = placeholder("TITLE");
        assert.throws(
            () => graph_to_html(graph, { ...ASSETS, template: TEMPLATE.replace(title, "") }),
            new Error("not a standalone page template: it has 0 placeholders of TITLE"),
        );
        assert.throws(
            () => graph_to_html(graph, { ...ASSETS, template: TEMPLATE.replace(title, title + title) }),
            new Error("not a standalone page template: it has 2 placeholders of TITLE"),
        );
    });

    it("rejects a standalone page without one of its assets", () => {
        const graph = fixture_graph("points");
        for (const name of ["plotly", "somegraphs"]) {
            assert.throws(
                () => graph_to_html(graph, { ...ASSETS, [name]: undefined }),
                new Error(`a standalone page needs the ${name} asset`),
            );
        }
    });

    it("fills each placeholder of the small template once, with the template alone", () => {
        for (const name of PLACEHOLDER_NAMES) {
            const count = SMALL_PLACEHOLDER_NAMES.includes(name) ? 1 : 0;
            assert.equal(SMALL_TEMPLATE.split(placeholder(name)).length, count + 1, name);
        }
        const name = "heatmap.hclust";
        const graph = fixture_graph(name);
        const placement = read_graph_placement(name);
        const page = graph_to_html(graph, { template: SMALL_TEMPLATE }, { placement, is_standalone: false });
        assert.ok(!page.includes("<!--SOMEGRAPHS_"));
        assert.ok(page.startsWith("<!doctype html>\n"));
        assert.equal(page_title(page), "SomeGraphs graph");
        const graph_wire = page_message_wire(JSON.parse(element_text(page, GRAPH_MESSAGE_ID)), "graph");
        assert.deepEqual(wire_contents(graph_wire), wire_contents(to_wire(graph, "graph")));
        const placement_wire = page_message_wire(JSON.parse(element_text(page, PLACEMENT_MESSAGE_ID)), "placement");
        assert.deepEqual(wire_contents(placement_wire), wire_contents(to_wire(placement, "placement")));
        const with_assets = graph_to_html(
            graph,
            { ...ASSETS, template: SMALL_TEMPLATE },
            { placement, is_standalone: false },
        );
        assert.equal(with_assets, page);
    });

    it("escapes the title of a small page, and each < in its messages", () => {
        const graph = titled_graph("</script><!--a & b-->");
        const page = graph_to_html(graph, { template: SMALL_TEMPLATE }, { is_standalone: false });
        assert.equal(page_title(page), "&lt;/script&gt;&lt;!--a &amp; b--&gt;");
        assert.equal(element_text(page, PLACEMENT_MESSAGE_ID), "null");
        assert.ok(!element_text(page, GRAPH_MESSAGE_ID).includes("<"));
    });

    it("rejects a template of the other kind", () => {
        const graph = fixture_graph("points");
        assert.throws(
            () => graph_to_html(graph, { ...ASSETS, template: SMALL_TEMPLATE }),
            new Error("not a standalone page template: it has 0 placeholders of PLOTLY"),
        );
        assert.throws(
            () => graph_to_html(graph, { template: TEMPLATE }, { is_standalone: false }),
            new Error("not a small page template: it has 1 placeholders of PLOTLY"),
        );
    });
});

describe("page_message", () => {
    it("holds the wire JSON as is, and the buffers in base64", () => {
        const wire = { json: '{"value":"<a>"}', buffers: [new Uint8Array([1, 2, 3]), new Uint8Array([])] };
        const message = page_message(wire);
        assert.equal(message, '{"message":{"value":"\\u003ca>"},"buffers":["AQID",""]}');
        assert.deepEqual(wire_contents(page_message_wire(JSON.parse(message), "graph")), [
            '{"value":"<a>"}',
            [[1, 2, 3], []],
        ]);
    });

    it("rejects a message of another shape", () => {
        for (const message of [null, 1, "a", {}, { message: 1 }, { buffers: [] }, { message: 1, buffers: [1] }]) {
            assert.throws(
                () => page_message_wire(message, "graph"),
                new Error('the graph of the page isn\'t {"message": ..., "buffers": [<base64>, ...]}'),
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
