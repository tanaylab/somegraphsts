// The sizes of a heatmap graph's data area and of its cells, each computed from the other. The data area also holds the
// gaps between the groups of the shown entries, which need the placement of the graph.

import type { CellSizeOptions, DataSizeOptions } from "../graph_operations.ts";
import { FloatSize, type HeatmapGraph, MaybeFloatSize, MaybePixelSize, PixelSize } from "../schema/types.ts";
import { round_to_even } from "./common.ts";
import { place_heatmap } from "./heatmap_placement.ts";
import { heatmap_side_extent, type HeatmapSideExtent } from "./heatmaps.ts";
import { type NumberType, validate_is_above } from "./validations.ts";

/**
 * The size in pixels of the data area of a heatmap graph whose cells are of a size (in pixels, possibly less than one).
 * The columns give the width, and the rows the height. Each is the cell's size times the number of the side's shown
 * entries, plus the gaps between its groups, rounded up. A `null` dimension stays `null`. The graph is placed first
 * (see {@link place_heatmap}).
 *
 * @param graph The graph.
 * @param options The options: the size of the cells.
 * @returns The size of the data area, to set as the figure's `data_size` to show the cells at this size.
 * @throws {InvalidGraphError} If the graph can't be drawn or placed, or a cell size isn't above zero.
 */
export async function heatmap_data_size(graph: HeatmapGraph, options: DataSizeOptions): Promise<MaybePixelSize> {
    const cell_size =
        options.cell_size instanceof MaybeFloatSize ? options.cell_size : new MaybeFloatSize(options.cell_size);
    const { columns, rows } = await sides_extents(graph);
    return new MaybePixelSize({
        width: side_data_pixels("width", cell_size.width, columns),
        height: side_data_pixels("height", cell_size.height, rows),
    });
}

/**
 * The size in pixels of the cells of a heatmap graph whose data area is of a size, the reverse of
 * {@link heatmap_data_size}. The columns give the width, and the rows the height. Each is what the gaps between the
 * side's groups leave of the data area, divided by the number of the side's shown entries. The graph is placed first
 * (see {@link place_heatmap}).
 *
 * @param graph The graph.
 * @param options The options: the size of the data area.
 * @returns The size of the cells, as a 32-bit float.
 * @throws {InvalidGraphError} If the graph can't be drawn or placed, or the data size isn't above the gaps.
 */
export async function heatmap_cell_size(graph: HeatmapGraph, options: CellSizeOptions): Promise<FloatSize> {
    const data_size = options.data_size instanceof PixelSize ? options.data_size : new PixelSize(options.data_size);
    const { columns, rows } = await sides_extents(graph);
    validate_dimension_is_above("data_size", "width", data_size.width, columns.gap_pixels, "integer");
    validate_dimension_is_above("data_size", "height", data_size.height, rows.gap_pixels, "integer");
    return new FloatSize({
        width: Math.fround((data_size.width - columns.gap_pixels) / columns.n_shown_entries),
        height: Math.fround((data_size.height - rows.gap_pixels) / rows.n_shown_entries),
    });
}

// The shown entries and the gaps of the columns and the rows of a heatmap graph, which is placed for them.
async function sides_extents(graph: HeatmapGraph): Promise<Record<"columns" | "rows", HeatmapSideExtent>> {
    const placement = await place_heatmap(graph);
    return {
        columns: heatmap_side_extent(graph, placement, "columns"),
        rows: heatmap_side_extent(graph, placement, "rows"),
    };
}

// The pixels of the data area along a dimension whose shown entries have a cell size (if given).
function side_data_pixels(
    dimension: "width" | "height",
    cell_size: number | null,
    extent: HeatmapSideExtent,
): number | null {
    if (cell_size === null) {
        return null;
    }
    validate_dimension_is_above("cell_size", dimension, cell_size, 0, "float64");
    // A cell size computed by `heatmap_cell_size` is a 32-bit float, whose rounding error would make `ceil` add a
    // whole pixel to the data size it came from, so the pixels are rounded to a hundredth first.
    return Math.ceil(round_to_even((cell_size * extent.n_shown_entries + extent.gap_pixels) * 100) / 100);
}

// Validate that a dimension of a size option is above a minimum. The message names the option without a graph path, as
// SomeGraphs.jl's does.
function validate_dimension_is_above(
    option: "cell_size" | "data_size",
    dimension: "width" | "height",
    value: number,
    minimum: number,
    type: NumberType,
): void {
    validate_is_above([option, dimension], value, minimum, type, `${option}.${dimension}`);
}
