// The PDF code: the PDF of a figure's SVG, made in the page by PDFKit and svg-to-pdfkit (see
// scripts/svg_to_pdfkit.ts). It is its own classic script, `somegraphs.pdf.js`, which defines the global
// `SomeGraphsPdf`. The bundle loads it when it first makes a PDF, so a page which makes none never downloads it.

import PDFDocument, { registerStdFonts } from "pdfkit";
import courier from "pdfkit/standard-fonts/Courier";
import courier_bold from "pdfkit/standard-fonts/CourierBold";
import courier_bold_oblique from "pdfkit/standard-fonts/CourierBoldOblique";
import courier_oblique from "pdfkit/standard-fonts/CourierOblique";
import helvetica from "pdfkit/standard-fonts/Helvetica";
import helvetica_bold from "pdfkit/standard-fonts/HelveticaBold";
import helvetica_bold_oblique from "pdfkit/standard-fonts/HelveticaBoldOblique";
import helvetica_oblique from "pdfkit/standard-fonts/HelveticaOblique";
import times_bold from "pdfkit/standard-fonts/TimesBold";
import times_bold_italic from "pdfkit/standard-fonts/TimesBoldItalic";
import times_italic from "pdfkit/standard-fonts/TimesItalic";
import times_roman from "pdfkit/standard-fonts/TimesRoman";

import svg_to_pdfkit from "../generated/svg_to_pdfkit.cjs";
import { create } from "./fontkit_ttf.ts";

// The points of a PDF per CSS pixel: 72 points per inch, and 96 pixels per inch.
const POINTS_PER_PIXEL = 72 / 96;

// A text whose families have no font is drawn in the standard font of its generic family, which a PDF doesn't embed.
registerStdFonts(
    courier,
    courier_bold,
    courier_bold_oblique,
    courier_oblique,
    helvetica,
    helvetica_bold,
    helvetica_bold_oblique,
    helvetica_oblique,
    times_bold,
    times_bold_italic,
    times_italic,
    times_roman,
);

// The fonts which PDFKit uses, by the bytes they were parsed from. Each is parsed once in the page's life.
const parsed_fonts = new WeakMap<Uint8Array, Promise<object>>();

/** A face of a font which a PDF embeds. */
export interface PdfFont {
    /** The family, as the SVG names it. */
    readonly family: string;
    /** Whether the face is bold. */
    readonly is_bold: boolean;
    /** Whether the face is italic. */
    readonly is_italic: boolean;
    /**
     * The bytes of the face's font file: a TrueType (or OpenType) font, or a WOFF2 or WOFF one, which is decoded. The
     * font is parsed once in the page's life, by these very bytes, so a caller gives the same bytes each time.
     */
    readonly bytes: Uint8Array;
}

/**
 * The PDF of an SVG drawing, as its bytes. Its one page has the drawing's size, at 72 points per 96 CSS pixels. Its
 * text uses the fonts, and it embeds the subset of each face which the text uses. A family of the SVG's CSS list of
 * families which has no font is skipped. A face which isn't given is made from the family's other faces: a bold face
 * is drawn thicker, and an italic one slanted. A text whose families have no font is drawn in the standard font of the
 * list's first generic family: Times for `serif`, Helvetica for `sans-serif`, and Courier for `monospace`. The PDF
 * doesn't embed a standard font.
 *
 * @param svg The SVG element of the drawing.
 * @param width The width of the drawing, in CSS pixels.
 * @param height The height of the drawing, in CSS pixels.
 * @param fonts The faces of the fonts of the drawing's text.
 * @param decoded_font The bytes of a font as a TrueType (or OpenType) font: the subsetter code's `decoded_font`.
 * @returns The bytes of the PDF.
 * @throws {Error} If a font can't be parsed, a text's families have no font and no generic family, or the SVG has
 * something which the PDF can't hold.
 */
export async function pdf_of_svg(
    svg: SVGSVGElement,
    width: number,
    height: number,
    fonts: readonly PdfFont[],
    decoded_font: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array<ArrayBuffer>> {
    const faces = await Promise.all(
        fonts.map(async (font) => [face_name(font), await parsed_font(font.bytes, decoded_font)] as const),
    );
    const width_points = width * POINTS_PER_PIXEL;
    const height_points = height * POINTS_PER_PIXEL;
    const pdf_document = new PDFDocument({
        size: [width_points, height_points],
        margin: 0,
        compress: true,
        font: null,
    });
    const chunks: Uint8Array[] = [];
    pdf_document.on("data", (chunk) => {
        chunks.push(chunk);
    });
    const ended = new Promise<void>((resolve) => {
        pdf_document.on("end", resolve);
    });
    for (const [name, font] of faces) {
        pdf_document.registerFont(name, font);
    }
    svg_to_pdfkit(pdf_document, svg, 0, 0, {
        width: width_points,
        height: height_points,
        // eslint-disable-next-line @typescript-eslint/naming-convention -- svg-to-pdfkit's name.
        warningCallback: (warning) => {
            throw new Error(`can't make the PDF: ${warning}`);
        },
    });
    pdf_document.end();
    await ended;
    const bytes = new Uint8Array(chunks.reduce((n_bytes, chunk) => n_bytes + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }
    return bytes;
}

// The font which PDFKit uses, decoded and parsed from the bytes of a font file, once.
function parsed_font(bytes: Uint8Array, decoded_font: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<object> {
    let font = parsed_fonts.get(bytes);
    if (font === undefined) {
        font = decoded_font(bytes).then((decoded) => create(decoded));
        parsed_fonts.set(bytes, font);
    }
    return font;
}

// The name of a face, as svg-to-pdfkit's font callback looks for it: the family, then `-Bold`, `-Italic` or
// `-BoldItalic`.
function face_name(font: PdfFont): string {
    if (font.is_bold) {
        return font.is_italic ? `${font.family}-BoldItalic` : `${font.family}-Bold`;
    } else {
        return font.is_italic ? `${font.family}-Italic` : font.family;
    }
}
