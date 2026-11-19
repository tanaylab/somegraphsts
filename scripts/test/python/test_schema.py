"""
Test the generated Python code: the golden module of the fixture schema (in scripts/test/golden/python, which must be
in the ``PYTHONPATH``), and that the module of the real schema (in dist/python) loads.
"""

# pylint: disable=missing-function-docstring

import importlib.util
from pathlib import Path

import numpy as np
import pytest
import somegraphs_schema as schema
from scipy.cluster import hierarchy  # type: ignore[import-untyped]

_REAL_SCHEMA = Path(__file__).parents[3] / "dist" / "python" / "somegraphs_schema.py"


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
        schema.Size(width=1)  # type: ignore[call-arg]
    assert schema.Size(width=1, height=2).height == 2
    with pytest.raises(TypeError, match="name"):
        schema.NamedPalette()  # type: ignore[call-arg]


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
    assert type(configuration.width) is int
    assert schema.Circle(radius=2).radius == 2.0
    assert type(schema.Circle(radius=2).radius) is float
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
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix\[0\]\[1\]: expected a float"):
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
        schema.Placement(order=[0])  # type: ignore[call-arg]


def test_real_schema_loads() -> None:
    spec = importlib.util.spec_from_file_location("real_somegraphs_schema", _REAL_SCHEMA)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert all(hasattr(module, name) for name in module.__all__)
