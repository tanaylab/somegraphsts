"""
Test the wire form of the generated Python code: ``to_wire`` and ``from_wire`` of the golden module of the fixture
schema (in scripts/test/golden/python), and the canonical wire cases of every language, of the golden module and of
the module of the real schema (in dist/python). Both directories must be in the ``PYTHONPATH``.
"""

# pylint: disable=missing-function-docstring

import json
import re
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import TYPE_CHECKING
from typing import Any
from typing import Literal
from typing import assert_type
from typing import cast

import fixture_somegraphs_schema as schema
import numpy as np
import pandas as pd  # type: ignore[import-untyped]
import pytest
import somegraphs_schema
from scipy.cluster import hierarchy  # type: ignore[import-untyped]

from .utilities import round_trip

if TYPE_CHECKING:
    from somegraphspy import Drawing
    from somegraphspy import GraphFigure

# The canonical wire cases of every language.
_ROUND_TRIP = Path(__file__).parents[1] / "round_trip"

# The valid cases, which every language reads and writes back unchanged.
_VALID_CASES = sorted(path for path in _ROUND_TRIP.glob("*.json") if path.name != "invalid.json")

# The invalid cases, which every language fails to read with the same message, at the same path.
_INVALID_CASES = json.loads((_ROUND_TRIP / "invalid.json").read_text())

# The canonical wire cases of the real schema, one per graph kind.
_REAL_CASES = sorted((Path(__file__).parents[1] / "real_round_trip").glob("*.json"))


# The wire form of a value, with its message parsed.
def _parsed_wire(value: schema.SchemaStruct) -> tuple[dict[str, Any], list[memoryview]]:
    wire, buffers = schema.to_wire(value)
    return json.loads(wire), buffers


def test_wire_arrays() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    data = schema.PointsGraphData(xs=xs, sizes=np.array([1.5], dtype=">f8"), names=["a"])
    wire, buffers = _parsed_wire(data)
    assert wire["value"]["xs"] == {"$buffer": 0}
    assert wire["buffers"][0] == {"dtype": "float32", "length": 2}
    assert np.shares_memory(np.frombuffer(buffers[0], dtype=np.float32), xs)
    assert wire["value"]["sizes"] == {"$buffer": 1}
    assert wire["buffers"][1] == {"dtype": "float64", "length": 1}
    assert bytes(buffers[1]) == np.array([1.5], dtype="<f8").tobytes()
    data.xs = np.arange(4.0)[::2]
    wire, buffers = _parsed_wire(data)
    assert bytes(buffers[0]) == np.array([0.0, 2.0], dtype="<f8").tobytes()
    read = schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    assert read.xs.dtype == np.float64
    assert read.names is not None
    assert read.names.dtype == np.dtype("T")


# A field converts a 64-bit integer array when it is set (see `test_64_bit_integers`), so it is written as `int32`, or
# as `float64` numbers which don't fit in it. One which got into a field around the conversion fails.
def test_wire_64_bit_integers() -> None:
    data = schema.PointsGraphData(
        xs=np.array([-(2**53), 2**53], dtype=np.int64),
        sizes=np.array([2**53], dtype=np.uint64),
        counts=np.array([-(2**31), 2**31 - 1], dtype=np.int64),
        order=np.array([2**31 - 2, 0], dtype=np.uint64),
        matrix=np.array([[1, 2**53], [3, 4]], dtype=np.int64),
    )
    wire, _ = _parsed_wire(data)
    names = ("xs", "sizes", "counts", "order", "matrix")
    dtypes = {name: wire["buffers"][wire["value"][name]["$buffer"]]["dtype"] for name in names}
    assert dtypes == {"xs": "float64", "sizes": "float64", "counts": "int32", "order": "int32", "matrix": "float64"}
    assert round_trip(schema.PointsGraphData, data) == data
    object.__setattr__(data, "_xs", np.array([1, 2], dtype=np.int64))
    with pytest.raises(ValueError, match=r"^value\.xs: has 64-bit integers, which its field converts when it is set$"):
        schema.to_wire(data)


def test_wire_shared_buffers() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    indices = np.array([1, 0], dtype=np.int32)
    data = schema.PointsGraphData(xs=xs, sizes=xs, counts=indices, order=indices, matrix=[[1]])
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"] == [
        {"dtype": "float32", "length": 2},
        {"dtype": "int32", "length": 2},
        {"dtype": "int32", "rows": 1, "columns": 1, "layout": "row_major"},
    ]
    assert len(buffers) == 3
    assert [wire["value"][name] for name in ("xs", "sizes", "counts", "order")] == [
        {"$buffer": 0},
        {"$buffer": 0},
        {"$buffer": 1},
        {"$buffer": 1},
    ]
    read = schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    assert read.sizes is read.xs
    assert read.order is read.counts
    wire["value"]["counts"] = {"$buffer": 0}
    wire["value"]["xs"] = {"$buffer": 1}
    wire["value"]["sizes"] = None
    wire["value"]["order"] = {"$buffer": 0, "base": 1}
    wire["value"]["matrix"] = [[1]]
    buffers = [np.array([2, 1], dtype="<i4").data.cast("B"), buffers[0]]
    wire["buffers"] = [{"dtype": "int32", "length": 2}, {"dtype": "float32", "length": 2}]
    read = schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    assert read.counts.tolist() == [2, 1]
    assert read.order.tolist() == [1, 0]
    assert read.matrix.dtype == np.int32
    reader = schema._WireReader([("int32", (2,), None)], [np.array([2, 1], dtype="<i4").tobytes()])
    reference = {"$buffer": 0, "base": 1}
    first = schema._read_buffer(reference, reader, "value", schema._INDICES, 1)
    assert schema._read_buffer(reference, reader, "value", schema._INDICES, 1) is first


def test_wire_matrices() -> None:
    rows = np.arange(6, dtype=np.float32).reshape(2, 3)
    data = schema.PointsGraphData(matrix=rows, marks=np.asfortranarray(np.array([["a", "b"], ["c", "d"]])))
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"][3] == {"dtype": "float32", "rows": 2, "columns": 3, "layout": "row_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float32), rows)
    assert wire["buffers"][4] == {"dtype": "string", "rows": 2, "columns": 2, "layout": "column_major"}
    assert bytes(buffers[4]) == b"a\0c\0b\0d\0"
    read = schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    assert read.matrix.tolist() == rows.tolist()
    assert read.marks is not None
    assert read.marks.flags.f_contiguous
    assert read.marks.tolist() == [["a", "b"], ["c", "d"]]
    columns = np.asfortranarray(np.arange(6.0).reshape(3, 2))
    data = schema.PointsGraphData(matrix=columns)
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"][3] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float64), columns)
    read = schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    assert read.matrix.flags.f_contiguous
    assert read.matrix.tolist() == columns.tolist()
    data.matrix = np.arange(12.0).reshape(3, 4)[:, ::2]
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"][3]["layout"] == "row_major"
    assert bytes(buffers[3]) == np.array([0, 2, 4, 6, 8, 10], dtype="<f8").tobytes()
    data.matrix = np.asfortranarray(np.array([[1.0, 2.0]], dtype=">f8"))
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"][3]["layout"] == "row_major"
    assert bytes(buffers[3]) == np.array([1, 2], dtype="<f8").tobytes()


# A pandas object is accepted wherever an array is, and is written without a copy when numpy views its memory.
def test_wire_pandas() -> None:
    xs = np.array([1.5, -2], dtype=np.float32)
    columns = np.asfortranarray(np.arange(6.0).reshape(3, 2))
    data = schema.PointsGraphData(xs=pd.Series(xs, copy=False), matrix=pd.DataFrame(columns, copy=False))
    wire, buffers = _parsed_wire(data)
    assert wire["buffers"][0] == {"dtype": "float32", "length": 2}
    assert np.shares_memory(np.frombuffer(buffers[0], dtype=np.float32), xs)
    assert wire["buffers"][3] == {"dtype": "float64", "rows": 3, "columns": 2, "layout": "column_major"}
    assert np.shares_memory(np.frombuffer(buffers[3], dtype=np.float64), columns)
    data.counts = pd.Series([3, 4], dtype="Int64")
    assert data.counts.tolist() == [3, 4]
    data.xs = pd.Series([1, None], dtype="Int64")
    with pytest.raises(ValueError, match=r"^value\.xs\[1\]: is not finite: NaN$"):
        schema.to_wire(data)


def test_wire_tree() -> None:
    linkage_matrix = hierarchy.linkage([[0.0], [10.0], [1.0]], "average")
    data = schema.PointsGraphData(tree=schema.Tree.from_scipy(linkage_matrix, "average"))
    wire, _ = _parsed_wire(data)
    assert len(wire["value"]["tree"]["lefts"]) == 2
    assert wire["value"]["tree"]["sizes"] == [2, 3]
    assert wire["value"]["tree"]["linkage"] == "average"
    assert round_trip(schema.PointsGraphData, data) == data
    empty = schema.PointsGraphData(tree=schema.Tree(linkage_matrix=np.zeros((0, 4)), order=[], linkage="ward"))
    assert round_trip(schema.PointsGraphData, empty) == empty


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
            _tree_data([[0, 1, 1, 2]], [1, 0]),
            "value.tree.order: expected the left-first order of the merges, with leaf 0 at position 0",
        ),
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
    with pytest.raises(ValueError, match=r"^value\.labels\[0\]: expected a str, got int"):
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
    with pytest.raises(ValueError, match=r"^value: expected a SchemaStruct, got int"):
        schema.to_wire(5)  # type: ignore[arg-type]
    # Values which only get into a struct around its checks, which `to_wire` still catches.
    data = schema.PointsGraphData()
    object.__setattr__(data, "_labels", 5)
    with pytest.raises(ValueError, match=r"^value\.labels: expected a sequence, got int"):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    object.__setattr__(data, "tree", 5)
    with pytest.raises(ValueError, match=r"^value\.tree: expected a Tree, got int"):
        schema.to_wire(data)
    data = schema.PointsGraphData()
    object.__setattr__(data, "_xs", 5)
    with pytest.raises(ValueError, match=r"^value\.xs: expected a sequence of numbers, got int"):
        schema.to_wire(data)
    with pytest.raises(ValueError, match=r"^value\.names\[1\]: contains a NUL$"):
        schema.to_wire(schema.PointsGraphData(names=["a", "b\0"]))


# The failures to read which only Python's JSON can produce, or which only Python's API has.
def test_wire_read_failures() -> None:
    wire, buffers = _parsed_wire(schema.PointsGraphData())
    wire["value"]["matrix"] = [[float("inf")]]
    with pytest.raises(ValueError, match=r"^value\.matrix\[0, 0\]: is not finite: Inf$"):
        schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)
    with pytest.raises(ValueError, match="^from_wire: expected a type of the schema, got <class 'int'>$"):
        schema.from_wire(int, "{}")  # type: ignore[type-var]
    with pytest.raises(ValueError, match="^from_wire: expected the JSON text of a message, got dict$"):
        schema.from_wire(schema.PointsGraphData, {})  # type: ignore[arg-type]
    message = {"version": schema.SCHEMA_VERSION, "buffers": [5], "value": {}}
    with pytest.raises(ValueError, match=r"^value: the buffer 0 isn't described as \{dtype, length\} or \{dtype, rows"):
        schema.from_wire(schema.PointsGraphData, json.dumps(message), [b"\0"])


# A buffer reference without the index of its buffer, which no canonical case has.
def test_wire_reference_without_buffer() -> None:
    wire, buffers = _parsed_wire(schema.PointsGraphData())
    wire["value"]["xs"] = {}
    with pytest.raises(ValueError, match=r"^value\.xs\.\$buffer: is missing$"):
        schema.from_wire(schema.PointsGraphData, json.dumps(wire), buffers)


# The calls of the SomeGraphs page go through the driver which `set_driver` sets. They carry values as messages of a
# page. The driver here replies with the text of the message it got.
def test_driver_and_page_messages() -> None:
    with pytest.raises(RuntimeError, match=r"^no driver is set to make the call echo of the SomeGraphs page"):
        schema._call_driver("echo", [])
    call_names: list[str] = []

    def driver(call_name: str, call_arguments: list[Any]) -> Any:
        call_names.append(call_name)
        return json.dumps(call_arguments[0])

    data = schema.PointsGraphData(xs=np.array([1.5, -2], dtype=np.float32), names=["a"])
    schema.set_driver(driver)
    try:
        text = schema._call_driver("echo", [schema._page_message(data, "data")])
    finally:
        schema.set_driver(None)
    assert call_names == ["echo"]
    read = schema._page_message_value(text, schema.PointsGraphData, "data")
    assert read.xs.tolist() == [1.5, -2]
    for text in (None, "[]", '{"message": 1}', '{"message": 1, "buffers": [1]}', '{"message": 1, "buffers": []}'):
        with pytest.raises(ValueError, match=r"^data"):
            schema._page_message_value(text, schema.PointsGraphData, "data")


# The graph operations which the package of the language writes by hand go through the code which
# `set_graph_operations` sets. The code here records each call, and returns the object it works on.
def test_graph_operations() -> None:
    graph = schema.PointsGraph()
    with pytest.raises(
        RuntimeError, match=r"^no code is set to do the graph operation flip_axes \(import somegraphspy\)$"
    ):
        graph.flip_axes()
    calls: list[tuple[str, Any, dict[str, Any]]] = []

    # The same code is set in the fixture's module and in the real one, whose structs are of different classes.
    def operations(operation_name: str, value: Any, arguments: dict[str, Any]) -> Any:
        calls.append((operation_name, value, arguments))
        return value

    entities = somegraphs_schema.VectorEntitiesData()
    schema.set_graph_operations(operations)
    somegraphs_schema.set_graph_operations(operations)
    try:
        assert graph.flip_axes() is graph
        assert graph.flip_axes_in_place() is graph
        assert graph.clone_sharing_data() is graph
        entities.add_hovers(["a"], title="T")
    finally:
        schema.set_graph_operations(None)
        somegraphs_schema.set_graph_operations(None)
    assert calls == [
        ("flip_axes", graph, {}),
        ("flip_axes_in_place", graph, {}),
        ("clone_sharing_data", graph, {}),
        ("add_hovers", entities, {"hovers": ["a"], "title": "T"}),
    ]
    with pytest.raises(RuntimeError, match=r"^no code is set to do the graph operation add_hovers"):
        entities.add_hovers(["a"])


# The drawing methods of a graph go through the code which `set_graph_operations` sets, with every keyword, given or
# left out (`...`). Their results have the types which somegraphspy writes, and mypy checks them by its stub.
def test_drawing_operations() -> None:
    graph = somegraphs_schema.PointsGraph()
    calls: list[tuple[str, Any, dict[str, Any]]] = []

    def operations(operation_name: str, value: Any, arguments: dict[str, Any]) -> Any:
        calls.append((operation_name, value, arguments))
        return operation_name

    png = somegraphs_schema.DrawingFormat.PngFormat
    somegraphs_schema.set_graph_operations(operations)
    try:
        graph.validate()
        figure = assert_type(graph.compile(), "GraphFigure")
        drawing = assert_type(graph.render(format=png, size=(800, None)), "Drawing")
        assert cast(object, figure) == "compile"
        assert cast(object, drawing) == "render"
        graph.show()
        graph.save(format=png, directory=None, base_path="points")
    finally:
        somegraphs_schema.set_graph_operations(None)
    assert calls == [
        ("validate", graph, {}),
        ("compile", graph, {"size": ...}),
        ("render", graph, {"format": png, "size": (800, None)}),
        ("show", graph, {"format": ..., "directory": ..., "base_path": ..., "size": ...}),
        ("save", graph, {"format": png, "directory": None, "base_path": "points", "size": ...}),
    ]
    assert not hasattr(schema.PointsGraph(), "compile")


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
    _check_round_trip(somegraphs_schema, case_path)


# Read a valid case with a schema module, write it back, and compare.
def _check_round_trip(module: ModuleType, case_path: Path) -> None:
    case = json.loads(case_path.read_text())
    struct_type = getattr(module, case["type"])
    descriptions, buffers = _case_buffers(case["buffers"])
    written = case.get("written", case)
    expected = _resolved(written["value"], *_case_buffers(written["buffers"]))
    message = {"version": module.SCHEMA_VERSION, "buffers": descriptions, "value": case["value"]}
    values = [module.from_wire(struct_type, json.dumps(message), buffers)]
    if case.get("is_default", False):
        values.append(struct_type())
    for value in values:
        wire_json, written_buffers = module.to_wire(value)
        wire = json.loads(wire_json)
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
        schema.from_wire(struct_type, json.dumps(_invalid_message(case, descriptions)), buffers)
