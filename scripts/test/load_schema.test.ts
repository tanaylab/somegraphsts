import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { load_schema, SchemaError, type SchemaFile } from "../generator/load_schema.ts";
import { type Definition, type StructDefinition } from "../generator/model.ts";

type Json = Record<string, unknown>;

const DIALECT = "https://json-schema.org/draft/2020-12/schema";
const INPUTS = "somegraphs.schema.json";
const OUTPUTS = "somegraphs.outputs.schema.json";

function inputs_file(schema: unknown): SchemaFile {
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

function field(type: Json, default_value: unknown): Json {
    return { ...type, default: default_value, description: "A field." };
}

function buffer(base: Json = { enum: [0, 1] }): Json {
    return {
        description: "A buffer.",
        type: "object",
        additionalProperties: false,
        required: ["$buffer"],
        properties: {
            $buffer: { type: "integer", minimum: 0, description: "A counter." },
            base: { ...base, description: "The base." },
        },
    };
}

// A scalar array, which is never empty.
function array_of(items: Json): Json {
    return { type: "array", minItems: 1, items };
}

function vector(items: Json, ...alternatives: Json[]): Json {
    return { oneOf: [array_of(items), ref("Buffer"), ...alternatives] };
}

function matrix(items: Json, ...alternatives: Json[]): Json {
    return { oneOf: [array_of(array_of(items)), ref("Buffer"), ...alternatives] };
}

function numbers_or_strings(...alternatives: Json[]): Json {
    return { oneOf: [array_of(NUMBER), array_of(STRING), ref("Buffer"), ...alternatives] };
}

function matrix_of_numbers_or_strings(...alternatives: Json[]): Json {
    return { oneOf: [array_of(array_of(NUMBER)), array_of(array_of(STRING)), ref("Buffer"), ...alternatives] };
}

const BUFFERABLE = vector(NUMBER);

const BASE_DEFINITIONS: Json = {
    Index: { description: "A 0-based index.", type: "integer", minimum: 0 },
    Buffer: buffer(),
    Shape: { description: "A {Circle} or a {Polygon}.", oneOf: [ref("Circle"), ref("Polygon")] },
    Polygon: { description: "A polygon.", oneOf: [ref("Square")] },
    Circle: member("Circle", { radius: field(NUMBER, 1) }),
    Square: member("Square", { side: field({ type: "integer" }, 1) }),
    Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] },
    Box: struct(
        { x0: field(NUMBER, 0), x1: field(NUMBER, 1) },
        { description: "Like `Graph{D, C}`, {Circle} and ``{Mode}``, see {SomeGraphs.draw!}." },
    ),
    PointsGraphData: struct({
        xs: field(BUFFERABLE, [1]),
        sizes: field(vector(NUMBER, NULL), null),
        names: field(vector(STRING, NULL), ["a", "b"]),
        order: field(vector(ref("Index")), [0, 1]),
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

function schema_with(definitions: Json, root: Json = {}): Json {
    return { $schema: DIALECT, version: "1.0", $defs: { ...BASE_DEFINITIONS, ...definitions }, ...root };
}

function box_with(properties: Json, extra: Json = {}): Json {
    return { Box: struct({ x0: field(NUMBER, 0), ...properties }, extra) };
}

function configuration_with(properties: Json): Json {
    return { PointsGraphConfiguration: struct(properties) };
}

function field_of(definition: Definition | undefined, name: string): unknown {
    return (definition as StructDefinition).fields.find((candidate) => candidate.name === name);
}

describe("load_schema", () => {
    const model = load_schema(inputs_file(schema_with({})));
    const definitions = model.definitions;

    it("keeps the definitions in order, without the index", () => {
        assert.deepEqual(
            [...definitions.keys()],
            [
                "Buffer",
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
            fields: [{ name: "side", type: { kind: "scalar", scalar: "integer" }, default: 1, doc: ["A field."] }],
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
        assert.deepEqual(definitions.get("Buffer"), {
            kind: "buffer",
            role: "input",
            name: "Buffer",
            doc: ["A buffer."],
            field_docs: { $buffer: ["A counter."], base: ["The base."] },
        });
    });

    it("loads the field types", () => {
        const data = definitions.get("PointsGraphData") as StructDefinition;
        const number = { kind: "scalar", scalar: "number" };
        assert.deepEqual(
            data.fields.map((data_field) => data_field.type),
            [
                { kind: "array", element: number, buffer: "Buffer" },
                { kind: "nullable", inner: { kind: "array", element: number, buffer: "Buffer" } },
                {
                    kind: "nullable",
                    inner: { kind: "array", element: { kind: "scalar", scalar: "string" }, buffer: "Buffer" },
                },
                { kind: "array", element: { kind: "index" }, buffer: "Buffer" },
                { kind: "nullable", inner: { kind: "struct", name: "Box" } },
            ],
        );
        const configuration = definitions.get("PointsGraphConfiguration");
        assert.deepEqual(field_of(configuration, "mode"), {
            name: "mode",
            type: { kind: "enum", name: "Mode" },
            default: "fast",
            doc: ["A field."],
        });
        assert.deepEqual(field_of(configuration, "shape"), {
            name: "shape",
            type: { kind: "union", name: "Shape" },
            default: { kind: "Square", side: 2 },
            doc: ["A field."],
        });
    });

    it("loads the arrays which may be sent as a buffer, and those which may not", () => {
        const box = load_schema(
            inputs_file(
                schema_with(
                    box_with({
                        counts: field(vector({ type: "integer" }), [1]),
                        mask: field(vector({ type: "boolean" }), [true]),
                        matrix: field(matrix(NUMBER), [
                            [1, 2],
                            [3, 4],
                        ]),
                        marks: field(matrix(STRING, NULL), null),
                        labels: field(array_of({ oneOf: [STRING, NULL] }), ["a", null]),
                        shapes: field({ type: "array", items: ref("Shape") }, []),
                        hovers: field(numbers_or_strings(NULL), ["a", "b"]),
                        cell_hovers: field(matrix_of_numbers_or_strings(), [[1, 2.5]]),
                    }),
                ),
            ),
        ).definitions.get("Box") as StructDefinition;
        const vector_of = (scalar: string) => ({
            kind: "array",
            element: { kind: "scalar", scalar },
            buffer: "Buffer",
        });
        const matrix_of = (scalar: string) => ({
            kind: "matrix",
            element: { kind: "scalar", scalar },
            buffer: "Buffer",
        });
        assert.deepEqual(
            box.fields.slice(1).map((box_field) => box_field.type),
            [
                vector_of("integer"),
                vector_of("boolean"),
                matrix_of("number"),
                { kind: "nullable", inner: matrix_of("string") },
                {
                    kind: "array",
                    element: { kind: "nullable", inner: { kind: "scalar", scalar: "string" } },
                    buffer: null,
                },
                { kind: "array", element: { kind: "union", name: "Shape" }, buffer: null },
                { kind: "nullable", inner: vector_of("number_or_string") },
                matrix_of("number_or_string"),
            ],
        );
    });

    it("keeps the version", () => {
        assert.equal(model.version, "1.0");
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
        assert.deepEqual(model.index_doc, ["A 0-based index."]);
    });

    it("has no index documentation without an index", () => {
        const without_index = Object.fromEntries(Object.entries(BASE_DEFINITIONS).filter(([name]) => name !== "Index"));
        const schema = { $schema: DIALECT, version: "1.0", $defs: { ...without_index, PointsGraphData: struct({}) } };
        assert.equal(load_schema(inputs_file(schema)).index_doc, null);
    });

    it("has no tree without a tree", () => {
        assert.equal(model.tree, null);
    });

    it("loads a required input field without a default", () => {
        const schema = schema_with({
            Size: struct({ width: { ...NUMBER, description: "W." } }, { required: ["width"] }),
        });
        assert.deepEqual(field_of(load_schema(inputs_file(schema)).definitions.get("Size"), "width"), {
            name: "width",
            type: { kind: "scalar", scalar: "number" },
            doc: ["W."],
        });
    });
});

// The Tree definition, with some of its properties replaced.
function tree_definition(properties: Json = {}): Json {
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
function tree_schema_with(tree_default: unknown, definitions: Json = {}): Json {
    return schema_with({
        Tree: tree_definition(),
        PointsGraphData: struct({ tree: field({ oneOf: [ref("Tree"), NULL] }, tree_default) }),
        ...definitions,
    });
}

describe("load_schema with a tree", () => {
    it("loads the tree and its documentation", () => {
        const model = load_schema(inputs_file(tree_schema_with(TREE)));
        assert.deepEqual(model.tree, {
            doc: ["A tree."],
            field_docs: {
                lefts: ["Nodes."],
                rights: ["Nodes."],
                heights: ["Heights."],
                sizes: ["Sizes."],
                order: ["The order."],
                linkage: ["The linkage."],
            },
        });
        assert.deepEqual(field_of(model.definitions.get("PointsGraphData"), "tree"), {
            name: "tree",
            type: { kind: "nullable", inner: { kind: "tree" } },
            default: TREE,
            doc: ["A field."],
        });
    });

    it("accepts a tree of a single leaf", () => {
        const leaf = { lefts: [], rights: [], heights: [], sizes: [], order: [0], linkage: "ward" };
        assert.notEqual(load_schema(inputs_file(tree_schema_with(leaf))).tree, null);
    });

    const TREE_DEFAULT = `${INPUTS}#/$defs/PointsGraphData/properties/tree/default`;
    const cases: { name: string; schema: unknown; path: string }[] = [
        {
            name: "a tree without the index",
            schema: {
                $schema: DIALECT,
                version: "1.0",
                $defs: { Tree: tree_definition() },
            },
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree of another shape",
            schema: tree_schema_with(null, { Tree: tree_definition({ linkage: NUMBER }) }),
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree whose properties aren't an object",
            schema: tree_schema_with(null, { Tree: { ...tree_definition(), properties: [] } }),
            path: `${INPUTS}#/$defs/Tree`,
        },
        {
            name: "a tree with a property without a description",
            schema: tree_schema_with(null, { Tree: tree_definition({ linkage: STRING }) }),
            path: `${INPUTS}#/$defs/Tree/properties/linkage/description`,
        },
        {
            name: "a tree default with other fields",
            schema: tree_schema_with({ ...TREE, extra: 1 }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with a bad array",
            schema: tree_schema_with({ ...TREE, heights: ["high", 2] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with arrays of different lengths",
            schema: tree_schema_with({ ...TREE, sizes: [2] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with too many leaves",
            schema: tree_schema_with({ ...TREE, order: [2, 0, 1, 3] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default of two leaves without a merge",
            schema: tree_schema_with({
                lefts: [],
                rights: [],
                heights: [],
                sizes: [],
                order: [0, 1],
                linkage: "ward",
            }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default whose order isn't a permutation",
            schema: tree_schema_with({ ...TREE, order: [2, 0, 0] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default merging a later node",
            schema: tree_schema_with({ ...TREE, lefts: [4, 3] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default merging a node twice",
            schema: tree_schema_with({ ...TREE, lefts: [0, 0] }),
            path: TREE_DEFAULT,
        },
        {
            name: "a tree default with a wrong size",
            schema: tree_schema_with({ ...TREE, sizes: [2, 4] }),
            path: TREE_DEFAULT,
        },
    ];
    for (const { name, schema, path } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(
                () => load_schema(inputs_file(schema)),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }
});

// The outputs, with some of their definitions replaced.
function outputs_with(definitions: Json = {}): Json {
    const inputs = (name: string) => ({ $ref: `${INPUTS}#/$defs/${name}` });
    return {
        $schema: DIALECT,
        version: "1.0",
        $defs: {
            Status: { description: "A status.", type: "string", enum: ["complete", "partial"] },
            Placement: struct(
                {
                    order: { ...array_of(inputs("Index")), description: "The order." },
                    bounds: { ...inputs("Box"), description: "The bounds." },
                    scales: { oneOf: [array_of(NUMBER), inputs("Buffer")], description: "S." },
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
function load_outputs(outputs: unknown): ReturnType<typeof load_schema> {
    return load_schema(inputs_file(schema_with({})), { name: OUTPUTS, schema: outputs });
}

describe("load_schema with outputs", () => {
    const model = load_outputs(outputs_with());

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
            placement.fields.map((placement_field) => placement_field.type),
            [
                { kind: "array", element: { kind: "index" }, buffer: null },
                { kind: "struct", name: "Box" },
                { kind: "array", element: { kind: "scalar", scalar: "number" }, buffer: "Buffer" },
                { kind: "enum", name: "Status" },
            ],
        );
        assert.equal(
            placement.fields.every((placement_field) => !("default" in placement_field)),
            true,
        );
    });

    it("loads output unions", () => {
        assert.equal((model.definitions.get("Failed") as StructDefinition).parent, "Outcome");
    });

    it("has no graph kinds in the outputs", () => {
        const with_graph = outputs_with({ OtherGraph: struct({}, { required: [] }) });
        assert.deepEqual(load_outputs(with_graph).graphs, model.graphs);
    });

    const PLACEMENT = `${OUTPUTS}#/$defs/Placement`;
    const cases: { name: string; schema: unknown; path: string }[] = [
        {
            name: "a name defined in both files",
            schema: outputs_with({ Box: struct({}, { required: [] }) }),
            path: `${OUTPUTS}#/$defs/Box`,
        },
        {
            name: "another version than the inputs",
            schema: { ...outputs_with(), version: "2.0" },
            path: `${OUTPUTS}#/version`,
        },
        {
            name: "a tree in the outputs",
            schema: outputs_with({ Tree: tree_definition() }),
            path: `${OUTPUTS}#/$defs/Tree`,
        },
        {
            name: "a buffer in the outputs",
            schema: outputs_with({ Buffer: buffer() }),
            path: `${OUTPUTS}#/$defs/Buffer`,
        },
        {
            name: "an output field with a default",
            schema: outputs_with({
                Placement: struct({ order: { ...STRING, description: "O.", default: "" } }, { required: ["order"] }),
            }),
            path: `${PLACEMENT}/properties/order/default`,
        },
        {
            name: "an output struct without every property required",
            schema: outputs_with({ Placement: struct({ order: { ...STRING, description: "O." } }, { required: [] }) }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output struct without a required list",
            schema: outputs_with({ Placement: struct({ order: { ...STRING, description: "O." } }) }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output struct requiring another property",
            schema: outputs_with({
                Placement: struct({ order: { ...STRING, description: "O." } }, { required: ["other"] }),
            }),
            path: `${PLACEMENT}/required`,
        },
        {
            name: "an output union with a member of the inputs",
            schema: outputs_with({
                Outcome: { description: "An outcome.", oneOf: [{ $ref: `${INPUTS}#/$defs/Box` }] },
            }),
            path: `${OUTPUTS}#/$defs/Outcome/oneOf/0`,
        },
        {
            name: "an output referring to the inputs as a local definition",
            schema: outputs_with({
                Placement: struct({ bounds: { ...ref("Box"), description: "B." } }, { required: ["bounds"] }),
            }),
            path: `${PLACEMENT}/properties/bounds/$ref`,
        },
        {
            name: "an output referring to another file",
            schema: outputs_with({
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
                () => load_outputs(schema),
                (error: unknown) => error instanceof SchemaError && error.path === path,
            );
        });
    }

    it("rejects inputs referring to the outputs", () => {
        const inputs = schema_with(box_with({ x0: field({ $ref: `${OUTPUTS}#/$defs/Status` }, "complete") }));
        assert.throws(
            () => load_schema(inputs_file(inputs), { name: OUTPUTS, schema: outputs_with() }),
            (error: unknown) =>
                error instanceof SchemaError && error.path === `${INPUTS}#/$defs/Box/properties/x0/$ref`,
        );
    });
});

describe("load_schema rejects", () => {
    const BOX = "#/$defs/Box";
    const X0 = `${BOX}/properties/x0`;
    const CONFIGURATION = "#/$defs/PointsGraphConfiguration/properties";
    const cases: { name: string; schema: unknown; path: string }[] = [
        { name: "a schema which isn't an object", schema: [], path: "#" },
        { name: "an unsupported root keyword", schema: schema_with({}, { extra: 1 }), path: "#/extra" },
        { name: "a missing $defs", schema: { $schema: DIALECT }, path: "#" },
        { name: "another dialect", schema: schema_with({}, { $schema: "draft-07" }), path: "#/$schema" },
        { name: "$defs which isn't an object", schema: schema_with({}, { $defs: [] }), path: "#/$defs" },
        { name: "a definition which isn't an object", schema: schema_with({ Bad: 1 }), path: "#/$defs/Bad" },
        {
            name: "an index which isn't a non-negative integer",
            schema: schema_with({ Index: { description: "An index.", type: "integer" } }),
            path: "#/$defs/Index",
        },
        {
            name: "a buffer of other bases",
            schema: schema_with({ Buffer: buffer({ enum: [0] }) }),
            path: "#/$defs/Buffer",
        },
        {
            name: "a buffer whose index isn't an object",
            schema: schema_with({ Buffer: { ...buffer(), properties: { $buffer: 0, base: { enum: [0, 1] } } } }),
            path: "#/$defs/Buffer",
        },
        {
            name: "a buffer whose base is required",
            schema: schema_with({ Buffer: { ...buffer(), required: ["$buffer", "base"] } }),
            path: "#/$defs/Buffer",
        },
        {
            name: "a buffer which isn't an object",
            schema: schema_with({ Buffer: { ...buffer(), type: "array" } }),
            path: "#/$defs/Buffer",
        },
        {
            name: "a missing version",
            schema: Object.fromEntries(Object.entries(schema_with({})).filter(([key]) => key !== "version")),
            path: "#",
        },
        { name: "a version with a patch", schema: schema_with({}, { version: "1.0.0" }), path: "#/version" },
        { name: "a version which isn't a string", schema: schema_with({}, { version: 1 }), path: "#/version" },
        {
            name: "an empty union",
            schema: schema_with({ Polygon: { description: "A polygon.", oneOf: [] } }),
            path: "#/$defs/Polygon/oneOf",
        },
        {
            name: "a union member which is an enum",
            schema: schema_with({ Polygon: { description: "A polygon.", oneOf: [ref("Mode")] } }),
            path: "#/$defs/Polygon/oneOf/0",
        },
        {
            name: "a type in two unions",
            schema: schema_with({ Polygon: { description: "A polygon.", oneOf: [ref("Square"), ref("Circle")] } }),
            path: "#/$defs/Polygon/oneOf/1",
        },
        {
            name: "a reference to a missing definition",
            schema: schema_with({ Polygon: { description: "A polygon.", oneOf: [ref("Missing")] } }),
            path: "#/$defs/Polygon/oneOf/0/$ref",
        },
        {
            name: "a union which is a member of itself",
            schema: schema_with({ Polygon: { description: "A polygon.", oneOf: [ref("Square"), ref("Shape")] } }),
            path: "#/$defs/Shape",
        },
        {
            name: "a struct which isn't an object",
            schema: schema_with(box_with({}, { type: "array" })),
            path: BOX,
        },
        {
            name: "a struct with additional properties",
            schema: schema_with(box_with({}, { additionalProperties: true })),
            path: `${BOX}/additionalProperties`,
        },
        {
            name: "a struct whose properties aren't an object",
            schema: schema_with(box_with({}, { properties: 1 })),
            path: `${BOX}/properties`,
        },
        {
            name: "a union member which doesn't require its kind",
            schema: schema_with({ Circle: struct({ kind: { const: "Circle" } }) }),
            path: "#/$defs/Circle/required",
        },
        {
            name: "a union member with another kind",
            schema: schema_with({ Circle: member("Round", {}) }),
            path: "#/$defs/Circle/properties/kind",
        },
        {
            name: "a required field with a default",
            schema: schema_with(box_with({}, { required: ["x0"] })),
            path: `${X0}/default`,
        },
        {
            name: "a required list which isn't an array of strings",
            schema: schema_with(box_with({}, { required: "x0" })),
            path: `${BOX}/required`,
        },
        {
            name: "a required list with repeated names",
            schema: schema_with(box_with({ x1: { ...NUMBER, description: "X." } }, { required: ["x1", "x1"] })),
            path: `${BOX}/required`,
        },
        {
            name: "a required list naming no property",
            schema: schema_with(box_with({}, { required: ["x9"] })),
            path: `${BOX}/required`,
        },
        {
            name: "a partial default without a required field",
            schema: schema_with({
                ...box_with({ x1: { ...NUMBER, description: "X." } }, { required: ["x1"] }),
                ...configuration_with({ box: field(ref("Box"), { x0: 1 }) }),
            }),
            path: `${CONFIGURATION}/box/default`,
        },
        {
            name: "a kind outside a union",
            schema: schema_with(box_with({ kind: { const: "Box" } })),
            path: `${BOX}/properties/kind`,
        },
        {
            name: "a field without a default",
            schema: schema_with(box_with({ x0: { ...NUMBER, description: "A field." } })),
            path: X0,
        },
        {
            name: "a field which isn't an object",
            schema: schema_with(box_with({ x0: 5 })),
            path: X0,
        },
        {
            name: "a value constraint",
            schema: schema_with(box_with({ x0: field({ ...NUMBER, minimum: 0 }, 0) })),
            path: `${X0}/minimum`,
        },
        {
            name: "a description of an array element",
            schema: schema_with(
                box_with({ x0: field({ type: "array", items: { ...NUMBER, description: "An x." } }, []) }),
            ),
            path: `${X0}/items/description`,
        },
        {
            name: "a oneOf with another keyword",
            schema: schema_with(box_with({ x0: field({ ...BUFFERABLE, items: NUMBER }, []) })),
            path: `${X0}/items`,
        },
        {
            name: "an array without items",
            schema: schema_with(box_with({ x0: field({ type: "array" }, []) })),
            path: X0,
        },
        {
            name: "items of a scalar",
            schema: schema_with(box_with({ x0: field({ ...NUMBER, items: NUMBER }, 0) })),
            path: `${X0}/items`,
        },
        {
            name: "a nullable type array",
            schema: schema_with(box_with({ x0: field({ type: ["number", "null"] }, null) })),
            path: `${X0}/type`,
        },
        {
            name: "an unsupported type",
            schema: schema_with(box_with({ x0: field({ type: "object" }, {}) })),
            path: `${X0}/type`,
        },
        {
            name: "a direct buffer reference",
            schema: schema_with(box_with({ x0: field(ref("Buffer"), {}) })),
            path: `${X0}/$ref`,
        },
        {
            name: "an input array of scalars which may not be sent as a buffer",
            schema: schema_with(box_with({ x0: field(array_of(NUMBER), [1]) })),
            path: X0,
        },
        {
            name: "an input matrix which may not be sent as a buffer",
            schema: schema_with(box_with({ x0: field(array_of(array_of(NUMBER)), [[1]]) })),
            path: X0,
        },
        {
            name: "a scalar array without a minItems",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [{ type: "array", items: NUMBER }, ref("Buffer")] }, [1]) }),
            ),
            path: `${X0}/oneOf/0`,
        },
        {
            name: "a scalar array with another minItems",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [{ ...array_of(NUMBER), minItems: 2 }, ref("Buffer")] }, [1, 2]) }),
            ),
            path: `${X0}/oneOf/0`,
        },
        {
            name: "a row of a matrix without a minItems",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [array_of({ type: "array", items: NUMBER }), ref("Buffer")] }, [[1]]) }),
            ),
            path: `${X0}/oneOf/0/items`,
        },
        {
            name: "a minItems of a list of structs",
            schema: schema_with(configuration_with({ shapes: field(array_of(ref("Shape")), []) })),
            path: `${CONFIGURATION}/shapes/minItems`,
        },
        {
            name: "a minItems of a scalar",
            schema: schema_with(box_with({ x0: field({ ...NUMBER, minItems: 1 }, 0) })),
            path: `${X0}/minItems`,
        },
        {
            name: "a matrix of indices",
            schema: schema_with(box_with({ x0: field(matrix(ref("Index")), [[0]]) })),
            path: `${X0}/oneOf/0/items`,
        },
        {
            name: "a matrix of nullable scalars",
            schema: schema_with(box_with({ x0: field(matrix({ oneOf: [NUMBER, NULL] }), [[1]]) })),
            path: `${X0}/oneOf/0/items`,
        },
        {
            name: "an array of matrices",
            schema: schema_with(box_with({ x0: field(matrix(array_of(NUMBER)), [[[1]]]) })),
            path: `${X0}/oneOf/0/items`,
        },
        {
            name: "an array of arrays of structs",
            schema: schema_with(
                configuration_with({ shapes: field(array_of({ type: "array", items: ref("Shape") }), []) }),
            ),
            path: `${CONFIGURATION}/shapes/items`,
        },
        {
            name: "an array of nullable arrays",
            schema: schema_with(
                configuration_with({ shapes: field(array_of({ oneOf: [array_of(NUMBER), NULL] }), [null]) }),
            ),
            path: `${CONFIGURATION}/shapes/items`,
        },
        {
            name: "an empty default of a scalar array",
            schema: schema_with(box_with({ x0: field(BUFFERABLE, []) })),
            path: `${X0}/default`,
        },
        {
            name: "an empty matrix default",
            schema: schema_with(box_with({ x0: field(matrix(NUMBER), []) })),
            path: `${X0}/default`,
        },
        {
            name: "a matrix default with an empty row",
            schema: schema_with(box_with({ x0: field(matrix(NUMBER), [[]]) })),
            path: `${X0}/default/0`,
        },
        {
            name: "a matrix default whose row isn't an array",
            schema: schema_with(box_with({ x0: field(matrix(NUMBER), [1]) })),
            path: `${X0}/default/0`,
        },
        {
            name: "a ragged matrix default",
            schema: schema_with(box_with({ x0: field(matrix(NUMBER), [[1, 2], [3]]) })),
            path: `${X0}/default/1`,
        },
        {
            name: "a matrix default with an element of the wrong type",
            schema: schema_with(box_with({ x0: field(matrix(NUMBER), [[1], ["a"]]) })),
            path: `${X0}/default/1/0`,
        },
        {
            name: "a oneOf which isn't an array",
            schema: schema_with(box_with({ x0: field({ oneOf: {} }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf of a single type",
            schema: schema_with(box_with({ x0: field({ oneOf: [NUMBER] }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf of a choice of types",
            schema: schema_with(box_with({ x0: field({ oneOf: [NUMBER, STRING] }, 0) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a oneOf with two nulls",
            schema: schema_with(box_with({ x0: field(vector(NUMBER, NULL, NULL), null) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a buffer of an array of structs",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [{ type: "array", items: ref("Circle") }, ref("Buffer")] }, []) }),
            ),
            path: `${X0}/oneOf/0`,
        },
        {
            name: "numbers or strings whose first array isn't of numbers",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [array_of(STRING), array_of(NUMBER), ref("Buffer")] }, ["a"]) }),
            ),
            path: `${X0}/oneOf/0`,
        },
        {
            name: "numbers or strings whose second array isn't of strings",
            schema: schema_with(
                box_with({
                    x0: field({ oneOf: [array_of(NUMBER), array_of({ type: "integer" }), ref("Buffer")] }, [1]),
                }),
            ),
            path: `${X0}/oneOf/1`,
        },
        {
            name: "numbers or strings of two ranks",
            schema: schema_with(
                box_with({ x0: field({ oneOf: [array_of(NUMBER), array_of(array_of(STRING)), ref("Buffer")] }, [1]) }),
            ),
            path: `${X0}/oneOf/1`,
        },
        {
            name: "numbers or strings without a buffer",
            schema: schema_with(box_with({ x0: field({ oneOf: [array_of(NUMBER), array_of(STRING), NULL] }, null) })),
            path: `${X0}/oneOf`,
        },
        {
            name: "a default which mixes numbers and strings",
            schema: schema_with(box_with({ x0: field(numbers_or_strings(), [1, "a"]) })),
            path: `${X0}/default/1`,
        },
        {
            name: "a default of numbers or strings which starts with a boolean",
            schema: schema_with(box_with({ x0: field(numbers_or_strings(), [true]) })),
            path: `${X0}/default/0`,
        },
        {
            name: "a matrix default which mixes numbers and strings across rows",
            schema: schema_with(box_with({ x0: field(matrix_of_numbers_or_strings(), [["a"], [1]]) })),
            path: `${X0}/default/1/0`,
        },
        {
            name: "a matrix default of numbers or strings which starts with a null",
            schema: schema_with(box_with({ x0: field(matrix_of_numbers_or_strings(), [[null]]) })),
            path: `${X0}/default/0/0`,
        },
        {
            name: "a field without a description",
            schema: schema_with(box_with({ x0: { ...NUMBER, default: 0 } })),
            path: `${X0}/description`,
        },
        {
            name: "a reference to an unknown name",
            schema: schema_with(box_with({}, { description: "Like {Nothing}." })),
            path: `${BOX}/description`,
        },
        {
            name: "an enum without values",
            schema: schema_with({ Mode: { description: "A mode.", type: "string", enum: [] } }),
            path: "#/$defs/Mode",
        },
        {
            name: "a default of the wrong scalar type",
            schema: schema_with(box_with({ x0: field(NUMBER, "zero") })),
            path: `${X0}/default`,
        },
        {
            name: "a negative index default",
            schema: schema_with(box_with({ x0: field(vector(ref("Index")), [0, -1]) })),
            path: `${X0}/default/1`,
        },
        {
            name: "a default which isn't an enum value",
            schema: schema_with(configuration_with({ mode: field(ref("Mode"), "medium") })),
            path: `${CONFIGURATION}/mode/default`,
        },
        {
            name: "an array default which isn't an array",
            schema: schema_with(box_with({ x0: field(vector(STRING, NULL), "a") })),
            path: `${X0}/default`,
        },
        {
            name: "a struct default which isn't an object",
            schema: schema_with(configuration_with({ box: field(ref("Box"), 1) })),
            path: `${CONFIGURATION}/box/default`,
        },
        {
            name: "a union member default without its kind",
            schema: schema_with(configuration_with({ circle: field(ref("Circle"), {}) })),
            path: `${CONFIGURATION}/circle/default`,
        },
        {
            name: "a partial default with an unknown field",
            schema: schema_with(configuration_with({ box: field(ref("Box"), { x2: 1 }) })),
            path: `${CONFIGURATION}/box/default/x2`,
        },
        {
            name: "a union default of a struct outside the union",
            schema: schema_with(configuration_with({ shape: field(ref("Shape"), { kind: "Box" }) })),
            path: `${CONFIGURATION}/shape/default`,
        },
        {
            name: "a graph kind with other fields",
            schema: schema_with({ PointsGraph: struct({ data: field(ref("PointsGraphData"), {}) }) }),
            path: "#/$defs/PointsGraph/properties",
        },
        {
            name: "a definition name which isn't an identifier",
            schema: schema_with({ "my box": struct({}) }),
            path: "#/$defs/my box",
        },
        {
            name: "a property name which isn't an identifier",
            schema: schema_with(box_with({ $x: field(NUMBER, 0) })),
            path: `${BOX}/properties/$x`,
        },
        {
            name: "a definition of an unknown kind",
            schema: schema_with({ Name: { description: "A name.", type: "string" } }),
            path: "#/$defs/Name",
        },
        {
            name: "a kind in the default of a struct outside a union",
            schema: schema_with(configuration_with({ box: field(ref("Box"), { kind: "Box" }) })),
            path: `${CONFIGURATION}/box/default/kind`,
        },
        {
            name: "an enum with repeated values",
            schema: schema_with({ Mode: { description: "A mode.", type: "string", enum: ["fast", "fast"] } }),
            path: "#/$defs/Mode/enum",
        },
        {
            name: "a default which isn't a finite number",
            schema: schema_with(box_with({ x0: field(NUMBER, Number.NaN) })),
            path: `${X0}/default`,
        },
        {
            name: "a default holding something which isn't JSON",
            schema: schema_with(box_with({ x0: field(BUFFERABLE, [new Date(0)]) })),
            path: `${X0}/default/0`,
        },
        {
            name: "a default holding an object which isn't JSON",
            schema: schema_with(configuration_with({ box: field(ref("Box"), { x0: new Date(0) }) })),
            path: `${CONFIGURATION}/box/default/x0`,
        },
        {
            name: "a buffer alternative with another keyword",
            schema: schema_with(
                box_with({
                    x0: field(
                        {
                            oneOf: [
                                { type: "array", items: NUMBER },
                                { ...ref("Buffer"), title: "x" },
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
            schema: schema_with(
                box_with({ x0: field({ oneOf: [{ type: "array", items: NUMBER }, { $ref: 7 }] }, []) }),
            ),
            path: `${X0}/oneOf`,
        },
        {
            name: "a buffer alternative referencing another definition",
            schema: schema_with(box_with({ x0: field({ oneOf: [{ type: "array", items: NUMBER }, ref("Box")] }, []) })),
            path: `${X0}/oneOf`,
        },
    ];

    for (const { name, schema, path } of cases) {
        it(name, () => {
            assert.throws(
                () => load_schema(inputs_file(schema)),
                (error: unknown) =>
                    error instanceof SchemaError &&
                    error.path === `${INPUTS}${path}` &&
                    error.message.startsWith(`${INPUTS}${path}`),
            );
        });
    }
});
