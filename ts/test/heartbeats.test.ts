import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { announce_draw, beat, count_work } from "../src/heartbeats.ts";

// The globals which the tests replace: the driver's beat function, and the page's clock.
const page_globals = globalThis as unknown as Record<string, unknown>;
const real_performance = globalThis.performance;

// The time of the stub clock, in milliseconds. Each test starts it later than the last test's beats.
let now = 0;

// The texts of the beats which the stub driver got.
let beats: string[] = [];

describe("heartbeats", () => {
    beforeEach(() => {
        now += 10_000;
        beats = [];
        page_globals["performance"] = { now: () => now };
        page_globals["somegraphs_beat"] = (text: string) => beats.push(text);
    });

    afterEach(() => {
        page_globals["performance"] = real_performance;
        delete page_globals["somegraphs_beat"];
    });

    it("sends at most one beat of work a second", () => {
        beat();
        now += 999;
        beat();
        now += 1;
        beat();
        assert.deepEqual(beats, [JSON.stringify({ kind: "work" }), JSON.stringify({ kind: "work" })]);
    });

    it("tries to beat once the counts of work reach 10,000 units", () => {
        // A full count ends whatever an earlier test counted, with a beat.
        count_work(10_000);
        now += 1000;
        count_work(9_999);
        assert.equal(beats.length, 1);
        count_work(1);
        assert.deepEqual(beats, [JSON.stringify({ kind: "work" }), JSON.stringify({ kind: "work" })]);
    });

    it("tries to beat once for a count of many units", () => {
        count_work(10_000);
        now += 1000;
        count_work(50_000);
        now += 1000;
        count_work(9_999);
        assert.equal(beats.length, 2);
    });

    it("announces every draw, which counts as a beat", () => {
        announce_draw({ data: [] });
        announce_draw({ data: [] });
        beat();
        now += 1000;
        beat();
        assert.deepEqual(beats, [
            JSON.stringify({ kind: "draw", n_entries: 0 }),
            JSON.stringify({ kind: "draw", n_entries: 0 }),
            JSON.stringify({ kind: "work" }),
        ]);
    });

    it("counts the most values of each trace's x, y or z, in arrays, typed arrays and Plotly's typed arrays", () => {
        announce_draw({
            data: [
                { x: [1, 2, 3], y: new Float32Array(5) },
                { z: [new Float32Array(4), new Float32Array(4)] },
                { z: { dtype: "f4", bdata: Buffer.from(new Float32Array(6).buffer).toString("base64"), shape: "2,3" } },
                { x: { dtype: "f8", bdata: Buffer.from(new Float64Array(7).buffer).toString("base64") } },
                { type: "scatter" },
            ],
        });
        assert.deepEqual(beats, [JSON.stringify({ kind: "draw", n_entries: 5 + 8 + 6 + 7 })]);
    });

    it("beats nothing without the driver's beat function", () => {
        delete page_globals["somegraphs_beat"];
        beat();
        announce_draw({ data: [] });
        assert.deepEqual(beats, []);
    });
});
