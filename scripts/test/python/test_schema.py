"""
Test the generated Python code: the golden module of the fixture schema (in scripts/test/golden/python, which must be
in the ``PYTHONPATH``), and that the module of the real schema (in dist/python) loads.
"""

# pylint: disable=missing-function-docstring

import importlib.util
import json
import re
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

# The canonical wire cases of every language.
_ROUND_TRIP = Path(__file__).parents[1] / "round_trip"

# The valid cases, which every language reads and writes back unchanged.
_VALID_CASES = sorted(path for path in _ROUND_TRIP.glob("*.json") if path.name != "invalid.json")

# The invalid cases, which every language fails to read with the same message, at the same path.
_INVALID_CASES = json.loads((_ROUND_TRIP / "invalid.json").read_text())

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
    assert data.order.dtype == np.int32
    assert data.order.tolist() == [0, 1]
    assert data.matrix == [[1.0, 2.5]]
    assert data.labels == []
    assert data.xs.dtype == np.float32
    assert len(data.xs) == 0
    assert data.counts.dtype == np.int32
    assert data.sizes is None
    assert data.mask is None
    assert data.names is None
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
        data.matrix = [[1, "2"]]  # type: ignore[list-item]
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


# The checks of a field which holds a single index, which no field of the fixture has.
def test_single_index() -> None:
    assert schema._check_scalar_index(3, "value") == 3
    with pytest.raises(ValueError, match=r"^value: does not fit in an int32$"):
        schema._check_scalar_index(2**31, "value")
    reader = schema._WireReader([])
    assert schema._read_scalar_index(3, reader, "value") == 3
    with pytest.raises(ValueError, match=r"^value: does not fit in an int32$"):
        schema._read_scalar_index(2**31, reader, "value")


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


def test_wire_arrays() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    data = schema.PointsGraphData(xs=xs, sizes=np.array([1.5], dtype=">f8"), names=["a"])
    wire, buffers = schema.to_wire(data)
    assert wire["value"]["xs"] == {"$buffer": 0, "dtype": "float32", "length": 2}
    assert np.shares_memory(np.frombuffer(buffers[0], dtype=np.float32), xs)
    assert wire["value"]["sizes"] == {"$buffer": 1, "dtype": "float64", "length": 1}
    assert bytes(buffers[1]) == np.array([1.5], dtype="<f8").tobytes()
    data.xs = np.arange(4.0)[::2]
    wire, buffers = schema.to_wire(data)
    assert bytes(buffers[0]) == np.array([0.0, 2.0], dtype="<f8").tobytes()
    read = schema.from_wire(schema.PointsGraphData, wire, buffers)
    assert read.xs.dtype == np.float64
    assert read.names is not None
    assert read.names.dtype == np.dtype("T")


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
    with pytest.raises(ValueError, match=r"^value\.matrix\[0, 0\]: is not finite: inf$"):
        schema.from_wire(schema.PointsGraphData, wire, buffers)
    with pytest.raises(TypeError, match="^from_wire: expected a type of the schema, got <class 'int'>$"):
        schema.from_wire(int, {})  # type: ignore[type-var]


# The dtype of each buffer which a (wire) value refers to, by its index.
def _buffer_dtypes(value: Any, dtypes: dict[int, str]) -> dict[int, str]:
    if isinstance(value, dict):
        if "$buffer" in value:
            dtypes[int(value["$buffer"])] = value["dtype"]
        else:
            for item in value.values():
                _buffer_dtypes(item, dtypes)
    elif isinstance(value, list):
        for item in value:
            _buffer_dtypes(item, dtypes)
    return dtypes


# The buffers of a canonical case, each of the dtype its references in the case's value give.
def _case_buffers(value: Any, buffers: list[list[Any]]) -> list[bytes]:
    dtypes = _buffer_dtypes(value, {})
    return [
        (
            "".join(f"{text}\0" for text in values).encode("utf-8")
            if dtypes[index] == "string"
            else np.asarray(values, dtype=schema._DTYPES[dtypes[index]]).tobytes()
        )
        for index, values in enumerate(buffers)
    ]


@pytest.mark.parametrize("case_path", _VALID_CASES, ids=lambda path: path.stem)
def test_round_trip(case_path: Path) -> None:
    case = json.loads(case_path.read_text())
    struct_type = getattr(schema, case["type"])
    buffers = _case_buffers(case["value"], case["buffers"])
    written = case.get("written", case)
    expected_wire = {"version": schema.SCHEMA_VERSION, "value": written["value"]}
    expected_buffers = _case_buffers(written["value"], written["buffers"])
    value = schema.from_wire(struct_type, {"version": schema.SCHEMA_VERSION, "value": case["value"]}, buffers)
    wire, written_buffers = schema.to_wire(value)
    assert json.loads(json.dumps(wire)) == expected_wire
    assert [bytes(buffer) for buffer in written_buffers] == expected_buffers
    if case.get("is_default", False):
        wire, written_buffers = schema.to_wire(struct_type())
        assert json.loads(json.dumps(wire)) == expected_wire
        assert [bytes(buffer) for buffer in written_buffers] == expected_buffers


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


# The message of an invalid case: its own, or its value in the envelope (of its version, if it has one).
def _invalid_message(case: dict[str, Any]) -> Any:
    if "message" in case:
        return case["message"]
    return {"version": case.get("version", schema.SCHEMA_VERSION), "value": _invalid_value(case)}


# The buffers of an invalid case: its own (as values, of the dtypes its value refers to, or as bytes), or its base
# case's.
def _invalid_buffers(case: dict[str, Any]) -> list[bytes]:
    if "byte_buffers" in case:
        return [bytes(values) for values in case["byte_buffers"]]
    if "buffers" in case:
        return _case_buffers(_invalid_value(case), case["buffers"])
    base = json.loads((_ROUND_TRIP / case["base"]).read_text())
    return _case_buffers(base["value"], base["buffers"])


@pytest.mark.parametrize("case", _INVALID_CASES, ids=lambda case: str(case["name"]))
def test_invalid(case: dict[str, Any]) -> None:
    type_name = case["type"] if "type" in case else json.loads((_ROUND_TRIP / case["base"]).read_text())["type"]
    struct_type = getattr(schema, type_name)
    message = re.sub(r"\{(\d+)\}", lambda match: match[1], case["error"]["message"])
    expected = f"{_python_path(case['error']['path'])}: {message}"
    with pytest.raises(ValueError, match=f"^{re.escape(expected)}$"):
        schema.from_wire(struct_type, _invalid_message(case), _invalid_buffers(case))


def test_real_schema_loads() -> None:
    spec = importlib.util.spec_from_file_location("real_somegraphs_schema", _REAL_SCHEMA)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert all(hasattr(module, name) for name in module.__all__)
