import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hash_bytes, hash_strings } from "../src/numerics.ts";
import { ArrayHashes, KeyBuilder } from "../src/render/keys.ts";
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
        ]);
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
