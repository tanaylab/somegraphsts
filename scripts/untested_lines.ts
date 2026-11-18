// Check the lcov coverage of the tests (from c8 for TypeScript, from llvm-cov for C). Every line which isn't covered
// must be marked with an `UNTESTED` comment, and every line marked `UNTESTED` must indeed not be covered. A line marked
// `ONLY SEEMS TESTED` may be either (coverage tools misreport some lines). So may a line of only closing brackets, or
// of only a call of `unreachable`. Each lcov file must cover some source. Any record this doesn't understand is an
// error.
//
// Usage: node scripts/untested_lines.ts <coverage.lcov> ...
import { readFileSync } from "node:fs";

// The lcov records about functions, branches and totals, which this doesn't need.
const IGNORED_RECORDS = ["TN", "FN", "FNDA", "FNF", "FNH", "BRDA", "BRF", "BRH", "LF", "LH"];
// A line record: the line number, the execution count, and an optional checksum.
const LINE_RECORD = /^(\d+),(\d+)(?:,.*)?$/;
// A line which needs no mark (like `end` and `@assert false` in the Julia gate): only closing brackets (e.g. `}` or
// `});`), or only a call of `unreachable`, and maybe a comment.
const IMPLICITLY_UNTESTED = /^\s*(?:[}\])]+[;,]?|(?:return )?unreachable\(.*\);)\s*(?:\/\/.*)?$/;

const lcovPaths = process.argv.slice(2);
if (lcovPaths.length === 0) {
    throw new Error("usage: node scripts/untested_lines.ts <coverage.lcov> ...");
}

const problems: string[] = [];
let nTested = 0;
let nUntested = 0;

for (const lcovPath of lcovPaths) {
    const text = readFileSync(lcovPath, "utf8");
    if (!text.endsWith("\n")) {
        throw new Error(`${lcovPath}: no final newline`);
    }
    let source: { path: string; lines: string[] } | null = null;
    let nSources = 0;
    for (const [index, record] of text.slice(0, -1).split("\n").entries()) {
        const where = `${lcovPath}:${String(index + 1)}`;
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
            case "SF":
                if (source !== null) {
                    throw new Error(`${where}: a source without an end_of_record`);
                }
                source = { path: content, lines: readFileSync(content, "utf8").split("\n") };
                nSources += 1;
                break;
            case "DA": {
                if (source === null) {
                    throw new Error(`${where}: a line record without a source`);
                }
                const match = LINE_RECORD.exec(content);
                const line = Number(match?.[1]);
                const count = Number(match?.[2]);
                const sourceLine = source.lines[line - 1];
                if (match === null || line < 1 || sourceLine === undefined) {
                    throw new Error(`${where}: bad line record for ${source.path}: ${record}`);
                }
                checkLine(source.path, line, count > 0, sourceLine);
                break;
            }
            default:
                if (!IGNORED_RECORDS.includes(kind)) {
                    throw new Error(`${where}: unknown record: ${record}`);
                }
        }
    }
    if (source !== null) {
        throw new Error(`${lcovPath}: the last source has no end_of_record`);
    }
    if (nSources === 0) {
        throw new Error(`${lcovPath}: covers no sources`);
    }
}

console.log(`${String(nTested)} tested, ${String(nUntested)} untested`);
for (const problem of problems) {
    console.error(problem);
}
process.exitCode = problems.length === 0 ? 0 : 1;

// Check one line against its marks.
function checkLine(sourcePath: string, line: number, isCovered: boolean, sourceLine: string): void {
    const isOnlySeeminglyTested = sourceLine.includes("ONLY SEEMS TESTED") || IMPLICITLY_UNTESTED.test(sourceLine);
    const isMarkedUntested = !isOnlySeeminglyTested && sourceLine.includes("UNTESTED");
    if (isCovered) {
        nTested += 1;
        if (isMarkedUntested) {
            problems.push(`${sourcePath}:${String(line)}: marked UNTESTED but covered`);
        }
    } else {
        nUntested += 1;
        if (!isMarkedUntested && !isOnlySeeminglyTested) {
            problems.push(`${sourcePath}:${String(line)}: not covered: ${sourceLine.trim()}`);
        }
    }
}
