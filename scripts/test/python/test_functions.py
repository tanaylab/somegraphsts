"""
Test the fronts of the functions of the golden module of the fixture schema (in scripts/test/golden/python): each
checks its arguments, applies its literal defaults, and calls its body with all of them, through the code which
``set_graph_operations`` sets.
"""

# pylint: disable=missing-function-docstring

from collections.abc import Callable
from collections.abc import Iterator
from typing import Any
from typing import cast

import fixture_somegraphs_schema as schema
import numpy as np
import pytest

from .utilities import Recorder


# The recorder of the bodies, set as the code of the fixture's module while a test runs. Each body returns the result
# which the test gives for its name.
@pytest.fixture(name="recorder")
def fixture_recorder() -> Iterator[Recorder]:
    results: dict[str, Any] = {
        "get_names": None,
        "get_pair": schema.NamedPair(first="a", second=np.array([1, 2])),
        "scaled": 3.0,
    }
    recorder = Recorder(lambda name, _arguments: results.get(name))
    schema.set_graph_operations(cast(schema.GraphOperations, recorder))
    try:
        yield recorder
    finally:
        schema.set_graph_operations(None)


def test_visits(recorder: Recorder) -> None:
    point = schema.Point(x=0.0, y=0.0)

    def visitor(_leaf: Any) -> None:
        pass

    schema.visit_data_sinks(visitor, point)
    schema.visit_configuration_sinks(visitor, [point])
    schema.visit_graph_parts(visitor, schema.PointsGraph())
    assert [(name, arguments[0]) for name, arguments, _ in recorder.calls] == [
        ("visit_data_sinks", visitor),
        ("visit_configuration_sinks", visitor),
        ("visit_graph_parts", visitor),
    ]
    with pytest.raises(ValueError, match=r"^visit_data_sinks\.visitor: expected a callable, got int"):
        schema.visit_data_sinks(cast(Callable[[schema.DataLeaf], None], 1), point)


# The literal defaults reach the body, a computed default which is left out reaches it as `...`, and each argument is
# converted as a field of its type converts it.
def test_defaults(recorder: Recorder) -> None:
    point = schema.Point(x=0.0, y=0.0)
    schema.put_values(point, [1, 2])
    schema.put_values(point, ["a"], title="T", hover_title=None, point=(1.5, 2.5))
    (_, first_arguments, first_keywords), (_, second_arguments, second_keywords) = recorder.calls
    assert first_arguments[0] is point
    assert isinstance(first_arguments[1], np.ndarray)
    assert first_arguments[1].tolist() == [1, 2]
    assert first_keywords == {
        "title": None,
        "hover_title": ...,
        "mode": schema.Mode.slow,
        "size": 1.5,
        "count": 2,
        "name": "values",
        "is_shown": False,
        "point": None,
        "hover_format": None,
    }
    assert second_arguments[1].tolist() == ["a"]
    assert second_keywords["title"] == "T"
    assert second_keywords["hover_title"] is None
    assert second_keywords["point"] == schema.Point(x=1.5, y=2.5)


def test_arrays_and_matrices(recorder: Recorder) -> None:
    point = schema.Point(x=0.0, y=0.0)
    schema.put_matrix(point, [[1, 2], [3, 4]])
    schema.put_matrix(point, [["a"]], [["b"]])
    schema.put_lists(point, ["a"], [True], [0], [[1.5]], style=schema.LineStyle.SolidLine)
    schema.put_tree(point, None)
    (_, first, _), (_, second, _), (_, lists, lists_keywords), (_, tree, _) = recorder.calls
    assert first[1].tolist() == [[1, 2], [3, 4]]
    assert first[2] is None
    assert second[2].tolist() == [["b"]]
    assert [value.tolist() for value in lists[1:]] == [["a"], [True], [0], [[1.5]]]
    assert lists_keywords == {"style": schema.LineStyle.SolidLine}
    assert tree == (point, None)


def test_keywords_and_results(recorder: Recorder) -> None:
    point = schema.Point(x=0.0, y=0.0)
    schema.copy_point(destination=point, source=(1.0, 2.0))
    assert recorder.calls[0][2] == {"destination": point, "source": schema.Point(x=1.0, y=2.0), "line": None}
    assert schema.get_names(point) is None
    pair = schema.get_pair(point)
    assert pair.first == "a"
    assert pair.second.tolist() == [1, 2]
    assert schema.scaled(1.0) == 3.0
    assert recorder.calls[-1][1:] == ((1.0, 2.0), {"offset": ...})


def test_refusals(recorder: Recorder) -> None:
    point = schema.Point(x=0.0, y=0.0)
    refusals: list[tuple[Callable[[], Any], str]] = [
        (lambda: schema.put_values(point, [1], title=cast(str, 1)), r"^put_values\.title: expected a str"),
        (lambda: schema.put_values(point, [1], count=cast(int, 1.5)), r"^put_values\.count: expected an int"),
        (lambda: schema.put_values(point, [1], mode=cast(schema.Mode, "fast")), r"^put_values\.mode: expected a Mode"),
        (lambda: schema.put_tree(point, cast(schema.Tree, 1)), r"^put_tree\.tree: expected a Tree"),
        (lambda: schema.scaled(cast(float, "1")), r"^scaled\.value: expected a float"),
    ]
    for refused, message in refusals:
        with pytest.raises(ValueError, match=message):
            refused()
    assert not recorder.calls
