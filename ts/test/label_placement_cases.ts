// Random cases of the placement of point labels, whose expected offsets are recorded in `label_placement.json`.

import {
    label_direction_angle,
    label_turn_cost,
    type PointLabelsPlacementInputs,
} from "../src/render/label_placement.ts";
import type { LabelDirection } from "../src/schema/types.ts";

/** The label directions, in the order of their type. */
export const LABEL_DIRECTIONS: readonly LabelDirection[] = [
    "AnyDirection",
    "UpDirection",
    "UpRightDirection",
    "RightDirection",
    "DownRightDirection",
    "DownDirection",
    "DownLeftDirection",
    "LeftDirection",
    "UpLeftDirection",
    "AwayFromCenterDirection",
    "TowardsCenterDirection",
    "AwayFromRisingDiagonalDirection",
    "TowardsRisingDiagonalDirection",
    "AwayFromFallingDiagonalDirection",
    "TowardsFallingDiagonalDirection",
    "AwayFromTopLeftDirection",
    "TowardsTopLeftDirection",
    "AwayFromTopRightDirection",
    "TowardsTopRightDirection",
    "AwayFromBottomLeftDirection",
    "TowardsBottomLeftDirection",
    "AwayFromBottomRightDirection",
    "TowardsBottomRightDirection",
];

/**
 * How the points of the labels of a random case are laid out: all over the plot area, crowded in one place, on one
 * line (with all labels in the direction along it), a few points with several labels each, far from the origin (beyond
 * a million pixels), or all over the plot area with the second label infinitely wide.
 */
export type LabelPointsLayout = "scattered" | "crowd" | "line" | "duplicates" | "far" | "infinite";

/** A random case of the placement of point labels. */
export interface LabelPlacementCase {
    /** The seed of its random numbers. */
    readonly seed: number;
    /** The number of its labels. */
    readonly n_labels: number;
    /** How its points are laid out. */
    readonly layout: LabelPointsLayout;
}

/**
 * The random cases whose offsets `label_placement.json` holds (see `make label_placement_fixture`): each of the first
 * four layouts with 1 up to 60 labels, then a few labels far from the origin, then a few with an infinitely wide label.
 * Their seeds count up from 100.
 */
export const LABEL_PLACEMENT_CASES: readonly LabelPlacementCase[] = [
    ...(["scattered", "crowd", "line", "duplicates"] as const).flatMap((layout) =>
        [1, 2, 5, 12, 30, 60].map((n_labels) => ({ n_labels, layout })),
    ),
    ...[2, 5].map((n_labels) => ({ n_labels, layout: "far" as const })),
    ...[3, 8].map((n_labels) => ({ n_labels, layout: "infinite" as const })),
].map((label_case, case_index) => ({ seed: 100 + case_index, ...label_case }));

// The directions along which the points of a line layout are, as the step from one point to the next.
const LINE_STEPS: readonly (readonly [LabelDirection, number, number])[] = [
    ["UpDirection", 0, -1],
    ["UpRightDirection", 1, -1],
    ["RightDirection", 1, 0],
    ["DownRightDirection", 1, 1],
    ["DownLeftDirection", -1, 1],
    ["UpLeftDirection", -1, -1],
];

/**
 * A generator of random numbers (mulberry32), the same for the same seed.
 *
 * @param seed The seed.
 * @returns A function which gives the next number, from 0 up to 1.
 */
export function random_numbers(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The inputs of the placement of the labels of a random case. The boxes are of whole and half pixels, as are the
 * standoffs. The markers are those of the points of the labels (as large as their standoffs), and up to three times as
 * many others all over the plot area.
 *
 * @param label_case The case.
 * @returns The inputs of {@link place_point_labels}.
 */
export function label_placement_case_inputs(label_case: LabelPlacementCase): PointLabelsPlacementInputs {
    const { n_labels, layout } = label_case;
    const random = random_numbers(label_case.seed);
    const is_far = layout === "far";
    const plot_width = is_far ? 4e6 : Math.round(100 + 900 * random());
    const plot_height = is_far ? 3e6 : Math.round(100 + 700 * random());

    const x_per_label: number[] = [];
    const y_per_label: number[] = [];
    const direction_per_label: LabelDirection[] = [];
    const random_direction = (): LabelDirection =>
        LABEL_DIRECTIONS[Math.floor(random() * LABEL_DIRECTIONS.length)] as LabelDirection;
    switch (layout) {
        case "scattered":
        case "far":
        case "infinite":
            for (let label_index = 0; label_index < n_labels; label_index += 1) {
                x_per_label.push(random() * plot_width);
                y_per_label.push(random() * plot_height);
                direction_per_label.push(random_direction());
            }
            break;
        case "crowd": {
            const center_x = plot_width * (0.2 + 0.6 * random());
            const center_y = plot_height * (0.2 + 0.6 * random());
            const spread = 20 + 100 * random();
            for (let label_index = 0; label_index < n_labels; label_index += 1) {
                x_per_label.push(center_x + spread * (random() - 0.5));
                y_per_label.push(center_y + spread * (random() - 0.5));
                direction_per_label.push(random_direction());
            }
            break;
        }
        case "line": {
            const [direction, step_x, step_y] = LINE_STEPS[Math.floor(random() * LINE_STEPS.length)] as readonly [
                LabelDirection,
                number,
                number,
            ];
            const start_x = step_x < 0 ? plot_width * 0.9 : step_x > 0 ? plot_width * 0.1 : plot_width * 0.5;
            const start_y = step_y < 0 ? plot_height * 0.9 : step_y > 0 ? plot_height * 0.1 : plot_height * 0.5;
            const length = 0.8 * Math.min(plot_width, plot_height);
            for (let label_index = 0; label_index < n_labels; label_index += 1) {
                const distance = random() * length;
                x_per_label.push(start_x + distance * step_x);
                y_per_label.push(start_y + distance * step_y);
                direction_per_label.push(direction);
            }
            break;
        }
        case "duplicates": {
            const n_points = Math.max(1, Math.floor(n_labels / 4));
            const point_xs = Array.from({ length: n_points }, () => random() * plot_width);
            const point_ys = Array.from({ length: n_points }, () => random() * plot_height);
            for (let label_index = 0; label_index < n_labels; label_index += 1) {
                const point_index = Math.floor(random() * n_points);
                x_per_label.push(point_xs[point_index] as number);
                y_per_label.push(point_ys[point_index] as number);
                direction_per_label.push(random_direction());
            }
            break;
        }
    }

    const width_per_label = x_per_label.map((_x, label_index) =>
        layout === "infinite" && label_index === 1 ? Infinity : Math.round(16 + 224 * random()) / 2,
    );
    const height_per_label = x_per_label.map(() => Math.round(20 + 40 * random()) / 2);
    const standoff_per_label = x_per_label.map(() => Math.round(16 * random()) / 2);
    const n_extra_markers = Math.floor(3 * n_labels * random());
    const x_per_marker = [...x_per_label, ...Array.from({ length: n_extra_markers }, () => random() * plot_width)];
    const y_per_marker = [...y_per_label, ...Array.from({ length: n_extra_markers }, () => random() * plot_height)];
    const radius_per_marker = [
        ...standoff_per_label,
        ...Array.from({ length: n_extra_markers }, () => 1 + 7 * random()),
    ];

    return {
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
        width_per_label,
        height_per_label,
        standoff_per_label,
        x_per_marker,
        y_per_marker,
        radius_per_marker,
        plot_width,
        plot_height,
    };
}
