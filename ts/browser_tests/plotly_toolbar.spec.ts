import type { Page } from "@playwright/test";

import type * as somegraphs_module from "../src/index.ts";
import { expect, test } from "./coverage.ts";

// The id of the element which shows the row.
const ELEMENT_ID = "static-graph";

// The icon of the download button: an arrow down into a tray.
const DOWNLOAD_ICON_PATH = "M440 100h120v380h180l-240 280-240-280h180z M100 640h120v140h560v-140h120v260h-800z";

// The window of the test page: the bundle, what the row reported, and the shown row.
interface PlotlyToolbarWindow {
    readonly somegraphs: typeof somegraphs_module;
    downloads: string[];
    clicks: string[];
    shown: somegraphs_module.ShownPlotlyToolbar;
}

// Show a row over a new element of 640 x 480 pixels, whose own inline `position` is a value (if any). Each of the
// `button_names` is the name and the title of a host's button. The window records the formats which the download menu
// gives, and the names of the clicked buttons.
async function show_row(
    page: Page,
    button_names: readonly string[],
    position: string | null = null,
): Promise<string | null> {
    await page.goto("/ts/browser_tests/page.html");
    await page.waitForFunction(() => "somegraphs" in window);
    return await page.evaluate(
        ({ names, element_id, element_position }) => {
            const test_window = window as unknown as PlotlyToolbarWindow;
            const element = document.createElement("div");
            element.id = element_id;
            element.style.width = "640px";
            element.style.height = "480px";
            if (element_position !== null) {
                element.style.position = element_position;
            }
            document.body.append(element);
            test_window.downloads = [];
            test_window.clicks = [];
            try {
                test_window.shown = test_window.somegraphs.show_plotly_toolbar(element, {
                    on_download: (format) => {
                        test_window.downloads.push(format);
                    },
                    buttons: names.map((name) => ({
                        name,
                        title: name,
                        icon: { width: 10, height: 10, path: "M2 2h6v6h-6z" },
                        on_click: () => {
                            test_window.clicks.push(name);
                        },
                    })),
                });
                return null;
            } catch (error) {
                return (error as Error).message;
            }
        },
        { names: button_names, element_id: ELEMENT_ID, element_position: position },
    );
}

// The buttons of the row: the title and the icon's path of each, in their order.
async function row_buttons(page: Page): Promise<(readonly [string | null, string | null])[]> {
    return page
        .locator(`#${ELEMENT_ID} button`)
        .evaluateAll((buttons) =>
            buttons.map(
                (button) =>
                    [button.getAttribute("title"), button.querySelector("path")?.getAttribute("d") ?? null] as const,
            ),
        );
}

// The opacity of the row.
async function row_opacity(page: Page): Promise<string> {
    return page.evaluate(
        (element_id) => (document.getElementById(element_id)?.lastElementChild as HTMLElement).style.opacity,
        ELEMENT_ID,
    );
}

// Click a button of the row, by its title, with the mouse over the element.
async function click_row_button(page: Page, title: string): Promise<void> {
    await page.locator(`#${ELEMENT_ID}`).hover();
    await page.locator(`#${ELEMENT_ID} button[title="${title}"]`).click();
}

test("show_plotly_toolbar shows the download button, then the host's buttons, only while the mouse is over", async ({
    page,
}) => {
    expect(await show_row(page, ["edit", "pin"])).toBeNull();
    expect(await row_buttons(page)).toEqual([
        ["Download plot", DOWNLOAD_ICON_PATH],
        ["edit", "M2 2h6v6h-6z"],
        ["pin", "M2 2h6v6h-6z"],
    ]);
    expect(await row_opacity(page)).toBe("0");
    await page.locator(`#${ELEMENT_ID}`).hover();
    expect(await row_opacity(page)).toBe("1");
    await page.mouse.move(700, 600);
    expect(await row_opacity(page)).toBe("0");
});

test("show_plotly_toolbar gives the format which the download menu chose, and calls the host's buttons", async ({
    page,
}) => {
    await show_row(page, ["edit"]);
    await click_row_button(page, "Download plot");
    expect(await page.getByRole("menuitem").allTextContents()).toEqual([
        "PNG",
        "PDF",
        "SVG",
        "HTML",
        "Standalone HTML",
    ]);
    await page.getByRole("menuitem", { name: "Standalone HTML" }).click();
    await click_row_button(page, "Download plot");
    await page.getByRole("menuitem", { name: "PNG" }).click();
    await click_row_button(page, "edit");
    expect(
        await page.evaluate(() => {
            const test_window = window as unknown as PlotlyToolbarWindow;
            return [test_window.downloads, test_window.clicks];
        }),
    ).toEqual([["StandaloneHtmlFormat", "PngFormat"], ["edit"]]);
});

test("show_plotly_toolbar positions a static element while it shows the row", async ({ page }) => {
    await show_row(page, []);
    const position = async (): Promise<string> =>
        page.evaluate((element_id) => (document.getElementById(element_id) as HTMLElement).style.position, ELEMENT_ID);
    expect(await position()).toBe("relative");
    await page.evaluate(() => {
        (window as unknown as PlotlyToolbarWindow).shown.close();
    });
    expect(await position()).toBe("");
    expect(await page.locator(`#${ELEMENT_ID} button`).count()).toBe(0);
    await show_row(page, [], "absolute");
    expect(await position()).toBe("absolute");
});

test("show_plotly_toolbar replaces the row which the element shows, and a row can't close twice", async ({ page }) => {
    await show_row(page, ["edit"]);
    const errors = await page.evaluate((element_id) => {
        const test_window = window as unknown as PlotlyToolbarWindow;
        const element = document.getElementById(element_id) as HTMLElement;
        const replaced = test_window.shown;
        const shown = test_window.somegraphs.show_plotly_toolbar(element, { on_download: () => undefined });
        const messages: string[] = [];
        for (const row of [replaced, shown, shown]) {
            try {
                row.close();
            } catch (error) {
                messages.push((error as Error).message);
            }
        }
        return messages;
    }, ELEMENT_ID);
    expect(errors).toEqual([
        "can't close a Plotly toolbar which another show_plotly_toolbar replaced",
        "can't close a Plotly toolbar twice",
    ]);
    expect(await page.locator(`#${ELEMENT_ID} button`).count()).toBe(0);
});

test("show_plotly_toolbar fails if a name of a host's button isn't unique", async ({ page }) => {
    for (const button_names of [["download"], ["edit", "pin", "edit"]]) {
        expect(await show_row(page, button_names)).toBe(
            `the name of a button of the Plotly toolbar isn't unique: ${String(button_names.at(-1))}`,
        );
        expect(await page.locator(`#${ELEMENT_ID} button`).count()).toBe(0);
    }
});
