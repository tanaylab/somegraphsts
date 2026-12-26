// The cases of the puts' and copies' fixture, which every language's puts and copies pass. Each case gives a graph, a
// function, its sinks (by the names of their views) and its arguments. It expects the data of the graph after the
// function, and its configuration if the case gives one, or what a get returns. A case of `clone_sharing_data` changes
// the clone, and also expects the clone after its changes. A case of `visit_graph_parts` visits its sinks, or the whole
// graph if it names none. It expects the kinds of the visited structs of the schema, sorted, one per struct. The views
// differ between the languages, so they aren't listed. A case which must be refused has `"error": "invalid"` in its
// file.

import "./plotly_globals.ts";
// The package sets the graph operations, which the entities' `add_hovers` calls.
import "../src/index.ts";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { view_method_names } from "../../scripts/generator/load_views.ts";
import type { View } from "../../scripts/generator/model.ts";
import { struct_parts } from "../src/schema/parts.ts";
import {
    ArrangementData,
    BarsGraph,
    DistributionGraph,
    DistributionsGraph,
    from_wire,
    HeatmapGraph,
    LineGraph,
    LinesGraph,
    MatrixEntitiesData,
    PercentFormat,
    PointsGraph,
    SCHEMA_VERSION,
    type SchemaTypes,
    SeriesBarsGraph,
    SidePlacement,
    to_wire,
    Tree,
    VectorEntitiesData,
} from "../src/schema/types.ts";
import { type Matrix, matrix_entry } from "../src/schema_support.ts";
import {
    type AnySink,
    copy_annotations,
    copy_arrangement,
    copy_configuration,
    copy_entities,
    copy_side,
    get_matrix_names_data,
    get_vector_names_data,
    type MatrixDataSinks,
    put_arrangement_data,
    put_entities_data,
    put_matrix_data,
    put_matrix_names_data,
    put_placement,
    put_vector_data,
    put_vector_mask_data,
    put_vector_names_data,
    put_vector_order_data,
    put_vector_tree_data,
    type Sinks,
    type VectorDataOptions,
    type VectorDataSinks,
    visit_graph_parts,
} from "../src/sources.ts";
import { HeatmapSide, type IndexOptions, PartFields, type PartRole } from "../src/views.ts";
import { type Json, WireReader } from "../src/wire.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";

/** The directory of the puts' and copies' fixture. */
export const PUTS_AND_COPIES_FIXTURE = fixture_directory("puts_and_copies");

/** The kinds of graphs, which name their views in `schema/somegraphs.views.json`. */
export type GraphKind =
    | "PointsGraph"
    | "LineGraph"
    | "LinesGraph"
    | "BarsGraph"
    | "SeriesBarsGraph"
    | "DistributionGraph"
    | "DistributionsGraph"
    | "HeatmapGraph";

/** A sink, named by its view: a part of it by `index`, a role of a part, a half, or a leaf. */
export interface SinkName {
    /** The name of the view in `schema/somegraphs.views.json`. */
    readonly view: string;
    /** The (0-based) index of a part or of an annotation. */
    readonly index?: number;
    /** A role of a part. */
    readonly role?: PartRole;
    /** A half of a view. */
    readonly half?: "data" | "configuration";
    /** A leaf of a view, of a half, of a part, or of a side. */
    readonly leaf?: "values" | "entities" | "arrangement" | "rows_entities" | "columns_entities";
}

/** The functions which the fixture tests. */
export type PutsFunction =
    | "put_vector_data"
    | "put_vector_names_data"
    | "get_vector_names_data"
    | "put_vector_mask_data"
    | "put_vector_order_data"
    | "put_vector_tree_data"
    | "put_matrix_data"
    | "put_matrix_names_data"
    | "get_matrix_names_data"
    | "add_hovers"
    | "put_entities_data"
    | "put_arrangement_data"
    | "put_placement"
    | "copy_entities"
    | "copy_arrangement"
    | "copy_annotations"
    | "copy_configuration"
    | "copy_side"
    | "clone_sharing_data"
    | "visit_graph_parts";

/** A graph of a case: its kind, its data and maybe its configuration, as values of wire messages. */
export interface PutsGraph {
    /** The kind of the graph. */
    readonly kind: GraphKind;
    /** The data of the graph. */
    readonly data: Json;
    /** The whole configuration of the graph. Without it, the graph has the default configuration. */
    readonly configuration?: Json;
}

/** What a case gives: a graph, maybe the graph a copy copies from, the function, its sinks and its arguments. */
export interface PutsInputs {
    /** The graph. */
    readonly graph: PutsGraph;
    /** The graph which holds the `source` of a copy. Without it, the `source` is in the `graph`. */
    readonly source_graph?: PutsGraph;
    /** The function. */
    readonly function: PutsFunction;
    /**
     * The sinks: one, or an array of them. `add_hovers` takes one, which is entities. The sinks of a copy are its
     * `destination`. The sinks of `visit_graph_parts` are its `target`, which is the whole graph if there are none.
     */
    readonly sinks: SinkName | readonly SinkName[];
    /**
     * The arguments of the function, by their names. Structs are given as values of wire messages. The `source` of a
     * copy is a sink name.
     */
    readonly arguments: Readonly<Record<string, Json>>;
    /** What `clone_sharing_data` changes in the clone of the graph, after it clones it. */
    readonly clone_changes?: CloneChanges;
}

/**
 * What a case of `clone_sharing_data` changes in the clone of its graph. Each is at a path of field names from the
 * clone.
 */
export interface CloneChanges {
    /** A field of the clone to set to a value. */
    readonly field: { readonly path: readonly string[]; readonly value: Json };
    /** An entry of a data vector of the clone to change in place, by its (0-based) index. */
    readonly entry: { readonly path: readonly string[]; readonly index: number; readonly value: Json };
}

/** The data of a graph, as the value of a wire message, and its configuration if the case gives one. */
export interface PutsGraphState {
    /** The data of the graph. */
    readonly data: Json;
    /** The configuration of the graph. */
    readonly configuration?: Json;
}

/**
 * What a case expects: the data of the graph after a put, as the value of a wire message, or what a get returns. A
 * case which gives the configuration of its graph also expects the configuration after the put. A case of
 * `clone_sharing_data` also expects the clone after its changes. A case of `visit_graph_parts` expects the sorted
 * `kinds` of the structs of the schema which it visits. The arrays of a wire message are all inline.
 */
export type PutsExpected =
    | (PutsGraphState & { readonly clone?: PutsGraphState })
    | { readonly kinds: Json }
    | { readonly names: Json }
    | { readonly name_per_row: Json; readonly name_per_column: Json };

/** A case of the fixture: its inputs, and the message of the error which TS raises if it must be refused. */
export interface PutsCase {
    /** The name of the case, and of its file. */
    readonly name: string;
    /** What the case gives. */
    readonly inputs: PutsInputs;
    /** The message of TS's error, if the case must be refused. */
    readonly error?: string;
}

// The views of each kind of graph, by their names, from the views file.
const VIEWS = (
    JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "schema", "somegraphs.views.json"), "utf8")) as {
        views: Readonly<Record<GraphKind, Readonly<Record<string, { view: View["view"]; part?: string } | undefined>>>>;
    }
).views;

// The class of each kind of graph.
const GRAPH_CLASSES: Readonly<Record<GraphKind, new () => SchemaTypes["Graph"]>> = {
    PointsGraph,
    LineGraph,
    LinesGraph,
    BarsGraph,
    SeriesBarsGraph,
    DistributionGraph,
    DistributionsGraph,
    HeatmapGraph,
};

// A tree of 3 leaves: the first 2 merge, then the third joins them.
function three_leaves_tree(): Tree {
    return new Tree({
        lefts: [0, 3],
        rights: [1, 2],
        heights: [1, 2.5],
        sizes: [2, 3],
        order: [0, 1, 2],
        linkage: "ward",
    });
}

// Some values of 3 entries, which a `Float32Array` holds exactly.
const VALUES = [1.5, 2, -0.25];

// A points graph whose 3 points are named.
function named_points(): SchemaTypes["Graph"] {
    return new PointsGraph({ data: { points: { entities: { names: ["a", "b", "c"] } } } });
}

// A heatmap graph of 3 named rows and 2 named columns.
function named_heatmap(): SchemaTypes["Graph"] {
    return new HeatmapGraph({
        data: { rows: { entities: { names: ["r1", "r2", "r3"] } }, columns: { entities: { names: ["c1", "c2"] } } },
    });
}

// A heatmap graph of 3 named rows and 2 named columns, whose rows are arranged and clustered by every input which a
// placement replaces. The gaps are those of the rows.
function arranged_heatmap(groups_gap: number, subgroups_gap: number): SchemaTypes["Graph"] {
    return new HeatmapGraph({
        data: {
            rows: {
                entities: { names: ["r1", "r2", "r3"] },
                arrangement: {
                    hclust: three_leaves_tree(),
                    groups: { vector: ["g", "g", "h"], title: "G" },
                    subgroups: { vector: ["s", "t", "t"], title: "S" },
                    order_by: { vector: VALUES, title: "O" },
                    arrange_by: [
                        [1, 2],
                        [3, 4],
                        [5, 6],
                    ],
                },
            },
            columns: { entities: { names: ["c1", "c2"] } },
        },
        configuration: {
            rows: {
                tree_source: "ClusteredTree",
                order_source: "GruvaeusWainerTreeReorder",
                linkage: "WardLinkage",
                metric: "CorrelationMetric",
                groups_gap,
                subgroups_gap,
            },
        },
    });
}

// A series bars graph of one series.
function one_series(): SchemaTypes["Graph"] {
    return new SeriesBarsGraph({ data: { series: [{}] } });
}

// A bars graph of one annotation.
function one_annotation(): SchemaTypes["Graph"] {
    return new BarsGraph({ data: { annotations: [{}] } });
}

// A heatmap graph of 3 rows and 2 columns, whose sides differ in their entities, arrangement, annotations and
// configuration. A copy copies from it.
function sided_heatmap(): SchemaTypes["Graph"] {
    return new HeatmapGraph({
        data: {
            rows: {
                entities: {
                    names: ["r1", "r2", "r3"],
                    hover_lines: [["h1", "h2", "h3"]],
                    mask: [true, true, false],
                    order: [1, 2, 0],
                },
                arrangement: {
                    hclust: three_leaves_tree(),
                    groups: { vector: ["g", "g", "h"], title: "G" },
                    order_by: { vector: VALUES, title: "O" },
                },
                annotations: [{ values: { vector: VALUES, title: "A" } }, { values: { vector: ["x", "y", "x"] } }],
                annotations_order: [1, 0],
            },
            columns: {
                entities: { names: ["c1", "c2"], hover_lines: [["k1", "k2"]] },
                arrangement: { subgroups: { vector: ["s", "t"], title: "S" } },
                annotations: [{ values: { vector: [0.5, 1] }, is_shown: false }],
            },
        },
        configuration: {
            rows: { title: "Rows", groups_gap: 5, tree_source: "ClusteredTree", linkage: "AverageLinkage" },
            columns: { title: "Columns", show_ticks: false, subgroups_gap: 3 },
        },
    });
}

/**
 * The cases of the fixture.
 *
 * @returns The cases.
 */
export function puts_and_copies_cases(): PutsCase[] {
    return [...result_cases(), ...refusal_cases()];
}

// The cases which give a result.
function result_cases(): PutsCase[] {
    const percent = inline_wire_value(new PercentFormat());
    return [
        put_case("put_vector_data.x_axis", named_points(), { view: "x_axis" }, { value_per_entry: VALUES, title: "X" }),
        put_case(
            "put_vector_data.hover_title",
            named_points(),
            { view: "x_axis" },
            {
                value_per_entry: VALUES,
                title: "X",
                hover_title: "the X",
            },
        ),
        put_case(
            "put_vector_data.no_hover_title",
            named_points(),
            { view: "x_axis" },
            {
                value_per_entry: VALUES,
                title: "X",
                hover_title: null,
            },
        ),
        put_case(
            "put_vector_data.not_hovered",
            named_points(),
            { view: "x_axis" },
            {
                value_per_entry: VALUES,
                is_hovered: false,
            },
        ),
        put_case(
            "put_vector_data.hover_format",
            named_points(),
            { view: "x_axis" },
            {
                value_per_entry: [0.5, 0.25, 1],
                hover_format: percent,
            },
        ),
        put_case(
            "put_vector_data.strings",
            named_points(),
            { view: "points_colors" },
            { value_per_entry: ["p", "q", "p"] },
        ),
        put_case(
            "put_vector_data.sizes",
            named_points(),
            { view: "points_sizes" },
            { value_per_entry: VALUES, title: "S" },
        ),
        put_case("put_vector_data.shared_entities", named_points(), [{ view: "x_axis" }, { view: "y_axis" }], {
            value_per_entry: VALUES,
            title: "both",
        }),
        put_case(
            "put_vector_data.data_half",
            named_points(),
            { view: "x_axis", half: "data" },
            { value_per_entry: VALUES },
        ),
        put_case(
            "put_vector_data.configuration_half",
            named_points(),
            { view: "x_axis", half: "configuration" },
            {
                value_per_entry: VALUES,
            },
        ),
        put_case(
            "put_vector_data.entities",
            named_points(),
            { view: "points" },
            { value_per_entry: VALUES, title: "hover" },
        ),
        put_case(
            "put_vector_data.values",
            named_points(),
            { view: "x_axis", leaf: "values" },
            { value_per_entry: VALUES },
        ),
        put_case(
            "put_vector_data.part_role",
            one_series(),
            { view: "series", index: 0, role: "values" },
            {
                value_per_entry: VALUES,
                title: "series",
            },
        ),
        put_case(
            "put_vector_data.part_entities",
            one_series(),
            { view: "series", index: 0, leaf: "entities" },
            {
                value_per_entry: VALUES,
            },
        ),
        put_case(
            "put_vector_data.annotation",
            one_annotation(),
            { view: "annotations", index: 0 },
            {
                value_per_entry: ["x", "y", "x"],
            },
        ),
        put_case(
            "put_vector_data.rows_groups",
            named_heatmap(),
            { view: "rows_groups" },
            {
                value_per_entry: ["g", "g", "h"],
                is_hovered: false,
            },
        ),
        put_case(
            "put_vector_data.rows_side",
            named_heatmap(),
            { view: "rows_side" },
            { value_per_entry: VALUES, title: "row" },
        ),
        put_case(
            "put_vector_names_data.points",
            new PointsGraph(),
            { view: "points" },
            {
                name_per_entry: ["a", "b", "c"],
            },
        ),
        put_case(
            "put_vector_names_data.same_names",
            named_points(),
            { view: "x_axis" },
            {
                name_per_entry: ["a", "b", "c"],
            },
        ),
        put_case("get_vector_names_data.named", named_points(), [{ view: "x_axis" }, { view: "edges" }], {}),
        put_case("get_vector_names_data.unnamed", new PointsGraph(), { view: "x_axis" }, {}),
        put_case(
            "put_vector_mask_data.points",
            named_points(),
            { view: "points" },
            {
                is_shown_per_entry: [true, false, true],
            },
        ),
        put_case("put_vector_order_data.points", named_points(), { view: "points" }, { order: [2, 0, 1] }),
        put_case(
            "put_vector_tree_data.rows_side",
            named_heatmap(),
            { view: "rows_side" },
            {
                hclust: tree_wire_value(three_leaves_tree()),
            },
        ),
        put_case(
            "put_vector_tree_data.none",
            new HeatmapGraph({
                data: {
                    rows: { entities: { names: ["r1", "r2", "r3"] }, arrangement: { hclust: three_leaves_tree() } },
                },
            }),
            { view: "rows_arrangement" },
            { hclust: null },
        ),
        put_case(
            "put_matrix_data.entries",
            named_heatmap(),
            { view: "entries" },
            {
                value_per_row_per_column: [
                    [1, 2],
                    [3, 4],
                    [5, 6.5],
                ],
                title: "E",
            },
        ),
        put_case(
            "put_matrix_names_data.entries",
            new HeatmapGraph(),
            { view: "entries" },
            {
                name_per_row: ["r1", "r2", "r3"],
                name_per_column: ["c1", "c2"],
            },
        ),
        put_case(
            "get_matrix_names_data.rows_only",
            new HeatmapGraph({ data: { rows: { entities: { names: ["r1", "r2"] } } } }),
            { view: "entries", half: "data" },
            {},
        ),
        put_case("add_hovers.points", named_points(), { view: "points" }, { hovers: ["x", "y", "z"] }),
        put_case("add_hovers.titled", named_points(), { view: "points" }, { hovers: ["x", "y", "z"], title: "T" }),
        put_case(
            "add_hovers.cells",
            named_heatmap(),
            { view: "entries", leaf: "entities" },
            {
                hovers: [
                    ["a", "b"],
                    ["c", "d"],
                    ["e", "f"],
                ],
                title: "cell",
            },
        ),
        put_case(
            "put_entities_data.rows",
            named_heatmap(),
            { view: "rows" },
            {
                source: inline_wire_value(
                    new VectorEntitiesData({
                        names: ["r1", "r2", "r3"],
                        hover_lines: [["h1", "h2", "h3"]],
                        mask: [true, true, false],
                        order: [1, 2, 0],
                    }),
                ),
            },
        ),
        put_case(
            "put_arrangement_data.rows_side",
            named_heatmap(),
            { view: "rows_side" },
            {
                source: inline_wire_value(
                    new ArrangementData({
                        hclust: three_leaves_tree(),
                        groups: { vector: ["g", "g", "h"] },
                        order_by: { vector: VALUES },
                    }),
                ),
            },
        ),
        placement_case(
            "put_placement.rows_side",
            arranged_heatmap(5, 0),
            "rows_side",
            new SidePlacement({
                order: [1, 2, 0],
                hclust: new Tree({
                    lefts: [1, 3],
                    rights: [2, 0],
                    heights: [0.5, 1.5],
                    sizes: [2, 3],
                    order: [1, 2, 0],
                    linkage: "average",
                }),
            }),
        ),
        placement_case(
            "put_placement.no_gaps",
            arranged_heatmap(0, 2),
            "rows_side",
            new SidePlacement({ order: [2, 0, 1], hclust: null }),
        ),
        placement_case(
            "put_placement.columns_side",
            arranged_heatmap(5, 0),
            "columns_side",
            new SidePlacement({ order: [1, 0], hclust: null }),
        ),
        ...copy_cases(),
        ...clone_cases(),
        ...visit_cases(),
    ];
}

// The cases of `visit_graph_parts`: a whole graph, whose legend is visited but not walked into, and some sinks, which
// share a leaf.
function visit_cases(): PutsCase[] {
    const lines = new LinesGraph({ data: { lines: [{ x: { vector: VALUES }, y: { vector: VALUES } }] } });
    const sinks = [{ view: "rows_side" }, { view: "entries" }, { view: "entries", leaf: "entities" as const }];
    return [
        visit_case("visit_graph_parts.lines", lines, []),
        visit_case("visit_graph_parts.sinks", named_heatmap(), sinks),
    ];
}

// The cases of `clone_sharing_data`: a field set in the clone stays out of the graph, and an entry of a data vector
// changed in the clone is changed in the graph too.
function clone_cases(): PutsCase[] {
    const points = new PointsGraph({ data: { x: { vector: VALUES }, y: { vector: VALUES } } });
    return [
        clone_case("clone_sharing_data.points", points, {
            field: { path: ["data", "figure_title"], value: "Clone" },
            entry: { path: ["data", "x", "vector"], index: 0, value: 9 },
        }),
        clone_case("clone_sharing_data.heatmap", sided_heatmap(), {
            field: { path: ["configuration", "rows", "title"], value: "Clone" },
            entry: { path: ["data", "rows", "arrangement", "order_by", "vector"], index: 1, value: 7 },
        }),
    ];
}

// The cases of each copy which give a result: from the other side of the same graph, and from a side of another graph.
function copy_cases(): PutsCase[] {
    const rows_side = { view: "rows_side" };
    const columns_side = { view: "columns_side" };
    const columns_placement = new SidePlacement({ order: [1, 0], hclust: null });
    const rows_placement = new SidePlacement({ order: [1, 2, 0], hclust: three_leaves_tree() });
    return [
        copy_case("copy_entities.same_graph", sided_heatmap(), rows_side, columns_side),
        copy_case("copy_entities.points", named_points(), { view: "points" }, rows_side, {
            source_graph: sided_heatmap(),
        }),
        copy_case("copy_arrangement.same_graph", sided_heatmap(), columns_side, rows_side),
        copy_case("copy_arrangement.other_graph", named_heatmap(), rows_side, rows_side, {
            source_graph: sided_heatmap(),
        }),
        copy_case("copy_annotations.same_graph", sided_heatmap(), columns_side, rows_side),
        copy_case("copy_annotations.other_graph", named_heatmap(), rows_side, columns_side, {
            source_graph: sided_heatmap(),
        }),
        copy_case("copy_configuration.same_graph", sided_heatmap(), rows_side, columns_side),
        copy_case("copy_configuration.other_graph", named_heatmap(), columns_side, rows_side, {
            source_graph: sided_heatmap(),
        }),
        copy_case("copy_side.same_graph", sided_heatmap(), rows_side, columns_side, { placement: columns_placement }),
        copy_case("copy_side.other_graph", named_heatmap(), rows_side, rows_side, {
            source_graph: sided_heatmap(),
            placement: rows_placement,
        }),
    ];
}

// The cases which must be refused, with the message of TS's error.
function refusal_cases(): PutsCase[] {
    return [
        refused_case(
            "refuses.put_vector_data.matrix",
            named_heatmap(),
            { view: "entries" },
            { value_per_entry: VALUES },
            "can't put a value per entity into a matrix sink: MatrixValuesData",
        ),
        refused_case(
            "refuses.put_vector_data.booleans",
            named_points(),
            { view: "x_axis" },
            { value_per_entry: [true, false, true] },
            "put_vector_data.value_per_entry[0]: expected a number, got boolean: true",
        ),
        refused_case(
            "refuses.put_matrix_data.vector",
            named_points(),
            { view: "x_axis" },
            { value_per_row_per_column: [[1, 2]] },
            "can't put a value per matrix entry into a vector sink: VectorValuesData",
        ),
        refused_case(
            "refuses.put_vector_names_data.other_names",
            named_points(),
            { view: "x_axis" },
            { name_per_entry: ["a", "c", "b"] },
            'the names: ["a","c","b"]\ndiffer from the names the entities already have: ["a","b","c"]',
        ),
        refused_case(
            "refuses.put_matrix_names_data.vector",
            named_points(),
            { view: "x_axis" },
            { name_per_row: ["r"], name_per_column: ["c"] },
            "can't name the rows and columns of a vector sink: an object with data, configuration",
        ),
        refused_case(
            "refuses.put_matrix_names_data.other_names",
            named_heatmap(),
            { view: "entries" },
            { name_per_row: ["r1", "r2", "r3"], name_per_column: ["c2", "c1"] },
            'the names: ["c2","c1"]\ndiffer from the names the entities already have: ["c1","c2"]',
        ),
        refused_case(
            "refuses.get_vector_names_data.different_names",
            new PointsGraph({
                data: { points: { entities: { names: ["a", "b"] } }, edges: { entities: { names: ["e"] } } },
            }),
            [{ view: "points" }, { view: "edges" }],
            {},
            "the sinks have entities with different names",
        ),
        refused_case(
            "refuses.part",
            one_series(),
            { view: "series", index: 0 },
            { value_per_entry: VALUES },
            "a part isn't a sink, so give one of its roles or its entities: SeriesPartFields",
        ),
        refused_case(
            "refuses.missing_part",
            one_series(),
            { view: "series", index: 1, role: "values" },
            { value_per_entry: VALUES },
            "no SeriesBarsGraph.data.series[1] (there are 1)",
        ),
        refused_case(
            "refuses.add_hovers.size",
            new PointsGraph({ data: { points: { entities: { hover_lines: [["a", "b", "c"]] } } } }),
            { view: "points" },
            { hovers: ["x", "y"] },
            "invalid size of added hovers: 2\nis different from size of existing hovers: 3",
        ),
        refused_case(
            "refuses.add_hovers.cells_size",
            new HeatmapGraph({
                data: {
                    cells: {
                        hover_lines: [
                            [
                                ["a", "b"],
                                ["c", "d"],
                                ["e", "f"],
                            ],
                        ],
                    },
                },
            }),
            { view: "entries", leaf: "entities" },
            { hovers: [["a", "b"]] },
            "invalid size of added hovers: 1 x 2\nis different from size of existing hovers: 3 x 2",
        ),
        refused_case(
            "refuses.add_hovers.rows_into_vector",
            named_points(),
            { view: "points" },
            { hovers: [["x"], ["y"], ["z"]] },
            "the hovers of vector entities must be an array of strings",
        ),
        refused_case(
            "refuses.put_matrix_names_data.side",
            named_heatmap(),
            { view: "rows_side" },
            { name_per_row: ["r1", "r2", "r3"], name_per_column: ["c1", "c2"] },
            "can't name the rows and columns of a vector sink: HeatmapSide",
        ),
        refused_case(
            "refuses.put_placement.arrangement",
            named_heatmap(),
            { view: "rows_arrangement" },
            { placement: inline_wire_value(new SidePlacement({ order: [0, 1, 2], hclust: null })) },
            "can't put a placement into anything but a heatmap side: ArrangementData",
        ),
        copy_case(
            "refuses.copy_entities.matrix",
            sided_heatmap(),
            { view: "entries" },
            { view: "rows_side" },
            {
                error: "can't put a value per entity into a matrix sink: MatrixValuesData",
            },
        ),
        copy_case(
            "refuses.copy_entities.from_entities",
            sided_heatmap(),
            { view: "rows" },
            { view: "columns" },
            {
                error: "can't copy entities from anything but a heatmap side: VectorEntitiesData",
            },
        ),
        copy_case(
            "refuses.copy_arrangement.from_arrangement",
            sided_heatmap(),
            { view: "rows_side" },
            { view: "columns_arrangement" },
            { error: "can't copy an arrangement from anything but a heatmap side: ArrangementData" },
        ),
        copy_case(
            "refuses.copy_annotations.into_arrangement",
            sided_heatmap(),
            { view: "rows_arrangement" },
            { view: "columns_side" },
            { error: "can't copy annotations into anything but a heatmap side: ArrangementData" },
        ),
        copy_case(
            "refuses.copy_configuration.into_entities",
            sided_heatmap(),
            { view: "rows" },
            { view: "columns_side" },
            { error: "can't copy a configuration into anything but a heatmap side: VectorEntitiesData" },
        ),
        copy_case(
            "refuses.copy_side.from_entities",
            sided_heatmap(),
            { view: "rows_side" },
            { view: "columns" },
            {
                placement: new SidePlacement({ order: [1, 0], hclust: null }),
                error: "can't copy a side from anything but a heatmap side: VectorEntitiesData",
            },
        ),
        ...matrix_refusal_cases(),
    ];
}

// The cases of each put of a value per entity, which must refuse the entries of a heatmap.
function matrix_refusal_cases(): PutsCase[] {
    const arguments_per_function: readonly (readonly [PutsFunction, Readonly<Record<string, Json>>])[] = [
        ["put_vector_names_data", { name_per_entry: ["a", "b", "c"] }],
        ["put_vector_mask_data", { is_shown_per_entry: [true, false, true] }],
        ["put_vector_order_data", { order: [2, 0, 1] }],
        ["put_vector_tree_data", { hclust: null }],
        ["put_entities_data", { source: inline_wire_value(new VectorEntitiesData({ names: ["a", "b", "c"] })) }],
        ["put_arrangement_data", { source: inline_wire_value(new ArrangementData()) }],
    ];
    return arguments_per_function.map(([function_name, given]) =>
        refused_case(
            `refuses.${function_name}.matrix`,
            named_heatmap(),
            { view: "entries" },
            given,
            "can't put a value per entity into a matrix sink: MatrixValuesData",
        ),
    );
}

// A case which gives a result.
function put_case(
    name: string,
    graph: SchemaTypes["Graph"],
    sinks: SinkName | readonly SinkName[],
    given: Readonly<Record<string, Json>>,
): PutsCase {
    return { name, inputs: { graph: puts_graph(graph), function: function_of(name), sinks, arguments: given } };
}

// A case which must be refused, with the message of TS's error.
function refused_case(
    name: string,
    graph: SchemaTypes["Graph"],
    sinks: SinkName | readonly SinkName[],
    given: Readonly<Record<string, Json>>,
    error: string,
): PutsCase {
    const function_name = function_of(name.slice("refuses.".length));
    return { name, inputs: { graph: puts_graph(graph), function: function_name, sinks, arguments: given }, error };
}

// A case of `put_placement` into a side of a heatmap, by the name of its view. It gives the configuration of the
// graph, which the put reads and clears.
function placement_case(name: string, graph: SchemaTypes["Graph"], view: string, placement: SidePlacement): PutsCase {
    return {
        name,
        inputs: {
            graph: puts_graph(graph, true),
            function: "put_placement",
            sinks: { view },
            arguments: { placement: inline_wire_value(placement) },
        },
    };
}

// The options of a case of a copy: the graph which holds its source, the placement of `copy_side`, and the message of
// TS's error if the case must be refused.
interface CopyCaseOptions {
    readonly source_graph?: SchemaTypes["Graph"];
    readonly placement?: SidePlacement;
    readonly error?: string;
}

// A case of a copy into the `sinks` from the side named `source`. The source is in the `source_graph` if one is given,
// and otherwise in the `graph`. The cases of the copies of a configuration give the configuration of each graph.
function copy_case(
    name: string,
    graph: SchemaTypes["Graph"],
    sinks: SinkName,
    source: SinkName,
    { source_graph, placement, error }: CopyCaseOptions = {},
): PutsCase {
    const function_name = function_of(name.startsWith("refuses.") ? name.slice("refuses.".length) : name);
    const is_configured = function_name === "copy_configuration" || function_name === "copy_side";
    return {
        name,
        inputs: {
            graph: puts_graph(graph, is_configured),
            ...(source_graph === undefined ? {} : { source_graph: puts_graph(source_graph, true) }),
            function: function_name,
            sinks,
            arguments: {
                source: { ...source },
                ...(placement === undefined ? {} : { placement: inline_wire_value(placement) }),
            },
        },
        ...(error === undefined ? {} : { error }),
    };
}

// A case of `clone_sharing_data`, which gives the configuration of its graph, and the changes of the clone.
function clone_case(name: string, graph: SchemaTypes["Graph"], clone_changes: CloneChanges): PutsCase {
    return {
        name,
        inputs: {
            graph: puts_graph(graph, true),
            function: "clone_sharing_data",
            sinks: [],
            arguments: {},
            clone_changes,
        },
    };
}

// A case of `visit_graph_parts`, of its sinks, or of the whole graph if it names none.
function visit_case(name: string, graph: SchemaTypes["Graph"], sinks: readonly SinkName[]): PutsCase {
    return { name, inputs: { graph: puts_graph(graph), function: "visit_graph_parts", sinks, arguments: {} } };
}

// The function of a case, which its name starts with. A refusal which names no function puts vector data.
function function_of(name: string): PutsFunction {
    const [first] = name.split(".");
    return (first === "part" || first === "missing_part" ? "put_vector_data" : first) as PutsFunction;
}

/**
 * The graph of a case: its kind and its data, and its configuration if `is_configured`.
 *
 * @param graph The graph.
 * @param is_configured Whether the case gives the configuration of the graph.
 * @returns The graph of the case.
 */
export function puts_graph(graph: SchemaTypes["Graph"], is_configured = false): PutsGraph {
    const kind_and_data: PutsGraph = { kind: graph.kind, data: inline_wire_value(graph.data) };
    return is_configured ? { ...kind_and_data, configuration: inline_wire_value(graph.configuration) } : kind_and_data;
}

/**
 * The graph which the graph of a case gives. Without a configuration, the graph has the default configuration.
 *
 * @param puts_graph The graph of the case.
 * @returns The graph.
 */
export function read_puts_graph(puts_graph: PutsGraph): SchemaTypes["Graph"] {
    const { kind, data, configuration } = puts_graph;
    const graph = new GRAPH_CLASSES[kind]();
    (graph as { data: unknown }).data = read_wire(`${kind}Data` as keyof SchemaTypes, data);
    if (configuration !== undefined) {
        (graph as { configuration: unknown }).configuration = read_wire(
            `${kind}Configuration` as keyof SchemaTypes,
            configuration,
        );
    }
    return graph;
}

/**
 * The content of the file of a case: its inputs, and what it expects, or `error: "invalid"`.
 *
 * @param puts_case The case.
 * @returns The content of its file.
 */
export function puts_and_copies_file(puts_case: PutsCase): FixtureFile<PutsInputs, PutsExpected> {
    if (puts_case.error !== undefined) {
        return { inputs: puts_case.inputs, error: "invalid" };
    }
    return { inputs: puts_case.inputs, expected: puts_and_copies_result(puts_case.inputs) };
}

/**
 * Run a case: make its graph, call its function on its sinks with its arguments, and return the data of the graph (and
 * its configuration, if the case gives one), or what a get returns.
 *
 * @param inputs The inputs of the case.
 * @returns What the case gives.
 */
export function puts_and_copies_result(inputs: PutsInputs): PutsExpected {
    const graph = read_puts_graph(inputs.graph);
    const sinks = resolved_sinks(graph, inputs.sinks);
    // A refused case may give a leaf of the other shape, which the put refuses when it runs.
    const vector_sinks = sinks as VectorDataSinks;
    const matrix_sinks = sinks as MatrixDataSinks;
    const { arguments: given } = inputs;
    switch (inputs.function) {
        case "get_vector_names_data":
            return { names: get_vector_names_data(vector_sinks) };
        case "get_matrix_names_data": {
            const { name_per_row, name_per_column } = get_matrix_names_data(matrix_sinks);
            return { name_per_row, name_per_column };
        }
        case "put_vector_data":
            put_vector_data(vector_sinks, given.value_per_entry as number[] | string[], data_options(given));
            break;
        case "put_vector_names_data":
            put_vector_names_data(vector_sinks, given.name_per_entry as string[]);
            break;
        case "put_vector_mask_data":
            put_vector_mask_data(vector_sinks, given.is_shown_per_entry as boolean[]);
            break;
        case "put_vector_order_data":
            put_vector_order_data(vector_sinks, given.order as number[]);
            break;
        case "put_vector_tree_data":
            put_vector_tree_data(vector_sinks, read_tree(given.hclust ?? null));
            break;
        case "put_matrix_data":
            put_matrix_data(matrix_sinks, given.value_per_row_per_column as number[][], data_options(given));
            break;
        case "put_matrix_names_data":
            put_matrix_names_data(matrix_sinks, {
                name_per_row: given.name_per_row as string[],
                name_per_column: given.name_per_column as string[],
            });
            break;
        case "add_hovers": {
            const entities = entities_sink(sinks);
            const options = { title: (given.title ?? null) as string | null };
            // The hovers of a refused case may not fit the entities, which the method refuses.
            if (entities instanceof VectorEntitiesData) {
                entities.add_hovers(given.hovers as string[], options);
            } else {
                entities.add_hovers(given.hovers as string[][], options);
            }
            break;
        }
        case "put_entities_data":
            put_entities_data(vector_sinks, read_wire("VectorEntitiesData", given.source ?? null));
            break;
        case "put_arrangement_data":
            put_arrangement_data(vector_sinks, read_wire("ArrangementData", given.source ?? null));
            break;
        case "put_placement":
            put_placement(sinks as HeatmapSide, read_wire("SidePlacement", given.placement ?? null));
            break;
        case "copy_entities":
            copy_entities({ destination: vector_sinks, source: copy_source(graph, inputs) });
            break;
        case "copy_arrangement":
            copy_arrangement({ destination: vector_sinks, source: copy_source(graph, inputs) });
            break;
        case "copy_annotations":
            copy_annotations({ destination: sinks as HeatmapSide, source: copy_source(graph, inputs) });
            break;
        case "copy_configuration":
            copy_configuration({ destination: sinks as HeatmapSide, source: copy_source(graph, inputs) });
            break;
        case "copy_side":
            copy_side({
                destination: sinks as HeatmapSide,
                source: copy_source(graph, inputs),
                placement: read_wire("SidePlacement", given.placement ?? null),
            });
            break;
        case "clone_sharing_data": {
            const clone = graph.clone_sharing_data();
            change_clone(clone, inputs.clone_changes ?? missing("the clone changes of a clone_sharing_data case"));
            return { ...graph_state(graph, inputs), clone: graph_state(clone, inputs) };
        }
        case "visit_graph_parts": {
            const kinds: string[] = [];
            const target = is_names_array(inputs.sinks) && inputs.sinks.length === 0 ? graph : sinks;
            visit_graph_parts((part) => {
                if (struct_parts(part) !== null) {
                    kinds.push(part.constructor.name);
                }
            }, target);
            return { kinds: kinds.sort() };
        }
    }
    return graph_state(graph, inputs);
}

// The data of a graph after a case, and its configuration if the case gives one.
function graph_state(graph: SchemaTypes["Graph"], inputs: PutsInputs): PutsGraphState {
    const data = { data: inline_wire_value(graph.data) };
    return inputs.graph.configuration === undefined
        ? data
        : { ...data, configuration: inline_wire_value(graph.configuration) };
}

// Set the field of the clone of a case, and change the entry of its data vector in place.
function change_clone(clone: SchemaTypes["Graph"], { field, entry }: CloneChanges): void {
    const field_name = field.path.at(-1) ?? missing("the field name of the clone changes");
    (value_at(clone, field.path.slice(0, -1)) as Record<string, unknown>)[field_name] = field.value;
    (value_at(clone, entry.path) as unknown[])[entry.index] = entry.value;
}

// The value at a path of field names from a value.
function value_at(value: unknown, path: readonly string[]): unknown {
    return path.reduce((holder, name) => (holder as Record<string, unknown>)[name], value);
}

// Fail for something which a case lacks.
function missing(what: string): never {
    throw new Error(`no ${what}`);
}

// The options of a data put, from the arguments of a case.
function data_options(given: Readonly<Record<string, Json>>): VectorDataOptions {
    return {
        ...(given.title === undefined ? {} : { title: given.title as string | null }),
        ...(given.hover_title === undefined ? {} : { hover_title: given.hover_title as string | null }),
        ...(given.hover_format === undefined || given.hover_format === null
            ? {}
            : { hover_format: read_wire("HoverFormat", given.hover_format) }),
        ...(given.is_hovered === undefined ? {} : { is_hovered: given.is_hovered as boolean }),
    };
}

// The side which a copy copies from: in the source graph of the case if it gives one, and otherwise in its graph.
function copy_source(graph: SchemaTypes["Graph"], inputs: PutsInputs): HeatmapSide {
    const source_graph = inputs.source_graph === undefined ? graph : read_puts_graph(inputs.source_graph);
    return resolved_sink(source_graph, inputs.arguments.source as unknown as SinkName) as HeatmapSide;
}

// The one sink of `add_hovers`, which must be entities.
function entities_sink(sinks: Sinks): VectorEntitiesData | MatrixEntitiesData {
    if (!(sinks instanceof VectorEntitiesData || sinks instanceof MatrixEntitiesData)) {
        throw new Error("the sink of add_hovers must be entities");
    }
    return sinks;
}

// The sinks of a case, from their names.
function resolved_sinks(graph: SchemaTypes["Graph"], names: SinkName | readonly SinkName[]): Sinks {
    if (is_names_array(names)) {
        return names.map((name) => resolved_sink(graph, name));
    }
    return resolved_sink(graph, names);
}

// Whether the names of the sinks are an array, rather than a single one.
function is_names_array(names: SinkName | readonly SinkName[]): names is readonly SinkName[] {
    return Array.isArray(names);
}

// A sink of a graph, from its name: its view, then the part at its index, its role, its half and its leaf.
function resolved_sink(graph: SchemaTypes["Graph"], name: SinkName): AnySink {
    const { kind } = graph;
    const view = VIEWS[kind][name.view];
    if (view === undefined) {
        throw new Error(`no view ${name.view} of ${kind}`);
    }
    const { get } = view_method_names({ ...view, name: name.view } as View);
    const method = (graph as unknown as Record<string, ((options?: IndexOptions) => unknown) | undefined>)[get];
    if (method === undefined) {
        throw new Error(`no method ${get} of ${kind}`);
    }
    let sink: unknown = name.index === undefined ? method.call(graph) : method.call(graph, { index: name.index });
    if (name.role !== undefined) {
        sink = (sink as PartFields<unknown, unknown>)[name.role];
    }
    if (name.half !== undefined) {
        sink = (sink as Record<string, unknown>)[name.half];
    }
    if (name.leaf !== undefined) {
        sink = leaf_of(sink, name.leaf);
    }
    return sink as AnySink;
}

// A leaf of a sink: of its data half if it is a view, of its data if it is a side, or its own.
function leaf_of(sink: unknown, leaf: NonNullable<SinkName["leaf"]>): unknown {
    let holder = sink as Record<string, unknown>;
    if (sink instanceof HeatmapSide) {
        holder = sink.data() as unknown as Record<string, unknown>;
    } else if (!(sink instanceof PartFields) && "configuration" in holder) {
        holder = holder.data as Record<string, unknown>;
    }
    const value = holder[leaf];
    if (value === undefined) {
        throw new Error(`no ${leaf} leaf`);
    }
    return value;
}

// The value of a tree in a wire message, with its arrays inline. A tree isn't a type of the schema. It is only a field
// of one, so it is written as the `hclust` of an arrangement.
function tree_wire_value(tree: Tree): Json {
    return (inline_wire_value(new ArrangementData({ hclust: tree })) as { hclust: Json }).hclust;
}

// A tree (or `null`), from its value in a wire message whose arrays are inline.
function read_tree(value: Json): Tree | null {
    const arrangement = inline_wire_value(new ArrangementData()) as Readonly<Record<string, Json>>;
    return read_wire("ArrangementData", { ...arrangement, hclust: value }).hclust;
}

/**
 * A value of a type of the schema, from the value of a wire message whose arrays are inline.
 *
 * @param type_name The name of the type.
 * @param value The value of the wire message.
 * @returns The value.
 */
export function read_wire<Name extends keyof SchemaTypes>(type_name: Name, value: Json): SchemaTypes[Name] {
    return from_wire(type_name, JSON.stringify({ version: SCHEMA_VERSION, buffers: [], value }), []);
}

/**
 * The value of the wire message of a value of the schema, with every buffer written inline: a vector as an array, and
 * a matrix as an array of rows.
 *
 * @param value The value.
 * @returns The value of its wire message.
 */
export function inline_wire_value(value: SchemaTypes[keyof SchemaTypes]): Json {
    const wire = to_wire(value);
    const message = JSON.parse(wire.json) as { buffers: readonly Json[]; value: Json };
    return inlined(message.value, message.buffers, new WireReader(message.buffers, wire.buffers));
}

// The value of a wire message, inlined (see `inline_wire_value`).
function inlined(json: Json, descriptions: readonly Json[], reader: WireReader): Json {
    if (Array.isArray(json)) {
        return json.map((item: Json) => inlined(item, descriptions, reader));
    }
    if (typeof json !== "object" || json === null) {
        return json;
    }
    const index = (json as { $buffer?: number }).$buffer;
    if (index === undefined) {
        return Object.fromEntries(
            Object.entries(json).map(([key, item]): [string, Json] => [key, inlined(item, descriptions, reader)]),
        );
    }
    const description = descriptions[index] as Readonly<Record<string, Json>>;
    if (!("rows" in description)) {
        return Array.from(reader.vector(json) as ArrayLike<number | string | boolean>);
    }
    const matrix = reader.matrix(json) as Matrix;
    return Array.from({ length: matrix.rows }, (_, row) =>
        Array.from({ length: matrix.columns }, (_, column) => matrix_entry(matrix, row, column) as number | string),
    );
}
