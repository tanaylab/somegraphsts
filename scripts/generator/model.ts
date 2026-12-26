// The intermediate model of the schema. The loader (load_schema.ts) builds it. Every language emitter works from it.
import { unreachable } from "./unreachable.ts";

/** A JSON value, as written in the schema. Defaults are kept in this form. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/**
 * The scalar types of JSON Schema, and `number_or_string`, the element of an array (or a matrix) of numbers or of
 * strings, which may also be sent as a buffer. Such an array is all numbers or all strings.
 */
export type ScalarName = "boolean" | "integer" | "number" | "string" | "number_or_string";

/**
 * Whether a definition is in the inputs schema (the values the wrappers fill) or in the outputs schema (the results of
 * drawing).
 */
export type Role = "input" | "output";

/**
 * The type of a field, or of the elements of an array.
 *
 * A `struct`, `union` or `enum` type names its definition in {@link Model.definitions}. An `index` is a 0-based index
 * on the wire, which Julia and R shift by 1. A `tree` is a {@link TreeDefinition}, which each language converts with
 * its own code. An `array` with a `buffer` may also be sent as that binary buffer.
 *
 * A `matrix` is a rectangular array of arrays of a scalar `element`, given inline as a list of rows. It too may be sent
 * as a binary buffer. A scalar array (a vector of scalars, indices or nullable scalars, or a matrix) is never empty.
 */
export type FieldType =
    | { readonly kind: "scalar"; readonly scalar: ScalarName }
    | { readonly kind: "index" }
    | { readonly kind: "tree" }
    | { readonly kind: "struct"; readonly name: string }
    | { readonly kind: "union"; readonly name: string }
    | { readonly kind: "enum"; readonly name: string }
    | { readonly kind: "array"; readonly element: FieldType; readonly buffer: string | null }
    | { readonly kind: "matrix"; readonly element: FieldType; readonly buffer: string | null }
    | { readonly kind: "nullable"; readonly inner: FieldType };

/** The literals a documentation text may contain, as `{null}`, `{true}` and `{false}`. */
export const DOC_LITERALS = ["null", "true", "false"] as const;

/** One of the {@link DOC_LITERALS}. */
export type DocLiteral = (typeof DOC_LITERALS)[number];

/**
 * A part of a documentation text: either plain markdown, a `{Name}` cross-reference, or a literal, which each language
 * writes in its own way.
 */
export type DocPart = string | { readonly reference: string } | { readonly literal: DocLiteral };

/** A documentation text, split into its parts. */
export type Doc = readonly DocPart[];

/** A field of a struct. The `kind` tag of union members isn't a field. */
export interface Field {
    readonly name: string;
    readonly type: FieldType;
    /**
     * The default as written in the schema, which every field has unless it is required (which every field of an output
     * struct is). For a struct or union type, it may be a partial object.
     */
    readonly default?: JsonValue;
    readonly doc: Doc;
}

/** A struct. It has a `kind` tag on the wire exactly when it has a parent union. */
export interface StructDefinition {
    readonly kind: "struct";
    readonly role: Role;
    readonly name: string;
    readonly doc: Doc;
    readonly fields: readonly Field[];
    /** The union this struct is a direct member of, if any. */
    readonly parent: string | null;
}

/** A union of structs and other unions. Each union is an abstract type in the generated code. */
export interface UnionDefinition {
    readonly kind: "union";
    readonly role: Role;
    readonly name: string;
    readonly doc: Doc;
    /** The direct members, in schema order. */
    readonly members: readonly string[];
    /** The union this union is a direct member of, if any. */
    readonly parent: string | null;
}

/** An enumeration of strings. */
export interface EnumDefinition {
    readonly kind: "enum";
    readonly role: Role;
    readonly name: string;
    readonly doc: Doc;
    readonly values: readonly string[];
}

/**
 * The element types of a binary buffer. A `bool` is a byte of 0 or 1. A `string` is UTF-8, with a NUL after it. There
 * are no 64-bit integers, since JS holds every number as a double.
 */
export const DTYPES = [
    "float32",
    "float64",
    "int8",
    "int16",
    "int32",
    "uint8",
    "uint16",
    "uint32",
    "bool",
    "string",
] as const;

/** One of the {@link DTYPES}. */
export type Dtype = (typeof DTYPES)[number];

/** The integer {@link DTYPES}. */
export const INTEGER_DTYPES: readonly Dtype[] = ["int8", "int16", "int32", "uint8", "uint16", "uint32"];

/**
 * The dtypes a buffer may have for the elements of an array: any numeric dtype for numbers, an integer dtype for
 * integers and indices, `bool` for booleans, `string` for strings, and any of the numeric dtypes or `string` for
 * numbers or strings.
 *
 * @param element The element type of an array which may be sent as a buffer.
 * @returns The allowed dtypes.
 */
export function element_dtypes(element: FieldType): readonly Dtype[] {
    if (element.kind === "index") {
        return INTEGER_DTYPES;
    }
    if (element.kind !== "scalar") {
        throw new Error(`internal error: a buffer of ${element.kind} elements`); // UNTESTED
    }
    switch (element.scalar) {
        case "number":
            return ["float32", "float64", ...INTEGER_DTYPES];
        case "integer":
            return INTEGER_DTYPES;
        case "boolean":
            return ["bool"];
        case "string":
            return ["string"];
        case "number_or_string":
            return ["float32", "float64", ...INTEGER_DTYPES, "string"];
        default:
            return unreachable(element.scalar);
    }
}

/**
 * Whether a literal array of numbers has the dtype `int32`: each of its values is an integer which fits in one. Every
 * language reads such an array as `int32`, rather than with the default dtype of its elements.
 *
 * @param element The element type of an array which may be sent as a buffer.
 * @param values The values of the array, or of all the rows of a matrix.
 * @returns Whether the array is of numbers (or of numbers or strings) and has the dtype `int32`.
 */
export function is_int32_literal(element: FieldType, values: readonly JsonValue[]): boolean {
    if (element.kind !== "scalar" || (element.scalar !== "number" && element.scalar !== "number_or_string")) {
        return false;
    }
    return values.every(
        (value) => typeof value === "number" && Number.isInteger(value) && value >= -(2 ** 31) && value < 2 ** 31,
    );
}

/** The name of the definition of a reference to a binary buffer holding the elements of an array. */
export const BUFFER_NAME = "Buffer";

/**
 * The {@link BUFFER_NAME} definition: a reference to a binary buffer holding the elements of an array. The message
 * describes each buffer (its dtype, one of the {@link DTYPES}, and its shape). A reference of indices may give their
 * base (0 or 1). Buffers are always inputs.
 */
export interface BufferDefinition {
    readonly kind: "buffer";
    readonly role: "input";
    readonly name: string;
    readonly doc: Doc;
    /** The documentation of the `$buffer` and `base` properties of a reference. */
    readonly field_docs: Readonly<Record<"$buffer" | "base", Doc>>;
}

/** A definition of the schema. */
export type Definition = StructDefinition | UnionDefinition | EnumDefinition | BufferDefinition;

/** The name of the special definition of an index (see {@link FieldType}). */
export const INDEX_NAME = "Index";

/** The name of the special definition of a tree (see {@link TreeDefinition}). */
export const TREE_NAME = "Tree";

/** The names of the fields of a {@link TreeDefinition}, in schema order. */
export const TREE_FIELD_NAMES = ["lefts", "rights", "heights", "sizes", "order", "linkage"] as const;

/** The name of a field of a {@link TreeDefinition}. */
export type TreeFieldName = (typeof TREE_FIELD_NAMES)[number];

/**
 * The `Tree` definition: a hierarchical clustering, in the layout of SciPy's linkage. A leaf `i` is the node `i`, and
 * the merge `k` is the node `n_leaves + k`, all 0-based. Each merge has a `lefts` and a `rights` node, a height, and a
 * number of leaves under it (its size). The `order` holds the leaves in the dendrogram's order, and `linkage` names the
 * linkage method. Trees are always inputs, which outputs may use.
 */
export interface TreeDefinition {
    readonly doc: Doc;
    readonly field_docs: Readonly<Record<TreeFieldName, Doc>>;
}

/** A graph kind: a struct `XGraph` with the fields `data: XGraphData` and `configuration: XGraphConfiguration`. */
export interface GraphKind {
    readonly name: string;
    readonly data: string;
    readonly configuration: string;
}

/**
 * The default base path of the files of a graph kind's graphs: its name in snake case, without its `Graph` (e.g.
 * `series_bars` for `SeriesBarsGraph`).
 *
 * @param graph The graph kind.
 * @returns The default base path.
 */
export function default_base_path(graph: GraphKind): string {
    return graph.name
        .replace(/Graph$/, "")
        .replace(/(?<!^)([A-Z])/g, "_$1")
        .toLowerCase();
}

/**
 * The name of the builder of a graph kind's graphs: its default base path, followed by `_graph` (e.g.
 * `series_bars_graph` for `SeriesBarsGraph`). The builder takes the fields of the graph's data and its `configuration`,
 * each as a keyword.
 *
 * @param graph The graph kind.
 * @returns The name of the builder.
 */
export function builder_name(graph: GraphKind): string {
    return `${default_base_path(graph)}_graph`;
}

/**
 * The suffix of the file of a drawing, by its format. The formats are the values of the `DrawingFormat` enum of the
 * outputs schema.
 */
export const FILE_SUFFIXES: Readonly<Record<string, string>> = {
    PngFormat: ".png",
    SvgFormat: ".svg",
    PdfFormat: ".pdf",
    HtmlFormat: ".html",
    StandaloneHtmlFormat: ".standalone.html",
};

/** A path of field names, from a graph object or from a part of one (e.g. `["data", "points", "entities"]`). */
export type ViewPath = readonly string[];

/** A view of values per entity, drawn on an axis, as colors, or as sizes. Its paths start at the graph object. */
export interface VectorView {
    readonly view: "axis" | "colors" | "sizes";
    readonly values: ViewPath;
    readonly entities: ViewPath;
    readonly configuration: ViewPath;
}

/** A view of the entities that several views share. */
export interface EntitiesView {
    readonly view: "entities";
    readonly entities: ViewPath;
}

/** A view of the arrangement of a heatmap side. */
export interface ArrangementView {
    readonly view: "arrangement";
    readonly arrangement: ViewPath;
}

/** A view of values per entity, with no configuration of their own. */
export interface VectorDataView {
    readonly view: "vector_data";
    readonly values: ViewPath;
    readonly entities: ViewPath;
}

/** A view of values per cell, with the entities of the cells, of the rows and of the columns. */
export interface MatrixView {
    readonly view: "matrix";
    readonly values: ViewPath;
    readonly entities: ViewPath;
    readonly rows: ViewPath;
    readonly columns: ViewPath;
    readonly configuration: ViewPath;
}

/** A view of one side of a heatmap: its data and its configuration. Its placement is computed. */
export interface SideView {
    readonly view: "side";
    readonly data: ViewPath;
    readonly configuration: ViewPath;
}

/**
 * A view of a list of annotations, each colors per entity of the entities it annotates. Its `values` and
 * `configuration` start at an annotation. `add_<part>` appends an annotation.
 */
export interface AnnotationsView {
    readonly view: "annotations";
    readonly part: string;
    readonly array: ViewPath;
    readonly values: ViewPath;
    readonly entities: ViewPath;
    readonly configuration: ViewPath;
}

/** A vector view of a part. Its `values` start at the part, and its `configuration` at the graph object. */
export interface RoleView {
    readonly name: string;
    readonly view: "axis" | "colors" | "sizes";
    readonly values: ViewPath;
    readonly configuration: ViewPath;
    readonly doc: Doc;
}

/**
 * A view of a list of parts. Each part holds its own entities in its field named `entities`, and has the role views.
 * `add_<part>` appends a part.
 */
export interface PartsView {
    readonly view: "parts";
    readonly part: string;
    readonly array: ViewPath;
    readonly entities: string;
    readonly roles: readonly RoleView[];
}

/** A view of a graph kind: a named role a data source fills, with its doc. */
export type View = { readonly name: string; readonly doc: Doc } & (
    VectorView | EntitiesView | ArrangementView | VectorDataView | MatrixView | SideView | AnnotationsView | PartsView
);

/**
 * The type of a constant. A `scalar` is a string, an integer, a number or a boolean; a string may be restricted to
 * `values`. A `definition` names a struct, a union or an enum in {@link Model.definitions}. A `tuple` has an element of
 * each of its `elements` types. A `map` has string keys (maybe restricted to `keys`) and values of one type; its order
 * doesn't matter.
 */
export type ConstantType =
    | {
          readonly kind: "scalar";
          readonly scalar: Exclude<ScalarName, "number_or_string">;
          readonly values: readonly string[] | null;
      }
    | { readonly kind: "definition"; readonly name: string }
    | { readonly kind: "array"; readonly element: ConstantType }
    | { readonly kind: "tuple"; readonly elements: readonly ConstantType[] }
    | { readonly kind: "map"; readonly keys: readonly string[] | null; readonly value: ConstantType };

/** A constant of the constants file, which each language's module holds. */
export interface Constant {
    /** The name, in upper snake case. */
    readonly name: string;
    readonly doc: Doc;
    /**
     * Whether it is part of the API, exported and in the docs. Otherwise only the code of somegraphsts and of the
     * ports reads it.
     */
    readonly is_public: boolean;
    readonly type: ConstantType;
    /** The value, as JSON. A value of a struct or a union is as on the wire, with its `kind` tag. */
    readonly value: JsonValue;
}

/** The plain argument types of the functions file. Each language spells them its own way. */
export const PLAIN_TYPES = [
    "String",
    "Integer",
    "Number",
    "Boolean",
    "Strings",
    "Integers",
    "Numbers",
    "Booleans",
    "NumberMatrix",
    "StringMatrix",
    "DataVisitor",
    "ConfigurationVisitor",
    "PartVisitor",
] as const;

/** A plain argument type of the functions file. */
export type PlainType = (typeof PLAIN_TYPES)[number];

/** The plain argument types which are callbacks. A callback is only a positional parameter. */
export const VISITOR_TYPES: readonly PlainType[] = ["DataVisitor", "ConfigurationVisitor", "PartVisitor"];

/** The sink type of the leaves which each visitor of leaves gets. The `PartVisitor` gets any part. */
export const VISITOR_LEAVES: ReadonlyMap<string, string> = new Map([
    ["DataVisitor", "DataLeaf"],
    ["ConfigurationVisitor", "ConfigurationLeaf"],
]);

/** The name of the sink type of any one sink, of which a sink type which also takes a list of sinks takes a list. */
export const ANY_SINK_NAME = "AnySink";

/**
 * The types of the views' code, which every language's module has, and which a sink type may name. A `VectorFields`
 * holds any of the 3 configuration fields of a vector.
 */
export const VIEW_TYPES = [
    "VectorFields",
    "MatrixFields",
    "VectorDataFields",
    "MatrixDataFields",
    "AxisConfigurationFields",
    "ColorsConfigurationFields",
    "SizesConfigurationFields",
    "MatrixConfigurationFields",
    "HeatmapSide",
] as const;

/** A type of the views' code. */
export type ViewType = (typeof VIEW_TYPES)[number];

/** The name of the view type of a side of a heatmap, which a function's parameter may name. */
export const HEATMAP_SIDE_NAME = "HeatmapSide";

/** The name of any graph, which a function's parameter may name. */
export const GRAPH_NAME = "Graph";

/**
 * A type which a sink type names: a struct of the inputs (a leaf), a type of the views' code, or a sink type before
 * it.
 */
export type SinkMember =
    | { readonly kind: "struct"; readonly name: string }
    | { readonly kind: "view"; readonly name: ViewType }
    | { readonly kind: "sink"; readonly name: string };

/** A sink type of the functions file: the types it takes, and whether it also takes a list of any sinks. */
export interface SinkType {
    readonly name: string;
    readonly doc: Doc;
    readonly members: readonly SinkMember[];
    readonly is_or_list: boolean;
}

/**
 * A type which a function's parameter or result names: a plain argument type, a struct, union or enum of the schema
 * (a `definition`), the `Tree`, a sink type, the side of a heatmap, or any graph.
 */
export type FunctionType =
    | { readonly kind: "plain"; readonly name: PlainType }
    | { readonly kind: "definition"; readonly name: string }
    | { readonly kind: "tree" }
    | { readonly kind: "sink"; readonly name: string }
    | { readonly kind: "heatmap_side" }
    | { readonly kind: "graph" };

/** A value of a function: any of its types, whether it may be null, and its doc. */
export interface FunctionValue {
    readonly types: readonly FunctionType[];
    readonly is_nullable: boolean;
    readonly doc: Doc;
}

/**
 * The default of a parameter: none (it is required), a literal JSON value, or computed by the body (with the sentence
 * which says what it computes). A computed default reaches the body left out.
 */
export type FunctionDefault =
    | { readonly kind: "required" }
    | { readonly kind: "literal"; readonly value: JsonValue }
    | { readonly kind: "computed"; readonly doc: Doc };

/** A parameter of a function. */
export interface FunctionParameter extends FunctionValue {
    readonly name: string;
    readonly form: "positional" | "keyword";
    readonly default: FunctionDefault;
}

/** A named field of a function's result. */
export interface FunctionField extends FunctionValue {
    readonly name: string;
}

/** What a function returns: one value, or named fields (an object in TS, a `NamedTuple` in Python and Julia). */
export type FunctionResult =
    | { readonly kind: "value"; readonly value: FunctionValue }
    | { readonly kind: "named"; readonly name: string; readonly doc: Doc; readonly fields: readonly FunctionField[] };

/** A function of the one API, whose front each language's module holds. */
export interface SchemaFunction {
    /** The name, in lower snake case. Julia adds `!` if it {@link SchemaFunction.changes_arguments}. */
    readonly name: string;
    readonly doc: Doc;
    readonly changes_arguments: boolean;
    /** The parameters, in order: the positional ones, then the keyword ones. */
    readonly parameters: readonly FunctionParameter[];
    /** What it returns, or `null` if it returns nothing. */
    readonly result: FunctionResult | null;
}

/** Both schema files, the views file, the constants file and the functions file. */
export interface Model {
    /**
     * The `major.minor` version of the schema. Every message on the wire is `{"version": ..., "value": ...}`. Readers
     * fail on any other version.
     */
    readonly version: string;
    /**
     * Every definition, in schema order: those of the inputs, then those of the outputs. The `Index` and the `Tree`
     * definitions aren't included (see {@link FieldType}).
     */
    readonly definitions: ReadonlyMap<string, Definition>;
    /** The documentation of the `Index` definition, if the schema has one. */
    readonly index_doc: Doc | null;
    /** The `Tree` definition, if the schema has one. */
    readonly tree: TreeDefinition | null;
    /** The graph kinds, in schema order. They are always inputs. */
    readonly graphs: readonly GraphKind[];
    /** The views of each graph kind, by its name, in the order of the views file. Empty without a views file. */
    readonly views: ReadonlyMap<string, readonly View[]>;
    /** The constants, in the order of the constants file. Empty without a constants file. */
    readonly constants: readonly Constant[];
    /** The sink types, in the order of the functions file. Empty without a functions file. */
    readonly sink_types: readonly SinkType[];
    /** The functions, in the order of the functions file. Empty without a functions file. */
    readonly functions: readonly SchemaFunction[];
}
