"""
Utilities for the tests of the generated Python code.
"""

# pylint: disable=missing-function-docstring

import importlib.util
import json
from pathlib import Path
from types import ModuleType
from typing import TypeVar

import somegraphs_schema as schema

REAL_SCHEMA = Path(__file__).parents[3] / "dist" / "python" / "somegraphs_schema.py"

Struct = TypeVar("Struct", bound=schema.SchemaStruct)


# The real module, loaded beside the golden one under its own name, so their classes are distinct.
def _load_real_schema() -> ModuleType:
    spec = importlib.util.spec_from_file_location("real_somegraphs_schema", REAL_SCHEMA)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


real_somegraphs_schema = _load_real_schema()


# A value written to the wire, as JSON text, and read back.
def round_trip(struct_type: type[Struct], value: schema.SchemaStruct) -> Struct:
    wire, buffers = schema.to_wire(value)
    return schema.from_wire(struct_type, json.loads(json.dumps(wire)), buffers)
