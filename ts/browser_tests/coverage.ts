// The browser tests' `test` and `expect`. When the environment variable `SOMEGRAPHS_BROWSER_COVERAGE` names a directory
// (as the gate's run does), each test's page records the coverage of the bundles it runs, as Chromium's V8 gives it.
// A test which opens a page of its own records it by `start_coverage` and `save_coverage`. Each page's coverage is a
// file of its own in the directory, which coverage_lcov.ts maps to the sources.

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { type Page, test as base_test } from "@playwright/test";

export { expect } from "@playwright/test";

// The directory of the coverage files, if the coverage is recorded.
const COVERAGE_DIRECTORY = process.env["SOMEGRAPHS_BROWSER_COVERAGE"];

// The bundles whose coverage is recorded: the scripts of this package, by the names of their files.
const BUNDLE_NAME = /^somegraphs\.[a-z_.]*m?js$/;

/**
 * Start recording the coverage of a page, if the coverage is recorded. Call it before the page loads any script.
 *
 * @param page The page.
 */
export async function start_coverage(page: Page): Promise<void> {
    if (COVERAGE_DIRECTORY !== undefined) {
        await page.coverage.startJSCoverage({ resetOnNavigation: false });
    }
}

/**
 * Stop recording the coverage of a page, and save the coverage of the bundles it ran, if the coverage is recorded.
 * Call it before the page closes: a closed page's coverage is lost.
 *
 * @param page The page.
 */
export async function save_coverage(page: Page): Promise<void> {
    if (COVERAGE_DIRECTORY === undefined || page.isClosed()) {
        return;
    }
    const scripts = (await page.coverage.stopJSCoverage())
        .filter((script) => BUNDLE_NAME.test(basename(new URL(script.url).pathname)))
        .map((script) => ({ url: script.url, functions: script.functions }));
    if (scripts.length > 0) {
        mkdirSync(COVERAGE_DIRECTORY, { recursive: true });
        writeFileSync(join(COVERAGE_DIRECTORY, `${randomUUID()}.json`), JSON.stringify(scripts));
    }
}

/** The browser tests' `test`, whose page records its coverage (see `start_coverage`). */
export const test = base_test.extend({
    page: async ({ page }, use) => {
        await start_coverage(page);
        await use(page);
        await save_coverage(page);
    },
});
