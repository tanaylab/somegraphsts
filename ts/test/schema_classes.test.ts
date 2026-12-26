import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    AutomaticColors,
    Box,
    type BoxOptions,
    CategoricalPalette,
    Circle,
    ContinuousPalette,
    Drawn,
    Edge,
    Failed,
    HoverTexts,
    HoverValues,
    LogFormat,
    MatrixHoverTexts,
    NamedPalette,
    NumberFormat,
    PercentFormat,
    Placement,
    Point,
    points_graph,
    PointsGraph,
    PointsGraphConfiguration,
    PointsGraphData,
    Size,
    type SizeOptions,
    SizesConfiguration,
    Square,
    to_wire,
    Tree,
    Triangle,
} from "../../scripts/test/golden/typescript/types.ts";
import { Matrix } from "../src/schema_support.ts";

// A tree of 3 leaves: leaves 0 and 1 merge first, then leaf 2 and their merge.
function three_leaves(): Tree {
    return new Tree({
        lefts: [0, 2],
        rights: [1, 3],
        heights: [1, 2],
        sizes: [2, 3],
        order: [2, 0, 1],
        linkage: "ward",
    });
}

// A plain object, which JavaScript code may give where a struct is expected.
const NOT_A_STRUCT: unknown = {};

// Set a field around its type, as JavaScript code may.
function set_around(value: object, name: string, field_value: unknown): void {
    (value as Record<string, unknown>)[name] = field_value;
}

describe("the generated classes", () => {
    it("fill the defaults", () => {
        const data = new PointsGraphData();
        assert.equal(data.kind, "PointsGraphData");
        assert.deepEqual(data.xs, new Int32Array([0, 1]));
        assert.deepEqual(data.counts, new Int32Array([1, 1]));
        assert.deepEqual(data.order, new Int32Array([0, 1]));
        assert.deepEqual(data.matrix, new Matrix({ values: new Float32Array([1, 2.5]), rows: 1, columns: 2 }));
        assert.deepEqual(data.styles, ["SolidLine"]);
        assert.equal(data.mask, null);
        assert.deepEqual(data.lines, []);
        const configuration = new PointsGraphConfiguration();
        assert.equal(configuration.mode, "fast");
        assert.ok(configuration.shape instanceof Square);
        assert.ok(configuration.palette instanceof AutomaticColors);
        assert.deepEqual([configuration.box.x0, configuration.box.x1], [0, 5]);
        assert.deepEqual([configuration.size.width, configuration.size.height], [400, 300]);
        assert.deepEqual([configuration.borders.sizes.smallest, configuration.borders.sizes.span], [2, 8]);
        assert.equal(configuration.borders.outline_width, 1);
        assert.equal(configuration.title, 'Points of "$x"');
        assert.ok(configuration.hover_format instanceof NumberFormat);
        assert.notEqual(new PointsGraphConfiguration().box, configuration.box);
    });

    it("take their fields, with their shorthands", () => {
        const configuration = new PointsGraphConfiguration({ palette: "Viridis", box: [1, 2], shape: 3, width: null });
        assert.ok(configuration.palette instanceof NamedPalette);
        assert.equal(configuration.palette.name, "Viridis");
        assert.deepEqual([configuration.box.x0, configuration.box.x1], [1, 2]);
        assert.ok(configuration.shape instanceof Circle);
        assert.equal(configuration.shape.radius, 3);
        assert.equal(configuration.width, null);
        assert.equal(new Triangle().kind, "Triangle");
        assert.equal(new Circle({ radius: 2 }).radius, 2);
    });

    it("fail on a missing required field", () => {
        assert.throws(() => new Size({ width: 1 } as SizeOptions), {
            name: "InvalidGraphError",
            message: "Size.height: expected an integer, got undefined: undefined",
        });
        assert.equal(new Size({ width: 1, height: 2 }).height, 2);
    });

    it("build a graph by its builder, of the fields of its data and its configuration", () => {
        const configuration = new PointsGraphConfiguration({});
        assert.deepEqual(
            to_wire(points_graph({ xs: [1, 2], counts: [3, 4], configuration })),
            to_wire(new PointsGraph({ data: new PointsGraphData({ xs: [1, 2], counts: [3, 4] }), configuration })),
        );
        assert.deepEqual(to_wire(points_graph()), to_wire(new PointsGraph()));
        assert.throws(() => points_graph({ ys: [1] } as never), {
            name: "InvalidGraphError",
            message: "PointsGraphData: unknown field: ys",
        });
    });

    it("print a graph as its kind and a hint to show it", () => {
        assert.equal(String(new PointsGraph()), "PointsGraph (use .show() to show the graph)");
        assert.equal(points_graph().toString(), "PointsGraph (use .show() to show the graph)");
    });

    it("fail on an unknown field, or on options which aren't an object", () => {
        assert.throws(() => new Box({ x2: 1 } as BoxOptions), {
            name: "InvalidGraphError",
            message: "Box: unknown field: x2",
        });
        assert.throws(
            () => new Circle({ kind: "Circle" } as object),
            /^InvalidGraphError: Circle: unknown field: kind$/,
        );
        assert.throws(() => new Box(3 as unknown as BoxOptions), {
            name: "InvalidGraphError",
            message: "Box: expected an object of fields, got number: 3",
        });
        assert.throws(
            () => new Box(null as unknown as BoxOptions),
            /Box: expected an object of fields, got null: null/,
        );
        assert.throws(() => new Box([] as unknown as BoxOptions), /Box: expected an object of fields, got Array: \[\]/);
    });

    it("check numbers, integers and indices when they are set", () => {
        const box = new Box();
        box.x0 = Infinity;
        assert.equal(box.x0, Infinity);
        assert.throws(() => (box.x0 = 1e40), {
            name: "InvalidGraphError",
            message: "Box.x0: expected a number which fits in a float32, got number: 1e+40",
        });
        assert.throws(
            () => {
                set_around(box, "x0", "1");
            },
            {
                name: "InvalidGraphError",
                message: 'Box.x0: expected a number, got string: "1"',
            },
        );
        const size = new Size({ width: 1, height: 2 });
        assert.throws(() => (size.width = 2.5), {
            name: "InvalidGraphError",
            message: /Size.width: expected an integer,/,
        });
        assert.throws(() => (size.width = 2 ** 31), /Size.width: expected an integer which fits in an int32/);
        assert.throws(() => new Edge({ source: -1, target: 0 }), {
            name: "InvalidGraphError",
            message: "Edge.source: expected a (0-based) index, got number: -1",
        });
        const data = new PointsGraphData({ highlighted: 1 });
        assert.equal(data.highlighted, 1);
        assert.throws(() => {
            set_around(data, "highlighted", "a");
        }, /PointsGraphData.highlighted: expected a \(0-based\)/);
    });

    it("convert a struct from an array of its fields", () => {
        const configuration = new PointsGraphConfiguration();
        configuration.box = [1, 2];
        assert.deepEqual([configuration.box.x0, configuration.box.x1], [1, 2]);
        configuration.borders = [[1, 2, null], 3];
        assert.deepEqual([configuration.borders.sizes.smallest, configuration.borders.outline_width], [1, 3]);
        const box = new Box();
        configuration.box = box;
        assert.equal(configuration.box, box);
        assert.throws(
            () => {
                set_around(configuration, "box", [1]);
            },
            {
                name: "InvalidGraphError",
                message:
                    "PointsGraphConfiguration.box: expected a Box (or an array of its 2 fields, or an object of " +
                    "them), got Array: [1]",
            },
        );
        const data = new PointsGraphData({ selection: [0, 1] });
        assert.deepEqual([data.selection?.x0, data.selection?.x1], [0, 1]);
        data.selection = null;
        assert.equal(data.selection, null);
    });

    it("convert a struct from an object of its fields", () => {
        const configuration = new PointsGraphConfiguration({ box: { x1: 3 }, borders: { sizes: { span: 4 } } });
        assert.ok(configuration.box instanceof Box);
        assert.deepEqual([configuration.box.x0, configuration.box.x1], [0, 3]);
        assert.deepEqual([configuration.borders.sizes.smallest, configuration.borders.sizes.span], [6, 4]);
        const data = new PointsGraphData({ polygon: [{ x: 1, y: 2 }, new Point({ x: 3, y: 4 })] });
        assert.ok(data.polygon?.[0] instanceof Point);
        assert.deepEqual(
            data.polygon.map((point) => [point.x, point.y]),
            [
                [1, 2],
                [3, 4],
            ],
        );
        data.edges = [{ source: 0, target: 1 }];
        assert.equal(data.edges?.[0]?.target, 1);
        assert.throws(
            () => {
                configuration.box = { x2: 1 } as BoxOptions;
            },
            { name: "InvalidGraphError", message: "Box: unknown field: x2" },
        );
        assert.throws(
            () => {
                data.polygon = [{ x: 1, y: 2 }, { x: "a" } as unknown as Point];
            },
            { name: "InvalidGraphError", message: 'Point.x: expected a number, got string: "a"' },
        );
        configuration.palette = { a: "red" };
        assert.ok(configuration.palette instanceof CategoricalPalette);
        assert.deepEqual(configuration.palette.keys, ["a"]);
    });

    it("convert the shorthands of a union", () => {
        const configuration = new PointsGraphConfiguration();
        configuration.palette = new Map([
            ["a", "red"],
            ["b", "blue"],
        ]);
        assert.ok(configuration.palette instanceof CategoricalPalette);
        assert.deepEqual(configuration.palette.keys, ["a", "b"]);
        configuration.palette = { b: "blue", a: "red" };
        assert.ok(configuration.palette instanceof CategoricalPalette);
        assert.deepEqual(configuration.palette.keys, ["b", "a"]);
        configuration.palette = { b: "x", "2": "y", "1": "z" };
        assert.ok(configuration.palette instanceof CategoricalPalette);
        assert.deepEqual(configuration.palette.keys, ["1", "2", "b"]);
        configuration.palette = [
            [0, "white"],
            [1, "red"],
        ];
        assert.ok(configuration.palette instanceof ContinuousPalette);
        assert.deepEqual(configuration.palette.values, new Int32Array([0, 1]));
        assert.deepEqual(configuration.palette.colors, ["white", "red"]);
        configuration.palette = new AutomaticColors();
        assert.ok(configuration.palette instanceof AutomaticColors);
        assert.throws(
            () => {
                set_around(configuration, "palette", 3);
            },
            {
                name: "InvalidGraphError",
                message:
                    "PointsGraphConfiguration.palette: expected a Palette (or one of its shorthands), got number: 3",
            },
        );
        assert.throws(() => {
            set_around(configuration, "palette", [[0]]);
        }, /expected a Palette \(or one of its short/);
        assert.throws(
            () => {
                set_around(configuration, "palette", new Map([[1, "red"]]));
            },
            {
                name: "InvalidGraphError",
                message: "CategoricalPalette.keys[0]: expected a string, got number: 1",
            },
        );
        configuration.hover_format = new LogFormat({ format: new PercentFormat() });
        assert.throws(() => {
            set_around(configuration, "hover_format", "x");
        }, /expected a HoverFormat \(or one of/);
    });

    it("convert arrays of unions", () => {
        const data = new PointsGraphData();
        data.hover_lines = [["a", "b"], new HoverValues({ values: [1, 2] })];
        const [texts, values] = data.hover_lines;
        assert.ok(texts instanceof HoverTexts);
        assert.deepEqual(texts.texts, ["a", "b"]);
        assert.ok(values instanceof HoverValues);
        data.matrix_hover_lines = [[["a"]], Matrix.from_rows([["b"]])];
        const [rows, matrix] = data.matrix_hover_lines;
        assert.ok(rows instanceof MatrixHoverTexts);
        assert.deepEqual(rows.texts.values, ["a"]);
        assert.ok(matrix instanceof MatrixHoverTexts);
        assert.deepEqual(matrix.texts.values, ["b"]);
        assert.throws(
            () => {
                set_around(data, "hover_lines", [3]);
            },
            {
                name: "InvalidGraphError",
                message:
                    "PointsGraphData.hover_lines[0]: expected a HoverLine (or one of its shorthands), got number: 3",
            },
        );
    });

    it("keep the typed arrays a field holds, and convert other arrays", () => {
        const data = new PointsGraphData();
        const xs = new Float64Array([1, 2]);
        data.xs = xs;
        assert.equal(data.xs, xs);
        data.xs = [1, 2];
        assert.deepEqual(data.xs, new Int32Array([1, 2]));
        data.xs = [1, 2 ** 31];
        assert.deepEqual(data.xs, new Float32Array([1, 2 ** 31]));
        data.xs = [1, 2.5];
        assert.deepEqual(data.xs, new Float32Array([1, 2.5]));
        data.xs = new BigInt64Array([1n, -2n]);
        assert.deepEqual(data.xs, new Int32Array([1, -2]));
        data.xs = new BigInt64Array([1n, 2n ** 31n]);
        assert.deepEqual(data.xs, new Float64Array([1, 2 ** 31]));
        assert.throws(() => (data.xs = new BigInt64Array([2n ** 60n])), {
            name: "InvalidGraphError",
            message:
                "PointsGraphData.xs[0]: expected an integer which fits exactly in a float64, got bigint: " +
                "1152921504606846976n",
        });
        assert.throws(() => {
            set_around(data, "xs", 3);
        }, /PointsGraphData.xs: expected an array of numbers, got number/);
        assert.throws(
            () => (data.xs = [1, 1e40]),
            /PointsGraphData.xs\[1\]: expected a number which fits in a float32/,
        );
        const counts = new Int8Array([1, 2]);
        data.counts = counts;
        assert.equal(data.counts, counts);
        const integers = new Float64Array([1, 2]);
        data.counts = integers;
        assert.equal(data.counts, integers);
        assert.throws(() => (data.counts = new Float64Array([1.5])), {
            name: "InvalidGraphError",
            message: "PointsGraphData.counts[0]: expected an integer, got number: 1.5",
        });
        data.counts = new BigUint64Array([3n]);
        assert.deepEqual(data.counts, new Int32Array([3]));
        assert.throws(
            () => (data.counts = new BigInt64Array([2n ** 40n])),
            /expected an integer which fits in an int32/,
        );
        assert.throws(() => (data.counts = [2 ** 31]), /counts\[0\]: expected an integer which fits in an int32/);
        assert.throws(
            () => (data.counts = ["1"] as unknown as number[]),
            /counts\[0\]: expected an integer, got string/,
        );
        assert.throws(() => (data.order = new Int32Array([0, -1])), {
            name: "InvalidGraphError",
            message: "PointsGraphData.order[1]: expected a (0-based) index, got number: -1",
        });
        assert.throws(() => (data.order = new BigInt64Array([-1n])), /order\[0\]: expected a \(0-based\) index/);
        assert.throws(() => (data.order = new BigInt64Array([2n ** 40n])), /expected an index which fits in an int32/);
        assert.throws(() => (data.order = [-1]), /order\[0\]: expected a \(0-based\) index, got number: -1/);
        assert.throws(() => {
            set_around(data, "order", "0");
        }, /order: expected an array of \(0-based\) indices/);
        assert.throws(() => {
            set_around(data, "counts", "1");
        }, /counts: expected an array of integers, got string/);
    });

    it("keep strings or convert numbers in a field of numbers or strings", () => {
        const data = new PointsGraphData();
        const hovers = ["a", "b"];
        data.hovers = hovers;
        assert.equal(data.hovers, hovers);
        data.hovers = [1, 2];
        assert.deepEqual(data.hovers, new Int32Array([1, 2]));
        assert.throws(() => (data.hovers = ["a", 1] as string[]), {
            name: "InvalidGraphError",
            message: "PointsGraphData.hovers[1]: expected a string, got number: 1",
        });
    });

    it("convert matrices", () => {
        const data = new PointsGraphData();
        data.matrix = [
            [1, 2],
            [3, 4],
        ];
        assert.deepEqual(data.matrix, new Matrix({ values: new Int32Array([1, 2, 3, 4]), rows: 2, columns: 2 }));
        const columns = Matrix.from_columns([
            [1, 2],
            [3, 4],
        ]);
        data.matrix = columns;
        assert.equal(data.matrix, columns);
        const values = [1, 1e40, 3, 4] as unknown as Float32Array;
        assert.throws(() => (data.matrix = new Matrix({ values, rows: 2, columns: 2, layout: "column_major" })), {
            name: "InvalidGraphError",
            message: "PointsGraphData.matrix[1, 0]: expected a number which fits in a float32, got number: 1e+40",
        });
        assert.throws(() => (data.matrix = [[1, 2], [3]]), {
            name: "InvalidGraphError",
            message: "PointsGraphData.matrix[1]: expected an array of 2 elements, got Array: [3]",
        });
        assert.throws(() => {
            set_around(data, "matrix", 3);
        }, /matrix: expected a Matrix of numbers \(or an array of rows\)/);
        data.marks = [["a", "b"]];
        assert.deepEqual(data.marks?.values, ["a", "b"]);
        data.cell_hovers = [["a"], ["b"]];
        assert.deepEqual(data.cell_hovers?.values, ["a", "b"]);
        data.cell_hovers = [[1], [2]];
        assert.deepEqual(data.cell_hovers?.values, new Int32Array([1, 2]));
    });

    it("check what JavaScript code put in a plain field, or in an array in place", () => {
        const graph = new PointsGraph();
        graph.check("graph");
        set_around(graph.data, "names", [1]);
        assert.throws(
            () => {
                graph.check("graph");
            },
            {
                name: "InvalidGraphError",
                message: "graph.data.names[0]: expected a string, got number: 1",
            },
        );
        const data = new PointsGraphData();
        (data.hover_lines as unknown[]).push(["a"]);
        assert.throws(
            () => {
                data.check();
            },
            {
                name: "InvalidGraphError",
                message: 'value.hover_lines[0]: expected a HoverLine, got Array: ["a"]',
            },
        );
        const counts = new Float64Array([1]);
        const other = new PointsGraphData({ counts });
        counts[0] = 1.5;
        assert.throws(() => {
            other.check();
        }, /value.counts\[0\]: expected an integer, got number: 1.5/);
        const matrix = new PointsGraphData();
        set_around(matrix.matrix, "values", [1, 2]);
        assert.throws(
            () => {
                matrix.check();
            },
            {
                name: "InvalidGraphError",
                message: "value.matrix: expected a Matrix whose values the field holds, got Matrix: 1 x 2",
            },
        );
        const polygon = new PointsGraphData({ polygon: [new Point({ x: 1, y: 2 })] });
        polygon.check();
        (polygon.polygon as unknown[]).push({ x: 1 });
        assert.throws(() => {
            polygon.check();
        }, /value.polygon\[1\]: expected a Point, got Object: \{...\}/);
        assert.throws(
            () => new PointsGraphData({ edges: [NOT_A_STRUCT] as Edge[] }),
            /^InvalidGraphError: Edge.source: expected a \(0-based\) index, got undefined: undefined$/,
        );
        assert.throws(
            () => new PointsGraphData({ edges: [3] as unknown as Edge[] }),
            /PointsGraphData.edges\[0\]: expected an Edge \(or an array of its 2 fields, or an object of them\)/,
        );
        assert.throws(() => new PointsGraphData({ styles: "SolidLine" } as object), {
            name: "InvalidGraphError",
            message: 'PointsGraphData.styles: expected an array, got string: "SolidLine"',
        });
        const configuration = new PointsGraphConfiguration();
        set_around(configuration, "mode", "medium");
        assert.throws(
            () => {
                configuration.check();
            },
            {
                name: "InvalidGraphError",
                message: 'value.mode: expected a Mode, got string: "medium"',
            },
        );
        assert.throws(
            () => new PointsGraphConfiguration({ mode: 3 } as object),
            /mode: expected a Mode, got number: 3/,
        );
    });

    it("check trees", () => {
        const tree = three_leaves();
        const data = new PointsGraphData({ tree });
        data.check();
        tree.sizes[0] = 1;
        assert.throws(
            () => {
                data.check();
            },
            {
                name: "InvalidGraphError",
                message: "value.tree.sizes: expected the size of merge 0 to be the number of leaves under it",
            },
        );
        assert.throws(
            () => new Tree({ lefts: [0], rights: [0], heights: [1], sizes: [2], order: [0, 1], linkage: "ward" }),
            /^InvalidGraphError: Tree: expected merge 0 to join two earlier nodes which no other merge joins$/,
        );
        assert.throws(
            () => new PointsGraphData({ tree: NOT_A_STRUCT as Tree }),
            /PointsGraphData.tree: expected a Tree, got Object/,
        );
    });

    it("check the outputs", () => {
        const placement = new Placement({
            order: [1, 0],
            tree: null,
            bounds: [0, 1],
            mode: "slow",
            scales: [1],
            status: "complete",
        });
        const drawn = new Drawn({ placement });
        drawn.check("outcome");
        assert.equal(new Failed({ message: "no" }).message, "no");
        set_around(placement, "status", "done");
        assert.throws(() => {
            drawn.check("outcome");
        }, /outcome.placement.status: expected a Status, got string: "done"/);
    });

    it("check a struct with no fields, and nested structs", () => {
        new Triangle().check();
        new SizesConfiguration().check();
        const configuration = new PointsGraphConfiguration({ shape: new Triangle() });
        configuration.check();
        set_around(configuration.borders.sizes, "title", 3);
        assert.throws(
            () => {
                configuration.check();
            },
            {
                name: "InvalidGraphError",
                message: "value.borders.sizes.title: expected a string, got number: 3",
            },
        );
        assert.throws(
            () => {
                set_around(configuration.borders, "sizes", 3);
            },
            {
                name: "InvalidGraphError",
                message:
                    "ScattersConfiguration.sizes: expected a SizesConfiguration (or an array of its 3 fields, or an " +
                    "object of them), got number: 3",
            },
        );
    });
});
