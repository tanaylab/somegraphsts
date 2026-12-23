// The buttons of a shown graph: the host's own buttons, the icon of the download button, and a row of buttons which
// looks like the Plotly toolbar, over a static image of a graph. The row is plain DOM with inline styles, so it needs
// neither Plotly nor the page's styles.

import type { DrawingFormat } from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import { toggle_download_menu } from "./download_menu.ts";

/**
 * A button of a host, which the Plotly toolbar shows after its download button (see {@link ShowOptions} and
 * {@link show_plotly_toolbar}). Its `name` and `title` are as in Plotly's `modeBarButtonsToAdd`.
 */
export interface ShownGraphButton {
    /** The name of the button, unique among the buttons of the Plotly toolbar. It can't be `download`. */
    readonly name: string;
    /** The tooltip of the button. */
    readonly title: string;
    /** The icon of the button. */
    readonly icon: PlotlyToolbarIcon;
    /** Called when the user clicks the button. */
    readonly on_click: () => void;
}

/** The icon of a button of the Plotly toolbar: an SVG path in a box, as Plotly's icons are. */
export interface PlotlyToolbarIcon {
    /** The width of the box. */
    readonly width: number;
    /** The height of the box. */
    readonly height: number;
    /** The SVG path, whose `y` coordinates grow downward. */
    readonly path: string;
}

/** The options of {@link show_plotly_toolbar}. */
export interface PlotlyToolbarOptions {
    /** Called with the format which the user chose in the download menu. The host writes the file. */
    on_download: (format: DrawingFormat) => void;
    /** The host's own buttons, which follow the download button, in their order. By default, none. */
    buttons?: readonly ShownGraphButton[];
}

/** A row of buttons which {@link show_plotly_toolbar} shows over an element. */
export interface ShownPlotlyToolbar {
    /**
     * Remove the row.
     *
     * @throws {InvalidGraphError} If the row is removed already, or another {@link show_plotly_toolbar} in its element
     * replaced it.
     */
    close(): void;
}

/** The name of the download button of the Plotly toolbar. */
export const DOWNLOAD_BUTTON_NAME = "download";

/** The tooltip of the download button of the Plotly toolbar. */
export const DOWNLOAD_BUTTON_TITLE = "Download plot";

/** The icon of the download button of the Plotly toolbar: an arrow down into a tray. */
export const DOWNLOAD_ICON = {
    width: 1000,
    height: 1000,
    path: "M440 100h120v380h180l-240 280-240-280h180z M100 640h120v140h560v-140h120v260h-800z",
} as const;

// The colors of the Plotly toolbar over a white figure: its background, its icons, and a hovered icon.
const PLOTLY_TOOLBAR_BACKGROUND_COLOR = "rgba(255, 255, 255, 0.5)";
const ICON_COLOR = "rgba(68, 68, 68, 0.3)";
const HOVERED_ICON_COLOR = "rgba(68, 68, 68, 0.7)";

// The row which each element shows, and the function which removes it when another row replaces it.
const shown_rows = new WeakMap<HTMLElement, () => void>();

/**
 * Fail unless the names of the host's buttons are unique, and none is the download button's.
 *
 * @param buttons The host's buttons.
 * @throws {InvalidGraphError} If a name isn't unique.
 */
export function validate_buttons(buttons: readonly ShownGraphButton[]): void {
    const names = new Set<string>([DOWNLOAD_BUTTON_NAME]);
    for (const { name } of buttons) {
        if (names.has(name)) {
            throw new InvalidGraphError(null, `the name of a button of the Plotly toolbar isn't unique: ${name}`);
        }
        names.add(name);
    }
}

/**
 * Show a row of buttons which looks like the Plotly toolbar over an element, which shows a static image of a graph. A
 * host gives its static images the same buttons as the graphs which a graph's `show` draws.
 *
 * The row is at the top right of the element. It shows only while the mouse is over the element, or the focus is in
 * it, as the Plotly toolbar does. Its colors are those of the Plotly toolbar over a white figure. The element is
 * positioned (`position: relative`, unless it is positioned already) while it shows the row.
 *
 * The first button is the download button: the icon and the tooltip of a shown graph's. It shows the same menu
 * of the formats. Choosing one calls the `on_download` option with it, and the host writes the file. The host's own
 * buttons (the `buttons` option) follow it, in their order. Clicking one calls its `on_click`. Each button's title is
 * its tooltip. The options are copied, so changing them after the call changes nothing.
 *
 * A row which the element shows already is replaced.
 *
 * @param element The element.
 * @param options The function which writes a file, and the host's buttons.
 * @returns The shown row, to close when it is no longer shown.
 * @throws {InvalidGraphError} If a name of a host's button isn't unique, or is `download`.
 */
export function show_plotly_toolbar(element: HTMLElement, options: PlotlyToolbarOptions): ShownPlotlyToolbar {
    const on_download = options.on_download;
    const buttons = (options.buttons ?? []).map((button) => ({ ...button, icon: { ...button.icon } }));
    validate_buttons(buttons);
    shown_rows.get(element)?.();
    const row = document.createElement("div");
    row.setAttribute(
        "style",
        "position: absolute; top: 2px; right: 2px; z-index: 1001; display: flex; padding-left: 8px; opacity: 0; " +
            `transition: opacity 0.3s ease 0s; background-color: ${PLOTLY_TOOLBAR_BACKGROUND_COLOR};`,
    );
    const download_button = plotly_toolbar_button(DOWNLOAD_BUTTON_NAME, DOWNLOAD_BUTTON_TITLE, DOWNLOAD_ICON, () => {
        toggle_download_menu(download_button, on_download);
    });
    row.append(download_button);
    for (const { name, title, icon, on_click } of buttons) {
        row.append(plotly_toolbar_button(name, title, icon, on_click));
    }
    let is_mouse_over = false;
    const update_opacity = (): void => {
        row.style.opacity = is_mouse_over || element.contains(document.activeElement) ? "1" : "0";
    };
    const enter = (): void => {
        is_mouse_over = true;
        update_opacity();
    };
    const leave = (): void => {
        is_mouse_over = false;
        update_opacity();
    };
    const restore_position = getComputedStyle(element).position === "static" ? position_element(element) : null;
    element.append(row);
    element.addEventListener("pointerenter", enter);
    element.addEventListener("pointerleave", leave);
    element.addEventListener("focusin", update_opacity);
    element.addEventListener("focusout", update_opacity);
    let state: "shown" | "replaced" | "closed" = "shown";
    const remove = (): void => {
        row.remove();
        element.removeEventListener("pointerenter", enter);
        element.removeEventListener("pointerleave", leave);
        element.removeEventListener("focusin", update_opacity);
        element.removeEventListener("focusout", update_opacity);
        restore_position?.();
    };
    shown_rows.set(element, () => {
        state = "replaced";
        remove();
    });
    return {
        close(): void {
            if (state === "replaced") {
                throw new InvalidGraphError(
                    null,
                    "can't close a Plotly toolbar which another show_plotly_toolbar replaced",
                );
            }
            if (state === "closed") {
                throw new InvalidGraphError(null, "can't close a Plotly toolbar twice");
            }
            state = "closed";
            shown_rows.delete(element);
            remove();
        },
    };
}

// A button of the row, as the Plotly toolbar draws one: its name, its title, its icon, and what clicking it does. Its
// icon is darker while it is hovered or focused.
function plotly_toolbar_button(
    name: string,
    title: string,
    icon: PlotlyToolbarIcon,
    click: () => void,
): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.setAttribute("data-name", name);
    button.setAttribute(
        "style",
        "position: relative; font-size: 16px; padding: 3px 4px; height: 22px; cursor: pointer; line-height: normal; " +
            "box-sizing: border-box; border: none; background: transparent; display: grid; place-content: center;",
    );
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${String(icon.width)} ${String(icon.height)}`);
    svg.setAttribute("width", "1em");
    svg.setAttribute("height", "1em");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", icon.path);
    path.style.fill = ICON_COLOR;
    svg.append(path);
    button.append(svg);
    const highlight = (is_highlighted: boolean): void => {
        path.style.fill = is_highlighted ? HOVERED_ICON_COLOR : ICON_COLOR;
    };
    button.addEventListener("pointerenter", () => {
        highlight(true);
    });
    button.addEventListener("pointerleave", () => {
        highlight(button === document.activeElement);
    });
    button.addEventListener("focus", () => {
        highlight(true);
    });
    button.addEventListener("blur", () => {
        highlight(false);
    });
    button.addEventListener("click", click);
    return button;
}

// Position an element (`position: relative`), and return the function which restores its own inline `position`.
function position_element(element: HTMLElement): () => void {
    const own_position = element.style.position;
    element.style.position = "relative";
    return () => {
        element.style.position = own_position;
    };
}
