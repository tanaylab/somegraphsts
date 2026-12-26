import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

// The package sets the graph operations, which a heatmap side's placement calls. Its exports are checked too.
import * as package_exports from "../src/index.ts";
import {
    copy_annotations,
    copy_configuration,
    copy_side,
    type DataLeaf,
    HeatmapGraph,
    LinesGraph,
    PointsGraph,
    put_entities_data,
    put_matrix_data,
    put_placement,
    put_vector_data,
    SidePlacement,
    type Sinks,
    Tree,
    type VectorDataSinks,
    VectorEntitiesData,
    VectorHoverTexts,
    visit_configuration_sinks,
    visit_data_sinks,
    visit_graph_parts,
} from "../src/schema/types.ts";
import { fixture_file_text, fixture_names, is_fixture_ascii, read_fixture, refusal_kind } from "./fixture_files.ts";
import {
    puts_and_copies_cases,
    puts_and_copies_file,
    PUTS_AND_COPIES_FIXTURE,
    puts_and_copies_result,
    type PutsExpected,
    type PutsInputs,
} from "./puts_and_copies_cases.ts";

describe("the puts' and copies' fixture", () => {
    it("holds a file of each case", () => {
        const cases = puts_and_copies_cases();
        assert.deepEqual(fixture_names(PUTS_AND_COPIES_FIXTURE), cases.map((puts_case) => puts_case.name).sort());
        for (const puts_case of cases) {
            const file = read_fixture<PutsInputs, PutsExpected>(PUTS_AND_COPIES_FIXTURE, puts_case.name);
            assert.deepEqual(file, puts_and_copies_file(puts_case), puts_case.name);
        }
    });

    it("holds files in ASCII", () => {
        for (const name of fixture_names(PUTS_AND_COPIES_FIXTURE)) {
            assert.ok(is_fixture_ascii(fixture_file_text(PUTS_AND_COPIES_FIXTURE, name)), name);
        }
    });

    for (const name of fixture_names(PUTS_AND_COPIES_FIXTURE)) {
        it(`runs ${name}`, () => {
            const file = read_fixture<PutsInputs, PutsExpected>(PUTS_AND_COPIES_FIXTURE, name);
            if ("expected" in file) {
                assert.deepEqual(puts_and_copies_result(file.inputs), file.expected);
            } else {
                assert.throws(
                    () => puts_and_copies_result(file.inputs),
                    (error) => refusal_kind(error) === file.error,
                );
            }
        });
    }

    it("refuses its refusals with TS's messages", () => {
        for (const puts_case of puts_and_copies_cases()) {
            if (puts_case.error !== undefined) {
                assert.throws(
                    () => puts_and_copies_result(puts_case.inputs),
                    { message: puts_case.error },
                    puts_case.name,
                );
            }
        }
    });
});

describe("the puts", () => {
    it("reach shared entities once, and share the values they convert", () => {
        const graph = new PointsGraph();
        put_vector_data([graph.x_axis_vector_fields(), graph.y_axis_vector_fields()], [1, 2]);
        const [line] = graph.data.points.entities.hover_lines;
        assert.equal(graph.data.points.entities.hover_lines.length, 1);
        assert.ok(graph.data.x.vector instanceof Int32Array);
        assert.equal(graph.data.y.vector, graph.data.x.vector);
        assert.equal((line as { values: unknown }).values, graph.data.x.vector);
    });

    it("store a typed array as it is", () => {
        const graph = new PointsGraph();
        const values = new Float64Array([1, 2]);
        put_vector_data(graph.x_axis_vector_fields(), values);
        assert.equal(graph.data.x.vector, values);
    });

    it("walk a side into its entities and arrangement, and a configuration into its colors", () => {
        const graph = new HeatmapGraph();
        const leaves: DataLeaf[] = [];
        visit_data_sinks((leaf) => leaves.push(leaf), [graph.rows_side(), graph.entries_matrix_fields()]);
        assert.deepEqual(leaves, [
            graph.data.rows.entities,
            graph.data.rows.arrangement,
            graph.data.entries,
            graph.data.cells,
        ]);
        const configurations: unknown[] = [];
        visit_configuration_sinks((leaf) => configurations.push(leaf), graph.entries_matrix_fields());
        assert.deepEqual(configurations, [graph.configuration.entries.colors]);
    });

    it("refuse a missing argument, and a visitor which isn't a function", () => {
        const graph = new HeatmapGraph();
        assert.throws(() => {
            visit_data_sinks(() => undefined, undefined as unknown as Parameters<typeof visit_data_sinks>[1]);
        }, /^InvalidGraphError: visit_data_sinks\.sinks: expected an argument$/);
        assert.throws(() => {
            visit_data_sinks(1 as unknown as Parameters<typeof visit_data_sinks>[0], graph.rows_side());
        }, /^InvalidGraphError: visit_data_sinks\.visitor: expected a function, got /);
    });

    it("add hovers by a method of the entities, which the package doesn't export as a function", () => {
        const graph = new PointsGraph();
        graph.points_entities().add_hovers(["a", "b"], { title: "T" });
        const [line] = graph.data.points.entities.hover_lines as VectorHoverTexts[];
        assert.deepEqual(line?.texts, ["T: a", "T: b"]);
        assert.ok(!("add_hovers" in package_exports));
    });

    it("put new hover lines which share the source's arrays", () => {
        const source = new VectorEntitiesData({ hover_lines: [new VectorHoverTexts({ texts: ["a", "b"] })] });
        const graph = new PointsGraph();
        put_entities_data(graph.points_entities(), source);
        const [copied] = graph.data.points.entities.hover_lines as VectorHoverTexts[];
        const [original] = source.hover_lines as VectorHoverTexts[];
        assert.notEqual(copied, original);
        assert.equal(copied?.texts, original?.texts);
    });

    it("put a placement which shares its order and tree", () => {
        const graph = new HeatmapGraph();
        const placement = new SidePlacement({
            order: [1, 2, 0],
            hclust: new Tree({
                lefts: [1, 3],
                rights: [2, 0],
                heights: [1, 2],
                sizes: [2, 3],
                order: [1, 2, 0],
                linkage: "ward",
            }),
        });
        put_placement(graph.rows_side(), placement);
        assert.equal(graph.data.rows.entities.order, placement.order);
        assert.equal(graph.data.rows.arrangement.hclust, placement.hclust);
    });

    it("refuse what isn't a sink", () => {
        assert.throws(() => {
            put_vector_data({} as unknown as VectorDataSinks, [1]);
        }, /^InvalidGraphError: not a sink: an object with no fields$/);
        assert.throws(() => {
            put_vector_data(new PointsGraph() as unknown as VectorDataSinks, [1]);
        }, /^InvalidGraphError: not a sink: PointsGraph$/);
    });

    it("refuse a leaf of the other shape in their types, and when they run", () => {
        const graph = new HeatmapGraph();
        assert.throws(() => {
            // @ts-expect-error -- A matrix leaf has no place for a value per entity.
            put_vector_data(graph.data.entries, [1]);
        }, /^InvalidGraphError: can't put a value per entity into a matrix sink: MatrixValuesData$/);
        assert.throws(() => {
            // @ts-expect-error -- A vector leaf has no place for a value per entry of a matrix.
            put_matrix_data(graph.data.rows.entities, [[1]]);
        }, /^InvalidGraphError: can't put a value per matrix entry into a vector sink: VectorEntitiesData$/);
    });
});

describe("the copies", () => {
    it("copy new annotations which share the source's arrays", () => {
        const source = new HeatmapGraph({ data: { rows: { annotations: [{ values: { vector: [1, 2] } }] } } });
        const destination = new HeatmapGraph();
        copy_annotations({ destination: destination.columns_side(), source: source.rows_side() });
        const [copied] = destination.data.columns.annotations;
        const [original] = source.data.rows.annotations;
        assert.notEqual(copied, original);
        assert.equal(copied?.values.vector, original?.values.vector);
    });

    it("copy a configuration which changes apart from the source's", () => {
        const graph = new HeatmapGraph({ configuration: { rows: { title: "Rows" } } });
        copy_configuration({ destination: graph.columns_side(), source: graph.rows_side() });
        graph.configuration.columns.title = "Columns";
        assert.equal(graph.configuration.rows.title, "Rows");
    });

    it("copy a side by the placement taken before the copy, within one graph", async () => {
        const graph = new HeatmapGraph({
            data: {
                entries: {
                    matrix: [
                        [1, 2],
                        [3, 4],
                        [5, 6],
                    ],
                },
                rows: { entities: { names: ["a", "b", "c"] } },
                columns: { entities: { names: ["x", "y"] } },
            },
        });
        const source = graph.columns_side();
        const placement = await source.placement();
        copy_side({ destination: graph.rows_side(), source, placement });
        assert.deepEqual(graph.data.rows.entities.names, ["x", "y"]);
        assert.equal(graph.data.rows.entities.order, placement.order);
    });
});

describe("visit_graph_parts", () => {
    it("visits each struct of a graph once, before the structs it holds, but not inside a leaf or a legend", () => {
        const graph = new LinesGraph();
        const parts: object[] = [];
        visit_graph_parts((part) => parts.push(part), graph);
        assert.equal(parts[0], graph);
        assert.equal(new Set(parts).size, parts.length);
        const { legend } = graph.configuration;
        assert.ok(parts.indexOf(graph.configuration) < parts.indexOf(legend));
        assert.ok(parts.includes(graph.configuration.x_axis));
        assert.ok(!parts.includes(graph.configuration.x_axis.scale));
        assert.ok(!parts.includes(legend.font));
    });

    it("visits the views and their halves, and walks a side into its entities and arrangement", () => {
        const graph = new HeatmapGraph();
        const side = graph.rows_side();
        const fields = graph.entries_matrix_fields();
        const parts: object[] = [];
        visit_graph_parts((part) => parts.push(part), [side, fields, graph.data.cells]);
        assert.deepEqual(parts, [
            side,
            graph.data.rows.entities,
            graph.data.rows.arrangement,
            fields,
            fields.data,
            graph.data.entries,
            graph.data.cells,
            fields.configuration,
            graph.configuration.entries.colors,
        ]);
    });

    it("refuses a target which is neither a graph nor sinks", () => {
        assert.throws(() => {
            visit_graph_parts(() => undefined, { name: "x" } as unknown as Sinks);
        }, /^InvalidGraphError: not a sink: an object with name$/);
    });
});
