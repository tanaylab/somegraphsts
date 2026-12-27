// Emit the Python code of the schema: one module, with a class per struct, an abstract base class per union, an
// `enum.Enum` per enum, a `Tree` class (holding a SciPy linkage matrix), and `Graph` with a subclass per graph kind.
//
// The base class of a union declares the fields which all its members have, as abstract properties, so code can use
// them through the union's type. `Graph` declares the data and the configuration, typed by their unions. These are
// read-only, since each graph kind narrows their types.
//
// A field whose value is what was assigned is an annotated attribute, which the shared `SchemaStruct.__setattr__`
// checks. A field which also accepts a shorthand (a struct, a union, a list of unions, or an array which may be sent as
// a buffer or a matrix, each of which is a numpy array) is a property, whose setter converts the shorthand. This keeps
// `mypy --strict` happy with assigning a shorthand.
//
// Each struct also has a table of how to write each field to the wire and read it back, which `to_wire` and `from_wire`
// use. The leaves of each union are registered by their `kind` after all the classes.
//
// The calls of the SomeGraphs page go through one driver, which the package of the language sets with `set_driver`.
// The package also writes some graph operations by hand: the flips of a graph's axes, its clone which shares its data,
// its validate, compile, render, show and save, a heatmap graph's `data_size` and `cell_size`, and `add_hovers` of the
// data of entities. Each is a method which calls the code the package sets with `set_graph_operations`. The package
// also writes the types of the results of compile and render, which the module imports only for type checking.
//
// The functions file declares the functions of the one API (the puts, gets, copies and visits), and the sink types
// they take. Each function is a front, which checks its arguments, then calls its body, which the package also writes
// by hand. The code the package sets is one object, of the `GraphOperations` protocol, with a method per graph
// operation and per body, so `mypy` matches what the package sets to what the module calls. The fronts and the sink
// types come after the views, whose classes the sink types name.
//
// Each graph class has a method per view of its graph kind (see python_views.py), which builds the view from the
// graph's own objects. A view of a list of parts (or of annotations) also has an `add_<part>` method, which appends a
// part. The views of the parts of a list have a class (e.g. `LinePartFields`), in which each field of the part is also
// a property.
//
// Python declares a class before the classes which use it at class creation (in their checks), so the enums and the
// unions come first, then the structs, each after the structs it holds. The helpers are the same for every schema, so
// they are Python code (python_schema.py) which the module includes as is. So is the `Tree` class with its wire
// helpers (python_tree.py), when the schema has a tree, and so are the view classes (python_views.py), after all the
// other classes, when the schema has views. The shapes and the classes of the views of parts come after them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { ascii_quoted, constant_struct } from "./constant_values.ts";
import { doc_text, wrapped_lines } from "./docs.ts";
import { value_check, type ValueCheck } from "./function_types.ts";
import { part_fields_name, resolved_type, view_method_names } from "./load_views.ts";
import {
    ANY_SINK_NAME,
    builder_name,
    type Constant,
    type ConstantType,
    default_base_path,
    type Doc,
    type EnumDefinition,
    type Field,
    type FieldType,
    FILE_SUFFIXES,
    type FunctionParameter,
    type FunctionValue,
    GRAPH_NAME,
    type GraphKind,
    HEATMAP_SIDE_NAME,
    INDEX_NAME,
    type JsonValue,
    type Model,
    type PlainType,
    type ScalarName,
    type SchemaFunction,
    type SinkType,
    type StructDefinition,
    TREE_NAME,
    type TreeDefinition,
    type UnionDefinition,
    type View,
    type ViewPath,
} from "./model.ts";
import { leaf_structs, struct_named, struct_order, union_named } from "./order.ts";
import { type PairsShorthand, union_shorthands } from "./shorthands.ts";
import { unreachable } from "./unreachable.ts";

/** The name of the generated Python module (and its file, with `.py`). */
export const PYTHON_MODULE = "somegraphs_schema";

/** The name of the generated Python module which lists the enums (and its file, with `.py`). */
export const PYTHON_ENUMS_MODULE = "somegraphs_enums";

const GRAPH = "Graph";
// The structs of the data of entities, which have an `add_hovers` method.
const HOVERED_ENTITIES: ReadonlySet<string> = new Set(["VectorEntitiesData", "MatrixEntitiesData"]);
// The graph class which has the `data_size` and `cell_size` methods.
const HEATMAP_GRAPH = "HeatmapGraph";
// The types which the drawing methods of a graph take: its format, and the size of its figure.
const DRAWING_FORMAT = "DrawingFormat";
const MAYBE_PIXEL_SIZE = "MaybePixelSize";
// The package which writes the types of the results of the drawing methods by hand, and their names.
const RESULTS_PACKAGE = "somegraphspy";
const RESULT_TYPES = ["Drawing", "GraphFigure"];
// The module of a schema is as long as the schema makes it, and so is each struct, whose properties are attributes. A
// field may have the name of a builtin (such as `format`), which its `__init__` parameter redefines. A union whose base
// class has abstract properties is abstract to mypy, which rejects it where the helpers take a `type[Struct]`.
const HEADER = [
    "# Generated by scripts/generator/generate.ts from the schema. Do not edit.",
    "# pylint: disable=too-many-lines,too-many-instance-attributes,redefined-builtin",
    '# mypy: disable-error-code="type-abstract"',
].join("\n");
const HELPERS = readFileSync(join(import.meta.dirname, "python_schema.py"), "utf8").trimEnd();
const LINE_WIDTH = 120;
const INDENT = "    ";
// The `Tree` class and its wire helpers, included when the schema has a tree. The emitter replaces the marker docstring
// of the class by the schema's.
const TREE_CODE = readFileSync(join(import.meta.dirname, "python_tree.py"), "utf8").trimEnd();
const TREE_DOC_MARKER = `${INDENT}"""\n${INDENT}TREE_DOC\n${INDENT}"""`;
// The view classes, included when the schema has views.
const VIEWS_CODE = readFileSync(join(import.meta.dirname, "python_views.py"), "utf8").trimEnd();
// The names python_views.py exports.
const VIEW_NAMES = [
    "AxisConfigurationFields",
    "AxisVectorFields",
    "ColorsConfigurationFields",
    "ColorsVectorFields",
    "HeatmapSide",
    "MatrixConfigurationFields",
    "MatrixDataFields",
    "MatrixFields",
    "PartFields",
    "PartRole",
    "PartShape",
    "SizesConfigurationFields",
    "SizesVectorFields",
    "VectorConfigurationFields",
    "VectorDataFields",
    "VectorFields",
];
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
// The words Python reserves, which can't name a class, a field or an enum value.
const KEYWORDS: ReadonlySet<string> = new Set([
    "False",
    "None",
    "True",
    "and",
    "as",
    "assert",
    "async",
    "await",
    "break",
    "class",
    "continue",
    "def",
    "del",
    "elif",
    "else",
    "except",
    "finally",
    "for",
    "from",
    "global",
    "if",
    "import",
    "in",
    "is",
    "lambda",
    "nonlocal",
    "not",
    "or",
    "pass",
    "raise",
    "return",
    "try",
    "while",
    "with",
    "yield",
]);
// The names the module itself defines or imports, which no definition may take.
const MODULE_NAMES: ReadonlySet<string> = new Set([
    GRAPH,
    TREE_NAME,
    "SchemaStruct",
    "SchemaEnum",
    "Any",
    "Callable",
    "ClassVar",
    "EllipsisType",
    "Enum",
    "Literal",
    "Self",
    "Sequence",
    "TypeAlias",
    "TypeVar",
    "Value",
    "Struct",
    "Enumerated",
    "math",
    "sys",
    "to_wire",
    "from_wire",
    "set_driver",
    "set_graph_operations",
    "b64decode",
    "b64encode",
    "loads",
    "SCHEMA_VERSION",
    "DEFAULT_BASE_PATHS",
    "FILE_SUFFIXES",
    "Generic",
    "Mapping",
    "GraphOperations",
    "NamedTuple",
    "Protocol",
    ...VIEW_NAMES,
]);
// The scalar types of a single value. A number or string is only the element of an array sent as a buffer.
type SingleScalar = Exclude<ScalarName, "number_or_string">;
const SCALAR_TYPES: Readonly<Record<SingleScalar, string>> = {
    boolean: "bool",
    integer: "int",
    number: "float",
    string: "str",
};
const SCALAR_CHECKS: Readonly<Record<SingleScalar, string>> = {
    boolean: "_check_bool",
    integer: "_check_int",
    number: "_check_float",
    string: "_check_str",
};
const SCALAR_WRITERS: Readonly<Record<SingleScalar, string>> = {
    boolean: "_write_bool",
    integer: "_write_int",
    number: "_write_float",
    string: "_write_str",
};
const SCALAR_READERS: Readonly<Record<SingleScalar, string>> = {
    boolean: "_read_bool",
    integer: "_read_int",
    number: "_read_float",
    string: "_read_str",
};
// The field types of an array and of a matrix.
type ArrayType = Extract<FieldType, { kind: "array" }>;
type MatrixType = Extract<FieldType, { kind: "matrix" }>;
// The kind of a field which holds a single number, integer or index (or null).
type SingleKind = "number" | "integer" | "index";
// The check and the reader of a field which holds a single number, integer or index (see `single_kind`).
const SINGLE_CHECKS: Readonly<Record<SingleKind, string>> = {
    number: "_check_scalar_float",
    integer: "_check_scalar_int",
    index: "_check_scalar_index",
};
const SINGLE_READERS: Readonly<Record<SingleKind, string>> = {
    number: "_read_scalar_float",
    integer: "_read_scalar_int",
    index: "_read_scalar_index",
};
// The elements of an array of each scalar type which may be sent as a buffer (an array of indices is `_INDICES`).
const SCALAR_ELEMENTS: Readonly<Record<ScalarName, string>> = {
    boolean: "_BOOLEANS",
    integer: "_INTEGERS",
    number: "_NUMBERS",
    string: "_STRINGS",
    number_or_string: "_NUMBERS_OR_STRINGS",
};
// The numpy array type of an array of each scalar type which may be sent as a buffer (of indices, as of integers).
const SCALAR_ARRAY_TYPES: Readonly<Record<ScalarName, string>> = {
    boolean: "npt.NDArray[np.bool_]",
    integer: "npt.NDArray[np.integer[Any]]",
    number: "npt.NDArray[np.number[Any]]",
    string: "npt.NDArray[Any]",
    number_or_string: "npt.NDArray[Any]",
};
// The predicates of the scalar shorthands of a union.
const SCALAR_PREDICATES: Readonly<Record<SingleScalar, string>> = {
    boolean: "_is_bool",
    integer: "_is_int",
    number: "_is_float",
    string: "_is_str",
};

/**
 * The Python module of the schema (before isort and black format it).
 *
 * @param model The model of the schema files.
 * @returns The source of the module.
 * @throws {Error} If the schema can't be expressed in Python (e.g. a field named by a Python keyword).
 */
export function python_module(model: Model): string {
    check_names(model);
    const graph_union = model.definitions.get(GRAPH);
    const graph_names = new Set(model.graphs.map((graph) => graph.name));
    const structs = struct_order(model, "Python");
    const graph_fields = graph_base_fields(model);
    const unions = union_order(model);
    const base_fields = new Map(
        unions.map((union) => [union.name, union.name === GRAPH ? graph_fields : shared_fields(union, model)]),
    );
    const has_abstract_fields =
        graph_fields.length > 0 || [...base_fields.values()].some((fields) => fields.length > 0);
    const is_drawn = model.graphs.length > 0 && has_drawing_types(model);
    const blocks: string[] = [
        HEADER,
        '"""\nThe types of the graphs and of the results of drawing them, generated from the SomeGraphs schema.\n"""',
        imports(structs, has_abstract_fields, is_drawn, model),
        `__all__ = [\n${exported_names(model)
            .map((name) => `${INDENT}"${name}",`)
            .join("\n")}\n]`,
        [
            `SCHEMA_VERSION = ${JSON.stringify(model.version)}`,
            '"""The version of the schema, which every message on the wire carries."""',
        ].join("\n"),
        ...(model.graphs.length === 0
            ? []
            : [
                  [
                      `DEFAULT_BASE_PATHS: dict[str, str] = {${model.graphs
                          .map((graph) => `${JSON.stringify(graph.name)}: ${JSON.stringify(default_base_path(graph))}`)
                          .join(", ")}}`,
                      '"""',
                      "The default base path of the files of a graph, by the name of its graph kind: the name in snake",
                      "case, without its ``Graph`` (e.g. ``heatmap`` for ``HeatmapGraph``).",
                      '"""',
                  ].join("\n"),
                  [
                      `FILE_SUFFIXES: dict[str, str] = {${Object.entries(FILE_SUFFIXES)
                          .map(([format, suffix]) => `${JSON.stringify(format)}: ${JSON.stringify(suffix)}`)
                          .join(", ")}}`,
                      '"""',
                      "The suffix of the file of a drawing, by its format, a value of the ``DrawingFormat`` (e.g.",
                      "``.png`` for ``PngFormat``).",
                      '"""',
                  ].join("\n"),
              ]),
        HELPERS,
    ];
    if (model.tree !== null) {
        blocks.push(tree_code(model.tree));
    }
    for (const definition of model.definitions.values()) {
        if (definition.kind === "enum") {
            blocks.push(enum_class(definition));
        }
    }
    if (model.graphs.length > 0 && graph_union === undefined) {
        blocks.push(
            [
                `class ${GRAPH}(SchemaStruct):`,
                docstring(["A graph: its data and its configuration."], INDENT),
                "",
                `${INDENT}__slots__ = ()`,
                ...graph_fields.flatMap((field) => abstract_property(field, true, model)),
                ...graph_methods(is_drawn).flatMap(operation_method),
                ...(is_drawn ? repr_method() : []),
            ].join("\n"),
        );
    }
    for (const union of unions) {
        blocks.push(union_class(union, base_fields.get(union.name) ?? [], model, is_drawn));
    }
    const view_blocks: string[] = [];
    for (const definition of structs) {
        const base = graph_names.has(definition.name) ? GRAPH : (definition.parent ?? "SchemaStruct");
        blocks.push(struct_class(definition, base, model, view_blocks));
    }
    if (unions.length > 0) {
        blocks.push(unions.map((union) => union_members(union, model)).join("\n"));
    }
    blocks.push(...model.graphs.map((graph) => builder_function(graph, model)));
    if (model.views.size > 0) {
        blocks.push(VIEWS_CODE, ...view_blocks);
    }
    blocks.push(...function_blocks(model, is_drawn));
    blocks.push(...model.constants.map((constant) => constant_code(constant, model)));
    return `${blocks.join("\n\n\n")}\n`;
}

// A constant of the constants file: an annotated assignment, with its docstring after it. A public constant is
// exported, and an internal one's name starts with `_`, since only the helpers read it. It is after the classes, whose
// values it may hold.
function constant_code(constant: Constant, model: Model): string {
    const type = constant_type_text(constant.type);
    const value = constant_value_text(constant.type, constant.value, model);
    return [
        `${python_constant_name(constant)}: ${type} = ${value}`,
        docstring([python_doc_text(constant.doc)], ""),
    ].join("\n");
}

// The Python name of a constant.
function python_constant_name(constant: Constant): string {
    return constant.is_public ? constant.name : `_${constant.name}`;
}

// The Python type of a constant.
function constant_type_text(type: ConstantType): string {
    switch (type.kind) {
        case "scalar":
            if (type.values !== null) {
                return `Literal[${type.values.map(ascii_quoted).join(", ")}]`;
            }
            return SCALAR_TYPES[type.scalar];
        case "definition":
            return type.name;
        case "array":
            return `list[${constant_type_text(type.element)}]`;
        case "tuple":
            return `tuple[${type.elements.map(constant_type_text).join(", ")}]`;
        case "map": {
            const keys = type.keys === null ? "str" : `Literal[${type.keys.map(ascii_quoted).join(", ")}]`;
            return `dict[${keys}, ${constant_type_text(type.value)}]`;
        }
        default:
            return unreachable(type);
    }
}

// The Python value of a constant. An enum's value is its member, and a struct's value is a call of its class.
function constant_value_text(type: ConstantType, value: JsonValue, model: Model): string {
    switch (type.kind) {
        case "scalar":
            return python_scalar_text(value as boolean | number | string);
        case "definition": {
            if (typeof value === "string") {
                return `${type.name}.${value}`;
            }
            const struct = constant_struct(type.name, value, model);
            const arguments_text = struct.fields.map((field) => {
                const field_text =
                    field.enum_name !== null
                        ? `${field.enum_name}.${String(field.value)}`
                        : field.value === null
                          ? "None"
                          : python_scalar_text(field.value);
                return `${field.name}=${field_text}`;
            });
            return `${struct.name}(${arguments_text.join(", ")})`;
        }
        case "array": {
            const elements = (value as JsonValue[]).map((element) => constant_value_text(type.element, element, model));
            return `[${elements.join(", ")}]`;
        }
        case "tuple": {
            const elements = (value as JsonValue[]).map((element, index) =>
                constant_value_text(type.elements[index] as ConstantType, element, model),
            );
            return `(${elements.join(", ")})`;
        }
        case "map": {
            const entries = Object.entries(value as Record<string, JsonValue>).map(
                ([key, entry]) => `${ascii_quoted(key)}: ${constant_value_text(type.value, entry, model)}`,
            );
            return `{${entries.join(", ")}}`;
        }
        default:
            return unreachable(type);
    }
}

// The Python literal of a scalar.
function python_scalar_text(value: boolean | number | string): string {
    switch (typeof value) {
        case "boolean":
            return value ? "True" : "False";
        case "number":
            return JSON.stringify(value);
        case "string":
            return ascii_quoted(value);
    }
}

// The registration of the leaves of a union by their `kind`, after all the classes.
function union_members(union: UnionDefinition, model: Model): string {
    const items = leaf_structs(model, union.name).map((leaf) => `"${leaf.name}": ${leaf.name}`);
    return `_UNION_MEMBERS[${union.name}] = {${items.join(", ")}}`;
}

// The imports of the module. `EllipsisType` is only needed for the defaults of property fields and of the drawing
// methods, `abstractmethod` only for the fields of the base classes of unions, `Generic` and `Mapping` only for the
// views, and `PathLike` and the result types only for the drawing methods. The result types are only for type checking,
// since the package which writes them imports this module.
function imports(
    structs: readonly StructDefinition[],
    has_abstract_fields: boolean,
    is_drawn: boolean,
    model: Model,
): string {
    const has_views = model.views.size > 0;
    const uses_ellipsis =
        is_drawn ||
        structs.some((definition) => definition.fields.some((field) => "default" in field)) ||
        model.functions.some((schema_function) =>
            schema_function.parameters.some((parameter) => parameter.default.kind === "computed"),
        );
    const has_named_results = model.functions.some((schema_function) => schema_function.result?.kind === "named");
    return [
        "from __future__ import annotations",
        "",
        "import math",
        "import sys",
        ...(has_abstract_fields ? ["from abc import abstractmethod"] : []),
        "from base64 import b64decode",
        "from base64 import b64encode",
        "from collections.abc import Callable",
        ...(has_views ? ["from collections.abc import Mapping"] : []),
        "from collections.abc import Sequence",
        "from enum import Enum",
        "from json import dumps",
        "from json import loads",
        ...(is_drawn ? ["from os import PathLike"] : []),
        ...(uses_ellipsis ? ["from types import EllipsisType"] : []),
        ...(is_drawn ? ["from typing import TYPE_CHECKING"] : []),
        "from typing import Any",
        "from typing import ClassVar",
        ...(has_views ? ["from typing import Generic"] : []),
        "from typing import Literal",
        ...(has_named_results ? ["from typing import NamedTuple"] : []),
        "from typing import Protocol",
        "from typing import Self",
        "from typing import TypeAlias",
        "from typing import TypeVar",
        "from typing import cast",
        "",
        "import numpy as np",
        "import numpy.typing as npt",
        ...(is_drawn
            ? [
                  "",
                  "if TYPE_CHECKING:",
                  ...RESULT_TYPES.map((name) => `${INDENT}from ${RESULTS_PACKAGE} import ${name}`),
              ]
            : []),
    ].join("\n");
}

// Fail unless the names of the definitions, of their fields, and of the enum values can be Python names.
function check_names(model: Model): void {
    const fail_unless_name = (name: string, what: string) => {
        if (!IDENTIFIER.test(name) || KEYWORDS.has(name)) {
            throw new Error(`cannot generate Python: ${what} isn't a Python identifier`);
        }
    };
    for (const definition of model.definitions.values()) {
        fail_unless_name(definition.name, `the definition ${definition.name}`);
        if (MODULE_NAMES.has(definition.name) && !(definition.name === GRAPH && definition.kind === "union")) {
            throw new Error(
                `cannot generate Python: the definition ${definition.name} has the name of the module's own`,
            );
        }
        switch (definition.kind) {
            case "struct":
                for (const field of definition.fields) {
                    fail_unless_name(field.name, `the field ${definition.name}.${field.name}`);
                }
                break;
            case "enum":
                for (const value of definition.values) {
                    fail_unless_name(value, `the value ${value} of the enum ${definition.name}`);
                }
                break;
            case "union":
            case "buffer":
                break;
            default:
                unreachable(definition);
        }
    }
    const part_classes = new Set<string>();
    for (const [graph_name, views] of model.views) {
        for (const view of views.filter((candidate) => candidate.view === "parts")) {
            const name = part_fields_name(view.part);
            if (model.definitions.has(name) || MODULE_NAMES.has(name) || part_classes.has(name)) {
                throw new Error(
                    `cannot generate Python: the class ${name} of the parts of ${graph_name}.${view.name} has the ` +
                        "name of another type",
                );
            }
            part_classes.add(name);
        }
        const definition = model.definitions.get(graph_name);
        const members = new Set(definition?.kind === "struct" ? definition.fields.map((field) => field.name) : []);
        for (const view of views) {
            const { get, add } = view_method_names(view);
            for (const method of add === null ? [get] : [get, add]) {
                if (members.has(method)) {
                    throw new Error(
                        `cannot generate Python: the view ${graph_name}.${view.name} has the method ${method}, which ` +
                            `${graph_name} already has`,
                    );
                }
                members.add(method);
            }
        }
    }
    const builders = new Set(model.graphs.map(builder_name));
    const type_names = [
        ...model.sink_types.map((sink_type) => sink_type.name),
        ...model.functions.flatMap((schema_function) =>
            schema_function.result?.kind === "named" ? [schema_function.result.name] : [],
        ),
    ];
    for (const name of type_names) {
        if (MODULE_NAMES.has(name)) {
            throw new Error(
                `cannot generate Python: the type ${name} of the functions has the name of the module's own`,
            );
        }
    }
    for (const schema_function of model.functions) {
        fail_unless_name(schema_function.name, `the function ${schema_function.name}`);
        if (MODULE_NAMES.has(schema_function.name) || builders.has(schema_function.name)) {
            throw new Error(
                `cannot generate Python: the function ${schema_function.name} has the name of the module's own`,
            );
        }
        for (const parameter of schema_function.parameters) {
            fail_unless_name(parameter.name, `the parameter ${schema_function.name}.${parameter.name}`);
        }
        if (schema_function.result?.kind === "named") {
            for (const field of schema_function.result.fields) {
                fail_unless_name(field.name, `the field ${schema_function.result.name}.${field.name}`);
            }
        }
    }
}

// The exported names, sorted.
function exported_names(model: Model): string[] {
    const names = [
        "GraphOperations",
        "SCHEMA_VERSION",
        "SchemaEnum",
        "SchemaStruct",
        "from_wire",
        "set_driver",
        "set_graph_operations",
        "to_wire",
        ...model.sink_types.map((sink_type) => sink_type.name),
        ...model.functions.map((schema_function) => schema_function.name),
        ...model.functions.flatMap((schema_function) =>
            schema_function.result?.kind === "named" ? [schema_function.result.name] : [],
        ),
    ];
    if (model.tree !== null) {
        names.push(TREE_NAME);
    }
    if (model.graphs.length > 0) {
        names.push(GRAPH, "DEFAULT_BASE_PATHS", "FILE_SUFFIXES", ...model.graphs.map(builder_name));
    }
    if (model.views.size > 0) {
        names.push(...VIEW_NAMES);
    }
    names.push(...model.constants.filter((constant) => constant.is_public).map((constant) => constant.name));
    for (const views of model.views.values()) {
        for (const view of views) {
            if (view.view === "parts") {
                names.push(part_fields_name(view.part));
            }
        }
    }
    for (const definition of model.definitions.values()) {
        switch (definition.kind) {
            case "struct":
            case "union":
            case "enum":
                names.push(definition.name);
                break;
            case "buffer":
                break;
            default:
                unreachable(definition);
        }
    }
    return [...new Set(names)].sort();
}

// The unions, each after its parent.
function union_order(model: Model): UnionDefinition[] {
    const ordered: UnionDefinition[] = [];
    const add = (union: UnionDefinition) => {
        if (ordered.includes(union)) {
            return;
        }
        if (union.parent !== null) {
            const parent = model.definitions.get(union.parent);
            if (parent?.kind !== "union") {
                throw new Error(`internal error: the parent of ${union.name} isn't a union`); // UNTESTED
            }
            add(parent);
        }
        ordered.push(union);
    };
    for (const definition of model.definitions.values()) {
        if (definition.kind === "union") {
            add(definition);
        }
    }
    return ordered;
}

// A documentation as Python (Sphinx) RST text: a definition is a `:py:obj:` link. An index is an `int`, and a
// qualified function name is code. Outside fenced code blocks, a markdown code span becomes double-backtick code, a
// link becomes an RST link, and a table becomes a `list-table`. A fenced code block stays as it is until the text is
// wrapped (see `docstring`).
function python_doc_text(doc: Doc): string {
    const markdown = doc_text(
        doc,
        (name) => {
            if (name === INDEX_NAME) {
                return "``int``";
            }
            return name.includes(".") ? `\`\`${name}\`\`` : `:py:obj:\`${name}\``;
        },
        { null: "``None``", true: "``True``", false: "``False``" },
    );
    const lines: string[] = [];
    let table: string[] = [];
    let is_in_fence = false;
    for (const line of [...markdown.split("\n"), ""]) {
        const is_fence = line.trimStart().startsWith("```");
        if (!is_in_fence && line.trimStart().startsWith("|")) {
            table.push(rst_inline_text(line));
            continue;
        }
        if (table.length > 0) {
            lines.push(...list_table_lines(table));
            table = [];
        }
        if (is_fence) {
            is_in_fence = !is_in_fence;
        }
        lines.push(is_in_fence || is_fence ? line : rst_inline_text(line));
    }
    lines.pop();
    return lines.join("\n");
}

// A line of markdown text with each code span as double-backtick code, and each link as an RST link. A role (such as
// `:py:obj:`) and double-backtick code stay as they are.
function rst_inline_text(line: string): string {
    return line
        .replace(/:[\w:]+:`[^`]*`|``[^`]+``|`([^`]+)`/g, (span: string, code: string | undefined) =>
            code === undefined ? span : `\`\`${code}\`\``,
        )
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "`$1 <$2>`_");
}

// The lines of an RST `list-table` of the lines of a markdown table, at their indentation. Its first row is its header,
// unless it is its only row (RST requires a header to have rows below it).
function list_table_lines(table: readonly string[]): string[] {
    const indent = /^\s*/.exec(table[0] ?? "")?.[0] ?? "";
    const rows = table.map((line) =>
        line
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((cell) => cell.trim()),
    );
    const [header = [], separator = [], ...body] = rows;
    if (separator.length === 0 || !separator.every((cell) => /^:?-+:?$/.test(cell))) {
        throw new Error(`the documentation has a table without a separator row: ${table[0]?.trim() ?? ""}`);
    }
    const lines = [`${indent}.. list-table::`, ...(body.length > 0 ? [`${indent}   :header-rows: 1`] : []), ""];
    for (const row of [header, ...body]) {
        if (row.length !== header.length) {
            throw new Error(`the documentation has a table row whose cells don't match its header: ${row.join(" | ")}`);
        }
        row.forEach((cell, index) => {
            const bullet = index === 0 ? "* -" : "  -";
            lines.push(cell.length === 0 ? `${indent}   ${bullet}` : `${indent}   ${bullet} ${cell}`);
        });
    }
    return lines;
}

// Whether a line of a docstring may end after a start of its text. As somegraphspy's style requires, a line doesn't end
// inside a code span or a link, nor with an operator or other punctuation, such as `;`.
function can_break_docstring_after(start: string): boolean {
    return !start.replace(/``[^`]*``|`[^`]+`/g, "").includes("`") && /[\][/<>"'\w,:()#}{.?!\\=`+-]$/.test(start);
}

// A docstring at an indentation, from lines of text which aren't yet wrapped. A fenced code block becomes an RST
// literal block.
function docstring(lines: readonly string[], indent: string): string {
    const wrapped = lines.flatMap((line) => wrapped_lines(line, LINE_WIDTH - indent.length, can_break_docstring_after));
    const text_lines: string[] = [];
    let is_in_fence = false;
    for (const line of wrapped) {
        const trimmed = line.trimStart();
        if (!trimmed.startsWith("```")) {
            text_lines.push(is_in_fence && line.length > 0 ? `    ${line}` : line);
        } else if (is_in_fence) {
            is_in_fence = false;
        } else {
            is_in_fence = true;
            text_lines.push(`${line.slice(0, line.length - trimmed.length)}::`, "");
        }
    }
    const body = text_lines
        .map((line) => (line.length === 0 ? "" : `${indent}${line}`))
        .join("\n")
        .replaceAll("\\", "\\\\")
        .replaceAll('"""', '\\"\\"\\"');
    return `${indent}"""\n${body}\n${indent}"""`;
}

// The `Tree` class and its wire helpers, with the schema's documentation of the tree.
function tree_code(tree: TreeDefinition): string {
    if (!TREE_CODE.includes(TREE_DOC_MARKER)) {
        throw new Error("internal error: python_tree.py has no marker docstring"); // UNTESTED
    }
    return TREE_CODE.replace(TREE_DOC_MARKER, () => docstring([python_doc_text(tree.doc)], INDENT));
}

// The class of an enum.
function enum_class(definition: EnumDefinition): string {
    // The members are named as the values of the schema, which aren't in pylint's UPPER_CASE. A disable on a line of
    // its own applies to the rest of the class.
    return [
        `class ${definition.name}(SchemaEnum):`,
        docstring([python_doc_text(definition.doc)], INDENT),
        "",
        `${INDENT}# pylint: disable=invalid-name`,
        ...definition.values.map((value) => `${INDENT}${value} = ${JSON.stringify(value)}`),
    ].join("\n");
}

/**
 * The Python module which lists every enum of the schema, which the package of the language vendors as its `enums`.
 * Python's completion doesn't offer an enum's values when a field is assigned, so `enums.<TAB>` lists the types, and
 * then `.<TAB>` their values. The module imports them from the schema's module, which is next to it in the package.
 * It is static source, since completion reads the source.
 *
 * @param model The model of the schema files.
 * @returns The source of the module.
 */
export function python_enums_module(model: Model): string {
    const names = [...model.definitions.values()]
        .filter((definition) => definition.kind === "enum")
        .map((definition) => definition.name)
        .sort();
    return [
        "# Generated by scripts/generator/generate.ts from the schema. Do not edit.",
        docstring(
            [
                "All the enumerated types of the schema, collected in one place so that completion can list them.",
                "",
                "Completion doesn't offer the values of an enum when a field is assigned, so the way to find them is " +
                    "``enums.<TAB>`` for the types, then ``.<TAB>`` for the values of the chosen one. The same types " +
                    "are also in the package itself.",
            ],
            "",
        ),
        "",
        ...names.map((name) => `from .${PYTHON_MODULE} import ${name}`),
        "",
        `__all__ = [\n${names.map((name) => `${INDENT}"${name}",`).join("\n")}\n]`,
        "",
    ].join("\n");
}

// The abstract base class of a union, with the abstract properties of its fields. Those of `Graph` are read-only, and
// `Graph` also has the graph methods, with the drawing methods and the `__repr__` if the graphs `is_drawn`.
function union_class(union: UnionDefinition, fields: readonly Field[], model: Model, is_drawn: boolean): string {
    const is_graph = union.name === GRAPH;
    return [
        `class ${union.name}(${union.parent ?? "SchemaStruct"}):`,
        docstring([python_doc_text(union.doc)], INDENT),
        "",
        `${INDENT}__slots__ = ()`,
        ...fields.flatMap((field) => abstract_property(field, is_graph, model)),
        ...(is_graph ? graph_methods(is_drawn).flatMap(operation_method) : []),
        ...(is_graph && is_drawn ? repr_method() : []),
    ].join("\n");
}

// Whether the model has the types which the drawing methods of the graphs take. Fail if it has only one of them.
function has_drawing_types(model: Model): boolean {
    const has_format = model.definitions.has(DRAWING_FORMAT);
    if (has_format !== model.definitions.has(MAYBE_PIXEL_SIZE)) {
        throw new Error(`cannot generate Python: the schema has only one of ${DRAWING_FORMAT} and ${MAYBE_PIXEL_SIZE}`);
    }
    return has_format;
}

// A graph operation, which the package of the language writes by hand, and registers with `set_graph_operations`. It
// is a method of each of the `classes`, which calls it with the object (its `receiver` parameter, e.g. `graph: Graph`)
// and its own `parameters` (with a `*` before the keywords), and returns the `result`.
interface Operation {
    readonly name: string;
    readonly classes: readonly string[];
    readonly receiver: string;
    readonly parameters: readonly string[];
    readonly result: string;
    readonly sentences: readonly string[];
}

// A graph operation, before its classes are given.
type ClasslessOperation = Omit<Operation, "classes" | "receiver">;

// A graph operation of a `name`, with its `parameters`, its `result`, and the `sentences` of its docstring.
function operation(
    name: string,
    parameters: readonly string[],
    result: string,
    sentences: readonly string[],
): ClasslessOperation {
    return { name, parameters, result, sentences };
}

// The graph operations of the model: those of every graph, those of the heatmap graph, and `add_hovers` of the data of
// entities, if it has these.
function model_operations(model: Model, is_drawn: boolean): Operation[] {
    const hovered = hovered_entities(model);
    return [
        ...(model.graphs.length > 0 || model.definitions.get(GRAPH)?.kind === "union" ? graph_methods(is_drawn) : []),
        ...(model.definitions.get(HEATMAP_GRAPH)?.kind === "struct" ? heatmap_size_methods() : []),
        ...(hovered.length > 0 ? [add_hovers_method(hovered)] : []),
    ];
}

// The structs of the data of entities of the model, which have an `add_hovers` method.
function hovered_entities(model: Model): string[] {
    return [...HOVERED_ENTITIES].filter((name) => model.definitions.get(name)?.kind === "struct");
}

// The operations of every graph: the flips of its axes, its clone which shares its data, and if the graphs `is_drawn`,
// its validate, compile, render, show and save.
function graph_methods(is_drawn: boolean): Operation[] {
    const refusal = "Raises a ``ValueError`` if the graph is of a kind which has no axes to flip.";
    const operations = [
        operation("flip_axes", [], "Self", [
            "A new graph with the axes of this one flipped: X and Y, or the rows and the columns of a heatmap. It " +
                "shares the arrays and matrices of this graph. This graph stays as it was.",
            refusal,
        ]),
        operation("flip_axes_in_place", [], "Self", [
            "Flip the axes of this graph: X and Y, or the rows and the columns of a heatmap. Returns this graph.",
            refusal,
        ]),
        operation("clone_sharing_data", [], "Self", [
            "A clone of this graph which shares its arrays and matrices. Every struct it holds is new, so setting a " +
                "field of the clone, or of a struct it holds, leaves this graph as it is.",
        ]),
        ...(is_drawn ? drawing_methods() : []),
    ];
    return operations.map((each) => ({ ...each, classes: [GRAPH], receiver: `graph: ${GRAPH}` }));
}

// The validate, compile, render, show and save of a graph. Each but validate takes the size of the figure. Show and
// save also take where to save the drawing, and each of these keywords is left out by `...`, as is the format of show
// and save.
function drawing_methods(): ClasslessOperation[] {
    const size = `size: ${MAYBE_PIXEL_SIZE} | tuple[Any, ...] | EllipsisType = ...`;
    const placing = [
        `format: ${DRAWING_FORMAT} | EllipsisType = ...`,
        "directory: str | PathLike[str] | None | EllipsisType = ...",
        "base_path: str | PathLike[str] | EllipsisType = ...",
        size,
    ];
    const defaults =
        "The default ``format`` and ``directory`` are those which the package of the language sets as the figure " +
        "defaults. The default ``base_path`` is the graph kind's (see ``DEFAULT_BASE_PATHS``).";
    return [
        operation("validate", [], "None", [
            "Validate this graph: the values it holds, then its data against its configuration (as " +
                ":py:meth:`compile` does). It lays nothing out. The paths in the errors start with ``graph``.",
            "Raises a ``ValueError`` if the graph can't be drawn.",
        ]),
        operation("compile", ["*", size], "GraphFigure", [
            "The figure of this graph, with its sizes.",
            "The ``size`` gives the length in whole pixels of each dimension which the graph's configuration leaves " +
                "free (it gives neither its ``size`` nor its ``data_size``). A length left out is Plotly's default: " +
                "700 for the width, and 450 for the height. The figure grows if needed to fit the graph.",
            "Raises a ``ValueError`` for a given length of a dimension which the configuration fixes.",
        ]),
        operation("render", ["*", `format: ${DRAWING_FORMAT}`, size], "Drawing", [
            "A drawing of this graph in the ``format``, at the ``size`` which :py:meth:`compile` takes.",
            "Raises a ``ValueError`` for any given length of an HTML page, since the page lays out the graph at each " +
                "size it is shown at.",
        ]),
        operation("show", ["*", ...placing], "Drawing", [
            "Render this graph (see :py:meth:`render`), save the drawing in the ``directory`` if it isn't ``None``, " +
                "and return the drawing. The file is the ``base_path`` with the suffix of the format (see " +
                "``FILE_SUFFIXES``), and a relative ``base_path`` is in the ``directory``.",
            "Show never displays anything. A notebook displays the drawing when it is the value of a cell.",
            defaults,
        ]),
        operation("save", ["*", ...placing], "None", [
            "Render this graph (see :py:meth:`render`), then save the drawing in a file, named as :py:meth:`show` " +
                "names it. Save always saves, and displays nothing.",
            defaults,
        ]),
    ];
}

// The `__repr__` of a drawn graph: its kind and a hint to show it, so a graph which is the value of a notebook cell
// draws nothing.
function repr_method(): string[] {
    return [
        "",
        `${INDENT}def __repr__(self) -> str:`,
        docstring(
            [
                "The graph's kind and a hint to show it (e.g. ``PointsGraph (use .show() to show the graph)``). A " +
                    "graph which is the value of a notebook cell shows this, and draws nothing.",
            ],
            `${INDENT}${INDENT}`,
        ),
        `${INDENT}${INDENT}return f"{type(self).__name__} (use .show() to show the graph)"`,
    ];
}

// The `data_size` and `cell_size` operations of the heatmap graph.
function heatmap_size_methods(): Operation[] {
    const operations = [
        operation("data_size", ["*", "cell_size: MaybeFloatSize | tuple[Any, ...]"], MAYBE_PIXEL_SIZE, [
            "The size in pixels of the data area of this graph whose cells are of the ``cell_size`` (in pixels, " +
                "possibly less than one). The columns give the width, and the rows the height. Each is the cell's " +
                "size times the number of the side's shown entries, plus the gaps between its groups, rounded up. A " +
                "``None`` dimension stays ``None``. Set the result as the figure's ``data_size`` to show the cells " +
                "at this size. Compute it again whenever the shown entries or their groups change.",
            "Raises a ``ValueError`` if the graph can't be drawn or placed, or a cell size isn't above zero.",
        ]),
        operation("cell_size", ["*", "data_size: PixelSize | tuple[Any, ...]"], "FloatSize", [
            "The size in pixels of the cells of this graph whose data area is of the ``data_size``, the reverse of " +
                ":py:meth:`data_size`. The columns give the width, and the rows the height. Each is what the gaps " +
                "between the side's groups leave of the data area, divided by the number of the side's shown " +
                "entries, as a 32-bit float.",
            "Raises a ``ValueError`` if the graph can't be drawn or placed, or the data size isn't above the gaps.",
        ]),
    ];
    return operations.map((each) => ({ ...each, classes: [HEATMAP_GRAPH], receiver: `graph: ${HEATMAP_GRAPH}` }));
}

// The `add_hovers` operation of the data of entities, a method of the `classes` of the entities which the model has.
function add_hovers_method(classes: readonly string[]): Operation {
    return {
        ...operation("add_hovers", ["hovers: npt.ArrayLike", "*", "title: str | None = None"], "None", [
            "Add a line to the hover of each of the entities: its text, prefixed by the ``title`` (if any) as " +
                "``title: text``. The hover lines of the same entities must all have the same size.",
            "Raises a ``ValueError`` if the texts don't fit the entities, or if the entities already have hover " +
                "lines of another size.",
        ]),
        classes,
        receiver: `entities: ${classes.join(" | ")}`,
    };
}

// The method of a graph operation, which calls it with the object, its positional arguments, and its keyword
// arguments, preceded by an empty line. A result of `Self` is cast, since the operation returns the receiver's type.
function operation_method(method: Operation): string[] {
    const call_arguments = ["self"];
    let is_keyword = false;
    for (const parameter of method.parameters) {
        if (parameter === "*") {
            is_keyword = true;
        } else {
            const name = parameter.slice(0, parameter.indexOf(":"));
            call_arguments.push(is_keyword ? `${name}=${name}` : name);
        }
    }
    const call = `_graph_operations().${method.name}(${call_arguments.join(", ")})`;
    const text = [
        ...method.sentences,
        "The package of the language does it, by the code it sets with :py:obj:`set_graph_operations`.",
    ].join(" ");
    let body = `return ${call}`;
    if (method.result === "None") {
        body = call;
    } else if (method.result === "Self") {
        body = `return cast(Self, ${call})`;
    }
    return [
        "",
        `${INDENT}def ${method.name}(${["self", ...method.parameters].join(", ")}) -> ${method.result}:`,
        docstring([text], `${INDENT}${INDENT}`),
        `${INDENT}${INDENT}${body}`,
    ];
}

// The member of `GraphOperations` of a graph operation, preceded by an empty line. It takes every argument, so its
// parameters have no defaults.
function operation_member(method: Operation): string[] {
    const receiver_type = method.receiver.slice(method.receiver.indexOf(":") + 1).trim();
    const parameters = method.parameters.map((parameter) => parameter.replace(/ = .*$/, ""));
    const result = method.result === "Self" ? receiver_type : method.result;
    const methods = method.classes.map((name) => `:py:meth:\`${name}.${method.name}\``).join(" and ");
    return [
        "",
        `${INDENT}def ${method.name}(${["self", method.receiver, ...parameters].join(", ")}) -> ${result}:`,
        `${INDENT}${INDENT}"""The body of ${methods}."""`,
    ];
}

// The Python type of the argument of each visitor: the leaf it gets, or any part.
const VISITOR_ARGUMENTS: Partial<Readonly<Record<PlainType, string>>> = {
    DataVisitor: "DataLeaf",
    ConfigurationVisitor: "ConfigurationLeaf",
    PartVisitor: "Any",
};

// The Python spelling of a view which a sink type names. A vector view of any configuration.
const SINK_VIEW_SPELLINGS: Readonly<Record<string, string>> = {
    VectorFields: "VectorFields[VectorConfigurationFields]",
};

// The blocks of the functions file: its sink types, its named results, the `GraphOperations` protocol of the graph
// operations and the bodies with its registry, and its fronts. The view classes come only with views, so a function
// can't take a side of a heatmap without them.
function function_blocks(model: Model, is_drawn: boolean): string[] {
    for (const schema_function of model.functions) {
        for (const parameter of schema_function.parameters) {
            if (model.views.size === 0 && parameter.types.some((type) => type.kind === "heatmap_side")) {
                throw new Error(
                    `cannot generate Python: ${schema_function.name}.${parameter.name} takes a ${HEATMAP_SIDE_NAME}, ` +
                        "but the schema has no views",
                );
            }
        }
    }
    return [
        ...model.sink_types.map((sink_type) => sink_type_block(sink_type, model)),
        ...model.functions.flatMap((schema_function) =>
            schema_function.result?.kind === "named" ? [named_result_block(schema_function, model)] : [],
        ),
        registry_block(model, is_drawn),
        ...model.functions.map((schema_function) => front_block(schema_function, model)),
    ];
}

// The type alias of a sink type, with its docstring after it. A list of sinks is a sequence of any sinks.
function sink_type_block(sink_type: SinkType, model: Model): string {
    const names = sink_type.members.map((member) => {
        if (member.kind === "view" && model.views.size === 0) {
            throw new Error(
                `cannot generate Python: the sink type ${sink_type.name} names the view ${member.name}, but the ` +
                    "schema has no views",
            );
        }
        return SINK_VIEW_SPELLINGS[member.name] ?? member.name;
    });
    if (sink_type.is_or_list) {
        names.push(`Sequence[${ANY_SINK_NAME}]`);
    }
    return [
        `${sink_type.name}: TypeAlias = ${names.join(" | ")}`,
        docstring([python_doc_text(sink_type.doc)], ""),
    ].join("\n");
}

// The `NamedTuple` class of the named result of a function, with a docstring per field.
function named_result_block(schema_function: SchemaFunction, model: Model): string {
    const { result } = schema_function;
    if (result?.kind !== "named") {
        throw new Error(`internal error: ${schema_function.name} has no named result`); // UNTESTED
    }
    return [
        `class ${result.name}(NamedTuple):`,
        docstring([python_doc_text(result.doc)], INDENT),
        ...result.fields.flatMap((field) => [
            "",
            `${INDENT}${field.name}: ${body_type(field, model, `${result.name}.${field.name}`)}`,
            docstring([python_doc_text(field.doc)], INDENT),
        ]),
    ].join("\n");
}

// The `GraphOperations` protocol, with a member per graph operation and per body, and its registry.
function registry_block(model: Model, is_drawn: boolean): string {
    return [
        "class GraphOperations(Protocol):",
        docstring(
            [
                "The code of the package of the language which does the graph operations it writes by hand, and the " +
                    "bodies of the functions. A function's front checks its arguments, and calls its body with all " +
                    "of them. A computed default which is left out reaches the body as ``...``, and the body " +
                    "computes it.",
            ],
            INDENT,
        ),
        ...model_operations(model, is_drawn).flatMap(operation_member),
        ...model.functions.flatMap((schema_function) => body_member(schema_function, model)),
        "",
        "",
        "# The code of the package of the language (see ``set_graph_operations``), or ``None`` before one is set.",
        "_GRAPH_OPERATIONS: GraphOperations | None = None",
        "",
        "",
        "def set_graph_operations(operations: GraphOperations | None) -> None:",
        docstring(
            [
                "Set the code of the package of the language, which does the graph operations it writes by hand and " +
                    "the bodies of the functions (see :py:obj:`GraphOperations`), or clear it with ``None``. " +
                    "``somegraphspy`` sets it when it is imported.",
            ],
            INDENT,
        ),
        `${INDENT}global _GRAPH_OPERATIONS  # pylint: disable=global-statement`,
        `${INDENT}_GRAPH_OPERATIONS = operations`,
        "",
        "",
        "# The code of the package of the language. Fail if none is set.",
        "def _graph_operations() -> GraphOperations:",
        `${INDENT}if _GRAPH_OPERATIONS is None:`,
        `${INDENT}${INDENT}raise RuntimeError("no code is set to do the graph operations (import somegraphspy)")`,
        `${INDENT}return _GRAPH_OPERATIONS`,
    ].join("\n");
}

// The member of `GraphOperations` of the body of a function, preceded by an empty line. It takes every argument, so its
// parameters have no defaults.
function body_member(schema_function: SchemaFunction, model: Model): string[] {
    const parameters = function_parameters(schema_function, model, false);
    return [
        "",
        `${INDENT}def ${schema_function.name}(${["self", ...parameters].join(", ")}) -> ` +
            `${result_type(schema_function, model)}:`,
        `${INDENT}${INDENT}"""The body of :py:func:\`${schema_function.name}\`."""`,
    ];
}

// The front of a function: it checks its arguments, applies its literal defaults, and calls its body.
function front_block(schema_function: SchemaFunction, model: Model): string {
    const { name } = schema_function;
    const call_arguments = schema_function.parameters.map((parameter) => {
        const value = argument_expression(parameter, model, `${name}.${parameter.name}`);
        return parameter.form === "keyword" ? `${parameter.name}=${value}` : value;
    });
    const call = `_graph_operations().${name}(${call_arguments.join(", ")})`;
    const paragraphs = [
        python_doc_text(schema_function.doc),
        ...schema_function.parameters.map(
            (parameter) => `\`\`${parameter.name}\`\`: ${parameter_doc(parameter, model, `${name}.${parameter.name}`)}`,
        ),
    ];
    const { result } = schema_function;
    if (result?.kind === "value") {
        paragraphs.push(`Returns ${lower_first(python_doc_text(result.value.doc))}`);
    } else if (result?.kind === "named") {
        paragraphs.push(`Returns a :py:obj:\`${result.name}\`: ${lower_first(python_doc_text(result.doc))}`);
    }
    paragraphs.push("Raises a ``ValueError`` if an argument is invalid, or as the body refuses it.");
    return [
        `def ${name}(${function_parameters(schema_function, model, true).join(", ")}) -> ` +
            `${result_type(schema_function, model)}:`,
        docstring([paragraphs.join("\n\n")], INDENT),
        `${INDENT}${result === null ? call : `return ${call}`}`,
    ].join("\n");
}

// A text with its first letter in lower case, to follow a word of a sentence.
function lower_first(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1);
}

// The parameters of a function, with a `*` before its keywords: those of its front (each optional one defaults to
// `...`, Python's `DEFAULT`), or those of its body (which gets every argument, and a computed default maybe as `...`).
function function_parameters(schema_function: SchemaFunction, model: Model, is_front: boolean): string[] {
    const parameters: string[] = [];
    for (const parameter of schema_function.parameters) {
        if (parameter.form === "keyword" && !parameters.includes("*")) {
            parameters.push("*");
        }
        const where = `${schema_function.name}.${parameter.name}`;
        const type = is_front ? input_value_type(parameter, model, where) : body_type(parameter, model, where);
        switch (parameter.default.kind) {
            case "required":
                parameters.push(`${parameter.name}: ${type}`);
                break;
            case "literal":
                parameters.push(
                    is_front ? `${parameter.name}: ${type} | EllipsisType = ...` : `${parameter.name}: ${type}`,
                );
                break;
            case "computed":
                parameters.push(`${parameter.name}: ${type} | EllipsisType${is_front ? " = ..." : ""}`);
                break;
            default:
                unreachable(parameter.default);
        }
    }
    return parameters;
}

// The Python type of the result of a function (`None` if it returns nothing).
function result_type(schema_function: SchemaFunction, model: Model): string {
    const { result } = schema_function;
    if (result === null) {
        return "None";
    }
    return result.kind === "named" ? result.name : body_type(result.value, model, `${schema_function.name}.result`);
}

// The Python type of a value of a function as its front takes it: as a field of its type takes it, if it is one.
function input_value_type(value: FunctionValue, model: Model, where: string): string {
    const check = value_check(value, model, where);
    return check.kind === "field" ? input_type(check.type, model) : other_value_type(check, value);
}

// The Python type of a value of a function as its body gets it, or returns it: as a field of its type holds it, if it
// is one.
function body_type(value: FunctionValue, model: Model, where: string): string {
    const check = value_check(value, model, where);
    return check.kind === "field" ? stored_type(check.type) : other_value_type(check, value);
}

// The Python type of a value of a function which isn't a field's: sinks (or any graph), a visitor, or a heatmap side.
function other_value_type(check: Exclude<ValueCheck, { kind: "field" }>, value: FunctionValue): string {
    let type: string;
    switch (check.kind) {
        case "sinks":
            type = value.types.map((each) => (each.kind === "sink" ? each.name : GRAPH_NAME)).join(" | ");
            break;
        case "visitor":
            type = `Callable[[${VISITOR_ARGUMENTS[check.name] ?? "Any"}], None]`;
            break;
        case "heatmap_side":
            type = HEATMAP_SIDE_NAME;
            break;
        default:
            return unreachable(check);
    }
    return value.is_nullable ? `${type} | None` : type;
}

// The literal default of a parameter, in Python.
function python_default(parameter: FunctionParameter, model: Model, where: string): string {
    if (parameter.default.kind !== "literal") {
        throw new Error(`internal error: ${where} has no literal default`); // UNTESTED
    }
    if (parameter.default.value === null) {
        return "None";
    }
    const check = value_check(parameter, model, where);
    if (check.kind !== "field") {
        throw new Error(`internal error: ${where} has a default which isn't a field's`); // UNTESTED
    }
    return python_value(check.type, parameter.default.value, model);
}

// The documentation of a parameter, with its default (if it has one).
function parameter_doc(parameter: FunctionParameter, model: Model, where: string): string {
    const text = python_doc_text(parameter.doc);
    switch (parameter.default.kind) {
        case "required":
            return text;
        case "literal":
            return `${text} The default is \`\`${python_default(parameter, model, where)}\`\`.`;
        case "computed":
            return `${text} The default is ${python_doc_text(parameter.default.doc)}.`;
        default:
            return unreachable(parameter.default);
    }
}

// The Python expression of the checked argument of a parameter, at a `where` (e.g. `put_vector_data.title`). A left out
// parameter (`...`) gets its literal default, and a computed default is passed on as `...`.
function argument_expression(parameter: FunctionParameter, model: Model, where: string): string {
    const check = value_check(parameter, model, where);
    const path = JSON.stringify(where);
    const { name } = parameter;
    let checked: string;
    switch (check.kind) {
        case "field":
            checked = needs_property(check.type)
                ? convert_expression(check.type, name, path, model)
                : `${field_check_expression(check.type)}(${name}, ${path})`;
            break;
        case "sinks":
            // The body's walk checks the sinks.
            checked = name;
            break;
        case "visitor":
            checked = `_check_callable(${name}, ${path})`;
            break;
        case "heatmap_side": {
            const check_side = `_check_instance(${HEATMAP_SIDE_NAME})`;
            checked = `${parameter.is_nullable ? `_check_maybe(${check_side})` : check_side}(${name}, ${path})`;
            break;
        }
        default:
            return unreachable(check);
    }
    switch (parameter.default.kind) {
        case "required":
            return checked;
        case "literal":
            return `${python_default(parameter, model, where)} if isinstance(${name}, EllipsisType) else ${checked}`;
        case "computed":
            return `${name} if isinstance(${name}, EllipsisType) else ${checked}`;
        default:
            return unreachable(parameter.default);
    }
}

// The fields which every member of a union has, with the same name and type, in the order of the first member's. A
// member which is a union has the fields it shares.
function shared_fields(union: UnionDefinition, model: Model): Field[] {
    const [first = [], ...others] = union.members.map((name) =>
        model.definitions.get(name)?.kind === "union"
            ? shared_fields(union_named(model, name), model)
            : struct_named(model, name).fields,
    );
    return first.filter((field) =>
        others.every((fields) =>
            fields.some((other) => other.name === field.name && isDeepStrictEqual(other.type, field.type)),
        ),
    );
}

// The fields of `Graph`: the data and the configuration of the first graph kind, typed by their unions. Fails unless
// the data of all the graph kinds are members of one union, and so are their configurations.
function graph_base_fields(model: Model): Field[] {
    const [first] = model.graphs;
    if (first === undefined) {
        return [];
    }
    const parent_of = (name: string) => struct_named(model, name).parent;
    const data_union = parent_of(first.data);
    const configuration_union = parent_of(first.configuration);
    if (
        data_union === null ||
        configuration_union === null ||
        model.graphs.some(
            (graph) => parent_of(graph.data) !== data_union || parent_of(graph.configuration) !== configuration_union,
        )
    ) {
        throw new Error(
            "cannot generate Python: the data of the graph kinds must be members of one union, " +
                "and so must their configurations",
        );
    }
    return struct_named(model, first.name).fields.map((field) => ({
        ...field,
        type: { kind: "union", name: field.name === "data" ? data_union : configuration_union },
    }));
}

// The abstract property of a field of the base class of a union. A read-only property has no setter.
function abstract_property(field: Field, is_read_only: boolean, model: Model): string[] {
    const doc = docstring([python_doc_text(field.doc)], `${INDENT}${INDENT}`);
    const lines = [
        "",
        `${INDENT}@property`,
        `${INDENT}@abstractmethod`,
        `${INDENT}def ${field.name}(self) -> ${stored_type(field.type)}:`,
        doc,
    ];
    if (!is_read_only) {
        const value_type = needs_property(field.type) ? input_type(field.type, model) : stored_type(field.type);
        lines.push(
            "",
            `${INDENT}@${field.name}.setter`,
            `${INDENT}@abstractmethod`,
            `${INDENT}def ${field.name}(self, value: ${value_type}) -> None:`,
            doc,
        );
    }
    return lines;
}

// Whether a field type needs a property, whose setter accepts more than its getter returns.
function needs_property(type: FieldType): boolean {
    switch (type.kind) {
        case "struct":
        case "union":
        case "matrix":
            return true;
        case "array":
            return type.buffer !== null || is_scalar_array(type) || is_shorthand_array(type);
        case "nullable":
            return needs_property(type.inner);
        case "scalar":
        case "index":
        case "tree":
        case "enum":
            return false;
        default:
            return unreachable(type);
    }
}

// The class of a struct. A graph class also has the methods of its views, whose shapes and classes of parts go to the
// `view_blocks`.
function struct_class(definition: StructDefinition, base: string, model: Model, view_blocks: string[]): string {
    const { name, fields } = definition;
    const plain = fields.filter((field) => !needs_property(field.type));
    const properties = fields.filter((field) => needs_property(field.type));
    const slots = [...plain.map((field) => field.name), ...properties.map((field) => `_${field.name}`)];
    const slots_text = tuple_text(slots.map((slot) => `"${slot}"`));
    const names_text = tuple_text(fields.map((field) => `"${field.name}"`));
    const lines = [
        `class ${name}(${base}):`,
        docstring([python_doc_text(definition.doc)], INDENT),
        "",
        `${INDENT}__slots__ = ${slots_text}`,
        "",
        `${INDENT}__match_args__ = ${names_text}`,
        "",
        `${INDENT}_CHECKS: ClassVar[dict[str, Callable[[Any, str], Any]]] = {`,
        ...plain.map((field) => `${INDENT}${INDENT}"${field.name}": ${field_check_expression(field.type)},`),
        `${INDENT}}`,
        ...(definition.parent === null ? [] : ["", `${INDENT}_KIND = "${name}"`]),
        "",
        `${INDENT}_IS_ABSTRACT = False`,
        "",
        `${INDENT}_WIRE: ClassVar[tuple[tuple[str, _Writer, _Reader], ...]] = (`,
        ...fields.map((field) => {
            const write = write_expression(field.type);
            return `${INDENT}${INDENT}("${field.name}", ${write}, ${field_read_expression(field.type)}),`;
        }),
        `${INDENT})`,
    ];
    for (const field of plain) {
        // An attribute docstring (after the annotation) reaches jedi and Sphinx. A `#:` comment reaches only Sphinx.
        lines.push(
            "",
            `${INDENT}${field.name}: ${stored_type(field.type)}`,
            docstring([python_doc_text(field.doc)], INDENT),
        );
    }
    const parameters = fields.map((field) => parameter(field, model));
    const assignments = fields.map((field) => assignment(field, model));
    lines.push(
        "",
        `${INDENT}def __init__(self${parameters.length > 0 ? ", *, " : ""}${parameters.join(", ")}) -> None:`,
        ...(assignments.length > 0 ? assignments : [`${INDENT}${INDENT}pass`]),
    );
    for (const field of properties) {
        const path = `"${name}.${field.name}"`;
        lines.push(
            "",
            `${INDENT}@property`,
            `${INDENT}def ${field.name}(self) -> ${stored_type(field.type)}:`,
            docstring([python_doc_text(field.doc)], `${INDENT}${INDENT}`),
            `${INDENT}${INDENT}return self._${field.name}`,
            "",
            `${INDENT}@${field.name}.setter`,
            `${INDENT}def ${field.name}(self, value: ${input_type(field.type, model)}) -> None:`,
            // jedi (IPython's completion) takes the doc of a property from its setter, and `help` from its getter.
            docstring([python_doc_text(field.doc)], `${INDENT}${INDENT}`),
            `${INDENT}${INDENT}self._${field.name} = ${convert_expression(field.type, "value", path, model)}`,
        );
    }
    for (const view of model.views.get(name) ?? []) {
        for (const method of view_methods(name, view, model, view_blocks)) {
            lines.push("", method);
        }
    }
    if (name === HEATMAP_GRAPH) {
        lines.push(...heatmap_size_methods().flatMap(operation_method));
    }
    if (HOVERED_ENTITIES.has(name)) {
        lines.push(...operation_method(add_hovers_method(hovered_entities(model))));
    }
    return lines.join("\n");
}

// The roles a part may play in a graph (`PartRole` in python_views.py).
const PART_ROLES: ReadonlySet<string> = new Set(["x", "y", "values"]);

// The methods of a graph class for one of its views. Each view of a list of parts adds its shape and its class to the
// `view_blocks`.
function view_methods(graph_name: string, view: View, model: Model, view_blocks: string[]): string[] {
    const { get, add } = view_method_names(view);
    const doc = python_doc_text(view.doc);
    switch (view.view) {
        case "axis":
        case "colors":
        case "sizes": {
            const kind = view.view.charAt(0).toUpperCase() + view.view.slice(1);
            const configuration = `_${view.view}_configuration_fields(${at(view.configuration)})`;
            return [
                method_text(get, [], [doc], `${kind}VectorFields`, [
                    `return _vector_fields(${at(view.values)}, ${at(view.entities)}, ${configuration})`,
                ]),
            ];
        }
        case "entities":
            return [
                method_text(get, [], [doc], path_type(graph_name, view.entities, model), [
                    `return ${at(view.entities)}`,
                ]),
            ];
        case "arrangement":
            return [
                method_text(get, [], [doc], path_type(graph_name, view.arrangement, model), [
                    `return ${at(view.arrangement)}`,
                ]),
            ];
        case "vector_data":
            return [
                method_text(get, [], [doc], "VectorDataFields", [
                    `return _vector_data_fields(${at(view.values)}, ${at(view.entities)})`,
                ]),
            ];
        case "matrix": {
            const paths = [view.values, view.entities, view.rows, view.columns, view.configuration];
            return [
                method_text(get, [], [doc], "MatrixFields", [
                    `return _matrix_fields(${paths.map((path) => at(path)).join(", ")})`,
                ]),
            ];
        }
        case "side":
            return [
                method_text(get, [], [doc], "HeatmapSide", [
                    `return HeatmapSide(self, ${is_rows_side(graph_name, view) ? "True" : "False"})`,
                ]),
            ];
        case "annotations": {
            const element = element_name(graph_name, view.array, model);
            const colors = `_colors_configuration_fields(${at(view.configuration, view.part)})`;
            return [
                method_text(
                    get,
                    ["*", "index: int"],
                    [
                        doc,
                        "",
                        "Returns the view of the colors of the annotation at the (0-based) ``index``. Raises a " +
                            "``ValueError`` if there is no annotation at the index.",
                    ],
                    "ColorsVectorFields",
                    [
                        `${view.part} = _part_at(${at(view.array)}, index, "${graph_name}.${view.array.join(".")}")`,
                        `return _vector_fields(${at(view.values, view.part)}, ${at(view.entities)}, ${colors})`,
                    ],
                ),
                add_method(
                    { graph_name, name: add, part: view.part, array: view.array, element },
                    { type: "int", doc: "the (0-based) index of the new annotation", value: "index" },
                    model,
                ),
            ];
        }
        case "parts": {
            const element = element_name(graph_name, view.array, model);
            const shape = part_shape(graph_name, element, view, view_blocks);
            const fields_type = part_fields_class(graph_name, element, view, model, view_blocks);
            const part = `_part_at(${at(view.array)}, index, "${graph_name}.${view.array.join(".")}")`;
            return [
                method_text(
                    get,
                    ["*", "index: int"],
                    [
                        doc,
                        "",
                        "Returns the view of the part at the (0-based) ``index``. Raises a ``ValueError`` if there " +
                            "is no part at the index.",
                    ],
                    fields_type,
                    [`return ${fields_type}(self, index, ${part}, ${shape})`],
                ),
                add_method(
                    { graph_name, name: add, part: view.part, array: view.array, element },
                    {
                        type: fields_type,
                        doc: "the view of the new part",
                        value: `${fields_type}(self, index, value, ${shape})`,
                    },
                    model,
                ),
            ];
        }
        default:
            return unreachable(view);
    }
}

// The method which appends a part to a list of parts (or of annotations) of a graph, and returns its result.
function add_method(
    target: {
        readonly graph_name: string;
        readonly name: string | null;
        readonly part: string;
        readonly array: ViewPath;
        readonly element: string;
    },
    result: { readonly type: string; readonly doc: string; readonly value: string },
    model: Model,
): string {
    const { graph_name, name, part, array, element } = target;
    if (name === null) {
        throw new Error(`internal error: no add method for ${graph_name}.${array.join(".")}`); // UNTESTED
    }
    const is_optional = struct_named(model, element).fields.every((field) => "default" in field);
    const input = input_type({ kind: "struct", name: element }, model);
    const given = is_optional ? `${element}() if isinstance(${part}, EllipsisType) else ${part}` : part;
    return method_text(
        name,
        [is_optional ? `${part}: ${input} | EllipsisType = ...` : `${part}: ${input}`],
        [
            `Append ${article(element)} :py:obj:\`${element}\` to \`\`${array.join(".")}\`\`.` +
                (is_optional ? " By default, each field of the new part has its default." : ""),
            "",
            `Returns ${result.doc}.`,
        ],
        result.type,
        [
            `index = len(${at(array)})`,
            `value = _to_struct(${given}, _element_path("${graph_name}.${array.join(".")}", index), ${element})`,
            `_append(${at(array)}, value)`,
            `return ${result.value}`,
        ],
    );
}

// The shape of the parts of a view of a list of parts (`PartShape` in python_views.py), as a constant of the module.
// Returns its name. Fail unless each role is an axis role of `PART_ROLES`.
function part_shape(
    graph_name: string,
    element: string,
    view: Extract<View, { view: "parts" }>,
    view_blocks: string[],
): string {
    const name = `_${graph_name.replace(/(?<!^)([A-Z])/g, "_$1").toUpperCase()}_${view.part.toUpperCase()}_PART_SHAPE`;
    const entities = at(view.entities.split("."), "part");
    const roles = view.roles.map((role) => {
        if (role.view !== "axis" || !PART_ROLES.has(role.name)) {
            throw new Error(
                `cannot generate Python: the role ${graph_name}.${view.name}.${role.name} isn't an axis role named ` +
                    [...PART_ROLES].join(", "),
            );
        }
        const configuration = `_axis_configuration_fields(${at(role.configuration, "graph")})`;
        const fields = `_vector_fields(${at(role.values, "part")}, ${entities}, ${configuration})`;
        return `"${role.name}": lambda graph, part: ${fields},`;
    });
    const parts_path = `${graph_name}.${view.array.join(".")}`;
    view_blocks.push(
        [
            `# How the views of the parts of \`\`${parts_path}\`\` reach their entities and roles.`,
            `${name}: PartShape[${graph_name}, ${element}] = PartShape(`,
            `${INDENT}name="${element}",`,
            `${INDENT}entities=lambda part: ${entities},`,
            `${INDENT}roles={${roles.join(" ")}},`,
            ")",
        ].join("\n"),
    );
    return name;
}

// The members of a part view (`PartFields` in python_views.py), which the fields of its part don't override.
const PART_FIELDS_MEMBERS: ReadonlySet<string> = new Set(["graph", "index", "data", "entities", ...PART_ROLES]);

// The class of the views of the parts of a view of a list of parts, as a block of the module. Returns its name. Each
// field of the part is also a property of the view, unless it is a member of `PartFields`.
function part_fields_class(
    graph_name: string,
    element: string,
    view: Extract<View, { view: "parts" }>,
    model: Model,
    view_blocks: string[],
): string {
    const name = part_fields_name(view.part);
    const fields = struct_named(model, element).fields.filter((field) => !PART_FIELDS_MEMBERS.has(field.name));
    const lines = [
        `class ${name}(PartFields[${graph_name}, ${element}]):`,
        docstring(
            [
                `The view of ${article(element)} :py:obj:\`${element}\` of ` +
                    `\`\`${graph_name}.${view.array.join(".")}\`\` (see :py:obj:\`PartFields\`).` +
                    " Each field of the part, other than its roles, is also a property of " +
                    "the view.",
            ],
            INDENT,
        ),
        "",
        `${INDENT}__slots__ = ()`,
    ];
    for (const field of fields) {
        // jedi (IPython's completion) takes the doc of a property from its setter, and `help` from its getter.
        lines.push(
            "",
            `${INDENT}@property`,
            `${INDENT}def ${field.name}(self) -> ${stored_type(field.type)}:`,
            docstring([python_doc_text(field.doc)], `${INDENT}${INDENT}`),
            `${INDENT}${INDENT}return self.data.${field.name}`,
            "",
            `${INDENT}@${field.name}.setter`,
            `${INDENT}def ${field.name}(self, value: ${input_type(field.type, model)}) -> None:`,
            docstring([python_doc_text(field.doc)], `${INDENT}${INDENT}`),
            `${INDENT}${INDENT}self.data.${field.name} = value`,
        );
    }
    view_blocks.push(lines.join("\n"));
    return name;
}

// Whether a side view is of the rows (rather than of the columns). Fail unless its paths are those of the rows or of
// the columns of a heatmap.
function is_rows_side(graph_name: string, view: Extract<View, { view: "side" }>): boolean {
    for (const side of ["rows", "columns"]) {
        if (
            isDeepStrictEqual(view.data, ["data", side]) &&
            isDeepStrictEqual(view.configuration, ["configuration", side])
        ) {
            return side === "rows";
        }
    }
    throw new Error(
        `cannot generate Python: the side view ${graph_name}.${view.name} isn't the rows or the columns of a heatmap`,
    );
}

// The struct of the elements of a list of parts (or of annotations) of a graph, which the loader checked.
function element_name(graph_name: string, array: ViewPath, model: Model): string {
    const type = resolved_type(model, graph_name, array, `${graph_name}.${array.join(".")}`);
    if (type.kind !== "array" || type.element.kind !== "struct") {
        throw new Error(`internal error: ${graph_name}.${array.join(".")} isn't an array of structs`); // UNTESTED
    }
    return type.element.name;
}

// The type of the field a path of a view leads to, from a graph.
function path_type(graph_name: string, path: ViewPath, model: Model): string {
    return stored_type(resolved_type(model, graph_name, path, `${graph_name}.${path.join(".")}`));
}

// The expression of a path, from a variable (by default, `self`).
function at(path: ViewPath, start = "self"): string {
    return [start, ...path].join(".");
}

// The indefinite article of a name.
function article(name: string): string {
    return /^[AEIOU]/.test(name) ? "an" : "a";
}

// A method of a class, with its docstring.
function method_text(
    name: string,
    parameters: readonly string[],
    lines: readonly string[],
    returns: string,
    body: readonly string[],
): string {
    return [
        `${INDENT}def ${name}(${["self", ...parameters].join(", ")}) -> ${returns}:`,
        docstring(lines, `${INDENT}${INDENT}`),
        ...body.map((line) => `${INDENT}${INDENT}${line}`),
    ].join("\n");
}

// The builder of the graphs of a graph kind (e.g. `points_graph`), which takes the fields of the graph's data and its
// `configuration`, each as a keyword, with the defaults of their `__init__`.
function builder_function(graph: GraphKind, model: Model): string {
    const data_fields = struct_named(model, graph.data).fields;
    const configuration = struct_named(model, graph.name).fields.find((field) => field.name === "configuration");
    if (configuration === undefined) {
        throw new Error(`internal error: ${graph.name} has no configuration`); // UNTESTED
    }
    const parameters = [...data_fields, configuration].map((field) => parameter(field, model));
    const data_arguments = data_fields.map((field) => `${field.name}=${field.name}`).join(", ");
    return [
        `def ${builder_name(graph)}(*, ${parameters.join(", ")}) -> ${graph.name}:`,
        docstring(
            [
                `A :py:obj:\`${graph.name}\` of the fields of its :py:obj:\`${graph.data}\`, and its ` +
                    `:py:obj:\`${graph.configuration}\`. A field which isn't given has its default.`,
            ],
            INDENT,
        ),
        `${INDENT}return ${graph.name}(data=${graph.data}(${data_arguments}), configuration=configuration)`,
    ].join("\n");
}

// The `__init__` parameter of a field. A field with a default defaults to `...`, Python's `DEFAULT`, which a caller may
// also pass to say the field is left out, as in every language's one API. So `__init__` builds the default, and no two
// instances share a mutable one (a struct, or a list holding one).
function parameter(field: Field, model: Model): string {
    const type = input_type(field.type, model);
    return "default" in field ? `${field.name}: ${type} | EllipsisType = ...` : `${field.name}: ${type}`;
}

// The `__init__` assignment of a field, through `setattr`. Otherwise jedi (IPython's completion) would take the field
// from the assignment, rather than from the class: a property's type would include the shorthands of its parameter,
// and a plain field would lose its docstring.
function assignment(field: Field, model: Model): string {
    let value = field.name;
    if ("default" in field) {
        const default_value = python_value(field.type, field.default, model);
        value = `${default_value} if isinstance(${field.name}, EllipsisType) else ${field.name}`;
    }
    return `${INDENT}${INDENT}setattr(self, "${field.name}", ${value})`;
}

// The Python type a field holds (and returns).
function stored_type(type: FieldType): string {
    switch (type.kind) {
        case "scalar":
            return SCALAR_TYPES[single_scalar(type.scalar)];
        case "index":
            return "int";
        case "tree":
            return TREE_NAME;
        case "struct":
        case "union":
        case "enum":
            return type.name;
        case "array":
            return type.buffer === null
                ? `Sequence[${stored_type(type.element)}]`
                : SCALAR_ARRAY_TYPES[element_scalar(type.element)];
        case "matrix":
            return SCALAR_ARRAY_TYPES[element_scalar(type.element)];
        case "nullable":
            return `${stored_type(type.inner)} | None`;
        default:
            return unreachable(type);
    }
}

// Whether an array holds scalars, indices or nullable scalars, so it is never empty.
function is_scalar_array(type: ArrayType): boolean {
    const element = type.element.kind === "nullable" ? type.element.inner : type.element;
    return element.kind === "scalar" || element.kind === "index";
}

// Whether an array holds unions or structs (or nulls), each of which may be given by a shorthand.
function is_shorthand_array(type: ArrayType): boolean {
    const element = type.element.kind === "nullable" ? type.element.inner : type.element;
    return element.kind === "union" || element.kind === "struct";
}

// The Python constant of the elements of a matrix, which is always sent as a buffer.
function matrix_elements(type: MatrixType): string {
    if (type.buffer === null) {
        throw new Error("cannot generate Python: a matrix which can't be sent as a buffer");
    }
    return elements_constant(type.element);
}

// The scalar type of the elements of an array which may be sent as a buffer (an index is an integer).
function element_scalar(element: FieldType): ScalarName {
    switch (element.kind) {
        case "scalar":
            return element.scalar;
        case "index":
            return "integer";
        default:
            throw new Error(`internal error: a buffer of ${element.kind} elements`); // ONLY SEEMS TESTED
    }
}

// The scalar type of a single value, which is never a number or string.
function single_scalar(scalar: ScalarName): SingleScalar {
    if (scalar === "number_or_string") {
        throw new Error("internal error: a number or string outside an array"); // UNTESTED
    }
    return scalar;
}

// The Python constant of the elements of an array which may be sent as a buffer.
function elements_constant(element: FieldType): string {
    return element.kind === "index" ? "_INDICES" : SCALAR_ELEMENTS[element_scalar(element)];
}

// The Python type a field accepts: what it holds, and its shorthands.
function input_type(type: FieldType, model: Model): string {
    switch (type.kind) {
        case "struct":
            return `${type.name} | tuple[Any, ...]`;
        case "union": {
            const { scalars, arrays, map, pairs } = union_shorthands(model, union_named(model, type.name));
            const types = [
                type.name,
                ...scalars.map(({ scalar }) => SCALAR_TYPES[single_scalar(scalar)]),
                ...arrays.map(({ field }) => input_type(field.type, model)),
                ...(map === null ? [] : ["dict[Any, Any]"]),
                ...(pairs === null ? [] : ["Sequence[tuple[Any, Any]]"]),
            ];
            return [...new Set(types)].join(" | ");
        }
        case "array":
            if (type.buffer !== null) {
                return "npt.ArrayLike";
            }
            if (is_shorthand_array(type)) {
                return `Sequence[${input_type(type.element, model)}]`;
            }
            // `npt.ArrayLike` has no `None` elements, so the sequence of the stored type stays.
            return is_scalar_array(type) ? `${stored_type(type)} | npt.ArrayLike` : stored_type(type);
        case "matrix":
            return "npt.ArrayLike";
        case "nullable":
            return `${input_type(type.inner, model)} | None`;
        case "scalar":
        case "index":
        case "tree":
        case "enum":
            return stored_type(type);
        default:
            return unreachable(type);
    }
}

// The kind of a field which holds a single number, integer or index (or null), or null if it holds anything else. A
// single number must fit in a float32, and a single integer or index must be an integer of R.
function single_kind(type: FieldType): SingleKind | null {
    const value_type = type.kind === "nullable" ? type.inner : type;
    if (value_type.kind === "index") {
        return "index";
    }
    if (value_type.kind === "scalar" && (value_type.scalar === "number" || value_type.scalar === "integer")) {
        return value_type.scalar;
    }
    return null;
}

// The Python expression of the check of a plain field (evaluated when its class is created).
function field_check_expression(type: FieldType): string {
    const kind = single_kind(type);
    if (kind === null) {
        return check_expression(type);
    }
    return type.kind === "nullable" ? `_check_maybe(${SINGLE_CHECKS[kind]})` : SINGLE_CHECKS[kind];
}

// The Python expression of the reader of a field from the wire.
function field_read_expression(type: FieldType): string {
    const kind = single_kind(type);
    if (kind === null) {
        return read_expression(type);
    }
    return type.kind === "nullable" ? `_read_maybe(${SINGLE_READERS[kind]})` : SINGLE_READERS[kind];
}

// The Python expression of the check of a field type (evaluated when its class is created).
function check_expression(type: FieldType): string {
    switch (type.kind) {
        case "scalar":
            return SCALAR_CHECKS[single_scalar(type.scalar)];
        case "index":
            return "_check_index";
        case "tree":
            return `_check_instance(${TREE_NAME})`;
        case "struct":
            return `_check_struct(${type.name})`;
        case "union":
        case "enum":
            return `_check_instance(${type.name})`;
        case "array":
            return `_check_sequence(${check_expression(type.element)})`;
        case "matrix":
            throw new Error("internal error: a matrix field is a property"); // ONLY SEEMS TESTED
        case "nullable":
            // A nullable string element may also be missing as a NaN (see `_check_maybe_str`).
            if (type.inner.kind === "scalar" && type.inner.scalar === "string") {
                return "_check_maybe_str";
            }
            return `_check_maybe(${check_expression(type.inner)})`;
        default:
            return unreachable(type);
    }
}

// The Python expression of the writer of a field type to the wire.
function write_expression(type: FieldType): string {
    switch (type.kind) {
        case "scalar":
            return SCALAR_WRITERS[single_scalar(type.scalar)];
        case "index":
            return "_write_index";
        case "tree":
            return "_write_tree";
        case "enum":
            return `_write_enum(${type.name})`;
        case "struct":
        case "union":
            return `_write_struct(${type.name})`;
        case "array":
            if (type.buffer !== null) {
                return `_write_array(${elements_constant(type.element)})`;
            }
            return is_scalar_array(type)
                ? `_write_sequence(${write_expression(type.element)}, is_never_empty=True)`
                : `_write_sequence(${write_expression(type.element)})`;
        case "matrix":
            return `_write_matrix(${matrix_elements(type)})`;
        case "nullable":
            return `_write_maybe(${write_expression(type.inner)})`;
        default:
            return unreachable(type);
    }
}

// The Python expression of the reader of a field type from the wire.
function read_expression(type: FieldType): string {
    switch (type.kind) {
        case "scalar":
            return SCALAR_READERS[single_scalar(type.scalar)];
        case "index":
            return "_read_index";
        case "tree":
            return "_read_tree";
        case "enum":
            return `_read_enum(${type.name})`;
        case "struct":
            return `_read_struct(${type.name})`;
        case "union":
            return `_read_union(${type.name})`;
        case "array":
            if (type.buffer !== null) {
                return `_read_array(${elements_constant(type.element)})`;
            }
            return is_scalar_array(type)
                ? `_read_sequence(${read_expression(type.element)}, is_never_empty=True)`
                : `_read_sequence(${read_expression(type.element)})`;
        case "matrix":
            return `_read_matrix(${matrix_elements(type)})`;
        case "nullable":
            return `_read_maybe(${read_expression(type.inner)})`;
        default:
            return unreachable(type);
    }
}

// The Python expression converting a `value` (an expression) assigned to a property field, at a `path` (an expression).
function convert_expression(type: FieldType, value: string, path: string, model: Model): string {
    switch (type.kind) {
        case "struct":
            return `_to_struct(${value}, ${path}, ${type.name})`;
        case "union":
            return `${union_check_expression(type.name, model)}(${value}, ${path})`;
        case "array":
            if (type.buffer === null) {
                return `_check_sequence(${element_check_expression(type.element, model)})(${value}, ${path})`;
            }
            return `_to_array(${value}, ${path}, ${elements_constant(type.element)})`;
        case "matrix":
            return `_to_matrix(${value}, ${path}, ${matrix_elements(type)})`;
        case "nullable":
            return `None if ${value} is None else ${convert_expression(type.inner, value, path, model)}`;
        case "scalar":
        case "index":
        case "tree":
        case "enum":
            throw new Error(`internal error: a ${type.kind} field isn't a property`); // ONLY SEEMS TESTED
        default:
            return unreachable(type);
    }
}

// The Python expression of the check of an element of an array which is a property. A union (or null) element also
// converts its shorthands, as a struct element converts a tuple of its fields.
function element_check_expression(type: FieldType, model: Model): string {
    if (type.kind === "union") {
        return union_check_expression(type.name, model);
    }
    if (type.kind === "nullable" && type.inner.kind === "union") {
        return `_check_maybe(${union_check_expression(type.inner.name, model)})`;
    }
    return check_expression(type);
}

// The Python expression of the check of a value of a union, which converts its shorthands (see `_check_union`).
function union_check_expression(name: string, model: Model): string {
    const { scalars, arrays, map, pairs } = union_shorthands(model, union_named(model, name));
    const scalar_items = scalars.map(
        ({ scalar, member, field }) => `(${SCALAR_PREDICATES[single_scalar(scalar)]}, ${member.name}, "${field.name}")`,
    );
    const array_items = arrays.map(({ member, field, type }) => {
        const n_dimensions = type.kind === "matrix" ? 2 : 1;
        const predicates = tuple_text(element_predicates(type.element));
        return `(${String(n_dimensions)}, ${predicates}, ${member.name}, "${field.name}")`;
    });
    const pairs_text = (shorthand: PairsShorthand | null): string =>
        shorthand === null
            ? "None"
            : `(${shorthand.member.name}, "${shorthand.keys.name}", "${shorthand.values.name}")`;
    return (
        `_check_union(${name}, ${tuple_text(scalar_items)}, array_members=${tuple_text(array_items)}, ` +
        `map_member=${pairs_text(map)}, pairs_member=${pairs_text(pairs)})`
    );
}

// The predicates of the kinds of the elements of an array shorthand, one of which its first element passes. A missing
// element (see `_is_missing`) fits a nullable element.
function element_predicates(element: FieldType): string[] {
    switch (element.kind) {
        case "scalar":
            return element.scalar === "number_or_string"
                ? [SCALAR_PREDICATES.number, SCALAR_PREDICATES.string]
                : [SCALAR_PREDICATES[element.scalar]];
        case "index":
            return [SCALAR_PREDICATES.integer];
        case "nullable":
            return [...element_predicates(element.inner), "_is_missing"];
        case "tree":
        case "struct":
        case "union":
        case "enum":
        case "array":
        case "matrix":
            throw new Error(`internal error: a ${element.kind} isn't a scalar array element`); // ONLY SEEMS TESTED
        default:
            return unreachable(element);
    }
}

// A Python tuple of the texts of its items.
function tuple_text(items: readonly string[]): string {
    return items.length === 1 ? `(${String(items[0])},)` : `(${items.join(", ")})`;
}

// A Python expression for a (default) value of a field type. Sequences are tuples (immutable defaults), and a struct or
// union value may be partial.
function python_value(type: FieldType, value: JsonValue | undefined, model: Model): string {
    switch (type.kind) {
        case "scalar":
            return scalar_value(type.scalar, value);
        case "index":
            if (typeof value !== "number") {
                throw new Error(`internal error: the index ${JSON.stringify(value)} isn't a number`); // UNTESTED
            }
            return String(value);
        case "tree":
            throw new Error("cannot generate Python: a tree default must be null");
        case "enum":
            if (typeof value !== "string") {
                throw new Error(`internal error: the enum value ${JSON.stringify(value)} isn't a string`); // UNTESTED
            }
            return `${type.name}.${value}`;
        case "struct":
            return struct_value(struct_named(model, type.name), value, model);
        case "union": {
            const kind = is_json_object(value) ? value.kind : undefined;
            const leaf = leaf_structs(model, type.name).find((candidate) => candidate.name === kind);
            if (leaf === undefined) {
                const kind_text = JSON.stringify(kind); // UNTESTED
                throw new Error(`internal error: no member of ${type.name} has the kind ${kind_text}`); // UNTESTED
            }
            return struct_value(leaf, value, model);
        }
        case "array":
            return python_tuple(value, (element) => python_value(type.element, element, model));
        case "matrix":
            return python_tuple(value, (row) =>
                python_tuple(row, (element) => python_value(type.element, element, model)),
            );
        case "nullable":
            return value === null ? "None" : python_value(type.inner, value, model);
        default:
            return unreachable(type);
    }
}

// A Python tuple of the elements of a (default) array, each given by a function.
function python_tuple(value: JsonValue | undefined, python_element: (element: JsonValue) => string): string {
    if (!Array.isArray(value)) {
        throw new Error(`internal error: the array ${JSON.stringify(value)} isn't an array`); // UNTESTED
    }
    return tuple_text(value.map(python_element));
}

// Whether a JSON value is an object.
function is_json_object(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A Python literal of a scalar value.
function scalar_value(scalar: ScalarName, value: JsonValue | undefined): string {
    switch (scalar) {
        case "boolean":
            if (typeof value !== "boolean") {
                throw new Error(`internal error: the boolean ${JSON.stringify(value)} isn't one`); // UNTESTED
            }
            return value ? "True" : "False";
        case "integer":
        case "number":
            if (typeof value !== "number") {
                throw new Error(`internal error: the ${scalar} ${JSON.stringify(value)} isn't a number`); // UNTESTED
            }
            return String(value);
        case "string":
            if (typeof value !== "string") {
                throw new Error(`internal error: the string ${JSON.stringify(value)} isn't one`); // UNTESTED
            }
            return JSON.stringify(value);
        case "number_or_string":
            if (typeof value !== "number" && typeof value !== "string") {
                throw new Error(`internal error: ${JSON.stringify(value)} isn't a number or a string`); // UNTESTED
            }
            return typeof value === "number" ? String(value) : JSON.stringify(value);
        default:
            return unreachable(scalar);
    }
}

// A Python expression constructing a (partial) value of a struct, with only its given fields.
function struct_value(definition: StructDefinition, value: JsonValue | undefined, model: Model): string {
    if (!is_json_object(value)) {
        throw new Error(`internal error: the ${definition.name} ${JSON.stringify(value)} isn't an object`); // UNTESTED
    }
    const fields = Object.entries(value)
        .filter(([key]) => key !== "kind")
        .map(([key, item]) => {
            const field = definition.fields.find((candidate) => candidate.name === key);
            if (field === undefined) {
                throw new Error(`internal error: ${definition.name} has no field ${key}`); // UNTESTED
            }
            return `${key}=${python_value(field.type, item, model)}`;
        });
    return `${definition.name}(${fields.join(", ")})`;
}
