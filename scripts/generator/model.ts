// The intermediate model of the schema. The loader (load_schema.ts) builds it. Every language emitter works from it.

/** A JSON value, as written in the schema. Defaults are kept in this form. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** The scalar types of JSON Schema. */
export type ScalarName = "boolean" | "integer" | "number" | "string";

/**
 * The type of a field, or of the elements of an array.
 *
 * A `struct`, `union` or `enum` type names its definition in {@link Model.definitions}. An `index` is a 0-based index
 * on the wire, which Julia and R shift by 1. An `array` with a `buffer` may also be sent as that binary buffer.
 */
export type FieldType =
    | { readonly kind: "scalar"; readonly scalar: ScalarName }
    | { readonly kind: "index" }
    | { readonly kind: "struct"; readonly name: string }
    | { readonly kind: "union"; readonly name: string }
    | { readonly kind: "enum"; readonly name: string }
    | { readonly kind: "array"; readonly element: FieldType; readonly buffer: string | null }
    | { readonly kind: "nullable"; readonly inner: FieldType };

/** A part of a documentation text: either plain markdown, or a `{Name}` cross-reference. */
export type DocPart = string | { readonly reference: string };

/** A documentation text, split into its parts. */
export type Doc = readonly DocPart[];

/** A field of a struct. The `kind` tag of union members isn't a field. */
export interface Field {
    readonly name: string;
    readonly type: FieldType;
    /** The default as written in the schema. For a struct or union type, it may be a partial object. */
    readonly default: JsonValue;
    readonly doc: Doc;
}

/** A struct. It has a `kind` tag on the wire exactly when it has a parent union. */
export interface StructDefinition {
    readonly kind: "struct";
    readonly name: string;
    readonly doc: Doc;
    readonly fields: readonly Field[];
    /** The union this struct is a direct member of, if any. */
    readonly parent: string | null;
}

/** A union of structs and other unions. Each union is an abstract type in the generated code. */
export interface UnionDefinition {
    readonly kind: "union";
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
    readonly name: string;
    readonly doc: Doc;
    readonly values: readonly string[];
}

/** A reference to a binary buffer holding the elements of a numeric array. */
export interface BufferDefinition {
    readonly kind: "buffer";
    readonly name: string;
    readonly doc: Doc;
    /** The element type of the buffer, e.g. `float32`. */
    readonly dtype: string;
}

/** A definition of the schema. */
export type Definition = StructDefinition | UnionDefinition | EnumDefinition | BufferDefinition;

/** A graph kind: a struct `XGraph` with the fields `data: XGraphData` and `configuration: XGraphConfiguration`. */
export interface GraphKind {
    readonly name: string;
    readonly data: string;
    readonly configuration: string;
}

/** The whole schema. */
export interface Model {
    /** Every definition, in schema order. The `Index` definition isn't included (see {@link FieldType}). */
    readonly definitions: ReadonlyMap<string, Definition>;
    /** The documentation of the `Index` definition, if the schema has one. */
    readonly indexDoc: Doc | null;
    /** The graph kinds, in schema order. */
    readonly graphs: readonly GraphKind[];
}
