// Load the schema files (the inputs, and optionally the outputs) into the intermediate model (model.ts). The loader
// accepts only the subset of JSON Schema 2020-12 the emitters support. It fails on anything else, with the file and the
// JSON path of the offending entry. That subset is:
//
// - The names of definitions and of properties are identifiers (a letter, then letters, digits and underscores). A name
//   is defined in only one of the files.
// - Every definition and every property has a description. A description may cross-reference `{Name}`: a definition,
//   or a qualified function name (containing a `.`). Code spans aren't scanned for references.
// - A reference is to a definition of the same file (`#/$defs/Name`). The outputs may also refer to a definition of
//   the inputs (`<inputs file name>#/$defs/Name`). The inputs never refer to the outputs.
// - A struct is an object with `additionalProperties: false`. A struct has a `kind` (its own name, as a `const`)
//   exactly when it is a member of a union. The `kind` is required. Every other property either has a default or is
//   required, but not both. In the outputs, every property is required.
// - A union is a named `oneOf` of references to structs and other unions of the same file. A type is a member of at
//   most one union.
// - An enum is a named `enum` of strings.
// - Only the inputs define the special definitions. A buffer is a named reference to a binary buffer of some `dtype`.
//   The `Index` is a non-negative integer. The `Tree` is a hierarchical clustering in the layout of SciPy's linkage.
// - A property's `oneOf` is either nullable (one of its alternatives is `{"type": "null"}`), or an array that may also
//   be sent as a buffer (an inline array and a buffer reference), or both.
// - Only types are given: there are no value constraints such as `minimum` (except in the special definitions).
// - A struct of the inputs named `XGraph` is a graph kind, with exactly the fields `data: XGraphData` and
//   `configuration: XGraphConfiguration`.
import { isDeepStrictEqual } from "node:util";

import {
    type Definition,
    type Doc,
    type DocPart,
    type EnumDefinition,
    type Field,
    type FieldType,
    type GraphKind,
    type JsonValue,
    type Model,
    type Role,
    type ScalarName,
    type StructDefinition,
    TREE_FIELD_NAMES,
    type TreeDefinition,
} from "./model.ts";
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
const INDEX_NAME = "Index";
const TREE_NAME = "Tree";
const SCALAR_NAMES: readonly ScalarName[] = ["boolean", "integer", "number", "string"];
// The element type of the arrays which may be sent as a buffer of each supported `dtype`.
const BUFFER_ELEMENTS: ReadonlyMap<string, ScalarName> = new Map([["float32", "number"]]);
const BUFFER_FIELD_NAMES = ["$buffer", "dtype", "length"] as const;
const COUNTER = { type: "integer", minimum: 0 };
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
type Classified =
    | {
          readonly name: string;
          readonly raw: JsonObject;
          readonly source: Source;
          readonly kind: "struct" | "union" | "enum" | "index" | "tree";
      }
    | {
          readonly name: string;
          readonly raw: JsonObject;
          readonly source: Source;
          readonly kind: "buffer";
          readonly dtype: string;
          readonly element: ScalarName;
      };

// What the loading of a definition needs to know about its file and about all the other definitions.
interface Context {
    readonly source: Source;
    readonly inputsFile: string;
    readonly names: ReadonlySet<string>;
    readonly kinds: ReadonlyMap<string, DefinitionKind>;
    readonly roles: ReadonlyMap<string, Role>;
    readonly bufferElements: ReadonlyMap<string, ScalarName>;
    readonly parents: ReadonlyMap<string, string>;
}

/**
 * Load the schema files into the intermediate model.
 *
 * @param inputs The inputs schema file.
 * @param outputs The outputs schema file, if any.
 * @returns The model of the schema files.
 * @throws {SchemaError} If a schema file breaks any of the conventions.
 */
export function loadSchema(inputs: SchemaFile, outputs: SchemaFile | null = null): Model {
    const rawDefinitions = [
        ...fileDefinitions(inputs, "input"),
        ...(outputs === null ? [] : fileDefinitions(outputs, "output")),
    ];
    const sources = new Map<string, Source>();
    for (const { name, source } of rawDefinitions) {
        const otherSource = sources.get(name);
        if (otherSource !== undefined) {
            throw new SchemaError(definitionPath(source, name), `already defined in ${otherSource.file}`);
        }
        sources.set(name, source);
    }
    const names: ReadonlySet<string> = new Set(sources.keys());

    const classified = rawDefinitions.map(classify);
    const kinds = new Map(classified.map(({ name, kind }) => [name, kind]));
    const roles = new Map(classified.map(({ name, source }) => [name, source.role]));
    const bufferElements = new Map<string, ScalarName>();
    for (const item of classified) {
        if (item.kind === "buffer") {
            bufferElements.set(item.name, item.element);
        }
        if (item.kind === "tree" && kinds.get(INDEX_NAME) !== "index") {
            throw new SchemaError(definitionPath(item.source, item.name), `the ${TREE_NAME} needs the ${INDEX_NAME}`);
        }
    }

    const parents = new Map<string, string>();
    const contextOf = (source: Source): Context => ({
        source,
        inputsFile: inputs.name,
        names,
        kinds,
        roles,
        bufferElements,
        parents,
    });
    const members = new Map<string, readonly string[]>();
    for (const { name, raw, source, kind } of classified) {
        if (kind === "union") {
            members.set(name, unionMembers(name, raw, contextOf(source), parents));
        }
    }
    checkNoUnionCycles(parents, sources);

    const definitions = new Map<string, Definition>();
    let indexDoc: Doc | null = null;
    let tree: TreeDefinition | null = null;
    for (const item of classified) {
        const { name, raw, source } = item;
        const context = contextOf(source);
        const path = definitionPath(source, name);
        const doc = parseDoc(raw.description, `${path}/description`, names);
        const parent = parents.get(name) ?? null;
        switch (item.kind) {
            case "struct":
                definitions.set(name, loadStruct(name, raw, path, doc, parent, context));
                break;
            case "union": {
                const memberNames = members.get(name);
                if (memberNames === undefined) {
                    throw new Error(`internal error: the members of the union ${name} weren't collected`); // UNTESTED
                }
                definitions.set(name, { kind: "union", role: source.role, name, doc, members: memberNames, parent });
                break;
            }
            case "enum":
                definitions.set(name, loadEnum(name, raw, path, doc, source.role));
                break;
            case "buffer":
                definitions.set(name, {
                    kind: "buffer",
                    role: "input",
                    name,
                    doc,
                    dtype: item.dtype,
                    fieldDocs: {
                        $buffer: propertyDoc(raw, "$buffer", path, names),
                        dtype: propertyDoc(raw, "dtype", path, names),
                        length: propertyDoc(raw, "length", path, names),
                    },
                });
                break;
            case "index":
                indexDoc = doc;
                break;
            case "tree":
                tree = {
                    doc,
                    fieldDocs: {
                        lefts: propertyDoc(raw, "lefts", path, names),
                        rights: propertyDoc(raw, "rights", path, names),
                        heights: propertyDoc(raw, "heights", path, names),
                        sizes: propertyDoc(raw, "sizes", path, names),
                        order: propertyDoc(raw, "order", path, names),
                        linkage: propertyDoc(raw, "linkage", path, names),
                    },
                };
                break;
            default:
                unreachable(item);
        }
    }

    for (const definition of definitions.values()) {
        if (definition.kind === "struct" && definition.role === "input") {
            for (const field of definition.fields) {
                if ("default" in field) {
                    const source = { file: inputs.name, role: definition.role };
                    const path = `${definitionPath(source, definition.name)}/properties/${field.name}/default`;
                    checkValue(field.type, field.default, path, definitions);
                }
            }
        }
    }

    return { definitions, indexDoc, tree, graphs: graphKinds(definitions, inputs.name) };
}

// The JSON path of a definition.
function definitionPath(source: Source, name: string): string {
    return `${source.file}${LOCAL_PREFIX}${name}`;
}

// Whether a value is a JSON object (and not an array or null).
function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Fail unless the value is an object with all the `required` keys. Its only other keys may be the `optional` ones.
function checkKeys(value: unknown, path: string, required: readonly string[], optional: readonly string[]): JsonObject {
    if (!isObject(value)) {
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
function withoutDescription(value: unknown): unknown {
    if (!isObject(value)) {
        return value;
    }
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "description"));
}

// The definitions of a schema file, after checking its root.
function fileDefinitions(file: SchemaFile, role: Role): RawDefinition[] {
    const root = checkKeys(
        file.schema,
        `${file.name}#`,
        ["$schema", "$defs"],
        ["$id", "title", "description", "$comment"],
    );
    if (root.$schema !== SCHEMA_DIALECT) {
        throw new SchemaError(`${file.name}#/$schema`, `expected "${SCHEMA_DIALECT}"`);
    }
    if (!isObject(root.$defs)) {
        throw new SchemaError(`${file.name}#/$defs`, "expected an object");
    }
    const source = { file: file.name, role };
    return Object.entries(root.$defs).map(([name, raw]) => ({ name, raw, source }));
}

// Classify a definition by its shape.
function classify({ name, raw, source }: RawDefinition): Classified {
    const path = definitionPath(source, name);
    if (!IDENTIFIER.test(name)) {
        throw new SchemaError(path, "a definition name must be an identifier");
    }
    if (!isObject(raw)) {
        throw new SchemaError(path, "expected an object");
    }
    const isBuffer = raw.type === "object" && isObject(raw.properties) && "$buffer" in raw.properties;
    if ((name === INDEX_NAME || name === TREE_NAME || isBuffer) && source.role !== "input") {
        throw new SchemaError(path, `only the inputs define the ${INDEX_NAME}, the ${TREE_NAME} and the buffers`);
    }
    if (name === INDEX_NAME) {
        if (!isDeepStrictEqual(withoutDescription(raw), COUNTER)) {
            throw new SchemaError(path, 'expected {"type": "integer", "minimum": 0}');
        }
        return { name, raw, source, kind: "index" };
    }
    if (name === TREE_NAME) {
        checkTreeShape(raw, path);
        return { name, raw, source, kind: "tree" };
    }
    if ("oneOf" in raw) {
        return { name, raw, source, kind: "union" };
    }
    if ("enum" in raw) {
        return { name, raw, source, kind: "enum" };
    }
    if (isBuffer) {
        return { name, raw, source, kind: "buffer", ...bufferShape(raw, path) };
    }
    if (raw.type === "object") {
        return { name, raw, source, kind: "struct" };
    }
    throw new SchemaError(path, "expected a struct, a union, an enum, a buffer, the Index, or the Tree");
}

// The properties of a special definition, without their descriptions.
function specialProperties(raw: JsonObject): unknown {
    const properties = raw.properties;
    if (!isObject(properties)) {
        return properties;
    }
    return Object.fromEntries(Object.entries(properties).map(([key, spec]) => [key, withoutDescription(spec)]));
}

// The dtype of a buffer definition, and the element type of the arrays its buffers may hold. Checks the whole shape of
// the definition.
function bufferShape(raw: JsonObject, path: string): { dtype: string; element: ScalarName } {
    checkKeys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    const properties = specialProperties(raw);
    const dtypeSpec = isObject(properties) ? properties.dtype : undefined;
    const dtype = isObject(dtypeSpec) && typeof dtypeSpec.const === "string" ? dtypeSpec.const : undefined;
    const element = dtype === undefined ? undefined : BUFFER_ELEMENTS.get(dtype);
    if (
        raw.additionalProperties !== false ||
        !isDeepStrictEqual(raw.required, [...BUFFER_FIELD_NAMES]) ||
        dtype === undefined ||
        element === undefined ||
        !isDeepStrictEqual(properties, { $buffer: COUNTER, dtype: { const: dtype }, length: COUNTER })
    ) {
        throw new SchemaError(path, "expected a buffer reference {$buffer, dtype, length} of a supported dtype");
    }
    return { dtype, element };
}

// Check the whole shape of the Tree definition.
function checkTreeShape(raw: JsonObject, path: string): void {
    checkKeys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    if (
        raw.type !== "object" ||
        raw.additionalProperties !== false ||
        !isDeepStrictEqual(raw.required, [...TREE_FIELD_NAMES]) ||
        !isDeepStrictEqual(specialProperties(raw), TREE_PROPERTIES)
    ) {
        throw new SchemaError(
            path,
            `expected a tree with exactly the required properties ${TREE_FIELD_NAMES.join(", ")}, in SciPy's layout`,
        );
    }
}

// The documentation of a property of a special definition (whose shape was already checked).
function propertyDoc(raw: JsonObject, property: string, path: string, names: ReadonlySet<string>): Doc {
    const properties = raw.properties;
    const spec = isObject(properties) ? properties[property] : undefined;
    return parseDoc(isObject(spec) ? spec.description : undefined, `${path}/properties/${property}/description`, names);
}

// The members of a union, recording the union as the parent of each of them.
function unionMembers(name: string, raw: unknown, context: Context, parents: Map<string, string>): string[] {
    const path = definitionPath(context.source, name);
    const spec = checkKeys(raw, path, ["description", "oneOf"], []);
    if (!Array.isArray(spec.oneOf) || spec.oneOf.length === 0) {
        throw new SchemaError(`${path}/oneOf`, "expected a non-empty array");
    }
    return spec.oneOf.map((alternative: unknown, index) => {
        const alternativePath = `${path}/oneOf/${String(index)}`;
        const { name: member, kind } = referencedDefinition(alternative, alternativePath, context);
        if (kind !== "struct" && kind !== "union") {
            throw new SchemaError(alternativePath, "a union member must be a struct or a union");
        }
        if (context.roles.get(member) !== context.source.role) {
            throw new SchemaError(alternativePath, "a union member must be defined in the same file");
        }
        const otherParent = parents.get(member);
        if (otherParent !== undefined) {
            throw new SchemaError(alternativePath, `${member} is already a member of ${otherParent}`);
        }
        parents.set(member, name);
        return member;
    });
}

// The name of the definition a `$ref` refers to, or null if it refers to nothing this file may refer to.
function resolvedReference(reference: unknown, context: Context): string | null {
    if (typeof reference !== "string") {
        return null;
    }
    const inputsPrefix = `${context.inputsFile}${LOCAL_PREFIX}`;
    let name: string;
    let role: Role;
    if (reference.startsWith(LOCAL_PREFIX)) {
        name = reference.slice(LOCAL_PREFIX.length);
        role = context.source.role;
    } else if (context.source.role === "output" && reference.startsWith(inputsPrefix)) {
        name = reference.slice(inputsPrefix.length);
        role = "input";
    } else {
        return null;
    }
    return context.roles.get(name) === role ? name : null;
}

// The name and kind of the definition referenced by an object holding only a `$ref`.
function referencedDefinition(value: unknown, path: string, context: Context): { name: string; kind: DefinitionKind } {
    const name = resolvedReference(checkKeys(value, path, ["$ref"], []).$ref, context);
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
function checkNoUnionCycles(parents: ReadonlyMap<string, string>, sources: ReadonlyMap<string, Source>): void {
    for (const name of parents.keys()) {
        const seen = new Set([name]);
        for (let parent = parents.get(name); parent !== undefined; parent = parents.get(parent)) {
            if (seen.has(parent)) {
                const source = sources.get(parent);
                if (source === undefined) {
                    throw new Error(`internal error: no source for ${parent}`); // UNTESTED
                }
                throw new SchemaError(definitionPath(source, parent), "a union is a member of itself");
            }
            seen.add(parent);
        }
    }
}

// Load a struct definition.
function loadStruct(
    name: string,
    raw: unknown,
    path: string,
    doc: Doc,
    parent: string | null,
    context: Context,
): StructDefinition {
    // Its classification already checked its type is "object".
    const spec = checkKeys(raw, path, ["description", "type", "additionalProperties", "properties"], ["required"]);
    if (spec.additionalProperties !== false) {
        throw new SchemaError(`${path}/additionalProperties`, "expected false");
    }
    if (!isObject(spec.properties)) {
        throw new SchemaError(`${path}/properties`, "expected an object");
    }
    const isTagged = parent !== null;
    if (isTagged && !isDeepStrictEqual(spec.properties.kind, { const: name })) {
        throw new SchemaError(`${path}/properties/kind`, `expected {"const": "${name}"} for a member of a union`);
    }
    if (!isTagged && "kind" in spec.properties) {
        throw new SchemaError(`${path}/properties/kind`, "only a member of a union has a kind");
    }
    const propertyNames = Object.keys(spec.properties);
    const required = requiredNames(spec, path, propertyNames);
    if (isTagged && !required.includes("kind")) {
        throw new SchemaError(`${path}/required`, "a member of a union requires its kind");
    }
    const role = context.source.role;
    switch (role) {
        case "input":
            break;
        case "output":
            if (required.length !== propertyNames.length) {
                throw new SchemaError(`${path}/required`, "in the outputs, every property is required");
            }
            break;
        default:
            unreachable(role);
    }

    const fields = Object.entries(spec.properties)
        .filter(([fieldName]) => fieldName !== "kind")
        .map(([fieldName, fieldSpec]) =>
            loadField(fieldName, fieldSpec, `${path}/properties/${fieldName}`, required.includes(fieldName), context),
        );
    return { kind: "struct", role, name, doc, fields, parent };
}

// The names of the required properties of a struct, checking they are distinct names of its properties.
function requiredNames(spec: JsonObject, path: string, propertyNames: readonly string[]): readonly string[] {
    if (!("required" in spec)) {
        return [];
    }
    const required: unknown = spec.required;
    if (
        !Array.isArray(required) ||
        !required.every(isString) ||
        new Set(required).size !== required.length ||
        !required.every((requiredName) => propertyNames.includes(requiredName))
    ) {
        throw new SchemaError(`${path}/required`, "expected distinct names of properties");
    }
    return required;
}

// Load a field of a struct. A field either has a default or is required, but not both.
function loadField(name: string, spec: unknown, path: string, isRequired: boolean, context: Context): Field {
    if (!IDENTIFIER.test(name)) {
        throw new SchemaError(path, "a property name must be an identifier");
    }
    if (!isObject(spec)) {
        throw new SchemaError(path, "expected an object");
    }
    const doc = parseDoc(spec.description, `${path}/description`, context.names);
    const hasDefault = "default" in spec;
    if (hasDefault && isRequired) {
        throw new SchemaError(`${path}/default`, "a required property has no default");
    }
    if (!hasDefault && !isRequired) {
        throw new SchemaError(path, 'expected a "default", or the property in "required"');
    }
    if (hasDefault) {
        return {
            name,
            type: parseType(spec, path, context, ["description", "default"]),
            default: jsonValue(spec.default, `${path}/default`),
            doc,
        };
    }
    return { name, type: parseType(spec, path, context, ["description"]), doc };
}

// The value itself, after checking it is plain JSON: null, a boolean, a finite number, a string, or an array or a plain
// object of such values.
function jsonValue(value: unknown, path: string): JsonValue {
    if (value === null || typeof value === "boolean" || typeof value === "string") {
        return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((element: unknown, index) => jsonValue(element, `${path}/${String(index)}`));
    }
    if (isObject(value) && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonValue(item, `${path}/${key}`)]));
    }
    throw new SchemaError(path, "expected a JSON value");
}

// Whether a value is a string.
function isString(value: unknown): value is string {
    return typeof value === "string";
}

// Load an enum definition.
function loadEnum(name: string, raw: unknown, path: string, doc: Doc, role: Role): EnumDefinition {
    const spec = checkKeys(raw, path, ["description", "type", "enum"], []);
    const values: unknown = spec.enum;
    if (spec.type !== "string" || !Array.isArray(values) || values.length === 0 || !values.every(isString)) {
        throw new SchemaError(path, 'expected {"type": "string", "enum": [...]} of strings');
    }
    if (new Set(values).size !== values.length) {
        throw new SchemaError(`${path}/enum`, "expected distinct values");
    }
    return { kind: "enum", role, name, doc, values };
}

// Parse a type (of a property, an array element, or a `oneOf` alternative). Besides the type itself, the spec may only
// have the `extraKeys`.
function parseType(spec: unknown, path: string, context: Context, extraKeys: readonly string[]): FieldType {
    if (isObject(spec) && "$ref" in spec) {
        checkKeys(spec, path, ["$ref"], extraKeys);
        return referenceType(spec, path, context);
    }
    if (isObject(spec) && "oneOf" in spec) {
        checkKeys(spec, path, ["oneOf"], extraKeys);
        return oneOfType(spec.oneOf, `${path}/oneOf`, context);
    }
    const typed = checkKeys(spec, path, ["type"], [...extraKeys, "items"]);
    if (typed.type === "array") {
        if (!("items" in typed)) {
            throw new SchemaError(path, 'missing "items"');
        }
        return { kind: "array", element: parseType(typed.items, `${path}/items`, context, []), buffer: null };
    }
    if ("items" in typed) {
        throw new SchemaError(`${path}/items`, "unsupported keyword");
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

// The type referenced by a `$ref`.
function referenceType(spec: JsonObject, path: string, context: Context): FieldType {
    const { name, kind } = referencedDefinition({ $ref: spec.$ref }, path, context);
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

// The type of a property's `oneOf`: nullable, an array which may be sent as a buffer, or both.
function oneOfType(alternatives: unknown, path: string, context: Context): FieldType {
    if (!Array.isArray(alternatives)) {
        throw new SchemaError(path, "expected an array");
    }
    const isNull = (alternative: unknown) => isDeepStrictEqual(alternative, { type: "null" });
    const nNulls = alternatives.filter(isNull).length;
    const [first, second, ...rest] = alternatives
        .map((alternative: unknown, index) => ({ alternative, path: `${path}/${String(index)}` }))
        .filter(({ alternative }) => !isNull(alternative));
    const buffer = second === undefined ? null : referencedBuffer(second.alternative, context);
    let type: FieldType;
    if (first !== undefined && buffer !== null && rest.length === 0 && nNulls <= 1) {
        type = bufferableArrayType(first, buffer, context);
    } else if (first !== undefined && second === undefined && nNulls === 1) {
        type = parseType(first.alternative, first.path, context, []);
    } else {
        throw new SchemaError(
            path,
            'expected a nullable type, or an array and a buffer, or both; a choice of types is a union in "$defs"',
        );
    }
    return nNulls === 1 ? { kind: "nullable", inner: type } : type;
}

// The name and element type of the buffer definition a `oneOf` alternative references, or null if the alternative
// isn't exactly a reference to a buffer definition.
function referencedBuffer(alternative: unknown, context: Context): { name: string; element: ScalarName } | null {
    if (!isObject(alternative) || !isDeepStrictEqual(Object.keys(alternative), ["$ref"])) {
        return null;
    }
    const name = resolvedReference(alternative.$ref, context);
    const element = name === null ? undefined : context.bufferElements.get(name);
    return name === null || element === undefined ? null : { name, element };
}

// The type of an array which may also be sent as a buffer: an inline array, then a buffer reference.
function bufferableArrayType(
    array: { alternative: unknown; path: string },
    buffer: { name: string; element: ScalarName },
    context: Context,
): FieldType {
    const arrayType = parseType(array.alternative, array.path, context, []);
    if (
        arrayType.kind !== "array" ||
        !isDeepStrictEqual(arrayType.element, { kind: "scalar", scalar: buffer.element })
    ) {
        throw new SchemaError(array.path, `expected an array of ${buffer.element}s, to match ${buffer.name}`);
    }
    return { kind: "array", element: arrayType.element, buffer: buffer.name };
}

// Parse a description into its parts, checking its `{Name}` references (outside code spans).
function parseDoc(text: unknown, path: string, names: ReadonlySet<string>): Doc {
    if (typeof text !== "string" || text.length === 0) {
        throw new SchemaError(path, "expected a description");
    }
    const parts: DocPart[] = [];
    let offset = 0;
    for (const code of text.matchAll(CODE_SPAN)) {
        addReferences(parts, text.slice(offset, code.index), path, names);
        addText(parts, code[0]);
        offset = code.index + code[0].length;
    }
    addReferences(parts, text.slice(offset), path, names);
    return parts;
}

// Append the parts of a text outside code spans, which may contain `{Name}` references.
function addReferences(parts: DocPart[], text: string, path: string, names: ReadonlySet<string>): void {
    let offset = 0;
    for (const match of text.matchAll(REFERENCE)) {
        const reference = match[1] ?? "";
        if (!reference.includes(".") && !names.has(reference)) {
            throw new SchemaError(path, `unknown reference {${reference}}`);
        }
        addText(parts, text.slice(offset, match.index));
        parts.push({ reference });
        offset = match.index + match[0].length;
    }
    addText(parts, text.slice(offset));
}

// Append plain text, merging it into a preceding plain text part.
function addText(parts: DocPart[], text: string): void {
    const last = parts.at(-1);
    if (typeof last === "string") {
        parts[parts.length - 1] = last + text;
    } else if (text.length > 0) {
        parts.push(text);
    }
}

// Fail unless a (default) value fits a type. A struct value may be partial.
function checkValue(type: FieldType, value: unknown, path: string, definitions: ReadonlyMap<string, Definition>): void {
    switch (type.kind) {
        case "scalar":
            if (!isScalar(type.scalar, value)) {
                throw new SchemaError(path, `expected a ${type.scalar}`);
            }
            return;
        case "index":
            if (!isNonNegativeInteger(value)) {
                throw new SchemaError(path, "expected a non-negative integer");
            }
            return;
        case "tree": {
            const problem = treeProblem(value);
            if (problem !== null) {
                throw new SchemaError(path, problem);
            }
            return;
        }
        case "enum": {
            const definition = definitionOfKind(definitions, type.name, "enum");
            if (!definition.values.some((enumValue) => enumValue === value)) {
                throw new SchemaError(path, `expected one of ${definition.values.join(", ")}`);
            }
            return;
        }
        case "array":
            if (!Array.isArray(value)) {
                throw new SchemaError(path, "expected an array");
            }
            value.forEach((element: unknown, index) => {
                checkValue(type.element, element, `${path}/${String(index)}`, definitions);
            });
            return;
        case "nullable":
            if (value !== null) {
                checkValue(type.inner, value, path, definitions);
            }
            return;
        case "struct":
            checkStructValue(definitionOfKind(definitions, type.name, "struct"), value, path, definitions);
            return;
        case "union":
            checkUnionValue(type.name, value, path, definitions);
            return;
        default:
            unreachable(type);
    }
}

// Whether a value is of a scalar type.
function isScalar(scalar: ScalarName, value: unknown): boolean {
    switch (scalar) {
        case "boolean":
            return typeof value === "boolean";
        case "integer":
            return Number.isInteger(value);
        case "number":
            return typeof value === "number";
        case "string":
            return typeof value === "string";
        default:
            return unreachable(scalar);
    }
}

// Whether a value is a non-negative integer.
function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// Whether a value is an array of non-negative integers.
function isCounters(value: unknown): value is number[] {
    return Array.isArray(value) && value.every(isNonNegativeInteger);
}

// Why a value isn't a valid tree, or null if it is. In a valid tree, each merge joins two earlier nodes which no other
// merge joins, its size is the number of leaves under it, and the order is a permutation of the leaves.
function treeProblem(value: unknown): string | null {
    if (!isObject(value) || !isDeepStrictEqual(Object.keys(value).sort(), [...TREE_FIELD_NAMES].sort())) {
        return `expected a tree with exactly the fields ${TREE_FIELD_NAMES.join(", ")}`;
    }
    const { lefts, rights, heights, sizes, order, linkage } = value;
    if (
        !isCounters(lefts) ||
        !isCounters(rights) ||
        !isCounters(sizes) ||
        !isCounters(order) ||
        !Array.isArray(heights) ||
        !heights.every((height) => typeof height === "number") ||
        typeof linkage !== "string"
    ) {
        return "expected arrays of non-negative integers, numbers for the heights, and a string for the linkage";
    }
    const nMerges = lefts.length;
    if (rights.length !== nMerges || heights.length !== nMerges || sizes.length !== nMerges) {
        return "expected as many lefts, rights, heights and sizes";
    }
    const nLeaves = order.length;
    if (nMerges === 0 ? nLeaves > 1 : nLeaves !== nMerges + 1) {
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
    const isJoined = new Set<number>();
    for (const [merge, left] of lefts.entries()) {
        const right = rights[merge];
        const size = sizes[merge];
        if (right === undefined || size === undefined) {
            throw new Error("internal error: the tree arrays have different lengths"); // UNTESTED
        }
        for (const node of [left, right]) {
            if (node >= nLeaves + merge || isJoined.has(node)) {
                return `expected merge ${String(merge)} to join two earlier nodes which no other merge joins`;
            }
            isJoined.add(node);
        }
        if (size !== nodeSize(left, nLeaves, sizes) + nodeSize(right, nLeaves, sizes)) {
            return `expected the size of merge ${String(merge)} to be the number of leaves under it`;
        }
    }
    return null;
}

// The number of leaves under a node of a tree whose merges before the node are already checked.
function nodeSize(node: number, nLeaves: number, sizes: readonly number[]): number {
    if (node < nLeaves) {
        return 1;
    }
    const size = sizes[node - nLeaves];
    if (size === undefined) {
        throw new Error(`internal error: the tree node ${String(node)} has no size`); // UNTESTED
    }
    return size;
}

// Fail unless a value is a (possibly partial) value of a struct. A member of a union must give its kind.
function checkStructValue(
    definition: StructDefinition,
    value: unknown,
    path: string,
    definitions: ReadonlyMap<string, Definition>,
): void {
    if (!isObject(value)) {
        throw new SchemaError(path, `expected a (partial) ${definition.name}`);
    }
    const isTagged = definition.parent !== null;
    if (isTagged && value.kind !== definition.name) {
        throw new SchemaError(path, `expected "kind": "${definition.name}"`);
    }
    for (const [key, item] of Object.entries(value)) {
        const itemPath = `${path}/${key}`;
        if (key === "kind") {
            if (!isTagged) {
                throw new SchemaError(itemPath, `${definition.name} isn't a member of a union, so it has no kind`);
            }
            continue;
        }
        const field = definition.fields.find((candidate) => candidate.name === key);
        if (field === undefined) {
            throw new SchemaError(itemPath, `${definition.name} has no such field`);
        }
        checkValue(field.type, item, itemPath, definitions);
    }
}

// Fail unless a value is a (possibly partial) value of a struct which is a member of a union (possibly indirectly).
function checkUnionValue(
    union: string,
    value: unknown,
    path: string,
    definitions: ReadonlyMap<string, Definition>,
): void {
    const kind = isObject(value) ? value.kind : undefined;
    const definition = typeof kind === "string" ? definitions.get(kind) : undefined;
    if (definition?.kind !== "struct" || !isInUnion(definition, union, definitions)) {
        throw new SchemaError(path, `expected a "kind" naming a struct in ${union}`);
    }
    checkStructValue(definition, value, path, definitions);
}

// Whether a struct is a member of a union, directly or through nested unions.
function isInUnion(struct: StructDefinition, union: string, definitions: ReadonlyMap<string, Definition>): boolean {
    for (let ancestor = struct.parent; ancestor !== null;) {
        if (ancestor === union) {
            return true;
        }
        ancestor = definitionOfKind(definitions, ancestor, "union").parent;
    }
    return false;
}

// The definition of a name, which the model guarantees is of some kind.
function definitionOfKind<Kind extends Definition["kind"]>(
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
function graphKinds(definitions: ReadonlyMap<string, Definition>, inputsFile: string): GraphKind[] {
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
                    `${definitionPath({ file: inputsFile, role: "input" }, name)}/properties`,
                    `a graph kind has exactly the fields data: ${name}Data and configuration: ${name}Configuration`,
                );
            }
            graphs.push({ name, data: `${name}Data`, configuration: `${name}Configuration` });
        }
    }
    return graphs;
}
