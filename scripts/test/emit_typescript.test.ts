import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { typescript_keys, typescript_parts, typescript_types } from "../generator/emit_typescript.ts";
import { load_schema } from "../generator/load_schema.ts";
import {
    array_of,
    BUFFER,
    field,
    graph_kind,
    INDEX,
    inputs_file,
    INTEGER,
    type Json,
    matrix,
    member,
    NUMBER,
    real_model_with_views,
    real_views_with,
    ref,
    STRING,
    struct,
    TREE,
    union,
    vector,
} from "./schema_builders.ts";

// The TypeScript classes of the inputs schema with these definitions.
function typescript_of(definitions: Json): string {
    return typescript_types(
        load_schema(inputs_file(definitions)),
        "./schema_support.ts",
        "./wire.ts",
        "./views.ts",
        "./flip_axes.ts",
        "./graph_operations.ts",
    );
}

// The TypeScript keys of the inputs schema with these definitions.
function keys_of(definitions: Json): string {
    return typescript_keys(load_schema(inputs_file(definitions)), "../schema_support.ts", "../render/keys.ts");
}

// The TypeScript parts of the inputs schema with these definitions.
function parts_of(definitions: Json): string {
    return typescript_parts(load_schema(inputs_file(definitions)));
}

// A nullable type.
function nullable(type: Json): Json {
    return { oneOf: [type, { type: "null" }] };
}
describe("typescript_types, typescript_keys and typescript_parts emit", () => {
    const definitions = {
        Index: INDEX,
        Buffer: BUFFER,
        Grids: struct({
            counts: field(matrix(INTEGER), [[1]]),
            flags: field(matrix({ type: "boolean" }), [[true]]),
        }),
        Mark: union("Dot", "Ring"),
        Dot: member("Dot", { at: field(vector(ref("Index")), [0]) }),
        Ring: member("Ring", { names: field(array_of(nullable(STRING)), ["a"]) }),
        Coloring: union("Stops", "Steps"),
        Stops: member("Stops", {
            values: field(vector(NUMBER), [0]),
            colors: field(array_of(nullable(STRING)), [null]),
        }),
        Steps: member("Steps", { keys: field(vector(STRING), ["a"]), ranks: field(vector(ref("Index")), [0]) }),
        Point: struct({ x: field(NUMBER, 0) }),
        Holder: struct({
            marks: field({ type: "array", items: nullable(ref("Mark")) }, []),
            points: field({ type: "array", items: nullable(ref("Point")) }, []),
            coloring: field(ref("Coloring"), { kind: "Stops" }),
        }),
    };
    const typescript = typescript_of(definitions);
    const keys = keys_of(definitions);

    it("the default base path of each graph kind and the file suffixes, if the schema has graph kinds", () => {
        const graphs = typescript_of({
            ...graph_kind("Points"),
            ...graph_kind("SeriesBars"),
            Data: union("PointsGraphData", "SeriesBarsGraphData"),
            Configuration: union("PointsGraphConfiguration", "SeriesBarsGraphConfiguration"),
        });
        const type = 'Readonly<Record<"PointsGraph" | "SeriesBarsGraph", string>>';
        const entries = '    PointsGraph: "points",\n    SeriesBarsGraph: "series_bars",';
        assert.ok(graphs.includes(`\nexport const DEFAULT_BASE_PATHS: ${type} = {\n${entries}\n};\n`));
        assert.doesNotMatch(typescript, /DEFAULT_BASE_PATHS/);
        const suffixes_type =
            'Readonly<Record<"PngFormat" | "SvgFormat" | "PdfFormat" | "HtmlFormat" | "StandaloneHtmlFormat", string>>';
        const suffixes = [
            '    PngFormat: ".png",',
            '    SvgFormat: ".svg",',
            '    PdfFormat: ".pdf",',
            '    HtmlFormat: ".html",',
            '    StandaloneHtmlFormat: ".standalone.html",',
        ].join("\n");
        assert.ok(graphs.includes(`\nexport const FILE_SUFFIXES: ${suffixes_type} = {\n${suffixes}\n};\n`));
        assert.doesNotMatch(typescript, /FILE_SUFFIXES/);
    });

    it("the builder of each graph kind, of the fields of its data and its configuration", () => {
        const graphs = typescript_of({
            ...graph_kind("Points"),
            ...graph_kind("SeriesBars"),
            Data: union("PointsGraphData", "SeriesBarsGraphData"),
            Configuration: union("PointsGraphConfiguration", "SeriesBarsGraphConfiguration"),
        });
        for (const [name, graph] of [
            ["points_graph", "PointsGraph"],
            ["series_bars_graph", "SeriesBarsGraph"],
        ] as const) {
            const builder = [
                `export function ${name}(`,
                `    options: ${graph}DataOptions & Pick<${graph}Options, "configuration"> = {},`,
                `): ${graph} {`,
                "    const { configuration, ...data } = options;",
                `    return new ${graph}({`,
                `        data: new ${graph}Data(data),`,
                "        ...(configuration === undefined ? {} : { configuration }),",
                "    });",
                "}",
            ].join("\n");
            assert.ok(graphs.includes(builder), `${name} is missing`);
        }
        assert.doesNotMatch(typescript, /^export function \w+_graph\(/m);
    });

    it("the flips, the clone, the wire message and the drawing methods of each graph class, and their imports", () => {
        const graphs = typescript_of({
            ...graph_kind("Points"),
            Data: union("PointsGraphData"),
            Configuration: union("PointsGraphConfiguration"),
        });
        assert.match(graphs, /^import \{ flip_graph_axes_in_place \} from "\.\/flip_axes\.ts";$/m);
        assert.match(
            graphs,
            new RegExp(
                [
                    String.raw`^import \{ type CompileOptions, type Drawing, graph_operations, type GraphFigure,`,
                    String.raw` type RenderOptions, type SaveOptions, type ShownGraph, type ShowOptions \}`,
                    String.raw` from "\.\/graph_operations\.ts";$`,
                ].join(""),
                "m",
            ),
        );
        assert.match(graphs, /flip_axes\(\): this \{\s*return flip_graph_axes_in_place\(clone_sharing_data\(this\)\);/);
        assert.match(graphs, /flip_axes_in_place\(\): this \{\s*return flip_graph_axes_in_place\(this\);/);
        assert.match(graphs, /clone_sharing_data\(\): this \{\s*return clone_sharing_data\(this\);/);
        assert.match(graphs, /to_wire\(\): Wire \{\s*return to_wire\(this, \{ name: "graph" \}\);/);
        assert.match(
            graphs,
            /compile\(options: CompileOptions = \{\}\): Promise<GraphFigure> \{\s*return graph_operations\(\)/,
        );
        assert.match(graphs, /return graph_operations\(\)\.compile\(this, options\);/);
        assert.match(
            graphs,
            new RegExp(
                [
                    String.raw`render\(options: RenderOptions\): Promise<Drawing> \{`,
                    String.raw`\s*return graph_operations\(\)\.render\(this, options\);`,
                ].join(""),
            ),
        );
        assert.match(
            graphs,
            new RegExp(
                [
                    String.raw`show\(element: HTMLElement, options: ShowOptions = \{\}\): Promise<ShownGraph> \{`,
                    String.raw`\s*return graph_operations\(\)\.show\(this, element, options\);`,
                ].join(""),
            ),
        );
        assert.match(
            graphs,
            new RegExp(
                [
                    String.raw`save\(options: SaveOptions = \{\}\): Promise<void> \{`,
                    String.raw`\s*return graph_operations\(\)\.save\(this, options\);`,
                ].join(""),
            ),
        );
        assert.equal(graphs.match(/\n {4}flip_axes\(\): /g)?.length, 1);
        assert.doesNotMatch(typescript, /flip_axes|graph_operations/);
    });

    it("matrices of integers and of booleans", () => {
        assert.match(typescript, /#counts: Matrix<IntegerArray>;/);
        assert.match(typescript, /to_integer_matrix\(/);
        assert.match(typescript, /#flags: Matrix<boolean\[\]>;/);
        assert.match(typescript, /set flags\(value: Matrix<boolean\[\]> \| readonly \(readonly boolean\[\]\)\[\]\)/);
        assert.match(typescript, /walk_matrix\(this\.#flags, `\$\{path\}\.flags`, to_boolean_matrix\)/);
    });

    it("arrays of nullable unions and of nullable structs", () => {
        assert.match(typescript, /set marks\(value: readonly \(MarkInput \| null\)\[\]\)/);
        assert.match(typescript, /set points\(value: readonly \(PointInput \| null\)\[\]\)/);
        assert.match(typescript, /check_maybe\(value_1, path_1, \(value_2, path_2\) => to_struct\(value_2/);
        assert.match(typescript, /export type PointInput = Point \| readonly \[x: number\] \| PointOptions;/);
    });

    it("the shorthands of indices and of nullable elements", () => {
        assert.match(typescript, /elements: \["integer"\]/);
        assert.match(typescript, /elements: \["string", "missing"\]/);
        assert.match(typescript, /export type MarkInput = Mark \| NumbersInput \| \(string \| null\)\[\];/);
    });

    it("a map and pairs of nullable values and of indices", () => {
        assert.match(typescript, /readonly \(readonly \[number, string \| null\]\)\[\]/);
        assert.match(typescript, /ReadonlyMap<string, number>/);
    });

    it("the keys of arrays of nullable unions, of nullable structs and of nullable strings", () => {
        assert.match(
            keys,
            new RegExp(
                [
                    String.raw`builder\.list\(value\.marks\.length\);`,
                    String.raw`for \(const value_1 of value\.marks\) \{`,
                    String.raw`if \(value_1 === null\) \{`,
                    String.raw`builder\.struct\(null\);`,
                    String.raw`\} else \{`,
                    String.raw`write_key\(value_1, builder\);`,
                ].join(String.raw`\s*`),
            ),
        );
        assert.match(keys, /for \(const value_1 of value\.points\) \{\s*if \(value_1 === null\) \{/);
        assert.match(keys, /write_point_key\(value_1, builder\);/);
        assert.match(keys, /builder\.list\(value\.names\.length\);\s*for \(const value_1 of value\.names\) \{/);
        assert.match(keys, /builder\.string\(value_1\);/);
        assert.match(keys, /builder\.array\(value\.keys\);/);
        assert.match(keys, /builder\.matrix\(value\.flags\);/);
        assert.doesNotMatch(typescript, /write_key/);
    });

    it("the imports of the keys: the key builder, the classes, and only the types of the tree and of the types", () => {
        assert.match(keys, /^import type \{ KeyBuilder \} from "\.\.\/render\/keys\.ts";$/m);
        assert.match(keys, /^import \{ type_error \} from "\.\.\/schema_support\.ts";$/m);
        const with_tree = keys_of({
            ...definitions,
            Tree: TREE,
            Box: struct({ tree: field(nullable(ref("Tree")), null) }),
        });
        assert.match(
            with_tree,
            /^import \{[^}]*\bBox,[^}]*type SchemaTypes,[^}]*type Tree\b[^}]*\} from "\.\/types\.ts";$/m,
        );
        assert.match(with_tree, /function write_tree_key\(value: Tree, builder: KeyBuilder\): void \{/);
    });

    it("the parts of arrays of nullable unions and of nullable structs, and of a union, but not of the tree", () => {
        const parts = parts_of({
            ...definitions,
            Tree: TREE,
            Box: struct({ tree: field(nullable(ref("Tree")), null) }),
        });
        assert.match(parts, /^import \{[^}]*\bBox,[^}]*\bHolder,[^}]*\} from "\.\/types\.ts";$/m);
        assert.match(
            parts,
            new RegExp(
                [
                    String.raw`function holder_parts\(value: Holder\): object\[\] \{`,
                    String.raw`const parts: object\[\] = \[\];`,
                    String.raw`for \(const value_1 of value\.marks\) \{`,
                    String.raw`if \(value_1 !== null\) \{`,
                    String.raw`parts\.push\(value_1\);`,
                    String.raw`\}`,
                    String.raw`\}`,
                    String.raw`for \(const value_1 of value\.points\) \{`,
                    String.raw`if \(value_1 !== null\) \{`,
                    String.raw`parts\.push\(value_1\);`,
                    String.raw`\}`,
                    String.raw`\}`,
                    String.raw`parts\.push\(value\.coloring\);`,
                    String.raw`return parts;`,
                ].join(String.raw`\s*`),
            ),
        );
        assert.match(parts, /if \(value instanceof Holder\) \{\s*return holder_parts\(value\);/);
        assert.doesNotMatch(parts, /function (box|ring|point)_parts/);
        assert.match(parts, /\|\| value instanceof Box\) \{\s*return \[\];\s*\}\s*return null;/);
    });

    it("the wire form, the keys and the parts of a schema of only enums", () => {
        const enums_definitions = { Mode: { description: "A mode.", type: "string", enum: ["fast", "slow"] } };
        const enums = typescript_of(enums_definitions);
        assert.match(enums, /^import \{ type_error \} from "\.\/schema_support\.ts";$/m);
        assert.match(enums, /export function to_wire\(/);
        assert.doesNotMatch(enums, /export type Index/);
        assert.match(
            keys_of(enums_definitions),
            /export function write_key\(value: SchemaTypes\[keyof SchemaTypes\], _builder: KeyBuilder\)/,
        );
        const parts = parts_of(enums_definitions);
        assert.match(parts, /export function struct_parts\(_value: unknown\): object\[\] \| null \{\s*return null;/);
        assert.doesNotMatch(parts, /import/);
    });

    it("the key of a struct without fields", () => {
        const empty = keys_of({ Box: struct({}) });
        assert.match(empty, /function write_box_key\(_value: Box, builder: KeyBuilder\): void \{\s*builder\.struct/);
    });

    it("an output matrix which can't be sent as a buffer", () => {
        const outputs = {
            name: "somegraphs.outputs.schema.json",
            schema: {
                $schema: "https://json-schema.org/draft/2020-12/schema",
                version: "1.0",
                $defs: {
                    Grid: struct(
                        { cells: { description: "The cells.", ...array_of(array_of(NUMBER)) } },
                        { required: ["cells"] },
                    ),
                },
            },
        };
        assert.throws(
            () =>
                typescript_types(
                    load_schema(inputs_file({ Buffer: BUFFER }), outputs),
                    "./a.ts",
                    "./b.ts",
                    "./c.ts",
                    "./d.ts",
                    "./e.ts",
                ),
            /a matrix which can't be sent as a buffer/,
        );
    });

    const cases = [
        {
            name: "a definition with the name of the module's own",
            definitions: { Matrix: struct({}) },
            message: /the definition Matrix has the name of the module's own/,
        },
        {
            name: "a definition with the name of the options of a struct",
            definitions: { Box: struct({}), BoxOptions: struct({}) },
            message: /the definition BoxOptions has the name of a type of Box/,
        },
        {
            name: "a definition with the name of the input of a union",
            definitions: { Shape: union("Circle"), Circle: member("Circle"), ShapeInput: struct({}) },
            message: /the definition ShapeInput has the name of a type of Shape/,
        },
        {
            name: "a field with the name of a member of every class",
            definitions: { Box: struct({ check: field(NUMBER, 0) }) },
            message: /the field Box\.check has the name of a member of every class/,
        },
        {
            name: "an array of nullable numbers",
            definitions: { Box: struct({ xs: field(array_of(nullable(NUMBER)), [null]) }) },
            message: /an array of nullable numbers, integers or indices/,
        },
        {
            name: "a tree default which isn't null",
            definitions: {
                Index: INDEX,
                Tree: TREE,
                Box: struct({
                    tree: field(ref("Tree"), {
                        lefts: [],
                        rights: [],
                        heights: [],
                        sizes: [],
                        order: [0],
                        linkage: "ward",
                    }),
                }),
            },
            message: /a tree default must be null/,
        },
    ];
    for (const { name, definitions, message } of cases) {
        it(name, () => {
            assert.throws(() => typescript_of(definitions), message);
        });
    }
});

describe("typescript_types of views", () => {
    // The TypeScript classes of the real schema files, with a changed copy of the real views file.
    function typescript_with_views(change: Parameters<typeof real_views_with>[0]): string {
        const model = real_model_with_views(real_views_with(change));
        return typescript_types(
            model,
            "./schema_support.ts",
            "./wire.ts",
            "./views.ts",
            "./flip_axes.ts",
            "./graph_operations.ts",
        );
    }

    it("imports the views module only for views", () => {
        const typescript = typescript_with_views(() => {
            // The real views.
        });
        assert.match(typescript, /^import \{[^}]*\bPartFields\b[^}]*\} from "\.\/views\.ts";$/m);
        assert.doesNotMatch(typescript_of({ Box: struct({}) }), /views\.ts/);
    });

    it("the add_hovers method of the data of the entities of a vector and of the cells of a matrix", () => {
        const typescript = typescript_with_views(() => {
            // The real views.
        });
        assert.match(
            typescript,
            new RegExp(
                [
                    String.raw`export class VectorEntitiesData \{[^]*?`,
                    String.raw`add_hovers\(hovers: readonly string\[\], options: AddHoversOptions = \{\}\): void \{`,
                    String.raw`\s*graph_operations\(\)\.add_hovers\(this, hovers, options\);`,
                ].join(""),
            ),
        );
        assert.match(
            typescript,
            new RegExp(
                [
                    String.raw`export class MatrixEntitiesData \{[^]*?add_hovers\(`,
                    String.raw`hovers: Matrix<string\[\]> \| readonly \(readonly string\[\]\)\[\], `,
                    String.raw`options: AddHoversOptions = \{\}\): void \{`,
                    String.raw`\s*graph_operations\(\)\.add_hovers\(this, hovers, options\);`,
                ].join(""),
            ),
        );
        assert.equal(typescript.match(/\n {4}add_hovers\(/g)?.length, 2);
    });

    const cases: { name: string; change: Parameters<typeof real_views_with>[0]; message: RegExp }[] = [
        {
            name: "a view method with the name of a member of its graph",
            change: (views) => {
                (views.PointsGraph as Json).check = {
                    view: "arrangement",
                    arrangement: "data.points",
                    doc: "A clash.",
                };
            },
            message: /the view PointsGraph\.check has the method check, which PointsGraph already has/,
        },
        {
            name: "a view method with the name of a member of every graph",
            change: (views) => {
                (views.PointsGraph as Json).flip_axes = {
                    view: "arrangement",
                    arrangement: "data.points",
                    doc: "A clash.",
                };
            },
            message: /the view PointsGraph\.flip_axes has the method flip_axes, which PointsGraph already has/,
        },
        {
            name: "a side view which isn't the rows or the columns",
            change: (views) => {
                (views.HeatmapGraph?.rows_side as Json).configuration = "configuration.columns";
            },
            message: /the side view HeatmapGraph\.rows_side isn't the rows or the columns of a heatmap/,
        },
        {
            name: "a role of a part which isn't an axis role",
            change: (views) => {
                const roles = (views.LinesGraph?.lines as Json).roles as Record<string, Json>;
                (roles.x as Json).view = "colors";
            },
            message: /the role LinesGraph\.lines\.x isn't an axis role named x, y, values/,
        },
        {
            name: "parts with the class of other parts",
            change: (views) => {
                (views.LinesGraph?.lines as Json).part = "series";
            },
            message: /the class SeriesPartFields of the parts of SeriesBarsGraph\.series has the name of another type/,
        },
    ];
    for (const { name, change, message } of cases) {
        it(`rejects ${name}`, () => {
            assert.throws(() => typescript_with_views(change), message);
        });
    }
});
