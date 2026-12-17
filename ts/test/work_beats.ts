// Counting the beats of work which a call sends, for the tests of the code which counts its work (see `count_work`).

import assert from "node:assert/strict";

// The time of the stub clock, in milliseconds. It only moves forward, so each call starts after the last one's beats.
let stub_now = 0;

/**
 * The number of beats of work which a call sends to the driver's beat function. The stub clock moves a second on each
 * read, so every attempt to beat reaches the driver.
 *
 * @param call The call.
 * @returns The number of beats.
 */
export async function work_beats(call: () => unknown): Promise<number> {
    const page_globals = globalThis as unknown as Record<string, unknown>;
    const real_performance = globalThis.performance;
    let n_beats = 0;
    page_globals["performance"] = { now: () => (stub_now += 1000) };
    page_globals["somegraphs_beat"] = (text: string) => {
        assert.equal(text, JSON.stringify({ kind: "work" }));
        n_beats += 1;
    };
    try {
        await call();
    } finally {
        page_globals["performance"] = real_performance;
        delete page_globals["somegraphs_beat"];
    }
    return n_beats;
}
