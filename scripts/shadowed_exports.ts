// Fail if a module exports a name which a module it star-exports (`export * from "<module>"`) also exports. The
// explicit export silently hides the star-exported one, and `tsc` doesn't complain. The modules are read as prettier
// formats them: each export starts a line.
//
// Usage: node scripts/shadowed_exports.ts <module.ts>
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

// The start of an export.
const EXPORT_START = /^export /gm;

// A star export, and the path of its module.
const STAR_EXPORT = /^export \* from "([^"]+)";/;

// A list of exported names, which may span several lines, maybe from another module.
const EXPORT_LIST = /^export (?:type )?\{([^}]*)\}/;

// An exported declaration, and its name.
const EXPORTED_DECLARATION =
    /^export (?:abstract class|async function|class|const|enum|function|interface|let|type) ([A-Za-z_$][\w$]*)/;

// The exports of a module: the names it exports itself, and the paths of the modules it star-exports.
interface ModuleExports {
    readonly names: readonly string[];
    readonly star_paths: readonly string[];
}

// The exports of the module at a path.
function module_exports(path: string): ModuleExports {
    const source = readFileSync(path, "utf8");
    const names: string[] = [];
    const star_paths: string[] = [];
    for (const export_start of source.matchAll(EXPORT_START)) {
        const export_text = source.slice(export_start.index);
        const star_path = STAR_EXPORT.exec(export_text)?.[1];
        const listed_names = EXPORT_LIST.exec(export_text)?.[1];
        const declared_name = EXPORTED_DECLARATION.exec(export_text)?.[1];
        if (star_path !== undefined) {
            star_paths.push(join(dirname(path), star_path));
        } else if (listed_names !== undefined) {
            // An entry is `name`, `type name` or `name as other`. A trailing comma leaves an empty entry.
            names.push(
                ...listed_names
                    .split(",")
                    .map((entry) => entry.trim().split(/\s+/).at(-1) ?? "")
                    .filter((name) => name !== ""),
            );
        } else if (declared_name !== undefined) {
            names.push(declared_name);
        } else {
            const export_line = export_text.split("\n", 1)[0] as string;
            throw new Error(`${path}: an export of an unknown form: ${export_line}`);
        }
    }
    return { names, star_paths };
}

/**
 * The names which a module exports which a module it star-exports also exports.
 *
 * @param path The path of the module.
 * @returns For each such name, sorted: the name, and the path of the star-exported module.
 * @throws {Error} If a module has an export of a form the script doesn't read.
 */
export function shadowed_exports(path: string): string[] {
    const { names, star_paths } = module_exports(path);
    const shadowed: string[] = [];
    for (const star_path of star_paths) {
        const star_names = new Set(module_exports(star_path).names);
        for (const name of names) {
            if (star_names.has(name)) {
                shadowed.push(`${name} (also exported by ${star_path})`);
            }
        }
    }
    return shadowed.sort();
}

if (import.meta.main) {
    const [path, ...extra] = process.argv.slice(2);
    if (path === undefined || extra.length > 0) {
        throw new Error("usage: node scripts/shadowed_exports.ts <module.ts>");
    }
    const shadowed = shadowed_exports(path);
    if (shadowed.length > 0) {
        throw new Error(`${path} exports names which hide star-exported ones:\n${shadowed.join("\n")}`);
    }
}
