"""
Utilities for the tests of the generated Python code.
"""

# pylint: disable=missing-function-docstring

from collections.abc import Callable
from typing import Any
from typing import TypeVar

import fixture_somegraphs_schema as schema

Struct = TypeVar("Struct", bound=schema.SchemaStruct)


# A value written to the wire, as JSON text, and read back.
def round_trip(struct_type: type[Struct], value: schema.SchemaStruct) -> Struct:
    wire, buffers = schema.to_wire(value)
    return schema.from_wire(struct_type, wire, buffers)


class Recorder:
    """
    The code of a package of the language, for the tests: each graph operation and each body records its name and its
    arguments, then returns what the ``result`` gives for its name and its positional arguments. A module takes it as
    its ``GraphOperations`` by a cast.
    """

    def __init__(self, result: Callable[[str, tuple[Any, ...]], Any]) -> None:
        self.calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
        self._result = result

    def __getattr__(self, name: str) -> Callable[..., Any]:
        def call(*arguments: Any, **keyword_arguments: Any) -> Any:
            self.calls.append((name, arguments, keyword_arguments))
            return self._result(name, arguments)

        return call
