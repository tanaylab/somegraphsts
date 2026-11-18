import { expect, test } from "@playwright/test";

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
