import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { picked_format, saved_file_name, set_figure_defaults } from "../src/render/saves.ts";
import { type DrawingFormat, PointsGraph } from "../src/schema/types.ts";
import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture, refusal_kind } from "./fixture_files.ts";
import { read_puts_graph } from "./puts_and_copies_cases.ts";
import {
    wrapper_shape_cases,
    wrapper_shape_file,
    WRAPPER_SHAPE_FIXTURE,
    wrapper_shape_result,
    type WrapperShapeExpected,
    type WrapperShapeInputs,
} from "./wrapper_shape_cases.ts";

describe("the wrapper shape's fixture", () => {
    it("holds a file of each case", async () => {
        const cases = wrapper_shape_cases();
        assert.deepEqual(fixture_names(WRAPPER_SHAPE_FIXTURE), cases.map((shape_case) => shape_case.name).sort());
        for (const shape_case of cases) {
            const file = read_fixture<WrapperShapeInputs, WrapperShapeExpected>(WRAPPER_SHAPE_FIXTURE, shape_case.name);
            assert.deepEqual(file, await wrapper_shape_file(shape_case), shape_case.name);
        }
    });

    it("refuses each case which must be refused with TS's message", async () => {
        for (const shape_case of wrapper_shape_cases()) {
            if (shape_case.error !== undefined) {
                await assert.rejects(
                    wrapper_shape_result(shape_case.inputs),
                    { name: "InvalidGraphError", message: shape_case.error },
                    shape_case.name,
                );
            }
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(WRAPPER_SHAPE_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(WRAPPER_SHAPE_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(WRAPPER_SHAPE_FIXTURE)) {
        it(`runs ${name}`, async () => {
            const file = read_fixture<WrapperShapeInputs, WrapperShapeExpected>(WRAPPER_SHAPE_FIXTURE, name);
            if ("expected" in file) {
                assert.deepEqual(await wrapper_shape_result(file.inputs), file.expected);
            } else {
                await assert.rejects(wrapper_shape_result(file.inputs), (error) => refusal_kind(error) === file.error);
            }
        });
    }
});

describe("save", () => {
    it("refuses a directory, in a save and in the figure defaults, since a page can't name one", () => {
        const message = "a page can't save into a directory: figures\n(the browser saves into its own download folder)";
        assert.throws(() => saved_file_name("PointsGraph", "PngFormat", { directory: "figures" }), {
            name: "InvalidGraphError",
            message,
        });
        assert.throws(
            () => {
                set_figure_defaults({ format: "SvgFormat", directory: "figures" });
            },
            { name: "InvalidGraphError", message },
        );
        assert.equal(picked_format(undefined), "PngFormat");
    });

    it("refuses a base path with a directory part", () => {
        for (const base_path of ["figures/umap", "figures\\umap"]) {
            assert.throws(() => saved_file_name("PointsGraph", "PngFormat", { base_path }), {
                name: "InvalidGraphError",
                message:
                    `a page can't save into a directory: the base path has a directory part: ${base_path}\n` +
                    "(the browser saves into its own download folder)",
            });
        }
    });

    it("refuses a default format which isn't one of a drawing", () => {
        assert.throws(
            () => {
                set_figure_defaults({ format: "GifFormat" as DrawingFormat });
            },
            { name: "InvalidGraphError", message: "not a format of a drawing: GifFormat" },
        );
        assert.equal(picked_format(undefined), "PngFormat");
    });

    it("keeps the default format when the figure defaults leave it out", () => {
        set_figure_defaults({ format: "PdfFormat" });
        try {
            set_figure_defaults();
            assert.equal(picked_format(undefined), "PdfFormat");
            assert.equal(picked_format("SvgFormat"), "SvgFormat");
        } finally {
            set_figure_defaults({ format: "PngFormat" });
        }
    });
});

describe("compile", () => {
    it("gives the figure, its sizes and the graph's kind, and the wire message of the graph", async () => {
        const graph = new PointsGraph({ data: { x: { vector: [1, 2] }, y: { vector: [3, 4] } } });
        const graph_figure = await graph.compile({ size: { width: 640 } });
        assert.equal(graph_figure.graph_kind, "PointsGraph");
        assert.equal(graph_figure.figure.layout["width"], 640);
        assert.equal(graph_figure.sizes.figure.width, 640);
        assert.equal(graph_figure.sizes.figure.height, 450);
        const wire = graph.to_wire();
        assert.match(wire.json, /"kind":"PointsGraph"/);
    });

    it("compiles a heatmap graph without a given placement", async () => {
        const [heatmap_case] = wrapper_shape_cases().filter((shape_case) => shape_case.name === "compile.heatmap");
        const graph = read_puts_graph(heatmap_case?.inputs.graph ?? assert.fail("no heatmap case"));
        assert.equal((await graph.compile()).graph_kind, "HeatmapGraph");
    });
});
