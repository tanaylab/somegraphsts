import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { load_schema, type SchemaFile } from "../../scripts/generator/load_schema.ts";
import type { FieldType } from "../../scripts/generator/model.ts";
import { leaf_structs, struct_named } from "../../scripts/generator/order.ts";
import { hash_bytes, hash_strings } from "../src/numerics.ts";
import { ArrayHashes, KeyBuilder } from "../src/render/keys.ts";
import { write_key } from "../src/schema/keys.ts";
import * as schema from "../src/schema/types.ts";
import { Matrix, type TreeArrays } from "../src/schema_support.ts";

// What a test writes into a builder.
type Write = (builder: KeyBuilder) => void;

// The key of what a function writes into a new builder, with some array hashes.
function key_with(array_hashes: ArrayHashes, write: Write): bigint {
    const builder = new KeyBuilder(array_hashes);
    write(builder);
    return builder.key();
}

// The key of what a function writes into a new builder, with new array hashes.
function key_of(write: Write): bigint {
    return key_with(new ArrayHashes(), write);
}

// Check that the keys of what the functions write all differ.
function assert_distinct_keys(writes: readonly Write[]): void {
    const keys = new Set(writes.map((write) => key_of(write)));
    assert.equal(keys.size, writes.length);
}

// A tree of 3 leaves.
function three_leaves_tree(): TreeArrays {
    return {
        lefts: new Uint32Array([0, 2]),
        rights: new Uint32Array([1, 3]),
        heights: new Float32Array([1, 2]),
        sizes: new Uint32Array([2, 3]),
        order: new Uint32Array([0, 1, 2]),
    };
}

describe("KeyBuilder", () => {
    it("gives the same key for the same inputs, in other arrays of the same contents", () => {
        const write_all = (builder: KeyBuilder): void => {
            builder.number(1.5);
            builder.string("text");
            builder.boolean(true);
            builder.array(new Float32Array([1, 2, 3]));
            builder.array(["a", "b"]);
            builder.array([true, false]);
            builder.matrix(new Matrix({ values: new Int32Array([1, 2, 3, 4]), rows: 2, columns: 2 }));
            builder.tree(three_leaves_tree());
            builder.number(null);
        };
        assert.equal(key_of(write_all), key_of(write_all));
    });

    it("changes the key with each number, by its bits, and with null", () => {
        assert_distinct_keys([
            (builder) => {
                builder.number(0);
            },
            (builder) => {
                builder.number(-0);
            },
            (builder) => {
                builder.number(null);
            },
            (builder) => {
                builder.number(1);
            },
            (builder) => {
                builder.number(Number.NaN);
            },
            (builder) => {
                builder.number(Number.POSITIVE_INFINITY);
            },
        ]);
    });

    it("changes the key with each string, and with how a text is split", () => {
        assert_distinct_keys([
            (builder) => {
                builder.string("abc");
            },
            (builder) => {
                builder.string("ab");
                builder.string("c");
            },
            (builder) => {
                builder.string("a");
                builder.string("bc");
            },
            (builder) => {
                builder.string("");
            },
            (builder) => {
                builder.string(null);
            },
        ]);
    });

    it("changes the key with each boolean", () => {
        assert_distinct_keys([
            (builder) => {
                builder.boolean(true);
            },
            (builder) => {
                builder.boolean(false);
            },
            (builder) => {
                builder.boolean(null);
            },
        ]);
    });

    it("tells apart the kinds of the inputs", () => {
        assert_distinct_keys([
            (builder) => {
                builder.number(0);
            },
            (builder) => {
                builder.string("");
            },
            (builder) => {
                builder.boolean(false);
            },
            (builder) => {
                builder.array(new Float64Array(0));
            },
            (builder) => {
                builder.matrix(new Matrix({ values: new Float64Array(0), rows: 0, columns: 0 }));
            },
            (builder) => {
                builder.tree(null);
            },
            (builder) => {
                builder.struct("");
            },
            (builder) => {
                builder.list(0);
            },
        ]);
    });

    it("changes the key with the name of a struct and the length of a list", () => {
        assert_distinct_keys([
            (builder) => {
                builder.struct("Box");
            },
            (builder) => {
                builder.struct("Bo");
                builder.struct("x");
            },
            (builder) => {
                builder.struct(null);
            },
            (builder) => {
                builder.list(1);
            },
            (builder) => {
                builder.list(2);
            },
        ]);
    });

    it("gives the key as 16 hexadecimal digits", () => {
        const builder = new KeyBuilder(new ArrayHashes());
        builder.string("text");
        assert.match(builder.hex(), /^[0-9a-f]{16}$/);
        assert.equal(BigInt(`0x${builder.hex()}`), builder.key());
    });

    it("changes the key with the dtype, the length and each element of an array", () => {
        assert_distinct_keys([
            (builder) => {
                builder.array(new Int32Array([1, 2]));
            },
            (builder) => {
                builder.array(new Uint32Array([1, 2]));
            },
            (builder) => {
                builder.array(new Int32Array([1, 2, 0]));
            },
            (builder) => {
                builder.array(new Int32Array([1, 3]));
            },
            (builder) => {
                builder.array(["a", "b"]);
            },
            (builder) => {
                builder.array(["a", "c"]);
            },
            (builder) => {
                builder.array([true, false]);
            },
            (builder) => {
                builder.array([false, true]);
            },
            (builder) => {
                builder.array(null);
            },
        ]);
    });

    it("changes the key with the layout, the shape and each element of a matrix", () => {
        const values = new Float32Array([1, 2, 3, 4, 5, 6]);
        assert_distinct_keys([
            (builder) => {
                builder.matrix(new Matrix({ values, rows: 2, columns: 3 }));
            },
            (builder) => {
                builder.matrix(new Matrix({ values, rows: 2, columns: 3, layout: "column_major" }));
            },
            (builder) => {
                builder.matrix(new Matrix({ values, rows: 3, columns: 2 }));
            },
            (builder) => {
                builder.matrix(new Matrix({ values: new Float32Array([1, 2, 3, 4, 5, 7]), rows: 2, columns: 3 }));
            },
            (builder) => {
                builder.matrix(null);
            },
        ]);
    });

    it("changes the key with each array of a tree", () => {
        const tree = three_leaves_tree();
        assert_distinct_keys([
            (builder) => {
                builder.tree(tree);
            },
            (builder) => {
                builder.tree({ ...tree, lefts: new Uint32Array([1, 2]) });
            },
            (builder) => {
                builder.tree({ ...tree, rights: new Uint32Array([0, 3]) });
            },
            (builder) => {
                builder.tree({ ...tree, heights: new Float32Array([1, 3]) });
            },
            (builder) => {
                builder.tree({ ...tree, sizes: new Uint32Array([2, 4]) });
            },
            (builder) => {
                builder.tree({ ...tree, order: new Uint32Array([1, 0, 2]) });
            },
            (builder) => {
                builder.tree(null);
            },
        ]);
    });

    it("writes inputs longer than its first buffer", () => {
        const values = new Float32Array([1, 2]);
        // Many inputs, so the buffer grows several times while they are written, then a last number.
        const write_many =
            (last: number): Write =>
            (builder) => {
                for (let index = 0; index < 100; index += 1) {
                    builder.number(index);
                    builder.string("a");
                    builder.boolean(true);
                    builder.array(values);
                    builder.matrix(null);
                }
                builder.number(last);
            };
        assert.equal(key_of(write_many(1)), key_of(write_many(1)));
        assert_distinct_keys([
            write_many(1),
            write_many(2),
            (builder) => {
                builder.string("a".repeat(1_000));
            },
            (builder) => {
                builder.string(`${"a".repeat(999)}b`);
            },
        ]);
    });
});

describe("ArrayHashes", () => {
    it("hashes the bytes of a typed array, a mask as a byte per element, and strings by hash_strings", () => {
        const array_hashes = new ArrayHashes();
        const values = new Float64Array([1, 2, 3]);
        assert.equal(array_hashes.hash(values), hash_bytes(values));
        assert.equal(array_hashes.hash([true, false, true]), hash_bytes(new Uint8Array([1, 0, 1])));
        assert.equal(array_hashes.hash(["a", "bc"]), hash_strings(["a", "bc"]));
    });

    it("hashes each array once, so a change in place needs new hashes to change the key", () => {
        const values = new Float32Array([1, 2, 3]);
        const write: Write = (builder) => {
            builder.array(values);
        };
        const array_hashes = new ArrayHashes();
        const key = key_with(array_hashes, write);
        values[1] = 5;
        assert.equal(key_with(array_hashes, write), key);
        assert.notEqual(key_with(new ArrayHashes(), write), key);
    });
});

// The model of the schema files.
const MODEL = load_schema(schema_file("somegraphs.schema.json"), schema_file("somegraphs.outputs.schema.json"));

// A schema file, by its name.
function schema_file(name: string): SchemaFile {
    const path = join(import.meta.dirname, "..", "..", "schema", name);
    return { name, schema: JSON.parse(readFileSync(path, "utf8")) };
}

// A value of the schema, whose fields are set by name.
type SchemaValue = Record<string, unknown>;

// A new value of a struct of the schema, by its name, from its fields.
function new_struct(name: string, fields: SchemaValue): SchemaValue {
    const struct_class = (schema as Record<string, unknown>)[name] as new (options: SchemaValue) => SchemaValue;
    return new struct_class(fields);
}

// The values of an enum of the schema.
function enum_values(name: string): readonly string[] {
    const definition = MODEL.definitions.get(name);
    assert.equal(definition?.kind, "enum", name);
    return definition.values;
}

// A tree of 3 leaves, with a linkage, in the left-first order of its merges.
function three_leaves_schema_tree(linkage = "ward", heights = [1, 2]): schema.Tree {
    return new schema.Tree({ ...three_leaves_tree(), heights, order: [2, 0, 1], linkage });
}

// A value of a type, which has a value in each field it holds, so every field may be changed.
function sample_value(type: FieldType): unknown {
    switch (type.kind) {
        case "scalar":
            return { boolean: true, integer: 1, number: 1.5, string: "a", number_or_string: 1.5 }[type.scalar];
        case "index":
            return 0;
        case "enum":
            return enum_values(type.name)[0];
        case "tree":
            return three_leaves_schema_tree();
        case "struct":
            return sample_struct(type.name);
        case "union":
            return sample_struct((leaf_structs(MODEL, type.name)[0] as { name: string }).name);
        case "array":
            return [sample_value(type.element)];
        case "matrix":
            return [[sample_value(type.element)]];
        case "nullable":
            return sample_value(type.inner);
    }
}

// A value of a struct, by its name, which has a value in each field it holds.
function sample_struct(name: string): SchemaValue {
    const fields = struct_named(MODEL, name).fields.map((field) => [field.name, sample_value(field.type)] as const);
    return new_struct(name, Object.fromEntries(fields));
}

// Whether an array of elements of a type is written to a key by the hash of its contents.
function is_hashed_element(element: FieldType): boolean {
    return element.kind === "scalar" || element.kind === "index" || element.kind === "enum";
}

// The values which a value of a type may change to, besides changes of the fields of a struct it is.
function changed_values(type: FieldType, value: unknown): unknown[] {
    switch (type.kind) {
        case "scalar":
        case "index":
            if (typeof value === "boolean") {
                return [!value];
            }
            return typeof value === "number" ? [value + 1] : [`${String(value)}b`];
        case "enum":
            return [enum_values(type.name).find((other) => other !== value)];
        case "tree":
            return [three_leaves_schema_tree("ward", [1, 3]), three_leaves_schema_tree("average")];
        case "struct":
            return [];
        case "union":
            return leaf_structs(MODEL, type.name)
                .filter(({ name }) => name !== (value as SchemaValue)["kind"])
                .map(({ name }) => sample_struct(name));
        case "array": {
            const values = Array.from(value as ArrayLike<unknown>);
            if (!is_hashed_element(type.element)) {
                return [[...values, sample_value(type.element)]];
            }
            values[0] = changed_values(type.element, values[0])[0];
            return [values];
        }
        case "matrix":
            return [[changed_values(type.element, (value as Matrix).values[0])]];
        case "nullable":
            return value === null ? [sample_value(type.inner)] : [null, ...changed_values(type.inner, value)];
    }
}

// The key of a value of the schema.
function value_key(value: SchemaValue): bigint {
    const builder = new KeyBuilder(new ArrayHashes());
    write_key(value as unknown as Parameters<typeof write_key>[0], builder);
    return builder.key();
}

// Check that each change of a value of a type (which `set` sets), and of each field of each struct it holds, changes
// the key of the `root` value. Each change is undone. An array is changed in its first element. Each field's path is
// added to the `paths`.
function check_changes(
    root: SchemaValue,
    type: FieldType,
    value: unknown,
    set: (value: unknown) => void,
    path: string,
    paths: Set<string>,
): void {
    paths.add(path);
    const key = value_key(root);
    for (const changed of changed_values(type, value)) {
        set(changed);
        assert.notEqual(value_key(root), key, path);
        set(value);
    }
    assert.equal(value_key(root), key, path);
    const inner = type.kind === "nullable" ? type.inner : type;
    switch (inner.kind) {
        case "struct":
            check_fields_changes(root, value as SchemaValue, inner.name, path, paths);
            break;
        case "union":
            for (const { name } of leaf_structs(MODEL, inner.name)) {
                const member = sample_struct(name);
                set(member);
                check_fields_changes(root, member, name, `${path}(${name})`, paths);
            }
            set(value);
            break;
        case "array":
            if (!is_hashed_element(inner.element)) {
                const values = value as readonly unknown[];
                const set_first = (first: unknown): void => {
                    set([first, ...values.slice(1)]);
                };
                check_changes(root, inner.element, values[0], set_first, `${path}[0]`, paths);
                set(value);
            }
            break;
        default:
            break;
    }
}

// Check the changes of each field of a struct (see `check_changes`), by its name.
function check_fields_changes(
    root: SchemaValue,
    struct_value: SchemaValue,
    name: string,
    path: string,
    paths: Set<string>,
): void {
    for (const field of struct_named(MODEL, name).fields) {
        const set = (value: unknown): void => {
            struct_value[field.name] = value;
        };
        check_changes(root, field.type, struct_value[field.name], set, `${path}.${field.name}`, paths);
    }
}

describe("write_key", () => {
    it("changes the key with each change of each field of the data of each graph", () => {
        const paths = new Set<string>();
        for (const graph of MODEL.graphs) {
            const data = sample_struct(graph.data);
            check_fields_changes(data, data, graph.data, graph.data, paths);
        }
        assert.ok(paths.has("PointsGraphData.edges.points[0].source"));
        assert.ok(paths.has("HeatmapGraphData.rows.entities.hover_lines[0](VectorHoverValues).hover_format"));
    });

    it("rejects a value which isn't of a struct of the schema", () => {
        const builder = new KeyBuilder(new ArrayHashes());
        assert.throws(() => {
            write_key({} as unknown as schema.PointsGraphData, builder);
        }, TypeError);
    });
});
