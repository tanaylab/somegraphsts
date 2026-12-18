"""
Test the views of the module of the real schema (in dist/python, which must be in the ``PYTHONPATH``): the objects of a
graph which play one role in it. These tests construct the views from a graph's own objects.
"""

# pylint: disable=missing-function-docstring

import pytest
import somegraphs_schema as schema


# The view of the X coordinates of the points of a points graph.
def _x_axis(graph: schema.PointsGraph) -> schema.AxisVectorFields:
    return schema.AxisVectorFields(
        data=schema.VectorDataFields(values=graph.data.x, entities=graph.data.points.entities),
        configuration=schema.AxisConfigurationFields(axis=graph.configuration.x_axis),
    )


# How the views reach the entities and the roles of a line of a lines graph.
_LINE_SHAPE: schema.PartShape[schema.LinesGraph, schema.LineData] = schema.PartShape(
    name="LineData",
    entities=lambda line: line.points,
    roles={
        "x": lambda graph, line: schema.AxisVectorFields(
            data=schema.VectorDataFields(values=line.x, entities=line.points),
            configuration=schema.AxisConfigurationFields(axis=graph.configuration.x_axis),
        ),
        "y": lambda graph, line: schema.AxisVectorFields(
            data=schema.VectorDataFields(values=line.y, entities=line.points),
            configuration=schema.AxisConfigurationFields(axis=graph.configuration.y_axis),
        ),
    },
)


# The view of a line, with a property which writes into the line, as the generated subclasses have.
class _LinePartFields(schema.PartFields[schema.LinesGraph, schema.LineData]):
    __slots__ = ()

    @property
    def name(self) -> str | None:
        return self.data.name

    @name.setter
    def name(self, value: str | None) -> None:
        self.data.name = value


# The view of a line of a lines graph.
def _line(graph: schema.LinesGraph, index: int) -> _LinePartFields:
    line = schema.part_at(graph.data.lines, index, "LinesGraph.data.lines")
    return _LinePartFields(graph=graph, index=index, data=line, shape=_LINE_SHAPE)


def test_vector_view_holds_the_graphs_objects() -> None:
    graph = schema.PointsGraph()
    x_axis = _x_axis(graph)
    assert x_axis.data.values is graph.data.x
    assert x_axis.data.entities is graph.data.points.entities
    assert x_axis.configuration.axis is graph.configuration.x_axis
    x_axis.data.values.title = "X"
    assert graph.data.x.title == "X"


def test_colors_and_sizes_configuration_have_their_scale() -> None:
    graph = schema.PointsGraph()
    colors = schema.ColorsConfigurationFields(colors=graph.configuration.points.colors)
    assert colors.colors is graph.configuration.points.colors
    assert colors.scale is graph.configuration.points.colors.scale
    sizes = schema.SizesConfigurationFields(sizes=graph.configuration.points.sizes)
    assert sizes.sizes is graph.configuration.points.sizes
    assert sizes.scale is graph.configuration.points.sizes.scale


def test_matrix_view() -> None:
    graph = schema.HeatmapGraph()
    entries = schema.MatrixFields(
        data=schema.MatrixDataFields(
            values=graph.data.entries,
            entities=graph.data.cells,
            rows_entities=graph.data.rows.entities,
            columns_entities=graph.data.columns.entities,
        ),
        configuration=schema.MatrixConfigurationFields(colors=graph.configuration.entries.colors),
    )
    assert entries.data.values is graph.data.entries
    assert entries.data.entities is graph.data.cells
    assert entries.data.rows_entities is graph.data.rows.entities
    assert entries.data.columns_entities is graph.data.columns.entities
    assert entries.configuration.colors is graph.configuration.entries.colors
    assert entries.configuration.scale is graph.configuration.entries.colors.scale


def test_no_view_can_be_assigned_to() -> None:
    x_axis = _x_axis(schema.PointsGraph())
    with pytest.raises(AttributeError, match=r"^VectorFields\.data can't be assigned to$"):
        x_axis.data = None  # type: ignore[assignment]
    with pytest.raises(AttributeError, match=r"^VectorDataFields\.title can't be assigned to$"):
        x_axis.data.title = "X"
    with pytest.raises(AttributeError, match=r"^VectorFields\.data can't be deleted$"):
        del x_axis.data
    graph = schema.LinesGraph()
    graph.data.lines = [schema.LineData()]
    line = _line(graph, 0)
    with pytest.raises(AttributeError, match=r"^_LinePartFields\.index can't be assigned to$"):
        line.index = 1
    with pytest.raises(AttributeError, match=r"^_LinePartFields\.x can't be assigned to$"):
        line.x = line.y  # type: ignore[misc]


def test_part_view_has_the_roles_of_its_part() -> None:
    graph = schema.LinesGraph()
    graph.data.lines = [schema.LineData(name="first")]
    line = _line(graph, 0)
    assert line.graph is graph
    assert line.index == 0
    assert line.data is graph.data.lines[0]
    assert line.entities is line.data.points
    assert line.x.data.values is line.data.x
    assert line.x.data.entities is line.data.points
    assert line.y.configuration.axis is graph.configuration.y_axis
    with pytest.raises(AttributeError, match=r"^no values role for LineData$"):
        _ = line.values
    assert line.name == "first"
    line.name = "renamed"
    assert graph.data.lines[0].name == "renamed"


def test_part_at() -> None:
    parts = ["first", "second"]
    assert schema.part_at(parts, 1, "parts") == "second"
    for index in (2, -1, 0.5, True):
        with pytest.raises(IndexError, match=rf"^no parts\[{index}\] \(there are 2\)$"):
            schema.part_at(parts, index, "parts")  # type: ignore[arg-type]


def test_heatmap_side() -> None:
    graph = schema.HeatmapGraph()
    rows = schema.HeatmapSide(graph=graph, is_rows=True)
    assert rows.graph is graph
    assert rows.data() is graph.data.rows
    assert rows.configuration() is graph.configuration.rows
    columns = schema.HeatmapSide(graph=graph, is_rows=False)
    assert columns.data() is graph.data.columns
    assert columns.configuration() is graph.configuration.columns
    with pytest.raises(AttributeError, match=r"^HeatmapSide\.is_rows can't be assigned to$"):
        rows.is_rows = False
