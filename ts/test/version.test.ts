import "./plotly_globals.ts";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { VERSION } from "../src/index.ts";

const ROOT = join(import.meta.dirname, "..", "..");

// The parsed JSON of a file of the repository.
function read_json(path: string): Record<string, unknown> {
    return JSON.parse(readFileSync(join(ROOT, path), "utf8")) as Record<string, unknown>;
}

// The value of the only line of a file of the repository which matches a `pattern` with one group.
function matched_value(path: string, pattern: RegExp): string {
    const values = readFileSync(join(ROOT, path), "utf8")
        .split("\n")
        .flatMap((line) => {
            const match = pattern.exec(line);
            return match === null ? [] : [match[1]];
        });
    assert.equal(values.length, 1, `lines of ${path} which match ${String(pattern)}`);
    return values[0] as string;
}

describe("VERSION", () => {
    it("is the version which every other place states", () => {
        const lockfile = read_json("ts/package-lock.json");
        const lockfile_packages = lockfile.packages as Record<string, Record<string, unknown>>;
        assert.deepEqual(
            {
                "dist/js/package.json": read_json("dist/js/package.json").version,
                "ts/package.json": read_json("ts/package.json").version,
                "ts/package-lock.json": lockfile.version,
                "ts/package-lock.json packages": lockfile_packages[""]?.version,
                "julia/Project.toml": matched_value("julia/Project.toml", /^version = "(.*)"$/),
                "c/Doxyfile": matched_value("c/Doxyfile", /^PROJECT_NUMBER += +(.*)$/),
            },
            {
                "dist/js/package.json": VERSION,
                "ts/package.json": VERSION,
                "ts/package-lock.json": VERSION,
                "ts/package-lock.json packages": VERSION,
                "julia/Project.toml": VERSION,
                "c/Doxyfile": VERSION,
            },
        );
    });

    // The folder isn't committed (`make docs` builds it, and `make publish_docs` publishes it), so a fresh checkout
    // doesn't have it.
    it("names the folder of the documentation", () => {
        assert.equal(read_json("ts/typedoc.json").out, `../docs/v${VERSION}/ts`);
        assert.equal(matched_value("c/Doxyfile", /^OUTPUT_DIRECTORY += +(.*)$/), `docs/v${VERSION}`);
    });
});
