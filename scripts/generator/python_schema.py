Value = TypeVar("Value")
Struct = TypeVar("Struct", bound="SchemaStruct")
Enumerated = TypeVar("Enumerated", bound="SchemaEnum")

# Write a value to the wire, given the buffers so far and its path.
_Writer: TypeAlias = Callable[[Any, list[bytes], str], Any]

# Read a value from the wire, given the reader of the buffers and its path.
_Reader: TypeAlias = Callable[[Any, "_WireReader", str], Any]


class SchemaStruct:
    """
    The base class of every struct of the schema. Setting a plain field checks its value, and raises a ``TypeError``
    naming the field if the value has the wrong type. A field which also accepts a shorthand is a property, whose setter
    converts the shorthand (or raises the ``TypeError``). A union is abstract, so constructing it raises a
    ``TypeError``.
    """

    __slots__: tuple[str, ...] = ()

    # The names of the fields, in schema order.
    _FIELD_NAMES: ClassVar[tuple[str, ...]] = ()

    # The check of each plain field (that isn't a property), by its name.
    _CHECKS: ClassVar[dict[str, Callable[[Any, str], Any]]] = {}

    # The tag of a union member on the wire (its name), or `None` for a struct which isn't a union member.
    _KIND: ClassVar[str | None] = None

    # The name of each field, with how to write it to the wire and read it back, in schema order.
    _WIRE: ClassVar[tuple[tuple[str, _Writer, _Reader], ...]] = ()

    # Whether this is a union (or this base class), which can't be constructed. Each struct sets it to `False`.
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
            _is_equal(getattr(self, name), getattr(other, name)) for name in self._FIELD_NAMES
        )

    __hash__ = None  # type: ignore[assignment]

    def __repr__(self) -> str:
        fields = ", ".join(f"{name}={getattr(self, name)!r}" for name in self._FIELD_NAMES)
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


def _check_str(value: Any, path: str) -> str:
    if not _is_str(value):
        raise _type_error(path, "a str", value)
    return cast(str, value)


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


# The path of an element of a sequence. Consecutive indices share the brackets, as in `matrix[0, 1]`.
def _element_path(path: str, index: int) -> str:
    if path.endswith("]"):
        return f"{path[:-1]}, {index}]"
    return f"{path}[{index}]"


def _check_sequence(check_element: Callable[[Any, str], Value]) -> Callable[[Any, str], list[Value]]:
    def check(value: Any, path: str) -> list[Value]:
        if not _is_sequence(value):
            raise _type_error(path, "a sequence", value)
        return [check_element(element, _element_path(path, index)) for index, element in enumerate(value)]

    return check


def _check_maybe(check_value: Callable[[Any, str], Value]) -> Callable[[Any, str], Value | None]:
    def check(value: Any, path: str) -> Value | None:
        return None if value is None else check_value(value, path)

    return check


def _to_floats(value: Any, path: str) -> npt.NDArray[np.float64]:
    if isinstance(value, np.ndarray):
        if value.ndim != 1 or not (np.issubdtype(value.dtype, np.integer) or np.issubdtype(value.dtype, np.floating)):
            raise _type_error(path, "a 1-dimensional array of numbers", value)
    elif not _is_sequence(value):
        raise _type_error(path, "a sequence of floats", value)
    else:
        for index, element in enumerate(value):
            _check_float(element, _element_path(path, index))
    return np.asarray(value, dtype=np.float64)


def _to_struct(value: Any, path: str, struct_type: type[Struct]) -> Struct:
    if isinstance(value, struct_type):
        return value
    if isinstance(value, tuple) and len(value) == len(struct_type._FIELD_NAMES):
        return struct_type(**dict(zip(struct_type._FIELD_NAMES, value)))
    raise _type_error(path, f"a {struct_type.__name__} (or a tuple of its {len(struct_type._FIELD_NAMES)} fields)", value)


def _to_union(
    value: Any,
    path: str,
    union_type: type[Struct],
    scalar_members: Sequence[tuple[Callable[[Any], bool], type[SchemaStruct], str]],
    *,
    map_member: tuple[type[SchemaStruct], str, str] | None,
    pairs_member: tuple[type[SchemaStruct], str, str] | None,
) -> Struct:
    if isinstance(value, union_type):
        return value
    for is_scalar, member_type, field_name in scalar_members:
        if is_scalar(value):
            return cast(Struct, member_type(**{field_name: value}))
    if map_member is not None and isinstance(value, dict):
        member_type, keys_name, values_name = map_member
        return cast(Struct, member_type(**{keys_name: list(value.keys()), values_name: list(value.values())}))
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


# The leaves of each union, by their `kind`.
_UNION_MEMBERS: dict[type[SchemaStruct], dict[str, type[SchemaStruct]]] = {}


def to_wire(value: SchemaStruct, name: str = "value") -> tuple[dict[str, Any], list[bytes]]:
    """
    Convert a value of a type of the schema to its wire form: JSON-able data (to give to ``json.dumps``), and the binary
    buffers it refers to. Each numeric array which may be a buffer is a buffer of little-endian float32 values. Raises
    a ``ValueError`` naming the path (starting with the ``name``) of a value which can't be on the wire, such as a
    non-finite number or an invalid tree, and a ``TypeError`` for a value of the wrong type.
    """
    buffers: list[bytes] = []
    return _write_struct(SchemaStruct)(value, buffers, name), buffers


def from_wire(
    struct_type: type[Struct],
    json: Any,
    buffers: Sequence[bytes | bytearray | memoryview] = (),
    name: str = "value",
) -> Struct:
    """
    Build a value of a ``struct_type`` of the schema from its wire form: parsed JSON (e.g. by ``json.loads``), and the
    binary buffers it refers to. Raises a ``ValueError`` naming the path (starting with the ``name``) of anything which
    doesn't fit the type, and if a buffer isn't referenced.
    """
    if not (isinstance(struct_type, type) and issubclass(struct_type, SchemaStruct)):
        raise TypeError(f"from_wire: expected a type of the schema, got {struct_type!r}")
    reader = _WireReader(buffers)
    read = _read_union(struct_type) if struct_type in _UNION_MEMBERS else _read_struct(struct_type)
    value = read(json, reader, name)
    for index, is_referenced in enumerate(reader.is_referenced):
        if not is_referenced:
            raise _wire_error(name, f"the buffer {index} isn't referenced")
    return value


# The binary buffers of a value being read from the wire, and which of them it referenced.
class _WireReader:
    __slots__ = ("buffers", "is_referenced")

    def __init__(self, buffers: Sequence[bytes | bytearray | memoryview]) -> None:
        self.buffers = [memoryview(buffer) for buffer in buffers]
        self.is_referenced = [False] * len(self.buffers)


def _wire_error(path: str, message: str) -> ValueError:
    return ValueError(f"{path}: {message}")


# A writer which only checks the value.
def _write_checked(check: Callable[[Any, str], Any]) -> _Writer:
    def write(value: Any, _buffers: list[bytes], path: str) -> Any:
        return check(value, path)

    return write


_write_bool = _write_checked(_check_bool)
_write_int = _write_checked(_check_int)
_write_str = _write_checked(_check_str)
_write_index = _write_checked(_check_index)


def _write_float(value: Any, _buffers: list[bytes], path: str) -> float:
    number = _check_float(value, path)
    if not math.isfinite(number):
        raise _wire_error(path, f"is not finite: {number}")
    return number


def _write_enum(enum_type: type[SchemaEnum]) -> _Writer:
    def write(value: Any, _buffers: list[bytes], path: str) -> Any:
        return _check_instance(enum_type)(value, path).value

    return write


def _write_struct(struct_type: type[SchemaStruct]) -> _Writer:
    def write(value: Any, buffers: list[bytes], path: str) -> dict[str, Any]:
        struct = _check_instance(struct_type)(value, path)
        json: dict[str, Any] = {} if struct._KIND is None else {"kind": struct._KIND}
        for name, write_field, _ in struct._WIRE:
            json[name] = write_field(getattr(struct, name), buffers, f"{path}.{name}")
        return json

    return write


def _write_sequence(write_element: _Writer) -> _Writer:
    def write(value: Any, buffers: list[bytes], path: str) -> list[Any]:
        if not _is_sequence(value):
            raise _type_error(path, "a sequence", value)
        return [write_element(element, buffers, _element_path(path, index)) for index, element in enumerate(value)]

    return write


def _write_maybe(write_value: _Writer) -> _Writer:
    def write(value: Any, buffers: list[bytes], path: str) -> Any:
        return None if value is None else write_value(value, buffers, path)

    return write


def _write_buffer(value: Any, buffers: list[bytes], path: str) -> dict[str, Any]:
    array = _to_floats(value, path)
    buffers.append(array.astype("<f4").tobytes())
    return {"$buffer": len(buffers) - 1, "dtype": "float32", "length": len(array)}


# Fail unless the JSON is an object with exactly the `names` (and the `kind`, if given).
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
        raise _wire_error(f"{path}.kind", f'expected "{kind}"')
    return json


def _read_bool(json: Any, _reader: _WireReader, path: str) -> bool:
    if not isinstance(json, bool):
        raise _wire_error(path, "expected a boolean")
    return json


# As in JSON Schema, a number without a fraction (such as `300.0`) is an integer.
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
        raise _wire_error(path, f"is not finite: {json}")
    return float(json)


def _read_str(json: Any, _reader: _WireReader, path: str) -> str:
    if not isinstance(json, str):
        raise _wire_error(path, "expected a string")
    return json


def _read_index(json: Any, reader: _WireReader, path: str) -> int:
    index = _read_int(json, reader, path)
    if index < 0:
        raise _wire_error(path, "expected a (0-based) index")
    return index


def _read_enum(enum_type: type[Enumerated]) -> Callable[[Any, _WireReader, str], Enumerated]:
    def read(json: Any, reader: _WireReader, path: str) -> Enumerated:
        text = _read_str(json, reader, path)
        for value in enum_type:
            if value.value == text:
                return value
        raise _wire_error(path, f'is not a {enum_type.__name__}: "{text}"')

    return read


def _read_struct(struct_type: type[Struct]) -> Callable[[Any, _WireReader, str], Struct]:
    def read(json: Any, reader: _WireReader, path: str) -> Struct:
        _read_object(json, path, struct_type._FIELD_NAMES, struct_type._KIND)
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
            raise _wire_error(f"{path}.kind", f'is not a kind of {union_type.__name__}: "{kind}"')
        return cast(Struct, _read_struct(member)(json, reader, path))

    return read


def _read_sequence(
    read_element: Callable[[Any, _WireReader, str], Value],
) -> Callable[[Any, _WireReader, str], list[Value]]:
    def read(json: Any, reader: _WireReader, path: str) -> list[Value]:
        if not isinstance(json, list):
            raise _wire_error(path, "expected an array")
        return [read_element(element, reader, _element_path(path, index)) for index, element in enumerate(json)]

    return read


def _read_maybe(
    read_value: Callable[[Any, _WireReader, str], Value],
) -> Callable[[Any, _WireReader, str], Value | None]:
    def read(json: Any, reader: _WireReader, path: str) -> Value | None:
        return None if json is None else read_value(json, reader, path)

    return read


# A numeric array, given either inline or as a reference to a binary buffer.
def _read_bufferable(json: Any, reader: _WireReader, path: str) -> npt.NDArray[np.float64]:
    if isinstance(json, dict):
        return _read_buffer(json, reader, path)
    return np.asarray(_read_sequence(_read_float)(json, reader, path), dtype=np.float64)


def _read_buffer(json: Any, reader: _WireReader, path: str) -> npt.NDArray[np.float64]:
    _read_object(json, path, ("$buffer", "dtype", "length"), None)
    index = _read_int(json["$buffer"], reader, f"{path}.$buffer")
    dtype = _read_str(json["dtype"], reader, f"{path}.dtype")
    n_values = _read_int(json["length"], reader, f"{path}.length")
    if dtype != "float32":
        raise _wire_error(f"{path}.dtype", 'expected "float32"')
    if index < 0 or index >= len(reader.buffers):
        raise _wire_error(path, f"refers to the buffer {index}, but there are only {len(reader.buffers)}")
    buffer = reader.buffers[index]
    if n_values < 0 or buffer.nbytes != 4 * n_values:
        raise _wire_error(
            path, f"the buffer {index} has {buffer.nbytes} bytes, but {n_values} float32 elements need {4 * n_values}"
        )
    reader.is_referenced[index] = True
    return np.frombuffer(buffer, dtype="<f4").astype(np.float64)
