// The parity fixtures, which `make capture` captures from the tests of SomeGraphs.jl: each graph's wire case with the
// figure SomeGraphs.jl drew for it, and each invalid graph's wire case with the error SomeGraphs.jl gave for it. Also
// the placement fixtures, which `make capture_placements` captures: each heatmap's wire case with its placement.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
    from_wire,
    type HeatmapGraph,
    HeatmapGraphPlacement,
    SCHEMA_VERSION,
    type SchemaTypes,
    Tree,
} from "../src/schema/types.ts";

/** The directory of the fixtures of the graphs. */
export const GRAPH_FIXTURES = join(import.meta.dirname, "..", "..", "scripts", "test", "parity");

/** The directory of the fixtures of the invalid graphs. */
export const INVALID_FIXTURES = join(GRAPH_FIXTURES, "invalid");

/** The directory of the placement fixtures: heatmaps with placement options and sizes the graph fixtures lack. */
export const PLACEMENT_FIXTURES = join(import.meta.dirname, "..", "..", "scripts", "test", "placement_parity");

/** A buffer of a wire case: its dtype, its values, and a matrix's rows, columns and layout. */
interface CaseBuffer {
    readonly dtype: string;
    readonly values: readonly (number | boolean | string)[];
    readonly rows?: number;
    readonly columns?: number;
    readonly layout?: string;
}

/** A wire case: the name of the type of a value, its wire value, and its buffers. */
interface WireCase {
    readonly type: keyof SchemaTypes;
    readonly value: unknown;
    readonly buffers: readonly CaseBuffer[];
}

/** The fixture of an invalid graph: its wire case, and the error which SomeGraphs.jl gave for it. */
export interface InvalidFixture extends WireCase {
    /** The NestedTests path of the test which gave the graph. */
    readonly test: string;
    /** The function which threw the error: `validate`, or `graph_to_figure` when drawing the valid graph. */
    readonly thrown_by: "validate" | "graph_to_figure";
    /** The error, as Julia's `showerror` shows it. */
    readonly message: string;
}

/**
 * The names of the fixtures of the graphs, which are the paths of their pages in the tests of SomeGraphs.jl, or the
 * names of the placement cases.
 *
 * @param directory The directory of the fixtures.
 * @returns The names, sorted.
 */
export function graph_fixture_names(directory: string = GRAPH_FIXTURES): string[] {
    return readdirSync(directory)
        .filter((file) => file.endsWith(".input.json"))
        .map((file) => file.slice(0, -".input.json".length))
        .sort();
}

/** A value of an enum which the schema names differently from SomeGraphs.jl. */
interface JuliaValueRename {
    /** SomeGraphs.jl's name. */
    readonly julia: string;
    /** The schema's name. */
    readonly ours: string;
    /** Why the name differs. */
    readonly reason: string;
}

/** The values of enums which the schema names differently from SomeGraphs.jl. The fixtures keep SomeGraphs.jl's. */
export const JULIA_VALUE_RENAMES: readonly JuliaValueRename[] = [
    {
        julia: "OptimalTreeReorder",
        ours: "GruvaeusWainerTreeReorder",
        reason:
            "The order is the heuristic of Gruvaeus and Wainer (1972), not the optimal leaf order. Until bb7c1cce, " +
            "SomeGraphs.jl named it after Clustering.jl's `branchorder = :optimal`, and the graph fixtures keep " +
            "that name.",
    },
];

/** The renames of values which some fixture used, so a test can check that each is needed. */
export const USED_VALUE_RENAMES = new Set<JuliaValueRename>();

/**
 * Parse the JSON text of a fixture. Each renamed value of an enum gets the schema's name, both in the wire values and
 * in the messages of the invalid graphs.
 *
 * @param path The path of the fixture's file.
 * @returns The parsed fixture.
 */
export function parsed_fixture(path: string): unknown {
    let text = readFileSync(path, "utf8");
    for (const rename of JULIA_VALUE_RENAMES) {
        const renamed = text.replaceAll(new RegExp(`\\b${rename.julia}\\b`, "g"), rename.ours);
        if (renamed !== text) {
            USED_VALUE_RENAMES.add(rename);
            text = renamed;
        }
    }
    return JSON.parse(text);
}

/**
 * Read the wire case of the fixture of a graph.
 *
 * @param name The name of the fixture.
 * @param directory The directory of the fixture.
 * @returns The wire case of the graph.
 */
export function read_graph_input(name: string, directory: string = GRAPH_FIXTURES): WireCase {
    return parsed_fixture(join(directory, `${name}.input.json`)) as WireCase;
}

/**
 * Read the wire case of the placement of the fixture of a heatmap graph.
 *
 * @param name The name of the fixture.
 * @param directory The directory of the fixture.
 * @returns The wire case of the placement.
 */
export function read_placement_input(name: string, directory: string = GRAPH_FIXTURES): WireCase {
    return parsed_fixture(join(directory, `${name}.placement.json`)) as WireCase;
}

/**
 * Read the placement of the fixture of a heatmap graph, as SomeGraphs.jl computed it.
 *
 * @param name The name of the fixture.
 * @param directory The directory of the fixture.
 * @returns The placement of the rows and the columns.
 */
export function read_graph_placement(name: string, directory: string = GRAPH_FIXTURES): HeatmapGraphPlacement {
    const placement = wire_case_value(read_placement_input(name, directory));
    if (!(placement instanceof HeatmapGraphPlacement)) {
        throw new Error(`the placement of the fixture ${name} isn't a HeatmapGraphPlacement`);
    }
    return placement;
}

/**
 * The placement of a heatmap graph with each side in the order of its entries. A side which shows a dendrogram has a
 * tree in this order, in which each entry joins the merge of the entries before it (see {@link ladder_tree}). Any
 * other side has no tree.
 *
 * @param graph The graph.
 * @returns The placement of the rows and the columns.
 */
export function entries_order_placement(graph: HeatmapGraph): HeatmapGraphPlacement {
    const matrix = graph.data.entries.matrix;
    if (matrix === null) {
        throw new Error("the placement of a heatmap graph without entries");
    }
    const side_placement = (side: "rows" | "columns") => ({
        order: Int32Array.from({ length: matrix[side] }, (_value, index) => index),
        hclust: graph.configuration[side].dendogram_size > 0 ? ladder_tree(matrix[side]) : null,
    });
    return new HeatmapGraphPlacement({ rows: side_placement("rows"), columns: side_placement("columns") });
}

/**
 * The tree of some leaves in their order, in which each leaf joins the merge of the leaves before it. The first merge
 * joins the first 2 leaves. The height of each merge is its (1-based) index.
 *
 * @param n_leaves The number of leaves.
 * @returns The tree.
 */
export function ladder_tree(n_leaves: number): Tree {
    const n_merges = Math.max(n_leaves - 1, 0);
    const merges = Array.from({ length: n_merges }, (_value, index) => index);
    return new Tree({
        lefts: merges.map((index) => (index === 0 ? 0 : n_leaves + index - 1)),
        rights: merges.map((index) => index + 1),
        heights: merges.map((index) => index + 1),
        sizes: merges.map((index) => index + 2),
        order: Array.from({ length: n_leaves }, (_value, index) => index),
        linkage: "ward",
    });
}

/**
 * Read the figure of the fixture of a graph, as SomeGraphs.jl drew it.
 *
 * @param name The name of the fixture.
 * @returns The figure, as parsed JSON.
 */
export function read_graph_figure(name: string): unknown {
    return JSON.parse(readFileSync(join(GRAPH_FIXTURES, `${name}.figure.json`), "utf8"));
}

/**
 * The names of the fixtures of the invalid graphs, which are the paths of their tests with `.` for `/`.
 *
 * @returns The names, sorted.
 */
export function invalid_fixture_names(): string[] {
    return readdirSync(INVALID_FIXTURES)
        .filter((file) => file.endsWith(".json"))
        .map((file) => file.slice(0, -".json".length))
        .sort();
}

/**
 * Read the fixture of an invalid graph.
 *
 * @param name The name of the fixture.
 * @returns The fixture.
 */
export function read_invalid_fixture(name: string): InvalidFixture {
    return parsed_fixture(join(INVALID_FIXTURES, `${name}.json`)) as InvalidFixture;
}

/** A message of a value, which `from_wire` reads: its JSON text and its buffers. */
export interface WireMessage {
    /** The JSON text. */
    readonly json: string;
    /** The buffers. */
    readonly buffers: readonly ArrayBufferView[];
}

/**
 * The message of a wire case.
 *
 * @param wire_case The wire case.
 * @returns The message.
 */
export function wire_case_message(wire_case: WireCase): WireMessage {
    const descriptions = wire_case.buffers.map(({ dtype, values, rows, columns, layout }) =>
        layout === undefined ? { dtype, length: values.length } : { dtype, rows, columns, layout },
    );
    const message = { version: SCHEMA_VERSION, buffers: descriptions, value: wire_case.value };
    return { json: JSON.stringify(message), buffers: wire_case.buffers.map(encoded_buffer) };
}

/**
 * The value of a wire case, read with `from_wire`.
 *
 * @param wire_case The wire case.
 * @returns The value.
 */
export function wire_case_value(wire_case: WireCase): SchemaTypes[keyof SchemaTypes] {
    const { json, buffers } = wire_case_message(wire_case);
    return from_wire(wire_case.type, json, buffers);
}

// The typed array of each numeric dtype.
const NUMBER_ARRAYS: Readonly<Record<string, new (values: readonly number[]) => ArrayBufferView>> = {
    float32: Float32Array,
    float64: Float64Array,
    int8: Int8Array,
    int16: Int16Array,
    int32: Int32Array,
    uint8: Uint8Array,
    uint16: Uint16Array,
    uint32: Uint32Array,
};

// The bytes of a buffer of a wire case.
function encoded_buffer({ dtype, values }: CaseBuffer): ArrayBufferView {
    if (dtype === "string") {
        return new TextEncoder().encode(values.map((value) => `${String(value)}\0`).join(""));
    }
    if (dtype === "bool") {
        return new Uint8Array(values.map((value) => (value === true ? 1 : 0)));
    }
    const array = NUMBER_ARRAYS[dtype];
    if (array === undefined) {
        throw new Error(`a buffer of a fixture has an unknown dtype: ${dtype}`);
    }
    return new array(values.map(Number));
}
