import "./plotly_globals.ts";
import "../src/index.ts";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HeatmapGraph } from "../src/schema/types.ts";

// A heatmap graph of 3 rows and 4 columns, whose columns are in 2 groups, so the default `groups_gap` of 5 pixels lies
// between them.
function grouped_heatmap_graph(): HeatmapGraph {
    const graph = new HeatmapGraph({
        data: {
            entries: {
                matrix: [
                    [1, 2, 3, 4],
                    [5, 6, 7, 8],
                    [9, 10, 11, 12],
                ],
            },
        },
    });
    graph.data.columns.arrangement.groups.vector = ["a", "a", "b", "b"];
    return graph;
}

describe("a heatmap graph's data_size", () => {
    it("is the cells' size times the shown entries, plus the gaps, rounded up", async () => {
        const size = await grouped_heatmap_graph().data_size({ cell_size: { width: 10, height: 0.5 } });
        assert.deepEqual([size.width, size.height], [45, 2]);
    });

    it("counts only the shown entries", async () => {
        const graph = grouped_heatmap_graph();
        graph.data.rows.entities.mask = [true, false, true];
        const size = await graph.data_size({ cell_size: { width: 2.5, height: 0.3 } });
        assert.deepEqual([size.width, size.height], [15, 1]);
    });

    it("leaves out a dimension whose cell size is left out", async () => {
        const size = await grouped_heatmap_graph().data_size({ cell_size: { height: 7 } });
        assert.deepEqual([size.width, size.height], [null, 21]);
    });

    it("refuses a cell size which isn't above zero", async () => {
        await assert.rejects(grouped_heatmap_graph().data_size({ cell_size: { width: 0 } }), {
            name: "InvalidGraphError",
            message: "too low cell_size.width: 0.0\nis not above: 0",
        });
    });
});

describe("a heatmap graph's cell_size", () => {
    it("is what the gaps leave of the data area, divided by the shown entries", async () => {
        const size = await grouped_heatmap_graph().cell_size({ data_size: { width: 45, height: 2 } });
        assert.deepEqual([size.width, size.height], [10, Math.fround(2 / 3)]);
    });

    it("gives back the data size it came from", async () => {
        const graph = grouped_heatmap_graph();
        for (let length = 6; length <= 200; length += 1) {
            const cell_size = await graph.cell_size({ data_size: { width: length, height: length } });
            const data_size = await graph.data_size({ cell_size });
            assert.deepEqual([data_size.width, data_size.height], [length, length], String(length));
        }
    });

    it("refuses a data size which isn't above the gaps", async () => {
        await assert.rejects(grouped_heatmap_graph().cell_size({ data_size: { width: 5, height: 10 } }), {
            name: "InvalidGraphError",
            message: "too low data_size.width: 5\nis not above: 5",
        });
    });
});
