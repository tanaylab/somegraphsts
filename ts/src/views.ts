// The views of a graph: the objects of a graph which play one role in it (e.g. the X coordinates of its points, with
// their entities and their axis). A view holds the graph's own objects, so writing into them changes the graph. No
// view can be assigned to. The generated graph classes create them (e.g. `x_axis_vector_fields`).
import { graph_operations } from "./graph_operations.ts";
import type {
    AxisConfiguration,
    ColorsConfiguration,
    HeatmapGraph,
    HeatmapSideConfiguration,
    HeatmapSideData,
    MatrixEntitiesData,
    MatrixValuesData,
    ScaleConfiguration,
    SidePlacement,
    SizesConfiguration,
    VectorEntitiesData,
    VectorValuesData,
} from "./schema/types.ts";
import { InvalidGraphError } from "./schema_support.ts";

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
export class PartFields<Graph, Part> {
    /** The graph the part belongs to. */
    readonly graph: Graph;

    /** The (0-based) index of the part in the graph. */
    readonly index: number;

    /** The part itself (e.g. a `LineData`). */
    readonly data: Part;

    readonly #shape: PartShape<Graph, Part>;

    /**
     * Construct the view of a part of a graph.
     *
     * @param graph The graph the part belongs to.
     * @param index The (0-based) index of the part in the graph.
     * @param data The part itself.
     * @param shape How to reach the entities and the roles of the part.
     */
    constructor(graph: Graph, index: number, data: Part, shape: PartShape<Graph, Part>) {
        this.graph = graph;
        this.index = index;
        this.data = data;
        this.#shape = shape;
        Object.freeze(this);
    }

    /** The entities of the part, whatever the part calls them (the `bars` of a series, the `points` of a line). */
    get entities(): VectorEntitiesData {
        return this.#shape.entities(this.data);
    }

    /** The view of the X coordinates of the part (of a line). */
    get x(): AxisVectorFields {
        return this.#role("x");
    }

    /** The view of the Y coordinates of the part (of a line). */
    get y(): AxisVectorFields {
        return this.#role("y");
    }

    /** The view of the values of the part (of a series of bars or of a distribution). */
    get values(): AxisVectorFields {
        return this.#role("values");
    }

    // The view of a role of the part. Fail if the part doesn't have it.
    #role(role: PartRole): AxisVectorFields {
        const fields = this.#shape.roles[role];
        if (fields === undefined) {
            throw new InvalidGraphError(null, `no ${role} role for ${this.#shape.name}`);
        }
        return fields(this.graph, this.data);
    }
}

/**
 * One side (the rows or the columns) of a heatmap graph, as its `rows_side` and `columns_side` return it. It stands
 * for the side's data, configuration and computed placement.
 */
export class HeatmapSide {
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
    constructor(graph: HeatmapGraph, is_rows: boolean) {
        this.graph = graph;
        this.is_rows = is_rows;
        Object.freeze(this);
    }

    /**
     * The data of the side.
     *
     * @returns The entities, the arrangement and the annotations of its entries.
     */
    data(): HeatmapSideData {
        return this.is_rows ? this.graph.data.rows : this.graph.data.columns;
    }

    /**
     * The configuration of the side.
     *
     * @returns The configuration.
     */
    configuration(): HeatmapSideConfiguration {
        return this.is_rows ? this.graph.configuration.rows : this.graph.configuration.columns;
    }

    /**
     * The computed placement of the side, as `place_heatmap` computes it.
     *
     * @returns The final order of its entries, and the tree they were placed by, if one was needed.
     */
    async placement(): Promise<SidePlacement> {
        const placement = await graph_operations().place_heatmap(this.graph);
        return this.is_rows ? placement.rows : placement.columns;
    }
}

/**
 * Construct a {@link VectorFields}.
 *
 * @param values The values of the role.
 * @param entities The entities the values belong to.
 * @param configuration How the values are shown.
 * @returns The view.
 */
export function vector_fields<Configuration extends VectorConfigurationFields>(
    values: VectorValuesData,
    entities: VectorEntitiesData,
    configuration: Configuration,
): VectorFields<Configuration> {
    return Object.freeze({ data: vector_data_fields(values, entities), configuration });
}

/**
 * Construct a {@link VectorDataFields}.
 *
 * @param values The values of the role.
 * @param entities The entities the values belong to.
 * @returns The view.
 */
export function vector_data_fields(values: VectorValuesData, entities: VectorEntitiesData): VectorDataFields {
    return Object.freeze({ values, entities });
}

/**
 * Construct an {@link AxisConfigurationFields}.
 *
 * @param axis The axis the values are shown along.
 * @returns The configuration half of the view.
 */
export function axis_configuration_fields(axis: AxisConfiguration): AxisConfigurationFields {
    return Object.freeze({ axis });
}

/**
 * Construct a {@link ColorsConfigurationFields}.
 *
 * @param colors How the values are colored. Its `scale` scales the values.
 * @returns The configuration half of the view.
 */
export function colors_configuration_fields(colors: ColorsConfiguration): ColorsConfigurationFields {
    return Object.freeze({ scale: colors.scale, colors });
}

/**
 * Construct a {@link SizesConfigurationFields}.
 *
 * @param sizes How the values are sized. Its `scale` scales the values.
 * @returns The configuration half of the view.
 */
export function sizes_configuration_fields(sizes: SizesConfiguration): SizesConfigurationFields {
    return Object.freeze({ scale: sizes.scale, sizes });
}

/**
 * Construct a {@link MatrixFields}.
 *
 * @param values The values of the entries.
 * @param entities The cells the values belong to.
 * @param rows_entities The entities of the rows.
 * @param columns_entities The entities of the columns.
 * @param colors How the entries are colored. Its `scale` scales the entries.
 * @returns The view.
 */
export function matrix_fields(
    values: MatrixValuesData,
    entities: MatrixEntitiesData,
    rows_entities: VectorEntitiesData,
    columns_entities: VectorEntitiesData,
    colors: ColorsConfiguration,
): MatrixFields {
    return Object.freeze({
        data: Object.freeze({ values, entities, rows_entities, columns_entities }),
        configuration: Object.freeze({ scale: colors.scale, colors }),
    });
}

/**
 * The part at an index of the parts of a graph.
 *
 * @param parts The parts.
 * @param index The (0-based) index of the part.
 * @param path The path of the parts, for errors.
 * @returns The part.
 * @throws {InvalidGraphError} If there is no part at the index.
 */
export function part_at<Part>(parts: readonly Part[], index: number, path: string): Part {
    const part = Number.isInteger(index) ? parts[index] : undefined;
    if (part === undefined) {
        throw new InvalidGraphError(null, `no ${path}[${String(index)}] (there are ${String(parts.length)})`);
    }
    return part;
}
