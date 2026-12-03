// The browser tests: headless Chromium, loading the published bundle from ../dist through a local static server (Chrome
// refuses ES modules over file://). The gate runs the chromium project. The firefox and webkit projects run the tests
// of the pages' bundled fonts (`-g "bundled font"`) where these engines run (e.g. in Playwright's image).
import { defineConfig } from "@playwright/test";

const PORT = 8787;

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
