// The heatmap graph: a matrix of values, drawn as a rectangle of color per entry, with its rows along the vertical axis
// and its columns along the horizontal one. Each side (the rows or the columns) is laid out by its placement: an order
// of its entries, and maybe a tree of them. This validates the graph, then draws it as a Plotly figure.

import type {
    EntriesConfiguration,
    HeatmapGraph,
    HeatmapGraphConfiguration,
    HeatmapGraphData,
    HeatmapGraphPlacement,
    HeatmapSideConfiguration,
    HeatmapSideData,
    OrderSource,
    TreeSource,
    VectorValuesData,
} from "../schema/types.ts";
import type { Matrix, NumberArray } from "../schema_support.ts";
import {
    type PlotlyFigure,
    validate_annotation_size,
    validate_annotations,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_hover_lines_size,
    validate_line_configuration,
    validate_ticks_angle,
} from "./common.ts";
import {
    type DataSizing,
    displayed_annotations,
    type PixelsSpent,
    sub_graphs_overheads,
    validate_data_size,
    validate_matrix_colors,
    validate_numeric_values,
} from "./utilities.ts";
import {
    InvalidGraphError,
    location,
    validate_is_above,
    validate_is_at_least,
    validate_mask_is_not_empty,
    validate_matrix_dimension,
    validate_matrix_is_finite,
    validate_matrix_is_not_empty,
    validate_tree,
    validate_vector_is_finite,
    validate_vector_length,
    type Where,
} from "./validations.ts";

// A side of a heatmap: its rows or its columns. A matrix has its number of entries along a side in the field of the
// same name.
type HeatmapSide = "rows" | "columns";

// The sides of a heatmap, in the order they are validated.
const HEATMAP_SIDES: readonly HeatmapSide[] = ["rows", "columns"];

// The other side of a heatmap.
function other_side(side: HeatmapSide): HeatmapSide {
    return side === "rows" ? "columns" : "rows";
}

/**
 * Validate a heatmap graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_heatmap_graph(graph: HeatmapGraph): void {
    validate_heatmap_graph_data(["data"], graph.data);
    validate_heatmap_graph_configuration(["configuration"], graph.configuration);
    validate_heatmap_combination(graph);
}

/**
 * The Plotly figure of a heatmap graph, after validating it (see `graph_to_figure`). The placement must fit the graph:
 * the order of each side lists each of its entries exactly once.
 *
 * @param graph The graph.
 * @param placement The placement of the rows and the columns.
 * @returns The figure.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function heatmap_graph_to_figure(graph: HeatmapGraph, placement: HeatmapGraphPlacement): PlotlyFigure {
    validate_heatmap_graph(graph);
    check_placement(graph, placement);
    validate_data_size(graph.configuration.figure, heatmap_data_sizing(graph, placement)); // TODOX
    throw new Error("not implemented: drawing a HeatmapGraph"); // TODOX
}

// Fail unless the placement fits a valid heatmap graph: the order of each side lists each of its entries exactly once.
function check_placement(graph: HeatmapGraph, placement: HeatmapGraphPlacement): void {
    const matrix = entries_matrix(graph);
    for (const side of HEATMAP_SIDES) {
        const sorted_order = Array.from(placement[side].order).sort((left, right) => left - right);
        if (sorted_order.length !== matrix[side] || sorted_order.some((index, position) => index !== position)) {
            throw new Error(
                `the order of the ${side} of the placement isn't a permutation of the ${String(matrix[side])} ${side}`,
            );
        }
    }
}

// The entries matrix of a valid heatmap graph.
function entries_matrix(graph: HeatmapGraph): Matrix<NumberArray> {
    const matrix = graph.data.entries.matrix;
    if (matrix === null) {
        throw new Error("internal error: a valid heatmap graph has no entries matrix"); // UNTESTED
    }
    return matrix;
}

// Validate the data of a heatmap graph. The entries are required, not empty and finite. Each hover line of the cells
// has an entry per entry. Each side is valid.
function validate_heatmap_graph_data(where: Where, data: HeatmapGraphData): void {
    const matrix_where = [...where, "entries", "matrix"];
    const matrix = data.entries.matrix;
    if (matrix === null) {
        throw new InvalidGraphError(matrix_where, `must specify ${location(matrix_where)}`);
    }
    validate_matrix_is_not_empty(matrix_where, matrix);
    validate_matrix_is_finite(matrix_where, matrix);
    const cells_where = [...where, "cells"];
    validate_hover_lines_size(cells_where, data.cells.hover_lines, matrix_where, matrix);
    validate_hover_formats(cells_where, data.cells.hover_lines);

    for (const side of HEATMAP_SIDES) {
        validate_heatmap_side_data(where, side, data[side], matrix[side]);
    }
}

// Validate the data of a side of a heatmap (in the data at `where`), which has an entry per entry of the matrix along
// the side. Every per-entry vector has an entry per entry, and so does each annotation. The orders list each of their
// entries exactly once, and a given tree is valid. The arrangement's values have no titles, and its `order_by` values
// are numeric and exclude an `order`. Subgroups require groups.
function validate_heatmap_side_data(
    where: Where,
    side: HeatmapSide,
    side_data: HeatmapSideData,
    n_entries: number,
): void {
    const side_where = [...where, side];
    const base_where = [...where, "entries", "matrix", side];

    const entities = side_data.entities;
    const entities_where = [...side_where, "entities"];
    const mask_where = [...entities_where, "mask"];
    validate_vector_length([...entities_where, "names"], entities.names, base_where, n_entries);
    validate_hover_lines_length(entities_where, entities.hover_lines, base_where, n_entries);
    validate_hover_formats(entities_where, entities.hover_lines);
    validate_vector_length(mask_where, entities.mask, base_where, n_entries);
    validate_mask_is_not_empty(mask_where, entities.mask);
    validate_entities_order(entities_where, entities, base_where, n_entries, { is_ordered: true });

    const arrangement = side_data.arrangement;
    const arrangement_where = [...side_where, "arrangement"];
    const hclust_where = [...arrangement_where, "hclust"];
    validate_vector_length([...hclust_where, "order"], arrangement.hclust?.order ?? null, base_where, n_entries);
    validate_tree(hclust_where, arrangement.hclust);

    for (const field of ["groups", "subgroups"] as const) {
        const values_where = [...arrangement_where, field];
        const vector_where = [...values_where, "vector"];
        validate_vector_length(vector_where, arrangement[field].vector, base_where, n_entries);
        validate_vector_is_finite(vector_where, arrangement[field].vector);
        validate_untitled_values(values_where, arrangement[field]);
    }

    const order_by_where = [...arrangement_where, "order_by"];
    const order_by_vector_where = [...order_by_where, "vector"];
    validate_vector_length(order_by_vector_where, arrangement.order_by.vector, base_where, n_entries);
    validate_numeric_values(order_by_vector_where, arrangement.order_by.vector, false);
    validate_untitled_values(order_by_where, arrangement.order_by);
    if (arrangement.order_by.vector !== null && entities.order !== null) {
        throw new InvalidGraphError(
            order_by_vector_where,
            `can't specify heatmap ${location(order_by_vector_where)} with ${side}.entities.order`,
        );
    }

    if (arrangement.subgroups.vector !== null && arrangement.groups.vector === null) {
        const subgroups_where = [...arrangement_where, "subgroups", "vector"];
        throw new InvalidGraphError(
            subgroups_where,
            `can't specify heatmap ${location(subgroups_where)} without ${side}.arrangement.groups.vector`,
        );
    }

    const arrange_by_where = [...arrangement_where, "arrange_by"];
    validate_matrix_dimension(arrange_by_where, arrangement.arrange_by, side, base_where, n_entries);
    validate_matrix_is_finite(arrange_by_where, arrangement.arrange_by);

    validate_annotations(side_where, side_data, base_where, n_entries);
}

// Validate that values by which the entries of a side are arranged have no title, which nothing would show.
function validate_untitled_values(where: Where, values_data: VectorValuesData): void {
    if (values_data.title !== null) {
        const title_where = [...where, "title"];
        throw new InvalidGraphError(title_where, `can't specify heatmap ${location(title_where)}`);
    }
}

// Validate the configuration of a heatmap graph: of its figure, of its entries, and of each of its sides.
function validate_heatmap_graph_configuration(where: Where, configuration: HeatmapGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_entries_configuration([...where, "entries"], configuration.entries);
    for (const side of HEATMAP_SIDES) {
        validate_heatmap_side_configuration([...where, side], configuration[side]);
    }
}

// Validate the configuration of the entries of a heatmap. Plotly's heatmap only has continuous colors, so they can't be
// fixed or categorical.
function validate_entries_configuration(where: Where, entries: EntriesConfiguration): void {
    const colors_where = [...where, "colors"];
    validate_colors_configuration(colors_where, entries.colors);
    if (entries.colors.fixed !== null) {
        const fixed_where = [...colors_where, "fixed"];
        throw new InvalidGraphError(fixed_where, `can't specify heatmap ${location(fixed_where)}`);
    }
    if (entries.colors.palette?.kind === "CategoricalPalette") {
        const palette_where = [...colors_where, "palette"];
        throw new InvalidGraphError(palette_where, `can't specify heatmap categorical ${location(palette_where)}`);
    }
}

// Validate the configuration of a side of a heatmap. Alternating names are tick labels, so they require them. The font
// sizes and the most entries per pixel are positive, and the gaps and the dendrogram's size are at least 0. The
// dendrogram's line isn't filled, and is configured only for a dendrogram.
function validate_heatmap_side_configuration(where: Where, side_configuration: HeatmapSideConfiguration): void {
    validate_annotation_size([...where, "annotations"], side_configuration.annotations);
    const line_where = [...where, "dendogram_line"];
    const dendogram_line = side_configuration.dendogram_line;
    validate_line_configuration(line_where, dendogram_line);
    validate_ticks_angle([...where, "ticks_angle"], side_configuration.ticks_angle);

    if (side_configuration.alternate_names && !side_configuration.show_ticks) {
        const alternate_where = [...where, "alternate_names"];
        throw new InvalidGraphError(
            alternate_where,
            `can't specify ${location(alternate_where)} w/o ${location([...where, "show_ticks"])}`,
        );
    }

    validate_is_above([...where, "title_font_size"], side_configuration.title_font_size, 0, "integer");
    validate_is_above([...where, "ticks_font_size"], side_configuration.ticks_font_size, 0, "integer");
    validate_is_at_least([...where, "groups_gap"], side_configuration.groups_gap, 0, "integer");
    validate_is_at_least([...where, "subgroups_gap"], side_configuration.subgroups_gap, 0, "integer");
    validate_is_at_least([...where, "dendogram_size"], side_configuration.dendogram_size, 0, "integer");
    validate_is_above([...where, "max_entries_per_pixel"], side_configuration.max_entries_per_pixel, 0, "integer");

    if (dendogram_line.is_filled) {
        const filled_where = [...line_where, "is_filled"];
        throw new InvalidGraphError(filled_where, `can't specify heatmap ${location(filled_where)}`);
    }
    if (
        side_configuration.dendogram_size === 0 &&
        (dendogram_line.width !== null || dendogram_line.style !== "SolidLine" || dendogram_line.color !== null)
    ) {
        throw new InvalidGraphError(
            line_where,
            `can't specify heatmap ${location(line_where)}.*\nwithout ${location([...where, "dendogram_size"])}`,
        );
    }
}

// Validate the combination of the data and the configuration of a heatmap graph. Along a log colors scale, every entry
// has a log, unless the scale's minimum clamps it. Only one side may copy the other, and only in a square matrix. The
// sources of the layout of each side agree with what is given for it.
function validate_heatmap_combination(graph: HeatmapGraph): void {
    const matrix = entries_matrix(graph);
    validate_matrix_colors(
        ["data", "entries", "matrix"],
        matrix,
        ["configuration", "entries", "colors"],
        graph.configuration.entries.colors,
    );

    const rows_same = same_source(graph.configuration.rows);
    const columns_same = same_source(graph.configuration.columns);
    if (rows_same !== null && columns_same !== null) {
        throw new InvalidGraphError(
            ["configuration", "rows", rows_same.field],
            `can't specify both heatmap ${source_text("rows", rows_same.field, rows_same.value)}\n` +
                `and heatmap ${source_text("columns", columns_same.field, columns_same.value)}`,
        );
    }
    if (matrix.rows !== matrix.columns) {
        for (const side of HEATMAP_SIDES) {
            const same = same_source(graph.configuration[side]);
            if (same !== null) {
                throw new InvalidGraphError(
                    ["configuration", side, same.field],
                    `can't specify heatmap ${source_text(side, same.field, same.value)}\n` +
                        `for a non-square matrix: ${String(matrix.rows)} rows x ${String(matrix.columns)} columns`,
                );
            }
        }
    }

    const sources_per_side: Readonly<Record<HeatmapSide, SideSources>> = {
        rows: side_sources(graph.data.rows, graph.configuration.rows),
        columns: side_sources(graph.data.columns, graph.configuration.columns),
    };
    for (const side of HEATMAP_SIDES) {
        validate_side_sources({
            side,
            side_data: graph.data[side],
            side_configuration: graph.configuration[side],
            sources: sources_per_side[side],
            other_sources: sources_per_side[other_side(side)],
        });
    }
}

// The resolved sources of the layout of a side. The tree source is `null` when no tree is needed.
interface SideSources {
    readonly tree_source: TreeSource | null;
    readonly order_source: OrderSource;
}

// The order sources which are tree-reorders: the leaves of the tree after its branches are reordered.
const TREE_REORDERS: ReadonlySet<OrderSource> = new Set(["OptimalTreeReorder", "RCompatibleTreeReorder"]);

// The order sources which name a target order that is slanted.
const SLANTED_ORDERS: ReadonlySet<OrderSource> = new Set(["SlantedOrder", "SlantedPreSquaredOrder"]);

// Whether an order source is a tree-reorder.
function is_tree_reorder(order_source: OrderSource): boolean {
    return TREE_REORDERS.has(order_source);
}

// Whether an order source is the leaves of the tree, so it needs a tree.
function is_tree_order(order_source: OrderSource): boolean {
    return order_source === "GivenTreeOrder" || is_tree_reorder(order_source);
}

// Whether an order source names a target order that is slanted.
function is_slanted_order(order_source: OrderSource): boolean {
    return SLANTED_ORDERS.has(order_source);
}

// Whether the tree of a side is built (by clustering, or around the order), rather than given or copied.
function is_tree_built(sources: SideSources): boolean {
    return sources.tree_source === "ClusteredTree" || sources.tree_source === "OrderTree";
}

// Whether the data of a side gives the order of its entries: its entities' `order`, or its `order_by` values.
function is_order_given(side_data: HeatmapSideData): boolean {
    return side_data.entities.order !== null || side_data.arrangement.order_by.vector !== null;
}

// Resolve the sources of the layout of a side, inferring the unspecified ones from what is given (see
// `HeatmapSideConfiguration`). This doesn't validate them against the data; `validate_side_sources` does.
function side_sources(side_data: HeatmapSideData, side_configuration: HeatmapSideConfiguration): SideSources {
    const is_hclust_given = side_data.arrangement.hclust !== null;
    const configured_tree_source = side_configuration.tree_source;
    const is_dendogram_shown = side_configuration.dendogram_size > 0;

    let order_source = side_configuration.order_source;
    if (order_source === null) {
        if (is_order_given(side_data)) {
            order_source = "GivenOrder";
        } else if (configured_tree_source === "SameTree") {
            order_source = "SameOrder";
        } else if (configured_tree_source === "GivenTree" || is_hclust_given) {
            order_source = "GivenTreeOrder";
        } else if (
            configured_tree_source === "ClusteredTree" ||
            (configured_tree_source !== "OrderTree" && is_dendogram_shown)
        ) {
            order_source = "OptimalTreeReorder";
        } else {
            order_source = "EntryOrder";
        }
    }

    let tree_source = configured_tree_source;
    if (tree_source === null && (is_dendogram_shown || is_hclust_given || is_tree_order(order_source))) {
        if (is_hclust_given) {
            tree_source = "GivenTree";
        } else if (order_source === "SameOrder") {
            tree_source = "SameTree";
        } else if (is_tree_order(order_source)) {
            tree_source = "ClusteredTree";
        } else {
            tree_source = "OrderTree";
        }
    }

    return { tree_source, order_source };
}

// The specified source of a side which copies the other side, if any. An inferred `SameOrder` or `SameTree` always
// comes with a specified one.
function same_source(
    side_configuration: HeatmapSideConfiguration,
): { readonly field: keyof SideSources; readonly value: string } | null {
    if (side_configuration.order_source === "SameOrder") {
        return { field: "order_source", value: "SameOrder" };
    }
    if (side_configuration.tree_source === "SameTree") {
        return { field: "tree_source", value: "SameTree" };
    }
    return null;
}

// The text of a source of a side in a message, as `path: value`. A tree source in a message is always resolved.
function source_text(side: HeatmapSide, field: keyof SideSources, value: string | null): string {
    if (value === null) {
        throw new Error(`internal error: no ${field} for the ${side}`); // UNTESTED
    }
    return `${location(["configuration", side, field])}: ${value}`;
}

// What a rule of the sources of a side checks: the side, its data and configuration, its resolved sources, and those
// of the other side.
interface SideSourcesInputs {
    readonly side: HeatmapSide;
    readonly side_data: HeatmapSideData;
    readonly side_configuration: HeatmapSideConfiguration;
    readonly sources: SideSources;
    readonly other_sources: SideSources;
}

// A field of the data or of the configuration of a side, by its path under the side.
type SideField = readonly ["data" | "configuration", ...string[]];

// A rule of the sources of a side (see `HeatmapSideConfiguration`). It is about a field of the side's data or
// configuration, when the rule `applies`. A `forbidden` field can't be specified then, and a `required` one must be. A
// `pointless` field would have no effect then. The message of a `forbidden` or `required` field gives its `reason`. A
// rule about a source counts the source as specified when it resolves to a value which the rule names. Its message
// shows the source's `value`.
type SideSourcesRule =
    | {
          readonly kind: "forbidden" | "required";
          readonly field: SideField;
          readonly value?: (inputs: SideSourcesInputs) => string;
          readonly is_specified: (inputs: SideSourcesInputs) => boolean;
          readonly applies: (inputs: SideSourcesInputs) => boolean;
          readonly reason: (inputs: SideSourcesInputs) => string;
      }
    | {
          readonly kind: "pointless";
          readonly field: SideField;
          readonly is_specified: (inputs: SideSourcesInputs) => boolean;
          readonly applies: (inputs: SideSourcesInputs) => boolean;
      };

// The reason of a rule which depends on the tree source of a side.
function tree_source_reason({ side, sources }: SideSourcesInputs): string {
    return `for ${source_text(side, "tree_source", sources.tree_source)}`;
}

// The reason of a rule which depends on the order source of a side.
function order_source_reason({ side, sources }: SideSourcesInputs): string {
    return `for ${source_text(side, "order_source", sources.order_source)}`;
}

// The rules of the sources of a side, in the order they are checked. The first rule a side breaks is its error.
const SIDE_SOURCES_RULES: readonly SideSourcesRule[] = [
    ...(["linkage", "metric"] as const).map((field): SideSourcesRule => ({
        kind: "forbidden",
        field: ["configuration", field],
        is_specified: ({ side_configuration }) => side_configuration[field] !== null,
        applies: ({ sources }) => !is_tree_built(sources),
        reason: ({ side }) => `without ${location(["configuration", side, "tree_source"])}: ClusteredTree or OrderTree`,
    })),
    {
        kind: "required",
        field: ["data", "arrangement", "hclust"],
        is_specified: ({ side_data }) => side_data.arrangement.hclust !== null,
        applies: ({ sources }) => sources.tree_source === "GivenTree",
        reason: tree_source_reason,
    },
    {
        kind: "forbidden",
        field: ["data", "arrangement", "hclust"],
        is_specified: ({ side_data }) => side_data.arrangement.hclust !== null,
        applies: ({ sources }) => sources.tree_source !== "GivenTree",
        reason: tree_source_reason,
    },
    {
        kind: "required",
        field: ["data", "entities", "order"],
        is_specified: ({ side_data }) => is_order_given(side_data),
        applies: ({ sources }) => sources.order_source === "GivenOrder",
        reason: (inputs) => {
            const order_by_where = ["data", inputs.side, "arrangement", "order_by", "vector"];
            return `or ${location(order_by_where)}\n${order_source_reason(inputs)}`;
        },
    },
    {
        kind: "forbidden",
        field: ["data", "entities", "order"],
        is_specified: ({ side_data }) => side_data.entities.order !== null,
        applies: ({ sources }) => sources.order_source !== "GivenOrder",
        reason: order_source_reason,
    },
    {
        kind: "forbidden",
        field: ["data", "arrangement", "order_by", "vector"],
        is_specified: ({ side_data }) => side_data.arrangement.order_by.vector !== null,
        applies: ({ sources }) => sources.order_source !== "GivenOrder",
        reason: order_source_reason,
    },
    {
        kind: "forbidden",
        field: ["configuration", "order_source"],
        value: ({ sources }) => sources.order_source,
        is_specified: ({ sources }) => sources.order_source === "GivenTreeOrder",
        applies: ({ sources }) => sources.tree_source !== "GivenTree" && sources.tree_source !== "SameTree",
        reason: tree_source_reason,
    },
    {
        kind: "forbidden",
        field: ["configuration", "order_source"],
        value: ({ sources }) => sources.order_source,
        is_specified: ({ sources }) => is_tree_reorder(sources.order_source),
        applies: ({ sources }) => sources.tree_source !== "ClusteredTree",
        reason: tree_source_reason,
    },
    {
        kind: "forbidden",
        field: ["configuration", "tree_source"],
        value: () => "SameTree",
        is_specified: ({ sources }) => sources.tree_source === "SameTree",
        applies: ({ other_sources }) => other_sources.tree_source === null,
        reason: ({ side }) => `without a tree for the ${other_side(side)}`,
    },
    {
        kind: "pointless",
        field: ["data", "arrangement", "arrange_by"],
        is_specified: ({ side_data }) => side_data.arrangement.arrange_by !== null,
        applies: ({ sources }) => !is_tree_built(sources) && !is_slanted_order(sources.order_source),
    },
    // Unlike the groups, the subgroups have their own gap, so they are of use if either the side is clustered (they
    // constrain the clustering) or they are gapped.
    ...(["groups", "subgroups"] as const).map((field): SideSourcesRule => ({
        kind: "pointless",
        field: ["data", "arrangement", field, "vector"],
        is_specified: ({ side_data }) => side_data.arrangement[field].vector !== null,
        applies: ({ side_configuration, sources }) =>
            sources.tree_source !== "ClusteredTree" && side_configuration[`${field}_gap` as const] === 0,
    })),
    {
        kind: "forbidden",
        field: ["configuration", "subgroups_gap"],
        is_specified: ({ side_configuration }) => side_configuration.subgroups_gap > 0,
        applies: ({ side_data }) => side_data.arrangement.subgroups.vector === null,
        reason: ({ side }) => `without ${location(["data", side, "arrangement", "subgroups", "vector"])}`,
    },
];

// Validate the layout data and configuration of a side against its resolved sources, by the rules of the sources.
function validate_side_sources(inputs: SideSourcesInputs): void {
    for (const rule of SIDE_SOURCES_RULES) {
        if (rule.is_specified(inputs) === (rule.kind !== "required") && rule.applies(inputs)) {
            const [part, ...field] = rule.field;
            const where = [part, inputs.side, ...field];
            if (rule.kind === "pointless") {
                throw new InvalidGraphError(where, `no effect for specified ${location(where)}`);
            }
            const field_text = rule.value === undefined ? location(where) : `${location(where)}: ${rule.value(inputs)}`;
            const verb = rule.kind === "required" ? "must" : "can't";
            throw new InvalidGraphError(where, `${verb} specify heatmap ${field_text}\n${rule.reason(inputs)}`);
        }
    }
}

// The order of the shown entries of a side, as they are displayed: the order of the placement without the hidden
// entries, reversed if the side's origin is at its far end.
function displayed_order(order: ArrayLike<number>, mask: readonly boolean[] | null, is_reversed: boolean): number[] {
    const shown_order = Array.from(order).filter((index) => mask === null || mask[index] === true);
    return is_reversed ? shown_order.reverse() : shown_order;
}

// The gap before each shown entry of a side, in pixels (0 for none), in the order they are shown, or `null` if the side
// has no gaps. A boundary between the groups is also a boundary between the subgroups, and gets the groups' gap.
function entries_gap_pixels(
    order: readonly number[],
    groups: NumberArray | readonly string[] | null,
    subgroups: NumberArray | readonly string[] | null,
    side_configuration: HeatmapSideConfiguration,
): number[] | null {
    const { groups_gap, subgroups_gap } = side_configuration;
    const gapped_groups = groups_gap > 0 ? groups : null;
    const gapped_subgroups = subgroups_gap > 0 ? subgroups : null;
    if (gapped_groups === null && gapped_subgroups === null) {
        return null;
    }
    const gap_pixels_per_entry = order.map((entry_index, entry_position) => {
        const previous_index = order[entry_position - 1];
        if (previous_index === undefined) {
            return 0;
        }
        if (gapped_groups !== null && gapped_groups[entry_index] !== gapped_groups[previous_index]) {
            return groups_gap;
        }
        if (gapped_subgroups !== null && gapped_subgroups[entry_index] !== gapped_subgroups[previous_index]) {
            return subgroups_gap;
        }
        return 0;
    });
    return gap_pixels_per_entry.some((gap_pixels) => gap_pixels > 0) ? gap_pixels_per_entry : null;
}

// What a side of a heatmap spends of the plot's area: its annotations and its dendrogram beside the data area, the gaps
// between the groups of its shown entries within it, and the least net length of its shown entries, of which there
// are at most `max_entries_per_pixel` per pixel.
interface SideSizing {
    readonly overheads: PixelsSpent;
    readonly gaps: PixelsSpent;
    readonly least_entries_length: number;
}

// The sizing of a side of a valid heatmap graph, laid out by its placement.
function side_sizing(graph: HeatmapGraph, placement: HeatmapGraphPlacement, side: HeatmapSide): SideSizing {
    const side_data = graph.data[side];
    const side_configuration = graph.configuration[side];
    const mask = side_data.entities.mask;
    const gap_pixels_per_entry = entries_gap_pixels(
        displayed_order(placement[side].order, mask, false),
        side_data.arrangement.groups.vector,
        side_data.arrangement.subgroups.vector,
        side_configuration,
    );
    const n_shown_entries = mask === null ? entries_matrix(graph)[side] : mask.filter((is_shown) => is_shown).length;
    return {
        overheads: sub_graphs_overheads({
            n_annotations: displayed_annotations(side_data.annotations, side_data.annotations_order).length,
            annotation_size: side_configuration.annotations,
            dendogram_size: side_configuration.dendogram_size,
        }),
        gaps:
            gap_pixels_per_entry === null
                ? []
                : [
                      [
                          `gaps between the ${side} groups`,
                          gap_pixels_per_entry.reduce((total, gap_pixels) => total + gap_pixels, 0),
                      ],
                  ],
        least_entries_length: Math.ceil(n_shown_entries / side_configuration.max_entries_per_pixel),
    };
}

// The sizing of the data area of a valid heatmap graph, laid out by its placement. The entries of the rows are along
// the height, and their annotations and dendrogram along the width. The columns are the other way around.
function heatmap_data_sizing(graph: HeatmapGraph, placement: HeatmapGraphPlacement): DataSizing {
    const rows = side_sizing(graph, placement, "rows");
    const columns = side_sizing(graph, placement, "columns");
    const minimal_net_size = graph.configuration.figure.minimal_net_data_size;
    return {
        overheads: { width: rows.overheads, height: columns.overheads },
        gaps: { width: columns.gaps, height: rows.gaps },
        least_net_size: {
            width: Math.max(minimal_net_size.width, columns.least_entries_length),
            height: Math.max(minimal_net_size.height, rows.least_entries_length),
        },
    };
}
