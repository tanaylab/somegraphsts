// The script element which ran the bundle, and the code which the bundle loads from beside that script: the PDF code
// and the subsetter code.

import { PDF_INTEGRITY, SUBSET_INTEGRITY } from "../generated/page_templates.ts";
import type * as PdfCode from "./pdf_code.ts";
import type * as SubsetCode from "./subset_code.ts";

/**
 * The script element which ran the bundle, kept when it ran: the classic-script bundle `somegraphs.iife.js`, either
 * loaded by its `src` or inline in a standalone page. A module has none.
 */
export const bundle_script = typeof document === "undefined" ? null : document.currentScript;

/** The name of the file of the PDF code, which is beside the bundle's. */
export const PDF_FILE_NAME = "somegraphs.pdf.js";

/** The name of the file of the subsetter code, which is beside the bundle's. */
export const SUBSET_FILE_NAME = "somegraphs.subset.js";

// A code which the bundle loads from beside its own file, once in the page's life.
interface LoadedCode<Code> {
    // What the code is, as errors name it.
    readonly description: string;
    // The name of the code's file.
    readonly file_name: string;
    // The integrity of the code's file.
    readonly integrity: string;
    // The global which the code defines.
    readonly global_name: string;
    // The priority of the fetch of the code's file, relative to the page's other scripts.
    readonly fetch_priority: "high" | "auto";
    // The code, once the page loaded it.
    code?: Promise<Code> | undefined;
}

// The PDF code (see `loaded_pdf_code`).
const PDF_CODE: LoadedCode<typeof PdfCode> = {
    description: "PDF code",
    file_name: PDF_FILE_NAME,
    integrity: PDF_INTEGRITY,
    global_name: "SomeGraphsPdf",
    fetch_priority: "auto",
};

// The subsetter code (see `loaded_subset_code`).
const SUBSET_CODE: LoadedCode<typeof SubsetCode> = {
    description: "subsetter code",
    file_name: SUBSET_FILE_NAME,
    integrity: SUBSET_INTEGRITY,
    global_name: "SomeGraphsSubset",
    fetch_priority: "high",
};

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
    return loaded_code(PDF_CODE);
}

/**
 * The subsetter code. It is the page's global `SomeGraphsSubset` if the page has it (e.g. a standalone page and the
 * export page hold it). Otherwise the page loads it as {@link loaded_pdf_code} loads the PDF code.
 *
 * @returns The subsetter code.
 * @throws {Error} If the page has no subsetter code and the bundle wasn't loaded by the `src` of a classic script
 * element, or the subsetter code can't be loaded.
 */
export function loaded_subset_code(): Promise<typeof SubsetCode> {
    return loaded_code(SUBSET_CODE);
}

/**
 * Start loading the code which the page loads only for its downloads, unless the page has it: the subsetter code (at a
 * high priority, for browsers which honor one) and the PDF code, in parallel. A download waits for the code it needs.
 * A failed load is ignored here, and tried again when a download needs the code, which then shows its error.
 */
export function fetch_lazy_code(): void {
    loaded_subset_code().catch(() => undefined);
    loaded_pdf_code().catch(() => undefined);
}

// A code, loaded once in the page's life. A failed load is tried again when the code is next needed.
function loaded_code<Code>(loaded: LoadedCode<Code>): Promise<Code> {
    loaded.code ??= load_code(loaded).catch((error: unknown) => {
        loaded.code = undefined;
        throw error;
    });
    return loaded.code;
}

// Load a code (see `loaded_pdf_code`).
async function load_code<Code>(loaded: LoadedCode<Code>): Promise<Code> {
    const page_code = global_code(loaded);
    if (page_code !== undefined) {
        return page_code;
    }
    if (!(bundle_script instanceof HTMLScriptElement) || bundle_script.src === "") {
        throw new Error(
            "SomeGraphs wasn't loaded by the src of a classic script element, so it can't load its " +
                loaded.description,
        );
    }
    const script = document.createElement("script");
    script.src = new URL(loaded.file_name, bundle_script.src).href;
    script.fetchPriority = loaded.fetch_priority;
    if (new URL(script.src).protocol !== "file:") {
        script.integrity = loaded.integrity;
        script.crossOrigin = "anonymous";
    }
    await new Promise<void>((resolve, reject) => {
        script.addEventListener("load", () => {
            resolve();
        });
        script.addEventListener("error", () => {
            script.remove();
            reject(new Error(`can't load the ${loaded.description}: ${script.src}`));
        });
        document.head.append(script);
    });
    const defined_code = global_code(loaded);
    if (defined_code === undefined) {
        throw new Error(`the ${loaded.description} defined no ${loaded.global_name}: ${script.src}`); // UNTESTED
    }
    return defined_code;
}

// The page's global of a code, if it has it.
function global_code<Code>(loaded: LoadedCode<Code>): Code | undefined {
    return (globalThis as Record<string, unknown>)[loaded.global_name] as Code | undefined;
}
