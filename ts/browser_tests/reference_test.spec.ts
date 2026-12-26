// The reference test of the export drivers (see the usage page), run through the reference driver. So its cases are
// proven before any language's driver runs them. The driver starts its own Chrome.
import "../test/plotly_globals.ts";

import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "./coverage.ts";
import { type FontServer, ROOT, started_font_server } from "./page_tools.ts";
import { type DriverOptions, ExportCallError, ReferenceDriver } from "./reference_driver.ts";

// The test page of the reference test, as a driver loads it: over file://, from the package's directory.
const TEST_PAGE_FILE_URL = pathToFileURL(join(ROOT, "dist", "js", "somegraphs.export_test.html")).href;

// The name of the test page's font file, which is beside the test page, and which the test serves.
const FONT_FILE = "somegraphs.export_test.woff2";

// The local server of the test page's font. It serves only the font.
let font_server: FontServer | undefined;

// The URL of the test page, whose fragment gives the URL of its font on the server.
let test_page_url = "";

// The global of the test page's calls.
const TEST_GLOBAL = "SomeGraphsExportTest";

// How long a recovery call takes, in seconds: longer than the driver waits for a beat.
const RECOVERY_SECONDS = 10;

// How long a short recovery call takes, in seconds: shorter than the driver waits for a beat, and long enough for a
// slow call to beat twice.
const SHORT_RECOVERY_SECONDS = 0.6;

// The time a recovery test may take, in milliseconds.
const RECOVERY_TIMEOUT = 60000;

// A case of the reference test, as the test page gives it.
interface ReferenceCase {
    readonly name: string;
    readonly call: string;
    readonly arguments: readonly unknown[];
}

// The cases of the test page.
async function reference_cases(driver: ReferenceDriver): Promise<ReferenceCase[]> {
    return (await driver.call("cases", [], TEST_GLOBAL)) as ReferenceCase[];
}

// The reply of a case, as a driver passes it to `check`: the call's reply, or the error which the driver raised.
async function case_reply(driver: ReferenceDriver, reference_case: ReferenceCase): Promise<unknown> {
    try {
        return await driver.call(reference_case.call, reference_case.arguments);
    } catch (error) {
        if (!(error instanceof ExportCallError)) {
            throw error;
        }
        return { error: { kind: error.kind, message: error.message } };
    }
}

// The problems which `check` finds in a reply of a case.
async function checked(driver: ReferenceDriver, case_name: string, reply: unknown): Promise<string[]> {
    return (await driver.call("check", [case_name, reply], TEST_GLOBAL)) as string[];
}

// Make a recovery call of the test page through a driver, which must warn once and then raise.
async function expect_recovery_failure(
    call_name: string,
    cause: RegExp,
    on_call_start?: DriverOptions["on_call_start"],
): Promise<void> {
    const driver = await ReferenceDriver.start({
        page_url: test_page_url,
        ...(on_call_start === undefined ? {} : { on_call_start }),
    });
    try {
        const failure = driver.call(call_name, [RECOVERY_SECONDS], TEST_GLOBAL);
        await expect(failure).rejects.toBeInstanceOf(ExportCallError);
        await expect(failure).rejects.toMatchObject({ kind: "internal", message: expect.stringMatching(cause) });
        expect(driver.warnings).toHaveLength(1);
        expect(driver.warnings[0]).toMatch(cause);
        // The driver works on, in its new Chrome.
        expect(await reference_cases(driver)).not.toHaveLength(0);
    } finally {
        await driver.close();
    }
}

test.describe("the reference test of the export drivers", () => {
    test.beforeAll(async () => {
        font_server = await started_font_server({ [FONT_FILE]: join(ROOT, "dist", "js", FONT_FILE) });
        const fragment = new URLSearchParams({ font_url: font_server.url(FONT_FILE) });
        test_page_url = `${TEST_PAGE_FILE_URL}#${fragment.toString()}`;
    });

    test.afterAll(async () => {
        await font_server?.close();
    });

    test("passes every case through the reference driver", async () => {
        const driver = await ReferenceDriver.start({ page_url: test_page_url });
        try {
            const cases = await reference_cases(driver);
            expect(cases.map((reference_case) => reference_case.name)).toEqual([
                "compile",
                "render_graph_png",
                "render_graph_svg",
                "render_graph_pdf",
                "render_heatmap_png",
                "place_heatmap",
                "render_figure_png",
                "invalid_graph",
                "missing_font",
                "validate",
                "validate_invalid",
            ]);
            for (const reference_case of cases) {
                const problems = await checked(driver, reference_case.name, await case_reply(driver, reference_case));
                expect.soft(problems, reference_case.name).toEqual([]);
            }
            expect(driver.warnings).toEqual([]);
        } finally {
            await driver.close();
        }
    });

    test("finds the problems of wrong replies", async () => {
        const driver = await ReferenceDriver.start({ page_url: test_page_url });
        try {
            const cases = new Map(
                (await reference_cases(driver)).map((reference_case) => [reference_case.name, reference_case]),
            );
            const reply_of = async (name: string): Promise<Record<string, unknown>> =>
                (await case_reply(driver, cases.get(name) as ReferenceCase)) as Record<string, unknown>;
            const png = await reply_of("render_graph_png");
            const svg = await reply_of("render_graph_svg");
            const pdf = await reply_of("render_graph_pdf");
            const error = await reply_of("invalid_graph");
            const placement = await reply_of("place_heatmap");
            expect(await checked(driver, "render_graph_png", { ...png, content: svg["content"] })).toHaveLength(1);
            expect(
                await checked(driver, "place_heatmap", { placement: `${String(placement["placement"])} ` }),
            ).toHaveLength(1);
            expect(
                await checked(driver, "render_graph_svg", { ...svg, content: `${String(svg["content"])} ` }),
            ).toHaveLength(1);
            expect(await checked(driver, "render_graph_pdf", { ...pdf, content: png["content"] })).toHaveLength(1);
            expect(await checked(driver, "render_graph_png", error)).toHaveLength(1);
            expect(await checked(driver, "invalid_graph", png)).toHaveLength(1);
            expect(await checked(driver, "validate", error)).toHaveLength(1);
            expect(await checked(driver, "validate_invalid", {})).toHaveLength(1);
            expect(
                await checked(driver, "invalid_graph", {
                    error: { kind: "invalid_graph", message: "another message" },
                }),
            ).toHaveLength(1);
            expect(await checked(driver, "no_such_case", png)).toEqual(["no case is named no_such_case"]);
        } finally {
            await driver.close();
        }
    });

    test("accepts an SVG whose root has its attributes in another order", async () => {
        const driver = await ReferenceDriver.start({ page_url: test_page_url });
        try {
            const svg_case = (await reference_cases(driver)).find(
                (reference_case) => reference_case.name === "render_graph_svg",
            ) as ReferenceCase;
            const svg = (await case_reply(driver, svg_case)) as Record<string, unknown>;
            const content = String(svg["content"]);
            const root = /<svg\b[^>]*>/.exec(content)?.[0] ?? "";
            const attributes = root.slice("<svg ".length, -">".length).match(/[^\s=]+="[^"]*"/g) ?? [];
            expect(attributes.length).toBeGreaterThan(2);
            const reordered = content.replace(root, `<svg ${[...attributes].reverse().join(" ")}>`);
            expect(reordered).not.toEqual(content);
            expect(await checked(driver, "render_graph_svg", { ...svg, content: reordered })).toEqual([]);
        } finally {
            await driver.close();
        }
    });

    test("recovers from a call which hangs once, then raises, saying where the page was busy", async () => {
        test.setTimeout(RECOVERY_TIMEOUT);
        await expect_recovery_failure(
            "hang",
            /no beat for \d+ ms \(the page paused after \d+ ms at [^)]*@somegraphs\.export_test\.js:\d+:\d+/,
        );
    });

    test("recovers from a draw past its limit once, then raises", async () => {
        test.setTimeout(RECOVERY_TIMEOUT);
        await expect_recovery_failure("draw_past_limit", /no beat for/);
    });

    test("says when the page of a silent call doesn't pause, as when it waits for nothing", async () => {
        test.setTimeout(RECOVERY_TIMEOUT);
        const driver = await ReferenceDriver.start({ page_url: test_page_url, silence_limit: 300 });
        try {
            // A promise which never settles: the page waits, with no JS to run, so it doesn't pause.
            const failure = driver.call("then", [], "(new Promise(() => undefined))");
            await expect(failure).rejects.toMatchObject({
                kind: "internal",
                message: expect.stringMatching(/no beat for \d+ ms \(the page didn't pause within 1000 ms\)$/),
            });
            expect(driver.warnings).toHaveLength(1);
        } finally {
            await driver.close();
        }
    });

    test("recovers from a tab which crashes once, then raises", async () => {
        test.setTimeout(RECOVERY_TIMEOUT);
        await expect_recovery_failure("slow", /the tab crashed/, (session, call_name) => {
            if (call_name === "slow") {
                setTimeout(() => {
                    void session.send("Page.crash").catch(() => undefined);
                }, 500);
            }
        });
    });

    test("replies to a recovery call which is short", async () => {
        const driver = await ReferenceDriver.start({ page_url: test_page_url });
        try {
            for (const call_name of ["hang", "draw_past_limit", "slow"]) {
                expect(await driver.call(call_name, [SHORT_RECOVERY_SECONDS], TEST_GLOBAL)).toBeNull();
            }
            expect(driver.warnings).toEqual([]);
        } finally {
            await driver.close();
        }
    });

    test("fails to start in a browser which lacks a feature, naming the browser and the feature", async () => {
        const start = ReferenceDriver.start({ page_url: `${test_page_url}&missing_feature` });
        await expect(start).rejects.toMatchObject({
            kind: "internal",
            message: expect.stringMatching(
                /the browser \(\d+(\.\d+)+\).*a feature which the test page fakes as missing/,
            ),
        });
    });
});
