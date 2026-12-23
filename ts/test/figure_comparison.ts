// The forms of Plotly figures and their sizes which the tests compare, and the comparison of values as parsed JSON.
// Numbers compare within a relative tolerance. Everything else compares exactly.

import type { PlotlyFigure } from "../src/render/common.ts";
import { type GraphSizes, to_wire } from "../src/schema/types.ts";

// A figure as JSON holds it: a parsed copy of its JSON text, in which each typed array (e.g. a row of the `z` of a
// heatmap) is a plain array, so a `NaN` in it is `null`.
export function json_figure(figure: PlotlyFigure): unknown {
    return JSON.parse(
        JSON.stringify(figure, (_key, value: unknown) =>
            ArrayBuffer.isView(value) ? Array.from(value as Float32Array) : value,
        ),
    );
}

// The sizes of a figure as JSON: the value of their wire form, an object of whole pixels per field.
export function json_sizes(sizes: GraphSizes): unknown {
    return (JSON.parse(to_wire(sizes).json) as { value: unknown }).value;
}

// A figure without the `uirevision` of its layout, which is of its graph's whole data, and without its `datarevision`,
// which is of all its arrays. The figures of 2 graphs whose data differs only in what isn't drawn are the same without
// them, and so are their layouts.
export function without_revisions(figure: PlotlyFigure): PlotlyFigure {
    return { ...figure, layout: { ...figure.layout, uirevision: null, datarevision: null } };
}

// The first path where 2 values differ, with the actual and the expected values there (`undefined` for a missing
// one).
export interface FigureDifference {
    readonly path: string;
    readonly actual: unknown;
    readonly expected: unknown;
}

// The relative difference within which numbers are the same: a few Float32 ulps.
const RELATIVE_TOLERANCE = 1e-6;

// The first difference between an actual value and an expected one, or `null` if they are the same. Objects are the
// same if they have the same keys, with the same values. Their keys are compared in sorted order. Arrays are the same
// if they have the same length, and the same values in the same order. Numbers are the same if they are equal (so
// `0` and `-0` are), both `NaN`, or within the relative tolerance. Anything else is the same if it is identical.
export function first_difference(actual: unknown, expected: unknown): FigureDifference | null {
    return difference_at(actual, expected, "");
}

// The first difference between 2 values at a path, or `null`.
function difference_at(actual: unknown, expected: unknown, path: string): FigureDifference | null {
    if (Array.isArray(actual) && Array.isArray(expected)) {
        return arrays_difference(actual, expected, path);
    }
    if (is_object(actual) && is_object(expected)) {
        return objects_difference(actual, expected, path);
    }
    if (typeof actual === "number" && typeof expected === "number") {
        return is_same_number(actual, expected) ? null : { path, actual, expected };
    }
    return actual === expected ? null : { path, actual, expected };
}

// The first difference between 2 arrays at a path, or `null`.
function arrays_difference(
    actual: readonly unknown[],
    expected: readonly unknown[],
    path: string,
): FigureDifference | null {
    if (actual.length !== expected.length) {
        return { path: `${path}.length`, actual: actual.length, expected: expected.length };
    }
    for (const [index, item] of actual.entries()) {
        const difference = difference_at(item, expected[index], `${path}[${String(index)}]`);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// The first difference between 2 objects at a path, or `null`.
function objects_difference(
    actual: Readonly<Record<string, unknown>>,
    expected: Readonly<Record<string, unknown>>,
    path: string,
): FigureDifference | null {
    const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort();
    for (const key of keys) {
        const key_path = path === "" ? key : `${path}.${key}`;
        if (!Object.hasOwn(actual, key) || !Object.hasOwn(expected, key)) {
            return { path: key_path, actual: actual[key], expected: expected[key] };
        }
        const difference = difference_at(actual[key], expected[key], key_path);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// Whether 2 numbers are the same.
function is_same_number(actual: number, expected: number): boolean {
    if (actual === expected || (Number.isNaN(actual) && Number.isNaN(expected))) {
        return true;
    }
    return Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(actual), Math.abs(expected));
}

// Whether a value is a JSON object.
function is_object(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
