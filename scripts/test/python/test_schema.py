"""
Test the generated Python code: the golden module of the fixture schema (in scripts/test/golden/python), and that the
module of the real schema (in dist/python) loads. Both directories must be in the ``PYTHONPATH``. Their wire form is
tested by ``test_wire``.
"""

# pylint: disable=missing-function-docstring

import importlib
import json
import shutil
from pathlib import Path

import fixture_somegraphs_schema as schema
import jedi  # type: ignore[import-untyped]
import numpy as np
import pandas as pd  # type: ignore[import-untyped]
import pytest
import somegraphs_schema
from scipy.cluster import hierarchy  # type: ignore[import-untyped]

from .utilities import round_trip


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
    assert data.xs.dtype == np.int32
    assert data.xs.tolist() == [0, 1]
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
    with pytest.raises(ValueError, match="^Shape is abstract: construct one of its members$"):
        schema.Shape()
    with pytest.raises(ValueError, match="^Graph is abstract"):
        schema.Graph()  # type: ignore[abstract]


def test_graphs() -> None:
    graph = schema.PointsGraph()
    assert isinstance(graph, schema.Graph)
    assert isinstance(graph.data, schema.PointsGraphData)
    assert isinstance(graph.configuration, schema.PointsGraphConfiguration)
    titled = schema.PointsGraph(configuration=schema.PointsGraphConfiguration(title="T"))
    assert titled.configuration.title == "T"


def test_bare_graph_prints_its_kind_and_a_hint() -> None:
    assert repr(somegraphs_schema.PointsGraph()) == "PointsGraph (use .show() to show the graph)"
    assert repr(somegraphs_schema.HeatmapGraph()) == "HeatmapGraph (use .show() to show the graph)"
    assert not hasattr(somegraphs_schema.PointsGraph(), "_repr_mimebundle_")
    assert repr(somegraphs_schema.PointsGraphConfiguration()).startswith("PointsGraphConfiguration(")


def test_enums_module_lists_every_enum(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # A package which vendors the 2 modules, as the Python package does, with the list of the enums as its `enums`.
    package = tmp_path / "vendoring"
    package.mkdir()
    (package / "__init__.py").write_text("")
    directory = Path(somegraphs_schema.__file__).parent
    shutil.copy(directory / "somegraphs_schema.py", package / "somegraphs_schema.py")
    shutil.copy(directory / "somegraphs_enums.py", package / "enums.py")
    monkeypatch.syspath_prepend(str(tmp_path))
    vendored_schema = importlib.import_module("vendoring.somegraphs_schema")
    enums = importlib.import_module("vendoring.enums")
    base = vendored_schema.SchemaEnum
    expected = sorted(
        name
        for name, value in vars(vendored_schema).items()
        if isinstance(value, type) and issubclass(value, base) and value is not base
    )
    assert enums.__all__ == expected
    assert all(getattr(enums, name) is getattr(vendored_schema, name) for name in expected)
    assert sorted(_completions("from vendoring import enums\nenums.", tmp_path)) == expected
    values = _completions("from vendoring import enums\nenums.LineStyle.", tmp_path)
    assert sorted(member.name for member in enums.LineStyle) == sorted(set(values) & set(vars(enums.LineStyle)))


def test_builders() -> None:
    configuration = schema.PointsGraphConfiguration(title="T")
    built = schema.points_graph(xs=[1, 2], counts=[3, 4], configuration=configuration)
    constructed = schema.PointsGraph(data=schema.PointsGraphData(xs=[1, 2], counts=[3, 4]), configuration=configuration)
    assert schema.to_wire(built) == schema.to_wire(constructed)
    assert schema.to_wire(schema.points_graph()) == schema.to_wire(schema.PointsGraph())
    with pytest.raises(TypeError, match="ys"):
        schema.points_graph(ys=[1])  # type: ignore[call-arg]  # pylint: disable=unexpected-keyword-arg


def test_shared_fields() -> None:
    hover_formats: list[schema.BaseHoverFormat] = [schema.NumberFormat(), schema.PercentFormat(digits=1)]
    for hover_format in hover_formats:
        hover_format.digits = 3
        assert hover_format.digits == 3
    with pytest.raises(ValueError, match="NumberFormat.digits"):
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


# Each element of a list of structs may be a tuple of the struct's fields.
def test_tuple_elements() -> None:
    data = schema.PointsGraphData(polygon=[(1, 2), schema.Point(x=3, y=4)], edges=[(0, 1)])
    assert data.polygon == [schema.Point(x=1, y=2), schema.Point(x=3, y=4)]
    assert data.edges == [schema.Edge(source=0, target=1)]
    with pytest.raises(ValueError, match=r"PointsGraphData\.edges\[0\]"):
        schema.PointsGraphData(edges=[(1, 2, 3)])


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
    assert json.loads(wire)["value"]["matrix_hover_lines"] == [{"kind": "MatrixHoverTexts", "texts": {"$buffer": 6}}]
    assert round_trip(schema.PointsGraphData, data) == data


def test_array_shorthand_errors() -> None:
    data = schema.PointsGraphData()
    expected = r"expected a HoverLine \(or one of its shorthands\), got"
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[1\]: {expected} list: \[True\]$"):
        data.hover_lines = [["a"], [True]]
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} str: 'ab'$"):
        data.hover_lines = ["ab"]
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} list: \[\]$"):
        data.hover_lines = [[]]
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} ndarray"):
        data.hover_lines = [np.array([], dtype=str)]
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} list: \[\['a'\]\]$"):
        data.hover_lines = [[["a"]]]
    with pytest.raises(ValueError, match=rf"^PointsGraphData\.hover_lines\[0\]: {expected} ndarray"):
        data.hover_lines = [np.array([["a"]])]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix_hover_lines\[0\]: expected a MatrixHoverLine"):
        data.matrix_hover_lines = [["a"]]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hover_lines: expected a sequence, got str"):
        data.hover_lines = "ab"
    with pytest.raises(ValueError, match=r"^HoverTexts\.texts\[1\]: expected a str, got int: 1$"):
        data.hover_lines = [["a", 1]]  # type: ignore[list-item]
    with pytest.raises(ValueError, match=r"^HoverTexts\.texts\[1\]: expected a str, got float: nan$"):
        data.hover_lines = [pd.Categorical(["a", None])]


# A union may be a member of another union. A log format holds a format which isn't a log format.
def test_nested_unions() -> None:
    configuration = schema.PointsGraphConfiguration(
        hover_format=schema.LogFormat(format=schema.PercentFormat(digits=2), log_base=2)
    )
    assert issubclass(schema.PercentFormat, schema.BaseHoverFormat)
    assert issubclass(schema.BaseHoverFormat, schema.HoverFormat)
    assert not issubclass(schema.LogFormat, schema.BaseHoverFormat)
    assert round_trip(schema.PointsGraphConfiguration, configuration) == configuration
    with pytest.raises(
        ValueError, match=r"^LogFormat\.format: expected a BaseHoverFormat \(or one of its shorthands\)"
    ):
        schema.LogFormat(format=schema.LogFormat(format=schema.NumberFormat()))  # type: ignore[arg-type]
    with pytest.raises(ValueError, match=r"^BaseHoverFormat is abstract: construct one of its members$"):
        schema.BaseHoverFormat()  # type: ignore[abstract]


def test_arrays() -> None:
    data = schema.PointsGraphData(xs=[1, 2.5])
    assert data.xs.dtype == np.float32
    assert data.xs.tolist() == [1.0, 2.5]
    data.xs = [1, -2]
    assert data.xs.dtype == np.int32
    assert data.xs.tolist() == [1, -2]
    data.xs = [1, 2**31]
    assert data.xs.dtype == np.float32
    data.xs = [1.0, 2.0]
    assert data.xs.dtype == np.float32
    data.matrix = [[1, 2], [3, 4]]
    assert data.matrix.dtype == np.int32
    assert data.matrix.tolist() == [[1, 2], [3, 4]]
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
    data.counts = np.array([7], dtype=np.uint32)
    assert data.counts.dtype == np.uint32
    data.order = np.array([1, 0], dtype=np.int16)
    assert data.order.dtype == np.int16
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
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.title: expected a str, got int: 1$"):
        configuration.title = 1  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.is_shown: expected a bool"):
        configuration.is_shown = 1  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.width: expected an int, got bool"):
        configuration.width = True
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.mode: expected a Mode, got str"):
        configuration.mode = "fast"  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.palette: expected a Palette \(or one of its"):
        configuration.palette = 5  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphConfiguration\.shape: expected a Shape"):
        configuration.shape = "round"  # type: ignore[assignment]
    with pytest.raises(
        ValueError, match=r"^PointsGraphConfiguration\.box: expected a Box \(or a tuple of its 2 fields\)"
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
    with pytest.raises(ValueError, match=r"^CategoricalPalette\.colors\[0\]: expected a str"):
        configuration.palette = {"A": 1}
    with pytest.raises(ValueError, match=r"^ContinuousPalette\.values\[0\]: expected a "):
        configuration.palette = [("A", "red")]
    data = schema.PointsGraphData()
    with pytest.raises(ValueError, match=r"^PointsGraphData\.order\[1\]: expected a \(0-based\) index, got int: -1$"):
        data.order = [0, -1]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.order: expected a sequence of integers, got str"):
        data.order = "01"
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[0, 1\]: expected a float"):
        data.matrix = [[1, "2"]]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.tree: expected a Tree"):
        data.tree = 1  # type: ignore[assignment]


def test_array_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs\[1\]: expected a float, got bool"):
        data.xs = [1, True]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs: expected a sequence of numbers, got str"):
        data.xs = "12"
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs: expected a 1-dimensional array of numbers"):
        data.xs = np.zeros((2, 2))
    with pytest.raises(ValueError, match=r"^PointsGraphData\.sizes: expected a 1-dimensional array of numbers"):
        data.sizes = np.array([True])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs\[1\]: does not fit in a float32$"):
        data.xs = [0, 1e39]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.counts: expected a 1-dimensional array of integers"):
        data.counts = np.array([1.0])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.counts\[0\]: does not fit in an int32$"):
        data.counts = [2**31]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.order\[1\]: expected a \(0-based\) index, got int16: "):
        data.order = np.array([0, -1], dtype=np.int16)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.mask\[0\]: expected a bool, got int"):
        data.mask = [1]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.names: expected a 1-dimensional array of strings"):
        data.names = np.array([1])


# A field converts a 64-bit integer array when it is set, since no dtype of the wire holds 64-bit integers: to `int32`,
# or for numbers which don't fit in it, to `float64`, which holds integers exactly up to 2**53.
def test_64_bit_integers() -> None:
    data = schema.PointsGraphData(
        xs=np.array([-(2**53), 2**53], dtype=np.int64),
        counts=np.array([-(2**31), 2**31 - 1], dtype=np.int64),
        order=np.array([2**31 - 2, 0], dtype=np.uint64),
        matrix=np.array([[1, 2**53], [3, 4]], dtype=np.int64),
        hovers=np.array([1, 2], dtype=np.uint64),
    )
    assert data.xs.dtype == np.float64
    assert data.xs.tolist() == [-(2**53), 2**53]
    assert data.counts.dtype == np.int32
    assert data.counts.tolist() == [-(2**31), 2**31 - 1]
    assert data.order.dtype == np.int32
    assert data.matrix.dtype == np.float64
    assert data.hovers is not None
    assert data.hovers.dtype == np.int32
    data.xs = np.array([1, -2], dtype=np.int64)
    assert data.xs.dtype == np.int32
    assert data.xs.tolist() == [1, -2]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs\[1\]: does not fit exactly in a float64$"):
        data.xs = np.array([1, 2**53 + 1], dtype=np.int64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.xs\[0\]: does not fit exactly in a float64$"):
        data.xs = np.array([-(2**53) - 1], dtype=np.int64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.sizes\[0\]: does not fit exactly in a float64$"):
        data.sizes = np.array([2**64 - 1], dtype=np.uint64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[0, 1\]: does not fit exactly in a float64$"):
        data.matrix = np.array([[1, 2**53 + 1]], dtype=np.int64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.counts\[0\]: does not fit in an int32$"):
        data.counts = np.array([-(2**31) - 1], dtype=np.int64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.counts\[0\]: does not fit in an int32$"):
        data.counts = np.array([2**63], dtype=np.uint64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.order\[0\]: does not fit in an int32$"):
        data.order = np.array([2**31], dtype=np.int64)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.order\[0\]: expected a \(0-based\) index, got int32: "):
        data.order = np.array([-1], dtype=np.int64)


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
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix: expected a 2-dimensional array of numbers"):
        data.matrix = np.zeros(2)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix: expected a 2-dimensional array of numbers"):
        data.matrix = np.array([[True]])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix: expected a sequence of rows of numbers, got int"):
        data.matrix = 1
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[1\]: expected a sequence, got float"):
        data.matrix = [[1], 2.0]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[1\]: has 1 elements, but the first row has 2$"):
        data.matrix = [[1, 2], [3]]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.matrix\[0, 1\]: does not fit in a float32$"):
        data.matrix = [[1, 1e39]]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.marks\[0, 0\]: expected a str, got int"):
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
    prefix = "import fixture_somegraphs_schema as schema\ngraph = schema.PointsGraph()\n"
    configuration = _completions(prefix + "graph.configuration.")
    assert sorted(configuration) == sorted(schema.PointsGraphConfiguration.__match_args__)
    assert configuration["title"] == "The title."
    assert configuration["palette"] == "The palette."
    assert sorted(_completions(prefix + "graph.data.selection.")) == ["x0", "x1"]
    assert not _completions(prefix + "graph.configuration.palette.")
    assert list(_completions(prefix + "schema.PointsGraphConfiguration(pa")) == ["palette="]


def test_real_completion() -> None:
    prefix = "import somegraphs_schema as schema\ngraph = schema.PointsGraph()\n"
    directory = Path(somegraphs_schema.__file__).parent
    configuration = _completions(prefix + "graph.configuration.", directory)
    assert sorted(configuration) == sorted(somegraphs_schema.PointsGraphConfiguration.__match_args__)
    assert configuration["figure"] == "How to size the overall figure."
    colors = _completions(prefix + "graph.configuration.points.colors.", directory)
    assert sorted(colors) == sorted(somegraphs_schema.ColorsConfiguration.__match_args__)
    assert not _completions(prefix + "graph.configuration.points.colors.palette.", directory)
    assert list(_completions(prefix + "schema.PointsGraphConfiguration(same", directory)) == ["same_scale="]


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
    with pytest.raises(ValueError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
        schema.Tree(linkage_matrix=np.zeros((2, 3)), order=[0, 1, 2], linkage="ward")
    with pytest.raises(ValueError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
        schema.Tree(linkage_matrix=linkage_matrix, order=[0, 1], linkage="ward")
    with pytest.raises(ValueError, match=r"^Tree\.order\[0\]: expected a \(0-based\) index"):
        schema.Tree(linkage_matrix=linkage_matrix, order=[-1, 0, 1], linkage="ward")
    with pytest.raises(ValueError, match=r"^Tree\.order: expected a sequence, got int"):
        schema.Tree(linkage_matrix=linkage_matrix, order=3, linkage="ward")  # type: ignore[arg-type]
    assert schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[], linkage="ward").order == []
    assert schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[0], linkage="ward").order == [0]
    with pytest.raises(ValueError, match=r"^Tree: expected an \(n - 1\) x 4 linkage matrix and n leaves"):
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
    with pytest.raises(ValueError, match=r"^PointsGraphData\.names\[1\]: expected a str, got float: nan$"):
        data.names = pd.Categorical(["a", None])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.names\[1\]: expected a str, got NAType: <NA>$"):
        data.names = pd.Series(["a", None], dtype="string")
    with pytest.raises(ValueError, match=r"^PointsGraphData\.marks\[1, 1\]: expected a str, got float: nan$"):
        data.marks = pd.DataFrame({"x": pd.Categorical(["a", "b"]), "y": pd.Categorical(["c", None])})
    with pytest.raises(ValueError, match=r"^PointsGraphData\.names: expected a 1-dimensional array of strings"):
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
    descriptions = json.loads(wire)["buffers"]
    assert descriptions[4] == {"dtype": "string", "length": 3}
    assert bytes(buffers[4]) == b"a\0b\0a\0"
    assert descriptions[5] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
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


def test_from_wire_of_a_union() -> None:
    graph = schema.PointsGraph()
    wire, buffers = schema.to_wire(graph)
    read = schema.from_wire(schema.Graph, wire, buffers)
    assert isinstance(read, schema.PointsGraph)
    assert read == graph


def test_match_args() -> None:
    graph = schema.PointsGraph()
    assert schema.PointsGraph.__match_args__ == ("data", "configuration")
    assert [getattr(graph, name) for name in graph.__match_args__] == [graph.data, graph.configuration]


def test_numbers_or_strings_errors() -> None:
    data = schema.PointsGraphData()
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a number$"):
        data.hovers = [1, "a"]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a string$"):
        data.hovers = np.array(["a", 1], dtype=object)
    with pytest.raises(ValueError, match=r"^PointsGraphData\.cell_hovers\[1, 0\]: expected a string$"):
        data.cell_hovers = [["a"], [1]]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[0\]: expected a float or a str, got bool"):
        data.hovers = [True]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a float or a str, got NoneType"):
        data.hovers = ["a", None]  # type: ignore[assignment]
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a string$"):
        data.hovers = pd.Categorical(["a", None])
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers\[1\]: expected a float or a str, got NAType"):
        data.hovers = pd.Series(["a", None], dtype="string")
    with pytest.raises(ValueError, match=r"^PointsGraphData\.hovers: expected a 1-dimensional array of numbers or str"):
        data.hovers = np.array([True])
    with pytest.raises(
        ValueError, match=r"^PointsGraphData\.cell_hovers: expected a 2-dimensional array of numbers or"
    ):
        data.cell_hovers = np.array([[True]])
    with pytest.raises(
        ValueError, match=r"^PointsGraphData\.hovers: expected a sequence of numbers or strings, got int"
    ):
        data.hovers = 1
    with pytest.raises(ValueError, match=r"^value\.hovers\[1\]: is not finite: NaN$"):
        schema.to_wire(schema.PointsGraphData(hovers=[1, float("nan")]))
    with pytest.raises(ValueError, match=r"^value\.hovers: is empty$"):
        schema.to_wire(schema.PointsGraphData(hovers=[]))


def test_real_schema_loads() -> None:
    assert all(hasattr(somegraphs_schema, name) for name in somegraphs_schema.__all__)
