"""
Test the generated Python code: the golden module of the fixture schema (in scripts/test/golden/python, which must be
in the ``PYTHONPATH``), and that the module of the real schema (in dist/python) loads.
"""

# pylint: disable=missing-function-docstring

import importlib.util
import json
import re
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import Any
from typing import Literal
from typing import TypeVar
from typing import cast

import jedi  # type: ignore[import-untyped]
import numpy as np
import pandas as pd  # type: ignore[import-untyped]
import pytest
import somegraphs_schema as schema
from scipy.cluster import hierarchy  # type: ignore[import-untyped]

_REAL_SCHEMA = Path(__file__).parents[3] / "dist" / "python" / "somegraphs_schema.py"

# The canonical wire cases of every language.
_ROUND_TRIP = Path(__file__).parents[1] / "round_trip"

# The valid cases, which every language reads and writes back unchanged.
_VALID_CASES = sorted(path for path in _ROUND_TRIP.glob("*.json") if path.name != "invalid.json")

# The invalid cases, which every language fails to read with the same message, at the same path.
_INVALID_CASES = json.loads((_ROUND_TRIP / "invalid.json").read_text())

# The canonical wire cases of the real schema, one per graph kind.
_REAL_CASES = sorted((Path(__file__).parents[1] / "real_round_trip").glob("*.json"))

Struct = TypeVar("Struct", bound=schema.SchemaStruct)


# The real module, loaded beside the golden one under its own name, so their classes are distinct.
def _load_real_schema() -> ModuleType:
    spec = importlib.util.spec_from_file_location("real_somegraphs_schema", _REAL_SCHEMA)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


real_somegraphs_schema = _load_real_schema()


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
    assert configuration.hover_format == schema.NumberFormat()
    data = schema.PointsGraphData()
    assert data.order.dtype == np.int32
    assert data.order.tolist() == [0, 1]
    assert data.matrix.dtype == np.float32
    assert data.matrix.tolist() == [[1.0, 2.5]]
    assert data.marks is None
    assert data.labels is None
    assert data.xs.dtype == np.float32
    assert data.xs.tolist() == [0.0, 1.0]
    assert data.counts.dtype == np.int32
    assert data.sizes is None
    assert data.mask is None
    assert data.names is None
    assert data.hovers is None
    assert data.cell_hovers is None
    assert data.selection is None
    assert data.tree is None
    assert data.hover_lines == []
    assert data.matrix_hover_lines == []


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
        schema.Graph()  # type: ignore[abstract]


def test_graphs() -> None:
    graph = schema.PointsGraph()
    assert isinstance(graph, schema.Graph)
    assert isinstance(graph.data, schema.PointsGraphData)
    assert isinstance(graph.configuration, schema.PointsGraphConfiguration)
    titled = schema.PointsGraph(configuration=schema.PointsGraphConfiguration(title="T"))
    assert titled.configuration.title == "T"


def test_shared_fields() -> None:
    hover_formats: list[schema.BaseHoverFormat] = [schema.NumberFormat(), schema.PercentFormat(digits=1)]
    for hover_format in hover_formats:
        hover_format.digits = 3
        assert hover_format.digits == 3
    with pytest.raises(TypeError, match="NumberFormat.digits"):
        hover_formats[0].digits = "a"  # type: ignore[assignment]
    graphs: list[schema.Graph] = [schema.PointsGraph(configuration=schema.PointsGraphConfiguration(title="T"))]
    assert graphs[0].configuration.title == "T"
    assert list(graphs[0].data.xs) == [0, 1]


def test_enums() -> None:
    assert list(schema.Mode) == [schema.Mode.fast, schema.Mode.slow]
    assert schema.Mode("slow") is schema.Mode.slow
    assert str(schema.Mode.slow) == "slow"


def test_shorthands() -> None:
    configuration = schema.PointsGraphConfiguration(palette="Blues")
    assert configuration.palette == schema.NamedPalette(name="Blues")
    configuration.palette = {"A": "red", "B": "blue"}
    assert configuration.palette == schema.CategoricalPalette(keys=["A", "B"], colors=["red", "blue"])
    configuration.palette = [(0, "white"), (1.5, "red")]
    assert configuration.palette == schema.ContinuousPalette(values=[0, 1.5], colors=["white", "red"])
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


# An array of the rank of a member's only field, whose first element fits it, is that member. So is each element of a
# list of unions.
def test_array_shorthands() -> None:
    values = schema.HoverValues(values=[1, 2])
    data = schema.PointsGraphData(hover_lines=[["a", "b"], values, np.array(["c"])])
    assert data.hover_lines == [schema.HoverTexts(texts=["a", "b"]), values, schema.HoverTexts(texts=["c"])]
    assert data.hover_lines[1] is values
    data.hover_lines = [pd.Categorical(["a", "b", "a"]), pd.Series(["c", "d"], dtype="string")]
    assert data.hover_lines == [schema.HoverTexts(texts=["a", "b", "a"]), schema.HoverTexts(texts=["c", "d"])]
    data.matrix_hover_lines = [[["a", "b"], ["c", "d"]], np.array([["e"]]), [np.array(["f", "g"])]]
    assert data.matrix_hover_lines == [
        schema.MatrixHoverTexts(texts=[["a", "b"], ["c", "d"]]),
        schema.MatrixHoverTexts(texts=[["e"]]),
        schema.MatrixHoverTexts(texts=[["f", "g"]]),
    ]
    data.matrix_hover_lines = [pd.DataFrame({"x": pd.Categorical(["a", "b"]), "y": pd.Categorical(["c", "a"])})]
    assert data.matrix_hover_lines == [schema.MatrixHoverTexts(texts=[["a", "c"], ["b", "a"]])]
    wire, _ = schema.to_wire(data)
    assert wire["value"]["matrix_hover_lines"] == [{"kind": "MatrixHoverTexts", "texts": {"$buffer": 6}}]
    assert _round_trip(schema.PointsGraphData, data) == data


def test_array_shorthand_errors() -> None:
    data = schema.PointsGraphData()
    expected = r"expected a HoverLine \(or one of its shorthands\), got"
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[1\]: {expected} list: \[True\]$"):
        data.hover_lines = [["a"], [True]]
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} str: 'ab'$"):
        data.hover_lines = ["ab"]
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} list: \[\]$"):
        data.hover_lines = [[]]
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} ndarray"):
        data.hover_lines = [np.array([], dtype=str)]
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} list: \[\['a'\]\]$"):
        data.hover_lines = [[["a"]]]
    with pytest.raises(TypeError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} ndarray"):
        data.hover_lines = [np.array([["a"]])]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix_hover_lines\[0\]: expected a MatrixHoverLine"):
        data.matrix_hover_lines = [["a"]]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.hover_lines: expected a sequence, got str"):
        data.hover_lines = "ab"
    with pytest.raises(TypeError, match=r"^HoverTexts\.texts\[1\]: expected a str, got int: 1$"):
        data.hover_lines = [["a", 1]]  # type: ignore[list-item]
    with pytest.raises(TypeError, match=r"^HoverTexts\.texts\[1\]: expected a str, got float: nan$"):
        data.hover_lines = [pd.Categorical(["a", None])]


# A union may be a member of another union. A log format holds a format which isn't a log format.
def test_nested_unions() -> None:
    configuration = schema.PointsGraphConfiguration(
        hover_format=schema.LogFormat(format=schema.PercentFormat(digits=2), log_base=2)
    )
    assert issubclass(schema.PercentFormat, schema.BaseHoverFormat)
    assert issubclass(schema.BaseHoverFormat, schema.HoverFormat)
    assert not issubclass(schema.LogFormat, schema.BaseHoverFormat)
    assert _round_trip(schema.PointsGraphConfiguration, configuration) == configuration
    with pytest.raises(TypeError, match=r"^LogFormat\.format: expected a BaseHoverFormat \(or one of its shorthands\)"):
        schema.LogFormat(format=schema.LogFormat(format=schema.NumberFormat()))  # type: ignore[arg-type]
    with pytest.raises(TypeError, match=r"^BaseHoverFormat is abstract: construct one of its members$"):
        schema.BaseHoverFormat()  # type: ignore[abstract]


def test_arrays() -> None:
    data = schema.PointsGraphData(xs=[1, 2.5])
    assert data.xs.dtype == np.float32
    assert data.xs.tolist() == [1.0, 2.5]
    ints = np.array([3, 4], dtype=np.int16)
    data.xs = ints
    assert data.xs is ints
    data.xs = np.array([0.5], dtype=np.float16)
    assert data.xs.dtype == np.float32
    data.xs = np.array([0.5], dtype=object)
    assert data.xs.dtype == np.float32
    data.sizes = (5,)
    assert data.sizes is not None
    assert data.sizes.tolist() == [5.0]
    data.counts = [7, -1]
    assert data.counts.dtype == np.int32
    data.counts = np.array([7], dtype=np.uint64)
    assert data.counts.dtype == np.uint64
    data.order = np.array([1, 0], dtype=np.int64)
    assert data.order.dtype == np.int64
    data.mask = [True, False]
    assert data.mask is not None
    assert data.mask.dtype == np.bool_
    data.names = ["a", "b"]
    assert data.names is not None
    assert data.names.dtype == np.dtype("T")
    data.names = np.array(["c"])
    assert data.names is not None
    assert data.names.dtype == np.dtype("T")
    assert data.names.tolist() == ["c"]


def test_conversions() -> None:
    configuration = schema.PointsGraphConfiguration(width=np.int64(10))  # type: ignore[arg-type]
    assert isinstance(configuration.width, int)
    assert schema.Circle(radius=2).radius == 2.0
    assert isinstance(schema.Circle(radius=2).radius, float)
    data = schema.PointsGraphData(order=(1, 0), labels=["a", None])
    assert data.order.tolist() == [1, 0]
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
    with pytest.raises(ValueError, match=r"^Box\.x1: does not fit in a float32$"):
        schema.Box(x1=-1e39)
    with pytest.raises(ValueError, match=r"^Circle\.radius: does not fit in a float32$"):
        configuration.shape = 1e39
    assert schema.Box(x1=3e38).x1 == 3e38
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.width: does not fit in an int32$"):
        configuration.width = -(2**31)
    with pytest.raises(ValueError, match=r"^Size\.height: does not fit in an int32$"):
        schema.Size(width=1, height=2**31)
    configuration.width = -(2**31 - 1)
    with pytest.raises(TypeError, match=r"^CategoricalPalette\.colors\[0\]: expected a str"):
        configuration.palette = {"A": 1}
    with pytest.raises(TypeError, match=r"^ContinuousPalette\.values\[0\]: expected a "):
        configuration.palette = [("A", "red")]
    data = schema.PointsGraphData()
    with pytest.raises(TypeError, match=r"^PointsGraphData\.order\[1\]: expected a \(0-based\) index, got int: -1$"):
        data.order = [0, -1]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.order: expected a sequence of integers, got str"):
        data.order = "01"
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix\[0, 1\]: expected a float"):
        data.matrix = [[1, "2"]]  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.tree: expected a Tree"):
        data.tree = 1  # type: ignore[assignment]


def test_array_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs\[1\]: expected a float, got bool"):
        data.xs = [1, True]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs: expected a sequence of numbers, got str"):
        data.xs = "12"
    with pytest.raises(TypeError, match=r"^PointsGraphData\.xs: expected a 1-dimensional array of numbers"):
        data.xs = np.zeros((2, 2))
    with pytest.raises(TypeError, match=r"^PointsGraphData\.sizes: expected a 1-dimensional array of numbers"):
        data.sizes = np.array([True])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs\[1\]: does not fit in a float32$"):
        data.xs = [0, 1e39]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.counts: expected a 1-dimensional array of integers"):
        data.counts = np.array([1.0])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.counts\[0\]: does not fit in an int32$"):
        data.counts = [2**31]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.order\[1\]: expected a \(0-based\) index, got int64: "):
        data.order = np.array([0, -1])
    with pytest.raises(TypeError, match=r"^PointsGraphData\.mask\[0\]: expected a bool, got int"):
        data.mask = [1]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.names: expected a 1-dimensional array of strings"):
        data.names = np.array([1])


def test_matrices() -> None:
    data = schema.PointsGraphData(matrix=[[1.0, 2.0], [3.0, 4.5]])
    assert data.matrix.dtype == np.float32
    assert data.matrix.flags.c_contiguous
    assert data.matrix.tolist() == [[1.0, 2.0], [3.0, 4.5]]
    columns = np.asfortranarray(np.arange(6.0).reshape(2, 3))
    data.matrix = columns
    assert data.matrix is columns
    data.matrix = np.ones((1, 2), dtype=np.float16)
    assert data.matrix.dtype == np.float32
    data.matrix = np.array([[0.5]], dtype=object)
    assert data.matrix.tolist() == [[0.5]]
    data.marks = np.array([["a", "b"]])
    assert data.marks is not None
    assert data.marks.dtype == np.dtype("T")
    data.marks = [["c"], ["d"]]
    assert data.marks is not None
    assert data.marks.tolist() == [["c"], ["d"]]
    data.marks = None
    assert data.marks is None
    assert schema._to_matrix([], "value", schema._NUMBERS).shape == (0, 0)


def test_matrix_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix: expected a 2-dimensional array of numbers"):
        data.matrix = np.zeros(2)
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix: expected a 2-dimensional array of numbers"):
        data.matrix = np.array([[True]])
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix: expected a sequence of rows of numbers, got int"):
        data.matrix = 1
    with pytest.raises(TypeError, match=r"^PointsGraphData\.matrix\[1\]: expected a sequence, got float"):
        data.matrix = [[1], 2.0]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[1\]: has 1 elements, but the first row has 2$"):
        data.matrix = [[1, 2], [3]]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[0, 1\]: does not fit in a float32$"):
        data.matrix = [[1, 1e39]]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.marks\[0, 0\]: expected a str, got int"):
        data.marks = [[1]]
    with pytest.raises(ValueError, match=r"^value\[0, 1\]: does not fit in an int32$"):
        schema._default_array([[1, 2**31]], "value", schema._INTEGERS)


# The range checks of a field which holds a single index.
def test_single_index() -> None:
    assert schema._check_scalar_index(3, "value") == 3
    with pytest.raises(ValueError, match=r"^value: does not fit in an int32$"):
        schema._check_scalar_index(2**31, "value")
    reader = schema._WireReader([], [])
    assert schema._read_scalar_index(3, reader, "value") == 3
    with pytest.raises(ValueError, match=r"^value: does not fit in an int32$"):
        schema._read_scalar_index(2**31, reader, "value")


def test_slots() -> None:
    configuration = schema.PointsGraphConfiguration()
    with pytest.raises(AttributeError):
        configuration.titel = "T"


# The public completions jedi (as IPython and Jupyter use it) offers at the end of some code, with their docs. The code
# imports the module in the ``directory``.
def _completions(code: str, directory: Path = Path(schema.__file__).parent) -> dict[str, str]:
    lines = code.split("\n")
    script = jedi.Script(code, project=jedi.Project(directory))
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


def test_real_completion() -> None:
    prefix = "import somegraphs_schema as schema\ngraph = schema.PointsGraph()\n"
    configuration = _completions(prefix + "graph.configuration.", _REAL_SCHEMA.parent)
    assert sorted(configuration) == sorted(real_somegraphs_schema.PointsGraphConfiguration._FIELD_NAMES)
    assert configuration["figure"] == "How to size the overall figure."
    colors = _completions(prefix + "graph.configuration.points.colors.", _REAL_SCHEMA.parent)
    assert sorted(colors) == sorted(real_somegraphs_schema.ColorsConfiguration._FIELD_NAMES)
    assert not _completions(prefix + "graph.configuration.points.colors.palette.", _REAL_SCHEMA.parent)
    assert list(_completions(prefix + "schema.PointsGraphConfiguration(same", _REAL_SCHEMA.parent)) == ["same_scale="]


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


def test_wire_arrays() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    data = schema.PointsGraphData(xs=xs, sizes=np.array([1.5], dtype=">f8"), names=["a"])
    wire, buffers = schema.to_wire(data)
    assert wire["value"]["xs"] == {"$buffer": 0}
    assert wire["buffers"][0] == {"dtype": "float32", "length": 2}
    assert np.shares_memory(np.frombuffer(buffers[0], dtype=np.float32), xs)
    assert wire["value"]["sizes"] == {"$buffer": 1}
    assert wire["buffers"][1] == {"dtype": "float64", "length": 1}
    assert bytes(buffers[1]) == np.array([1.5], dtype="<f8").tobytes()
    data.xs = np.arange(4.0)[::2]
    wire, buffers = schema.to_wire(data)
    assert bytes(buffers[0]) == np.array([0.0, 2.0], dtype="<f8").tobytes()
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.xs.dtype == np.float64
    assert read.names is not None
    assert read.names.dtype == np.dtype("T")


def test_wire_shared_buffers() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    indices = np.array([1, 0], dtype=np.int32)
    data = schema.PointsGraphData(xs=xs, sizes=xs, counts=indices, order=indices, matrix=[[1]])
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"] == [
        {"dtype": "float32", "length": 2},
        {"dtype": "int32", "length": 2},
        {"dtype": "float32", "rows": 1, "columns": 1, "layout": "row_major"},
    ]
    assert len(buffers) == 3
    assert [wire["value"][name] for name in ("xs", "sizes", "counts", "order")] == [
        {"$buffer": 0},
        {"$buffer": 0},
        {"$buffer": 1},
        {"$buffer": 1},
    ]
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.sizes is read.xs
    assert read.order is read.counts
    wire["value"]["counts"] = {"$buffer": 0}
    wire["value"]["xs"] = {"$buffer": 1}
    wire["value"]["sizes"] = None
    wire["value"]["order"] = {"$buffer": 0, "base": 1}
    wire["value"]["matrix"] = [[1]]
    buffers = [np.array([2, 1], dtype="<i4").data.cast("B"), buffers[0]]
    wire["buffers"] = [{"dtype": "int32", "length": 2}, {"dtype": "float32", "length": 2}]
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.counts.tolist() == [2, 1]
    assert read.order.tolist() == [1, 0]
    reader = schema._WireReader([("int32", (2,), None)], [np.array([2, 1], dtype="<i4").tobytes()])
    reference = {"$buffer": 0, "base": 1}
    first = schema._read_buffer(reference, reader, "value", schema._INDICES, 1)
    assert schema._read_buffer(reference, reader, "value", schema._INDICES, 1) is first


def test_wire_matrices() -> None:
    rows = np.arange(6, dtype=np.float32).reshape(2, 3)
    data = schema.PointsGraphData(matrix=rows, marks=np.asfortranarray(np.array([["a", "b"], ["c", "d"]])))
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][3] == {"dtype": "float32", "rows": 2, "columns": 3, "layout": "row_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float32), rows)
    assert wire["buffers"][4] == {"dtype": "string", "rows": 2, "columns": 2, "layout": "column_major"}
    assert bytes(buffers[4]) == b"a\0c\0b\0d\0"
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.matrix.tolist() == rows.tolist()
    assert read.marks is not None
    assert read.marks.flags.f_contiguous
    assert read.marks.tolist() == [["a", "b"], ["c", "d"]]
    columns = np.asfortranarray(np.arange(6.0).reshape(3, 2))
    data = schema.PointsGraphData(matrix=columns)
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][3] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float64), columns)
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.matrix.flags.f_contiguous
    assert read.matrix.tolist() == columns.tolist()
    data.matrix = np.arange(12.0).reshape(3, 4)[:, ::2]
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][3]["layout"] == "row_major"
    assert bytes(buffers[3]) == np.array([0, 2, 4, 6, 8, 10], dtype="<f8").tobytes()
    data.matrix = np.asfortranarray(np.array([[1.0, 2.0]], dtype=">f8"))
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][3]["layout"] == "row_major"
    assert bytes(buffers[3]) == np.array([1, 2], dtype="<f8").tobytes()


# A pandas object is accepted wherever an array is, and is written without a copy when numpy views its memory.
def test_wire_pandas() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    columns = np.asfortranarray(np.arange(6.0).reshape(3, 2))
    data = schema.PointsGraphData(xs=pd.Series(xs, copy=False), matrix=pd.DataFrame(columns, copy=False))
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][0] == {"dtype": "float32", "length": 2}
    assert np.shares_memory(np.frombuffer(buffers[0], dtype=np.float32), xs)
    assert wire["buffers"][3] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float64), columns)
    data.counts = pd.Series([3, 4], dtype="Int64")
    assert data.counts.tolist() == [3, 4]
    data.xs = pd.Series([1, None], dtype="Int64")
    with pytest.raises(ValueError, match=r"^value\.xs\[1\]: is not finite: NaN$"):
        schema.to_wire(data)


# A categorical becomes plain strings. A missing value (`None` in pandas 2, NaN in pandas 3, and `NA` in the `string`
# dtype) is `None` in a nullable field, and fails otherwise.
def test_categorical_values() -> None:
    data = schema.PointsGraphData(names=pd.Categorical(["a", "b", "a"]))
    assert data.names is not None
    assert data.names.dtype == np.dtype("T")
    assert data.names.tolist() == ["a", "b", "a"]
    data.names = pd.Series(["c", "d"], dtype="category")
    assert data.names is not None
    assert data.names.tolist() == ["c", "d"]
    data.labels = pd.Categorical(["a", None])
    assert data.labels == ["a", None]
    data.labels = pd.Series(["b", None])
    assert data.labels == ["b", None]
    data.labels = pd.Series(["c", None], dtype="string")
    assert data.labels == ["c", None]
    data.marks = pd.DataFrame({"x": pd.Categorical(["a", "b"]), "y": pd.Categorical(["c", "a"])})
    assert data.marks is not None
    assert data.marks.tolist() == [["a", "c"], ["b", "a"]]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.names\[1\]: expected a str, got float: nan$"):
        data.names = pd.Categorical(["a", None])
    with pytest.raises(TypeError, match=r"^PointsGraphData\.names\[1\]: expected a str, got NAType: <NA>$"):
        data.names = pd.Series(["a", None], dtype="string")
    with pytest.raises(TypeError, match=r"^PointsGraphData\.marks\[1, 1\]: expected a str, got float: nan$"):
        data.marks = pd.DataFrame({"x": pd.Categorical(["a", "b"]), "y": pd.Categorical(["c", None])})
    with pytest.raises(TypeError, match=r"^PointsGraphData\.names: expected a 1-dimensional array of strings"):
        data.names = pd.Categorical([1, 2])


# Numbers or strings are all numbers (as with numbers) or all strings (as with strings), as is the first element.
def test_numbers_or_strings() -> None:
    data = schema.PointsGraphData(hovers=[1, 2.5], cell_hovers=[["a", "b"], ["c", "d"]])
    assert data.hovers is not None
    assert data.hovers.dtype == np.float32
    assert data.hovers.tolist() == [1.0, 2.5]
    assert data.cell_hovers is not None
    assert data.cell_hovers.dtype == np.dtype("T")
    assert data.cell_hovers.tolist() == [["a", "b"], ["c", "d"]]
    ints = np.array([3, 4], dtype=np.int16)
    data.hovers = ints
    assert data.hovers is ints
    data.hovers = np.array(["x"])
    assert data.hovers is not None
    assert data.hovers.dtype == np.dtype("T")
    data.hovers = np.array([0.5], dtype=np.float16)
    assert data.hovers is not None
    assert data.hovers.dtype == np.float32
    data.hovers = pd.Categorical(["a", "b", "a"])
    assert data.hovers is not None
    assert data.hovers.tolist() == ["a", "b", "a"]
    columns = np.asfortranarray(np.arange(6.0).reshape(3, 2))
    data.cell_hovers = pd.DataFrame(columns, copy=False)
    assert data.cell_hovers is not None
    wire, buffers = schema.to_wire(data)
    assert wire["buffers"][4] == {"dtype": "string", "length": 3}
    assert bytes(buffers[4]) == b"a\0b\0a\0"
    assert wire["buffers"][5] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
    assert np.shares_memory(np.frombuffer(buffers[5], dtype=np.float64), columns)
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.hovers is not None
    assert read.hovers.tolist() == ["a", "b", "a"]
    assert read.cell_hovers is not None
    assert read.cell_hovers.tolist() == columns.tolist()
    data.cell_hovers = np.array([["a"], ["b"]], dtype=object)
    assert data.cell_hovers is not None
    assert data.cell_hovers.dtype == np.dtype("T")
    data.cell_hovers = np.array([["a"]])
    assert data.cell_hovers is not None
    assert data.cell_hovers.dtype == np.dtype("T")


def test_numbers_or_strings_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a number$"):
        data.hovers = [1, "a"]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a string$"):
        data.hovers = np.array(["a", 1], dtype=object)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.cell_hovers\[1, 0\]: expected a string$"):
        data.cell_hovers = [["a"], [1]]  # type: ignore[assignment]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.hovers\[0\]: expected a float or a str, got bool"):
        data.hovers = [True]
    with pytest.raises(TypeError, match=r"^PointsGraphData\.hovers\[1\]: expected a float or a str, got NoneType"):
        data.hovers = ["a", None]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a string$"):
        data.hovers = pd.Categorical(["a", None])
    with pytest.raises(TypeError, match=r"^PointsGraphData\.hovers\[1\]: expected a float or a str, got NAType"):
        data.hovers = pd.Series(["a", None], dtype="string")
    with pytest.raises(TypeError, match=r"^PointsGraphData\.hovers: expected a 1-dimensional array of numbers or str"):
        data.hovers = np.array([True])
    with pytest.raises(TypeError, match=r"^PointsGraphData\.cell_hovers: expected a 2-dimensional array of numbers or"):
        data.cell_hovers = np.array([[True]])
    with pytest.raises(
        TypeError, match=r"^PointsGraphData\.hovers: expected a sequence of numbers or strings, got int"
    ):
        data.hovers = 1
    with pytest.raises(ValueError, match=r"^value\.hovers\[1\]: is not finite: NaN$"):
        schema.to_wire(schema.PointsGraphData(hovers=[1, float("nan")]))
    with pytest.raises(ValueError, match=r"^value\.hovers: is empty$"):
        schema.to_wire(schema.PointsGraphData(hovers=[]))


def test_wire_tree() -> None:
    linkage_matrix = hierarchy.linkage([[0.0], [10.0], [1.0]], "average")
    data = schema.PointsGraphData(tree=schema.Tree.from_scipy(linkage_matrix, "average"))
    wire, _ = schema.to_wire(data)
    assert len(wire["value"]["tree"]["lefts"]) == 2
    assert wire["value"]["tree"]["sizes"] == [2, 3]
    assert wire["value"]["tree"]["linkage"] == "average"
    assert _round_trip(schema.PointsGraphData, data) == data
    empty = schema.PointsGraphData(tree=schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[], linkage="ward"))
    assert _round_trip(schema.PointsGraphData, empty) == empty


# A points data with a tree of a linkage matrix and an order.
def _tree_data(linkage_matrix: list[list[float]], order: list[int]) -> schema.PointsGraphData:
    return schema.PointsGraphData(tree=schema.Tree(linkage_matrix=linkage_matrix, order=order, linkage="ward"))


def test_wire_write_failures() -> None:
    nan = float("nan")
    inf = float("inf")
    cases: list[tuple[schema.SchemaStruct, str]] = [
        (schema.Box(x0=nan), "value.x0: is not finite: NaN"),
        (schema.Box(x0=-inf), "value.x0: is not finite: -Inf"),
        (schema.PointsGraphData(xs=[0, nan]), "value.xs[1]: is not finite: NaN"),
        (schema.PointsGraphData(xs=np.array([inf, 0], dtype=np.float64)), "value.xs[0]: is not finite: Inf"),
        (
            schema.PointsGraphData(matrix=np.array([[1, 2], [inf, 3]], dtype=np.float32)),
            "value.matrix[1, 0]: is not finite: Inf",
        ),
        (
            schema.PointsGraphData(matrix=np.array([[1, -inf], [2, 3]], dtype=np.float32).T),
            "value.matrix[1, 0]: is not finite: -Inf",
        ),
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
        (_tree_data([[0, 1, nan, 2]], [0, 1]), "value.tree.linkage_matrix[0, 2]: is not finite: NaN"),
    ]
    for value, message in cases:
        with pytest.raises(ValueError, match=f"^{re.escape(message)}$"):
            schema.to_wire(value)
    data = _tree_data([[0, 1, 1, 2]], [0, 1])
    assert data.tree is not None
    data.tree.linkage_matrix = np.zeros((1, 3))
    with pytest.raises(ValueError, match=re.escape("value.tree.linkage_matrix: expected an (n - 1) x 4 matrix")):
        schema.to_wire(data)
    data = schema.PointsGraphData(labels=["a"])
    cast(list[Any], data.labels)[0] = 3
    with pytest.raises(TypeError, match=r"^value\.labels\[0\]: expected a str, got int"):
        schema.to_wire(data)
    empties: list[tuple[schema.SchemaStruct, str]] = [
        (schema.PointsGraphData(xs=[]), "value.xs: is empty"),
        (schema.PointsGraphData(matrix=np.zeros((0, 3))), "value.matrix: is empty"),
        (schema.PointsGraphData(labels=[]), "value.labels: is empty"),
    ]
    for value, message in empties:
        with pytest.raises(ValueError, match=f"^{re.escape(message)}$"):
            schema.to_wire(value)
    with pytest.raises(ValueError, match=r"^value\.marks\[1, 0\]: contains a NUL$"):
        schema.to_wire(schema.PointsGraphData(marks=[["a"], ["b\0"]]))
    with pytest.raises(TypeError, match=r"^value: expected a SchemaStruct, got int"):
        schema.to_wire(5)  # type: ignore[arg-type]
    # Values which only get into a struct around its checks, which `to_wire` still catches.
    data = schema.PointsGraphData()
    object.__setattr__(data, "_labels", 5)
    with pytest.raises(TypeError, match=r"^value\.labels: expected a sequence, got int"):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    object.__setattr__(data, "tree", 5)
    with pytest.raises(TypeError, match=r"^value\.tree: expected a Tree, got int"):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    object.__setattr__(data, "_xs", 5)
    with pytest.raises(TypeError, match=r"^value\.xs: expected a sequence of numbers, got int"):
        schema.to_wire(data)
    with pytest.raises(ValueError, match=r"^value\.names\[1\]: contains a NUL$"):
        schema.to_wire(schema.PointsGraphData(names=["a", "b\0"]))


# The failures to read which only Python's JSON can produce, or which only Python's API has.
def test_wire_read_failures() -> None:
    wire, buffers = schema.to_wire(schema.PointsGraphData())
    wire["value"]["matrix"] = [[float("inf")]]
    with pytest.raises(ValueError, match=r"^value\.matrix\[0, 0\]: is not finite: Inf$"):
        schema.from_wire(schema.PointsGraphData, wire, buffers)
    with pytest.raises(TypeError, match="^from_wire: expected a type of the schema, got <class 'int'>$"):
        schema.from_wire(int, {})  # type: ignore[type-var]
    message = {"version": schema.SCHEMA_VERSION, "buffers": [5], "value": {}}
    with pytest.raises(ValueError, match=r"^value: the buffer 0 isn't described as \{dtype, length\} or \{dtype, rows"):
        schema.from_wire(schema.PointsGraphData, message, [b"\0"])


# A buffer reference without the index of its buffer, which no canonical case has.
def test_wire_reference_without_buffer() -> None:
    wire, buffers = schema.to_wire(schema.PointsGraphData())
    wire["value"]["xs"] = {}
    with pytest.raises(ValueError, match=r"^value\.xs\.\$buffer: is missing$"):
        schema.from_wire(schema.PointsGraphData, wire, buffers)


# The descriptions and the bytes of the buffers of a canonical case. Each buffer is its values of a dtype (in its own
# order, with its length or its rows, columns and layout, if given), or its raw bytes with its length or its rows,
# columns and layout.
def _case_buffers(buffers: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[bytes]]:
    descriptions = []
    data = []
    for buffer in buffers:
        dtype = buffer["dtype"]
        if "bytes" in buffer:
            data.append(bytes(buffer["bytes"]))
        elif dtype == "string":
            data.append("".join(f"{text}\0" for text in buffer["values"]).encode("utf-8"))
        else:
            data.append(np.asarray(buffer["values"], dtype=schema._DTYPES[dtype]).tobytes())
        if "rows" in buffer:
            descriptions.append({key: buffer[key] for key in ("dtype", "rows", "columns", "layout")})
        else:
            descriptions.append({"dtype": dtype, "length": buffer.get("length", len(buffer.get("values", [])))})
    return descriptions, data


# A wire value with each buffer reference replaced by its dtype and its values (with 0-based indices, and a matrix as
# its list of rows), so values written with other buffers, bases or layouts compare equal.
def _resolved(value: Any, descriptions: list[dict[str, Any]], buffers: Sequence[bytes | memoryview]) -> Any:
    if isinstance(value, dict):
        if "$buffer" not in value:
            return {key: _resolved(item, descriptions, buffers) for key, item in value.items()}
        index = int(value["$buffer"])
        description = descriptions[index]
        dtype = description["dtype"]
        if dtype == "string":
            values = np.asarray(bytes(buffers[index]).decode("utf-8").split("\0")[:-1], dtype=object)
        else:
            values = np.frombuffer(buffers[index], dtype=schema._DTYPES[dtype])
        if "rows" in description:
            order: Literal["C", "F"] = "C" if description["layout"] == "row_major" else "F"
            return {
                "dtype": dtype,
                "rows": values.reshape(description["rows"], description["columns"], order=order).tolist(),
            }
        if "base" in value:
            values = values - value["base"]
        return {"dtype": dtype, "values": values.tolist()}
    if isinstance(value, list):
        return [_resolved(item, descriptions, buffers) for item in value]
    return value


@pytest.mark.parametrize("case_path", _VALID_CASES, ids=lambda path: path.stem)
def test_round_trip(case_path: Path) -> None:
    _check_round_trip(schema, case_path)


@pytest.mark.parametrize("case_path", _REAL_CASES, ids=lambda path: path.stem)
def test_real_round_trip(case_path: Path) -> None:
    _check_round_trip(real_somegraphs_schema, case_path)


# Read a valid case with a schema module, write it back, and compare.
def _check_round_trip(module: ModuleType, case_path: Path) -> None:
    case = json.loads(case_path.read_text())
    struct_type = getattr(module, case["type"])
    descriptions, buffers = _case_buffers(case["buffers"])
    written = case.get("written", case)
    expected = _resolved(written["value"], *_case_buffers(written["buffers"]))
    message = {"version": module.SCHEMA_VERSION, "buffers": descriptions, "value": case["value"]}
    values = [module.from_wire(struct_type, message, buffers)]
    if case.get("is_default", False):
        values.append(struct_type())
    for value in values:
        wire, written_buffers = module.to_wire(value)
        wire = json.loads(json.dumps(wire))
        assert wire["version"] == module.SCHEMA_VERSION
        assert _resolved(wire["value"], wire["buffers"], written_buffers) == expected


# A path of a canonical case (keys, and 0-based indices) as Python writes it, starting with `value`.
def _python_path(path: list[str | int]) -> str:
    text = "value"
    for part in path:
        if isinstance(part, str):
            text = f"{text}.{part}"
        elif text.endswith("]"):
            text = f"{text[:-1]}, {part}]"
        else:
            text = f"{text}[{part}]"
    return text


# The value of an invalid case: its base case's value with its patches, or its own value.
def _invalid_value(case: dict[str, Any]) -> Any:
    if "base" not in case:
        return case["value"]
    value = json.loads((_ROUND_TRIP / case["base"]).read_text())["value"]
    for patch in case.get("patches", []):
        if "set" in patch:
            path, new_value = patch["set"], patch["to"]
        else:
            path, new_value = patch["remove"], None
        container = value
        for part in path[:-1]:
            container = container[part]
        if "set" in patch:
            container[path[-1]] = new_value
        else:
            del container[path[-1]]
    return value


# The descriptions and the bytes of the buffers of an invalid case: its own, or its base case's, if any.
def _invalid_buffers(case: dict[str, Any]) -> tuple[list[dict[str, Any]], list[bytes]]:
    if "buffers" in case:
        return _case_buffers(case["buffers"])
    if "base" in case:
        return _case_buffers(json.loads((_ROUND_TRIP / case["base"]).read_text())["buffers"])
    return [], []


# The message of an invalid case: its own, or its value in the envelope (of its version and buffer descriptions, if it
# has them).
def _invalid_message(case: dict[str, Any], descriptions: list[dict[str, Any]]) -> Any:
    if "message" in case:
        return case["message"]
    return {
        "version": case.get("version", schema.SCHEMA_VERSION),
        "buffers": case.get("descriptions", descriptions),
        "value": _invalid_value(case),
    }


@pytest.mark.parametrize("case", _INVALID_CASES, ids=lambda case: str(case["name"]))
def test_invalid(case: dict[str, Any]) -> None:
    type_name = case["type"] if "type" in case else json.loads((_ROUND_TRIP / case["base"]).read_text())["type"]
    struct_type = getattr(schema, type_name)
    message = re.sub(r"\{(\d+)\}", lambda match: match[1], case["error"]["message"])
    expected = f"{_python_path(case['error']['path'])}: {message}"
    descriptions, buffers = _invalid_buffers(case)
    with pytest.raises(ValueError, match=f"^{re.escape(expected)}$"):
        schema.from_wire(struct_type, _invalid_message(case, descriptions), buffers)


def test_real_schema_loads() -> None:
    assert all(hasattr(real_somegraphs_schema, name) for name in real_somegraphs_schema.__all__)
    assert real_somegraphs_schema.PointsGraph is not schema.PointsGraph
