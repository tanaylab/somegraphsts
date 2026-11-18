// Load the schema into the intermediate model (model.ts). The loader accepts only the subset of JSON Schema 2020-12 the
// emitters support, and fails on anything else with the JSON path of the offending entry. That subset is:
//
// - Every definition and every property has a description. A description may cross-reference `{Name}`: a definition,
//   or a qualified function name (containing a `.`). Code spans aren't scanned for references.
// - A struct is an object with `additionalProperties: false`. Every property except `kind` has a default. A struct has
//   a `kind` (its own name, as a `const`, and the only required property) exactly when it is a member of a union.
// - A union is a named `oneOf` of references to structs and other unions. A type is a member of at most one union.
// - An enum is a named `enum` of strings. A buffer is a named reference to a binary buffer of some `dtype`. The `Index`
//   definition is a non-negative integer.
// - A property's `oneOf` is either nullable (one of its alternatives is `{"type": "null"}`), or an array that may also
//   be sent as a buffer (an inline array and a buffer reference), or both.
// - Only types are given: there are no value constraints such as `minimum`.
// - A struct named `XGraph` is a graph kind, with exactly the fields `data: XGraphData` and
//   `configuration: XGraphConfiguration`.
import { isDeepStrictEqual } from "node:util";

import type {
    BufferDefinition,
    Definition,
    Doc,
    DocPart,
    EnumDefinition,
    FieldType,
    GraphKind,
    JsonValue,
    Model,
    ScalarName,
    StructDefinition,
    UnionDefinition,
} from "./model.ts";

/** A violation of the schema conventions, at a JSON path of the schema. */
export class SchemaError extends Error {
    /** The JSON path (e.g. `#/$defs/Box/properties/x0`) of the offending entry. */
    readonly path: string;

    constructor(path: string, message: string) {
        super(`${path}: ${message}`);
        this.path = path;
    }
}

const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const DEFINITIONS_PREFIX = "#/$defs/";
const INDEX_NAME = "Index";
const SCALAR_NAMES: readonly ScalarName[] = ["boolean", "integer", "number", "string"];
// The element type of the arrays which may be sent as a buffer of each supported `dtype`.
const BUFFER_ELEMENTS: ReadonlyMap<string, ScalarName> = new Map([["float32", "number"]]);
const CODE_SPAN = /(`+)[\s\S]*?\1/g;
const REFERENCE = /\{([A-Za-z_][\w.!]*)\}/g;

type JsonObject = Readonly<Record<string, unknown>>;
type DefinitionKind = Definition["kind"] | "index";

// What the loading of each definition needs to know about all the others.
interface Context {
    readonly kinds: ReadonlyMap<string, DefinitionKind>;
    readonly bufferElements: ReadonlyMap<string, ScalarName>;
    readonly parents: ReadonlyMap<string, string>;
}

/**
 * Load the schema into the intermediate model.
 *
 * @param schema The parsed JSON of the schema.
 * @returns The model of the schema.
 * @throws {SchemaError} If the schema breaks any of the conventions.
 */
export function loadSchema(schema: unknown): Model {
    const root = checkKeys(schema, "#", ["$schema", "$defs"], ["$id", "title", "description", "$comment"]);
    if (root.$schema !== SCHEMA_DIALECT) {
        throw new SchemaError("#/$schema", `expected "${SCHEMA_DIALECT}"`);
    }
    if (!isObject(root.$defs)) {
        throw new SchemaError("#/$defs", "expected an object");
    }
    const rawDefinitions = Object.entries(root.$defs);
    const names = new Set(rawDefinitions.map(([name]) => name));

    const kinds = new Map<string, DefinitionKind>();
    const bufferElements = new Map<string, ScalarName>();
    for (const [name, raw] of rawDefinitions) {
        const kind = definitionKind(name, raw, definitionPath(name));
        kinds.set(name, kind);
        if (kind === "buffer") {
            bufferElements.set(name, bufferElement(raw, definitionPath(name)));
        }
    }

    const parents = new Map<string, string>();
    const members = new Map<string, string[]>();
    for (const [name, raw] of rawDefinitions) {
        if (kinds.get(name) === "union") {
            members.set(name, unionMembers(name, raw, kinds, parents));
        }
    }
    checkNoUnionCycles(parents);

    const context: Context = { kinds, bufferElements, parents };
    const definitions = new Map<string, Definition>();
    for (const [name, raw] of rawDefinitions) {
        const path = definitionPath(name);
        const doc = parseDoc((raw as JsonObject).description, `${path}/description`, names);
        const parent = parents.get(name) ?? null;
        switch (kinds.get(name)) {
            case "struct":
                definitions.set(name, loadStruct(name, raw, path, doc, parent, context, names));
                break;
            case "union":
                definitions.set(name, { kind: "union", name, doc, members: members.get(name) ?? [], parent });
                break;
            case "enum":
                definitions.set(name, loadEnum(name, raw, path, doc));
                break;
            case "buffer":
                definitions.set(name, loadBuffer(name, raw, doc));
                break;
            default:
                break;
        }
    }

    for (const definition of definitions.values()) {
        if (definition.kind === "struct") {
            for (const field of definition.fields) {
                const path = `${definitionPath(definition.name)}/properties/${field.name}/default`;
                checkValue(field.type, field.default, path, definitions);
            }
        }
    }

    return { definitions, graphs: graphKinds(definitions) };
}

// The JSON path of a definition.
function definitionPath(name: string): string {
    return `${DEFINITIONS_PREFIX}${name}`;
}

// Whether a value is a JSON object (and not an array or null).
function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Fail unless the value is an object with all the `required` keys, and no keys other than these and the `optional` ones.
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

// The kind of a definition, from its shape. The details of the shape are checked when the definition is loaded.
function definitionKind(name: string, raw: unknown, path: string): DefinitionKind {
    if (!isObject(raw)) {
        throw new SchemaError(path, "expected an object");
    }
    if (name === INDEX_NAME) {
        if (!isDeepStrictEqual(withoutDescription(raw), { type: "integer", minimum: 0 })) {
            throw new SchemaError(path, 'expected {"type": "integer", "minimum": 0}');
        }
        return "index";
    }
    if ("oneOf" in raw) {
        return "union";
    }
    if ("enum" in raw) {
        return "enum";
    }
    if (isObject(raw.properties) && "$buffer" in raw.properties) {
        return "buffer";
    }
    return "struct";
}

// The element type of the arrays which a buffer definition may hold, checking the shape of the definition.
function bufferElement(raw: unknown, path: string): ScalarName {
    const spec = checkKeys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    const properties = spec.properties as JsonObject;
    const dtype = withoutDescription(properties.dtype);
    const element = isObject(dtype) && typeof dtype.const === "string" ? BUFFER_ELEMENTS.get(dtype.const) : undefined;
    const counter = { type: "integer", minimum: 0 };
    if (
        spec.type !== "object" ||
        spec.additionalProperties !== false ||
        !isDeepStrictEqual(spec.required, ["$buffer", "dtype", "length"]) ||
        !isDeepStrictEqual(Object.keys(properties), ["$buffer", "dtype", "length"]) ||
        !isDeepStrictEqual(withoutDescription(properties.$buffer), counter) ||
        !isDeepStrictEqual(withoutDescription(properties.length), counter) ||
        element === undefined
    ) {
        throw new SchemaError(path, "expected a buffer reference {$buffer, dtype, length} of a supported dtype");
    }
    return element;
}

// The members of a union, recording the union as the parent of each of them.
function unionMembers(
    name: string,
    raw: unknown,
    kinds: ReadonlyMap<string, DefinitionKind>,
    parents: Map<string, string>,
): string[] {
    const path = definitionPath(name);
    const spec = checkKeys(raw, path, ["description", "oneOf"], []);
    if (!Array.isArray(spec.oneOf) || spec.oneOf.length === 0) {
        throw new SchemaError(`${path}/oneOf`, "expected a non-empty array");
    }
    return spec.oneOf.map((alternative: unknown, index) => {
        const alternativePath = `${path}/oneOf/${String(index)}`;
        const member = referencedName(alternative, alternativePath, kinds);
        const kind = kinds.get(member);
        if (kind !== "struct" && kind !== "union") {
            throw new SchemaError(alternativePath, "a union member must be a struct or a union");
        }
        const otherParent = parents.get(member);
        if (otherParent !== undefined) {
            throw new SchemaError(alternativePath, `${member} is already a member of ${otherParent}`);
        }
        parents.set(member, name);
        return member;
    });
}

// The name of the definition referenced by an object holding only a `$ref`.
function referencedName(value: unknown, path: string, kinds: ReadonlyMap<string, DefinitionKind>): string {
    const reference = checkKeys(value, path, ["$ref"], []).$ref;
    const name =
        typeof reference === "string" && reference.startsWith(DEFINITIONS_PREFIX)
            ? reference.slice(DEFINITIONS_PREFIX.length)
            : "";
    if (!kinds.has(name)) {
        throw new SchemaError(`${path}/$ref`, "expected a reference to a definition");
    }
    return name;
}

// Fail if a union is (directly or indirectly) a member of itself.
function checkNoUnionCycles(parents: ReadonlyMap<string, string>): void {
    for (const name of parents.keys()) {
        const seen = new Set([name]);
        for (let parent = parents.get(name); parent !== undefined; parent = parents.get(parent)) {
            if (seen.has(parent)) {
                throw new SchemaError(definitionPath(parent), "a union is a member of itself");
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
    names: ReadonlySet<string>,
): StructDefinition {
    const spec = checkKeys(raw, path, ["description", "type", "additionalProperties", "properties"], ["required"]);
    if (spec.type !== "object") {
        throw new SchemaError(`${path}/type`, 'expected "object"');
    }
    if (spec.additionalProperties !== false) {
        throw new SchemaError(`${path}/additionalProperties`, "expected false");
    }
    if (!isObject(spec.properties)) {
        throw new SchemaError(`${path}/properties`, "expected an object");
    }
    const isTagged = parent !== null;
    if (isTagged) {
        if (!isDeepStrictEqual(spec.required, ["kind"])) {
            throw new SchemaError(`${path}/required`, 'expected ["kind"] for a member of a union');
        }
        if (!isDeepStrictEqual(spec.properties.kind, { const: name })) {
            throw new SchemaError(`${path}/properties/kind`, `expected {"const": "${name}"} for a member of a union`);
        }
    } else if ("required" in spec) {
        throw new SchemaError(`${path}/required`, "only the kind of a member of a union is required");
    } else if ("kind" in spec.properties) {
        throw new SchemaError(`${path}/properties/kind`, "only a member of a union has a kind");
    }

    const fields = Object.entries(spec.properties)
        .filter(([fieldName]) => fieldName !== "kind")
        .map(([fieldName, fieldSpec]) => {
            const fieldPath = `${path}/properties/${fieldName}`;
            if (!isObject(fieldSpec) || !("default" in fieldSpec)) {
                throw new SchemaError(fieldPath, 'expected a "default"');
            }
            return {
                name: fieldName,
                type: parseType(fieldSpec, fieldPath, context, ["description", "default"]),
                default: fieldSpec.default as JsonValue,
                doc: parseDoc(fieldSpec.description, `${fieldPath}/description`, names),
            };
        });
    return { kind: "struct", name, doc, fields, parent };
}

// Load an enum definition.
function loadEnum(name: string, raw: unknown, path: string, doc: Doc): EnumDefinition {
    const spec = checkKeys(raw, path, ["description", "type", "enum"], []);
    const values = spec.enum;
    if (
        spec.type !== "string" ||
        !Array.isArray(values) ||
        values.length === 0 ||
        !values.every((value) => typeof value === "string") ||
        new Set(values).size !== values.length
    ) {
        throw new SchemaError(path, 'expected {"type": "string", "enum": [...]} with distinct values');
    }
    return { kind: "enum", name, doc, values };
}

// Load a buffer definition (whose shape was already checked).
function loadBuffer(name: string, raw: unknown, doc: Doc): BufferDefinition {
    const dtype = ((raw as JsonObject).properties as JsonObject).dtype as JsonObject;
    return { kind: "buffer", name, doc, dtype: dtype.const as string };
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
    const name = referencedName({ $ref: spec.$ref }, path, context.kinds);
    const kind = context.kinds.get(name);
    switch (kind) {
        case "index":
            return { kind: "index" };
        case "struct":
        case "union":
        case "enum":
            return { kind, name };
        default:
            throw new SchemaError(`${path}/$ref`, 'a buffer may only be a "oneOf" alternative of an array');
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
    let type: FieldType;
    if (
        first !== undefined &&
        second !== undefined &&
        rest.length === 0 &&
        nNulls <= 1 &&
        isBufferReference(second.alternative, context)
    ) {
        type = bufferableArrayType(first, second, context);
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

// Whether a `oneOf` alternative is a reference to a buffer definition.
function isBufferReference(alternative: unknown, context: Context): boolean {
    return (
        isObject(alternative) &&
        typeof alternative.$ref === "string" &&
        context.bufferElements.has(alternative.$ref.slice(DEFINITIONS_PREFIX.length))
    );
}

// The type of an array which may also be sent as a buffer: an inline array, then a buffer reference.
function bufferableArrayType(
    array: { alternative: unknown; path: string },
    buffer: { alternative: unknown; path: string },
    context: Context,
): FieldType {
    const bufferName = referencedName(buffer.alternative, buffer.path, context.kinds);
    const element = context.bufferElements.get(bufferName) as ScalarName;
    const arrayType = parseType(array.alternative, array.path, context, []);
    if (arrayType.kind !== "array" || !isDeepStrictEqual(arrayType.element, { kind: "scalar", scalar: element })) {
        throw new SchemaError(array.path, `expected an array of ${element}s, to match ${bufferName}`);
    }
    return { kind: "array", element: arrayType.element, buffer: bufferName };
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
            if (!isScalar("integer", value) || (value as number) < 0) {
                throw new SchemaError(path, "expected a non-negative integer");
            }
            return;
        case "enum": {
            const definition = definitions.get(type.name) as EnumDefinition;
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
            checkStructValue(definitions.get(type.name) as StructDefinition, value, path, definitions);
            return;
        case "union":
            checkUnionValue(type.name, value, path, definitions);
            return;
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
    }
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
    if (definition.parent !== null && value.kind !== definition.name) {
        throw new SchemaError(path, `expected "kind": "${definition.name}"`);
    }
    for (const [key, item] of Object.entries(value)) {
        if (key !== "kind") {
            const field = definition.fields.find((candidate) => candidate.name === key);
            if (field === undefined) {
                throw new SchemaError(`${path}/${key}`, `${definition.name} has no such field`);
            }
            checkValue(field.type, item, `${path}/${key}`, definitions);
        }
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
    let ancestor = definition?.kind === "struct" ? definition.parent : null;
    while (ancestor !== null && ancestor !== union) {
        ancestor = (definitions.get(ancestor) as UnionDefinition).parent;
    }
    if (ancestor === null) {
        throw new SchemaError(path, `expected a "kind" naming a struct in ${union}`);
    }
    checkStructValue(definition as StructDefinition, value, path, definitions);
}

// The graph kinds: the structs named `XGraph`, which must have exactly the fields `data: XGraphData` and
// `configuration: XGraphConfiguration`.
function graphKinds(definitions: ReadonlyMap<string, Definition>): GraphKind[] {
    const graphs: GraphKind[] = [];
    for (const definition of definitions.values()) {
        if (definition.kind === "struct" && definition.name.endsWith("Graph")) {
            const { name } = definition;
            const expected = [
                { name: "data", type: { kind: "struct", name: `${name}Data` } },
                { name: "configuration", type: { kind: "struct", name: `${name}Configuration` } },
            ];
            const actual = definition.fields.map((field) => ({ name: field.name, type: field.type }));
            if (!isDeepStrictEqual(actual, expected)) {
                throw new SchemaError(
                    `${definitionPath(name)}/properties`,
                    `a graph kind has exactly the fields data: ${name}Data and configuration: ${name}Configuration`,
                );
            }
            graphs.push({ name, data: `${name}Data`, configuration: `${name}Configuration` });
        }
    }
    return graphs;
}
