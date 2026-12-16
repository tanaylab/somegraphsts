// Check the lcov coverage of the tests (from c8 and the browser tests for TypeScript, from llvm-cov for C, and from
// coverage.py for Python). Every line which isn't covered must be marked with an `UNTESTED` comment, and every line
// marked `UNTESTED` must indeed not be covered. A line marked `ONLY SEEMS TESTED` may be either (coverage tools
// misreport some lines). So may a line of only closing brackets, or of only a call of `unreachable`. A source in
// several lcov files (e.g. of the Node tests and of the browser tests) is checked once: a line is covered if any file
// covers it. Each lcov file must cover some source. Any record this doesn't understand is an error.
//
// Usage: node scripts/untested_lines.ts <coverage.lcov> ...
import { readFileSync, realpathSync } from "node:fs";

// The lcov records about functions, branches and totals, which this doesn't need.
const IGNORED_RECORDS = ["TN", "FN", "FNDA", "FNF", "FNH", "BRDA", "BRF", "BRH", "LF", "LH"];
// A line record: the line number, the execution count, and an optional checksum.
const LINE_RECORD = /^(\d+),(\d+)(?:,.*)?$/;
// A line which needs no mark (like `end` and `@assert false` in the Julia gate): only closing brackets (e.g. `}` or
// `});`), or only a call of `unreachable`, and maybe a comment.
const IMPLICITLY_UNTESTED = /^\s*(?:[}\])]+[;,]?|(?:return )?unreachable\(.*\);)\s*(?:\/\/.*)?$/;

const lcov_paths = process.argv.slice(2);
if (lcov_paths.length === 0) {
    throw new Error("usage: node scripts/untested_lines.ts <coverage.lcov> ...");
}

const problems: string[] = [];
let n_tested = 0;
let n_untested = 0;

// A source which the lcov files cover: its path (as the first file names it), its lines, and whether each line which
// the files list is covered.
interface Source {
    readonly path: string;
    readonly lines: string[];
    readonly is_covered_per_line: Map<number, boolean>;
}

// The sources, by their real paths.
const sources = new Map<string, Source>();

for (const lcov_path of lcov_paths) {
    const text = readFileSync(lcov_path, "utf8");
    if (!text.endsWith("\n")) {
        throw new Error(`${lcov_path}: no final newline`);
    }
    let source: Source | null = null;
    let n_sources = 0;
    for (const [index, record] of text.slice(0, -1).split("\n").entries()) {
        const where = `${lcov_path}:${String(index + 1)}`;
        if (record === "end_of_record") {
            if (source === null) {
                throw new Error(`${where}: end_of_record without a source`);
            }
            source = null;
            continue;
        }
        const colon = record.indexOf(":");
        if (colon < 0) {
            throw new Error(`${where}: unknown record: ${record}`);
        }
        const kind = record.slice(0, colon);
        const content = record.slice(colon + 1);
        switch (kind) {
            case "SF": {
                if (source !== null) {
                    throw new Error(`${where}: a source without an end_of_record`);
                }
                const real_path = realpathSync(content);
                source = sources.get(real_path) ?? {
                    path: content,
                    lines: readFileSync(content, "utf8").split("\n"),
                    is_covered_per_line: new Map(),
                };
                sources.set(real_path, source);
                n_sources += 1;
                break;
            }
            case "DA": {
                if (source === null) {
                    throw new Error(`${where}: a line record without a source`);
                }
                const match = LINE_RECORD.exec(content);
                const line = Number(match?.[1]);
                const count = Number(match?.[2]);
                const source_line = source.lines[line - 1];
                if (match === null || line < 1 || source_line === undefined) {
                    throw new Error(`${where}: bad line record for ${source.path}: ${record}`);
                }
                source.is_covered_per_line.set(line, (source.is_covered_per_line.get(line) ?? false) || count > 0);
                break;
            }
            default:
                if (!IGNORED_RECORDS.includes(kind)) {
                    throw new Error(`${where}: unknown record: ${record}`);
                }
        }
    }
    if (source !== null) {
        throw new Error(`${lcov_path}: the last source has no end_of_record`);
    }
    if (n_sources === 0) {
        throw new Error(`${lcov_path}: covers no sources`);
    }
}

for (const source of sources.values()) {
    const lines = [...source.is_covered_per_line.keys()].sort((left, right) => left - right);
    for (const line of lines) {
        check_line(source.path, line, source.is_covered_per_line.get(line) ?? false, source.lines[line - 1] ?? "");
    }
}

console.log(`${String(n_tested)} tested, ${String(n_untested)} untested`);
for (const problem of problems) {
    console.error(problem);
}
process.exitCode = problems.length === 0 ? 0 : 1;

// Check one line against its marks.
function check_line(source_path: string, line: number, is_covered: boolean, source_line: string): void {
    const is_only_seemingly_tested = source_line.includes("ONLY SEEMS TESTED") || IMPLICITLY_UNTESTED.test(source_line);
    const is_marked_untested = !is_only_seemingly_tested && source_line.includes("UNTESTED");
    if (is_covered) {
        n_tested += 1;
        if (is_marked_untested) {
            problems.push(`${source_path}:${String(line)}: marked UNTESTED but covered`);
        }
    } else {
        n_untested += 1;
        if (!is_marked_untested && !is_only_seemingly_tested) {
            problems.push(`${source_path}:${String(line)}: not covered: ${source_line.trim()}`);
        }
    }
}
