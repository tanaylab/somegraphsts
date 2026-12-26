/** The typed arrays which a number field holds as they are, without a copy. */
export type NumberArray = Float32Array | Float64Array | Int8Array | Int16Array | Int32Array | Uint8Array | Uint16Array | Uint32Array;
/**
 * The typed arrays which an integer or an index field holds as they are, without a copy. A `Float64Array` must hold
 * integers. An index is never negative.
 */
export type IntegerArray = Int8Array | Int16Array | Int32Array | Uint8Array | Uint16Array | Uint32Array | Float64Array;
/**
 * What a field of numbers, integers or indices accepts. A typed array which the field holds ({@link NumberArray} or
 * {@link IntegerArray}) is kept as it is. A `BigInt64Array` or a `BigUint64Array` is converted to an `Int32Array`. For
 * numbers, one with an element which doesn't fit in an int32 is converted to a `Float64Array` (which holds integers
 * exactly up to 2^53) instead. Any other array is copied into an `Int32Array`, after each element is checked. For
 * numbers, one with an element which isn't an integer that fits in an int32 is copied into a `Float32Array` instead.
 * JS can't tell `1.0` from `1`, so an array of whole floating point numbers becomes an `Int32Array` too.
 */
export type NumbersInput = ArrayLike<number> | BigInt64Array | BigUint64Array;
/** The values of a {@link Matrix}: a typed array of numbers, or an array of strings or of booleans. */
export type MatrixValues = NumberArray | string[] | boolean[];
/** The order of the values of a {@link Matrix}: row by row (`"row_major"`), or column by column (`"column_major"`). */
export type MatrixLayout = "row_major" | "column_major";
/** The fields of a new {@link Matrix}. */
export interface MatrixOptions<Values extends MatrixValues> {
	/** The values, in the order of the layout. There are `rows * columns` of them. */
	values: Values;
	/** The number of rows. */
	rows: number;
	/** The number of columns. */
	columns: number;
	/** The order of the values. The default is `"row_major"`. */
	layout?: MatrixLayout;
}
/**
 * A matrix: its values in one array, in the order of its layout. A field which holds a matrix also accepts an array of
 * rows, which becomes a `"row_major"` matrix. {@link Matrix.from_rows} and {@link Matrix.from_columns} build one from
 * nested arrays.
 */
export declare class Matrix<Values extends MatrixValues = MatrixValues> {
	/** The values, in the order of the layout. */
	readonly values: Values;
	/** The number of rows. */
	readonly rows: number;
	/** The number of columns. */
	readonly columns: number;
	/** The order of the values. */
	readonly layout: MatrixLayout;
	/**
	 * Construct a matrix from its values, its numbers of rows and columns, and its layout.
	 *
	 * @param options The fields of the matrix.
	 */
	constructor(options: MatrixOptions<Values>);
	/**
	 * A `"row_major"` matrix of numbers (in a `Float32Array`) from its rows.
	 *
	 * @param rows The rows, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_rows(rows: readonly ArrayLike<number>[]): Matrix<Float32Array>;
	/**
	 * A `"row_major"` matrix of strings from its rows.
	 *
	 * @param rows The rows, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_rows(rows: readonly (readonly string[])[]): Matrix<string[]>;
	/**
	 * A `"row_major"` matrix of booleans from its rows.
	 *
	 * @param rows The rows, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_rows(rows: readonly (readonly boolean[])[]): Matrix<boolean[]>;
	/**
	 * A `"column_major"` matrix of numbers (in a `Float32Array`) from its columns.
	 *
	 * @param columns The columns, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_columns(columns: readonly ArrayLike<number>[]): Matrix<Float32Array>;
	/**
	 * A `"column_major"` matrix of strings from its columns.
	 *
	 * @param columns The columns, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_columns(columns: readonly (readonly string[])[]): Matrix<string[]>;
	/**
	 * A `"column_major"` matrix of booleans from its columns.
	 *
	 * @param columns The columns, which aren't empty and all have the same length.
	 * @returns The matrix.
	 */
	static from_columns(columns: readonly (readonly boolean[])[]): Matrix<boolean[]>;
}
/** Where a value is in a graph: the field names and 0-based indices which lead to it from the graph. */
export type Where = readonly (string | number)[];
/**
 * The error of a caller's mistake: a graph which can't be drawn, or a wrong argument of a function. Its message says
 * what is wrong. A problem at a place in a graph has a `path`, which names that place.
 */
export declare class InvalidGraphError extends Error {
	/**
	 * Where the problem is, e.g. `graph.data.points.colors.vector[3]` (with 0-based indices). It is `null` for a
	 * problem which isn't at a place in a graph, such as a put into the wrong sink.
	 */
	readonly path: string | null;
	/**
	 * Construct the error of a problem.
	 *
	 * @param where Where the problem is in the graph, or `null` if it isn't at a place in a graph.
	 * @param message What is wrong.
	 */
	constructor(where: Where | null, message: string);
}
/**
 * The data half of a view (see {@link VectorFields}): the values of one role of a graph (the X coordinates of its
 * points, their colors, ...) and the entities these values belong to. Several roles of the same entities (say, the X,
 * Y, colors and sizes of points) share one `entities`, so hovers added through any of them are seen by all.
 *
 * A source which only writes values, a title and hovers takes a `VectorDataFields`. The data half of every
 * {@link VectorFields} is one, and so is a view of a role which has no configuration (the groups of the rows of a
 * heatmap), so such a source applies to all of them alike.
 */
export interface VectorDataFields {
	/** The values of the role. */
	readonly values: VectorValuesData;
	/** The entities the values belong to, shared with the other roles of the same entities. */
	readonly entities: VectorEntitiesData;
}
/**
 * The data half of a {@link MatrixFields}: the entries of a heatmap, its cells, and the entities of each of its two
 * axes.
 */
export interface MatrixDataFields {
	/** The values of the entries. */
	readonly values: MatrixValuesData;
	/** The cells the values belong to. */
	readonly entities: MatrixEntitiesData;
	/** The rows the values are indexed by, shared with the other roles of the rows. */
	readonly rows_entities: VectorEntitiesData;
	/** The columns the values are indexed by, shared with the other roles of the columns. */
	readonly columns_entities: VectorEntitiesData;
}
/** The configuration half of an {@link AxisVectorFields}. */
export interface AxisConfigurationFields {
	/** The axis the values are shown along. */
	readonly axis: AxisConfiguration;
}
/** The configuration half of a {@link ColorsVectorFields}. */
export interface ColorsConfigurationFields {
	/** The scale of the colors configuration, which scales the values. */
	readonly scale: ScaleConfiguration;
	/** How the values are colored. */
	readonly colors: ColorsConfiguration;
}
/** The configuration half of a {@link SizesVectorFields}. */
export interface SizesConfigurationFields {
	/** The scale of the sizes configuration, which scales the values. */
	readonly scale: ScaleConfiguration;
	/** How the values are sized. */
	readonly sizes: SizesConfiguration;
}
/** The configuration half of a {@link MatrixFields}. */
export interface MatrixConfigurationFields {
	/** The scale of the colors configuration, which scales the entries. */
	readonly scale: ScaleConfiguration;
	/** How the entries are colored. */
	readonly colors: ColorsConfiguration;
}
/** The configuration half of a {@link VectorFields}, which says what kind of view it is. */
export type VectorConfigurationFields = AxisConfigurationFields | ColorsConfigurationFields | SizesConfigurationFields;
/**
 * A view of one role of a graph whose entities are a vector: the `data` and the `configuration`. A function writing
 * into such a view fills the role from some source of data. It works the same on the X coordinates of points, the
 * values of bars, the colors of either, and so on.
 */
export interface VectorFields<Configuration extends VectorConfigurationFields> {
	/** The values of the role and the entities they belong to. */
	readonly data: VectorDataFields;
	/** How the values are shown. */
	readonly configuration: Configuration;
}
/** A {@link VectorFields} of values shown along an axis. */
export type AxisVectorFields = VectorFields<AxisConfigurationFields>;
/** A {@link VectorFields} of values shown as colors. */
export type ColorsVectorFields = VectorFields<ColorsConfigurationFields>;
/** A {@link VectorFields} of values shown as sizes. */
export type SizesVectorFields = VectorFields<SizesConfigurationFields>;
/**
 * A view of the entries of a graph whose entities are arranged in rows and columns (the entries of a heatmap), shown
 * as colors.
 */
export interface MatrixFields {
	/** The values of the entries, the cells they belong to, and the entities of the rows and of the columns. */
	readonly data: MatrixDataFields;
	/** How the entries are colored. */
	readonly configuration: MatrixConfigurationFields;
}
/**
 * The roles a part may play in a graph. A part has either one `values` role (a series of bars, a distribution) or an
 * `x` and a `y` role (a line), never both.
 */
export type PartRole = "x" | "y" | "values";
/** How a {@link PartFields} reaches the entities and the roles of its part. The generated graph classes give it. */
export interface PartShape<Graph, Part> {
	/** The name of the kind of part (e.g. `LineData`), for errors. */
	readonly name: string;
	/** The entities of a part, whatever the part calls them. */
	readonly entities: (part: Part) => VectorEntitiesData;
	/** The view of each role the part has. */
	readonly roles: Readonly<Partial<Record<PartRole, (graph: Graph, part: Part) => AxisVectorFields>>>;
}
/** The options of a graph's view of one of its parts or annotations (e.g. `line_part_fields`). */
export interface IndexOptions {
	/** The (0-based) index of the part or the annotation. */
	readonly index: number;
}
/**
 * The view of one part of a graph built from several such parts (a series of bars, a line, a distribution),
 * identified by its (0-based) `index` in the `graph`. The roles of the part are {@link AxisVectorFields} along the
 * matching axis of the graph: the `values` of a series of bars or of a distribution, and the `x` and `y` of a line.
 * Asking a part for a role it doesn't have fails. The graph classes return a subclass of it (e.g. `LinePartFields`), in
 * which each field of the part, other than its roles, is also a field of the view.
 */
export declare class PartFields<Graph, Part> {
	#private;
	/** The graph the part belongs to. */
	readonly graph: Graph;
	/** The (0-based) index of the part in the graph. */
	readonly index: number;
	/** The part itself (e.g. a `LineData`). */
	readonly data: Part;
	/**
	 * Construct the view of a part of a graph.
	 *
	 * @param graph The graph the part belongs to.
	 * @param index The (0-based) index of the part in the graph.
	 * @param data The part itself.
	 * @param shape How to reach the entities and the roles of the part.
	 */
	constructor(graph: Graph, index: number, data: Part, shape: PartShape<Graph, Part>);
	/** The entities of the part, whatever the part calls them (the `bars` of a series, the `points` of a line). */
	get entities(): VectorEntitiesData;
	/** The view of the X coordinates of the part (of a line). */
	get x(): AxisVectorFields;
	/** The view of the Y coordinates of the part (of a line). */
	get y(): AxisVectorFields;
	/** The view of the values of the part (of a series of bars or of a distribution). */
	get values(): AxisVectorFields;
}
/**
 * One side (the rows or the columns) of a heatmap graph, as its `rows_side` and `columns_side` return it. It stands
 * for the side's data, configuration and computed placement.
 */
export declare class HeatmapSide {
	/** The heatmap graph the side belongs to. */
	readonly graph: HeatmapGraph;
	/** Whether this is the rows side (rather than the columns side). */
	readonly is_rows: boolean;
	/**
	 * Construct the view of a side of a heatmap graph.
	 *
	 * @param graph The heatmap graph.
	 * @param is_rows Whether this is the rows side (rather than the columns side).
	 */
	constructor(graph: HeatmapGraph, is_rows: boolean);
	/**
	 * The data of the side.
	 *
	 * @returns The entities, the arrangement and the annotations of its entries.
	 */
	data(): HeatmapSideData;
	/**
	 * The configuration of the side.
	 *
	 * @returns The configuration.
	 */
	configuration(): HeatmapSideConfiguration;
	/**
	 * The computed placement of the side, as `place_heatmap` computes it.
	 *
	 * @returns The final order of its entries, and the tree they were placed by, if one was needed.
	 */
	placement(): Promise<SidePlacement>;
}
/** The wire form of a value. */
export interface Wire {
	/** The text of the message: `{"version": ..., "buffers": [...], "value": ...}`. */
	readonly json: string;
	/** The binary buffers the message refers to, in order. */
	readonly buffers: Uint8Array[];
}
/** The options of the wire functions (e.g. `to_wire`). */
export interface WireOptions {
	/** The name of the value in error paths. It is `"value"` if it isn't given. */
	readonly name?: string;
}
/** The version of the schema, which every message on the wire carries. */
export declare const SCHEMA_VERSION = "1.0";
/**
 * The default base path of the files of a graph, by the name of its graph kind: the name in snake case, without its
 * `Graph` (e.g. `heatmap` for `HeatmapGraph`).
 */
export declare const DEFAULT_BASE_PATHS: Readonly<Record<"PointsGraph" | "LineGraph" | "LinesGraph" | "BarsGraph" | "SeriesBarsGraph" | "DistributionGraph" | "DistributionsGraph" | "HeatmapGraph", string>>;
/** The suffix of the file of a drawing, by its format, a value of the `DrawingFormat` (e.g. `.png` for `PngFormat`). */
export declare const FILE_SUFFIXES: Readonly<Record<"PngFormat" | "SvgFormat" | "PdfFormat" | "HtmlFormat" | "StandaloneHtmlFormat", string>>;
/**
 * An index of an entry (e.g. of a point, or of a row of a heatmap). On the wire, indices are 0-based. The Julia and R
 * wrappers convert them to and from 1-based.
 */
export type Index = number;
/**
 * A hierarchical clustering of some entries, in the layout of SciPy's linkage. The leaf `i` is the node `i`, and the
 * merge `k` is the node `n_leaves + k`. Each merge joins two earlier nodes, which no other merge joins. The Julia
 * wrapper converts it to and from a `Clustering.Hclust`, the Python wrapper to and from a SciPy linkage matrix, and the
 * R wrapper to and from an `hclust`.
 */
export declare class Tree {
	#private;
	/** The name of the linkage method which built the tree (e.g. `ward`). */
	linkage: string;
	/**
	 * Construct a {@link Tree} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: TreeOptions);
	/** The first node each merge joins. */
	get lefts(): IntegerArray;
	set lefts(value: NumbersInput);
	/** The second node each merge joins. */
	get rights(): IntegerArray;
	set rights(value: NumbersInput);
	/** The height of each merge (the distance between the nodes it joins). */
	get heights(): NumberArray;
	set heights(value: NumbersInput);
	/** The number of leaves under each merge. */
	get sizes(): IntegerArray;
	set sizes(value: NumbersInput);
	/** The leaves, in the order of the dendrogram. */
	get order(): IntegerArray;
	set order(value: NumbersInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link Tree}. */
export interface TreeOptions {
	/** The first node each merge joins. */
	lefts: NumbersInput;
	/** The second node each merge joins. */
	rights: NumbersInput;
	/** The height of each merge (the distance between the nodes it joins). */
	heights: NumbersInput;
	/** The number of leaves under each merge. */
	sizes: NumbersInput;
	/** The leaves, in the order of the dendrogram. */
	order: NumbersInput;
	/** The name of the linkage method which built the tree (e.g. `ward`). */
	linkage: string;
}
/**
 * A configuration of a {@link Graph} specifies how to display the data while being (as much as possible) independent of
 * the data itself. That is, it should be possible to apply the same configuration to multiple sets of data to generate
 * multiple similar graphs. In some cases (e.g., colors) you can specify a default in the configuration and override it
 * for specific entities in the data.
 */
export type AbstractGraphConfiguration = PointsGraphConfiguration | LineGraphConfiguration | LinesGraphConfiguration | BarsGraphConfiguration | SeriesBarsGraphConfiguration | DistributionGraphConfiguration | DistributionsGraphConfiguration | HeatmapGraphConfiguration;
/**
 * Some data of a {@link Graph} specifies what to display the data while being (as much as possible) independent of how
 * to display it. That is, it should be possible to apply multiple sets of data to the same configuration to generate
 * multiple similar graphs. In some cases (e.g., colors) you can specify a default in the configuration and override it
 * for specific entities in the data.
 */
export type AbstractGraphData = PointsGraphData | LineGraphData | LinesGraphData | BarsGraphData | SeriesBarsGraphData | DistributionGraphData | DistributionsGraphData | HeatmapGraphData;
/**
 * One of the several parts a graph can be built from: a series of bars, a line, a distribution. Every part has its own
 * `name` (shown in the legend), a `hover` prefixed to the hover of each of its entries, an `is_shown` which leaves it
 * out of the graph, and a `color`. It also holds the `entities` of its entries (the `bars` of a series of bars, the
 * `points` of a line). In addition it holds whatever other data is needed for the part - `values` or `x` and `y`
 * coordinates, `width`, etc.
 */
export type AbstractPartData = LineData | SeriesData | DistributionData;
/**
 * The type of a figure we can display. This is a combination of some {@link AbstractGraphData} and {@link
 * AbstractGraphConfiguration}.
 */
export type Graph = PointsGraph | LineGraph | LinesGraph | BarsGraph | SeriesBarsGraph | DistributionGraph | DistributionsGraph | HeatmapGraph;
/** A width and a height, in whole pixels, which are 1/96 of an inch. */
export declare class PixelSize {
	#private;
	/**
	 * Construct a {@link PixelSize} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: PixelSizeOptions);
	/** The width. */
	get width(): number;
	set width(value: number);
	/** The height. */
	get height(): number;
	set height(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PixelSize}. */
export interface PixelSizeOptions {
	/** The width. */
	width: number;
	/** The height. */
	height: number;
}
/**
 * A width and a height in whole pixels, which are 1/96 of an inch. Either or both may be given. A dimension which is
 * `null` isn't given. By default, neither is given.
 */
export declare class MaybePixelSize {
	#private;
	/**
	 * Construct a {@link MaybePixelSize} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: MaybePixelSizeOptions);
	/** The width, if given. */
	get width(): number | null;
	set width(value: number | null);
	/** The height, if given. */
	get height(): number | null;
	set height(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MaybePixelSize}. A field which isn't given has its default. */
export interface MaybePixelSizeOptions {
	/** The width, if given. */
	width?: number | null;
	/** The height, if given. */
	height?: number | null;
}
/** A width and a height in pixels, which are 1/96 of an inch. Each may be a fraction of a pixel. */
export declare class FloatSize {
	#private;
	/**
	 * Construct a {@link FloatSize} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: FloatSizeOptions);
	/** The width. */
	get width(): number;
	set width(value: number);
	/** The height. */
	get height(): number;
	set height(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link FloatSize}. */
export interface FloatSizeOptions {
	/** The width. */
	width: number;
	/** The height. */
	height: number;
}
/**
 * A width and a height in pixels, which are 1/96 of an inch. Each may be a fraction of a pixel. Either or both may be
 * given. A dimension which is `null` isn't given. By default, neither is given.
 */
export declare class MaybeFloatSize {
	#private;
	/**
	 * Construct a {@link MaybeFloatSize} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: MaybeFloatSizeOptions);
	/** The width, if given. */
	get width(): number | null;
	set width(value: number | null);
	/** The height, if given. */
	get height(): number | null;
	set height(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MaybeFloatSize}. A field which isn't given has its default. */
export interface MaybeFloatSizeOptions {
	/** The width, if given. */
	width?: number | null;
	/** The height, if given. */
	height?: number | null;
}
/**
 * Configure the margins of the graph. Sizes are in pixels (1/96th of an inch). Each margin is the space beyond what
 * lies on its side of the plot's area: the tick labels and titles of the axes, the titles of the annotations, the
 * figure's title (above) and the side panel (to the right). The space these take is estimated from their texts, for the
 * widest labels Plotly may draw. If an estimate falls short and something is clipped, increase that side's margin.
 */
export declare class MarginsConfiguration {
	#private;
	/**
	 * Construct a {@link MarginsConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: MarginsConfigurationOptions);
	/** The left margin. */
	get left(): number;
	set left(value: number);
	/** The bottom margin. */
	get bottom(): number;
	set bottom(value: number);
	/** The right margin. */
	get right(): number;
	set right(value: number);
	/** The top margin. */
	get top(): number;
	set top(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MarginsConfiguration}. A field which isn't given has its default. */
export interface MarginsConfigurationOptions {
	/** The left margin. */
	left?: number;
	/** The bottom margin. */
	bottom?: number;
	/** The right margin. */
	right?: number;
	/** The top margin. */
	top?: number;
}
/**
 * Configure the font of some text of the graph: its `size` in pixels (1/96th of an inch), and whether it `is_bold` and
 * whether it `is_italic`. Every text is written in the figure's `font_family` (see {@link FigureConfiguration}). Its
 * width is measured in the face it is drawn in. Each field holding a font has its own default `size`. By default the
 * titles (of the figure, the axes, the legends and the annotations) and the labels of points are bold, and the tick
 * labels, the names of entries and the entries of legends are not.
 */
export declare class FontConfiguration {
	#private;
	/** Whether the text is bold. */
	is_bold: boolean;
	/** Whether the text is italic. */
	is_italic: boolean;
	/**
	 * Construct a {@link FontConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: FontConfigurationOptions);
	/** The size of the text, in pixels. */
	get size(): number;
	set size(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link FontConfiguration}. A field which isn't given has its default. */
export interface FontConfigurationOptions {
	/** The size of the text, in pixels. */
	size?: number;
	/** Whether the text is bold. */
	is_bold?: boolean;
	/** Whether the text is italic. */
	is_italic?: boolean;
}
/**
 * A font face which a figure bundles, so its texts look the same on every machine. The `family` is the name the
 * figure's `font_family` uses for it. The `url` is where the font file is: an `http:` or an `https:` URL. The
 * `integrity` is a Subresource Integrity hash of the file (e.g. `sha384-...`, with a `sha256`, `sha384` or `sha512`
 * digest in base64).
 *
 * The file holds one face of the family: whether it `is_bold` and whether it `is_italic`, as in a {@link
 * FontConfiguration}. A family with several faces is bundled as one font per face, all with the same `family`. Bundling
 * the same face of a family (ignoring the case of its name) from two different URLs is an error. The figure loads only
 * the faces its texts use. A text in a face which the figure doesn't bundle is drawn in a face which the browser
 * synthesizes from the nearest bundled face.
 */
export declare class BundledFont {
	/** The name of the font's family. */
	family: string;
	/** The URL of the font file. */
	url: string;
	/** The Subresource Integrity hash of the font file. */
	integrity: string;
	/** Whether the face is bold. */
	is_bold: boolean;
	/** Whether the face is italic. */
	is_italic: boolean;
	/**
	 * Construct a {@link BundledFont} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: BundledFontOptions);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BundledFont}. A field which isn't given has its default. */
export interface BundledFontOptions {
	/** The name of the font's family. */
	family: string;
	/** The URL of the font file. */
	url: string;
	/** The Subresource Integrity hash of the font file. */
	integrity: string;
	/** Whether the face is bold. */
	is_bold?: boolean;
	/** Whether the face is italic. */
	is_italic?: boolean;
}
/**
 * Generic configuration that applies to the whole figure. Each complete {@link AbstractGraphConfiguration} contains a
 * `figure` field of this type.
 *
 * The optional `width` and `height` of the `size` are in pixels, that is, 1/96 of an inch. The `margins` are specified
 * in the same units.
 *
 * Instead of the figure's size, you can specify the size of its data area, by the `width` and `height` of the
 * `data_size` (see {@link GraphSizes}). The figure's size is then whatever holds this data area, beside the margins,
 * annotations and dendrograms. This gives graphs whose margins, legends or annotations differ data areas of the same
 * size, so they can be compared on the same page. Specifying both the `size` and the `data_size` of the same dimension
 * is an error.
 *
 * You can also manually change the `background_color` (inside the graph's area) and `paper_color` (outside the graph's
 * area, that is, the margins).
 *
 * The `title_font` is the font of the figure's title (if the graph's data has one). The title may have several lines,
 * joined by `<br>`, and the top margin grows to hold them.
 *
 * All the figure's texts, hover labels included, are in the `font_family`. This is a CSS font-family list:
 * comma-separated names, each quoted or a sequence of plain words, or a generic family such as `sans-serif`. The
 * browser draws each text in the first of these it has. The layout is measured in that same font, so it fits whatever
 * font is drawn. The default list prefers fonts with Arial's metrics, which most machines have, so the figure looks
 * about the same everywhere. For an identical look, the figure can bundle its `fonts` (see {@link BundledFont}), and
 * name their families in the `font_family`.
 *
 * The legends and color scales of a graph (see {@link LegendConfiguration}) are in a side panel to the right of the
 * plot. The panel is placed in columns, each as wide as its widest legend, and the right margin is the panel's width
 * plus the `margins.right`. The `legends_gap` (in pixels) separates the plot from the panel, the columns from each
 * other, and the legends of a column from each other. Widths are in pixels, but heights are fractions of the plot's
 * height, so the legends follow the plot's height when an interactive graph is resized. When the height isn't
 * specified, the fractions are computed for Plotly's default height (450 pixels).
 *
 * A legend taller than the plot is split into adjacent columns, from left to right. Each column but the last is as tall
 * as the plot, and only the first column has the legend's title. Other legends and color scales may be placed below the
 * last column. The split is computed for the graph's height, so an interactive graph shown shorter scrolls the entries
 * of each column.
 *
 * A size too small for the graph's content is an error. The net data area (see {@link GraphSizes}) must be at least the
 * `minimal_net_data_size`, and a side of a heatmap must not have more than its `max_entries_per_pixel`. A scatter graph
 * with the `same_scale` and explicit ranges on both axes draws its data in a part of the net data area, whose sides
 * have the ratio of the axes' spans. This part must also be at least the `minimal_net_data_size`. A size which isn't
 * specified is Plotly's default size (700 by 450 pixels), grown if needed to fit.
 */
export declare class FigureConfiguration {
	#private;
	/** The color of the area behind the graph itself. */
	background_color: string;
	/** The color of the area around the graph. */
	paper_color: string;
	/** The CSS font-family list of all the figure's texts. */
	font_family: string;
	/**
	 * Construct a {@link FigureConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: FigureConfigurationOptions);
	/** The margins around the graph. */
	get margins(): MarginsConfiguration;
	set margins(value: MarginsConfigurationInput);
	/** The size of the figure in pixels (either dimension may be `null`). */
	get size(): MaybePixelSize;
	set size(value: MaybePixelSizeInput);
	/**
	 * The size of the data area in pixels, from which the figure's size is derived (either dimension may be `null`).
	 */
	get data_size(): MaybePixelSize;
	set data_size(value: MaybePixelSizeInput);
	/** The least size of the net data area in pixels. */
	get minimal_net_data_size(): PixelSize;
	set minimal_net_data_size(value: PixelSizeInput);
	/** The font of the figure's title. */
	get title_font(): FontConfiguration;
	set title_font(value: FontConfigurationInput);
	/**
	 * The gap in pixels between the graph and the side panel of legends, between its columns, and between the legends
	 * of a column.
	 */
	get legends_gap(): number;
	set legends_gap(value: number);
	/** The fonts the figure bundles, a {@link BundledFont} each. */
	get fonts(): BundledFont[];
	set fonts(value: readonly BundledFontInput[]);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link FigureConfiguration}. A field which isn't given has its default. */
export interface FigureConfigurationOptions {
	/** The margins around the graph. */
	margins?: MarginsConfigurationInput;
	/** The size of the figure in pixels (either dimension may be `null`). */
	size?: MaybePixelSizeInput;
	/**
	 * The size of the data area in pixels, from which the figure's size is derived (either dimension may be `null`).
	 */
	data_size?: MaybePixelSizeInput;
	/** The least size of the net data area in pixels. */
	minimal_net_data_size?: PixelSizeInput;
	/** The color of the area behind the graph itself. */
	background_color?: string;
	/** The color of the area around the graph. */
	paper_color?: string;
	/** The font of the figure's title. */
	title_font?: FontConfigurationInput;
	/**
	 * The gap in pixels between the graph and the side panel of legends, between its columns, and between the legends
	 * of a column.
	 */
	legends_gap?: number;
	/** The CSS font-family list of all the figure's texts. */
	font_family?: string;
	/** The fonts the figure bundles, a {@link BundledFont} each. */
	fonts?: readonly BundledFontInput[];
}
/**
 * The orientation of the values axis in a distribution(s) or bars graph:
 *
 *   - `HorizontalValues` shows the values in the horizontal (X) axis.
 *   - `VerticalValues` shows the values in the vertical (Y) axis.
 *
 * The default depends on the graph (see its configuration).
 */
export type ValuesOrientation = "HorizontalValues" | "VerticalValues";
/**
 * Supported bases for taking the log of values (when log scaling is enabled):
 *
 *   - `Log10Base` converts values to their log (base 10). The ticks show the real values (such as 1, 10, 100 or 1, 2,
 *     5, 10), using SI suffixes (such as 10k or 1M). Plotly picks the ticks, so they adapt to the size of the graph and
 *     to zooming.
 *   - `Log2Base` converts values to their log (base 2). The ticks show the log values, with a subscript 2 prefix.
 *
 * Stacking can't be combined with a log scale.
 */
export type LogBase = "Log10Base" | "Log2Base";
/**
 * How to map data values to the range they are shown in. This is the numeric half of an {@link AxisConfiguration}, and
 * is also what colors and sizes are mapped through, since neither of these is a drawn axis.
 *
 * Everything is optional; by default, the `minimum` and `maximum` are computed automatically from the data. Entities
 * hidden by a mask (see {@link VectorEntitiesData}) still take part in this computation, so hiding some of them does
 * not move the range. Set `include_hidden` to `false` to compute the range from the shown entities only.
 *
 * If `log_base` is specified, then the `log_regularization` is added to the value to avoid zero values, and the values
 * are shown according to the {@link LogBase}. Otherwise, `log_regularization` must be 0.
 *
 * If `percent` is set, then the values are multiplied by 100 and a `%` suffix is added to the tick labels.
 *
 * If `ticks_digits` is set, the tick labels show that many digits after the decimal point (e.g., `0.100` with 3
 * digits). On a linear scale, this applies to every tick. On a `Log10Base` scale, it applies only to the powers of 10
 * from 0.001 to 1000 (as far as the digits can show them). The digits between them, and the smaller and larger powers
 * (shown with SI prefixes, e.g. `10k`), are labeled as usual. On a `Log2Base` scale, it applies to the exponents the
 * ticks show (e.g., an exponent of `-3.0` with 1 digit). It can't be used for sizes.
 *
 * The minimum/maximum, data values, color palette values etc. are all in the original scale. That is, you should be
 * able to control log scale and/or percent scaling without changing anything else.
 */
export declare class ScaleConfiguration {
	#private;
	/** Whether entities hidden by a mask still take part in the automatic range. */
	include_hidden: boolean;
	/** Scale the values by a logarithm of this base. */
	log_base: LogBase | null;
	/** Show the values as percents. */
	percent: boolean;
	/**
	 * Construct a {@link ScaleConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: ScaleConfigurationOptions);
	/** The minimal value shown. */
	get minimum(): number | null;
	set minimum(value: number | null);
	/** The maximal value shown. */
	get maximum(): number | null;
	set maximum(value: number | null);
	/** Added to the values before taking their logarithm. */
	get log_regularization(): number;
	set log_regularization(value: number);
	/**
	 * The digits after the decimal point of the tick labels (on a log10 scale, only of its powers of 10; on a log2
	 * scale, of the exponents).
	 */
	get ticks_digits(): number | null;
	set ticks_digits(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ScaleConfiguration}. A field which isn't given has its default. */
export interface ScaleConfigurationOptions {
	/** The minimal value shown. */
	minimum?: number | null;
	/** The maximal value shown. */
	maximum?: number | null;
	/** Whether entities hidden by a mask still take part in the automatic range. */
	include_hidden?: boolean;
	/** Scale the values by a logarithm of this base. */
	log_base?: LogBase | null;
	/** Added to the values before taking their logarithm. */
	log_regularization?: number;
	/** Show the values as percents. */
	percent?: boolean;
	/**
	 * The digits after the decimal point of the tick labels (on a log10 scale, only of its powers of 10; on a log2
	 * scale, of the exponents).
	 */
	ticks_digits?: number | null;
}
/**
 * Where the line of an axis is drawn, with its ticks and their labels, across the other axis:
 *
 *   - `EdgePosition` draws no line. The ticks and labels are at the edge of the plot.
 *   - `MinimumPosition` draws it at the minimum of the other axis' values.
 *   - `ZeroPosition` draws it at the other axis' 0, which is forced into its range. If 0 can't be shown (a log axis, or
 *     an explicit range which excludes it), it is drawn at the minimum of the other axis' values.
 *   - `ValuePosition` draws it at the `position_value` of the other axis, which must be in its range.
 */
export type AxisPosition = "EdgePosition" | "MinimumPosition" | "ZeroPosition" | "ValuePosition";
/**
 * Generic configuration for a drawn graph axis. The `scale` says how the values are mapped to the range they are shown
 * in (see {@link ScaleConfiguration}); the rest says how the axis is drawn.
 *
 * The plot spans the range of the values, after the `minimum` and `maximum` of the `scale` are applied. The axes of
 * points, line and lines graphs pad this range at each end by the radius of their largest marker, in pixels. So every
 * marker is inside the plot, where its hover shows. The padding doesn't move the line of the other axis (see {@link
 * AxisPosition}). The lines of the axes and the grid lines run through the padding.
 *
 * The `position` is where the line of the axis is drawn, with its ticks and their labels, across the other axis (see
 * {@link AxisPosition}); the `position_value` is given only with `ValuePosition`, in the other axis' values. The title
 * of a positioned axis stays at the edge of the plot. Only the axes of points, line and lines graphs are positioned, at
 * the minimum of the other axis by default, and the bar axis of bars graphs, at zero by default. Each graph
 * configuration says whether its axes are positioned. A field of an axis which the graph doesn't draw (e.g., the
 * `position` of an axis which isn't positioned, or the `ticks_font` if the `show_ticks` isn't set) has no effect, and
 * specifying it is an error.
 *
 * The `show_ticks` and the `show_grid` (the lines across the plot at the ticks) can be disabled, for a cleaner (though
 * less informative) graph appearance. By default the grid lines are shown in `lightgrey`. The `ticks_angle` rotates the
 * tick labels and is measured relative to the axis (between -90 and 90): 0 keeps the text parallel to the axis and 90
 * or -90 stands it perpendicular, positive being clockwise. By default (`null`) the labels are horizontal, which is the
 * readable orientation for numbers regardless of the axis direction. The titles of the annotations next to the tick
 * labels (in a bars graph) follow a set `ticks_angle`. By default, a title below an annotation stands up, so the titles
 * of neighbouring annotations don't overlap.
 *
 * The `ticks_font` is the font of the tick labels. A small digit between the powers of 10 of a log scale is 3/4 of its
 * size.
 *
 * If `title` is specified, it will be shown next to the axis, in the `title_font`. However, in some cases the correct
 * title depends on the data set, so you can override this in the data.
 */
export declare class AxisConfiguration {
	#private;
	/** Where the line of the axis is drawn, across the other axis. */
	position: AxisPosition;
	/** Show the tick labels. */
	show_ticks: boolean;
	/** Show the grid lines. */
	show_grid: boolean;
	/** The color of the grid lines. */
	grid_color: string;
	/** The title of the axis. */
	title: string | null;
	/**
	 * Construct an {@link AxisConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: AxisConfigurationOptions);
	/** How to scale the values shown in the axis. */
	get scale(): ScaleConfiguration;
	set scale(value: ScaleConfigurationInput);
	/** The value of the other axis where the line of the axis is drawn, for a `ValuePosition`. */
	get position_value(): number | null;
	set position_value(value: number | null);
	/** Rotate the tick labels by this angle, in degrees. */
	get ticks_angle(): number | null;
	set ticks_angle(value: number | null);
	/** The font of the tick labels. */
	get ticks_font(): FontConfiguration;
	set ticks_font(value: FontConfigurationInput);
	/** The font of the title. */
	get title_font(): FontConfiguration;
	set title_font(value: FontConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link AxisConfiguration}. A field which isn't given has its default. */
export interface AxisConfigurationOptions {
	/** How to scale the values shown in the axis. */
	scale?: ScaleConfigurationInput;
	/** Where the line of the axis is drawn, across the other axis. */
	position?: AxisPosition;
	/** The value of the other axis where the line of the axis is drawn, for a `ValuePosition`. */
	position_value?: number | null;
	/** Show the tick labels. */
	show_ticks?: boolean;
	/** Rotate the tick labels by this angle, in degrees. */
	ticks_angle?: number | null;
	/** The font of the tick labels. */
	ticks_font?: FontConfigurationInput;
	/** Show the grid lines. */
	show_grid?: boolean;
	/** The color of the grid lines. */
	grid_color?: string;
	/** The title of the axis. */
	title?: string | null;
	/** The font of the title. */
	title_font?: FontConfigurationInput;
}
/**
 * Styles of drawing a line:
 *
 *   - `SolidLine` draws a solid line (the default).
 *   - `DashLine` draws a dashed line.
 *   - `DotLine` draws a dotted line.
 *   - `DashDotLine` draws a dash-dotted line.
 */
export type LineStyle = "SolidLine" | "DashLine" | "DotLine" | "DashDotLine";
/**
 * Configure a line in a graph.
 *
 * If `style` is `null` no line is drawn. If `is_filled` then the region defined by the line (below it in a lines graph)
 * is filled. A line with no style and no fill is not drawn but can still be used to define a region (e.g., for a {@link
 * BandsConfiguration}).
 *
 * By default, the `color` is chosen automatically.
 */
export declare class LineConfiguration {
	#private;
	/** The style of the line, or `null` not to show it at all. */
	style: LineStyle | null;
	/** Fill the area below (or to the left of) the line. */
	is_filled: boolean;
	/** The color of the line. */
	color: string | null;
	/**
	 * Construct a {@link LineConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LineConfigurationOptions);
	/** The width of the line in pixels. */
	get width(): number | null;
	set width(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LineConfiguration}. A field which isn't given has its default. */
export interface LineConfigurationOptions {
	/** The width of the line in pixels. */
	width?: number | null;
	/** The style of the line, or `null` not to show it at all. */
	style?: LineStyle | null;
	/** Fill the area below (or to the left of) the line. */
	is_filled?: boolean;
	/** The color of the line. */
	color?: string | null;
}
/**
 * Configure a region of the graph defined by some band of values.
 *
 * The `offset` specifies the band's defining line position. We allow up to three bands in a complete {@link
 * BandsConfiguration}. A band exists only if its `offset` is specified, in which case the `line` specifies how to
 * render its defining line. The low and high bands are defined the region below and above their defining line's
 * `offset`. If both are defined, the middle band `offset` defines the center line of the band; the band can still be
 * filled even if this offset is not specified.
 */
export declare class BandConfiguration {
	#private;
	/**
	 * Construct a {@link BandConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BandConfigurationOptions);
	/** The offset of the band, or `null` not to show it at all. */
	get offset(): number | null;
	set offset(value: number | null);
	/** How to draw the boundary line of the band. */
	get line(): LineConfiguration;
	set line(value: LineConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BandConfiguration}. A field which isn't given has its default. */
export interface BandConfigurationOptions {
	/** The offset of the band, or `null` not to show it at all. */
	offset?: number | null;
	/** How to draw the boundary line of the band. */
	line?: LineConfigurationInput;
}
/**
 * Configure the partition of the graph up to three band regions. The `low` and `high` bands are for the "outer" regions
 * (so their lines are at their border, dotted and dashed by default) and the `middle` band is for the "inner" region
 * between them (so its line is inside it, solid by default).
 */
export declare class BandsConfiguration {
	#private;
	/**
	 * Construct a {@link BandsConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BandsConfigurationOptions);
	/** The band separating the low region. */
	get low(): BandConfiguration;
	set low(value: BandConfigurationInput);
	/** The band in the middle region. */
	get middle(): BandConfiguration;
	set middle(value: BandConfigurationInput);
	/** The band separating the high region. */
	get high(): BandConfiguration;
	set high(value: BandConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BandsConfiguration}. A field which isn't given has its default. */
export interface BandsConfigurationOptions {
	/** The band separating the low region. */
	low?: BandConfigurationInput;
	/** The band in the middle region. */
	middle?: BandConfigurationInput;
	/** The band separating the high region. */
	high?: BandConfigurationInput;
}
/** Specify data for bands. */
export declare class BandsData {
	#private;
	/**
	 * Construct a {@link BandsData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BandsDataOptions);
	/** The offset of the band separating the low region. */
	get low_offset(): number | null;
	set low_offset(value: number | null);
	/** The offset of the band in the middle region. */
	get middle_offset(): number | null;
	set middle_offset(value: number | null);
	/** The offset of the band separating the high region. */
	get high_offset(): number | null;
	set high_offset(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BandsData}. A field which isn't given has its default. */
export interface BandsDataOptions {
	/** The offset of the band separating the low region. */
	low_offset?: number | null;
	/** The offset of the band in the middle region. */
	middle_offset?: number | null;
	/** The offset of the band separating the high region. */
	high_offset?: number | null;
}
/**
 * How to map colors data to colors (see {@link ColorsConfiguration}): {@link AutomaticColors}, a {@link NumericPalette}
 * (a {@link NamedPalette} or a {@link ContinuousPalette}), a {@link CategoricalPalette} or a {@link
 * ComputedCategoricalPalette}.
 */
export type Palette = AutomaticColors | NumericPalette | CategoricalPalette | ComputedCategoricalPalette;
/** A color scale for numeric values: a {@link NamedPalette} or a {@link ContinuousPalette}. */
export type NumericPalette = NamedPalette | ContinuousPalette;
/**
 * The `palette` of a {@link ColorsConfiguration} specifying that string color values are categories (rather than
 * explicit color names), to be shown as separate series whose colors are picked automatically (the same way colors are
 * picked for any other series). This is the only way to have separate auto-colored series without specifying the colors
 * at all. An entity whose value is empty is drawn in the `empty_color`. The empty value takes none of the automatic
 * colors. The legend has no entry for it.
 */
export declare class AutomaticColors {
	/** Identifies this member of {@link Palette}. */
	readonly kind = "AutomaticColors";
	/**
	 * The color of the entities whose value is empty. The default `grey` is none of the automatic colors. If it is
	 * `null`, the value of a shown entity can't be empty.
	 */
	empty_color: string | null;
	/**
	 * Construct an {@link AutomaticColors} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: AutomaticColorsOptions);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link AutomaticColors}. A field which isn't given has its default. */
export interface AutomaticColorsOptions {
	/**
	 * The color of the entities whose value is empty. The default `grey` is none of the automatic colors. If it is
	 * `null`, the value of a shown entity can't be empty.
	 */
	empty_color?: string | null;
}
/**
 * A named color scale. The builtin color scales are from [Plotly](https://plotly.com/python/builtin-colorscales/), both
 * linear: `Blackbody`, `Bluered`, `Blues`, `Cividis`, `Earth`, `Electric`, `Greens`, `Greys`, `Hot`, `Jet`, `Picnic`,
 * `Portland`, `Rainbow`, `RdBu`, `Reds`, `Viridis`, `YlGnBu`, `YlOrRd` and cyclical: `Twilight`, `IceFire`, `Edge`,
 * `Phase`, `HSV`, `mrybm`, `mygbm`. In addition, `BuWtRd` is useful for showing +/- diff values and `WtYlOrRdDm` is
 * useful for showing absolute values.
 *
 * A `_r` suffix specifies reversing the order of the scale.
 *
 * You can also append a final `_z:<value_fraction>:<color_fraction>` suffix to the name. This will map values in the
 * bottom 0..`value_fraction` of the range to white, and map the rest of the values to the top `color_fraction`..1 range
 * of the scale. For example, `Blues_z:0.3:0.2` will color the bottom 30% of the values in white, and color the top 70%
 * of the values to the top 80% of the `Blues` scale.
 *
 * A `_c:<value_fraction>:<color_fraction>` works similarly to the `_z` suffix, except that the fractions are centered
 * on 0.5 (the middle) of the values and color ranges. This is meant to be applied when the values range is +/-Diff, and
 * the scale has white in the middle. For example `RdBu_c:0.3:0.2` will color the 30% of the values near the 0 middle in
 * white, and color the rest of the values using the top and bottom 40% of the `RdBu` scale.
 *
 * An `_o:<value_fraction>:<color>` suffix maps the scale to the range 0..`1-value_fraction`, and all the values above
 * this to the `color`, to denote overflow (too high) values. For example, `Blues_o:0.01:magenta` will color all the
 * values in the bottom 99% of the values range to `Blues`, and the top 1% of the range to magenta. A `_u` suffix works
 * similarly but applies to the bottom range of the values.
 *
 * You can combine multiple suffixes together, for example `Reds_z:0.2:0.2_o:0.01:magenta` or
 * `RdBu_r_c:0.2:0.2_o:0.01:magenta_u:0.01:darkgreen`.
 *
 * The suffixes use `1e-6` as a color difference "too small to matter". Don't use fractions this small in them.
 */
export declare class NamedPalette {
	/** Identifies this member of {@link NumericPalette}. */
	readonly kind = "NamedPalette";
	/** The name of the color scale, with its suffixes (if any). */
	name: string;
	/**
	 * Construct a {@link NamedPalette} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: NamedPaletteOptions);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link NamedPalette}. */
export interface NamedPaletteOptions {
	/** The name of the color scale, with its suffixes (if any). */
	name: string;
}
/**
 * A continuous palette, mapping numeric values to colors. The values must be in non-decreasing order, and the overall
 * range of values must not be empty.
 */
export declare class ContinuousPalette {
	#private;
	/** Identifies this member of {@link NumericPalette}. */
	readonly kind = "ContinuousPalette";
	/** The color of each value. */
	colors: string[];
	/**
	 * Construct a {@link ContinuousPalette} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: ContinuousPaletteOptions);
	/** The values, in non-decreasing order. */
	get values(): NumberArray;
	set values(value: NumbersInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ContinuousPalette}. */
export interface ContinuousPaletteOptions {
	/** The values, in non-decreasing order. */
	values: NumbersInput;
	/** The color of each value. */
	colors: string[];
}
/**
 * A categorical palette, mapping string values (categories) to colors. An entity whose value is empty is drawn in the
 * color of the empty category, so the palette needs one if a shown entity has the empty value. The legend lists the
 * categories in the order of the palette, except the empty one, which has no entry in it.
 */
export declare class CategoricalPalette {
	/** Identifies this member of {@link Palette}. */
	readonly kind = "CategoricalPalette";
	/** The categories, in the order of the legend. */
	categories: string[];
	/** The color of each category. */
	colors: string[];
	/**
	 * Construct a {@link CategoricalPalette} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: CategoricalPaletteOptions);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link CategoricalPalette}. */
export interface CategoricalPaletteOptions {
	/** The categories, in the order of the legend. */
	categories: string[];
	/** The color of each category. */
	colors: string[];
}
/**
 * A categorical palette whose colors are taken from a color scale when the graph is drawn. Each of the (unique)
 * non-empty categories, sorted by their UTF-16 code units, gets the color of the `palette` at `index / n`, where
 * `index` (from 1) is its place among the `n` of them, so the colors of a cyclical scale (such as the default `HSV`)
 * don't repeat. The empty category takes none of these colors. If it is one of the categories, it gets the
 * `empty_color`, after the others. The result is drawn as the {@link CategoricalPalette} of the categories in this
 * order, and their colors.
 */
export declare class ComputedCategoricalPalette {
	#private;
	/** Identifies this member of {@link Palette}. */
	readonly kind = "ComputedCategoricalPalette";
	/** The categories, in any order, possibly repeated. */
	categories: string[];
	/** The color of the empty category. If it is `null`, the categories can't include the empty one. */
	empty_color: string | null;
	/**
	 * Construct a {@link ComputedCategoricalPalette} from its fields. Each field is checked (and converted) as when it
	 * is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: ComputedCategoricalPaletteOptions);
	/** The color scale the colors are taken from. */
	get palette(): NumericPalette;
	set palette(value: NumericPaletteInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ComputedCategoricalPalette}. A field which isn't given has its default. */
export interface ComputedCategoricalPaletteOptions {
	/** The categories, in any order, possibly repeated. */
	categories: string[];
	/** The color scale the colors are taken from. */
	palette?: NumericPaletteInput;
	/** The color of the empty category. If it is `null`, the categories can't include the empty one. */
	empty_color?: string | null;
}
/**
 * Configure the legend (or color scale) of something shown in a graph. It is shown only if `show` is set. The other
 * fields control its place in the side panel to the right of the graph and its text, and can only be specified (or
 * changed from their defaults) if `show` is set.
 *
 * The `width` is in pixels. By default it is computed from the legend's content. The `height` is a fraction of the
 * plot's height. A legend with a specified `height` isn't split into columns (see {@link FigureConfiguration}), so
 * Plotly scrolls the entries that don't fit. The `column` is the index of the side panel's column the legend is placed
 * in, where 1 is the column next to the plot. A legend split into columns takes this column and the ones after it. By
 * default the legends are packed into columns automatically.
 *
 * The legends of a column are placed from the top by their `order`. By default this is 1 for a categorical legend, 2
 * for a color scale and 3 for a legend of sizes, and legends of the same `order` keep the order of the graph's parts.
 * For example, an `order` of 0 places a legend at the top of its column, and 1.5 between the categorical legends and
 * the color scales.
 *
 * The `font` is the font of the legend's entries (or of the color scale's tick labels), and the `title_font` is the
 * font of its title. A small digit between the powers of 10 of a log color scale is 3/4 of the `font`'s size.
 */
export declare class LegendConfiguration {
	#private;
	/** Show the legend. */
	show: boolean;
	/**
	 * Construct a {@link LegendConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LegendConfigurationOptions);
	/** The width of the legend in pixels (computed from its content by default). */
	get width(): number | null;
	set width(value: number | null);
	/** The height of the legend as a fraction of the plot's height. */
	get height(): number | null;
	set height(value: number | null);
	/** The (1-based) column of the side panel the legend is in. */
	get column(): number | null;
	set column(value: number | null);
	/** The order of the legend in its column. */
	get order(): number | null;
	set order(value: number | null);
	/** The font of the entries (or of the tick labels of a color scale). */
	get font(): FontConfiguration;
	set font(value: FontConfigurationInput);
	/** The font of the title. */
	get title_font(): FontConfiguration;
	set title_font(value: FontConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LegendConfiguration}. A field which isn't given has its default. */
export interface LegendConfigurationOptions {
	/** Show the legend. */
	show?: boolean;
	/** The width of the legend in pixels (computed from its content by default). */
	width?: number | null;
	/** The height of the legend as a fraction of the plot's height. */
	height?: number | null;
	/** The (1-based) column of the side panel the legend is in. */
	column?: number | null;
	/** The order of the legend in its column. */
	order?: number | null;
	/** The font of the entries (or of the tick labels of a color scale). */
	font?: FontConfigurationInput;
	/** The font of the title. */
	title_font?: FontConfigurationInput;
}
/**
 * Configure how to map sizes data to a size in pixels (1/96th of an inch). If `fixed` is specified, it is the size to
 * be used, the `scale` and `legend` must be left at their defaults, the `smallest` and `span` are not used, and no
 * sizes data may be specified. Otherwise, sizes data must be specified. The `scale` maps the sizes data: values at most
 * its `minimum` (or the minimal value) are mapped to the `smallest` size in pixels, values at least its `maximum` (or
 * the maximal value) are mapped to a size with an additional `span` in pixels, and if `log_base` is set the log of the
 * values (plus the `log_regularization`) is used instead. The `percent` and `ticks_digits` of the `scale` do not apply
 * to sizes and must be left unset.
 *
 * If the `legend` is shown, it is to the side of the graph and shows some sizes and the values they stand for (it
 * requires sizes data, so it can't be combined with `fixed`). The entries are chosen automatically. The legend takes
 * its place in the side panel (see {@link FigureConfiguration}). It is a Plotly legend, which can only draw a point up
 * to 21 pixels, a border up to 10 pixels, and an edge up to 10 pixels; larger sizes are drawn at these limits (with the
 * right labels).
 *
 * If `title` is specified, it will be used when showing the legend. However, in some cases the correct title depends on
 * the data set, so you can override this in the data.
 */
export declare class SizesConfiguration {
	#private;
	/** The title to use when showing the legend. */
	title: string | null;
	/**
	 * Construct a {@link SizesConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SizesConfigurationOptions);
	/** Use this fixed size for everything, instead of scaling the data. */
	get fixed(): number | null;
	set fixed(value: number | null);
	/** How to scale the data values. */
	get scale(): ScaleConfiguration;
	set scale(value: ScaleConfigurationInput);
	/** The size of the smallest data value. */
	get smallest(): number;
	set smallest(value: number);
	/** Added to the `smallest` size for the largest data value. */
	get span(): number;
	set span(value: number);
	/** The legend of the sizes. */
	get legend(): LegendConfiguration;
	set legend(value: LegendConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SizesConfiguration}. A field which isn't given has its default. */
export interface SizesConfigurationOptions {
	/** Use this fixed size for everything, instead of scaling the data. */
	fixed?: number | null;
	/** How to scale the data values. */
	scale?: ScaleConfigurationInput;
	/** The size of the smallest data value. */
	smallest?: number;
	/** Added to the `smallest` size for the largest data value. */
	span?: number;
	/** The legend of the sizes. */
	legend?: LegendConfigurationInput;
	/** The title to use when showing the legend. */
	title?: string | null;
}
/**
 * Configure how to color some data. Supported combinations of configuration and data are:
 *
 * | `fixed` | `palette` | colors data | `scale` | `legend.show` | Behavior |
 * |:--- |:--- |:--- |:--- |:--- |:--- |
 * | color name | `null` | `null` | Restricted(S) | `false` | Named fixed (1) |
 * | `null` | `null` | `null` | Restricted(S) | `false` | Auto fixed (2) |
 * | `null` | `null` | str[] | Restricted(S) | `false` | Named data (3) |
 * | `null` | `null` | num[] | Any | Any | Auto scale (4) |
 * | `null` | {@link NamedPalette} | num[] | Any | Any | Named scale (5) |
 * | `null` | {@link ContinuousPalette} | num[] | Any | Any | Manual scale (6) |
 * | `null` | {@link CategoricalPalette} | str[] | Restricted(S) | Any | Categorical (7) |
 * | `null` | {@link ComputedCategoricalPalette} | str[] | Restricted(S) | Any | Categorical (7) |
 * | `null` | {@link AutomaticColors} | str[] | Restricted(S) | Any | Automatic (8) |
 * | `null` | Numeric(P) | `by_density` | Any | Any | By density (9) |
 *
 * Any other combination of configuration is not allowed.
 *
 * **Restricted Scale:** The `scale` can't specify `log_base`, `percent`, `minimum`, `maximum` as they make no sense in
 * this case.
 *
 * **Numeric Palette:** The `palette` is `null`, a {@link NamedPalette} or a {@link ContinuousPalette}.
 *
 * **Named fixed (1):** All the data entities will be given the same `fixed` color.
 *
 * **Auto fixed (2):** All the data entities will be given the same color, chosen automatically by Plotly.
 *
 * **Named data (3):** The colors data contains explicit color names. Each name of a shown entity must be a valid color,
 * so it can't be empty.
 *
 * **Auto scale (4):** The colors data (transformed by the `scale`) will be shown in a color scale chosen by Plotly.
 *
 * **Named scale (5):** The colors data (transformed by the `scale`) will be shown using the named color scale (see
 * {@link NamedPalette}).
 *
 * **Manual scale (6):** The colors data (transformed by the `scale`) will be shown using the specified palette (whose
 * values will also be transformed by the `scale`). The values must be in non-decreasing order, and the overall range of
 * values must not be empty.
 *
 * **Categorical (7):** The colors data contains categories of the categorical palette (a {@link
 * ComputedCategoricalPalette} is first turned into its {@link CategoricalPalette}). Each value of a shown entity must
 * be a category of the palette. An entity whose value is empty is drawn in the color of the palette's empty category.
 * The legend has no entry for the empty value.
 *
 * **Automatic (8):** The colors data contains categories, whose colors are picked automatically (see {@link
 * AutomaticColors}). An entity whose value is empty is drawn in the `empty_color` of the {@link AutomaticColors}, which
 * is `grey` by default. The empty value takes none of the automatic colors. The legend has no entry for it. A `null`
 * `empty_color` rejects an empty value of a shown entity.
 *
 * **By density (9):** The `by_density` is `true`, and no colors data is given. The colors data is the density of the
 * shown points around each of them, as drawn (so along a log axis, of the logs). It is divided by the largest density,
 * so it is in (0, 1], and the densest point has 1. It is shown as numeric colors data. Only the points colors of a
 * {@link PointsGraph} can be by density.
 *
 * If the `legend` is shown, categorical colors (cases 7 and 8 above) will be shown in a legend; numerical colors will
 * be shown in a color scale. Either takes its place in the side panel (see {@link FigureConfiguration}). A color scale
 * is half the plot's height by default.
 *
 * A categorical legend has an entry per category of the shown entities, except the empty one, so it lists only what is
 * drawn. The legend of an annotation lists its entries in the order of the palette. A legend without entries isn't
 * shown at all.
 *
 * If `title` is specified, it will be used when showing the legend (whatever it is). However, in some cases the correct
 * title depends on the data set, so you can override this in the data.
 */
export declare class ColorsConfiguration {
	#private;
	/** Give all the entities this same color. */
	fixed: string | null;
	/** Color the points by their density, instead of by colors data. */
	by_density: boolean;
	/** The title to use when showing the legend. */
	title: string | null;
	/**
	 * Construct a {@link ColorsConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: ColorsConfigurationOptions);
	/** How to map the colors data to actual colors. */
	get palette(): Palette | null;
	set palette(value: PaletteInput | null);
	/** How to scale the (numeric) colors data. */
	get scale(): ScaleConfiguration;
	set scale(value: ScaleConfigurationInput);
	/** The legend (or color scale) of the colors. */
	get legend(): LegendConfiguration;
	set legend(value: LegendConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ColorsConfiguration}. A field which isn't given has its default. */
export interface ColorsConfigurationOptions {
	/** How to map the colors data to actual colors. */
	palette?: PaletteInput | null;
	/** Give all the entities this same color. */
	fixed?: string | null;
	/** Color the points by their density, instead of by colors data. */
	by_density?: boolean;
	/** How to scale the (numeric) colors data. */
	scale?: ScaleConfigurationInput;
	/** The legend (or color scale) of the colors. */
	legend?: LegendConfigurationInput;
	/** The title to use when showing the legend. */
	title?: string | null;
}
/**
 * If stacking elements, how to do so:
 *
 *   - `StackValues` just adds the raw values on top of each other. In a series bars graph, only the lowest series of
 *     each value axis may have negative values.
 *   - `StackFractions` normalizes the values so their sum is 1. This can be combined with setting the `percent` of the
 *     `scale` of the relevant {@link AxisConfiguration} to display percents.
 */
export type Stacking = "StackValues" | "StackFractions";
/**
 * A value per entity for one role of a graph (the X coordinates of points, their colors, the names of bars, ...), and
 * the title of these values (which becomes the axis title, the colors title, ...). A role that is not in use has no
 * `vector`. Whether string values are allowed depends on the role.
 */
export declare class VectorValuesData {
	#private;
	/** The title of the values. */
	title: string | null;
	/**
	 * Construct a {@link VectorValuesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: VectorValuesDataOptions);
	/** The values, one per entity; either numbers or strings, depending on the role. */
	get vector(): NumberArray | string[] | null;
	set vector(value: NumbersInput | readonly string[] | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link VectorValuesData}. A field which isn't given has its default. */
export interface VectorValuesDataOptions {
	/** The values, one per entity; either numbers or strings, depending on the role. */
	vector?: NumbersInput | readonly string[] | null;
	/** The title of the values. */
	title?: string | null;
}
/**
 * How to show each value as hover text: a {@link BaseHoverFormat}, or a {@link LogFormat}, which adds the exponent of
 * the value to one.
 */
export type HoverFormat = BaseHoverFormat | LogFormat;
/**
 * How to show each value as hover text, without its exponent: a {@link NumberFormat}, a {@link PercentFormat} or a
 * {@link ScientificFormat}.
 */
export type BaseHoverFormat = NumberFormat | PercentFormat | ScientificFormat;
/**
 * Show each value as a decimal number with these fields. Exactly one of `digits` and `sigdigits` must be given. A fixed
 * number of `digits` suits a linear scale, and `sigdigits` suits a log scale. If `separated`, the digits are grouped by
 * 3. The same holds for the other formats.
 */
export declare class NumberFormat {
	#private;
	/** Identifies this member of {@link BaseHoverFormat}. */
	readonly kind = "NumberFormat";
	/** Group the digits by 3, with a narrow no-break space. */
	separated: boolean;
	/**
	 * Construct a {@link NumberFormat} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: NumberFormatOptions);
	/** The number of digits after the decimal point, if fixed. */
	get digits(): number | null;
	set digits(value: number | null);
	/** The number of significant digits, if not fixed. */
	get sigdigits(): number | null;
	set sigdigits(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link NumberFormat}. A field which isn't given has its default. */
export interface NumberFormatOptions {
	/** The number of digits after the decimal point, if fixed. */
	digits?: number | null;
	/** The number of significant digits, if not fixed. */
	sigdigits?: number | null;
	/** Group the digits by 3, with a narrow no-break space. */
	separated?: boolean;
}
/**
 * Show each value (a fraction) as a percent with these fields (e.g., `25.0%` for `0.25` with 1 digit, or `0.123%` for
 * `0.00123` with 3 significant digits). This matches an axis whose `scale.percent` is set.
 */
export declare class PercentFormat {
	#private;
	/** Identifies this member of {@link BaseHoverFormat}. */
	readonly kind = "PercentFormat";
	/** Group the digits by 3, with a narrow no-break space. */
	separated: boolean;
	/**
	 * Construct a {@link PercentFormat} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: PercentFormatOptions);
	/** The number of digits after the decimal point, if fixed. */
	get digits(): number | null;
	set digits(value: number | null);
	/** The number of significant digits, if not fixed. */
	get sigdigits(): number | null;
	set sigdigits(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PercentFormat}. A field which isn't given has its default. */
export interface PercentFormatOptions {
	/** The number of digits after the decimal point, if fixed. */
	digits?: number | null;
	/** The number of significant digits, if not fixed. */
	sigdigits?: number | null;
	/** Group the digits by 3, with a narrow no-break space. */
	separated?: boolean;
}
/** Show each value in scientific notation with these fields (e.g., `1.23e-02` for `0.012345` with 2 digits). */
export declare class ScientificFormat {
	#private;
	/** Identifies this member of {@link BaseHoverFormat}. */
	readonly kind = "ScientificFormat";
	/** Group the digits by 3, with a narrow no-break space. */
	separated: boolean;
	/**
	 * Construct a {@link ScientificFormat} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: ScientificFormatOptions);
	/** The number of digits after the decimal point. */
	get digits(): number;
	set digits(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ScientificFormat}. A field which isn't given has its default. */
export interface ScientificFormatOptions {
	/** The number of digits after the decimal point. */
	digits: number;
	/** Group the digits by 3, with a narrow no-break space. */
	separated?: boolean;
}
/**
 * Show each value by the `format`, followed by its exponent in the `log_base`, marked as the ticks of a `Log2Base` axis
 * are. This matches an axis or a color scale with this `log_base`. If `percent`, the exponent is of the percent (`100`
 * times the value), as for an axis whose `scale.percent` is set. The exponent has 2 digits after the decimal point. A
 * value which isn't positive has no exponent. Without a `log_base`, this is just the `format`.
 */
export declare class LogFormat {
	#private;
	/** Identifies this member of {@link HoverFormat}. */
	readonly kind = "LogFormat";
	/** The base of the exponent, or `null` for none. */
	log_base: LogBase | null;
	/** Show the exponent of the percent. */
	percent: boolean;
	/**
	 * Construct a {@link LogFormat} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: LogFormatOptions);
	/** How to show the value itself. */
	get format(): BaseHoverFormat;
	set format(value: BaseHoverFormatInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LogFormat}. A field which isn't given has its default. */
export interface LogFormatOptions {
	/** How to show the value itself. */
	format: BaseHoverFormatInput;
	/** The base of the exponent, or `null` for none. */
	log_base: LogBase | null;
	/** Show the exponent of the percent. */
	percent?: boolean;
}
/**
 * A line of the hover of each of some {@link VectorEntitiesData}: either the text of each entity ({@link
 * VectorHoverTexts}), or {@link VectorHoverValues} to show as text.
 */
export type VectorHoverLine = VectorHoverTexts | VectorHoverValues;
/** A line of the hover of each of some {@link VectorEntitiesData}: the text of each entity. */
export declare class VectorHoverTexts {
	/** Identifies this member of {@link VectorHoverLine}. */
	readonly kind = "VectorHoverTexts";
	/** The text of each entity. */
	texts: string[];
	/**
	 * Construct a {@link VectorHoverTexts} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: VectorHoverTextsOptions);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link VectorHoverTexts}. */
export interface VectorHoverTextsOptions {
	/** The text of each entity. */
	texts: string[];
}
/**
 * A line of the hover of each of some {@link VectorEntitiesData}: its entry of the `values` as text, by the
 * `hover_format` (if any), prefixed by the `title` (if any) as `title: value`. Without a `hover_format`, a floating
 * point value is shown with 3 significant digits, an integer value is shown in full, and a string is shown as is. The
 * text is made when the figure is built, so the line holds the `values` themselves.
 */
export declare class VectorHoverValues {
	#private;
	/** Identifies this member of {@link VectorHoverLine}. */
	readonly kind = "VectorHoverValues";
	/** The title of the line. */
	title: string | null;
	/**
	 * Construct a {@link VectorHoverValues} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: VectorHoverValuesOptions);
	/** The value of each entity. */
	get values(): NumberArray | string[];
	set values(value: NumbersInput | readonly string[]);
	/** How to show each value. */
	get hover_format(): HoverFormat | null;
	set hover_format(value: HoverFormatInput | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link VectorHoverValues}. A field which isn't given has its default. */
export interface VectorHoverValuesOptions {
	/** The value of each entity. */
	values: NumbersInput | readonly string[];
	/** The title of the line. */
	title?: string | null;
	/** How to show each value. */
	hover_format?: HoverFormatInput | null;
}
/**
 * A line of the hover of each of the cells of {@link MatrixEntitiesData}: either the text of each cell ({@link
 * MatrixHoverTexts}), or {@link MatrixHoverValues} to show as text.
 */
export type MatrixHoverLine = MatrixHoverTexts | MatrixHoverValues;
/** A line of the hover of each of the cells of {@link MatrixEntitiesData}: the text of each cell. */
export declare class MatrixHoverTexts {
	#private;
	/** Identifies this member of {@link MatrixHoverLine}. */
	readonly kind = "MatrixHoverTexts";
	/**
	 * Construct a {@link MatrixHoverTexts} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: MatrixHoverTextsOptions);
	/** The text of each cell. */
	get texts(): Matrix<string[]>;
	set texts(value: Matrix<string[]> | readonly (readonly string[])[]);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MatrixHoverTexts}. */
export interface MatrixHoverTextsOptions {
	/** The text of each cell. */
	texts: Matrix<string[]> | readonly (readonly string[])[];
}
/**
 * The {@link VectorHoverValues} of a matrix, a line of the hover of each of the cells of {@link MatrixEntitiesData}.
 */
export declare class MatrixHoverValues {
	#private;
	/** Identifies this member of {@link MatrixHoverLine}. */
	readonly kind = "MatrixHoverValues";
	/** The title of the line. */
	title: string | null;
	/**
	 * Construct a {@link MatrixHoverValues} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options: MatrixHoverValuesOptions);
	/** The value of each cell. */
	get values(): Matrix<NumberArray> | Matrix<string[]>;
	set values(value: Matrix<NumberArray> | readonly ArrayLike<number>[] | Matrix<string[]> | readonly (readonly string[])[]);
	/** How to show each value. */
	get hover_format(): HoverFormat | null;
	set hover_format(value: HoverFormatInput | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MatrixHoverValues}. A field which isn't given has its default. */
export interface MatrixHoverValuesOptions {
	/** The value of each cell. */
	values: Matrix<NumberArray> | readonly ArrayLike<number>[] | Matrix<string[]> | readonly (readonly string[])[];
	/** The title of the line. */
	title?: string | null;
	/** How to show each value. */
	hover_format?: HoverFormatInput | null;
}
/**
 * The names, hovers, mask and order of one set of entities of a graph (the points of a points graph, the bars of a bars
 * graph, ...), shared by all the roles of these entities.
 *
 * The `names` identify the entities. Where the graph has room to label them, they are shown as the tick labels of their
 * axis. They are also the first line of the hover of each entity, so the `hover_lines` are whatever you wish to say
 * about an entity *in addition* to its name. Each line is a {@link VectorHoverLine}, with an entry per entity. They are
 * joined when the figure is built, in their order, and a line which the hover of an entity already has is not repeated.
 * Putting values into the graph adds a line. Hovers are only shown in interactive graphs (or when saving an HTML file).
 * Without any hover lines or names, an entity has no hover at all.
 *
 * The name line of a hover is titled by the graph's configuration, as `title: name`. Entities which are laid out along
 * an axis of their own (the bars of a bars graph, the rows and columns of a heatmap) are titled by the title of that
 * axis. Points (of a scatter or of a distribution) are titled by the `points_title` of the graph's configuration.
 * Without a title, the name line is just the name.
 *
 * The mask hides an arbitrary subset of the entities. Hidden entities are still part of the data: they take part in
 * whatever is computed from it (axis ranges, clustering), unless the relevant configuration says otherwise (see
 * `include_hidden` in {@link ScaleConfiguration}). They are just not drawn.
 *
 * The `order` is a permutation of the entities. What it means depends on the graph: the order the points of a scatter
 * graph are drawn in, the order of the bars of a bars graph along the bar axis, or the layout of an axis of a heatmap.
 * It describes all the entities, hidden ones included. A graph which has no use for an order of some entities rejects
 * it rather than ignoring it.
 */
export declare class VectorEntitiesData {
	#private;
	/** The name of each entity. */
	names: string[] | null;
	/** Which entities to show. */
	mask: boolean[] | null;
	/**
	 * Construct a {@link VectorEntitiesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: VectorEntitiesDataOptions);
	/** The lines of the hover of each entity, joined when the figure is built. */
	get hover_lines(): VectorHoverLine[];
	set hover_lines(value: readonly VectorHoverLineInput[]);
	/**
	 * The order of the entities. What it means depends on the graph: the draw order of points and edges, the order of
	 * bars along the bar axis, the layout of a heatmap axis. It is rejected where it has no meaning.
	 */
	get order(): IntegerArray | null;
	set order(value: NumbersInput | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * Add a line to the hover of each of the entities: its text, prefixed by the `title` (if any) as `title: text`. The
	 * hover lines of the same entities must all have the same size.
	 *
	 * @param hovers The text of each entity.
	 *
	 * @param options The options: the title of the line.
	 *
	 * @throws {InvalidGraphError} If the texts don't fit the entities, or if the entities already have hover lines of
	 * another size.
	 */
	add_hovers(hovers: readonly string[], options?: AddHoversOptions): void;
}
/** The fields of a new {@link VectorEntitiesData}. A field which isn't given has its default. */
export interface VectorEntitiesDataOptions {
	/** The name of each entity. */
	names?: string[] | null;
	/** The lines of the hover of each entity, joined when the figure is built. */
	hover_lines?: readonly VectorHoverLineInput[];
	/** Which entities to show. */
	mask?: boolean[] | null;
	/**
	 * The order of the entities. What it means depends on the graph: the draw order of points and edges, the order of
	 * bars along the bar axis, the layout of a heatmap axis. It is rejected where it has no meaning.
	 */
	order?: NumbersInput | null;
}
/**
 * The inputs to arranging the entries of one axis of a heatmap, other than the `order` of its entities: a clustering
 * tree, the groups of the entries, the values to order them by, and the matrix to cluster them by.
 *
 * By default, if reordering the entries, this is based on the `entries.matrix` of the graph, as its colors show it. If
 * the colors `scale` has a `log_base`, the entries are reordered by the log (in that base) of each value plus the
 * `log_regularization`. This way, entries which look alike are placed near each other.
 *
 * You can override this by specifying an `arrange_by` matrix, which is used as is. Only the reordered dimension needs
 * to match the `entries.matrix` (the rows `arrange_by` must have the same number of rows, and the columns `arrange_by`
 * the same number of columns); the other dimension holds whatever features you want to cluster by, and need not match.
 * For example, to reorder the entries of a log-scaled matrix by its linear values, specify the `entries.matrix` itself
 * as the `arrange_by`.
 *
 * Alternatively you can give the tree of the entries as an `hclust`, and/or the `order` of the entities; see {@link
 * HeatmapSideConfiguration} for how they take part in the layout.
 *
 * If `groups` values (numbers or strings, one per entry) are specified, then a gap can be added between entries of
 * different groups. Groups can also be used to constrain the computed clustering. The `subgroups` are a second, finer
 * level of grouping nested in the groups. Neither has a title.
 *
 * The `order_by` values (numbers, one per entry) give the order of the entities instead of their `order`. The entries
 * are ordered by ascending value, and entries with the same value keep their order. Specifying both `order_by` and the
 * `order` of the entities is an error. The `order_by` has no title.
 *
 * The `arrange_by` matrix and the `order_by` values do different things. The matrix holds the features the entries are
 * clustered by, so it decides which entries end up next to each other. The values say where the entries should go. When
 * the side is clustered, the tree is built from the matrix, and then its branches are reordered to be as close as
 * possible to the `order_by` order. Otherwise the `order_by` order is the final order. The matrix then only shapes the
 * tree built around that order (an `OrderTree`), if there is one.
 */
export declare class ArrangementData {
	#private;
	/** A clustering tree of the entries (for example, from the `SidePlacement` of a previously generated graph). */
	hclust: Tree | null;
	/**
	 * Construct an {@link ArrangementData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: ArrangementDataOptions);
	/**
	 * The group of each entry, either numbers (such as an age, which may have a fraction) or names. The groups have no
	 * title.
	 */
	get groups(): VectorValuesData;
	set groups(value: VectorValuesDataInput);
	/**
	 * The subgroup of each entry, nested in its group, either numbers (which may have a fraction) or names. A subgroup
	 * of one group is unrelated to the same subgroup of another group, so the subgroups need not be unique. The
	 * subgroups have no title.
	 */
	get subgroups(): VectorValuesData;
	set subgroups(value: VectorValuesDataInput);
	/**
	 * The numbers to order the entries by, in ascending order, instead of the `order` of the entities. Entries with the
	 * same number keep their order. The values have no title.
	 */
	get order_by(): VectorValuesData;
	set order_by(value: VectorValuesDataInput);
	/** The features to cluster the entries by, instead of the entries values. */
	get arrange_by(): Matrix<NumberArray> | null;
	set arrange_by(value: Matrix<NumberArray> | readonly ArrayLike<number>[] | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ArrangementData}. A field which isn't given has its default. */
export interface ArrangementDataOptions {
	/** A clustering tree of the entries (for example, from the `SidePlacement` of a previously generated graph). */
	hclust?: Tree | null;
	/**
	 * The group of each entry, either numbers (such as an age, which may have a fraction) or names. The groups have no
	 * title.
	 */
	groups?: VectorValuesDataInput;
	/**
	 * The subgroup of each entry, nested in its group, either numbers (which may have a fraction) or names. A subgroup
	 * of one group is unrelated to the same subgroup of another group, so the subgroups need not be unique. The
	 * subgroups have no title.
	 */
	subgroups?: VectorValuesDataInput;
	/**
	 * The numbers to order the entries by, in ascending order, instead of the `order` of the entities. Entries with the
	 * same number keep their order. The values have no title.
	 */
	order_by?: VectorValuesDataInput;
	/** The features to cluster the entries by, instead of the entries values. */
	arrange_by?: Matrix<NumberArray> | readonly ArrayLike<number>[] | null;
}
/**
 * A value per row per column of a graph (the entries of a heatmap), and the title of these values (which becomes the
 * colors title).
 */
export declare class MatrixValuesData {
	#private;
	/** The title of the values. */
	title: string | null;
	/**
	 * Construct a {@link MatrixValuesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: MatrixValuesDataOptions);
	/** The values, a row per row and a column per column. */
	get matrix(): Matrix<NumberArray> | null;
	set matrix(value: Matrix<NumberArray> | readonly ArrayLike<number>[] | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link MatrixValuesData}. A field which isn't given has its default. */
export interface MatrixValuesDataOptions {
	/** The values, a row per row and a column per column. */
	matrix?: Matrix<NumberArray> | readonly ArrayLike<number>[] | null;
	/** The title of the values. */
	title?: string | null;
}
/**
 * The hovers of the entities of a graph which are arranged in rows and columns (the cells of a heatmap). Each line is a
 * {@link MatrixHoverLine}, with an entry per cell. They are joined as the lines of {@link VectorEntitiesData} are.
 * Hovers are only shown in interactive graphs (or when saving an HTML file).
 *
 * There's no mask here, unlike {@link VectorEntitiesData}. A cell always occupies the slot of its row and its column,
 * so there's nothing to hide; to drop a cell, hide its whole row or column.
 */
export declare class MatrixEntitiesData {
	#private;
	/**
	 * Construct a {@link MatrixEntitiesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: MatrixEntitiesDataOptions);
	/** The lines of the hover of each entity, joined when the figure is built. */
	get hover_lines(): MatrixHoverLine[];
	set hover_lines(value: readonly MatrixHoverLineInput[]);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * Add a line to the hover of each of the entities: its text, prefixed by the `title` (if any) as `title: text`. The
	 * hover lines of the same entities must all have the same size.
	 *
	 * @param hovers The text of each cell: a {@link Matrix}, or an array of rows.
	 *
	 * @param options The options: the title of the line.
	 *
	 * @throws {InvalidGraphError} If the texts don't fit the entities, or if the entities already have hover lines of
	 * another size.
	 */
	add_hovers(hovers: Matrix<string[]> | readonly (readonly string[])[], options?: AddHoversOptions): void;
}
/** The fields of a new {@link MatrixEntitiesData}. A field which isn't given has its default. */
export interface MatrixEntitiesDataOptions {
	/** The lines of the hover of each entity, joined when the figure is built. */
	hover_lines?: readonly MatrixHoverLineInput[];
}
/**
 * An annotation to attach to an axis. This applies to discrete axes (bars axis for a {@link BarsGraph} or the rows
 * and/or columns of a {@link HeatmapGraph}). The `values` are required, one per entry of the axis. Hovering an
 * annotation shows the hovers of the axis entries, as hovering the entries does. Putting the `values` through the
 * annotation's view adds a line of the value to these hovers. Setting the `values` directly adds no such line. An
 * annotation which is not `is_shown` is left out of the graph, and gives up its place in the row of annotations.
 *
 * The title of the annotation is the title of the `values`, falling back to the title of the `colors`. It names the
 * annotation next to the axis, and titles its legend or color scale.
 *
 * The `colors` configuration is part of the data, because the color of annotations (in particular, categorical ones) is
 * tightly coupled with the data.
 *
 * If you want to show the color scale of some annotation(s) using `legend.show`, keep in mind Plotly places a limit of
 * at most two color scales in a graph, because "reasons".
 */
export declare class AnnotationData {
	#private;
	/** Whether to show the annotation. */
	is_shown: boolean;
	/**
	 * Construct an {@link AnnotationData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: AnnotationDataOptions);
	/** A value per annotated entity, either numbers or category names; their title is the title of the annotation. */
	get values(): VectorValuesData;
	set values(value: VectorValuesDataInput);
	/** How to color the annotation values. */
	get colors(): ColorsConfiguration;
	set colors(value: ColorsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link AnnotationData}. A field which isn't given has its default. */
export interface AnnotationDataOptions {
	/** A value per annotated entity, either numbers or category names; their title is the title of the annotation. */
	values?: VectorValuesDataInput;
	/** How to color the annotation values. */
	colors?: ColorsConfigurationInput;
	/** Whether to show the annotation. */
	is_shown?: boolean;
}
/**
 * Specify the sizes of annotations shown to the side of an axis, with a gap between each other and the graph itself, in
 * pixels. By default, an annotation is as tall as its title (a 12 pixels font with 2 pixels of padding on each side),
 * and the gap is a hairline, so the annotations read as one block.
 */
export declare class AnnotationSize {
	#private;
	/**
	 * Construct an {@link AnnotationSize} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: AnnotationSizeOptions);
	/** The size of each annotation, in pixels. */
	get size(): number;
	set size(value: number);
	/** The gap between annotations, in pixels. */
	get gap(): number;
	set gap(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link AnnotationSize}. A field which isn't given has its default. */
export interface AnnotationSizeOptions {
	/** The size of each annotation, in pixels. */
	size?: number;
	/** The gap between annotations, in pixels. */
	gap?: number;
}
/**
 * Specify whether the parts of a graph (e.g., its series or distributions) are shown in `separate` sub-graphs, next to
 * each other. If so, the `gap` between the sub-graphs is in pixels; if zero, they are adjacent. Each sub-graph is at
 * least `minimal_size` pixels along the axis they are laid out on. That is, the least net data area along that axis
 * (see {@link FigureConfiguration}) is at least the number of sub-graphs times the `minimal_size`. If not `separate`,
 * the `gap` and `minimal_size` must be left at their defaults.
 */
export declare class SubGraphsConfiguration {
	#private;
	/** Whether each part is shown in its own sub-graph. */
	separate: boolean;
	/**
	 * Construct a {@link SubGraphsConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SubGraphsConfigurationOptions);
	/** The gap between the sub-graphs, in pixels. */
	get gap(): number;
	set gap(value: number);
	/** The least size of each sub-graph, in pixels, along the axis the sub-graphs are placed along. */
	get minimal_size(): number;
	set minimal_size(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SubGraphsConfiguration}. A field which isn't given has its default. */
export interface SubGraphsConfigurationOptions {
	/** Whether each part is shown in its own sub-graph. */
	separate?: boolean;
	/** The gap between the sub-graphs, in pixels. */
	gap?: number;
	/** The least size of each sub-graph, in pixels, along the axis the sub-graphs are placed along. */
	minimal_size?: number;
}
/**
 * Configure points (or borders, which are just larger points drawn under the actual points) or edges in a scatter
 * graph. Point sizes are the diameter of the points. Border sizes are added to the point sizes. Edge sizes are the
 * width of the lines. Points without size data are drawn in the middle of their range of sizes (12 pixels by default).
 * Borders and edges without size data are drawn at the smallest size.
 *
 * Each point, border or edge is drawn with an outline of the `outline_width` (in pixels) and the `outline_color`. The
 * outline separates overlapping points: each point's outline is drawn over the points drawn before it. An outline of an
 * edge is a solid line under it, even if the edge is dashed. An `outline_width` of 0 draws no outlines.
 */
export declare class ScattersConfiguration {
	#private;
	/** The color of the outline of each entity. */
	outline_color: string;
	/**
	 * Construct a {@link ScattersConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: ScattersConfigurationOptions);
	/** How to color the entities. */
	get colors(): ColorsConfiguration;
	set colors(value: ColorsConfigurationInput);
	/** How to size the entities. */
	get sizes(): SizesConfiguration;
	set sizes(value: SizesConfigurationInput);
	/** The width (in pixels) of the outline of each entity, 0 for none. */
	get outline_width(): number;
	set outline_width(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link ScattersConfiguration}. A field which isn't given has its default. */
export interface ScattersConfigurationOptions {
	/** How to color the entities. */
	colors?: ColorsConfigurationInput;
	/** How to size the entities. */
	sizes?: SizesConfigurationInput;
	/** The width (in pixels) of the outline of each entity, 0 for none. */
	outline_width?: number;
	/** The color of the outline of each entity. */
	outline_color?: string;
}
/**
 * The general direction of a point's label from the point (see {@link LabelsConfiguration}). The label is placed near
 * this direction, as far as it fits without hiding other labels or points. All directions are on the screen.
 *
 * `AnyDirection` is for a label whose direction doesn't matter. It is placed wherever it fits best. Among places which
 * fit equally well, it prefers those closer to above its point.
 *
 * `UpDirection`, `UpRightDirection`, `RightDirection`, `DownRightDirection`, `DownDirection`, `DownLeftDirection`,
 * `LeftDirection` and `UpLeftDirection` are the same for every point.
 *
 * The rest depend on where the point is in the rectangle of the shown values. `AwayFromCenterDirection` and
 * `TowardsCenterDirection` are relative to the rectangle's center. `AwayFromRisingDiagonalDirection` and
 * `TowardsRisingDiagonalDirection` are perpendicular (on the screen) to the rectangle's rising diagonal, from its
 * bottom left corner to its top right corner. `AwayFromFallingDiagonalDirection` and `TowardsFallingDiagonalDirection`
 * are perpendicular to its falling diagonal, from its top left corner to its bottom right corner.
 * `AwayFromTopLeftDirection`, `TowardsTopLeftDirection`, `AwayFromTopRightDirection`, `TowardsTopRightDirection`,
 * `AwayFromBottomLeftDirection`, `TowardsBottomLeftDirection`, `AwayFromBottomRightDirection` and
 * `TowardsBottomRightDirection` are relative to one of the rectangle's corners. A point exactly at the center, on the
 * diagonal, or at the corner, has its label above it.
 */
export type LabelDirection = "AnyDirection" | "UpDirection" | "UpRightDirection" | "RightDirection" | "DownRightDirection" | "DownDirection" | "DownLeftDirection" | "LeftDirection" | "UpLeftDirection" | "AwayFromCenterDirection" | "TowardsCenterDirection" | "AwayFromRisingDiagonalDirection" | "TowardsRisingDiagonalDirection" | "AwayFromFallingDiagonalDirection" | "TowardsFallingDiagonalDirection" | "AwayFromTopLeftDirection" | "TowardsTopLeftDirection" | "AwayFromTopRightDirection" | "TowardsTopRightDirection" | "AwayFromBottomLeftDirection" | "TowardsBottomLeftDirection" | "AwayFromBottomRightDirection" | "TowardsBottomRightDirection";
/**
 * Configure the labels of the points of a {@link PointsGraphData} which have a direction in its `label_directions`.
 * Each label is the name of its point, shown next to the point in the general direction given for it (see {@link
 * LabelDirection}), and connected to it by a `line`. SomeGraphs places the labels so they hide each other and the
 * points as little as possible. An interactive figure places them again whenever it is resized or zoomed. Labels of
 * points outside the shown range of a zoomed figure are hidden.
 *
 * The text is in the `font`, in the `color`. If the `color` is `null`, each label is in the color of its point.
 *
 * If the `background_color` is specified, it fills the box of each label. If the `border` has a `style`, it is drawn
 * around the box. The `line` connects each label to its point, up to the point's edge. If its `color` is `null`, each
 * line is in the color of its point. If its `style` is `null`, no line is drawn. The `border` and the `line` can only
 * be solid, and their `is_filled` must not be set.
 *
 * The labels are drawn over the plot. Unlike the points, they are not hidden by clicking on a legend.
 */
export declare class LabelsConfiguration {
	#private;
	/** The color of the labels' text, or `null` for the color of each point. */
	color: string | null;
	/** The color filling the box of each label. */
	background_color: string | null;
	/**
	 * Construct a {@link LabelsConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LabelsConfigurationOptions);
	/** The font of the labels. */
	get font(): FontConfiguration;
	set font(value: FontConfigurationInput);
	/** The border around the box of each label. */
	get border(): LineConfiguration;
	set border(value: LineConfigurationInput);
	/** The line connecting each label to its point. */
	get line(): LineConfiguration;
	set line(value: LineConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LabelsConfiguration}. A field which isn't given has its default. */
export interface LabelsConfigurationOptions {
	/** The font of the labels. */
	font?: FontConfigurationInput;
	/** The color of the labels' text, or `null` for the color of each point. */
	color?: string | null;
	/** The color filling the box of each label. */
	background_color?: string | null;
	/** The border around the box of each label. */
	border?: LineConfigurationInput;
	/** The line connecting each label to its point. */
	line?: LineConfigurationInput;
}
/**
 * Configure a graph for showing a scatter of points and/or edges.
 *
 * The `points_title` (if any) titles the names of the points in their hovers, as `title: name`.
 *
 * The `labels` configure how the labels of the points are shown (see {@link LabelsConfiguration}).
 *
 * The sizes of the `borders` and of the `edges` are 2 to 10 pixels by default, which is the most the legend of their
 * sizes can draw.
 *
 * If `edges_over_points` is set, the edges will be plotted above the points; otherwise, the points will be plotted
 * above the edges. Edges are plotted using the `edges_style` unless the styles are specified in the data.
 *
 * The `borders` is used if the {@link PointsGraphData} contains the `borders` colors, sizes and/or mask, or if the
 * `borders` specifies a `fixed` color or size. This allows displaying some additional data per point.
 *
 * Using the `vertical_bands`, `horizontal_bands` and/or `diagonal_bands` you can partition the graph into regions. The
 * `diagonal_bands` can only be used if both axes are linear or both axes are in (the same) log scale, and both axes
 * have the same `percent`. They are parallel to the X = Y line. For linear axes, the offset is additive, (Y = X +
 * offset). For log scale axes, the offset is multiplicative (Y = X * offset), and the offset must be positive. This is
 * a rare case where we must break orthogonality between flags, as switching between linear and log scales must be
 * accompanied by patching the diagonal band offsets to match.
 *
 * If `same_scale` is set, one unit has the same length on both axes, also when the figure is resized interactively.
 * Plotly keeps it by widening the range of an axis without an explicit range (only its computed side, if one bound is
 * given), or else by shrinking the plot area along an axis with an explicit range (wasting space to the left, or at the
 * bottom). If both axes have explicit ranges and the figure's `size` gives both a width and a height, the plot area is
 * laid out at its final size instead, so the space is wasted to the right of the legends and color scales, or at the
 * bottom. An HTML page of the graph does the same whatever its width. With explicit ranges on both axes, the part of
 * the plot area which the data is drawn in must be at least the `minimal_net_data_size` (see {@link
 * FigureConfiguration}). Like `diagonal_bands`, `same_scale` requires both axes to have the same `log_base` and
 * `percent`. If all the values of one axis are the same, its range is as long as the other axis' scale makes it, around
 * the value (or from its only given bound). If all the values of both axes are the same, each range is first 2 units
 * long (on a log axis, 2 powers of its base).
 *
 * A point outside an explicit `minimum` or `maximum` of an axis is drawn as an arrow pointing toward its real place.
 * The arrow's tip is at that bound, inside the plot.
 *
 * The points at the extreme values are inside the plot, since the axes pad their ranges by the radius of the largest
 * marker (see {@link AxisConfiguration}).
 *
 * Both axes are positioned (see {@link AxisConfiguration}). By default, the line of each axis is at the minimum of the
 * other axis' values.
 *
 * There is no `legend` here. Instead you probably want to show the `legend` of the colors and/or sizes of the `points`,
 * `borders` and/or `edges`. There's no way to create a legend for edge styles.
 *
 * Continuous colors for edges are not implemented due to the difficulty of getting Plotly to render them, and given we
 * didn't find (m)any use cases for them.
 */
export declare class PointsGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "PointsGraphConfiguration";
	/** Give one unit the same length on both axes. */
	same_scale: boolean;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title: string | null;
	/** The style of the edges. */
	edges_style: LineStyle;
	/** Draw the edges above the points. */
	edges_over_points: boolean;
	/**
	 * Construct a {@link PointsGraphConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: PointsGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** The horizontal axis. */
	get x_axis(): AxisConfiguration;
	set x_axis(value: AxisConfigurationInput);
	/** The vertical axis. */
	get y_axis(): AxisConfiguration;
	set y_axis(value: AxisConfigurationInput);
	/** How to show the points. */
	get points(): ScattersConfiguration;
	set points(value: ScattersConfigurationInput);
	/** How to show the labels of the points. */
	get labels(): LabelsConfiguration;
	set labels(value: LabelsConfigurationInput);
	/** How to show the borders drawn under the points. */
	get borders(): ScattersConfiguration;
	set borders(value: ScattersConfigurationInput);
	/** How to show the edges between points. */
	get edges(): ScattersConfiguration;
	set edges(value: ScattersConfigurationInput);
	/** Bands partitioning the graph by the horizontal axis. */
	get vertical_bands(): BandsConfiguration;
	set vertical_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph by the vertical axis. */
	get horizontal_bands(): BandsConfiguration;
	set horizontal_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph parallel to the X = Y line. */
	get diagonal_bands(): BandsConfiguration;
	set diagonal_bands(value: BandsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PointsGraphConfiguration}. A field which isn't given has its default. */
export interface PointsGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** The horizontal axis. */
	x_axis?: AxisConfigurationInput;
	/** The vertical axis. */
	y_axis?: AxisConfigurationInput;
	/** Give one unit the same length on both axes. */
	same_scale?: boolean;
	/** How to show the points. */
	points?: ScattersConfigurationInput;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title?: string | null;
	/** How to show the labels of the points. */
	labels?: LabelsConfigurationInput;
	/** How to show the borders drawn under the points. */
	borders?: ScattersConfigurationInput;
	/** How to show the edges between points. */
	edges?: ScattersConfigurationInput;
	/** The style of the edges. */
	edges_style?: LineStyle;
	/** Draw the edges above the points. */
	edges_over_points?: boolean;
	/** Bands partitioning the graph by the horizontal axis. */
	vertical_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph by the vertical axis. */
	horizontal_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph parallel to the X = Y line. */
	diagonal_bands?: BandsConfigurationInput;
}
/**
 * The per-point data of a {@link PointsGraphData}, other than the coordinates: the `colors` and `sizes` values, and the
 * names, hovers, mask and order of the points (`entities`). The order is the order the points are drawn in. It mirrors
 * the `points` of the {@link PointsGraphConfiguration}.
 *
 * The `label_directions` give the points shown with a label (see {@link LabelsConfiguration}). Each is the general
 * direction of the label of its point (see {@link LabelDirection}), or `null` for no label. The label is the point's
 * name, so specifying any direction requires the names. Hidden points have no labels.
 *
 * The figure may split the points between several traces (e.g., one per category of colors). Each trace holds in its
 * `customdata` the index of the entity of each of its points. This index is 1-based in every language. So a selection
 * in an interactive figure maps back to the entities.
 */
export declare class PointsData {
	#private;
	/** The {@link LabelDirection} of the label of each point (or `null` for no label), if any. */
	label_directions: (LabelDirection | null)[] | null;
	/**
	 * Construct a {@link PointsData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: PointsDataOptions);
	/** The color of each point; their title is the legend title. */
	get colors(): VectorValuesData;
	set colors(value: VectorValuesDataInput);
	/** The size of each point; their title is the sizes legend title. */
	get sizes(): VectorValuesData;
	set sizes(value: VectorValuesDataInput);
	/** The names, hovers, mask and draw order of the points. */
	get entities(): VectorEntitiesData;
	set entities(value: VectorEntitiesDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PointsData}. A field which isn't given has its default. */
export interface PointsDataOptions {
	/** The color of each point; their title is the legend title. */
	colors?: VectorValuesDataInput;
	/** The size of each point; their title is the sizes legend title. */
	sizes?: VectorValuesDataInput;
	/** The names, hovers, mask and draw order of the points. */
	entities?: VectorEntitiesDataInput;
	/** The {@link LabelDirection} of the label of each point (or `null` for no label), if any. */
	label_directions?: (LabelDirection | null)[] | null;
}
/**
 * The per-point data of the borders of a {@link PointsGraphData}: the `colors` and `sizes` values, and the `mask` of
 * the borders. Borders share the hovers and order of the points. It mirrors the `borders` of the {@link
 * PointsGraphConfiguration}.
 */
export declare class BordersData {
	#private;
	/** Which borders to show. */
	mask: boolean[] | null;
	/**
	 * Construct a {@link BordersData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BordersDataOptions);
	/** The color of the border of each point; their title is the legend title. */
	get colors(): VectorValuesData;
	set colors(value: VectorValuesDataInput);
	/** The size added to each point for its border; their title is the sizes legend title. */
	get sizes(): VectorValuesData;
	set sizes(value: VectorValuesDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BordersData}. A field which isn't given has its default. */
export interface BordersDataOptions {
	/** The color of the border of each point; their title is the legend title. */
	colors?: VectorValuesDataInput;
	/** The size added to each point for its border; their title is the sizes legend title. */
	sizes?: VectorValuesDataInput;
	/** Which borders to show. */
	mask?: boolean[] | null;
}
/** An edge between two points, given by their indices. */
export declare class Edge {
	#private;
	/**
	 * Construct an {@link Edge} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: EdgeOptions);
	/** The index of the point the edge starts at. */
	get source(): Index;
	set source(value: Index);
	/** The index of the point the edge ends at. */
	get target(): Index;
	set target(value: Index);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link Edge}. */
export interface EdgeOptions {
	/** The index of the point the edge starts at. */
	source: Index;
	/** The index of the point the edge ends at. */
	target: Index;
}
/**
 * The edges of a {@link PointsGraphData}: straight lines between pairs of `points` (given by their indices). The
 * `colors` and `sizes` (widths) override the `edges`, and the `styles` override the `edges_style`, of the {@link
 * PointsGraphConfiguration} per edge. The `entities` hold the names, mask and order of the edges; the order is the
 * order the edges are drawn in. The hovers of the edges are ignored. Plotly hovers an edge only at its ends, where its
 * points hide it.
 *
 * Continuous colors for edges are not implemented due to the difficulty of getting Plotly to render them, and given we
 * didn't find (m)any use cases for them.
 */
export declare class EdgesData {
	#private;
	/** The style of each edge. */
	styles: LineStyle[] | null;
	/**
	 * Construct an {@link EdgesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: EdgesDataOptions);
	/** The pairs of point indices to draw edges between, an {@link Edge} each. */
	get points(): Edge[] | null;
	set points(value: readonly EdgeInput[] | null);
	/** The color of each edge; their title is the legend title. */
	get colors(): VectorValuesData;
	set colors(value: VectorValuesDataInput);
	/** The width of each edge; their title is the sizes legend title. */
	get sizes(): VectorValuesData;
	set sizes(value: VectorValuesDataInput);
	/** The names, mask and draw order of the edges. Their hovers are ignored. */
	get entities(): VectorEntitiesData;
	set entities(value: VectorEntitiesDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link EdgesData}. A field which isn't given has its default. */
export interface EdgesDataOptions {
	/** The pairs of point indices to draw edges between, an {@link Edge} each. */
	points?: readonly EdgeInput[] | null;
	/** The color of each edge; their title is the legend title. */
	colors?: VectorValuesDataInput;
	/** The width of each edge; their title is the sizes legend title. */
	sizes?: VectorValuesDataInput;
	/** The style of each edge. */
	styles?: LineStyle[] | null;
	/** The names, mask and draw order of the edges. Their hovers are ignored. */
	entities?: VectorEntitiesDataInput;
}
/**
 * A box in the units of the `x` and `y` data of a graph: its X range (`x0` to `x1`), then its Y range (`y0` to `y1`).
 * Its lower left corner is (`x0`, `y0`), and its upper right corner is (`x1`, `y1`).
 */
export declare class Box {
	#private;
	/**
	 * Construct a {@link Box} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: BoxOptions);
	/** The minimal X. */
	get x0(): number;
	set x0(value: number);
	/** The maximal X. */
	get x1(): number;
	set x1(value: number);
	/** The minimal Y. */
	get y0(): number;
	set y0(value: number);
	/** The maximal Y. */
	get y1(): number;
	set y1(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link Box}. */
export interface BoxOptions {
	/** The minimal X. */
	x0: number;
	/** The maximal X. */
	x1: number;
	/** The minimal Y. */
	y0: number;
	/** The maximal Y. */
	y1: number;
}
/** A point in the units of the `x` and `y` data of a graph. */
export declare class Point {
	#private;
	/**
	 * Construct a {@link Point} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: PointOptions);
	/** The X of the point. */
	get x(): number;
	set x(value: number);
	/** The Y of the point. */
	get y(): number;
	set y(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link Point}. */
export interface PointOptions {
	/** The X of the point. */
	x: number;
	/** The Y of the point. */
	y: number;
}
/**
 * The selection of a {@link PointsGraphData}: an area of the graph. The area is either a `box` (a {@link Box}), or a
 * `polygon` (a {@link Point} per vertex), but not both. The coordinates are in the same units as the `x` and `y` data,
 * like the offsets of {@link BandsData}.
 *
 * The area is rendered as a Plotly selection, so Plotly draws its outline and highlights the points inside it. A
 * polygon's edges are straight lines in the drawn graph, which they wouldn't be in the original units if an axis is in
 * log scale.
 *
 * Selecting points in an interactive figure does not change this field. The interactive display reports the new
 * selection.
 */
export declare class SelectionData {
	#private;
	/**
	 * Construct a {@link SelectionData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SelectionDataOptions);
	/** A selected box, in the units of the `x` and `y` data. */
	get box(): Box | null;
	set box(value: BoxInput | null);
	/** A selected polygon, in the units of the `x` and `y` data. */
	get polygon(): Point[] | null;
	set polygon(value: readonly PointInput[] | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SelectionData}. A field which isn't given has its default. */
export interface SelectionDataOptions {
	/** A selected box, in the units of the `x` and `y` data. */
	box?: BoxInput | null;
	/** A selected polygon, in the units of the `x` and `y` data. */
	polygon?: readonly PointInput[] | null;
}
/**
 * The data for a scatter graph of points.
 *
 * The `x` and `y` values are required, numeric, and of the same size (the number of points); their titles are the axis
 * titles. If specified, the `points` and `borders` colors and sizes values must also be of the same size, as must the
 * hovers and masks. Colors can be explicit color names if no `palette` is specified in the configuration; otherwise,
 * they are either numeric values or category names depending on the type of palette specified. Sizes are the diameter
 * in pixels (1/96th of an inch); border sizes are added to the point sizes. The colors titles are used for the legends,
 * if the `legend` of the relevant colors configuration is shown (you can't show it if the colors data contains explicit
 * color names). Similarly, the sizes titles are used for the legends of sizes, if the `legend` of the relevant sizes
 * configuration is shown.
 *
 * The `edges` draw straight lines between pairs of points; see {@link EdgesData}.
 *
 * The `selection` marks an area of the graph and the points inside it; see {@link SelectionData}.
 *
 * The masks of the points, borders and edges allow disabling an arbitrary subset of them. This is often more convenient
 * than excluding the data from the arrays. This is also useful for defining points which are only used to draw edges
 * between them and aren't drawn as actual points. The properties of excluded entities, other than their coordinates,
 * are ignored (e.g., the colors of masked points need not be valid color names). Numeric values are the exception: they
 * must be finite whether the entity is drawn or not.
 *
 * If the points and/or edges `order` is specified, we reorder the points and/or edges accordingly. This allows
 * controlling which points and/or edges will appear on top of the others. Due to Plotly limitations, when using
 * categorical colors, all the points (or edges) of one category must all be either above or below all the points of
 * each other category. We therefore compute an overall priority for each category as the mean reordered index of all
 * the points (or edges) of that category, and reorder the categories based on that.
 */
export declare class PointsGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "PointsGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link PointsGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: PointsGraphDataOptions);
	/** The horizontal coordinate of each point; their title is the horizontal axis title. */
	get x(): VectorValuesData;
	set x(value: VectorValuesDataInput);
	/** The vertical coordinate of each point; their title is the vertical axis title. */
	get y(): VectorValuesData;
	set y(value: VectorValuesDataInput);
	/** The colors, sizes, hovers, mask and order of the points. */
	get points(): PointsData;
	set points(value: PointsDataInput);
	/** The colors, sizes and mask of the borders of the points. */
	get borders(): BordersData;
	set borders(value: BordersDataInput);
	/** The edges between the points. */
	get edges(): EdgesData;
	set edges(value: EdgesDataInput);
	/** Override the offsets of the vertical bands. */
	get vertical_bands(): BandsData;
	set vertical_bands(value: BandsDataInput);
	/** Override the offsets of the horizontal bands. */
	get horizontal_bands(): BandsData;
	set horizontal_bands(value: BandsDataInput);
	/** Override the offsets of the diagonal bands. */
	get diagonal_bands(): BandsData;
	set diagonal_bands(value: BandsDataInput);
	/** The selected area, which Plotly shows as selected. */
	get selection(): SelectionData;
	set selection(value: SelectionDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PointsGraphData}. A field which isn't given has its default. */
export interface PointsGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The horizontal coordinate of each point; their title is the horizontal axis title. */
	x?: VectorValuesDataInput;
	/** The vertical coordinate of each point; their title is the vertical axis title. */
	y?: VectorValuesDataInput;
	/** The colors, sizes, hovers, mask and order of the points. */
	points?: PointsDataInput;
	/** The colors, sizes and mask of the borders of the points. */
	borders?: BordersDataInput;
	/** The edges between the points. */
	edges?: EdgesDataInput;
	/** Override the offsets of the vertical bands. */
	vertical_bands?: BandsDataInput;
	/** Override the offsets of the horizontal bands. */
	horizontal_bands?: BandsDataInput;
	/** Override the offsets of the diagonal bands. */
	diagonal_bands?: BandsDataInput;
	/** The selected area, which Plotly shows as selected. */
	selection?: SelectionDataInput;
}
/**
 * A graph visualizing scattered points (possibly with edges between them). See {@link PointsGraphData} and {@link
 * PointsGraphConfiguration}.
 */
export declare class PointsGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "PointsGraph";
	/**
	 * Construct a {@link PointsGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: PointsGraphOptions);
	/** What to display. */
	get data(): PointsGraphData;
	set data(value: PointsGraphDataInput);
	/** How to display it. */
	get configuration(): PointsGraphConfiguration;
	set configuration(value: PointsGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The X coordinates of the points, along the `x_axis`.
	 *
	 * @returns The view.
	 */
	x_axis_vector_fields(): AxisVectorFields;
	/**
	 * The Y coordinates of the points, along the `y_axis`.
	 *
	 * @returns The view.
	 */
	y_axis_vector_fields(): AxisVectorFields;
	/**
	 * The colors of the points.
	 *
	 * @returns The view.
	 */
	points_colors_vector_fields(): ColorsVectorFields;
	/**
	 * The sizes of the points.
	 *
	 * @returns The view.
	 */
	points_sizes_vector_fields(): SizesVectorFields;
	/**
	 * The colors of the borders of the points, which share the entities of the points.
	 *
	 * @returns The view.
	 */
	borders_colors_vector_fields(): ColorsVectorFields;
	/**
	 * The sizes of the borders of the points, which share the entities of the points.
	 *
	 * @returns The view.
	 */
	borders_sizes_vector_fields(): SizesVectorFields;
	/**
	 * The colors of the edges.
	 *
	 * @returns The view.
	 */
	edges_colors_vector_fields(): ColorsVectorFields;
	/**
	 * The sizes (widths) of the edges.
	 *
	 * @returns The view.
	 */
	edges_sizes_vector_fields(): SizesVectorFields;
	/**
	 * The entities of the points, shared by all their roles. Use this to add a hover line, or to hide points with a
	 * mask, without filling any role.
	 *
	 * @returns The entities.
	 */
	points_entities(): VectorEntitiesData;
	/**
	 * The entities of the edges, shared by all their roles.
	 *
	 * @returns The entities.
	 */
	edges_entities(): VectorEntitiesData;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link PointsGraph}. A field which isn't given has its default. */
export interface PointsGraphOptions {
	/** What to display. */
	data?: PointsGraphDataInput;
	/** How to display it. */
	configuration?: PointsGraphConfigurationInput;
}
/**
 * Configure a graph for showing a single line.
 *
 * If `show_points` is set, each point is drawn, using the `points_size` and/or `points_color` if specified. The
 * `points_title` (if any) titles the names of the points in their hovers, as `title: name`. The bands and `same_scale`
 * are similar to {@link PointsGraphConfiguration}.
 *
 * Both axes are positioned, as in {@link PointsGraphConfiguration}.
 */
export declare class LineGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "LineGraphConfiguration";
	/** Give one unit the same length on both axes. */
	same_scale: boolean;
	/** Show a point at each of the line's coordinates. */
	show_points: boolean;
	/** The color of the points. */
	points_color: string | null;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title: string | null;
	/**
	 * Construct a {@link LineGraphConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LineGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** The horizontal axis. */
	get x_axis(): AxisConfiguration;
	set x_axis(value: AxisConfigurationInput);
	/** The vertical axis. */
	get y_axis(): AxisConfiguration;
	set y_axis(value: AxisConfigurationInput);
	/** How to show the line. */
	get line(): LineConfiguration;
	set line(value: LineConfigurationInput);
	/** The diameter of the points, in pixels. */
	get points_size(): number | null;
	set points_size(value: number | null);
	/** Bands partitioning the graph by the horizontal axis. */
	get vertical_bands(): BandsConfiguration;
	set vertical_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph by the vertical axis. */
	get horizontal_bands(): BandsConfiguration;
	set horizontal_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph parallel to the X = Y line. */
	get diagonal_bands(): BandsConfiguration;
	set diagonal_bands(value: BandsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LineGraphConfiguration}. A field which isn't given has its default. */
export interface LineGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** The horizontal axis. */
	x_axis?: AxisConfigurationInput;
	/** The vertical axis. */
	y_axis?: AxisConfigurationInput;
	/** Give one unit the same length on both axes. */
	same_scale?: boolean;
	/** How to show the line. */
	line?: LineConfigurationInput;
	/** Show a point at each of the line's coordinates. */
	show_points?: boolean;
	/** The diameter of the points, in pixels. */
	points_size?: number | null;
	/** The color of the points. */
	points_color?: string | null;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title?: string | null;
	/** Bands partitioning the graph by the horizontal axis. */
	vertical_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph by the vertical axis. */
	horizontal_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph parallel to the X = Y line. */
	diagonal_bands?: BandsConfigurationInput;
}
/**
 * The data for a single line graph.
 *
 * The `x` and `y` values are required, numeric, and of the same size (the number of points); their titles are the axis
 * titles. The `points` hold the hovers and mask of the points, which must be of the same size if specified. Masked
 * points are left out of the line.
 */
export declare class LineGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "LineGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link LineGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LineGraphDataOptions);
	/** The horizontal coordinate of each point of the line; their title is the horizontal axis title. */
	get x(): VectorValuesData;
	set x(value: VectorValuesDataInput);
	/** The vertical coordinate of each point of the line; their title is the vertical axis title. */
	get y(): VectorValuesData;
	set y(value: VectorValuesDataInput);
	/** The names, hovers and mask of the points of the line. */
	get points(): VectorEntitiesData;
	set points(value: VectorEntitiesDataInput);
	/** Override the offsets of the vertical bands. */
	get vertical_bands(): BandsData;
	set vertical_bands(value: BandsDataInput);
	/** Override the offsets of the horizontal bands. */
	get horizontal_bands(): BandsData;
	set horizontal_bands(value: BandsDataInput);
	/** Override the offsets of the diagonal bands. */
	get diagonal_bands(): BandsData;
	set diagonal_bands(value: BandsDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LineGraphData}. A field which isn't given has its default. */
export interface LineGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The horizontal coordinate of each point of the line; their title is the horizontal axis title. */
	x?: VectorValuesDataInput;
	/** The vertical coordinate of each point of the line; their title is the vertical axis title. */
	y?: VectorValuesDataInput;
	/** The names, hovers and mask of the points of the line. */
	points?: VectorEntitiesDataInput;
	/** Override the offsets of the vertical bands. */
	vertical_bands?: BandsDataInput;
	/** Override the offsets of the horizontal bands. */
	horizontal_bands?: BandsDataInput;
	/** Override the offsets of the diagonal bands. */
	diagonal_bands?: BandsDataInput;
}
/** A graph showing a single line. See {@link LineGraphData} and {@link LineGraphConfiguration}. */
export declare class LineGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "LineGraph";
	/**
	 * Construct a {@link LineGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LineGraphOptions);
	/** What to display. */
	get data(): LineGraphData;
	set data(value: LineGraphDataInput);
	/** How to display it. */
	get configuration(): LineGraphConfiguration;
	set configuration(value: LineGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The X coordinates of the points of the line, along the `x_axis`.
	 *
	 * @returns The view.
	 */
	x_axis_vector_fields(): AxisVectorFields;
	/**
	 * The Y coordinates of the points of the line, along the `y_axis`.
	 *
	 * @returns The view.
	 */
	y_axis_vector_fields(): AxisVectorFields;
	/**
	 * The entities of the points of the line, shared by all their roles.
	 *
	 * @returns The entities.
	 */
	points_entities(): VectorEntitiesData;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link LineGraph}. A field which isn't given has its default. */
export interface LineGraphOptions {
	/** What to display. */
	data?: LineGraphDataInput;
	/** How to display it. */
	configuration?: LineGraphConfigurationInput;
}
/**
 * Configure a graph for showing multiple lines.
 *
 * This is similar to {@link LineGraphConfiguration}, with the addition of the `legend`. If it is shown, then the data
 * must specify the `name` of each shown line.
 *
 * If `stacking` is specified, we stack the values on top of each other. Stacking can't be combined with a log `y_axis`.
 * Stacking inserts points into the lines, so the points of the lines can't have names or hovers. With `StackFractions`,
 * the (scaled) values must not be negative.
 *
 * Both axes are positioned, as in {@link PointsGraphConfiguration}.
 */
export declare class LinesGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "LinesGraphConfiguration";
	/** Give one unit the same length on both axes. */
	same_scale: boolean;
	/** Show a point at each of the lines' coordinates. */
	show_points: boolean;
	/** The color of the points. */
	points_color: string | null;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title: string | null;
	/** Stack the lines on top of each other. */
	stacking: Stacking | null;
	/**
	 * Construct a {@link LinesGraphConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LinesGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** The horizontal axis. */
	get x_axis(): AxisConfiguration;
	set x_axis(value: AxisConfigurationInput);
	/** The vertical axis. */
	get y_axis(): AxisConfiguration;
	set y_axis(value: AxisConfigurationInput);
	/** How to show the lines. */
	get line(): LineConfiguration;
	set line(value: LineConfigurationInput);
	/** The diameter of the points, in pixels. */
	get points_size(): number | null;
	set points_size(value: number | null);
	/** Bands partitioning the graph by the horizontal axis. */
	get vertical_bands(): BandsConfiguration;
	set vertical_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph by the vertical axis. */
	get horizontal_bands(): BandsConfiguration;
	set horizontal_bands(value: BandsConfigurationInput);
	/** Bands partitioning the graph parallel to the X = Y line. */
	get diagonal_bands(): BandsConfiguration;
	set diagonal_bands(value: BandsConfigurationInput);
	/** The legend of the lines. */
	get legend(): LegendConfiguration;
	set legend(value: LegendConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LinesGraphConfiguration}. A field which isn't given has its default. */
export interface LinesGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** The horizontal axis. */
	x_axis?: AxisConfigurationInput;
	/** The vertical axis. */
	y_axis?: AxisConfigurationInput;
	/** Give one unit the same length on both axes. */
	same_scale?: boolean;
	/** How to show the lines. */
	line?: LineConfigurationInput;
	/** Show a point at each of the lines' coordinates. */
	show_points?: boolean;
	/** The diameter of the points, in pixels. */
	points_size?: number | null;
	/** The color of the points. */
	points_color?: string | null;
	/** The title of the names of the points in their hovers, as `title: name`. */
	points_title?: string | null;
	/** Bands partitioning the graph by the horizontal axis. */
	vertical_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph by the vertical axis. */
	horizontal_bands?: BandsConfigurationInput;
	/** Bands partitioning the graph parallel to the X = Y line. */
	diagonal_bands?: BandsConfigurationInput;
	/** The legend of the lines. */
	legend?: LegendConfigurationInput;
	/** Stack the lines on top of each other. */
	stacking?: Stacking | null;
}
/**
 * One line of a {@link LinesGraphData}. The `x` and `y` values are required, numeric, and of the same size (the number
 * of points of this line). The `points` hold the hovers and mask of these points; masked points are left out of the
 * line. The `name` is shown in the legend. The `hover` (if any) is prefixed to the hover of each point. A line which is
 * not `is_shown` is left out of the graph. The `color`, `width`, `style`, `points_size` and `points_color` override the
 * {@link LinesGraphConfiguration} for this line; a `null` means the configuration default is used.
 */
export declare class LineData {
	#private;
	/** Identifies this member of {@link AbstractPartData}. */
	readonly kind = "LineData";
	/** The name of the line, shown in the legend. */
	name: string | null;
	/** Prefixed to the hover of each point of the line. */
	hover: string | null;
	/** Whether to show the line at all. */
	is_shown: boolean;
	/** The color of the line. */
	color: string | null;
	/** The style of the line. */
	style: LineStyle | null;
	/** The color of the points of the line. */
	points_color: string | null;
	/**
	 * Construct a {@link LineData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LineDataOptions);
	/** The horizontal coordinate of each point of the line; their title is the horizontal axis title. */
	get x(): VectorValuesData;
	set x(value: VectorValuesDataInput);
	/** The vertical coordinate of each point of the line; their title is the vertical axis title. */
	get y(): VectorValuesData;
	set y(value: VectorValuesDataInput);
	/** The names, hovers and mask of the points of the line. */
	get points(): VectorEntitiesData;
	set points(value: VectorEntitiesDataInput);
	/** The width of the line, in pixels. */
	get width(): number | null;
	set width(value: number | null);
	/** The diameter of the points of the line, in pixels. */
	get points_size(): number | null;
	set points_size(value: number | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LineData}. A field which isn't given has its default. */
export interface LineDataOptions {
	/** The horizontal coordinate of each point of the line; their title is the horizontal axis title. */
	x?: VectorValuesDataInput;
	/** The vertical coordinate of each point of the line; their title is the vertical axis title. */
	y?: VectorValuesDataInput;
	/** The names, hovers and mask of the points of the line. */
	points?: VectorEntitiesDataInput;
	/** The name of the line, shown in the legend. */
	name?: string | null;
	/** Prefixed to the hover of each point of the line. */
	hover?: string | null;
	/** Whether to show the line at all. */
	is_shown?: boolean;
	/** The color of the line. */
	color?: string | null;
	/** The width of the line, in pixels. */
	width?: number | null;
	/** The style of the line. */
	style?: LineStyle | null;
	/** The diameter of the points of the line, in pixels. */
	points_size?: number | null;
	/** The color of the points of the line. */
	points_color?: string | null;
}
/**
 * The data for a multi-line graph, a {@link LineData} per line.
 *
 * The axes titles are the titles of the `x` (and `y`) values of the lines: all the lines that give one must give the
 * same. The `name` of every shown line is required if the `legend` of the {@link LinesGraphConfiguration} is shown.
 *
 * If `order` is specified, we draw the lines in that order, so later lines appear on top of (or, when stacking, above)
 * earlier ones.
 */
export declare class LinesGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "LinesGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link LinesGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LinesGraphDataOptions);
	/** The lines to show. */
	get lines(): LineData[];
	set lines(value: readonly LineDataInput[]);
	/** The order to draw the lines in, controlling which are on top. */
	get order(): IntegerArray | null;
	set order(value: NumbersInput | null);
	/** Override the offsets of the vertical bands. */
	get vertical_bands(): BandsData;
	set vertical_bands(value: BandsDataInput);
	/** Override the offsets of the horizontal bands. */
	get horizontal_bands(): BandsData;
	set horizontal_bands(value: BandsDataInput);
	/** Override the offsets of the diagonal bands. */
	get diagonal_bands(): BandsData;
	set diagonal_bands(value: BandsDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link LinesGraphData}. A field which isn't given has its default. */
export interface LinesGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The lines to show. */
	lines?: readonly LineDataInput[];
	/** The order to draw the lines in, controlling which are on top. */
	order?: NumbersInput | null;
	/** Override the offsets of the vertical bands. */
	vertical_bands?: BandsDataInput;
	/** Override the offsets of the horizontal bands. */
	horizontal_bands?: BandsDataInput;
	/** Override the offsets of the diagonal bands. */
	diagonal_bands?: BandsDataInput;
}
/** A graph showing multiple lines. See {@link LinesGraphData} and {@link LinesGraphConfiguration}. */
export declare class LinesGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "LinesGraph";
	/**
	 * Construct a {@link LinesGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: LinesGraphOptions);
	/** What to display. */
	get data(): LinesGraphData;
	set data(value: LinesGraphDataInput);
	/** How to display it. */
	get configuration(): LinesGraphConfiguration;
	set configuration(value: LinesGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The lines. Each line has its own points.
	 *
	 * @param options The (0-based) index of the part.
	 *
	 * @returns The view of the part.
	 */
	line_part_fields(options: IndexOptions): LinePartFields;
	/**
	 * Append a {@link LineData} to `data.lines`.
	 *
	 * @param line The new part. By default, each of its fields has its default.
	 *
	 * @returns The view of the new part.
	 */
	add_line(line?: LineDataInput): LinePartFields;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link LinesGraph}. A field which isn't given has its default. */
export interface LinesGraphOptions {
	/** What to display. */
	data?: LinesGraphDataInput;
	/** How to display it. */
	configuration?: LinesGraphConfigurationInput;
}
/**
 * Configure the bars of a bars graph. The `gap` is the pixels between adjacent bars. The gaps are part of the data
 * area, so many bars need a wide enough plot (see {@link FigureConfiguration}).
 */
export declare class BarsConfiguration {
	#private;
	/**
	 * Construct a {@link BarsConfiguration} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BarsConfigurationOptions);
	/** The gap between adjacent bars, in pixels. */
	get gap(): number;
	set gap(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BarsConfiguration}. A field which isn't given has its default. */
export interface BarsConfigurationOptions {
	/** The gap between adjacent bars, in pixels. */
	gap?: number;
}
/**
 * Configure a graph for showing a single series of bars.
 *
 * By default the values are the `y` axis (`VerticalValues`). You can flip the axes using the `values_orientation`. You
 * can specify bands for this axis using `value_bands`. The `bars` configure the bars themselves (see {@link
 * BarsConfiguration}). The `colors` is used to control the color of the bars (if not specified, chosen automatically by
 * Plotly), in combination with the data bar colors (if any). A bars graph has no legend, so the colors' `legend` can
 * only be shown for continuous colors (in a color scale). The `annotations` are the sizes of the annotations shown next
 * to the bars, and the `annotations_font` is the font of their titles.
 *
 * The `bar_axis` shows the names of the bars. It isn't numeric, so its `scale`, `show_grid` and `grid_color` have no
 * effect, and specifying them is an error. The names are always at the plot's edge. Its `position` (see {@link
 * AxisPosition}) draws a line across the bars: by default (`ZeroPosition`) at the zero of the values, which is where a
 * bar is measured from. Then the `value_axis` always shows zero, however far from it the values are, so the bars show
 * their sizes rather than their differences. Setting an explicit `value_axis.scale.minimum` (or `maximum`) overrides
 * this. A log scale never reaches zero, so there a bar is measured from the smallest value shown, and the line is drawn
 * there. A `MinimumPosition` draws the line at the plot's edge, under the bars, and an `EdgePosition` draws none. A
 * `ValuePosition` isn't supported. The `value_axis` isn't positioned, so its `position` and `position_value` have no
 * effect.
 */
export declare class BarsGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "BarsGraphConfiguration";
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation: ValuesOrientation;
	/**
	 * Construct a {@link BarsGraphConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BarsGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** The axis showing the values of the bars. */
	get value_axis(): AxisConfiguration;
	set value_axis(value: AxisConfigurationInput);
	/** The axis listing the bars. */
	get bar_axis(): AxisConfiguration;
	set bar_axis(value: AxisConfigurationInput);
	/** Bands partitioning the graph by the value axis. */
	get value_bands(): BandsConfiguration;
	set value_bands(value: BandsConfigurationInput);
	/** How to color the bars. */
	get colors(): ColorsConfiguration;
	set colors(value: ColorsConfigurationInput);
	/** How to show the bars. */
	get bars(): BarsConfiguration;
	set bars(value: BarsConfigurationInput);
	/** The size of the annotations shown next to the bars. */
	get annotations(): AnnotationSize;
	set annotations(value: AnnotationSizeInput);
	/** The font of the titles of the annotations. */
	get annotations_font(): FontConfiguration;
	set annotations_font(value: FontConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BarsGraphConfiguration}. A field which isn't given has its default. */
export interface BarsGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** The axis showing the values of the bars. */
	value_axis?: AxisConfigurationInput;
	/** The axis listing the bars. */
	bar_axis?: AxisConfigurationInput;
	/** Bands partitioning the graph by the value axis. */
	value_bands?: BandsConfigurationInput;
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation?: ValuesOrientation;
	/** How to color the bars. */
	colors?: ColorsConfigurationInput;
	/** How to show the bars. */
	bars?: BarsConfigurationInput;
	/** The size of the annotations shown next to the bars. */
	annotations?: AnnotationSizeInput;
	/** The font of the titles of the annotations. */
	annotations_font?: FontConfigurationInput;
}
/**
 * The data for a graph of a single series of bars.
 *
 * The `values` are required and numeric, one per bar; their title is the value axis title. The `bars` hold the names,
 * hovers, mask and order of the bars; their names are shown as the bar axis ticks, masked bars are left out of the
 * graph, and the order (if any) is the order of the bars along the bar axis. The `colors` are optional (typically all
 * bars have the same color); their title is the title of the color scale. You can even add annotations to the bars.
 * They are shown in reading order: left to right, or top to bottom.
 *
 * If `annotations_order` is specified, the annotations are shown in that order. It describes all the annotations,
 * including the ones that are not `is_shown`.
 */
export declare class BarsGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "BarsGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link BarsGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BarsGraphDataOptions);
	/** The value of each bar; their title is the value axis title. */
	get values(): VectorValuesData;
	set values(value: VectorValuesDataInput);
	/** The names, hovers and mask of the bars. */
	get bars(): VectorEntitiesData;
	set bars(value: VectorEntitiesDataInput);
	/** The color of each bar; their title is the color scale title. */
	get colors(): VectorValuesData;
	set colors(value: VectorValuesDataInput);
	/** Annotations shown next to the bars. */
	get annotations(): AnnotationData[];
	set annotations(value: readonly AnnotationDataInput[]);
	/** The order to show the annotations in. */
	get annotations_order(): IntegerArray | null;
	set annotations_order(value: NumbersInput | null);
	/** Override the offsets of the value bands. */
	get value_bands(): BandsData;
	set value_bands(value: BandsDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link BarsGraphData}. A field which isn't given has its default. */
export interface BarsGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The value of each bar; their title is the value axis title. */
	values?: VectorValuesDataInput;
	/** The names, hovers and mask of the bars. */
	bars?: VectorEntitiesDataInput;
	/** The color of each bar; their title is the color scale title. */
	colors?: VectorValuesDataInput;
	/** Annotations shown next to the bars. */
	annotations?: readonly AnnotationDataInput[];
	/** The order to show the annotations in. */
	annotations_order?: NumbersInput | null;
	/** Override the offsets of the value bands. */
	value_bands?: BandsDataInput;
}
/** A graph showing a single series of bars. See {@link BarsGraphData} and {@link BarsGraphConfiguration}. */
export declare class BarsGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "BarsGraph";
	/**
	 * Construct a {@link BarsGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: BarsGraphOptions);
	/** What to display. */
	get data(): BarsGraphData;
	set data(value: BarsGraphDataInput);
	/** How to display it. */
	get configuration(): BarsGraphConfiguration;
	set configuration(value: BarsGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The values of the bars, along the `value_axis`.
	 *
	 * @returns The view.
	 */
	values_axis_vector_fields(): AxisVectorFields;
	/**
	 * The colors of the bars.
	 *
	 * @returns The view.
	 */
	colors_vector_fields(): ColorsVectorFields;
	/**
	 * The entities of the bars, shared by all their roles.
	 *
	 * @returns The entities.
	 */
	bars_entities(): VectorEntitiesData;
	/**
	 * The annotations of the bars, which share the entities of the bars.
	 *
	 * @param options The (0-based) index of the annotation.
	 *
	 * @returns The view of its colors.
	 */
	annotations_colors_vector_fields(options: IndexOptions): ColorsVectorFields;
	/**
	 * Append an {@link AnnotationData} to `data.annotations`.
	 *
	 * @param annotation The new part. By default, each of its fields has its default.
	 *
	 * @returns The (0-based) index of the new annotation.
	 */
	add_annotation(annotation?: AnnotationDataInput): number;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link BarsGraph}. A field which isn't given has its default. */
export interface BarsGraphOptions {
	/** What to display. */
	data?: BarsGraphDataInput;
	/** How to display it. */
	configuration?: BarsGraphConfigurationInput;
}
/**
 * Configure a graph for showing multiple series of bars.
 *
 * This is similar to {@link BarsGraphConfiguration}, without the `colors` and `value_bands` (the colors of the bars are
 * those of their series), and with an optional `stacking` for stacking the bars of the different series on top of each
 * other. Alternatively, setting `sub_graphs.separate` will plot each series in its own separate sub-graph (see {@link
 * SubGraphsConfiguration}); stacking can't be combined with separate sub-graphs. If neither is specified, then the bars
 * will be shown in groups (adjacent to each other) with the `bars.gap` between the groups. Stacking can't be combined
 * with a log `value_axis`.
 *
 * The `bar_axis` and the `value_axis` are as in {@link BarsGraphConfiguration}. With a `ZeroPosition` of the
 * `bar_axis`, the line is drawn at zero in each value axis.
 *
 * If `mirrored`, the series are read in pairs, so their number must be even. The 1st series of each pair grows to the
 * left (or down) and the 2nd to the right (or up), away from the bar axis they share - a butterfly graph. Each pair
 * therefore needs a value axis per side, and both of them show the same range, so the two sides are drawn to the same
 * scale. Without separate sub-graphs all the pairs share the same two value axes and are shown as groups (or stacked,
 * given `stacking`). With them, each pair is a sub-graph, with two value axes of its own, and the `sub_graphs.gap`
 * separates the pairs.
 */
export declare class SeriesBarsGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "SeriesBarsGraphConfiguration";
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation: ValuesOrientation;
	/** Stack the series on top of each other. */
	stacking: Stacking | null;
	/** Show the series in pairs, the 1st of each pair growing away from the bar axis in the opposite direction. */
	mirrored: boolean;
	/**
	 * Construct a {@link SeriesBarsGraphConfiguration} from its fields. Each field is checked (and converted) as when
	 * it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SeriesBarsGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** The axis showing the values of the bars. */
	get value_axis(): AxisConfiguration;
	set value_axis(value: AxisConfigurationInput);
	/** The axis listing the bars. */
	get bar_axis(): AxisConfiguration;
	set bar_axis(value: AxisConfigurationInput);
	/** How to show the bars. */
	get bars(): BarsConfiguration;
	set bars(value: BarsConfigurationInput);
	/** The size of the annotations shown next to the bars. */
	get annotations(): AnnotationSize;
	set annotations(value: AnnotationSizeInput);
	/** The font of the titles of the annotations. */
	get annotations_font(): FontConfiguration;
	set annotations_font(value: FontConfigurationInput);
	/**
	 * Whether each series (or mirrored pair) has a sub-graph of its own, the gap between them, and their minimal size.
	 */
	get sub_graphs(): SubGraphsConfiguration;
	set sub_graphs(value: SubGraphsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SeriesBarsGraphConfiguration}. A field which isn't given has its default. */
export interface SeriesBarsGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** The axis showing the values of the bars. */
	value_axis?: AxisConfigurationInput;
	/** The axis listing the bars. */
	bar_axis?: AxisConfigurationInput;
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation?: ValuesOrientation;
	/** How to show the bars. */
	bars?: BarsConfigurationInput;
	/** The size of the annotations shown next to the bars. */
	annotations?: AnnotationSizeInput;
	/** The font of the titles of the annotations. */
	annotations_font?: FontConfigurationInput;
	/**
	 * Whether each series (or mirrored pair) has a sub-graph of its own, the gap between them, and their minimal size.
	 */
	sub_graphs?: SubGraphsConfigurationInput;
	/** Stack the series on top of each other. */
	stacking?: Stacking | null;
	/** Show the series in pairs, the 1st of each pair growing away from the bar axis in the opposite direction. */
	mirrored?: boolean;
}
/**
 * One series of a {@link SeriesBarsGraphData}. The `values` are required and numeric, one per bar; their title is the
 * value axis title shared by all the series. The `bars` hold the hovers and mask of the bars of this series alone. The
 * `name` is shown in the legend (or, with separate sub-graphs, as the title of the series' own axis; the names can't
 * then be combined with a title of the values). The `hover` (if any) is prefixed to the hover of each bar of the
 * series. A series which is not `is_shown` is left out of the graph. All the bars of a series have the same `color`; a
 * `null` means the color is chosen automatically by Plotly.
 */
export declare class SeriesData {
	#private;
	/** Identifies this member of {@link AbstractPartData}. */
	readonly kind = "SeriesData";
	/** The name of the series. */
	name: string | null;
	/** Prefixed to the hover of each bar of the series. */
	hover: string | null;
	/** Whether to show the series at all. */
	is_shown: boolean;
	/** The color of all the bars of the series. */
	color: string | null;
	/**
	 * Construct a {@link SeriesData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SeriesDataOptions);
	/** The value of each bar of the series; their title is the value axis title shared by all the series. */
	get values(): VectorValuesData;
	set values(value: VectorValuesDataInput);
	/** The names, hovers and mask of the bars of this series alone. */
	get bars(): VectorEntitiesData;
	set bars(value: VectorEntitiesDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SeriesData}. A field which isn't given has its default. */
export interface SeriesDataOptions {
	/** The value of each bar of the series; their title is the value axis title shared by all the series. */
	values?: VectorValuesDataInput;
	/** The names, hovers and mask of the bars of this series alone. */
	bars?: VectorEntitiesDataInput;
	/** The name of the series. */
	name?: string | null;
	/** Prefixed to the hover of each bar of the series. */
	hover?: string | null;
	/** Whether to show the series at all. */
	is_shown?: boolean;
	/** The color of all the bars of the series. */
	color?: string | null;
}
/**
 * The data for a graph of multiple series of bars, a {@link SeriesData} per series.
 *
 * All the series must have the same number of bars. The value axis title is the title of the series' values: all the
 * series that give one must give the same. The `bars` hold the names, hovers, mask and order shared by the bars of all
 * the series; their names are shown as the bar axis ticks, masked bars are left out of every series, and the order (if
 * any) is the order of the bars along the bar axis. The bars of each series may add hovers and a mask of their own, but
 * not an order, as they line up with the shared bars. When stacking, a series can't have a mask of its own, and with
 * `StackFractions` the (scaled) values must not be negative. At least one series must be `is_shown`. You can even add
 * annotations to the bars. They are shown in reading order: left to right, or top to bottom.
 *
 * If `order` is specified, we draw the series in that order. Stacked, this is the order of the stack from its base;
 * with separate sub-graphs, this is the order of the series' own axes. The `order` describes all the series, including
 * the ones that are not `is_shown`; these are then left out, so hiding a series shifts the rest rather than leaving a
 * gap.
 *
 * The hover of a bar in a series is the `hover` of the series, then the shared hover of the bar, then the hover of the
 * bar in the series, skipping whichever is not specified.
 */
export declare class SeriesBarsGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "SeriesBarsGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link SeriesBarsGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SeriesBarsGraphDataOptions);
	/** The series of bars. */
	get series(): SeriesData[];
	set series(value: readonly SeriesDataInput[]);
	/** The order to show the series in. */
	get order(): IntegerArray | null;
	set order(value: NumbersInput | null);
	/** The names, hovers and mask of the bars, shared by all the series. */
	get bars(): VectorEntitiesData;
	set bars(value: VectorEntitiesDataInput);
	/** Annotations shown next to the bars. */
	get annotations(): AnnotationData[];
	set annotations(value: readonly AnnotationDataInput[]);
	/** The order to show the annotations in. */
	get annotations_order(): IntegerArray | null;
	set annotations_order(value: NumbersInput | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SeriesBarsGraphData}. A field which isn't given has its default. */
export interface SeriesBarsGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The series of bars. */
	series?: readonly SeriesDataInput[];
	/** The order to show the series in. */
	order?: NumbersInput | null;
	/** The names, hovers and mask of the bars, shared by all the series. */
	bars?: VectorEntitiesDataInput;
	/** Annotations shown next to the bars. */
	annotations?: readonly AnnotationDataInput[];
	/** The order to show the annotations in. */
	annotations_order?: NumbersInput | null;
}
/**
 * A graph showing multiple series of bars. See {@link SeriesBarsGraphData} and {@link SeriesBarsGraphConfiguration}.
 */
export declare class SeriesBarsGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "SeriesBarsGraph";
	/**
	 * Construct a {@link SeriesBarsGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: SeriesBarsGraphOptions);
	/** What to display. */
	get data(): SeriesBarsGraphData;
	set data(value: SeriesBarsGraphDataInput);
	/** How to display it. */
	get configuration(): SeriesBarsGraphConfiguration;
	set configuration(value: SeriesBarsGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The series of bars. The entities of a series are the bars of that series alone, rather than the bars shared by
	 * all of them.
	 *
	 * @param options The (0-based) index of the part.
	 *
	 * @returns The view of the part.
	 */
	series_part_fields(options: IndexOptions): SeriesPartFields;
	/**
	 * Append a {@link SeriesData} to `data.series`.
	 *
	 * @param series The new part. By default, each of its fields has its default.
	 *
	 * @returns The view of the new part.
	 */
	add_series(series?: SeriesDataInput): SeriesPartFields;
	/**
	 * The entities of the bars shared by all the series, and by all their roles. For the bars of one series, use the
	 * `entities` of its part.
	 *
	 * @returns The entities.
	 */
	bars_entities(): VectorEntitiesData;
	/**
	 * The annotations of the bars, which share the entities of the bars (the ones shared by all the series).
	 *
	 * @param options The (0-based) index of the annotation.
	 *
	 * @returns The view of its colors.
	 */
	annotations_colors_vector_fields(options: IndexOptions): ColorsVectorFields;
	/**
	 * Append an {@link AnnotationData} to `data.annotations`.
	 *
	 * @param annotation The new part. By default, each of its fields has its default.
	 *
	 * @returns The (0-based) index of the new annotation.
	 */
	add_annotation(annotation?: AnnotationDataInput): number;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link SeriesBarsGraph}. A field which isn't given has its default. */
export interface SeriesBarsGraphOptions {
	/** What to display. */
	data?: SeriesBarsGraphDataInput;
	/** How to display it. */
	configuration?: SeriesBarsGraphConfigurationInput;
}
/**
 * Possible styles for visualizing a distribution:
 *
 *   - `CurveDistribution` draws a density curve (the default).
 *   - `ViolinDistribution` draws a density curve, mirrored below the values axis.
 *   - `BoxDistribution` draws a box with whiskers to show important distribution values.
 *   - `BoxOutliersDistribution` draws a box with outlier points and whiskers to show important distribution values.
 *   - `CurveBoxDistribution` combines a curve and a box.
 *   - `ViolinBoxDistribution` combines a violin and a box.
 *   - `HistogramDistribution` draws a histogram of the distribution.
 *   - `CumulativeDistribution` draws a cumulative distribution (aka "CDF"). This one allows for additional
 *     configuration options.
 */
export type DistributionStyle = "CurveDistribution" | "ViolinDistribution" | "BoxDistribution" | "BoxOutliersDistribution" | "CurveBoxDistribution" | "ViolinBoxDistribution" | "HistogramDistribution" | "CumulativeDistribution";
/**
 * Configure the style of the distribution(s) in a graph.
 *
 * The `values_orientation` will determine the overall orientation of the graph.
 *
 * The `line.color` is chosen automatically by default. You can override it by the `color` of the {@link
 * DistributionData} (per distribution, when showing multiple ones). By default, the distribution is filled. Plotly only
 * allows for solid lines for distributions, and always fills histogram plots without any line.
 *
 * If `normalize` is set, the density axis shows the fraction of the entries instead of their count; this is only
 * allowed for `HistogramDistribution` and `CumulativeDistribution`. For a `CumulativeDistribution`, if
 * `cumulative_descending` is set, we count the entries down to some value (so the graph is descending) instead of up to
 * some value (so the graph is ascending).
 *
 * The `points_title` (if any) titles the names of the values drawn as points in their hovers, as `title: name`.
 */
export declare class DistributionConfiguration {
	#private;
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation: ValuesOrientation;
	/** The style used to show the distribution. */
	style: DistributionStyle;
	/** Normalize the density (or the histogram counts). */
	normalize: boolean;
	/** Show the cumulative distribution in descending order. */
	cumulative_descending: boolean;
	/** The title of the names of the values drawn as points in their hovers, as `title: name`. */
	points_title: string | null;
	/**
	 * Construct a {@link DistributionConfiguration} from its fields. Each field is checked (and converted) as when it
	 * is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionConfigurationOptions);
	/** How to show the outline of the distribution. */
	get line(): LineConfiguration;
	set line(value: LineConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionConfiguration}. A field which isn't given has its default. */
export interface DistributionConfigurationOptions {
	/** Whether the values are shown in the vertical or the horizontal axis. */
	values_orientation?: ValuesOrientation;
	/** The style used to show the distribution. */
	style?: DistributionStyle;
	/** How to show the outline of the distribution. */
	line?: LineConfigurationInput;
	/** Normalize the density (or the histogram counts). */
	normalize?: boolean;
	/** Show the cumulative distribution in descending order. */
	cumulative_descending?: boolean;
	/** The title of the names of the values drawn as points in their hovers, as `title: name`. */
	points_title?: string | null;
}
/**
 * Configure a graph for showing a single distribution. The `density_axis` configures the inner density axis (the bin
 * counts for a `HistogramDistribution`, the cumulative scale for a `CumulativeDistribution`). The other styles have no
 * meaningful density scale, so their density axis has no ticks and isn't numeric. Then only its `title` and
 * `title_font` have an effect, and specifying any other field is an error. The density axis is titled by the
 * distribution's `name`, or else by the `density_axis.title`. It can't have a `log_base`, and its `percent` requires
 * the `distribution.normalize`. The `cumulative_bands` are only used if the `distribution.style` is
 * `CumulativeDistribution`; their offsets are always in fractions (between 0 and 1) regardless of the
 * `distribution.normalize` and `density_axis.scale.percent` settings.
 *
 * Neither axis is positioned (see {@link AxisConfiguration}), so their `position` and `position_value` have no effect.
 */
export declare class DistributionGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "DistributionGraphConfiguration";
	/**
	 * Construct a {@link DistributionGraphConfiguration} from its fields. Each field is checked (and converted) as when
	 * it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** How to show the distribution. */
	get distribution(): DistributionConfiguration;
	set distribution(value: DistributionConfigurationInput);
	/** The axis showing the values. */
	get value_axis(): AxisConfiguration;
	set value_axis(value: AxisConfigurationInput);
	/** Bands partitioning the graph by the value axis. */
	get value_bands(): BandsConfiguration;
	set value_bands(value: BandsConfigurationInput);
	/** The axis showing the density. */
	get density_axis(): AxisConfiguration;
	set density_axis(value: AxisConfigurationInput);
	/** Bands partitioning the graph by the cumulative axis. */
	get cumulative_bands(): BandsConfiguration;
	set cumulative_bands(value: BandsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionGraphConfiguration}. A field which isn't given has its default. */
export interface DistributionGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** How to show the distribution. */
	distribution?: DistributionConfigurationInput;
	/** The axis showing the values. */
	value_axis?: AxisConfigurationInput;
	/** Bands partitioning the graph by the value axis. */
	value_bands?: BandsConfigurationInput;
	/** The axis showing the density. */
	density_axis?: AxisConfigurationInput;
	/** Bands partitioning the graph by the cumulative axis. */
	cumulative_bands?: BandsConfigurationInput;
}
/**
 * Configure a graph for showing multiple distributions.
 *
 * This is similar to {@link DistributionGraphConfiguration}, with additions to deal with having multiple distributions.
 * The `density_axis` configures the inner density axis as in the single-distribution graph, except for its title. If
 * the distributions are overlaid, the inner density axis is titled by the `density_axis_title` of the data, or else by
 * the `density_axis.title`. With separate sub-graphs, the inner density axes have no title, so the `density_axis.title`
 * and `title_font` have no effect.
 *
 * By default, the distributions are plotted next to each other, each in its own sub-graph (see {@link
 * SubGraphsConfiguration}). If `sub_graphs.separate` is `false`, overlay the distributions on top of each other; this
 * can't be done for the box styles. Overlaid histograms are half-transparent, so the ones below show through.
 *
 * With separate sub-graphs, the `series_axis` configures the cross-series names axis (the per-series names shown next
 * to the sub-graphs). It isn't numeric, so its `scale`, `show_grid` and `grid_color` have no effect. The `show_ticks`
 * says whether to show the names. By default (no `ticks_angle`) the names are shown parallel to the axis, as if they
 * were its title. With overlaid distributions, the `series_axis` isn't drawn, so none of its fields has an effect.
 *
 * No axis is positioned, as in the single-distribution graph (see {@link AxisConfiguration}), so their `position` and
 * `position_value` have no effect. Specifying a field which has no effect is an error.
 */
export declare class DistributionsGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "DistributionsGraphConfiguration";
	/**
	 * Construct a {@link DistributionsGraphConfiguration} from its fields. Each field is checked (and converted) as
	 * when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionsGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** How to show each distribution. */
	get distribution(): DistributionConfiguration;
	set distribution(value: DistributionConfigurationInput);
	/** The axis showing the values. */
	get value_axis(): AxisConfiguration;
	set value_axis(value: AxisConfigurationInput);
	/** Bands partitioning the graph by the value axis. */
	get value_bands(): BandsConfiguration;
	set value_bands(value: BandsConfigurationInput);
	/** The axis showing the density. */
	get density_axis(): AxisConfiguration;
	set density_axis(value: AxisConfigurationInput);
	/** The axis listing the distributions. */
	get series_axis(): AxisConfiguration;
	set series_axis(value: AxisConfigurationInput);
	/** Whether each distribution has a sub-graph of its own, the gap between them, and their minimal size. */
	get sub_graphs(): SubGraphsConfiguration;
	set sub_graphs(value: SubGraphsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionsGraphConfiguration}. A field which isn't given has its default. */
export interface DistributionsGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** How to show each distribution. */
	distribution?: DistributionConfigurationInput;
	/** The axis showing the values. */
	value_axis?: AxisConfigurationInput;
	/** Bands partitioning the graph by the value axis. */
	value_bands?: BandsConfigurationInput;
	/** The axis showing the density. */
	density_axis?: AxisConfigurationInput;
	/** The axis listing the distributions. */
	series_axis?: AxisConfigurationInput;
	/** Whether each distribution has a sub-graph of its own, the gap between them, and their minimal size. */
	sub_graphs?: SubGraphsConfigurationInput;
}
/**
 * One distribution of a {@link DistributionGraphData} or a {@link DistributionsGraphData}. The `values` are required
 * and numeric; their title is the value axis title (shared by all the distributions of a multiple distributions graph).
 * The `points` hold the hovers and mask of these values; masked values are left out of the distribution. Hovers are
 * shown for the values that are drawn as points (along the cumulative curve, or the outliers of a box). So a
 * `BoxDistribution` or a `HistogramDistribution`, which draws no points, may not have a `hover`, nor names or hover
 * lines in its `points`. The names (if any) have one entry per value. The `hover` (if any) is prefixed to the hover of
 * each value. The `name` is used as the name of the density axis, or (in a multiple distributions graph) as the
 * cross-series name or the legend entry. A distribution which is not `is_shown` is left out of a multiple distributions
 * graph. The `color` overrides the configuration for this distribution; a `null` means the configuration default is
 * used.
 */
export declare class DistributionData {
	#private;
	/** Identifies this member of {@link AbstractPartData}. */
	readonly kind = "DistributionData";
	/** The name of the distribution. */
	name: string | null;
	/** Prefixed to the hover of each value. */
	hover: string | null;
	/** Whether to show the distribution at all (in a graph of multiple distributions). */
	is_shown: boolean;
	/** The color of the distribution. */
	color: string | null;
	/**
	 * Construct a {@link DistributionData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionDataOptions);
	/** The values whose distribution is shown; their title is the value axis title. */
	get values(): VectorValuesData;
	set values(value: VectorValuesDataInput);
	/** The names, hovers and mask of the values. */
	get points(): VectorEntitiesData;
	set points(value: VectorEntitiesDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionData}. A field which isn't given has its default. */
export interface DistributionDataOptions {
	/** The values whose distribution is shown; their title is the value axis title. */
	values?: VectorValuesDataInput;
	/** The names, hovers and mask of the values. */
	points?: VectorEntitiesDataInput;
	/** The name of the distribution. */
	name?: string | null;
	/** Prefixed to the hover of each value. */
	hover?: string | null;
	/** Whether to show the distribution at all (in a graph of multiple distributions). */
	is_shown?: boolean;
	/** The color of the distribution. */
	color?: string | null;
}
/**
 * The data for a single distribution graph: the `distribution` (see {@link DistributionData}), whose `is_shown` must be
 * `true`. By default, all the titles are empty. You can specify the overall `figure_title`. You can also specify the
 * `value_bands` offsets here, if they are more of a data than a configuration parameter in the specific graph. This
 * will override whatever is specified in the configuration.
 *
 * The `cumulative_bands` may only be specified if the `distribution.style` is `CumulativeDistribution`; their offsets
 * are fractions, from 0 to 1.
 */
export declare class DistributionGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "DistributionGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link DistributionGraphData} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionGraphDataOptions);
	/** The distribution to show. */
	get distribution(): DistributionData;
	set distribution(value: DistributionDataInput);
	/** Override the offsets of the value bands. */
	get value_bands(): BandsData;
	set value_bands(value: BandsDataInput);
	/** Override the offsets of the cumulative bands. */
	get cumulative_bands(): BandsData;
	set cumulative_bands(value: BandsDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionGraphData}. A field which isn't given has its default. */
export interface DistributionGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The distribution to show. */
	distribution?: DistributionDataInput;
	/** Override the offsets of the value bands. */
	value_bands?: BandsDataInput;
	/** Override the offsets of the cumulative bands. */
	cumulative_bands?: BandsDataInput;
}
/**
 * The data for a multiple distributions graph, a {@link DistributionData} per distribution. By default, all the titles
 * are empty. You can specify the overall `figure_title`. The value axis title is the title of the `values` of the
 * distributions: all the distributions that give one must give the same.
 *
 * If `order` is specified, we reorder the distributions accordingly. This allows controlling which distributions will
 * appear on top of the others.
 *
 * The `density_axis_title` titles the inner density axis. The `series_axis_title` titles the cross-series names axis
 * and may only be specified with separate sub-graphs (`sub_graphs.separate`). At most one of the two may be specified;
 * with separate sub-graphs, whichever is given is used to title the series axis.
 */
export declare class DistributionsGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "DistributionsGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/** The title of the axis showing the density. */
	density_axis_title: string | null;
	/** The title of the axis listing the distributions. */
	series_axis_title: string | null;
	/**
	 * Construct a {@link DistributionsGraphData} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionsGraphDataOptions);
	/** The distributions to show. */
	get distributions(): DistributionData[];
	set distributions(value: readonly DistributionDataInput[]);
	/** The order to show the distributions in. */
	get order(): IntegerArray | null;
	set order(value: NumbersInput | null);
	/** Override the offsets of the value bands. */
	get value_bands(): BandsData;
	set value_bands(value: BandsDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link DistributionsGraphData}. A field which isn't given has its default. */
export interface DistributionsGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The distributions to show. */
	distributions?: readonly DistributionDataInput[];
	/** The order to show the distributions in. */
	order?: NumbersInput | null;
	/** The title of the axis showing the density. */
	density_axis_title?: string | null;
	/** The title of the axis listing the distributions. */
	series_axis_title?: string | null;
	/** Override the offsets of the value bands. */
	value_bands?: BandsDataInput;
}
/**
 * A graph for visualizing a single distribution. See {@link DistributionGraphData} and {@link
 * DistributionGraphConfiguration}.
 */
export declare class DistributionGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "DistributionGraph";
	/**
	 * Construct a {@link DistributionGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionGraphOptions);
	/** What to display. */
	get data(): DistributionGraphData;
	set data(value: DistributionGraphDataInput);
	/** How to display it. */
	get configuration(): DistributionGraphConfiguration;
	set configuration(value: DistributionGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The values of the distribution, along the `value_axis`.
	 *
	 * @returns The view.
	 */
	distribution_axis_vector_fields(): AxisVectorFields;
	/**
	 * The entities of the points of the distribution.
	 *
	 * @returns The entities.
	 */
	distribution_entities(): VectorEntitiesData;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link DistributionGraph}. A field which isn't given has its default. */
export interface DistributionGraphOptions {
	/** What to display. */
	data?: DistributionGraphDataInput;
	/** How to display it. */
	configuration?: DistributionGraphConfigurationInput;
}
/**
 * A graph for visualizing multiple distributions. See {@link DistributionsGraphData} and {@link
 * DistributionsGraphConfiguration}.
 */
export declare class DistributionsGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "DistributionsGraph";
	/**
	 * Construct a {@link DistributionsGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: DistributionsGraphOptions);
	/** What to display. */
	get data(): DistributionsGraphData;
	set data(value: DistributionsGraphDataInput);
	/** How to display it. */
	get configuration(): DistributionsGraphConfiguration;
	set configuration(value: DistributionsGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The distributions. Each distribution has its own points.
	 *
	 * @param options The (0-based) index of the part.
	 *
	 * @returns The view of the part.
	 */
	distribution_part_fields(options: IndexOptions): DistributionPartFields;
	/**
	 * Append a {@link DistributionData} to `data.distributions`.
	 *
	 * @param distribution The new part. By default, each of its fields has its default.
	 *
	 * @returns The view of the new part.
	 */
	add_distribution(distribution?: DistributionDataInput): DistributionPartFields;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
}
/** The fields of a new {@link DistributionsGraph}. A field which isn't given has its default. */
export interface DistributionsGraphOptions {
	/** What to display. */
	data?: DistributionsGraphDataInput;
	/** How to display it. */
	configuration?: DistributionsGraphConfigurationInput;
}
/**
 * Specify where the tree of a heatmap side comes from.
 *
 *   - `GivenTree` uses the `hclust` of the arrangement.
 *   - `ClusteredTree` clusters the data (using the `linkage` and `metric`, and the `groups` and `arrange_by` of the
 *     arrangement).
 *   - `OrderTree` builds a tree around the target order, so the leaves are exactly the target order.
 *   - `SameTree` uses the tree of the other side. This can only be applied to square matrices and can't be specified
 *     for both sides.
 *
 * A tree is needed when any field depends on one: the dendogram is shown, a `tree_source` is specified, the
 * `order_source` is `GivenTreeOrder` or a tree-reorder, or an `hclust` is given. Otherwise no tree is built.
 */
export type TreeSource = "GivenTree" | "ClusteredTree" | "OrderTree" | "SameTree";
/**
 * Specify where the order of a heatmap side comes from.
 *
 *   - `GivenTreeOrder` uses the leaves of the given tree, as they are.
 *   - `BandedAntiRobinsonTreeReorder`, `GruvaeusWainerTreeReorder` and `RCompatibleTreeReorder` are tree-reorders. They
 *     reorder the branches of the tree and use its leaves.
 *   - `GruvaeusWainerTreeReorder` uses the heuristic of Gruvaeus and Wainer (1972), as R's `gclus::reorder.hclust`
 *     does. At each merge, it flips the branches so the two leaves where they meet are the nearest of the 4 choices. It
 *     starts from the order `RCompatibleTreeReorder` gives, so switching between the two never mirrors the side. This
 *     is the order of Slanter's `ehclust` with `branchorder = :optimal`. It is not the exact optimal leaf order.
 *   - `BandedAntiRobinsonTreeReorder` improves the order `GruvaeusWainerTreeReorder` gives by the banded anti-Robinson
 *     method of Earle and Hurley (2015), as R's `DendSer` does. It reverses and swaps the branches of merges to lower
 *     the cost of the whole order. The cost adds the distance of each 2 leaves at most a fifth of the leaves apart,
 *     weighted more the nearer they are. This is the order of Slanter's `ehclust` with `branchorder =
 *     :banded_anti_robinson`. It is slower than `GruvaeusWainerTreeReorder`.
 *   - `RCompatibleTreeReorder` orders the branches the way R's `hclust` does. The tighter branch of each merge goes
 *     first: a leaf before a merge, the lower index of two leaves, and the lower height of two merges. This is also
 *     Julia's `Clustering.hclust` with `branchorder = :r`.
 *   - `GivenOrder` uses the `order` of the entities.
 *   - `EntryOrder` uses the entries as they are.
 *   - `SlantedOrder` and `SlantedPreSquaredOrder` slant the data. The data is the `arrange_by` of the arrangement, or
 *     the entries. A slant orders the data so its mass lies near the diagonal. Under `SlantedOrder` the data is
 *     squared, so negative values count as mass. `SlantedPreSquaredOrder` uses the data itself as the mass, so it must
 *     be at least 0. With a log color scale, the entries are taken as their logs (see {@link ArrangementData}). Entries
 *     far from the diagonal are discounted in a second pass. A one-sided slant of the entries follows the other side's
 *     displayed order. A slant with a `SameOrder` on the other side gives both sides one order, so it must slant the
 *     entries. When both sides slant the entries, they slant them together, so they can't mix `SlantedOrder` and
 *     `SlantedPreSquaredOrder`.
 *   - `SameOrder` uses the order of the other side. This can only be applied to square matrices and can't be specified
 *     for both sides.
 *
 * The last five name a target order. When a tree is needed, the branches of a given, same or clustered tree are
 * reordered toward the target, so the final order only approximates the target. On a clustered side, numbered groups
 * and subgroups still come in the order of their numbers. The target orders only the entries inside each of them. An
 * `OrderTree` is built around the target, so the final order is the target.
 */
export type OrderSource = "GivenTreeOrder" | "BandedAntiRobinsonTreeReorder" | "GruvaeusWainerTreeReorder" | "RCompatibleTreeReorder" | "GivenOrder" | "EntryOrder" | "SlantedOrder" | "SlantedPreSquaredOrder" | "SameOrder";
/** Specify the linkage to use when performing hierarchical clustering. The default is `WardLinkage`. */
export type HeatmapLinkage = "SingleLinkage" | "AverageLinkage" | "CompleteLinkage" | "WardLinkage" | "WardPreSquaredLinkage";
/**
 * Specify the distance metric to use when clustering a heatmap side:
 *
 *   - `EuclideanMetric` is the straight-line distance (the default).
 *   - `CorrelationMetric` is 1 minus the Pearson correlation.
 *   - `CosineMetric` is 1 minus the cosine similarity.
 *   - `ManhattanMetric` is the sum of the absolute differences.
 *
 * A constant entry has no correlation, and an all-zero entry has no cosine similarity. Two constant entries (for
 * `CorrelationMetric`), or two all-zero entries (for `CosineMetric`), are at distance 0. Such an entry is at distance 1
 * from any other entry. So these entries cluster together. Only the values which take part in the placement count: when
 * the other side is cut, its hidden entries are left out (see {@link HeatmapSideConfiguration}).
 */
export type HeatmapMetric = "EuclideanMetric" | "CorrelationMetric" | "CosineMetric" | "ManhattanMetric";
/** Specify where the origin (row 1 column 1) should be displayed. The Plotly default is `HeatmapBottomLeft`. */
export type HeatmapOrigin = "HeatmapTopLeft" | "HeatmapTopRight" | "HeatmapBottomLeft" | "HeatmapBottomRight";
/**
 * Specify what the tick labels of a heatmap side show.
 *
 *   - `EntriesTicks` shows the name of each shown entry, if the entries have names (the default).
 *   - `GroupsTicks` shows the group of the entries, by its name or number.
 *   - `SubgroupsTicks` shows the subgroup of the entries, by its name or number.
 *
 * A group (or a subgroup) gets a label for each run of its entries in the shown order. The label is at the middle
 * between the centers of the first and the last entries of the run. A clustered side keeps each group in one run, and
 * each subgroup in one run within its group. A side with a given order may split a group into several runs. Hidden
 * entries aren't shown, so they don't split a run, and a group whose entries are all hidden gets no label. The names of
 * the entries are still the first line of each hover.
 */
export type TicksSource = "EntriesTicks" | "GroupsTicks" | "SubgroupsTicks";
/**
 * Configure one side (the rows or the columns) of a heatmap. The `title` is shown on the axis of the side, in the
 * `title_font`. The `annotations` are the sizes of the annotations shown next to the entries, and the
 * `annotations_font` is the font of their titles.
 *
 * A side may have at most `max_entries_per_pixel` shown entries per pixel of its net data area (see {@link
 * GraphSizes}). A figure too small for this is an error, and a figure whose size isn't specified grows to fit it.
 *
 * By default, the entries are labelled by their names from the {@link HeatmapSideData}, if they have any. A
 * `ticks_source` of `GroupsTicks` or `SubgroupsTicks` labels their groups or their subgroups instead (see {@link
 * TicksSource}). This requires the groups or the subgroups, and `show_ticks`. Set `show_ticks` to `false` to leave the
 * side unlabelled, which is what a side holding thousands of entries wants; the names are still the first line of each
 * hover. By default the labels are shown horizontally, and `ticks_angle` rotates them (relative to the axis, as in
 * {@link AxisConfiguration}). The titles of the other side's annotations line up with these labels, so they follow a
 * set `ticks_angle` too. By default, a title below an annotation stands up, so the titles of neighbouring annotations
 * don't overlap. The `ticks_font` is the font of the labels. A smaller size fits more labels.
 *
 * If `alternate_names` is set, every other label is on the opposite side of the heatmap. In the shown order, the 1st,
 * 3rd, ... are on the usual side (left of the rows, below the columns), and the 2nd, 4th, ... on the opposite side
 * (right of the rows, above the columns), outside the dendogram. Each label stays next to its entry, so labels have
 * twice the room of an entry. The labels of the groups or the subgroups alternate the same way. This requires
 * `show_ticks`.
 *
 * The layout of the side is an order, and optionally a tree for the dendogram. The `tree_source` says where the tree
 * comes from (see {@link TreeSource}) and the `order_source` says where the order comes from (see {@link OrderSource}).
 * A tree is needed when any field depends on one: the dendogram is shown, a `tree_source` is specified, the
 * `order_source` is `GivenTreeOrder` or a tree-reorder, or an `hclust` is given in the arrangement. Otherwise no tree
 * is built, and specifying `linkage` or `metric` is an error. Nothing that is specified is ever ignored.
 *
 * "Toward the target" means the branches of the tree are reordered to be as close as possible to the target order, so
 * the final order is the leaves and only approximates the target. "Around the target" means the tree is built so that
 * its leaves are exactly the target.
 *
 * | tree source   | `hclust`  | order source     | `order`      | final tree        | final order               |
 * |:------------- |:--------- |:---------------- |:------------ |:----------------- |:------------------------- |
 * | Given         | required  | `GivenTreeOrder` | forbidden    | given             | leaves, as is             |
 * | Given         | required  | tree-reorder     | forbidden    | given             | leaves, reordered         |
 * | Given         | required  | target-order     | `GivenOrder` | given             | leaves, toward the target |
 * | Same          | forbidden | `GivenTreeOrder` | forbidden    | the other side's  | leaves, as is             |
 * | Same          | forbidden | tree-reorder     | forbidden    | the other side's  | leaves, reordered         |
 * | Same          | forbidden | target-order     | `GivenOrder` | the other side's  | leaves, toward the target |
 * | Clustered     | forbidden | tree-reorder     | forbidden    | clustered         | leaves, reordered         |
 * | Clustered     | forbidden | target-order     | `GivenOrder` | clustered         | leaves, toward the target |
 * | Order         | forbidden | target-order     | `GivenOrder` | around the target | the target                |
 * | (none)        | forbidden | target-order     | `GivenOrder` |                   | the target                |
 * | anything else |           |                  |              | INVALID           |                           |
 *
 * The `order` column says which order source requires the `order` data; the other sources forbid it. In both tables,
 * the `order` is the `order` of the entities, or the order given by the `order_by` values of the arrangement (see
 * {@link ArrangementData}). The invalid remainder is `GivenTreeOrder` without a given or same tree, and `OrderTree`
 * with `GivenTreeOrder` or a tree-reorder, which is circular.
 *
 * `SameOrder` is a plain target-order. With `SameTree` it copies the layout of the other side; with `OrderTree` it
 * builds this side's tree around the other's order; with `ClusteredTree` it clusters toward it.
 *
 * A `SameTree` is the other side's final tree, after the other side reordered its branches. This side then reorders the
 * branches by its own order source. A slant of the entries of the other side alone follows this side's final order.
 * Then a `SameTree` with any order source other than `SameOrder` is circular if the other side builds an `OrderTree`
 * around that slant, or if this side's order source is `GivenTreeOrder`. Otherwise it copies the other side's tree as
 * it was built (given or clustered).
 *
 * Both sources default to `null`, which infers them from what is given:
 *
 * | `order` given | `hclust` given | tree needed | tree source     | order source                |
 * |:------------- |:-------------- |:----------- |:--------------- |:--------------------------- |
 * | no            | no             | no          | (none)          | `EntryOrder`                |
 * | no            | no             | yes         | `ClusteredTree` | `GruvaeusWainerTreeReorder` |
 * | yes           | no             | no          | (none)          | `GivenOrder`                |
 * | yes           | no             | yes         | `OrderTree`     | `GivenOrder`                |
 * | no            | yes            | always      | `GivenTree`     | `GivenTreeOrder`            |
 * | yes           | yes            | always      | `GivenTree`     | `GivenOrder`                |
 *
 * One source may be inferred while the other is explicit. An `order` with an explicit `ClusteredTree` infers
 * `GivenOrder` (cluster, then toward the given order). An explicit `SlantedOrder` with a dendogram infers `OrderTree`.
 * An explicit `SameOrder` with a tree needed and nothing given infers `SameTree`. An explicit `SameTree` infers
 * `SameOrder`.
 *
 * A `ClusteredTree` or an `OrderTree` is built using the `linkage` (by default, `WardLinkage`) and the `metric` (by
 * default, `EuclideanMetric`). A `BandedAntiRobinsonTreeReorder` or a `GruvaeusWainerTreeReorder` of a `GivenTree` or a
 * `SameTree` also uses the `metric` (and the `arrange_by` of the arrangement, if given) for the distances between the
 * leaves. Otherwise neither applies to a `GivenTree` or a `SameTree`, so specifying them for one is an error. Any
 * linkage works with any metric. Ward's linkage keeps its tree consistent for any distances, although only Euclidean
 * distances give it its meaning of the least increase of the variance.
 *
 * By default (`include_hidden` is `true`), hiding entries is purely visual: the placement sees all the entries of the
 * side, so hiding some does not move the rest. Set `include_hidden` to `false` to leave the hidden entries out of every
 * computation of the placement: out of this side's clustering or slant, and out of the data of the other side (whose
 * features they are). Either way the resulting order and tree (see {@link HeatmapGraphPlacement}) describe all the
 * entries. When the hidden entries were left out of a computed order, they come last, in their own order, each joined
 * to the root of the tree at the height of the root. A given order (without a tree) isn't moved by hiding. A tree given
 * in the `hclust` of the arrangement always keeps all the entries of its side. If its side doesn't copy the other side,
 * the given tree is used as is, and its side's hidden entries stay in the other side's data. A side which copies the
 * other side (by `SameOrder` or `SameTree`) uses the mask and the `include_hidden` of the other side, so it can't
 * specify its own `include_hidden`. Its given tree, if any, is then ordered toward the other side's final order of all
 * the entries.
 *
 * The placement of a side (its order, and its tree if it has one) is computed from these, and from nothing else:
 *
 * | A side's placement reads              | When                                                                    |
 * |:------------------------------------- |:----------------------------------------------------------------------- |
 * | its sources, as resolved              | always (see above)                                                      |
 * | its number of entries                 | always                                                                  |
 * | its `order`, or its `order_by` values | always, since they make its order source `GivenOrder`                   |
 * | its `hclust`                          | always, since it makes its tree source `GivenTree`                      |
 * | its `linkage`                         | when it builds a tree (`ClusteredTree` or `OrderTree`)                  |
 * | its `metric`                          | when it builds a tree, or reorders it by distances                      |
 * | its groups and subgroups              | when it builds a `ClusteredTree`                                        |
 * | its `arrange_by`, else the `entries`  | when it builds a tree, reorders it by distances, or is slanted          |
 * | its cut, and its `mask` if it is cut  | when it doesn't copy the other side                                     |
 * | the other side's cut                  | when it reads the `entries`                                             |
 * | the other side's cut                  | when it copies the other side                                           |
 * | whether the other has an `arrange_by` | when both sides are slanted, and it has no `arrange_by`                 |
 * | the other side's final order and tree | when it copies them, or follows the other side                          |
 * | the other side's tree as built        | when it copies it (`SameTree`), and the other side follows this side    |
 * | the other side's sources              | when they tie the sides (by `SameOrder`, `SameTree` or slanting)        |
 *
 * In this table, the sources of a side are those resolved from its `tree_source`, its `order_source` and what is given
 * (see above). Its `dendogram_size` only decides them, so it isn't read otherwise. The `order` and the `mask` belong to
 * the entities of a side. Its `hclust`, groups, subgroups, `order_by` values and `arrange_by` belong to its arrangement
 * (see {@link ArrangementData}). The `entries` are the values of the heatmap (see {@link HeatmapGraphData}). A side
 * reads them as their colors show them (see {@link ArrangementData}). So with a `log_base` in the colors `scale`,
 * reading the `entries` also reads the `log_base` and the `log_regularization` of the `scale`.
 *
 * Both sides slant the entries together when both are slanted, and neither has an `arrange_by`. They must then be
 * slanted the same way (`SlantedOrder` or `SlantedPreSquaredOrder`). Otherwise a slanted side with no `arrange_by`
 * follows the other side, unless the other side copies its order. A side which follows the other side slants against
 * the other side's final order.
 *
 * A side is cut when it has a `mask`, `include_hidden` is `false`, and it has no `hclust`, whatever its sources. So the
 * cut of a side depends on its `mask`, its `include_hidden` and its `hclust`. A side copying the other one is cut as
 * the side it copies. A cut copying side still keeps its given tree whole. The hidden entries of a cut side are left
 * out of the placement of both sides (their clustering, their slanting, and the distances of a
 * `BandedAntiRobinsonTreeReorder` or a `GruvaeusWainerTreeReorder`).
 *
 * So a side keeps its placement as long as nothing it reads changes. A side which copies or follows the other one reads
 * the other side's results, and not how they are computed. It also reads the other side's sources and cut, and whether
 * the other side has an `arrange_by`. Changing it alone doesn't change the other side, unless the change alters its
 * sources, its cut, or whether it has an `arrange_by`. The sources of a side decide what the other side computes: for
 * example, a slanted side computes its order with the other side when the other side copies it.
 *
 * Some combinations are forbidden because a side would read something computed from itself. Both sides can't copy each
 * other. A side with an `OrderTree` can't take its order from its tree (`GivenTreeOrder` or a tree-reorder), since the
 * tree is built around the order. A `SameTree` can't copy the tree of a side which slants against this side's final
 * order, if that tree is an `OrderTree` (built around that order), or if this side's order is `GivenTreeOrder` (the
 * leaves of the copied tree).
 *
 * If groups are specified for the entries in the {@link HeatmapSideData}, they can be used to constrain the clustering,
 * and/or to create visible gaps in the heatmap (between entries of different groups). The `groups_gap` is the width of
 * the blank gap between adjacent entries of different groups, in pixels. A gap of 0 is not shown.
 *
 * If subgroups are also specified, they are a second, finer level of grouping nested in the groups; each group is
 * contiguous, and within it each subgroup is contiguous. Their `subgroups_gap` works the same way, and defaults to 0
 * because the usual reason to specify subgroups is to constrain the clustering rather than to show gaps. A positive
 * `subgroups_gap` requires subgroups.
 *
 * Groups (or subgroups) which have no effect are rejected: if the side is not clustered, they must be shown with a gap,
 * or by the tick labels. The labels of the subgroups also show the groups, as a subgroup's run ends where its group's
 * run ends. Likewise, an `arrange_by` matrix (in the {@link HeatmapSideData}) must have an effect.
 *
 * The gaps are exact when the figure's size is set. Otherwise they are converted using Plotly's default size, and then
 * grow and shrink with the plot when it is resized, as the entries do.
 *
 * Each level is placed independently: a level specified by numbers is laid out in the order of these numbers, and a
 * level specified by names is laid out by the clustering, or toward the target order if there is one. Numbering both
 * levels therefore lays the entries out in the order of their (group, subgroup) pair, and numbering just the groups
 * keeps the groups in a fixed order while clustering the subgroups inside each of them. A target order never moves a
 * numbered level. It orders only what the numbers leave free.
 *
 * If you specify a positive `dendogram_size`, the tree (see above) is shown to the side of the data. The size is in
 * pixels. The default of 0 shows no dendogram.
 *
 * If a dendogram tree is shown, the `dendogram_line` can be used to control it. The default color is black. The
 * `is_filled` field shouldn't be set as it has no meaning here.
 */
export declare class HeatmapSideConfiguration {
	#private;
	/** The title of the axis. */
	title: string | null;
	/** Show the tick labels (by default, the names of the entries). */
	show_ticks: boolean;
	/** Show every other tick label on the opposite side of the heatmap. */
	alternate_names: boolean;
	/** What the tick labels show: the names of the entries, their groups, or their subgroups. */
	ticks_source: TicksSource;
	/** Where the tree of the entries comes from, if one is needed; by default, inferred from what is given. */
	tree_source: TreeSource | null;
	/** Where the order of the entries comes from; by default, inferred from what is given. */
	order_source: OrderSource | null;
	/** The linkage used when clustering the entries. */
	linkage: HeatmapLinkage | null;
	/**
	 * The distance metric used when clustering the entries, or ordering the branches of their tree by Gruvaeus and
	 * Wainer.
	 */
	metric: HeatmapMetric | null;
	/**
	 * Whether entries hidden by the mask take part in the placement. If so (the default), hiding is purely visual. If
	 * not, they are left out of this side's clustering or slant, and out of the other side's data, and they come last
	 * in a computed order. A given order isn't moved.
	 */
	include_hidden: boolean;
	/**
	 * Construct a {@link HeatmapSideConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: HeatmapSideConfigurationOptions);
	/** The font of the title. */
	get title_font(): FontConfiguration;
	set title_font(value: FontConfigurationInput);
	/** Rotate the tick labels by this angle, in degrees. */
	get ticks_angle(): number | null;
	set ticks_angle(value: number | null);
	/** The font of the tick labels. */
	get ticks_font(): FontConfiguration;
	set ticks_font(value: FontConfigurationInput);
	/** The size of the annotations shown next to the entries. */
	get annotations(): AnnotationSize;
	set annotations(value: AnnotationSizeInput);
	/** The font of the titles of the annotations. */
	get annotations_font(): FontConfiguration;
	set annotations_font(value: FontConfigurationInput);
	/** The gap between groups of entries, in pixels; 0 is no gap. */
	get groups_gap(): number;
	set groups_gap(value: number);
	/** The gap between subgroups of entries, in pixels; 0 is no gap. */
	get subgroups_gap(): number;
	set subgroups_gap(value: number);
	/** The size of the dendogram, in pixels; 0 is no dendogram. */
	get dendogram_size(): number;
	set dendogram_size(value: number);
	/** How to draw the dendogram. */
	get dendogram_line(): LineConfiguration;
	set dendogram_line(value: LineConfigurationInput);
	/** The most shown entries per pixel of the net data area; a smaller figure is an error. */
	get max_entries_per_pixel(): number;
	set max_entries_per_pixel(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link HeatmapSideConfiguration}. A field which isn't given has its default. */
export interface HeatmapSideConfigurationOptions {
	/** The title of the axis. */
	title?: string | null;
	/** The font of the title. */
	title_font?: FontConfigurationInput;
	/** Show the tick labels (by default, the names of the entries). */
	show_ticks?: boolean;
	/** Rotate the tick labels by this angle, in degrees. */
	ticks_angle?: number | null;
	/** The font of the tick labels. */
	ticks_font?: FontConfigurationInput;
	/** Show every other tick label on the opposite side of the heatmap. */
	alternate_names?: boolean;
	/** What the tick labels show: the names of the entries, their groups, or their subgroups. */
	ticks_source?: TicksSource;
	/** The size of the annotations shown next to the entries. */
	annotations?: AnnotationSizeInput;
	/** The font of the titles of the annotations. */
	annotations_font?: FontConfigurationInput;
	/** Where the tree of the entries comes from, if one is needed; by default, inferred from what is given. */
	tree_source?: TreeSource | null;
	/** Where the order of the entries comes from; by default, inferred from what is given. */
	order_source?: OrderSource | null;
	/** The linkage used when clustering the entries. */
	linkage?: HeatmapLinkage | null;
	/**
	 * The distance metric used when clustering the entries, or ordering the branches of their tree by Gruvaeus and
	 * Wainer.
	 */
	metric?: HeatmapMetric | null;
	/**
	 * Whether entries hidden by the mask take part in the placement. If so (the default), hiding is purely visual. If
	 * not, they are left out of this side's clustering or slant, and out of the other side's data, and they come last
	 * in a computed order. A given order isn't moved.
	 */
	include_hidden?: boolean;
	/** The gap between groups of entries, in pixels; 0 is no gap. */
	groups_gap?: number;
	/** The gap between subgroups of entries, in pixels; 0 is no gap. */
	subgroups_gap?: number;
	/** The size of the dendogram, in pixels; 0 is no dendogram. */
	dendogram_size?: number;
	/** How to draw the dendogram. */
	dendogram_line?: LineConfigurationInput;
	/** The most shown entries per pixel of the net data area; a smaller figure is an error. */
	max_entries_per_pixel?: number;
}
/**
 * Configure the entries of a heatmap. The `colors` map the values of the entries to colors. Due to Plotly's
 * limitations, only continuous color palettes are supported, and a `fixed` color can't be specified.
 */
export declare class EntriesConfiguration {
	#private;
	/**
	 * Construct an {@link EntriesConfiguration} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: EntriesConfigurationOptions);
	/** How to color the entries (only continuous palettes are supported). */
	get colors(): ColorsConfiguration;
	set colors(value: ColorsConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link EntriesConfiguration}. A field which isn't given has its default. */
export interface EntriesConfigurationOptions {
	/** How to color the entries (only continuous palettes are supported). */
	colors?: ColorsConfigurationInput;
}
/**
 * Configure a graph showing a heatmap.
 *
 * This displays a matrix of values using a rectangle at each position. Due to Plotly's limitations, you still have to
 * manually tweak the graph size for best results; there's no way to directly control the width and height of the
 * rectangles.
 *
 * The `entries` configure the entries (see {@link EntriesConfiguration}); the `rows` and `columns` configure each side
 * (see {@link HeatmapSideConfiguration}).
 */
export declare class HeatmapGraphConfiguration {
	#private;
	/** Identifies this member of {@link AbstractGraphConfiguration}. */
	readonly kind = "HeatmapGraphConfiguration";
	/** Where the first entry of the matrix is shown. */
	origin: HeatmapOrigin;
	/**
	 * Construct a {@link HeatmapGraphConfiguration} from its fields. Each field is checked (and converted) as when it
	 * is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: HeatmapGraphConfigurationOptions);
	/** How to size the overall figure. */
	get figure(): FigureConfiguration;
	set figure(value: FigureConfigurationInput);
	/** How to show the entries. */
	get entries(): EntriesConfiguration;
	set entries(value: EntriesConfigurationInput);
	/** How to show the rows. */
	get rows(): HeatmapSideConfiguration;
	set rows(value: HeatmapSideConfigurationInput);
	/** How to show the columns. */
	get columns(): HeatmapSideConfiguration;
	set columns(value: HeatmapSideConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link HeatmapGraphConfiguration}. A field which isn't given has its default. */
export interface HeatmapGraphConfigurationOptions {
	/** How to size the overall figure. */
	figure?: FigureConfigurationInput;
	/** How to show the entries. */
	entries?: EntriesConfigurationInput;
	/** How to show the rows. */
	rows?: HeatmapSideConfigurationInput;
	/** How to show the columns. */
	columns?: HeatmapSideConfigurationInput;
	/** Where the first entry of the matrix is shown. */
	origin?: HeatmapOrigin;
}
/**
 * The data of one side (the rows or the columns) of a {@link HeatmapGraphData}. The `entities` hold the names, hovers,
 * mask and order of the entries; their names are shown as the tick labels, titled by the `title` of the side
 * configuration. The `arrangement` holds what else the entries are arranged by. The `annotations` are shown next to the
 * entries, in reading order: the rows' annotations left to right, and the columns' annotations top to bottom. If
 * `annotations_order` is specified, they are shown in that order; it describes all the annotations, including the ones
 * that are not `is_shown`.
 *
 * Hidden entries (see the mask of {@link VectorEntitiesData}) are not drawn, but they are still part of the data: the
 * clustering sees them (unless the side is cut, see {@link HeatmapSideConfiguration}), and the order (a permutation or
 * a tree) always describes all the entries, hidden ones included. This way the order computed for one graph (see {@link
 * HeatmapGraphPlacement}) can be given to another graph of the same data, whether or not the two hide the same entries.
 * At least one entry must be shown.
 */
export declare class HeatmapSideData {
	#private;
	/**
	 * Construct a {@link HeatmapSideData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: HeatmapSideDataOptions);
	/** The names (shown as the tick labels), hovers, mask and order of the entries. */
	get entities(): VectorEntitiesData;
	set entities(value: VectorEntitiesDataInput);
	/** What else the entries are arranged by. */
	get arrangement(): ArrangementData;
	set arrangement(value: ArrangementDataInput);
	/** Annotations shown next to the entries. */
	get annotations(): AnnotationData[];
	set annotations(value: readonly AnnotationDataInput[]);
	/** The order to show the annotations in. */
	get annotations_order(): IntegerArray | null;
	set annotations_order(value: NumbersInput | null);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link HeatmapSideData}. A field which isn't given has its default. */
export interface HeatmapSideDataOptions {
	/** The names (shown as the tick labels), hovers, mask and order of the entries. */
	entities?: VectorEntitiesDataInput;
	/** What else the entries are arranged by. */
	arrangement?: ArrangementDataInput;
	/** Annotations shown next to the entries. */
	annotations?: readonly AnnotationDataInput[];
	/** The order to show the annotations in. */
	annotations_order?: NumbersInput | null;
}
/**
 * The data for a graph showing a heatmap (matrix) of entries.
 *
 * This is shown as a 2D image where each matrix entry is a small rectangle with some color. Due to Plotly limitation,
 * colors must be continuous. The `entries` values are required; their title is the title of the colors scale. The
 * `cells` hold the hovers of the entries. The hover for each rectangle is a combination of the hovers of the cell, of
 * its row and of its column.
 *
 * The `rows` and `columns` hold the data of each side (see {@link HeatmapSideData}). A cell is shown if both its row
 * and its column are shown; there is no mask of its own. The values of the hidden cells still take part in the range of
 * the colors scale, unless `include_hidden` is disabled in the `entries.colors.scale` of the configuration.
 *
 * The `order` of the entities of each side and the `hclust` of its arrangement (see {@link ArrangementData}) take part
 * in the layout of the side as described in {@link HeatmapSideConfiguration}. The `groups` and `subgroups` of the
 * arrangement constrain a `ClusteredTree`. They can still be specified to denote gaps in the heatmap, even when they do
 * not impact the tree and/or order.
 */
export declare class HeatmapGraphData {
	#private;
	/** Identifies this member of {@link AbstractGraphData}. */
	readonly kind = "HeatmapGraphData";
	/** The title of the figure. */
	figure_title: string | null;
	/**
	 * Construct a {@link HeatmapGraphData} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: HeatmapGraphDataOptions);
	/** The value of each entry, a row per row and a column per column; their title is the colors legend title. */
	get entries(): MatrixValuesData;
	set entries(value: MatrixValuesDataInput);
	/** The hovers of the entries. */
	get cells(): MatrixEntitiesData;
	set cells(value: MatrixEntitiesDataInput);
	/** The data of the rows. */
	get rows(): HeatmapSideData;
	set rows(value: HeatmapSideDataInput);
	/** The data of the columns. */
	get columns(): HeatmapSideData;
	set columns(value: HeatmapSideDataInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link HeatmapGraphData}. A field which isn't given has its default. */
export interface HeatmapGraphDataOptions {
	/** The title of the figure. */
	figure_title?: string | null;
	/** The value of each entry, a row per row and a column per column; their title is the colors legend title. */
	entries?: MatrixValuesDataInput;
	/** The hovers of the entries. */
	cells?: MatrixEntitiesDataInput;
	/** The data of the rows. */
	rows?: HeatmapSideDataInput;
	/** The data of the columns. */
	columns?: HeatmapSideDataInput;
}
/** A graph showing a heatmap. See {@link HeatmapGraphData} and {@link HeatmapGraphConfiguration}. */
export declare class HeatmapGraph {
	#private;
	/** Identifies this member of {@link Graph}. */
	readonly kind = "HeatmapGraph";
	/**
	 * Construct a {@link HeatmapGraph} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields. A field which isn't given has its default.
	 */
	constructor(options?: HeatmapGraphOptions);
	/** What to display. */
	get data(): HeatmapGraphData;
	set data(value: HeatmapGraphDataInput);
	/** How to display it. */
	get configuration(): HeatmapGraphConfiguration;
	set configuration(value: HeatmapGraphConfigurationInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
	/**
	 * The entries of the heatmap, colored by the `entries.colors`. This also gives access to the entities of the rows
	 * and of the columns, so a source can add hovers per cell, per row and per column.
	 *
	 * @returns The view.
	 */
	entries_matrix_fields(): MatrixFields;
	/**
	 * The entities of the rows, shared by all their roles.
	 *
	 * @returns The entities.
	 */
	rows_entities(): VectorEntitiesData;
	/**
	 * The entities of the columns, shared by all their roles.
	 *
	 * @returns The entities.
	 */
	columns_entities(): VectorEntitiesData;
	/**
	 * The arrangement of the rows: the tree, groups and matrix they are arranged by.
	 *
	 * @returns The arrangement.
	 */
	rows_arrangement(): ArrangementData;
	/**
	 * The arrangement of the columns: the tree, groups and matrix they are arranged by.
	 *
	 * @returns The arrangement.
	 */
	columns_arrangement(): ArrangementData;
	/**
	 * The side of the rows: its data, configuration and placement.
	 *
	 * @returns The view.
	 */
	rows_side(): HeatmapSide;
	/**
	 * The side of the columns: its data, configuration and placement.
	 *
	 * @returns The view.
	 */
	columns_side(): HeatmapSide;
	/**
	 * The annotations of the rows, which share the entities of the rows.
	 *
	 * @param options The (0-based) index of the annotation.
	 *
	 * @returns The view of its colors.
	 */
	rows_annotations_colors_vector_fields(options: IndexOptions): ColorsVectorFields;
	/**
	 * Append an {@link AnnotationData} to `data.rows.annotations`.
	 *
	 * @param rows_annotation The new part. By default, each of its fields has its default.
	 *
	 * @returns The (0-based) index of the new annotation.
	 */
	add_rows_annotation(rows_annotation?: AnnotationDataInput): number;
	/**
	 * The annotations of the columns, which share the entities of the columns.
	 *
	 * @param options The (0-based) index of the annotation.
	 *
	 * @returns The view of its colors.
	 */
	columns_annotations_colors_vector_fields(options: IndexOptions): ColorsVectorFields;
	/**
	 * Append an {@link AnnotationData} to `data.columns.annotations`.
	 *
	 * @param columns_annotation The new part. By default, each of its fields has its default.
	 *
	 * @returns The (0-based) index of the new annotation.
	 */
	add_columns_annotation(columns_annotation?: AnnotationDataInput): number;
	/**
	 * The groups of the rows. The groups have no title.
	 *
	 * @returns The view.
	 */
	rows_groups_vector_data_fields(): VectorDataFields;
	/**
	 * The subgroups of the rows. The subgroups have no title.
	 *
	 * @returns The view.
	 */
	rows_subgroups_vector_data_fields(): VectorDataFields;
	/**
	 * The values to order the rows by. The values have no title.
	 *
	 * @returns The view.
	 */
	rows_order_by_vector_data_fields(): VectorDataFields;
	/**
	 * The groups of the columns. The groups have no title.
	 *
	 * @returns The view.
	 */
	columns_groups_vector_data_fields(): VectorDataFields;
	/**
	 * The subgroups of the columns. The subgroups have no title.
	 *
	 * @returns The view.
	 */
	columns_subgroups_vector_data_fields(): VectorDataFields;
	/**
	 * The values to order the columns by. The values have no title.
	 *
	 * @returns The view.
	 */
	columns_order_by_vector_data_fields(): VectorDataFields;
	/**
	 * A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It shares the
	 * arrays and matrices of this graph. This graph stays as it was.
	 *
	 * @returns The new graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes(): this;
	/**
	 * Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap.
	 *
	 * @returns This graph.
	 *
	 * @throws {InvalidGraphError} If the graph is of a kind which has no axes to flip.
	 */
	flip_axes_in_place(): this;
	/**
	 * A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a field of
	 * the clone, or of a struct it holds, leaves this graph as it is.
	 *
	 * @returns The clone.
	 */
	clone_sharing_data(): this;
	/**
	 * The wire message of this graph, as {@link to_wire} writes it, with `graph` as its name in error paths.
	 *
	 * @returns The text of the message, and its binary buffers.
	 *
	 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
	 */
	to_wire(): Wire;
	/**
	 * Validate this graph: the values it holds (as `check` does), then its data against its configuration (as `compile`
	 * does). It lays nothing out. The paths in the errors start with `graph`.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn.
	 */
	validate(): void;
	/**
	 * Compile this graph to its Plotly figure, with its sizes and its kind. A heatmap graph is placed first. The
	 * renderer keeps the placements of the sides it placed last, and reuses a side which didn't change.
	 *
	 * @param options The options: the size of the figure's free dimensions.
	 *
	 * @returns The figure.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes.
	 */
	compile(options?: CompileOptions): Promise<GraphFigure>;
	/**
	 * Render this graph as a drawing in a format. A PNG, an SVG or a PDF is of the graph as a page shows it, at the
	 * size of its free dimensions, as Plotly exports it. A PNG and an SVG hold where the graph's data is drawn. An HTML
	 * page shows the graph at each size it is shown at.
	 *
	 * @param options The options: the format, and the size of the figure's free dimensions.
	 *
	 * @returns The drawing.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length for a dimension which the
	 * graph's configuration fixes, or any length for an HTML page.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: RenderOptions): Promise<Drawing>;
	/**
	 * Show this graph in an element of a page, interactively, with Plotly. The graph is laid out at each size of the
	 * element. Its Plotly toolbar's download button downloads the files which `render` and `save` make. "Showing a
	 * graph" in the usage page says how the shown graph behaves.
	 *
	 * @param element The element. It may hold nothing else.
	 *
	 * @param options The options: the base path of the downloads, and what a host gives (e.g. its own buttons). The
	 * size may give no length.
	 *
	 * @returns The shown graph, to close when it is no longer shown.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or if the size gives a length.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	show(element: HTMLElement, options?: ShowOptions): Promise<ShownGraph>;
	/**
	 * Render this graph as a drawing (see `render`), then save the drawing: the browser downloads its file (see the
	 * drawing's `save`). By default, the format is the one `set_figure_defaults` sets, which is first a PNG, and the
	 * base path is the graph kind's (e.g. `heatmap`).
	 *
	 * @param options The options: the format, the size of the figure's free dimensions, and the base path.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn, or the size gives a length it can't, or a directory is
	 * given, or the base path has a directory part or ends with the suffix of a format, or if this page already saved a
	 * file of the name.
	 *
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	save(options?: SaveOptions): Promise<void>;
	/**
	 * The graph's kind and a hint to show it (e.g. `PointsGraph (use .show() to show the graph)`), as every language
	 * prints a graph.
	 *
	 * @returns The text.
	 */
	toString(): string;
	/**
	 * The size in pixels of the data area of this graph whose cells are of a size (in pixels, possibly less than one).
	 * The columns give the width, and the rows the height. Each is the cell's size times the number of the side's shown
	 * entries, plus the gaps between its groups, rounded up. A `null` dimension stays `null`. The graph is placed
	 * first. Set the result as the figure's `data_size` to show the cells at this size. Compute it again whenever the
	 * shown entries or their groups change.
	 *
	 * @param options The options: the size of the cells.
	 *
	 * @returns The size of the data area.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn or placed, or a cell size isn't above zero.
	 */
	data_size(options: DataSizeOptions): Promise<MaybePixelSize>;
	/**
	 * The size in pixels of the cells of this graph whose data area is of a size, the reverse of `data_size`. The
	 * columns give the width, and the rows the height. Each is what the gaps between the side's groups leave of the
	 * data area, divided by the number of the side's shown entries, as a 32-bit float. The graph is placed first.
	 *
	 * @param options The options: the size of the data area.
	 *
	 * @returns The size of the cells.
	 *
	 * @throws {InvalidGraphError} If the graph can't be drawn or placed, or the data size isn't above the gaps.
	 */
	cell_size(options: CellSizeOptions): Promise<FloatSize>;
}
/** The fields of a new {@link HeatmapGraph}. A field which isn't given has its default. */
export interface HeatmapGraphOptions {
	/** What to display. */
	data?: HeatmapGraphDataInput;
	/** How to display it. */
	configuration?: HeatmapGraphConfigurationInput;
}
/** A rectangle in a figure, in whole pixels. Its `left` and `top` are measured from the figure's top-left corner. */
export declare class PixelRectangle {
	#private;
	/**
	 * Construct a {@link PixelRectangle} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: PixelRectangleOptions);
	/** The left edge. */
	get left(): number;
	set left(value: number);
	/** The top edge. */
	get top(): number;
	set top(value: number);
	/** The width. */
	get width(): number;
	set width(value: number);
	/** The height. */
	get height(): number;
	set height(value: number);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link PixelRectangle}. */
export interface PixelRectangleOptions {
	/** The left edge. */
	left: number;
	/** The top edge. */
	top: number;
	/** The width. */
	width: number;
	/** The height. */
	height: number;
}
/**
 * The sizes of the figure of a graph, in pixels, as the figure was laid out when it was drawn. Along each axis the
 * figure holds the margins, the plot's area they leave, and within it the data area, beside the annotations and the
 * dendrogram (if any).
 */
export declare class GraphSizes {
	#private;
	/**
	 * Construct a {@link GraphSizes} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: GraphSizesOptions);
	/** The size of the whole figure. */
	get figure(): PixelSize;
	set figure(value: PixelSizeInput);
	/**
	 * The plot's area, which the margins leave in the figure. Its `left` and `top` are the left and top margins. The
	 * right margin (which includes the side panel of the legends and color scales) is the rest of the figure's width,
	 * and the bottom margin the rest of its height.
	 */
	get plot(): PixelRectangle;
	set plot(value: PixelRectangleInput);
	/**
	 * The data area, which is the plot's area less what the graph spends beside it on annotations and dendrograms. It
	 * includes the gaps between groups of entries or between sub-graphs. The annotations between the two sides of a
	 * mirrored series bars graph are such a gap. A configured `data_size` (see {@link FigureConfiguration}) is the size
	 * of this area.
	 */
	get data(): PixelRectangle;
	set data(value: PixelRectangleInput);
	/**
	 * The part of the data area which the data is drawn in. Usually this is all of it. A scatter graph with the
	 * `same_scale` and explicit ranges on both axes is the exception, when its figure's size is known (an image's
	 * always is). Its data is drawn in a part of the data area, so that a unit has the same length on both axes. This
	 * part starts at the data area's left and top. SVG and PNG images and HTML pages hold it.
	 */
	get used_data(): PixelRectangle;
	set used_data(value: PixelRectangleInput);
	/** The size of the net data area, which is the data area less these gaps. */
	get net_data(): PixelSize;
	set net_data(value: PixelSizeInput);
	/**
	 * The size of the smallest figure whose net data area is large enough (see the `minimal_net_data_size` of the
	 * {@link FigureConfiguration}, the `max_entries_per_pixel` of the sides of a heatmap, and the `same_scale` of a
	 * scatter graph).
	 */
	get minimal(): PixelSize;
	set minimal(value: PixelSizeInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link GraphSizes}. */
export interface GraphSizesOptions {
	/** The size of the whole figure. */
	figure: PixelSizeInput;
	/**
	 * The plot's area, which the margins leave in the figure. Its `left` and `top` are the left and top margins. The
	 * right margin (which includes the side panel of the legends and color scales) is the rest of the figure's width,
	 * and the bottom margin the rest of its height.
	 */
	plot: PixelRectangleInput;
	/**
	 * The data area, which is the plot's area less what the graph spends beside it on annotations and dendrograms. It
	 * includes the gaps between groups of entries or between sub-graphs. The annotations between the two sides of a
	 * mirrored series bars graph are such a gap. A configured `data_size` (see {@link FigureConfiguration}) is the size
	 * of this area.
	 */
	data: PixelRectangleInput;
	/**
	 * The part of the data area which the data is drawn in. Usually this is all of it. A scatter graph with the
	 * `same_scale` and explicit ranges on both axes is the exception, when its figure's size is known (an image's
	 * always is). Its data is drawn in a part of the data area, so that a unit has the same length on both axes. This
	 * part starts at the data area's left and top. SVG and PNG images and HTML pages hold it.
	 */
	used_data: PixelRectangleInput;
	/** The size of the net data area, which is the data area less these gaps. */
	net_data: PixelSizeInput;
	/**
	 * The size of the smallest figure whose net data area is large enough (see the `minimal_net_data_size` of the
	 * {@link FigureConfiguration}, the `max_entries_per_pixel` of the sides of a heatmap, and the `same_scale` of a
	 * scatter graph).
	 */
	minimal: PixelSizeInput;
}
/**
 * The format of a drawing of a graph:
 *
 *   - `PngFormat` is a PNG image.
 *   - `SvgFormat` is an SVG image.
 *   - `PdfFormat` is a PDF document.
 *   - `HtmlFormat` is a small page, which loads its scripts from the web.
 *   - `StandaloneHtmlFormat` is a standalone page, which holds its scripts.
 */
export type DrawingFormat = "PngFormat" | "SvgFormat" | "PdfFormat" | "HtmlFormat" | "StandaloneHtmlFormat";
/**
 * Where the entries of one side of a heatmap were put: their final order, and the tree they were put by, if one was
 * needed. These describe the order of the data, not the order it is displayed in. Applying the `origin` is up to
 * whoever shows the graph, as is skipping the hidden entries (the order and the tree include them).
 */
export declare class SidePlacement {
	#private;
	/** The tree of the entries, or `null` if no tree was needed (see the {@link TreeSource}). */
	hclust: Tree | null;
	/**
	 * Construct a {@link SidePlacement} from its fields. Each field is checked (and converted) as when it is set.
	 *
	 * @param options The fields.
	 */
	constructor(options: SidePlacementOptions);
	/**
	 * The order of the entries of the data, that is, the index of the original entry shown at each position. This is
	 * always a permutation of the indices of the entries, which for a side that isn't reordered at all is the identity.
	 */
	get order(): IntegerArray;
	set order(value: NumbersInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link SidePlacement}. */
export interface SidePlacementOptions {
	/**
	 * The order of the entries of the data, that is, the index of the original entry shown at each position. This is
	 * always a permutation of the indices of the entries, which for a side that isn't reordered at all is the identity.
	 */
	order: NumbersInput;
	/** The tree of the entries, or `null` if no tree was needed (see the {@link TreeSource}). */
	hclust: Tree | null;
}
/** The computed placement of the rows and of the columns of a heatmap graph, as returned by drawing the graph. */
export declare class HeatmapGraphPlacement {
	#private;
	/**
	 * Construct a {@link HeatmapGraphPlacement} from its fields. Each field is checked (and converted) as when it is
	 * set.
	 *
	 * @param options The fields.
	 */
	constructor(options: HeatmapGraphPlacementOptions);
	/** The placement of the rows. */
	get rows(): SidePlacement;
	set rows(value: SidePlacementInput);
	/** The placement of the columns. */
	get columns(): SidePlacement;
	set columns(value: SidePlacementInput);
	/**
	 * Check this value, and every value it holds, recursively. This catches what JavaScript code put in a plain field,
	 * or in an array in place. It fails at the first wrong value, naming its path.
	 *
	 * @param path The path of this value, in the errors.
	 */
	check(path?: string): void;
}
/** The fields of a new {@link HeatmapGraphPlacement}. */
export interface HeatmapGraphPlacementOptions {
	/** The placement of the rows. */
	rows: SidePlacementInput;
	/** The placement of the columns. */
	columns: SidePlacementInput;
}
/** A {@link PixelSize}, an array of its fields in order, or an object of them. */
export type PixelSizeInput = PixelSize | readonly [
	width: number,
	height: number
] | PixelSizeOptions;
/** A {@link MaybePixelSize}, an array of its fields in order, or an object of them. */
export type MaybePixelSizeInput = MaybePixelSize | readonly [
	width: number | null,
	height: number | null
] | MaybePixelSizeOptions;
/** A {@link MarginsConfiguration}, an array of its fields in order, or an object of them. */
export type MarginsConfigurationInput = MarginsConfiguration | readonly [
	left: number,
	bottom: number,
	right: number,
	top: number
] | MarginsConfigurationOptions;
/** A {@link FontConfiguration}, an array of its fields in order, or an object of them. */
export type FontConfigurationInput = FontConfiguration | readonly [
	size: number,
	is_bold: boolean,
	is_italic: boolean
] | FontConfigurationOptions;
/** A {@link BundledFont}, an array of its fields in order, or an object of them. */
export type BundledFontInput = BundledFont | readonly [
	family: string,
	url: string,
	integrity: string,
	is_bold: boolean,
	is_italic: boolean
] | BundledFontOptions;
/** A {@link FigureConfiguration}, an array of its fields in order, or an object of them. */
export type FigureConfigurationInput = FigureConfiguration | readonly [
	margins: MarginsConfigurationInput,
	size: MaybePixelSizeInput,
	data_size: MaybePixelSizeInput,
	minimal_net_data_size: PixelSizeInput,
	background_color: string,
	paper_color: string,
	title_font: FontConfigurationInput,
	legends_gap: number,
	font_family: string,
	fonts: readonly BundledFontInput[]
] | FigureConfigurationOptions;
/** A {@link ScaleConfiguration}, an array of its fields in order, or an object of them. */
export type ScaleConfigurationInput = ScaleConfiguration | readonly [
	minimum: number | null,
	maximum: number | null,
	include_hidden: boolean,
	log_base: LogBase | null,
	log_regularization: number,
	percent: boolean,
	ticks_digits: number | null
] | ScaleConfigurationOptions;
/** An {@link AxisConfiguration}, an array of its fields in order, or an object of them. */
export type AxisConfigurationInput = AxisConfiguration | readonly [
	scale: ScaleConfigurationInput,
	position: AxisPosition,
	position_value: number | null,
	show_ticks: boolean,
	ticks_angle: number | null,
	ticks_font: FontConfigurationInput,
	show_grid: boolean,
	grid_color: string,
	title: string | null,
	title_font: FontConfigurationInput
] | AxisConfigurationOptions;
/** A {@link LineConfiguration}, an array of its fields in order, or an object of them. */
export type LineConfigurationInput = LineConfiguration | readonly [
	width: number | null,
	style: LineStyle | null,
	is_filled: boolean,
	color: string | null
] | LineConfigurationOptions;
/** A {@link BandConfiguration}, an array of its fields in order, or an object of them. */
export type BandConfigurationInput = BandConfiguration | readonly [
	offset: number | null,
	line: LineConfigurationInput
] | BandConfigurationOptions;
/** A {@link BandsConfiguration}, an array of its fields in order, or an object of them. */
export type BandsConfigurationInput = BandsConfiguration | readonly [
	low: BandConfigurationInput,
	middle: BandConfigurationInput,
	high: BandConfigurationInput
] | BandsConfigurationOptions;
/** A {@link BandsData}, an array of its fields in order, or an object of them. */
export type BandsDataInput = BandsData | readonly [
	low_offset: number | null,
	middle_offset: number | null,
	high_offset: number | null
] | BandsDataOptions;
/** A {@link Palette}, or one of its shorthands. */
export type PaletteInput = Palette | string | ReadonlyMap<string, string> | Readonly<Record<string, string>> | readonly (readonly [
	number,
	string
])[];
/** A {@link NumericPalette}, or one of its shorthands. */
export type NumericPaletteInput = NumericPalette | string | readonly (readonly [
	number,
	string
])[];
/** A {@link LegendConfiguration}, an array of its fields in order, or an object of them. */
export type LegendConfigurationInput = LegendConfiguration | readonly [
	show: boolean,
	width: number | null,
	height: number | null,
	column: number | null,
	order: number | null,
	font: FontConfigurationInput,
	title_font: FontConfigurationInput
] | LegendConfigurationOptions;
/** A {@link SizesConfiguration}, an array of its fields in order, or an object of them. */
export type SizesConfigurationInput = SizesConfiguration | readonly [
	fixed: number | null,
	scale: ScaleConfigurationInput,
	smallest: number,
	span: number,
	legend: LegendConfigurationInput,
	title: string | null
] | SizesConfigurationOptions;
/** A {@link ColorsConfiguration}, an array of its fields in order, or an object of them. */
export type ColorsConfigurationInput = ColorsConfiguration | readonly [
	palette: PaletteInput | null,
	fixed: string | null,
	by_density: boolean,
	scale: ScaleConfigurationInput,
	legend: LegendConfigurationInput,
	title: string | null
] | ColorsConfigurationOptions;
/** A {@link VectorValuesData}, an array of its fields in order, or an object of them. */
export type VectorValuesDataInput = VectorValuesData | readonly [
	vector: NumbersInput | readonly string[] | null,
	title: string | null
] | VectorValuesDataOptions;
/** A {@link HoverFormat}, or one of its shorthands. */
export type HoverFormatInput = HoverFormat;
/** A {@link BaseHoverFormat}, or one of its shorthands. */
export type BaseHoverFormatInput = BaseHoverFormat;
/** A {@link VectorHoverLine}, or one of its shorthands. */
export type VectorHoverLineInput = VectorHoverLine | string[];
/** A {@link MatrixHoverLine}, or one of its shorthands. */
export type MatrixHoverLineInput = MatrixHoverLine | Matrix<string[]> | readonly (readonly string[])[];
/** A {@link VectorEntitiesData}, an array of its fields in order, or an object of them. */
export type VectorEntitiesDataInput = VectorEntitiesData | readonly [
	names: string[] | null,
	hover_lines: readonly VectorHoverLineInput[],
	mask: boolean[] | null,
	order: NumbersInput | null
] | VectorEntitiesDataOptions;
/** An {@link ArrangementData}, an array of its fields in order, or an object of them. */
export type ArrangementDataInput = ArrangementData | readonly [
	hclust: Tree | null,
	groups: VectorValuesDataInput,
	subgroups: VectorValuesDataInput,
	order_by: VectorValuesDataInput,
	arrange_by: Matrix<NumberArray> | readonly ArrayLike<number>[] | null
] | ArrangementDataOptions;
/** A {@link MatrixValuesData}, an array of its fields in order, or an object of them. */
export type MatrixValuesDataInput = MatrixValuesData | readonly [
	matrix: Matrix<NumberArray> | readonly ArrayLike<number>[] | null,
	title: string | null
] | MatrixValuesDataOptions;
/** A {@link MatrixEntitiesData}, an array of its fields in order, or an object of them. */
export type MatrixEntitiesDataInput = MatrixEntitiesData | readonly [
	hover_lines: readonly MatrixHoverLineInput[]
] | MatrixEntitiesDataOptions;
/** An {@link AnnotationData}, an array of its fields in order, or an object of them. */
export type AnnotationDataInput = AnnotationData | readonly [
	values: VectorValuesDataInput,
	colors: ColorsConfigurationInput,
	is_shown: boolean
] | AnnotationDataOptions;
/** An {@link AnnotationSize}, an array of its fields in order, or an object of them. */
export type AnnotationSizeInput = AnnotationSize | readonly [
	size: number,
	gap: number
] | AnnotationSizeOptions;
/** A {@link SubGraphsConfiguration}, an array of its fields in order, or an object of them. */
export type SubGraphsConfigurationInput = SubGraphsConfiguration | readonly [
	separate: boolean,
	gap: number,
	minimal_size: number
] | SubGraphsConfigurationOptions;
/** A {@link ScattersConfiguration}, an array of its fields in order, or an object of them. */
export type ScattersConfigurationInput = ScattersConfiguration | readonly [
	colors: ColorsConfigurationInput,
	sizes: SizesConfigurationInput,
	outline_width: number,
	outline_color: string
] | ScattersConfigurationOptions;
/** A {@link LabelsConfiguration}, an array of its fields in order, or an object of them. */
export type LabelsConfigurationInput = LabelsConfiguration | readonly [
	font: FontConfigurationInput,
	color: string | null,
	background_color: string | null,
	border: LineConfigurationInput,
	line: LineConfigurationInput
] | LabelsConfigurationOptions;
/** A {@link PointsGraphConfiguration}, an array of its fields in order, or an object of them. */
export type PointsGraphConfigurationInput = PointsGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	x_axis: AxisConfigurationInput,
	y_axis: AxisConfigurationInput,
	same_scale: boolean,
	points: ScattersConfigurationInput,
	points_title: string | null,
	labels: LabelsConfigurationInput,
	borders: ScattersConfigurationInput,
	edges: ScattersConfigurationInput,
	edges_style: LineStyle,
	edges_over_points: boolean,
	vertical_bands: BandsConfigurationInput,
	horizontal_bands: BandsConfigurationInput,
	diagonal_bands: BandsConfigurationInput
] | PointsGraphConfigurationOptions;
/** A {@link PointsData}, an array of its fields in order, or an object of them. */
export type PointsDataInput = PointsData | readonly [
	colors: VectorValuesDataInput,
	sizes: VectorValuesDataInput,
	entities: VectorEntitiesDataInput,
	label_directions: (LabelDirection | null)[] | null
] | PointsDataOptions;
/** A {@link BordersData}, an array of its fields in order, or an object of them. */
export type BordersDataInput = BordersData | readonly [
	colors: VectorValuesDataInput,
	sizes: VectorValuesDataInput,
	mask: boolean[] | null
] | BordersDataOptions;
/** An {@link Edge}, an array of its fields in order, or an object of them. */
export type EdgeInput = Edge | readonly [
	source: Index,
	target: Index
] | EdgeOptions;
/** An {@link EdgesData}, an array of its fields in order, or an object of them. */
export type EdgesDataInput = EdgesData | readonly [
	points: readonly EdgeInput[] | null,
	colors: VectorValuesDataInput,
	sizes: VectorValuesDataInput,
	styles: LineStyle[] | null,
	entities: VectorEntitiesDataInput
] | EdgesDataOptions;
/** A {@link Box}, an array of its fields in order, or an object of them. */
export type BoxInput = Box | readonly [
	x0: number,
	x1: number,
	y0: number,
	y1: number
] | BoxOptions;
/** A {@link Point}, an array of its fields in order, or an object of them. */
export type PointInput = Point | readonly [
	x: number,
	y: number
] | PointOptions;
/** A {@link SelectionData}, an array of its fields in order, or an object of them. */
export type SelectionDataInput = SelectionData | readonly [
	box: BoxInput | null,
	polygon: readonly PointInput[] | null
] | SelectionDataOptions;
/** A {@link PointsGraphData}, an array of its fields in order, or an object of them. */
export type PointsGraphDataInput = PointsGraphData | readonly [
	figure_title: string | null,
	x: VectorValuesDataInput,
	y: VectorValuesDataInput,
	points: PointsDataInput,
	borders: BordersDataInput,
	edges: EdgesDataInput,
	vertical_bands: BandsDataInput,
	horizontal_bands: BandsDataInput,
	diagonal_bands: BandsDataInput,
	selection: SelectionDataInput
] | PointsGraphDataOptions;
/** A {@link LineGraphConfiguration}, an array of its fields in order, or an object of them. */
export type LineGraphConfigurationInput = LineGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	x_axis: AxisConfigurationInput,
	y_axis: AxisConfigurationInput,
	same_scale: boolean,
	line: LineConfigurationInput,
	show_points: boolean,
	points_size: number | null,
	points_color: string | null,
	points_title: string | null,
	vertical_bands: BandsConfigurationInput,
	horizontal_bands: BandsConfigurationInput,
	diagonal_bands: BandsConfigurationInput
] | LineGraphConfigurationOptions;
/** A {@link LineGraphData}, an array of its fields in order, or an object of them. */
export type LineGraphDataInput = LineGraphData | readonly [
	figure_title: string | null,
	x: VectorValuesDataInput,
	y: VectorValuesDataInput,
	points: VectorEntitiesDataInput,
	vertical_bands: BandsDataInput,
	horizontal_bands: BandsDataInput,
	diagonal_bands: BandsDataInput
] | LineGraphDataOptions;
/** A {@link LinesGraphConfiguration}, an array of its fields in order, or an object of them. */
export type LinesGraphConfigurationInput = LinesGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	x_axis: AxisConfigurationInput,
	y_axis: AxisConfigurationInput,
	same_scale: boolean,
	line: LineConfigurationInput,
	show_points: boolean,
	points_size: number | null,
	points_color: string | null,
	points_title: string | null,
	vertical_bands: BandsConfigurationInput,
	horizontal_bands: BandsConfigurationInput,
	diagonal_bands: BandsConfigurationInput,
	legend: LegendConfigurationInput,
	stacking: Stacking | null
] | LinesGraphConfigurationOptions;
/** A {@link LineData}, an array of its fields in order, or an object of them. */
export type LineDataInput = LineData | readonly [
	x: VectorValuesDataInput,
	y: VectorValuesDataInput,
	points: VectorEntitiesDataInput,
	name: string | null,
	hover: string | null,
	is_shown: boolean,
	color: string | null,
	width: number | null,
	style: LineStyle | null,
	points_size: number | null,
	points_color: string | null
] | LineDataOptions;
/** A {@link LinesGraphData}, an array of its fields in order, or an object of them. */
export type LinesGraphDataInput = LinesGraphData | readonly [
	figure_title: string | null,
	lines: readonly LineDataInput[],
	order: NumbersInput | null,
	vertical_bands: BandsDataInput,
	horizontal_bands: BandsDataInput,
	diagonal_bands: BandsDataInput
] | LinesGraphDataOptions;
/** A {@link BarsConfiguration}, an array of its fields in order, or an object of them. */
export type BarsConfigurationInput = BarsConfiguration | readonly [
	gap: number
] | BarsConfigurationOptions;
/** A {@link BarsGraphConfiguration}, an array of its fields in order, or an object of them. */
export type BarsGraphConfigurationInput = BarsGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	value_axis: AxisConfigurationInput,
	bar_axis: AxisConfigurationInput,
	value_bands: BandsConfigurationInput,
	values_orientation: ValuesOrientation,
	colors: ColorsConfigurationInput,
	bars: BarsConfigurationInput,
	annotations: AnnotationSizeInput,
	annotations_font: FontConfigurationInput
] | BarsGraphConfigurationOptions;
/** A {@link BarsGraphData}, an array of its fields in order, or an object of them. */
export type BarsGraphDataInput = BarsGraphData | readonly [
	figure_title: string | null,
	values: VectorValuesDataInput,
	bars: VectorEntitiesDataInput,
	colors: VectorValuesDataInput,
	annotations: readonly AnnotationDataInput[],
	annotations_order: NumbersInput | null,
	value_bands: BandsDataInput
] | BarsGraphDataOptions;
/** A {@link SeriesBarsGraphConfiguration}, an array of its fields in order, or an object of them. */
export type SeriesBarsGraphConfigurationInput = SeriesBarsGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	value_axis: AxisConfigurationInput,
	bar_axis: AxisConfigurationInput,
	values_orientation: ValuesOrientation,
	bars: BarsConfigurationInput,
	annotations: AnnotationSizeInput,
	annotations_font: FontConfigurationInput,
	sub_graphs: SubGraphsConfigurationInput,
	stacking: Stacking | null,
	mirrored: boolean
] | SeriesBarsGraphConfigurationOptions;
/** A {@link SeriesData}, an array of its fields in order, or an object of them. */
export type SeriesDataInput = SeriesData | readonly [
	values: VectorValuesDataInput,
	bars: VectorEntitiesDataInput,
	name: string | null,
	hover: string | null,
	is_shown: boolean,
	color: string | null
] | SeriesDataOptions;
/** A {@link SeriesBarsGraphData}, an array of its fields in order, or an object of them. */
export type SeriesBarsGraphDataInput = SeriesBarsGraphData | readonly [
	figure_title: string | null,
	series: readonly SeriesDataInput[],
	order: NumbersInput | null,
	bars: VectorEntitiesDataInput,
	annotations: readonly AnnotationDataInput[],
	annotations_order: NumbersInput | null
] | SeriesBarsGraphDataOptions;
/** A {@link DistributionConfiguration}, an array of its fields in order, or an object of them. */
export type DistributionConfigurationInput = DistributionConfiguration | readonly [
	values_orientation: ValuesOrientation,
	style: DistributionStyle,
	line: LineConfigurationInput,
	normalize: boolean,
	cumulative_descending: boolean,
	points_title: string | null
] | DistributionConfigurationOptions;
/** A {@link DistributionGraphConfiguration}, an array of its fields in order, or an object of them. */
export type DistributionGraphConfigurationInput = DistributionGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	distribution: DistributionConfigurationInput,
	value_axis: AxisConfigurationInput,
	value_bands: BandsConfigurationInput,
	density_axis: AxisConfigurationInput,
	cumulative_bands: BandsConfigurationInput
] | DistributionGraphConfigurationOptions;
/** A {@link DistributionsGraphConfiguration}, an array of its fields in order, or an object of them. */
export type DistributionsGraphConfigurationInput = DistributionsGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	distribution: DistributionConfigurationInput,
	value_axis: AxisConfigurationInput,
	value_bands: BandsConfigurationInput,
	density_axis: AxisConfigurationInput,
	series_axis: AxisConfigurationInput,
	sub_graphs: SubGraphsConfigurationInput
] | DistributionsGraphConfigurationOptions;
/** A {@link DistributionData}, an array of its fields in order, or an object of them. */
export type DistributionDataInput = DistributionData | readonly [
	values: VectorValuesDataInput,
	points: VectorEntitiesDataInput,
	name: string | null,
	hover: string | null,
	is_shown: boolean,
	color: string | null
] | DistributionDataOptions;
/** A {@link DistributionGraphData}, an array of its fields in order, or an object of them. */
export type DistributionGraphDataInput = DistributionGraphData | readonly [
	figure_title: string | null,
	distribution: DistributionDataInput,
	value_bands: BandsDataInput,
	cumulative_bands: BandsDataInput
] | DistributionGraphDataOptions;
/** A {@link DistributionsGraphData}, an array of its fields in order, or an object of them. */
export type DistributionsGraphDataInput = DistributionsGraphData | readonly [
	figure_title: string | null,
	distributions: readonly DistributionDataInput[],
	order: NumbersInput | null,
	density_axis_title: string | null,
	series_axis_title: string | null,
	value_bands: BandsDataInput
] | DistributionsGraphDataOptions;
/** A {@link HeatmapSideConfiguration}, an array of its fields in order, or an object of them. */
export type HeatmapSideConfigurationInput = HeatmapSideConfiguration | readonly [
	title: string | null,
	title_font: FontConfigurationInput,
	show_ticks: boolean,
	ticks_angle: number | null,
	ticks_font: FontConfigurationInput,
	alternate_names: boolean,
	ticks_source: TicksSource,
	annotations: AnnotationSizeInput,
	annotations_font: FontConfigurationInput,
	tree_source: TreeSource | null,
	order_source: OrderSource | null,
	linkage: HeatmapLinkage | null,
	metric: HeatmapMetric | null,
	include_hidden: boolean,
	groups_gap: number,
	subgroups_gap: number,
	dendogram_size: number,
	dendogram_line: LineConfigurationInput,
	max_entries_per_pixel: number
] | HeatmapSideConfigurationOptions;
/** An {@link EntriesConfiguration}, an array of its fields in order, or an object of them. */
export type EntriesConfigurationInput = EntriesConfiguration | readonly [
	colors: ColorsConfigurationInput
] | EntriesConfigurationOptions;
/** A {@link HeatmapGraphConfiguration}, an array of its fields in order, or an object of them. */
export type HeatmapGraphConfigurationInput = HeatmapGraphConfiguration | readonly [
	figure: FigureConfigurationInput,
	entries: EntriesConfigurationInput,
	rows: HeatmapSideConfigurationInput,
	columns: HeatmapSideConfigurationInput,
	origin: HeatmapOrigin
] | HeatmapGraphConfigurationOptions;
/** A {@link HeatmapSideData}, an array of its fields in order, or an object of them. */
export type HeatmapSideDataInput = HeatmapSideData | readonly [
	entities: VectorEntitiesDataInput,
	arrangement: ArrangementDataInput,
	annotations: readonly AnnotationDataInput[],
	annotations_order: NumbersInput | null
] | HeatmapSideDataOptions;
/** A {@link HeatmapGraphData}, an array of its fields in order, or an object of them. */
export type HeatmapGraphDataInput = HeatmapGraphData | readonly [
	figure_title: string | null,
	entries: MatrixValuesDataInput,
	cells: MatrixEntitiesDataInput,
	rows: HeatmapSideDataInput,
	columns: HeatmapSideDataInput
] | HeatmapGraphDataOptions;
/** A {@link PixelRectangle}, an array of its fields in order, or an object of them. */
export type PixelRectangleInput = PixelRectangle | readonly [
	left: number,
	top: number,
	width: number,
	height: number
] | PixelRectangleOptions;
/** A {@link SidePlacement}, an array of its fields in order, or an object of them. */
export type SidePlacementInput = SidePlacement | readonly [
	order: NumbersInput,
	hclust: Tree | null
] | SidePlacementOptions;
/** The types of the schema (its structs and unions), by name, which {@link from_wire} reads. */
export interface SchemaTypes {
	/** A {@link PixelSize}. */
	PixelSize: PixelSize;
	/** A {@link MaybePixelSize}. */
	MaybePixelSize: MaybePixelSize;
	/** A {@link FloatSize}. */
	FloatSize: FloatSize;
	/** A {@link MaybeFloatSize}. */
	MaybeFloatSize: MaybeFloatSize;
	/** A {@link MarginsConfiguration}. */
	MarginsConfiguration: MarginsConfiguration;
	/** A {@link FontConfiguration}. */
	FontConfiguration: FontConfiguration;
	/** A {@link BundledFont}. */
	BundledFont: BundledFont;
	/** A {@link FigureConfiguration}. */
	FigureConfiguration: FigureConfiguration;
	/** A {@link ScaleConfiguration}. */
	ScaleConfiguration: ScaleConfiguration;
	/** An {@link AxisConfiguration}. */
	AxisConfiguration: AxisConfiguration;
	/** A {@link LineConfiguration}. */
	LineConfiguration: LineConfiguration;
	/** A {@link BandConfiguration}. */
	BandConfiguration: BandConfiguration;
	/** A {@link BandsConfiguration}. */
	BandsConfiguration: BandsConfiguration;
	/** A {@link BandsData}. */
	BandsData: BandsData;
	/** An {@link AutomaticColors}. */
	AutomaticColors: AutomaticColors;
	/** A {@link NamedPalette}. */
	NamedPalette: NamedPalette;
	/** A {@link ContinuousPalette}. */
	ContinuousPalette: ContinuousPalette;
	/** A {@link CategoricalPalette}. */
	CategoricalPalette: CategoricalPalette;
	/** A {@link ComputedCategoricalPalette}. */
	ComputedCategoricalPalette: ComputedCategoricalPalette;
	/** A {@link LegendConfiguration}. */
	LegendConfiguration: LegendConfiguration;
	/** A {@link SizesConfiguration}. */
	SizesConfiguration: SizesConfiguration;
	/** A {@link ColorsConfiguration}. */
	ColorsConfiguration: ColorsConfiguration;
	/** A {@link VectorValuesData}. */
	VectorValuesData: VectorValuesData;
	/** A {@link NumberFormat}. */
	NumberFormat: NumberFormat;
	/** A {@link PercentFormat}. */
	PercentFormat: PercentFormat;
	/** A {@link ScientificFormat}. */
	ScientificFormat: ScientificFormat;
	/** A {@link LogFormat}. */
	LogFormat: LogFormat;
	/** A {@link VectorHoverTexts}. */
	VectorHoverTexts: VectorHoverTexts;
	/** A {@link VectorHoverValues}. */
	VectorHoverValues: VectorHoverValues;
	/** A {@link MatrixHoverTexts}. */
	MatrixHoverTexts: MatrixHoverTexts;
	/** A {@link MatrixHoverValues}. */
	MatrixHoverValues: MatrixHoverValues;
	/** A {@link VectorEntitiesData}. */
	VectorEntitiesData: VectorEntitiesData;
	/** An {@link ArrangementData}. */
	ArrangementData: ArrangementData;
	/** A {@link MatrixValuesData}. */
	MatrixValuesData: MatrixValuesData;
	/** A {@link MatrixEntitiesData}. */
	MatrixEntitiesData: MatrixEntitiesData;
	/** An {@link AnnotationData}. */
	AnnotationData: AnnotationData;
	/** An {@link AnnotationSize}. */
	AnnotationSize: AnnotationSize;
	/** A {@link SubGraphsConfiguration}. */
	SubGraphsConfiguration: SubGraphsConfiguration;
	/** A {@link ScattersConfiguration}. */
	ScattersConfiguration: ScattersConfiguration;
	/** A {@link LabelsConfiguration}. */
	LabelsConfiguration: LabelsConfiguration;
	/** A {@link PointsGraphConfiguration}. */
	PointsGraphConfiguration: PointsGraphConfiguration;
	/** A {@link PointsData}. */
	PointsData: PointsData;
	/** A {@link BordersData}. */
	BordersData: BordersData;
	/** An {@link Edge}. */
	Edge: Edge;
	/** An {@link EdgesData}. */
	EdgesData: EdgesData;
	/** A {@link Box}. */
	Box: Box;
	/** A {@link Point}. */
	Point: Point;
	/** A {@link SelectionData}. */
	SelectionData: SelectionData;
	/** A {@link PointsGraphData}. */
	PointsGraphData: PointsGraphData;
	/** A {@link PointsGraph}. */
	PointsGraph: PointsGraph;
	/** A {@link LineGraphConfiguration}. */
	LineGraphConfiguration: LineGraphConfiguration;
	/** A {@link LineGraphData}. */
	LineGraphData: LineGraphData;
	/** A {@link LineGraph}. */
	LineGraph: LineGraph;
	/** A {@link LinesGraphConfiguration}. */
	LinesGraphConfiguration: LinesGraphConfiguration;
	/** A {@link LineData}. */
	LineData: LineData;
	/** A {@link LinesGraphData}. */
	LinesGraphData: LinesGraphData;
	/** A {@link LinesGraph}. */
	LinesGraph: LinesGraph;
	/** A {@link BarsConfiguration}. */
	BarsConfiguration: BarsConfiguration;
	/** A {@link BarsGraphConfiguration}. */
	BarsGraphConfiguration: BarsGraphConfiguration;
	/** A {@link BarsGraphData}. */
	BarsGraphData: BarsGraphData;
	/** A {@link BarsGraph}. */
	BarsGraph: BarsGraph;
	/** A {@link SeriesBarsGraphConfiguration}. */
	SeriesBarsGraphConfiguration: SeriesBarsGraphConfiguration;
	/** A {@link SeriesData}. */
	SeriesData: SeriesData;
	/** A {@link SeriesBarsGraphData}. */
	SeriesBarsGraphData: SeriesBarsGraphData;
	/** A {@link SeriesBarsGraph}. */
	SeriesBarsGraph: SeriesBarsGraph;
	/** A {@link DistributionConfiguration}. */
	DistributionConfiguration: DistributionConfiguration;
	/** A {@link DistributionGraphConfiguration}. */
	DistributionGraphConfiguration: DistributionGraphConfiguration;
	/** A {@link DistributionsGraphConfiguration}. */
	DistributionsGraphConfiguration: DistributionsGraphConfiguration;
	/** A {@link DistributionData}. */
	DistributionData: DistributionData;
	/** A {@link DistributionGraphData}. */
	DistributionGraphData: DistributionGraphData;
	/** A {@link DistributionsGraphData}. */
	DistributionsGraphData: DistributionsGraphData;
	/** A {@link DistributionGraph}. */
	DistributionGraph: DistributionGraph;
	/** A {@link DistributionsGraph}. */
	DistributionsGraph: DistributionsGraph;
	/** A {@link HeatmapSideConfiguration}. */
	HeatmapSideConfiguration: HeatmapSideConfiguration;
	/** An {@link EntriesConfiguration}. */
	EntriesConfiguration: EntriesConfiguration;
	/** A {@link HeatmapGraphConfiguration}. */
	HeatmapGraphConfiguration: HeatmapGraphConfiguration;
	/** A {@link HeatmapSideData}. */
	HeatmapSideData: HeatmapSideData;
	/** A {@link HeatmapGraphData}. */
	HeatmapGraphData: HeatmapGraphData;
	/** A {@link HeatmapGraph}. */
	HeatmapGraph: HeatmapGraph;
	/** A {@link PixelRectangle}. */
	PixelRectangle: PixelRectangle;
	/** A {@link GraphSizes}. */
	GraphSizes: GraphSizes;
	/** A {@link SidePlacement}. */
	SidePlacement: SidePlacement;
	/** A {@link HeatmapGraphPlacement}. */
	HeatmapGraphPlacement: HeatmapGraphPlacement;
	/** An {@link AbstractGraphConfiguration}. */
	AbstractGraphConfiguration: AbstractGraphConfiguration;
	/** An {@link AbstractGraphData}. */
	AbstractGraphData: AbstractGraphData;
	/** An {@link AbstractPartData}. */
	AbstractPartData: AbstractPartData;
	/** A {@link Graph}. */
	Graph: Graph;
	/** A {@link Palette}. */
	Palette: Palette;
	/** A {@link NumericPalette}. */
	NumericPalette: NumericPalette;
	/** A {@link HoverFormat}. */
	HoverFormat: HoverFormat;
	/** A {@link BaseHoverFormat}. */
	BaseHoverFormat: BaseHoverFormat;
	/** A {@link VectorHoverLine}. */
	VectorHoverLine: VectorHoverLine;
	/** A {@link MatrixHoverLine}. */
	MatrixHoverLine: MatrixHoverLine;
}
/**
 * Write a value of a struct of the schema to its wire form: the text of a message, and the binary buffers it refers to.
 * The message is `{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}`, where `buffers` describes each binary
 * buffer (`{"dtype": ..., "length": ...}` for a vector, and `{"dtype": ..., "rows": ..., "columns": ..., "layout":
 * ...}` for a matrix). Each array which may be a buffer is a buffer of its own dtype, with little-endian values, and a
 * matrix keeps its layout. A buffer of a typed array is a view of its memory, with no copy. The same array in several
 * fields is written once, and their references share its buffer. Indices are written 0-based.
 *
 * Each value is checked while it is written, as `check` does. Values on the wire must also be finite, and arrays of
 * scalars must not be empty. Strings in a buffer must not hold a NUL.
 *
 * @param value The value.
 *
 * @param options The name of the value in error paths.
 *
 * @returns The text of the message, and its binary buffers.
 *
 * @throws {InvalidGraphError} If a value (at the path in the message) is of the wrong kind, or out of its range.
 */
export declare function to_wire(value: SchemaTypes[keyof SchemaTypes], options?: WireOptions): Wire;
/**
 * Read a value of a type of the schema (a struct or a union) from its wire form: the text of a message, and the binary
 * buffers it refers to. The message is `{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}` (see {@link
 * to_wire}). It is checked against the schema first. An array given as a buffer becomes a typed array of the buffer's
 * dtype (a view of the buffer if it is aligned for it, and otherwise a copy), and a matrix keeps the buffer's layout. A
 * reference to a buffer of indices may give their `"base"` (0 or 1), and they become 0-based. The references which read
 * a buffer the same way share its values. An inline array becomes an array of its field's default type (e.g. a
 * `Float32Array` of numbers). An inline array of numbers which can't be a buffer (e.g. the heights of a tree) is a
 * `Float64Array`, since its numbers are JSON's doubles.
 *
 * @param type_name The name of the type, e.g. `"PointsGraph"`.
 *
 * @param json The text of the message.
 *
 * @param buffers The binary buffers the message refers to. There are none if they aren't given.
 *
 * @param options The name of the value in error paths.
 *
 * @returns The value.
 *
 * @throws {InvalidGraphError} If the message doesn't fit the type, naming the path of the problem.
 */
export declare function from_wire<Name extends keyof SchemaTypes>(type_name: Name, json: string, buffers?: readonly ArrayBufferView[], options?: WireOptions): SchemaTypes[Name];
/**
 * A clone of a value of a struct of the schema, which shares its data. Every struct which it holds is a new value of
 * its class, and so is every array of structs. Every other array, and every matrix, is the value's own. So setting a
 * field of the clone, or of a struct it holds, leaves the value as it is. Each new struct checks its fields, as its
 * constructor does.
 *
 * An array is never changed in place once it is in a value, so the clone and the value can share it. A caller which
 * renders a value asynchronously renders such a clone, taken first, so the value may change while the render waits.
 *
 * @param value The value.
 *
 * @returns The clone.
 *
 * @throws {InvalidGraphError} If the value isn't of a struct of the schema.
 */
export declare function clone_sharing_data<Value extends SchemaTypes[keyof SchemaTypes]>(value: Value): Value;
/**
 * A {@link PointsGraph} of the fields of its {@link PointsGraphData}, and its {@link PointsGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function points_graph(options?: PointsGraphDataOptions & Pick<PointsGraphOptions, "configuration">): PointsGraph;
/**
 * A {@link LineGraph} of the fields of its {@link LineGraphData}, and its {@link LineGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function line_graph(options?: LineGraphDataOptions & Pick<LineGraphOptions, "configuration">): LineGraph;
/**
 * A {@link LinesGraph} of the fields of its {@link LinesGraphData}, and its {@link LinesGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function lines_graph(options?: LinesGraphDataOptions & Pick<LinesGraphOptions, "configuration">): LinesGraph;
/**
 * A {@link BarsGraph} of the fields of its {@link BarsGraphData}, and its {@link BarsGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function bars_graph(options?: BarsGraphDataOptions & Pick<BarsGraphOptions, "configuration">): BarsGraph;
/**
 * A {@link SeriesBarsGraph} of the fields of its {@link SeriesBarsGraphData}, and its {@link
 * SeriesBarsGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function series_bars_graph(options?: SeriesBarsGraphDataOptions & Pick<SeriesBarsGraphOptions, "configuration">): SeriesBarsGraph;
/**
 * A {@link DistributionGraph} of the fields of its {@link DistributionGraphData}, and its {@link
 * DistributionGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function distribution_graph(options?: DistributionGraphDataOptions & Pick<DistributionGraphOptions, "configuration">): DistributionGraph;
/**
 * A {@link DistributionsGraph} of the fields of its {@link DistributionsGraphData}, and its {@link
 * DistributionsGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function distributions_graph(options?: DistributionsGraphDataOptions & Pick<DistributionsGraphOptions, "configuration">): DistributionsGraph;
/**
 * A {@link HeatmapGraph} of the fields of its {@link HeatmapGraphData}, and its {@link HeatmapGraphConfiguration}.
 *
 * @param options The fields of the data, and the `configuration`. A field which isn't given has its default.
 *
 * @returns The graph.
 *
 * @throws {InvalidGraphError} If a field is invalid.
 */
export declare function heatmap_graph(options?: HeatmapGraphDataOptions & Pick<HeatmapGraphOptions, "configuration">): HeatmapGraph;
/**
 * The view of a {@link LineData} of `LinesGraph.data.lines` (see {@link PartFields}). Each field of the part, other
 * than its roles, is also a field of the view.
 */
export declare class LinePartFields extends PartFields<LinesGraph, LineData> {
	/** The names, hovers and mask of the points of the line. */
	get points(): VectorEntitiesData;
	set points(value: VectorEntitiesDataInput);
	/** The name of the line, shown in the legend. */
	get name(): string | null;
	set name(value: string | null);
	/** Prefixed to the hover of each point of the line. */
	get hover(): string | null;
	set hover(value: string | null);
	/** Whether to show the line at all. */
	get is_shown(): boolean;
	set is_shown(value: boolean);
	/** The color of the line. */
	get color(): string | null;
	set color(value: string | null);
	/** The width of the line, in pixels. */
	get width(): number | null;
	set width(value: number | null);
	/** The style of the line. */
	get style(): LineStyle | null;
	set style(value: LineStyle | null);
	/** The diameter of the points of the line, in pixels. */
	get points_size(): number | null;
	set points_size(value: number | null);
	/** The color of the points of the line. */
	get points_color(): string | null;
	set points_color(value: string | null);
}
/**
 * The view of a {@link SeriesData} of `SeriesBarsGraph.data.series` (see {@link PartFields}). Each field of the part,
 * other than its roles, is also a field of the view.
 */
export declare class SeriesPartFields extends PartFields<SeriesBarsGraph, SeriesData> {
	/** The names, hovers and mask of the bars of this series alone. */
	get bars(): VectorEntitiesData;
	set bars(value: VectorEntitiesDataInput);
	/** The name of the series. */
	get name(): string | null;
	set name(value: string | null);
	/** Prefixed to the hover of each bar of the series. */
	get hover(): string | null;
	set hover(value: string | null);
	/** Whether to show the series at all. */
	get is_shown(): boolean;
	set is_shown(value: boolean);
	/** The color of all the bars of the series. */
	get color(): string | null;
	set color(value: string | null);
}
/**
 * The view of a {@link DistributionData} of `DistributionsGraph.data.distributions` (see {@link PartFields}). Each
 * field of the part, other than its roles, is also a field of the view.
 */
export declare class DistributionPartFields extends PartFields<DistributionsGraph, DistributionData> {
	/** The names, hovers and mask of the values. */
	get points(): VectorEntitiesData;
	set points(value: VectorEntitiesDataInput);
	/** The name of the distribution. */
	get name(): string | null;
	set name(value: string | null);
	/** Prefixed to the hover of each value. */
	get hover(): string | null;
	set hover(value: string | null);
	/** Whether to show the distribution at all (in a graph of multiple distributions). */
	get is_shown(): boolean;
	set is_shown(value: boolean);
	/** The color of the distribution. */
	get color(): string | null;
	set color(value: string | null);
}
/**
 * A leaf which holds a value per entity: the values of a role, the entities they belong to, or the arrangement of the
 * entities of a heatmap side.
 */
export type VectorDataLeaf = VectorValuesData | VectorEntitiesData | ArrangementData;
/** A leaf which holds a value per entry of a matrix: the entries of a heatmap, or the cells they belong to. */
export type MatrixDataLeaf = MatrixValuesData | MatrixEntitiesData;
/** A leaf which holds graph data: a `VectorDataLeaf` or a `MatrixDataLeaf`. */
export type DataLeaf = VectorDataLeaf | MatrixDataLeaf;
/** A leaf which holds graph configuration: how a role is shown. */
export type ConfigurationLeaf = AxisConfiguration | ScaleConfiguration | ColorsConfiguration | SizesConfiguration;
/** A `DataLeaf` or a `ConfigurationLeaf`. */
export type AnyLeaf = DataLeaf | ConfigurationLeaf;
/**
 * Anything which may hold graph data: a view, the data half of one, or a side of a heatmap. `visit_data_sinks` reaches
 * the `DataLeaf` objects inside.
 */
export type DataContainer = VectorFields<VectorConfigurationFields> | MatrixFields | VectorDataFields | MatrixDataFields | HeatmapSide;
/**
 * Anything which may hold graph configuration: a view, or the configuration half of one. `visit_configuration_sinks`
 * reaches the `ConfigurationLeaf` objects inside.
 */
export type ConfigurationContainer = VectorFields<VectorConfigurationFields> | MatrixFields | AxisConfigurationFields | ColorsConfigurationFields | SizesConfigurationFields | MatrixConfigurationFields;
/** A `DataContainer` or a `ConfigurationContainer`. */
export type AnyContainer = DataContainer | ConfigurationContainer;
/** One object which a put writes data into: a `DataContainer` or a `DataLeaf`. */
export type DataSink = DataContainer | DataLeaf;
/** One object which a put writes configuration into: a `ConfigurationContainer` or a `ConfigurationLeaf`. */
export type ConfigurationSink = ConfigurationContainer | ConfigurationLeaf;
/**
 * Any one object which a put writes into: an `AnyContainer` or an `AnyLeaf`. A part of a graph (a `PartFields`) isn't a
 * sink, since it may play several roles. A put is given one of its roles (e.g. `part.x`) or its `entities` instead.
 */
export type AnySink = AnyContainer | AnyLeaf;
/**
 * What a put takes: one `AnySink`, or a list of them, so one set of data can feed several places in the graph. A put
 * writes only the leaves of the half it writes, and ignores the rest. So a mixed list is fine, and either half may
 * match nothing at all.
 */
export type Sinks = AnySink | readonly AnySink[];
/**
 * What a put which writes a value per entity takes: every `Sinks` but a `MatrixDataLeaf`, which has no place for such a
 * value.
 */
export type VectorDataSinks = AnyContainer | ConfigurationLeaf | VectorDataLeaf | readonly AnySink[];
/**
 * What a put which writes a value per entry of a matrix takes: every `Sinks` but a `VectorDataLeaf`, which has no place
 * for such a value.
 */
export type MatrixDataSinks = AnyContainer | ConfigurationLeaf | MatrixDataLeaf | readonly AnySink[];
/**
 * Call a visitor on each data leaf which the sinks reach. A leaf is visited once, however many sinks reach it. All the
 * roles of the same entities share them, and a hover line is added to them, so it is added once. A matrix is walked
 * into its entries only, not into the entities of its rows and columns, which a value per entry doesn't fit. It refuses
 * a sink which isn't an `AnySink`.
 *
 * @param visitor The function to call on each leaf.
 *
 * @param sinks The sinks.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function visit_data_sinks(visitor: (leaf: DataLeaf) => void, sinks: Sinks): void;
/**
 * Call a visitor on each configuration leaf which the sinks reach, once (see `visit_data_sinks`). It refuses a sink
 * which isn't an `AnySink`.
 *
 * @param visitor The function to call on each leaf.
 *
 * @param sinks The sinks.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function visit_configuration_sinks(visitor: (leaf: ConfigurationLeaf) => void, sinks: Sinks): void;
/**
 * Call a visitor on every struct which the target reaches: a whole graph, or some sinks. Each is visited once, however
 * many reach it, before the structs it holds. A view, and a half of one, are visited too. The walk doesn't go into a
 * leaf, the struct of a role (such as an {@link AxisConfiguration}), which the visitor handles whole. A put uses
 * `visit_data_sinks` or `visit_configuration_sinks` instead. These call the visitor only on the leaves of their half.
 * It refuses a target which isn't a graph or `Sinks`.
 *
 * @param visitor The function to call on each struct.
 *
 * @param target A graph, or some sinks.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function visit_graph_parts(visitor: (part: object) => void, target: Sinks | Graph): void;
/** The keyword parameters of {@link put_vector_data}. */
export interface PutVectorDataOptions {
	/** The title of the values, and the prefix of their hover line. `null` gives no title. The default is `null`. */
	readonly title?: string | null;
	/** The prefix of the hover line, instead of the `title`. `null` gives no prefix. The default is the `title`. */
	readonly hover_title?: string | null;
	/**
	 * How to show each value in the hover line (e.g. as a percent). It doesn't change the values. `null` shows a
	 * floating point number with 3 significant digits, and any other value as it is. The default is `null`.
	 */
	readonly hover_format?: HoverFormatInput | null;
	/**
	 * Whether the values are also a hover line of the entities. Values which only arrange the entries, whose numbers
	 * mean nothing to the viewer, aren't. The default is `true`.
	 */
	readonly is_hovered?: boolean;
}
/**
 * Put a value per entry into the sinks: as the values of a role, with the `title`, and as a hover line of the entities,
 * unless it isn't `is_hovered`. The values are stored as they are: their configuration put says how to show them. That
 * put should match the `hover_format` (e.g. a percent axis and a percent hover). It refuses a sink of a matrix, which
 * has no place for a value per entity, and entities which already have hover lines of another size.
 *
 * @param sinks The sinks.
 *
 * @param value_per_entry The value of each entry: numbers or strings.
 *
 * @param options The keyword parameters (see {@link PutVectorDataOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_vector_data(sinks: VectorDataSinks, value_per_entry: NumbersInput | readonly string[], options?: PutVectorDataOptions): void;
/**
 * Name the entities of the sinks. Where the graph has room to label the entities, the names are their tick labels. They
 * are also the first line of the hover of each entity. Entities which already have names must have the same names, in
 * the same order, so the values written so far stay under their names. It refuses a sink of a matrix, which has no
 * place for a value per entity, and entities which already have other names.
 *
 * @param sinks The sinks.
 *
 * @param name_per_entry The name of each entity.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_vector_names_data(sinks: VectorDataSinks, name_per_entry: string[]): void;
/**
 * The names of the entities of the sinks, as `put_vector_names_data` gave them. This lets a fill get the data of the
 * entities which were already named, without being told again which entries they are. Entities with no names don't
 * count. It refuses sinks which reach entities with different names.
 *
 * @param sinks The sinks.
 *
 * @returns The name of each entity, or `null` if none of the entities have names.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function get_vector_names_data(sinks: VectorDataSinks): string[] | null;
/**
 * Hide the entities of the sinks which the mask doesn't show. Hidden entities are still part of the data, so they take
 * part in whatever is computed from it, unless the configuration says otherwise. It refuses a sink of a matrix, which
 * has no place for a value per entity.
 *
 * @param sinks The sinks.
 *
 * @param is_shown_per_entry Whether each entity is shown.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_vector_mask_data(sinks: VectorDataSinks, is_shown_per_entry: boolean[]): void;
/**
 * Give the entities of the sinks an order: a permutation of their indices. What the order means depends on the graph:
 * the order the points are drawn in, the order of the bars, or the layout of a heatmap side. It refuses a sink of a
 * matrix, which has no place for a value per entity.
 *
 * @param sinks The sinks.
 *
 * @param order The order.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_vector_order_data(sinks: VectorDataSinks, order: NumbersInput): void;
/**
 * Give the arrangement of the sinks (of the sides of a heatmap among them) a clustering tree of its entries, or none.
 * It refuses a sink of a matrix, which has no place for a value per entity.
 *
 * @param sinks The sinks.
 *
 * @param hclust The tree, or `null` for none.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_vector_tree_data(sinks: VectorDataSinks, hclust: Tree | null): void;
/** The keyword parameters of {@link put_matrix_data}. */
export interface PutMatrixDataOptions {
	/** The title of the values, and the prefix of their hover line. `null` gives no title. The default is `null`. */
	readonly title?: string | null;
	/** The prefix of the hover line, instead of the `title`. `null` gives no prefix. The default is the `title`. */
	readonly hover_title?: string | null;
	/**
	 * How to show each value in the hover line (e.g. as a percent). It doesn't change the values. `null` shows a
	 * floating point number with 3 significant digits. The default is `null`.
	 */
	readonly hover_format?: HoverFormatInput | null;
}
/**
 * Put a value per entry of a matrix into the sinks: as the values of the entries, with the `title`, and as a hover line
 * of the cells. The twin of `put_vector_data`. The entities of the rows and of the columns aren't written. Each of them
 * is sized by one side, so they are named by `put_matrix_names_data`. It refuses a sink of a vector, which has no place
 * for a value per entry of a matrix, and cells which already have hover lines of another size.
 *
 * @param sinks The sinks.
 *
 * @param value_per_row_per_column The value of each entry.
 *
 * @param options The keyword parameters (see {@link PutMatrixDataOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_matrix_data(sinks: MatrixDataSinks, value_per_row_per_column: Matrix<NumberArray> | readonly ArrayLike<number>[], options?: PutMatrixDataOptions): void;
/** The keyword parameters of {@link put_matrix_names_data}. */
export interface PutMatrixNamesDataOptions {
	/** The name of each row. */
	readonly name_per_row: string[];
	/** The name of each column. */
	readonly name_per_column: string[];
}
/**
 * Name the rows and the columns of the matrix sinks. The twin of `put_vector_names_data`, with the same check of the
 * names the entities already have. The rows and the columns are named together. A matrix is walked into its entries
 * only, so this is what reaches the entities of its sides. A configuration has no rows or columns, so it is ignored. It
 * refuses a sink of a vector, which has no rows or columns, and rows or columns which already have other names.
 *
 * @param sinks The sinks.
 *
 * @param options The keyword parameters (see {@link PutMatrixNamesDataOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_matrix_names_data(sinks: MatrixDataSinks, options: PutMatrixNamesDataOptions): void;
/** The names of the rows and of the columns. */
export interface MatrixNames {
	/** The name of each row, or `null` if they have none. */
	readonly name_per_row: string[] | null;
	/** The name of each column, or `null` if they have none. */
	readonly name_per_column: string[] | null;
}
/**
 * The names of the rows and of the columns of the matrix sinks, as `put_matrix_names_data` gave them. The twin of
 * `get_vector_names_data`. It refuses a sink of a vector, which has no rows or columns, and sinks which reach rows, or
 * columns, with different names.
 *
 * @param sinks The sinks.
 *
 * @returns The names of the rows and of the columns.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function get_matrix_names_data(sinks: MatrixDataSinks): MatrixNames;
/**
 * Put the entities of a source into the entities of the sinks: its names, hover lines, mask and order. Each hover line
 * is a new line, which shares the arrays of the source's line. It refuses a sink of a matrix, which has no place for a
 * value per entity.
 *
 * @param sinks The sinks.
 *
 * @param source The entities to put.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_entities_data(sinks: VectorDataSinks, source: VectorEntitiesDataInput): void;
/**
 * Put an arrangement into the arrangement of the sinks (of the sides of a heatmap among them): its tree, groups,
 * subgroups, `order_by` values and `arrange_by` matrix. The tree is the source's. The groups, subgroups and `order_by`
 * values are new structs, which share the arrays of the source's. It refuses a sink of a matrix, which has no place for
 * a value per entity.
 *
 * @param sinks The sinks.
 *
 * @param source The arrangement to put.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_arrangement_data(sinks: VectorDataSinks, source: ArrangementDataInput): void;
/**
 * Put a computed placement into a side of a heatmap. The side is then placed exactly as the placement says, without
 * clustering or slanting anything. The placement's order becomes the `order` of the entities, and the placement's tree
 * becomes the `hclust` of the arrangement. The inputs of the side which computed its own placement then have no effect,
 * and giving an input with no effect is an error (see {@link HeatmapSideConfiguration}). So this also clears them: the
 * `tree_source`, `order_source`, `linkage` and `metric` of its configuration, the `arrange_by` matrix and the
 * `order_by` values of its arrangement (their title stays), and its groups if its `groups_gap` is 0, and likewise its
 * subgroups if its `subgroups_gap` is 0. What is cleared depends on the configuration of the side, so put a
 * configuration into it first.
 *
 * @param target The side of a heatmap.
 *
 * @param placement The placement.
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function put_placement(target: HeatmapSide, placement: SidePlacementInput): void;
/** The keyword parameters of {@link copy_entities}. */
export interface CopyEntitiesOptions {
	/** The sinks to copy into. */
	readonly destination: VectorDataSinks;
	/** The side to copy from. */
	readonly source: HeatmapSide;
}
/**
 * Copy the entities of a side of a heatmap into the entities of the sinks: its names, hover lines, mask and order. This
 * is `put_entities_data` of the entities of the `source`. It refuses a sink of a matrix, which has no place for a value
 * per entity.
 *
 * @param options The keyword parameters (see {@link CopyEntitiesOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function copy_entities(options: CopyEntitiesOptions): void;
/** The keyword parameters of {@link copy_arrangement}. */
export interface CopyArrangementOptions {
	/** The sinks to copy into. */
	readonly destination: VectorDataSinks;
	/** The side to copy from. */
	readonly source: HeatmapSide;
}
/**
 * Copy the arrangement of a side of a heatmap into the arrangement of the sinks (of the sides of a heatmap among them):
 * its tree, groups, subgroups, `order_by` values and `arrange_by` matrix. This is `put_arrangement_data` of the
 * arrangement of the `source`. It refuses a sink of a matrix, which has no place for a value per entity.
 *
 * @param options The keyword parameters (see {@link CopyArrangementOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function copy_arrangement(options: CopyArrangementOptions): void;
/** The keyword parameters of {@link copy_annotations}. */
export interface CopyAnnotationsOptions {
	/** The side to copy into. */
	readonly destination: HeatmapSide;
	/** The side to copy from. */
	readonly source: HeatmapSide;
}
/**
 * Copy the annotations of a side of a heatmap into another side, and the order they are shown in. Each annotation is a
 * new struct, which shares the arrays of the source's.
 *
 * @param options The keyword parameters (see {@link CopyAnnotationsOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function copy_annotations(options: CopyAnnotationsOptions): void;
/** The keyword parameters of {@link copy_configuration}. */
export interface CopyConfigurationOptions {
	/** The side to copy into. */
	readonly destination: HeatmapSide;
	/** The side to copy from. */
	readonly source: HeatmapSide;
}
/**
 * Copy the configuration of a side of a heatmap into another side. The side's configuration becomes a new struct, which
 * is a clone of the source's.
 *
 * @param options The keyword parameters (see {@link CopyConfigurationOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function copy_configuration(options: CopyConfigurationOptions): void;
/** The keyword parameters of {@link copy_side}. */
export interface CopySideOptions {
	/** The side to copy into. */
	readonly destination: HeatmapSide;
	/** The side to copy from. */
	readonly source: HeatmapSide;
	/** The placement of the side to copy from. */
	readonly placement: SidePlacementInput;
}
/**
 * Copy everything about a side of a heatmap into another side: its entities, arrangement, annotations and
 * configuration, then its placement (`put_placement`). The `destination` is then laid out exactly as the `source`, even
 * when the data of their graphs differ. The `placement` is the source's, as it was before the copy. When both sides are
 * in one graph, the copy changes the source's graph too, so take its placement first.
 *
 * @param options The keyword parameters (see {@link CopySideOptions}).
 *
 * @throws {InvalidGraphError} If an argument is invalid, or as the body refuses it.
 */
export declare function copy_side(options: CopySideOptions): void;
/**
 * The bodies of the functions, which the package registers among its graph operations. A front calls its body with
 * checked arguments, and with every parameter but a computed default which was left out.
 */
export interface FunctionBodies {
	/** The body of {@link visit_data_sinks}. */
	visit_data_sinks(visitor: (leaf: DataLeaf) => void, sinks: Sinks): void;
	/** The body of {@link visit_configuration_sinks}. */
	visit_configuration_sinks(visitor: (leaf: ConfigurationLeaf) => void, sinks: Sinks): void;
	/** The body of {@link visit_graph_parts}. */
	visit_graph_parts(visitor: (part: object) => void, target: Sinks | Graph): void;
	/** The body of {@link put_vector_data}. */
	put_vector_data(sinks: VectorDataSinks, value_per_entry: NumberArray | string[], options: {
		readonly title: string | null;
		readonly hover_title?: string | null;
		readonly hover_format: HoverFormat | null;
		readonly is_hovered: boolean;
	}): void;
	/** The body of {@link put_vector_names_data}. */
	put_vector_names_data(sinks: VectorDataSinks, name_per_entry: string[]): void;
	/** The body of {@link get_vector_names_data}. */
	get_vector_names_data(sinks: VectorDataSinks): string[] | null;
	/** The body of {@link put_vector_mask_data}. */
	put_vector_mask_data(sinks: VectorDataSinks, is_shown_per_entry: boolean[]): void;
	/** The body of {@link put_vector_order_data}. */
	put_vector_order_data(sinks: VectorDataSinks, order: IntegerArray): void;
	/** The body of {@link put_vector_tree_data}. */
	put_vector_tree_data(sinks: VectorDataSinks, hclust: Tree | null): void;
	/** The body of {@link put_matrix_data}. */
	put_matrix_data(sinks: MatrixDataSinks, value_per_row_per_column: Matrix<NumberArray>, options: {
		readonly title: string | null;
		readonly hover_title?: string | null;
		readonly hover_format: HoverFormat | null;
	}): void;
	/** The body of {@link put_matrix_names_data}. */
	put_matrix_names_data(sinks: MatrixDataSinks, options: {
		readonly name_per_row: string[];
		readonly name_per_column: string[];
	}): void;
	/** The body of {@link get_matrix_names_data}. */
	get_matrix_names_data(sinks: MatrixDataSinks): MatrixNames;
	/** The body of {@link put_entities_data}. */
	put_entities_data(sinks: VectorDataSinks, source: VectorEntitiesData): void;
	/** The body of {@link put_arrangement_data}. */
	put_arrangement_data(sinks: VectorDataSinks, source: ArrangementData): void;
	/** The body of {@link put_placement}. */
	put_placement(target: HeatmapSide, placement: SidePlacement): void;
	/** The body of {@link copy_entities}. */
	copy_entities(options: {
		readonly destination: VectorDataSinks;
		readonly source: HeatmapSide;
	}): void;
	/** The body of {@link copy_arrangement}. */
	copy_arrangement(options: {
		readonly destination: VectorDataSinks;
		readonly source: HeatmapSide;
	}): void;
	/** The body of {@link copy_annotations}. */
	copy_annotations(options: {
		readonly destination: HeatmapSide;
		readonly source: HeatmapSide;
	}): void;
	/** The body of {@link copy_configuration}. */
	copy_configuration(options: {
		readonly destination: HeatmapSide;
		readonly source: HeatmapSide;
	}): void;
	/** The body of {@link copy_side}. */
	copy_side(options: {
		readonly destination: HeatmapSide;
		readonly source: HeatmapSide;
		readonly placement: SidePlacement;
	}): void;
}
/** A continuous color scale: the value of each of its colors, in non-decreasing order, from 0 to 1. */
export type ContinuousColors = readonly (readonly [
	number,
	string
])[];
/**
 * A categorical palette of some values, whose colors are taken from a color scale when the graph is drawn (see
 * {@link ComputedCategoricalPalette}). It is only checked then.
 *
 * @param values The values, in any order, possibly repeated.
 * @param options The options: the color scale (by default, the named palette `HSV`), and the color of the empty value
 * (by default, {@link EMPTY_CATEGORY_COLOR}).
 * @returns The palette.
 */
export declare function categorical_palette(values: readonly string[], options?: Omit<ComputedCategoricalPaletteOptions, "categories">): ComputedCategoricalPalette;
/** The options of {@link is_specified_field} and `is_relevant_field`. */
export interface PathOptions {
	/** The names of the fields leading to a field of a configuration, joined by dots. */
	readonly path: string;
}
/**
 * Whether the field at the `path` (e.g., `"density_axis.ticks_font.size"`) of the configuration of a graph is
 * specified. That is, whether it differs from the same field of the default configuration of the same kind of graph.
 *
 * @param configuration The configuration.
 * @param options The options: the path of the field.
 * @returns Whether it is specified.
 * @throws {InvalidGraphError} If the configuration has no field at the `path`.
 */
export declare function is_specified_field(configuration: AbstractGraphConfiguration, options: PathOptions): boolean;
/** A Plotly object: a trace, the layout, or a part of them, as JSON. */
export type PlotlyObject = Record<string, unknown>;
/** A Plotly figure, as JSON: its traces, its layout, its configuration and its (empty) frames. */
export interface PlotlyFigure {
	/** The traces. */
	readonly data: PlotlyObject[];
	/** The layout. */
	readonly layout: PlotlyObject;
	/** The configuration of the figure's behavior in a page. */
	readonly config: PlotlyObject;
	/** The frames of an animation (none). */
	readonly frames: PlotlyObject[];
}
/** A graph of a kind which is drawn. */
export type DrawnGraph = PointsGraph | LineGraph | LinesGraph | BarsGraph | SeriesBarsGraph | DistributionGraph | DistributionsGraph | HeatmapGraph;
/**
 * Whether a graph draws the field at the `path` (e.g., `"density_axis.ticks_font.size"`) of its configuration.
 * Specifying a field which isn't relevant is an error. Only the leaf fields of the axes are checked; any other field is
 * relevant.
 *
 * Each kind of graph says, for each of its axes, whether it has a title, whether it has ticks, whether it is numeric,
 * and whether it is positioned. The `scale` fields are relevant for a numeric axis. So are its `show_grid`, and its
 * `grid_color` if the `show_grid` is set. The `show_ticks` is relevant for an axis with ticks. If it is set, so are the
 * `ticks_angle` and the `ticks_font`, and the `scale.ticks_digits` of a numeric axis. The `position` and
 * `position_value` are relevant for a positioned axis. The `title` and `title_font` are relevant for an axis with a
 * title.
 *
 * @param configuration The configuration of the graph.
 * @param options The options: the path of the field.
 * @returns Whether the graph draws the field.
 * @throws {InvalidGraphError} If the `path` is in an axis, but isn't a leaf field of the axis.
 */
export declare function is_relevant_field(configuration: AbstractGraphConfiguration, options: PathOptions): boolean;
/** A drawing which a drawing's `show` shows in an element. */
export interface ShownDrawing {
	/** Remove the shown drawing from its element, and free its URL. Closing it again does nothing. */
	close(): void;
}
/** The name of the kind of a graph, as the wire's tag has it (e.g. `"HeatmapGraph"`). */
export type GraphKind = DrawnGraph["kind"];
/**
 * The kind of the graph of a figure's layout, as a graph's `compile` writes it in the layout's `meta`, under
 * `some_graphs_kind`. The export page reads it to render a figure which a wrapper gives as JSON.
 *
 * @param layout The figure's layout.
 * @returns The kind of the compiled graph.
 * @throws {InvalidGraphError} If the layout holds no kind of a graph.
 */
export declare function figure_graph_kind(layout: unknown): GraphKind;
/** The fields of a new {@link GraphFigure}. */
export interface GraphFigureOptions {
	/** The figure. */
	figure: PlotlyFigure;
	/** The sizes of the figure. */
	sizes: GraphSizes;
	/** The kind of the compiled graph. */
	graph_kind: GraphKind;
}
/**
 * A graph compiled to a Plotly figure, with its sizes, as a graph's `compile` gives it. "The figure" in the usage page
 * says what it holds.
 */
export declare class GraphFigure {
	/** The figure. */
	readonly figure: PlotlyFigure;
	/** The sizes of the figure, in whole pixels, as it is laid out. */
	readonly sizes: GraphSizes;
	/** The kind of the compiled graph (e.g. `"HeatmapGraph"`). */
	readonly graph_kind: GraphKind;
	/**
	 * Construct a {@link GraphFigure} from its fields.
	 *
	 * @param options The fields.
	 */
	constructor(options: GraphFigureOptions);
	/**
	 * The figure as the JSON text which Plotly reads. Each array of typed arrays of one type and one length (the rows
	 * of a matrix) is written as Plotly's `{"dtype": ..., "bdata": <base64>, "shape": ...}`.
	 *
	 * @returns The JSON text.
	 * @throws {Error} If the figure holds another typed array.
	 */
	to_json(): string;
	/**
	 * Render the figure as a static drawing, at its own size (the `figure` of its sizes), as Plotly exports it. The
	 * drawing's texts are in the fonts which the figure's `layout.meta` lists (see a graph's `compile`). A PNG and an
	 * SVG hold where the graph's data is drawn.
	 *
	 * @param options The options: the format, which is a PNG, an SVG or a PDF.
	 * @returns The drawing.
	 * @throws {InvalidGraphError} If the format is HTML, since HTML renders only from a graph.
	 * @throws {FontLoadError} If a font can't be fetched or loaded.
	 */
	render(options: FigureRenderOptions): Promise<Drawing>;
}
/** The fields of a new {@link Drawing}. */
export interface DrawingOptions {
	/** The format. */
	format: DrawingFormat;
	/** What a file of the format holds: bytes for a PNG or a PDF, and text for the other formats. */
	content: Uint8Array | string;
	/** The sizes of the drawn figure, or `null` for an HTML page. */
	sizes: GraphSizes | null;
	/** The kind of the drawn graph. */
	graph_kind: GraphKind;
}
/** A graph rendered in a format. */
export declare class Drawing {
	/** The format. */
	readonly format: DrawingFormat;
	/** What a file of the format holds: bytes for a PNG or a PDF, and text for the other formats. */
	readonly content: Uint8Array | string;
	/**
	 * The sizes of the drawn figure, in whole pixels. An HTML page has none, since it lays out the graph at the size
	 * it is shown at.
	 */
	readonly sizes: GraphSizes | null;
	/** The kind of the drawn graph (e.g. `"HeatmapGraph"`). */
	readonly graph_kind: GraphKind;
	/**
	 * Construct a {@link Drawing} from its fields.
	 *
	 * @param options The fields.
	 * @throws {InvalidGraphError} If the content isn't bytes for a PNG or a PDF, or text for another format. Or if the
	 * sizes are given for an HTML page, or missing for another format.
	 */
	constructor(options: DrawingOptions);
	/**
	 * Save the drawing: the browser downloads its file, as the download button does. The file's name is the base
	 * path, plus the suffix of the format (`.png`, `.svg`, `.pdf`, `.html` or `.standalone.html`). Saving the same
	 * name twice in a page is an error. Pass another base path to save another file.
	 *
	 * @param options The options: the base path.
	 * @throws {InvalidGraphError} If a directory is given, if the base path has a directory part or ends with the
	 * suffix of a format, or if this page already saved a file of the name.
	 */
	save(options?: DrawingSaveOptions): void;
	/**
	 * Show the drawing in an element of a page, which may hold nothing else. A PNG and an SVG show as an image at the
	 * drawing's figure size. A PDF shows in the browser's PDF viewer, in a frame which fills the element. The viewer
	 * shows the page at 100%, which is the figure's size, with its PDF toolbar and margins around it. An HTML page
	 * shows in a frame which fills the element, since it lays out the graph at the size it is shown at. Showing another
	 * drawing in the element replaces it.
	 *
	 * @param element The element.
	 * @returns The shown drawing, to close when it is no longer shown.
	 */
	show(element: HTMLElement): ShownDrawing;
}
/**
 * A button of a host, which the Plotly toolbar shows after its download button (see {@link ShowOptions} and
 * {@link show_plotly_toolbar}). Its `name` and `title` are as in Plotly's `modeBarButtonsToAdd`.
 */
export interface ShownGraphButton {
	/** The name of the button, unique among the buttons of the Plotly toolbar. It can't be `download`. */
	readonly name: string;
	/** The tooltip of the button. */
	readonly title: string;
	/** The icon of the button. */
	readonly icon: PlotlyToolbarIcon;
	/** Called when the user clicks the button. */
	readonly on_click: () => void;
}
/** The icon of a button of the Plotly toolbar: an SVG path in a box, as Plotly's icons are. */
export interface PlotlyToolbarIcon {
	/** The width of the box. */
	readonly width: number;
	/** The height of the box. */
	readonly height: number;
	/** The SVG path, whose `y` coordinates grow downward. */
	readonly path: string;
}
/** The options of {@link show_plotly_toolbar}. */
export interface PlotlyToolbarOptions {
	/** Called with the format which the user chose in the download menu. The host writes the file. */
	on_download: (format: DrawingFormat) => void;
	/** The host's own buttons, which follow the download button, in their order. By default, none. */
	buttons?: readonly ShownGraphButton[];
}
/** A row of buttons which {@link show_plotly_toolbar} shows over an element. */
export interface ShownPlotlyToolbar {
	/**
	 * Remove the row.
	 *
	 * @throws {InvalidGraphError} If the row is removed already, or another {@link show_plotly_toolbar} in its element
	 * replaced it.
	 */
	close(): void;
}
/**
 * Show a row of buttons which looks like the Plotly toolbar over an element, which shows a static image of a graph. A
 * host gives its static images the same buttons as the graphs which a graph's `show` draws.
 *
 * The row is at the top right of the element. It shows only while the mouse is over the element, or the focus is in
 * it, as the Plotly toolbar does. Its colors are those of the Plotly toolbar over a white figure. The element is
 * positioned (`position: relative`, unless it is positioned already) while it shows the row.
 *
 * The first button is the download button: the icon and the tooltip of a shown graph's. It shows the same menu
 * of the formats. Choosing one calls the `on_download` option with it, and the host writes the file. The host's own
 * buttons (the `buttons` option) follow it, in their order. Clicking one calls its `on_click`. Each button's title is
 * its tooltip. The options are copied, so changing them after the call changes nothing.
 *
 * A row which the element shows already is replaced.
 *
 * @param element The element.
 * @param options The function which writes a file, and the host's buttons.
 * @returns The shown row, to close when it is no longer shown.
 * @throws {InvalidGraphError} If a name of a host's button isn't unique, or is `download`.
 */
export declare function show_plotly_toolbar(element: HTMLElement, options: PlotlyToolbarOptions): ShownPlotlyToolbar;
/**
 * The parts of plotly.js which a graph's `show` uses. A page gets them from a plotly.js bundle (e.g.
 * `plotly.js-dist-min`), which defines the global `Plotly`.
 */
export interface PlotlyLibrary {
	/**
	 * Draw a figure in an element.
	 *
	 * @param element The element.
	 * @param figure The figure.
	 * @returns When the figure is drawn.
	 */
	newPlot(element: HTMLElement, figure: PlotlyFigure): Promise<unknown>;
	/**
	 * Draw a figure in an element which shows a figure already, changing only what differs. A figure without a
	 * `config` keeps the configuration of the shown figure, and a figure without `frames` keeps its frames.
	 *
	 * @param element The element.
	 * @param figure The figure.
	 * @returns When the figure is drawn.
	 */
	react(element: HTMLElement, figure: Pick<PlotlyFigure, "data" | "layout"> & Partial<Pick<PlotlyFigure, "config" | "frames">>): Promise<unknown>;
	/**
	 * Remove the figure from an element, with its event handlers.
	 *
	 * @param element The element.
	 */
	purge(element: HTMLElement): void;
	/**
	 * Export the figure which an element shows as an SVG, drawn again at a size.
	 *
	 * @param element The element.
	 * @param options The format (always `svg`) and the size.
	 * @returns The data URL of the SVG.
	 */
	toImage(element: HTMLElement, options: {
		readonly format: "svg";
		readonly width: number;
		readonly height: number;
	}): Promise<string>;
	/** Plotly's hover labels. */
	readonly Fx: {
		/**
		 * Draw a hover label of Plotly, given its text and its place.
		 *
		 * @param item The text, the place and the style of the label.
		 * @param options Where to draw the label.
		 * @returns The label.
		 */
		loneHover(item: PlotlyObject, options: PlotlyObject): unknown;
		/**
		 * Remove the hover labels which `loneHover` drew in a container.
		 *
		 * @param container The container.
		 */
		loneUnhover(container: Element): void;
	};
}
/** The options of a graph's `show`. */
export interface ShowOptions {
	/**
	 * The size of the figure. The shown graph is laid out at each size of its element, as an HTML page is at each size
	 * it is shown at. So a given length is an error. Leaving it out keeps one call shape for `show`, `render` and
	 * `save`.
	 */
	size?: MaybePixelSize | MaybePixelSizeOptions;
	/**
	 * The placement of the rows and the columns of a heatmap graph. Without it, a heatmap graph is placed by
	 * {@link place_heatmap}.
	 */
	placement?: HeatmapGraphPlacement;
	/** The plotly.js which draws the figure. By default, the global `Plotly`. */
	plotly?: PlotlyLibrary;
	/**
	 * The bytes of the files of some of the fonts which the figure bundles (see `FigureConfiguration.fonts`), by their
	 * URLs. These fonts are loaded from their bytes, rather than from their URLs.
	 */
	fonts?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
	/**
	 * Called with the sizes of the drawn figure (as a graph's `compile` gives them): once it is first drawn, and again
	 * each time a resize draws it with other sizes.
	 */
	on_sizes?: (sizes: GraphSizes) => void;
	/**
	 * Called with the selection which the user made in the drawn figure of a points graph, in the units of its `x` and
	 * `y` data: a box (Plotly's box select) or a polygon (its lasso select). Called with null when the user clears the
	 * selection (e.g. by a double click). Other graphs have no selection.
	 */
	on_selection?: (selection: SelectionData | null) => void;
	/**
	 * The base path of the files which the download button writes: each file's name is its last part, plus the
	 * extension of the format (e.g. `.png`). A wrapper's show gives the base path of its save, so a download and a save
	 * of a graph have the same name. By default, the graph kind's default base path (see `DEFAULT_BASE_PATHS`).
	 */
	base_path?: string;
	/**
	 * The host's own buttons, which the Plotly toolbar shows after the download button, in their order. By default,
	 * none.
	 */
	buttons?: readonly ShownGraphButton[];
}
/** A graph which a graph's `show` shows in an element. */
export interface ShownGraph {
	/**
	 * The sizes of the latest figure of the graph which Plotly drew (as a graph's `compile` gives them). A resize
	 * changes them once its figure is drawn.
	 *
	 * @throws {InvalidGraphError} If the graph is closed, or another `show` in its element replaced it.
	 */
	readonly sizes: GraphSizes;
	/**
	 * Stop showing the graph: stop watching the element's size and the hovers, and remove the figure, with the error
	 * box over it (if any).
	 *
	 * @throws {InvalidGraphError} If the graph is closed already, or another `show` in its element replaced it.
	 */
	close(): void;
}
/**
 * Show why a graph can't be drawn, in a box in an element. A graph's `show` shows its own errors this way. A host may
 * show its own errors (e.g. of a data source) in the same box.
 *
 * The box has the title "This graph can't be drawn", then the kind of the error, then its message. The kind is an
 * invalid graph (an {@link InvalidGraphError}, whose box also shows its `path`), a font which can't be loaded (a
 * {@link FontLoadError}), or an internal error (any other error). The message is in a monospace block, which keeps its
 * line breaks, scrolls, and can be selected and copied. The box is plain DOM with inline styles. It needs neither
 * Plotly nor the page's styles. Its colors are the system colors of the user's color scheme (light or dark).
 *
 * If the element shows a graph (by a graph's `show`), the graph stays, dimmed, under a layer which holds the box.
 * The layer covers only the element. While the layer is shown, the element is positioned (`position: relative`, unless
 * it is positioned already) and isolated (`isolation: isolate`). Otherwise, the box replaces whatever the element
 * holds. Either way, the box is at most the element's size, and scrolls inside it. A box which the element shows
 * already is replaced. The next `show` in the element which succeeds removes the box, as does closing the graph under
 * it. This includes a `show` which started before this, and finishes after it: its graph
 * replaces the box, or its own error box does.
 *
 * @param element The element.
 * @param error The error (any thrown value).
 */
export declare function show_error(element: HTMLElement, error: unknown): void;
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
 * Count units of the page's own work, and try to beat (see `beat`) once per 10,000 units. A unit is a value (a number,
 * a character of a string, a byte) which the work processed. A count is the size of the work which a step did, so the
 * clock is checked often enough whatever the sizes of the steps.
 *
 * @param n_units The number of units of work done since the last count.
 */
export declare function count_work(n_units: number): void;
/** Send a beat of work (`{"kind": "work"}`), unless the page sent a beat in the last second. */
export declare function beat(): void;
/**
 * Announce that Plotly is about to draw a figure, which beats nothing while it draws: send a beat of the draw, with
 * the number of the figure's data entries (`{"kind": "draw", "n_entries": ...}`). The driver allows a draw a time by
 * its number of entries. It is sent before every draw.
 *
 * @param figure The figure.
 */
export declare function announce_draw(figure: {
	readonly data: unknown;
}): void;
/**
 * Sum Float32 values in the SomeGraphs WebAssembly module.
 *
 * The sum is accumulated in Float64, in a fixed order, so it is the same in every browser and on every server.
 *
 * @param values The values to sum.
 * @returns The sum of the values.
 */
export declare function sum_float32(values: Float32Array): Promise<number>;
/**
 * The error of a font which a figure bundles, which can't be fetched or loaded. Its message names the font's URL.
 */
export declare class FontLoadError extends Error {
	/**
	 * Construct the error of a font.
	 *
	 * @param message What failed.
	 * @param options The error's options (e.g. its cause).
	 */
	constructor(message: string, options?: ErrorOptions);
}
/**
 * The fonts which a graph's figure bundles and its texts use, in all their families (as all the texts are in the
 * figure's `font_family`). The texts use the regular face (the hover labels are in it), and the face of each font of
 * the graph's configuration (see `FontConfiguration`), whether its part is shown or not.
 *
 * @param graph The graph.
 * @returns The used fonts, in the order the figure bundles them.
 */
export declare function used_fonts(graph: DrawnGraph): BundledFont[];
/**
 * The fonts of a figure's layout, as a graph's `compile` writes them (see `figure_with_fonts`).
 *
 * @param layout The figure's layout.
 * @returns The fonts, or none if the layout holds none.
 * @throws {InvalidGraphError} If the layout's fonts aren't an array.
 */
export declare function figure_fonts(layout: unknown): BundledFont[];
/**
 * The bytes of the file of a font which a figure bundles, fetched from its URL, and checked against the font's
 * integrity (see `is_of_integrity`). The page can read them only if the server allows the page's origin (e.g. by
 * `Access-Control-Allow-Origin: *`). The page beats (see `beat`) per chunk of the file as it arrives.
 *
 * @param font The font.
 * @returns The bytes.
 * @throws {FontLoadError} If the fetch fails (e.g. offline), the bytes aren't of the integrity, or the fetch's status
 *     isn't OK.
 */
export declare function fetched_font(font: BundledFont): Promise<Uint8Array<ArrayBuffer>>;
/**
 * Load fonts which a figure bundles, and add them to the page's fonts (`document.fonts`). Each is added as the face of
 * its family which it is: bold or not, and italic or not. A font whose bytes are given is loaded from them, if they
 * are of its integrity (see `is_of_integrity`). Otherwise, it is fetched (see {@link fetched_font}).
 *
 * The page loads each face once. A face which the page holds or is loading isn't loaded again, and a face which
 * failed to load is loaded again by a later call. Each face is added once it is loaded, and then the widths measured
 * so far are forgotten, as they may be of other fonts. By default, a face can't be loaded from another URL than the
 * one the page loaded it from, as the page would then hold 2 faces of one name. A page which draws many graphs (e.g.
 * the export page) may instead replace the face: the old face is removed from the page, and the new one is loaded.
 *
 * @param fonts The fonts.
 * @param given_bytes The bytes of some of the fonts, by their URLs.
 * @param is_replacing_changed_faces Whether to replace a face which the page loaded from another URL.
 * @throws {FontLoadError} If a font can't be fetched or loaded, its given bytes aren't of its integrity, or the page
 *     loaded its face from another URL (unless it is replacing such faces).
 */
export declare function load_fonts(fonts: readonly BundledFont[], given_bytes: ReadonlyMap<string, Uint8Array<ArrayBuffer>> | undefined, is_replacing_changed_faces?: boolean): Promise<void>;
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
 * gives it for an SVG.
 * @returns The text of the SVG with the fonts.
 * @throws {FontLoadError} If the file of a font can't be fetched, or isn't of a font.
 */
export declare function svg_with_fonts(svg: string, fonts: readonly BundledFont[], given_bytes?: ReadonlyMap<string, Uint8Array>, subset_font?: (bytes: Uint8Array, text: string) => Promise<Uint8Array>): Promise<string>;
/**
 * A PNG of an SVG, drawn at a size through a canvas. The image of the SVG can't use the page's fonts (see
 * {@link svg_with_fonts}).
 *
 * @param svg The text of the SVG.
 * @param size The size of the PNG, in pixels.
 * @returns The bytes of the PNG, in base64.
 */
export declare function svg_to_png(svg: string, size: {
	readonly width: number;
	readonly height: number;
}): Promise<string>;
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
export declare function svg_to_pdf(svg: string, size: {
	readonly width: number;
	readonly height: number;
}, fonts: readonly BundledFont[], given_bytes?: ReadonlyMap<string, Uint8Array>): Promise<string>;
/**
 * Place the rows and the columns of a heatmap graph, after validating it: compute the final order of the entries of
 * each side, and the tree they were placed by, if one is needed (see `HeatmapSideConfiguration`). The placement is
 * computed in the SomeGraphs WebAssembly module, which is instantiated on the first use. It gives the same placement
 * in every browser and on every server.
 *
 * A side without an `arrange_by` is clustered and slanted by the entries as their colors show them (see
 * `ArrangementData`). With a `log_base` in the colors scale, these are the logs of the entries plus the
 * `log_regularization`.
 *
 * A side whose `include_hidden` is `false` leaves its hidden entries out of the placement: out of its own clustering or
 * slant, and out of the other side's data. Its hidden entries then come last in its order, each joining the root of
 * its tree at the height of the root. A given order (with no tree) isn't changed by hiding. A side which doesn't copy
 * the other side keeps its given tree as it is. A side which copies the other side (by `SameOrder` or `SameTree`) takes
 * the other side's mask and `include_hidden`, so it is cut as the other side is. Its given tree, if any, still has all
 * the entries, and is ordered toward the other side's final order of all the entries. A copied tree is the other
 * side's final tree, whose branches the copying side orders by its own order source. If the other side's slant of the
 * entries follows the copying side's final order, the copied tree is the other side's tree as it was built (clustered
 * or given) instead.
 *
 * When both sides slant the entries with the same kind of weights, they are slanted together. A slant of a side whose
 * other side copies its order slants the entries in the same mode. Otherwise a slant of the entries follows the other
 * side's final order.
 *
 * Each tree's merges are oriented so each merge's left node comes first in the side's order, which is the left-first
 * order of the merges. A computed tree's merges are in the order they were made, and its linkage is named as Julia's
 * Clustering.jl names it (e.g. `ward`). A given or copied given tree keeps its merges' order, its heights and its
 * linkage.
 *
 * The placement of each side is kept in memory, for the last 64 sides placed. It is reused as long as nothing it reads
 * changes (see the table of what a side's placement reads in `HeatmapSideConfiguration`). An array is known by the hash
 * of its contents, which is computed once for the array's life. So an array is never changed in place once it is in a
 * graph. A typed array given to a setter is kept, not copied, so a caller copies an array out of WebAssembly memory or
 * scratch memory before setting it.
 *
 * The graph is placed from a snapshot: a {@link clone_sharing_data} of it, taken before anything else. So the caller
 * may change the graph's structs right after the call, and the placement doesn't see the change.
 *
 * @param graph The graph.
 * @returns The placement of the rows and the columns, for the `placement` of a graph's `show`.
 * @throws {InvalidGraphError} If the graph can't be drawn, or a side to cluster has too many entries for the memory of
 *     WebAssembly (4 GiB). The message suggests a slanted or given order, or fewer entries.
 * @throws {Error} If the memory of WebAssembly can't grow to what the placement needs.
 */
export declare function place_heatmap(graph: HeatmapGraph): Promise<HeatmapGraphPlacement>;
/** How a number is written as text: with a fixed number of `digits`, or of significant `sigdigits`. */
export interface NumberTextOptions {
	/** The number of digits after the decimal point, if fixed. */
	readonly digits?: number | null;
	/** The number of significant digits, if not fixed. */
	readonly sigdigits?: number | null;
	/** Whether to group the digits by 3. */
	readonly separated?: boolean;
}
/**
 * A value as text. Exactly one of `digits` and `sigdigits` must be given.
 *
 * With `digits`, the text has a fixed number of digits after the decimal point (e.g. `0.01` for `0.012345` with 2
 * digits).
 *
 * With `sigdigits`, the text has that many significant digits (e.g. `0.0123` for `0.012345` with 3 digits). It has as
 * many digits after the decimal point as these need, so trailing zeros are kept (e.g. `25.0` for `25` with 3 digits).
 * It never uses scientific notation (e.g. `1230` for `1234` with 3 digits).
 *
 * If `separated` (the default), the digits are grouped by 3, with a narrow no-break space, on both sides of the decimal
 * point (e.g. `12 345.678 9`, or `0.000 123`). This is a no-op for short numbers.
 *
 * @param value The value.
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export declare function number_text(value: number, options: NumberTextOptions): string;
/**
 * A value (a fraction) as a percent: the {@link number_text} of the percent (100 times the value), with the same
 * options, followed by `%` (e.g. `25.0%` for `0.25` with 1 digit, or `0.123%` for `0.00123` with 3 significant digits).
 * A value which isn't finite has no `%`.
 *
 * @param value The value.
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export declare function percent_text(value: number, options: NumberTextOptions): string;
/** How a number is written as text in scientific notation: with a fixed number of `digits` after the decimal point. */
export interface ScientificTextOptions {
	/** The number of digits after the decimal point. */
	readonly digits: number;
	/** Whether to group the digits of the mantissa by 3. */
	readonly separated?: boolean;
}
/**
 * A value in scientific notation, with `digits` digits after the decimal point, and an exponent of at least 2 digits
 * (e.g. `1.23e-02` for `0.012345` with 2 digits). The digits of the mantissa are `separated` (by default) as in
 * {@link number_text}. Those of the exponent never are.
 *
 * @param value The value.
 * @param options The `digits`, and whether the digits are `separated`.
 * @returns The text.
 * @throws {InvalidGraphError} If the `digits` isn't an integer of at least 0.
 */
export declare function scientific_text(value: number, options: ScientificTextOptions): string;
/**
 * A {@link HoverFormat} showing each value as its {@link number_text} with these options. A fixed number of `digits`
 * suits a linear scale, and `sigdigits` suits a log scale.
 *
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export declare function number_format(options: NumberTextOptions): NumberFormat;
/**
 * A {@link HoverFormat} showing each value (a fraction) as its {@link percent_text} with these options. This matches
 * an axis whose `scale.percent` is set.
 *
 * @param options The `digits` or the `sigdigits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If not exactly one of `digits` and `sigdigits` is given, or if it is too low.
 */
export declare function percent_format(options: NumberTextOptions): PercentFormat;
/**
 * A {@link HoverFormat} showing each value as its {@link scientific_text} with these options.
 *
 * @param options The `digits`, and whether the digits are `separated`.
 * @returns The hover format.
 * @throws {InvalidGraphError} If the `digits` isn't an integer of at least 0.
 */
export declare function scientific_format(options: ScientificTextOptions): ScientificFormat;
/** The options of {@link log_hover_format}. */
export interface LogHoverFormatOptions {
	/** The base of the exponent, or `null` for none. */
	readonly log_base: LogBase | null;
	/** Whether the exponent is of the percent (100 times the value). By default, it isn't. */
	readonly percent?: boolean;
}
/**
 * A {@link HoverFormat} showing each value by the `hover_format`, followed by its exponent in the `log_base`, marked as
 * the ticks of a `Log2Base` axis are (e.g. `4.00 (<sub>2</sub>2.00)` for 4, with a `Log2Base`). This matches an axis
 * or a color scale with this `log_base`. If `percent`, the exponent is of the percent, as for an axis whose
 * `scale.percent` is set. The exponent has 2 digits after the decimal point. A value which isn't positive has no
 * exponent. Without a `log_base`, this is just the `hover_format`, so it may wrap any hover format.
 *
 * @param hover_format How to show the value itself.
 * @param options The base of the exponent, and whether it is of the percent.
 * @returns The hover format.
 * @throws {InvalidGraphError} If the `hover_format` has an exponent already, and there is a `log_base`.
 */
export declare function log_hover_format(hover_format: HoverFormat, options: LogHoverFormatOptions): HoverFormat;
/**
 * The text of a message of a page: `{"message": <wire JSON>, "buffers": [<base64>, ...]}`, holding the JSON of a
 * value's wire form as is, and its binary buffers in base64. Each `<` is written as its JSON escape (a backslash, then
 * `u003c`), so the text can be in a script element.
 *
 * @param wire The value's wire form.
 * @returns The text.
 */
export declare function page_message(wire: Wire): string;
/**
 * The wire form of a parsed message of a page (see {@link page_message}).
 *
 * @param message The parsed message.
 * @param options The name of the message in errors.
 * @returns The wire form.
 */
export declare function page_message_wire(message: unknown, options: Required<WireOptions>): Wire;
/**
 * The bytes of a base64 text.
 *
 * @param text The base64 text.
 * @returns Its bytes.
 */
export declare function base64_bytes(text: string): Uint8Array<ArrayBuffer>;
/**
 * The base64 of some bytes.
 *
 * @param bytes The bytes.
 * @returns Their base64.
 */
export declare function base64(bytes: Uint8Array): string;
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
/**
 * Set the default format of a graph's save. A left-out option keeps its default.
 *
 * @param options The options: the default format.
 * @throws {InvalidGraphError} If the format isn't one of a drawing, or if a directory is given.
 */
export declare function set_figure_defaults(options?: FigureDefaultsOptions): void;
/**
 * Show the graph of a page which an HTML `render` wrote, in the element which fills the window. The page calls
 * this when it loads. It reads the graph, its placement and the base path of its downloads from the page, then shows
 * the graph by its `show`. A standalone page holds the bytes of each bundled font which the figure uses, so these
 * fonts are loaded from these bytes. A small page holds none, so they are loaded from their URLs.
 *
 * A page whose writer gave it no title (see `GraphToHtmlOptions.title`) is titled by its figure's title as plain text
 * (see `plain_text`). Its title is "SomeGraphs graph" if the figure has none, or if its graph can't be read.
 *
 * The page's `<body>` holds where the graph's data is drawn (the `used_data` of its sizes, see {@link GraphSizes}) as
 * the attributes `data-left`, `data-top`, `data-width` and `data-height`, in whole pixels from the figure's top-left
 * corner. They are set once the figure is first drawn, and again whenever a resize changes them (see the `on_sizes`
 * of {@link ShowOptions}).
 *
 * Any error is shown in the element by {@link show_error}, and thrown. This includes the errors of reading the page,
 * and those of the graph's `show` (e.g. an {@link InvalidGraphError}, or a {@link FontLoadError}).
 *
 * @returns The shown graph.
 * @throws {Error} If the page can't show its graph.
 */
export declare function show_page(): Promise<ShownGraph>;
/**
 * A function which measures the width in pixels of a text, in a font (its size in pixels, and whether it is bold and
 * whether it is italic), in a font family (a CSS font-family list, as the `font_family` of a figure's configuration).
 */
export type TextMeasurer = (text: string, font: FontConfiguration, font_family: string) => number;
/**
 * Set the function which measures the widths of texts, which lay out the figures. By default, a browser's canvas
 * measures them (`measureText`), in the font the browser draws them with. Without a browser (e.g. in Node), set a
 * measurer before drawing a graph. Setting `null` restores the default.
 *
 * @param measurer The measurer, or `null` for the default one.
 */
export declare function set_text_measurer(measurer: TextMeasurer | null): void;
/**
 * The color scales which a {@link NamedPalette} names. Its name may add suffixes, which change the scale (see {@link
 * NamedPalette}). Each scale is the value of each of its colors, in non-decreasing order, from 0 to 1.
 */
export declare const NAMED_COLOR_SCALES: ReadonlyMap<string, readonly (readonly [
	number,
	string
])[]>;
/**
 * The color of the entities whose categorical value is empty, by default. The `HSV` color scale of a computed palette
 * holds only fully saturated colors, and this isn't one of them.
 */
export declare const EMPTY_CATEGORY_COLOR: string;
/**
 * The format of a value of a hover when no `hover_format` is given, for a floating point value: 3 significant digits.
 * An integer value is shown in full.
 */
export declare const DEFAULT_HOVER_FORMAT: NumberFormat;
/**
 * What a filled template is for. Each part has a template for each, and each list of names has a form for each.
 *
 * - `FileNamePurpose` fills the file name of a graph.
 * - `TitlePurpose` fills a title of a graph.
 * - `DescriptionPurpose` fills the description of a graph.
 */
export type TemplatePurpose = "FileNamePurpose" | "TitlePurpose" | "DescriptionPurpose";
/** A list of names, such as the types of the shown entries. Up to 2 are named, and more are counted. */
export interface TemplateNames {
	/** The names, in their order. */
	readonly names: readonly string[];
	/** The word which counts more than 2 names, such as `types` in `3 types`. */
	readonly counted: string;
}
/** A part with its own templates, such as a gene selection or an entry filter. */
export interface TemplatePart {
	/** The template of each purpose. */
	readonly templates: Readonly<Record<TemplatePurpose, string>>;
	/** The values of the parameters of the templates. */
	readonly parameters: TemplateParameters;
}
/**
 * The value of a template parameter: a string, a number, a list of names, a part, or a list of parts. A number is
 * written in its shortest form which reads back the same, as `String` writes it (`100`, `1.5`, `1e+21`). A list of
 * parts is joined by `_` in a file name, and by a space otherwise.
 */
export type TemplateValue = string | number | TemplateNames | TemplatePart | readonly TemplatePart[];
/** The values of the parameters of a template, by name. */
export type TemplateParameters = Readonly<Record<string, TemplateValue>>;
/**
 * The error of a template which can't be filled. Its message says what is wrong, quoting the template.
 */
export declare class TemplateError extends Error {
	/**
	 * Construct the error of a problem.
	 *
	 * @param template The template.
	 * @param message What is wrong.
	 */
	constructor(template: string, message: string);
}
/** The options of {@link fill_template}. */
export interface FillTemplateOptions {
	/** The values of the parameters. */
	readonly parameters: TemplateParameters;
	/** What the text is for. */
	readonly purpose: TemplatePurpose;
	/** The axis of the entries of the graph, for a file name only. The default is none. */
	readonly axis?: string | null;
}
/**
 * Fill a template with the values of its parameters, for a purpose.
 *
 * - `{name}` puts in the value of the parameter `name`. Other text stays as it is.
 * - A list of names is named if it has up to 2, and counted otherwise. Its form follows the `purpose`: a file name gets
 *   `of_A_B` or `of_3_types`, a title `A, B` or `3 types`, and a description `of types A, B` or `of 3 types`.
 *   `{name:file_name}`, `{name:title}` or `{name:description}` picks the form of a list of names instead.
 * - A part is filled by its own template of the `purpose`, with its own parameters.
 * - An optional section `[...]` drops out if a list inside it is empty.
 * - A file name is made safe: each character (a Unicode code point) other than an ASCII letter, a digit, `_`, `.` or
 *   `-` becomes `_`. If an `axis` is given, `.<axis>s` is added first, as in `.metacells`.
 *
 * @param template The template, such as `{x_gene}_vs_{y_gene}`.
 * @param options The options: the values of the parameters, what the text is for, and the axis of a file name.
 * @returns The filled text.
 * @throws {TemplateError} If the template's syntax is wrong, or it names a parameter which isn't given.
 */
export declare function fill_template(template: string, options: FillTemplateOptions): string;
/** The version of the somegraphsts package. */
export declare const VERSION = "0.1.0-dev";

export {};
