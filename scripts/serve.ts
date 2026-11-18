// Serve a directory over HTTP on 127.0.0.1, for the browser tests.
//
// Usage: node scripts/serve.ts <root> <port>
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const [rootArgument, port] = process.argv.slice(2);
if (rootArgument === undefined || port === undefined) {
    throw new Error("usage: node scripts/serve.ts <root> <port>");
}
const root = resolve(rootArgument);

const CONTENT_TYPES: Record<string, string> = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".json": "application/json",
};

createServer((request, response) => {
    const path = resolve(join(root, decodeURIComponent(new URL(request.url ?? "/", "http://host").pathname)));
    if (!path.startsWith(root + sep)) {
        response.writeHead(403);
        response.end();
        return;
    }
    readFile(path).then(
        (content) => {
            response.writeHead(200, { "Content-Type": CONTENT_TYPES[extname(path)] ?? "application/octet-stream" });
            response.end(content);
        },
        () => {
            response.writeHead(404);
            response.end();
        },
    );
}).listen(Number(port), "127.0.0.1");
