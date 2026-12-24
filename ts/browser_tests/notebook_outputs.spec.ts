import "../test/plotly_globals.ts";

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Page } from "@playwright/test";

import { graph_to_html } from "../src/render/pages.ts";
import { expect, test } from "./coverage.ts";
import { CDN_FILES, fixture_graph, open_page, ROOT, type ServedFile } from "./page_tools.ts";

// A template of the package, as published.
function published_template(name: string): string {
    return readFileSync(join(ROOT, "dist", "js", `somegraphs.${name}.html`), "utf8");
}

const SMALL_TEMPLATE = published_template("small");
const NOTEBOOK_PAGE_TEMPLATE = published_template("notebook_page");
const NOTEBOOK_IMAGE_TEMPLATE = published_template("notebook_image");
const NOTEBOOK_PDF_TEMPLATE = published_template("notebook_pdf");
const NOTEBOOK_PART = published_template("notebook_part");

// The size of the figures of the outputs, in pixels.
const WIDTH = 400;
const HEIGHT = 300;

// A PNG of 1 by 1 pixels, as a data URI. An output shows it at the figure's size.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const PNG_URI = `data:image/png;base64,${PNG}`;

// An SVG, as a data URI.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${String(HEIGHT)}"></svg>`;
const SVG_URI = `data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}`;

// The bytes of a stand-in PDF. A test only checks that the output frames them.
const PDF_BYTES = Buffer.from("%PDF-1.4 a stand-in\n%%EOF\n");

// The bundle, which a page of a small page loads from jsDelivr.
const BUNDLE_FILE = CDN_FILES.get("somegraphs") as ServedFile;

// The directory of the pages which the tests write.
let pages_directory = "";

test.beforeAll(() => {
    pages_directory = mkdtempSync(join(tmpdir(), "somegraphs-notebook-outputs-"));
});

test.afterAll(() => {
    rmSync(pages_directory, { recursive: true });
});

// A template with every one of its placeholders replaced by its value, as a host fills it.
function filled(template: string, values: Readonly<Record<string, string>>): string {
    let text = template;
    for (const [name, value] of Object.entries(values)) {
        text = text.split(`<!--SOMEGRAPHS_${name}-->`).join(value);
    }
    expect(text).not.toContain("<!--SOMEGRAPHS_");
    return text;
}

// A text escaped for an HTML attribute, as the usage page has it.
function escaped_attribute(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#x27;");
}

// The page of a notebook output of a points graph: its small page, with the part of a notebook output.
async function notebook_page(): Promise<string> {
    return graph_to_html(
        fixture_graph("points"),
        { template: SMALL_TEMPLATE },
        { is_standalone: false, notebook_part: NOTEBOOK_PART },
    );
}

// The notebook output of an HTML drawing of a points graph.
async function html_output(id: string): Promise<string> {
    const page = await notebook_page();
    return filled(NOTEBOOK_PAGE_TEMPLATE, {
        ID: id,
        IMAGE: PNG_URI,
        WIDTH: String(WIDTH),
        HEIGHT: String(HEIGHT),
        PAGE: escaped_attribute(page),
    });
}

// Write a page which holds notebook outputs, as a notebook holds them. Return its URL.
function write_host(name: string, outputs: readonly string[]): string {
    const path = join(pages_directory, `${name}.html`);
    const body = outputs.map((output) => `<div class="output">${output}</div>`).join("\n");
    const head = '<head><meta charset="utf-8" /></head>';
    writeFileSync(path, `<!doctype html>\n<html lang="en">${head}<body>${body}</body></html>`);
    return pathToFileURL(path).href;
}

// Open a page which holds notebook outputs. Serve the files of the CDN, but hold the bundle until `release` is called.
// Return `release`.
async function open_held(page: Page, url: string): Promise<() => void> {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route("**/*", async (route) => {
        const request_url = route.request().url();
        if (request_url === url) {
            return route.continue();
        }
        const file = [...CDN_FILES.values()].find((served) => served.url === request_url);
        if (file === undefined) {
            return route.abort();
        }
        if (file === BUNDLE_FILE) {
            await held;
        }
        return route.fulfill({
            body: file.body,
            contentType: file.content_type,
            headers: { "Access-Control-Allow-Origin": "*" },
        });
    });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    return release;
}

test("an HTML drawing's notebook output shows its PNG in its page until the graph draws", async ({ page }) => {
    const url = write_host("held", [await html_output("held1")]);
    const release = await open_held(page, url);
    const outer_image = page.locator('[data-somegraphs-static="held1"] img');
    const frame = page.frameLocator('iframe[data-somegraphs-page="held1"]');
    const inner_image = frame.locator(".somegraphs-notebook-image");
    await expect(outer_image).toBeHidden();
    await expect(inner_image).toBeVisible();
    expect(await inner_image.getAttribute("src")).toBe(PNG_URI);
    expect(await inner_image.boundingBox()).toMatchObject({ width: WIDTH, height: HEIGHT });
    release();
    await expect(frame.locator(".js-plotly-plot .main-svg").first()).toBeVisible();
    await expect(inner_image).toBeHidden();
});

// A notebook output without its iframe and scripts, as a notebook which drops them shows it.
function bare_output(output: string): string {
    const bare = output.replace(/<iframe[^>]*>\s*<\/iframe>/u, "").replaceAll(/<script>.*?<\/script>/gsu, "");
    expect(bare).not.toContain("<iframe");
    return bare;
}

test("an HTML drawing's notebook output without its iframe and scripts shows its PNG", async ({ page }) => {
    await open_page(page, write_host("bare", [bare_output(await html_output("bare1"))]), []);
    const outer_image = page.locator('[data-somegraphs-static="bare1"] img');
    await expect(outer_image).toBeVisible();
    expect(await outer_image.boundingBox()).toMatchObject({ width: WIDTH, height: HEIGHT });
});

test("of 2 notebook outputs with the same id, the one without its iframe still shows its PNG", async ({ page }) => {
    const output = await html_output("same1");
    await open_page(page, write_host("same", [output, bare_output(output)]), []);
    const outer_images = page.locator('[data-somegraphs-static="same1"] img');
    await expect(outer_images).toHaveCount(2);
    await expect(outer_images.nth(0)).toBeHidden();
    await expect(outer_images.nth(1)).toBeVisible();
});

test("an HTML drawing's notebook output whose page can't load the bundle shows the error box over its PNG", async ({
    page,
}) => {
    const files = [...CDN_FILES.values()].filter((file) => file !== BUNDLE_FILE);
    await open_page(page, write_host("offline", [await html_output("offline1")]), files);
    const frame = page.frameLocator('iframe[data-somegraphs-page="offline1"]');
    await expect(frame.locator(".somegraphs-error")).toBeVisible();
    await expect(frame.locator(".somegraphs-notebook-image")).toBeHidden();
});

test("the page of a notebook output removes its PNG outside the output, and draws its graph", async ({ page }) => {
    const path = join(pages_directory, "outside.html");
    writeFileSync(path, await notebook_page());
    const files = [...CDN_FILES.values()];
    await open_page(page, pathToFileURL(path).href, files);
    await expect(page.locator(".js-plotly-plot .main-svg").first()).toBeVisible();
    await expect(page.locator(".somegraphs-notebook-image")).toHaveCount(0);
    const other_frame = `<iframe srcdoc="${escaped_attribute(await notebook_page())}"></iframe>`;
    const host_url = write_host("other_frame", [`<div><img src="${PNG_URI}" /></div>${other_frame}`]);
    const framed = await page.context().newPage();
    await open_page(framed, host_url, files);
    const frame = framed.frameLocator("iframe");
    await expect(frame.locator(".js-plotly-plot .main-svg").first()).toBeVisible();
    await expect(frame.locator(".somegraphs-notebook-image")).toHaveCount(0);
    await framed.close();
});

// The notebook output of a PDF drawing.
function pdf_output(): string {
    return filled(NOTEBOOK_PDF_TEMPLATE, {
        IMAGE: PNG_URI,
        BASE64: PDF_BYTES.toString("base64"),
        WIDTH: String(WIDTH),
        HEIGHT: String(HEIGHT),
    });
}

test("a PDF drawing's notebook output without its iframe and scripts shows its PNG", async ({ page }) => {
    await open_page(page, write_host("bare_pdf", [bare_output(pdf_output())]), []);
    const image = page.locator("img");
    await expect(image).toBeVisible();
    expect(await image.getAttribute("src")).toBe(PNG_URI);
    expect(await image.boundingBox()).toMatchObject({ width: WIDTH, height: HEIGHT });
});

test("the notebook outputs of PNG, SVG and PDF drawings show them, one after the other", async ({ page }) => {
    const sizes = { WIDTH: String(WIDTH), HEIGHT: String(HEIGHT) };
    const outputs = [
        filled(NOTEBOOK_IMAGE_TEMPLATE, { IMAGE: PNG_URI, ...sizes }),
        filled(NOTEBOOK_IMAGE_TEMPLATE, { IMAGE: SVG_URI, ...sizes }),
        pdf_output(),
    ];
    await open_page(page, write_host("drawings", [outputs.join("\n")]), []);
    const images = page.locator("img");
    await expect(images).toHaveCount(3);
    expect(await images.nth(0).getAttribute("src")).toBe(PNG_URI);
    expect(await images.nth(1).getAttribute("src")).toBe(SVG_URI);
    await expect(images.nth(2)).toBeHidden();
    const frame = page.locator("iframe");
    await expect(frame).toHaveAttribute("src", /^blob:.*#zoom=100$/u);
    const boxes = await Promise.all(
        [images.nth(0), images.nth(1), frame].map(async (element) => element.boundingBox()),
    );
    expect(boxes.map((box) => [box?.width, box?.height])).toEqual([
        [WIDTH, HEIGHT],
        [WIDTH, HEIGHT],
        [WIDTH + 100, HEIGHT + 150],
    ]);
    const tops = boxes.map((box) => box?.y ?? 0);
    expect(tops[0]).toBeLessThan(tops[1] ?? 0);
    expect(tops[1]).toBeLessThan(tops[2] ?? 0);
    const framed = await frame.evaluate(async (element: HTMLIFrameElement) => {
        const response = await fetch(element.src.replace(/#.*$/u, ""));
        return [response.headers.get("content-type"), Array.from(new Uint8Array(await response.arrayBuffer()))];
    });
    expect(framed).toEqual(["application/pdf", Array.from(PDF_BYTES)]);
});
