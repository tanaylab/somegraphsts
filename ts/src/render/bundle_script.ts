// The script element which ran the bundle, and the PDF code, which the bundle loads from beside that script.

import { PDF_INTEGRITY } from "../generated/page_templates.ts";
import type * as PdfCode from "./pdf_code.ts";

/**
 * The script element which ran the bundle, kept when it ran: the classic-script bundle `somegraphs.iife.js`, either
 * loaded by its `src` or inline in a standalone page. A module has none.
 */
export const bundle_script = typeof document === "undefined" ? null : document.currentScript;

/** The name of the file of the PDF code, which is beside the bundle's. */
export const PDF_FILE_NAME = "somegraphs.pdf.js";

// The PDF code, once the page loaded it. The page loads it once in its life.
let pdf_code: Promise<typeof PdfCode> | undefined;

/**
 * The PDF code. It is the page's global `SomeGraphsPdf` if the page has it (e.g. a standalone page holds it).
 * Otherwise the page loads the PDF code from beside the bundle's `src`, once in its life. A script over `file://` (e.g.
 * the export page's) is loaded as it is, and any other is checked by its integrity.
 *
 * @returns The PDF code.
 * @throws {Error} If the page has no PDF code and the bundle wasn't loaded by the `src` of a classic script element,
 * or the PDF code can't be loaded.
 */
export function loaded_pdf_code(): Promise<typeof PdfCode> {
    pdf_code ??= load_pdf_code().catch((error: unknown) => {
        pdf_code = undefined;
        throw error;
    });
    return pdf_code;
}

// Load the PDF code (see `loaded_pdf_code`).
async function load_pdf_code(): Promise<typeof PdfCode> {
    const page_code = global_pdf_code();
    if (page_code !== undefined) {
        return page_code;
    }
    if (!(bundle_script instanceof HTMLScriptElement) || bundle_script.src === "") {
        throw new Error(
            "SomeGraphs wasn't loaded by the src of a classic script element, so it can't load its PDF code",
        );
    }
    const script = document.createElement("script");
    script.src = new URL(PDF_FILE_NAME, bundle_script.src).href;
    if (new URL(script.src).protocol !== "file:") {
        script.integrity = PDF_INTEGRITY;
        script.crossOrigin = "anonymous";
    }
    await new Promise<void>((resolve, reject) => {
        script.addEventListener("load", () => {
            resolve();
        });
        script.addEventListener("error", () => {
            script.remove();
            reject(new Error(`can't load the PDF code: ${script.src}`));
        });
        document.head.append(script);
    });
    const loaded_code = global_pdf_code();
    if (loaded_code === undefined) {
        throw new Error(`the PDF code defined no SomeGraphsPdf: ${script.src}`); // UNTESTED
    }
    return loaded_code;
}

// The page's global PDF code, if it has it.
function global_pdf_code(): typeof PdfCode | undefined {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the PDF code's global.
    return (globalThis as { SomeGraphsPdf?: typeof PdfCode }).SomeGraphsPdf;
}
