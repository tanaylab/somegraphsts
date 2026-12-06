import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
    box_edge_distance,
    do_segments_cross,
    is_segment_over_circle,
    LABEL_ANY_TURN_COST,
    label_direction_angle,
    LABEL_MAX_COORDINATE,
    LABEL_MAX_SIZE,
    LABEL_TURN_COST,
    label_turn_cost,
    place_point_labels,
    type PointLabelsPlacementInputs,
} from "../src/render/label_placement.ts";
import { LABEL_DIRECTIONS, label_placement_case_inputs, type LabelPlacementCase } from "./label_placement_cases.ts";

// The random cases of the placement of labels, and the offsets of their labels. A placement which adds every cost, even
// those which are exactly 0, gives the same offsets. The cases have crowds, lines along one line, labels of one point,
// and coordinates beyond a million pixels.
interface LabelPlacementFixture {
    readonly cases: readonly (LabelPlacementCase & {
        readonly ax_per_label: readonly number[];
        readonly ay_per_label: readonly number[];
    })[];
}

const FIXTURE = JSON.parse(
    readFileSync(join(import.meta.dirname, "label_placement.json"), "utf8"),
) as LabelPlacementFixture;

// The box of a label, as left, top, right and bottom.
type Box = readonly [number, number, number, number];

// Place labels of 20 x 10 pixels, with a standoff of 5 pixels, in a 200 x 200 plot area.
function place(options: {
    readonly x_per_label: readonly number[];
    readonly y_per_label: readonly number[];
    readonly angle_per_label: readonly number[];
    readonly turn_cost?: number;
    readonly x_per_marker?: readonly number[];
    readonly y_per_marker?: readonly number[];
    readonly radius_per_marker?: readonly number[];
}): readonly [number[], number[]] {
    const n_labels = options.x_per_label.length;
    return place_point_labels({
        x_per_label: options.x_per_label,
        y_per_label: options.y_per_label,
        angle_per_label: options.angle_per_label,
        turn_cost_per_label: new Array<number>(n_labels).fill(options.turn_cost ?? LABEL_TURN_COST),
        width_per_label: new Array<number>(n_labels).fill(20),
        height_per_label: new Array<number>(n_labels).fill(10),
        standoff_per_label: new Array<number>(n_labels).fill(5),
        x_per_marker: options.x_per_marker ?? [],
        y_per_marker: options.y_per_marker ?? [],
        radius_per_marker: options.radius_per_marker ?? [],
        plot_width: 200,
        plot_height: 200,
    });
}

// The box of each label of 20 x 10 pixels in its place.
function boxes(
    x_per_label: readonly number[],
    y_per_label: readonly number[],
    placement: readonly [readonly number[], readonly number[]],
): Box[] {
    const [ax_per_label, ay_per_label] = placement;
    return x_per_label.map((x, index) => {
        const center_x = x + (ax_per_label[index] as number);
        const center_y = (y_per_label[index] as number) + (ay_per_label[index] as number);
        return [center_x - 10, center_y - 5, center_x + 10, center_y + 5];
    });
}

describe("label_direction_angle", () => {
    const plot = { plot_width: 200, plot_height: 100 };

    it("gives the fixed directions", () => {
        const point = { point_x: 30, point_y: 70, ...plot };
        assert.equal(label_direction_angle("AnyDirection", point), 90);
        assert.equal(label_direction_angle("UpDirection", point), 90);
        assert.equal(label_direction_angle("UpRightDirection", point), 45);
        assert.equal(label_direction_angle("RightDirection", point), 0);
        assert.equal(label_direction_angle("DownRightDirection", point), -45);
        assert.equal(label_direction_angle("DownDirection", point), -90);
        assert.equal(label_direction_angle("DownLeftDirection", point), -135);
        assert.equal(label_direction_angle("LeftDirection", point), 180);
        assert.equal(label_direction_angle("UpLeftDirection", point), 135);
    });

    // A point right of the center. Straight left is 180, not -180.
    it("points away from or towards the center", () => {
        const point = { point_x: 150, point_y: 50, ...plot };
        assert.equal(label_direction_angle("AwayFromCenterDirection", point), 0);
        assert.equal(label_direction_angle("TowardsCenterDirection", point), 180);
    });

    // A point below both diagonals. On the screen, a diagonal of a 200 x 100 area runs 2 across for each 1 up.
    it("points across the diagonals", () => {
        const point = { point_x: 150, point_y: 90, ...plot };
        assert.equal(label_direction_angle("AwayFromRisingDiagonalDirection", point), degrees(-200, 100));
        assert.equal(label_direction_angle("TowardsRisingDiagonalDirection", point), degrees(200, -100));
        assert.equal(label_direction_angle("AwayFromFallingDiagonalDirection", point), degrees(-200, -100));
        assert.equal(label_direction_angle("TowardsFallingDiagonalDirection", point), degrees(200, 100));
    });

    it("points away from or towards the corners", () => {
        const point = { point_x: 100, point_y: 50, ...plot };
        assert.equal(label_direction_angle("AwayFromTopLeftDirection", point), degrees(-50, 100));
        assert.equal(label_direction_angle("TowardsTopLeftDirection", point), degrees(50, -100));
        assert.equal(label_direction_angle("AwayFromTopRightDirection", point), degrees(-50, -100));
        assert.equal(label_direction_angle("TowardsTopRightDirection", point), degrees(50, 100));
        assert.equal(label_direction_angle("AwayFromBottomLeftDirection", point), degrees(50, 100));
        assert.equal(label_direction_angle("TowardsBottomLeftDirection", point), degrees(-50, -100));
        assert.equal(label_direction_angle("AwayFromBottomRightDirection", point), degrees(50, -100));
        assert.equal(label_direction_angle("TowardsBottomRightDirection", point), degrees(-50, 100));
    });

    it("points up at the center, on a diagonal, or at the corner it refers to", () => {
        const center = { point_x: 100, point_y: 50, ...plot };
        assert.equal(label_direction_angle("AwayFromCenterDirection", center), 90);
        assert.equal(label_direction_angle("AwayFromRisingDiagonalDirection", center), 90);
        assert.equal(label_direction_angle("TowardsFallingDiagonalDirection", center), 90);
        assert.equal(label_direction_angle("AwayFromTopLeftDirection", { point_x: 0, point_y: 0, ...plot }), 90);
        assert.equal(label_direction_angle("TowardsTopRightDirection", { point_x: 200, point_y: 0, ...plot }), 90);
        assert.equal(label_direction_angle("AwayFromBottomLeftDirection", { point_x: 0, point_y: 100, ...plot }), 90);
        assert.equal(label_direction_angle("TowardsBottomRightDirection", { point_x: 200, point_y: 100, ...plot }), 90);
    });
});

// The angle in degrees of a direction on the screen, counterclockwise from the right.
function degrees(delta_y: number, delta_x: number): number {
    return (Math.atan2(delta_y, delta_x) * 180) / Math.PI;
}

describe("label_turn_cost", () => {
    it("is low only for any direction", () => {
        assert.equal(label_turn_cost("AnyDirection"), LABEL_ANY_TURN_COST);
        assert.equal(label_turn_cost("UpDirection"), LABEL_TURN_COST);
    });
});

describe("box_edge_distance", () => {
    it("is half the box along an axis", () => {
        assert.equal(box_edge_distance(0, 1, 10, 5), 5);
        assert.equal(box_edge_distance(-1, 0, 10, 5), 10);
    });

    it("is to the nearer edge along a diagonal", () => {
        assert.equal(box_edge_distance(0.6, 0.8, 10, 5), 6.25);
    });
});

describe("is_segment_over_circle", () => {
    it("is over a circle the segment passes through", () => {
        assert.ok(is_segment_over_circle(0, 0, 10, 0, 5, 1, 2));
        assert.ok(!is_segment_over_circle(0, 0, 10, 0, 5, 3, 2));
    });

    it("is over a circle beyond its end only if its end is", () => {
        assert.ok(is_segment_over_circle(0, 0, 10, 0, 11, 0, 2));
        assert.ok(!is_segment_over_circle(0, 0, 10, 0, 13, 0, 2));
    });

    it("is over a circle for a segment of no length if its point is", () => {
        assert.ok(is_segment_over_circle(0, 0, 0, 0, 1, 0, 2));
        assert.ok(!is_segment_over_circle(0, 0, 0, 0, 3, 0, 2));
    });
});

describe("do_segments_cross", () => {
    it("is true for segments which cross", () => {
        assert.ok(do_segments_cross(0, 0, 10, 10, 0, 10, 10, 0));
    });

    it("is false for segments which only touch", () => {
        assert.ok(!do_segments_cross(0, 0, 10, 0, 5, 0, 5, 10));
        assert.ok(!do_segments_cross(0, 0, 10, 10, 10, 10, 20, 0));
    });

    // The segments are nearly on one line, and far apart. The rounding of their turns sees each cross the other's line.
    it("is false for segments far apart on nearly one line", () => {
        assert.ok(
            !do_segments_cross(
                92.4809070401712,
                177.7624858846366,
                -0.6741354343309549,
                92.99139723283965,
                -508.72513207173654,
                -369.3350097071994,
                -418.96109090194216,
                -287.6497322426865,
            ),
        );
    });
});

describe("place_point_labels", () => {
    // The shortest line, in the label's direction: 5 for the standoff, 10 for the line, and half the box.
    it("places a label alone on the shortest line in its direction", () => {
        assert.deepEqual(place({ x_per_label: [100], y_per_label: [100], angle_per_label: [90] }), [[0], [-20]]);
        assert.deepEqual(place({ x_per_label: [100], y_per_label: [100], angle_per_label: [0] }), [[25], [0]]);
    });

    it("places a label off a marker", () => {
        const placement = place({
            x_per_label: [100],
            y_per_label: [100],
            angle_per_label: [90],
            x_per_marker: [100, 100],
            y_per_marker: [100, 80],
            radius_per_marker: [4, 8],
        });
        const [left, top, right, bottom] = boxes([100], [100], placement)[0] as Box;
        assert.ok(!(left < 108 && 92 < right && top < 88 && 72 < bottom));
        assert.ok((placement[1][0] as number) < 0);
    });

    // Two markers are on the sides of the shortest place above the point. Going up, the label stays above on a longer
    // line. Going any direction, turning far aside is cheaper than the longer line.
    it("turns a label of any direction rather than lengthen its line", () => {
        const markers = { x_per_marker: [93, 107], y_per_marker: [80, 80], radius_per_marker: [3, 3] };
        assert.deepEqual(place({ x_per_label: [100], y_per_label: [100], angle_per_label: [90], ...markers }), [
            [0],
            [-30],
        ]);
        assert.deepEqual(
            place({
                x_per_label: [100],
                y_per_label: [100],
                angle_per_label: [90],
                turn_cost: LABEL_ANY_TURN_COST,
                ...markers,
            }),
            [[23], [-14]],
        );
    });

    // The label's own marker may be computed apart from its point, so it may be a hair off. It still doesn't count.
    it("ignores the label's own marker", () => {
        assert.deepEqual(
            place({
                x_per_label: [100],
                y_per_label: [100],
                angle_per_label: [90],
                x_per_marker: [100],
                y_per_marker: [99.999999],
                radius_per_marker: [5],
            }),
            [[0], [-20]],
        );
    });

    it("keeps a label inside the plot area", () => {
        const placement = place({ x_per_label: [100], y_per_label: [5], angle_per_label: [90] });
        const [left, top, right, bottom] = boxes([100], [5], placement)[0] as Box;
        assert.ok(0 <= left && 0 <= top && right <= 200 && bottom <= 200);
    });

    it("places a crowd of labels apart, the same way each time", () => {
        const x_per_label = [90, 95, 100, 105, 110, 95, 100, 105];
        const y_per_label = [100, 95, 90, 95, 100, 105, 110, 105];
        const angle_per_label = x_per_label.map((point_x, index) =>
            label_direction_angle("AwayFromCenterDirection", {
                point_x,
                point_y: y_per_label[index] as number,
                plot_width: 200,
                plot_height: 200,
            }),
        );
        const crowd = {
            x_per_label,
            y_per_label,
            angle_per_label,
            x_per_marker: x_per_label,
            y_per_marker: y_per_label,
            radius_per_marker: new Array<number>(8).fill(3),
        };
        const placement = place(crowd);
        assert.deepEqual(place(crowd), placement);

        const label_boxes = boxes(x_per_label, y_per_label, placement);
        label_boxes.forEach(([first_left, first_top, first_right, first_bottom], first_index) => {
            assert.ok(0 <= first_left && 0 <= first_top && first_right <= 200 && first_bottom <= 200);
            for (const [second_left, second_top, second_right, second_bottom] of label_boxes.slice(first_index + 1)) {
                assert.ok(
                    !(
                        first_left < second_right &&
                        second_left < first_right &&
                        first_top < second_bottom &&
                        second_top < first_bottom
                    ),
                );
            }
        });
    });

    // A crowd near the middle, and a few points at the edges and corners, a label of each direction. The expected
    // offsets are those of SomeGraphs.jl's placement. They come from its page's script, which its tests check against
    // its placement.
    it("places a label of each direction as SomeGraphs.jl does", () => {
        const n_labels = LABEL_DIRECTIONS.length;
        const plot_width = 300;
        const plot_height = 240;
        const numbers = (count: number, number_of: (index: number) => number): number[] =>
            Array.from({ length: count }, (_value, index) => number_of(index + 1));
        const x_per_label = [...numbers(n_labels - 4, (index) => 150 + 40 * Math.sin(1.7 * index)), 2, 298, 150, 5];
        const y_per_label = [...numbers(n_labels - 4, (index) => 120 + 30 * Math.cos(2.3 * index)), 3, 120, 238, 236];
        const placement = place_point_labels({
            x_per_label,
            y_per_label,
            angle_per_label: LABEL_DIRECTIONS.map((direction, index) =>
                label_direction_angle(direction, {
                    point_x: x_per_label[index] as number,
                    point_y: y_per_label[index] as number,
                    plot_width,
                    plot_height,
                }),
            ),
            turn_cost_per_label: LABEL_DIRECTIONS.map(label_turn_cost),
            width_per_label: numbers(n_labels, (index) => 20 + 3 * (index % 7)),
            height_per_label: numbers(n_labels, () => 14),
            standoff_per_label: numbers(n_labels, () => 6.5),
            x_per_marker: [...x_per_label, ...numbers(40, (index) => 150 + 60 * Math.sin(0.9 * index))],
            y_per_marker: [...y_per_label, ...numbers(40, (index) => 120 + 50 * Math.cos(1.3 * index))],
            radius_per_marker: numbers(n_labels + 40, () => 6.5),
            plot_width,
            plot_height,
        });
        assert.deepEqual(placement, [
            [35, 10, -47, 19, 41, -60, 6, -6, 0, 4, 1, 0, -26, -64, -4, 42, -37, -59, 23, 32, -25, -32, 33],
            [19, -94, -26, 27, 34, 7, -23, 37, 29, -51, 23, -53, 68, 36, -33, 5, -21, -6, 46, 6, 10, -5, -4],
        ]);
    });

    it("places the labels of random cases exactly as when it adds every cost", () => {
        for (const { ax_per_label, ay_per_label, ...label_case } of FIXTURE.cases) {
            assert.deepEqual(
                place_point_labels(label_placement_case_inputs(label_case)),
                [ax_per_label, ay_per_label],
                JSON.stringify(label_case),
            );
        }
    });

    it("places no labels", () => {
        assert.deepEqual(place({ x_per_label: [], y_per_label: [], angle_per_label: [] }), [[], []]);
    });

    it("requires an input per label", () => {
        assert.throws(
            () => place({ x_per_label: [100], y_per_label: [100], angle_per_label: [] }),
            new Error("internal error: 0 inputs of 1 labels"),
        );
    });

    it("requires inputs per marker of the same length", () => {
        assert.throws(
            () =>
                place({
                    x_per_label: [100],
                    y_per_label: [100],
                    angle_per_label: [90],
                    x_per_marker: [100],
                    y_per_marker: [],
                    radius_per_marker: [5],
                }),
            new Error("internal error: inputs of 1 markers differ in length"),
        );
    });

    // Two labels of 20 x 10 pixels, with a standoff of 5 pixels, each at its own marker, in a 200 x 200 plot area.
    const two_labels: PointLabelsPlacementInputs = {
        x_per_label: [80, 120],
        y_per_label: [100, 100],
        angle_per_label: [90, 90],
        turn_cost_per_label: [LABEL_TURN_COST, LABEL_TURN_COST],
        width_per_label: [20, 20],
        height_per_label: [10, 10],
        standoff_per_label: [5, 5],
        x_per_marker: [80, 120],
        y_per_marker: [100, 100],
        radius_per_marker: [5, 5],
        plot_width: 200,
        plot_height: 200,
    };

    it("requires finite inputs", () => {
        const cases: readonly (readonly [Partial<PointLabelsPlacementInputs>, string])[] = [
            [{ x_per_label: [Number.NaN, 120] }, "internal error: non-finite x_per_label[0]: NaN"],
            [{ angle_per_label: [90, -Infinity] }, "internal error: non-finite angle_per_label[1]: -Infinity"],
            [{ turn_cost_per_label: [Number.NaN, 0.5] }, "internal error: non-finite turn_cost_per_label[0]: NaN"],
            [{ width_per_label: [20, Infinity] }, "internal error: non-finite width_per_label[1]: Infinity"],
            [{ y_per_marker: [100, Number.NaN] }, "internal error: non-finite y_per_marker[1]: NaN"],
            [{ plot_height: Infinity }, "internal error: non-finite plot_height: Infinity"],
        ];
        for (const [changes, message] of cases) {
            assert.throws(() => place_point_labels({ ...two_labels, ...changes }), new Error(message));
        }
    });

    it("requires sizes which aren't negative", () => {
        const cases: readonly (readonly [Partial<PointLabelsPlacementInputs>, string])[] = [
            [{ height_per_label: [10, -10] }, "internal error: negative height_per_label[1]: -10"],
            [{ standoff_per_label: [-0.5, 5] }, "internal error: negative standoff_per_label[0]: -0.5"],
            [{ radius_per_marker: [5, -1] }, "internal error: negative radius_per_marker[1]: -1"],
            [{ plot_width: -200 }, "internal error: negative plot_width: -200"],
        ];
        for (const [changes, message] of cases) {
            assert.throws(() => place_point_labels({ ...two_labels, ...changes }), new Error(message));
        }
    });

    it("requires inputs which aren't too large", () => {
        const cases: readonly (readonly [Partial<PointLabelsPlacementInputs>, string])[] = [
            [{ angle_per_label: [1e308, 90] }, "internal error: too large angle_per_label[0]: 1e+308"],
            [{ angle_per_label: [90, -180.5] }, "internal error: too large angle_per_label[1]: -180.5"],
            [{ x_per_label: [80, 1e20] }, "internal error: too large x_per_label[1]: 100000000000000000000"],
            [{ y_per_marker: [-1e20, 100] }, "internal error: too large y_per_marker[0]: -100000000000000000000"],
            [{ width_per_label: [1e6, 20] }, "internal error: too large width_per_label[0]: 1000000"],
            [{ height_per_label: [10, LABEL_MAX_SIZE + 1] }, "internal error: too large height_per_label[1]: 10001"],
            [{ standoff_per_label: [1e308, 5] }, "internal error: too large standoff_per_label[0]: 1e+308"],
            [{ radius_per_marker: [5, 1e308] }, "internal error: too large radius_per_marker[1]: 1e+308"],
            [{ plot_height: 2 ** 54 }, "internal error: too large plot_height: 18014398509481984"],
        ];
        for (const [changes, message] of cases) {
            assert.throws(() => place_point_labels({ ...two_labels, ...changes }), new Error(message));
        }
    });

    // A point as far as allowed is in a grid cell whose index is still exact, so its label is placed.
    it("places labels with the largest inputs", () => {
        const placement = place_point_labels({
            ...two_labels,
            x_per_label: [LABEL_MAX_COORDINATE, 120],
            angle_per_label: [-180, 180],
            x_per_marker: [LABEL_MAX_COORDINATE, 120],
            plot_width: LABEL_MAX_COORDINATE,
        });
        for (const offsets of placement) {
            assert.equal(offsets.length, 2);
            assert.ok(offsets.every((offset) => Number.isInteger(offset)));
        }
    });
});
