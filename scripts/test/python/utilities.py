"""
Utilities for the tests of the generated Python code.
"""

# pylint: disable=missing-function-docstring

from typing import TypeVar

import fixture_somegraphs_schema as schema

Struct = TypeVar("Struct", bound=schema.SchemaStruct)


# A value written to the wire, as JSON text, and read back.
def round_trip(struct_type: type[Struct], value: schema.SchemaStruct) -> Struct:
    wire, buffers = schema.to_wire(value)
    return schema.from_wire(struct_type, wire, buffers)
