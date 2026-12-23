// The box which shows why a graph can't be drawn. The small page shows the box when the bundle doesn't load. So its
// template holds a copy of `error_box`, which the build writes from this source (see scripts/small_page.ts). This is
// why the function uses nothing outside itself.

/**
 * The box which shows why a graph can't be drawn: the title "This graph can't be drawn", the kind of the error, the
 * path of the problem (if any), and the message. The message is in a monospace block, which keeps its line breaks,
 * scrolls, and can be selected. The box is plain DOM with inline styles, so it needs neither Plotly nor the page's
 * styles. It is at most the size of its element, and scrolls inside it. Its colors are the system colors of the
 * user's color scheme, light or dark, with a red edge which shows in both. Its class is `somegraphs-error`, so the
 * page of a notebook output stops showing its PNG over it (see `somegraphs.notebook_part.html`).
 *
 * @param kind The kind of the error, as a sentence.
 * @param path Where the problem is in the graph (e.g. `graph.data.points.xs`), or `null`.
 * @param message What is wrong.
 * @returns The box, to add to the element.
 */
export function error_box(kind: string, path: string | null, message: string): HTMLElement {
    const monospace = "ui-monospace, Menlo, Consolas, monospace";
    const box = document.createElement("div");
    box.className = "somegraphs-error";
    box.setAttribute(
        "style",
        "box-sizing: border-box; max-width: 100%; max-height: 100%; overflow: auto; padding: 12px 16px; " +
            "border-left: 4px solid #d93025; color-scheme: light dark; background-color: Canvas; " +
            "color: CanvasText; font: 14px/1.4 system-ui, sans-serif; text-align: left; user-select: text;",
    );
    const title = document.createElement("div");
    title.setAttribute("style", "font-size: 16px; font-weight: bold;");
    title.textContent = "This graph can't be drawn";
    const kind_line = document.createElement("div");
    kind_line.textContent = kind;
    box.append(title, kind_line);
    if (path !== null) {
        const path_code = document.createElement("code");
        path_code.setAttribute("style", `font-family: ${monospace};`);
        path_code.textContent = path;
        const path_line = document.createElement("div");
        path_line.append("Field: ", path_code);
        box.append(path_line);
    }
    const message_block = document.createElement("pre");
    message_block.setAttribute(
        "style",
        "margin: 8px 0 0; padding: 8px; overflow: auto; white-space: pre; border: 1px solid GrayText; " +
            `font: 13px/1.4 ${monospace};`,
    );
    message_block.textContent = message;
    box.append(message_block);
    return box;
}
