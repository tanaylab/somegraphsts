// Record the files of the parity fixtures from what TS gives for them (see `ts/test/parity_drawings.ts`): the placement
// of each heatmap, then the figure, the sizes and the hover texts of each graph, and the error of each invalid graph.
// The inputs of the fixtures stay as they are. The files are formatted by prettier afterwards (see
// `make parity_fixture`).
//
// Usage: node scripts/record_parity_fixture.ts
import "../ts/test/plotly_globals.ts";

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type { DrawnGraph } from "../ts/src/render/graphs.ts";
import { place_heatmap } from "../ts/src/render/heatmap_placement.ts";
import { HeatmapGraph } from "../ts/src/schema/types.ts";
import { parity_drawing, parity_error } from "../ts/test/parity_drawings.ts";
import {
    graph_fixture_names,
    GRAPH_FIXTURES,
    invalid_fixture_names,
    INVALID_FIXTURES,
    PLACEMENT_FIXTURES,
    read_graph_input,
    read_invalid_fixture,
    wire_case_value,
} from "../ts/test/parity_fixtures.ts";
import { inline_wire_value } from "../ts/test/puts_and_copies_cases.ts";

// Write a value as the JSON text of a file.
function write_json(path: string, value: unknown): void {
    writeFileSync(path, `${JSON.stringify(value, null, 4)}\n`);
}

// Write the placement which TS gives for each heatmap graph of the fixtures in a directory.
async function record_placements(directory: string): Promise<void> {
    for (const name of graph_fixture_names(directory)) {
        const graph = wire_case_value(read_graph_input(name, directory));
        if (graph instanceof HeatmapGraph) {
            const placement = await place_heatmap(graph);
            write_json(join(directory, `${name}.placement.json`), {
                type: "HeatmapGraphPlacement",
                value: inline_wire_value(placement),
                buffers: [],
            });
        }
    }
}

await record_placements(GRAPH_FIXTURES);
await record_placements(PLACEMENT_FIXTURES);

for (const name of graph_fixture_names()) {
    const drawing = parity_drawing(name, wire_case_value(read_graph_input(name)) as DrawnGraph);
    write_json(join(GRAPH_FIXTURES, `${name}.figure.json`), drawing.figure);
    write_json(join(GRAPH_FIXTURES, `${name}.sizes.json`), { type: "GraphSizes", value: drawing.sizes, buffers: [] });
    write_json(join(GRAPH_FIXTURES, `${name}.hovers.json`), drawing.hovers);
}

for (const name of invalid_fixture_names()) {
    const fixture = read_invalid_fixture(name);
    const error = parity_error(name, wire_case_value(fixture) as DrawnGraph);
    write_json(join(INVALID_FIXTURES, `${name}.json`), { ...fixture, ...error });
}
