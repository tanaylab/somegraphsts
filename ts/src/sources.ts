// Writing data into graph objects: the sinks which a put writes, and the kind-neutral puts of data. A put takes data
// in hand and writes it into its sinks. It never reads a data source.
//
// A graph object doesn't own its arrays. No array is changed in place once it's given to a put, or read from a graph:
// changing data means writing a new array. The renderer's keys (`render/keys.ts`) rely on this, since they hash an
// array's contents once for its life. So whether a put or a copy shares an array or copies it can't be seen. The puts
// of values and matrices keep the arrays they are given, since these may be big. The puts of names and of a mask copy
// theirs. The copies and the puts of entities and of an arrangement write new structs, which share the source's
// arrays. Every language holds this rule.
import { struct_parts } from "./schema/parts.ts";
import {
    ArrangementData,
    AxisConfiguration,
    clone_sharing_data,
    ColorsConfiguration,
    type Graph,
    type HoverFormat,
    LegendConfiguration,
    MatrixEntitiesData,
    type MatrixHoverLine,
    MatrixHoverTexts,
    MatrixHoverValues,
    MatrixValuesData,
    ScaleConfiguration,
    type SidePlacement,
    SizesConfiguration,
    type Tree,
    VectorEntitiesData,
    type VectorHoverLine,
    VectorHoverTexts,
    VectorHoverValues,
    VectorValuesData,
} from "./schema/types.ts";
import {
    InvalidGraphError,
    Matrix,
    type NumberArray,
    type NumbersInput,
    to_indices,
    to_number_matrix,
    to_numbers_or_strings,
    to_string_matrix,
} from "./schema_support.ts";
import {
    type AxisConfigurationFields,
    type ColorsConfigurationFields,
    HeatmapSide,
    type MatrixConfigurationFields,
    type MatrixDataFields,
    type MatrixFields,
    PartFields,
    type SizesConfigurationFields,
    type VectorConfigurationFields,
    type VectorDataFields,
    type VectorFields,
} from "./views.ts";

/**
 * A leaf which holds a value per entity: the values of a role, the entities they belong to, or the arrangement of the
 * entities of a heatmap side.
 */
export type VectorDataLeaf = VectorValuesData | VectorEntitiesData | ArrangementData;

/** A leaf which holds a value per entry of a matrix: the entries of a heatmap, or the cells they belong to. */
export type MatrixDataLeaf = MatrixValuesData | MatrixEntitiesData;

/** A leaf which holds graph data: a {@link VectorDataLeaf} or a {@link MatrixDataLeaf}. */
export type DataLeaf = VectorDataLeaf | MatrixDataLeaf;

/** A leaf which holds graph configuration: how a role is shown. */
export type ConfigurationLeaf = AxisConfiguration | ScaleConfiguration | ColorsConfiguration | SizesConfiguration;

/** A {@link DataLeaf} or a {@link ConfigurationLeaf}. */
export type AnyLeaf = DataLeaf | ConfigurationLeaf;

/**
 * Anything which may hold graph data: a view, the data half of one, or a side of a heatmap. {@link visit_data_sinks}
 * reaches the {@link DataLeaf} objects inside.
 */
export type DataContainer =
    VectorFields<VectorConfigurationFields> | MatrixFields | VectorDataFields | MatrixDataFields | HeatmapSide;

/**
 * Anything which may hold graph configuration: a view, or the configuration half of one.
 * {@link visit_configuration_sinks} reaches the {@link ConfigurationLeaf} objects inside.
 */
export type ConfigurationContainer =
    VectorFields<VectorConfigurationFields> | MatrixFields | VectorConfigurationFields | MatrixConfigurationFields;

/** A {@link DataContainer} or a {@link ConfigurationContainer}. */
export type AnyContainer = DataContainer | ConfigurationContainer;

/** One object which a put writes data into: a {@link DataContainer} or a {@link DataLeaf}. */
export type DataSink = DataContainer | DataLeaf;

/**
 * One object which a put writes configuration into: a {@link ConfigurationContainer} or a {@link ConfigurationLeaf}.
 */
export type ConfigurationSink = ConfigurationContainer | ConfigurationLeaf;

/**
 * Any one object which a put writes into: an {@link AnyContainer} or an {@link AnyLeaf}. A part of a graph (a
 * {@link PartFields}) isn't a sink, since it may play several roles. A put is given one of its roles (e.g. `part.x`)
 * or its `entities` instead.
 */
export type AnySink = AnyContainer | AnyLeaf;

/**
 * What a put takes: one {@link AnySink}, or an array of them, so one set of data can feed several places in the graph.
 * A put writes only the leaves of the half it writes, and ignores the rest. So a mixed array is fine, and either half
 * may match nothing at all.
 */
export type Sinks = AnySink | readonly AnySink[];

/**
 * What a put which writes a value per entity takes: every {@link Sinks} but a {@link MatrixDataLeaf}, which has no
 * place for such a value.
 */
export type VectorDataSinks = AnyContainer | ConfigurationLeaf | VectorDataLeaf | readonly AnySink[];

/**
 * What a put which writes a value per entry of a matrix takes: every {@link Sinks} but a {@link VectorDataLeaf}, which
 * has no place for such a value.
 */
export type MatrixDataSinks = AnyContainer | ConfigurationLeaf | MatrixDataLeaf | readonly AnySink[];

/** The options of {@link put_matrix_data}, and of {@link put_vector_data}. */
export interface DataOptions {
    /** The title of the values, and the prefix of their hover line. The default is no title. */
    readonly title?: string | null;
    /** The prefix of the hover line, instead of the `title`. `null` gives no prefix. The default is the `title`. */
    readonly hover_title?: string | null;
    /**
     * How to show each value in the hover line (e.g. as a percent). It doesn't change the values. The default shows a
     * floating point number with 3 significant digits, and any other value as it is.
     */
    readonly hover_format?: HoverFormat | null;
}

/** The options of {@link put_vector_data}. */
export interface VectorDataOptions extends DataOptions {
    /**
     * Whether the values are also a hover line of the entities. The default is `true`. Values which only arrange the
     * entries, whose numbers mean nothing to the viewer, aren't.
     */
    readonly is_hovered?: boolean;
}

/** The options of {@link put_matrix_names_data}. */
export interface PutMatrixNamesDataOptions {
    /** The name of each row. */
    readonly name_per_row: readonly string[];
    /** The name of each column. */
    readonly name_per_column: readonly string[];
}

/** The names of the rows and of the columns of some matrix sinks, as {@link get_matrix_names_data} gives them. */
export interface MatrixNames {
    /** The name of each row, or `null` if the rows have no names. */
    readonly name_per_row: string[] | null;
    /** The name of each column, or `null` if the columns have no names. */
    readonly name_per_column: string[] | null;
}

/** The options of {@link copy_entities}. */
export interface CopyEntitiesOptions {
    /** The sinks to copy into. */
    readonly destination: VectorDataSinks;
    /** The side of a heatmap to copy from. */
    readonly source: HeatmapSide;
}

/** The options of {@link copy_arrangement}. */
export interface CopyArrangementOptions {
    /** The sinks to copy into. */
    readonly destination: VectorDataSinks;
    /** The side of a heatmap to copy from. */
    readonly source: HeatmapSide;
}

/** The options of {@link copy_annotations}. */
export interface CopyAnnotationsOptions {
    /** The side of a heatmap to copy into. */
    readonly destination: HeatmapSide;
    /** The side of a heatmap to copy from. */
    readonly source: HeatmapSide;
}

/** The options of {@link copy_configuration}. */
export interface CopyConfigurationOptions {
    /** The side of a heatmap to copy into. */
    readonly destination: HeatmapSide;
    /** The side of a heatmap to copy from. */
    readonly source: HeatmapSide;
}

/** The options of {@link copy_side}. */
export interface CopySideOptions {
    /** The side of a heatmap to copy into. */
    readonly destination: HeatmapSide;
    /** The side of a heatmap to copy from. */
    readonly source: HeatmapSide;
    /** The computed placement of the `source`, as `await source.placement()` gives it, taken before the copy. */
    readonly placement: SidePlacement;
}

/**
 * Call a visitor on each data leaf which the sinks reach. A leaf is visited once, however many sinks reach it. All the
 * roles of the same entities share them, and a hover line is added to them, so it is added once. A matrix is walked
 * into its entries only, not into the entities of its rows and columns, which a value per entry doesn't fit.
 *
 * @param visitor The function to call on each leaf.
 * @param sinks The sinks.
 * @throws {InvalidGraphError} If a sink isn't a {@link AnySink}.
 */
export function visit_data_sinks(visitor: (leaf: DataLeaf) => void, sinks: Sinks): void {
    for (const leaf of sinks_leaves(sinks)) {
        if (is_data_leaf(leaf)) {
            visitor(leaf);
        }
    }
}

/**
 * Call a visitor on each configuration leaf which the sinks reach, once (see {@link visit_data_sinks}).
 *
 * @param visitor The function to call on each leaf.
 * @param sinks The sinks.
 * @throws {InvalidGraphError} If a sink isn't a {@link AnySink}.
 */
export function visit_configuration_sinks(visitor: (leaf: ConfigurationLeaf) => void, sinks: Sinks): void {
    for (const leaf of sinks_leaves(sinks)) {
        if (!is_data_leaf(leaf)) {
            visitor(leaf);
        }
    }
}

/**
 * Call a visitor on every struct which the target reaches: a whole graph, or some sinks. Each is visited once, however
 * many reach it, before the structs it holds. A view, and a half of one, are visited too. The walk doesn't go into a
 * leaf, the struct of a role (such as an {@link AxisConfiguration}), which the visitor handles whole. For example, this
 * hides every legend of a graph:
 *
 * ```ts
 * visit_graph_parts((part) => {
 *     if ("legend" in part) {
 *         part.legend = new LegendConfiguration();
 *     }
 * }, graph);
 * ```
 *
 * A put uses {@link visit_data_sinks} or {@link visit_configuration_sinks} instead. These call the visitor only on the
 * leaves of their half.
 *
 * @param visitor The function to call on each struct.
 * @param target A graph, or some sinks.
 * @throws {InvalidGraphError} If the target isn't a graph or {@link Sinks}.
 */
export function visit_graph_parts(visitor: (part: object) => void, target: Sinks | Graph): void {
    const visited = new Set<object>();
    for (const part of is_sinks_array(target) ? target : [target]) {
        visit_part(visitor, part, visited);
    }
}

/**
 * Put a value per entry into the sinks: as the values of a role, with the `title`, and as a hover line of the
 * entities, unless it isn't `is_hovered`. The values are stored as they are: their configuration put says how to show
 * them. That put should match the `hover_format` (e.g. a percent axis and a percent hover).
 *
 * @param sinks The sinks.
 * @param value_per_entry The value of each entry: numbers or strings.
 * @param options The title, the hover title, the hover format, and whether the values are hovered.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 * @throws {InvalidGraphError} If the entities already have hover lines of another size.
 */
export function put_vector_data(
    sinks: VectorDataSinks,
    value_per_entry: NumbersInput | readonly string[],
    options: VectorDataOptions = {},
): void {
    const values = to_numbers_or_strings(value_per_entry, "put_vector_data.value_per_entry");
    const title = options.title ?? null;
    const hover_title = options.hover_title === undefined ? title : options.hover_title;
    const hover_format = options.hover_format ?? null;
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorValuesData) {
            leaf.vector = values;
            leaf.title = title;
        } else if (leaf instanceof VectorEntitiesData) {
            if (options.is_hovered ?? true) {
                add_vector_hover_line(leaf, new VectorHoverValues({ values, title: hover_title, hover_format }));
            }
        } else if (!(leaf instanceof ArrangementData)) {
            // The arrangement of a heatmap side is written through its own views (its groups, its subgroups).
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Name the entities of the sinks. Where the graph has room to label the entities, the names are their tick labels.
 * They are also the first line of the hover of each entity. Entities which already have names must have the same
 * names, in the same order, so the values written so far stay under their names.
 *
 * @param sinks The sinks.
 * @param name_per_entry The name of each entity.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity, or if some entities
 * already have other names.
 */
export function put_vector_names_data(sinks: VectorDataSinks, name_per_entry: readonly string[]): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            put_entities_names(leaf, name_per_entry);
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * The names of the entities of the sinks, as {@link put_vector_names_data} gave them. This lets a fill get the data of
 * the entities which were already named, without being told again which entries they are. Entities with no names
 * don't count.
 *
 * @param sinks The sinks.
 * @returns The name of each entity, or `null` if none of the entities have names.
 * @throws {InvalidGraphError} If the sinks reach entities with different names.
 */
export function get_vector_names_data(sinks: VectorDataSinks): string[] | null {
    let names: string[] | null = null;
    for (const leaf of sinks_leaves(sinks)) {
        if (leaf instanceof VectorEntitiesData) {
            names = merged_names(names, leaf.names);
        }
    }
    return names;
}

/**
 * Hide the entities of the sinks which the mask doesn't show. Hidden entities are still part of the data, so they take
 * part in whatever is computed from it, unless the configuration says otherwise.
 *
 * @param sinks The sinks.
 * @param is_shown_per_entry Whether each entity is shown.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 */
export function put_vector_mask_data(sinks: VectorDataSinks, is_shown_per_entry: readonly boolean[]): void {
    const mask = [...is_shown_per_entry];
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            leaf.mask = mask;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Give the entities of the sinks an order: a permutation of their (0-based) indices. What the order means depends on
 * the graph: the order the points are drawn in, the order of the bars, or the layout of a heatmap side.
 *
 * @param sinks The sinks.
 * @param order The order.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 */
export function put_vector_order_data(sinks: VectorDataSinks, order: NumbersInput): void {
    const indices = to_indices(order, "put_vector_order_data.order");
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            leaf.order = indices;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Give the arrangement of the sinks (of the sides of a heatmap among them) a clustering tree of its entries, or none.
 *
 * @param sinks The sinks.
 * @param hclust The tree, with (0-based) indices, or `null` for none.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 */
export function put_vector_tree_data(sinks: VectorDataSinks, hclust: Tree | null): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof ArrangementData) {
            leaf.hclust = hclust;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Put a value per entry of a matrix into the sinks: as the values of the entries, with the `title`, and as a hover line
 * of the cells. The twin of {@link put_vector_data}. The entities of the rows and of the columns aren't written. Each
 * of them is sized by one side, so they are named by {@link put_matrix_names_data}.
 *
 * @param sinks The sinks.
 * @param value_per_row_per_column The value of each entry: a {@link Matrix}, or an array of rows.
 * @param options The title, the hover title and the hover format.
 * @throws {InvalidGraphError} If a sink is of a vector, which has no place for a value per entry of a matrix.
 * @throws {InvalidGraphError} If the cells already have hover lines of another size.
 */
export function put_matrix_data(
    sinks: MatrixDataSinks,
    value_per_row_per_column: Matrix<NumberArray> | readonly ArrayLike<number>[],
    options: DataOptions = {},
): void {
    const matrix = to_number_matrix(value_per_row_per_column, "put_matrix_data.value_per_row_per_column");
    const title = options.title ?? null;
    const hover_title = options.hover_title === undefined ? title : options.hover_title;
    const hover_format = options.hover_format ?? null;
    visit_data_sinks((leaf) => {
        if (leaf instanceof MatrixValuesData) {
            leaf.matrix = matrix;
            leaf.title = title;
        } else if (leaf instanceof MatrixEntitiesData) {
            add_matrix_hover_line(leaf, new MatrixHoverValues({ values: matrix, title: hover_title, hover_format }));
        } else {
            throw vector_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Name the rows and the columns of the matrix sinks. The twin of {@link put_vector_names_data}, with the same check of
 * the names the entities already have. The rows and the columns are named together. A matrix is walked into its
 * entries only, so this is what reaches the entities of its sides. A configuration has no rows or columns, so it is
 * ignored.
 *
 * @param sinks The sinks.
 * @param options The name of each row and the name of each column.
 * @throws {InvalidGraphError} If a sink is of a vector, which has no rows or columns, or if some rows or columns
 * already have other names.
 */
export function put_matrix_names_data(sinks: MatrixDataSinks, options: PutMatrixNamesDataOptions): void {
    const { name_per_row, name_per_column } = options;
    for (const data_fields of matrix_data_fields(sinks, "name")) {
        put_entities_names(data_fields.rows_entities, name_per_row);
        put_entities_names(data_fields.columns_entities, name_per_column);
    }
}

/**
 * The names of the rows and of the columns of the matrix sinks, as {@link put_matrix_names_data} gave them. The twin of
 * {@link get_vector_names_data}.
 *
 * @param sinks The sinks.
 * @returns The names of the rows and of the columns. Each is `null` if they have none.
 * @throws {InvalidGraphError} If a sink is of a vector, which has no rows or columns, or if the sinks reach rows, or
 * columns, with different names.
 */
export function get_matrix_names_data(sinks: MatrixDataSinks): MatrixNames {
    let name_per_row: string[] | null = null;
    let name_per_column: string[] | null = null;
    for (const data_fields of matrix_data_fields(sinks, "get the names of")) {
        name_per_row = merged_names(name_per_row, data_fields.rows_entities.names);
        name_per_column = merged_names(name_per_column, data_fields.columns_entities.names);
    }
    return { name_per_row, name_per_column };
}

/**
 * Add a line to the hover of each of the entities: its text, prefixed by the `title` (if any) as `title: text`. The
 * hover lines of the same entities must all have the same size.
 *
 * @param entities The entities: of a vector, or the cells of a matrix.
 * @param hovers The text of each entity: an array for the entities of a vector, and a {@link Matrix} or an array of
 *     rows for the cells of a matrix.
 * @param options The title of the line.
 * @throws {InvalidGraphError} If the texts don't fit the entities.
 * @throws {InvalidGraphError} If the entities already have hover lines of another size.
 */
export function add_hovers(
    entities: VectorEntitiesData | MatrixEntitiesData,
    hovers: readonly string[] | Matrix<string[]> | readonly (readonly string[])[],
    options: { readonly title?: string | null } = {},
): void {
    const title = options.title ?? null;
    if (entities instanceof VectorEntitiesData) {
        if (hovers instanceof Matrix || hovers.some((hover) => typeof hover !== "string")) {
            throw new InvalidGraphError(null, "the hovers of vector entities must be an array of strings");
        }
        const texts = (hovers as readonly string[]).map((text) => titled_hover(text, title));
        add_vector_hover_line(entities, new VectorHoverTexts({ texts }));
    } else {
        const texts = to_string_matrix(hovers, "add_hovers.hovers");
        const titled_texts = new Matrix({
            values: texts.values.map((text) => titled_hover(text, title)),
            rows: texts.rows,
            columns: texts.columns,
            layout: texts.layout,
        });
        add_matrix_hover_line(entities, new MatrixHoverTexts({ texts: titled_texts }));
    }
}

/**
 * Put the entities of a source into the entities of the sinks: its names, hover lines, mask and order. Each hover line
 * is a new line, which shares the arrays of the source's line.
 *
 * @param sinks The sinks.
 * @param source The entities to put.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 */
export function put_entities_data(sinks: VectorDataSinks, source: VectorEntitiesData): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            leaf.names = source.names;
            leaf.hover_lines = source.hover_lines.map((line) => clone_sharing_data(line));
            leaf.mask = source.mask;
            leaf.order = source.order;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Put an arrangement into the arrangement of the sinks (of the sides of a heatmap among them): its tree, groups,
 * subgroups, `order_by` values and `arrange_by` matrix. The tree is the source's. The groups, subgroups and `order_by`
 * values are new structs, which share the arrays of the source's.
 *
 * @param sinks The sinks.
 * @param source The arrangement to put.
 * @throws {InvalidGraphError} If a sink is of a matrix, which has no place for a value per entity.
 */
export function put_arrangement_data(sinks: VectorDataSinks, source: ArrangementData): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof ArrangementData) {
            leaf.hclust = source.hclust;
            leaf.groups = clone_sharing_data(source.groups);
            leaf.subgroups = clone_sharing_data(source.subgroups);
            leaf.order_by = clone_sharing_data(source.order_by);
            leaf.arrange_by = source.arrange_by;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

/**
 * Put a computed placement into a side of a heatmap. The side is then placed exactly as the placement says, without
 * clustering or slanting anything. The placement's order becomes the `order` of the entities, and the placement's tree
 * becomes the `hclust` of the arrangement. The placement of another side is `await side.placement()`.
 *
 * The inputs of the side which computed its own placement then have no effect, and giving an input with no effect is
 * an error (see `HeatmapSideConfiguration`). So this also clears them:
 *
 * - The `tree_source`, `order_source`, `linkage` and `metric` of its configuration. The sources are inferred from the
 *   given order and tree instead.
 * - The `arrange_by` matrix of its arrangement, which nothing is clustered by.
 * - The `order_by` values of its arrangement, which the order replaces. Their title stays.
 * - The groups of its arrangement if its `groups_gap` is 0, and likewise the subgroups if its `subgroups_gap` is 0.
 *   Groups which are drawn as gaps are kept. The titles stay.
 *
 * What is cleared depends on the configuration of the side, so put a configuration into it first.
 *
 * @param target The side of a heatmap.
 * @param placement The placement, with (0-based) indices.
 * @throws {InvalidGraphError} If the `target` isn't a {@link HeatmapSide}.
 */
export function put_placement(target: HeatmapSide, placement: SidePlacement): void {
    check_heatmap_side(target, "can't put a placement into anything but a heatmap side");

    const data = target.data();
    data.entities.order = placement.order;

    const arrangement = data.arrangement;
    arrangement.hclust = placement.hclust;
    arrangement.order_by.vector = null;
    arrangement.arrange_by = null;

    const configuration = target.configuration();
    configuration.tree_source = null;
    configuration.order_source = null;
    configuration.linkage = null;
    configuration.metric = null;
    if (configuration.groups_gap === 0) {
        arrangement.groups.vector = null;
    }
    if (configuration.subgroups_gap === 0) {
        arrangement.subgroups.vector = null;
    }
}

/**
 * Copy the entities of a side of a heatmap into the entities of the sinks: its names, hover lines, mask and order. This
 * is {@link put_entities_data} of the entities of the `source`.
 *
 * @param options The sinks to copy into, and the side to copy from.
 * @throws {InvalidGraphError} If the `source` isn't a {@link HeatmapSide}, or a sink is of a matrix, which has no place
 * for a value per entity.
 */
export function copy_entities({ destination, source }: CopyEntitiesOptions): void {
    check_heatmap_side(source, "can't copy entities from anything but a heatmap side");
    put_entities_data(destination, source.data().entities);
}

/**
 * Copy the arrangement of a side of a heatmap into the arrangement of the sinks (of the sides of a heatmap among them):
 * its tree, groups, subgroups, `order_by` values and `arrange_by` matrix. This is {@link put_arrangement_data} of the
 * arrangement of the `source`.
 *
 * @param options The sinks to copy into, and the side to copy from.
 * @throws {InvalidGraphError} If the `source` isn't a {@link HeatmapSide}, or a sink is of a matrix, which has no place
 * for a value per entity.
 */
export function copy_arrangement({ destination, source }: CopyArrangementOptions): void {
    check_heatmap_side(source, "can't copy an arrangement from anything but a heatmap side");
    put_arrangement_data(destination, source.data().arrangement);
}

/**
 * Copy the annotations of a side of a heatmap into another side, and the order they are shown in. Each annotation is a
 * new struct, which shares the arrays of the source's.
 *
 * @param options The side to copy into, and the side to copy from.
 * @throws {InvalidGraphError} If the `destination` or the `source` isn't a {@link HeatmapSide}.
 */
export function copy_annotations({ destination, source }: CopyAnnotationsOptions): void {
    check_heatmap_side(destination, "can't copy annotations into anything but a heatmap side");
    check_heatmap_side(source, "can't copy annotations from anything but a heatmap side");
    const destination_data = destination.data();
    const source_data = source.data();
    destination_data.annotations = source_data.annotations.map((annotation) => clone_sharing_data(annotation));
    destination_data.annotations_order = source_data.annotations_order;
}

/**
 * Copy the configuration of a side of a heatmap into another side. The side's configuration becomes a new struct,
 * which is a clone of the source's.
 *
 * @param options The side to copy into, and the side to copy from.
 * @throws {InvalidGraphError} If the `destination` or the `source` isn't a {@link HeatmapSide}.
 */
export function copy_configuration({ destination, source }: CopyConfigurationOptions): void {
    check_heatmap_side(destination, "can't copy a configuration into anything but a heatmap side");
    check_heatmap_side(source, "can't copy a configuration from anything but a heatmap side");
    const configuration = clone_sharing_data(source.configuration());
    if (destination.is_rows) {
        destination.graph.configuration.rows = configuration;
    } else {
        destination.graph.configuration.columns = configuration;
    }
}

/**
 * Copy everything about a side of a heatmap into another side: its entities, arrangement, annotations and
 * configuration, then its placement ({@link put_placement}). The `destination` is then laid out exactly as the
 * `source`, even when the data of their graphs differ.
 *
 * The `placement` is the source's, as it was before the copy. When both sides are in one graph, the copy changes the
 * source's graph too, so take its placement first.
 *
 * @param options The side to copy into, the side to copy from, and the placement of the side to copy from.
 * @throws {InvalidGraphError} If the `destination` or the `source` isn't a {@link HeatmapSide}.
 */
export function copy_side({ destination, source, placement }: CopySideOptions): void {
    check_heatmap_side(destination, "can't copy a side into anything but a heatmap side");
    check_heatmap_side(source, "can't copy a side from anything but a heatmap side");
    copy_entities({ destination, source });
    copy_arrangement({ destination, source });
    copy_annotations({ destination, source });
    copy_configuration({ destination, source });
    put_placement(destination, placement);
}

// Throw an `InvalidGraphError` with a message, followed by the kind of the value, unless the value is a side of a
// heatmap.
function check_heatmap_side(value: unknown, message: string): asserts value is HeatmapSide {
    if (!(value instanceof HeatmapSide)) {
        throw new InvalidGraphError(null, `${message}: ${sink_name(value)}`);
    }
}

// Each leaf which the `sinks` reach, once, in the order they are reached.
function sinks_leaves(sinks: Sinks): (DataLeaf | ConfigurationLeaf)[] {
    const leaves = new Set<DataLeaf | ConfigurationLeaf>();
    for (const sink of sinks_collection(sinks)) {
        for (const leaf of sink_leaves(sink)) {
            leaves.add(leaf);
        }
    }
    return [...leaves];
}

// The leaves of one `sink`.
function sink_leaves(sink: AnySink): readonly (DataLeaf | ConfigurationLeaf)[] {
    if (is_data_leaf(sink) || is_configuration_leaf(sink)) {
        return [sink];
    }
    return sink_parts(sink).flatMap(sink_leaves);
}

// The sinks which a `sink` other than a leaf holds. A view holds its data half and its configuration half. A data half
// holds its values and its entities, and a matrix one only those of its entries. A configuration half holds its
// configuration, whose scale is the one inside it. A side of a heatmap holds its entities and its arrangement, but not
// its annotations, which are roles of their own.
function sink_parts(sink: Exclude<AnySink, DataLeaf | ConfigurationLeaf>): readonly AnySink[] {
    if (sink instanceof HeatmapSide) {
        const data = sink.data();
        return [data.entities, data.arrangement];
    }
    check_sink(sink);
    if ("configuration" in sink) {
        return [sink.data, sink.configuration];
    }
    if ("values" in sink) {
        return [sink.values, sink.entities];
    }
    if ("axis" in sink) {
        return [sink.axis];
    }
    if ("colors" in sink) {
        return [sink.colors];
    }
    return [sink.sizes];
}

// Call the `visitor` on a `part` of a graph and on the structs it holds (see `visit_graph_parts`), unless it was
// already `visited`.
function visit_part(visitor: (part: object) => void, part: object, visited: Set<object>): void {
    if (!visited.has(part)) {
        visited.add(part);
        visitor(part);
        for (const held_part of held_parts(part)) {
            visit_part(visitor, held_part, visited);
        }
    }
}

// The structs which a `part` of a graph holds, which the walk goes into: none for a leaf or a legend, which the visitor
// handles whole, the parts of a struct, or the sinks which a view holds.
function held_parts(part: object): readonly object[] {
    if (is_data_leaf(part) || is_configuration_leaf(part) || part instanceof LegendConfiguration) {
        return [];
    }
    return struct_parts(part) ?? sink_parts(part as Exclude<AnySink, DataLeaf | ConfigurationLeaf>);
}

// The data halves of the matrix views among the `sinks`. The `what` names what is done to their rows and columns, for
// the error of a vector sink. Configurations and the leaves of a matrix are ignored, since they have no rows or
// columns.
function matrix_data_fields(sinks: Sinks, what: string): MatrixDataFields[] {
    const data_fields: MatrixDataFields[] = [];
    for (const sink of sinks_collection(sinks)) {
        if (sink instanceof HeatmapSide || (is_data_leaf(sink) && !is_matrix_data_leaf(sink))) {
            throw new InvalidGraphError(
                null,
                `can't ${what} the rows and columns of a vector sink: ${sink_name(sink)}`,
            );
        }
        if (!is_matrix_data_leaf(sink) && !is_configuration_leaf(sink)) {
            check_sink(sink);
            const data = "configuration" in sink ? sink.data : sink;
            if ("rows_entities" in data) {
                data_fields.push(data);
            } else if ("values" in data) {
                throw new InvalidGraphError(
                    null,
                    `can't ${what} the rows and columns of a vector sink: ${sink_name(sink)}`,
                );
            }
        }
    }
    return data_fields;
}

// The `sinks` as an array: a single sink on its own.
function sinks_collection(sinks: Sinks): readonly AnySink[] {
    return is_sinks_array(sinks) ? sinks : [sinks];
}

// Whether the `sinks` are an array of sinks, rather than a single one (or a graph).
function is_sinks_array(sinks: Sinks | Graph): sinks is readonly AnySink[] {
    return Array.isArray(sinks);
}

// Fail unless a `sink` which isn't a leaf or a side is a view or a half of one. Anything else (a part, or any other
// value which reached a put in plain JavaScript) has no leaves to write.
function check_sink(
    sink: AnySink,
): asserts sink is
    | VectorFields<VectorConfigurationFields>
    | MatrixFields
    | VectorDataFields
    | MatrixDataFields
    | AxisConfigurationFields
    | ColorsConfigurationFields
    | SizesConfigurationFields
    | MatrixConfigurationFields {
    if (sink instanceof PartFields) {
        throw new InvalidGraphError(
            null,
            `a part isn't a sink, so give one of its roles or its entities: ${sink_name(sink)}`,
        );
    }
    const value: unknown = sink;
    if (
        typeof value !== "object" ||
        value === null ||
        Object.getPrototypeOf(value) !== Object.prototype ||
        !["configuration", "values", "axis", "colors", "sizes"].some((field) => field in value)
    ) {
        throw new InvalidGraphError(null, `not a sink: ${sink_name(value)}`);
    }
}

// The name of the kind of a sink, for errors.
function sink_name(sink: unknown): string {
    if (typeof sink === "object" && sink !== null) {
        return (sink as { constructor?: { name?: unknown } }).constructor?.name === "Object"
            ? `an object with ${Object.keys(sink).join(", ") || "no fields"}`
            : String((sink as { constructor: { name: unknown } }).constructor.name);
    }
    return sink === null ? "null" : typeof sink;
}

// Whether a value is a leaf which holds graph data.
function is_data_leaf(value: unknown): value is DataLeaf {
    return (
        value instanceof VectorValuesData ||
        value instanceof VectorEntitiesData ||
        value instanceof ArrangementData ||
        is_matrix_data_leaf(value)
    );
}

// Whether a value is a leaf which holds a value per entry of a matrix.
function is_matrix_data_leaf(value: unknown): value is MatrixDataLeaf {
    return value instanceof MatrixValuesData || value instanceof MatrixEntitiesData;
}

// Whether a value is a leaf which holds graph configuration.
function is_configuration_leaf(value: unknown): value is ConfigurationLeaf {
    return (
        value instanceof AxisConfiguration ||
        value instanceof ScaleConfiguration ||
        value instanceof ColorsConfiguration ||
        value instanceof SizesConfiguration
    );
}

// The error of a matrix `leaf` given to a put of a value per entity.
function matrix_sink_error(leaf: DataLeaf): InvalidGraphError {
    return new InvalidGraphError(null, `can't put a value per entity into a matrix sink: ${sink_name(leaf)}`);
}

// The error of a vector `leaf` given to a put of a value per entry of a matrix.
function vector_sink_error(leaf: DataLeaf): InvalidGraphError {
    return new InvalidGraphError(null, `can't put a value per matrix entry into a vector sink: ${sink_name(leaf)}`);
}

// Name the `entities`, unless they already have other names.
function put_entities_names(entities: VectorEntitiesData, name_per_entry: readonly string[]): void {
    if (entities.names !== null && !is_same_names(entities.names, name_per_entry)) {
        throw new InvalidGraphError(
            null,
            `the names: ${JSON.stringify(name_per_entry)}\n` +
                `differ from the names the entities already have: ${JSON.stringify(entities.names)}`,
        );
    }
    entities.names = [...name_per_entry];
}

// The names of entities reached by several sinks, which must agree. Entities with no names don't count.
function merged_names(names: string[] | null, other_names: string[] | null): string[] | null {
    if (names === null) {
        return other_names;
    }
    if (other_names !== null && !is_same_names(names, other_names)) {
        throw new InvalidGraphError(null, "the sinks have entities with different names");
    }
    return names;
}

// Whether two arrays of names are the same, in the same order.
function is_same_names(names: readonly string[], other_names: readonly string[]): boolean {
    return names.length === other_names.length && names.every((name, index) => name === other_names[index]);
}

// The `hover` prefixed by the `title` (if any) as `title: hover`.
function titled_hover(hover: string, title: string | null): string {
    return title === null ? hover : `${title}: ${hover}`;
}

// Add a hover `line` to vector `entities`, after checking it has the size of their existing lines. The array of lines
// is a new one, since an array in a graph is never changed in place.
function add_vector_hover_line(entities: VectorEntitiesData, line: VectorHoverLine): void {
    const first = entities.hover_lines[0];
    if (first !== undefined && vector_hover_line_size(first) !== vector_hover_line_size(line)) {
        throw new InvalidGraphError(
            null,
            `invalid size of added hovers: ${String(vector_hover_line_size(line))}\n` +
                `is different from size of existing hovers: ${String(vector_hover_line_size(first))}`,
        );
    }
    entities.hover_lines = [...entities.hover_lines, line];
}

// Add a hover `line` to the cells of a matrix, after checking it has the size of their existing lines.
function add_matrix_hover_line(entities: MatrixEntitiesData, line: MatrixHoverLine): void {
    const first = entities.hover_lines[0];
    if (first !== undefined) {
        const [existing, added] = [matrix_hover_line_size(first), matrix_hover_line_size(line)];
        if (existing !== added) {
            throw new InvalidGraphError(
                null,
                `invalid size of added hovers: ${added}\nis different from size of existing hovers: ${existing}`,
            );
        }
    }
    entities.hover_lines = [...entities.hover_lines, line];
}

// The number of entities of a vector hover line.
function vector_hover_line_size(line: VectorHoverLine): number {
    return line instanceof VectorHoverTexts ? line.texts.length : line.values.length;
}

// The size of a matrix hover line, as `rows x columns`.
function matrix_hover_line_size(line: MatrixHoverLine): string {
    const matrix = line instanceof MatrixHoverTexts ? line.texts : line.values;
    return `${String(matrix.rows)} x ${String(matrix.columns)}`;
}
