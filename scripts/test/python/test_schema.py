"""
Test the generated Python code: the golden module of the fixture schema (in scripts/test/golden/python, which must be
in the ``PYTHONPATH``), and that the module of the real schema (in dist/python) loads.
"""

# pylint: disable=missing-function-docstring

import importlib.util
import json
import re
from collections.abc import Callable
from collections.abc import Sequence
from pathlib import Path
from typing import Any
from typing import TypeVar
from typing import cast

import jedi  # type: ignore[import-untyped]
import numpy as np
import pytest
import somegraphs_schema as schema
from scipy.cluster import hierarchy  # type: ignore[import-untyped]

_REAL_SCHEMA = Path(__file__).parents[3] / "dist" / "python" / "somegraphs_schema.py"

# The canonical wire cases, which every language reads and writes back unchanged.
_ROUND_TRIP = Path(__file__).parents[1] / "round_trip"

Struct = TypeVar("Struct", bound=schema.SchemaStruct)


def test_defaults() -> None:
    configuration = schema.PointsGraphConfiguration()
    assert configuration.mode is schema.Mode.fast
    assert isinstance(configuration.shape, schema.Square)
    assert configuration.shape.side == 1
    assert isinstance(configuration.palette, schema.AutomaticColors)
    assert configuration.box == schema.Box(x0=0, x1=5)
    assert configuration.size == schema.Size(width=400, height=300)
    assert configuration.width is None
    assert configuration.is_shown is True
    assert configuration.title == 'Points of "$x"'
    data = schema.PointsGraphData()
    assert data.order == [0, 1]
    assert data.matrix == [[1.0, 2.5]]
    assert data.labels == []
    assert data.xs.dtype == np.float64
    assert len(data.xs) == 0
    assert data.sizes is None
    assert data.selection is None
    assert data.tree is None


def test_defaults_are_not_shared() -> None:
    first = schema.PointsGraphConfiguration()
    second = schema.PointsGraphConfiguration()
    assert first.box is not second.box
    first.box.x1 = 7
    assert second.box.x1 == 5


def test_required_fields() -> None:
    with pytest.raises(TypeError, match="height"):
        schema.Size(width=1)  # type: ignore[call-arg]  # pylint: disable=missing-kwoa
    assert schema.Size(width=1, height=2).height == 2
    with pytest.raises(TypeError, match="name"):
        schema.NamedPalette()  # type: ignore[call-arg]  # pylint: disable=missing-kwoa


def test_abstract_types() -> None:
    assert issubclass(schema.Square, schema.Polygon)
    assert issubclass(schema.Polygon, schema.Shape)
    assert issubclass(schema.Circle, schema.Shape)
    assert issubclass(schema.PointsGraphData, schema.AbstractGraphData)
    assert issubclass(schema.PointsGraphConfiguration, schema.AbstractGraphConfiguration)
    assert issubclass(schema.Failed, schema.Outcome)
    with pytest.raises(TypeError, match="^Shape is abstract: construct one of its members$"):
        schema.Shape()
    with pytest.raises(TypeError, match="^Graph is abstract"):
        schema.Graph()


def test_graphs() -> None:
    graph = schema.PointsGraph()
    assert isinstance(graph, schema.Graph)
    assert isinstance(graph.data, schema.PointsGraphData)
    assert isinstance(graph.configuration, schema.PointsGraphConfiguration)
    titled = schema.PointsGraph(configuration=schema.PointsGraphConfiguration(title="T"))
    assert titled.configuration.title == "T"


def test_enums() -> None:
    assert list(schema.Mode) == [schema.Mode.fast, schema.Mode.slow]
    assert schema.Mode("slow") is schema.Mode.slow
    assert str(schema.Mode.slow) == "slow"


def test_shorthands() -> None:
    configuration = schema.PointsGraphConfiguration(palette="Blues")
    assert configuration.palette == schema.NamedPalette(name="Blues")
    configuration.palette = {"A": "red", "B": "blue"}
    assert configuration.palette == schema.CategoricalPalette(keys=["A", "B"], colors=["red", "blue"])
    configuration.palette = [("C", "green")]
    assert configuration.palette == schema.CategoricalPalette(keys=["C"], colors=["green"])
    configuration.shape = 3
    assert configuration.shape == schema.Circle(radius=3)
    configuration.box = (2, 4)
    assert configuration.box == schema.Box(x0=2, x1=4)
    configuration.size = (10, 20)
    assert configuration.size == schema.Size(width=10, height=20)
    data = schema.PointsGraphData(selection=(1, 2))
    assert data.selection == schema.Box(x0=1, x1=2)
    data.selection = None
    assert data.selection is None


def test_float_arrays() -> None:
    data = schema.PointsGraphData(xs=[1, 2.5])
    assert data.xs.dtype == np.float64
    assert data.xs.tolist() == [1.0, 2.5]
    data.xs = np.array([3, 4], dtype=np.int32)
    assert data.xs.dtype == np.float64
    assert data.xs.tolist() == [3.0, 4.0]
    data.sizes = (5,)
    assert data.sizes is not None
    assert data.sizes.tolist() == [5.0]


def test_conversions() -> None:
    configuration = schema.PointsGraphConfiguration(width=np.int64(10))  # type: ignore[arg-type]
    assert isinstance(configuration.width, int)
    assert schema.Circle(radius=2).radius == 2.0
    assert isinstance(schema.Circle(radius=2).radius, float)
    data = schema.PointsGraphData(order=(1, 0), labels=["a", None])
    assert data.order == [1, 0]
    assert data.labels == ["a", None]


def test_type_errors() -> None:
    configuration = schema.PointsGraphConfiguration()
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.title: expected a str, got int: 1$"):
        configuration.title = 1  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.is_shown: expected a bool"):
        configuration.is_shown = 1  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.width: expected an int, got bool"):
        configuration.width = True
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.mode: expected a Mode, got str"):
        configuration.mode = "fast"  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.palette: expected a Palette \(or one of its"):
        configuration.palette = 5  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphConfiguration\.shape: expected a Shape"):
        configuration.shape = "round"  # type: ignore[assignment]
    with pytest.raises(
        TypeError, match=r"^PointsGraphConfiguration\.box: expected a Box \(or a tuple of its 2 fields\)"
    ):
        configuration.box = (1, 2, 3)
    with pytest.raises(TypeError, match=r"^CategoricalPalette\.colors\[0\]: expected a str"):
        configuration.palette = {"A": 1}
    data = schema.PointsGraphData()
    with pytest.raises(TypeError, match=r"^PointsGraphData\.order\[1\]: expected a \(0-based\) index, got int: -1$"):
        data.order = [0, -1]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.order: expected a sequence, got str"):
        data.order = "01"  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix\[0, 1\]: expected a float"):
        data.matrix = [[1, "2"]]  # type: ignore[list-item]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.tree: expected a Tree"):
        data.tree = 1  # type: ignore[assignment]


def test_float_array_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs\[1\]: expected a float, got bool"):
        data.xs = [1, True]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs: expected a sequence of floats, got str"):
        data.xs = "12"
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs: expected a 1-dimensional array of numbers"):
        data.xs = np.zeros((2, 2))
    with pytest.raises(TypeError, match=r"^PointsGraphData\.sizes: expected a 1-dimensional array of numbers"):
        data.sizes = np.array([True])


def test_slots() -> None:
    configuration = schema.PointsGraphConfiguration()
    with pytest.raises(AttributeError):
        configuration.titel = "T"


# The public completions jedi (as IPython and Jupyter use it) offers at the end of some code, with their docs.
def _completions(code: str) -> dict[str, str]:
    lines = code.split("\n")
    script = jedi.Script(code, project=jedi.Project(Path(schema.__file__).parent))
    return {
        completion.name_with_symbols: completion.docstring()
        for completion in script.complete(len(lines), len(lines[-1]))
        if not completion.name.startswith("_")
    }


def test_completion() -> None:
    prefix = "import somegraphs_schema as schema\ngraph = schema.PointsGraph()\n"
    configuration = _completions(prefix + "graph.configuration.")
    assert sorted(configuration) == sorted(schema.PointsGraphConfiguration._FIELD_NAMES)
    assert configuration["title"] == "The title."
    assert configuration["palette"] == "The palette."
    assert sorted(_completions(prefix + "graph.data.selection.")) == ["x0", "x1"]
    assert not _completions(prefix + "graph.configuration.palette.")
    assert list(_completions(prefix + "schema.PointsGraphConfiguration(pa")) == ["palette="]


def test_equality() -> None:
    assert schema.PointsGraph() == schema.PointsGraph()
    assert schema.PointsGraphData(xs=[1]) != schema.PointsGraphData(xs=[2])
    assert schema.Box() != schema.Size(width=0, height=1)
    with pytest.raises(TypeError, match="unhashable"):
        hash(schema.Box())


def test_repr() -> None:
    assert repr(schema.Box()) == "Box(x0=0.0, x1=1.0)"
    assert repr(schema.Triangle()) == "Triangle()"


def test_tree() -> None:
    linkage_matrix = hierarchy.linkage([[0.0], [10.0], [1.0]], "ward")
    tree = schema.Tree.from_scipy(linkage_matrix, "ward")
    assert tree.order == [int(leaf) for leaf in hierarchy.leaves_list(linkage_matrix)]
    assert tree.linkage == "ward"
    assert tree == schema.Tree(linkage_matrix=linkage_matrix, order=tree.order, linkage="ward")
    assert tree != schema.Tree(linkage_matrix=linkage_matrix, order=tree.order, linkage="average")
    assert repr(tree).startswith("Tree(linkage_matrix=array(")
    assert schema.PointsGraphData(tree=tree).tree is tree
    with pytest.raises(TypeError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
        schema.Tree(linkage_matrix=np.zeros((2, 3)), order=[0, 1, 2], linkage="ward")
    with pytest.raises(TypeError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
        schema.Tree(linkage_matrix=linkage_matrix, order=[0, 1], linkage="ward")
    with pytest.raises(TypeError, match=r"^Tree\.order\[0\]: expected a \(0-based\) index"):
        schema.Tree(linkage_matrix=linkage_matrix, order=[-1, 0, 1], linkage="ward")
    with pytest.raises(TypeError, match=r"^Tree\.order: expected a sequence, got int"):
        schema.Tree(linkage_matrix=linkage_matrix, order=3, linkage="ward")  # type: ignore[arg-type]
    assert schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[], linkage="ward").order == []
    assert schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[0], linkage="ward").order == [0]
    with pytest.raises(TypeError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
        schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[0, 1], linkage="ward")


def test_outputs() -> None:
    placement = schema.Placement(
        order=[0],
        tree=None,
        bounds=(0, 1),
        mode=schema.Mode.slow,
        scales=[1.0],
        status=schema.Status.complete,
    )
    assert placement.bounds == schema.Box()
    placement.status = schema.Status.partial
    assert placement.status is schema.Status.partial
    assert schema.Drawn(placement=placement).placement is placement
    assert schema.Failed(message="oops").message == "oops"
    with pytest.raises(TypeError, match="tree"):
        schema.Placement(order=[0])  # type: ignore[call-arg]  # pylint: disable=missing-kwoa


def _round_trip(struct_type: type[Struct], value: schema.SchemaStruct) -> Struct:
    wire, buffers = schema.to_wire(value)
    return schema.from_wire(struct_type, json.loads(json.dumps(wire)), buffers)


def test_wire_graph() -> None:
    graph = schema.PointsGraph(
        data=schema.PointsGraphData(
            xs=[1.5, 2.5],
            names=["a", "b"],
            labels=["x", None],
            order=[1, 0],
            matrix=[[1.0, 2.0], [3.0, 4.0]],
            selection=(1, 2),
        ),
        configuration=schema.PointsGraphConfiguration(
            mode=schema.Mode.slow, shape=2, palette=[("A", "red")], width=600
        ),
    )
    wire, buffers = schema.to_wire(graph)
    assert wire["kind"] == "PointsGraph"
    assert wire["data"]["kind"] == "PointsGraphData"
    assert wire["data"]["order"] == [1, 0]
    assert wire["data"]["xs"] == {"$buffer": 0, "dtype": "float32", "length": 2}
    assert np.frombuffer(buffers[0], dtype="<f4").tolist() == [1.5, 2.5]
    assert wire["data"]["sizes"] is None
    assert wire["configuration"]["shape"] == {"kind": "Circle", "radius": 2.0}
    assert wire["configuration"]["mode"] == "slow"
    assert _round_trip(schema.PointsGraph, graph) == graph
    assert _round_trip(schema.Graph, graph) == graph


def test_wire_inline_array() -> None:
    wire, _ = schema.to_wire(schema.PointsGraphData())
    wire["xs"] = [1, 2.5]
    data = schema.from_wire(schema.PointsGraphData, wire)
    assert data.xs.dtype == np.float64
    assert data.xs.tolist() == [1.0, 2.5]


def test_wire_tree() -> None:
    linkage_matrix = hierarchy.linkage([[0.0], [10.0], [1.0]], "average")
    data = schema.PointsGraphData(tree=schema.Tree.from_scipy(linkage_matrix, "average"))
    wire, _ = schema.to_wire(data)
    assert len(wire["tree"]["lefts"]) == 2
    assert wire["tree"]["sizes"] == [2, 3]
    assert wire["tree"]["linkage"] == "average"
    assert _round_trip(schema.PointsGraphData, data) == data
    empty = schema.PointsGraphData(tree=schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[], linkage="ward"))
    assert _round_trip(schema.PointsGraphData, empty) == empty


def test_wire_outputs() -> None:
    placement = schema.Placement(
        order=[2, 0, 1],
        tree=None,
        bounds=schema.Box(),
        mode=schema.Mode.fast,
        scales=[0.5],
        status=schema.Status.partial,
    )
    assert _round_trip(schema.Placement, placement) == placement
    assert _round_trip(schema.Outcome, schema.Failed(message="oops")) == schema.Failed(message="oops")


# A points data with a tree of a linkage matrix and an order.
def _tree_data(linkage_matrix: list[list[float]], order: list[int]) -> schema.PointsGraphData:
    return schema.PointsGraphData(tree=schema.Tree(linkage_matrix=linkage_matrix, order=order, linkage="ward"))


def test_wire_write_failures() -> None:
    nan = float("nan")
    cases: list[tuple[schema.SchemaStruct, str]] = [
        (schema.Box(x0=nan), "value.x0: is not finite: nan"),
        (
            _tree_data([[0, 0, 1, 2]], [0, 1]),
            "value.tree: expected merge 0 to join two earlier nodes which no other merge joins",
        ),
        (
            _tree_data([[0, 3, 1, 2], [1, 2, 2, 3]], [0, 1, 2]),
            "value.tree: expected merge 0 to join two earlier nodes which no other merge joins",
        ),
        (
            _tree_data([[0, 1, 1, 3]], [0, 1]),
            "value.tree.sizes: expected the size of merge 0 to be the number of leaves under it",
        ),
        (_tree_data([[0, 1, 1, 2]], [0, 0]), "value.tree.order: expected a permutation of the leaves"),
        (
            _tree_data([[0.5, 1, 1, 2]], [0, 1]),
            "value.tree.linkage_matrix: expected whole numbers of nodes and of leaves",
        ),
        (_tree_data([[0, 1, nan, 2]], [0, 1]), "value.tree.linkage_matrix[0, 2]: is not finite: nan"),
    ]
    for value, message in cases:
        with pytest.raises(ValueError, match=f"^{re.escape(message)}$"):
            schema.to_wire(value)
    data = _tree_data([[0, 1, 1, 2]], [0, 1])
    assert data.tree is not None
    data.tree.linkage_matrix = np.zeros((1, 3))
    with pytest.raises(ValueError, match=re.escape("value.tree.linkage_matrix: expected an (n - 1) x 4 matrix")):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    cast(list[Any], data.labels).append(3)
    with pytest.raises(TypeError, match=r"^value\.labels\[0\]: expected a str, got int"):
        schema.to_wire(data)
    with pytest.raises(TypeError, match=r"^value: expected a SchemaStruct, got int"):
        schema.to_wire(5)  # type: ignore[arg-type]
    # Values which only get into a struct around its checks, which `to_wire` still catches.
    data = schema.PointsGraphData()
    object.__setattr__(data, "labels", 5)
    with pytest.raises(TypeError, match=r"^value\.labels: expected a sequence, got int"):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    object.__setattr__(data, "tree", 5)
    with pytest.raises(TypeError, match=r"^value\.tree: expected a Tree, got int"):
        schema.to_wire(data)


def test_wire_read_failures() -> None:
    wire, buffers = schema.to_wire(schema.PointsGraph())
    bad_tree = {
        "lefts": [0, 3],
        "rights": [1, 2],
        "heights": [1.0, 2.0],
        "sizes": [2, 3],
        "order": [0, 0, 1],
        "linkage": "ward",
    }
    cases: list[tuple[Callable[[Any], Any], Sequence[bytes], str]] = [
        (
            lambda graph: graph["configuration"]["shape"].update(kind="Hexagon"),
            buffers,
            'graph.configuration.shape.kind: is not a kind of Shape: "Hexagon"',
        ),
        (lambda graph: graph["data"].pop("names"), buffers, "graph.data.names: is missing"),
        (lambda graph: graph["data"].update(sise=1), buffers, "graph.data.sise: is not a field"),
        (lambda graph: graph["configuration"].update(title=3), buffers, "graph.configuration.title: expected a string"),
        (
            lambda graph: graph["configuration"].update(mode="medium"),
            buffers,
            'graph.configuration.mode: is not a Mode: "medium"',
        ),
        (lambda graph: graph.update(kind="BarsGraph"), buffers, 'graph.kind: expected "PointsGraph"'),
        (lambda graph: graph["data"].update(order=[0, -1]), buffers, "graph.data.order[1]: expected a (0-based) index"),
        (lambda graph: graph["data"].update(order=[True]), buffers, "graph.data.order[0]: expected an integer"),
        (lambda graph: graph["data"].update(matrix=[[1, "x"]]), buffers, "graph.data.matrix[0, 1]: expected a number"),
        (
            lambda graph: graph["data"].update(matrix=[[float("inf")]]),
            buffers,
            "graph.data.matrix[0, 0]: is not finite: inf",
        ),
        (
            lambda graph: graph["data"].update(tree=bad_tree),
            buffers,
            "graph.data.tree.order: expected a permutation of the leaves",
        ),
        (
            lambda graph: graph["data"]["xs"].update(dtype="float64"),
            buffers,
            'graph.data.xs.dtype: expected "float32"',
        ),
        (lambda graph: None, [], "graph.data.xs: refers to the buffer 0, but there are only 0"),
        (lambda graph: None, [b"\x01\x02"], "graph.data.xs: the buffer 0 has 2 bytes, but 0 float32 elements need 0"),
        (lambda graph: None, [*buffers, b""], "graph: the buffer 1 isn't referenced"),
        (
            lambda graph: graph["configuration"].update(is_shown=1),
            buffers,
            "graph.configuration.is_shown: expected a boolean",
        ),
        (lambda graph: graph["data"].update(names=5), buffers, "graph.data.names: expected an array"),
        (
            lambda graph: graph["data"].update(tree={**bad_tree, "rights": [1]}),
            buffers,
            "graph.data.tree: expected as many lefts, rights, heights and sizes",
        ),
        (
            lambda graph: graph["data"].update(tree={**bad_tree, "order": [0, 1]}),
            buffers,
            "graph.data.tree: expected one more leaf in the order than merges",
        ),
    ]
    for modify, read_buffers, message in cases:
        modified = json.loads(json.dumps(wire))
        modify(modified)
        with pytest.raises(ValueError, match=f"^{re.escape(message)}$"):
            schema.from_wire(schema.PointsGraph, modified, read_buffers, name="graph")
    with pytest.raises(ValueError, match="^value: expected an object$"):
        schema.from_wire(schema.Box, 5)
    with pytest.raises(ValueError, match="^value: expected an object$"):
        schema.from_wire(schema.Outcome, 5)
    with pytest.raises(TypeError, match="^from_wire: expected a type of the schema, got <class 'int'>$"):
        schema.from_wire(int, {})  # type: ignore[type-var]


@pytest.mark.parametrize("case_path", sorted(_ROUND_TRIP.glob("*.json")), ids=lambda path: path.stem)
def test_round_trip(case_path: Path) -> None:
    case = json.loads(case_path.read_text())
    buffers = [np.asarray(values, dtype="<f4").tobytes() for values in case["buffers"]]
    value = schema.from_wire(getattr(schema, case["type"]), case["value"], buffers)
    wire, written_buffers = schema.to_wire(value)
    assert json.loads(json.dumps(wire)) == case["value"]
    assert written_buffers == buffers


def test_real_schema_loads() -> None:
    spec = importlib.util.spec_from_file_location("real_somegraphs_schema", _REAL_SCHEMA)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert all(hasattr(module, name) for name in module.__all__)
