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
         * @param bytes The bytes of the font.
         */
        // eslint-disable-next-line @typescript-eslint/naming-convention -- PDFKit's name.
        registerFont(name: string, bytes: Uint8Array): this;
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

    export default PDFDocument;
}
