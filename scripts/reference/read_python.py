"""
Read the classes of Python source files, as written, without importing them. Write them as JSON: each struct's fields
(with their types and defaults, as source text), and each enum's values.

A class with a parent whose name ends with ``Enum`` is an enum, whose values are its public class-level assignments.
Any other class is a struct. If it has an ``__init__``, its fields are the parameters (other than ``self``), in order.
Otherwise they are its public class-level annotations. A field's type is its class-level annotation or its property's
return annotation, if either exists, and the parameter's annotation otherwise. A field's default is the parameter's
default.

Usage: python scripts/reference/read_python.py <file.py> ...
"""

import ast
import json
import sys
from typing import Any


def _public_annotations(class_node: ast.ClassDef) -> dict[str, str]:
    # The public class-level annotations (other than `ClassVar`s) and property return annotations, by field name.
    annotations: dict[str, str] = {}
    for node in class_node.body:
        if (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.target, ast.Name)
            and not node.target.id.startswith("_")
            and not ast.unparse(node.annotation).startswith("ClassVar")
        ):
            annotations[node.target.id] = ast.unparse(node.annotation)
        elif (
            isinstance(node, ast.FunctionDef)
            and node.returns is not None
            and any(ast.unparse(decorator) == "property" for decorator in node.decorator_list)
        ):
            annotations[node.name] = ast.unparse(node.returns)
    return annotations


def _init_node(class_node: ast.ClassDef) -> ast.FunctionDef | None:
    # The `__init__` of a class, if it has one.
    for node in class_node.body:
        if isinstance(node, ast.FunctionDef) and node.name == "__init__":
            return node
    return None


def _struct_fields(class_node: ast.ClassDef) -> list[dict[str, str | None]]:
    # The fields of a struct class.
    annotations = _public_annotations(class_node)
    fields: list[dict[str, str | None]] = []
    init_node = _init_node(class_node)
    if init_node is None:
        for name, annotation in annotations.items():
            fields.append({"name": name, "type": annotation, "default": None})
    else:
        arguments = init_node.args
        positional = arguments.posonlyargs + arguments.args
        positional_defaults: list[ast.expr | None] = [None] * (len(positional) - len(arguments.defaults))
        positional_defaults += arguments.defaults
        parameters = list(zip(positional, positional_defaults))[1:]
        parameters += zip(arguments.kwonlyargs, arguments.kw_defaults)
        for parameter, default in parameters:
            type_text = annotations.get(parameter.arg)
            if type_text is None and parameter.annotation is not None:
                type_text = ast.unparse(parameter.annotation)
            fields.append(
                {
                    "name": parameter.arg,
                    "type": type_text,
                    "default": None if default is None else ast.unparse(default),
                }
            )
    return fields


def _enum_values(class_node: ast.ClassDef) -> list[str]:
    # The values of an enum class.
    values: list[str] = []
    for node in class_node.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if not isinstance(target, ast.Name):
                    raise ValueError(f"the enum {class_node.name} has an unexpected value: {ast.unparse(target)}")
                if not target.id.startswith("_"):
                    values.append(target.id)
    return values


def main(paths: list[str]) -> None:
    """
    Print the structs and the enums of the Python source files in the ``paths``.
    """
    if not paths:
        raise ValueError("usage: python scripts/reference/read_python.py <file.py> ...")
    structs: dict[str, Any] = {}
    enums: dict[str, Any] = {}
    for path in paths:
        with open(path, encoding="utf-8") as file:
            module = ast.parse(file.read(), filename=path)
        for node in module.body:
            if not isinstance(node, ast.ClassDef):
                continue
            if node.name in structs or node.name in enums:
                raise ValueError(f"the class {node.name} is defined twice")
            if any(ast.unparse(base).endswith("Enum") for base in node.bases):
                enums[node.name] = _enum_values(node)
            else:
                structs[node.name] = _struct_fields(node)
    json.dump({"structs": structs, "enums": enums}, sys.stdout, indent=4, sort_keys=True)
    print()


if __name__ == "__main__":
    main(sys.argv[1:])
