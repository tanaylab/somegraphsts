// The points graph: a scatter of points, maybe with edges between them. This validates it before it is drawn.

import type {
    AxisConfiguration,
    LabelsConfiguration,
    PointsGraph,
    PointsGraphConfiguration,
    PointsGraphData,
    ScaleConfiguration,
    ScattersConfiguration,
    SelectionData,
} from "../schema/types.ts";
import {
    validate_axis_configuration,
    validate_bands_configuration,
    validate_colors_configuration,
    validate_entities_order,
    validate_figure_configuration,
    validate_hover_lines_length,
    validate_line_configuration,
    validate_sizes_configuration,
} from "./common.ts";
import {
    numeric_values,
    validate_colors,
    validate_graph_bands,
    validate_numeric_values,
    validate_values,
} from "./utilities.ts";
import {
    InvalidGraphError,
    is_string_vector,
    location,
    number_text,
    validate_is_above,
    validate_is_at_least,
    validate_is_at_most,
    validate_is_color,
    validate_is_finite,
    validate_mask_is_not_empty,
    validate_vector_entries,
    validate_vector_is_finite,
    validate_vector_is_not_empty,
    validate_vector_length,
    type Where,
} from "./validations.ts";

/**
 * Validate a points graph before it is drawn: its data, its configuration, and their combination.
 *
 * @param graph The graph.
 * @throws {InvalidGraphError} If the graph can't be drawn.
 */
export function validate_graph(graph: PointsGraph): void {
    validate_points_graph_data(["data"], graph.data);
    validate_points_graph_configuration(["configuration"], graph.configuration);
    validate_points_graph(graph);
}

// Validate the configuration of the points, the borders or the edges.
function validate_scatters_configuration(where: Where, scatters: ScattersConfiguration): void {
    validate_colors_configuration([...where, "colors"], scatters.colors);
    validate_sizes_configuration([...where, "sizes"], scatters.sizes);
    const outline_width_where = [...where, "outline_width"];
    validate_is_finite(outline_width_where, scatters.outline_width, "float32");
    validate_is_at_least(outline_width_where, scatters.outline_width, 0, "float32");
    validate_is_color([...where, "outline_color"], scatters.outline_color);
}

// Validate the configuration of the labels of the points. Their border and line can only be solid, and not filled.
function validate_labels_configuration(where: Where, labels: LabelsConfiguration): void {
    validate_is_above([...where, "font_size"], labels.font_size, 0, "integer");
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

// Validate the configuration of a points graph. Edges can't have continuous colors. Diagonal bands and the same scale
// require matching scales of the axes.
function validate_points_graph_configuration(where: Where, configuration: PointsGraphConfiguration): void {
    validate_figure_configuration([...where, "figure"], configuration.figure);
    validate_axis_configuration([...where, "x_axis"], configuration.x_axis);
    validate_axis_configuration([...where, "y_axis"], configuration.y_axis);
    validate_scatters_configuration([...where, "points"], configuration.points);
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
    validate_vector_length([...points_entities_where, "mask"], points.entities.mask, x_where, n_points);
    validate_mask_is_not_empty([...points_entities_where, "mask"], points.entities.mask);
    validate_entities_order(points_entities_where, points.entities, x_where, n_points);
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
    validate_vector_length([...edges_entities_where, "mask"], edges.entities.mask, edge_points_where, n_edges);
    validate_entities_order(edges_entities_where, edges.entities, edge_points_where, n_edges);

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

    validate_values(["data", "x", "vector"], numeric_values(data.x), ["configuration", "x_axis"], configuration.x_axis);
    validate_values(["data", "y", "vector"], numeric_values(data.y), ["configuration", "y_axis"], configuration.y_axis);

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
        if (configuration[part].sizes.legend.show && data[part].sizes.vector === null) {
            const sizes_where = ["data", part, "sizes", "vector"];
            throw new InvalidGraphError(
                sizes_where,
                `must specify ${location(sizes_where)}\n` +
                    `for ${location(["configuration", part, "sizes", "legend", "show"])}`,
            );
        }
    }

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

    validate_graph_selection(graph);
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
        validate_is_above(
            where,
            value + scale.log_regularization,
            0,
            "float32",
            `(${location(where)} + ${location(axis_where)}.scale.log_regularization)`,
        );
    }
}
