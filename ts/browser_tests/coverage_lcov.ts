// Map the coverage which the pages of the browser tests recorded (see coverage.ts) to the TypeScript sources, as an
// lcov file of their lines. Each recorded file holds the V8 coverage of the bundles which a page ran. The coverage of
// each bundle is merged over all the pages, then mapped by the bundle's source map. The build writes the map beside
// a second build of the bundle (see the Makefile), which must be the same as the bundle. The count of a position in a
// bundle is the count of the innermost V8 range which holds it. The count of a source line is the most of the counts
// of the positions which the map maps to it. The map maps nothing to some lines (e.g. comments, and the middle lines of
// a statement). Such a line has the count of the innermost range which holds the lines around it. The lines before the
// first line which the map maps to aren't listed, and neither are the lines after the last one. The lcov holds the
// sources in src/, without the generated schema code, as the coverage of the Node tests does. It also leaves out the
// code which the build copied from packages.
//
// Usage (in ts/): node browser_tests/coverage_lcov.ts <recorded directory> <bundles directory> <maps directory> <lcov>
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Profiler } from "node:inspector";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import v8_coverage from "@bcoe/v8-coverage";
import { decodedMappings, TraceMap } from "@jridgewell/trace-mapping";

// The coverage of a script which a page recorded.
interface RecordedScript {
    readonly url: string;
    readonly functions: Profiler.FunctionCoverage[];
}

// The coverage of a script, as `@bcoe/v8-coverage` merges it.
type ScriptCov = Parameters<typeof v8_coverage.mergeScriptCovs>[0][number];

// The V8 coverage of a bundle, by its offsets. V8's ranges nest.
class BundleCoverage {
    // The ranges, from the longest to the shortest.
    readonly #ranges: Profiler.CoverageRange[];
    // The index of the innermost range which holds each offset, or -1 if none does.
    readonly #range_per_offset: Int32Array;
    // The index of the innermost range which holds each range, or -1 if none does.
    readonly #parent_per_range: Int32Array;

    constructor(functions: readonly Profiler.FunctionCoverage[], length: number) {
        this.#ranges = functions.flatMap((coverage) => coverage.ranges);
        this.#ranges.sort((left, right) => right.endOffset - right.startOffset - (left.endOffset - left.startOffset));
        this.#range_per_offset = new Int32Array(length).fill(-1);
        this.#parent_per_range = new Int32Array(this.#ranges.length);
        this.#ranges.forEach((range, index) => {
            this.#parent_per_range[index] = this.#range_per_offset[range.startOffset] ?? -1;
            this.#range_per_offset.fill(index, range.startOffset, range.endOffset);
        });
    }

    // The count of an offset: the count of the innermost range which holds it.
    count(offset: number): number {
        return this.#ranges[this.#range_per_offset[offset] ?? -1]?.count ?? 0;
    }

    // The count of the innermost range which holds 2 offsets.
    holding_count(first_offset: number, second_offset: number): number {
        const [start, end] = [Math.min(first_offset, second_offset), Math.max(first_offset, second_offset)];
        let index = this.#range_per_offset[start] ?? -1;
        while (index >= 0 && (this.#ranges[index]?.endOffset ?? 0) <= end) {
            index = this.#parent_per_range[index] ?? -1;
        }
        return this.#ranges[index]?.count ?? 0;
    }
}

const [recorded_directory, bundles_directory, maps_directory, lcov_path, ...extra] = process.argv.slice(2);
if (
    recorded_directory === undefined ||
    bundles_directory === undefined ||
    maps_directory === undefined ||
    lcov_path === undefined ||
    extra.length > 0
) {
    throw new Error(
        "usage: node browser_tests/coverage_lcov.ts <recorded directory> <bundles directory> <maps directory> <lcov>",
    );
}

// The recorded coverages of each bundle, by the name of its file.
const recorded_by_bundle = new Map<string, ScriptCov[]>();
for (const name of readdirSync(recorded_directory)) {
    const scripts = JSON.parse(readFileSync(join(recorded_directory, name), "utf8")) as RecordedScript[];
    for (const script of scripts) {
        // A bundle has the same name whichever URL served it (e.g. jsDelivr's, for a small page).
        const bundle = basename(new URL(script.url).pathname);
        const recorded = recorded_by_bundle.get(bundle) ?? [];
        recorded.push({ scriptId: "0", url: bundle, functions: script.functions });
        recorded_by_bundle.set(bundle, recorded);
    }
}
if (recorded_by_bundle.size === 0) {
    throw new Error(`no coverage was recorded in: ${recorded_directory}`);
}

const sources_directory = resolve("src") + sep;
const generated_directory = resolve("src/schema") + sep;
// The code which the build copied from packages (e.g. svg-to-pdfkit's) isn't ours, as node_modules' isn't.
const copied_directory = resolve("src/generated") + sep;
// The count of each line of each source, by the source's path.
const counts_by_source = new Map<string, Map<number, number>>();
for (const [bundle, recorded] of recorded_by_bundle) {
    const bundle_text = readFileSync(join(bundles_directory, bundle), "utf8");
    const mapped_path = resolve(maps_directory, bundle);
    if (readFileSync(mapped_path, "utf8") !== bundle_text) {
        throw new Error(`the bundle ${bundle} differs from its build beside its source map: ${mapped_path}`);
    }
    const merged = v8_coverage.mergeScriptCovs(recorded);
    if (merged === undefined) {
        throw new Error(`no coverage of the bundle: ${bundle}`);
    }
    const coverage = new BundleCoverage(merged.functions, bundle_text.length);
    const source_map = new TraceMap(readFileSync(`${mapped_path}.map`, "utf8"));
    const source_paths = source_map.sources.map((source) => resolve(dirname(mapped_path), source ?? ""));
    // The offsets in the bundle which the map maps to each line of each source, by the source's path.
    const offsets_by_source = new Map<string, Map<number, number[]>>();
    let line_offset = 0;
    for (const segments of decodedMappings(source_map)) {
        for (const segment of segments) {
            if (segment.length === 1) {
                continue;
            }
            const [column, source_index, source_line] = segment;
            const path = source_paths[source_index] ?? "";
            if (
                !path.startsWith(sources_directory) ||
                path.startsWith(generated_directory) ||
                (path.startsWith(copied_directory) && path.endsWith(".cjs"))
            ) {
                continue;
            }
            const offsets_per_line = offsets_by_source.get(path) ?? new Map<number, number[]>();
            const offsets = offsets_per_line.get(source_line + 1) ?? [];
            offsets.push(line_offset + column);
            offsets_per_line.set(source_line + 1, offsets);
            offsets_by_source.set(path, offsets_per_line);
        }
        line_offset = bundle_text.indexOf("\n", line_offset) + 1;
    }
    for (const [path, offsets_per_line] of offsets_by_source) {
        const counts = counts_by_source.get(path) ?? new Map<number, number>();
        for (const [line, count] of line_counts(offsets_per_line, coverage)) {
            counts.set(line, Math.max(counts.get(line) ?? 0, count));
        }
        counts_by_source.set(path, counts);
    }
}

const records: string[] = [];
for (const path of [...counts_by_source.keys()].sort()) {
    records.push(`SF:${relative(".", path)}`);
    const counts = counts_by_source.get(path) ?? new Map<number, number>();
    for (const line of [...counts.keys()].sort((left, right) => left - right)) {
        records.push(`DA:${String(line)},${String(counts.get(line))}`);
    }
    records.push("end_of_record");
}
mkdirSync(dirname(lcov_path), { recursive: true });
writeFileSync(lcov_path, `${records.join("\n")}\n`);

// The count of each line which the map maps to, and of each line between 2 such lines. A line which the map maps to
// has the most of the counts of its offsets. A line between has the count of the innermost range which holds the
// offsets of the lines around it (e.g. a comment between 2 functions has the count of the code around them).
function line_counts(
    offsets_per_line: ReadonlyMap<number, readonly number[]>,
    coverage: BundleCoverage,
): (readonly [number, number])[] {
    const lines = [...offsets_per_line.keys()].sort((left, right) => left - right);
    const counts: (readonly [number, number])[] = [];
    let previous_offsets: readonly number[] = [];
    for (const line of lines) {
        const offsets = offsets_per_line.get(line) ?? [];
        const previous_line = counts.at(-1)?.[0];
        if (previous_line !== undefined && previous_line + 1 < line) {
            const count = coverage.holding_count(Math.max(...previous_offsets), Math.min(...offsets));
            for (let between_line = previous_line + 1; between_line < line; between_line += 1) {
                counts.push([between_line, count]);
            }
        }
        counts.push([line, Math.max(...offsets.map((offset) => coverage.count(offset)))]);
        previous_offsets = offsets;
    }
    return counts;
}
