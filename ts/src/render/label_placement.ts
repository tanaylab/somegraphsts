// The placement of the labels of the points, next to their points, so they hide each other and the markers as little as
// possible. Everything is in pixels from the top left of the plot area, so the same placement serves both the figure
// and the page, which places the labels again for the plot area as Plotly draws it.

import type { LabelDirection } from "../schema/types.ts";

/** The number of angles tried for each label, spread evenly all around its point, starting at its direction. */
export const LABEL_ANGLES_COUNT = 24;

/** The lengths (in pixels) tried for the line from a point to its label, beyond its standoff. */
export const LABEL_LINE_LENGTHS: readonly number[] = [10, 20, 35, 55, 80, 110];

/**
 * The shifts tried for each label's box, sideways to its line's direction, in units of the box's own extent sideways:
 * 0 centers the box on the direction, and 1 or -1 moves it aside so its edge is on the direction.
 */
export const LABEL_BOX_SHIFTS: readonly number[] = [0, 1, -1];

/** The number of each label's cheapest places (by its own costs) which a joint move of two labels tries. */
export const LABEL_JOINT_PLACES_COUNT = 30;

// The costs of placing labels are in units of one hidden pixel. Each pixel of a label's box over another label or over
// a marker costs 1.

/**
 * The cost of each pixel of a label's box outside the plot area, where it may cover the tick labels, or be cut off at
 * the figure's edge.
 */
export const LABEL_OUTSIDE_PIXEL_COST = 2.0;

/** The cost of each thing a label's line crosses: another label's line, another label's box, or a marker. */
export const LABEL_LINE_CROSSING_COST = 100.0;

/** The cost of each degree of turning away from a label's direction. */
export const LABEL_TURN_COST = 0.5;

/** The cost of each degree of turning away from up, for a label of `AnyDirection`. It is low, so it breaks ties. */
export const LABEL_ANY_TURN_COST = 0.1;

/** The cost of each pixel of a label's line beyond the shortest length. */
export const LABEL_LENGTH_COST = 1.0;

/** The size (in pixels) of the grid cells used to find the markers near a label. */
export const LABEL_MARKERS_GRID_SIZE = 32;

/** The most rounds of improving the placement of the labels. */
export const LABEL_PLACEMENT_MAX_ROUNDS = 20;

/**
 * The screen angle (in degrees, counterclockwise from the right) of a label's `direction`, for its point.
 * `AnyDirection` gets the up direction. So does a point exactly at the center, on the diagonal, or at the corner which
 * its direction refers to.
 *
 * @param direction The direction of the label.
 * @param options The point (in pixels from the top left of the plot area), and the size of the plot area.
 * @returns The angle.
 */
export function label_direction_angle(
    direction: LabelDirection,
    options: {
        readonly point_x: number;
        readonly point_y: number;
        readonly plot_width: number;
        readonly plot_height: number;
    },
): number {
    const { point_x, point_y, plot_width, plot_height } = options;
    // Pixels up from the bottom of the plot area, so angles are counterclockwise.
    const point_up = plot_height - point_y;
    let delta_x: number;
    let delta_y: number;
    switch (direction) {
        case "AnyDirection":
        case "UpDirection":
            return 90.0;
        case "UpRightDirection":
            return 45.0;
        case "RightDirection":
            return 0.0;
        case "DownRightDirection":
            return -45.0;
        case "DownDirection":
            return -90.0;
        case "DownLeftDirection":
            return -135.0;
        case "LeftDirection":
            return 180.0;
        case "UpLeftDirection":
            return 135.0;
        case "AwayFromCenterDirection":
        case "TowardsCenterDirection": {
            const orientation = direction === "AwayFromCenterDirection" ? 1.0 : -1.0;
            delta_x = orientation * (point_x - plot_width / 2);
            delta_y = orientation * (point_up - plot_height / 2);
            break;
        }
        case "AwayFromRisingDiagonalDirection":
        case "TowardsRisingDiagonalDirection": {
            const orientation = direction === "AwayFromRisingDiagonalDirection" ? 1.0 : -1.0;
            const side = Math.sign(point_up * plot_width - point_x * plot_height);
            delta_x = -orientation * side * plot_height;
            delta_y = orientation * side * plot_width;
            break;
        }
        case "AwayFromFallingDiagonalDirection":
        case "TowardsFallingDiagonalDirection": {
            const orientation = direction === "AwayFromFallingDiagonalDirection" ? 1.0 : -1.0;
            const side = Math.sign(point_x * plot_height + point_up * plot_width - plot_width * plot_height);
            delta_x = orientation * side * plot_height;
            delta_y = orientation * side * plot_width;
            break;
        }
        case "AwayFromTopLeftDirection":
        case "TowardsTopLeftDirection": {
            const orientation = direction === "AwayFromTopLeftDirection" ? 1.0 : -1.0;
            delta_x = orientation * point_x;
            delta_y = orientation * (point_up - plot_height);
            break;
        }
        case "AwayFromTopRightDirection":
        case "TowardsTopRightDirection": {
            const orientation = direction === "AwayFromTopRightDirection" ? 1.0 : -1.0;
            delta_x = orientation * (point_x - plot_width);
            delta_y = orientation * (point_up - plot_height);
            break;
        }
        case "AwayFromBottomLeftDirection":
        case "TowardsBottomLeftDirection": {
            const orientation = direction === "AwayFromBottomLeftDirection" ? 1.0 : -1.0;
            delta_x = orientation * point_x;
            delta_y = orientation * point_up;
            break;
        }
        case "AwayFromBottomRightDirection":
        case "TowardsBottomRightDirection": {
            const orientation = direction === "AwayFromBottomRightDirection" ? 1.0 : -1.0;
            delta_x = orientation * (point_x - plot_width);
            delta_y = orientation * point_up;
            break;
        }
    }

    if (delta_x === 0 && delta_y === 0) {
        return 90.0;
    }
    // Adding zero turns a negative zero into a zero, so straight left is 180 rather than -180.
    return (Math.atan2(delta_y + 0.0, delta_x + 0.0) * 180) / Math.PI;
}

/**
 * The cost of each degree a label of a `direction` turns away from it: low for `AnyDirection`, so it only breaks ties.
 *
 * @param direction The direction of the label.
 * @returns The cost of a degree.
 */
export function label_turn_cost(direction: LabelDirection): number {
    return direction === "AnyDirection" ? LABEL_ANY_TURN_COST : LABEL_TURN_COST;
}

/** What {@link place_point_labels} places the labels from. All are in pixels from the top left of the plot area. */
export interface PointLabelsPlacementInputs {
    /** The X of the point of each label. */
    readonly x_per_label: ArrayLike<number>;
    /** The Y of the point of each label. */
    readonly y_per_label: ArrayLike<number>;
    /** The direction of each label (see {@link label_direction_angle}). */
    readonly angle_per_label: ArrayLike<number>;
    /** The cost of each degree each label turns away from its direction (see {@link label_turn_cost}). */
    readonly turn_cost_per_label: ArrayLike<number>;
    /** The width of the box of each label. */
    readonly width_per_label: ArrayLike<number>;
    /** The height of the box of each label. */
    readonly height_per_label: ArrayLike<number>;
    /** The distance from its point at which the line of each label starts. */
    readonly standoff_per_label: ArrayLike<number>;
    /** The X of the center of each marker. */
    readonly x_per_marker: ArrayLike<number>;
    /** The Y of the center of each marker. */
    readonly y_per_marker: ArrayLike<number>;
    /** The radius of each marker. */
    readonly radius_per_marker: ArrayLike<number>;
    /** The width of the plot area. */
    readonly plot_width: number;
    /** The height of the plot area. */
    readonly plot_height: number;
}

/**
 * The offset (`ax`, `ay`, in whole pixels) of the center of each label's box from its point, where Plotly draws it.
 *
 * Each label has a fixed set of candidate places: {@link LABEL_ANGLES_COUNT} angles all around its point, times the
 * {@link LABEL_LINE_LENGTHS}, times the {@link LABEL_BOX_SHIFTS} of its box sideways. A place costs 1 for each pixel of
 * its box over another label's box or over a marker, and {@link LABEL_OUTSIDE_PIXEL_COST} for each pixel outside the
 * plot area. A marker counts as its bounding square times pi / 4. A place costs {@link LABEL_LINE_CROSSING_COST} for
 * each thing its line crosses (another label's line or box, or a marker), and for each line which crosses its box. It
 * costs its label's turn cost for each degree its line turns from its direction, and {@link LABEL_LENGTH_COST} for each
 * pixel its line is longer than the shortest. A label's own marker doesn't count.
 *
 * The labels with the fewest places clear of all of these but the turn and the length are placed first, each in its
 * cheapest place. Then each round moves each label to its cheapest place. It also moves each pair of labels which
 * interact together to their cheapest pair of places, among their {@link LABEL_JOINT_PLACES_COUNT} cheapest places
 * each. This stops when a round changes nothing, or after {@link LABEL_PLACEMENT_MAX_ROUNDS} rounds. Ties go to the
 * earlier label and the earlier place, so the result is deterministic.
 *
 * @param inputs The labels, the markers and the plot area.
 * @returns The `ax` and the `ay` of each label.
 * @throws {Error} If the inputs of the labels or of the markers differ in length.
 */
export function place_point_labels(inputs: PointLabelsPlacementInputs): readonly [number[], number[]] {
    const n_labels = inputs.x_per_label.length;
    for (const per_label of [
        inputs.y_per_label,
        inputs.angle_per_label,
        inputs.turn_cost_per_label,
        inputs.width_per_label,
        inputs.height_per_label,
        inputs.standoff_per_label,
    ]) {
        if (per_label.length !== n_labels) {
            throw new Error(`internal error: ${String(per_label.length)} inputs of ${String(n_labels)} labels`);
        }
    }

    const candidates = label_candidates(inputs);
    add_labels_static_costs(candidates, inputs);
    const n_candidates = candidates.n_candidates;

    // The index of the place of each label, or -1 if it isn't placed yet.
    const place_per_label = new Array<number>(n_labels).fill(-1);

    // The cheapest places of each label by its own costs, which a joint move of two labels tries.
    const n_joint_places = Math.min(LABEL_JOINT_PLACES_COUNT, n_candidates);
    const joint_places_per_label = Array.from({ length: n_labels }, (_label, label_index) =>
        sorted_indices(candidates.cost.subarray(label_index * n_candidates, (label_index + 1) * n_candidates)).slice(
            0,
            n_joint_places,
        ),
    );

    const n_clear_places_per_label = Array.from({ length: n_labels }, (_label, label_index) =>
        candidates.is_clear
            .subarray(label_index * n_candidates, (label_index + 1) * n_candidates)
            .reduce((count, is_clear) => count + is_clear, 0),
    );
    for (const label_index of sorted_indices(n_clear_places_per_label)) {
        place_per_label[label_index] = cheapest_label_place(candidates, place_per_label, label_index)[0];
    }

    for (let round = 0; round < LABEL_PLACEMENT_MAX_ROUNDS; round += 1) {
        let did_move = false;

        for (let label_index = 0; label_index < n_labels; label_index += 1) {
            const current_cost = label_place_cost(
                candidates,
                place_per_label,
                label_index,
                place_per_label[label_index] as number,
            );
            const [place_index, place_cost] = cheapest_label_place(candidates, place_per_label, label_index);
            if (place_cost < current_cost) {
                place_per_label[label_index] = place_index;
                did_move = true;
            }
        }

        for (let first_label_index = 0; first_label_index < n_labels; first_label_index += 1) {
            for (
                let second_label_index = first_label_index + 1;
                second_label_index < n_labels;
                second_label_index += 1
            ) {
                if (
                    do_labels_interact(
                        candidates,
                        place_per_label,
                        joint_places_per_label,
                        first_label_index,
                        second_label_index,
                    ) &&
                    move_labels_together(
                        candidates,
                        place_per_label,
                        joint_places_per_label,
                        first_label_index,
                        second_label_index,
                    )
                ) {
                    did_move = true;
                }
            }
        }

        if (!did_move) {
            break;
        }
    }

    const positions = place_per_label.map((place_index, label_index) => label_index * n_candidates + place_index);
    return [
        positions.map((position) => candidates.ax[position] as number),
        positions.map((position) => candidates.ay[position] as number),
    ];
}

// The indices of the `values`, sorted by their values. The sort is stable, so ties keep the indices' order.
function sorted_indices(values: ArrayLike<number>): number[] {
    return Array.from({ length: values.length }, (_value, index) => index).sort(
        (first, second) => (values[first] as number) - (values[second] as number),
    );
}

// The candidate places of the labels (see `place_point_labels`). Each array has an entry per place of each label, at
// `label_index * n_candidates + place_index`: the offset of its box's center from its point (`ax`, `ay`), its box
// (`left`, `top`, `right`, `bottom`), its line (from `line_start_x`, `line_start_y` to `line_end_x`, `line_end_y`), its
// cost, and whether it is clear of the markers and inside the plot area (1 or 0). All are in pixels from the top left
// of the plot area.
interface LabelCandidates {
    readonly n_candidates: number;
    readonly ax: Int32Array;
    readonly ay: Int32Array;
    readonly left: Float64Array;
    readonly top: Float64Array;
    readonly right: Float64Array;
    readonly bottom: Float64Array;
    readonly line_start_x: Float64Array;
    readonly line_start_y: Float64Array;
    readonly line_end_x: Float64Array;
    readonly line_end_y: Float64Array;
    readonly cost: Float64Array;
    readonly is_clear: Uint8Array;
}

// The candidate places of the labels. The cost holds only the turn and length costs, and every place is clear, until
// `add_labels_static_costs` adds the rest.
function label_candidates(inputs: PointLabelsPlacementInputs): LabelCandidates {
    const n_labels = inputs.x_per_label.length;
    const n_candidates = LABEL_ANGLES_COUNT * LABEL_LINE_LENGTHS.length * LABEL_BOX_SHIFTS.length;
    const angle_step = 360 / LABEL_ANGLES_COUNT;
    const shortest_line_length = Math.min(...LABEL_LINE_LENGTHS);
    const size = n_candidates * n_labels;
    const candidates: LabelCandidates = {
        n_candidates,
        ax: new Int32Array(size),
        ay: new Int32Array(size),
        left: new Float64Array(size),
        top: new Float64Array(size),
        right: new Float64Array(size),
        bottom: new Float64Array(size),
        line_start_x: new Float64Array(size),
        line_start_y: new Float64Array(size),
        line_end_x: new Float64Array(size),
        line_end_y: new Float64Array(size),
        cost: new Float64Array(size),
        is_clear: new Uint8Array(size).fill(1),
    };

    for (let label_index = 0; label_index < n_labels; label_index += 1) {
        const point_x = inputs.x_per_label[label_index] as number;
        const point_y = inputs.y_per_label[label_index] as number;
        const angle = inputs.angle_per_label[label_index] as number;
        const turn_cost = inputs.turn_cost_per_label[label_index] as number;
        const half_width = (inputs.width_per_label[label_index] as number) / 2;
        const half_height = (inputs.height_per_label[label_index] as number) / 2;
        const standoff = inputs.standoff_per_label[label_index] as number;

        let position = label_index * n_candidates;
        for (let turn_index = 0; turn_index < LABEL_ANGLES_COUNT; turn_index += 1) {
            // The steps from the direction are 0, -1, 1, -2, 2, ...
            const turn_steps = turn_index % 2 === 1 ? -(turn_index + 1) / 2 : turn_index / 2;
            const radians = ((angle + turn_steps * angle_step) * Math.PI) / 180;
            const direction_x = Math.cos(radians);
            const direction_y = -Math.sin(radians);
            // The box may slide sideways (across the direction), as far as its own extent across it.
            const across_x = -direction_y;
            const across_y = direction_x;
            const across_extent = half_width * Math.abs(across_x) + half_height * Math.abs(across_y);

            for (const line_length of LABEL_LINE_LENGTHS) {
                for (const box_shift of LABEL_BOX_SHIFTS) {
                    const center_distance =
                        standoff + line_length + box_edge_distance(direction_x, direction_y, half_width, half_height);
                    // Adding zero turns a negative zero into a zero, so the line's angle below is that of an integer.
                    const ax = Math.round(center_distance * direction_x + box_shift * across_extent * across_x) + 0;
                    const ay = Math.round(center_distance * direction_y + box_shift * across_extent * across_y) + 0;
                    const center_x = point_x + ax;
                    const center_y = point_y + ay;

                    // Plotly draws the line from the point towards the box's center, up to the box's edge.
                    const offset_length = Math.sqrt(ax * ax + ay * ay);
                    const line_direction_x = ax / offset_length;
                    const line_direction_y = ay / offset_length;
                    const edge_distance = box_edge_distance(
                        line_direction_x,
                        line_direction_y,
                        half_width,
                        half_height,
                    );

                    candidates.ax[position] = ax;
                    candidates.ay[position] = ay;
                    candidates.left[position] = center_x - half_width;
                    candidates.top[position] = center_y - half_height;
                    candidates.right[position] = center_x + half_width;
                    candidates.bottom[position] = center_y + half_height;
                    candidates.line_start_x[position] = point_x + standoff * line_direction_x;
                    candidates.line_start_y[position] = point_y + standoff * line_direction_y;
                    candidates.line_end_x[position] = center_x - edge_distance * line_direction_x;
                    candidates.line_end_y[position] = center_y - edge_distance * line_direction_y;
                    // The turn is of the line (towards the box's center), which a sideways box bends away from the ray.
                    const line_angle = (Math.atan2(-ay, ax) * 180) / Math.PI;
                    const turn = Math.abs(modulo(line_angle - angle + 180, 360) - 180);
                    candidates.cost[position] =
                        turn * turn_cost + (line_length - shortest_line_length) * LABEL_LENGTH_COST;
                    position += 1;
                }
            }
        }
    }

    return candidates;
}

// The remainder of a `value` divided by a positive `modulus`, from 0 up to the modulus (as Julia's `mod`).
function modulo(value: number, modulus: number): number {
    const remainder = value % modulus;
    return remainder < 0 ? remainder + modulus : remainder;
}

/**
 * The distance from the center of a box to its edge, in a direction.
 *
 * @param direction_x The X of the direction (a unit vector).
 * @param direction_y The Y of the direction.
 * @param half_width Half the width of the box.
 * @param half_height Half the height of the box.
 * @returns The distance.
 */
export function box_edge_distance(
    direction_x: number,
    direction_y: number,
    half_width: number,
    half_height: number,
): number {
    if (direction_x === 0) {
        return half_height;
    } else if (direction_y === 0) {
        return half_width;
    }
    return Math.min(half_width / Math.abs(direction_x), half_height / Math.abs(direction_y));
}

// Add to the cost of each candidate place of each label the penalties which don't depend on the other labels: its box
// over a marker or outside the plot area, and its line over a marker. A label's own marker, whose center is at its
// point (to a thousandth of a pixel, since they may be computed apart), doesn't count.
function add_labels_static_costs(candidates: LabelCandidates, inputs: PointLabelsPlacementInputs): void {
    const { x_per_label, y_per_label, x_per_marker, y_per_marker, radius_per_marker, plot_width, plot_height } = inputs;
    const n_markers = x_per_marker.length;
    if (y_per_marker.length !== n_markers || radius_per_marker.length !== n_markers) {
        throw new Error(`internal error: inputs of ${String(n_markers)} markers differ in length`);
    }

    // The indices of the markers whose centers are in each grid cell.
    const markers_per_cell = new Map<string, number[]>();
    for (let marker_index = 0; marker_index < n_markers; marker_index += 1) {
        const cell = grid_cell_key(
            Math.floor((x_per_marker[marker_index] as number) / LABEL_MARKERS_GRID_SIZE),
            Math.floor((y_per_marker[marker_index] as number) / LABEL_MARKERS_GRID_SIZE),
        );
        let cell_markers = markers_per_cell.get(cell);
        if (cell_markers === undefined) {
            cell_markers = [];
            markers_per_cell.set(cell, cell_markers);
        }
        cell_markers.push(marker_index);
    }
    let largest_radius = 0.0;
    for (let marker_index = 0; marker_index < n_markers; marker_index += 1) {
        largest_radius = Math.max(largest_radius, radius_per_marker[marker_index] as number);
    }

    const n_candidates = candidates.n_candidates;
    for (let label_index = 0; label_index < x_per_label.length; label_index += 1) {
        const point_x = x_per_label[label_index] as number;
        const point_y = y_per_label[label_index] as number;
        for (let position = label_index * n_candidates; position < (label_index + 1) * n_candidates; position += 1) {
            const left = candidates.left[position] as number;
            const top = candidates.top[position] as number;
            const right = candidates.right[position] as number;
            const bottom = candidates.bottom[position] as number;
            const line_start_x = candidates.line_start_x[position] as number;
            const line_start_y = candidates.line_start_y[position] as number;
            const line_end_x = candidates.line_end_x[position] as number;
            const line_end_y = candidates.line_end_y[position] as number;

            const box_area = (right - left) * (bottom - top);
            let cost =
                LABEL_OUTSIDE_PIXEL_COST *
                (box_area - overlap_area(left, top, right, bottom, 0, 0, plot_width, plot_height));

            // The line ends at the box, so one search covers both.
            const first_cell_x = Math.floor((Math.min(left, line_start_x) - largest_radius) / LABEL_MARKERS_GRID_SIZE);
            const last_cell_x = Math.floor((Math.max(right, line_start_x) + largest_radius) / LABEL_MARKERS_GRID_SIZE);
            const first_cell_y = Math.floor((Math.min(top, line_start_y) - largest_radius) / LABEL_MARKERS_GRID_SIZE);
            const last_cell_y = Math.floor((Math.max(bottom, line_start_y) + largest_radius) / LABEL_MARKERS_GRID_SIZE);
            for (let cell_x = first_cell_x; cell_x <= last_cell_x; cell_x += 1) {
                for (let cell_y = first_cell_y; cell_y <= last_cell_y; cell_y += 1) {
                    for (const marker_index of markers_per_cell.get(grid_cell_key(cell_x, cell_y)) ?? []) {
                        const marker_x = x_per_marker[marker_index] as number;
                        const marker_y = y_per_marker[marker_index] as number;
                        if (Math.abs(marker_x - point_x) < 1e-3 && Math.abs(marker_y - point_y) < 1e-3) {
                            continue;
                        }
                        const radius = radius_per_marker[marker_index] as number;
                        cost +=
                            (overlap_area(
                                left,
                                top,
                                right,
                                bottom,
                                marker_x - radius,
                                marker_y - radius,
                                marker_x + radius,
                                marker_y + radius,
                            ) *
                                Math.PI) /
                            4;
                        if (
                            is_segment_over_circle(
                                line_start_x,
                                line_start_y,
                                line_end_x,
                                line_end_y,
                                marker_x,
                                marker_y,
                                radius,
                            )
                        ) {
                            cost += LABEL_LINE_CROSSING_COST;
                        }
                    }
                }
            }

            candidates.cost[position] = (candidates.cost[position] as number) + cost;
            candidates.is_clear[position] = cost === 0 ? 1 : 0;
        }
    }
}

// The key of the grid cell at the `cell_x` column and `cell_y` row.
function grid_cell_key(cell_x: number, cell_y: number): string {
    return `${String(cell_x)},${String(cell_y)}`;
}

/**
 * Whether a segment passes over a circle (touching doesn't count). A segment of no length is over the circle if its
 * point is.
 *
 * @param start_x The X of the segment's start.
 * @param start_y The Y of the segment's start.
 * @param end_x The X of the segment's end.
 * @param end_y The Y of the segment's end.
 * @param center_x The X of the circle's center.
 * @param center_y The Y of the circle's center.
 * @param radius The circle's radius.
 * @returns Whether the segment is over the circle.
 */
export function is_segment_over_circle(
    start_x: number,
    start_y: number,
    end_x: number,
    end_y: number,
    center_x: number,
    center_y: number,
    radius: number,
): boolean {
    const delta_x = end_x - start_x;
    const delta_y = end_y - start_y;
    const squared_length = delta_x * delta_x + delta_y * delta_y;
    const fraction =
        squared_length === 0
            ? 0.0
            : Math.min(
                  Math.max(((center_x - start_x) * delta_x + (center_y - start_y) * delta_y) / squared_length, 0),
                  1,
              );
    const nearest_x = start_x + fraction * delta_x;
    const nearest_y = start_y + fraction * delta_y;
    return (
        (nearest_x - center_x) * (nearest_x - center_x) + (nearest_y - center_y) * (nearest_y - center_y) <
        radius * radius
    );
}

// The cheapest place of a label, given the places of the other labels (ignoring those not placed yet), and its cost.
function cheapest_label_place(
    candidates: LabelCandidates,
    place_per_label: readonly number[],
    label_index: number,
): readonly [number, number] {
    let best_place_index = -1;
    let best_cost = Infinity;
    for (let place_index = 0; place_index < candidates.n_candidates; place_index += 1) {
        const cost = label_place_cost(candidates, place_per_label, label_index, place_index);
        if (cost < best_cost) {
            best_place_index = place_index;
            best_cost = cost;
        }
    }
    return [best_place_index, best_cost];
}

// The cost of a label in a place, given the places of the other labels (ignoring those not placed yet).
function label_place_cost(
    candidates: LabelCandidates,
    place_per_label: readonly number[],
    label_index: number,
    place_index: number,
): number {
    let cost = candidates.cost[label_index * candidates.n_candidates + place_index] as number;
    place_per_label.forEach((other_place_index, other_label_index) => {
        if (other_label_index !== label_index && other_place_index >= 0) {
            cost += labels_pair_cost(candidates, place_index, label_index, other_place_index, other_label_index);
        }
    });
    return cost;
}

// Whether two labels interact: they cost each other something in their current places, or one is in the way of one of
// the other's cheapest places (its `joint_places_per_label`).
function do_labels_interact(
    candidates: LabelCandidates,
    place_per_label: readonly number[],
    joint_places_per_label: readonly (readonly number[])[],
    first_label_index: number,
    second_label_index: number,
): boolean {
    const first_place_index = place_per_label[first_label_index] as number;
    const second_place_index = place_per_label[second_label_index] as number;
    return (
        labels_pair_cost(candidates, first_place_index, first_label_index, second_place_index, second_label_index) >
            0 ||
        (joint_places_per_label[first_label_index] as readonly number[]).some(
            (place_index) =>
                labels_pair_cost(candidates, place_index, first_label_index, second_place_index, second_label_index) >
                0,
        ) ||
        (joint_places_per_label[second_label_index] as readonly number[]).some(
            (place_index) =>
                labels_pair_cost(candidates, first_place_index, first_label_index, place_index, second_label_index) > 0,
        )
    );
}

// Move two labels together to their cheapest pair of places, if it is cheaper than their current places. Each label
// tries its current place and its cheapest places (its `joint_places_per_label`). Return whether they moved.
function move_labels_together(
    candidates: LabelCandidates,
    place_per_label: number[],
    joint_places_per_label: readonly (readonly number[])[],
    first_label_index: number,
    second_label_index: number,
): boolean {
    const current_first_place_index = place_per_label[first_label_index] as number;
    const current_second_place_index = place_per_label[second_label_index] as number;
    const first_places = [
        current_first_place_index,
        ...(joint_places_per_label[first_label_index] as readonly number[]),
    ];
    const second_places = [
        current_second_place_index,
        ...(joint_places_per_label[second_label_index] as readonly number[]),
    ];

    // The cost of each tried place of each of the two labels, without the cost of the pair itself.
    const first_cost_per_place = first_places.map(
        (place_index) =>
            label_place_cost(candidates, place_per_label, first_label_index, place_index) -
            labels_pair_cost(
                candidates,
                place_index,
                first_label_index,
                current_second_place_index,
                second_label_index,
            ),
    );
    const second_cost_per_place = second_places.map(
        (place_index) =>
            label_place_cost(candidates, place_per_label, second_label_index, place_index) -
            labels_pair_cost(candidates, place_index, second_label_index, current_first_place_index, first_label_index),
    );

    // The current places come first, so they win ties.
    let best_first_place_index = current_first_place_index;
    let best_second_place_index = current_second_place_index;
    let best_cost = Infinity;
    first_places.forEach((first_place_index, first_position) => {
        second_places.forEach((second_place_index, second_position) => {
            const cost =
                (first_cost_per_place[first_position] as number) +
                (second_cost_per_place[second_position] as number) +
                labels_pair_cost(
                    candidates,
                    first_place_index,
                    first_label_index,
                    second_place_index,
                    second_label_index,
                );
            if (cost < best_cost) {
                best_cost = cost;
                best_first_place_index = first_place_index;
                best_second_place_index = second_place_index;
            }
        });
    });

    place_per_label[first_label_index] = best_first_place_index;
    place_per_label[second_label_index] = best_second_place_index;
    return (
        best_first_place_index !== current_first_place_index || best_second_place_index !== current_second_place_index
    );
}

// The cost of two labels in their places: the pixels where their boxes overlap, their lines crossing, and each line
// crossing the other's box.
function labels_pair_cost(
    candidates: LabelCandidates,
    first_place_index: number,
    first_label_index: number,
    second_place_index: number,
    second_label_index: number,
): number {
    const first_position = first_label_index * candidates.n_candidates + first_place_index;
    const second_position = second_label_index * candidates.n_candidates + second_place_index;
    let cost = overlap_area(
        candidates.left[first_position] as number,
        candidates.top[first_position] as number,
        candidates.right[first_position] as number,
        candidates.bottom[first_position] as number,
        candidates.left[second_position] as number,
        candidates.top[second_position] as number,
        candidates.right[second_position] as number,
        candidates.bottom[second_position] as number,
    );
    if (do_lines_cross(candidates, first_position, second_position)) {
        cost += LABEL_LINE_CROSSING_COST;
    }
    if (does_line_cross_box(candidates, first_position, second_position)) {
        cost += LABEL_LINE_CROSSING_COST;
    }
    if (does_line_cross_box(candidates, second_position, first_position)) {
        cost += LABEL_LINE_CROSSING_COST;
    }
    return cost;
}

// The area (in square pixels) where two boxes overlap, 0 if they don't (touching doesn't count).
function overlap_area(
    first_left: number,
    first_top: number,
    first_right: number,
    first_bottom: number,
    second_left: number,
    second_top: number,
    second_right: number,
    second_bottom: number,
): number {
    const overlap_width = Math.min(first_right, second_right) - Math.max(first_left, second_left);
    const overlap_height = Math.min(first_bottom, second_bottom) - Math.max(first_top, second_top);
    return overlap_width > 0 && overlap_height > 0 ? overlap_width * overlap_height : 0.0;
}

// Whether the lines of two labels in their places (at their `first_position` and `second_position` in the candidates)
// cross (touching doesn't count).
function do_lines_cross(candidates: LabelCandidates, first_position: number, second_position: number): boolean {
    const first_start_x = candidates.line_start_x[first_position] as number;
    const first_start_y = candidates.line_start_y[first_position] as number;
    const first_end_x = candidates.line_end_x[first_position] as number;
    const first_end_y = candidates.line_end_y[first_position] as number;
    const second_start_x = candidates.line_start_x[second_position] as number;
    const second_start_y = candidates.line_start_y[second_position] as number;
    const second_end_x = candidates.line_end_x[second_position] as number;
    const second_end_y = candidates.line_end_y[second_position] as number;
    return (
        turn_sign(first_start_x, first_start_y, first_end_x, first_end_y, second_start_x, second_start_y) *
            turn_sign(first_start_x, first_start_y, first_end_x, first_end_y, second_end_x, second_end_y) <
            0 &&
        turn_sign(second_start_x, second_start_y, second_end_x, second_end_y, first_start_x, first_start_y) *
            turn_sign(second_start_x, second_start_y, second_end_x, second_end_y, first_end_x, first_end_y) <
            0
    );
}

// The sign of the turn from the segment from (`start_x`, `start_y`) to (`end_x`, `end_y`) towards a point.
function turn_sign(
    start_x: number,
    start_y: number,
    end_x: number,
    end_y: number,
    point_x: number,
    point_y: number,
): number {
    return Math.sign((end_x - start_x) * (point_y - start_y) - (end_y - start_y) * (point_x - start_x));
}

// Whether the line of one label in its place (at its `line_position` in the candidates) passes through the box of
// another label in its place (at its `box_position`). Touching doesn't count.
function does_line_cross_box(candidates: LabelCandidates, line_position: number, box_position: number): boolean {
    const start_x = candidates.line_start_x[line_position] as number;
    const start_y = candidates.line_start_y[line_position] as number;
    const delta_x = (candidates.line_end_x[line_position] as number) - start_x;
    const delta_y = (candidates.line_end_y[line_position] as number) - start_y;
    const left = candidates.left[box_position] as number;
    const top = candidates.top[box_position] as number;
    const right = candidates.right[box_position] as number;
    const bottom = candidates.bottom[box_position] as number;

    // Clip the line to the box (Liang-Barsky). The part inside the box is from `low_fraction` to `high_fraction`.
    let low_fraction = 0.0;
    let high_fraction = 1.0;
    for (const [delta, distance] of [
        [-delta_x, start_x - left],
        [delta_x, right - start_x],
        [-delta_y, start_y - top],
        [delta_y, bottom - start_y],
    ] as const) {
        if (delta === 0) {
            if (distance <= 0) {
                return false;
            }
        } else if (delta < 0) {
            low_fraction = Math.max(low_fraction, distance / delta);
        } else {
            high_fraction = Math.min(high_fraction, distance / delta);
        }
    }
    return low_fraction < high_fraction;
}
