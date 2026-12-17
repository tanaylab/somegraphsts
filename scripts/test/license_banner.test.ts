import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { bundled_packages, type BundledPackage, license_banner } from "../license_banner.ts";

const LICENSE_BANNER = join(import.meta.dirname, "..", "license_banner.ts");

// The inputs of a bundle, as esbuild's metafile lists them: our own sources, and files of 3 packages (one nested).
const INPUT_PATHS = [
    "src/index.ts",
    "node_modules/alpha/index.js",
    "node_modules/alpha/lib/more.js",
    "node_modules/@scope/beta/beta.js",
    "node_modules/alpha/node_modules/gamma/gamma.js",
];

// The packages of the inputs.
const PACKAGES: readonly BundledPackage[] = [
    { name: "@scope/beta", version: "2.0.0", license: "Apache-2.0", texts: ["beta's licence", "beta's MIT license"] },
    { name: "alpha", version: "1.0.0", license: "MIT", texts: ["alpha's license"] },
    { name: "gamma", version: "0.1.0", license: "no license in its package.json", texts: ["gamma's license"] },
];

// The directory of the fake packages.
let root = "";

// Write a fake package: its package.json, and its files.
function write_package(directory: string, manifest: object, files: Readonly<Record<string, string>>): void {
    mkdirSync(join(root, directory), { recursive: true });
    writeFileSync(join(root, directory, "package.json"), JSON.stringify(manifest));
    for (const [name, text] of Object.entries(files)) {
        writeFileSync(join(root, directory, name), text);
    }
}

before(() => {
    root = mkdtempSync(join(tmpdir(), "license-banner-"));
    write_package(
        "node_modules/alpha",
        { name: "alpha", version: "1.0.0", license: "MIT" },
        {
            LICENSE: "alpha's license\n",
            "index.js": "",
        },
    );
    write_package(
        "node_modules/@scope/beta",
        { name: "@scope/beta", version: "2.0.0", license: "Apache-2.0" },
        {
            "LICENCE.md": "beta's licence\n",
            "LICENSE-MIT": "\nbeta's MIT license\n",
        },
    );
    write_package(
        "node_modules/alpha/node_modules/gamma",
        { name: "gamma", version: "0.1.0" },
        {
            "license.txt": "gamma's license",
        },
    );
    write_package("node_modules/delta", { name: "delta", version: "3.0.0", license: "MIT" }, { "README.md": "" });
    write_package("node_modules/epsilon", { name: "epsilon" }, { LICENSE: "" });
});

after(() => {
    rmSync(root, { recursive: true });
});

describe("bundled_packages", () => {
    it("finds the packages of the inputs, with their license files, sorted", () => {
        assert.deepEqual(bundled_packages(INPUT_PATHS, root), PACKAGES);
    });

    it("fails on a package without a license file", () => {
        assert.throws(
            () => bundled_packages(["node_modules/delta/delta.js"], root),
            new Error(`the bundled package delta 3.0.0 has no license file in ${join(root, "node_modules/delta")}`),
        );
    });

    it("fails on a package without a name or a version", () => {
        assert.throws(
            () => bundled_packages(["node_modules/epsilon/epsilon.js"], root),
            new Error(`no name or version in ${join(root, "node_modules/epsilon/package.json")}`),
        );
    });
});

describe("license_banner", () => {
    it("holds our license, then each package's license", () => {
        const separator = "-".repeat(80);
        assert.equal(
            license_banner("Our license.\n", PACKAGES.slice(1, 2)),
            [
                "/*!",
                "SomeGraphs.js",
                "",
                "Our license.",
                "",
                separator,
                "",
                "SomeGraphs.js holds these packages, each under its own license.",
                "",
                separator,
                "",
                "alpha 1.0.0 (MIT)",
                "",
                "alpha's license",
                "*/",
                "",
            ].join("\n"),
        );
    });

    it("holds each other notice after the packages' licenses", () => {
        const separator = "-".repeat(80);
        assert.equal(
            license_banner(
                "Our license.\n",
                [],
                [{ title: "Zeta, which alpha holds (MIT)", text: "zeta's license\n" }],
            ),
            [
                "/*!",
                "SomeGraphs.js",
                "",
                "Our license.",
                "",
                separator,
                "",
                "SomeGraphs.js holds these packages, each under its own license.",
                "",
                separator,
                "",
                "Zeta, which alpha holds (MIT)",
                "",
                "zeta's license",
                "*/",
                "",
            ].join("\n"),
        );
        assert.throws(
            () => license_banner("", [], [{ title: "Zeta", text: "a </script> b" }]),
            new Error("the license of Zeta can't be in an inline script element"),
        );
    });

    it("fails on a license which can't be in the comment, or in an inline script", () => {
        const text_package = (text: string): BundledPackage => ({ ...(PACKAGES[1] as BundledPackage), texts: [text] });
        assert.throws(
            () => license_banner("", [text_package("a */ b")]),
            new Error("the license of alpha 1.0.0 holds the end of a comment"),
        );
        for (const text of ["a </SCRIPT> b", "a <!-- b <script>"]) {
            assert.throws(
                () => license_banner("", [text_package(text)]),
                new Error("the license of alpha 1.0.0 can't be in an inline script element"),
            );
        }
        assert.throws(
            () => license_banner("*/", []),
            new Error("the license of SomeGraphs.js holds the end of a comment"),
        );
    });
});

describe("license_banner.ts", () => {
    it("writes the banner of a metafile's packages", () => {
        const metafile_path = join(root, "metafile.json");
        const own_license_path = join(root, "LICENSE.md");
        const output_path = join(root, "banner.js");
        writeFileSync(
            metafile_path,
            JSON.stringify({ inputs: Object.fromEntries(INPUT_PATHS.map((path) => [path, {}])) }),
        );
        writeFileSync(own_license_path, "Our license.\n");
        const result = spawnSync(
            process.execPath,
            [LICENSE_BANNER, metafile_path, root, own_license_path, output_path],
            {
                encoding: "utf8",
            },
        );
        assert.equal(result.status, 0, result.stderr);
        assert.equal(readFileSync(output_path, "utf8"), license_banner("Our license.\n", PACKAGES));
    });

    it("adds the given packages and notices", () => {
        const metafile_path = join(root, "empty_metafile.json");
        const own_license_path = join(root, "LICENSE.md");
        const notice_path = join(root, "zeta.txt");
        const output_path = join(root, "extra_banner.js");
        writeFileSync(metafile_path, JSON.stringify({ inputs: { "src/index.ts": {} } }));
        writeFileSync(own_license_path, "Our license.\n");
        writeFileSync(notice_path, "zeta's license\n");
        const script_arguments = [metafile_path, root, own_license_path, output_path, join(root, "node_modules/alpha")];
        const result = spawnSync(
            process.execPath,
            [LICENSE_BANNER, ...script_arguments, "--notice", "Zeta (MIT)", notice_path],
            { encoding: "utf8" },
        );
        assert.equal(result.status, 0, result.stderr);
        assert.equal(
            readFileSync(output_path, "utf8"),
            license_banner("Our license.\n", PACKAGES.slice(1, 2), [{ title: "Zeta (MIT)", text: "zeta's license\n" }]),
        );
    });

    it("fails without its arguments, or with a notice without its title and file", () => {
        for (const script_arguments of [[], ["metafile.json", "root", "LICENSE.md", "banner.js", "--notice", "Zeta"]]) {
            const result = spawnSync(process.execPath, [LICENSE_BANNER, ...script_arguments], { encoding: "utf8" });
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /usage: node scripts\/license_banner\.ts/);
        }
    });
});
