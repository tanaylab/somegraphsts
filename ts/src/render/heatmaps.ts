// The heatmap graph: a matrix of values, drawn as a rectangle of color per entry, with its rows along the vertical axis
// and its columns along the horizontal one. Each side (the rows or the columns) is laid out by its placement: an order
// of its entries, and maybe a tree of them. This validates the graph, then draws it as a Plotly figure.

import {
    type AnnotationData,
    AxisConfiguration,
    type EntriesConfiguration,
    type HeatmapGraph,
    type HeatmapGraphConfiguration,
    type HeatmapGraphData,
    type HeatmapGraphPlacement,
    type HeatmapOrigin,
    type HeatmapSideConfiguration,
    type HeatmapSideData,
    type MatrixHoverLine,
    type MatrixHoverValues,
    type MaybePixelSize,
    type OrderSource,
    type ScaleConfiguration,
    to_wire,
    type TreeSource,
    type ValuesOrientation,
    type VectorValuesData,
} from "../schema/types.ts";
import { Matrix, matrix_entry, type NumberArray, type TreeArrays } from "../schema_support.ts";
import {
    annotations_legends,
    push_annotation_traces,
    set_layout_annotations,
    set_layout_colors_scales,
    set_layout_legend_only_axes,
    set_layout_legends,
} from "./bars.ts";
import {
    DEFAULT_HOVER_FORMAT,
    hover_values_texts,
    plotly_hover_template,
    type PlotlyFigure,
    type PlotlyObject,
    type Size,
    SOME_GRAPHS_HOVERS_KEY,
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
    add_pixel_patch,
    add_pixel_scalar,
    add_sub_graph_domain_pixel_patch,
    configured_colors,
    type ConfiguredColors,
    type DataSizing,
    displayed_annotations,
    type DomainCoefficients,
    entities_hovers,
    finalize_layout,
    least_plot_pixel_size,
    type PixelPatches,
    type PixelsSpent,
    place_side_panel,
    plotly_axis,
    plotly_figure,
    plotly_layout,
    plotly_line_dash,
    plotly_sub_graph_axes,
    plotly_sub_graph_domain,
    type PlotlyLayout,
    set_layout_axis,
    set_layout_margins,
    set_layout_pixel_patches,
    type SidePanelItem,
    SidesContent,
    sub_graph_domain_coefficients,
    sub_graphs_overheads,
    type SubGraph,
    type SubGraphs,
    validate_matrix_colors,
    validate_numeric_values,
} from "./utilities.ts";
import {
    InvalidGraphError,
    is_string_vector,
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
 * the order of each side lists each of its entries exactly once, and a side which shows a dendrogram has a tree of all
 * its entries.
 *
 * @param graph The graph.
 * @param placement The placement of the rows and the columns.
 * @returns The figure.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function heatmap_graph_to_figure(graph: HeatmapGraph, placement: HeatmapGraphPlacement): PlotlyFigure {
    validate_heatmap_graph(graph);
    check_placement(graph, placement);

    const next_colors_scale_index = { value: 1 };
    const colors = configured_colors({
        colors_configuration: graph.configuration.entries.colors,
        colors_title: graph.data.entries.title ?? graph.configuration.entries.colors.title,
        colors_values: row_major_entries(entries_matrix(graph)),
        next_colors_scale_index,
        mask: shown_cells_mask(graph),
        is_clamped: false,
    });
    const drawings: SidesDrawings = {
        rows: side_drawing(graph, placement, "rows"),
        columns: side_drawing(graph, placement, "columns"),
    };
    const dendrograms: SidesDendrograms = {
        rows: side_dendrogram(graph, placement, drawings.rows),
        columns: side_dendrogram(graph, placement, drawings.columns),
    };

    const sizing = heatmap_data_sizing(graph, placement);
    // Each pass of the layout is for its own size of the plot. It places the entries for it, so it has its own traces
    // of the annotations and the dendrograms, and it records its own pixel patches. The last pass is the final one.
    const final_pass: {
        value: {
            readonly plot_size: Size;
            readonly pixel_patches: PixelPatches;
            readonly sides_traces: SidesTraces;
        } | null;
    } = { value: null };
    const layout = finalize_layout(graph.configuration.figure, sizing, (size, plot_size) => {
        const pixel_patches: PixelPatches = { scalars: {}, patches: [] };
        const sides_traces = heatmap_sides_traces(graph, drawings, dendrograms, {
            plot_size,
            next_colors_scale_index: next_colors_scale_index.value,
        });
        final_pass.value = { plot_size, pixel_patches, sides_traces };
        return heatmap_layout(graph, drawings, colors, {
            size,
            plot_size,
            sides_content: new SidesContent(least_plot_pixel_size(sizing), plot_size),
            pixel_patches,
            sides_traces,
            dendrograms,
        });
    });
    if (final_pass.value === null) {
        throw new Error("internal error: no pass of the layout of a heatmap"); // UNTESTED
    }
    const { plot_size, pixel_patches, sides_traces } = final_pass.value;

    const traces = [heatmap_trace(graph, drawings, colors, plot_size), ...sides_traces.traces];
    for (const side of HEATMAP_SIDES) {
        push_far_names_trace(traces, graph, drawings[side]);
    }

    add_pixel_scalar(pixel_patches, "width", "x");
    add_pixel_scalar(pixel_patches, "height", "y");
    for (const side of HEATMAP_SIDES) {
        add_heatmap_side_pixel_patches(pixel_patches, graph, drawings, {
            side,
            plot_size,
            positions_traces: sides_traces.positions_traces[side],
        });
    }
    set_layout_pixel_patches(layout, pixel_patches);

    return plotly_figure(traces, layout);
}

// Fail unless the placement fits a valid heatmap graph: the order of each side lists each of its entries exactly once,
// and a side which shows a dendrogram has a tree of all its entries.
function check_placement(graph: HeatmapGraph, placement: HeatmapGraphPlacement): void {
    const matrix = entries_matrix(graph);
    for (const side of HEATMAP_SIDES) {
        const sorted_order = Array.from(placement[side].order).sort((left, right) => left - right);
        if (sorted_order.length !== matrix[side] || sorted_order.some((index, position) => index !== position)) {
            throw new Error(
                `the order of the ${side} of the placement isn't a permutation of the ${String(matrix[side])} ${side}`,
            );
        }
        const tree = placement[side].hclust;
        if (graph.configuration[side].dendogram_size > 0 && (tree === null || tree.order.length !== matrix[side])) {
            throw new Error(`the placement has no tree of the ${String(matrix[side])} ${side} for their dendrogram`);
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
            n_annotations: side_annotations(side_data).length,
            annotation_size: side_configuration.annotations,
            dendogram_size: side_configuration.dendogram_size,
        }),
        gaps:
            gap_pixels_per_entry === null
                ? []
                : [[`gaps between the ${side} groups`, total_gap_pixels(gap_pixels_per_entry)]],
        least_entries_length: Math.ceil(n_shown_entries / side_configuration.max_entries_per_pixel),
    };
}

// The annotations of a side of a heatmap which are drawn, in the order they are drawn in.
function side_annotations(side_data: HeatmapSideData): AnnotationData[] {
    return displayed_annotations(side_data.annotations, side_data.annotations_order);
}

// The total pixels of the gaps of a side (see `entries_gap_pixels`).
function total_gap_pixels(gap_pixels_per_entry: readonly number[]): number {
    return gap_pixels_per_entry.reduce((total, gap_pixels) => total + gap_pixels, 0);
}

// The letter of the Plotly axes along a side: the rows are along the vertical axis, and the columns along the
// horizontal one.
const SIDE_LETTERS: Readonly<Record<HeatmapSide, "x" | "y">> = { rows: "y", columns: "x" };

// The dimension of the plot along a side. It is also the name of the pixel scalar of the plot's length along the side.
const SIDE_DIMENSIONS: Readonly<Record<HeatmapSide, "width" | "height">> = { rows: "height", columns: "width" };

// The origins at which the first entry of a side is at the far end of its axis: at the top, or at the right.
const REVERSED_ORIGINS: Readonly<Record<HeatmapSide, ReadonlySet<HeatmapOrigin>>> = {
    rows: new Set(["HeatmapTopLeft", "HeatmapTopRight"]),
    columns: new Set(["HeatmapBottomRight", "HeatmapTopRight"]),
};

// The sides, columns first. This is the order of the shapes over their gaps, and of their annotations, both in the
// layout and in the traces.
const COLUMNS_FIRST_SIDES: readonly HeatmapSide[] = ["columns", "rows"];

// The orientation of the values of the annotations and of the dendrogram of a side, which are across its axis. The
// strips of the annotations of the rows are side by side along the horizontal axis, and those of the columns along the
// vertical one.
const SIDE_VALUES_ORIENTATIONS: Readonly<Record<HeatmapSide, ValuesOrientation>> = {
    rows: "HorizontalValues",
    columns: "VerticalValues",
};

/**
 * Values which are affine in a scalar: each is `base + rate * scalar`. A value may be `null` (in both), if the values
 * may have breaks (e.g. between the segments of a line).
 */
export interface AffineValues<Value extends number | null = number> {
    /** The base of each value. */
    readonly base: readonly Value[];
    /** The rate of each value. */
    readonly rate: readonly Value[];
}

/**
 * The places of the entries of a side of a heatmap along its axis, in data units. Each entry is 1 data unit wide. The
 * gap before an entry is its pixels times the side's scalar: the data units per pixel along the side (see
 * `side_units_per_pixel`). So the places are affine in this scalar.
 */
export interface SidePlaces {
    /** The (0-based) index of each shown entry in the shown order, with a blank entry (`null`) before each gap. */
    readonly padded_order: readonly (number | null)[];
    /** The center of each shown entry, from 1. */
    readonly centers: AffineValues;
    /** The boundaries of the entries of the padded order, from 0.5. */
    readonly boundaries: AffineValues;
}

/**
 * The places of the entries of a side of a heatmap (see {@link SidePlaces}).
 *
 * @param order The (0-based) indices of the shown entries, in the shown order.
 * @param gap_pixels_per_entry The pixels of the gap before each shown entry (0 for none), or `null` if there are none.
 * @returns The places.
 */
export function side_places(order: readonly number[], gap_pixels_per_entry: readonly number[] | null): SidePlaces {
    const padded_order: (number | null)[] = [];
    const centers = { base: [] as number[], rate: [] as number[] };
    const boundaries = { base: [0.5], rate: [0] };
    let boundary_base = 0.5;
    let boundary_rate = 0;
    order.forEach((entry_index, position) => {
        const gap_pixels = gap_pixels_per_entry?.[position] ?? 0;
        if (gap_pixels > 0) {
            padded_order.push(null);
            boundary_rate += gap_pixels;
            boundaries.base.push(boundary_base);
            boundaries.rate.push(boundary_rate);
        }
        padded_order.push(entry_index);
        centers.base.push(boundary_base + 0.5);
        centers.rate.push(boundary_rate);
        boundary_base += 1;
        boundaries.base.push(boundary_base);
        boundaries.rate.push(boundary_rate);
    });
    return { padded_order, centers, boundaries };
}

/**
 * The affine values at a scalar (see {@link AffineValues}).
 *
 * @param values The affine values.
 * @param scalar The scalar.
 * @returns The values, with a `null` wherever the affine values have one.
 */
export function affine_values_at<Value extends number | null>(values: AffineValues<Value>, scalar: number): Value[] {
    return values.base.map((base, index) => {
        const rate = values.rate[index] as Value;
        return (base === null || rate === null ? null : base + rate * scalar) as Value;
    });
}

// A side of a heatmap as it is drawn, whatever the plot's size. Its shown entries are in the `order` they are shown in
// (see `displayed_order`), with their `names` (if any) in that order, and the pixels of the gap before each (if it has
// gaps). Its axis is the `letter` axis of the `axis_index`, which comes after the axes of the other side's annotations,
// since these are along it.
interface SideDrawing extends SidePlaces {
    readonly side: HeatmapSide;
    readonly letter: "x" | "y";
    readonly axis_index: number;
    readonly order: readonly number[];
    readonly names: readonly string[] | null;
    readonly gap_pixels_per_entry: readonly number[] | null;
}

// The drawings of the rows and of the columns of a heatmap.
type SidesDrawings = Readonly<Record<HeatmapSide, SideDrawing>>;

// The drawing of a side of a valid heatmap graph, laid out by its placement.
function side_drawing(graph: HeatmapGraph, placement: HeatmapGraphPlacement, side: HeatmapSide): SideDrawing {
    const side_data = graph.data[side];
    const order = displayed_order(
        placement[side].order,
        side_data.entities.mask,
        REVERSED_ORIGINS[side].has(graph.configuration.origin),
    );
    const gap_pixels_per_entry = entries_gap_pixels(
        order,
        side_data.arrangement.groups.vector,
        side_data.arrangement.subgroups.vector,
        graph.configuration[side],
    );
    const names = side_data.entities.names;
    return {
        side,
        letter: SIDE_LETTERS[side],
        axis_index: side_annotations(graph.data[other_side(side)]).length + 1,
        order,
        names: names === null ? null : order.map((entry_index) => names[entry_index] as string),
        gap_pixels_per_entry,
        ...side_places(order, gap_pixels_per_entry),
    };
}

// The sub-graphs along the axis of a side of a heatmap (see `SubGraphs`): the heatmap itself, and the annotations and
// the dendrogram of the other side, which are along this axis.
function side_sub_graphs(graph: HeatmapGraph, side: HeatmapSide): SubGraphs {
    const across_side = other_side(side);
    return {
        n_graphs: 1,
        graphs_gap: null,
        is_mirrored: false,
        n_annotations: side_annotations(graph.data[across_side]).length,
        annotation_size: graph.configuration[across_side].annotations,
        dendogram_size: graph.configuration[across_side].dendogram_size,
    };
}

// The sub-graph along the axis of a side of a heatmap of an index (see `SubGraph`): 1 for the heatmap itself, the
// negated (1-based) index of an annotation of the other side, or 0 for the dendrogram of the other side.
function heatmap_sub_graph(graph: HeatmapGraph, side: HeatmapSide, index: number): SubGraph {
    return { index, ...side_sub_graphs(graph, side) };
}

// The coefficients of the pixels of the heatmap's own part of the axis of a side: `part[0] * L + part[1]`, where `L`
// is the plot's length along the axis. The rest of the axis holds the other side's annotations and dendrogram.
function side_part(graph: HeatmapGraph, side: HeatmapSide): readonly [number, number] {
    const coefficients = sub_graph_domain_coefficients(heatmap_sub_graph(graph, side, 1));
    if (coefficients === null) {
        return [1, 0];
    }
    const { base, rate } = coefficients;
    return [base[1] - base[0], rate[1] - rate[0]];
}

// The data units per pixel along a side of a heatmap, for a plot of a size. The entries share what the gaps leave of
// the heatmap's part of the axis, and each is 1 data unit wide. This is 0 for a side without gaps, whose places don't
// depend on it.
function side_units_per_pixel(graph: HeatmapGraph, drawing: SideDrawing, plot_size: Size): number {
    const gap_pixels_per_entry = drawing.gap_pixels_per_entry;
    if (gap_pixels_per_entry === null) {
        return 0;
    }
    const [part_rate, part_base] = side_part(graph, drawing.side);
    const entries_pixels =
        part_rate * plot_size[SIDE_DIMENSIONS[drawing.side]] + part_base - total_gap_pixels(gap_pixels_per_entry);
    // The sizing makes the plot large enough for this.
    if (!(entries_pixels > 0)) {
        throw new Error(`internal error: the ${drawing.side} have no pixels between their gaps`); // UNTESTED
    }
    return drawing.order.length / entries_pixels;
}

// The dendrogram of a side of a heatmap: the lines of the tree of its shown entries. Each point of the lines has a
// value along the side, which is affine in the side's data units per pixel (see `SidePlaces`), and a height. A `null`
// point breaks the lines between merges. The `max_height` is that of the highest point (0 if there are none).
interface SideDendrogram {
    readonly values: AffineValues<number | null>;
    readonly heights: readonly (number | null)[];
    readonly max_height: number;
}

// The dendrograms of the rows and of the columns of a heatmap, `null` for a side which doesn't show one.
type SidesDendrograms = Readonly<Record<HeatmapSide, SideDendrogram | null>>;

// The dendrogram of a side of a valid heatmap graph (if it shows one), laid out by its placement, as it is drawn. Each
// shown entry is a leaf at its center (see `SidePlaces`), so the dendrogram follows the order the entries are shown
// in, whatever the origin.
function side_dendrogram(
    graph: HeatmapGraph,
    placement: HeatmapGraphPlacement,
    drawing: SideDrawing,
): SideDendrogram | null {
    const side = drawing.side;
    if (graph.configuration[side].dendogram_size === 0) {
        return null;
    }
    const tree = placement[side].hclust;
    if (tree === null) {
        throw new Error(`internal error: no tree of the ${side} for their dendrogram`); // UNTESTED
    }
    const lines_at = (centers: readonly number[]): DendogramLines =>
        dendogram_lines(
            tree,
            new Map(drawing.order.map((entry_index, position) => [entry_index, centers[position] as number])),
        );
    const base_lines = lines_at(drawing.centers.base);
    const rate_lines = lines_at(drawing.centers.rate);
    return {
        values: { base: base_lines.values, rate: rate_lines.values },
        heights: base_lines.heights,
        max_height: base_lines.heights.reduce<number>((highest, height) => Math.max(highest, height ?? 0), 0),
    };
}

// The value and the height of each point of the lines of a dendrogram, `null` for a break between them.
interface DendogramLines {
    readonly values: (number | null)[];
    readonly heights: (number | null)[];
}

// A node of a dendrogram: its value along the side, and its height.
interface DendogramNode {
    readonly value: number;
    readonly height: number;
}

// The lines of the dendrogram of a tree (in SciPy's linkage layout), between its shown leaves, whose value is given by
// their index. Each merge of two nodes is 3 segments: up from its left node to its height, across to its right node,
// and down to it. A `null` point then breaks the line. The merged node is at the middle of its two nodes, at the
// merge's height. A leaf is at height 0. A node whose leaves are all hidden has no lines. A merge of such a node with
// another node is that other node.
function dendogram_lines(tree: TreeArrays, value_per_shown_leaf: ReadonlyMap<number, number>): DendogramLines {
    const n_leaves = tree.order.length;
    // Each merged node, or `null` if all its leaves are hidden.
    const merged_nodes: (DendogramNode | null)[] = [];
    const node_at = (node_index: number): DendogramNode | null => {
        if (node_index >= n_leaves) {
            return merged_nodes[node_index - n_leaves] as DendogramNode | null;
        }
        const value = value_per_shown_leaf.get(node_index);
        return value === undefined ? null : { value, height: 0 };
    };

    const lines: DendogramLines = { values: [], heights: [] };
    tree.heights.forEach((height, merge_index) => {
        const left = node_at(tree.lefts[merge_index] as number);
        const right = node_at(tree.rights[merge_index] as number);
        if (left === null || right === null) {
            merged_nodes.push(left ?? right);
            return;
        }
        lines.values.push(left.value, left.value, right.value, right.value, null);
        lines.heights.push(left.height, height, height, right.height, null);
        merged_nodes.push({ value: (left.value + right.value) / 2, height });
    });
    return lines;
}

// The Plotly trace of the dendrogram of a side of a heatmap, for the side's data units per pixel (see `SidePlaces`).
// Its values are along the side's axis, and its heights are along the axis of the dendrogram (see `SubGraph`).
function dendogram_trace(
    graph: HeatmapGraph,
    side: HeatmapSide,
    dendrogram: SideDendrogram,
    units_per_pixel: number,
): PlotlyObject {
    const values_orientation = SIDE_VALUES_ORIENTATIONS[side];
    const [x_axis_index, , y_axis_index] = plotly_sub_graph_axes({
        basis_sub_graph: heatmap_sub_graph(graph, side, 1),
        values_sub_graph: heatmap_sub_graph(graph, other_side(side), 0),
        values_orientation,
    });
    const values = affine_values_at(dendrogram.values, units_per_pixel);
    const is_vertical = values_orientation === "VerticalValues";
    const { width, style, color } = graph.configuration[side].dendogram_line;
    return {
        type: "scatter",
        x: is_vertical ? values : dendrogram.heights,
        y: is_vertical ? dendrogram.heights : values,
        xaxis: plotly_axis("x", x_axis_index, { is_short: true }),
        yaxis: plotly_axis("y", y_axis_index, { is_short: true }),
        mode: "lines",
        name: "",
        // A line without a style isn't drawn, so it has no width.
        line: {
            width: style === null ? 0 : width,
            color: color ?? "black",
            dash: style === null ? null : plotly_line_dash(style),
        },
        showlegend: false,
        hoverinfo: "skip",
    };
}

// A trace which places the entries of a side of a heatmap along the side's axis, in its field of the side's letter:
// its (0-based) index in the figure, and the values of this field, which are affine in the side's data units per pixel
// (see `SidePlaces`).
interface PositionsTrace {
    readonly index: number;
    readonly values: AffineValues<number | null>;
}

// The traces of the annotations and of the dendrograms of a heatmap, for a plot of a size. They follow the heatmap's
// own trace in the figure: the annotations of each side (see `COLUMNS_FIRST_SIDES`), then the dendrogram of each side
// (see `HEATMAP_SIDES`). With them are the configured colors of each annotation of each side, the traces which place
// the entries of each side, and whether some trace is only an entry of a legend.
interface SidesTraces {
    readonly traces: readonly PlotlyObject[];
    readonly annotations_colors: Readonly<Record<HeatmapSide, readonly ConfiguredColors[]>>;
    readonly positions_traces: Readonly<Record<HeatmapSide, readonly PositionsTrace[]>>;
    readonly has_legend_only_traces: boolean;
}

// The traces of the annotations and of the dendrograms of a valid heatmap graph, for a plot of a size (see
// `SidesTraces`). The Plotly color axes of the annotations are from the `next_colors_scale_index` on. Each annotation
// is a strip of bars across its side, one per shown entry, at the entry's center.
function heatmap_sides_traces(
    graph: HeatmapGraph,
    drawings: SidesDrawings,
    dendrograms: SidesDendrograms,
    options: { readonly plot_size: Size; readonly next_colors_scale_index: number },
): SidesTraces {
    const { plot_size } = options;
    const traces: PlotlyObject[] = [];
    const next_colors_scale_index = { value: options.next_colors_scale_index };
    const next_legend_index = { value: 0 };
    const has_legend_only_traces = { value: false };
    const annotations_colors: Record<HeatmapSide, ConfiguredColors[]> = { rows: [], columns: [] };
    const positions_traces: Record<HeatmapSide, PositionsTrace[]> = { rows: [], columns: [] };

    // The heatmap's own trace is the first of the figure, so the index of the last trace pushed is the number of them.
    for (const side of COLUMNS_FIRST_SIDES) {
        const drawing = drawings[side];
        const entities = graph.data[side].entities;
        const positions =
            drawing.gap_pixels_per_entry === null
                ? null
                : affine_values_at(drawing.centers, side_units_per_pixel(graph, drawing, plot_size));
        side_annotations(graph.data[side]).forEach((annotation_data, annotation_index) => {
            annotations_colors[side].push(
                push_annotation_traces(traces, {
                    names: null,
                    is_grid_shown: true,
                    values_orientation: SIDE_VALUES_ORIENTATIONS[side],
                    annotation_index: annotation_index + 1,
                    annotation_data,
                    sub_graphs: side_sub_graphs(graph, other_side(side)),
                    basis_sub_graph: heatmap_sub_graph(graph, side, 1),
                    entries_hovers: entities_hovers(entities, graph.configuration[side].title),
                    next_colors_scale_index,
                    has_legend_only_traces,
                    next_legend_index,
                    mask: entities.mask,
                    order: drawing.order,
                    positions,
                }),
            );
            // The bars of an annotation are its last trace.
            positions_traces[side].push({ index: traces.length, values: drawing.centers });
        });
    }

    for (const side of HEATMAP_SIDES) {
        const dendrogram = dendrograms[side];
        if (dendrogram !== null) {
            const units_per_pixel = side_units_per_pixel(graph, drawings[side], plot_size);
            traces.push(dendogram_trace(graph, side, dendrogram, units_per_pixel));
            positions_traces[side].push({ index: traces.length, values: dendrogram.values });
        }
    }

    return { traces, annotations_colors, positions_traces, has_legend_only_traces: has_legend_only_traces.value };
}

// The values of the entries of a matrix, row by row.
function row_major_entries(matrix: Matrix<NumberArray>): Float64Array {
    const values = new Float64Array(matrix.rows * matrix.columns);
    for (let row = 0; row < matrix.rows; row += 1) {
        for (let column = 0; column < matrix.columns; column += 1) {
            values[row * matrix.columns + column] = matrix_entry(matrix, row, column);
        }
    }
    return values;
}

// Whether each cell of a valid heatmap graph (row by row) takes part in the implicit range of its colors: only the
// cells of the shown rows and columns, unless the colors scale includes the hidden ones. This is `null` if they all do.
function shown_cells_mask(graph: HeatmapGraph): boolean[] | null {
    const rows_mask = graph.data.rows.entities.mask;
    const columns_mask = graph.data.columns.entities.mask;
    if (graph.configuration.entries.colors.scale.include_hidden || (rows_mask === null && columns_mask === null)) {
        return null;
    }
    const matrix = entries_matrix(graph);
    return Array.from(
        { length: matrix.rows * matrix.columns },
        (_value, index) =>
            (rows_mask?.[Math.floor(index / matrix.columns)] ?? true) &&
            (columns_mask?.[index % matrix.columns] ?? true),
    );
}

// The options of a pass of the layout of a heatmap graph: the figure's size (as the layout states it, either dimension
// may be `null`), the plot's size in pixels, the content of the sides of the plot, the pixel patches, the traces of
// the annotations and of the dendrograms for this plot's size, and the dendrograms.
interface HeatmapLayoutOptions {
    readonly size: MaybePixelSize;
    readonly plot_size: Size;
    readonly sides_content: SidesContent;
    readonly pixel_patches: PixelPatches;
    readonly sides_traces: SidesTraces;
    readonly dendrograms: SidesDendrograms;
}

// The layout of a heatmap graph, for a pass of its layout: the figure, the shapes over the gaps of each side, the axes
// of each side with the names of its entries, the strips of the annotations and the axis of the dendrogram of each
// side, and the side panel. The side panel holds one legend per categorical annotation (in the order of their traces),
// then the color bars of the entries and of the annotations. The content of the sides is added to the `sides_content`.
function heatmap_layout(
    graph: HeatmapGraph,
    drawings: SidesDrawings,
    colors: ConfiguredColors,
    options: HeatmapLayoutOptions,
): PlotlyLayout {
    const { size, plot_size, sides_content, pixel_patches, sides_traces } = options;
    const { annotations_colors } = sides_traces;
    const figure = graph.configuration.figure;
    const has_hovers =
        graph.data.cells.hover_lines.length > 0 ||
        HEATMAP_SIDES.some((side) => entities_hovers(graph.data[side].entities, null) !== null);
    const legends = COLUMNS_FIRST_SIDES.flatMap((side) =>
        annotations_legends(side_annotations(graph.data[side]), annotations_colors[side]),
    );
    const layout = plotly_layout(figure, {
        size,
        sides_content,
        title: graph.data.figure_title,
        has_legend: legends.length > 0,
        has_hovers,
        shapes: COLUMNS_FIRST_SIDES.flatMap((side) => gaps_shapes(graph, drawings[side], plot_size)),
    });

    for (const side of HEATMAP_SIDES) {
        set_layout_side_axes(layout, graph, drawings[side], { plot_size, sides_content, pixel_patches });
    }

    layout.annotations = [];
    for (const side of COLUMNS_FIRST_SIDES) {
        set_layout_side_strips(layout, graph, {
            side,
            plot_size,
            sides_content,
            pixel_patches,
            dendrogram: options.dendrograms[side],
        });
    }
    if (HEATMAP_SIDES.some((side) => annotations_colors[side].length > 0)) {
        layout.bargap = 0;
    }

    const side_panel_items: SidePanelItem[] = [];
    set_layout_legends(layout, legends, { side_panel_items, sides_content });
    set_layout_colors_scales(layout, [colors, ...COLUMNS_FIRST_SIDES.flatMap((side) => annotations_colors[side])], {
        side_panel_items,
        sides_content,
    });
    if (sides_traces.has_legend_only_traces) {
        set_layout_legend_only_axes(layout);
    }

    place_side_panel(layout, figure, side_panel_items, { sides_content, pixel_patches });
    set_layout_margins(layout, figure, sides_content);
    return layout;
}

// Add to the layout what is across the axis of a side of a heatmap, for a plot of a size: the strips of its
// annotations, each with its title (see `set_layout_annotations`), and the axis of its dendrogram (if any), whose range
// is from 0 to the dendrogram's highest point. Their titles line up with the tick labels of the other side. A
// dendrogram whose points are all at 0 (or which has none) has a range from 0 to 1, since Plotly would widen a range of
// no length around 0, which would lift the lines off the dendrogram's base.
function set_layout_side_strips(
    layout: PlotlyLayout,
    graph: HeatmapGraph,
    options: {
        readonly side: HeatmapSide;
        readonly plot_size: Size;
        readonly sides_content: SidesContent;
        readonly pixel_patches: PixelPatches;
        readonly dendrogram: SideDendrogram | null;
    },
): void {
    const { side, sides_content, pixel_patches, dendrogram } = options;
    const across_side = other_side(side);
    const across_configuration = graph.configuration[across_side];
    const annotations_data = side_annotations(graph.data[side]);
    const pixel_length = options.plot_size[SIDE_DIMENSIONS[across_side]];
    set_layout_annotations(layout, {
        annotations_data,
        sub_graphs: side_sub_graphs(graph, across_side),
        values_orientation: SIDE_VALUES_ORIENTATIONS[side],
        axis_configuration: new AxisConfiguration({
            show_grid: false,
            show_ticks: false,
            ticks_angle: across_configuration.ticks_angle,
            ticks_font_size: across_configuration.ticks_font_size,
        }),
        sides_content,
        pixel_length,
        pixel_patches,
    });

    if (dendrogram === null) {
        return;
    }
    // The axis of the dendrogram is after the axes of the annotations and the heatmap's axis.
    const axis = plotly_axis(SIDE_LETTERS[across_side], annotations_data.length + 2) as string;
    const sub_graph = heatmap_sub_graph(graph, across_side, 0);
    set_layout_axis(layout, axis, new AxisConfiguration({ show_grid: false, show_ticks: false }), {
        sides_content,
        title: null,
        range: { minimum: 0, maximum: dendrogram.max_height > 0 ? dendrogram.max_height : 1 },
        line_place: null,
        domain: plotly_sub_graph_domain(sub_graph, pixel_length),
        is_tick_axis: false,
    });
    add_sub_graph_domain_pixel_patch(pixel_patches, { axis, sub_graph });
}

// The entries of a side (e.g. its names, or their positions, in the shown order) which are labelled on its main axis,
// or else on its far axis. Unless the names alternate, all of them are on the main axis. If they do, the 1st, 3rd, ...
// are on the main axis, and the 2nd, 4th, ... on the far one.
function axis_entries<Entry>(entries: readonly Entry[], is_alternate: boolean, is_far: boolean): Entry[] {
    return entries.filter((_entry, position) => !is_alternate || position % 2 === (is_far ? 1 : 0));
}

// Whether a side of a heatmap has a far axis of names: its names alternate, and some are on the far side. A single
// shown entry has no far name, so it has no far axis, which Plotly would give ticks of its own.
function has_far_names(graph: HeatmapGraph, drawing: SideDrawing): boolean {
    return graph.configuration[drawing.side].alternate_names && drawing.names !== null && drawing.names.length > 1;
}

// The (1-based) indices of the far axis of the names of a side of a heatmap, and of the axis of the other direction it
// is anchored to. The names are on an axis of the side's direction, after the axes of the annotations of that direction
// (the other side's), the heatmap's axis, and the other side's dendrogram. It is anchored to the side's own dendrogram,
// if it has one, else to the heatmap's axis, after the axes of the annotations of that direction (the side's own).
function far_names_axes(
    graph: HeatmapGraph,
    side: HeatmapSide,
): { readonly index: number; readonly anchor_index: number } {
    return {
        index: side_annotations(graph.data[other_side(side)]).length + 3,
        anchor_index:
            side_annotations(graph.data[side]).length + (graph.configuration[side].dendogram_size > 0 ? 2 : 1),
    };
}

// Add to the layout the axis of a side of a heatmap, for a plot of a size. It shows the names of the entries (if any)
// at their centers. Its range spans the entries, and its domain is the heatmap's part of the plot. If the names
// alternate, the 2nd, 4th, ... are on a far axis, which overlays the main one on the far side of the plot.
function set_layout_side_axes(
    layout: PlotlyLayout,
    graph: HeatmapGraph,
    drawing: SideDrawing,
    options: { readonly plot_size: Size; readonly sides_content: SidesContent; readonly pixel_patches: PixelPatches },
): void {
    const { plot_size, sides_content, pixel_patches } = options;
    const { side, letter, names } = drawing;
    const side_configuration = graph.configuration[side];
    const { alternate_names, ticks_angle, ticks_font_size } = side_configuration;
    const centers = affine_values_at(drawing.centers, side_units_per_pixel(graph, drawing, plot_size));
    const range = { minimum: 0.5, maximum: (centers[centers.length - 1] as number) + 0.5 };
    const sub_graph = heatmap_sub_graph(graph, side, 1);
    const domain = plotly_sub_graph_domain(sub_graph, plot_size[SIDE_DIMENSIONS[side]]);

    const axis = plotly_axis(letter, drawing.axis_index) as string;
    set_layout_axis(
        layout,
        axis,
        new AxisConfiguration({
            show_grid: false,
            show_ticks: names !== null && side_configuration.show_ticks,
            ticks_angle,
            ticks_font_size,
            title_font_size: side_configuration.title_font_size,
        }),
        {
            sides_content,
            title: side_configuration.title,
            range,
            ticks_values: names === null ? null : axis_entries(centers, alternate_names, false),
            ticks_labels: names === null ? null : axis_entries(names, alternate_names, false),
            line_place: null,
            domain,
        },
    );
    add_sub_graph_domain_pixel_patch(pixel_patches, { axis, sub_graph });

    if (names === null || !has_far_names(graph, drawing)) {
        return;
    }
    const far_axes = far_names_axes(graph, side);
    const far_axis = plotly_axis(letter, far_axes.index) as string;
    set_layout_axis(layout, far_axis, new AxisConfiguration({ show_grid: false, ticks_angle, ticks_font_size }), {
        sides_content,
        title: null,
        range,
        ticks_values: axis_entries(centers, true, true),
        ticks_labels: axis_entries(names, true, true),
        line_place: null,
        domain,
        is_far_side: true,
    });
    add_sub_graph_domain_pixel_patch(pixel_patches, { axis: far_axis, sub_graph });
    const plotly_far_axis = layout[far_axis] as PlotlyObject;
    const main_reference = plotly_axis(letter, drawing.axis_index, { is_short: true, is_forced: true });
    plotly_far_axis.overlaying = main_reference;
    plotly_far_axis.matches = main_reference;
    plotly_far_axis.anchor = plotly_axis(SIDE_LETTERS[other_side(side)], far_axes.anchor_index, {
        is_short: true,
        is_forced: true,
    });
    // Plotly draws tick marks by default only on the axes of a heatmap trace. The far axis has only its own ticks, so
    // each label has its tick mark on its own side.
    plotly_far_axis.ticks = "outside";
}

// Push to the traces an empty trace on the far axis of the names of a side of a heatmap (if it has one), since Plotly
// draws an axis only where a trace uses it.
function push_far_names_trace(traces: PlotlyObject[], graph: HeatmapGraph, drawing: SideDrawing): void {
    const { side, letter } = drawing;
    if (!has_far_names(graph, drawing)) {
        return;
    }
    const far_axes = far_names_axes(graph, side);
    const anchor_letter = SIDE_LETTERS[other_side(side)];
    traces.push({
        type: "scatter",
        [`${letter}axis`]: plotly_axis(letter, far_axes.index, { is_short: true, is_forced: true }),
        [`${anchor_letter}axis`]: plotly_axis(anchor_letter, far_axes.anchor_index, {
            is_short: true,
            is_forced: true,
        }),
        hoverinfo: "skip",
        showlegend: false,
    });
}

// The whole of the plot, as the coefficients of a domain (see `DomainCoefficients`).
const WHOLE_DOMAIN: DomainCoefficients = { base: [0, 1], rate: [0, 0] };

// The coefficients of the extent across the plot of the shapes over the gaps of a side of a heatmap (see
// `gaps_shapes`), for a plot of a size. It is from the start of the first to the end of the last of the heatmap and
// the side's annotation strips, along the other side's axis. Each end is affine in `1 / L`, where `L` is the plot's
// length across the side.
function gaps_across_coefficients(graph: HeatmapGraph, side: HeatmapSide, plot_size: Size): DomainCoefficients {
    const across_side = other_side(side);
    const across_pixel_length = plot_size[SIDE_DIMENSIONS[across_side]];
    const n_annotations = side_annotations(graph.data[side]).length;
    const domains = [1, ...Array.from({ length: n_annotations }, (_value, index) => -(index + 1))].map(
        (index) => sub_graph_domain_coefficients(heatmap_sub_graph(graph, across_side, index)) ?? WHOLE_DOMAIN,
    );
    const end_at = (domain: DomainCoefficients, end: 0 | 1): number =>
        domain.base[end] + domain.rate[end] / across_pixel_length;
    const low = domains.reduce((lowest, domain) => (end_at(domain, 0) < end_at(lowest, 0) ? domain : lowest));
    const high = domains.reduce((highest, domain) => (end_at(domain, 1) > end_at(highest, 1) ? domain : highest));
    return { base: [low.base[0], high.base[1]], rate: [low.rate[0], high.rate[1]] };
}

// The rectangles which cover the gaps of a side of a heatmap, in the color of the plot's background, for a plot of a
// size. Each spans the boundaries of its blank entry along the side. Across the plot, it spans the heatmap and the
// side's annotation strips, but not its dendrogram, whose lines cross the gaps. Plotly may draw the heatmap at a
// coarser resolution than the strips, so a gap could otherwise be narrower in one than in the other, or vanish from
// the heatmap.
function gaps_shapes(graph: HeatmapGraph, drawing: SideDrawing, plot_size: Size): PlotlyObject[] {
    if (drawing.gap_pixels_per_entry === null) {
        return [];
    }
    const { side, letter } = drawing;
    const across_side = other_side(side);
    const across_letter = SIDE_LETTERS[across_side];
    const boundaries = affine_values_at(drawing.boundaries, side_units_per_pixel(graph, drawing, plot_size));
    const across_values = affine_values_at(
        gaps_across_coefficients(graph, side, plot_size),
        1 / plot_size[SIDE_DIMENSIONS[across_side]],
    );
    const shapes: PlotlyObject[] = [];
    drawing.padded_order.forEach((entry_index, padded_position) => {
        if (entry_index === null) {
            shapes.push({
                type: "rect",
                [`${letter}ref`]: plotly_axis(letter, drawing.axis_index, { is_short: true }),
                [`${letter}0`]: boundaries[padded_position],
                [`${letter}1`]: boundaries[padded_position + 1],
                [`${across_letter}ref`]: "paper",
                [`${across_letter}0`]: across_values[0],
                [`${across_letter}1`]: across_values[1],
                fillcolor: graph.configuration.figure.background_color,
                line: { width: 0 },
                layer: "above",
            });
        }
    });
    return shapes;
}

// The Plotly heatmap trace of a heatmap graph, for a plot of a size: its cells in the padded orders of the rows and the
// columns (see `SidePlaces`), between their boundaries, with the colors of the entries as `z`, and the hovers of the
// cells (see `heatmap_scripted_hovers`).
function heatmap_trace(
    graph: HeatmapGraph,
    drawings: SidesDrawings,
    colors: ConfiguredColors,
    plot_size: Size,
): PlotlyObject {
    const { rows, columns } = drawings;
    const n_columns = entries_matrix(graph).columns;
    const final_colors_values = colors.final_colors_values as readonly number[];
    const scripted_hovers = heatmap_scripted_hovers(graph, drawings);
    // The hover is built by the page's script. Until it is, the fallback template shows the value of the colors.
    const hovertemplate = scripted_hovers?.fallback_template ?? null;
    return {
        type: "heatmap",
        name: "",
        x: affine_values_at(columns.boundaries, side_units_per_pixel(graph, columns, plot_size)),
        y: affine_values_at(rows.boundaries, side_units_per_pixel(graph, rows, plot_size)),
        z: binary_cells(
            padded_cells(
                rows.padded_order,
                columns.padded_order,
                Number.NaN,
                (row_index, column_index) => final_colors_values[row_index * n_columns + column_index] as number,
            ),
        ),
        // The `z` is given column by column.
        transpose: true,
        xaxis: plotly_axis("x", columns.axis_index, { is_short: true }),
        yaxis: plotly_axis("y", rows.axis_index, { is_short: true }),
        hovertemplate,
        hoverinfo: hovertemplate === null ? "none" : null,
        // The gaps between the groups have no hover.
        hoverongaps: false,
        coloraxis: plotly_axis("color", colors.colors_scale_index),
        meta: scripted_hovers?.meta ?? null,
    };
}

/**
 * The values of the cells of a heatmap in the padded orders of its rows and its columns (see {@link SidePlaces}), as
 * JSON holds a matrix: an array per column, each of the column's rows. A blank row or column gives a gap cell.
 *
 * @param rows_padded_order The padded order of the rows.
 * @param columns_padded_order The padded order of the columns.
 * @param gap_value The value of a gap cell.
 * @param value_of The value of the cell of a (0-based) row and column of the matrix.
 * @returns The values of the cells.
 */
export function padded_cells<Value>(
    rows_padded_order: readonly (number | null)[],
    columns_padded_order: readonly (number | null)[],
    gap_value: Value,
    value_of: (row_index: number, column_index: number) => Value,
): Value[][] {
    return columns_padded_order.map((column_index) =>
        rows_padded_order.map((row_index) =>
            row_index === null || column_index === null ? gap_value : value_of(row_index, column_index),
        ),
    );
}

// The typed array of each dtype of a Plotly binary array.
const BINARY_ARRAY_TYPES = {
    f4: Float32Array,
    f8: Float64Array,
    i1: Int8Array,
    u1: Uint8Array,
    i2: Int16Array,
    u2: Uint16Array,
    i4: Int32Array,
    u4: Uint32Array,
} as const;

/** The type of the elements of a Plotly binary array. */
export type BinaryDtype = keyof typeof BINARY_ARRAY_TYPES;

/**
 * The numbers of the cells of a heatmap (see {@link padded_cells}) as a Plotly binary array of a dtype. A binary array
 * is much smaller and faster to read than JSON numbers. Its bytes are the values column by column, so its shape is the
 * columns by the rows. The default dtype is `f4` (Float32 values), which colors need no more than. A gap cell is given
 * as `NaN`. It stays `NaN` in a floating point dtype, which Plotly draws as blank, and is `0` in an integer one.
 *
 * @param cells The numbers of the cells, column by column.
 * @param dtype The type of the elements of the binary array.
 * @returns The binary array.
 */
export function binary_cells(cells: readonly (readonly number[])[], dtype: BinaryDtype = "f4"): PlotlyObject {
    const values = BINARY_ARRAY_TYPES[dtype].from(cells.flat());
    let bytes_text = "";
    for (const byte of new Uint8Array(values.buffer)) {
        bytes_text += String.fromCharCode(byte);
    }
    return {
        dtype,
        bdata: btoa(bytes_text),
        shape: `${String(cells.length)},${String((cells[0] as readonly number[]).length)}`,
    };
}

/**
 * The dtype of a Plotly binary array which holds the values of a typed array as they are.
 *
 * @param values The values.
 * @returns The dtype.
 */
export function binary_dtype(values: NumberArray): BinaryDtype {
    for (const [dtype, array_type] of Object.entries(BINARY_ARRAY_TYPES)) {
        if (values instanceof array_type) {
            return dtype as BinaryDtype;
        }
    }
    throw new Error(`internal error: no dtype of a binary array holds a ${values.constructor.name}`); // UNTESTED
}

// What a heatmap trace holds for the page's script to build the hovers of its cells (see `SOME_GRAPHS_HOVERS_KEY`), in
// the padded orders of the rows and the columns: the hover of each row and of each column, an entry per hover line of
// the cells, and the colors scale. A line of the entries' values is `{ z: true, title, format }`, since `z` holds its
// values (scaled by the colors scale). Any other line is as `padded_hover_line` gives it. The template of the fallback
// hover shows the value of the colors, if the entries are a line of the hovers. This is `null` if the cells have no
// hovers at all.
function heatmap_scripted_hovers(
    graph: HeatmapGraph,
    drawings: SidesDrawings,
): { readonly meta: PlotlyObject; readonly fallback_template: string | null } | null {
    const hover_lines = graph.data.cells.hover_lines;
    const rows_hovers = padded_hovers(graph, drawings.rows);
    const columns_hovers = padded_hovers(graph, drawings.columns);
    if (rows_hovers === null && columns_hovers === null && hover_lines.length === 0) {
        return null;
    }

    const scale = graph.configuration.entries.colors.scale;
    const matrix = entries_matrix(graph);
    let fallback_template: string | null = null;
    const cells: PlotlyObject[] = [];
    for (const line of hover_lines) {
        if (line.kind === "MatrixHoverValues" && is_same_matrix(line.values, matrix)) {
            if (fallback_template === null) {
                const title_prefix = line.title === null ? "" : `${line.title}: `;
                fallback_template = `${title_prefix}${scaled_value_template(line, scale)}<extra></extra>`;
            }
            cells.push({ z: true, title: line.title, format: hover_values_format(line) });
        } else {
            cells.push(padded_hover_line(line, drawings));
        }
    }

    const log_base = scale.log_base === "Log2Base" ? 2 : scale.log_base === "Log10Base" ? 10 : null;
    return {
        meta: {
            [SOME_GRAPHS_HOVERS_KEY]: {
                rows: rows_hovers,
                columns: columns_hovers,
                cells,
                z_scale: { log_base, regularization: scale.log_regularization, percent: scale.percent },
            },
        },
        fallback_template,
    };
}

// The hover of each entry of a side of a heatmap (if any) in its padded order (see `SidePlaces`), an empty one for each
// blank entry. Its names are titled by the side's title (if any).
function padded_hovers(graph: HeatmapGraph, drawing: SideDrawing): string[] | null {
    const hovers = entities_hovers(graph.data[drawing.side].entities, graph.configuration[drawing.side].title);
    if (hovers === null) {
        return null;
    }
    return drawing.padded_order.map((entry_index) => (entry_index === null ? "" : (hovers[entry_index] as string)));
}

// The entry of a hover line of the cells which isn't a line of the entries' values, in the padded orders of the rows
// and the columns. A line of numbers is `{ values, title, format }`: its values as a binary array of their own dtype
// (see `binary_cells`), with its title and its format (see `hover_values_format`). Any other line is `{ texts }`: the
// text of each cell (see `hover_line_texts_matrix`), an empty one in a gap. So is a line of strings, which a binary
// array can't hold.
function padded_hover_line(line: MatrixHoverLine, drawings: SidesDrawings): PlotlyObject {
    const { rows, columns } = drawings;
    if (line.kind === "MatrixHoverValues") {
        const { values, rows: n_rows, columns: n_columns, layout } = line.values;
        if (!is_string_vector(values)) {
            const matrix = new Matrix({ values, rows: n_rows, columns: n_columns, layout });
            return {
                values: binary_cells(
                    padded_cells(rows.padded_order, columns.padded_order, Number.NaN, (row_index, column_index) =>
                        matrix_entry(matrix, row_index, column_index),
                    ),
                    binary_dtype(values),
                ),
                title: line.title,
                format: hover_values_format(line),
            };
        }
    }
    const texts = hover_line_texts_matrix(line);
    return {
        texts: padded_cells(rows.padded_order, columns.padded_order, "", (row_index, column_index) =>
            matrix_entry(texts, row_index, column_index),
        ),
    };
}

// The format of the values of a hover line, as the page's script takes it: the wire JSON of the line's hover format
// (see `to_wire`). Without one, it is the `DEFAULT_HOVER_FORMAT` for floating point values. It is `null` for any other
// values, which are shown in full.
function hover_values_format(line: MatrixHoverValues): PlotlyObject | null {
    const hover_format = line.hover_format ?? (is_float_values(line.values.values) ? DEFAULT_HOVER_FORMAT : null);
    if (hover_format === null) {
        return null;
    }
    return (JSON.parse(to_wire(hover_format).json) as { readonly value: PlotlyObject }).value;
}

// Whether values are floating point numbers.
function is_float_values(values: NumberArray | readonly string[]): boolean {
    return values instanceof Float32Array || values instanceof Float64Array;
}

// The text of each cell of a hover line of the cells: its text, or its value as text, prefixed by the line's title (if
// any).
function hover_line_texts_matrix(line: MatrixHoverLine): Matrix<string[]> {
    if (line.kind === "MatrixHoverTexts") {
        return line.texts;
    }
    const { values, rows, columns, layout } = line.values;
    return new Matrix({
        values: [...hover_values_texts(values, line.title, line.hover_format)],
        rows,
        columns,
        layout,
    });
}

// Whether 2 matrices are the same: the same object, or the same values in the same layout.
function is_same_matrix(left: Matrix, right: Matrix): boolean {
    return left === right || (left.values === right.values && left.layout === right.layout && left.rows === right.rows);
}

// The Plotly template of the value of the colors of a cell, which `z` holds scaled by the colors `scale`, for a hover
// line of the entries' values.
function scaled_value_template(line: MatrixHoverValues, scale: ScaleConfiguration): string {
    if (line.hover_format !== null) {
        return plotly_hover_template(line.hover_format, "z");
    }
    switch (scale.log_base) {
        case "Log2Base":
            return "<sub>2</sub>%{z:.2f}";
        case "Log10Base":
            return "<sub>10</sub>%{z:.2f}";
        case null:
            break;
    }
    if (scale.percent) {
        return `${plotly_hover_template(DEFAULT_HOVER_FORMAT, "z")}%`;
    }
    return is_float_values(line.values.values) ? plotly_hover_template(DEFAULT_HOVER_FORMAT, "z") : "%{z}";
}

// Add to the pixel patches how the page's script moves the entries of a side of a heatmap with gaps when the plot is
// drawn at another size. The side's scalar is its data units per pixel (see `side_units_per_pixel`). Every field which
// places something along the side is affine in it: the boundaries of the heatmap trace, the positions in the traces
// of its annotations and its dendrogram, the ticks of each of the side's axes (each its own), the range of its main
// axis (which its far axis matches), and the shapes over its gaps. Across the plot, the shapes span fractions of it,
// which are affine in `1 / L`, where `L` is the plot's length across the side.
function add_heatmap_side_pixel_patches(
    pixel_patches: PixelPatches,
    graph: HeatmapGraph,
    drawings: SidesDrawings,
    options: {
        readonly side: HeatmapSide;
        readonly plot_size: Size;
        readonly positions_traces: readonly PositionsTrace[];
    },
): void {
    const { side, plot_size } = options;
    const drawing = drawings[side];
    const { letter, names, centers, boundaries, gap_pixels_per_entry } = drawing;
    if (gap_pixels_per_entry === null) {
        return;
    }
    const side_configuration = graph.configuration[side];
    add_pixel_scalar(pixel_patches, side, letter, {
        entries: drawing.order.length,
        gap_pixels: total_gap_pixels(gap_pixels_per_entry),
        part: side_part(graph, side),
    });

    add_pixel_patch(pixel_patches, {
        trace: 0,
        path: letter,
        scalar: side,
        base: boundaries.base,
        rate: boundaries.rate,
    });
    for (const { index, values } of options.positions_traces) {
        add_pixel_patch(pixel_patches, {
            trace: index,
            path: letter,
            scalar: side,
            base: values.base,
            rate: values.rate,
        });
    }

    const axis = plotly_axis(letter, drawing.axis_index) as string;
    const { alternate_names } = side_configuration;
    if (names !== null && side_configuration.show_ticks) {
        add_pixel_patch(pixel_patches, {
            path: `${axis}.tickvals`,
            scalar: side,
            base: axis_entries(centers.base, alternate_names, false),
            rate: axis_entries(centers.rate, alternate_names, false),
        });
        if (has_far_names(graph, drawing)) {
            add_pixel_patch(pixel_patches, {
                path: `${plotly_axis(letter, far_names_axes(graph, side).index) as string}.tickvals`,
                scalar: side,
                base: axis_entries(centers.base, true, true),
                rate: axis_entries(centers.rate, true, true),
            });
        }
    }
    add_pixel_patch(pixel_patches, {
        path: `${axis}.range`,
        scalar: side,
        base: [0.5, (centers.base[centers.base.length - 1] as number) + 0.5],
        rate: [0, centers.rate[centers.rate.length - 1] as number],
    });

    const across_letter = SIDE_LETTERS[other_side(side)];
    const across_scalar = SIDE_DIMENSIONS[other_side(side)];
    const across = gaps_across_coefficients(graph, side, plot_size);
    let shape_index = 0;
    for (const shapes_side of COLUMNS_FIRST_SIDES) {
        if (shapes_side === side) {
            break;
        }
        shape_index += drawings[shapes_side].padded_order.filter((entry_index) => entry_index === null).length;
    }
    drawing.padded_order.forEach((entry_index, padded_position) => {
        if (entry_index !== null) {
            return;
        }
        for (const end of [0, 1] as const) {
            add_pixel_patch(pixel_patches, {
                path: `shapes[${String(shape_index)}].${letter}${String(end)}`,
                scalar: side,
                base: boundaries.base[padded_position + end] as number,
                rate: boundaries.rate[padded_position + end] as number,
            });
            add_pixel_patch(pixel_patches, {
                path: `shapes[${String(shape_index)}].${across_letter}${String(end)}`,
                scalar: across_scalar,
                base: across.base[end],
                rate: across.rate[end],
            });
        }
        shape_index += 1;
    });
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
