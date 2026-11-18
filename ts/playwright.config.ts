// The browser tests: headless Chromium, loading the published bundle from ../dist through a local static server (Chrome
// refuses ES modules over file://).
import { defineConfig } from "@playwright/test";

const PORT = 8787;

export default defineConfig({
    testDir: "browser_tests",
    reporter: "line",
    use: { baseURL: `http://127.0.0.1:${String(PORT)}` },
    projects: [{ name: "chromium", use: { browserName: "chromium" } }],
    webServer: {
        command: `node ../scripts/serve.ts .. ${String(PORT)}`,
        url: `http://127.0.0.1:${String(PORT)}/ts/browser_tests/page.html`,
        reuseExistingServer: false,
    },
});
