// Load the schema into the intermediate model (model.ts). The loader accepts only the subset of JSON Schema 2020-12 the
// emitters support, and fails on anything else with the JSON path of the offending entry. That subset is:
//
// - The names of definitions and of properties are identifiers (a letter, then letters, digits and underscores).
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
} from "./model.ts";
import { unreachable } from "./unreachable.ts";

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
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
const CODE_SPAN = /(`+)[\s\S]*?\1/g;
const REFERENCE = /\{([A-Za-z_][\w.!]*)\}/g;

type JsonObject = Readonly<Record<string, unknown>>;
type DefinitionKind = Definition["kind"] | "index";

// A definition, classified by its shape. A buffer's shape is fully checked when classified. The other shapes are
// checked when the definition is loaded.
type Classified =
    | { readonly name: string; readonly raw: JsonObject; readonly kind: "struct" | "union" | "enum" | "index" }
    | {
          readonly name: string;
          readonly raw: JsonObject;
          readonly kind: "buffer";
          readonly dtype: string;
          readonly element: ScalarName;
      };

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

    const classified = rawDefinitions.map(([name, raw]) => classify(name, raw));
    const kinds = new Map(classified.map(({ name, kind }) => [name, kind]));
    const bufferElements = new Map<string, ScalarName>();
    for (const item of classified) {
        if (item.kind === "buffer") {
            bufferElements.set(item.name, item.element);
        }
    }

    const parents = new Map<string, string>();
    const members = new Map<string, readonly string[]>();
    for (const { name, raw, kind } of classified) {
        if (kind === "union") {
            members.set(name, unionMembers(name, raw, kinds, parents));
        }
    }
    checkNoUnionCycles(parents);

    const context: Context = { kinds, bufferElements, parents };
    const definitions = new Map<string, Definition>();
    let indexDoc: Doc | null = null;
    for (const item of classified) {
        const { name, raw } = item;
        const path = definitionPath(name);
        const doc = parseDoc(raw.description, `${path}/description`, names);
        const parent = parents.get(name) ?? null;
        switch (item.kind) {
            case "struct":
                definitions.set(name, loadStruct(name, raw, path, doc, parent, context, names));
                break;
            case "union": {
                const memberNames = members.get(name);
                if (memberNames === undefined) {
                    throw new Error(`internal error: the members of the union ${name} weren't collected`); // UNTESTED
                }
                definitions.set(name, { kind: "union", name, doc, members: memberNames, parent });
                break;
            }
            case "enum":
                definitions.set(name, loadEnum(name, raw, path, doc));
                break;
            case "buffer":
                definitions.set(name, { kind: "buffer", name, doc, dtype: item.dtype });
                break;
            case "index":
                indexDoc = doc;
                break;
            default:
                unreachable(item);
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

    return { definitions, indexDoc, graphs: graphKinds(definitions) };
}

// The JSON path of a definition.
function definitionPath(name: string): string {
    return `${DEFINITIONS_PREFIX}${name}`;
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

// Classify a definition by its shape.
function classify(name: string, raw: unknown): Classified {
    const path = definitionPath(name);
    if (!IDENTIFIER.test(name)) {
        throw new SchemaError(path, "a definition name must be an identifier");
    }
    if (!isObject(raw)) {
        throw new SchemaError(path, "expected an object");
    }
    if (name === INDEX_NAME) {
        if (!isDeepStrictEqual(withoutDescription(raw), { type: "integer", minimum: 0 })) {
            throw new SchemaError(path, 'expected {"type": "integer", "minimum": 0}');
        }
        return { name, raw, kind: "index" };
    }
    if ("oneOf" in raw) {
        return { name, raw, kind: "union" };
    }
    if ("enum" in raw) {
        return { name, raw, kind: "enum" };
    }
    if (raw.type === "object" && isObject(raw.properties) && "$buffer" in raw.properties) {
        return { name, raw, kind: "buffer", ...bufferShape(raw, raw.properties, path) };
    }
    if (raw.type === "object") {
        return { name, raw, kind: "struct" };
    }
    throw new SchemaError(path, "expected a struct, a union, an enum, a buffer, or the Index");
}

// The dtype of a buffer definition, and the element type of the arrays its buffers may hold. Checks the whole shape of
// the definition.
function bufferShape(raw: JsonObject, properties: JsonObject, path: string): { dtype: string; element: ScalarName } {
    checkKeys(raw, path, ["description", "type", "additionalProperties", "required", "properties"], []);
    const dtypeSpec = withoutDescription(properties.dtype);
    const dtype = isObject(dtypeSpec) && typeof dtypeSpec.const === "string" ? dtypeSpec.const : undefined;
    const element = dtype === undefined ? undefined : BUFFER_ELEMENTS.get(dtype);
    const counter = { type: "integer", minimum: 0 };
    if (
        raw.additionalProperties !== false ||
        !isDeepStrictEqual(raw.required, ["$buffer", "dtype", "length"]) ||
        !isDeepStrictEqual(Object.keys(properties), ["$buffer", "dtype", "length"]) ||
        !isDeepStrictEqual(withoutDescription(properties.$buffer), counter) ||
        !isDeepStrictEqual(withoutDescription(properties.length), counter) ||
        dtype === undefined ||
        element === undefined
    ) {
        throw new SchemaError(path, "expected a buffer reference {$buffer, dtype, length} of a supported dtype");
    }
    return { dtype, element };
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
        const { name: member, kind } = referencedDefinition(alternative, alternativePath, kinds);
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

// The name and kind of the definition referenced by an object holding only a `$ref`.
function referencedDefinition(
    value: unknown,
    path: string,
    kinds: ReadonlyMap<string, DefinitionKind>,
): { name: string; kind: DefinitionKind } {
    const reference = checkKeys(value, path, ["$ref"], []).$ref;
    const name =
        typeof reference === "string" && reference.startsWith(DEFINITIONS_PREFIX)
            ? reference.slice(DEFINITIONS_PREFIX.length)
            : "";
    const kind = kinds.get(name);
    if (kind === undefined) {
        throw new SchemaError(`${path}/$ref`, "expected a reference to a definition");
    }
    return { name, kind };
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
    // Its classification already checked its type is "object".
    const spec = checkKeys(raw, path, ["description", "type", "additionalProperties", "properties"], ["required"]);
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
            if (!IDENTIFIER.test(fieldName)) {
                throw new SchemaError(fieldPath, "a property name must be an identifier");
            }
            if (!isObject(fieldSpec) || !("default" in fieldSpec)) {
                throw new SchemaError(fieldPath, 'expected a "default"');
            }
            return {
                name: fieldName,
                type: parseType(fieldSpec, fieldPath, context, ["description", "default"]),
                default: jsonValue(fieldSpec.default, `${fieldPath}/default`),
                doc: parseDoc(fieldSpec.description, `${fieldPath}/description`, names),
            };
        });
    return { kind: "struct", name, doc, fields, parent };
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
function loadEnum(name: string, raw: unknown, path: string, doc: Doc): EnumDefinition {
    const spec = checkKeys(raw, path, ["description", "type", "enum"], []);
    const values: unknown = spec.enum;
    if (spec.type !== "string" || !Array.isArray(values) || values.length === 0 || !values.every(isString)) {
        throw new SchemaError(path, 'expected {"type": "string", "enum": [...]} of strings');
    }
    if (new Set(values).size !== values.length) {
        throw new SchemaError(`${path}/enum`, "expected distinct values");
    }
    return { kind: "enum", name, doc, values };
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
    const { name, kind } = referencedDefinition({ $ref: spec.$ref }, path, context.kinds);
    switch (kind) {
        case "index":
            return { kind: "index" };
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
    const reference = alternative.$ref;
    if (typeof reference !== "string" || !reference.startsWith(DEFINITIONS_PREFIX)) {
        return null;
    }
    const name = reference.slice(DEFINITIONS_PREFIX.length);
    const element = context.bufferElements.get(name);
    return element === undefined ? null : { name, element };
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
            if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
                throw new SchemaError(path, "expected a non-negative integer");
            }
            return;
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
