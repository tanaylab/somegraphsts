// The cases of the notebook outputs' fixture, which every language's display of a drawing passes. Each case gives a
// drawing or a `Drawings`, as a notebook shows it when it is the value of a cell. It expects the one output which the
// language fills from the notebook templates, or `null` when the value shows only as its plain text (see "The notebook
// templates" in the usage page). TS has no notebook, so its tests fill the templates as every language does, and
// compare.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type DrawingFormat } from "../src/schema/types.ts";
import { fixture_directory, type FixtureFile } from "./fixture_files.ts";

/** The directory of the notebook outputs' fixture. */
export const NOTEBOOK_OUTPUTS_FIXTURE = fixture_directory("notebook_outputs");

/** The width and the height of a whole figure, in whole pixels, as the figure of a drawing's sizes. */
export interface NotebookFigureSize {
    /** The width. */
    readonly width: number;
    /** The height. */
    readonly height: number;
}

/** The PNG of the graph of an HTML or a PDF drawing which was rendered in a notebook. */
export interface NotebookPng {
    /** The bytes of the PNG, in base64. */
    readonly content: string;
    /** The size of the figure of the PNG. */
    readonly figure_size: NotebookFigureSize;
}

/**
 * A drawing, as a render gives it. An HTML or a PDF drawing which was rendered in a notebook also holds the PNG of its
 * graph, and an HTML one its page for the notebook, which holds the text of `somegraphs.notebook_part.html`.
 */
export interface NotebookDrawing {
    /** The format of the drawing. */
    readonly format: DrawingFormat;
    /** The content of the drawing: its bytes in base64 for a PNG or a PDF, and its text for the other formats. */
    readonly content: string;
    /** The size of the drawn figure, or `null` for an HTML page, which lays out the graph at the size it is shown. */
    readonly figure_size: NotebookFigureSize | null;
    /** The PNG of an HTML or a PDF drawing which was rendered in a notebook, or `null`. */
    readonly notebook_png: NotebookPng | null;
    /** The page of an HTML drawing which was rendered in a notebook, or `null`. */
    readonly notebook_page: string | null;
}

/** What a case gives: a single drawing, or the drawings of a `Drawings`, in order. */
export type NotebookOutputsInputs =
    | {
          /** The drawing which is the value of the cell. */
          readonly drawing: NotebookDrawing;
      }
    | {
          /** The drawings of the `Drawings` which is the value of the cell. */
          readonly drawings: readonly NotebookDrawing[];
      };

/** The one output of a value: its MIME type, and its text. A PNG's bytes are in base64, as a notebook holds them. */
export interface NotebookOutput {
    /** The MIME type of the output. */
    readonly mime_type: "image/png" | "image/svg+xml" | "text/html";
    /** The text of the output. */
    readonly text: string;
}

/** What a case expects: the output of its value, or `null` if the value shows only as its plain text. */
export interface NotebookOutputsExpected {
    /** The output, or `null`. */
    readonly output: NotebookOutput | null;
}

/** A case of the fixture: its name and its inputs. */
export interface NotebookOutputsCase {
    /** The name of the case, and of its file. */
    readonly name: string;
    /** What the case gives. */
    readonly inputs: NotebookOutputsInputs;
}

// The text of a notebook template, as `dist/js/` holds it.
function notebook_template(name: string): string {
    return readFileSync(join(import.meta.dirname, "..", "src", "render", `${name}.html`), "utf8");
}

const NOTEBOOK_IMAGE_TEMPLATE = notebook_template("notebook_image");
const NOTEBOOK_PDF_TEMPLATE = notebook_template("notebook_pdf");
const NOTEBOOK_PAGE_TEMPLATE = notebook_template("notebook_page");
const NOTEBOOK_PART = notebook_template("notebook_part");

// The size of the figures.
const FIGURE_SIZE = { width: 700, height: 450 } as const;

// Short stand-ins for the contents, as the page fixture has for its scripts. A filler doesn't read them.
const PNG = Buffer.from("\x89PNG\r\n\x1a\n a stand-in of a PNG", "latin1").toString("base64");
const OTHER_PNG = Buffer.from("\x89PNG\r\n\x1a\n another PNG", "latin1").toString("base64");
const PDF = Buffer.from("%PDF-1.7 a stand-in of a PDF", "latin1").toString("base64");
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="450"><g id="graph"></g></svg>';
// A page for a notebook, with each character which the output escapes, and a placeholder which it mustn't replace.
const NOTEBOOK_PAGE =
    "<!doctype html>\n<html>\n<body>\n" +
    NOTEBOOK_PART +
    "<p title=\"a 'quoted' <!--SOMEGRAPHS_ID-->\">1 &lt; 2 & 3 > 2</p>\n</body>\n</html>\n";
const PAGE = "<!doctype html>\n<html>\n<body>\n<p>the page of a file</p>\n</body>\n</html>\n";

// The PNG of a drawing rendered in a notebook.
const NOTEBOOK_PNG: NotebookPng = { content: PNG, figure_size: FIGURE_SIZE };

/**
 * The cases of the fixture.
 *
 * @returns The cases.
 */
export function notebook_outputs_cases(): NotebookOutputsCase[] {
    const png = drawing("PngFormat", PNG, FIGURE_SIZE);
    const svg = drawing("SvgFormat", SVG, FIGURE_SIZE);
    const pdf = { ...drawing("PdfFormat", PDF, FIGURE_SIZE), notebook_png: NOTEBOOK_PNG };
    const html = { ...drawing("HtmlFormat", PAGE, null), notebook_png: NOTEBOOK_PNG, notebook_page: NOTEBOOK_PAGE };
    const standalone_html = { ...html, format: "StandaloneHtmlFormat" as const };
    const other_html = { ...html, notebook_png: { content: OTHER_PNG, figure_size: { width: 600, height: 400 } } };
    const pdf_without_png = drawing("PdfFormat", PDF, FIGURE_SIZE);
    const html_without_png = drawing("HtmlFormat", PAGE, null);
    return [
        { name: "drawing.png", inputs: { drawing: png } },
        { name: "drawing.svg", inputs: { drawing: svg } },
        { name: "drawing.pdf", inputs: { drawing: pdf } },
        { name: "drawing.html", inputs: { drawing: html } },
        { name: "drawing.standalone_html", inputs: { drawing: standalone_html } },
        { name: "drawing.pdf_without_png", inputs: { drawing: pdf_without_png } },
        { name: "drawing.html_without_png", inputs: { drawing: html_without_png } },
        { name: "drawings.each_format", inputs: { drawings: [png, svg, pdf, html, standalone_html] } },
        { name: "drawings.same_html_twice", inputs: { drawings: [html, html] } },
        { name: "drawings.other_html", inputs: { drawings: [html, other_html] } },
        { name: "drawings.empty", inputs: { drawings: [] } },
        { name: "drawings.html_without_png", inputs: { drawings: [png, html_without_png] } },
        { name: "drawings.pdf_without_png", inputs: { drawings: [pdf_without_png] } },
    ];
}

// A drawing which wasn't rendered in a notebook.
function drawing(format: DrawingFormat, content: string, figure_size: NotebookFigureSize | null): NotebookDrawing {
    return { format, content, figure_size, notebook_png: null, notebook_page: null };
}

/**
 * The content of the file of a case: its inputs, and the output it expects.
 *
 * @param notebook_outputs_case The case.
 * @returns The content of its file.
 */
export function notebook_outputs_file(
    notebook_outputs_case: NotebookOutputsCase,
): FixtureFile<NotebookOutputsInputs, NotebookOutputsExpected> {
    return { inputs: notebook_outputs_case.inputs, expected: notebook_outputs_result(notebook_outputs_case.inputs) };
}

/**
 * The output of a case's value, as every language fills it (see "The notebook templates" in the usage page). A single
 * PNG or SVG drawing is its image. Any other single drawing, and a `Drawings`, is one `text/html` output, of the
 * output of each drawing in order. It is `null` if a drawing is an HTML or a PDF drawing which wasn't rendered in a
 * notebook, since that has no PNG. Such a value shows only as its plain text, with no error.
 *
 * @param inputs The inputs of the case.
 * @returns The output, or `null`.
 */
export function notebook_outputs_result(inputs: NotebookOutputsInputs): NotebookOutputsExpected {
    if ("drawing" in inputs) {
        const { drawing: shown } = inputs;
        switch (shown.format) {
            case "PngFormat":
                return { output: { mime_type: "image/png", text: shown.content } };
            case "SvgFormat":
                return { output: { mime_type: "image/svg+xml", text: shown.content } };
            default:
                return html_output([shown]);
        }
    }
    return html_output(inputs.drawings);
}

// The one `text/html` output of some drawings, or `null` if one has no output.
function html_output(drawings: readonly NotebookDrawing[]): NotebookOutputsExpected {
    const outputs = drawings.map(drawing_output);
    if (outputs.includes(null)) {
        return { output: null };
    }
    return { output: { mime_type: "text/html", text: outputs.join("") } };
}

// The output of a drawing, filled from its notebook template, or `null` if it has none.
function drawing_output(shown: NotebookDrawing): string | null {
    switch (shown.format) {
        case "PngFormat":
            return image_output(shown, "image/png", Buffer.from(shown.content, "base64"));
        case "SvgFormat":
            return image_output(shown, "image/svg+xml", Buffer.from(shown.content, "utf8"));
        case "PdfFormat":
            return shown.notebook_png === null ? null : pdf_output(shown, shown.notebook_png);
        case "HtmlFormat":
        case "StandaloneHtmlFormat":
            if (shown.notebook_png === null || shown.notebook_page === null) {
                return null;
            }
            return page_output(shown.notebook_png, shown.notebook_page);
    }
}

// The output of a PNG or an SVG drawing, as an image of a data URI.
function image_output(shown: NotebookDrawing, mime_type: string, bytes: Buffer): string {
    return filled(NOTEBOOK_IMAGE_TEMPLATE, [
        ["<!--SOMEGRAPHS_IMAGE-->", data_uri(mime_type, bytes)],
        ...size_replacements(figure_size_of(shown)),
    ]);
}

// The output of a PDF drawing: its PNG, and the PDF in an iframe.
function pdf_output(shown: NotebookDrawing, notebook_png: NotebookPng): string {
    return filled(NOTEBOOK_PDF_TEMPLATE, [
        ["<!--SOMEGRAPHS_IMAGE-->", data_uri("image/png", Buffer.from(notebook_png.content, "base64"))],
        ["<!--SOMEGRAPHS_BASE64-->", shown.content],
        ...size_replacements(figure_size_of(shown)),
    ]);
}

// The output of an HTML drawing: its PNG, and its page in an iframe. The id is the first 32 hex digits of the SHA-256
// of the PNG's bytes followed by the page's text in UTF-8. The page is replaced last, and escaped, so its text holds no
// placeholder.
function page_output(notebook_png: NotebookPng, notebook_page: string): string {
    const png_bytes = Buffer.from(notebook_png.content, "base64");
    const output_id = createHash("sha256")
        .update(png_bytes)
        .update(Buffer.from(notebook_page, "utf8"))
        .digest("hex")
        .slice(0, 32);
    return filled(NOTEBOOK_PAGE_TEMPLATE, [
        ["<!--SOMEGRAPHS_ID-->", output_id],
        ["<!--SOMEGRAPHS_IMAGE-->", data_uri("image/png", png_bytes)],
        ...size_replacements(notebook_png.figure_size),
        ["<!--SOMEGRAPHS_PAGE-->", escaped_html(notebook_page)],
    ]);
}

// The figure size of a PNG, an SVG or a PDF drawing, which has one.
function figure_size_of(shown: NotebookDrawing): NotebookFigureSize {
    if (shown.figure_size === null) {
        throw new Error(`a drawing in the format ${shown.format} without a figure size`);
    }
    return shown.figure_size;
}

// The replacements of the width and the height of a figure, which are whole pixels.
function size_replacements(figure_size: NotebookFigureSize): [string, string][] {
    const width = String(figure_size.width);
    const height = String(figure_size.height);
    if (!Number.isInteger(figure_size.width) || !Number.isInteger(figure_size.height)) {
        throw new Error(`a figure size of ${width} by ${height}, which isn't whole pixels`);
    }
    return [
        ["<!--SOMEGRAPHS_WIDTH-->", width],
        ["<!--SOMEGRAPHS_HEIGHT-->", height],
    ];
}

// The base64 data URI of some bytes of a MIME type.
function data_uri(mime_type: string, bytes: Buffer): string {
    return `data:${mime_type};base64,${bytes.toString("base64")}`;
}

// A text with `&`, `<`, `>`, `"` and `'` escaped, as the page of an iframe's `srcdoc`.
function escaped_html(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#x27;");
}

// A template with every copy of each placeholder replaced by its value, in the order of the replacements.
function filled(template: string, replacements: readonly [string, string][]): string {
    let text = template;
    for (const [placeholder, value] of replacements) {
        text = text.replaceAll(placeholder, value);
    }
    return text;
}
