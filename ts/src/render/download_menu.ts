// The menu of the download button of a shown graph: a list of entries under the button, each of which calls its action.
// The menu is plain DOM with inline styles, so it needs neither Plotly nor the page's styles.

/** An entry of a download menu: its label, and what choosing it does. */
export interface DownloadMenuEntry {
    readonly label: string;
    readonly choose: () => void;
}

// The menu which is shown, and how to close it, if any.
let shown_menu: { readonly button: Element; readonly close: () => void } | null = null;

/**
 * Show the menu of a download button, under the button, aligned to its right edge. Showing it while it is shown
 * closes it instead. Choosing an entry closes the menu, then calls its `choose`. So does a press of the mouse outside
 * the menu, or the Escape key, without choosing. The menu is in the page's body, above everything else, and its
 * colors are the system colors of the user's color scheme (light or dark).
 *
 * @param button The download button.
 * @param entries The entries, in their order in the menu.
 */
export function toggle_download_menu(button: Element, entries: readonly DownloadMenuEntry[]): void {
    const was_shown_by_button = shown_menu?.button === button;
    shown_menu?.close();
    if (was_shown_by_button) {
        return;
    }
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.setAttribute(
        "style",
        "position: fixed; z-index: 2147483647; display: flex; flex-direction: column; padding: 4px 0; " +
            "border: 1px solid GrayText; border-radius: 4px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); " +
            "color-scheme: light dark; background-color: Canvas; color: CanvasText; font: 13px/1.4 system-ui, " +
            "sans-serif;",
    );
    const close = (): void => {
        menu.remove();
        document.removeEventListener("pointerdown", close_outside, true);
        document.removeEventListener("keydown", close_on_escape, true);
        shown_menu = null;
    };
    const close_outside = (event: PointerEvent): void => {
        if (!(event.target instanceof Node) || (!menu.contains(event.target) && !button.contains(event.target))) {
            close();
        }
    };
    const close_on_escape = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            close();
        }
    };
    for (const entry of entries) {
        menu.append(menu_item(entry, close));
    }
    document.body.append(menu);
    const button_box = button.getBoundingClientRect();
    menu.style.top = `${String(button_box.bottom + 2)}px`;
    menu.style.left = `${String(Math.max(0, button_box.right - menu.offsetWidth))}px`;
    document.addEventListener("pointerdown", close_outside, true);
    document.addEventListener("keydown", close_on_escape, true);
    shown_menu = { button, close };
    (menu.firstElementChild as HTMLElement | null)?.focus();
}

// The item of an entry of the menu, which is highlighted while it is hovered or focused.
function menu_item(entry: DownloadMenuEntry, close: () => void): HTMLButtonElement {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.setAttribute(
        "style",
        "display: block; width: 100%; padding: 4px 16px; border: none; background: none; color: inherit; " +
            "font: inherit; text-align: left; white-space: nowrap; cursor: pointer; outline: none;",
    );
    item.textContent = entry.label;
    const highlight = (is_highlighted: boolean): void => {
        item.style.backgroundColor = is_highlighted ? "Highlight" : "";
        item.style.color = is_highlighted ? "HighlightText" : "inherit";
    };
    item.addEventListener("pointerenter", () => {
        item.focus();
    });
    item.addEventListener("focus", () => {
        highlight(true);
    });
    item.addEventListener("blur", () => {
        highlight(false);
    });
    item.addEventListener("click", () => {
        close();
        entry.choose();
    });
    return item;
}
