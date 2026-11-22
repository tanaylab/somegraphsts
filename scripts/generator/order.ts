// The order in which languages that declare a type before its use (Julia, Python) declare the structs.
import type { FieldType, Model, StructDefinition, UnionDefinition } from "./model.ts";
import { unreachable } from "./unreachable.ts";

/**
 * The structs, in schema order, except that each comes after the structs its fields hold directly. A struct which holds
 * itself (through other structs, not through a union) can't be declared, so it fails. Unions are declared first, so a
 * cycle through a union is fine.
 *
 * @param model The model of the schema files.
 * @param language The name of the language, for the error.
 * @returns The structs in the order of their declarations.
 * @throws {Error} If a struct holds itself.
 */
export function struct_order(model: Model, language: string): StructDefinition[] {
    const ordered: StructDefinition[] = [];
    const done = new Set<string>();
    const visiting = new Set<string>();
    const visit = (definition: StructDefinition) => {
        if (done.has(definition.name)) {
            return;
        }
        if (visiting.has(definition.name)) {
            throw new Error(`cannot generate ${language}: the struct ${definition.name} contains itself`);
        }
        visiting.add(definition.name);
        for (const field of definition.fields) {
            for (const name of used_structs(field.type)) {
                visit(struct_named(model, name));
            }
        }
        visiting.delete(definition.name);
        done.add(definition.name);
        ordered.push(definition);
    };
    for (const definition of model.definitions.values()) {
        if (definition.kind === "struct") {
            visit(definition);
        }
    }
    return ordered;
}

/**
 * The struct definition of a name, which the model guarantees exists.
 *
 * @param model The model of the schema files.
 * @param name The name of the struct.
 * @returns Its definition.
 */
export function struct_named(model: Model, name: string): StructDefinition {
    const definition = model.definitions.get(name);
    if (definition?.kind !== "struct") {
        throw new Error(`internal error: ${name} isn't a struct`); // UNTESTED
    }
    return definition;
}

/**
 * The union definition of a name, which the model guarantees exists.
 *
 * @param model The model of the schema files.
 * @param name The name of the union.
 * @returns Its definition.
 */
export function union_named(model: Model, name: string): UnionDefinition {
    const definition = model.definitions.get(name);
    if (definition?.kind !== "union") {
        throw new Error(`internal error: ${name} isn't a union`); // UNTESTED
    }
    return definition;
}

/**
 * The structs which are a struct, or the (direct or indirect) members of a union.
 *
 * @param model The model of the schema files.
 * @param name The name of the struct or of the union.
 * @returns The structs.
 */
export function leaf_structs(model: Model, name: string): StructDefinition[] {
    const definition = model.definitions.get(name);
    switch (definition?.kind) {
        case "struct":
            return [definition];
        case "union":
            return definition.members.flatMap((member) => leaf_structs(model, member));
        default:
            throw new Error(`internal error: ${name} isn't a struct or a union`); // ONLY SEEMS TESTED
    }
}

// The names of the structs a field type holds directly (not through a union).
function used_structs(type: FieldType): string[] {
    switch (type.kind) {
        case "struct":
            return [type.name];
        case "array":
            return used_structs(type.element);
        case "nullable":
            return used_structs(type.inner);
        case "scalar":
        case "index":
        case "tree":
        case "matrix":
        case "union":
        case "enum":
            return [];
        default:
            return unreachable(type);
    }
}
