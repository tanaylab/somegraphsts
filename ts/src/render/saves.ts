// Saving a drawing in a page: the browser downloads its file into its own download folder. And the default format of a
// graph's save, as `set_figure_defaults` sets it.

import type { DrawingSaveOptions } from "../graph_operations.ts";
import { DEFAULT_BASE_PATHS, type DrawingFormat, FILE_SUFFIXES } from "../schema/types.ts";
import { InvalidGraphError } from "../schema_support.ts";
import type { Drawing, GraphKind } from "./results.ts";

/** The options of {@link set_figure_defaults}. */
export interface FigureDefaultsOptions {
    /** The default format of a graph's save. By default, it stays as it is. Until set, it is a PNG. */
    format?: DrawingFormat;
    /**
     * The default directory of a save. A page can't name a directory, since the browser saves into its own download
     * folder, so a given directory is an error.
     */
    directory?: string | null;
}

/** The MIME type of the file of a drawing, by its format. */
export const DOWNLOAD_TYPES: Readonly<Record<DrawingFormat, string>> = {
    PngFormat: "image/png",
    SvgFormat: "image/svg+xml",
    PdfFormat: "application/pdf",
    HtmlFormat: "text/html",
    StandaloneHtmlFormat: "text/html",
};

// The default format of a graph's save (see `set_figure_defaults`).
let default_format: DrawingFormat = "PngFormat";

// The names of the files which this page saved.
const saved_file_names = new Set<string>();

/**
 * Set the default format of a graph's save. A left-out option keeps its default.
 *
 * @param options The options: the default format.
 * @throws {InvalidGraphError} If the format isn't one of a drawing, or if a directory is given.
 */
export function set_figure_defaults(options: FigureDefaultsOptions = {}): void {
    refuse_directory(options.directory);
    if (options.format !== undefined) {
        if (!Object.hasOwn(FILE_SUFFIXES, options.format)) {
            throw new InvalidGraphError([], `not a format of a drawing: ${options.format}`);
        }
        default_format = options.format;
    }
}

/**
 * The format of a graph's save: the given one, or else the default which {@link set_figure_defaults} sets.
 *
 * @param format The given format, if any.
 * @returns The format.
 */
export function picked_format(format: DrawingFormat | undefined): DrawingFormat {
    return format ?? default_format;
}

/**
 * The name of the file of a drawing: the base path, plus the suffix of the format. The default base path is the graph
 * kind's (e.g. `heatmap`).
 *
 * @param graph_kind The kind of the drawn graph.
 * @param format The format of the drawing.
 * @param options The options: the base path.
 * @returns The name of the file.
 * @throws {InvalidGraphError} If a directory is given, if the base path has a directory part, or if it ends with the
 * suffix of a format.
 */
export function saved_file_name(graph_kind: GraphKind, format: DrawingFormat, options: DrawingSaveOptions): string {
    refuse_directory(options.directory);
    const base_path = options.base_path ?? DEFAULT_BASE_PATHS[graph_kind];
    if (/[/\\]/.test(base_path)) {
        throw new InvalidGraphError(
            [],
            `a page can't save into a directory: the base path has a directory part: ${base_path}\n` +
                "(the browser saves into its own download folder)",
        );
    }
    for (const suffix of Object.values(FILE_SUFFIXES)) {
        if (base_path.endsWith(suffix)) {
            throw new InvalidGraphError([], `the base path ends with the suffix of a format (${suffix}): ${base_path}`);
        }
    }
    return base_path + FILE_SUFFIXES[format];
}

/**
 * Note that this page saves a file.
 *
 * @param name The name of the file.
 * @throws {InvalidGraphError} If this page already saved a file of the name.
 */
export function claim_file_name(name: string): void {
    if (saved_file_names.has(name)) {
        throw new InvalidGraphError(
            [],
            `the file was already saved by another call: ${name}\n(pass another base_path to save another file)`,
        );
    }
    saved_file_names.add(name);
}

/**
 * Forget the files which this page saved, as a fresh page would. The tests call it.
 */
export function forget_saved_file_names(): void {
    saved_file_names.clear();
}

/**
 * Save a drawing: the browser downloads its file, as a drawing's `save` does.
 *
 * @param drawing The drawing.
 * @param options The options: the base path.
 * @throws {InvalidGraphError} If a directory is given, if the base path has a directory part or ends with the suffix of
 * a format, or if this page already saved a file of the name.
 */
export function save_drawing(drawing: Drawing, options: DrawingSaveOptions): void {
    const name = saved_file_name(drawing.graph_kind, drawing.format, options);
    claim_file_name(name);
    download_file(name, drawing_blob(drawing.format, drawing.content));
}

/**
 * The content of a file of a drawing, with the MIME type of its format.
 *
 * @param format The format of the drawing.
 * @param content What the file holds: bytes for a PNG or a PDF, and text for the other formats.
 * @returns The content of the file.
 */
export function drawing_blob(format: DrawingFormat, content: Uint8Array | string): Blob {
    return new Blob([typeof content === "string" ? content : new Uint8Array(content)], {
        type: DOWNLOAD_TYPES[format],
    });
}

/**
 * Download a file: the browser saves it into its download folder.
 *
 * @param name The name of the file.
 * @param content The content of the file.
 */
export function download_file(name: string, content: Blob): void {
    const url = URL.createObjectURL(content);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

// Refuse a given directory, since a page can't name one.
function refuse_directory(directory: string | null | undefined): void {
    if (directory !== undefined) {
        throw new InvalidGraphError(
            [],
            `a page can't save into a directory: ${String(directory)}\n` +
                "(the browser saves into its own download folder)",
        );
    }
}
