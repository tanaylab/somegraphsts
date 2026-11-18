// Check the lcov coverage of the tests (from c8 for TypeScript, from llvm-cov for C). Every line which isn't covered
// must be marked with an `UNTESTED` comment, and every line marked `UNTESTED` must indeed not be covered. A line marked
// `ONLY SEEMS TESTED` may be either (coverage tools misreport some lines).
//
// Usage: node scripts/untested_lines.ts <coverage.lcov> ...
import { readFileSync } from "node:fs";

const lcovPaths = process.argv.slice(2);
if (lcovPaths.length === 0) {
    throw new Error("usage: node scripts/untested_lines.ts <coverage.lcov> ...");
}

const problems: string[] = [];
let nTested = 0;
let nUntested = 0;

for (const lcovPath of lcovPaths) {
    let sourcePath: string | null = null;
    let sourceLines: string[] = [];
    for (const record of readFileSync(lcovPath, "utf8").split("\n")) {
        if (record.startsWith("SF:")) {
            sourcePath = record.slice(3);
            sourceLines = readFileSync(sourcePath, "utf8").split("\n");
        } else if (record.startsWith("DA:") && sourcePath !== null) {
            const [lineText, countText] = record.slice(3).split(",");
            const line = Number(lineText);
            const isCovered = Number(countText) > 0;
            const source = sourceLines[line - 1] ?? "";
            const isOnlySeeminglyTested = source.includes("ONLY SEEMS TESTED");
            const isMarkedUntested = !isOnlySeeminglyTested && source.includes("UNTESTED");
            if (isCovered) {
                nTested += 1;
                if (isMarkedUntested) {
                    problems.push(`${sourcePath}:${String(line)}: marked UNTESTED but covered`);
                }
            } else {
                nUntested += 1;
                if (!isMarkedUntested && !isOnlySeeminglyTested) {
                    problems.push(`${sourcePath}:${String(line)}: not covered: ${source.trim()}`);
                }
            }
        }
    }
}

console.log(`${String(nTested)} tested, ${String(nUntested)} untested`);
for (const problem of problems) {
    console.error(problem);
}
process.exitCode = problems.length === 0 ? 0 : 1;
