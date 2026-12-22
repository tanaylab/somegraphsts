// The flips of the axes of a graph: X and Y of a points, line or lines graph, and the rows and the columns of a heatmap
// graph. The other kinds of graphs have no axes to flip. A flip changes the graph's own objects. It writes a new array
// where an array changes, and never changes an array in place. So a graph's `flip_axes` flips a clone which shares the
// graph's data (`clone_sharing_data`), and the graph stays as it was.
import type {
    BandsConfiguration,
    BandsData,
    HeatmapGraph,
    LabelDirection,
    LineGraph,
    LinesGraph,
    PointsGraph,
    SchemaTypes,
    SelectionData,
} from "./schema/types.ts";
import { InvalidGraphError, Matrix, type MatrixValues } from "./schema_support.ts";

// Each label direction mirrored across the rising diagonal, which is what swapping X and Y does to it. The directions
// which aren't listed stay as they are.
const FLIPPED_LABEL_DIRECTIONS: ReadonlyMap<LabelDirection, LabelDirection> = new Map<LabelDirection, LabelDirection>([
    ["UpDirection", "RightDirection"],
    ["RightDirection", "UpDirection"],
    ["DownRightDirection", "UpLeftDirection"],
    ["UpLeftDirection", "DownRightDirection"],
    ["DownDirection", "LeftDirection"],
    ["LeftDirection", "DownDirection"],
    ["AwayFromTopLeftDirection", "AwayFromBottomRightDirection"],
    ["AwayFromBottomRightDirection", "AwayFromTopLeftDirection"],
    ["TowardsTopLeftDirection", "TowardsBottomRightDirection"],
    ["TowardsBottomRightDirection", "TowardsTopLeftDirection"],
]);

/**
 * Flip the axes of a graph in place: X and Y of a points, line or lines graph, or the rows and the columns of a heatmap
 * graph. The generated graph classes call it. A graph is known by its `kind`.
 *
 * @param graph The graph.
 * @returns The same graph.
 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
 */
export function flip_graph_axes_in_place<Graph extends { readonly kind: string }>(graph: Graph): Graph {
    const flipped = graph as unknown as SchemaTypes["Graph"];
    switch (flipped.kind) {
        case "PointsGraph":
            flip_points_graph(flipped);
            break;
        case "LineGraph":
            flip_line_graph(flipped);
            break;
        case "LinesGraph":
            flip_lines_graph(flipped);
            break;
        case "HeatmapGraph":
            flip_heatmap_graph(flipped);
            break;
        default:
            throw new InvalidGraphError(null, `can't flip the axes of a ${flipped.kind}, which has no axes to flip`);
    }
    return graph;
}

// Flip X and Y of a points graph: its values, axes and bands, the directions of its labels, and its selection.
function flip_points_graph(graph: PointsGraph): void {
    const { data } = graph;
    [data.x, data.y] = [data.y, data.x];
    flip_selection(data.selection);
    const directions = data.points.label_directions;
    if (directions !== null) {
        data.points.label_directions = directions.map((direction) =>
            direction === null ? null : (FLIPPED_LABEL_DIRECTIONS.get(direction) ?? direction),
        );
    }
    flip_axes_and_bands(graph);
}

// Flip X and Y of a line graph: its values, axes and bands.
function flip_line_graph(graph: LineGraph): void {
    const { data } = graph;
    [data.x, data.y] = [data.y, data.x];
    flip_axes_and_bands(graph);
}

// Flip X and Y of a lines graph: the values of each line, its axes and its bands.
function flip_lines_graph(graph: LinesGraph): void {
    for (const line of graph.data.lines) {
        [line.x, line.y] = [line.y, line.x];
    }
    flip_axes_and_bands(graph);
}

// Flip the axes and the bands of a points, line or lines graph: its X and Y axes swap, its vertical and horizontal
// bands swap, and its diagonal bands flip across the X = Y line.
function flip_axes_and_bands(graph: PointsGraph | LineGraph | LinesGraph): void {
    const { data, configuration } = graph;
    [configuration.x_axis, configuration.y_axis] = [configuration.y_axis, configuration.x_axis];
    [data.vertical_bands, data.horizontal_bands] = [data.horizontal_bands, data.vertical_bands];
    [configuration.vertical_bands, configuration.horizontal_bands] = [
        configuration.horizontal_bands,
        configuration.vertical_bands,
    ];
    flip_diagonal_bands(
        data.diagonal_bands,
        configuration.diagonal_bands,
        configuration.x_axis.scale.log_base !== null,
    );
}

// Flip diagonal bands across the X = Y line. A band's line is Y = X + offset. The low band is below its line, and the
// high band above it, so the two swap. Each offset is negated on a linear scale, and inverted on a log scale, where it
// is a fold. Both axes have the same scale.
function flip_diagonal_bands(data: BandsData, configuration: BandsConfiguration, is_log: boolean): void {
    // `0 - offset` rather than `-offset`, so an offset of 0 stays 0 rather than -0.
    const flipped = (offset: number | null): number | null =>
        offset === null ? null : is_log ? 1 / offset : 0 - offset;
    [data.low_offset, data.middle_offset, data.high_offset] = [
        flipped(data.high_offset),
        flipped(data.middle_offset),
        flipped(data.low_offset),
    ];
    [configuration.low, configuration.high] = [configuration.high, configuration.low];
    for (const band of [configuration.low, configuration.middle, configuration.high]) {
        band.offset = flipped(band.offset);
    }
}

// Flip the rows and the columns of a heatmap graph: its sides, and the transpose of its entries, of the hover lines of
// its cells, and of the `arrange_by` of each side.
function flip_heatmap_graph(graph: HeatmapGraph): void {
    const { data, configuration } = graph;
    const { entries, cells } = data;
    if (entries.matrix !== null) {
        entries.matrix = transposed(entries.matrix);
    }
    for (const line of cells.hover_lines) {
        if (line.kind === "MatrixHoverTexts") {
            line.texts = transposed(line.texts);
        } else {
            line.values = transposed<MatrixValues>(line.values) as typeof line.values;
        }
    }
    [data.rows, data.columns] = [data.columns, data.rows];
    for (const side of [data.rows, data.columns]) {
        const { arrangement } = side;
        if (arrangement.arrange_by !== null) {
            arrangement.arrange_by = transposed(arrangement.arrange_by);
        }
    }
    [configuration.rows, configuration.columns] = [configuration.columns, configuration.rows];
}

// Swap X and Y of a selection: of its box, or of each vertex of its polygon.
function flip_selection(selection: SelectionData): void {
    const { box, polygon } = selection;
    if (box !== null) {
        [box.x0, box.x1, box.y0, box.y1] = [box.y0, box.y1, box.x0, box.x1];
    }
    if (polygon !== null) {
        for (const point of polygon) {
            [point.x, point.y] = [point.y, point.x];
        }
    }
}

// The transpose of a matrix, which shares its values: the rows and the columns swap, and so does the layout.
function transposed<Values extends MatrixValues>(matrix: Matrix<Values>): Matrix<Values> {
    return new Matrix({
        values: matrix.values,
        rows: matrix.columns,
        columns: matrix.rows,
        layout: matrix.layout === "row_major" ? "column_major" : "row_major",
    });
}
