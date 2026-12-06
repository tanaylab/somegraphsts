import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { buildSync } from "esbuild";

import {
    cluster,
    gruvaeus_wainer_order,
    left_first_order,
    type OrderedTree,
    pairwise_distances,
    positions_order,
    r_compatible_order,
    slant,
    type SlantAxes,
    type TreeMerges,
} from "../src/numerics.ts";
import type { HeatmapLinkage, HeatmapMetric } from "../src/schema/types.ts";
import { determinism_inputs } from "../test/determinism.ts";

const METRICS: readonly HeatmapMetric[] = ["EuclideanMetric", "CorrelationMetric", "CosineMetric", "ManhattanMetric"];

const LINKAGES: readonly HeatmapLinkage[] = [
    "SingleLinkage",
    "AverageLinkage",
    "CompleteLinkage",
    "WardLinkage",
    "WardPreSquaredLinkage",
];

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

// The type of `cluster`, which the page calls (with numbered groups, whose codes are given).
type Cluster = (
    distances: Float32Array,
    n_entries: number,
    linkage: HeatmapLinkage,
    groups: { codes: Int32Array; is_numbered: boolean } | null,
) => Promise<Record<"lefts" | "rights" | "heights" | "sizes", Uint32Array | Float32Array>>;

test("cluster gives the same merges in the browser as in Node", async ({ page }) => {
    await load_numerics(page);
    const n_entries = 30;
    const distances = await pairwise_distances(determinism_inputs(n_entries * 7), n_entries, 7, "EuclideanMetric");
    const codes = Int32Array.from({ length: n_entries }, (_, entry) => entry % 4);
    for (const linkage of LINKAGES) {
        for (const groups of [null, codes]) {
            const browser_merges = await page.evaluate(
                async ([distances_array, codes_array, linkage_name, n]) => {
                    const { cluster } = (window as unknown as { numerics: { cluster: Cluster } }).numerics;
                    const merges = await cluster(
                        new Float32Array(distances_array),
                        n,
                        linkage_name,
                        codes_array === null ? null : { codes: new Int32Array(codes_array), is_numbered: true },
                    );
                    return [merges.lefts, merges.rights, merges.heights, merges.sizes].map((values) =>
                        Array.from(values),
                    );
                },
                [Array.from(distances), groups === null ? null : Array.from(groups), linkage, n_entries] as const,
            );
            const merges = await cluster(
                distances,
                n_entries,
                linkage,
                groups === null ? null : { codes: groups, is_numbered: true },
            );
            expect(browser_merges).toEqual(
                [merges.lefts, merges.rights, merges.heights, merges.sizes].map((values) => Array.from(values)),
            );
        }
    }
});

// The type of `slant`, which the page calls (without the positions of the other axis).
type Slant = (
    values: Float32Array,
    n_rows: number,
    n_columns: number,
    axes: SlantAxes,
    is_pre_squared: boolean,
) => Promise<Record<"rows" | "columns", Uint32Array | null> & { n_spins: readonly number[] }>;

test("slant gives the same orders in the browser as in Node", async ({ page }) => {
    await load_numerics(page);
    const n_entries = 30;
    const values = determinism_inputs(n_entries * n_entries);
    for (const axes of ["rows", "columns", "rows_and_columns", "same"] as const) {
        const browser_orders = await page.evaluate(
            async ([values_array, axes_name, n]) => {
                const { slant } = (window as unknown as { numerics: { slant: Slant } }).numerics;
                const orders = await slant(new Float32Array(values_array), n, n, axes_name, false);
                return [orders.rows, orders.columns, orders.n_spins].map((order) =>
                    order === null ? null : Array.from(order),
                );
            },
            [Array.from(values), axes, n_entries] as const,
        );
        const orders = await slant(values, n_entries, n_entries, axes, false);
        expect(browser_orders).toEqual(
            [orders.rows, orders.columns, orders.n_spins].map((order) => (order === null ? null : Array.from(order))),
        );
    }
});

// The bindings of the orders of the branches of a tree, which the page calls.
interface Orders {
    left_first_order(merges: TreeMerges, n_entries: number): Promise<Uint32Array>;
    r_compatible_order(merges: TreeMerges, n_entries: number): Promise<OrderedTree>;
    gruvaeus_wainer_order(
        merges: TreeMerges,
        n_entries: number,
        order: Uint32Array,
        values: Float32Array,
        n_features: number,
        metric: HeatmapMetric,
    ): Promise<OrderedTree>;
    positions_order(
        merges: TreeMerges,
        n_entries: number,
        order: Uint32Array,
        targets: Uint32Array | null,
        groups: { codes: Int32Array; is_numbered: boolean } | null,
    ): Promise<OrderedTree>;
}

// The left nodes, right nodes and orders of reordered trees, as plain arrays.
function plain_trees(trees: readonly OrderedTree[]): number[][] {
    return trees.flatMap((tree) => [Array.from(tree.lefts), Array.from(tree.rights), Array.from(tree.order)]);
}

test("the orders of the branches of a tree are the same in the browser as in Node", async ({ page }) => {
    await load_numerics(page);
    const n_entries = 30;
    const n_features = 7;
    const values = determinism_inputs(n_entries * n_features);
    const merges = await cluster(
        await pairwise_distances(values, n_entries, n_features, "EuclideanMetric"),
        n_entries,
        "WardLinkage",
    );
    const targets = Uint32Array.from({ length: n_entries }, (_, entry) => (entry * 7) % n_entries);
    const codes = Int32Array.from({ length: n_entries }, (_, entry) => entry % 4);
    const browser_orders = await page.evaluate(
        async ([values_array, lefts, rights, heights, sizes, targets_array, codes_array, n, features, metrics]) => {
            const orders = (window as unknown as { numerics: Orders }).numerics;
            const tree = {
                lefts: new Uint32Array(lefts),
                rights: new Uint32Array(rights),
                heights: new Float32Array(heights),
                sizes: new Uint32Array(sizes),
            };
            const start = await orders.left_first_order(tree, n);
            const trees = [await orders.r_compatible_order(tree, n)];
            for (const metric of metrics) {
                trees.push(
                    await orders.gruvaeus_wainer_order(
                        tree,
                        n,
                        start,
                        new Float32Array(values_array),
                        features,
                        metric,
                    ),
                );
            }
            trees.push(await orders.positions_order(tree, n, start, new Uint32Array(targets_array), null));
            trees.push(
                await orders.positions_order(tree, n, start, null, {
                    codes: new Int32Array(codes_array),
                    is_numbered: true,
                }),
            );
            return [
                Array.from(start),
                ...trees.flatMap((reordered) => [
                    Array.from(reordered.lefts),
                    Array.from(reordered.rights),
                    Array.from(reordered.order),
                ]),
            ];
        },
        [
            Array.from(values),
            Array.from(merges.lefts),
            Array.from(merges.rights),
            Array.from(merges.heights),
            Array.from(merges.sizes),
            Array.from(targets),
            Array.from(codes),
            n_entries,
            n_features,
            METRICS,
        ] as const,
    );
    const start = await left_first_order(merges, n_entries);
    const node_trees = [await r_compatible_order(merges, n_entries)];
    for (const metric of METRICS) {
        node_trees.push(await gruvaeus_wainer_order(merges, n_entries, start, values, n_features, metric));
    }
    node_trees.push(await positions_order(merges, n_entries, start, targets));
    node_trees.push(await positions_order(merges, n_entries, start, null, { codes, is_numbered: true }));
    expect(browser_orders).toEqual([Array.from(start), ...plain_trees(node_trees)]);
});

test("gruvaeus_wainer_order rejects an all-zero entry for the cosine in the browser", async ({ page }) => {
    await load_numerics(page);
    const message = await page.evaluate(async () => {
        const orders = (window as unknown as { numerics: Orders }).numerics;
        const tree = {
            lefts: new Uint32Array([0]),
            rights: new Uint32Array([1]),
            heights: new Float32Array([1]),
            sizes: new Uint32Array([2]),
        };
        try {
            await orders.gruvaeus_wainer_order(
                tree,
                2,
                new Uint32Array([0, 1]),
                new Float32Array([1, 2, 0, 0]),
                2,
                "CosineMetric",
            );
            return "no error";
        } catch (error) {
            return error instanceof Error ? error.message : "not an Error";
        }
    });
    expect(message).toBe("can't compute the CosineMetric distances: the entry at index 1 is all zeros");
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
