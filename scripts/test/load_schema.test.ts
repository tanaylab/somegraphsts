import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadSchema, SchemaError, type SchemaFile } from "../generator/load_schema.ts";
import type { Definition, StructDefinition } from "../generator/model.ts";

type Json = Record<string, unknown>;

const DIALECT = "https://json-schema.org/draft/2020-12/schema";
const INPUTS = "somegraphs.schema.json";
const OUTPUTS = "somegraphs.outputs.schema.json";

function inputsFile(schema: unknown): SchemaFile {
    return { name: INPUTS, schema };
}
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
    const model = loadSchema(inputsFile(schemaWith({})));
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
            role: "input",
            name: "Shape",
            doc: ["A ", { reference: "Circle" }, " or a ", { reference: "Polygon" }, "."],
            members: ["Circle", "Polygon"],
            parent: null,
        });
        assert.equal((definitions.get("Polygon") as { parent: unknown }).parent, "Shape");
        assert.deepEqual(definitions.get("Square"), {
            kind: "struct",
            role: "input",
            name: "Square",
            doc: ["A struct."],
            fields: [{ name: "side", type: { kind: "scalar", scalar: "number" }, default: 1, doc: ["A field."] }],
            parent: "Polygon",
        });
    });

    it("loads enums and buffers", () => {
        assert.deepEqual(definitions.get("Mode"), {
            kind: "enum",
            role: "input",
            name: "Mode",
            doc: ["A mode."],
            values: ["fast", "slow"],
        });
        assert.deepEqual(definitions.get("Float32Buffer"), {
            kind: "buffer",
            role: "input",
            name: "Float32Buffer",
            doc: ["A buffer."],
            dtype: "float32",
            fieldDocs: { $buffer: ["A counter."], dtype: ["The dtype."], length: ["A counter."] },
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
        assert.equal(loadSchema(inputsFile(schema)).indexDoc, null);
    });

    it("has no tree without a tree", () => {
        assert.equal(model.tree, null);
    });

    it("loads a required input field without a default", () => {
        const schema = schemaWith(boxWith({ x1: { ...NUMBER, description: "X." } }, { required: ["x1"] }));
        assert.deepEqual(fieldOf(loadSchema(inputsFile(schema)).definitions.get("Box"), "x1"), {
            name: "x1",
            type: { kind: "scalar", scalar: "number" },
            doc: ["X."],
        });
    });
});

// The Tree definition, with some of its properties replaced.
function treeDefinition(properties: Json = {}): Json {
    const counters = { type: "array", items: { type: "integer", minimum: 0 }, description: "Nodes." };
    return {
        description: "A tree.",
        type: "object",
        additionalProperties: false,
        required: ["lefts", "rights", "heights", "sizes", "order", "linkage"],
        properties: {
            lefts: counters,
            rights: counters,
            heights: { type: "array", items: NUMBER, description: "Heights." },
            sizes: { type: "array", items: { type: "integer", minimum: 2 }, description: "Sizes." },
            order: { type: "array", items: ref("Index"), description: "The order." },
            linkage: { type: "string", description: "The linkage." },
            ...properties,
        },
    };
}

// A valid tree of 3 leaves: the leaves 0 and 1 merge into the node 3, which merges with the leaf 2 into the node 4.
const TREE = { lefts: [0, 3], rights: [1, 2], heights: [1, 2], sizes: [2, 3], order: [2, 0, 1], linkage: "ward" };

// The inputs with a tree field (whose default is the given value) in the data of the points graph.
function treeSchemaWith(treeDefault: unknown, definitions: Json = {}): Json {
    return schemaWith({
        Tree: treeDefinition(),
        PointsGraphData: struct({ tree: field({ oneOf: [ref("Tree"), NULL] }, treeDefault) }),
        ...definitions,
    });
}

describe("loadSchema with a tree", () => {
    it("loads the tree and its documentation", () => {
        const model = loadSchema(inputsFile(treeSchemaWith(TREE)));
        assert.deepEqual(model.tree, {
            doc: ["A tree."],
            fieldDocs: {
                lefts: ["Nodes."],
                rights: ["Nodes."],
                heights: ["Heights."],
                sizes: ["Sizes."],
                order: ["The order."],
                linkage: ["The linkage."],
            },
        });
        assert.deepEqual(fieldOf(model.definitions.get("PointsGraphData"), "tree"), {
            name: "tree",
            type: { kind: "nullable", inner: { kind: "tree" } },
            default: TREE,
            doc: ["A field."],
        });
    });

    it("accepts a tree of a single leaf", () => {
        const leaf = { lefts: [], rights: [], heights: [], sizes: [], order: [0], linkage: "ward" };
        assert.notEqual(loadSchema(inputsFile(treeSchemaWith(leaf))).tree, null);
    });

    const TREE_DEFAULT = `${INPUTS}#/$defs/PointsGraphData/properties/tree/default`;
    const cases: { name: string; schema: unknown; path: string }[] = [
        {
            name: "a tree without the index",
            schema: {
                $schema: DIALECT,
                $defs: { Tree: treeDefinition() },
            },
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree of another shape",
            schema: treeSchemaWith(null, { Tree: treeDefinition({ linkage: NUMBER }) }),
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree whose properties aren't an object",
            schema: treeSchemaWith(null, { Tree: { ...treeDefinition(), properties: [] } }),
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree with a property without a description",
            schema: treeSchemaWith(null, { Tree: treeDefinition({ linkage: STRING }) }),
            path: `${INPUTS}#/$defs/Tree/properties/linkage/description`,
        },
        {
            name: "a tree default with other fields",
            schema: treeSchemaWith({ ...TREE, extra: 1 }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with a bad array",
            schema: treeSchemaWith({ ...TREE, heights: ["high", 2] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with arrays of different lengths",
            schema: treeSchemaWith({ ...TREE, sizes: [2] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with too many leaves",
            schema: treeSchemaWith({ ...TREE, order: [2, 0, 1, 3] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default of two leaves without a merge",
            schema: treeSchemaWith({ lefts: [], rights: [], heights: [], sizes: [], order: [0, 1], linkage: "ward" }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default whose order isn't a permutation",
            schema: treeSchemaWith({ ...TREE, order: [2, 0, 0] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default merging a later node",
            schema: treeSchemaWith({ ...TREE, lefts: [4, 3] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default merging a node twice",
            schema: treeSchemaWith({ ...TREE, lefts: [0, 0] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with a wrong size",
            schema: treeSchemaWith({ ...TREE, sizes: [2, 4] }),
            path: TREE_DEFAULT,
        },
    ];
    for (const { name, schema, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => loadSchema(inputsFile(schema)),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});

// The outputs, with some of their definitions replaced.
function outputsWith(definitions: Json = {}): Json {
    const inputs = (name: string) => ({ $ref: `${INPUTS}#/$defs/${name}` });
    return {
        $schema: DIALECT,
        $defs: {
            Status: { description: "A status.", type: "string", enum: ["complete", "partial"] },
            Placement: struct(
                {
                    order: { type: "array", items: inputs("Index"), description: "The order." },
                    bounds: { ...inputs("Box"), description: "The bounds." },
                    scales: { oneOf: [{ type: "array", items: NUMBER }, inputs("Float32Buffer")], description: "S." },
                    status: { ...ref("Status"), description: "The status." },
                },
                { required: ["order", "bounds", "scales", "status"] },
            ),
            Outcome: { description: "An outcome.", oneOf: [ref("Drawn"), ref("Failed")] },
            Drawn: struct(
                { kind: { const: "Drawn" }, placement: { ...ref("Placement"), description: "The placement." } },
                { required: ["kind", "placement"] },
            ),
            Failed: struct(
                { kind: { const: "Failed" }, message: { ...STRING, description: "The message." } },
                { required: ["message", "kind"] },
            ),
            ...definitions,
        },
    };
}

// Load the base inputs with some outputs.
function loadOutputs(outputs: unknown): ReturnType<typeof loadSchema> {
    return loadSchema(inputsFile(schemaWith({})), { name: OUTPUTS, schema: outputs });
}

describe("loadSchema with outputs", () => {
    const model = loadOutputs(outputsWith());

    it("puts the outputs after the inputs", () => {
        assert.deepEqual([...model.definitions.keys()].slice(-5), [
            "Status",
            "Placement",
            "Outcome",
            "Drawn",
            "Failed",
        ]);
        assert.equal(model.definitions.get("Box")?.role, "input");
        assert.equal(model.definitions.get("Placement")?.role, "output");
    });

    it("loads output fields without defaults, referring to the inputs", () => {
        const placement = model.definitions.get("Placement") as StructDefinition;
        assert.deepEqual(
            placement.fields.map((placementField) => placementField.type),
            [
                { kind: "array", element: { kind: "index" }, buffer: null },
                { kind: "struct", name: "Box" },
                { kind: "array", element: { kind: "scalar", scalar: "number" }, buffer: "Float32Buffer" },
                { kind: "enum", name: "Status" },
            ],
        );
        assert.equal(
            placement.fields.every((placementField) => !("default" in placementField)),
            true,
        );
    });

    it("loads output unions", () => {
        assert.equal((model.definitions.get("Failed") as StructDefinition).parent, "Outcome");
    });

    it("has no graph kinds in the outputs", () => {
        const withGraph = outputsWith({ OtherGraph: struct({}, { required: [] }) });
        assert.deepEqual(loadOutputs(withGraph).graphs, model.graphs);
    });

    const PLACEMENT = `${OUTPUTS}#/$defs/Placement`;
    const cases: { name: string; schema: unknown; path: string }[] = [
        {
            name: "a name defined in both files",
            schema: outputsWith({ Box: struct({}, { required: [] }) }),
            path: `${OUTPUTS}#/$defs/Box`,
        },
        {
            name: "a tree in the outputs",
            schema: outputsWith({ Tree: treeDefinition() }),
            path: `${OUTPUTS}#/$defs/Tree`,
        },
        {
            name: "a buffer in the outputs",
            schema: outputsWith({ Float64Buffer: buffer("float64") }),
            path: `${OUTPUTS}#/$defs/Float64Buffer`,
        },
        {
            name: "an output field with a default",
            schema: outputsWith({
                Placement: struct({ order: { ...STRING, description: "O.", default: "" } }, { required: ["order"] }),
            }),
            path: `${PLACEMENT}/properties/order/default`,
        },
        {
            name: "an output struct without every property required",
            schema: outputsWith({ Placement: struct({ order: { ...STRING, description: "O." } }, { required: [] }) }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output struct without a required list",
            schema: outputsWith({ Placement: struct({ order: { ...STRING, description: "O." } }) }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output struct requiring another property",
            schema: outputsWith({
                Placement: struct({ order: { ...STRING, description: "O." } }, { required: ["other"] }),
            }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output union with a member of the inputs",
            schema: outputsWith({ Outcome: { description: "An outcome.", oneOf: [{ $ref: `${INPUTS}#/$defs/Box` }] } }),
            path: `${OUTPUTS}#/$defs/Outcome/oneOf/0`,
        },
        {
            name: "an output referring to the inputs as a local definition",
            schema: outputsWith({
                Placement: struct({ bounds: { ...ref("Box"), description: "B." } }, { required: ["bounds"] }),
            }),
            path: `${PLACEMENT}/properties/bounds/$ref`,
        },
        {
            name: "an output referring to another file",
            schema: outputsWith({
                Placement: struct(
                    { bounds: { $ref: "other.schema.json#/$defs/Box", description: "B." } },
                    { required: ["bounds"] },
                ),
            }),
            path: `${PLACEMENT}/properties/bounds/$ref`,
        },
    ];
    for (const { name, schema, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => loadOutputs(schema),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }

    it("rejects inputs referring to the outputs", () => {
        const inputs = schemaWith(boxWith({ x0: field({ $ref: `${OUTPUTS}#/$defs/Status` }, "complete") }));
        assert.throws(
            () => loadSchema(inputsFile(inputs), { name: OUTPUTS, schema: outputsWith() }),
            (error: unknown) =>
                error instanceof SchemaError && error.path === `${INPUTS}#/$defs/Box/properties/x0/$ref`,
        );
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
            name: "a required field with a default",
            schema: schemaWith(boxWith({}, { required: ["x0"] })),
            path: `${X0}/default`,
        },
        {
            name: "a required list which isn't an array of strings",
            schema: schemaWith(boxWith({}, { required: "x0" })),
            path: `${BOX}/required`,
        },
        {
            name: "a required list with repeated names",
            schema: schemaWith(boxWith({ x1: { ...NUMBER, description: "X." } }, { required: ["x1", "x1"] })),
            path: `${BOX}/required`,
        },
        {
            name: "a required list naming no property",
            schema: schemaWith(boxWith({}, { required: ["x9"] })),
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
            name: "a field which isn't an object",
            schema: schemaWith(boxWith({ x0: 5 })),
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
                () => loadSchema(inputsFile(schema)),
                (error: unknown) =>
                    error instanceof SchemaError &&
                    error.path === `${INPUTS}${path}` &&
                    error.message.startsWith(`${INPUTS}${path}`),
            );
        });
    }
});
