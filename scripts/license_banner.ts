// Write the license comment which heads each bundle: our own license, then the license of each third-party package
// which the bundle holds, as the inputs of esbuild's metafile of the bundle list them. The comment is `/*! ... */`,
// which esbuild keeps as it is, also when minifying. It can be in a page's inline script.
//
// A bundle may also hold code which the metafile doesn't list as a package's: a package whose code the build copied
// (given by its directory), or code which another package holds without its notice (given by a title and a file).
//
// Usage: node scripts/license_banner.ts <metafile.json> <root of the metafile's paths> <LICENSE.md> <output.js>
//     [<package directory>...] [--notice <title> <license file>]...
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A third-party package which a bundle holds. */
export interface BundledPackage {
    /** The name of the package. */
    readonly name: string;
    /** The version of the package. */
    readonly version: string;
    /** The license of the package, as its package.json names it. */
    readonly license: string;
    /** The texts of the package's license files. */
    readonly texts: readonly string[];
}

// The name of a license file of a package, e.g. LICENSE, LICENSE.md, LICENCE.txt or LICENSE-MIT.
const LICENSE_FILE = /^licen[cs]e/i;

// The directory of the package of a bundled file, from the file's path: up to the last `node_modules/`, then the
// package's name (with its scope, if any).
const PACKAGE_DIRECTORY = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;

// What an inline script mustn't hold: the end of a script element, or the start of an HTML comment followed by the
// start of a script element, which would change where the element ends.
const SCRIPT_END = /<\/script/i;
const SCRIPT_DOUBLE_ESCAPE = /<!--.*<script[\t\n\f\r />]/is;

/**
 * Whether a text can be in an inline script element as it is: it holds no `</script` (in any case), nor `<!--`
 * followed by `<script`.
 *
 * @param text The text.
 * @returns Whether it can.
 */
export function can_be_inline_script(text: string): boolean {
    return !SCRIPT_END.test(text) && !SCRIPT_DOUBLE_ESCAPE.test(text);
}

// The line between the sections of the comment.
const SEPARATOR = "-".repeat(80);

/**
 * The third-party packages which a bundle holds, sorted by their names and versions.
 *
 * @param input_paths The paths of the bundle's inputs, as esbuild's metafile lists them.
 * @param root The directory which the paths are relative to (where esbuild ran).
 * @returns The packages.
 */
export function bundled_packages(input_paths: readonly string[], root: string): BundledPackage[] {
    const directories = new Set<string>();
    for (const path of input_paths) {
        const directory = PACKAGE_DIRECTORY.exec(path)?.[1];
        if (directory !== undefined) {
            directories.add(directory);
        }
    }
    const packages = [...directories].map((directory) => bundled_package(join(root, directory)));
    const key = (bundled: BundledPackage) => `${bundled.name} ${bundled.version}`;
    return packages.sort((left, right) => (key(left) < key(right) ? -1 : key(left) > key(right) ? 1 : 0));
}

// The package in a directory, which must have a license file.
function bundled_package(directory: string): BundledPackage {
    const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as Record<string, unknown>;
    const { name, version, license } = manifest;
    if (typeof name !== "string" || typeof version !== "string") {
        throw new Error(`no name or version in ${join(directory, "package.json")}`);
    }
    const files = readdirSync(directory)
        .filter((file) => LICENSE_FILE.test(file))
        .sort();
    if (files.length === 0) {
        throw new Error(`the bundled package ${name} ${version} has no license file in ${directory}`);
    }
    return {
        name,
        version,
        license: typeof license === "string" ? license : "no license in its package.json",
        texts: files.map((file) => readFileSync(join(directory, file), "utf8").trim()),
    };
}

/** The notice of third-party code which a bundle holds, which no package's license covers. */
export interface LicenseNotice {
    /** The title of the code. */
    readonly title: string;
    /** The text of its license. */
    readonly text: string;
}

/**
 * The license comment of a bundle: our own license, then the license of each third-party package it holds, then each
 * other notice.
 *
 * @param own_license The text of our own license.
 * @param packages The third-party packages.
 * @param notices The other notices.
 * @returns The comment, which starts with `/*!`, with a final newline.
 */
export function license_banner(
    own_license: string,
    packages: readonly BundledPackage[],
    notices: readonly LicenseNotice[] = [],
): string {
    const sections = [
        checked_text("SomeGraphs.js", `SomeGraphs.js\n\n${own_license.trim()}`),
        "SomeGraphs.js holds these packages, each under its own license.",
        ...packages.map((bundled) => {
            const title = `${bundled.name} ${bundled.version}`;
            return checked_text(title, [`${title} (${bundled.license})`, ...bundled.texts].join("\n\n"));
        }),
        ...notices.map((notice) => checked_text(notice.title, `${notice.title}\n\n${notice.text.trim()}`)),
    ];
    return `/*!\n${sections.join(`\n\n${SEPARATOR}\n\n`)}\n*/\n`;
}

// Fail unless the text of a section can be in the comment, in a page's inline script.
function checked_text(title: string, text: string): string {
    if (text.includes("*/")) {
        throw new Error(`the license of ${title} holds the end of a comment`);
    }
    if (!can_be_inline_script(text)) {
        throw new Error(`the license of ${title} can't be in an inline script element`);
    }
    return text;
}

// The usage of the script.
const USAGE =
    "usage: node scripts/license_banner.ts <metafile.json> <root> <LICENSE.md> <output.js> [<package directory>...] " +
    "[--notice <title> <license file>]...";

if (import.meta.main) {
    const [metafile_path, root, own_license_path, output_path, ...extra] = process.argv.slice(2);
    if (
        metafile_path === undefined ||
        root === undefined ||
        own_license_path === undefined ||
        output_path === undefined
    ) {
        throw new Error(USAGE);
    }
    const package_directories: string[] = [];
    const notices: LicenseNotice[] = [];
    for (let index = 0; index < extra.length; index += 1) {
        const argument = extra[index] as string;
        if (argument === "--notice") {
            const title = extra[index + 1];
            const license_path = extra[index + 2];
            if (title === undefined || license_path === undefined) {
                throw new Error(USAGE);
            }
            notices.push({ title, text: readFileSync(license_path, "utf8") });
            index += 2;
        } else {
            package_directories.push(argument);
        }
    }
    const metafile = JSON.parse(readFileSync(metafile_path, "utf8")) as { inputs: Record<string, unknown> };
    const packages = [
        ...bundled_packages(Object.keys(metafile.inputs), root),
        ...package_directories.map((directory) => bundled_package(directory)),
    ];
    writeFileSync(output_path, license_banner(readFileSync(own_license_path, "utf8"), packages, notices));
}
