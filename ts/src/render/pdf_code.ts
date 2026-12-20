// The PDF code: the PDF of a figure's SVG, made in the page by PDFKit and svg-to-pdfkit (see
// scripts/svg_to_pdfkit.ts). It is its own classic script, `somegraphs.pdf.js`, which defines the global
// `SomeGraphsPdf`. The bundle loads it when it first makes a PDF, so a page which makes none never downloads it.

import PDFDocument from "pdfkit";

import svg_to_pdfkit from "../generated/svg_to_pdfkit.cjs";

// The points of a PDF per CSS pixel: 72 points per inch, and 96 pixels per inch.
const POINTS_PER_PIXEL = 72 / 96;

/** A face of a font which a PDF embeds. */
export interface PdfFont {
    /** The family, as the SVG names it. */
    readonly family: string;
    /** Whether the face is bold. */
    readonly is_bold: boolean;
    /** Whether the face is italic. */
    readonly is_italic: boolean;
    /** The bytes of the face's TrueType font. */
    readonly bytes: Uint8Array;
}

/**
 * The PDF of an SVG drawing, as its bytes. Its one page has the drawing's size, at 72 points per 96 CSS pixels. Its
 * text uses the fonts, and it embeds the subset of each face which the text uses. A family of the SVG's CSS list of
 * families which has no font is skipped. A face which isn't given is made from the family's other faces: a bold face
 * is drawn thicker, and an italic one slanted.
 *
 * @param svg The SVG element of the drawing.
 * @param width The width of the drawing, in CSS pixels.
 * @param height The height of the drawing, in CSS pixels.
 * @param fonts The faces of the fonts of the drawing's text.
 * @returns The bytes of the PDF.
 * @throws {Error} If a text has no font of its families, or the SVG has something which the PDF can't hold.
 */
export async function pdf_of_svg(
    svg: SVGSVGElement,
    width: number,
    height: number,
    fonts: readonly PdfFont[],
): Promise<Uint8Array<ArrayBuffer>> {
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
    for (const font of fonts) {
        pdf_document.registerFont(face_name(font), font.bytes);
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

// The name of a face, as svg-to-pdfkit's font callback looks for it: the family, then `-Bold`, `-Italic` or
// `-BoldItalic`.
function face_name(font: PdfFont): string {
    if (font.is_bold) {
        return font.is_italic ? `${font.family}-BoldItalic` : `${font.family}-Bold`;
    } else {
        return font.is_italic ? `${font.family}-Italic` : font.family;
    }
}
