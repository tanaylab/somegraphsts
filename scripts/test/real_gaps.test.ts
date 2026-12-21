import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, it } from "node:test";

import { load_schema, type SchemaFile } from "../generator/load_schema.ts";
import { type Definition, type FieldType, FILE_SUFFIXES, type Model } from "../generator/model.ts";

// The real schema files. The real cases must reach every input type of every graph kind.
const REAL_INPUTS = join(import.meta.dirname, "..", "..", "schema", "somegraphs.schema.json");
const REAL_OUTPUTS = join(import.meta.dirname, "..", "..", "schema", "somegraphs.outputs.schema.json");

// The canonical wire cases of the real schema.
const REAL_ROUND_TRIP = join(import.meta.dirname, "real_round_trip");

// The definition of a name, which must exist.
function definition_of(model: Model, name: string): Definition {
    const definition = model.definitions.get(name);
    if (definition === undefined) {
        throw new Error(`no definition: ${name}`);
    }
    return definition;
}

// Add the names of the definitions a type refers to (and those they refer to) to the `names`.
function add_type_names(model: Model, type: FieldType, names: Set<string>): void {
    switch (type.kind) {
        case "struct":
        case "union":
        case "enum":
            add_definition_names(model, type.name, names);
            break;
        case "array":
        case "matrix":
            if (type.buffer !== null) {
                names.add(type.buffer);
            }
            add_type_names(model, type.element, names);
            break;
        case "nullable":
            add_type_names(model, type.inner, names);
            break;
        default:
            break;
    }
}

// Add the name of a definition, and the names of the definitions it refers to, to the `names`.
function add_definition_names(model: Model, name: string, names: Set<string>): void {
    if (names.has(name)) {
        return;
    }
    names.add(name);
    const definition = definition_of(model, name);
    if (definition.kind === "struct") {
        for (const field of definition.fields) {
            add_type_names(model, field.type, names);
        }
    } else if (definition.kind === "union") {
        for (const member of definition.members) {
            add_definition_names(model, member, names);
        }
    }
}

// Whether a value is a reference to a binary buffer.
function is_buffer_reference(value: unknown): boolean {
    return typeof value === "object" && value !== null && "$buffer" in value;
}

// Add the names of the definitions a value of a type reaches to the `names`. A union's member is picked by the `kind`
// of the value, and the unions between them are reached too.
function add_reached_names(model: Model, type: FieldType, value: unknown, names: Set<string>): void {
    switch (type.kind) {
        case "enum":
            names.add(type.name);
            break;
        case "struct":
            add_reached_struct_names(model, type.name, value, names);
            break;
        case "union": {
            const kind = (value as { readonly kind: string }).kind;
            let name: string | null = kind;
            while (name !== null && name !== type.name) {
                names.add(name);
                name = (definition_of(model, name) as { readonly parent: string | null }).parent;
            }
            assert.equal(name, type.name, `${kind} is not a member of ${type.name}`);
            names.add(type.name);
            add_reached_struct_names(model, kind, value, names);
            break;
        }
        case "array":
        case "matrix":
            if (is_buffer_reference(value)) {
                assert.ok(type.buffer !== null);
                names.add(type.buffer);
            } else if (type.kind === "array") {
                for (const element of value as readonly unknown[]) {
                    add_reached_names(model, type.element, element, names);
                }
            }
            break;
        case "nullable":
            if (value !== null) {
                add_reached_names(model, type.inner, value, names);
            }
            break;
        default:
            break;
    }
}

// Add the name of a struct, and the names of the definitions the value of each of its fields reaches, to the `names`.
function add_reached_struct_names(model: Model, name: string, value: unknown, names: Set<string>): void {
    const definition = definition_of(model, name);
    if (definition.kind !== "struct") {
        throw new Error(`${name} is not a struct`);
    }
    names.add(name);
    const fields = value as Readonly<Record<string, unknown>>;
    for (const field of definition.fields) {
        assert.ok(field.name in fields, `${name}.${field.name} is missing`);
        add_reached_names(model, field.type, fields[field.name], names);
    }
}

// A schema file of the real schema, read from its path.
function real_schema_file(path: string): SchemaFile {
    return { name: basename(path), schema: JSON.parse(readFileSync(path, "utf8")) };
}

describe("the real cases", () => {
    const model = load_schema(real_schema_file(REAL_INPUTS), real_schema_file(REAL_OUTPUTS));

    it("reach every type of every graph kind", () => {
        const expected = new Set<string>();
        for (const graph of model.graphs) {
            add_definition_names(model, graph.name, expected);
        }
        const reached = new Set<string>();
        for (const name of readdirSync(REAL_ROUND_TRIP).filter((file) => file.endsWith(".json"))) {
            const real_case = JSON.parse(readFileSync(join(REAL_ROUND_TRIP, name), "utf8")) as {
                readonly type: string;
                readonly value: unknown;
            };
            // The graph kinds reach no output.
            if (definition_of(model, real_case.type).role === "input") {
                add_reached_names(model, { kind: "struct", name: real_case.type }, real_case.value, reached);
            }
        }
        assert.deepEqual([...expected].filter((name) => !reached.has(name)).sort(), []);
    });
});

describe("the real outputs", () => {
    const model = load_schema(real_schema_file(REAL_INPUTS), real_schema_file(REAL_OUTPUTS));

    it("have a drawing format for each suffix of a file", () => {
        const drawing_format = definition_of(model, "DrawingFormat");
        assert.ok(drawing_format.kind === "enum");
        assert.deepEqual(Object.keys(FILE_SUFFIXES), drawing_format.values);
    });
});
