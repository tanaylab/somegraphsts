// Serve a directory over HTTP on 127.0.0.1, for the browser tests. Every request it can't serve is logged with why.
//
// Usage: node scripts/serve.ts <root> <port>
import { readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const [rootArgument, portArgument, ...extra] = process.argv.slice(2);
if (rootArgument === undefined || portArgument === undefined || extra.length > 0) {
    throw new Error("usage: node scripts/serve.ts <root> <port>");
}
const port = Number(portArgument);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`invalid port: ${portArgument}`);
}
const root = resolve(rootArgument);

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
    [".html", "text/html"],
    [".js", "text/javascript"],
    [".wasm", "application/wasm"],
    [".json", "application/json"],
]);

// Respond with an error status, and log why.
function fail(response: ServerResponse, status: number, reason: string): void {
    console.error(`serve.ts: ${String(status)}: ${reason}`);
    response.writeHead(status);
    response.end();
}

createServer((request, response) => {
    if (request.url === undefined) {
        fail(response, 400, "a request without a URL");
        return;
    }
    let pathname: string;
    try {
        pathname = decodeURIComponent(new URL(request.url, "http://host").pathname);
    } catch (error) {
        fail(response, 400, `bad URL: ${request.url}: ${String(error)}`);
        return;
    }
    const path = resolve(join(root, pathname));
    if (!path.startsWith(root + sep)) {
        fail(response, 403, `outside of ${root}: ${path}`);
        return;
    }
    const contentType = CONTENT_TYPES.get(extname(path));
    if (contentType === undefined) {
        fail(response, 500, `no content type for: ${path}`);
        return;
    }
    readFile(path).then(
        (content) => {
            response.writeHead(200, { "Content-Type": contentType });
            response.end(content);
        },
        (error: unknown) => {
            const isMissing = error instanceof Error && "code" in error && error.code === "ENOENT";
            fail(response, isMissing ? 404 : 500, `${path}: ${String(error)}`);
        },
    );
}).listen(port, "127.0.0.1");
