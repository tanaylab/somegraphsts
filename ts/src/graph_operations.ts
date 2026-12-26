// The graph operations, as the graph objects and the generated fronts of the functions reach them: the renderer's, the
// adds of hovers, and the bodies of the functions. The modules of these operations import the generated classes, so
// the classes can't import them back. The package sets the operations when it loads (see index.ts).
import type { Drawing, GraphFigure } from "./render/results.ts";
import type { ShownGraph, ShowOptions } from "./render/show_graph.ts";
import type {
    DrawingFormat,
    FloatSize,
    FunctionBodies,
    HeatmapGraph,
    HeatmapGraphPlacement,
    MatrixEntitiesData,
    MaybeFloatSize,
    MaybeFloatSizeOptions,
    MaybePixelSize,
    MaybePixelSizeOptions,
    PixelSize,
    PixelSizeOptions,
    VectorEntitiesData,
} from "./schema/types.ts";
import type { Matrix } from "./schema_support.ts";

export type { Drawing, GraphFigure, ShownGraph, ShowOptions };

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

/** The options of a graph's `render`. */
export interface RenderOptions {
    /** The format of the drawing. */
    format: DrawingFormat;
    /**
     * The size of the figure's free dimensions, as {@link CompileOptions.size} gives it. An HTML page takes no length,
     * since it lays out the graph at each size it is shown at.
     */
    size?: MaybePixelSize | MaybePixelSizeOptions;
}

/** The options of a drawing's `save`. */
export interface DrawingSaveOptions {
    /**
     * The name of the file, without the suffix of its format (e.g. `.png`). It has no directory part, and doesn't end
     * with the suffix of a format. By default, it is the graph kind's (e.g. `heatmap`).
     */
    base_path?: string;
    /**
     * The directory of the file. A page can't name a directory, since the browser saves into its own download folder,
     * so a given directory is an error.
     */
    directory?: string | null;
}

/** The options of a graph's `save`. */
export interface SaveOptions extends DrawingSaveOptions {
    /** The format of the drawing. By default, it is the one `set_figure_defaults` sets, which is first a PNG. */
    format?: DrawingFormat;
    /** The size of the figure's free dimensions, as {@link RenderOptions.size} gives it. */
    size?: MaybePixelSize | MaybePixelSizeOptions;
}

/** The options of a figure's `render`. */
export interface FigureRenderOptions {
    /** The format of the drawing: a PNG, an SVG or a PDF, since HTML renders only from a graph. */
    format: DrawingFormat;
}

/** The options of a heatmap graph's `data_size`. */
export interface DataSizeOptions {
    /**
     * The size of the cells in pixels, possibly less than one. The columns give the width, and the rows the height. A
     * dimension which isn't given isn't given in the result either.
     */
    cell_size: MaybeFloatSize | MaybeFloatSizeOptions;
}

/** The options of a heatmap graph's `cell_size`. */
export interface CellSizeOptions {
    /** The size of the data area in whole pixels. The columns give the width, and the rows the height. */
    data_size: PixelSize | PixelSizeOptions;
}

/** The options of the `add_hovers` of the data of entities. */
export interface AddHoversOptions {
    /** The title of the line, which prefixes each text as `title: text`. By default, the line has no title. */
    title?: string | null;
}

/**
 * What the graph objects call of the graph operations, and the bodies of the functions, which their generated fronts
 * call.
 */
export interface GraphOperations extends FunctionBodies {
    /**
     * Validate a graph: the values it holds, then its data against its configuration. A graph is known by its `kind`.
     *
     * @param graph The graph.
     */
    validate(graph: { readonly kind: string }): void;
    /**
     * Compile a graph to its Plotly figure, with its sizes and the graph's kind. A graph is known by its `kind`.
     *
     * @param graph The graph.
     * @param options The options.
     * @returns The figure.
     */
    compile(graph: { readonly kind: string }, options: CompileOptions): Promise<GraphFigure>;
    /**
     * Render a graph as a drawing in a format. A graph is known by its `kind`.
     *
     * @param graph The graph.
     * @param options The options.
     * @returns The drawing.
     */
    render(graph: { readonly kind: string }, options: RenderOptions): Promise<Drawing>;
    /**
     * Show a graph in an element of a page, interactively. A graph is known by its `kind`.
     *
     * @param graph The graph.
     * @param element The element.
     * @param options The options.
     * @returns The shown graph.
     */
    show(graph: { readonly kind: string }, element: HTMLElement, options: ShowOptions): Promise<ShownGraph>;
    /**
     * Render a graph as a drawing, then save the drawing: the browser downloads its file. A graph is known by its
     * `kind`.
     *
     * @param graph The graph.
     * @param options The options.
     */
    save(graph: { readonly kind: string }, options: SaveOptions): Promise<void>;
    /**
     * Render a figure as a static drawing, at its own size.
     *
     * @param figure The figure.
     * @param options The options.
     * @returns The drawing.
     */
    render_figure(figure: GraphFigure, options: FigureRenderOptions): Promise<Drawing>;
    /**
     * Place the rows and the columns of a heatmap graph.
     *
     * @param graph The heatmap graph.
     * @returns The placement of the rows and the columns.
     */
    place_heatmap(graph: HeatmapGraph): Promise<HeatmapGraphPlacement>;
    /**
     * The size of the data area of a heatmap graph whose cells are of a size.
     *
     * @param graph The heatmap graph.
     * @param options The options.
     * @returns The size of the data area.
     */
    heatmap_data_size(graph: HeatmapGraph, options: DataSizeOptions): Promise<MaybePixelSize>;
    /**
     * The size of the cells of a heatmap graph whose data area is of a size.
     *
     * @param graph The heatmap graph.
     * @param options The options.
     * @returns The size of the cells.
     */
    heatmap_cell_size(graph: HeatmapGraph, options: CellSizeOptions): Promise<FloatSize>;
    /**
     * Add a line to the hover of each of the entities.
     *
     * @param entities The entities: of a vector, or the cells of a matrix.
     * @param hovers The text of each entity.
     * @param options The options.
     */
    add_hovers(
        entities: VectorEntitiesData | MatrixEntitiesData,
        hovers: readonly string[] | Matrix<string[]> | readonly (readonly string[])[],
        options: AddHoversOptions,
    ): void;
}

// The graph operations, or `null` before the package sets them.
let the_graph_operations: GraphOperations | null = null;

/**
 * Set the graph operations which the graph objects call. The package sets them when it loads.
 *
 * @param operations The graph operations.
 */
export function set_graph_operations(operations: GraphOperations): void {
    the_graph_operations = operations;
}

/**
 * The graph operations which the graph objects call.
 *
 * @returns The graph operations.
 * @throws {Error} If no graph operations are set, since the package wasn't loaded.
 */
export function graph_operations(): GraphOperations {
    if (the_graph_operations === null) {
        throw new Error("no graph operations are set (the graph objects need the package, not only its schema module)");
    }
    return the_graph_operations;
}
