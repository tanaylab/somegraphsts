Value = TypeVar("Value")
Struct = TypeVar("Struct", bound="SchemaStruct")
Enumerated = TypeVar("Enumerated", bound="SchemaEnum")

# Write a value to the wire, given the writer of the buffers and its path.
_Writer: TypeAlias = Callable[[Any, "_WireWriter", str], Any]

# Read a value from the wire, given the reader of the buffers and its path.
_Reader: TypeAlias = Callable[[Any, "_WireReader", str], Any]


class SchemaStruct:
    """
    The base class of every struct of the schema. Setting a plain field checks its value, and raises a ``TypeError``
    naming the field if the value has the wrong type. A field which also accepts a shorthand is a property, whose setter
    converts the shorthand (or raises the ``TypeError``). A union is abstract, so constructing it raises a
    ``TypeError``. The ``__match_args__`` of a struct are the names of its fields, in schema order, as in a dataclass.
    """

    __slots__: tuple[str, ...] = ()

    __match_args__: ClassVar[tuple[str, ...]] = ()

    # The check of each plain field (that isn't a property), by its name.
    _CHECKS: ClassVar[dict[str, Callable[[Any, str], Any]]] = {}

    # The tag of a union member on the wire (its name), or ``None`` for a struct which isn't a union member.
    _KIND: ClassVar[str | None] = None

    # The name of each field, with how to write it to the wire and read it back, in schema order.
    _WIRE: ClassVar[tuple[tuple[str, _Writer, _Reader], ...]] = ()

    # Whether this is a union (or this base class), which can't be constructed. Each struct sets it to ``False``.
    _IS_ABSTRACT: ClassVar[bool] = True

    def __new__(cls, *_arguments: Any, **_keyword_arguments: Any) -> Self:
        if cls._IS_ABSTRACT:
            raise TypeError(f"{cls.__name__} is abstract: construct one of its members")
        return super().__new__(cls)

    def __setattr__(self, name: str, value: Any) -> None:
        check = type(self)._CHECKS.get(name)
        if check is not None:
            value = check(value, f"{type(self).__name__}.{name}")
        object.__setattr__(self, name, value)

    def __eq__(self, other: object) -> bool:
        return type(self) is type(other) and all(
            _is_equal(getattr(self, name), getattr(other, name)) for name in self.__match_args__
        )

    __hash__ = None  # type: ignore[assignment]

    def __repr__(self) -> str:
        fields = ", ".join(f"{name}={getattr(self, name)!r}" for name in self.__match_args__)
        return f"{type(self).__name__}({fields})"


class SchemaEnum(Enum):
    """
    The base class of every enum of the schema. Its members are named exactly as the values of the schema, and their
    value is that name.
    """

    def __str__(self) -> str:
        return str(self.value)


def _is_equal(left: Any, right: Any) -> bool:
    if isinstance(left, np.ndarray) or isinstance(right, np.ndarray):
        return bool(np.array_equal(np.asarray(left), np.asarray(right)))
    return bool(left == right)


def _type_error(path: str, expected: str, value: Any) -> TypeError:
    return TypeError(f"{path}: expected {expected}, got {type(value).__name__}: {value!r}")


def _is_bool(value: Any) -> bool:
    return isinstance(value, (bool, np.bool_))


def _is_int(value: Any) -> bool:
    return isinstance(value, (int, np.integer)) and not _is_bool(value)


def _is_float(value: Any) -> bool:
    return isinstance(value, (int, float, np.integer, np.floating)) and not _is_bool(value)


def _is_str(value: Any) -> bool:
    return isinstance(value, str)


def _check_bool(value: Any, path: str) -> bool:
    if not _is_bool(value):
        raise _type_error(path, "a bool", value)
    return bool(value)


def _check_int(value: Any, path: str) -> int:
    if not _is_int(value):
        raise _type_error(path, "an int", value)
    return int(value)


def _check_float(value: Any, path: str) -> float:
    if not _is_float(value):
        raise _type_error(path, "a float", value)
    return float(value)


# The smallest magnitude which a float32 rounds to infinity.
_FLOAT32_LIMIT = 2.0**128 - 2.0**103


# Fail unless a (finite) float fits in a float32. It isn't rounded to one.
def _check_float32_range(number: float, path: str) -> float:
    if math.isfinite(number) and abs(number) >= _FLOAT32_LIMIT:
        raise _wire_error(path, "does not fit in a float32")
    return number


# The float of a field which holds a single float.
def _check_scalar_float(value: Any, path: str) -> float:
    return _check_float32_range(_check_float(value, path), path)


# The largest magnitude of an integer of R (whose integers are int32s, except for -2**31, which is its ``NA``).
_R_INTEGER_LIMIT = 2**31 - 1


# Fail unless an int is an integer of R.
def _check_int32_range(number: int, path: str) -> int:
    if abs(number) > _R_INTEGER_LIMIT:
        raise _wire_error(path, "does not fit in an int32")
    return number


# The int of a field which holds a single int.
def _check_scalar_int(value: Any, path: str) -> int:
    return _check_int32_range(_check_int(value, path), path)


# Fail unless a (0-based) index is an index of R. R's indices are 1-based, so it must be below the limit.
def _check_index_range(index: int, path: str) -> int:
    if index >= _R_INTEGER_LIMIT:
        raise _wire_error(path, "does not fit in an int32")
    return index


# The index of a field which holds a single index.
def _check_scalar_index(value: Any, path: str) -> int:
    return _check_index_range(_check_index(value, path), path)


def _check_str(value: Any, path: str) -> str:
    if not _is_str(value):
        raise _type_error(path, "a str", value)
    return cast(str, value)


# The check of an element of an array of numbers or strings.
def _check_float_or_str(value: Any, path: str) -> float | str:
    if _is_str(value):
        return cast(str, value)
    if not _is_float(value):
        raise _type_error(path, "a float or a str", value)
    return float(value)


def _check_index(value: Any, path: str) -> int:
    index = _check_int(value, path)
    if index < 0:
        raise _type_error(path, "a (0-based) index", value)
    return index


def _check_instance(value_type: type[Value]) -> Callable[[Any, str], Value]:
    def check(value: Any, path: str) -> Value:
        if not isinstance(value, value_type):
            raise _type_error(path, f"a {value_type.__name__}", value)
        return value

    return check


def _is_sequence(value: Any) -> bool:
    return isinstance(value, (Sequence, np.ndarray)) and not isinstance(value, (str, bytes))


# Whether a value is an array of another library (such as a pandas ``Series``, ``DataFrame`` or ``Categorical``), which
# numpy converts through its ``__array__``.
def _is_array_like(value: Any) -> bool:
    return hasattr(value, "__array__") and not isinstance(value, np.ndarray)


# The path of an element of a sequence. Consecutive indices share the brackets, as in ``matrix[0, 1]``.
def _element_path(path: str, index: int) -> str:
    if path.endswith("]"):
        return f"{path[:-1]}, {index}]"
    return f"{path}[{index}]"


# The path of an element of an array, by its indices (one per dimension).
def _indexed_path(path: str, indices: Sequence[Any]) -> str:
    for index in indices:
        path = _element_path(path, int(index))
    return path


def _check_sequence(check_element: Callable[[Any, str], Value]) -> Callable[[Any, str], list[Value]]:
    def check(value: Any, path: str) -> list[Value]:
        if _is_array_like(value):
            value = np.asarray(value)
        if not _is_sequence(value):
            raise _type_error(path, "a sequence", value)
        return [check_element(element, _element_path(path, index)) for index, element in enumerate(value)]

    return check


def _check_maybe(check_value: Callable[[Any, str], Value]) -> Callable[[Any, str], Value | None]:
    def check(value: Any, path: str) -> Value | None:
        return None if value is None else check_value(value, path)

    return check


# Whether a value is pandas' ``NA``. pandas isn't imported: only a loaded pandas can have made one.
def _is_pandas_na(value: Any) -> bool:
    pandas = sys.modules.get("pandas")
    return pandas is not None and value is pandas.NA


# Whether a value is a missing element of a sequence. A float NaN and pandas' ``NA`` are missing too: pandas 3 holds
# a missing string as NaN, pandas 2 as ``None``, and pandas' ``string`` dtype as ``NA``.
def _is_missing(value: Any) -> bool:
    return value is None or (isinstance(value, (float, np.floating)) and math.isnan(value)) or _is_pandas_na(value)


# The check of a nullable string element of a sequence, which may be missing (see ``_is_missing``).
def _check_maybe_str(value: Any, path: str) -> str | None:
    if _is_missing(value):
        return None
    return _check_str(value, path)


# The (little-endian) numpy dtype of each dtype of a buffer, except for ``string``.
_DTYPES: dict[str, np.dtype[Any]] = {
    "float32": np.dtype("<f4"),
    "float64": np.dtype("<f8"),
    "int8": np.dtype("i1"),
    "int16": np.dtype("<i2"),
    "int32": np.dtype("<i4"),
    "uint8": np.dtype("u1"),
    "uint16": np.dtype("<u2"),
    "uint32": np.dtype("<u4"),
    "bool": np.dtype("?"),
}

# The (little-endian) numpy dtype of each 64-bit integer dtype. No buffer has one, since JS holds every number as a
# double, so a field converts an array of them when it is set (see ``_narrowed_array``).
_WIDE_DTYPES: dict[str, np.dtype[Any]] = {
    "int64": np.dtype("<i8"),
    "uint64": np.dtype("<u8"),
}

_INTEGER_DTYPES = ("int8", "int16", "int32", "uint8", "uint16", "uint32")

_FLOAT_DTYPES = ("float32", "float64")

# The numpy dtype of an array of strings, numpy's ``StringDType``.
_STRING_DTYPE = np.dtype("T")


# The elements of an array which may be sent as a buffer: the dtypes its buffer may have, and the default dtype of a
# value which has no dtype of these (such as a list).
class _Elements:
    __slots__ = ("name", "dtypes", "default", "check_element", "read_element")

    def __init__(
        self,
        name: str,
        dtypes: tuple[str, ...],
        default: str,
        check_element: Callable[[Any, str], Any],
        read_element: Callable[[Any, _WireReader, str], Any],
    ) -> None:
        self.name = name
        self.dtypes = dtypes
        self.default = default
        self.check_element = check_element
        self.read_element = read_element


# The name of the dtype of a numpy dtype (of any byte order), or ``None`` if it is neither a dtype of a buffer nor a
# 64-bit integer dtype.
def _dtype_name(dtype: np.dtype[Any]) -> str | None:
    if dtype.kind == "T":
        return "string"
    for name, candidate in (*_DTYPES.items(), *_WIDE_DTYPES.items()):
        if dtype.kind == candidate.kind and dtype.itemsize == candidate.itemsize:
            return name
    return None


# The vector of a value: a 1-dimensional array of a dtype of the elements as it is, an array of 64-bit integers
# converted (see ``_narrowed_array``), and otherwise (another array, or a sequence) an array of the default dtype of
# the elements, or of ``int32`` for numbers which are all ints that fit (see ``_are_int32s``). An array of another
# library is converted by numpy first.
def _to_array(value: Any, path: str, elements: _Elements) -> npt.NDArray[Any]:
    if _is_array_like(value):
        value = np.asarray(value)
    if isinstance(value, np.ndarray):
        if value.ndim != 1:
            raise _type_error(path, f"a 1-dimensional array of {elements.name}", value)
        dtype = _dtype_name(value.dtype)
        if dtype in _WIDE_DTYPES and elements in (_NUMBERS, _NUMBERS_OR_STRINGS, _INTEGERS, _INDICES):
            return _to_array(_narrowed_array(value, path, elements), path, elements)
        if dtype is not None and dtype in elements.dtypes:
            if elements is _INDICES:
                _check_indices(value, path)
            return value
        if elements in (_STRINGS, _NUMBERS_OR_STRINGS) and value.dtype.kind == "U":
            return value.astype(_STRING_DTYPE)
        if value.dtype.kind != "O" and not (
            (elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and value.dtype.kind in "fiu")
            or (elements in (_INTEGERS, _INDICES) and value.dtype.kind in "iu")
        ):
            raise _type_error(path, f"a 1-dimensional array of {elements.name}", value)
    elif not _is_sequence(value):
        raise _type_error(path, f"a sequence of {elements.name}", value)
    values = [elements.check_element(element, _element_path(path, index)) for index, element in enumerate(value)]
    if elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and _are_int32s(value):
        return np.asarray(values, dtype=np.int32)
    return _default_array(values, path, elements)


# An array of 64-bit integers, which no buffer holds, as one of ``int32``. For numbers, one with a value which doesn't
# fit in an ``int32`` is one of ``float64`` instead, which holds integers exactly up to 2**53. A value which doesn't fit
# fails.
def _narrowed_array(array: npt.NDArray[Any], path: str, elements: _Elements) -> npt.NDArray[Any]:
    outside = np.argwhere((array < -(2**31)) | (array >= 2**31))
    if len(outside) == 0:
        return array.astype(np.int32)
    if elements.default == "int32":
        raise _wire_error(_indexed_path(path, tuple(outside[0])), "does not fit in an int32")
    inexact = np.argwhere((array < -(2**53)) | (array > 2**53))
    if len(inexact) > 0:
        raise _wire_error(_indexed_path(path, tuple(inexact[0])), "does not fit exactly in a float64")
    return array.astype(np.float64)


# Fail unless an array of integers holds only (0-based) indices.
def _check_indices(array: npt.NDArray[Any], path: str) -> None:
    negative = np.flatnonzero(array < 0)
    if len(negative) > 0:
        raise _type_error(_element_path(path, int(negative[0])), "a (0-based) index", array[negative[0]])


# The matrix of a value: a 2-dimensional array of a dtype of the elements as it is, an array of 64-bit integers
# converted (see ``_narrowed_array``), and otherwise (another array, or a sequence of rows) a C-ordered array of the
# default dtype of the elements, or of ``int32`` for numbers which are all ints that fit (see ``_are_int32s``). An
# array of another library is converted by numpy first.
def _to_matrix(value: Any, path: str, elements: _Elements) -> npt.NDArray[Any]:
    if _is_array_like(value):
        value = np.asarray(value)
    if isinstance(value, np.ndarray):
        if value.ndim != 2:
            raise _type_error(path, f"a 2-dimensional array of {elements.name}", value)
        dtype = _dtype_name(value.dtype)
        if dtype in _WIDE_DTYPES and elements in (_NUMBERS, _NUMBERS_OR_STRINGS, _INTEGERS, _INDICES):
            return _narrowed_array(value, path, elements)
        if dtype is not None and dtype in elements.dtypes:
            return value
        if elements in (_STRINGS, _NUMBERS_OR_STRINGS) and value.dtype.kind == "U":
            return value.astype(_STRING_DTYPE)
        if value.dtype.kind != "O" and not (
            elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and value.dtype.kind in "fiu"
        ):
            raise _type_error(path, f"a 2-dimensional array of {elements.name}", value)
    elif not _is_sequence(value):
        raise _type_error(path, f"a sequence of rows of {elements.name}", value)
    check_row = _check_sequence(elements.check_element)
    rows = [check_row(row, _element_path(path, index)) for index, row in enumerate(value)]
    _check_rows(rows, path)
    n_columns = len(rows[0]) if len(rows) > 0 else 0
    if elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and all(_are_int32s(row) for row in value):
        return np.asarray(rows, dtype=np.int32).reshape(len(rows), n_columns)
    return _default_array(rows, path, elements).reshape(len(rows), n_columns)


# Whether every element of a sequence of numbers is an int which fits in an ``int32``. A sequence of them becomes an
# array of ``int32``, rather than of the default ``float32``.
def _are_int32s(values: Any) -> bool:
    return all(_is_int(value) and -(2**31) <= value < 2**31 for value in values)


# Fail unless the rows of a matrix have the same length.
def _check_rows(rows: list[list[Any]], path: str) -> None:
    for index, row in enumerate(rows):
        if len(row) != len(rows[0]):
            raise _wire_error(
                _element_path(path, index), f"has {len(row)} elements, but the first row has {len(rows[0])}"
            )


# A (C-ordered) array of checked values (a list, or a list of rows of the same length), of the default dtype of the
# elements. Numbers or strings are the numbers or the strings, as is the first value.
def _default_array(values: list[Any], path: str, elements: _Elements) -> npt.NDArray[Any]:
    if elements is _NUMBERS_OR_STRINGS:
        return _default_array(values, path, _unmixed_elements(values, path))
    if elements.default == "float32":
        floats = np.asarray(values, dtype=np.float64)
        with np.errstate(over="ignore"):
            array = floats.astype(np.float32)
        overflows = np.argwhere(np.isfinite(floats) & ~np.isfinite(array))
        if len(overflows) > 0:
            raise _wire_error(_indexed_path(path, tuple(overflows[0])), "does not fit in a float32")
        return array
    if elements.default == "int32":
        integers = np.asarray(values, dtype=object)
        outside = np.argwhere((integers < -(2**31)) | (integers >= 2**31))
        if len(outside) > 0:
            raise _wire_error(_indexed_path(path, tuple(outside[0])), "does not fit in an int32")
        return np.asarray(values, dtype=np.int32)
    if elements.default == "bool":
        return np.asarray(values, dtype=np.bool_)
    return np.asarray(values, dtype=_STRING_DTYPE)


# The elements of checked numbers or strings (a non-empty list, or a list of rows of the same length): the numbers, or
# the strings, as is the first value. Fail on the first value of the other kind.
def _unmixed_elements(values: list[Any], path: str) -> _Elements:
    array = np.asarray(values, dtype=object)
    is_strings = np.reshape([_is_str(value) for value in array.flat], array.shape)
    is_string = bool(is_strings.flat[0])
    mixed = np.argwhere(is_strings != is_string)
    if len(mixed) > 0:
        expected = "a string" if is_string else "a number"
        raise _wire_error(_indexed_path(path, tuple(mixed[0])), f"expected {expected}")
    return _STRINGS if is_string else _NUMBERS


def _to_struct(value: Any, path: str, struct_type: type[Struct]) -> Struct:
    if isinstance(value, struct_type):
        return value
    if isinstance(value, tuple) and len(value) == len(struct_type.__match_args__):
        return struct_type(**dict(zip(struct_type.__match_args__, value)))
    raise _type_error(
        path, f"a {struct_type.__name__} (or a tuple of its {len(struct_type.__match_args__)} fields)", value
    )


# The check of a value of a struct, which converts a tuple of its fields (see ``_to_struct``).
def _check_struct(struct_type: type[Struct]) -> Callable[[Any, str], Struct]:
    def check(value: Any, path: str) -> Struct:
        return _to_struct(value, path, struct_type)

    return check


# The check of a value of a union, which converts its shorthands: a scalar, a map, an array (a vector or a matrix), or a
# list of pairs. Each array member has its number of dimensions and the predicates of the kinds of its elements.
def _check_union(
    union_type: type[Struct],
    scalar_members: Sequence[tuple[Callable[[Any], bool], type[SchemaStruct], str]],
    *,
    array_members: Sequence[tuple[int, Sequence[Callable[[Any], bool]], type[SchemaStruct], str]],
    map_member: tuple[type[SchemaStruct], str, str] | None,
    pairs_member: tuple[type[SchemaStruct], str, str] | None,
) -> Callable[[Any, str], Struct]:
    def check(value: Any, path: str) -> Struct:
        if isinstance(value, union_type):
            return value
        for is_scalar, member_type, field_name in scalar_members:
            if is_scalar(value):
                return cast(Struct, member_type(**{field_name: value}))
        if map_member is not None and isinstance(value, dict):
            member_type, keys_name, values_name = map_member
            return cast(Struct, member_type(**{keys_name: list(value.keys()), values_name: list(value.values())}))
        if _is_array_like(value):
            value = np.asarray(value)
        for n_dimensions, is_elements, member_type, field_name in array_members:
            if _is_array_of(value, n_dimensions, is_elements):
                return cast(Struct, member_type(**{field_name: value}))
        if (
            pairs_member is not None
            and _is_sequence(value)
            and all(isinstance(pair, tuple) and len(pair) == 2 for pair in value)
        ):
            member_type, keys_name, values_name = pairs_member
            return cast(
                Struct,
                member_type(**{keys_name: [pair[0] for pair in value], values_name: [pair[1] for pair in value]}),
            )
        raise _type_error(path, f"a {union_type.__name__} (or one of its shorthands)", value)

    return check


# Whether a value is an array of a number of dimensions (1 for a vector, 2 for a matrix), whose first element passes one
# of the ``is_elements``. A sequence of sequences has 2 dimensions. A ``str`` isn't an array. Neither is an empty
# array, which has no first element.
def _is_array_of(value: Any, n_dimensions: int, is_elements: Sequence[Callable[[Any], bool]]) -> bool:
    if isinstance(value, np.ndarray):
        if value.ndim != n_dimensions or value.size == 0:
            return False
        first = value.flat[0]
    else:
        first = value
        for _ in range(n_dimensions):
            if not _is_sequence(first) or len(first) == 0:
                return False
            first = first[0]
        if _is_sequence(first):
            return False
    return any(is_element(first) for is_element in is_elements)


# The leaves of each union, by their ``kind``.
_UNION_MEMBERS: dict[type[SchemaStruct], dict[str, type[SchemaStruct]]] = {}


def to_wire(value: SchemaStruct, *, name: str = "value") -> tuple[str, list[memoryview]]:
    """
    Convert a value of a type of the schema to its wire form: the JSON text of a message, and the binary buffers it
    refers to. The message is ``{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}``, where ``buffers``
    describes each binary buffer (``{"dtype": ..., "length": ...}`` for a vector, and
    ``{"dtype": ..., "rows": ..., "columns": ..., "layout": ...}`` for a matrix). Each array which may be a buffer is a
    buffer of its own dtype, with little-endian values. A matrix keeps its own layout: a C-ordered array is
    ``row_major``, and a Fortran-ordered one is ``column_major``. Indices are written 0-based. A contiguous
    little-endian array isn't copied: its buffer is a view of its memory. The same array in several fields is written
    once, and its references share the buffer. Raises a ``ValueError`` naming the path (starting with the ``name``) of a
    value which can't be on the wire, such as an empty array of scalars, a non-finite number, a string holding a NUL, or
    an invalid tree, and a ``TypeError`` for a value of the wrong type.
    """
    message, buffers = _wire_message(value, name)
    return dumps(message, separators=(",", ":")), buffers


# The wire form of a value (see ``to_wire``), with its message as JSON-able data rather than as text.
def _wire_message(value: SchemaStruct, name: str) -> tuple[dict[str, Any], list[memoryview]]:
    writer = _WireWriter()
    json = _write_struct(SchemaStruct)(value, writer, name)
    return {"version": SCHEMA_VERSION, "buffers": writer.descriptions, "value": json}, writer.buffers


def from_wire(
    struct_type: Callable[..., Struct],
    json: str,
    buffers: Sequence[bytes | bytearray | memoryview] = (),
    *,
    name: str = "value",
) -> Struct:
    """
    Build a value of a ``struct_type`` of the schema from its wire form: the ``json`` text of a message, and the binary
    buffers it refers to. The message is ``{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}``, where
    ``buffers`` describes each binary buffer (``{"dtype": ..., "length": ...}`` for a vector, and
    ``{"dtype": ..., "rows": ..., "columns": ..., "layout": ...}`` for a matrix). An array given as a buffer becomes an
    array of the buffer's dtype, and a matrix keeps the buffer's layout. An inline array (a matrix is a list of rows)
    becomes a C-ordered array of the default dtype of its elements (``float32`` for floats, ``int32`` for ints,
    ``bool``, and ``StringDType`` for strings). Numbers which are all ints that fit in an ``int32`` become ``int32``,
    as TS and Julia read them. A reference to a buffer of indices may give their ``base`` (0 or 1), and
    they become 0-based. The references which read a buffer the same way share one (read-only) array. Raises a
    ``ValueError`` naming the path (starting with the ``name``) of anything which doesn't fit the type, of another
    version, and if a buffer isn't referenced. The ``struct_type`` may be a union, such as ``Graph``, whose value is
    any of its members.
    """
    if not isinstance(json, str):
        raise TypeError(f"from_wire: expected the JSON text of a message, got {type(json).__name__}")
    return _wire_value(struct_type, loads(json), buffers, name)


# The value of a ``struct_type`` of the schema (see ``from_wire``), from its message as parsed JSON rather than as text.
def _wire_value(
    struct_type: Callable[..., Struct],
    message: Any,
    buffers: Sequence[bytes | bytearray | memoryview],
    name: str,
) -> Struct:
    if not (isinstance(struct_type, type) and issubclass(struct_type, SchemaStruct)):
        raise TypeError(f"from_wire: expected a type of the schema, got {struct_type!r}")
    # The parameter's type takes an abstract union (which ``type[Struct]`` refuses), but it is a struct type.
    struct_class = cast(type[Struct], struct_type)
    if (
        not isinstance(message, dict)
        or set(message) != {"version", "buffers", "value"}
        or not isinstance(message["buffers"], list)
    ):
        raise _wire_error(name, "expected {version, buffers, value}")  # NOT F-STRING
    if message["version"] != SCHEMA_VERSION:
        raise _wire_error(name, f"has the schema version {dumps(message['version'])}, not {dumps(SCHEMA_VERSION)}")
    reader = _WireReader(_read_descriptions(message["buffers"], len(buffers), name), buffers)
    read = _read_union(struct_class) if struct_class in _UNION_MEMBERS else _read_struct(struct_class)
    value = read(message["value"], reader, name)
    for index, array in enumerate(reader.arrays):
        if array is None:
            raise _wire_error(name, f"the buffer {index} isn't referenced")
    return value


# The driver which makes the calls of the SomeGraphs page (see ``set_driver``), or ``None`` before one is set.
_DRIVER: Callable[[str, list[Any]], Any] | None = None


def set_driver(driver: Callable[[str, list[Any]], Any] | None) -> None:
    """
    Set the driver which makes the calls of the SomeGraphs page, or clear it with ``None``. ``somegraphspy`` sets its
    driver when it is imported. A driver takes the name of a call and its arguments (JSON values), and returns the
    reply (a parsed JSON value). For an error of the page, it raises a ``ValueError`` if the graph is invalid, an
    ``OSError`` if a font failed to load, and another error otherwise.
    """
    global _DRIVER  # pylint: disable=global-statement
    _DRIVER = driver


# The reply of a call of the SomeGraphs page, which the driver makes. Fail if no driver is set.
def _call_driver(call_name: str, call_arguments: list[Any]) -> Any:
    if _DRIVER is None:
        raise RuntimeError(
            f"no driver is set to make the call {call_name} of the SomeGraphs page (import somegraphspy)"
        )
    return _DRIVER(call_name, call_arguments)


# The code which does the graph operations of the package of the language (see ``set_graph_operations``), or ``None``
# before one is set.
_GRAPH_OPERATIONS: Callable[[str, SchemaStruct, dict[str, Any]], Any] | None = None


def set_graph_operations(operations: Callable[[str, SchemaStruct, dict[str, Any]], Any] | None) -> None:
    """
    Set the code which does the graph operations which the package of the language writes by hand, or clear it with
    ``None``. ``somegraphspy`` sets it when it is imported. The code takes the name of an operation (the name of the
    method which calls it), the object it works on, and its keyword arguments, and returns its result.
    """
    global _GRAPH_OPERATIONS  # pylint: disable=global-statement
    _GRAPH_OPERATIONS = operations


# The result of a graph operation, which the code of the package does. Fail if no code is set.
def _call_graph_operation(operation_name: str, value: SchemaStruct, arguments: dict[str, Any]) -> Any:
    if _GRAPH_OPERATIONS is None:
        raise RuntimeError(f"no code is set to do the graph operation {operation_name} (import somegraphspy)")
    return _GRAPH_OPERATIONS(operation_name, value, arguments)


# The parsed message of a page of a value: ``{"message": <wire JSON>, "buffers": [<base64>, ...]}``.
def _page_message(value: SchemaStruct, name: str) -> dict[str, Any]:
    message, buffers = _wire_message(value, name)
    return {"message": message, "buffers": [b64encode(buffer).decode("ascii") for buffer in buffers]}


# The value of a type of the schema, given the text of its message of a page (see ``_page_message``).
def _page_message_value(text: Any, struct_type: type[Struct], name: str) -> Struct:
    message = loads(text) if isinstance(text, str) else None
    if (
        not isinstance(message, dict)
        or set(message) != {"message", "buffers"}
        or not isinstance(message["buffers"], list)
        or not all(isinstance(buffer, str) for buffer in message["buffers"])
    ):
        raise _wire_error(name, 'expected the text of {"message": ..., "buffers": [<base64>, ...]}')
    return _wire_value(struct_type, message["message"], [b64decode(buffer) for buffer in message["buffers"]], name)


# The description of a binary buffer: its dtype, its shape (its length, or its rows and columns), and the layout of a
# matrix (``None`` for a vector).
_Description: TypeAlias = tuple[str, tuple[int, ...], str | None]

# The layouts of a matrix buffer, and the numpy order of each.
_LAYOUT_ORDERS: dict[str, Literal["C", "F"]] = {"row_major": "C", "column_major": "F"}


# The descriptions of the binary buffers of a message.
def _read_descriptions(json: list[Any], n_buffers: int, path: str) -> list[_Description]:
    if len(json) != n_buffers:
        raise _wire_error(path, f"there are {len(json)} buffer descriptions, but {n_buffers} buffers")
    descriptions = []
    for index, description in enumerate(json):
        keys = set(description) if isinstance(description, dict) else set()
        shape: tuple[int, ...] | None = None
        layout: str | None = None
        if keys == {"dtype", "length"} and _is_size(description["length"]):
            shape = (int(description["length"]),)
        elif (
            keys == {"dtype", "rows", "columns", "layout"}
            and _is_size(description["rows"])
            and _is_size(description["columns"])
            and description["layout"] in _LAYOUT_ORDERS
        ):
            shape = (int(description["rows"]), int(description["columns"]))
            layout = description["layout"]
        if shape is None:
            raise _wire_error(
                path, f"the buffer {index} isn't described as {{dtype, length}} or {{dtype, rows, columns, layout}}"
            )
        dtype = description["dtype"]
        if dtype not in _DTYPES and dtype != "string":
            raise _wire_error(path, f"the buffer {index} has an unknown dtype: {dumps(dtype)}")
        descriptions.append((dtype, shape, layout))
    return descriptions


# Whether JSON is a positive whole number (such as ``3`` or ``3.0``).
def _is_size(json: Any) -> bool:
    if isinstance(json, float):
        return math.isfinite(json) and json.is_integer() and json >= 1
    return isinstance(json, int) and not isinstance(json, bool) and json >= 1


# The binary buffers of a value being read from the wire, their descriptions, and the array of each buffer which was
# read, by its index. The (0-based) indices of a buffer of 1-based indices are by its index too.
class _WireReader:
    __slots__ = ("buffers", "descriptions", "arrays", "rebased")

    def __init__(self, descriptions: list[_Description], buffers: Sequence[bytes | bytearray | memoryview]) -> None:
        self.buffers = [memoryview(buffer) for buffer in buffers]
        self.descriptions = descriptions
        self.arrays: list[npt.NDArray[Any] | None] = [None] * len(self.buffers)
        self.rebased: dict[int, npt.NDArray[Any]] = {}


# The binary buffers of a value being written to the wire, their descriptions, and the index of the buffer of each
# array written so far.
class _WireWriter:
    __slots__ = ("buffers", "descriptions", "indices")

    def __init__(self) -> None:
        self.buffers: list[memoryview] = []
        self.descriptions: list[dict[str, Any]] = []
        self.indices: dict[tuple[Any, ...], int] = {}


def _wire_error(path: str, message: str) -> ValueError:
    return ValueError(f"{path}: {message}")


# The error of a number which isn't finite. Every language spells it ``NaN``, ``Inf`` or ``-Inf``.
def _non_finite_error(path: str, number: float) -> ValueError:
    text = "NaN" if math.isnan(number) else "Inf" if number > 0 else "-Inf"
    return _wire_error(path, f"is not finite: {text}")


# Fail unless an array of floats holds only finite numbers. Only a failure looks for the first one which isn't.
def _check_finite(array: npt.NDArray[Any], path: str) -> None:
    if not np.isfinite(array).all():
        position = tuple(np.argwhere(~np.isfinite(array))[0])
        raise _non_finite_error(_indexed_path(path, position), float(array[position]))


# A writer which only checks the value.
def _write_checked(check: Callable[[Any, str], Any]) -> _Writer:
    def write(value: Any, _writer: _WireWriter, path: str) -> Any:
        return check(value, path)

    return write


_write_bool = _write_checked(_check_bool)
_write_int = _write_checked(_check_int)
_write_str = _write_checked(_check_str)
_write_index = _write_checked(_check_index)


def _write_float(value: Any, _writer: _WireWriter, path: str) -> float:
    number = _check_float(value, path)
    if not math.isfinite(number):
        raise _non_finite_error(path, number)
    return number


def _write_enum(enum_type: type[SchemaEnum]) -> _Writer:
    def write(value: Any, _writer: _WireWriter, path: str) -> Any:
        return _check_instance(enum_type)(value, path).value

    return write


def _write_struct(struct_type: type[SchemaStruct]) -> _Writer:
    def write(value: Any, writer: _WireWriter, path: str) -> dict[str, Any]:
        struct = _check_instance(struct_type)(value, path)
        json: dict[str, Any] = {} if struct._KIND is None else {"kind": struct._KIND}
        for name, write_field, _ in struct._WIRE:
            json[name] = write_field(getattr(struct, name), writer, f"{path}.{name}")
        return json

    return write


# A writer of a sequence, which is never empty if it holds scalars.
def _write_sequence(write_element: _Writer, *, is_never_empty: bool = False) -> _Writer:
    def write(value: Any, writer: _WireWriter, path: str) -> list[Any]:
        if not _is_sequence(value):
            raise _type_error(path, "a sequence", value)
        if is_never_empty and len(value) == 0:
            raise _wire_error(path, "is empty")
        return [write_element(element, writer, _element_path(path, index)) for index, element in enumerate(value)]

    return write


def _write_maybe(write_value: _Writer) -> _Writer:
    def write(value: Any, writer: _WireWriter, path: str) -> Any:
        return None if value is None else write_value(value, writer, path)

    return write


# A writer of a vector as a buffer of its own dtype (see ``_write_buffer``).
def _write_array(elements: _Elements) -> _Writer:
    def write(value: Any, writer: _WireWriter, path: str) -> dict[str, Any]:
        _check_not_wide(value, path)
        return _write_buffer(_to_array(value, path, elements), value, writer, path)

    return write


# A writer of a matrix as a buffer of its own dtype (see ``_write_buffer``).
def _write_matrix(elements: _Elements) -> _Writer:
    def write(value: Any, writer: _WireWriter, path: str) -> dict[str, Any]:
        _check_not_wide(value, path)
        return _write_buffer(_to_matrix(value, path, elements), value, writer, path)

    return write


# Fail if the value of a field is an array of 64-bit integers. The field converts one when it is set (see
# ``_narrowed_array``), so this one got into the field around its check.
def _check_not_wide(value: Any, path: str) -> None:
    if isinstance(value, np.ndarray) and _dtype_name(value.dtype) in _WIDE_DTYPES:
        raise _wire_error(path, "has 64-bit integers, which its field converts when it is set")


# Write the array of a value as a buffer of its own dtype, and return its reference. A contiguous little-endian array is
# the buffer itself. A matrix is written in its own layout: ``row_major`` if it is C-contiguous, ``column_major`` if it
# is only F-contiguous, and otherwise copied to ``row_major``. Floats must be finite. The same array is written (and
# checked) once: an array is identified by its memory (its data pointer, shape, strides and dtype), and any other value
# by its identity.
def _write_buffer(array: npt.NDArray[Any], value: Any, writer: _WireWriter, path: str) -> dict[str, Any]:
    if array.size == 0:
        raise _wire_error(path, "is empty")
    dtype = _dtype_name(array.dtype)
    key = (
        (array.__array_interface__["data"][0], array.shape, array.strides, array.dtype.str)
        if array is value
        else (id(value), dtype)
    )
    index = writer.indices.get(key)
    if index is None:
        if dtype in _FLOAT_DTYPES:
            _check_finite(array, path)
        index = len(writer.buffers)
        writer.indices[key] = index
        description: dict[str, Any] = {"dtype": dtype}
        if array.ndim == 1:
            description["length"] = len(array)
            order: Literal["C", "F"] = "C"
        else:
            if not array.flags.c_contiguous and not array.flags.f_contiguous:
                array = np.ascontiguousarray(array)
            order = "C" if array.flags.c_contiguous else "F"
            layout = "row_major" if order == "C" else "column_major"
            description.update(rows=array.shape[0], columns=array.shape[1], layout=layout)
        writer.buffers.append(_array_bytes(array, dtype, order, path))
        writer.descriptions.append(description)
    return {"$buffer": index}


# The bytes of a non-empty array of a dtype of a buffer, in an order: a view of its memory, if it is contiguous in that
# order and little-endian.
def _array_bytes(array: npt.NDArray[Any], dtype: str | None, order: Literal["C", "F"], path: str) -> memoryview:
    if dtype == "string":
        texts = []
        for position, text in enumerate(array.ravel(order=order)):
            if "\0" in text:
                indices = np.unravel_index(position, array.shape, order=order)
                raise _wire_error(_indexed_path(path, indices), "contains a NUL")
            texts.append(text)
        return memoryview("".join(f"{text}\0" for text in texts).encode("utf-8"))
    little_endian = array.astype(array.dtype.newbyteorder("<"), copy=False)
    return little_endian.ravel(order=order).data.cast("B")


# Fail unless the JSON is an object with exactly the ``names`` (and the ``kind``, if given).
def _read_object(json: Any, path: str, names: Sequence[str], kind: str | None) -> dict[str, Any]:
    if not isinstance(json, dict):
        raise _wire_error(path, "expected an object")
    for key in json:
        if key not in names and not (kind is not None and key == "kind"):
            raise _wire_error(f"{path}.{key}", "is not a field")
    for name in names:
        if name not in json:
            raise _wire_error(f"{path}.{name}", "is missing")
    if kind is not None and json.get("kind") != kind:
        raise _wire_error(f"{path}.kind", f"expected {dumps(kind)}")
    return json


def _read_bool(json: Any, _reader: _WireReader, path: str) -> bool:
    if not isinstance(json, bool):
        raise _wire_error(path, "expected a boolean")
    return json


# As in JSON Schema, a number without a fraction (such as ``300.0``) is an integer.
def _read_int(json: Any, _reader: _WireReader, path: str) -> int:
    if isinstance(json, float) and math.isfinite(json) and json.is_integer():
        return int(json)
    if not isinstance(json, int) or isinstance(json, bool):
        raise _wire_error(path, "expected an integer")
    return json


def _read_float(json: Any, _reader: _WireReader, path: str) -> float:
    if not isinstance(json, (int, float)) or isinstance(json, bool):
        raise _wire_error(path, "expected a number")
    if not math.isfinite(json):
        raise _non_finite_error(path, json)
    return float(json)


# The float of a field which holds a single float.
def _read_scalar_float(json: Any, reader: _WireReader, path: str) -> float:
    return _check_float32_range(_read_float(json, reader, path), path)


# The int of a field which holds a single int.
def _read_scalar_int(json: Any, reader: _WireReader, path: str) -> int:
    return _check_int32_range(_read_int(json, reader, path), path)


def _read_str(json: Any, _reader: _WireReader, path: str) -> str:
    if not isinstance(json, str):
        raise _wire_error(path, "expected a string")
    return json


# The reader of an element of an inline array of numbers or strings.
def _read_float_or_str(json: Any, reader: _WireReader, path: str) -> float | str:
    if isinstance(json, str):
        return json
    if not isinstance(json, (int, float)) or isinstance(json, bool):
        raise _wire_error(path, "expected a number or a string")
    return _read_float(json, reader, path)


def _read_index(json: Any, reader: _WireReader, path: str) -> int:
    index = _read_int(json, reader, path)
    if index < 0:
        raise _wire_error(path, "expected a (0-based) index")
    return index


# The index of a field which holds a single index.
def _read_scalar_index(json: Any, reader: _WireReader, path: str) -> int:
    return _check_index_range(_read_index(json, reader, path), path)


def _read_enum(enum_type: type[Enumerated]) -> Callable[[Any, _WireReader, str], Enumerated]:
    def read(json: Any, reader: _WireReader, path: str) -> Enumerated:
        text = _read_str(json, reader, path)
        for value in enum_type:
            if value.value == text:
                return value
        raise _wire_error(path, f"is not a {enum_type.__name__}: {dumps(text)}")

    return read


def _read_struct(struct_type: type[Struct]) -> Callable[[Any, _WireReader, str], Struct]:
    def read(json: Any, reader: _WireReader, path: str) -> Struct:
        _read_object(json, path, struct_type.__match_args__, struct_type._KIND)
        fields = {name: read_field(json[name], reader, f"{path}.{name}") for name, _, read_field in struct_type._WIRE}
        return struct_type(**fields)

    return read


def _read_union(union_type: type[Struct]) -> Callable[[Any, _WireReader, str], Struct]:
    def read(json: Any, reader: _WireReader, path: str) -> Struct:
        if not isinstance(json, dict):
            raise _wire_error(path, "expected an object")
        kind = _read_str(json.get("kind"), reader, f"{path}.kind")
        member = _UNION_MEMBERS[union_type].get(kind)
        if member is None:
            raise _wire_error(f"{path}.kind", f"is not a kind of {union_type.__name__}: {dumps(kind)}")
        return cast(Struct, _read_struct(member)(json, reader, path))

    return read


# A reader of a sequence, which is never empty if it holds scalars.
def _read_sequence(
    read_element: Callable[[Any, _WireReader, str], Value], *, is_never_empty: bool = False
) -> Callable[[Any, _WireReader, str], list[Value]]:
    def read(json: Any, reader: _WireReader, path: str) -> list[Value]:
        if not isinstance(json, list):
            raise _wire_error(path, "expected an array")
        if is_never_empty and len(json) == 0:
            raise _wire_error(path, "is empty")
        return [read_element(element, reader, _element_path(path, index)) for index, element in enumerate(json)]

    return read


def _read_maybe(
    read_value: Callable[[Any, _WireReader, str], Value],
) -> Callable[[Any, _WireReader, str], Value | None]:
    def read(json: Any, reader: _WireReader, path: str) -> Value | None:
        return None if json is None else read_value(json, reader, path)

    return read


# A reader of a vector, given either inline (as an array of the default dtype, or of ``int32`` for numbers which are all
# ints that fit) or as a reference to a binary buffer (as an array of its dtype).
def _read_array(elements: _Elements) -> Callable[[Any, _WireReader, str], npt.NDArray[Any]]:
    read_values = _read_sequence(elements.read_element, is_never_empty=True)

    def read(json: Any, reader: _WireReader, path: str) -> npt.NDArray[Any]:
        if isinstance(json, dict):
            return _read_buffer(json, reader, path, elements, 1)
        values = read_values(json, reader, path)
        if elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and _are_int32s(json):
            return np.asarray(json, dtype=np.int32)
        return _default_array(values, path, elements)

    return read


# A reader of a matrix, given either inline (as a list of rows, which becomes a C-ordered array of the default dtype, or
# of ``int32`` for numbers which are all ints that fit) or as a reference to a binary buffer (as an array of its dtype,
# in its layout).
def _read_matrix(elements: _Elements) -> Callable[[Any, _WireReader, str], npt.NDArray[Any]]:
    read_rows = _read_sequence(_read_sequence(elements.read_element, is_never_empty=True), is_never_empty=True)

    def read(json: Any, reader: _WireReader, path: str) -> npt.NDArray[Any]:
        if isinstance(json, dict):
            return _read_buffer(json, reader, path, elements, 2)
        rows = read_rows(json, reader, path)
        _check_rows(rows, path)
        if elements in (_NUMBERS, _NUMBERS_OR_STRINGS) and all(_are_int32s(row) for row in json):
            return np.asarray(json, dtype=np.int32)
        return _default_array(rows, path, elements)

    return read


# The array of a reference to a buffer of a number of dimensions (1 for a vector, 2 for a matrix). The references which
# read a buffer the same way get the same array.
def _read_buffer(
    json: dict[str, Any], reader: _WireReader, path: str, elements: _Elements, n_dimensions: int
) -> npt.NDArray[Any]:
    for key in json:
        if key != "$buffer" and not (elements is _INDICES and key == "base"):
            raise _wire_error(f"{path}.{key}", "is not a field")
    if "$buffer" not in json:
        raise _wire_error(f"{path}.$buffer", "is missing")
    index = _read_int(json["$buffer"], reader, f"{path}.$buffer")
    base = json.get("base", 0)
    if isinstance(base, bool) or base not in (0, 1):
        raise _wire_error(f"{path}.base", f"is not a base (0 or 1): {base}")
    if index < 0 or index >= len(reader.buffers):
        raise _wire_error(path, f"refers to the buffer {index}, but there are only {len(reader.buffers)}")
    description = reader.descriptions[index]
    dtype, shape, _ = description
    if len(shape) != n_dimensions:
        raise _wire_error(path, f"refers to the buffer {index}, which is a {'vector' if len(shape) == 1 else 'matrix'}")
    if dtype not in elements.dtypes:
        raise _wire_error(path, f"is not a dtype of {elements.name}: {dumps(dtype)}")
    array = reader.arrays[index]
    if array is None:
        array = _decoded_buffer(reader.buffers[index], index, description, path)
        reader.arrays[index] = array
    if elements is not _INDICES:
        return array
    if base == 0:
        _check_based_indices(array, 0, path)
        return array
    rebased = reader.rebased.get(index)
    if rebased is None:
        _check_based_indices(array, 1, path)
        rebased = array - 1
        reader.rebased[index] = rebased
    return rebased


# The array of the values of a buffer, given its description. A matrix is in the buffer's layout. Floats must be finite.
def _decoded_buffer(buffer: memoryview, index: int, description: _Description, path: str) -> npt.NDArray[Any]:
    dtype, shape, layout = description
    order: Literal["C", "F"] = "C" if layout is None else _LAYOUT_ORDERS[layout]
    n_values = math.prod(shape)
    if dtype == "string":
        return _read_strings(buffer, index, n_values, path).reshape(shape, order=order)
    n_bytes = _DTYPES[dtype].itemsize * n_values
    if buffer.nbytes != n_bytes:
        raise _wire_error(
            path, f"the buffer {index} has {buffer.nbytes} bytes, but {n_values} {dtype} elements need {n_bytes}"
        )
    if dtype == "bool":
        raw = np.frombuffer(buffer, dtype=np.uint8).reshape(shape, order=order)
        bad = np.argwhere(raw > 1)
        if len(bad) > 0:
            position = tuple(bad[0])
            raise _wire_error(_indexed_path(path, position), f"expected a bool byte (0 or 1): {raw[position]}")
    array = np.frombuffer(buffer, dtype=_DTYPES[dtype]).reshape(shape, order=order)
    if dtype in _FLOAT_DTYPES:
        _check_finite(array, path)
    return array


# Fail unless an array of integers holds only indices of a base (0 or 1).
def _check_based_indices(array: npt.NDArray[Any], base: int, path: str) -> None:
    below = np.flatnonzero(array < base)
    if len(below) > 0:
        raise _wire_error(_element_path(path, int(below[0])), f"expected a ({base}-based) index")


# The strings of a buffer: each is UTF-8, with a NUL after it.
def _read_strings(buffer: memoryview, index: int, n_values: int, path: str) -> npt.NDArray[Any]:
    data = bytes(buffer)
    if len(data) > 0 and data[-1] != 0:
        raise _wire_error(path, f"the buffer {index} doesn't end with a NUL")
    n_strings = data.count(0)
    if n_strings != n_values:
        raise _wire_error(path, f"the buffer {index} has {n_strings} strings, but the length is {n_values}")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise _wire_error(path, f"the buffer {index} isn't UTF-8") from error
    return np.asarray(text.split("\0")[:-1], dtype=_STRING_DTYPE)


_NUMBERS = _Elements("numbers", (*_FLOAT_DTYPES, *_INTEGER_DTYPES), "float32", _check_float, _read_float)
_INTEGERS = _Elements("integers", _INTEGER_DTYPES, "int32", _check_int, _read_int)
_INDICES = _Elements("integers", _INTEGER_DTYPES, "int32", _check_index, _read_index)
_BOOLEANS = _Elements("booleans", ("bool",), "bool", _check_bool, _read_bool)
_STRINGS = _Elements("strings", ("string",), "string", _check_str, _read_str)
# Numbers or strings are written and read as ``_NUMBERS`` or ``_STRINGS`` (see ``_default_array``).
_NUMBERS_OR_STRINGS = _Elements(
    "numbers or strings",
    (*_FLOAT_DTYPES, *_INTEGER_DTYPES, "string"),
    "float32",
    _check_float_or_str,
    _read_float_or_str,
)
