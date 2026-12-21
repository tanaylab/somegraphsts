// The static drawings of a figure: its SVG with the bytes of the fonts which it bundles, a PNG of that SVG, and a PDF
// of its SVG. An image can't use the page's fonts, so the SVG of an image must hold its fonts.

import type { BundledFont, DrawingFormat, GraphSizes, PixelRectangle } from "../schema/types.ts";
import { loaded_pdf_code, loaded_subset_code } from "./bundle_script.ts";
import { fetched_font, FontLoadError } from "./bundled_fonts.ts";
import { base64, base64_bytes } from "./pages.ts";

/** The formats of a static drawing: an SVG which Plotly exports, and a PNG and a PDF made of it. */
export type StaticFormat = Extract<DrawingFormat, "PngFormat" | "SvgFormat" | "PdfFormat">;

// The start of the data URL of a PNG which a canvas gives.
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

// The XML namespace of SVG.
const SVG_XML_NAMESPACE = "http://www.w3.org/2000/svg";

// The XML namespace of the attributes which say where the data is drawn in an SVG, as SomeGraphs.jl names it.
const SOME_GRAPHS_XML_NAMESPACE = "https://github.com/tanaylab/SomeGraphs.jl";

// The length of the signature and of the header (`IHDR`) chunk which start every PNG.
const PNG_HEADER_LENGTH = 8 + 4 + 4 + 13 + 4;

/**
 * The content of a static drawing of a figure, from the SVG which Plotly exports of it. An SVG holds the subset of each
 * font for its texts. A PNG is drawn from the SVG with the whole fonts, since only its pixels are kept. A PDF embeds
 * the subsets of the fonts itself. A PNG and an SVG hold where the graph's data is drawn (the `used_data` of its
 * sizes), as SomeGraphs.jl's images do: as attributes of the SVG's root, and as text (`tEXt`) chunks of the PNG. The
 * page loads the subsetter code and the PDF code once, when it first needs them, unless it has them.
 *
 * @param svg The text of the SVG which Plotly exports of the figure.
 * @param format The format of the drawing.
 * @param sizes The sizes of the figure.
 * @param fonts The fonts which the figure bundles and uses.
 * @param given_bytes The bytes of the files of some of the fonts, by their URLs (e.g. those which a standalone page
 * holds). These fonts aren't fetched.
 * @returns The bytes of a PNG or a PDF, or the text of an SVG.
 * @throws {FontLoadError} If the file of a font can't be fetched, or isn't of a font.
 * @throws {Error} If the subsetter code or the PDF code can't be loaded, or the SVG has something which a PDF can't
 * hold.
 */
export async function drawing_content(
    svg: string,
    format: StaticFormat,
    sizes: GraphSizes,
    fonts: readonly BundledFont[],
    given_bytes?: ReadonlyMap<string, Uint8Array>,
): Promise<Uint8Array | string> {
    switch (format) {
        case "SvgFormat": {
            const { subset_font } = await loaded_subset_code();
            return with_svg_data_area(await svg_with_fonts(svg, fonts, given_bytes, subset_font), sizes.used_data);
        }
        case "PngFormat": {
            const png = await svg_to_png(await svg_with_fonts(svg, fonts, given_bytes), sizes.figure);
            return with_png_data_area(base64_bytes(png), sizes.used_data);
        }
        case "PdfFormat":
            return pdf_bytes(svg, sizes.figure, fonts, given_bytes);
    }
}

// The bytes of the file of each font which the page fetched, by its URL. The page fetches a font once in its life.
const font_bytes_by_url = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

/**
 * An SVG which holds the bytes of the files of some fonts, in `@font-face` rules of a `<style>` at the start of its
 * root. So an image of the SVG draws its texts in these fonts. The page fetches the file of a font once in its life,
 * unless its bytes are given.
 *
 * @param svg The text of the SVG (e.g. as Plotly exports a figure).
 * @param fonts The fonts which the SVG's texts use. If there are none, the SVG is returned as is.
 * @param given_bytes The bytes of the files of some of the fonts, by their URLs (e.g. those which a standalone page
 * holds). These fonts aren't fetched.
 * @param subset_font Makes the subset of a font which holds only the glyphs of the characters of a text. If given, the
 * SVG holds the subset of each font for the characters of its texts, rather than the whole font. A static drawing
 * gives it for an SVG (see {@link drawing_content}).
 * @returns The text of the SVG with the fonts.
 * @throws {FontLoadError} If the file of a font can't be fetched, or isn't of a font.
 */
export async function svg_with_fonts(
    svg: string,
    fonts: readonly BundledFont[],
    given_bytes?: ReadonlyMap<string, Uint8Array>,
    subset_font?: (bytes: Uint8Array, text: string) => Promise<Uint8Array>,
): Promise<string> {
    if (fonts.length === 0) {
        return svg;
    }
    const root = parsed_svg(svg);
    const texts = [...root.getElementsByTagNameNS(SVG_XML_NAMESPACE, "text")];
    const text = texts.map((element) => element.textContent).join("");
    const rules = await Promise.all(
        fonts.map(async (font) => {
            const bytes = given_bytes?.get(font.url) ?? (await font_bytes(font));
            // Fail if the file isn't of a font, before making its subset.
            font_type(bytes, font);
            const file = subset_font === undefined ? bytes : await subset_font(bytes, text);
            const font_weight = font.is_bold ? "bold" : "normal";
            const font_style = font.is_italic ? "italic" : "normal";
            return (
                `@font-face { font-family: ${css_string(font.family)};` +
                ` font-weight: ${font_weight}; font-style: ${font_style};` +
                ` src: url(data:${font_type(file, font)};base64,${base64(file)}); }`
            );
        }),
    );
    const style = root.ownerDocument.createElementNS(SVG_XML_NAMESPACE, "style");
    style.textContent = rules.join("\n");
    root.prepend(style);
    return new XMLSerializer().serializeToString(root.ownerDocument);
}

/**
 * A PNG of an SVG, drawn at a size through a canvas. The image of the SVG can't use the page's fonts (see
 * {@link svg_with_fonts}).
 *
 * @param svg The text of the SVG.
 * @param size The size of the PNG, in pixels.
 * @returns The bytes of the PNG, in base64.
 */
export async function svg_to_png(
    svg: string,
    size: { readonly width: number; readonly height: number },
): Promise<string> {
    const image = new Image(size.width, size.height);
    image.src = svg_data_url(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (context === null) {
        throw new Error("the page can't draw on a canvas"); // UNTESTED
    }
    context.drawImage(image, 0, 0, size.width, size.height);
    const url = canvas.toDataURL("image/png");
    if (!url.startsWith(PNG_DATA_URL_PREFIX)) {
        throw new Error(`the canvas gave no PNG data URL: ${url.slice(0, 40)}`); // UNTESTED
    }
    return url.slice(PNG_DATA_URL_PREFIX.length);
}

/**
 * A PDF of an SVG, made in the page by the PDF code, which decodes WOFF2 fonts with the subsetter code's decoder. The
 * page loads both once, unless it has them. The PDF's one page has a size. Its texts are drawn in the fonts, and it
 * embeds the subset of each font which they use. A text whose families have no font is drawn in the standard font of
 * their generic family (e.g. Helvetica for `sans-serif`), which the PDF doesn't embed. The page fetches the file of a
 * font once in its life, unless its bytes are given.
 *
 * @param svg The text of the SVG (e.g. as Plotly exports a figure). It needn't hold its fonts.
 * @param size The size of the PDF's page, in pixels.
 * @param fonts The fonts which the SVG's texts use.
 * @param given_bytes The bytes of the files of some of the fonts, by their URLs (e.g. those which a standalone page
 * holds). These fonts aren't fetched.
 * @returns The bytes of the PDF, in base64.
 * @throws {FontLoadError} If the file of a font can't be fetched, or isn't of a font.
 * @throws {Error} If the PDF code or the subsetter code can't be loaded, or a text's families have no font and no
 * generic family, or the SVG has something which the PDF can't hold.
 */
export async function svg_to_pdf(
    svg: string,
    size: { readonly width: number; readonly height: number },
    fonts: readonly BundledFont[],
    given_bytes?: ReadonlyMap<string, Uint8Array>,
): Promise<string> {
    return base64(await pdf_bytes(svg, size, fonts, given_bytes));
}

// The bytes of a PDF of an SVG (see `svg_to_pdf`).
async function pdf_bytes(
    svg: string,
    size: { readonly width: number; readonly height: number },
    fonts: readonly BundledFont[],
    given_bytes: ReadonlyMap<string, Uint8Array> | undefined,
): Promise<Uint8Array> {
    const root = parsed_svg(svg);
    const [pdf_code, subset_code, pdf_fonts] = await Promise.all([
        loaded_pdf_code(),
        loaded_subset_code(),
        Promise.all(
            fonts.map(async (font) => {
                const bytes = given_bytes?.get(font.url) ?? (await font_bytes(font));
                // Fail if the file isn't of a font, before the PDF code parses it.
                font_type(bytes, font);
                return { family: font.family, is_bold: font.is_bold, is_italic: font.is_italic, bytes };
            }),
        ),
    ]);
    return pdf_code.pdf_of_svg(root, size.width, size.height, pdf_fonts, subset_code.decoded_font);
}

/**
 * Print an SVG through the browser's print dialog, alone on a printed page of a size, with no margins. The dialog
 * names a PDF by the page's title, so the page has a given title during the print. The SVG is shown in a hidden
 * frame, which is removed after the print. The image of the SVG can't use the page's fonts (see
 * {@link svg_with_fonts}).
 *
 * @param svg The text of the SVG.
 * @param size The size of the printed page, in pixels.
 * @param title The title of the page during the print.
 */
export async function print_svg(
    svg: string,
    size: { readonly width: number; readonly height: number },
    title: string,
): Promise<void> {
    const url = svg_data_url(svg);
    // An SVG which can't be drawn fails here, before the frame is added.
    const image = new Image(size.width, size.height);
    image.src = url;
    await image.decode();
    const frame = document.createElement("iframe");
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    frame.style.visibility = "hidden";
    const loaded = new Promise<void>((resolve) => {
        frame.addEventListener("load", () => {
            resolve();
        });
    });
    frame.srcdoc = printed_document(url, size);
    document.body.append(frame);
    // The frame loads once its image is loaded.
    await loaded;
    const frame_window = frame.contentWindow;
    if (frame_window === null) {
        throw new Error("the frame of the print has no window"); // UNTESTED
    }
    const page_title = document.title;
    frame_window.addEventListener("afterprint", () => {
        document.title = page_title;
        frame.remove();
    });
    document.title = title;
    frame_window.focus();
    frame_window.print();
}

// The HTML of a document which shows an image alone, on a printed page of its size, with no margins.
function printed_document(url: string, size: { readonly width: number; readonly height: number }): string {
    const width = String(size.width);
    const height = String(size.height);
    return [
        "<!doctype html>",
        "<html>",
        "<head>",
        '<meta charset="utf-8" />',
        `<style>@page { size: ${width}px ${height}px; margin: 0; } html, body { margin: 0; padding: 0; } ` +
            "img { display: block; }</style>",
        "</head>",
        `<body><img width="${width}" height="${height}" src="${url}" /></body>`,
        "</html>",
    ].join("\n");
}

// The root of the text of an SVG, parsed.
function parsed_svg(svg: string): SVGSVGElement {
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    if (!(root instanceof SVGSVGElement)) {
        throw new Error(`an SVG which can't be parsed: ${svg.slice(0, 40)}`); // UNTESTED
    }
    return root;
}

// The data URL of an SVG.
function svg_data_url(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// The bytes of the file of a font, fetched once.
function font_bytes(font: BundledFont): Promise<Uint8Array<ArrayBuffer>> {
    let bytes = font_bytes_by_url.get(font.url);
    if (bytes === undefined) {
        bytes = fetched_font(font).catch((error: unknown) => {
            font_bytes_by_url.delete(font.url);
            throw error;
        });
        font_bytes_by_url.set(font.url, bytes);
    }
    return bytes;
}

// The MIME type of a font's file, by its signature.
function font_type(bytes: Uint8Array, font: BundledFont): string {
    const signature = String.fromCharCode(...bytes.subarray(0, 4));
    switch (signature) {
        case "wOF2":
            return "font/woff2";
        case "wOFF":
            return "font/woff";
        case "OTTO":
            return "font/otf";
        case "\0\x01\0\0":
        case "true":
            return "font/ttf";
        default:
            throw new FontLoadError(`the file isn't of a font: ${font.url}`);
    }
}

// A text as a CSS string.
function css_string(text: string): string {
    return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

// The names of the values which say where the data is drawn, and the values, as SomeGraphs.jl writes them.
function data_area_entries(data: PixelRectangle): [string, number][] {
    return [
        ["data-left", data.left],
        ["data-top", data.top],
        ["data-width", data.width],
        ["data-height", data.height],
    ];
}

// An SVG with where the data is drawn as attributes of its root.
function with_svg_data_area(svg: string, data: PixelRectangle): string {
    if (!svg.startsWith("<svg ")) {
        throw new Error(`Plotly gave an SVG which doesn't start with its root: ${svg.slice(0, 40)}`); // UNTESTED
    }
    const attributes = data_area_entries(data)
        .map(([name, value]) => ` sg:${name}="${String(value)}"`)
        .join("");
    return `<svg xmlns:sg="${SOME_GRAPHS_XML_NAMESPACE}"${attributes} ${svg.slice("<svg ".length)}`;
}

// The bytes of a PNG with where the data is drawn as text (`tEXt`) chunks right after its header.
function with_png_data_area(bytes: Uint8Array, data: PixelRectangle): Uint8Array {
    if (new TextDecoder().decode(bytes.subarray(12, 16)) !== "IHDR") {
        throw new Error("Plotly gave a PNG which doesn't start with its header"); // UNTESTED
    }
    const encoder = new TextEncoder();
    const chunks = data_area_entries(data).map(([name, value]) => {
        // The chunk's type, its keyword, a zero byte, and its text.
        const type_and_data = encoder.encode(`tEXtsg:${name}\0${String(value)}`);
        const chunk = new Uint8Array(4 + type_and_data.length + 4);
        const view = new DataView(chunk.buffer);
        view.setUint32(0, type_and_data.length - 4);
        chunk.set(type_and_data, 4);
        view.setUint32(4 + type_and_data.length, png_crc32(type_and_data));
        return chunk;
    });
    const with_chunks = new Uint8Array(bytes.length + chunks.reduce((total, chunk) => total + chunk.length, 0));
    with_chunks.set(bytes.subarray(0, PNG_HEADER_LENGTH), 0);
    let offset = PNG_HEADER_LENGTH;
    for (const chunk of chunks) {
        with_chunks.set(chunk, offset);
        offset += chunk.length;
    }
    with_chunks.set(bytes.subarray(PNG_HEADER_LENGTH), offset);
    return with_chunks;
}

// The CRC-32 which PNG uses (as zlib does) of the bytes of a chunk's type and data.
function png_crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}
