"""
Test the views of the module of the real schema (in dist/python, which must be in the ``PYTHONPATH``): the objects of a
graph which play one role in it, as the methods of the graph classes return them.
"""

# pylint: disable=missing-function-docstring

import base64
import json
from collections.abc import Iterator
from typing import Any

import pytest
import somegraphs_schema as schema

# The placement which the fake driver replies with.
_PLACEMENT = schema.HeatmapGraphPlacement(
    rows=schema.SidePlacement(order=[1, 0], hclust=None),
    columns=schema.SidePlacement(order=[0, 2, 1], hclust=None),
)


# The text of the message of a page of a value, as the SomeGraphs page writes it.
def _page_message_text(value: schema.SchemaStruct) -> str:
    wire_json, buffers = schema.to_wire(value)
    return json.dumps(
        {"message": wire_json, "buffers": [base64.b64encode(buffer).decode("ascii") for buffer in buffers]}
    )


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


def test_colors_and_sizes_views_have_their_scale() -> None:
    graph = schema.PointsGraph()
    colors = graph.points_colors_vector_fields()
    assert colors.data.values is graph.data.points.colors
    assert colors.configuration.colors is graph.configuration.points.colors
    assert colors.configuration.scale is graph.configuration.points.colors.scale
    sizes = graph.points_sizes_vector_fields()
    assert sizes.data.values is graph.data.points.sizes
    assert sizes.configuration.sizes is graph.configuration.points.sizes
    assert sizes.configuration.scale is graph.configuration.points.sizes.scale


def test_entities_view() -> None:
    graph = schema.PointsGraph()
    assert graph.points_entities() is graph.data.points.entities


def test_matrix_view() -> None:
    graph = schema.HeatmapGraph()
    entries = graph.entries_matrix_fields()
    assert entries.data.values is graph.data.entries
    assert entries.data.entities is graph.data.cells
    assert entries.data.rows_entities is graph.data.rows.entities
    assert entries.data.columns_entities is graph.data.columns.entities
    assert entries.configuration.colors is graph.configuration.entries.colors
    assert entries.configuration.scale is graph.configuration.entries.colors.scale


def test_arrangement_and_vector_data_views() -> None:
    graph = schema.HeatmapGraph()
    assert graph.rows_arrangement() is graph.data.rows.arrangement
    assert graph.columns_arrangement() is graph.data.columns.arrangement
    groups = graph.rows_groups_vector_data_fields()
    assert groups.values is graph.data.rows.arrangement.groups
    assert groups.entities is graph.data.rows.entities


def test_heatmap_sides() -> None:
    graph = schema.HeatmapGraph()
    rows = graph.rows_side()
    assert rows.graph is graph
    assert rows.is_rows
    assert rows.data() is graph.data.rows
    assert rows.configuration() is graph.configuration.rows
    columns = graph.columns_side()
    assert not columns.is_rows
    assert columns.data() is graph.data.columns
    assert columns.configuration() is graph.configuration.columns


def test_annotations_views() -> None:
    graph = schema.HeatmapGraph()
    assert graph.add_rows_annotation() == 0
    assert graph.add_rows_annotation(schema.AnnotationData(is_shown=False)) == 1
    annotation = graph.data.rows.annotations[1]
    assert not annotation.is_shown
    colors = graph.rows_annotations_colors_vector_fields(1)
    assert colors.data.values is annotation.values
    assert colors.data.entities is graph.data.rows.entities
    assert colors.configuration.colors is annotation.colors
    with pytest.raises(IndexError, match=r"^no HeatmapGraph\.data\.rows\.annotations\[2\] \(there are 2\)$"):
        graph.rows_annotations_colors_vector_fields(2)


def test_parts_views() -> None:
    graph = schema.LinesGraph()
    first = graph.add_line()
    assert isinstance(first, schema.LinePartFields)
    assert first.graph is graph
    assert first.index == 0
    assert first.data is graph.data.lines[0]
    second = graph.add_line(schema.LineData(name="second"))
    assert second.index == 1
    line = graph.line_part_fields(1)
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
    with pytest.raises(IndexError, match=r"^no LinesGraph\.data\.lines\[2\] \(there are 2\)$"):
        graph.line_part_fields(2)
    with pytest.raises(TypeError, match=r"LinesGraph\.data\.lines\[2\]"):
        graph.add_line(1)  # type: ignore[arg-type]
    assert len(graph.data.lines) == 2


def test_parts_with_values() -> None:
    graph = schema.SeriesBarsGraph()
    series = graph.add_series()
    assert series.values.data.values is series.data.values
    assert series.values.data.entities is series.data.bars
    assert series.values.configuration.axis is graph.configuration.value_axis
    with pytest.raises(AttributeError, match=r"^no x role for SeriesData$"):
        _ = series.x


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
    assert isinstance(schema.from_wire(schema.HeatmapGraph, message["message"], buffers), schema.HeatmapGraph)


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


def test_view_functions_and_constructors_take_the_arguments_of_typescript() -> None:
    graph = schema.HeatmapGraph()
    groups = schema.vector_data_fields(graph.data.rows.arrangement.groups, graph.data.rows.entities)
    assert groups.values is graph.data.rows.arrangement.groups
    colors = schema.colors_configuration_fields(graph.configuration.entries.colors)
    assert colors.scale is graph.configuration.entries.colors.scale
    points = schema.PointsGraph()
    axis = schema.axis_configuration_fields(points.configuration.x_axis)
    assert axis.axis is points.configuration.x_axis
    sizes = schema.sizes_configuration_fields(points.configuration.points.sizes)
    assert sizes.scale is points.configuration.points.sizes.scale
    x_axis = schema.vector_fields(points.data.x, points.data.points.entities, axis)
    assert x_axis.data.values is points.data.x
    assert x_axis.configuration is axis
    entries = schema.matrix_fields(
        graph.data.entries,
        graph.data.cells,
        graph.data.rows.entities,
        graph.data.columns.entities,
        graph.configuration.entries.colors,
    )
    assert entries.data.columns_entities is graph.data.columns.entities
    assert entries.configuration.colors is graph.configuration.entries.colors
    assert not schema.HeatmapSide(graph, False).is_rows
    lines = schema.LinesGraph()
    line = lines.add_line()
    again = schema.LinePartFields(lines, 0, line.data, schema.PartShape("LineData", lambda part: part.points, {}))
    assert again.entities is line.data.points


def test_part_at() -> None:
    parts = ["first", "second"]
    assert schema.part_at(parts, 1, "parts") == "second"
    for index in (2, -1, 0.5, True):
        with pytest.raises(IndexError, match=rf"^no parts\[{index}\] \(there are 2\)$"):
            schema.part_at(parts, index, "parts")  # type: ignore[arg-type]
