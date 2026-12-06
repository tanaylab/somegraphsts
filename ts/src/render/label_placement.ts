// The placement of the labels of the points, next to their points, so they hide each other and the markers as little as
// possible. Everything is in pixels from the top left of the plot area, so the same placement serves both the figure
// and the page, which places the labels again for the plot area as Plotly draws it. The candidate places of the labels
// are computed here, and the WebAssembly module chooses among them.

import { type LabelPlaces, place_point_labels_arrays } from "../numerics.ts";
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
 * The largest size (in pixels) of a label's box or standoff, or of a marker's radius. The time to place a label grows
 * with the square of its sizes and of the radii of the markers.
 */
export const LABEL_MAX_SIZE = 10_000;

/**
 * The largest distance (in pixels) of a point or a marker from the top left of the plot area, and the largest size of
 * the plot area. Up to it, the grid cells of the markers are counted exactly.
 */
export const LABEL_MAX_COORDINATE = 2 ** 53;

// The most shapes of labels whose candidate places are kept. A full cache is emptied.
const MAX_CACHED_PLACES = 2_000;

// The candidate places of the shapes of labels computed so far, by their angles, turn costs, widths, heights and
// standoffs.
const cached_places = new Map<string, LabelPlaces>();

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
    /** The direction of each label (see {@link label_direction_angle}), from -180 to 180. */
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
 * The candidate places of each shape of label (its angle, turn cost, box and standoff) are computed once, and kept for
 * the next placements. The WebAssembly module chooses among them (see `somegraphs_place_point_labels` in the C API).
 *
 * @param inputs The labels, the markers and the plot area.
 * @returns The `ax` and the `ay` of each label.
 * @throws {Error} If the inputs of the labels or of the markers differ in length, or if an input isn't finite. Also
 * if a size (of a box, a standoff, a marker or the plot area) is negative. Also if an angle is beyond 180 either way,
 * if a size of a box, a standoff or a marker is above {@link LABEL_MAX_SIZE}, or if a coordinate or a size of the
 * plot area is beyond {@link LABEL_MAX_COORDINATE} either way. Also if the placement needs more memory than the
 * WebAssembly module can have.
 */
export function place_point_labels(inputs: PointLabelsPlacementInputs): readonly [number[], number[]] {
    validate_point_labels_inputs(inputs);
    const n_labels = inputs.x_per_label.length;

    // The places of each distinct shape, and the index of the shape of each label.
    const places_per_shape: LabelPlaces[] = [];
    const shape_indices = new Map<string, number>();
    const shape_per_label = new Uint32Array(n_labels);
    for (let label_index = 0; label_index < n_labels; label_index += 1) {
        const angle = inputs.angle_per_label[label_index] as number;
        const turn_cost = inputs.turn_cost_per_label[label_index] as number;
        const width = inputs.width_per_label[label_index] as number;
        const height = inputs.height_per_label[label_index] as number;
        const standoff = inputs.standoff_per_label[label_index] as number;
        const key = `${String(angle)} ${String(turn_cost)} ${String(width)} ${String(height)} ${String(standoff)}`;
        let shape_index = shape_indices.get(key);
        if (shape_index === undefined) {
            shape_index = places_per_shape.length;
            places_per_shape.push(shape_places(key, angle, turn_cost, width, height, standoff));
            shape_indices.set(key, shape_index);
        }
        shape_per_label[label_index] = shape_index;
    }

    const [ax_per_label, ay_per_label] = place_point_labels_arrays({
        x_per_label: inputs.x_per_label,
        y_per_label: inputs.y_per_label,
        standoff_per_label: inputs.standoff_per_label,
        shape_per_label,
        places_per_shape,
        x_per_marker: inputs.x_per_marker,
        y_per_marker: inputs.y_per_marker,
        radius_per_marker: inputs.radius_per_marker,
        plot_width: inputs.plot_width,
        plot_height: inputs.plot_height,
    });
    return [Array.from(ax_per_label), Array.from(ay_per_label)];
}

// Throw if the inputs of the labels or of the markers differ in length. Also if an input isn't finite, is a negative
// size, or is too large (see `place_point_labels`).
function validate_point_labels_inputs(inputs: PointLabelsPlacementInputs): void {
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
    const n_markers = inputs.x_per_marker.length;
    if (inputs.y_per_marker.length !== n_markers || inputs.radius_per_marker.length !== n_markers) {
        throw new Error(`internal error: inputs of ${String(n_markers)} markers differ in length`);
    }

    // The name of each input, its values, whether they are sizes, and the largest they may be either way.
    const named_inputs: readonly (readonly [string, ArrayLike<number>, boolean, number])[] = [
        ["x_per_label", inputs.x_per_label, false, LABEL_MAX_COORDINATE],
        ["y_per_label", inputs.y_per_label, false, LABEL_MAX_COORDINATE],
        ["angle_per_label", inputs.angle_per_label, false, 180],
        ["turn_cost_per_label", inputs.turn_cost_per_label, false, Infinity],
        ["width_per_label", inputs.width_per_label, true, LABEL_MAX_SIZE],
        ["height_per_label", inputs.height_per_label, true, LABEL_MAX_SIZE],
        ["standoff_per_label", inputs.standoff_per_label, true, LABEL_MAX_SIZE],
        ["x_per_marker", inputs.x_per_marker, false, LABEL_MAX_COORDINATE],
        ["y_per_marker", inputs.y_per_marker, false, LABEL_MAX_COORDINATE],
        ["radius_per_marker", inputs.radius_per_marker, true, LABEL_MAX_SIZE],
    ];
    for (const [name, values, is_size, largest] of named_inputs) {
        for (let index = 0; index < values.length; index += 1) {
            validate_point_labels_input(`${name}[${String(index)}]`, values[index] as number, is_size, largest);
        }
    }
    validate_point_labels_input("plot_width", inputs.plot_width, true, LABEL_MAX_COORDINATE);
    validate_point_labels_input("plot_height", inputs.plot_height, true, LABEL_MAX_COORDINATE);
}

// Throw if an input (at its `location`) isn't finite, if it is a size (`is_size`) and is negative, or if it is beyond
// the `largest` either way.
function validate_point_labels_input(location: string, value: number, is_size: boolean, largest: number): void {
    if (!Number.isFinite(value)) {
        throw new Error(`internal error: non-finite ${location}: ${String(value)}`);
    }
    if (is_size && value < 0) {
        throw new Error(`internal error: negative ${location}: ${String(value)}`);
    }
    if (Math.abs(value) > largest) {
        throw new Error(`internal error: too large ${location}: ${String(value)}`);
    }
}

// The candidate places of a shape of labels (by its `key`), from the cache, computing them if they aren't there.
function shape_places(
    key: string,
    angle: number,
    turn_cost: number,
    width: number,
    height: number,
    standoff: number,
): LabelPlaces {
    let places = cached_places.get(key);
    if (places === undefined) {
        places = label_places(angle, turn_cost, width, height, standoff);
        if (cached_places.size >= MAX_CACHED_PLACES) {
            cached_places.clear();
        }
        cached_places.set(key, places);
    }
    return places;
}

// The candidate places of a label of a shape (see `place_point_labels`): the offset of the box's center of each from
// its point, rounded to whole pixels, and its cost of turning and of lengthening the line.
function label_places(angle: number, turn_cost: number, width: number, height: number, standoff: number): LabelPlaces {
    const n_places = LABEL_ANGLES_COUNT * LABEL_LINE_LENGTHS.length * LABEL_BOX_SHIFTS.length;
    const angle_step = 360 / LABEL_ANGLES_COUNT;
    const shortest_line_length = Math.min(...LABEL_LINE_LENGTHS);
    const half_width = width / 2;
    const half_height = height / 2;
    const places: LabelPlaces = {
        half_width,
        half_height,
        ax_per_place: new Int32Array(n_places),
        ay_per_place: new Int32Array(n_places),
        cost_per_place: new Float64Array(n_places),
    };

    let place_index = 0;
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
                places.ax_per_place[place_index] = ax;
                places.ay_per_place[place_index] = ay;
                // The turn is of the line (towards the box's center), which a sideways box bends away from the ray.
                const line_angle = (Math.atan2(-ay, ax) * 180) / Math.PI;
                const turn = Math.abs(modulo(line_angle - angle + 180, 360) - 180);
                places.cost_per_place[place_index] =
                    turn * turn_cost + (line_length - shortest_line_length) * LABEL_LENGTH_COST;
                place_index += 1;
            }
        }
    }
    return places;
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
