import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadSchema, SchemaError } from "../generator/load_schema.ts";
import type { Definition, StructDefinition } from "../generator/model.ts";

type Json = Record<string, unknown>;

const DIALECT = "https://json-schema.org/draft/2020-12/schema";
const NUMBER = { type: "number" };
const STRING = { type: "string" };
const NULL = { type: "null" };

function ref(name: string): Json {
    return { $ref: `#/$defs/${name}` };
}

function struct(properties: Json, extra: Json = {}): Json {
    return { description: "A struct.", type: "object", additionalProperties: false, properties, ...extra };
}

function member(name: string, properties: Json): Json {
    return struct({ kind: { const: name }, ...properties }, { required: ["kind"] });
}

function field(type: Json, defaultValue: unknown): Json {
    return { ...type, default: defaultValue, description: "A field." };
}

function buffer(dtype: string): Json {
    const counter = { type: "integer", minimum: 0, description: "A counter." };
    return {
        description: "A buffer.",
        type: "object",
        additionalProperties: false,
        required: ["$buffer", "dtype", "length"],
        properties: { $buffer: counter, dtype: { const: dtype, description: "The dtype." }, length: counter },
    };
}

const BUFFERABLE = { oneOf: [{ type: "array", items: NUMBER }, ref("Float32Buffer")] };

const BASE_DEFINITIONS: Json = {
    Index: { description: "A 0-based index.", type: "integer", minimum: 0 },
    Float32Buffer: buffer("float32"),
    Shape: { description: "A {Circle} or a {Polygon}.", oneOf: [ref("Circle"), ref("Polygon")] },
    Polygon: { description: "A polygon.", oneOf: [ref("Square")] },
    Circle: member("Circle", { radius: field(NUMBER, 1) }),
    Square: member("Square", { side: field(NUMBER, 1) }),
    Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] },
    Box: struct(
        { x0: field(NUMBER, 0), x1: field(NUMBER, 1) },
        { description: "Like `Graph{D, C}`, {Circle} and ``{Mode}``, see {SomeGraphs.draw!}." },
    ),
    PointsGraphData: struct({
        xs: field(BUFFERABLE, []),
        sizes: field({ oneOf: [...BUFFERABLE.oneOf, NULL] }, null),
        names: field({ oneOf: [{ type: "array", items: STRING }, NULL] }, ["a", "b"]),
        order: field({ type: "array", items: ref("Index") }, [0, 1]),
        selection: field({ oneOf: [ref("Box"), NULL] }, null),
    }),
    PointsGraphConfiguration: struct({
        mode: field(ref("Mode"), "fast"),
        shape: field(ref("Shape"), { kind: "Square", side: 2 }),
        box: field(ref("Box"), { x0: 0.5 }),
        width: field({ oneOf: [{ type: "integer" }, NULL] }, 600),
        is_shown: field({ type: "boolean" }, true),
        title: field(STRING, "Points"),
    }),
    PointsGraph: struct({
        data: field(ref("PointsGraphData"), {}),
        configuration: field(ref("PointsGraphConfiguration"), {}),
    }),
};

function schemaWith(definitions: Json, root: Json = {}): Json {
    return { $schema: DIALECT, $defs: { ...BASE_DEFINITIONS, ...definitions }, ...root };
}

function boxWith(properties: Json, extra: Json = {}): Json {
    return { Box: struct({ x0: field(NUMBER, 0), ...properties }, extra) };
}

function configurationWith(properties: Json): Json {
    return { PointsGraphConfiguration: struct(properties) };
}

function fieldOf(definition: Definition | undefined, name: string): unknown {
    return (definition as StructDefinition).fields.find((candidate) => candidate.name === name);
}

describe("loadSchema", () => {
    const model = loadSchema(schemaWith({}));
    const definitions = model.definitions;

    it("keeps the definitions in order, without the index", () => {
        assert.deepEqual(
            [...definitions.keys()],
            [
                "Float32Buffer",
                "Shape",
                "Polygon",
                "Circle",
                "Square",
                "Mode",
                "Box",
                "PointsGraphData",
                "PointsGraphConfiguration",
                "PointsGraph",
            ],
        );
    });

    it("loads the union hierarchy", () => {
        assert.deepEqual(definitions.get("Shape"), {
            kind: "union",
            name: "Shape",
            doc: ["A ", { reference: "Circle" }, " or a ", { reference: "Polygon" }, "."],
            members: ["Circle", "Polygon"],
            parent: null,
        });
        assert.equal((definitions.get("Polygon") as { parent: unknown }).parent, "Shape");
        assert.deepEqual(definitions.get("Square"), {
            kind: "struct",
            name: "Square",
            doc: ["A struct."],
            fields: [{ name: "side", type: { kind: "scalar", scalar: "number" }, default: 1, doc: ["A field."] }],
            parent: "Polygon",
        });
    });

    it("loads enums and buffers", () => {
        assert.deepEqual(definitions.get("Mode"), {
            kind: "enum",
            name: "Mode",
            doc: ["A mode."],
            values: ["fast", "slow"],
        });
        assert.deepEqual(definitions.get("Float32Buffer"), {
            kind: "buffer",
            name: "Float32Buffer",
            doc: ["A buffer."],
            dtype: "float32",
        });
    });

    it("loads the field types", () => {
        const data = definitions.get("PointsGraphData") as StructDefinition;
        const number = { kind: "scalar", scalar: "number" };
        assert.deepEqual(
            data.fields.map((dataField) => dataField.type),
            [
                { kind: "array", element: number, buffer: "Float32Buffer" },
                { kind: "nullable", inner: { kind: "array", element: number, buffer: "Float32Buffer" } },
                {
                    kind: "nullable",
                    inner: { kind: "array", element: { kind: "scalar", scalar: "string" }, buffer: null },
                },
                { kind: "array", element: { kind: "index" }, buffer: null },
                { kind: "nullable", inner: { kind: "struct", name: "Box" } },
            ],
        );
        const configuration = definitions.get("PointsGraphConfiguration");
        assert.deepEqual(fieldOf(configuration, "mode"), {
            name: "mode",
            type: { kind: "enum", name: "Mode" },
            default: "fast",
            doc: ["A field."],
        });
        assert.deepEqual(fieldOf(configuration, "shape"), {
            name: "shape",
            type: { kind: "union", name: "Shape" },
            default: { kind: "Square", side: 2 },
            doc: ["A field."],
        });
    });

    it("splits the docs into text and references, skipping code spans", () => {
        assert.deepEqual(definitions.get("Box")?.doc, [
            "Like `Graph{D, C}`, ",
            { reference: "Circle" },
            " and ``{Mode}``, see ",
            { reference: "SomeGraphs.draw!" },
            ".",
        ]);
    });

    it("recognizes the graph kinds", () => {
        assert.deepEqual(model.graphs, [
            { name: "PointsGraph", data: "PointsGraphData", configuration: "PointsGraphConfiguration" },
        ]);
    });

    it("keeps the documentation of the index", () => {
        assert.deepEqual(model.indexDoc, ["A 0-based index."]);
    });

    it("has no index documentation without an index", () => {
        const withoutIndex = Object.fromEntries(Object.entries(BASE_DEFINITIONS).filter(([name]) => name !== "Index"));
        const schema = { $schema: DIALECT, $defs: { ...withoutIndex, PointsGraphData: struct({}) } };
        assert.equal(loadSchema(schema).indexDoc, null);
    });
});

describe("loadSchema rejects", () => {
    const BOX = "#/$defs/Box";
    const X0 = `${BOX}/properties/x0`;
    const CONFIGURATION = "#/$defs/PointsGraphConfiguration/properties";
    const cases: { name: string; schema: unknown; path: string }[] = [
        { name: "a schema which isn't an object", schema: [], path: "#" },
        { name: "an unsupported root keyword", schema: schemaWith({}, { extra: 1 }), path: "#/extra" },
        { name: "a missing $defs", schema: { $schema: DIALECT }, path: "#" },
        { name: "another dialect", schema: schemaWith({}, { $schema: "draft-07" }), path: "#/$schema" },
        { name: "$defs which isn't an object", schema: schemaWith({}, { $defs: [] }), path: "#/$defs" },
        { name: "a definition which isn't an object", schema: schemaWith({ Bad: 1 }), path: "#/$defs/Bad" },
        {
            name: "an index which isn't a non-negative integer",
            schema: schemaWith({ Index: { description: "An index.", type: "integer" } }),
            path: "#/$defs/Index",
        },
        {
            name: "a buffer of an unsupported dtype",
            schema: schemaWith({ Float32Buffer: buffer("float64") }),
            path: "#/$defs/Float32Buffer",
        },
        {
            name: "a buffer whose counters aren't objects",
            schema: schemaWith({
                Float32Buffer: {
                    ...buffer("float32"),
                    properties: { $buffer: 0, dtype: { const: "float32" }, length: 0 },
                },
            }),
            path: "#/$defs/Float32Buffer",
        },
        {
            name: "an empty union",
            schema: schemaWith({ Polygon: { description: "A polygon.", oneOf: [] } }),
            path: "#/$defs/Polygon/oneOf",
        },
        {
            name: "a union member which is an enum",
            schema: schemaWith({ Polygon: { description: "A polygon.", oneOf: [ref("Mode")] } }),
            path: "#/$defs/Polygon/oneOf/0",
        },
        {
            name: "a type in two unions",
            schema: schemaWith({ Polygon: { description: "A polygon.", oneOf: [ref("Square"), ref("Circle")] } }),
            path: "#/$defs/Polygon/oneOf/1",
        },
        {
            name: "a reference to a missing definition",
            schema: schemaWith({ Polygon: { description: "A polygon.", oneOf: [ref("Missing")] } }),
            path: "#/$defs/Polygon/oneOf/0/$ref",
        },
        {
            name: "a union which is a member of itself",
            schema: schemaWith({ Polygon: { description: "A polygon.", oneOf: [ref("Square"), ref("Shape")] } }),
            path: "#/$defs/Shape",
        },
        {
            name: "a struct which isn't an object",
            schema: schemaWith(boxWith({}, { type: "array" })),
            path: BOX,
        },
        {
            name: "a struct with additional properties",
            schema: schemaWith(boxWith({}, { additionalProperties: true })),
            path: `${BOX}/additionalProperties`,
        },
        {
            name: "a struct whose properties aren't an object",
            schema: schemaWith(boxWith({}, { properties: 1 })),
            path: `${BOX}/properties`,
        },
        {
            name: "a union member which doesn't require its kind",
            schema: schemaWith({ Circle: struct({ kind: { const: "Circle" } }) }),
            path: "#/$defs/Circle/required",
        },
        {
            name: "a union member with another kind",
            schema: schemaWith({ Circle: member("Round", {}) }),
            path: "#/$defs/Circle/properties/kind",
        },
        {
            name: "a struct with required fields",
            schema: schemaWith(boxWith({}, { required: ["x0"] })),
            path: `${BOX}/required`,
        },
        {
            name: "a kind outside a union",
            schema: schemaWith(boxWith({ kind: { const: "Box" } })),
            path: `${BOX}/properties/kind`,
        },
        {
            name: "a field without a default",
            schema: schemaWith(boxWith({ x0: { ...NUMBER, description: "A field." } })),
            path: X0,
        },
        {
            name: "a value constraint",
            schema: schemaWith(boxWith({ x0: field({ ...NUMBER, minimum: 0 }, 0) })),
            path: `${X0}/minimum`,
        },
        {
            name: "a description of an array element",
            schema: schemaWith(
                boxWith({ x0: field({ type: "array", items: { ...NUMBER, description: "An x." } }, []) }),
            ),
            path: `${X0}/items/description`,
        },
        {
            name: "a oneOf with another keyword",
            schema: schemaWith(boxWith({ x0: field({ ...BUFFERABLE, items: NUMBER }, []) })),
            path: `${X0}/items`,
        },
        {
            name: "an array without items",
            schema: schemaWith(boxWith({ x0: field({ type: "array" }, []) })),
            path: X0,
        },
        {
            name: "items of a scalar",
            schema: schemaWith(boxWith({ x0: field({ ...NUMBER, items: NUMBER }, 0) })),
            path: `${X0}/items`,
        },
        {
            name: "a nullable type array",
            schema: schemaWith(boxWith({ x0: field({ type: ["number", "null"] }, null) })),
            path: `${X0}/type`,
        },
        {
            name: "an unsupported type",
            schema: schemaWith(boxWith({ x0: field({ type: "object" }, {}) })),
            path: `${X0}/type`,
        },
        {
            name: "a direct buffer reference",
            schema: schemaWith(boxWith({ x0: field(ref("Float32Buffer"), {}) })),
            path: `${X0}/$ref`,
        },
        {
            name: "a oneOf which isn't an array",
            schema: schemaWith(boxWith({ x0: field({ oneOf: {} }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf of a single type",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [NUMBER] }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf of a choice of types",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [NUMBER, STRING] }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf with two nulls",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [...BUFFERABLE.oneOf, NULL, NULL] }, null) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a buffer of another element type than its array",
            schema: schemaWith(
                boxWith({ x0: field({ oneOf: [{ type: "array", items: STRING }, ref("Float32Buffer")] }, []) }),
            ),
            path: `${X0}/oneOf/0`,
        },
        {
            name: "a field without a description",
            schema: schemaWith(boxWith({ x0: { ...NUMBER, default: 0 } })),
            path: `${X0}/description`,
        },
        {
            name: "a reference to an unknown name",
            schema: schemaWith(boxWith({}, { description: "Like {Nothing}." })),
            path: `${BOX}/description`,
        },
        {
            name: "an enum without values",
            schema: schemaWith({ Mode: { description: "A mode.", type: "string", enum: [] } }),
            path: "#/$defs/Mode",
        },
        {
            name: "a default of the wrong scalar type",
            schema: schemaWith(boxWith({ x0: field(NUMBER, "zero") })),
            path: `${X0}/default`,
        },
        {
            name: "a negative index default",
            schema: schemaWith(boxWith({ x0: field({ type: "array", items: ref("Index") }, [0, -1]) })),
            path: `${X0}/default/1`,
        },
        {
            name: "a default which isn't an enum value",
            schema: schemaWith(configurationWith({ mode: field(ref("Mode"), "medium") })),
            path: `${CONFIGURATION}/mode/default`,
        },
        {
            name: "an array default which isn't an array",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [{ type: "array", items: STRING }, NULL] }, "a") })),
            path: `${X0}/default`,
        },
        {
            name: "a struct default which isn't an object",
            schema: schemaWith(configurationWith({ box: field(ref("Box"), 1) })),
            path: `${CONFIGURATION}/box/default`,
        },
        {
            name: "a union member default without its kind",
            schema: schemaWith(configurationWith({ circle: field(ref("Circle"), {}) })),
            path: `${CONFIGURATION}/circle/default`,
        },
        {
            name: "a partial default with an unknown field",
            schema: schemaWith(configurationWith({ box: field(ref("Box"), { x2: 1 }) })),
            path: `${CONFIGURATION}/box/default/x2`,
        },
        {
            name: "a union default of a struct outside the union",
            schema: schemaWith(configurationWith({ shape: field(ref("Shape"), { kind: "Box" }) })),
            path: `${CONFIGURATION}/shape/default`,
        },
        {
            name: "a graph kind with other fields",
            schema: schemaWith({ PointsGraph: struct({ data: field(ref("PointsGraphData"), {}) }) }),
            path: "#/$defs/PointsGraph/properties",
        },
        {
            name: "a definition name which isn't an identifier",
            schema: schemaWith({ "my box": struct({}) }),
            path: "#/$defs/my box",
        },
        {
            name: "a property name which isn't an identifier",
            schema: schemaWith(boxWith({ $x: field(NUMBER, 0) })),
            path: `${BOX}/properties/$x`,
        },
        {
            name: "a definition of an unknown kind",
            schema: schemaWith({ Name: { description: "A name.", type: "string" } }),
            path: "#/$defs/Name",
        },
        {
            name: "a kind in the default of a struct outside a union",
            schema: schemaWith(configurationWith({ box: field(ref("Box"), { kind: "Box" }) })),
            path: `${CONFIGURATION}/box/default/kind`,
        },
        {
            name: "an enum with repeated values",
            schema: schemaWith({ Mode: { description: "A mode.", type: "string", enum: ["fast", "fast"] } }),
            path: "#/$defs/Mode/enum",
        },
        {
            name: "a default which isn't a finite number",
            schema: schemaWith(boxWith({ x0: field(NUMBER, Number.NaN) })),
            path: `${X0}/default`,
        },
        {
            name: "a default holding something which isn't JSON",
            schema: schemaWith(boxWith({ x0: field({ type: "array", items: NUMBER }, [new Date(0)]) })),
            path: `${X0}/default/0`,
        },
        {
            name: "a default holding an object which isn't JSON",
            schema: schemaWith(configurationWith({ box: field(ref("Box"), { x0: new Date(0) }) })),
            path: `${CONFIGURATION}/box/default/x0`,
        },
        {
            name: "a buffer alternative with another keyword",
            schema: schemaWith(
                boxWith({
                    x0: field(
                        {
                            oneOf: [
                                { type: "array", items: NUMBER },
                                { ...ref("Float32Buffer"), title: "x" },
                            ],
                        },
                        [],
                    ),
                }),
            ),
            path: `${X0}/oneOf`,
        },
        {
            name: "a buffer alternative whose reference isn't a string",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [{ type: "array", items: NUMBER }, { $ref: 7 }] }, []) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a buffer alternative referencing another definition",
            schema: schemaWith(boxWith({ x0: field({ oneOf: [{ type: "array", items: NUMBER }, ref("Box")] }, []) })),
            path: `${X0}/oneOf`,
        },
    ];

    for (const { name, schema, path } of cases) {
        it(name, () => {
            assert.throws(
                () => loadSchema(schema),
                (error: unknown) =>
                    error instanceof SchemaError && error.path === path && error.message.startsWith(path),
            );
        });
    }
});
