// The part of PDFKit which the PDF entry uses. PDFKit has no declarations of its own.

declare module "pdfkit" {
    /** The options of a document. */
    interface PDFDocumentOptions {
        /** The size of the first page, in points. */
        size: [number, number];
        /** The margin of the pages, in points. */
        margin: number;
        /** Whether to compress the content of the pages. */
        compress: boolean;
        /** The font to start with, or `null` for none, so no standard font is loaded. */
        font: string | null;
    }

    /** A PDF document, which emits its bytes as `data` events, then `end`. */
    class PDFDocument {
        /**
         * Construct a document, with its first page.
         *
         * @param options The options of the document.
         */
        constructor(options: PDFDocumentOptions);
        /**
         * Register a font by a name.
         *
         * @param name The name.
         * @param font The font: the bytes of a font file, or a font which fontkit parsed.
         */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- PDFKit's name.
        registerFont(name: string, font: object): this;
        /**
         * Listen to the chunks of the document's bytes.
         *
         * @param event `data`.
         * @param listener Called with each chunk.
         */
        on(event: "data", listener: (chunk: Uint8Array) => void): this;
        /**
         * Listen to the end of the document's bytes.
         *
         * @param event `end`.
         * @param listener Called once all the chunks were emitted.
         */
        on(event: "end", listener: () => void): this;
        /** End the document, which emits the rest of its bytes. */
        end(): void;
    }

    /** The metrics of a standard font, as a module of `pdfkit/standard-fonts/` gives them. */
    export interface StandardFontData {
        /** The font's name (e.g. `Helvetica-Bold`). */
        readonly name: string;
    }

    /**
     * Register the metrics of standard fonts, so a document draws in them by their names.
     *
     * @param fonts The metrics of the fonts.
     */
    // eslint-disable-next-line @typescript-eslint/naming-convention -- PDFKit's name.
    export function registerStdFonts(...fonts: StandardFontData[]): void;

    export default PDFDocument;
}

// The metrics of a standard font.
declare module "pdfkit/standard-fonts/*" {
    const font: import("pdfkit").StandardFontData;
    export default font;
}
