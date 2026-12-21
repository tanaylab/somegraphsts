import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";

const REFERENCE = join(import.meta.dirname, "..", "reference");
const SOURCES = join(import.meta.dirname, "reference", "readers");

// Run a reader on some of the tiny sources, as `make reference` runs it, returning its exit status and its outputs.
function run_reader(
    language: "julia" | "python",
    names: readonly string[],
): { status: number | null; stdout: string; stderr: string } {
    const paths = names.map((name) => join(SOURCES, name));
    const result =
        language === "julia"
            ? spawnSync("julia", [`--project=${REFERENCE}`, join(REFERENCE, "read_julia.jl"), ...paths], {
                  encoding: "utf8",
              })
            : spawnSync("python", [join(REFERENCE, "read_python.py"), ...paths], {
                  encoding: "utf8",
                  env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
              });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("read_julia.jl", () => {
    it("reads the structs, the enums, and the names exported through the top module, of several files", () => {
        const result = run_reader("julia", ["Tiny.jl", "structs.jl", "more.jl"]);
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(JSON.parse(result.stdout), {
            structs: {
                Plain: [
                    { name: "x", type: "Int", default: null },
                    { name: "untyped", type: null, default: null },
                ],
                Parametric: [
                    { name: "value", type: "T", default: "1" },
                    { name: "count", type: "Int", default: null },
                    { name: "beats", type: "Float64", default: null },
                ],
                Other: [],
                Own: [],
            },
            enums: { Mode: ["fast", "slow"], Steps: ["first", "second"] },
            exports: ["Mode", "Own", "Parametric", "Plain", "Steps"],
        });
    });

    const failures: { name: string; files: readonly string[]; message: RegExp }[] = [
        { name: "a struct body which isn't fields", files: ["struct_body.jl"], message: /unexpected call in the body/ },
        { name: "a struct defined twice", files: ["struct_twice.jl"], message: /the struct Twice is defined twice/ },
        {
            name: "an enum value which isn't a plain name",
            files: ["enum_value.jl"],
            message: /the enum Valued has a value which isn't a plain name: +first = 1/,
        },
        { name: "an enum defined twice", files: ["enum_twice.jl"], message: /the enum Again is defined twice/ },
        { name: "a module defined twice", files: ["module_twice.jl"], message: /the module Repeated is defined twice/ },
        {
            name: "an export outside a module",
            files: ["export_outside.jl"],
            message: /an export outside a module: export Loose/,
        },
        {
            name: "a re-export outside a module",
            files: ["reexport_outside.jl"],
            message: /a @reexport outside a module: @reexport using \.Structs/,
        },
        {
            name: "no top module",
            files: ["structs.jl", "more.jl"],
            message: /none of the files defines the top module \(a module named like its file\)/,
        },
        {
            name: "several top modules",
            files: ["Tiny.jl", "Twin.jl"],
            message: /several files define a top module: Tiny, Twin/,
        },
        {
            name: "a re-export of a module which isn't in the files",
            files: ["Tiny.jl", "more.jl"],
            message: /the top module re-exports the module Structs, which none of the files defines/,
        },
        {
            name: "a re-export of something other than a module",
            files: ["Partial.jl"],
            message:
                /the top module re-exports something other than modules of the files: @reexport import \.Other\.name/,
        },
        {
            name: "a re-export of a package",
            files: ["External.jl"],
            message: /the top module re-exports something other than modules of the files: @reexport using Reexport/,
        },
    ];
    for (const { name, files, message } of failures) {
        it(`fails on ${name}`, () => {
            const result = run_reader("julia", files);
            assert.equal(result.status, 1);
            assert.match(result.stderr, message);
        });
    }

    it("fails without files", () => {
        const result = run_reader("julia", []);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /usage: julia --project=scripts\/reference scripts\/reference\/read_julia\.jl/);
    });
});

describe("read_python.py", () => {
    it("reads the structs, the enums and the exported names of several files", () => {
        const result = run_reader("python", ["structs.py", "imports.py"]);
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(JSON.parse(result.stdout), {
            structs: {
                Point: [
                    { name: "x", type: "int", default: null },
                    { name: "y", type: "float", default: null },
                ],
                Plain: [
                    { name: "x", type: "int", default: null },
                    { name: "y", type: "str", default: "'a'" },
                    { name: "z", type: "int | None", default: "None" },
                ],
            },
            enums: { Mode: ["fast", "slow"] },
            exports: ["Mode", "Plain", "Point"],
        });
    });

    const failures: { name: string; file: string; message: RegExp }[] = [
        {
            name: "an enum value which isn't a plain name",
            file: "enum_value.py",
            message: /the enum Valued has an unexpected value: \(first, second\)/,
        },
        { name: "an __all__ assigned twice", file: "all_twice.py", message: /all_twice\.py is assigned twice/ },
        {
            name: "an __all__ which isn't a list",
            file: "all_not_list.py",
            message: /all_not_list\.py isn't a literal list of strings: \('A',\)/,
        },
        {
            name: "an __all__ with a name which isn't a string",
            file: "all_not_strings.py",
            message: /all_not_strings\.py isn't a literal list of strings: \['A', 1\]/,
        },
        { name: "a class defined twice", file: "class_twice.py", message: /the class Twice is defined twice/ },
        {
            name: "classes without an __all__",
            file: "no_all.py",
            message: /no_all\.py defines classes, but has no __all__/,
        },
    ];
    for (const { name, file, message } of failures) {
        it(`fails on ${name}`, () => {
            const result = run_reader("python", [file]);
            assert.equal(result.status, 1);
            assert.match(result.stderr, message);
        });
    }

    it("fails without files", () => {
        const result = run_reader("python", []);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /usage: python scripts\/reference\/read_python\.py/);
    });
});
