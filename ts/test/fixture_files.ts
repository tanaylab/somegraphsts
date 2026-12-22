// The fixture sets, which every language's wrapper passes. A set is a directory `scripts/test/<set>/`, with one JSON
// file per case. A file holds the case's `inputs`, and its `expected` output or the `error` kind of its refusal.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The kind of a refusal: `invalid` for a caller's mistake, `io` for a failed input or output, and `internal` for a
 * bug. Each language raises its own error of each kind.
 */
export type RefusalKind = "invalid" | "io" | "internal";

/**
 * The content of the file of a case: its inputs, and its expected output or the kind of its refusal. Every language
 * must raise an error of that kind for a refused case. The message is each language's own.
 */
export type FixtureFile<Inputs, Expected> =
    | {
          /** What the case gives the tested function. */
          inputs: Inputs;
          /** What the tested function returns. */
          expected: Expected;
      }
    | {
          /** What the case gives the tested function. */
          inputs: Inputs;
          /** The kind of the error which the tested function raises. */
          error: RefusalKind;
      };

/**
 * The kind of a refusal by TS: `InvalidGraphError` and `TemplateError` are `invalid`, `FontLoadError` is `io`, and
 * anything else is `internal`. The errors are told apart by their names, since the module of `FontLoadError` loads
 * plotly.js, which needs a browser.
 *
 * @param error The thrown value.
 * @returns Its kind.
 */
export function refusal_kind(error: unknown): RefusalKind {
    if (!(error instanceof Error)) {
        return "internal";
    }
    switch (error.name) {
        case "InvalidGraphError":
        case "TemplateError":
            return "invalid";
        case "FontLoadError":
            return "io";
        default:
            return "internal";
    }
}

/**
 * The directory of a fixture set.
 *
 * @param set The name of the set, such as `pages`.
 * @returns The path of its directory.
 */
export function fixture_directory(set: string): string {
    return join(import.meta.dirname, "..", "..", "scripts", "test", set);
}

/**
 * The names of the cases in a fixture set, sorted.
 *
 * @param directory The directory of the set.
 * @returns The names of its files, without their extension.
 */
export function fixture_names(directory: string): string[] {
    return readdirSync(directory)
        .filter((file) => file.endsWith(".json"))
        .map((file) => file.slice(0, -".json".length))
        .sort();
}

/**
 * The text of the file of a case.
 *
 * @param directory The directory of the set.
 * @param name The name of the case.
 * @returns The text of its file.
 */
export function fixture_file_text(directory: string, name: string): string {
    return readFileSync(join(directory, `${name}.json`), "utf8");
}

/**
 * The content of the file of a case.
 *
 * @param directory The directory of the set.
 * @param name The name of the case.
 * @returns The content of its file.
 */
export function read_fixture<Inputs, Expected>(directory: string, name: string): FixtureFile<Inputs, Expected> {
    return JSON.parse(fixture_file_text(directory, name)) as FixtureFile<Inputs, Expected>;
}

// The text of the file of a case. Each character outside ASCII is written as its JSON escape, so the file is ASCII.
// The JSON text holds no control character but its line breaks, since its strings escape them.
function fixture_text(file: FixtureFile<unknown, unknown>): string {
    const json = JSON.stringify(file, null, 4).replace(/[^\n -~]/g, (character) => {
        return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
    });
    return `${json}\n`;
}

/**
 * Write the files of a fixture set, in place of the files its directory held.
 *
 * @param directory The directory of the set.
 * @param files The content of the file of each case, by its name.
 */
export function write_fixture_set(directory: string, files: ReadonlyMap<string, FixtureFile<unknown, unknown>>): void {
    mkdirSync(directory, { recursive: true });
    for (const file of readdirSync(directory)) {
        rmSync(join(directory, file));
    }
    for (const [name, file] of files) {
        writeFileSync(join(directory, `${name}.json`), fixture_text(file));
    }
}

/**
 * Whether a text is in ASCII with no control character but its line breaks, as a fixture file is.
 *
 * @param text The text.
 * @returns Whether it is.
 */
export function is_fixture_ascii(text: string): boolean {
    return !/[^\n -~]/.test(text);
}
