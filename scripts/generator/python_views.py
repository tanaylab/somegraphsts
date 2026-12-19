class _ReadOnly:
    """
    The base class of the views and of their parts, whose fields can't be assigned to or deleted. Only a property with a
    setter can be assigned to, and it writes into the graph.
    """

    __slots__ = ()

    # Set the fields of a new object, which can't be assigned to later.
    def _initialize(self, **fields: Any) -> None:
        for name, value in fields.items():
            object.__setattr__(self, name, value)

    def __setattr__(self, name: str, value: Any) -> None:
        attribute = getattr(type(self), name, None)
        if not isinstance(attribute, property) or attribute.fset is None:
            raise AttributeError(f"{type(self).__name__}.{name} can't be assigned to")
        object.__setattr__(self, name, value)

    def __delattr__(self, name: str) -> None:
        raise AttributeError(f"{type(self).__name__}.{name} can't be deleted")


class VectorDataFields(_ReadOnly):
    """
    The data half of a view (see :py:obj:`VectorFields`): the values of one role of a graph (the X coordinates of its
    points, their colors, ...) and the entities these values belong to. Several roles of the same entities (say, the X,
    Y, colors and sizes of points) share one ``entities``, so hovers added through any of them are seen by all.

    A source which only writes values, a title and hovers takes a ``VectorDataFields``. The data half of every
    :py:obj:`VectorFields` is one, and so is a view of a role which has no configuration (the groups of the rows of a
    heatmap), so such a source applies to all of them alike. :py:obj:`vector_data_fields` constructs one.
    """

    __slots__ = ("values", "entities")

    values: VectorValuesData
    """
    The values of the role.
    """

    entities: VectorEntitiesData
    """
    The entities the values belong to, shared with the other roles of the same entities.
    """

    def __init__(self, *, values: VectorValuesData, entities: VectorEntitiesData) -> None:
        self._initialize(values=values, entities=entities)


class MatrixDataFields(_ReadOnly):
    """
    The data half of a :py:obj:`MatrixFields`: the entries of a heatmap, its cells, and the entities of each of its two
    axes.
    """

    __slots__ = ("values", "entities", "rows_entities", "columns_entities")

    values: MatrixValuesData
    """
    The values of the entries.
    """

    entities: MatrixEntitiesData
    """
    The cells the values belong to.
    """

    rows_entities: VectorEntitiesData
    """
    The rows the values are indexed by, shared with the other roles of the rows.
    """

    columns_entities: VectorEntitiesData
    """
    The columns the values are indexed by, shared with the other roles of the columns.
    """

    def __init__(
        self,
        *,
        values: MatrixValuesData,
        entities: MatrixEntitiesData,
        rows_entities: VectorEntitiesData,
        columns_entities: VectorEntitiesData,
    ) -> None:
        self._initialize(
            values=values, entities=entities, rows_entities=rows_entities, columns_entities=columns_entities
        )


class AxisConfigurationFields(_ReadOnly):
    """
    The configuration half of an :py:obj:`AxisVectorFields`. :py:obj:`axis_configuration_fields` constructs one.
    """

    __slots__ = ("axis",)

    axis: AxisConfiguration
    """
    The axis the values are shown along.
    """

    def __init__(self, *, axis: AxisConfiguration) -> None:
        self._initialize(axis=axis)


class ColorsConfigurationFields(_ReadOnly):
    """
    The configuration half of a :py:obj:`ColorsVectorFields`. :py:obj:`colors_configuration_fields` constructs one.
    """

    __slots__ = ("scale", "colors")

    scale: ScaleConfiguration
    """
    The scale of the colors configuration, which scales the values.
    """

    colors: ColorsConfiguration
    """
    How the values are colored.
    """

    def __init__(self, *, colors: ColorsConfiguration) -> None:
        self._initialize(scale=colors.scale, colors=colors)


class SizesConfigurationFields(_ReadOnly):
    """
    The configuration half of a :py:obj:`SizesVectorFields`. :py:obj:`sizes_configuration_fields` constructs one.
    """

    __slots__ = ("scale", "sizes")

    scale: ScaleConfiguration
    """
    The scale of the sizes configuration, which scales the values.
    """

    sizes: SizesConfiguration
    """
    How the values are sized.
    """

    def __init__(self, *, sizes: SizesConfiguration) -> None:
        self._initialize(scale=sizes.scale, sizes=sizes)


class MatrixConfigurationFields(_ReadOnly):
    """
    The configuration half of a :py:obj:`MatrixFields`.
    """

    __slots__ = ("scale", "colors")

    scale: ScaleConfiguration
    """
    The scale of the colors configuration, which scales the entries.
    """

    colors: ColorsConfiguration
    """
    How the entries are colored.
    """

    def __init__(self, *, colors: ColorsConfiguration) -> None:
        self._initialize(scale=colors.scale, colors=colors)


VectorConfigurationFields: TypeAlias = AxisConfigurationFields | ColorsConfigurationFields | SizesConfigurationFields
"""
The configuration half of a :py:obj:`VectorFields`, which says what kind of view it is.
"""

_Configuration = TypeVar("_Configuration", bound=VectorConfigurationFields)


class VectorFields(_ReadOnly, Generic[_Configuration]):
    """
    A view of one role of a graph whose entities are a vector: the ``data`` and the ``configuration``. A function
    writing into such a view fills the role from some source of data. It works the same on the X coordinates of points,
    the values of bars, the colors of either, and so on. :py:obj:`vector_fields` constructs one.
    """

    __slots__ = ("data", "configuration")

    data: VectorDataFields
    """
    The values of the role and the entities they belong to.
    """

    configuration: _Configuration
    """
    How the values are shown.
    """

    def __init__(self, *, data: VectorDataFields, configuration: _Configuration) -> None:
        self._initialize(data=data, configuration=configuration)


AxisVectorFields: TypeAlias = VectorFields[AxisConfigurationFields]
"""
A :py:obj:`VectorFields` of values shown along an axis.
"""

ColorsVectorFields: TypeAlias = VectorFields[ColorsConfigurationFields]
"""
A :py:obj:`VectorFields` of values shown as colors.
"""

SizesVectorFields: TypeAlias = VectorFields[SizesConfigurationFields]
"""
A :py:obj:`VectorFields` of values shown as sizes.
"""


class MatrixFields(_ReadOnly):
    """
    A view of the entries of a graph whose entities are arranged in rows and columns (the entries of a heatmap), shown
    as colors. :py:obj:`matrix_fields` constructs one.
    """

    __slots__ = ("data", "configuration")

    data: MatrixDataFields
    """
    The values of the entries, the cells they belong to, and the entities of the rows and of the columns.
    """

    configuration: MatrixConfigurationFields
    """
    How the entries are colored.
    """

    def __init__(self, *, data: MatrixDataFields, configuration: MatrixConfigurationFields) -> None:
        self._initialize(data=data, configuration=configuration)


PartRole: TypeAlias = Literal["x", "y", "values"]
"""
The roles a part may play in a graph. A part has either one ``values`` role (a series of bars, a distribution) or an
``x`` and a ``y`` role (a line), never both.
"""

_PartGraph = TypeVar("_PartGraph")
_Part = TypeVar("_Part")


class PartShape(_ReadOnly, Generic[_PartGraph, _Part]):
    """
    How a :py:obj:`PartFields` reaches the entities and the roles of its part. The graph classes give it.
    """

    __slots__ = ("name", "entities", "roles")

    name: str
    """
    The name of the kind of part (e.g. ``LineData``), for errors.
    """

    entities: Callable[[_Part], VectorEntitiesData]
    """
    The entities of a part, whatever the part calls them.
    """

    roles: Mapping[PartRole, Callable[[_PartGraph, _Part], AxisVectorFields]]
    """
    The view of each role the part has.
    """

    def __init__(
        self,
        name: str,
        entities: Callable[[_Part], VectorEntitiesData],
        roles: Mapping[PartRole, Callable[[_PartGraph, _Part], AxisVectorFields]],
    ) -> None:
        self._initialize(name=name, entities=entities, roles=roles)


class PartFields(_ReadOnly, Generic[_PartGraph, _Part]):
    """
    The view of one part of a graph built from several such parts (a series of bars, a line, a distribution),
    identified by its (0-based) ``index`` in the ``graph``. The roles of the part are :py:obj:`AxisVectorFields` along
    the matching axis of the graph: the ``values`` of a series of bars or of a distribution, and the ``x`` and ``y``
    of a line. Asking a part for a role it doesn't have raises an ``AttributeError``. The graph classes return a
    subclass of it (e.g. ``LinePartFields``), in which each field of the part, other than its roles, is also a property
    of the view.
    """

    __slots__ = ("graph", "index", "data", "_shape")

    graph: _PartGraph
    """
    The graph the part belongs to.
    """

    index: int
    """
    The (0-based) index of the part in the graph.
    """

    data: _Part
    """
    The part itself (e.g. a ``LineData``).
    """

    _shape: PartShape[_PartGraph, _Part]

    def __init__(self, graph: _PartGraph, index: int, data: _Part, shape: PartShape[_PartGraph, _Part]) -> None:
        self._initialize(graph=graph, index=index, data=data, _shape=shape)

    @property
    def entities(self) -> VectorEntitiesData:
        """
        The entities of the part, whatever the part calls them (the ``bars`` of a series, the ``points`` of a line).
        """
        return self._shape.entities(self.data)

    @property
    def x(self) -> AxisVectorFields:
        """
        The view of the X coordinates of the part (of a line).
        """
        return self._role("x")

    @property
    def y(self) -> AxisVectorFields:
        """
        The view of the Y coordinates of the part (of a line).
        """
        return self._role("y")

    @property
    def values(self) -> AxisVectorFields:
        """
        The view of the values of the part (of a series of bars or of a distribution).
        """
        return self._role("values")

    # The view of a role of the part. Fail if the part doesn't have it.
    def _role(self, role: PartRole) -> AxisVectorFields:
        fields = self._shape.roles.get(role)
        if fields is None:
            raise AttributeError(f"no {role} role for {self._shape.name}")
        return fields(self.graph, self.data)


class HeatmapSide(_ReadOnly):
    """
    One side (the rows or the columns) of a heatmap graph, as its ``rows_side`` and ``columns_side`` return it. It
    stands for the side's data and configuration.
    """

    __slots__ = ("graph", "is_rows")

    graph: HeatmapGraph
    """
    The heatmap graph the side belongs to.
    """

    is_rows: bool
    """
    Whether this is the rows side (rather than the columns side).
    """

    def __init__(self, graph: HeatmapGraph, is_rows: bool) -> None:
        self._initialize(graph=graph, is_rows=is_rows)

    def data(self) -> HeatmapSideData:
        """
        The data of the side: the entities, the arrangement and the annotations of its entries.
        """
        return self.graph.data.rows if self.is_rows else self.graph.data.columns

    def configuration(self) -> HeatmapSideConfiguration:
        """
        The configuration of the side.
        """
        return self.graph.configuration.rows if self.is_rows else self.graph.configuration.columns

    def placement(self) -> SidePlacement:
        """
        The computed placement of the side: the final (0-based) order of its entries, and the tree they were placed by,
        if one was needed. The SomeGraphs page computes it, through the driver (see :py:obj:`set_driver`). Raises the
        driver's errors, and a ``ValueError`` if the reply isn't a placement.
        """
        reply = _call_driver("place_heatmap", [_page_message(self.graph, "graph")])
        text = reply.get("placement") if isinstance(reply, dict) else None
        placement = _page_message_value(text, HeatmapGraphPlacement, "placement")
        return placement.rows if self.is_rows else placement.columns


def part_at(parts: Sequence[_Part], index: int, path: str) -> _Part:
    """
    The part at a (0-based) ``index`` of the ``parts`` of a graph, whose ``path`` names them in the error. Raises an
    ``IndexError`` if there is no part at the index.
    """
    if not _is_int(index) or not 0 <= index < len(parts):
        raise IndexError(f"no {path}[{index}] (there are {len(parts)})")
    return parts[index]


def vector_fields(
    values: VectorValuesData, entities: VectorEntitiesData, configuration: _Configuration
) -> VectorFields[_Configuration]:
    """
    A :py:obj:`VectorFields` of the ``values`` of a role, the ``entities`` they belong to, and the ``configuration``
    of how they are shown.
    """
    return VectorFields(data=vector_data_fields(values, entities), configuration=configuration)


def vector_data_fields(values: VectorValuesData, entities: VectorEntitiesData) -> VectorDataFields:
    """
    A :py:obj:`VectorDataFields` of the ``values`` of a role and the ``entities`` they belong to.
    """
    return VectorDataFields(values=values, entities=entities)


def axis_configuration_fields(axis: AxisConfiguration) -> AxisConfigurationFields:
    """
    An :py:obj:`AxisConfigurationFields` of the ``axis`` the values are shown along.
    """
    return AxisConfigurationFields(axis=axis)


def colors_configuration_fields(colors: ColorsConfiguration) -> ColorsConfigurationFields:
    """
    A :py:obj:`ColorsConfigurationFields` of how the values are ``colors``, with the scale of the colors.
    """
    return ColorsConfigurationFields(colors=colors)


def sizes_configuration_fields(sizes: SizesConfiguration) -> SizesConfigurationFields:
    """
    A :py:obj:`SizesConfigurationFields` of how the values are ``sizes``, with the scale of the sizes.
    """
    return SizesConfigurationFields(sizes=sizes)


def matrix_fields(
    values: MatrixValuesData,
    entities: MatrixEntitiesData,
    rows_entities: VectorEntitiesData,
    columns_entities: VectorEntitiesData,
    colors: ColorsConfiguration,
) -> MatrixFields:
    """
    A :py:obj:`MatrixFields` of the ``values`` of the entries of a heatmap, their cells (the ``entities``), the
    ``rows_entities``, the ``columns_entities``, and how the entries are ``colors``.
    """
    data = MatrixDataFields(
        values=values, entities=entities, rows_entities=rows_entities, columns_entities=columns_entities
    )
    return MatrixFields(data=data, configuration=MatrixConfigurationFields(colors=colors))


# Append a part to a list of parts of a graph. Such a list is always a `list`, which its `Sequence` type hides.
def _append(parts: Sequence[_Part], part: _Part) -> None:
    assert isinstance(parts, list)
    parts.append(part)
