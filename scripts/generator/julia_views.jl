"""
    struct VectorDataFields
        values::VectorValuesData
        entities::VectorEntitiesData
    end

The data half of a view (see [`VectorFields`](@ref)): the [`VectorValuesData`](@ref) of one role of a graph (the X
coordinates of its points, their colors, ...) and the [`VectorEntitiesData`](@ref) of the entities these values belong
to. Both are the graph's own objects, so writing into them changes the graph. Several roles of the same entities (say,
the X, Y, colors and sizes of points) share one `entities`, so hovers added through any of them are seen by all.

A source which only writes values, a title and hovers takes a `VectorDataFields`. The data half of every
[`VectorFields`](@ref) is one, and so is a view of a role which has no configuration (the groups of the rows of a
heatmap), so such a source applies to all of them alike.
"""
struct VectorDataFields
    values::VectorValuesData
    entities::VectorEntitiesData
end

"""
    struct MatrixDataFields
        values::MatrixValuesData
        entities::MatrixEntitiesData
        rows_entities::VectorEntitiesData
        columns_entities::VectorEntitiesData
    end

The data half of a [`MatrixFields`](@ref): the [`MatrixValuesData`](@ref) of the entries of a heatmap, the
[`MatrixEntitiesData`](@ref) of its cells, and the [`VectorEntitiesData`](@ref) of each of its two axes. All are the
graph's own objects, so writing into them changes the graph. The entities of the rows and of the columns are shared with
the other roles of the rows and of the columns.
"""
struct MatrixDataFields
    values::MatrixValuesData
    entities::MatrixEntitiesData
    rows_entities::VectorEntitiesData
    columns_entities::VectorEntitiesData
end

"""
The configuration half of a view. Each concrete type says how the values are shown. A role drawn along an axis has an
`axis::AxisConfiguration`. A role shown as colors or sizes isn't drawn along an axis, so it has a
`scale::ScaleConfiguration`, and the colors or sizes configuration it is the scale of.
"""
abstract type AbstractConfigurationFields end

"""
    struct AxisConfigurationFields <: AbstractConfigurationFields
        axis::AxisConfiguration
    end

The configuration half of an [`AxisVectorFields`](@ref): the [`AxisConfiguration`](@ref) the values are shown along.
"""
struct AxisConfigurationFields <: AbstractConfigurationFields
    axis::AxisConfiguration
end

"""
    struct ColorsConfigurationFields <: AbstractConfigurationFields
        scale::ScaleConfiguration
        colors::ColorsConfiguration
    end

The configuration half of a [`ColorsVectorFields`](@ref): the [`ColorsConfiguration`](@ref) the values are colored by,
and its `scale`, which scales the values.
"""
struct ColorsConfigurationFields <: AbstractConfigurationFields
    scale::ScaleConfiguration
    colors::ColorsConfiguration
end

function ColorsConfigurationFields(colors::ColorsConfiguration)::ColorsConfigurationFields
    return ColorsConfigurationFields(colors.scale, colors)
end

"""
    struct SizesConfigurationFields <: AbstractConfigurationFields
        scale::ScaleConfiguration
        sizes::SizesConfiguration
    end

The configuration half of a [`SizesVectorFields`](@ref): the [`SizesConfiguration`](@ref) the values are sized by, and
its `scale`, which scales the values.
"""
struct SizesConfigurationFields <: AbstractConfigurationFields
    scale::ScaleConfiguration
    sizes::SizesConfiguration
end

function SizesConfigurationFields(sizes::SizesConfiguration)::SizesConfigurationFields
    return SizesConfigurationFields(sizes.scale, sizes)
end

"""
    struct MatrixConfigurationFields <: AbstractConfigurationFields
        scale::ScaleConfiguration
        colors::ColorsConfiguration
    end

The configuration half of a [`MatrixFields`](@ref): the [`ColorsConfiguration`](@ref) the entries are colored by, and
its `scale`, which scales the entries.
"""
struct MatrixConfigurationFields <: AbstractConfigurationFields
    scale::ScaleConfiguration
    colors::ColorsConfiguration
end

function MatrixConfigurationFields(colors::ColorsConfiguration)::MatrixConfigurationFields
    return MatrixConfigurationFields(colors.scale, colors)
end

"""
A view: its `data` half and its `configuration` half. A put writes into it the same way, whatever role it plays in the
graph.
"""
abstract type AbstractFields end

"""
    struct VectorFields{Configuration} <: AbstractFields
        data::VectorDataFields
        configuration::Configuration
    end

A view of one role of a graph whose entities are a vector: the `data` (a [`VectorDataFields`](@ref)) and the
`configuration` (an [`AxisConfigurationFields`](@ref), a [`ColorsConfigurationFields`](@ref) or a
[`SizesConfigurationFields`](@ref)). A function writing into such a view fills the role from some source of data. It
works the same on the X coordinates of points, the values of bars, the colors of either, and so on. A graph's view
functions (`x_axis_vector_fields`, `points_colors_vector_fields`, ...) return them.
"""
struct VectorFields{Configuration} <: AbstractFields
    data::VectorDataFields
    configuration::Configuration
end

function VectorFields(values::VectorValuesData, entities::VectorEntitiesData, configuration::Any)::VectorFields
    return VectorFields(VectorDataFields(values, entities), configuration)
end

"""
A [`VectorFields`](@ref) of values shown along an axis.
"""
const AxisVectorFields = VectorFields{AxisConfigurationFields}

"""
A [`VectorFields`](@ref) of values shown as colors.
"""
const ColorsVectorFields = VectorFields{ColorsConfigurationFields}

"""
A [`VectorFields`](@ref) of values shown as sizes.
"""
const SizesVectorFields = VectorFields{SizesConfigurationFields}

"""
    struct MatrixFields <: AbstractFields
        data::MatrixDataFields
        configuration::MatrixConfigurationFields
    end

A view of the entries of a graph whose entities are arranged in rows and columns (the entries of a heatmap), shown as
colors.
"""
struct MatrixFields <: AbstractFields
    data::MatrixDataFields
    configuration::MatrixConfigurationFields
end

function MatrixFields(
    values::MatrixValuesData,
    entities::MatrixEntitiesData,
    rows_entities::VectorEntitiesData,
    columns_entities::VectorEntitiesData,
    colors::ColorsConfiguration,
)::MatrixFields
    return MatrixFields(
        MatrixDataFields(values, entities, rows_entities, columns_entities),
        MatrixConfigurationFields(colors),
    )
end

# The name of the field of the part of a `PartFields` which holds its `VectorEntitiesData` (`:bars` for a series of
# bars, `:points` for a line or a distribution). So a `PartFields` offers each of them as its `entities`. The module has
# a method per view of a list of parts.
function entities_field end

"""
    struct PartFields{GraphType, PartType <: AbstractPartData}
        graph::GraphType
        index::Int
        data::PartType
    end

The view of one part of a graph built from several such parts (a series of bars, a line, a distribution), identified by
its (1-based) `index` in the `graph`. The `data` is the part itself (e.g. a [`LineData`](@ref)).

The roles of the part are [`AxisVectorFields`](@ref) along the matching axis of the graph: the `values` of a series of
bars or of a distribution, and the `x` and `y` of a line. Asking a part for a role it doesn't have raises an
`ArgumentError`. The other properties of the view are those of the part, and its `entities` are the entities of the
part, whatever the part calls them (the `bars` of a series, the `points` of a line).
"""
struct PartFields{GraphType, PartType <: AbstractPartData}
    graph::GraphType
    index::Int
    data::PartType
end

# The roles a part plays in a graph. A part has either one `values` role (a series of bars, a distribution) or an `x`
# and a `y` role (a line), never both.
const PART_ROLES = (:x, :y, :values)

# The view of one role of a part. The module has a method per role of each kind of part, since only it knows which axis
# of the graph the values are shown along. Asking a part for a role it doesn't have lands here.
function part_role_fields(part::PartFields, ::Val{role})::VectorFields where {role}
    return throw(ArgumentError("no $(role) role for $(nameof(typeof(getfield(part, :data))))"))
end

function Base.getproperty(part::PartFields, name::Symbol)
    if name in (:graph, :data, :index)
        return getfield(part, name)
    elseif name in PART_ROLES
        return part_role_fields(part, Val(name))
    end
    return getproperty(getfield(part, :data), name === :entities ? entities_field(part) : name)
end

function Base.setproperty!(part::PartFields, name::Symbol, value::Any)::Any
    if name in (:graph, :data, :index)
        throw(ArgumentError("can't set $(name) of a PartFields"))
    elseif name in PART_ROLES
        throw(ArgumentError("can't set the $(name) role of a PartFields\nset its .data.$(name) instead"))
    end
    return setproperty!(getfield(part, :data), name === :entities ? entities_field(part) : name, value)
end

function Base.propertynames(part::PartFields, private::Bool = false)::Tuple
    entities = entities_field(part)
    names = Tuple(name === entities ? :entities : name for name in propertynames(getfield(part, :data), private))
    return (:graph, :data, :index, names...)
end

# The part at a (1-based) `index` of the `parts` of a graph, whose `path` names them in the error. Fail with an
# `ArgumentError` if there is no part at the index.
function part_at(parts::AbstractVector{PartType}, index::Integer, path::AbstractString)::PartType where {PartType}
    if !(1 <= index <= length(parts))
        throw(ArgumentError("no $(path)[$(index)] (there are $(length(parts)))"))
    end
    return parts[index]
end

"""
    struct HeatmapSide
        graph::HeatmapGraph
        is_rows::Bool
    end

One side (the rows or the columns) of a heatmap graph, as [`rows_side`](@ref) and [`columns_side`](@ref) return it. It
stands for the side's data ([`side_data`](@ref)), configuration ([`side_configuration`](@ref)) and computed placement
([`side_placement`](@ref)).
"""
struct HeatmapSide
    graph::HeatmapGraph
    is_rows::Bool
end

"""
    side_data(side::HeatmapSide)::HeatmapSideData

The data of the `side`: the entities, the arrangement and the annotations of its entries.
"""
function side_data(side::HeatmapSide)::HeatmapSideData
    return side.is_rows ? side.graph.data.rows : side.graph.data.columns
end

"""
    side_configuration(side::HeatmapSide)::HeatmapSideConfiguration

The configuration of the `side`.
"""
function side_configuration(side::HeatmapSide)::HeatmapSideConfiguration
    return side.is_rows ? side.graph.configuration.rows : side.graph.configuration.columns
end

"""
    side_placement(side::HeatmapSide)::SidePlacement

The computed placement of the `side`: the final (1-based) order of its entries, and the tree they were placed by, if one
was needed. The SomeGraphs page computes it, through the driver (see [`set_driver`](@ref)). Throws the driver's errors,
and an `ArgumentError` if the reply isn't a placement.
"""
function side_placement(side::HeatmapSide)::SidePlacement
    reply = call_driver("place_heatmap", Any[JSON.JSONText(page_message(side.graph, "graph"))])
    text = reply isa AbstractDict ? get(reply, "placement", nothing) : nothing
    placement = page_message_value(text, HeatmapGraphPlacement, "placement")
    return side.is_rows ? placement.rows : placement.columns
end
