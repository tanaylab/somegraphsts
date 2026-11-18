// Print the names of the exports of a WebAssembly module, one per line, sorted.
//
// Usage: node scripts/wasm_exports.ts <module.wasm>
import { readFileSync } from "node:fs";

const [wasm_path, ...extra] = process.argv.slice(2);
if (wasm_path === undefined || extra.length > 0) {
    throw new Error("usage: node scripts/wasm_exports.ts <module.wasm>");
}

const module = new WebAssembly.Module(readFileSync(wasm_path));
for (const name of WebAssembly.Module.exports(module)
    .map((entry) => `${entry.kind} ${entry.name}`)
    .sort()) {
    console.log(name);
}
