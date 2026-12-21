// The assets of the pages which the download button of a shown graph writes: the page templates which the bundle holds,
// with the integrity of the bundle, and the scripts which a standalone page holds.

import {
    BUNDLE_INTEGRITY_TOKEN,
    PDF_INTEGRITY,
    PLOTLY_INTEGRITY,
    PLOTLY_URL,
    SMALL_PAGE_TEMPLATE_BASE64,
    STANDALONE_PAGE_TEMPLATE_BASE64,
    SUBSET_INTEGRITY,
} from "../generated/page_templates.ts";
import { bundle_script, PDF_FILE_NAME, SUBSET_FILE_NAME } from "./bundle_script.ts";
import { base64_bytes, type PageAssets, PDF_ELEMENT_ID, PLOTLY_ELEMENT_ID, SUBSET_ELEMENT_ID } from "./pages.ts";

/**
 * The assets of a page which the download button writes. The template is the bundle's own, with the integrity of the
 * bundle's script: the `integrity` of a script loaded by its `src`, or the `data-integrity` which the build wrote in an
 * inline one. A standalone page also holds the scripts. The bundle's text is that of its inline script, or else it is
 * fetched from its `src`. Plotly's text is that of the page's Plotly element of a standalone page, or else it is
 * fetched from jsDelivr. The texts of the PDF code and of the subsetter code are those of the page's elements of a
 * standalone page, or else they are fetched from beside the bundle's `src`. Each fetch checks the file's integrity, and
 * the browser serves it from its cache when it can.
 *
 * @param is_standalone Whether the page is standalone.
 * @param fonts The bytes of fonts of the shown graph (see `ShowGraphOptions.fonts`). A standalone page fetches the
 * others.
 * @returns The assets.
 * @throws {Error} If the bundle wasn't run by a classic script element, or the element has no integrity, or a fetch
 * fails.
 */
export async function downloaded_page_assets(
    is_standalone: boolean,
    fonts: ReadonlyMap<string, Uint8Array<ArrayBuffer>> | undefined,
): Promise<PageAssets> {
    if (!(bundle_script instanceof HTMLScriptElement)) {
        throw new Error("SomeGraphs wasn't loaded by a classic script element, so it can't write a page");
    }
    const is_inline = bundle_script.src === "";
    const integrity = is_inline ? bundle_script.dataset.integrity : bundle_script.integrity;
    if (integrity === undefined || integrity === "") {
        throw new Error("the script element which loaded SomeGraphs has no integrity, so it can't write a page");
    }
    const template_base64 = is_standalone ? STANDALONE_PAGE_TEMPLATE_BASE64 : SMALL_PAGE_TEMPLATE_BASE64;
    const template = new TextDecoder()
        .decode(base64_bytes(template_base64))
        .split(BUNDLE_INTEGRITY_TOKEN)
        .join(integrity);
    if (!is_standalone) {
        return { template };
    }
    const plotly_element = document.getElementById(PLOTLY_ELEMENT_ID);
    const [plotly, somegraphs, pdf, subset] = await Promise.all([
        plotly_element instanceof HTMLScriptElement ? plotly_element.text : fetched_text(PLOTLY_URL, PLOTLY_INTEGRITY),
        is_inline ? bundle_script.text : fetched_text(bundle_script.src, integrity),
        beside_bundle_text(bundle_script, PDF_ELEMENT_ID, PDF_FILE_NAME, PDF_INTEGRITY),
        beside_bundle_text(bundle_script, SUBSET_ELEMENT_ID, SUBSET_FILE_NAME, SUBSET_INTEGRITY),
    ]);
    const assets = { template, plotly, somegraphs, pdf, subset };
    return fonts === undefined ? assets : { ...assets, fonts };
}

// The text of a script which is beside the bundle: that of the page's element of a standalone page, or else fetched
// from beside the bundle's `src`.
function beside_bundle_text(
    bundle_element: HTMLScriptElement,
    element_id: string,
    file_name: string,
    integrity: string,
): Promise<string> | string {
    const element = document.getElementById(element_id);
    return element instanceof HTMLScriptElement
        ? element.text // ONLY SEEMS TESTED (in a standalone page, whose inline bundle isn't recorded)
        : fetched_text(new URL(file_name, bundle_element.src).href, integrity);
}

// The text of a file at a URL, checked by its integrity.
async function fetched_text(url: string, integrity: string): Promise<string> {
    const response = await fetch(url, { integrity, mode: "cors" });
    if (!response.ok) {
        throw new Error(`can't fetch the script: ${url}\nits status is ${String(response.status)}`); // UNTESTED
    }
    return response.text();
}
