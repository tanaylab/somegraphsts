// The heartbeats of the page, for a driver which watches the export page work (see the usage page). The driver defines
// the global function `somegraphs_beat`, and the page calls it with the text of each beat. A page without it (any page
// but the export page) beats nothing.

import type { PlotlyFigure } from "./render/common.ts";

// The least time between 2 beats of work, in milliseconds.
const BEAT_INTERVAL = 1000;

// The time of the last beat which the page sent, in milliseconds (see `performance.now`).
let last_beat_time = Number.NEGATIVE_INFINITY;

// The units of work (see `count_work`) between 2 checks of the clock. The slowest unit takes about 0.4 microseconds,
// so the clock is checked every few milliseconds.
const UNITS_PER_CHECK = 10_000;

// The units of work counted since the last check of the clock.
let n_units_since_check = 0;

/** The number of values which a long loop processes between 2 counts of its work (see {@link count_work}). */
export const WORK_CHUNK_SIZE = 10_000;

/**
 * Count units of the page's own work, and try to beat (see `beat`) once per 10,000 units. A unit is a value (a number,
 * a character of a string, a byte) which the work processed. A count is the size of the work which a step did, so the
 * clock is checked often enough whatever the sizes of the steps.
 *
 * @param n_units The number of units of work done since the last count.
 */
export function count_work(n_units: number): void {
    n_units_since_check += n_units;
    if (n_units_since_check >= UNITS_PER_CHECK) {
        n_units_since_check = 0;
        beat();
    }
}

/**
 * Whether the page beats, that is, whether the driver defined the global function `somegraphs_beat`.
 *
 * @returns Whether the page beats.
 */
export function is_beating(): boolean {
    return beat_sender() !== undefined;
}

/** Send a beat of work (`{"kind": "work"}`), unless the page sent a beat in the last second. */
export function beat(): void {
    const send = beat_sender();
    const now = performance.now();
    if (send !== undefined && now - last_beat_time >= BEAT_INTERVAL) {
        last_beat_time = now;
        send(JSON.stringify({ kind: "work" }));
    }
}

/**
 * Announce that Plotly is about to draw a figure, which beats nothing while it draws: send a beat of the draw, with
 * the number of the figure's data entries (`{"kind": "draw", "n_entries": ...}`). The driver allows a draw a time by
 * its number of entries. It is sent before every draw.
 *
 * @param figure The figure.
 */
export function announce_draw(figure: { readonly data: unknown }): void {
    const send = beat_sender();
    if (send !== undefined) {
        last_beat_time = performance.now();
        send(JSON.stringify({ kind: "draw", n_entries: figure_entries(figure) }));
    }
}

// The global function which sends a beat to the driver, if the driver defined it.
function beat_sender(): ((text: string) => void) | undefined {
    const send = (globalThis as { somegraphs_beat?: unknown }).somegraphs_beat;
    return typeof send === "function" ? (send as (text: string) => void) : undefined;
}

// The number of the data entries of a figure: of each trace, the most values in its `x`, `y` or `z` (all the cells of
// a matrix). A figure as its JSON holds it may write an array as Plotly's `{"dtype": ..., "bdata": ...}`.
function figure_entries(figure: { readonly data: unknown }): number {
    const traces = Array.isArray(figure.data) ? (figure.data as PlotlyFigure["data"]) : [];
    let n_entries = 0;
    for (const trace of traces) {
        n_entries += Math.max(array_entries(trace["x"]), array_entries(trace["y"]), array_entries(trace["z"]));
    }
    return n_entries;
}

// The bytes per value of each dtype of Plotly's typed arrays.
const DTYPE_SIZES: Readonly<Record<string, number>> = { f4: 4, f8: 8, i1: 1, u1: 1, i2: 2, u2: 2, i4: 4, u4: 4 };

// The number of values of an array of a trace: of an array (of the values of each of its rows, if it is a matrix), a
// typed array, or Plotly's typed array. Anything else has none.
function array_entries(values: unknown): number {
    if (ArrayBuffer.isView(values) && !(values instanceof DataView)) {
        return (values as unknown as ArrayLike<number>).length;
    }
    if (Array.isArray(values)) {
        let n_entries = 0;
        for (const value of values) {
            n_entries += Array.isArray(value) || ArrayBuffer.isView(value) ? array_entries(value) : 1;
        }
        return n_entries;
    }
    if (typeof values === "object" && values !== null && "bdata" in values && "dtype" in values) {
        const { bdata, dtype } = values as { readonly bdata: unknown; readonly dtype: unknown };
        const size = typeof dtype === "string" ? DTYPE_SIZES[dtype] : undefined;
        if (typeof bdata === "string" && size !== undefined) {
            const n_padding = bdata.endsWith("==") ? 2 : bdata.endsWith("=") ? 1 : 0;
            return Math.floor(((bdata.length * 3) / 4 - n_padding) / size);
        }
    }
    return 0;
}
