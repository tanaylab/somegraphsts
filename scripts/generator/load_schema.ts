// Load the schema files (the inputs, and optionally the outputs) into the intermediate model (model.ts). The loader
// accepts only the subset of JSON Schema 2020-12 the emitters support. It fails on anything else, with the file and the
// JSON path of the offending entry. That subset is:
//
// - The root of each file has a `"version"` (`major.minor`, not standard JSON Schema), the same in both files.
// - The names of definitions and of properties are identifiers (a letter, then letters, digits and underscores). A name
//   is defined in only one of the files.
// - Every definition and every property has a description. A description may cross-reference `{Name}`: a definition,
//   or a qualified function name (containing a `.`). It may also contain the literals `{null}`, `{true}` and `{false}`.
//   Code spans aren't scanned for references or literals.
// - A reference is to a definition of the same file (`#/$defs/Name`). The outputs may also refer to a definition of
//   the inputs (`<inputs file name>#/$defs/Name`). The inputs never refer to the outputs.
// - A struct is an object with `additionalProperties: false`. A struct has a `kind` (its own name, as a `const`)
//   exactly when it is a member of a union. The `kind` is required. Every other property either has a default or is
//   required, but not both. In the outputs, every property is required.
// - A union is a named `oneOf` of references to structs and other unions of the same file. A type is a member of at
//   most one union. No shorthand of a union may stand for two of its members, in any language (shorthands.ts).
// - An enum is a named `enum` of strings.
// - Only the inputs define the special definitions. The `Buffer` is a reference to a binary buffer, which the message
//   describes. The `Index` is a non-negative integer. The `Tree` is a hierarchical clustering in the layout of SciPy's
//   linkage.
// - An array of arrays is a matrix, given as a list of rows. Its elements are scalars.
// - A scalar array (a vector of scalars, indices or nullable scalars, a matrix, and each row of a matrix) is never
//   empty, so it has `"minItems": 1`. No other array has a `minItems`.
// - A property's `oneOf` is either nullable (one of its alternatives is `{"type": "null"}`), or an array that may also
//   be sent as a buffer (an inline array and a `Buffer` reference), or both. In the inputs, every property which is a
//   vector of scalars or indices, or a matrix, may also be sent as a buffer.
// - An array of numbers or strings is a `oneOf` of an inline array of numbers, an inline array of strings of the same
//   rank, and a `Buffer` reference, maybe with `{"type": "null"}`. Its value is all numbers or all strings.
// - Only types are given: there are no value constraints such as `minimum` (except in the special definitions and the
//   `minItems` of scalar arrays).
// - A struct of the inputs named `XGraph` is a graph kind, with exactly the fields `data: XGraphData` and
//   `configuration: XGraphConfiguration`.
import { isDeepStrictEqual } from "node:util";

import {
    BUFFER_NAME,
    type Definition,
    type Doc,
    DOC_LITERALS,
    type DocPart,
    type EnumDefinition,
    type Field,
    type FieldType,
    type GraphKind,
    INDEX_NAME,
    type JsonValue,
    type Model,
    type Role,
    type ScalarName,
    type StructDefinition,
    TREE_FIELD_NAMES,
    TREE_NAME,
    type TreeDefinition,
} from "./model.ts";
import { shorthands_problem } from "./shorthands.ts";
import { unreachable } from "./unreachable.ts";

/** A violation of the schema conventions, at a JSON path of a schema file. */
export class SchemaError extends Error {
    /** The file and the JSON path (e.g. `somegraphs.schema.json#/$defs/Box/properties/x0`) of the offending entry. */
    readonly path: string;

    constructor(path: string, message: string) {
        super(`${path}: ${message}`);
        this.path = path;
    }
}

/** A schema file: its name, which the references from the outputs file to the inputs file use, and its parsed JSON. */
export interface SchemaFile {
    readonly name: string;
    readonly schema: unknown;
}

const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const LOCAL_PREFIX = "#/$defs/";
const SCALAR_NAMES: readonly ScalarName[] = ["boolean", "integer", "number", "string"];
const COUNTER = { type: "integer", minimum: 0 };
// The properties of the Buffer definition, without their descriptions.
const BUFFER_PROPERTIES = { $buffer: COUNTER, base: { enum: [0, 1] } };
// The properties of the Tree definition, without their descriptions.
const TREE_PROPERTIES = {
    lefts: { type: "array", items: COUNTER },
    rights: { type: "array", items: COUNTER },
    heights: { type: "array", items: { type: "number" } },
    sizes: { type: "array", items: { type: "integer", minimum: 2 } },
    order: { type: "array", items: { $ref: `${LOCAL_PREFIX}${INDEX_NAME}` } },
    linkage: { type: "string" },
};
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const CODE_SPAN = /(`+)[\s\S]*?\1/g;
const REFERENCE = /\{([A-Za-z_][\w.!]*)\}/g;

type JsonObject = Readonly<Record<string, unknown>>;
type DefinitionKind = Definition["kind"] | "index" | "tree";

// The file of a definition, and its role.
interface Source {
    readonly file: string;
    readonly role: Role;
}

// A definition before it is classified.
interface RawDefinition {
    readonly name: string;
    readonly raw: unknown;
    readonly source: Source;
}

// A definition, classified by its shape. The special definitions' shapes are fully checked when classified. The other
// shapes are checked when the definition is loaded.
interface Classified {
    readonly name: string;
    readonly raw: JsonObject;
    readonly source: Source;
    readonly kind: DefinitionKind;
}

// What the loading of a definition needs to know about its file and about all the other definitions.
interface Context {
    readonly source: Source;
    readonly inputs_file: string;
    readonly names: ReadonlySet<string>;
    readonly kinds: ReadonlyMap<string, DefinitionKind>;
    readonly roles: ReadonlyMap<string, Role>;
    readonly parents: ReadonlyMap<string, string>;
}

/**
 * Load the schema files into the intermediate model.
 *
 * @param inputs The inputs schema file.
 * @param outputs The outputs schema file, if any.
 * @returns The model of the schema files, without views (see `with_views` in load_views.ts).
 * @throws {SchemaError} If a schema file breaks any of the conventions.
 */
export function load_schema(inputs: SchemaFile, outputs: SchemaFile | null = null): Model {
    const version = file_version(inputs);
    if (outputs !== null && file_version(outputs) !== version) {
        throw new SchemaError(`${outputs.name}#/version`, `expected the version of the inputs, "${version}"`);
    }
    const raw_definitions = [
        ...file_definitions(inputs, "input"),
        ...(outputs === null ? [] : file_definitions(outputs, "output")),
    ];
    const sources = new Map<string, Source>();
    for (const { name, source } of raw_definitions) {
        const other_source = sources.get(name);
        if (other_source !== undefined) {
            throw new SchemaError(definition_path(source, name), `already defined in ${other_source.file}`);
        }
        sources.set(name, source);
    }
    const names: ReadonlySet<string> = new Set(sources.keys());

    const classified = raw_definitions.map(classify);
    const kinds = new Map(classified.map(({ name, kind }) => [name, kind]));
    const roles = new Map(classified.map(({ name, source }) => [name, source.role]));
    for (const item of classified) {
        if (item.kind === "tree" && kinds.get(INDEX_NAME) !== "index") {
            throw new SchemaError(definition_path(item.source, item.name), `the ${TREE_NAME} needs the ${INDEX_NAME}`);
        }
    }

    const parents = new Map<string, string>();
    const context_of = (source: Source): Context => ({
        source,
        inputs_file: inputs.name,
        names,
        kinds,
        roles,
        parents,
    });
    const members = new Map<string, readonly string[]>();
    for (const { name, raw, source, kind } of classified) {
        if (kind === "union") {
            members.set(name, union_members(name, raw, context_of(source), parents));
        }
    }
    check_no_union_cycles(parents, sources);

    const definitions = new Map<string, Definition>();
    let index_doc: Doc | null = null;
    let tree: TreeDefinition | null = null;
    for (const item of classified) {
        const { name, raw, source } = item;
        const context = context_of(source);
        const path = definition_path(source, name);
        const doc = parse_doc(raw.description, `${path}/description`, names);
        const parent = parents.get(name) ?? null;
        switch (item.kind) {
            case "struct":
                definitions.set(name, load_struct(name, raw, path, doc, parent, context));
                break;
            case "union": {
                const member_names = members.get(name);
                if (member_names === undefined) {
                    throw new Error(`internal error: the members of the union ${name} weren't collected`); // UNTESTED
                }
                definitions.set(name, { kind: "union", role: source.role, name, doc, members: member_names, parent });
                break;
            }
            case "enum":
                definitions.set(name, load_enum(name, raw, path, doc, source.role));
                break;
            case "buffer":
                definitions.set(name, {
                    kind: "buffer",
                    role: "input",
                    name,
                    doc,
                    field_docs: {
                        $buffer: property_doc(raw, "$buffer", path, names),
                        base: property_doc(raw, "base", path, names),
                    },
                });
                break;
            case "index":
                index_doc = doc;
                break;
            case "tree":
                tree = {
                    doc,
                    field_docs: {
                        lefts: property_doc(raw, "lefts", path, names),
                        rights: property_doc(raw, "rights", path, names),
                        heights: property_doc(raw, "heights", path, names),
                        sizes: property_doc(raw, "sizes", path, names),
                        order: property_doc(raw, "order", path, names),
                        linkage: property_doc(raw, "linkage", path, names),
                    },
                };
                break;
            default:
                unreachable(item.kind);
        }
    }

    for (const definition of definitions.values()) {
        if (definition.kind === "struct" && definition.role === "input") {
            for (const field of definition.fields) {
                if ("default" in field) {
                    const source = { file: inputs.name, role: definition.role };
                    const path = `${definition_path(source, definition.name)}/properties/${field.name}/default`;
                    check_value(field.type, field.default, path, definitions);
                }
            }
        }
    }

    const model = {
        version,
        definitions,
        index_doc,
        tree,
        graphs: graph_kinds(definitions, inputs.name),
        views: new Map(),
        constants: [],
        sink_types: [],
        functions: [],
    };
    for (const definition of definitions.values()) {
        if (definition.kind === "union") {
            const problem = shorthands_problem(model, definition);
            if (problem !== null) {
                const source = sources.get(definition.name);
                if (source === undefined) {
                    throw new Error(`internal error: no source for ${definition.name}`); // UNTESTED
                }
                throw new SchemaError(definition_path(source, definition.name), problem);
            }
        }
    }
    return model;
}

// The JSON path of a definition.
function definition_path(source: Source, name: string): string {
    return `${source.file}${LOCAL_PREFIX}${name}`;
}

// Whether a value is a JSON object (and not an array or null).
function is_object(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Fail unless the value is an object with all the `required` keys. Its only other keys may be the `optional` ones.
function check_keys(
    value: unknown,
    path: string,
    required: readonly string[],
    optional: readonly string[],
): JsonObject {
    if (!is_object(value)) {
        throw new SchemaError(path, "expected an object");
    }
    for (const key of Object.keys(value)) {
        if (!required.includes(key) && !optional.includes(key)) {
            throw new SchemaError(`${path}/${key}`, "unsupported keyword");
        }
    }
    for (const key of required) {
        if (!(key in value)) {
            throw new SchemaError(path, `missing "${key}"`);
        }
    }
    return value;
}

// The value without its `description` (if it is an object).
function without_description(value: unknown): unknown {
    if (!is_object(value)) {
        return value;
    }
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "description"));
}

// The version of a schema file, after checking its root.
function file_version(file: SchemaFile): string {
    const root = check_keys(
        file.schema,
        `${file.name}#`,
        ["$schema", "version", "$defs"],
        ["$id", "title", "description", "$comment"],
    );
    if (root.$schema !== SCHEMA_DIALECT) {
        throw new SchemaError(`${file.name}#/$schema`, `expected "${SCHEMA_DIALECT}"`);
    }
    if (typeof root.version !== "string" || !VERSION.test(root.version)) {
        throw new SchemaError(`${file.name}#/version`, 'expected a "major.minor" version');
    }
    return root.version;
}

// The definitions of a schema file, whose root is already checked.
function file_definitions(file: SchemaFile, role: Role): RawDefinition[] {
    const root = file.schema as JsonObject;
    if (!is_object(root.$defs)) {
        throw new SchemaError(`${file.name}#/$defs`, "expected an object");
    }
    const source = { file: file.name, role };
    return Object.entries(root.$defs).map(([name, raw]) => ({ name, raw, source }));
}

// Classify a definition by its shape.
function classify({ name, raw, source }: RawDefinition): Classified {
    const path = definition_path(source, name);
    if (!IDENTIFIER.test(name)) {
        throw new SchemaError(path, "a definition name must be an identifier");
    }
    if (!is_object(raw)) {
        throw new SchemaError(path, "expected an object");
    }
    if ((name === INDEX_NAME || name === TREE_NAME || name === BUFFER_NAME) && source.role !== "input") {
        throw new SchemaError(
            path,
            `only the inputs define the ${INDEX_NAME}, the ${TREE_NAME} and the ${BUFFER_NAME}`,
        );
    }
    if (name === INDEX_NAME) {
        if (!isDeepStrictEqual(without_description(raw), COUNTER)) {
            throw new SchemaError(path, 'expected {"type": "integer", "minimum": 0}');
        }
        return { name, raw, source, kind: "index" };
    }
    if (name === TREE_NAME) {
        check_tree_shape(raw, path);
        return { name, raw, source, kind: "tree" };
    }
    if (name === BUFFER_NAME) {
        check_buffer_shape(raw, path);
        return { name, raw, source, kind: "buffer" };
    }
    if ("oneOf" in raw) {
        return { name, raw, source, kind: "union" };
    }
    if ("enum" in raw) {
        return { name, raw, source, kind: "enum" };
    }
    if (raw.type === "object") {
        return { name, raw, source, kind: "struct" };
    }
    throw new SchemaError(path, "expected a struct, a union, an enum, the Buffer, the Index, or the Tree");
}

// The properties of a special definition, without their descriptions.
function special_properties(raw: JsonObject): unknown {
    const properties = raw.properties;
    if (!is_object(properties)) {
        return properties;
    }
    return Object.fromEntries(Object.entries(properties).map(([key, spec]) => [key, without_description(spec)]));
}

// Check the whole shape of the Buffer definition.
function check_buffer_shape(raw: JsonObject, path: string): void {
    check_keys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    if (
        raw.type !== "object" ||
        raw.additionalProperties !== false ||
        !isDeepStrictEqual(raw.required, ["$buffer"]) ||
        !isDeepStrictEqual(special_properties(raw), BUFFER_PROPERTIES)
    ) {
        throw new SchemaError(path, "expected a buffer reference {$buffer, base}, with an optional base of 0 or 1");
    }
}

// Check the whole shape of the Tree definition.
function check_tree_shape(raw: JsonObject, path: string): void {
    check_keys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    if (
        raw.type !== "object" ||
        raw.additionalProperties !== false ||
        !isDeepStrictEqual(raw.required, [...TREE_FIELD_NAMES]) ||
        !isDeepStrictEqual(special_properties(raw), TREE_PROPERTIES)
    ) {
        throw new SchemaError(
            path,
            `expected a tree with exactly the required properties ${TREE_FIELD_NAMES.join(", ")}, in SciPy's layout`,
        );
    }
}

// The documentation of a property of a special definition (whose shape was already checked).
function property_doc(raw: JsonObject, property: string, path: string, names: ReadonlySet<string>): Doc {
    const properties = raw.properties;
    const spec = is_object(properties) ? properties[property] : undefined;
    return parse_doc(
        is_object(spec) ? spec.description : undefined,
        `${path}/properties/${property}/description`,
        names,
    );
}

// The members of a union, recording the union as the parent of each of them.
function union_members(name: string, raw: unknown, context: Context, parents: Map<string, string>): string[] {
    const path = definition_path(context.source, name);
    const spec = check_keys(raw, path, ["description", "oneOf"], []);
    if (!Array.isArray(spec.oneOf) || spec.oneOf.length === 0) {
        throw new SchemaError(`${path}/oneOf`, "expected a non-empty array");
    }
    return spec.oneOf.map((alternative: unknown, index) => {
        const alternative_path = `${path}/oneOf/${String(index)}`;
        const { name: member, kind } = referenced_definition(alternative, alternative_path, context);
        if (kind !== "struct" && kind !== "union") {
            throw new SchemaError(alternative_path, "a union member must be a struct or a union");
        }
        if (context.roles.get(member) !== context.source.role) {
            throw new SchemaError(alternative_path, "a union member must be defined in the same file");
        }
        const other_parent = parents.get(member);
        if (other_parent !== undefined) {
            throw new SchemaError(alternative_path, `${member} is already a member of ${other_parent}`);
        }
        parents.set(member, name);
        return member;
    });
}

// The name of the definition a `$ref` refers to, or null if it refers to nothing this file may refer to.
function resolved_reference(reference: unknown, context: Context): string | null {
    if (typeof reference !== "string") {
        return null;
    }
    const inputs_prefix = `${context.inputs_file}${LOCAL_PREFIX}`;
    let name: string;
    let role: Role;
    if (reference.startsWith(LOCAL_PREFIX)) {
        name = reference.slice(LOCAL_PREFIX.length);
        role = context.source.role;
    } else if (context.source.role === "output" && reference.startsWith(inputs_prefix)) {
        name = reference.slice(inputs_prefix.length);
        role = "input";
    } else {
        return null;
    }
    return context.roles.get(name) === role ? name : null;
}

// The name and kind of the definition referenced by an object holding only a `$ref`.
function referenced_definition(value: unknown, path: string, context: Context): { name: string; kind: DefinitionKind } {
    const name = resolved_reference(check_keys(value, path, ["$ref"], []).$ref, context);
    const kind = name === null ? undefined : context.kinds.get(name);
    if (name === null || kind === undefined) {
        throw new SchemaError(
            `${path}/$ref`,
            "expected a reference to a definition of this file, or (from the outputs) of the inputs file",
        );
    }
    return { name, kind };
}

// Fail if a union is (directly or indirectly) a member of itself.
function check_no_union_cycles(parents: ReadonlyMap<string, string>, sources: ReadonlyMap<string, Source>): void {
    for (const name of parents.keys()) {
        const seen = new Set([name]);
        for (let parent = parents.get(name); parent !== undefined; parent = parents.get(parent)) {
            if (seen.has(parent)) {
                const source = sources.get(parent);
                if (source === undefined) {
                    throw new Error(`internal error: no source for ${parent}`); // UNTESTED
                }
                throw new SchemaError(definition_path(source, parent), "a union is a member of itself");
            }
            seen.add(parent);
        }
    }
}

// Load a struct definition.
function load_struct(
    name: string,
    raw: unknown,
    path: string,
    doc: Doc,
    parent: string | null,
    context: Context,
): StructDefinition {
    // Its classification already checked its type is "object".
    const spec = check_keys(raw, path, ["description", "type", "additionalProperties", "properties"], ["required"]);
    if (spec.additionalProperties !== false) {
        throw new SchemaError(`${path}/additionalProperties`, "expected false");
    }
    if (!is_object(spec.properties)) {
        throw new SchemaError(`${path}/properties`, "expected an object");
    }
    const is_tagged = parent !== null;
    if (is_tagged && !isDeepStrictEqual(spec.properties.kind, { const: name })) {
        throw new SchemaError(`${path}/properties/kind`, `expected {"const": "${name}"} for a member of a union`);
    }
    if (!is_tagged && "kind" in spec.properties) {
        throw new SchemaError(`${path}/properties/kind`, "only a member of a union has a kind");
    }
    const property_names = Object.keys(spec.properties);
    const required = required_names(spec, path, property_names);
    if (is_tagged && !required.includes("kind")) {
        throw new SchemaError(`${path}/required`, "a member of a union requires its kind");
    }
    const role = context.source.role;
    switch (role) {
        case "input":
            break;
        case "output":
            if (required.length !== property_names.length) {
                throw new SchemaError(`${path}/required`, "in the outputs, every property is required");
            }
            break;
        default:
            unreachable(role);
    }

    const fields = Object.entries(spec.properties)
        .filter(([field_name]) => field_name !== "kind")
        .map(([field_name, field_spec]) =>
            load_field(
                field_name,
                field_spec,
                `${path}/properties/${field_name}`,
                required.includes(field_name),
                context,
            ),
        );
    return { kind: "struct", role, name, doc, fields, parent };
}

// The names of the required properties of a struct, checking they are distinct names of its properties.
function required_names(spec: JsonObject, path: string, property_names: readonly string[]): readonly string[] {
    if (!("required" in spec)) {
        return [];
    }
    const required: unknown = spec.required;
    if (
        !Array.isArray(required) ||
        !required.every(is_string) ||
        new Set(required).size !== required.length ||
        !required.every((required_name) => property_names.includes(required_name))
    ) {
        throw new SchemaError(`${path}/required`, "expected distinct names of properties");
    }
    return required;
}

// Load a field of a struct. A field either has a default or is required, but not both.
function load_field(name: string, spec: unknown, path: string, is_required: boolean, context: Context): Field {
    if (!IDENTIFIER.test(name)) {
        throw new SchemaError(path, "a property name must be an identifier");
    }
    if (!is_object(spec)) {
        throw new SchemaError(path, "expected an object");
    }
    const doc = parse_doc(spec.description, `${path}/description`, context.names);
    const has_default = "default" in spec;
    if (has_default && is_required) {
        throw new SchemaError(`${path}/default`, "a required property has no default");
    }
    if (!has_default && !is_required) {
        throw new SchemaError(path, 'expected a "default", or the property in "required"');
    }
    const type = parse_type(spec, path, context, has_default ? ["description", "default"] : ["description"]);
    const value_type = type.kind === "nullable" ? type.inner : type;
    if (
        context.source.role === "input" &&
        ((value_type.kind === "array" && is_bufferable_element(value_type.element)) || value_type.kind === "matrix") &&
        value_type.buffer === null
    ) {
        throw new SchemaError(path, `expected an array which may also be sent as a ${BUFFER_NAME}`);
    }
    if (has_default) {
        return { name, type, default: json_value(spec.default, `${path}/default`), doc };
    }
    return { name, type, doc };
}

// The value itself, after checking it is plain JSON: null, a boolean, a finite number, a string, or an array or a plain
// object of such values.
function json_value(value: unknown, path: string): JsonValue {
    if (value === null || typeof value === "boolean" || typeof value === "string") {
        return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((element: unknown, index) => json_value(element, `${path}/${String(index)}`));
    }
    if (is_object(value) && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, json_value(item, `${path}/${key}`)]),
        );
    }
    throw new SchemaError(path, "expected a JSON value");
}

// Whether a value is a string.
function is_string(value: unknown): value is string {
    return typeof value === "string";
}

// Load an enum definition.
function load_enum(name: string, raw: unknown, path: string, doc: Doc, role: Role): EnumDefinition {
    const spec = check_keys(raw, path, ["description", "type", "enum"], []);
    const values: unknown = spec.enum;
    if (spec.type !== "string" || !Array.isArray(values) || values.length === 0 || !values.every(is_string)) {
        throw new SchemaError(path, 'expected {"type": "string", "enum": [...]} of strings');
    }
    if (new Set(values).size !== values.length) {
        throw new SchemaError(`${path}/enum`, "expected distinct values");
    }
    return { kind: "enum", role, name, doc, values };
}

// Parse a type (of a property, an array element, or a `oneOf` alternative). Besides the type itself, the spec may only
// have the `extra_keys`.
function parse_type(spec: unknown, path: string, context: Context, extra_keys: readonly string[]): FieldType {
    if (is_object(spec) && "$ref" in spec) {
        check_keys(spec, path, ["$ref"], extra_keys);
        return reference_type(spec, path, context);
    }
    if (is_object(spec) && "oneOf" in spec) {
        check_keys(spec, path, ["oneOf"], extra_keys);
        return one_of_type(spec.oneOf, `${path}/oneOf`, context);
    }
    const typed = check_keys(spec, path, ["type"], [...extra_keys, "items", "minItems"]);
    if (typed.type === "array") {
        return parse_array(typed, path, context);
    }
    for (const keyword of ["items", "minItems"]) {
        if (keyword in typed) {
            throw new SchemaError(`${path}/${keyword}`, "unsupported keyword");
        }
    }
    const scalar = SCALAR_NAMES.find((name) => name === typed.type);
    if (scalar !== undefined) {
        return { kind: "scalar", scalar };
    }
    if (Array.isArray(typed.type)) {
        throw new SchemaError(`${path}/type`, 'write a nullable type as a "oneOf" with {"type": "null"}');
    }
    throw new SchemaError(`${path}/type`, "unsupported type");
}

// Parse an array type: a vector, or a matrix if its elements are arrays. A scalar array must have `"minItems": 1`, and
// no other array may have a `minItems`.
function parse_array(typed: JsonObject, path: string, context: Context): FieldType {
    if (!("items" in typed)) {
        throw new SchemaError(path, 'missing "items"');
    }
    const element = parse_type(typed.items, `${path}/items`, context, []);
    const value_element = element.kind === "nullable" ? element.inner : element;
    let type: FieldType;
    if (value_element.kind === "array" || value_element.kind === "matrix") {
        if (element.kind !== "array" || element.element.kind !== "scalar") {
            throw new SchemaError(`${path}/items`, "an array of arrays is a matrix, whose elements must be scalars");
        }
        type = { kind: "matrix", element: element.element, buffer: null };
    } else {
        type = { kind: "array", element, buffer: null };
    }
    const is_scalar_array = type.kind === "matrix" || is_scalar_element(type.element);
    if (is_scalar_array && typed.minItems !== 1) {
        throw new SchemaError(path, 'a scalar array is never empty, so it must have "minItems": 1');
    }
    if (!is_scalar_array && "minItems" in typed) {
        throw new SchemaError(`${path}/minItems`, "only a scalar array has a minItems");
    }
    return type;
}

// Whether the elements of a vector make it a scalar array: they are scalars, indices or nullable scalars.
function is_scalar_element(element: FieldType): boolean {
    const value_type = element.kind === "nullable" ? element.inner : element;
    return value_type.kind === "scalar" || value_type.kind === "index";
}

// The type referenced by a `$ref`.
function reference_type(spec: JsonObject, path: string, context: Context): FieldType {
    const { name, kind } = referenced_definition({ $ref: spec.$ref }, path, context);
    switch (kind) {
        case "index":
            return { kind: "index" };
        case "tree":
            return { kind: "tree" };
        case "struct":
        case "union":
        case "enum":
            return { kind, name };
        case "buffer":
            throw new SchemaError(`${path}/$ref`, 'a buffer may only be a "oneOf" alternative of an array');
        default:
            return unreachable(kind);
    }
}

// The type of a property's `oneOf`: nullable, an array which may be sent as a buffer (of numbers or strings, if it has
// two inline alternatives), or both.
function one_of_type(alternatives: unknown, path: string, context: Context): FieldType {
    if (!Array.isArray(alternatives)) {
        throw new SchemaError(path, "expected an array");
    }
    const is_null = (alternative: unknown) => isDeepStrictEqual(alternative, { type: "null" });
    const n_nulls = alternatives.filter(is_null).length;
    const [first, second, third, ...rest] = alternatives
        .map((alternative: unknown, index) => ({ alternative, path: `${path}/${String(index)}` }))
        .filter(({ alternative }) => !is_null(alternative));
    const buffer = second === undefined ? null : referenced_buffer(second.alternative, context);
    const third_buffer = third === undefined ? null : referenced_buffer(third.alternative, context);
    let type: FieldType;
    if (first !== undefined && buffer !== null && third === undefined && n_nulls <= 1) {
        type = bufferable_array_type(first, buffer, context);
    } else if (
        first !== undefined &&
        second !== undefined &&
        third_buffer !== null &&
        rest.length === 0 &&
        n_nulls <= 1
    ) {
        type = numbers_or_strings_type(first, second, third_buffer, context);
    } else if (first !== undefined && second === undefined && n_nulls === 1) {
        type = parse_type(first.alternative, first.path, context, []);
    } else {
        throw new SchemaError(
            path,
            'expected a nullable type, or an array and a buffer, or both; a choice of types is a union in "$defs"',
        );
    }
    return n_nulls === 1 ? { kind: "nullable", inner: type } : type;
}

// The name of the buffer definition a `oneOf` alternative references, or null if the alternative isn't exactly a
// reference to a buffer definition.
function referenced_buffer(alternative: unknown, context: Context): string | null {
    if (!is_object(alternative) || !isDeepStrictEqual(Object.keys(alternative), ["$ref"])) {
        return null;
    }
    const name = resolved_reference(alternative.$ref, context);
    return name !== null && context.kinds.get(name) === "buffer" ? name : null;
}

// Whether an array of some element type may be sent as a buffer: its elements are scalars or indices.
function is_bufferable_element(element: FieldType): boolean {
    return element.kind === "scalar" || element.kind === "index";
}

// The type of an array which may also be sent as a buffer: an inline array, then a buffer reference.
function bufferable_array_type(
    array: { alternative: unknown; path: string },
    buffer: string,
    context: Context,
): FieldType {
    const array_type = parse_type(array.alternative, array.path, context, []);
    if (array_type.kind === "matrix") {
        return { kind: "matrix", element: array_type.element, buffer };
    }
    if (array_type.kind !== "array" || !is_bufferable_element(array_type.element)) {
        throw new SchemaError(array.path, `expected a vector of scalars or indices, or a matrix, to match ${buffer}`);
    }
    return { kind: "array", element: array_type.element, buffer };
}

// The type of an array of numbers or strings, which may also be sent as a buffer: an inline array of numbers, an inline
// array of strings of the same rank, then a buffer reference.
function numbers_or_strings_type(
    numbers: { alternative: unknown; path: string },
    strings: { alternative: unknown; path: string },
    buffer: string,
    context: Context,
): FieldType {
    const numbers_type = parse_type(numbers.alternative, numbers.path, context, []);
    const strings_type = parse_type(strings.alternative, strings.path, context, []);
    if (!is_array_of(numbers_type, "number")) {
        throw new SchemaError(numbers.path, `expected a vector or a matrix of numbers, to match ${buffer}`);
    }
    if (!is_array_of(strings_type, "string") || strings_type.kind !== numbers_type.kind) {
        throw new SchemaError(
            strings.path,
            `expected a ${numbers_type.kind === "matrix" ? "matrix" : "vector"} of strings, to match the numbers`,
        );
    }
    return { kind: numbers_type.kind, element: { kind: "scalar", scalar: "number_or_string" }, buffer };
}

// Whether a type is a vector or a matrix of a scalar type.
function is_array_of(type: FieldType, scalar: ScalarName): type is FieldType & { kind: "array" | "matrix" } {
    return (
        (type.kind === "array" || type.kind === "matrix") &&
        type.element.kind === "scalar" &&
        type.element.scalar === scalar
    );
}

/**
 * Parse a description into its parts, checking its `{Name}` references (outside code spans).
 *
 * @param text The description.
 * @param path The file and the JSON path of the description, for errors.
 * @param names The names of the definitions a reference may name.
 * @returns The parts of the description.
 * @throws {SchemaError} If the description is empty, or a reference names no definition.
 */
export function parse_doc(text: unknown, path: string, names: ReadonlySet<string>): Doc {
    if (typeof text !== "string" || text.length === 0) {
        throw new SchemaError(path, "expected a description");
    }
    const parts: DocPart[] = [];
    let offset = 0;
    for (const code of text.matchAll(CODE_SPAN)) {
        add_references(parts, text.slice(offset, code.index), path, names);
        add_text(parts, code[0]);
        offset = code.index + code[0].length;
    }
    add_references(parts, text.slice(offset), path, names);
    return parts;
}

// Append the parts of a text outside code spans, which may contain `{Name}` references.
function add_references(parts: DocPart[], text: string, path: string, names: ReadonlySet<string>): void {
    let offset = 0;
    for (const match of text.matchAll(REFERENCE)) {
        const reference = match[1];
        if (reference === undefined) {
            throw new Error("internal error: a reference without its name"); // UNTESTED
        }
        const literal = DOC_LITERALS.find((name) => name === reference);
        if (literal === undefined && !reference.includes(".") && !names.has(reference)) {
            throw new SchemaError(path, `unknown reference {${reference}}`);
        }
        add_text(parts, text.slice(offset, match.index));
        parts.push(literal === undefined ? { reference } : { literal });
        offset = match.index + match[0].length;
    }
    add_text(parts, text.slice(offset));
}

// Append plain text, merging it into a preceding plain text part.
function add_text(parts: DocPart[], text: string): void {
    const last = parts.at(-1);
    if (typeof last === "string") {
        parts[parts.length - 1] = last + text;
    } else if (text.length > 0) {
        parts.push(text);
    }
}

// Fail unless a (default) value fits a type. A struct value may be partial.
function check_value(
    type: FieldType,
    value: unknown,
    path: string,
    definitions: ReadonlyMap<string, Definition>,
): void {
    switch (type.kind) {
        case "scalar":
            if (!is_scalar(type.scalar, value)) {
                throw new SchemaError(path, `expected a ${type.scalar}`);
            }
            return;
        case "index":
            if (!is_non_negative_integer(value)) {
                throw new SchemaError(path, "expected a non-negative integer");
            }
            return;
        case "tree": {
            const problem = tree_problem(value);
            if (problem !== null) {
                throw new SchemaError(path, problem);
            }
            return;
        }
        case "enum": {
            const definition = definition_of_kind(definitions, type.name, "enum");
            if (!definition.values.some((enum_value) => enum_value === value)) {
                throw new SchemaError(path, `expected one of ${definition.values.join(", ")}`);
            }
            return;
        }
        case "array": {
            check_array_value(value, is_scalar_element(type.element), path);
            const element = settled_element(type.element, value[0], `${path}/0`);
            value.forEach((item: unknown, index) => {
                check_value(element, item, `${path}/${String(index)}`, definitions);
            });
            return;
        }
        case "matrix": {
            check_array_value(value, true, path);
            const first_row = value[0];
            check_array_value(first_row, true, `${path}/0`);
            const element = settled_element(type.element, first_row[0], `${path}/0/0`);
            value.forEach((row: unknown, row_index) => {
                const row_path = `${path}/${String(row_index)}`;
                check_array_value(row, true, row_path);
                if (row.length !== first_row.length) {
                    throw new SchemaError(
                        row_path,
                        `expected ${String(first_row.length)} elements, as in the first row`,
                    );
                }
                row.forEach((item: unknown, column_index) => {
                    check_value(element, item, `${row_path}/${String(column_index)}`, definitions);
                });
            });
            return;
        }
        case "nullable":
            if (value !== null) {
                check_value(type.inner, value, path, definitions);
            }
            return;
        case "struct":
            check_struct_value(definition_of_kind(definitions, type.name, "struct"), value, path, definitions);
            return;
        case "union":
            check_union_value(type.name, value, path, definitions);
            return;
        default:
            unreachable(type);
    }
}

// Fail unless a (default) value is an array, which isn't empty if it is a scalar array.
function check_array_value(value: unknown, is_scalar_array: boolean, path: string): asserts value is unknown[] {
    if (!Array.isArray(value)) {
        throw new SchemaError(path, "expected an array");
    }
    if (is_scalar_array && value.length === 0) {
        throw new SchemaError(path, "expected a non-empty array");
    }
}

// Whether a value is of a scalar type.
function is_scalar(scalar: ScalarName, value: unknown): boolean {
    switch (scalar) {
        case "boolean":
            return typeof value === "boolean";
        case "integer":
            return Number.isInteger(value);
        case "number":
            return typeof value === "number";
        case "string":
            return typeof value === "string";
        case "number_or_string":
            throw new Error("internal error: a number or string is checked as the first element"); // ONLY SEEMS TESTED
        default:
            return unreachable(scalar);
    }
}

// The element type of an array's (default) value: for numbers or strings, the kind of its first element (at `path`),
// so the array is all numbers or all strings.
function settled_element(element: FieldType, first: unknown, path: string): FieldType {
    if (element.kind !== "scalar" || element.scalar !== "number_or_string") {
        return element;
    }
    if (typeof first === "number") {
        return { kind: "scalar", scalar: "number" };
    }
    if (typeof first === "string") {
        return { kind: "scalar", scalar: "string" };
    }
    throw new SchemaError(path, "expected a number or a string");
}

// Whether a value is a non-negative integer.
function is_non_negative_integer(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// Whether a value is an array of non-negative integers.
function is_counters(value: unknown): value is number[] {
    return Array.isArray(value) && value.every(is_non_negative_integer);
}

// Why a value isn't a valid tree, or null if it is. In a valid tree, each merge joins two earlier nodes which no other
// merge joins, its size is the number of leaves under it, and the order is a permutation of the leaves.
function tree_problem(value: unknown): string | null {
    if (!is_object(value) || !isDeepStrictEqual(Object.keys(value).sort(), [...TREE_FIELD_NAMES].sort())) {
        return `expected a tree with exactly the fields ${TREE_FIELD_NAMES.join(", ")}`;
    }
    const { lefts, rights, heights, sizes, order, linkage } = value;
    if (
        !is_counters(lefts) ||
        !is_counters(rights) ||
        !is_counters(sizes) ||
        !is_counters(order) ||
        !Array.isArray(heights) ||
        !heights.every((height) => typeof height === "number") ||
        typeof linkage !== "string"
    ) {
        return "expected arrays of non-negative integers, numbers for the heights, and a string for the linkage";
    }
    const n_merges = lefts.length;
    if (rights.length !== n_merges || heights.length !== n_merges || sizes.length !== n_merges) {
        return "expected as many lefts, rights, heights and sizes";
    }
    const n_leaves = order.length;
    if (n_merges === 0 ? n_leaves > 1 : n_leaves !== n_merges + 1) {
        return "expected one more leaf in the order than merges";
    }
    if (
        !isDeepStrictEqual(
            [...order].sort((left, right) => left - right),
            [...order.keys()],
        )
    ) {
        return "expected the order to be a permutation of the leaves";
    }
    const is_joined = new Set<number>();
    for (const [merge, left] of lefts.entries()) {
        const right = rights[merge];
        const size = sizes[merge];
        if (right === undefined || size === undefined) {
            throw new Error("internal error: the tree arrays have different lengths"); // UNTESTED
        }
        for (const node of [left, right]) {
            if (node >= n_leaves + merge || is_joined.has(node)) {
                return `expected merge ${String(merge)} to join two earlier nodes which no other merge joins`;
            }
            is_joined.add(node);
        }
        if (size !== node_size(left, n_leaves, sizes) + node_size(right, n_leaves, sizes)) {
            return `expected the size of merge ${String(merge)} to be the number of leaves under it`;
        }
    }
    return null;
}

// The number of leaves under a node of a tree whose merges before the node are already checked.
function node_size(node: number, n_leaves: number, sizes: readonly number[]): number {
    if (node < n_leaves) {
        return 1;
    }
    const size = sizes[node - n_leaves];
    if (size === undefined) {
        throw new Error(`internal error: the tree node ${String(node)} has no size`); // UNTESTED
    }
    return size;
}

// Fail unless a value is a (possibly partial) value of a struct. It must give every required field, and a member of a
// union must give its kind.
function check_struct_value(
    definition: StructDefinition,
    value: unknown,
    path: string,
    definitions: ReadonlyMap<string, Definition>,
): void {
    if (!is_object(value)) {
        throw new SchemaError(path, `expected a (partial) ${definition.name}`);
    }
    const is_tagged = definition.parent !== null;
    if (is_tagged && value.kind !== definition.name) {
        throw new SchemaError(path, `expected "kind": "${definition.name}"`);
    }
    for (const field of definition.fields) {
        if (!("default" in field) && !(field.name in value)) {
            throw new SchemaError(path, `expected the required field ${field.name} of ${definition.name}`);
        }
    }
    for (const [key, item] of Object.entries(value)) {
        const item_path = `${path}/${key}`;
        if (key === "kind") {
            if (!is_tagged) {
                throw new SchemaError(item_path, `${definition.name} isn't a member of a union, so it has no kind`);
            }
            continue;
        }
        const field = definition.fields.find((candidate) => candidate.name === key);
        if (field === undefined) {
            throw new SchemaError(item_path, `${definition.name} has no such field`);
        }
        check_value(field.type, item, item_path, definitions);
    }
}

// Fail unless a value is a (possibly partial) value of a struct which is a member of a union (possibly indirectly).
function check_union_value(
    union: string,
    value: unknown,
    path: string,
    definitions: ReadonlyMap<string, Definition>,
): void {
    const kind = is_object(value) ? value.kind : undefined;
    const definition = typeof kind === "string" ? definitions.get(kind) : undefined;
    if (definition?.kind !== "struct" || !is_in_union(definition, union, definitions)) {
        throw new SchemaError(path, `expected a "kind" naming a struct in ${union}`);
    }
    check_struct_value(definition, value, path, definitions);
}

// Whether a struct is a member of a union, directly or through nested unions.
function is_in_union(struct: StructDefinition, union: string, definitions: ReadonlyMap<string, Definition>): boolean {
    for (let ancestor = struct.parent; ancestor !== null;) {
        if (ancestor === union) {
            return true;
        }
        ancestor = definition_of_kind(definitions, ancestor, "union").parent;
    }
    return false;
}

// The definition of a name, which the model guarantees is of some kind.
function definition_of_kind<Kind extends Definition["kind"]>(
    definitions: ReadonlyMap<string, Definition>,
    name: string,
    kind: Kind,
): Extract<Definition, { kind: Kind }> {
    const definition = definitions.get(name);
    if (definition?.kind !== kind) {
        throw new Error(`internal error: ${name} isn't a ${kind}`); // UNTESTED
    }
    return definition as Extract<Definition, { kind: Kind }>;
}

// The graph kinds: the structs of the inputs named `XGraph`, which must have exactly the fields `data: XGraphData` and
// `configuration: XGraphConfiguration`.
function graph_kinds(definitions: ReadonlyMap<string, Definition>, inputs_file: string): GraphKind[] {
    const graphs: GraphKind[] = [];
    for (const definition of definitions.values()) {
        if (definition.kind === "struct" && definition.role === "input" && definition.name.endsWith("Graph")) {
            const { name } = definition;
            const expected = [
                { name: "data", type: { kind: "struct", name: `${name}Data` } },
                { name: "configuration", type: { kind: "struct", name: `${name}Configuration` } },
            ];
            const actual = definition.fields.map((field) => ({ name: field.name, type: field.type }));
            if (!isDeepStrictEqual(actual, expected)) {
                throw new SchemaError(
                    `${definition_path({ file: inputs_file, role: "input" }, name)}/properties`,
                    `a graph kind has exactly the fields data: ${name}Data and configuration: ${name}Configuration`,
                );
            }
            graphs.push({ name, data: `${name}Data`, configuration: `${name}Configuration` });
        }
    }
    return graphs;
}
