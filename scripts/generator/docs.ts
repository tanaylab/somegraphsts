// The rendering of the schema's documentation, which every language emitter shares.
import type { Doc, DocLiteral } from "./model.ts";

/**
 * The markdown text of a documentation, with each `{Name}` reference and each literal rendered in the language's
 * syntax.
 *
 * @param doc The documentation.
 * @param render_reference Render a reference to a name (a definition, or a qualified function name).
 * @param literals The text of each literal in the language.
 * @returns The markdown text.
 */
export function doc_text(
    doc: Doc,
    render_reference: (name: string) => string,
    literals: Readonly<Record<DocLiteral, string>>,
): string {
    return doc
        .map((part) => {
            if (typeof part === "string") {
                return part;
            } else if ("reference" in part) {
                return render_reference(part.reference);
            } else {
                return literals[part.literal];
            }
        })
        .join("");
}

/**
 * The lines of a markdown text, with the long lines wrapped at spaces to fit a width. Lines of fenced code blocks and
 * of tables are kept as they are. A wrapped list item continues aligned with its text. A single word longer than the
 * width stays on a line of its own.
 *
 * @param text The markdown text.
 * @param width The maximal width of a line.
 * @param can_break_after Whether a wrapped line may end after the given start of the text of a line, up to the end of
 * one of its words (by default, it may end after any word).
 * @returns The lines.
 */
export function wrapped_lines(
    text: string,
    width: number,
    can_break_after: (start: string) => boolean = () => true,
): string[] {
    const lines: string[] = [];
    let is_in_fence = false;
    for (const line of text.split("\n")) {
        const trimmed = line.trimStart();
        if (trimmed.startsWith("```")) {
            is_in_fence = !is_in_fence;
        }
        if (is_in_fence || trimmed.startsWith("```") || trimmed.startsWith("|") || line.length <= width) {
            lines.push(line);
            continue;
        }
        // Every part of the pattern is optional, so it always matches.
        const prefix = /^\s*(?:(?:[-*+]|\d+\.)\s+)?/.exec(line)?.[0];
        if (prefix === undefined) {
            throw new Error(`internal error: no prefix for the line: ${line}`); // UNTESTED
        }
        // The words, with each word after which the line can't break joined with the word after it.
        const words: string[] = [];
        const line_words = line.slice(prefix.length).split(/ +/);
        let start = "";
        let joined = "";
        line_words.forEach((word, index) => {
            start = index === 0 ? word : `${start} ${word}`;
            joined = joined.length === 0 ? word : `${joined} ${word}`;
            if (index === line_words.length - 1 || can_break_after(start)) {
                words.push(joined);
                joined = "";
            }
        });
        const continuation = " ".repeat(prefix.length);
        let current = prefix;
        for (const word of words) {
            if (current.length > prefix.length && current.length + 1 + word.length > width) {
                lines.push(current);
                current = continuation + word;
            } else {
                current = current.length > prefix.length ? `${current} ${word}` : current + word;
            }
        }
        lines.push(current);
    }
    return lines;
}
