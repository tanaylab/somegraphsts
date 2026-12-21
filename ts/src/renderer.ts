// The renderer, as the graph objects reach it. The renderer's modules import the generated graph classes, so the
// classes can't import the renderer back. The package sets the renderer when it loads (see index.ts).
import type { GraphFigure } from "./render/results.ts";
import type { HeatmapGraph, HeatmapGraphPlacement, MaybePixelSize, MaybePixelSizeOptions } from "./schema/types.ts";

export type { GraphFigure };

/** The options of a graph's `compile`. */
export interface CompileOptions {
    /**
     * The size in whole pixels of the figure along each dimension which the graph's configuration leaves free (it gives
     * neither its `size` nor its `data_size`). A length left out is Plotly's default: 700 for the width, and 450 for
     * the height. As with the default size, the figure is grown if needed to fit the graph. A given length for a
     * dimension which the configuration fixes is an error.
     */
    size?: MaybePixelSize | MaybePixelSizeOptions;
}

/** What the graph objects call of the renderer. */
export interface Renderer {
    /**
     * Compile a graph to its Plotly figure, with its sizes and the graph's kind. A graph is known by its `kind`.
     *
     * @param graph The graph.
     * @param options The options.
     * @returns The figure.
     */
    compile(graph: { readonly kind: string }, options: CompileOptions): Promise<GraphFigure>;
    /**
     * Place the rows and the columns of a heatmap graph.
     *
     * @param graph The heatmap graph.
     * @returns The placement of the rows and the columns.
     */
    place_heatmap(graph: HeatmapGraph): Promise<HeatmapGraphPlacement>;
}

// The renderer, or `null` before the package sets it.
let the_renderer: Renderer | null = null;

/**
 * Set the renderer which the graph objects call. The package sets it when it loads.
 *
 * @param renderer The renderer.
 */
export function set_renderer(renderer: Renderer): void {
    the_renderer = renderer;
}

/**
 * The renderer which the graph objects call.
 *
 * @returns The renderer.
 * @throws {Error} If no renderer is set, since the package wasn't loaded.
 */
export function renderer(): Renderer {
    if (the_renderer === null) {
        throw new Error("no renderer is set (the graph objects need the package, not only its schema module)");
    }
    return the_renderer;
}
