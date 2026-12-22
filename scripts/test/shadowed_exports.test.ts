import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { shadowed_exports } from "../shadowed_exports.ts";

const SHADOWED_EXPORTS = join(import.meta.dirname, "..", "shadowed_exports.ts");

// The star-exported module, with each form of an exported declaration.
const STAR_MODULE = [
    "export abstract class Shape {}",
    "export class Circle extends Shape {}",
    "export const RADIUS = 1;",
    "export function area(): number {",
    "    return 0;",
    "}",
    "export interface CircleOptions {",
    "    radius?: number;",
    "}",
    "export type Size = number;",
    "const hidden = 2;",
    "",
].join("\n");

// A module whose explicit exports differ from the star-exported ones.
const CLEAN_MODULE = [
    'import { other } from "./other.ts";',
    "export {",
    "    type Options,",
    "    render,",
    '} from "./render.ts";',
    'export * from "./shapes.ts";',
    "export { other };",
    "export const hidden = 3;",
    "",
].join("\n");

// A module whose explicit exports hide star-exported ones, by lists and by a declaration.
const SHADOWING_MODULE = [
    "export {",
    "    area,",
    "    type CircleOptions,",
    "    draw as Circle,",
    '} from "./render.ts";',
    'export { type Size } from "./sizes.ts";',
    'export * from "./shapes.ts";',
    "export const RADIUS = 2;",
    "",
].join("\n");

// The directory of the modules.
let root = "";

before(() => {
    root = mkdtempSync(join(tmpdir(), "shadowed_exports-"));
    writeFileSync(join(root, "shapes.ts"), STAR_MODULE);
    writeFileSync(join(root, "clean.ts"), CLEAN_MODULE);
    writeFileSync(join(root, "shadowing.ts"), SHADOWING_MODULE);
    writeFileSync(join(root, "unknown.ts"), 'export * from "./shapes.ts";\nexport default 1;\n');
});

after(() => {
    rmSync(root, { recursive: true });
});

describe("shadowed_exports", () => {
    it("finds no names when the explicit exports differ from the star-exported ones", () => {
        assert.deepEqual(shadowed_exports(join(root, "clean.ts")), []);
    });

    it("finds the names of lists and declarations which hide star-exported ones", () => {
        const star_path = join(root, "shapes.ts");
        assert.deepEqual(
            shadowed_exports(join(root, "shadowing.ts")),
            ["Circle", "CircleOptions", "RADIUS", "Size", "area"].map(
                (name) => `${name} (also exported by ${star_path})`,
            ),
        );
    });

    it("fails on an export of an unknown form", () => {
        const path = join(root, "unknown.ts");
        assert.throws(() => shadowed_exports(path), {
            message: `${path}: an export of an unknown form: export default 1;`,
        });
    });
});

describe("the shadowed_exports script", () => {
    it("passes a module without shadowed exports", () => {
        const result = spawnSync(process.execPath, [SHADOWED_EXPORTS, join(root, "clean.ts")], { encoding: "utf8" });
        assert.equal(result.status, 0, result.stderr);
    });

    it("fails a module with shadowed exports, and lists them", () => {
        const path = join(root, "shadowing.ts");
        const result = spawnSync(process.execPath, [SHADOWED_EXPORTS, path], { encoding: "utf8" });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /exports names which hide star-exported ones:\nCircle \(also exported by /);
    });

    it("fails without its argument, or with extra arguments", () => {
        for (const script_arguments of [[], ["a.ts", "b.ts"]]) {
            const result = spawnSync(process.execPath, [SHADOWED_EXPORTS, ...script_arguments], { encoding: "utf8" });
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /usage: node scripts\/shadowed_exports\.ts/);
        }
    });
});
