// The scatter graphs: the points graph (a scatter of points, maybe with edges between them), the line graph and the
// lines graph (maybe stacked). This validates them, then draws them as Plotly figures.

import { count_work } from "../heartbeats.ts";
import { points_density } from "../numerics.ts";
import {
    type AxisConfiguration,
    type Edge,
    type FontConfiguration,
    type GraphSizes,
    type LabelDirection,
    type LabelsConfiguration,
    type LineData,
    LineGraph,
    type LineGraphConfiguration,
    type LineGraphData,
    LinesGraph,
    type LinesGraphConfiguration,
    type LinesGraphData,
    type LineStyle,
    type MaybePixelSize,
    type PixelSize,
    PointsGraph,
    type PointsGraphConfiguration,
    type PointsGraphData,
    type ScaleConfiguration,
    type ScattersConfiguration,
    type SelectionData,
} from "../schema/types.ts";
import { type IntegerArray, InvalidGraphError, location, type NumberArray, type Where } from "../schema_support.ts";
import {
    atand,
    type AxisFacts,
    categorical_colors_dict,
    drawn_palette,
    float32_text,
    hovered_point_index,
    is_categorical_palette,
    type LaidOutFigure,
    type MaybeRange,
    parts_hover,
    type PlotlyObject,
    type Range,
    round_to_even,
    type Size,
    type TraceHover,
    validate_axis_configuration,
    validate_axis_fields,
    validate_bands_configuration,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_font_configuration,
    validate_hover_formats,
    validate_hover_lines_length,
    validate_legend_configuration,
    validate_line_configuration,
    validate_sizes_configuration,
    validate_some_are_shown,
} from "./common.ts";
import {
    label_direction_angle,
    label_turn_cost,
    place_point_labels,
    type PointLabelsPlacementInputs,
} from "./label_placement.ts";
import {
    axis_line_place,
    CATEGORICAL_LEGEND_ORDER,
    collect_hidden_range,
    collect_range,
    configured_colors,
    type ConfiguredColors,
    type DataSizing,
    default_data_sizing,
    drawn_color,
    entities_hover,
    type EntityHover,
    far_range,
    FAR_TRACE_RANGE_SPANS,
    final_scaled_range,
    finalize_layout,
    is_plotly_object,
    least_plot_pixel_size,
    legend_side_panel_items,
    masked_hover,
    masked_values,
    MISSING_VALUE,
    numeric_color,
    numeric_values,
    place_side_panel,
    plotly_axis,
    plotly_axis_value,
    plotly_axis_values,
    plotly_default_color,
    plotly_figure,
    plotly_font,
    plotly_layout,
    plotly_legend,
    plotly_line_dash,
    PLOTLY_LINE_WIDTH,
    type PlotlyLayout,
    push_diagonal_bands_shapes,
    push_horizontal_bands_shapes,
    push_vertical_bands_shapes,
    range_values,
    scale_axis_value,
    scale_axis_values,
    scale_size_values,
    scatter_label_color,
    set_layout_axis,
    set_layout_colorscale,
    set_layout_legend,
    set_layout_margins,
    shared_values_title,
    shown_indices,
    type SidePanelItem,
    SidesContent,
    sizes_legend_entries,
    SIZES_LEGEND_ORDER,
    type SizesLegendEntry,
    text_size,
    trace_uid,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_sizes,
    validate_values,
    zero_forced_range,
} from "./utilities.ts";
import {
    is_string_vector,
    number_text,
    validate_has_log,
    validate_is_above,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_is_finite,
    validate_mask_is_not_empty,
    validate_order_is_permutation,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
    vector_number_type,
} from "./validations.ts";

/** A scatter graph: a points graph, a line graph or a lines graph. */
export type ScattersGraph = PointsGraph | LineGraph | LinesGraph;

/**
 * Validate a scatter graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_scatters_graph(graph: ScattersGraph): void {
    if (graph instanceof PointsGraph) {
        validate_points_graph_data(["data"], graph.data);
        validate_points_graph_configuration(["configuration"], graph.configuration);
        validate_points_graph(graph);
    } else if (graph instanceof LineGraph) {
        validate_line_data(["data"], graph.data);
        validate_line_graph_configuration(["configuration"], graph.configuration);
        validate_line_graph(graph);
    } else {
        validate_lines_graph_data(["data"], graph.data);
        validate_line_graph_configuration(["configuration"], graph.configuration);
        validate_lines_graph(graph);
    }
}

// The configuration of a scatter graph.
type ScattersGraphConfiguration = PointsGraphConfiguration | LineGraphConfiguration | LinesGraphConfiguration;

// Validate the configuration of the points, the borders or the edges. Only the points' colors can be by density.
function validate_scatters_configuration(where: Where, scatters: ScattersConfiguration, are_points = false): void {
    validate_colors_configuration([...where, "colors"], scatters.colors, are_points);
    validate_sizes_configuration([...where, "sizes"], scatters.sizes);
    const outline_width_where = [...where, "outline_width"];
    validate_is_finite(outline_width_where, scatters.outline_width, "float32");
    validate_is_at_least(outline_width_where, scatters.outline_width, 0, "float32");
    validate_is_color([...where, "outline_color"], scatters.outline_color);
}

// Validate the configuration of the labels of the points. Their border and line can only be solid, and not filled.
function validate_labels_configuration(where: Where, labels: LabelsConfiguration): void {
    validate_font_configuration([...where, "font"], labels.font);
    validate_is_color([...where, "color"], labels.color);
    validate_is_color([...where, "background_color"], labels.background_color);
    for (const [field, line] of [
        ["border", labels.border],
        ["line", labels.line],
    ] as const) {
        validate_line_configuration([...where, field], line);
        const style_where = [...where, field, "style"];
        if (line.style !== null && line.style !== "SolidLine") {
            throw new InvalidGraphError(style_where, `unsupported ${location(style_where)}: ${line.style}`);
        }
        const is_filled_where = [...where, field, "is_filled"];
        if (line.is_filled) {
            throw new InvalidGraphError(is_filled_where, `can't specify ${location(is_filled_where)}`);
        }
    }
}

/** What a points graph, a line graph or a lines graph draws of each of its axes: everything. */
export const SCATTERS_AXIS_FACTS: AxisFacts = {};

// Validate the configuration of a points graph. Edges can't have continuous colors. Diagonal bands and the same scale
// require matching scales of the axes.
function validate_points_graph_configuration(where: Where, configuration: PointsGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_axis_configuration([...where, "x_axis"], configuration.x_axis);
    validate_axis_fields(where, configuration, "x_axis", SCATTERS_AXIS_FACTS);
    validate_axis_configuration([...where, "y_axis"], configuration.y_axis);
    validate_axis_fields(where, configuration, "y_axis", SCATTERS_AXIS_FACTS);
    validate_scatters_configuration([...where, "points"], configuration.points, true);
    validate_labels_configuration([...where, "labels"], configuration.labels);
    validate_scatters_configuration([...where, "borders"], configuration.borders);
    validate_scatters_configuration([...where, "edges"], configuration.edges);
    validate_bands_configuration([...where, "vertical_bands"], configuration.vertical_bands, configuration.x_axis);
    validate_bands_configuration([...where, "horizontal_bands"], configuration.horizontal_bands, configuration.y_axis);
    validate_bands_configuration([...where, "diagonal_bands"], configuration.diagonal_bands, configuration.x_axis);

    const edges_palette = configuration.edges.colors.palette;
    if (edges_palette?.kind === "ContinuousPalette" || edges_palette?.kind === "NamedPalette") {
        const palette_where = [...where, "edges", "colors", "palette"];
        throw new InvalidGraphError(
            palette_where,
            `continuous colors for ${location(palette_where)} are not implemented`,
        );
    }

    validate_configured_matching_scales(where, configuration);
}

// Validate the configuration of a line graph or a lines graph. The size and color of the points require showing them.
// Diagonal bands and the same scale require matching scales of the axes. Stacking the lines can't be combined with a
// log Y axis.
function validate_line_graph_configuration(
    where: Where,
    configuration: LineGraphConfiguration | LinesGraphConfiguration,
): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_axis_configuration([...where, "x_axis"], configuration.x_axis);
    validate_axis_fields(where, configuration, "x_axis", SCATTERS_AXIS_FACTS);
    validate_axis_configuration([...where, "y_axis"], configuration.y_axis);
    validate_axis_fields(where, configuration, "y_axis", SCATTERS_AXIS_FACTS);
    validate_line_configuration([...where, "line"], configuration.line);
    if (configuration.kind === "LinesGraphConfiguration") {
        validate_legend_configuration([...where, "legend"], configuration.legend);
    }
    validate_is_above([...where, "points_size"], configuration.points_size, 0, "float32");
    validate_is_color([...where, "points_color"], configuration.points_color);
    validate_bands_configuration([...where, "vertical_bands"], configuration.vertical_bands, configuration.x_axis);
    validate_bands_configuration([...where, "horizontal_bands"], configuration.horizontal_bands, configuration.y_axis);
    validate_bands_configuration([...where, "diagonal_bands"], configuration.diagonal_bands, configuration.x_axis);

    if (!configuration.show_points) {
        for (const field of ["points_size", "points_color"] as const) {
            if (configuration[field] !== null) {
                const field_where = [...where, field];
                throw new InvalidGraphError(
                    field_where,
                    `can't specify ${location(field_where)} w/o ${location([...where, "show_points"])}`,
                );
            }
        }
    }

    validate_configured_matching_scales(where, configuration);

    if (
        configuration.kind === "LinesGraphConfiguration" &&
        configuration.y_axis.scale.log_base !== null &&
        configuration.stacking !== null
    ) {
        const stacking_where = [...where, "stacking"];
        throw new InvalidGraphError(
            stacking_where,
            `can't specify both ${location(stacking_where)} and ${location([...where, "y_axis", "scale", "log_base"])}`,
        );
    }
}

// Validate that the axes of the configuration (`where`) of a scatter graph have matching scales, if its diagonal bands
// or its same scale require them.
function validate_configured_matching_scales(where: Where, configuration: ScattersGraphConfiguration): void {
    const diagonal_bands = configuration.diagonal_bands;
    if (
        diagonal_bands.low.offset !== null ||
        diagonal_bands.middle.offset !== null ||
        diagonal_bands.high.offset !== null
    ) {
        validate_matching_scales(where, "diagonal bands require", configuration.x_axis, configuration.y_axis);
    }

    if (configuration.same_scale) {
        validate_matching_scales(where, "same_scale requires", configuration.x_axis, configuration.y_axis);
    }
}

// Validate that the axes (of the configuration `where`) have the same `log_base` and `percent`, which a `feature` (e.g.
// "diagonal bands require") needs.
function validate_matching_scales(
    where: Where,
    feature: string,
    x_axis: AxisConfiguration,
    y_axis: AxisConfiguration,
): void {
    for (const field of ["log_base", "percent"] as const) {
        if (x_axis.scale[field] !== y_axis.scale[field]) {
            throw new InvalidGraphError(
                [...where, "x_axis", "scale", field],
                `${feature} ${location(where)}.(x_axis.scale.${field} == y_axis.scale.${field})`,
            );
        }
    }
}

// Validate the data of a points graph. The coordinates are required, numeric and finite. Every per-point and per-edge
// vector has an entry per point or edge. Labels require names, and edges connect points which exist.
function validate_points_graph_data(where: Where, data: PointsGraphData): void {
    const x_where = [...where, "x", "vector"];
    const y_where = [...where, "y", "vector"];
    const xs = validate_numeric_values(x_where, data.x.vector, true);
    validate_numeric_values(y_where, data.y.vector, true);
    for (const part of ["points", "borders", "edges"] as const) {
        validate_numeric_values([...where, part, "sizes", "vector"], data[part].sizes.vector, false);
    }

    validate_vector_is_not_empty(x_where, xs);
    const n_points = xs.length;
    validate_vector_length(y_where, data.y.vector, x_where, n_points);

    const points = data.points;
    const points_where = [...where, "points"];
    const points_entities_where = [...points_where, "entities"];
    validate_vector_is_finite([...points_where, "colors", "vector"], points.colors.vector);
    validate_vector_length([...points_where, "colors", "vector"], points.colors.vector, x_where, n_points);
    validate_vector_length([...points_where, "sizes", "vector"], points.sizes.vector, x_where, n_points);
    validate_hover_lines_length(points_entities_where, points.entities.hover_lines, x_where, n_points);
    validate_hover_formats(points_entities_where, points.entities.hover_lines);
    validate_vector_length([...points_entities_where, "mask"], points.entities.mask, x_where, n_points);
    validate_mask_is_not_empty([...points_entities_where, "mask"], points.entities.mask);
    validate_entities_order(points_entities_where, points.entities, x_where, n_points, { is_ordered: true });
    const label_directions_where = [...points_where, "label_directions"];
    const label_directions = points.label_directions;
    validate_vector_length(label_directions_where, label_directions, x_where, n_points);
    if (
        label_directions !== null &&
        points.entities.names === null &&
        label_directions.some((direction) => direction !== null)
    ) {
        throw new InvalidGraphError(
            label_directions_where,
            `can't specify ${location(label_directions_where)}\n` +
                `w/o ${location([...points_entities_where, "names"])}`,
        );
    }

    const borders = data.borders;
    const borders_where = [...where, "borders"];
    validate_vector_is_finite([...borders_where, "colors", "vector"], borders.colors.vector);
    validate_vector_length([...borders_where, "colors", "vector"], borders.colors.vector, x_where, n_points);
    validate_vector_length([...borders_where, "sizes", "vector"], borders.sizes.vector, x_where, n_points);
    validate_vector_length([...borders_where, "mask"], borders.mask, x_where, n_points);

    const edges = data.edges;
    const edges_where = [...where, "edges"];
    const edges_entities_where = [...edges_where, "entities"];
    const edge_points_where = [...edges_where, "points"];
    const n_edges = edges.points?.length ?? 0;
    validate_vector_length([...edges_where, "colors", "vector"], edges.colors.vector, edge_points_where, n_edges);
    validate_vector_length([...edges_where, "sizes", "vector"], edges.sizes.vector, edge_points_where, n_edges);
    validate_vector_length([...edges_where, "styles"], edges.styles, edge_points_where, n_edges);
    validate_hover_lines_length(edges_entities_where, edges.entities.hover_lines, edge_points_where, n_edges);
    validate_hover_formats(edges_entities_where, edges.entities.hover_lines);
    validate_vector_length([...edges_entities_where, "mask"], edges.entities.mask, edge_points_where, n_edges);
    validate_entities_order(edges_entities_where, edges.entities, edge_points_where, n_edges, { is_ordered: true });

    const edges_colors = edges.colors.vector;
    if (edges_colors !== null && !is_string_vector(edges_colors)) {
        const colors_where = [...edges_where, "colors", "vector"];
        throw new InvalidGraphError(
            colors_where,
            `continuous colors for ${location(colors_where)} are not implemented`,
        );
    }

    validate_vector_entries(edge_points_where, edges.points, edges.entities.mask, (edge, edge_where) => {
        for (const [field, point_index] of [
            ["source", edge.source],
            ["target", edge.target],
        ] as const) {
            validate_is_at_most([...edge_where, field], point_index, n_points - 1, "integer");
        }
    });

    validate_selection([...where, "selection"], data.selection);
}

// Validate the data of a line graph, or of one line of a lines graph. The coordinates are required, numeric and finite.
// The hovers and the mask of the points have an entry per point. The points have no order, since they are connected in
// the order of their data. Only a hidden line (of a lines graph) may hide all its points. The colors of a line of a
// lines graph are Plotly colors.
function validate_line_data(where: Where, data: LineGraphData | LineData): void {
    const x_where = [...where, "x", "vector"];
    const y_where = [...where, "y", "vector"];
    const xs = validate_numeric_values(x_where, data.x.vector, true);
    validate_numeric_values(y_where, data.y.vector, true);

    validate_vector_is_not_empty(x_where, xs);
    const n_points = xs.length;
    validate_vector_length(y_where, data.y.vector, x_where, n_points);

    const points_where = [...where, "points"];
    validate_hover_lines_length(points_where, data.points.hover_lines, x_where, n_points);
    validate_hover_formats(points_where, data.points.hover_lines);
    validate_vector_length([...points_where, "mask"], data.points.mask, x_where, n_points);
    if (data.kind === "LineGraphData" || data.is_shown) {
        validate_mask_is_not_empty([...points_where, "mask"], data.points.mask);
    }
    validate_entities_order(points_where, data.points, x_where, n_points, { is_ordered: false });

    if (data.kind === "LineData") {
        validate_is_color([...where, "color"], data.color);
        validate_is_color([...where, "points_color"], data.points_color);
    }
}

// Validate the data of a lines graph. There are some lines, some of which are shown. The order (if any) has an entry
// per line. The lines which give a title of their X (or Y) values give the same one.
function validate_lines_graph_data(where: Where, data: LinesGraphData): void {
    const lines_where = [...where, "lines"];
    validate_vector_is_not_empty(lines_where, data.lines);
    validate_vector_length([...where, "order"], data.order, lines_where, data.lines.length);
    validate_order_is_permutation([...where, "order"], data.order);

    validate_vector_entries(lines_where, data.lines, null, (line, line_where) => {
        validate_line_data(line_where, line);
    });
    validate_some_are_shown(lines_where, data.lines);

    shared_values_title(
        lines_where,
        "x",
        data.lines.map((line) => line.x),
    );
    shared_values_title(
        lines_where,
        "y",
        data.lines.map((line) => line.y),
    );
}

// Validate a selection: a box or a polygon (not both), with finite coordinates, a box's limits in order, and a polygon
// of at least three vertices.
function validate_selection(where: Where, selection: SelectionData): void {
    const box_where = [...where, "box"];
    const polygon_where = [...where, "polygon"];
    const box = selection.box;
    const polygon = selection.polygon;

    if (box !== null && polygon !== null) {
        throw new InvalidGraphError(
            box_where,
            `can't specify both ${location(box_where)}\nand ${location(polygon_where)}`,
        );
    }

    if (box !== null) {
        for (const [field, value] of [
            ["x0", box.x0],
            ["x1", box.x1],
            ["y0", box.y0],
            ["y1", box.y1],
        ] as const) {
            validate_is_finite([...box_where, field], value, "float32");
        }
        for (const [low_field, high_field] of [
            ["x0", "x1"],
            ["y0", "y1"],
        ] as const) {
            if (box[low_field] > box[high_field]) {
                const low_where = [...box_where, low_field];
                throw new InvalidGraphError(
                    low_where,
                    `range low limit ${location(low_where)}: ${number_text(box[low_field], "float32")}\n` +
                        `is above high limit ${location([...box_where, high_field])}: ` +
                        number_text(box[high_field], "float32"),
                );
            }
        }
    }

    if (polygon !== null) {
        if (polygon.length < 3) {
            throw new InvalidGraphError(
                polygon_where,
                `too few vertices in ${location(polygon_where)}: ${String(polygon.length)}\nis not at least: 3`,
            );
        }
        polygon.forEach((vertex, index) => {
            validate_is_finite([...polygon_where, index], vertex.x, "float32");
            validate_is_finite([...polygon_where, index], vertex.y, "float32");
        });
    }
}

// Validate the combination of the data and the configuration of a points graph.
function validate_points_graph(graph: PointsGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;

    validate_scatters_graph_coordinates(graph);

    validate_colors(
        ["data", "points", "colors", "vector"],
        data.points.colors.vector,
        ["configuration", "points", "colors"],
        configuration.points.colors,
        data.points.entities.mask,
    );
    validate_colors(
        ["data", "borders", "colors", "vector"],
        data.borders.colors.vector,
        ["configuration", "borders", "colors"],
        configuration.borders.colors,
        data.borders.mask,
    );
    validate_colors(
        ["data", "edges", "colors", "vector"],
        data.edges.colors.vector,
        ["configuration", "edges", "colors"],
        configuration.edges.colors,
        data.edges.entities.mask,
    );

    for (const part of ["points", "borders", "edges"] as const) {
        validate_sizes(
            ["data", part, "sizes", "vector"],
            numeric_values(data[part].sizes),
            ["configuration", part, "sizes"],
            configuration[part].sizes,
        );
        if (configuration[part].sizes.legend.show && data[part].sizes.vector === null) {
            const sizes_where = ["data", part, "sizes", "vector"];
            throw new InvalidGraphError(
                sizes_where,
                `must specify ${location(sizes_where)}\n` +
                    `for ${location(["configuration", part, "sizes", "legend", "show"])}`,
            );
        }
    }

    validate_scatters_graph_bands(graph);
    validate_graph_selection(graph);
}

// Validate the combination of the data and the configuration of a line graph.
function validate_line_graph(graph: LineGraph): void {
    validate_scatters_graph_coordinates(graph);
    validate_scatters_graph_bands(graph);
}

// Validate the combination of the data and the configuration of a lines graph. Along a log scale axis, the coordinates
// plus the axis' log regularization must be above zero. The Xs of each stacked line can't decrease (a repeated X is a
// step). Stacking fractions requires non-negative (scaled) Y values. Stacking inserts points into the lines, so their
// points can't have hovers of their own. A shown legend requires the name of each shown line.
function validate_lines_graph(graph: LinesGraph): void {
    const configuration = graph.configuration;
    const lines = graph.data.lines;
    lines.forEach((line, line_index) => {
        const line_where = ["data", "lines", line_index];
        const xs_where = [...line_where, "x", "vector"];
        // The coordinates were validated to be numeric.
        const xs = numeric_values(line.x) as NumberArray;
        validate_values(xs_where, xs, ["configuration", "x_axis"], configuration.x_axis);

        if (configuration.stacking !== null) {
            for (let x_index = 1; x_index < xs.length; x_index += 1) {
                const x_value = xs[x_index] as number;
                const previous_x_value = xs[x_index - 1] as number;
                if (x_value < previous_x_value) {
                    const x_where = [...xs_where, x_index];
                    const type = vector_number_type(xs);
                    throw new InvalidGraphError(
                        x_where,
                        `too low ${location(x_where)}: ${number_text(x_value, type)}\n` +
                            `is not at least ${location([...xs_where, x_index - 1])}: ` +
                            `${number_text(previous_x_value, type)}\n` +
                            `when using ${location(["configuration", "stacking"])}: ${configuration.stacking}`,
                    );
                }
            }
        }

        const ys_where = [...line_where, "y", "vector"];
        const ys = numeric_values(line.y) as NumberArray;
        validate_values(ys_where, ys, ["configuration", "y_axis"], configuration.y_axis);

        if (configuration.stacking === "StackFractions") {
            validate_vector_entries(ys_where, ys, null, (y_value, y_where) => {
                const scaled_value = scale_axis_value(configuration.y_axis.scale, y_value);
                if (scaled_value < 0) {
                    throw new InvalidGraphError(
                        y_where,
                        `too low scaled ${location(y_where)}: ${number_text(scaled_value, "float64")}\n` +
                            "is not at least: 0\n" +
                            `when using ${location(["configuration", "stacking"])}: StackFractions`,
                    );
                }
            });
        }

        if (configuration.stacking !== null && entities_hover(line.points, null) !== null) {
            const points_where = [...line_where, "points"];
            throw new InvalidGraphError(
                [...points_where, "names"],
                `can't specify both ${location(points_where)}.(names,hover_lines)\n` +
                    `and ${location(["configuration", "stacking"])}`,
            );
        }
    });

    validate_scatters_graph_bands(graph);

    if (configuration.legend.show) {
        lines.forEach((line, line_index) => {
            if (line.is_shown && line.name === null) {
                const name_where = ["data", "lines", line_index, "name"];
                throw new InvalidGraphError(
                    name_where,
                    `must specify ${location(name_where)} for ${location(["configuration", "legend", "show"])}`,
                );
            }
        });
    }
}

// Along a log scale axis, the coordinates of a points graph or a line graph plus the axis' log regularization must be
// above zero.
function validate_scatters_graph_coordinates(graph: PointsGraph | LineGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;
    validate_values(["data", "x", "vector"], numeric_values(data.x), ["configuration", "x_axis"], configuration.x_axis);
    validate_values(["data", "y", "vector"], numeric_values(data.y), ["configuration", "y_axis"], configuration.y_axis);
}

// Validate the combination of the bands' data and configuration of a scatter graph. Diagonal bands, from either,
// require matching scales of the axes.
function validate_scatters_graph_bands(graph: ScattersGraph): void {
    const data = graph.data;
    const configuration = graph.configuration;
    const bands = configuration.diagonal_bands;
    const bands_data = data.diagonal_bands;
    if (
        bands.low.offset !== null ||
        bands.middle.offset !== null ||
        bands.high.offset !== null ||
        bands_data.low_offset !== null ||
        bands_data.middle_offset !== null ||
        bands_data.high_offset !== null
    ) {
        validate_matching_scales(
            ["configuration"],
            "diagonal bands require",
            configuration.x_axis,
            configuration.y_axis,
        );
    }

    validate_graph_bands("vertical_bands", configuration.vertical_bands, data.vertical_bands, configuration.x_axis);
    validate_graph_bands(
        "horizontal_bands",
        configuration.horizontal_bands,
        data.horizontal_bands,
        configuration.y_axis,
    );
    validate_graph_bands("diagonal_bands", configuration.diagonal_bands, data.diagonal_bands, configuration.x_axis);
}

// Along a log scale axis, the coordinates of the selection plus the axis' log regularization must be above zero, as
// the points' coordinates must.
function validate_graph_selection(graph: PointsGraph): void {
    const selection = graph.data.selection;
    const x_axis = [["configuration", "x_axis"], graph.configuration.x_axis.scale] as const;
    const y_axis = [["configuration", "y_axis"], graph.configuration.y_axis.scale] as const;
    const selection_where = ["data", "selection"];

    const box = selection.box;
    if (box !== null) {
        for (const [field, value, [axis_where, scale]] of [
            ["x0", box.x0, x_axis],
            ["x1", box.x1, x_axis],
            ["y0", box.y0, y_axis],
            ["y1", box.y1, y_axis],
        ] as const) {
            validate_selection_coordinate([...selection_where, "box", field], value, axis_where, scale);
        }
    }

    selection.polygon?.forEach((vertex, index) => {
        validate_selection_coordinate([...selection_where, "polygon", index, "x"], vertex.x, ...x_axis);
        validate_selection_coordinate([...selection_where, "polygon", index, "y"], vertex.y, ...y_axis);
    });
}

// Along a log scale axis, a coordinate plus the axis' log regularization must be above zero.
function validate_selection_coordinate(
    where: Where,
    value: number,
    axis_where: Where,
    scale: ScaleConfiguration,
): void {
    if (scale.log_base !== null) {
        validate_has_log(where, value, [...axis_where, "scale"], scale.log_regularization, "float32");
    }
}

/**
 * A placement of the labels of the points of a points graph (see `place_point_labels`), for the size in pixels of the
 * data area and the (scaled) ranges of its axes in the layout.
 */
export interface PlacedPointLabels {
    /** The width of the data area, in pixels. */
    readonly plot_width: number;
    /** The height of the data area, in pixels. */
    readonly plot_height: number;
    /** The (scaled) range of the x axis in the layout (with the `same_scale`, before Plotly lengthens it). */
    readonly xs_range: Range;
    /** The (scaled) range of the y axis in the layout (with the `same_scale`, before Plotly lengthens it). */
    readonly ys_range: Range;
    /** The horizontal offset in pixels of each label's center from its point. */
    readonly ax_per_label: readonly number[];
    /** The vertical offset in pixels (down) of each label's center from its point. */
    readonly ay_per_label: readonly number[];
}

/** A function which places the labels of points (as `place_point_labels` does). */
export type PointLabelsPlacer = (inputs: PointLabelsPlacementInputs) => readonly [number[], number[]];

/**
 * The line of an axis of a scatter graph which is drawn across the plot (at a `MinimumPosition`, a `ZeroPosition` or a
 * `ValuePosition`, see `axis_line_place`): the other axis (e.g. `yaxis` for the line of the `xaxis`), and the (scaled)
 * value of the other axis at which the line is.
 */
export interface AxisLine {
    /** The other axis. */
    readonly other_axis: "xaxis" | "yaxis";
    /** The (scaled) value of the other axis at which the line is. */
    readonly value: number;
}

/** The labels of the points of a points graph, when its axes may show other ranges than those of its figure. */
export interface PointLabels {
    /** The function which places the labels. By default, `place_point_labels`. The tests count its calls. */
    readonly place?: PointLabelsPlacer;
    /**
     * The (scaled) ranges which the x and the y axes show, to place the labels for. A `null` one is the range of the
     * figure's axis. Each goes from the left (or the bottom) of the plot area to its right (or its top). An axis which
     * the user reversed has a `minimum` above its `maximum`.
     */
    shown_ranges: readonly [Range | null, Range | null];
    /**
     * The last placement of the labels. The figure reuses it if it is for the same size of the data area and the same
     * ranges, and else places the labels again and sets it.
     */
    placed: PlacedPointLabels | null;
    /** Gets the (0-based) index of the trace of each label's point, by the (0-based) index of its annotation. */
    readonly trace_per_label_annotation: Map<number, number>;
}

/**
 * Whether two (scaled) ranges are the same.
 *
 * @param range One range.
 * @param other_range The other range.
 * @returns Whether they are the same.
 */
export function are_same_ranges(range: Range, other_range: Range): boolean {
    return range.minimum === other_range.minimum && range.maximum === other_range.maximum;
}

/**
 * The Plotly figure of a scatter graph, after validating it, with its sizes (see `graph_to_figure`).
 *
 * @param graph The graph.
 * @param free_size The size of the figure along the dimensions which its configuration leaves free, if any.
 * @param labels If given, the labels of the points of a points graph: the ranges to place them for, their last
 * placement, and the trace of each.
 * @param hover_per_trace Gets the hover of each trace with hovers, by the trace's (0-based) index.
 * @param axis_lines If given, gets the line of each axis which is drawn across the plot, by the axis (e.g. `xaxis`).
 * @returns The figure, with its sizes.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function scatters_graph_to_figure(
    graph: ScattersGraph,
    free_size: PixelSize | null,
    labels: PointLabels | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null = null,
): LaidOutFigure {
    validate_scatters_graph(graph);
    if (graph instanceof PointsGraph) {
        return points_graph_to_figure(graph, free_size, labels, hover_per_trace, axis_lines);
    } else if (graph instanceof LineGraph) {
        return line_graph_to_figure(graph, free_size, hover_per_trace, axis_lines);
    } else {
        return lines_graph_to_figure(graph, free_size, hover_per_trace, axis_lines);
    }
}

// The Plotly figure of a valid points graph, with its sizes (see `graph_to_figure`). The `labels` (if any) give the
// ranges to place the labels of the points for, and their last placement, and get their placement and the trace of
// each. The `hover_per_trace` gets the hover of each trace with hovers. The `axis_lines` (if any) get the line of each
// axis which is drawn across the plot.
function points_graph_to_figure(
    graph: PointsGraph,
    free_size: PixelSize | null,
    labels: PointLabels | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const points = data.points;
    // The coordinates were validated to be numeric.
    const scaled_points_xs = scaled_data(
        configuration.x_axis,
        numeric_values(data.x) as NumberArray,
        points.entities.mask,
    );
    const scaled_points_ys = scaled_data(
        configuration.y_axis,
        numeric_values(data.y) as NumberArray,
        points.entities.mask,
    );

    const next_colors_scale_index = { value: 1 };
    const configured_points = configured_scatters(configuration.points, {
        legend_group: "Points",
        colors_title: points.colors.title ?? configuration.points.colors.title,
        colors_values: configuration.points.colors.by_density
            ? density_per_point(scaled_points_xs.values, scaled_points_ys.values, points.entities.mask)
            : points.colors.vector,
        next_colors_scale_index,
        sizes_title: points.sizes.title ?? configuration.points.sizes.title,
        size_values: numeric_values(points.sizes),
        mask: points.entities.mask,
        order: points.entities.order,
        is_unsized_middle: true,
    });

    const borders = data.borders;
    const are_borders_drawn =
        (borders.colors.vector !== null ||
            borders.sizes.vector !== null ||
            borders.mask !== null ||
            configuration.borders.colors.fixed !== null ||
            configuration.borders.sizes.fixed !== null) &&
        is_any_entry_shown(borders.mask);
    const configured_borders = are_borders_drawn
        ? configured_scatters(configuration.borders, {
              legend_group: "Borders",
              colors_title: borders.colors.title ?? configuration.borders.colors.title,
              colors_values: borders.colors.vector,
              next_colors_scale_index,
              sizes_title: borders.sizes.title ?? configuration.borders.sizes.title,
              size_values: numeric_values(borders.sizes),
              mask: borders.mask,
              order: points.entities.order,
              is_unsized_middle: false,
          })
        : null;

    const point_hover = entities_hover(points.entities, configuration.points_title);

    if (configured_borders !== null) {
        add_pixel_sizes(configured_points, configured_borders);
    }

    const edges = data.edges;
    const edges_points = edges.points;
    const configured_edges =
        edges_points !== null && is_any_entry_shown(edges.entities.mask)
            ? configured_scatters(configuration.edges, {
                  legend_group: "Edges",
                  colors_title: edges.colors.title ?? configuration.edges.colors.title,
                  colors_values: edges.colors.vector,
                  next_colors_scale_index,
                  sizes_title: edges.sizes.title ?? configuration.edges.sizes.title,
                  size_values: numeric_values(edges.sizes),
                  mask: edges.entities.mask,
                  order: edges.entities.order,
                  is_unsized_middle: false,
              })
            : null;

    // The points, the borders and the edges which are drawn.
    const all_configured = [configured_points, configured_borders, configured_edges].filter(
        (configured) => configured !== null,
    );

    // Each categorical colors legend is a Plotly legend of its own.
    let n_legends = 0;
    for (const configured of all_configured) {
        if (configured.is_shown_in_legend) {
            n_legends += 1;
            configured.legend = plotly_legend(n_legends);
        }
    }

    const traces: PlotlyObject[] = [];
    const n_empty_value_traces = { value: 0 };
    if (edges_points !== null && configured_edges !== null && !configuration.edges_over_points) {
        push_edge_traces(traces, {
            graph,
            edges_points,
            scaled_points_xs,
            scaled_points_ys,
            configured_edges,
            n_empty_value_traces,
        });
    }

    if (configured_borders !== null) {
        push_points_traces(traces, {
            scaled_points_xs,
            scaled_points_ys,
            configured_points: configured_borders,
            point_hover,
            hover_per_trace,
            color_per_point: null,
            trace_per_point: null,
            n_empty_value_traces,
        });
    }

    // The color and the trace of each point are needed only for its label.
    const has_labels = points.label_directions?.some((direction) => direction !== null) ?? false;
    const n_points = scaled_points_xs.values.length;
    const color_per_point = has_labels ? new Array<string | null>(n_points).fill(null) : null;
    const trace_per_point = has_labels ? new Array<number>(n_points).fill(-1) : null;
    push_points_traces(traces, {
        scaled_points_xs,
        scaled_points_ys,
        configured_points,
        point_hover,
        hover_per_trace,
        color_per_point,
        trace_per_point,
        n_empty_value_traces,
    });

    if (edges_points !== null && configured_edges !== null && configuration.edges_over_points) {
        push_edge_traces(traces, {
            graph,
            edges_points,
            scaled_points_xs,
            scaled_points_ys,
            configured_edges,
            n_empty_value_traces,
        });
    }

    const shapes: PlotlyObject[] = [];
    push_vertical_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_points_xs.range,
        data.vertical_bands,
        configuration.vertical_bands,
    );
    push_horizontal_bands_shapes(
        shapes,
        configuration.y_axis,
        scaled_points_ys.range,
        data.horizontal_bands,
        configuration.horizontal_bands,
    );
    push_diagonal_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_points_xs.range,
        scaled_points_ys.range,
        data.diagonal_bands,
        configuration.diagonal_bands,
    );

    const markers = points_markers({
        scaled_points_xs,
        scaled_points_ys,
        configured_points,
        configured_borders,
    });
    const marker_radius = largest_radius(markers.radii);
    // The traces of the legends of sizes, which each pass of the layout makes anew; the last pass is the final one.
    const sizes_legends_traces: PlotlyObject[] = [];
    // The plot's size in the last pass of the layout, which is the final one.
    const final_plot_size: { value: Size | null } = { value: null };
    const sizing = scatters_data_sizing(configuration);
    const [layout, sizes] = finalize_layout(configuration.figure, sizing, free_size, (size, plot_size) => {
        final_plot_size.value = plot_size;
        const sides_content = new SidesContent(least_plot_pixel_size(sizing), plot_size);
        const layout = scatters_layout(graph, {
            size,
            scaled_xs_range: scaled_points_xs.range,
            scaled_ys_range: scaled_points_ys.range,
            shapes,
            has_legend: n_legends > 0,
            has_hovers: point_hover !== null,
            sides_content,
            marker_radius,
            axis_lines,
        });

        set_layout_selection(layout, graph);

        // The side panel holds the categorical legends, then the color scales, then the legends of sizes.
        const side_panel_items: SidePanelItem[] = [];
        let legend_index = 0;
        for (const configured of all_configured) {
            if (configured.legend !== null) {
                legend_index += 1;
                const colors = configured.colors;
                set_layout_legend(layout, legend_index, colors.colors_title, "traces");
                side_panel_items.push(
                    ...legend_side_panel_items({
                        legend: configured.legend,
                        labels: configured.legend_labels,
                        title: colors.colors_title,
                        legend_configuration: colors.colors_configuration.legend,
                        default_order: CATEGORICAL_LEGEND_ORDER,
                        sides_content,
                        font_family: configuration.figure.font_family,
                    }),
                );
            }
        }

        for (const configured of all_configured) {
            const colors = configured.colors;
            if (colors.colors_scale_index !== null) {
                set_layout_colorscale({
                    layout,
                    colors_scale_index: colors.colors_scale_index,
                    colors_configuration: colors.colors_configuration,
                    scaled_colors_palette: colors.scaled_colors_palette,
                    // Numeric colors have a range.
                    range: colors.final_colors_range as Range,
                    title: colors.colors_title,
                    is_scale_shown: colors.is_scale_shown,
                    side_panel_items,
                    sides_content,
                    font_family: configuration.figure.font_family,
                });
            }
        }

        // Each legend of sizes is a Plotly legend of its own, after the categorical ones.
        sizes_legends_traces.length = 0;
        const reference_pixel_size = configured_points.pixel_size ?? configuration.points.sizes.smallest;
        for (const [kind, configured, sizes_configuration] of [
            ["points", configured_points, configuration.points.sizes],
            ["borders", configured_borders, configuration.borders.sizes],
            ["edges", configured_edges, configuration.edges.sizes],
        ] as const) {
            const entries = configured?.sizes_legend_entries ?? null;
            if (configured !== null && entries !== null) {
                legend_index += 1;
                push_sizes_legend(layout, sizes_legends_traces, {
                    entries,
                    title: configured.sizes_title,
                    kind,
                    reference_pixel_size,
                    legend_index,
                });
                side_panel_items.push(
                    ...legend_side_panel_items({
                        legend: plotly_legend(legend_index),
                        labels: entries.map((entry) => entry.label),
                        title: configured.sizes_title,
                        legend_configuration: sizes_configuration.legend,
                        default_order: SIZES_LEGEND_ORDER,
                        sides_content,
                        font_family: configuration.figure.font_family,
                    }),
                );
            }
        }

        place_side_panel(layout, configuration.figure, side_panel_items, { sides_content });
        set_layout_margins(layout, configuration.figure, sides_content);
        fit_same_scale_domains(layout, configuration, { plot_size, free_size });
        return layout;
    });

    // The labels don't affect the margins, so they are placed once, in the final plot area.
    if (color_per_point !== null) {
        // The layout is built at least once.
        const plot_size = final_plot_size.value as Size;
        const [figure_xs_range, figure_ys_range] = shown_ranges(
            configuration,
            scaled_points_xs.range,
            scaled_points_ys.range,
            plot_size,
            marker_radius,
        );
        const shown_xs_range = labels?.shown_ranges[0] ?? figure_xs_range;
        const shown_ys_range = labels?.shown_ranges[1] ?? figure_ys_range;
        const [label_indices, placement_inputs] = point_labels_inputs(graph, {
            scaled_points_xs,
            scaled_points_ys,
            shown_xs_range,
            shown_ys_range,
            configured_points,
            configured_borders,
            markers,
            layout,
            plot_size,
        });
        const placed = placed_point_labels(placement_inputs, {
            xs_range: shown_xs_range,
            ys_range: shown_ys_range,
            last_placed: labels?.placed ?? null,
            place: labels?.place ?? place_point_labels,
        });
        const { ax_per_label, ay_per_label } = placed;
        const first_label_annotation = layout.annotations?.length ?? 0;
        if (labels !== null) {
            labels.placed = placed;
            label_indices.forEach((point_index, label_index) => {
                // Labeled points have traces.
                const trace_index = (trace_per_point as readonly number[])[point_index] as number;
                labels.trace_per_label_annotation.set(first_label_annotation + label_index, trace_index);
            });
        }
        push_point_labels_annotations(layout, graph, {
            scaled_points_xs,
            scaled_points_ys,
            label_indices,
            standoff_per_label: placement_inputs.standoff_per_label,
            ax_per_label,
            ay_per_label,
            color_per_label: point_label_colors(configured_points, color_per_point, label_indices),
            // Labeled points have names, so they have hovers.
            point_hover: point_hover as EntityHover,
        });
    }

    set_used_data(sizes, layout);
    return {
        figure: plotly_figure([...traces, ...sizes_legends_traces], layout),
        sizes,
        uirevision_range_per_axis: uirevision_range_per_axis(
            configuration,
            scaled_points_xs.range,
            scaled_points_ys.range,
        ),
    };
}

// The color of the symbols in the legend of sizes. It is neutral, since the sizes don't depend on the colors.
const SIZES_LEGEND_COLOR = "grey";

// The largest symbol, symbol outline and line which a Plotly legend draws, in pixels (hard-coded in plotly.js).
const PLOTLY_LEGEND_LARGEST_SYMBOL = 16;
const PLOTLY_LEGEND_WIDEST_OUTLINE = 5;
const PLOTLY_LEGEND_WIDEST_LINE = 10;

// Push the traces and set the Plotly legend (the `legend_index` one) of the legend of sizes of points, borders or edges
// (the `kind`), with its `entries` and `title` (if any). Each entry is a trace which is only shown in the legend, whose
// `uid` is of the `kind` and the entry's label. A point larger than the largest Plotly legend symbol is drawn as that
// symbol with an outline of its color. A border is shown as a ring around a point of the `reference_pixel_size`, the
// same way the borders are drawn: a white symbol with a grey outline. An edge is shown as a line of its width. Sizes
// beyond what a Plotly legend draws are shown at its limits.
function push_sizes_legend(
    layout: PlotlyLayout,
    traces: PlotlyObject[],
    options: {
        readonly entries: readonly SizesLegendEntry[];
        readonly title: string | null;
        readonly kind: "points" | "borders" | "edges";
        readonly reference_pixel_size: number;
        readonly legend_index: number;
    },
): void {
    const { entries, title, kind, reference_pixel_size, legend_index } = options;
    const legend = plotly_legend(legend_index);

    // The entries are in increasing order of size, so they are pushed in reverse, for the largest to be at the top.
    for (const entry of [...entries].reverse()) {
        let marker: PlotlyObject | null = null;
        let line: PlotlyObject | null = null;
        switch (kind) {
            case "points":
                marker = {
                    size: Math.min(entry.pixel_size, PLOTLY_LEGEND_LARGEST_SYMBOL),
                    color: SIZES_LEGEND_COLOR,
                    line: {
                        width: Math.min(
                            Math.max(entry.pixel_size - PLOTLY_LEGEND_LARGEST_SYMBOL, 0),
                            PLOTLY_LEGEND_WIDEST_OUTLINE,
                        ),
                        color: SIZES_LEGEND_COLOR,
                    },
                };
                break;
            case "borders":
                // The outline is centered on the symbol's edge, so a ring of the border's width around the point is a
                // symbol half a border larger than the point, with an outline half a border wide.
                marker = {
                    size: Math.min(reference_pixel_size + entry.pixel_size / 2, PLOTLY_LEGEND_LARGEST_SYMBOL),
                    color: "white",
                    line: {
                        width: Math.min(entry.pixel_size / 2, PLOTLY_LEGEND_WIDEST_OUTLINE),
                        color: SIZES_LEGEND_COLOR,
                    },
                };
                break;
            case "edges":
                line = { width: Math.min(entry.pixel_size, PLOTLY_LEGEND_WIDEST_LINE), color: SIZES_LEGEND_COLOR };
                break;
        }
        traces.push({
            type: "scatter",
            uid: trace_uid("Sizes legend", kind, entry.label),
            mode: kind === "edges" ? "lines" : "markers",
            marker,
            line,
            // A single missing point draws nothing, but makes Plotly show the trace in the legend.
            x: [MISSING_VALUE],
            y: [MISSING_VALUE],
            name: entry.label,
            legend,
            showlegend: true,
            hoverinfo: "skip",
        });
    }

    set_layout_legend(layout, legend_index, title, "symbols");
    const plotly_legend_layout = layout[legend] as PlotlyObject;
    plotly_legend_layout.itemsizing = "trace";
    layout.showlegend = true;
}

// Add the sizes of the points to the sizes of their borders, which are drawn under them, so they stick out by their
// own size.
function add_pixel_sizes(configured_points: ConfiguredScatters, configured_borders: ConfiguredScatters): void {
    const points_pixel_size = configured_points.pixel_size;
    const borders_pixel_size = configured_borders.pixel_size;
    if (points_pixel_size !== null && borders_pixel_size !== null) {
        configured_borders.pixel_size = borders_pixel_size + points_pixel_size;
        return;
    }
    // Without a pixel size, there is one per point.
    const per_point_pixel_sizes = configured_points.pixel_sizes ?? configured_borders.pixel_sizes;
    configured_borders.pixel_sizes = Array.from(
        per_point_pixel_sizes as number[],
        (_pixel_size, index) =>
            configured_pixel_size(configured_borders, index) + configured_pixel_size(configured_points, index),
    );
    configured_borders.pixel_size = null;
}

// Push the traces of the edges between the `edges_points`, in their order (if any). Each edge is a line between its
// points, of its own width, color and style. Plotly lines have no outline, so an outline is a wider solid line drawn
// just before its edge. The `uid` of a trace is of its edge (by its index) and whether it is the outline. The edges of
// a category are shown in the legend by their first edge, except the edges of the empty category, which aren't shown
// in it. Every edge of a category and its outline are in the category's legend group (`Edges <category>`, also for the
// empty category), so a click on the legend hides or shows them all. Edges without categories are in the legend group
// `Edges`. The traces of the edges of the empty value of `AutomaticColors` are counted in the `n_empty_value_traces`
// (see `push_points_traces`).
function push_edge_traces(
    traces: PlotlyObject[],
    options: {
        readonly graph: PointsGraph;
        readonly edges_points: readonly Edge[];
        readonly scaled_points_xs: ScaledData;
        readonly scaled_points_ys: ScaledData;
        readonly configured_edges: ConfiguredScatters;
        readonly n_empty_value_traces: { value: number };
    },
): void {
    const { graph, edges_points, scaled_points_xs, scaled_points_ys, configured_edges } = options;
    const edges = graph.data.edges;
    const colors = configured_edges.colors;
    // Shown categorical colors are strings, which name the edges' categories.
    const edges_names = configured_edges.is_shown_in_legend
        ? (colors.original_color_values as readonly string[])
        : null;
    // The colors of edges are never numeric.
    const final_colors = colors.final_colors_values as readonly string[] | null;
    const seen_names = new Set<string>();
    const edges_indices = configured_edges.order ?? edges_points.map((_edge, index) => index);

    for (const edge_index of Array.from(edges_indices)) {
        if (!(configured_edges.mask?.[edge_index] ?? true)) {
            continue;
        }
        const edge = edges_points[edge_index] as Edge;
        const name = edges_names?.[edge_index] ?? null;
        let is_shown_in_legend = configured_edges.is_shown_in_legend;
        if (name !== null) {
            if (name === "" || seen_names.has(name)) {
                is_shown_in_legend = false;
            } else {
                seen_names.add(name);
            }
        }
        const legend_group = name === null ? "Edges" : `Edges ${name}`;

        const edge_xs = plotly_axis_values(scaled_points_xs.scale_configuration, [
            scaled_points_xs.values[edge.source] as number,
            scaled_points_xs.values[edge.target] as number,
        ]);
        const edge_ys = plotly_axis_values(scaled_points_ys.scale_configuration, [
            scaled_points_ys.values[edge.source] as number,
            scaled_points_ys.values[edge.target] as number,
        ]);
        const edge_width = configured_pixel_size(configured_edges, edge_index);

        if (configured_edges.outline_width > 0) {
            traces.push({
                type: "scatter",
                uid: trace_uid("Edges", edge_index, "outline"),
                x: edge_xs,
                y: edge_ys,
                line: { width: edge_width + 2 * configured_edges.outline_width, color: configured_edges.outline_color },
                mode: "lines",
                legendgroup: legend_group,
                showlegend: false,
                hoverinfo: "skip",
            });
        }

        traces.push({
            type: "scatter",
            uid: trace_uid("Edges", edge_index, null),
            x: edge_xs,
            y: edge_ys,
            line: {
                width: edge_width,
                color: final_colors?.[edge_index] ?? colors.colors_configuration.fixed ?? "darkgrey",
                dash: plotly_line_dash(edges.styles?.[edge_index] ?? graph.configuration.edges_style),
            },
            name,
            mode: "lines",
            legendgroup: legend_group,
            legend: is_shown_in_legend ? configured_edges.legend : null,
            showlegend: is_shown_in_legend,
            // A two points line is hovered only at its ends, where its points hide it, so edges have no hovers.
            hoverinfo: "skip",
        });

        if (is_automatic_empty(colors, edge_index)) {
            options.n_empty_value_traces.value += configured_edges.outline_width > 0 ? 2 : 1;
        }
    }
}

// Whether (and how) a value was clamped into the axis' explicit range.
type Clamping = "NotClamped" | "ClampedToMinimum" | "ClampedToMaximum";

// The scaled values of an axis, and their range.
interface ScaledData {
    readonly scale_configuration: ScaleConfiguration;
    readonly values: readonly number[];
    readonly range: Range;
}

// The scaled values of an axis, their range, and how each value was clamped.
interface ClampedScaledData extends ScaledData {
    readonly clamping_per_value: readonly Clamping[];
}

// The density of the shown points around each of them, at their drawn (scaled) positions (see `points_density`). A
// hidden point isn't drawn, so it gets 1, which any colors scale takes.
function density_per_point(
    scaled_xs: readonly number[],
    scaled_ys: readonly number[],
    mask: readonly boolean[] | null,
): Float32Array {
    if (mask === null) {
        return points_density(scaled_xs, scaled_ys);
    }
    const shown_points = mask.flatMap((is_shown, point) => (is_shown ? [point] : []));
    const shown_densities = points_density(
        shown_points.map((point) => scaled_xs[point] as number),
        shown_points.map((point) => scaled_ys[point] as number),
    );
    const densities = new Float32Array(scaled_xs.length).fill(1);
    shown_points.forEach((point, index) => {
        densities[point] = shown_densities[index] as number;
    });
    return densities;
}

// The scaled values of an axis, their range (which covers the hidden values too, unless the axis says otherwise), and
// how each value was clamped.
function scaled_data(
    axis_configuration: AxisConfiguration,
    values: ArrayLike<number>,
    mask: readonly boolean[] | null,
): ClampedScaledData {
    const scale = axis_configuration.scale;
    const scaled_values = scale_axis_values(scale, values);
    const ranged_values = range_values(scale, scaled_values, mask);
    const implicit_scaled_range = {
        minimum: ranged_values.reduce((minimum, value) => Math.min(minimum, value)),
        maximum: ranged_values.reduce((maximum, value) => Math.max(maximum, value)),
    };
    const clamping_per_value = Array.from(values, (value): Clamping => {
        if (scale.minimum !== null && value < scale.minimum) {
            return "ClampedToMinimum";
        } else if (scale.maximum !== null && value > scale.maximum) {
            return "ClampedToMaximum";
        } else {
            return "NotClamped";
        }
    });
    count_work(values.length);
    return {
        scale_configuration: scale,
        values: scaled_values,
        range: final_scaled_range(implicit_scaled_range, scale),
        clamping_per_value,
    };
}

// The angle (degrees, clockwise from up) of the arrow of a point clamped by its `x_clamping` and/or `y_clamping`.
function clamped_arrow_angle(x_clamping: Clamping, y_clamping: Clamping): number {
    return atand(clamping_direction(x_clamping), clamping_direction(y_clamping));
}

// The direction along an axis toward which a value was clamped.
function clamping_direction(clamping: Clamping): number {
    switch (clamping) {
        case "ClampedToMinimum":
            return -1;
        case "ClampedToMaximum":
            return 1;
        case "NotClamped":
            return 0;
    }
}

// How the points, borders or edges are drawn: their colors, whether their categorical colors are shown in a legend (and
// in which one, with which labels), the group of their traces in the legends, their size in pixels (or a size per
// entity), the title and the entries of their legend of sizes (if shown), which are shown and in which order, and their
// outline.
interface ConfiguredScatters {
    readonly colors: ConfiguredColors;
    readonly is_shown_in_legend: boolean;
    readonly legend_labels: readonly string[];
    legend: string | null;
    readonly legend_group: string;
    pixel_size: number | null;
    pixel_sizes: number[] | null;
    readonly sizes_title: string | null;
    readonly sizes_legend_entries: SizesLegendEntry[] | null;
    readonly mask: readonly boolean[] | null;
    readonly order: IntegerArray | null;
    readonly outline_width: number;
    readonly outline_color: string;
}

// Apply the configuration of the points, borders or edges to their data. Without size data, points are drawn in the
// middle of their range of sizes (if `is_unsized_middle`), and borders and edges at its smallest. Their legend is set
// later, if they are shown in one.
function configured_scatters(
    scatters_configuration: ScattersConfiguration,
    options: {
        readonly legend_group: string;
        readonly colors_title: string | null;
        readonly colors_values: NumberArray | readonly string[] | null;
        readonly next_colors_scale_index: { value: number };
        readonly sizes_title: string | null;
        readonly size_values: NumberArray | null;
        readonly mask: readonly boolean[] | null;
        readonly order: IntegerArray | null;
        readonly is_unsized_middle: boolean;
    },
): ConfiguredScatters {
    const {
        legend_group,
        colors_title,
        colors_values,
        next_colors_scale_index,
        sizes_title,
        size_values,
        mask,
        order,
    } = options;
    const colors_configuration = scatters_configuration.colors;
    const sizes = scatters_configuration.sizes;
    const palette = colors_configuration.palette;

    let pixel_size = sizes.fixed;
    let pixel_sizes: number[] | null = null;
    if (pixel_size === null) {
        pixel_sizes = scale_size_values(sizes, size_values, mask);
        if (pixel_sizes === null) {
            pixel_size = sizes.smallest + (options.is_unsized_middle ? sizes.span / 2 : 0);
        }
    }

    // The categorical legend has an entry per category of the shown entities except the empty one, so it may have none.
    const legend_labels =
        colors_values !== null &&
        is_string_vector(colors_values) &&
        colors_configuration.legend.show &&
        (is_categorical_palette(palette) || palette?.kind === "AutomaticColors")
            ? shown_categories(colors_values, mask)
            : [];

    return {
        colors: configured_colors({ colors_configuration, colors_title, colors_values, next_colors_scale_index, mask }),
        is_shown_in_legend: legend_labels.length > 0,
        legend_labels,
        legend: null,
        legend_group,
        pixel_size,
        pixel_sizes,
        sizes_title,
        // The validation requires size data for a shown legend of sizes.
        sizes_legend_entries: sizes.legend.show ? sizes_legend_entries(sizes, size_values as NumberArray, mask) : null,
        mask,
        order,
        outline_width: scatters_configuration.outline_width,
        outline_color: scatters_configuration.outline_color,
    };
}

// The categories of the shown entities (per the `mask`), except the empty one, in order of appearance.
function shown_categories(colors_values: readonly string[], mask: readonly boolean[] | null): string[] {
    return [...new Set(colors_values.filter((value, index) => value !== "" && (mask?.[index] ?? true)))];
}

// Whether the `mask` of some entries (if any) shows any of them.
function is_any_entry_shown(mask: readonly boolean[] | null): boolean {
    return mask === null || mask.includes(true);
}

// Whether the value of the `index`-th entity of some `colors` is the empty value of `AutomaticColors`.
function is_automatic_empty(colors: ConfiguredColors, index: number): boolean {
    // Automatic colors data holds strings.
    return (
        colors.colors_configuration.palette?.kind === "AutomaticColors" &&
        (colors.original_color_values as readonly string[])[index] === ""
    );
}

// The size in pixels of the `index`-th of the `configured` points, borders or edges.
function configured_pixel_size(configured: ConfiguredScatters, index: number): number {
    // Without a pixel size, there is one per entity.
    return configured.pixel_size ?? (configured.pixel_sizes?.[index] as number);
}

// The markers of the points of a points graph: the scaled `xs` and `ys` of each marker, and its `radii` in pixels.
interface PointsMarkers {
    readonly xs: readonly number[];
    readonly ys: readonly number[];
    readonly radii: readonly number[];
}

// The markers of the shown points of a points graph, which are as large as their borders, if `configured_borders` are
// drawn. A clamped point is an arrow whose tip is at the scale's bound, inside the plot, so it isn't one of them.
function points_markers(options: {
    readonly scaled_points_xs: ClampedScaledData;
    readonly scaled_points_ys: ClampedScaledData;
    readonly configured_points: ConfiguredScatters;
    readonly configured_borders: ConfiguredScatters | null;
}): PointsMarkers {
    const { scaled_points_xs, scaled_points_ys, configured_points, configured_borders } = options;
    const xs: number[] = [];
    const ys: number[] = [];
    const radii: number[] = [];
    scaled_points_xs.values.forEach((x, index) => {
        if (
            (configured_points.mask?.[index] ?? true) &&
            scaled_points_xs.clamping_per_value[index] === "NotClamped" &&
            scaled_points_ys.clamping_per_value[index] === "NotClamped"
        ) {
            xs.push(x);
            ys.push(scaled_points_ys.values[index] as number);
            radii.push(point_marker_radius(configured_points, configured_borders, index));
        }
    });
    count_work(scaled_points_xs.values.length);
    return { xs, ys, radii };
}

// The radius (in pixels) of the marker of the `index`-th point, which is as large as its border, if the
// `configured_borders` are drawn. An outline is centered on the marker's edge, so half of it is outside the marker.
function point_marker_radius(
    configured_points: ConfiguredScatters,
    configured_borders: ConfiguredScatters | null,
    index: number,
): number {
    const radius = (configured_pixel_size(configured_points, index) + configured_points.outline_width) / 2;
    if (configured_borders === null || !(configured_borders.mask?.[index] ?? true)) {
        return radius;
    }
    const border_radius = (configured_pixel_size(configured_borders, index) + configured_borders.outline_width) / 2;
    return Math.max(radius, border_radius);
}

// Plotly's default size of a marker (in pixels), when its size isn't set.
const PLOTLY_MARKER_SIZE = 6;

// The radius (in pixels) of the markers of a line which shows points: half their `points_size` (or Plotly's default),
// or 0 if the line has no shown points.
function line_marker_radius(n_shown_points: number, points_size: number | null): number {
    return n_shown_points > 0 ? (points_size ?? PLOTLY_MARKER_SIZE) / 2 : 0;
}

// The color of the trace at a (1-based) `position`. If `is_pinned` and it has none, this is the Plotly default it would
// have had. A fill baseline (see `fill_to_bottom_mode`) takes a default color too, so the color of a line is pinned to
// the default it would have had.
function pinned_trace_color(color: string | null, position: number, is_pinned: boolean): string | null {
    if (color === null && is_pinned) {
        return plotly_default_color(position - 1);
    }
    return color;
}

// Push the traces of the points, or of their borders. Categorical colors are a trace per category (with points), in the
// order of their palette, or by the mean position of their points if the points have an order. The categories of
// automatic colors are the colors data in order of appearance, which Plotly colors. The empty one is in the palette's
// `empty_color` instead. Other colors are a single trace. Plotly gives a trace without a color the next of its default
// colors, counting all the traces before it. The traces of the empty value of `AutomaticColors` (of edges, borders or
// points) take none of these colors. The `n_empty_value_traces` counts them so far, and this adds to it. A trace whose
// default color they would shift gets the color it would have without them, explicitly (see `push_points_trace`). The
// hover of each trace (by the `point_hover`, if any) is in the `hover_per_trace`. If `color_per_point` is given, it
// gets the color which Plotly draws for each shown point, unless the point's color is a number on a color scale (see
// `point_label_colors`). If `trace_per_point` is given, it gets the (0-based) index of the trace which draws each
// shown point.
function push_points_traces(
    traces: PlotlyObject[],
    options: {
        readonly scaled_points_xs: ClampedScaledData;
        readonly scaled_points_ys: ClampedScaledData;
        readonly configured_points: ConfiguredScatters;
        readonly point_hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly color_per_point: (string | null)[] | null;
        readonly trace_per_point: number[] | null;
        readonly n_empty_value_traces: { value: number };
    },
): void {
    const configured_points = options.configured_points;
    const colors = configured_points.colors;
    const palette = drawn_palette(colors.colors_configuration.palette);
    if (
        colors.final_colors_values === null ||
        (palette?.kind !== "CategoricalPalette" && palette?.kind !== "AutomaticColors")
    ) {
        push_points_trace(traces, {
            ...options,
            mask: configured_points.mask,
            name: null,
            color: colors.final_colors_values ?? colors.colors_configuration.fixed,
            legend_group_suffix: null,
        });
        return;
    }

    // Categorical colors data holds strings.
    const color_values = colors.original_color_values as readonly string[];
    const name_color_pairs: readonly (readonly [string, string | null])[] =
        palette.kind === "AutomaticColors"
            ? [...new Set(color_values)].map((name) => [name, name === "" ? palette.empty_color : null] as const)
            : [...categorical_colors_dict(palette)];

    // The (1-based) position of each point in the order, if any.
    const order = configured_points.order;
    let position_per_point: number[] | null = null;
    if (order !== null) {
        const positions = new Array<number>(order.length);
        Array.from(order).forEach((point_index, position) => {
            positions[point_index] = position + 1;
        });
        position_per_point = positions;
    }

    const categories = name_color_pairs.map(([name, color]) => {
        const mask = color_values.map((value, index) => value === name && (configured_points.mask?.[index] ?? true));
        let priority = 0;
        if (position_per_point !== null) {
            const positions = masked_values(position_per_point, mask, null);
            priority =
                positions.length > 0
                    ? positions.reduce((sum, position) => sum + position, 0) / positions.length
                    : Infinity;
        }
        return { name, color, mask, priority };
    });
    if (position_per_point !== null) {
        categories.sort((left, right) => left.priority - right.priority);
    }

    for (const { name, color, mask } of categories) {
        if (mask.includes(true)) {
            const n_traces = traces.length;
            push_points_trace(traces, { ...options, mask, name, color, legend_group_suffix: name });
            if (palette.kind === "AutomaticColors" && name === "") {
                options.n_empty_value_traces.value += traces.length - n_traces;
            }
        }
    }
}

// Push the trace of the points of a `mask` (if any), with a `name` (if any), in a `color` (if any): a color, or a color
// per point. The clamped points are a trace of their own, drawn as arrows pointing toward their real place. The `uid`
// of a trace is of the points' legend group (their role), their `name` (their category) and whether they are clamped.
// A trace shown in a legend is in the legend group of the points, or of their category (if it has a
// `legend_group_suffix`). The points of the empty category aren't shown in a legend. Plotly draws no hover label for a
// point. If there is a `point_hover`, the `hover_per_trace` gets the hover of each trace of points instead, whose label
// is in the color of the hovered point (see `scatter_label_color`). The `color_per_point` (if any) gets the color which
// Plotly draws for each point of the trace, unless it is a number. The `trace_per_point` (if any) gets the (0-based)
// index of the trace which draws each point. The `n_empty_value_traces` is the number of the traces before it which
// take no default color (see `push_points_traces`).
function push_points_trace(
    traces: PlotlyObject[],
    options: {
        readonly scaled_points_xs: ClampedScaledData;
        readonly scaled_points_ys: ClampedScaledData;
        readonly configured_points: ConfiguredScatters;
        readonly point_hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly color_per_point: (string | null)[] | null;
        readonly trace_per_point: number[] | null;
        readonly n_empty_value_traces: { readonly value: number };
        readonly mask: readonly boolean[] | null;
        readonly name: string | null;
        readonly color: string | readonly (string | number)[] | null;
        readonly legend_group_suffix: string | null;
    },
): void {
    const { scaled_points_xs, scaled_points_ys, configured_points, point_hover, mask, name, color } = options;
    const order = configured_points.order;
    const colors = configured_points.colors;
    const fixed_color = colors.colors_configuration.fixed;
    const legend_group =
        options.legend_group_suffix === null
            ? configured_points.legend_group
            : `${configured_points.legend_group} ${options.legend_group_suffix}`;
    const is_shown_in_legend = configured_points.is_shown_in_legend && name !== null && name !== "";

    const x_clamping_per_point = scaled_points_xs.clamping_per_value;
    const y_clamping_per_point = scaled_points_ys.clamping_per_value;
    const is_clamped_per_point = x_clamping_per_point.map(
        (x_clamping, index) =>
            (x_clamping !== "NotClamped" || y_clamping_per_point[index] !== "NotClamped") && (mask?.[index] ?? true),
    );
    const has_clamped = is_clamped_per_point.includes(true);

    // Without a color, Plotly gives each trace the next of its default colors. These points get the default color they
    // would have without the traces of the empty value of `AutomaticColors` (see `push_points_traces`). If these traces
    // shift it, it is given explicitly. The clamped points are a trace of their own, so both traces get the color which
    // the first would have had, explicitly.
    const default_color_index = traces.length - options.n_empty_value_traces.value;
    const is_pinned = color === null && fixed_color === null && (has_clamped || default_color_index !== traces.length);
    const trace_color =
        color === null || typeof color === "string"
            ? pinned_trace_color(color, default_color_index + 1, is_pinned)
            : color;

    const color_per_point = options.color_per_point;
    if (color_per_point !== null) {
        const default_color = fixed_color ?? plotly_default_color(default_color_index);
        color_per_point.forEach((_color, index) => {
            if (mask?.[index] ?? true) {
                if (trace_color === null || typeof trace_color === "string") {
                    color_per_point[index] = trace_color ?? default_color;
                } else {
                    const point_color = trace_color[index];
                    if (typeof point_color === "string") {
                        color_per_point[index] = point_color;
                    }
                }
            }
        });
    }

    // The (1-based) index of the point of each marker, as SomeGraphs.jl gives it.
    const point_numbers = scaled_points_xs.values.map((_value, index) => index + 1);

    // The `uid` of the trace of the clamped points, or of the other points. The legend entry of points which are all
    // clamped stands for the other points.
    const points_uid = (is_clamped: boolean): string =>
        trace_uid(configured_points.legend_group, name, is_clamped ? "clamped" : null);

    // A trace of the points of the `part_mask`, of the `part_numbers`, which are drawn as arrows if they are clamped.
    // These are left out of the legend, which shows the symbol of a trace's first point.
    const part_trace = (
        part_numbers: readonly number[],
        part_mask: readonly boolean[] | null,
        is_clamped: boolean,
    ): PlotlyObject => {
        const angles = is_clamped
            ? masked_values(
                  x_clamping_per_point.map((x_clamping, index) =>
                      clamped_arrow_angle(x_clamping, y_clamping_per_point[index] as Clamping),
                  ),
                  part_mask,
                  order,
              )
            : null;
        return {
            type: "scatter",
            uid: points_uid(is_clamped),
            x: plotly_axis_values(
                scaled_points_xs.scale_configuration,
                masked_values(scaled_points_xs.values, part_mask, order),
            ),
            y: plotly_axis_values(
                scaled_points_ys.scale_configuration,
                masked_values(scaled_points_ys.values, part_mask, order),
            ),
            customdata: part_numbers,
            marker: {
                size:
                    configured_points.pixel_sizes === null
                        ? configured_points.pixel_size
                        : masked_values(configured_points.pixel_sizes, part_mask, order),
                color:
                    (trace_color === null || typeof trace_color === "string"
                        ? trace_color
                        : masked_values(trace_color, part_mask, order)) ?? fixed_color,
                symbol: is_clamped ? "arrow-up" : null,
                angle: angles,
                line: { width: configured_points.outline_width, color: configured_points.outline_color },
                coloraxis: plotly_axis("color", colors.colors_scale_index),
                showscale: is_clamped ? false : colors.is_scale_shown,
            },
            legendgroup: is_shown_in_legend ? legend_group : null,
            legend: is_shown_in_legend && !is_clamped ? configured_points.legend : null,
            showlegend: is_shown_in_legend && !is_clamped,
            name,
            hoverinfo: "none",
            mode: "markers",
            // The plot's border doesn't clip the markers.
            cliponaxis: false,
        };
    };

    // Push the trace of the points of the `part_mask`, which is the trace of each of these points, with its hover.
    const push_part_trace = (part_mask: readonly boolean[] | null, is_clamped: boolean): void => {
        const trace_per_point = options.trace_per_point;
        if (trace_per_point !== null) {
            trace_per_point.forEach((_trace, index) => {
                if (part_mask?.[index] ?? true) {
                    trace_per_point[index] = traces.length;
                }
            });
        }
        const part_numbers = masked_values(point_numbers, part_mask, order);
        if (point_hover !== null) {
            options.hover_per_trace.set(traces.length, (point_number) => {
                const point_index =
                    (part_numbers[hovered_point_index(point_number, part_numbers.length)] as number) - 1;
                return {
                    text: point_hover(point_index),
                    color: scatter_label_color({
                        mode: "markers",
                        marker_color: drawn_color(trace_color ?? fixed_color, point_index, default_color_index, colors),
                        outline_color: configured_points.outline_color,
                        outline_width: configured_points.outline_width,
                        line_color: null,
                        line_width: 0,
                        is_filled: false,
                    }),
                };
            });
        }
        traces.push(part_trace(part_numbers, part_mask, is_clamped));
    };

    if (!has_clamped) {
        push_part_trace(mask, false);
        return;
    }

    const unclamped_mask = is_clamped_per_point.map((is_clamped, index) => !is_clamped && (mask?.[index] ?? true));
    if (unclamped_mask.includes(true) || !is_shown_in_legend) {
        push_part_trace(unclamped_mask, false);
    } else {
        // All the points are clamped, so the legend entry is a trace of its own, with no points.
        traces.push({
            type: "scatter",
            uid: points_uid(false),
            x: [MISSING_VALUE],
            y: [MISSING_VALUE],
            marker: {
                size: configured_points.pixel_size,
                color: trace_color ?? fixed_color,
                line: { width: configured_points.outline_width, color: configured_points.outline_color },
            },
            legendgroup: legend_group,
            legend: configured_points.legend,
            showlegend: true,
            name,
            hoverinfo: "skip",
            mode: "markers",
        });
    }
    push_part_trace(is_clamped_per_point, true);
}

// The Plotly figure of a valid line graph, with its sizes (see `graph_to_figure`). The `axis_lines` (if any) get the
// line of each axis which is drawn across the plot.
function line_graph_to_figure(
    graph: LineGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const mask = data.points.mask;
    // The coordinates were validated to be numeric.
    const scaled_points_xs = scaled_data(configuration.x_axis, numeric_values(data.x) as NumberArray, mask);
    const scaled_points_ys = scaled_data(configuration.y_axis, numeric_values(data.y) as NumberArray, mask);

    const hover = masked_hover(
        entities_hover(data.points, configuration.points_title),
        scaled_points_xs.values.length,
        mask,
        null,
    );

    // The hidden points are left out of the line, but not out of the ranges.
    const shown_points_xs: ScaledData = {
        scale_configuration: scaled_points_xs.scale_configuration,
        values: masked_values(scaled_points_xs.values, mask, null),
        range: scaled_points_xs.range,
    };
    const shown_points_ys: ScaledData = {
        scale_configuration: scaled_points_ys.scale_configuration,
        values: masked_values(scaled_points_ys.values, mask, null),
        range: scaled_points_ys.range,
    };

    const traces: PlotlyObject[] = [];
    const line = configuration.line;
    const fill = line.is_filled
        ? fill_to_bottom_mode(traces, {
              y_axis: configuration.y_axis,
              scaled_points_xs: shown_points_xs,
              scaled_ys_range: scaled_points_ys.range,
              line_index: null,
          })
        : null;

    push_line_trace(traces, {
        line_index: null,
        scaled_points_xs: shown_points_xs,
        scaled_points_ys: shown_points_ys,
        hover,
        hover_per_trace,
        line_color: pinned_trace_color(line.color, 1, line.is_filled && is_fill_baseline_needed(configuration.y_axis)),
        line_width: line.width,
        line_style: line.style,
        mode: configuration.show_points ? "lines+markers" : "lines",
        points_size: configuration.points_size,
        points_color: configuration.points_color,
        fill,
    });

    const shapes: PlotlyObject[] = [];
    push_vertical_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_points_xs.range,
        data.vertical_bands,
        configuration.vertical_bands,
    );
    push_horizontal_bands_shapes(
        shapes,
        configuration.y_axis,
        scaled_points_ys.range,
        data.horizontal_bands,
        configuration.horizontal_bands,
    );
    push_diagonal_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_points_xs.range,
        scaled_points_ys.range,
        data.diagonal_bands,
        configuration.diagonal_bands,
    );

    const marker_radius = configuration.show_points
        ? line_marker_radius(shown_points_xs.values.length, configuration.points_size)
        : 0;
    const sizing = scatters_data_sizing(configuration);
    const [layout, sizes] = finalize_layout(configuration.figure, sizing, free_size, (size, plot_size) => {
        const sides_content = new SidesContent(least_plot_pixel_size(sizing), plot_size);
        const layout = scatters_layout(graph, {
            size,
            scaled_xs_range: scaled_points_xs.range,
            scaled_ys_range: scaled_points_ys.range,
            shapes,
            has_legend: false,
            has_hovers: hover !== null,
            sides_content,
            marker_radius,
            axis_lines,
        });
        set_layout_margins(layout, configuration.figure, sides_content);
        fit_same_scale_domains(layout, configuration, { plot_size, free_size });
        return layout;
    });

    set_used_data(sizes, layout);
    return {
        figure: plotly_figure(traces, layout),
        sizes,
        uirevision_range_per_axis: uirevision_range_per_axis(
            configuration,
            scaled_points_xs.range,
            scaled_points_ys.range,
        ),
    };
}

// The Plotly stack group of the stacked lines.
const STACK_GROUP = "stacked";

// The Plotly figure of a valid lines graph, with its sizes (see `graph_to_figure`). The `axis_lines` (if any) get the
// line of each axis which is drawn across the plot.
function lines_graph_to_figure(
    graph: LinesGraph,
    free_size: PixelSize | null,
    hover_per_trace: Map<number, TraceHover>,
    axis_lines: Map<string, AxisLine> | null,
): LaidOutFigure {
    const data = graph.data;
    const configuration = graph.configuration;
    const x_scale = configuration.x_axis.scale;
    const y_scale = configuration.y_axis.scale;
    const stacking = configuration.stacking;
    const lines = data.lines;
    const lines_indices = shown_indices(data.order ?? lines.map((_line, index) => index), lines);

    // The hidden points are collected into the ranges here, and the shown ones after the stacking (if any) unified
    // them. Stacked, the Y range is that of the totals, which the hidden points aren't part of.
    const implicit_scaled_xs_range: MaybeRange = { minimum: null, maximum: null };
    const implicit_scaled_ys_range: MaybeRange = { minimum: null, maximum: null };

    const shown_lines_points_xs: number[][] = [];
    const shown_lines_points_ys: number[][] = [];
    // The hover of each shown point of each line, by its position among them. Stacked lines have none.
    const lines_points_hovers: (EntityHover | null)[] = [];
    for (const line_index of lines_indices) {
        const line = lines[line_index] as LineData;
        const mask = line.points.mask;
        // The coordinates were validated to be numeric.
        const scaled_points_xs = scale_axis_values(x_scale, numeric_values(line.x) as NumberArray);
        const scaled_points_ys = scale_axis_values(y_scale, numeric_values(line.y) as NumberArray);
        collect_hidden_range(implicit_scaled_xs_range, x_scale, scaled_points_xs, mask);
        if (stacking === null) {
            collect_hidden_range(implicit_scaled_ys_range, y_scale, scaled_points_ys, mask);
        }
        shown_lines_points_xs.push(masked_values(scaled_points_xs, mask, null));
        shown_lines_points_ys.push(masked_values(scaled_points_ys, mask, null));
        lines_points_hovers.push(
            masked_hover(entities_hover(line.points, configuration.points_title), scaled_points_xs.length, mask, null),
        );
    }

    let scaled_lines_points_xs: readonly (readonly number[])[] = shown_lines_points_xs;
    let scaled_lines_points_ys: readonly (readonly number[])[] = shown_lines_points_ys;
    let stacked_scaled_ys_range: Range | null = null;
    if (stacking !== null) {
        [scaled_lines_points_xs, scaled_lines_points_ys, stacked_scaled_ys_range] = unify_lines_points(
            shown_lines_points_xs,
            shown_lines_points_ys,
        );
    }

    for (const scaled_points_xs of scaled_lines_points_xs) {
        collect_range(implicit_scaled_xs_range, scaled_points_xs);
    }
    const scaled_xs_range = final_scaled_range(implicit_scaled_xs_range, x_scale);

    let scaled_ys_range: Range;
    let stack_group: string | null = null;
    let group_norm: string | null = null;
    switch (stacking) {
        case null:
            for (const scaled_points_ys of scaled_lines_points_ys) {
                collect_range(implicit_scaled_ys_range, scaled_points_ys);
            }
            scaled_ys_range = final_scaled_range(implicit_scaled_ys_range, y_scale);
            break;
        case "StackValues":
            stack_group = STACK_GROUP;
            // The stacked lines were unified.
            scaled_ys_range = final_scaled_range(stacked_scaled_ys_range as Range, y_scale);
            break;
        case "StackFractions":
            stack_group = STACK_GROUP;
            group_norm = y_scale.percent ? "percent" : "fraction";
            scaled_ys_range = { minimum: 0, maximum: y_scale.percent ? 100 : 1 };
            break;
    }

    const traces: PlotlyObject[] = [];
    // The largest radius of the markers of the lines, in pixels.
    let marker_radius = 0;
    let has_hovers = false;
    lines_indices.forEach((line_index, line_position) => {
        const line = lines[line_index] as LineData;
        const line_points_xs: ScaledData = {
            scale_configuration: x_scale,
            values: scaled_lines_points_xs[line_position] as readonly number[],
            range: scaled_xs_range,
        };
        const line_points_ys: ScaledData = {
            scale_configuration: y_scale,
            values: scaled_lines_points_ys[line_position] as readonly number[],
            range: scaled_ys_range,
        };
        const points_size = line.points_size ?? configuration.points_size;

        if (configuration.show_points) {
            marker_radius = Math.max(marker_radius, line_marker_radius(line_points_xs.values.length, points_size));
        }

        let fill: string;
        if (!configuration.line.is_filled) {
            fill = "none";
        } else if (stacking === null) {
            fill = fill_to_bottom_mode(traces, {
                y_axis: configuration.y_axis,
                scaled_points_xs: line_points_xs,
                scaled_ys_range,
                line_index,
            });
        } else {
            fill = line_position === 0 ? "tozeroy" : "tonexty";
        }

        const line_hover = line.hover;
        const points_hover = lines_points_hovers[line_position] ?? null;
        const hover =
            line_hover === null && points_hover === null
                ? null
                : (position: number): string => parts_hover(line_hover, points_hover?.(position) ?? null) as string;
        has_hovers ||= hover !== null;

        push_line_trace(traces, {
            line_index,
            scaled_points_xs: line_points_xs,
            scaled_points_ys: line_points_ys,
            hover,
            hover_per_trace,
            name: line.name,
            line_color: pinned_trace_color(
                line.color ?? configuration.line.color,
                line_position + 1,
                configuration.line.is_filled && stacking === null && is_fill_baseline_needed(configuration.y_axis),
            ),
            line_width: line.width ?? configuration.line.width,
            line_style: line.style ?? configuration.line.style,
            mode: configuration.show_points ? "lines+markers" : "lines",
            points_size,
            points_color: line.points_color ?? configuration.points_color,
            is_shown_in_legend: configuration.legend.show,
            fill,
            stack_group,
            group_norm,
        });
    });

    const shapes: PlotlyObject[] = [];
    push_vertical_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_xs_range,
        data.vertical_bands,
        configuration.vertical_bands,
    );
    push_horizontal_bands_shapes(
        shapes,
        configuration.y_axis,
        scaled_ys_range,
        data.horizontal_bands,
        configuration.horizontal_bands,
    );
    push_diagonal_bands_shapes(
        shapes,
        configuration.x_axis,
        scaled_xs_range,
        scaled_ys_range,
        data.diagonal_bands,
        configuration.diagonal_bands,
    );

    // The legend shows the names of the shown lines, in the order of the data.
    const legend_labels = lines.flatMap((line) => (line.is_shown && line.name !== null ? [line.name] : []));
    const sizing = scatters_data_sizing(configuration);
    const [layout, sizes] = finalize_layout(configuration.figure, sizing, free_size, (size, plot_size) => {
        const sides_content = new SidesContent(least_plot_pixel_size(sizing), plot_size);
        const layout = scatters_layout(graph, {
            size,
            scaled_xs_range,
            scaled_ys_range,
            shapes,
            has_legend: configuration.legend.show,
            has_hovers,
            sides_content,
            marker_radius,
            axis_lines,
        });

        if (configuration.legend.show) {
            set_layout_legend(layout, 1, null, "traces");
            const items = legend_side_panel_items({
                legend: plotly_legend(1),
                labels: legend_labels,
                title: null,
                legend_configuration: configuration.legend,
                default_order: CATEGORICAL_LEGEND_ORDER,
                sides_content,
                font_family: configuration.figure.font_family,
            });
            place_side_panel(layout, configuration.figure, items, { sides_content });
        }
        set_layout_margins(layout, configuration.figure, sides_content);
        fit_same_scale_domains(layout, configuration, { plot_size, free_size });
        return layout;
    });

    set_used_data(sizes, layout);
    return {
        figure: plotly_figure(traces, layout),
        sizes,
        uirevision_range_per_axis: uirevision_range_per_axis(configuration, scaled_xs_range, scaled_ys_range),
    };
}

/**
 * Unify the points of lines which are stacked, so each line has a point at every X of every line, as Plotly's stacking
 * needs. Between its own points, a line's Y is interpolated. Before its first point and after its last one, a line is
 * 0, and it steps between 0 and its value at the same X: it has `(x, 0)` then `(x, y)` at its first point, and `(x, y)`
 * then `(x, 0)` at its last one. The Xs of each line are in non-decreasing order. A line which repeats an X steps there
 * from one Y to the next. Every other line has its value at that X once per step, so the lines above it step by the
 * same amount.
 *
 * @param lines_points_xs The (scaled) Xs of the points of each line.
 * @param lines_points_ys The (scaled) Ys of the points of each line.
 * @returns The Xs and the Ys of the unified points of each line, and the range of the stacked values, which includes 0.
 */
export function unify_lines_points(
    lines_points_xs: readonly (readonly number[])[],
    lines_points_ys: readonly (readonly number[])[],
): [number[][], number[][], Range] {
    // The stack is built up from 0, so 0 is always in its range.
    let stacked_minimum = 0;
    let stacked_maximum = 0;

    const unified_xs: number[][] = lines_points_xs.map(() => []);
    const unified_ys: number[][] = lines_points_xs.map(() => []);
    const is_zero_before = lines_points_xs.map(() => false);
    const is_zero_after = lines_points_xs.map(() => false);
    const next_point_indices = lines_points_xs.map(() => 0);

    // Each pass of the loop is one position of the stack, at the lowest X of the next points of the lines. A line which
    // repeats an X has a position for each of its points there.
    for (;;) {
        let unified_x: number | null = null;
        for (const [line_index, points_xs] of lines_points_xs.entries()) {
            const point_x = points_xs[next_point_indices[line_index] as number];
            if (point_x !== undefined) {
                unified_x = unified_x === null ? point_x : Math.min(unified_x, point_x);
            }
        }

        if (unified_x === null) {
            return [unified_xs, unified_ys, { minimum: stacked_minimum, maximum: stacked_maximum }];
        }

        // The total of the lines at this position.
        let stacked_y = 0;

        for (const [line_index, points_xs] of lines_points_xs.entries()) {
            const points_ys = lines_points_ys[line_index] as readonly number[];
            const xs = unified_xs[line_index] as number[];
            const ys = unified_ys[line_index] as number[];
            const point_index = next_point_indices[line_index] as number;
            const next_x = points_xs[point_index];

            if (next_x === undefined) {
                const last_x = points_xs[points_xs.length - 1] as number;
                if (unified_x === last_x) {
                    // Another line steps at the last X of this line, which keeps its last value there.
                    const last_y = points_ys[points_ys.length - 1] as number;
                    xs.push(unified_x);
                    ys.push(last_y);
                    stacked_y += last_y;
                } else {
                    // The line ended before this X.
                    if (is_zero_after[line_index] !== true) {
                        xs.push(last_x);
                        ys.push(0);
                        is_zero_after[line_index] = true;
                    }
                    xs.push(unified_x);
                    ys.push(0);
                }
                continue;
            }

            const next_y = points_ys[point_index] as number;
            if (unified_x === next_x) {
                if (is_zero_before[line_index] === true) {
                    xs.push(unified_x);
                    ys.push(0);
                    is_zero_before[line_index] = false;
                }
                xs.push(next_x);
                ys.push(next_y);
                stacked_y += next_y;
                next_point_indices[line_index] = point_index + 1;
            } else if (point_index === 0) {
                // The line starts after this X.
                xs.push(unified_x);
                ys.push(0);
                is_zero_before[line_index] = true;
            } else {
                // At an X which another line repeats, this is the line's value at that X each time.
                const previous_x = points_xs[point_index - 1] as number;
                const previous_y = points_ys[point_index - 1] as number;
                const middle_y =
                    previous_y + ((next_y - previous_y) * (unified_x - previous_x)) / (next_x - previous_x);
                xs.push(unified_x);
                ys.push(middle_y);
                stacked_y += middle_y;
            }
        }

        stacked_minimum = Math.min(stacked_minimum, stacked_y);
        stacked_maximum = Math.max(stacked_maximum, stacked_y);
    }
}

// Whether filling a line down to the bottom of the Y axis needs a baseline trace (see `fill_to_bottom_mode`).
function is_fill_baseline_needed(y_axis: AxisConfiguration): boolean {
    return y_axis.scale.log_base === "Log2Base";
}

// The Plotly fill mode for filling a line down to the bottom of the Y axis. Plotly's `tozeroy` fills down to zero,
// which is the bottom of a Plotly log axis, but is the scaled value of 1 on a `Log2Base` axis. There this pushes a
// hidden baseline trace far below the bottom of the axis, and fills down to it instead, so the fill reaches the plot's
// bottom even if the axis is widened. The `uid` of the baseline is of its line, by its `line_index` (if any).
function fill_to_bottom_mode(
    traces: PlotlyObject[],
    options: {
        readonly y_axis: AxisConfiguration;
        readonly scaled_points_xs: ScaledData;
        readonly scaled_ys_range: Range;
        readonly line_index: number | null;
    },
): string {
    const { y_axis, scaled_points_xs, scaled_ys_range } = options;
    if (!is_fill_baseline_needed(y_axis)) {
        return "tozeroy";
    }
    const far_scaled_ys_range = far_range(scaled_ys_range, y_axis.scale, { spans: FAR_TRACE_RANGE_SPANS });
    traces.push({
        type: "scatter",
        uid: trace_uid("Line", options.line_index, "baseline"),
        x: plotly_axis_values(scaled_points_xs.scale_configuration, scaled_points_xs.values),
        y: scaled_points_xs.values.map(() => far_scaled_ys_range.minimum),
        mode: "lines",
        line: { width: 0 },
        hoverinfo: "skip",
        showlegend: false,
    });
    return "tonexty";
}

// Push the trace of a line through the (shown) points. The points are drawn as markers if the `mode` says so. The
// `fill` (if any) is the Plotly fill mode. A line without a style isn't drawn, but its points and its fill are. The
// line's `name` (if any) is shown in the legend if `is_shown_in_legend`. Lines of the same `stack_group` (if any) are
// stacked, normalized by the `group_norm` (if any). Plotly draws no hover label for a point. If there is a `hover` of
// the points (by their position), the `hover_per_trace` gets the hover of the trace instead, whose label is in the
// color of the markers, or else of the line (see `scatter_label_color`). The `uid` of the trace is of the line, by its
// `line_index` (if any).
function push_line_trace(
    traces: PlotlyObject[],
    options: {
        readonly line_index: number | null;
        readonly scaled_points_xs: ScaledData;
        readonly scaled_points_ys: ScaledData;
        readonly hover: EntityHover | null;
        readonly hover_per_trace: Map<number, TraceHover>;
        readonly line_color: string | null;
        readonly line_width: number | null;
        readonly line_style: LineStyle | null;
        readonly name?: string | null;
        readonly is_shown_in_legend?: boolean;
        readonly mode: "lines" | "lines+markers";
        readonly points_size: number | null;
        readonly points_color: string | null;
        readonly fill: string | null;
        readonly stack_group?: string | null;
        readonly group_norm?: string | null;
    },
): void {
    const { scaled_points_xs, scaled_points_ys, hover, line_style } = options;
    if (hover !== null) {
        // Plotly draws the markers in the line's color, and the line in the markers' color, unless each has its own.
        const default_color = plotly_default_color(traces.length);
        const color = scatter_label_color({
            mode: options.mode,
            marker_color: options.points_color ?? options.line_color ?? default_color,
            outline_color: null,
            outline_width: 0,
            line_color: options.line_color ?? options.points_color ?? default_color,
            line_width: line_style === null ? 0 : (options.line_width ?? PLOTLY_LINE_WIDTH),
            is_filled: options.fill !== null && options.fill !== "none",
        });
        const n_points = scaled_points_xs.values.length;
        options.hover_per_trace.set(traces.length, (point_number) => ({
            text: hover(hovered_point_index(point_number, n_points)),
            color,
        }));
    }
    traces.push({
        type: "scatter",
        uid: trace_uid("Line", options.line_index, null),
        x: plotly_axis_values(scaled_points_xs.scale_configuration, scaled_points_xs.values),
        y: plotly_axis_values(scaled_points_ys.scale_configuration, scaled_points_ys.values),
        hoverinfo: "none",
        marker: { size: options.points_size, color: options.points_color },
        name: options.name ?? null,
        showlegend: options.is_shown_in_legend ?? false,
        mode: options.mode,
        // Plotly colors a fill by its line, and only a line mode has a line, so a line which isn't drawn has no width.
        line: {
            color: options.line_color,
            width: line_style === null ? 0 : options.line_width,
            dash: line_style === null ? null : plotly_line_dash(line_style),
        },
        fill: options.fill,
        stackgroup: options.stack_group ?? null,
        groupnorm: options.group_norm ?? null,
        // The plot's border doesn't clip the markers.
        cliponaxis: false,
    });
}

// The titles of the X and Y axes given in the data of a scatter graph. The lines of a lines graph share them.
function data_axes_titles(graph: ScattersGraph): readonly [string | null, string | null] {
    if (graph instanceof LinesGraph) {
        const lines = graph.data.lines;
        return [
            shared_values_title(
                ["data", "lines"],
                "x",
                lines.map((line) => line.x),
            ),
            shared_values_title(
                ["data", "lines"],
                "y",
                lines.map((line) => line.y),
            ),
        ];
    }
    return [graph.data.x.title, graph.data.y.title];
}

// The layout of a scatter graph of a figure `size`: the figure, its shapes, and the axes, whose ranges are padded by
// the `marker_radius` (see `shown_ranges`). The content of the sides is added to the `sides_content`. The
// `axis_lines` (if any) get the line of each axis which is drawn across the plot.
function scatters_layout(
    graph: ScattersGraph,
    options: {
        readonly size: MaybePixelSize;
        readonly scaled_xs_range: Range;
        readonly scaled_ys_range: Range;
        readonly shapes: readonly PlotlyObject[];
        readonly has_legend: boolean;
        readonly has_hovers: boolean;
        readonly sides_content: SidesContent;
        readonly marker_radius: number;
        readonly axis_lines: Map<string, AxisLine> | null;
    },
): PlotlyLayout {
    const { size, scaled_xs_range, scaled_ys_range, shapes, has_legend, has_hovers, sides_content, marker_radius } =
        options;
    const configuration = graph.configuration;
    const layout = plotly_layout(configuration.figure, {
        size,
        sides_content,
        title: graph.data.figure_title,
        has_legend,
        has_hovers,
        shapes,
    });

    const [x_axis_title, y_axis_title] = data_axes_titles(graph);
    const x_axis = configuration.x_axis;
    const y_axis = configuration.y_axis;
    const [shown_xs_range, shown_ys_range] = shown_ranges(
        configuration,
        scaled_xs_range,
        scaled_ys_range,
        sides_content.plot_size,
        marker_radius,
    );

    const [values_xs_range, values_ys_range] = unpadded_ranges(configuration, scaled_xs_range, scaled_ys_range);

    const x_line_place = axis_line_place(x_axis, {
        field: "x_axis",
        other_axis_configuration: y_axis,
        other_values_range: values_ys_range,
        other_shown_range: shown_ys_range,
        other_least_pixel_length: sides_content.least_plot_size.height,
    });
    const y_line_place = axis_line_place(y_axis, {
        field: "y_axis",
        other_axis_configuration: x_axis,
        other_values_range: values_xs_range,
        other_shown_range: shown_xs_range,
        other_least_pixel_length: sides_content.least_plot_size.width,
    });
    const axis_lines = options.axis_lines;
    if (axis_lines !== null) {
        axis_lines.clear();
        if (x_line_place !== null) {
            axis_lines.set("xaxis", { other_axis: "yaxis", value: x_line_place.value });
        }
        if (y_line_place !== null) {
            axis_lines.set("yaxis", { other_axis: "xaxis", value: y_line_place.value });
        }
    }

    set_layout_axis(layout, "xaxis", x_axis, {
        sides_content,
        font_family: configuration.figure.font_family,
        title: x_axis_title ?? x_axis.title,
        range: shown_xs_range,
        line_place: x_line_place,
    });
    set_layout_axis(layout, "yaxis", y_axis, {
        sides_content,
        font_family: configuration.figure.font_family,
        title: y_axis_title ?? y_axis.title,
        range: shown_ys_range,
        line_place: y_line_place,
    });

    if (configuration.same_scale) {
        set_layout_same_scale(layout, configuration, shown_xs_range, shown_ys_range);
    }

    return layout;
}

// The fraction of the `range` (0 at its `minimum`, 1 at its `maximum`) at which each of the (scaled) `values` is. The
// range may be reversed (see `PointLabels`). Every value is in the middle of an empty range.
function range_fractions(values: readonly number[], range: Range): number[] {
    const span = range.maximum - range.minimum;
    const fractions = values.map((value) => (span !== 0 ? (value - range.minimum) / span : 0.5));
    count_work(values.length);
    return fractions;
}

// The (scaled) ranges which the x and y axes of a scatter graph show before their padding (see `shown_ranges`). The
// line of an axis at a `ZeroPosition` is at the other axis' 0, so that axis shows it if it can.
function unpadded_ranges(
    configuration: ScattersGraphConfiguration,
    scaled_xs_range: Range,
    scaled_ys_range: Range,
): readonly [Range, Range] {
    const x_axis = configuration.x_axis;
    const y_axis = configuration.y_axis;
    return [
        y_axis.position === "ZeroPosition" ? zero_forced_range(scaled_xs_range, x_axis.scale) : scaled_xs_range,
        x_axis.position === "ZeroPosition" ? zero_forced_range(scaled_ys_range, y_axis.scale) : scaled_ys_range,
    ];
}

// The (scaled) range of each axis of a scatter graph which its `uirevision` covers (see `LaidOutFigure`).
function uirevision_range_per_axis(
    configuration: ScattersGraphConfiguration,
    scaled_xs_range: Range,
    scaled_ys_range: Range,
): Map<string, Range> {
    const [xs_range, ys_range] = unpadded_ranges(configuration, scaled_xs_range, scaled_ys_range);
    return new Map([
        ["xaxis", xs_range],
        ["yaxis", ys_range],
    ]);
}

// The (scaled) ranges which the x and y axes of a scatter graph show in a plot area of the `plot_size`: the unpadded
// ranges (see `unpadded_ranges`), with each end padded by the `marker_radius` (the largest radius of the markers, or 0
// without markers), in pixels. So every marker is inside the plot, where Plotly hovers it, and the margins hold none of
// it. With the `same_scale`, both axes are padded at the same pixels per unit, which Plotly then keeps. An axis whose
// range has a zero span then spans what the other axis' pixels per unit give it (see `same_scale_shown_range`). If both
// ranges have a zero span, each first spans 2, as Plotly widens an empty range by 1 at each end.
function shown_ranges(
    configuration: ScattersGraphConfiguration,
    scaled_xs_range: Range,
    scaled_ys_range: Range,
    plot_size: Size,
    marker_radius: number,
): readonly [Range, Range] {
    let [xs_range, ys_range] = unpadded_ranges(configuration, scaled_xs_range, scaled_ys_range);
    if (configuration.same_scale && xs_range.minimum === xs_range.maximum && ys_range.minimum === ys_range.maximum) {
        xs_range = same_scale_shown_range(configuration.x_axis.scale, xs_range, 2);
        ys_range = same_scale_shown_range(configuration.y_axis.scale, ys_range, 2);
    }
    let xs_pixels_per_unit = padded_pixels_per_unit(xs_range, plot_size.width, marker_radius);
    let ys_pixels_per_unit = padded_pixels_per_unit(ys_range, plot_size.height, marker_radius);
    if (configuration.same_scale) {
        if (xs_pixels_per_unit !== null && ys_pixels_per_unit !== null) {
            xs_pixels_per_unit = ys_pixels_per_unit = Math.min(xs_pixels_per_unit, ys_pixels_per_unit);
        } else if (xs_pixels_per_unit !== null && ys_range.minimum === ys_range.maximum) {
            ys_pixels_per_unit = xs_pixels_per_unit;
            ys_range = same_scale_shown_range(
                configuration.y_axis.scale,
                ys_range,
                Math.max(plot_size.height - 2 * marker_radius, 0) / ys_pixels_per_unit,
            );
        } else if (ys_pixels_per_unit !== null && xs_range.minimum === xs_range.maximum) {
            xs_pixels_per_unit = ys_pixels_per_unit;
            xs_range = same_scale_shown_range(
                configuration.x_axis.scale,
                xs_range,
                Math.max(plot_size.width - 2 * marker_radius, 0) / xs_pixels_per_unit,
            );
        }
    }
    return [
        padded_range(xs_range, marker_radius, xs_pixels_per_unit),
        padded_range(ys_range, marker_radius, ys_pixels_per_unit),
    ];
}

// The largest of the `radii` of some markers, or 0 if there are none.
function largest_radius(radii: readonly number[]): number {
    let largest = 0;
    for (const radius of radii) {
        largest = Math.max(largest, radius);
    }
    count_work(radii.length);
    return largest;
}

// The pixels per unit of a (scaled) `range` which spans a `pixel_length` less a `radius` at each end, or `null` if the
// range is empty or the radius leaves no room for it.
function padded_pixels_per_unit(range: Range, pixel_length: number, radius: number): number | null {
    const span = Math.abs(range.maximum - range.minimum);
    const inner_pixel_length = pixel_length - 2 * radius;
    return span > 0 && inner_pixel_length > 0 ? inner_pixel_length / span : null;
}

// The (scaled) `range`, padded outward at each end by a `radius` in pixels, at the `pixels_per_unit`. A range without
// pixels per unit isn't padded. A reversed range (see `PointLabels`) is padded outward too.
function padded_range(range: Range, radius: number, pixels_per_unit: number | null): Range {
    if (pixels_per_unit === null) {
        return range;
    }
    const padding = (Math.sign(range.maximum - range.minimum) * radius) / pixels_per_unit;
    return { minimum: range.minimum - padding, maximum: range.maximum + padding };
}

/**
 * The (scaled) ranges which Plotly shows on the axes of a scatter graph with the `same_scale`, in a plot area of some
 * size. Plotly lengthens the `shown_xs_range` or the `shown_ys_range`, so both axes have the same pixels per unit (see
 * `set_layout_same_scale`). A free axis grows around its middle, or away from its only given bound. An axis with an
 * explicit range keeps it, but Plotly shrinks the plot area along it toward its high end. Within the whole plot area,
 * this is the same as a range which grows below its minimum. If either range has a zero span, both are kept. A range
 * which the user reversed (see `PointLabels`) is lengthened as the same range in increasing order, and stays reversed.
 *
 * @param configuration The configuration of the graph.
 * @param shown_xs_range The (scaled) range of the x axis.
 * @param shown_ys_range The (scaled) range of the y axis.
 * @param plot_size The size of the plot area, in pixels.
 * @returns The (scaled) ranges which the x and the y axes show along the whole plot area.
 */
export function same_scale_shown_ranges(
    configuration: ScattersGraphConfiguration,
    shown_xs_range: Range,
    shown_ys_range: Range,
    plot_size: Size,
): readonly [Range, Range] {
    const xs_span = Math.abs(shown_xs_range.maximum - shown_xs_range.minimum);
    const ys_span = Math.abs(shown_ys_range.maximum - shown_ys_range.minimum);
    if (xs_span === 0 || ys_span === 0) {
        return [shown_xs_range, shown_ys_range];
    }
    const pixels_per_unit = Math.min(plot_size.width / xs_span, plot_size.height / ys_span);
    return [
        same_scale_shown_range(configuration.x_axis.scale, shown_xs_range, plot_size.width / pixels_per_unit),
        same_scale_shown_range(configuration.y_axis.scale, shown_ys_range, plot_size.height / pixels_per_unit),
    ];
}

// The (scaled) `shown_range` of an axis, lengthened to the `span` as Plotly does with the `same_scale` (see
// `same_scale_shown_ranges`).
function same_scale_shown_range(scale: ScaleConfiguration, shown_range: Range, span: number): Range {
    if (shown_range.maximum < shown_range.minimum) {
        const lengthened = same_scale_shown_range(
            scale,
            { minimum: shown_range.maximum, maximum: shown_range.minimum },
            span,
        );
        return { minimum: lengthened.maximum, maximum: lengthened.minimum };
    }
    const has_minimum = scale.minimum !== null;
    const has_maximum = scale.maximum !== null;
    if (has_minimum && !has_maximum) {
        return { minimum: shown_range.minimum, maximum: shown_range.minimum + span };
    } else if (has_maximum) {
        return { minimum: shown_range.maximum - span, maximum: shown_range.maximum };
    } else {
        const middle = (shown_range.minimum + shown_range.maximum) / 2;
        return { minimum: middle - span / 2, maximum: middle + span / 2 };
    }
}

// Make one unit the same length on both axes (see `same_scale`), by Plotly's scale constraints on the `layout` axes.
// An axis with an explicit range keeps it, and Plotly shrinks the plot area along it toward its high side. Otherwise
// Plotly autoranges it to exactly its (scaled) computed range, and widens it as needed, keeping a given bound.
function set_layout_same_scale(
    layout: PlotlyLayout,
    configuration: ScattersGraphConfiguration,
    scaled_xs_range: Range,
    scaled_ys_range: Range,
): void {
    for (const [axis, axis_configuration, scaled_range, low_toward, high_toward] of [
        ["xaxis", configuration.x_axis, scaled_xs_range, "left", "right"],
        ["yaxis", configuration.y_axis, scaled_ys_range, "bottom", "top"],
    ] as const) {
        const plotly_axis_layout = layout[axis] as PlotlyObject;
        const scale = axis_configuration.scale;
        const has_minimum = scale.minimum !== null;
        const has_maximum = scale.maximum !== null;
        if (has_minimum && has_maximum) {
            plotly_axis_layout.constrain = "domain";
            plotly_axis_layout.constraintoward = high_toward;
        } else {
            const low = plotly_axis_value(scale, scaled_range.minimum);
            const high = plotly_axis_value(scale, scaled_range.maximum);
            plotly_axis_layout.range = null;
            plotly_axis_layout.autorange = true;
            plotly_axis_layout.autorangeoptions = { include: [low, high], clipmin: low, clipmax: high };
            plotly_axis_layout.constrain = "range";
            if (has_minimum) {
                plotly_axis_layout.constraintoward = low_toward;
            } else if (has_maximum) {
                plotly_axis_layout.constraintoward = high_toward;
            }
        }
    }
    const y_axis_layout = layout.yaxis as PlotlyObject;
    y_axis_layout.scaleanchor = "x";
    y_axis_layout.scaleratio = 1;
}

// With the same scale, explicit ranges on both axes, and a known figure size, lay out the plot area of the `plot_size`
// in the size Plotly would shrink it to, at the left (and the top), and move the side panel to right after it, so the
// excess width ends up past the side panel. The size is known when the figure configuration gives it. It is also known
// when the figure is drawn at the `free_size` of the dimensions which the configuration leaves free. Without a known
// size, Plotly shrinks the plot area itself when it draws the figure. This must be called after the side panel is
// placed. In a scatter graph, only the side panel is anchored at the plot's right edge.
function fit_same_scale_domains(
    layout: PlotlyLayout,
    configuration: ScattersGraphConfiguration,
    options: { readonly plot_size: Size; readonly free_size: PixelSize | null },
): void {
    const figure_size = configuration.figure.size;
    const is_size_known = options.free_size !== null || (figure_size.width !== null && figure_size.height !== null);
    const x_scale = configuration.x_axis.scale;
    const y_scale = configuration.y_axis.scale;
    if (
        !configuration.same_scale ||
        !is_size_known ||
        x_scale.minimum === null ||
        x_scale.maximum === null ||
        y_scale.minimum === null ||
        y_scale.maximum === null
    ) {
        return;
    }

    const plot_width = options.plot_size.width;
    const plot_height = options.plot_size.height;
    const x_axis_layout = layout.xaxis as PlotlyObject;
    const y_axis_layout = layout.yaxis as PlotlyObject;
    const [x_low, x_high] = x_axis_layout.range as readonly [number, number];
    const [y_low, y_high] = y_axis_layout.range as readonly [number, number];
    const x_span = Math.abs(x_high - x_low);
    const y_span = Math.abs(y_high - y_low);
    const pixels_per_unit = Math.min(plot_width / x_span, plot_height / y_span);
    // Plotly rejects a domain outside [0, 1], which a rounding error may give.
    const x_fraction = Math.min((x_span * pixels_per_unit) / plot_width, 1);
    const y_fraction = Math.min((y_span * pixels_per_unit) / plot_height, 1);
    x_axis_layout.domain = [0, x_fraction];
    y_axis_layout.domain = [1 - y_fraction, 1];

    // An axis line drawn across the plot, and the titles kept at its edges, are placed in fractions of the whole plot.
    if (typeof x_axis_layout.position === "number") {
        x_axis_layout.position = 1 - y_fraction + x_axis_layout.position * y_fraction;
    }
    if (typeof y_axis_layout.position === "number") {
        y_axis_layout.position = y_axis_layout.position * x_fraction;
    }
    const annotations = layout.annotations ?? [];
    for (const annotation of annotations) {
        if (annotation.name === "xaxis title") {
            annotation.x = x_fraction / 2;
            annotation.y = 1 - y_fraction;
        } else if (annotation.name === "yaxis title") {
            annotation.y = 1 - y_fraction / 2;
        }
    }

    if (x_fraction < 1) {
        for (const [key, value] of Object.entries(layout)) {
            if (key.startsWith("legend") && is_plotly_object(value) && value.x === 1) {
                value.x = x_fraction;
            } else if (key.startsWith("coloraxis") && is_plotly_object(value)) {
                const colorbar = value.colorbar;
                if (is_plotly_object(colorbar) && colorbar.x === 1) {
                    colorbar.x = x_fraction;
                }
            }
        }
        for (const annotation of annotations) {
            if (annotation.xref === "paper" && annotation.x === 1) {
                annotation.x = x_fraction;
            }
        }
    }
}

// Set the used data area of the `sizes` of a scatter graph to the part of its data area which the domains of the axes
// of its final `layout` hold. This is all of it, unless `fit_same_scale_domains` shrank them. Its pixels are rounded by
// `round_to_even`.
function set_used_data(sizes: GraphSizes, layout: PlotlyLayout): void {
    const [x_start, x_end] = ((layout.xaxis as PlotlyObject).domain ?? [0, 1]) as readonly [number, number];
    const [y_start, y_end] = ((layout.yaxis as PlotlyObject).domain ?? [0, 1]) as readonly [number, number];
    const data = sizes.data;
    sizes.used_data = {
        left: data.left + round_to_even(x_start * data.width),
        top: data.top + round_to_even((1 - y_end) * data.height),
        width: round_to_even((x_end - x_start) * data.width),
        height: round_to_even((y_end - y_start) * data.height),
    };
}

// The sizing of the data area of a scatter graph: the default sizing, with the least net size of
// `least_net_data_size`.
function scatters_data_sizing(configuration: ScattersGraphConfiguration): DataSizing {
    return { ...default_data_sizing(configuration.figure), least_net_size: least_net_data_size(configuration) };
}

// The least size of the net data area of a scatter graph. With the `same_scale` and explicit ranges on both axes, the
// data is drawn in the part of the data area whose sides have the ratio of the axes' spans (see
// `fit_same_scale_domains`). Then one side of the configured minimal net data size grows, so that both sides of this
// part are at least as large.
function least_net_data_size(configuration: ScattersGraphConfiguration): Size {
    const { width, height } = configuration.figure.minimal_net_data_size;
    const x_scale = configuration.x_axis.scale;
    const y_scale = configuration.y_axis.scale;
    if (
        !configuration.same_scale ||
        x_scale.minimum === null ||
        x_scale.maximum === null ||
        y_scale.minimum === null ||
        y_scale.maximum === null
    ) {
        return { width, height };
    }

    const x_span = Math.abs(
        scale_axis_value(x_scale, x_scale.maximum, false) - scale_axis_value(x_scale, x_scale.minimum, false),
    );
    const y_span = Math.abs(
        scale_axis_value(y_scale, y_scale.maximum, false) - scale_axis_value(y_scale, y_scale.minimum, false),
    );
    return {
        width: Math.max(width, Math.ceil((height * x_span) / y_span)),
        height: Math.max(height, Math.ceil((width * y_span) / x_span)),
    };
}

// Draw the selection of a points graph (if any) as a Plotly selection, which outlines it and highlights the points
// inside it. Its coordinates are converted the same way as those of the bands.
function set_layout_selection(layout: PlotlyLayout, graph: PointsGraph): void {
    const x_scale = graph.configuration.x_axis.scale;
    const y_scale = graph.configuration.y_axis.scale;
    const plotly_x = (x: number): number => plotly_axis_value(x_scale, scale_axis_value(x_scale, x));
    const plotly_y = (y: number): number => plotly_axis_value(y_scale, scale_axis_value(y_scale, y));

    const { box, polygon } = graph.data.selection;
    if (box !== null) {
        layout.selections = [
            {
                type: "rect",
                xref: "x",
                yref: "y",
                x0: plotly_x(box.x0),
                x1: plotly_x(box.x1),
                y0: plotly_y(box.y0),
                y1: plotly_y(box.y1),
            },
        ];
    } else if (polygon !== null) {
        const vertices = polygon.map(
            (vertex) => `${float32_text(plotly_x(vertex.x))},${float32_text(plotly_y(vertex.y))}`,
        );
        layout.selections = [{ type: "path", xref: "x", yref: "y", path: `M ${vertices.join(" L ")} Z` }];
    }
}

// The padding (in pixels) inside the box of a label, between its text and its border (Plotly's default).
const LABEL_BORDER_PAD = 1;

// The width and height (in pixels) of the box Plotly draws for a label of some `text` in the `font` of the
// `font_family`. The height is exact. The width rounds the text's width up, so it is at most 1 pixel wider than
// Plotly's.
function label_box_size(
    text: string,
    options: {
        readonly font: FontConfiguration;
        readonly font_family: string;
        readonly borderpad: number;
        readonly borderwidth: number;
    },
): readonly [number, number] {
    const { font, font_family, borderpad, borderwidth } = options;
    const frame = 2 * (borderpad + borderwidth);
    const size = text_size(text, font, font_family);
    return [Math.ceil(size.width) + frame, size.height + frame];
}

// The labels of a points graph, and what `place_point_labels` needs to place them. The labeled points are those which
// are shown and have a label direction. Their pixels are from the top left of the plot area, whose size is the
// `plot_size` times the domains of the `layout`'s axes. The scaled values map to pixels through the axes'
// `shown_xs_range` and `shown_ys_range`. With the `same_scale`, these are lengthened as Plotly does (see
// `same_scale_shown_ranges`). The markers are those which may be under a label (see `points_markers`). Each label's
// line starts at the edge of its point's marker. Returns the indices of the labeled points, and the inputs of
// `place_point_labels`.
function point_labels_inputs(
    graph: PointsGraph,
    options: {
        readonly scaled_points_xs: ScaledData;
        readonly scaled_points_ys: ScaledData;
        readonly shown_xs_range: Range;
        readonly shown_ys_range: Range;
        readonly configured_points: ConfiguredScatters;
        readonly configured_borders: ConfiguredScatters | null;
        readonly markers: PointsMarkers;
        readonly layout: PlotlyLayout;
        readonly plot_size: Size;
    },
): readonly [number[], PointLabelsPlacementInputs] {
    const { scaled_points_xs, scaled_points_ys, configured_points, markers, layout } = options;
    const [x_low, x_high] = ((layout.xaxis as PlotlyObject).domain ?? [0, 1]) as readonly [number, number];
    const [y_low, y_high] = ((layout.yaxis as PlotlyObject).domain ?? [0, 1]) as readonly [number, number];
    const plot_width = options.plot_size.width * (x_high - x_low);
    const plot_height = options.plot_size.height * (y_high - y_low);
    const [shown_xs_range, shown_ys_range] = graph.configuration.same_scale
        ? same_scale_shown_ranges(graph.configuration, options.shown_xs_range, options.shown_ys_range, {
              width: plot_width,
              height: plot_height,
          })
        : [options.shown_xs_range, options.shown_ys_range];

    const points = graph.data.points;
    const label_directions = points.label_directions ?? [];
    const label_indices: number[] = [];
    label_directions.forEach((direction, index) => {
        if (direction !== null && (configured_points.mask?.[index] ?? true)) {
            label_indices.push(index);
        }
    });
    const names = points.entities.names;
    if (label_indices.length > 0 && names === null) {
        throw new Error("internal error: labels of points without names"); // UNTESTED
    }

    const labels_configuration = graph.configuration.labels;
    const border = labels_configuration.border;
    const borderwidth = border.style === null ? 0 : (border.width ?? 1);

    const x_fractions = range_fractions(
        label_indices.map((index) => scaled_points_xs.values[index] as number),
        shown_xs_range,
    );
    const y_fractions = range_fractions(
        label_indices.map((index) => scaled_points_ys.values[index] as number),
        shown_ys_range,
    );
    const x_per_label = x_fractions.map((x_fraction) => x_fraction * plot_width);
    const y_per_label = y_fractions.map((y_fraction) => (1 - y_fraction) * plot_height);
    const direction_per_label = label_indices.map((index) => label_directions[index] as LabelDirection);
    const box_size_per_label = label_indices.map((index) =>
        label_box_size((names as readonly string[])[index] as string, {
            font: labels_configuration.font,
            font_family: graph.configuration.figure.font_family,
            borderpad: LABEL_BORDER_PAD,
            borderwidth,
        }),
    );

    return [
        label_indices,
        {
            x_per_label,
            y_per_label,
            angle_per_label: direction_per_label.map((direction, label_index) =>
                label_direction_angle(direction, {
                    point_x: x_per_label[label_index] as number,
                    point_y: y_per_label[label_index] as number,
                    plot_width,
                    plot_height,
                }),
            ),
            turn_cost_per_label: direction_per_label.map(label_turn_cost),
            width_per_label: box_size_per_label.map(([width]) => width),
            height_per_label: box_size_per_label.map(([, height]) => height),
            standoff_per_label: label_indices.map((index) =>
                point_marker_radius(configured_points, options.configured_borders, index),
            ),
            x_per_marker: range_fractions(markers.xs, shown_xs_range).map((x_fraction) => x_fraction * plot_width),
            y_per_marker: range_fractions(markers.ys, shown_ys_range).map(
                (y_fraction) => (1 - y_fraction) * plot_height,
            ),
            radius_per_marker: markers.radii,
            plot_width,
            plot_height,
        },
    ];
}

// The placement of the labels of a points graph by the `inputs` (see `point_labels_inputs`), for the axes' (scaled)
// `xs_range` and `ys_range`. This is the `last_placed` (if any) if it is for the same size of the data area and the
// same ranges. Otherwise the labels are placed again, by the `place` function.
function placed_point_labels(
    inputs: PointLabelsPlacementInputs,
    options: {
        readonly xs_range: Range;
        readonly ys_range: Range;
        readonly last_placed: PlacedPointLabels | null;
        readonly place: PointLabelsPlacer;
    },
): PlacedPointLabels {
    const { xs_range, ys_range, last_placed, place } = options;
    const { plot_width, plot_height } = inputs;
    if (
        last_placed !== null &&
        last_placed.plot_width === plot_width &&
        last_placed.plot_height === plot_height &&
        are_same_ranges(last_placed.xs_range, xs_range) &&
        are_same_ranges(last_placed.ys_range, ys_range)
    ) {
        return last_placed;
    }
    const [ax_per_label, ay_per_label] = place(inputs);
    return { plot_width, plot_height, xs_range, ys_range, ax_per_label, ay_per_label };
}

// The color of the label of each of the `label_indices` points, which is the color Plotly draws the point in. The
// `color_per_point` holds it (see `push_points_traces`), except for points whose color is a number on a color scale,
// whose color is computed here (see `numeric_color`).
function point_label_colors(
    configured_points: ConfiguredScatters,
    color_per_point: readonly (string | null)[],
    label_indices: readonly number[],
): string[] {
    const colors = configured_points.colors;
    return label_indices.map((index) => {
        const color = color_per_point[index] ?? null;
        if (color !== null) {
            return color;
        }
        const values = colors.final_colors_values;
        if (values === null) {
            throw new Error("internal error: a label of a point without a color"); // UNTESTED
        }
        return numeric_color(colors, values[index] as number);
    });
}

// Add to the `layout` an annotation for each of the `label_indices` points: the point's name in a box, whose center is
// `ax_per_label` and `ay_per_label` pixels from the point. The label's line goes from `standoff_per_label` pixels from
// the point to the box. Without a line, the box is shifted by the same pixels. A `null` color of the text, the border
// or the line is the point's color (`color_per_label`). A label hovers as its point does: its point's hover text (by
// the `point_hover`) on its point's color. Plotly shows this hover itself, so unlike the hovers of the traces, its text
// is in the figure.
function push_point_labels_annotations(
    layout: PlotlyLayout,
    graph: PointsGraph,
    options: {
        readonly scaled_points_xs: ScaledData;
        readonly scaled_points_ys: ScaledData;
        readonly label_indices: readonly number[];
        readonly standoff_per_label: ArrayLike<number>;
        readonly ax_per_label: readonly number[];
        readonly ay_per_label: readonly number[];
        readonly color_per_label: readonly string[];
        readonly point_hover: EntityHover;
    },
): void {
    const { scaled_points_xs, scaled_points_ys, label_indices, standoff_per_label, ax_per_label, ay_per_label } =
        options;
    const labels_configuration = graph.configuration.labels;
    // Labeled points have names.
    const names = graph.data.points.entities.names as readonly string[];
    const border = labels_configuration.border;
    const line = labels_configuration.line;

    const annotations = (layout.annotations ??= []);
    label_indices.forEach((point_index, label_index) => {
        const point_color = options.color_per_label[label_index] as string;
        const ax = ax_per_label[label_index] as number;
        const ay = ay_per_label[label_index] as number;
        const annotation: PlotlyObject = {
            x: scaled_points_xs.values[point_index],
            y: scaled_points_ys.values[point_index],
            xref: "x",
            yref: "y",
            text: names[point_index],
            font: { ...plotly_font(labels_configuration.font), color: labels_configuration.color ?? point_color },
            bgcolor: labels_configuration.background_color,
            borderpad: LABEL_BORDER_PAD,
        };
        if (border.style === null) {
            // Plotly's default border is 1 pixel wide (and transparent), which would make the box larger.
            annotation.borderwidth = 0;
        } else {
            annotation.borderwidth = border.width ?? 1;
            annotation.bordercolor = border.color ?? point_color;
        }
        if (line.style === null) {
            annotation.showarrow = false;
            annotation.xshift = ax;
            annotation.yshift = -ay;
        } else {
            annotation.showarrow = true;
            annotation.arrowhead = 0;
            annotation.ax = ax;
            annotation.ay = ay;
            annotation.standoff = standoff_per_label[label_index];
            annotation.arrowwidth = line.width ?? 1;
            annotation.arrowcolor = line.color ?? point_color;
        }
        // Plotly draws the border and the text of the hover label in a color which contrasts with its fill, as it does
        // for a point.
        annotation.hovertext = options.point_hover(point_index);
        annotation.hoverlabel = { bgcolor: point_color };
        annotations.push(annotation);
    });
}
