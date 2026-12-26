// Writing data into graph objects: the bodies of the kind-neutral puts, gets, copies and visits of data. A put takes
// data in hand and writes it into its sinks. It never reads a data source. The functions file
// (`schema/somegraphs.functions.json`) declares them and their sink types, and their generated fronts (in
// `schema/types.ts`) check the arguments, apply the literal defaults, and call these bodies through the graph
// operations (see `FUNCTION_BODIES`). A body computes the defaults which the functions file says it computes.
//
// A graph object doesn't own its arrays. No array is changed in place once it's given to a put, or read from a graph:
// changing data means writing a new array. The renderer's keys (`render/keys.ts`) rely on this, since they hash an
// array's contents once for its life. So whether a put or a copy shares an array or copies it can't be seen. The puts
// of values and matrices keep the arrays they are given, since these may be big. The puts of names and of a mask copy
// theirs. The copies and the puts of entities and of an arrangement write new structs, which share the source's
// arrays. Every language holds this rule.
import { struct_parts } from "./schema/parts.ts";
import {
    type AnySink,
    ArrangementData,
    AxisConfiguration,
    clone_sharing_data,
    ColorsConfiguration,
    type ConfigurationLeaf,
    type DataLeaf,
    type FunctionBodies,
    type Graph,
    type HoverFormat,
    LegendConfiguration,
    type MatrixDataLeaf,
    type MatrixDataSinks,
    MatrixEntitiesData,
    type MatrixHoverLine,
    MatrixHoverTexts,
    MatrixHoverValues,
    type MatrixNames,
    MatrixValuesData,
    ScaleConfiguration,
    type SidePlacement,
    type Sinks,
    SizesConfiguration,
    type Tree,
    type VectorDataSinks,
    VectorEntitiesData,
    type VectorHoverLine,
    VectorHoverTexts,
    VectorHoverValues,
    VectorValuesData,
} from "./schema/types.ts";
import {
    type IntegerArray,
    InvalidGraphError,
    Matrix,
    type NumberArray,
    to_indices,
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

// The body of `visit_data_sinks`: the visitor gets each data leaf which the sinks reach, once.
function visit_data_sinks(visitor: (leaf: DataLeaf) => void, sinks: Sinks): void {
    for (const leaf of sinks_leaves(sinks)) {
        if (is_data_leaf(leaf)) {
            visitor(leaf);
        }
    }
}

// The body of `visit_configuration_sinks`: the visitor gets each configuration leaf which the sinks reach, once.
function visit_configuration_sinks(visitor: (leaf: ConfigurationLeaf) => void, sinks: Sinks): void {
    for (const leaf of sinks_leaves(sinks)) {
        if (!is_data_leaf(leaf)) {
            visitor(leaf);
        }
    }
}

// The body of `visit_graph_parts`: the visitor gets every struct which the target reaches, once, before the structs it
// holds.
function visit_graph_parts(visitor: (part: object) => void, target: Sinks | Graph): void {
    const visited = new Set<object>();
    for (const part of is_sinks_array(target) ? target : [target]) {
        visit_part(visitor, part, visited);
    }
}

// The body of `put_vector_data`. The `hover_title` is the `title` if it is left out.
function put_vector_data(
    sinks: VectorDataSinks,
    values: NumberArray | string[],
    options: {
        readonly title: string | null;
        readonly hover_title?: string | null;
        readonly hover_format: HoverFormat | null;
        readonly is_hovered: boolean;
    },
): void {
    const { title, hover_format } = options;
    const hover_title = options.hover_title === undefined ? title : options.hover_title;
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorValuesData) {
            leaf.vector = values;
            leaf.title = title;
        } else if (leaf instanceof VectorEntitiesData) {
            if (options.is_hovered) {
                add_vector_hover_line(leaf, new VectorHoverValues({ values, title: hover_title, hover_format }));
            }
        } else if (!(leaf instanceof ArrangementData)) {
            // The arrangement of a heatmap side is written through its own views (its groups, its subgroups).
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

// The body of `put_vector_names_data`.
function put_vector_names_data(sinks: VectorDataSinks, name_per_entry: readonly string[]): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            put_entities_names(leaf, name_per_entry);
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

// The body of `get_vector_names_data`.
function get_vector_names_data(sinks: VectorDataSinks): string[] | null {
    let names: string[] | null = null;
    for (const leaf of sinks_leaves(sinks)) {
        if (leaf instanceof VectorEntitiesData) {
            names = merged_names(names, leaf.names);
        }
    }
    return names;
}

// The body of `put_vector_mask_data`. The mask is copied.
function put_vector_mask_data(sinks: VectorDataSinks, is_shown_per_entry: readonly boolean[]): void {
    const mask = [...is_shown_per_entry];
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            leaf.mask = mask;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

// The body of `put_vector_order_data`. The order is of (0-based) indices.
function put_vector_order_data(sinks: VectorDataSinks, order: IntegerArray): void {
    const indices = to_indices(order, "put_vector_order_data.order");
    visit_data_sinks((leaf) => {
        if (leaf instanceof VectorEntitiesData) {
            leaf.order = indices;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

// The body of `put_vector_tree_data`. The tree is of (0-based) indices.
function put_vector_tree_data(sinks: VectorDataSinks, hclust: Tree | null): void {
    visit_data_sinks((leaf) => {
        if (leaf instanceof ArrangementData) {
            leaf.hclust = hclust;
        } else if (is_matrix_data_leaf(leaf)) {
            throw matrix_sink_error(leaf);
        }
    }, sinks);
}

// The body of `put_matrix_data`. The `hover_title` is the `title` if it is left out.
function put_matrix_data(
    sinks: MatrixDataSinks,
    matrix: Matrix<NumberArray>,
    options: {
        readonly title: string | null;
        readonly hover_title?: string | null;
        readonly hover_format: HoverFormat | null;
    },
): void {
    const { title, hover_format } = options;
    const hover_title = options.hover_title === undefined ? title : options.hover_title;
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

// The body of `put_matrix_names_data`. A matrix is walked into its entries only, so this reaches the entities of its
// sides through its data half.
function put_matrix_names_data(
    sinks: MatrixDataSinks,
    options: { readonly name_per_row: readonly string[]; readonly name_per_column: readonly string[] },
): void {
    const { name_per_row, name_per_column } = options;
    for (const data_fields of matrix_data_fields(sinks, "name")) {
        put_entities_names(data_fields.rows_entities, name_per_row);
        put_entities_names(data_fields.columns_entities, name_per_column);
    }
}

// The body of `get_matrix_names_data`.
function get_matrix_names_data(sinks: MatrixDataSinks): MatrixNames {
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

// The body of `put_entities_data`. Each hover line is a new line, which shares the arrays of the source's line.
function put_entities_data(sinks: VectorDataSinks, source: VectorEntitiesData): void {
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

// The body of `put_arrangement_data`. The groups, subgroups and `order_by` values are new structs, which share the
// arrays of the source's.
function put_arrangement_data(sinks: VectorDataSinks, source: ArrangementData): void {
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

// The body of `put_placement`. It also clears the inputs of the side which the placement makes have no effect.
function put_placement(target: HeatmapSide, placement: SidePlacement): void {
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

// The body of `copy_entities`.
function copy_entities(options: { readonly destination: VectorDataSinks; readonly source: HeatmapSide }): void {
    put_entities_data(options.destination, options.source.data().entities);
}

// The body of `copy_arrangement`.
function copy_arrangement(options: { readonly destination: VectorDataSinks; readonly source: HeatmapSide }): void {
    put_arrangement_data(options.destination, options.source.data().arrangement);
}

// The body of `copy_annotations`. Each annotation is a new struct, which shares the arrays of the source's.
function copy_annotations(options: { readonly destination: HeatmapSide; readonly source: HeatmapSide }): void {
    const destination_data = options.destination.data();
    const source_data = options.source.data();
    destination_data.annotations = source_data.annotations.map((annotation) => clone_sharing_data(annotation));
    destination_data.annotations_order = source_data.annotations_order;
}

// The body of `copy_configuration`. The configuration is a clone of the source's.
function copy_configuration(options: { readonly destination: HeatmapSide; readonly source: HeatmapSide }): void {
    const { destination, source } = options;
    const configuration = clone_sharing_data(source.configuration());
    if (destination.is_rows) {
        destination.graph.configuration.rows = configuration;
    } else {
        destination.graph.configuration.columns = configuration;
    }
}

// The body of `copy_side`: the other copies, then the put of the placement.
function copy_side(options: {
    readonly destination: HeatmapSide;
    readonly source: HeatmapSide;
    readonly placement: SidePlacement;
}): void {
    const { destination, source, placement } = options;
    copy_entities({ destination, source });
    copy_arrangement({ destination, source });
    copy_annotations({ destination, source });
    copy_configuration({ destination, source });
    put_placement(destination, placement);
}

/** The bodies of the functions, which the package registers among its graph operations (see index.ts). */
export const FUNCTION_BODIES: FunctionBodies = {
    visit_data_sinks,
    visit_configuration_sinks,
    visit_graph_parts,
    put_vector_data,
    put_vector_names_data,
    get_vector_names_data,
    put_vector_mask_data,
    put_vector_order_data,
    put_vector_tree_data,
    put_matrix_data,
    put_matrix_names_data,
    get_matrix_names_data,
    put_entities_data,
    put_arrangement_data,
    put_placement,
    copy_entities,
    copy_arrangement,
    copy_annotations,
    copy_configuration,
    copy_side,
};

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
