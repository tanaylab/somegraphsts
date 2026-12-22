import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

// The package sets the graph operations, which a heatmap side's placement calls. Its exports are checked too.
import * as package_exports from "../src/index.ts";
import {
    BarsGraph,
    HeatmapGraph,
    LineData,
    LinePartFields,
    LinesGraph,
    PointsGraph,
    SeriesBarsGraph,
} from "../src/schema/types.ts";
import { InvalidGraphError } from "../src/schema_support.ts";
import { HeatmapSide, PartFields } from "../src/views.ts";

describe("views", () => {
    it("a vector view holds the graph's own objects", () => {
        const graph = new PointsGraph();
        const x_axis = graph.x_axis_vector_fields();
        assert.equal(x_axis.data.values, graph.data.x);
        assert.equal(x_axis.data.entities, graph.data.points.entities);
        assert.equal(x_axis.configuration.axis, graph.configuration.x_axis);
        assert.equal(graph.y_axis_vector_fields().data.entities, x_axis.data.entities);
        x_axis.data.values.title = "X";
        assert.equal(graph.data.x.title, "X");
        assert.equal(graph.points_entities(), graph.data.points.entities);
    });

    it("the configuration of a colors view and of a sizes view has their scale", () => {
        const graph = new PointsGraph();
        const colors = graph.points_colors_vector_fields();
        assert.equal(colors.configuration.colors, graph.configuration.points.colors);
        assert.equal(colors.configuration.scale, graph.configuration.points.colors.scale);
        const sizes = graph.points_sizes_vector_fields();
        assert.equal(sizes.configuration.sizes, graph.configuration.points.sizes);
        assert.equal(sizes.configuration.scale, graph.configuration.points.sizes.scale);
    });

    it("no view can be assigned to", () => {
        const x_axis = new PointsGraph().x_axis_vector_fields() as unknown as { data: unknown };
        assert.throws(() => {
            x_axis.data = null;
        }, TypeError);
        const line = new LinesGraph().add_line() as unknown as { x: unknown; index: number };
        assert.throws(() => {
            line.x = null;
        }, TypeError);
        assert.throws(() => {
            line.index = 1;
        }, TypeError);
    });

    it("a part view aliases its entities, and has the roles of its part", () => {
        const graph = new LinesGraph();
        const line = graph.add_line({ name: "first" });
        assert.ok(line instanceof PartFields);
        assert.equal(line.graph, graph);
        assert.equal(line.index, 0);
        assert.equal(line.data, graph.data.lines[0]);
        assert.equal(line.data.name, "first");
        assert.equal(line.entities, line.data.points);
        assert.equal(line.x.data.values, line.data.x);
        assert.equal(line.x.data.entities, line.data.points);
        assert.equal(line.y.configuration.axis, graph.configuration.y_axis);
        assert.throws(() => line.values, /^InvalidGraphError: no values role for LineData$/);
        assert.ok(line instanceof LinePartFields);
        assert.equal(line.name, "first");
        line.name = "renamed";
        assert.equal(line.data.name, "renamed");
        line.width = 2;
        assert.equal(line.data.width, 2);
        assert.throws(() => {
            (line as unknown as { width: unknown }).width = "wide";
        }, /LineData\.width/);
        assert.equal(line.points, line.entities);
        assert.equal(graph.line_part_fields({ index: 0 }).data, line.data);
        assert.equal(graph.add_line(new LineData()).index, 1);
        assert.throws(
            () => graph.line_part_fields({ index: 2 }),
            /^InvalidGraphError: no LinesGraph\.data\.lines\[2\] \(there are 2\)$/,
        );
        assert.throws(() => graph.line_part_fields({ index: 0.5 }), InvalidGraphError);
    });

    it("a series view has a values role", () => {
        const graph = new SeriesBarsGraph();
        const series = graph.add_series();
        assert.equal(series.entities, series.data.bars);
        assert.equal(series.values.data.values, series.data.values);
        assert.throws(() => series.x, /^InvalidGraphError: no x role for SeriesData$/);
    });

    it("the annotations of bars", () => {
        const graph = new BarsGraph();
        assert.equal(graph.add_annotation(), 0);
        assert.equal(graph.add_annotation({ is_shown: false }), 1);
        const annotation = graph.data.annotations[1];
        assert.equal(annotation?.is_shown, false);
        const colors = graph.annotations_colors_vector_fields({ index: 1 });
        assert.equal(colors.data.values, annotation.values);
        assert.equal(colors.data.entities, graph.data.bars);
        assert.equal(colors.configuration.colors, annotation.colors);
        assert.throws(() => graph.annotations_colors_vector_fields({ index: 2 }), InvalidGraphError);
    });

    it("the views of a heatmap", async () => {
        const graph = new HeatmapGraph({
            data: {
                entries: {
                    matrix: [
                        [1, 2],
                        [3, 4],
                        [5, 6],
                    ],
                },
            },
        });
        const entries = graph.entries_matrix_fields();
        assert.equal(entries.data.values, graph.data.entries);
        assert.equal(entries.data.entities, graph.data.cells);
        assert.equal(entries.data.rows_entities, graph.rows_entities());
        assert.equal(entries.data.columns_entities, graph.columns_entities());
        assert.equal(entries.configuration.colors, graph.configuration.entries.colors);
        assert.equal(entries.configuration.scale, graph.configuration.entries.colors.scale);
        assert.equal(graph.rows_arrangement(), graph.data.rows.arrangement);
        const groups = graph.columns_groups_vector_data_fields();
        assert.equal(groups.values, graph.data.columns.arrangement.groups);
        assert.equal(groups.entities, graph.data.columns.entities);
        const rows = graph.rows_side();
        assert.ok(rows instanceof HeatmapSide);
        assert.equal(rows.data(), graph.data.rows);
        assert.equal(rows.configuration(), graph.configuration.rows);
        assert.equal(graph.columns_side().data(), graph.data.columns);
        assert.equal((await rows.placement()).order.length, 3);
        assert.equal((await graph.columns_side().placement()).order.length, 2);
        assert.equal(graph.add_rows_annotation(), 0);
        assert.equal(graph.rows_annotations_colors_vector_fields({ index: 0 }).data.entities, graph.data.rows.entities);
    });

    it("are types only in the package, so a user gets them only from a graph", () => {
        assert.ok(!("HeatmapSide" in package_exports));
        assert.ok(!("PartFields" in package_exports));
    });
});
