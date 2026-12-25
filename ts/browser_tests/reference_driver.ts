// The reference driver of the export page: a driver as each language writes one (see the usage page's "Static
// exports"), over the DevTools protocol. It starts Chrome, loads the page in a tab, checks the browser's features,
// makes the page's calls, and recovers from a tab which crashes or a call which hangs. The reference test
// runs its cases through it.

import { type Browser, type CDPSession, chromium, type Page } from "@playwright/test";

import { save_coverage, start_coverage } from "./coverage.ts";

/** An error of a call: the error which the page replied, or the driver's own, by its kind (see the usage page). */
export class ExportCallError extends Error {
    /** The kind of the error: `invalid_graph`, `font_load` or `internal`. */
    readonly kind: string;

    /**
     * @param kind The kind of the error.
     * @param message The message of the error.
     */
    constructor(kind: string, message: string) {
        super(message);
        this.kind = kind;
    }
}

/** The options of a driver. */
export interface DriverOptions {
    /** The URL of the export page (or of its test page). */
    readonly page_url: string;
    /** The longest silence of a call, with no beat, in milliseconds. */
    readonly silence_limit?: number;
    /** The longer silence after a draw's beat, in milliseconds per 10^4 of the draw's entries. */
    readonly draw_silence_per_entries?: number;
    /** Called as each call starts, with the tab's session (e.g. to crash the tab). */
    readonly on_call_start?: (session: CDPSession, call_name: string) => void;
}

// The name of the page's global function of the beats, which the driver defines.
const BEAT_FUNCTION = "somegraphs_beat";

// The default longest silence of a call, in milliseconds.
const SILENCE_LIMIT = 3000;

// The default longer silence after a draw's beat, in milliseconds per 10^4 of its entries.
const DRAW_SILENCE_PER_ENTRIES = 2000;

// How often the watchdog checks the silence of a call, in milliseconds.
const WATCHDOG_INTERVAL = 100;

// How long a silent call's page may take to pause, in milliseconds, for the call's failure to say where it was.
const PAUSE_LIMIT = 1000;

// How many of the paused page's frames a silent call's failure gives, from the innermost.
const N_PAUSED_FRAMES = 5;

// How long the page may take to define its calls after it loads, in milliseconds.
const PAGE_READY_LIMIT = 10000;

// The global of the export page's calls.
const EXPORT_GLOBAL = "SomeGraphsExport";

// A beat of the page (see the usage page's "Heartbeats").
interface Beat {
    readonly kind: string;
    readonly n_entries?: number;
}

// The result of `Runtime.evaluate` which the driver asks for: the value as JSON, or the exception.
interface EvaluateResult {
    readonly result: { readonly value?: unknown };
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DevTools protocol's name.
    readonly exceptionDetails?: { readonly text: string; readonly exception?: { readonly description?: string } };
}

// A failure of a call from which the driver recovers: the tab crashed, or the call hung.
class TabFailure extends Error {}

// A Chrome with one tab of the export page, and the state of the tab's pending call.
interface Tab {
    readonly browser: Browser;
    readonly page: Page;
    readonly session: CDPSession;
    // The file of each script of the page, by its DevTools protocol id, for the frames of a silent call's failure.
    readonly script_files: Map<string, string>;
    // Rejects when the tab crashes.
    readonly crash: Promise<never>;
    // When the last beat came (or the call started), by `performance.now()`.
    last_beat_time: number;
    // The longest silence after the last beat, in milliseconds.
    silence_limit: number;
    // A beat which the driver can't read, which fails the pending call.
    bad_beat: string | null;
}

/** A driver of the export page: a Chrome with one tab, which it replaces when the tab crashes or a call hangs. */
export class ReferenceDriver {
    /** The warnings of the driver: one for each call which it made again. */
    readonly warnings: string[] = [];

    readonly #options: DriverOptions;
    #tab: Tab;

    private constructor(options: DriverOptions, tab: Tab) {
        this.#options = options;
        this.#tab = tab;
    }

    /**
     * Start a driver: start Chrome, open a tab of the page, and check the browser's features.
     *
     * @param options The options.
     * @returns The driver.
     * @throws {ExportCallError} Of the kind `internal`, if the browser lacks features which the page needs.
     */
    static async start(options: DriverOptions): Promise<ReferenceDriver> {
        return new ReferenceDriver(options, await started_tab(options));
    }

    /**
     * Make a call of the page, and give its reply. If the tab crashes or the call hangs, the driver warns, kills
     * Chrome, starts a new one, and makes the call again, once.
     *
     * @param call_name The name of the call.
     * @param call_arguments The arguments, as JSON values.
     * @param global_name The page's global of the call: the export page's calls, or the test page's.
     * @returns The reply, as a JSON value.
     * @throws {ExportCallError} The error which the page replied, or an `internal` error if the call failed twice.
     */
    async call(
        call_name: string,
        call_arguments: readonly unknown[],
        global_name: string = EXPORT_GLOBAL,
    ): Promise<unknown> {
        try {
            return await this.#call_in_tab(call_name, call_arguments, global_name);
        } catch (error) {
            if (!(error instanceof TabFailure)) {
                throw error;
            }
            this.warnings.push(`the call ${call_name} failed (${error.message}), so it is made again in a new Chrome`);
            await this.#restart();
            try {
                return await this.#call_in_tab(call_name, call_arguments, global_name);
            } catch (second_error) {
                if (!(second_error instanceof TabFailure)) {
                    throw second_error;
                }
                await this.#restart();
                throw new ExportCallError("internal", `the call ${call_name} failed twice: ${second_error.message}`);
            }
        }
    }

    /** Stop the driver's Chrome, saving the coverage of its tab (see `save_coverage`). */
    async close(): Promise<void> {
        await save_coverage(this.#tab.page);
        await this.#tab.browser.close();
    }

    // Kill Chrome, and start a new one.
    async #restart(): Promise<void> {
        await this.#tab.browser.close();
        this.#tab = await started_tab(this.#options);
    }

    // Make a call in the tab. Fail with a `TabFailure` if the tab crashes or the call is silent for too long.
    async #call_in_tab(call_name: string, call_arguments: readonly unknown[], global_name: string): Promise<unknown> {
        const tab = this.#tab;
        tab.last_beat_time = performance.now();
        tab.silence_limit = this.#options.silence_limit ?? SILENCE_LIMIT;
        tab.bad_beat = null;
        this.#options.on_call_start?.(tab.session, call_name);
        const expression = `${global_name}.${call_name}(...${JSON.stringify(call_arguments)})`;
        const evaluation = tab.session.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
        }) as Promise<EvaluateResult>;
        // A call in a tab which crashed never replies, and it fails once Chrome is killed.
        void evaluation.catch(() => undefined);
        const watchdog = silence_watchdog(tab);
        let result: EvaluateResult;
        try {
            result = await Promise.race([evaluation, tab.crash, watchdog.failure]);
        } finally {
            watchdog.stop();
        }
        if (result.exceptionDetails !== undefined) {
            const details = result.exceptionDetails;
            throw new ExportCallError("internal", details.exception?.description ?? details.text);
        }
        const reply = result.result.value;
        if (typeof reply === "object" && reply !== null && "error" in reply) {
            const { kind, message } = (reply as { readonly error: { kind: string; message: string } }).error;
            throw new ExportCallError(kind, message);
        }
        return reply;
    }
}

// Start Chrome, and open a tab of the page. The beat function is defined before the page loads. Fail if the browser
// lacks features which the page needs.
async function started_tab(options: DriverOptions): Promise<Tab> {
    const browser = await chromium.launch();
    try {
        return await opened_tab(browser, options);
    } catch (error) {
        await browser.close();
        throw error;
    }
}

// Open the tab of the page in a Chrome.
async function opened_tab(browser: Browser, options: DriverOptions): Promise<Tab> {
    const page = await browser.newPage();
    await start_coverage(page);
    const session = await page.context().newCDPSession(page);
    let reject_crash: (error: Error) => void = () => undefined;
    const crash = new Promise<never>((_resolve, reject) => {
        reject_crash = reject;
    });
    // A tab may crash while no call is pending.
    void crash.catch(() => undefined);
    const tab: Tab = {
        browser,
        page,
        session,
        script_files: new Map<string, string>(),
        crash,
        last_beat_time: performance.now(),
        silence_limit: 0,
        bad_beat: null,
    };
    session.on("Inspector.targetCrashed", () => {
        reject_crash(new TabFailure("the tab crashed"));
    });
    session.on("Runtime.bindingCalled", (event) => {
        if (event.name === BEAT_FUNCTION) {
            heard_beat(tab, event.payload, options);
        }
    });
    session.on("Debugger.scriptParsed", (event) => {
        tab.script_files.set(event.scriptId, event.url.split("/").pop() ?? "");
    });
    await session.send("Inspector.enable");
    await session.send("Runtime.enable");
    // Chrome answers `Debugger.pause` while the page's JS runs, but `Debugger.enable` only once it returns, so the
    // debugger is enabled here, for a silent call's failure to say where the page was (see `where_paused`).
    await session.send("Debugger.enable");
    await session.send("Runtime.addBinding", { name: BEAT_FUNCTION });
    await session.send("Page.enable");
    await session.send("Page.navigate", { url: options.page_url });
    const ready_end = performance.now() + PAGE_READY_LIMIT;
    while ((await evaluated(session, `typeof ${EXPORT_GLOBAL}`)) !== "object") {
        if (performance.now() > ready_end) {
            throw new ExportCallError("internal", `the export page didn't load: ${options.page_url}`);
        }
        await new Promise((resolve) => setTimeout(resolve, WATCHDOG_INTERVAL));
    }
    const missing = (await evaluated(session, "somegraphs_missing_features")) as string[];
    if (missing.length > 0) {
        await save_coverage(page);
        throw new ExportCallError(
            "internal",
            `the browser (${browser.version()}) lacks features which the export page needs: ${missing.join(", ")}`,
        );
    }
    return tab;
}

// The value of an expression in a tab.
async function evaluated(session: CDPSession, expression: string): Promise<unknown> {
    const result = (await session.send("Runtime.evaluate", { expression, returnByValue: true })) as EvaluateResult;
    return result.result.value;
}

// Note a beat of a tab's page: the silence starts again, and a draw's beat allows a longer silence by its entries.
function heard_beat(tab: Tab, payload: string, options: DriverOptions): void {
    tab.last_beat_time = performance.now();
    let beat: Beat;
    try {
        beat = JSON.parse(payload) as Beat;
    } catch {
        tab.bad_beat = `a beat which isn't JSON: ${payload}`;
        return;
    }
    const silence_limit = options.silence_limit ?? SILENCE_LIMIT;
    switch (beat.kind) {
        case "work":
            tab.silence_limit = silence_limit;
            break;
        case "draw":
            tab.silence_limit =
                silence_limit +
                ((options.draw_silence_per_entries ?? DRAW_SILENCE_PER_ENTRIES) * (beat.n_entries ?? 0)) / 1e4;
            break;
        default:
            tab.bad_beat = `a beat of an unknown kind: ${payload}`;
    }
}

// Where the page was when a call fell silent, for the call's failure: pause the page, and give the top frames, or say
// that it didn't pause in time. A page busy in JS pauses at once. A page which waits (e.g. for a fetch or a timer)
// pauses when its JS runs next, if ever. The frame of a script is given by the script's file, line and column (both
// 0-based), so the source map of a minified script maps it to its source. Chrome is killed after the failure, so the
// page isn't resumed.
async function where_paused(tab: Tab): Promise<string> {
    const pause_start = performance.now();
    const paused = new Promise<string[]>((resolve) => {
        tab.session.once("Debugger.paused", (event) => {
            resolve(
                event.callFrames.slice(0, N_PAUSED_FRAMES).map((frame) => {
                    const { location } = frame;
                    const file = tab.script_files.get(location.scriptId) ?? "";
                    const column = location.columnNumber ?? 0;
                    return `${frame.functionName}@${file}:${String(location.lineNumber)}:${String(column)}`;
                }),
            );
        });
    });
    void tab.session.send("Debugger.pause").catch(() => undefined);
    const places = await Promise.race([
        paused,
        new Promise<null>((resolve) => {
            setTimeout(() => {
                resolve(null);
            }, PAUSE_LIMIT);
        }),
    ]);
    if (places === null) {
        return `the page didn't pause within ${String(PAUSE_LIMIT)} ms`;
    }
    const pause_time = Math.round(performance.now() - pause_start);
    return `the page paused after ${String(pause_time)} ms at ${places.join(" < ")}`;
}

// A watchdog of the pending call of a tab: its failure rejects when the call is silent for too long, or when the page
// sent a beat which the driver can't read.
function silence_watchdog(tab: Tab): { readonly failure: Promise<never>; readonly stop: () => void } {
    let interval: ReturnType<typeof setInterval> | undefined;
    const failure = new Promise<never>((_resolve, reject) => {
        interval = setInterval(() => {
            const silence = performance.now() - tab.last_beat_time;
            if (tab.bad_beat !== null) {
                reject(new ExportCallError("internal", tab.bad_beat));
            } else if (silence > tab.silence_limit) {
                clearInterval(interval);
                void where_paused(tab).then((where) => {
                    reject(new TabFailure(`no beat for ${String(Math.round(silence))} ms (${where})`));
                });
            }
        }, WATCHDOG_INTERVAL);
    });
    void failure.catch(() => undefined);
    return {
        failure,
        stop: () => {
            clearInterval(interval);
        },
    };
}
