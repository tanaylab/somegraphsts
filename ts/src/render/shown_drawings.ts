// Showing a drawing in an element of a page: a PNG or an SVG as an image, a PDF in the browser's PDF viewer, and an
// HTML page in a frame.

import type { Drawing } from "./results.ts";
import { drawing_blob } from "./saves.ts";

/** A drawing which a drawing's `show` shows in an element. */
export interface ShownDrawing {
    /** Remove the shown drawing from its element, and free its URL. Closing it again does nothing. */
    close(): void;
}

/**
 * Show a drawing in an element, as a drawing's `show` does: replace the element's children by the drawing's own
 * element.
 *
 * @param drawing The drawing.
 * @param element The element.
 * @returns The shown drawing.
 */
export function show_drawing(drawing: Drawing, element: HTMLElement): ShownDrawing {
    let url: string | null = null;
    let node: HTMLElement;
    switch (drawing.format) {
        case "PngFormat":
        case "SvgFormat": {
            url = URL.createObjectURL(drawing_blob(drawing.format, drawing.content));
            const image = document.createElement("img");
            image.src = url;
            image.alt = `a drawing of a ${drawing.graph_kind}`;
            node = image;
            break;
        }
        case "PdfFormat": {
            url = URL.createObjectURL(drawing_blob(drawing.format, drawing.content));
            const frame = document.createElement("iframe");
            // The viewer shows the page at 100%, which is the figure's size: the page has 3/4 of a point per pixel.
            frame.src = `${url}#zoom=100`;
            node = frame;
            break;
        }
        case "HtmlFormat":
        case "StandaloneHtmlFormat": {
            const frame = document.createElement("iframe");
            frame.srcdoc = drawing.content as string;
            node = frame;
            break;
        }
    }
    node.style.display = "block";
    node.style.border = "none";
    // A frame fills the element, and holds the viewer's PDF toolbar and margins around a PDF's page.
    const sizes = drawing.sizes;
    if (sizes === null || drawing.format === "PdfFormat") {
        node.style.width = "100%";
        node.style.height = "100%";
    } else {
        node.style.width = `${String(sizes.figure.width)}px`;
        node.style.height = `${String(sizes.figure.height)}px`;
    }
    element.replaceChildren(node);
    let is_closed = false;
    return {
        close: () => {
            if (is_closed) {
                return;
            }
            is_closed = true;
            node.remove();
            if (url !== null) {
                URL.revokeObjectURL(url);
            }
        },
    };
}
