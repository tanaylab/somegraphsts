Value = TypeVar("Value")
Struct = TypeVar("Struct", bound="SchemaStruct")


class SchemaStruct:
    """
    The base class of every struct of the schema. Setting a plain field checks its value, and raises a ``TypeError``
    naming the field if the value has the wrong type. A field which also accepts a shorthand is a property, whose setter
    converts the shorthand (or raises the ``TypeError``). A union is abstract, so constructing it raises a
    ``TypeError``.
    """

    __slots__: tuple[str, ...] = ()

    #: The names of the fields, in schema order.
    _FIELD_NAMES: ClassVar[tuple[str, ...]] = ()

    #: The check of each plain field (that isn't a property), by its name.
    _CHECKS: ClassVar[dict[str, Callable[[Any, str], Any]]] = {}

    def __init__(self) -> None:
        raise TypeError(f"{type(self).__name__} is abstract: construct one of its members")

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


def _check_sequence(check_element: Callable[[Any, str], Value]) -> Callable[[Any, str], list[Value]]:
    def check(value: Any, path: str) -> list[Value]:
        if isinstance(value, (str, bytes)) or not isinstance(value, (Sequence, np.ndarray)):
            raise _type_error(path, "a sequence", value)
        return [check_element(element, f"{path}[{index}]") for index, element in enumerate(value)]

    return check


def _check_maybe(check_value: Callable[[Any, str], Value]) -> Callable[[Any, str], Value | None]:
    def check(value: Any, path: str) -> Value | None:
        return None if value is None else check_value(value, path)

    return check


def _to_floats(value: Any, path: str) -> npt.NDArray[np.float64]:
    if isinstance(value, np.ndarray):
        if value.ndim != 1 or not (np.issubdtype(value.dtype, np.integer) or np.issubdtype(value.dtype, np.floating)):
            raise _type_error(path, "a 1-dimensional array of numbers", value)
    elif isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise _type_error(path, "a sequence of floats", value)
    else:
        for index, element in enumerate(value):
            _check_float(element, f"{path}[{index}]")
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
    pairs_member: tuple[type[SchemaStruct], str, str] | None,
) -> Struct:
    if isinstance(value, union_type):
        return value
    for is_scalar, member_type, field_name in scalar_members:
        if is_scalar(value):
            return cast(Struct, member_type(**{field_name: value}))
    if pairs_member is not None:
        member_type, keys_name, values_name = pairs_member
        if isinstance(value, dict):
            return cast(Struct, member_type(**{keys_name: list(value.keys()), values_name: list(value.values())}))
        if (
            isinstance(value, Sequence)
            and not isinstance(value, (str, bytes))
            and all(isinstance(pair, tuple) and len(pair) == 2 for pair in value)
        ):
            return cast(
                Struct,
                member_type(**{keys_name: [pair[0] for pair in value], values_name: [pair[1] for pair in value]}),
            )
    raise _type_error(path, f"a {union_type.__name__} (or one of its shorthands)", value)
