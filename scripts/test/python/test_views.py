"""
Test the views of the module of the real schema (in dist/python, which must be in the ``PYTHONPATH``): the objects of a
graph which play one role in it, as the methods of the graph classes return them.
"""

# pylint: disable=missing-function-docstring

import base64
import json
import re
from collections.abc import Callable
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import somegraphs_schema as schema

# The views of each graph kind, as the views file gives them.
_VIEWS: dict[str, dict[str, dict[str, Any]]] = json.loads(
    (Path(__file__).parents[3] / "schema" / "somegraphs.views.json").read_text(encoding="utf8")
)["views"]

# Each view of each graph kind, by their names.
_GRAPH_VIEWS = [(graph_kind, view_name) for graph_kind, views in _VIEWS.items() for view_name in views]

# The roles which any part may have.
_PART_ROLES = sorted({role for views in _VIEWS.values() for view in views.values() for role in view.get("roles", {})})

# The types of the views, whose fields can't be assigned to.
_VIEW_TYPES = (
    schema.VectorDataFields,
    schema.MatrixDataFields,
    schema.AxisConfigurationFields,
    schema.ColorsConfigurationFields,
    schema.SizesConfigurationFields,
    schema.MatrixConfigurationFields,
    schema.VectorFields,
    schema.MatrixFields,
    schema.PartFields,
    schema.HeatmapSide,
)

# The placement which the fake driver replies with.
_PLACEMENT = schema.HeatmapGraphPlacement(
    rows=schema.SidePlacement(order=[1, 0], hclust=None),
    columns=schema.SidePlacement(order=[0, 2, 1], hclust=None),
)


# The text of the message of a page of a value, as the SomeGraphs page writes it.
def _page_message_text(value: schema.SchemaStruct) -> str:
    wire_json, buffers = schema.to_wire(value)
    message = json.loads(wire_json)
    return json.dumps({"message": message, "buffers": [base64.b64encode(buffer).decode("ascii") for buffer in buffers]})


# The calls which a fake driver got. It replies to each with `_PLACEMENT`. The driver is cleared after the test.
@pytest.fixture(name="driver_calls")
def fixture_driver_calls() -> Iterator[list[tuple[str, list[Any]]]]:
    calls: list[tuple[str, list[Any]]] = []

    def driver(call_name: str, call_arguments: list[Any]) -> Any:
        calls.append((call_name, call_arguments))
        return {"placement": _page_message_text(_PLACEMENT)}

    schema.set_driver(driver)
    try:
        yield calls
    finally:
        schema.set_driver(None)


def test_vector_view_holds_the_graphs_objects() -> None:
    graph = schema.PointsGraph()
    x_axis = graph.x_axis_vector_fields()
    assert x_axis.data.values is graph.data.x
    assert x_axis.data.entities is graph.data.points.entities
    assert x_axis.configuration.axis is graph.configuration.x_axis
    x_axis.data.values.title = "X"
    assert graph.data.x.title == "X"


# The suffix of the name of the method which returns a view of each kind, after the name of the view. A view of a list
# of parts is named after its part instead.
_GET_SUFFIXES = {
    "axis": "_vector_fields",
    "colors": "_vector_fields",
    "sizes": "_vector_fields",
    "entities": "_entities",
    "arrangement": "",
    "side": "",
    "vector_data": "_vector_data_fields",
    "matrix": "_matrix_fields",
    "annotations": "_colors_vector_fields",
}


# The methods of a view in its graph class: the one which returns the view, and the one which appends a part, if any.
# These are the names which `view_method_names` (in `scripts/generator/load_views.ts`) gives.
def _view_method_names(view_name: str, view: dict[str, Any]) -> tuple[str, str | None]:
    kind = view["view"]
    if kind == "parts":
        return f"{view['part']}_part_fields", f"add_{view['part']}"
    return view_name + _GET_SUFFIXES[kind], f"add_{view['part']}" if kind == "annotations" else None


# The name of the class of the views of the parts of a view of a list of parts (e.g. `LinePartFields` of `line`). This
# is the name which `part_fields_name` (in `scripts/generator/load_views.ts`) gives.
def _part_fields_name(part: str) -> str:
    return "".join(word.capitalize() for word in part.split("_")) + "PartFields"


# The object which a path of the views file (e.g. `data.points.entities`) leads to.
def _at(root: Any, path: str) -> Any:
    for field in path.split("."):
        root = getattr(root, field)
    return root


# Check that no field of a view, nor of the views it holds, can be assigned to or deleted.
def _check_read_only(view: Any) -> None:
    view_type = type(view).__name__
    for name in [name for base in type(view).__mro__ for name in getattr(base, "__slots__", ()) if name[0] != "_"]:
        value = getattr(view, name)
        with pytest.raises(AttributeError, match=rf"^{view_type}\.{name} can't be assigned to$"):
            setattr(view, name, value)
        with pytest.raises(AttributeError, match=rf"^{view_type}\.{name} can't be deleted$"):
            delattr(view, name)
        if isinstance(value, _VIEW_TYPES):
            _check_read_only(value)


# Check that a view of a vector (of the `kind` of `axis`, `colors` or `sizes`) holds the graph's own objects.
def _check_vector_fields(fields: Any, kind: str, values: Any, entities: Any, configuration: Any) -> None:
    assert fields.data.values is values
    assert fields.data.entities is entities
    if kind == "axis":
        assert fields.configuration.axis is configuration
    elif kind == "colors":
        assert fields.configuration.colors is configuration
        assert fields.configuration.scale is configuration.scale
    else:
        assert kind == "sizes", f"unknown kind of vector view: {kind}"
        assert fields.configuration.sizes is configuration
        assert fields.configuration.scale is configuration.scale
    _check_read_only(fields)


# Check that asking the view of a list for an index past its end fails, naming the list.
def _check_bad_index(graph: Any, get: Callable[..., Any], array_path: str, size: int) -> None:
    path = re.escape(f"{type(graph).__name__}.{array_path}")
    with pytest.raises(ValueError, match=rf"^no {path}\[{size}\] \(there are {size}\)$"):
        get(index=size)


# Check a view of a single role, which its method returns, holds the graph's own objects.
def _check_single_view(graph: Any, view: dict[str, Any], fields: Any) -> None:
    kind = view["view"]
    if kind == "entities":
        assert fields is _at(graph, view["entities"])
    elif kind == "arrangement":
        assert fields is _at(graph, view["arrangement"])
    elif kind == "side":
        assert fields.graph is graph
        assert fields.data() is _at(graph, view["data"])
        assert fields.configuration() is _at(graph, view["configuration"])
        _check_read_only(fields)
    elif kind == "vector_data":
        assert fields.values is _at(graph, view["values"])
        assert fields.entities is _at(graph, view["entities"])
        _check_read_only(fields)
    elif kind == "matrix":
        assert fields.data.values is _at(graph, view["values"])
        assert fields.data.entities is _at(graph, view["entities"])
        assert fields.data.rows_entities is _at(graph, view["rows"])
        assert fields.data.columns_entities is _at(graph, view["columns"])
        assert fields.configuration.colors is _at(graph, view["configuration"])
        assert fields.configuration.scale is fields.configuration.colors.scale
        _check_read_only(fields)
    else:
        values, entities, configuration = (_at(graph, view[key]) for key in ("values", "entities", "configuration"))
        _check_vector_fields(fields, kind, values, entities, configuration)


# Check a view of a list of annotations: adding one returns its index, and its view holds the graph's own objects.
def _check_annotations_view(graph: Any, view: dict[str, Any], get: Callable[..., Any], add: Callable[[], Any]) -> None:
    assert add() == 0
    annotation = _at(graph, view["array"])[0]
    values, configuration = (_at(annotation, view[key]) for key in ("values", "configuration"))
    _check_vector_fields(get(index=0), "colors", values, _at(graph, view["entities"]), configuration)


# Check a view of a list of parts: adding one returns its view, which holds the graph's own objects, and has exactly
# the roles of the part.
def _check_parts_view(graph: Any, view: dict[str, Any], get: Callable[..., Any], add: Callable[[], Any]) -> None:
    added = add()
    assert type(added).__name__ == _part_fields_name(view["part"])
    part = _at(graph, view["array"])[0]
    fields = get(index=0)
    assert type(fields) is type(added)
    assert fields.graph is graph
    assert fields.index == 0
    assert fields.data is part
    assert fields.entities is _at(part, view["entities"])
    for role in _PART_ROLES:
        role_view = view["roles"].get(role)
        if role_view is None:
            with pytest.raises(AttributeError, match=rf"^no {role} role for {type(part).__name__}$"):
                getattr(fields, role)
        else:
            values, configuration = _at(part, role_view["values"]), _at(graph, role_view["configuration"])
            _check_vector_fields(getattr(fields, role), role_view["view"], values, fields.entities, configuration)
        with pytest.raises(AttributeError, match=rf"^{type(fields).__name__}\.{role} can't be assigned to$"):
            setattr(fields, role, None)
    _check_read_only(fields)


@pytest.mark.parametrize(("graph_kind", "view_name"), _GRAPH_VIEWS)
def test_every_view_holds_the_graphs_objects(graph_kind: str, view_name: str) -> None:
    view = _VIEWS[graph_kind][view_name]
    graph = getattr(schema, graph_kind)()
    get_name, add_name = _view_method_names(view_name, view)
    get = getattr(graph, get_name)
    if add_name is None:
        _check_single_view(graph, view, get())
        return
    if view["view"] == "annotations":
        _check_annotations_view(graph, view, get, getattr(graph, add_name))
    else:
        _check_parts_view(graph, view, get, getattr(graph, add_name))
    _check_bad_index(graph, get, view["array"], 1)


def test_annotations_views() -> None:
    graph = schema.HeatmapGraph()
    assert graph.add_rows_annotation() == 0
    assert graph.add_rows_annotation(schema.AnnotationData(is_shown=False)) == 1
    annotation = graph.data.rows.annotations[1]
    assert not annotation.is_shown
    colors = graph.rows_annotations_colors_vector_fields(index=1)
    assert colors.data.values is annotation.values
    assert colors.data.entities is graph.data.rows.entities
    assert colors.configuration.colors is annotation.colors
    with pytest.raises(ValueError, match=r"^no HeatmapGraph\.data\.rows\.annotations\[2\] \(there are 2\)$"):
        graph.rows_annotations_colors_vector_fields(index=2)


def test_parts_views() -> None:
    graph = schema.LinesGraph()
    first = graph.add_line()
    assert isinstance(first, schema.LinePartFields)
    assert first.graph is graph
    assert first.index == 0
    assert first.data is graph.data.lines[0]
    second = graph.add_line(schema.LineData(name="second"))
    assert second.index == 1
    line = graph.line_part_fields(index=1)
    assert line.data is graph.data.lines[1]
    assert line.entities is line.data.points
    assert line.x.data.values is line.data.x
    assert line.x.data.entities is line.data.points
    assert line.y.configuration.axis is graph.configuration.y_axis
    with pytest.raises(AttributeError, match=r"^no values role for LineData$"):
        _ = line.values
    assert line.name == "second"
    line.name = "renamed"
    assert graph.data.lines[1].name == "renamed"
    with pytest.raises(ValueError, match=r"^no LinesGraph\.data\.lines\[2\] \(there are 2\)$"):
        graph.line_part_fields(index=2)
    with pytest.raises(ValueError, match=r"LinesGraph\.data\.lines\[2\]"):
        graph.add_line(1)  # type: ignore[arg-type]
    assert len(graph.data.lines) == 2


def test_no_view_can_be_assigned_to() -> None:
    x_axis = schema.PointsGraph().x_axis_vector_fields()
    with pytest.raises(AttributeError, match=r"^VectorFields\.data can't be assigned to$"):
        x_axis.data = None  # type: ignore[assignment]
    with pytest.raises(AttributeError, match=r"^VectorDataFields\.title can't be assigned to$"):
        x_axis.data.title = "X"
    with pytest.raises(AttributeError, match=r"^VectorFields\.data can't be deleted$"):
        del x_axis.data
    line = schema.LinesGraph().add_line()
    with pytest.raises(AttributeError, match=r"^LinePartFields\.index can't be assigned to$"):
        line.index = 1
    with pytest.raises(AttributeError, match=r"^LinePartFields\.x can't be assigned to$"):
        line.x = line.y  # type: ignore[misc]
    with pytest.raises(AttributeError, match=r"^HeatmapSide\.is_rows can't be assigned to$"):
        schema.HeatmapGraph().rows_side().is_rows = False


def test_placement_asks_the_driver(driver_calls: list[tuple[str, list[Any]]]) -> None:
    graph = schema.HeatmapGraph()
    rows = graph.rows_side().placement()
    assert list(rows.order) == [1, 0]
    assert rows.hclust is None
    assert list(graph.columns_side().placement().order) == [0, 2, 1]
    assert len(driver_calls) == 2
    call_name, call_arguments = driver_calls[0]
    assert call_name == "place_heatmap"
    (message,) = call_arguments
    buffers = [base64.b64decode(buffer) for buffer in message["buffers"]]
    graph_json = json.dumps(message["message"])
    assert isinstance(schema.from_wire(schema.HeatmapGraph, graph_json, buffers), schema.HeatmapGraph)


def test_placement_without_a_driver_names_the_package() -> None:
    with pytest.raises(RuntimeError, match=r"^no driver is set .* \(import somegraphspy\)$"):
        schema.HeatmapGraph().rows_side().placement()


@pytest.mark.parametrize(
    "reply",
    [
        None,
        {},
        {"placement": 1},
        {"placement": "[]"},
        {"placement": '{"message": 1}'},
        {"placement": '{"message": 1, "buffers": []}'},
    ],
)
def test_placement_refuses_a_reply_which_isnt_a_placement(reply: Any) -> None:
    schema.set_driver(lambda call_name, call_arguments: reply)
    try:
        with pytest.raises(ValueError, match=r"^placement"):
            schema.HeatmapGraph().rows_side().placement()
    finally:
        schema.set_driver(None)


def test_part_at() -> None:
    parts = ["first", "second"]
    assert schema._part_at(parts, 1, "parts") == "second"
    for index in (2, -1, 0.5, True):
        with pytest.raises(ValueError, match=rf"^no parts\[{index}\] \(there are 2\)$"):
            schema._part_at(parts, index, "parts")  # type: ignore[arg-type]
