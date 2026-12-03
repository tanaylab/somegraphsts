import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { buildSync } from "esbuild";

import { pairwise_distances } from "../src/numerics.ts";
import type { HeatmapMetric } from "../src/schema/types.ts";
import { determinism_inputs } from "../test/determinism.ts";

const METRICS: readonly HeatmapMetric[] = ["EuclideanMetric", "CorrelationMetric", "CosineMetric", "ManhattanMetric"];

// The type of `pairwise_distances`, which the page calls.
type PairwiseDistances = (
    values: Float32Array,
    n_entries: number,
    n_features: number,
    metric: HeatmapMetric,
) => Promise<Float32Array>;

// Load the bindings of the numeric functions, as a classic script which defines the global `numerics`. They aren't part
// of the published bundle.
async function load_numerics(page: Page): Promise<void> {
    const module = buildSync({
        entryPoints: [join(import.meta.dirname, "..", "src", "numerics.ts")],
        bundle: true,
        format: "iife",
        globalName: "numerics",
        write: false,
    });
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: module.outputFiles[0]?.text ?? "" });
}

test("pairwise_distances gives the same distances in the browser as in Node", async ({ page }) => {
    await load_numerics(page);
    const values = determinism_inputs(9 * 37);
    for (const metric of METRICS) {
        const browser_distances = await page.evaluate(
            async ([values_array, metric_name]) => {
                const { pairwise_distances } = (
                    window as unknown as { numerics: { pairwise_distances: PairwiseDistances } }
                ).numerics;
                return Array.from(await pairwise_distances(new Float32Array(values_array), 9, 37, metric_name));
            },
            [Array.from(values), metric] as const,
        );
        expect(browser_distances).toEqual(Array.from(await pairwise_distances(values, 9, 37, metric)));
    }
});

test("pairwise_distances rejects a constant entry for the correlation in the browser", async ({ page }) => {
    await load_numerics(page);
    const message = await page.evaluate(async () => {
        const { pairwise_distances } = (window as unknown as { numerics: { pairwise_distances: PairwiseDistances } })
            .numerics;
        try {
            await pairwise_distances(new Float32Array([1, 2, 3, 4, 4, 4]), 2, 3, "CorrelationMetric");
            return "no error";
        } catch (error) {
            return error instanceof Error ? error.message : "not an Error";
        }
    });
    expect(message).toBe("can't compute the CorrelationMetric distances: the entry at index 1 is constant");
});

test("the published bundle sums Float32 values in the browser", async ({ page }) => {
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    const sum = await page.evaluate(async () => {
        const somegraphs = (window as unknown as { somegraphs: { sum_float32(values: Float32Array): Promise<number> } })
            .somegraphs;
        return somegraphs.sum_float32(new Float32Array([1, 2, 4]));
    });
    expect(sum).toBe(7);
});
