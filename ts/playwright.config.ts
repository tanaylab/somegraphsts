// The browser tests: headless Chromium, loading the published bundle from ../dist through a local static server (Chrome
// refuses ES modules over file://). The gate runs the chromium project. The firefox and webkit projects run the tests
// of the pages' bundled fonts (`-g "bundled font"`) where these engines run (e.g. in Playwright's image).
import { spawnSync } from "node:child_process";

import { defineConfig } from "@playwright/test";

// The environment variable which holds the port of the static server.
const PORT_VARIABLE = "SOMEGRAPHS_BROWSER_TESTS_PORT";

// Ask the OS for a free port on 127.0.0.1. A child process listens on port 0, prints the port the OS chose, and closes.
// Fail loudly if this fails.
function free_port(): string {
    const script =
        'const server = require("node:net").createServer();' +
        'server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });';
    const result = spawnSync(process.execPath, ["-e", script], { encoding: "utf8" });
    if (result.error !== undefined) {
        throw new Error(`cannot run ${process.execPath}: ${result.error.message}`);
    }
    if (result.status !== 0) {
        throw new Error(`cannot get a free port: status ${String(result.status)}: ${result.stderr}`);
    }
    return result.stdout.trim();
}

// Playwright evaluates this file in its main process, and again in each worker. The main process chooses the port, and
// the workers inherit it with the environment. So all the processes of a run use one port, and concurrent runs (e.g. in
// several worktrees) use different ports. A port given in the environment is used as is.
process.env[PORT_VARIABLE] ??= free_port();
const port_text = process.env[PORT_VARIABLE];
const PORT = Number(port_text);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error(`invalid ${PORT_VARIABLE}: ${port_text}`);
}

export default defineConfig({
    testDir: "browser_tests",
    reporter: "line",
    use: { baseURL: `http://127.0.0.1:${String(PORT)}` },
    projects: [
        { name: "chromium", use: { browserName: "chromium" } },
        { name: "firefox", use: { browserName: "firefox" } },
        { name: "webkit", use: { browserName: "webkit" } },
    ],
    webServer: {
        command: `node ../scripts/serve.ts .. ${String(PORT)}`,
        url: `http://127.0.0.1:${String(PORT)}/ts/browser_tests/page.html`,
        reuseExistingServer: false,
    },
});
