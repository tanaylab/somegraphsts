# Capture a graph of SomeGraphs.jl's tests as the parity fixtures of SomeGraphs.js: the graph as the wire JSON of the
# schema's structs, its Plotly figure as JSON, and the sizes of the figure and a heatmap's placement as wire JSON. The
# tests' `test_html` calls `capture_graph` (see `test_html_hook.jl`). A graph which fails to validate or to draw is
# captured with its error by `capture_invalid_graph`, which the patched SomeGraphs.jl calls (see `src.patch`). The
# placement cases call `capture_placement`, which writes a heatmap and its placement, without its figure (see
# `placement_cases.jl`).
#
# The converter maps SomeGraphs.jl's structs to the schema's structs of the same names, field by field. The fields which
# `differences.json` lists as missing from the schema (the caches of drawing) are skipped. The schema fields which it
# lists as extra (e.g. the figure's fonts) get their defaults. Any other field the schema doesn't have, or a schema
# field the struct doesn't have, fails. The schema's constructors convert the shorthands
# SomeGraphs.jl holds (e.g. a palette given as a string, or a hover line given as a vector of strings). The values the
# schema has no shorthand for are converted here: a hover format, a metric, a palette given as a `Dict`, and the
# vectors of tuples of the edges and of the polygon of a points graph.
module ParityCapture

export capture_graph
export capture_invalid_graph
export capture_placement

import Distances
import JSON
import NestedTests
import SomeGraphs

using OrderedCollections

import SomeGraphs.Common.Maybe

include(joinpath(@__DIR__, "..", "..", "dist", "julia", "SomeGraphsSchema.jl"))

# The fields which `differences.json` lists for Julia with an aspect, as the names of the struct and the field.
function listed_fields(aspect::AbstractString)::Set{Tuple{Symbol, Symbol}}
    differences = JSON.parsefile(joinpath(@__DIR__, "..", "test", "reference", "differences.json"))
    return Set{Tuple{Symbol, Symbol}}(
        (Symbol(difference["name"]), Symbol(difference["field"])) for
        difference in differences if difference["language"] == "julia" && difference["aspect"] == aspect
    )
end

# The fields of SomeGraphs.jl's structs which the schema doesn't have, as the names of the struct and the field.
const SKIPPED_FIELDS = listed_fields("missing field")

# The fields of the schema's structs which SomeGraphs.jl's structs don't have, as the names of the struct and the
# field. A converted struct gives them their defaults.
const DEFAULTED_FIELDS = listed_fields("extra field")

# The metrics of SomeGraphs.jl which the schema has, with their schema values.
const SCHEMA_METRICS = (
    (Distances.Euclidean(), SomeGraphsSchema.EuclideanMetric),
    (Distances.CorrDist(), SomeGraphsSchema.CorrelationMetric),
    (Distances.CosineDist(), SomeGraphsSchema.CosineMetric),
    (Distances.Cityblock(), SomeGraphsSchema.ManhattanMetric),
)

# The fields of SomeGraphs.jl's structs whose vectors of tuples are vectors of the schema's structs, as the names of the
# struct and the field, with the schema's struct (see `differences.json`).
const TUPLE_ELEMENT_TYPES =
    Dict((:EdgesData, :points) => SomeGraphsSchema.Edge, (:SelectionData, :polygon) => SomeGraphsSchema.Point)

# The element types of arrays whose values the schema takes as they are.
const PLAIN_ELEMENT = Union{Real, AbstractString, Nothing, Tuple}

# The end of the JavaScript of a `number_format` or a `percent_format`: the kind, `digits`, `sigdigits` and `separated`.
const NUMBER_TEXT_REGEX =
    r"\nreturn \(value\) => (number|percent)_text\(value, (null|\d+), (null|\d+), (true|false)\);\n\}\)\(\)$"

# The end of the JavaScript of a `scientific_format`: `digits` and `separated`.
const SCIENTIFIC_TEXT_REGEX = r"\nreturn \(value\) => scientific_text\(value, (\d+), (true|false)\);\n\}\)\(\)$"

# The JavaScript of a `log_hover_format`: the JavaScript of its format, the scale (100 for a percent), and the base.
const LOG_TEXT_REGEX =
    r"\nconst format = (.*);\nreturn \(value\) => \{\n.*Math\.log\((1|100) \* value\) / Math\.log\((2|10)\)"s

# The element type of each dtype of a buffer (except for strings).
const BUFFER_ELEMENT_TYPES = Dict(
    "float32" => Float32,
    "float64" => Float64,
    "int8" => Int8,
    "int16" => Int16,
    "int32" => Int32,
    "uint8" => UInt8,
    "uint16" => UInt16,
    "uint32" => UInt32,
    "bool" => Bool,
)

"""
    capture_graph(graph::SomeGraphs.Graph, page_path::AbstractString)::Nothing

Write the parity fixtures of a `graph` whose page is saved at `page_path` (`<name>.html`): `<name>.input.json` (the
graph, before it is drawn), `<name>.figure.json` (its `StaticFigure`), `<name>.sizes.json` (the `GraphSizes` of this
figure) and, for a heatmap, `<name>.placement.json` (its placement, after it is drawn). If the graph, its sizes or its
placement can't be converted, the error is added to `capture_failures.txt` beside the page, and the files of the graph
which follow it aren't written.
"""
function capture_graph(graph::SomeGraphs.Graph, page_path::AbstractString)::Nothing
    if !endswith(page_path, ".html")
        error("not the path of a page: $(page_path)")
    end
    name_path = page_path[1:(end - length(".html"))]
    input_case = captured_case(page_path) do
        return graph_case(graph)
    end
    if input_case === nothing
        return nothing
    end
    write_json("$(name_path).input.json", input_case)
    figure = SomeGraphs.graph_to_figure(graph; kind = SomeGraphs.StaticFigure)
    write_json("$(name_path).figure.json", figure_json(figure))
    sizes = graph.configuration.figure.final_sizes
    if sizes === nothing
        error("drawing the graph $(page_path) left no sizes")
    end
    sizes_case = captured_case(page_path) do
        return wire_case("GraphSizes", schema_value(sizes))
    end
    if sizes_case === nothing
        return nothing
    end
    write_json("$(name_path).sizes.json", sizes_case)
    if graph isa SomeGraphs.HeatmapGraph
        placement = graph.configuration.final_placement
        if placement === nothing
            error("drawing the heatmap $(page_path) left no placement")
        end
        placement_case = captured_case(page_path) do
            return wire_case("HeatmapGraphPlacement", schema_value(placement))
        end
        if placement_case !== nothing
            write_json("$(name_path).placement.json", placement_case)
        end
    end
    return nothing
end

"""
    capture_placement(graph::SomeGraphs.HeatmapGraph, name_path::AbstractString)::Nothing

Write the placement fixtures of a heatmap `graph`: `<name_path>.input.json` (the graph, before it is placed) and
`<name_path>.placement.json` (its placement). The graph is validated, but not drawn. Fails if the graph is invalid, or
if it or its placement can't be converted.
"""
function capture_placement(graph::SomeGraphs.HeatmapGraph, name_path::AbstractString)::Nothing
    SomeGraphs.Validations.validate(SomeGraphs.Validations.ValidationContext(["graph"]), graph)
    write_json("$(name_path).input.json", graph_case(graph))
    write_json("$(name_path).placement.json", wire_case("HeatmapGraphPlacement", schema_value(graph.placement)))
    return nothing
end

# The result of converting a value of the graph of a page, or `nothing` if it fails. Then the error is added to the
# failures beside the page.
function captured_case(make_case::Function, page_path::AbstractString)::Maybe{OrderedDict{String, Any}}
    try
        return make_case()
    catch exception
        if exception isa InterruptException
            rethrow()
        end
        open(joinpath(dirname(page_path), "capture_failures.txt"), "a") do file
            println(file, "$(basename(page_path)): $(sprint(showerror, exception))")
            return nothing
        end
        return nothing
    end
end

# The directory of the fixtures of the invalid graphs, beside the pages.
const INVALID_DIRECTORY = joinpath("actual", "invalid")

# The text of the fixture of each invalid graph, by its name. A later pass of a test may repeat a throw.
const INVALID_FIXTURES = Dict{String, String}()

"""
    capture_invalid_graph(graph::SomeGraphs.Graph, exception::Any, thrower::AbstractString)::Nothing

Write the fixture of a `graph` whose `validate` or `graph_to_figure` (the `thrower`) threw an `exception`, as
`actual/invalid/<name>.json`. The name is the NestedTests path of the current test, with `.` for `/`. Another throw in
the same test, of another graph or error, adds `.2`, `.3` and so on to the name. The same throw again is skipped. The
fixture is the wire case of the graph, with the `test`, the `thrown_by` and the `message` (as `showerror` shows the
exception).

A graph which the schema rejects isn't written. Its test, its message and the schema's error are added to
`actual/invalid_rejected.txt` instead. A graph which the converter fails on is added to `actual/capture_failures.txt`.
"""
function capture_invalid_graph(graph::SomeGraphs.Graph, exception::Any, thrower::AbstractString)::Nothing
    if exception isa InterruptException
        return nothing
    end
    test = NestedTests.test_name()
    message = sprint(showerror, exception)
    if isempty(test)
        error("a graph failed outside of any test: $(message)")
    end
    fixture = try
        graph_case(graph)
    catch conversion_exception
        if conversion_exception isa InterruptException
            rethrow()
        end
        conversion_message = sprint(showerror, conversion_exception)
        # The converter fails with an `ErrorException`, and the schema with any other.
        if conversion_exception isa ErrorException
            open(joinpath("actual", "capture_failures.txt"), "a") do file
                println(file, "$(test): $(conversion_message)")
                return nothing
            end
        else
            open(joinpath("actual", "invalid_rejected.txt"), "a") do file
                println(file, "$(test): $(indented(message))")
                println(file, "    rejected by the schema: $(indented(conversion_message))")
                return nothing
            end
        end
        return nothing
    end
    fixture["test"] = test
    fixture["thrown_by"] = thrower
    fixture["message"] = message
    text = JSON.json(fixture)
    base_name = replace(test, "/" => ".")
    name = base_name
    n_names = 1
    while haskey(INVALID_FIXTURES, name)
        if INVALID_FIXTURES[name] == text
            return nothing
        end
        n_names += 1
        name = "$(base_name).$(n_names)"
    end
    INVALID_FIXTURES[name] = text
    mkpath(INVALID_DIRECTORY)
    write_json(joinpath(INVALID_DIRECTORY, "$(name).json"), fixture)
    return nothing
end

# A text whose lines after the first are indented, for a list of texts.
function indented(text::AbstractString)::String
    return replace(text, "\n" => "\n    ")
end

# The wire case of a graph, whose type is named after its data (`PointsGraph` for `PointsGraphData`).
function graph_case(graph::SomeGraphs.Graph)::OrderedDict{String, Any}
    data_name = string(nameof(typeof(graph.data)))
    if !endswith(data_name, "GraphData")
        error("the data of a graph is not a graph data: $(data_name)")
    end
    type_name = data_name[1:(end - length("Data"))]
    schema_graph = schema_value(graph)
    if typeof(schema_graph) !== getfield(SomeGraphsSchema, Symbol(type_name))
        error("the graph $(typeof(schema_graph)) is not a $(type_name)")
    end
    return wire_case(type_name, schema_graph)
end

# The value of the schema for a value of SomeGraphs.jl: a struct or an enum of the same name, an array of converted
# elements, or the value itself, for the schema's constructors to take.
function schema_value(value::Any)::Any
    if is_some_graphs_type(typeof(value))
        return schema_struct(value)
    else
        return value
    end
end

function schema_value(value::Enum)::Enum
    if !is_some_graphs_type(typeof(value))
        error("an enum which is not of SomeGraphs.jl: $(typeof(value))")
    end
    schema_enum = getfield(SomeGraphsSchema, Symbol(value))
    if nameof(typeof(schema_enum)) != nameof(typeof(value))
        error("the schema's $(value) is a $(typeof(schema_enum)), not a $(typeof(value))")
    end
    return schema_enum
end

function schema_value(values::AbstractArray)::AbstractArray
    if eltype(values) <: PLAIN_ELEMENT
        return values
    else
        return map(schema_value, values)
    end
end

# A categorical palette, as `CategoricalColors` gives it, in the dictionary's order.
function schema_value(palette::AbstractDict)::SomeGraphsSchema.CategoricalPalette
    return SomeGraphsSchema.CategoricalPalette(; keys = collect(keys(palette)), colors = collect(values(palette)))
end

function schema_value(metric::Distances.PreMetric)::SomeGraphsSchema.HeatmapMetric
    for (some_graphs_metric, schema_metric) in SCHEMA_METRICS
        if metric == some_graphs_metric
            return schema_metric
        end
    end
    return error("a metric which the schema doesn't have: $(metric)")
end

# A hover format, from the parameters in its JavaScript. Making the same format from these parameters must give the
# same JavaScript and Plotly template. The default format shows a value which isn't a float as Julia prints it, which no
# format of the schema does.
function schema_value(hover_format::SomeGraphs.HoverFormat)::SomeGraphsSchema.HoverFormat
    if hover_format === SomeGraphs.DEFAULT_HOVER_FORMAT
        error("the default hover format has no format of the schema")
    end
    schema_format = schema_hover_format(hover_format.javascript)
    remade_format = some_graphs_hover_format(schema_format)
    if remade_format.javascript != hover_format.javascript || remade_format.plotly != hover_format.plotly
        error("the hover format $(schema_format) doesn't make the same hover format:\n$(hover_format.javascript)")
    end
    return schema_format
end

# The schema's struct of the same name, with the converted values of the fields of the same names. The schema's fields
# which SomeGraphs.jl's struct doesn't have, as `differences.json` lists them, get their defaults.
function schema_struct(value::Any)::Any
    type = typeof(value)
    schema_type = schema_type_of(type)
    field_names = [name for name in fieldnames(type) if !((nameof(type), name) in SKIPPED_FIELDS)]
    schema_field_names = collect(fieldnames(schema_type))
    converted_names = [name for name in schema_field_names if !((nameof(schema_type), name) in DEFAULTED_FIELDS)]
    if sort(field_names) != sort(converted_names)
        error(
            "the fields of $(type) differ from those of the schema's $(schema_type): " *
            "only in SomeGraphs.jl: $(setdiff(field_names, converted_names)), " *
            "only in the schema: $(setdiff(converted_names, field_names))",
        )
    end
    if length(converted_names) == length(schema_field_names)
        return schema_type(
            (schema_field_value(nameof(type), name, getfield(value, name)) for name in schema_field_names)...,
        )
    else
        return schema_type(;
            (name => schema_field_value(nameof(type), name, getfield(value, name)) for name in converted_names)...,
        )
    end
end

# The value of the schema for the value of a field of a struct of SomeGraphs.jl.
function schema_field_value(type_name::Symbol, field_name::Symbol, value::Any)::Any
    element_type = get(TUPLE_ELEMENT_TYPES, (type_name, field_name), nothing)
    if element_type === nothing || value === nothing
        return schema_value(value)
    else
        return element_type[convert(element_type, element) for element in value]
    end
end

# The schema's type of the same name as a type of SomeGraphs.jl. The pixel sizes are aliases of the same struct in
# SomeGraphs.jl, and two structs in the schema.
function schema_type_of(type::Type)::Type
    if type === SomeGraphs.PixelSize
        return SomeGraphsSchema.PixelSize
    elseif type === SomeGraphs.MaybePixelSize
        return SomeGraphsSchema.MaybePixelSize
    end
    name = nameof(type)
    if !isdefined(SomeGraphsSchema, name)
        error("the schema has no $(name), for $(type)")
    end
    return getfield(SomeGraphsSchema, name)
end

# Whether a type is defined by SomeGraphs.jl (or one of its modules).
function is_some_graphs_type(type::Type)::Bool
    return Base.moduleroot(parentmodule(type)) === SomeGraphs
end

# The schema's hover format of the JavaScript of a hover format of SomeGraphs.jl.
function schema_hover_format(javascript::AbstractString)::SomeGraphsSchema.HoverFormat
    number_match = match(NUMBER_TEXT_REGEX, javascript)
    if number_match !== nothing
        kind, digits, sigdigits, separated = number_match.captures
        format_type = kind == "number" ? SomeGraphsSchema.NumberFormat : SomeGraphsSchema.PercentFormat
        return format_type(;
            digits = optional_integer(digits),
            sigdigits = optional_integer(sigdigits),
            separated = separated == "true",
        )
    end
    scientific_match = match(SCIENTIFIC_TEXT_REGEX, javascript)
    if scientific_match !== nothing
        digits, separated = scientific_match.captures
        return SomeGraphsSchema.ScientificFormat(; digits = parse(Int, digits), separated = separated == "true")
    end
    log_match = match(LOG_TEXT_REGEX, javascript)
    if log_match !== nothing
        format_javascript, scale, base = log_match.captures
        return SomeGraphsSchema.LogFormat(;
            format = schema_hover_format(format_javascript),
            log_base = base == "2" ? SomeGraphsSchema.Log2Base : SomeGraphsSchema.Log10Base,
            percent = scale == "100",
        )
    end
    return error("the JavaScript of a hover format is of no known format:\n$(javascript)")
end

# An integer in a JavaScript literal, or `nothing` for `null`.
function optional_integer(literal::AbstractString)::Maybe{Int}
    if literal == "null"
        return nothing
    else
        return parse(Int, literal)
    end
end

# The hover format of SomeGraphs.jl which a hover format of the schema stands for.
function some_graphs_hover_format(format::SomeGraphsSchema.NumberFormat)::SomeGraphs.HoverFormat
    return SomeGraphs.number_format(;
        digits = format.digits,
        sigdigits = format.sigdigits,
        separated = format.separated,
    )
end

function some_graphs_hover_format(format::SomeGraphsSchema.PercentFormat)::SomeGraphs.HoverFormat
    return SomeGraphs.percent_format(;
        digits = format.digits,
        sigdigits = format.sigdigits,
        separated = format.separated,
    )
end

function some_graphs_hover_format(format::SomeGraphsSchema.ScientificFormat)::SomeGraphs.HoverFormat
    return SomeGraphs.scientific_format(; digits = format.digits, separated = format.separated)
end

function some_graphs_hover_format(format::SomeGraphsSchema.LogFormat)::SomeGraphs.HoverFormat
    log_base = format.log_base === nothing ? nothing : getfield(SomeGraphs, Symbol(format.log_base))
    return SomeGraphs.log_hover_format(some_graphs_hover_format(format.format); log_base, percent = format.percent)
end

# The wire case of a value of the schema, as the canonical cases are written: the name of its type, its wire value, and
# its buffers, each with its dtype (and a matrix's rows, columns and layout) and its values. Indices are 0-based: the
# values of a buffer which is referenced with a base are rebased to 0, and the references lose the base.
function wire_case(type_name::AbstractString, value::Any)::OrderedDict{String, Any}
    text, buffers = SomeGraphsSchema.to_wire(value)
    message = JSON.parse(text; dicttype = OrderedDict{String, Any})
    case_buffers = [case_buffer(description, bytes) for (description, bytes) in zip(message["buffers"], buffers)]
    base_per_buffer = Dict{Int, Int}()
    remove_bases!(message["value"], base_per_buffer)
    for (buffer_index, base) in base_per_buffer
        if base != 0
            case_buffers[buffer_index + 1]["values"] .-= base
        end
    end
    return OrderedDict{String, Any}("type" => type_name, "value" => message["value"], "buffers" => case_buffers)
end

# A buffer of a wire case: its description, with its values decoded from its bytes.
function case_buffer(description::AbstractDict, bytes::AbstractVector{UInt8})::OrderedDict{String, Any}
    dtype = description["dtype"]
    if dtype == "string"
        values = String[String(part) for part in split(String(copy(bytes)), '\0')[1:(end - 1)]]
    else
        values = ltoh.(collect(reinterpret(BUFFER_ELEMENT_TYPES[dtype], bytes)))
    end
    buffer = OrderedDict{String, Any}("dtype" => dtype)
    if haskey(description, "rows")
        for key in ("rows", "columns", "layout")
            buffer[key] = description[key]
        end
    elseif length(values) != description["length"]
        error("a buffer of $(length(values)) values is described with the length $(description["length"])")
    end
    buffer["values"] = values
    return buffer
end

# Remove the base of each buffer reference in a wire value, and collect the base of each buffer (0 for none). A buffer
# must be referenced with the same base everywhere.
function remove_bases!(json::Any, base_per_buffer::Dict{Int, Int})::Nothing
    if json isa AbstractDict
        if haskey(json, "\$buffer")
            buffer_index = json["\$buffer"]
            base = haskey(json, "base") ? pop!(json, "base") : 0
            if get(base_per_buffer, buffer_index, base) != base
                error(
                    "the buffer $(buffer_index) is referenced with the bases " *
                    "$(base_per_buffer[buffer_index]) and $(base)",
                )
            end
            base_per_buffer[buffer_index] = base
        else
            for item in values(json)
                remove_bases!(item, base_per_buffer)
            end
        end
    elseif json isa AbstractVector
        for item in json
            remove_bases!(item, base_per_buffer)
        end
    end
    return nothing
end

# The JSON of a figure, as `graph_to_json` writes it, except that each `Float32` is the `Float64` of the same value, and
# the keys of each object are sorted. Its `config` has the fields which SomeGraphs.jl adds to PlotlyBase's. Fails
# unless the JSON holds the same values as that of `graph_to_json`.
function figure_json(figure::SomeGraphs.PlotlyFigure)::Any
    json = widened_json(JSON.lower(figure))
    json["config"] = widened_json(SomeGraphs.Common.config_fields(figure.config))
    check_widened(JSON.parse(JSON.json(json)), JSON.parse(SomeGraphs.Common.figure_json(figure)), "figure")
    return json
end

# A value of a lowered figure as JSON, with each `Float32` as the `Float64` of the same value. An array is written as
# JSON.jl writes it: a vector is a JSON array, and any other array is a JSON array of its slices along its last
# dimension.
function widened_json(value::Float32)::Float64
    return Float64(value)
end

function widened_json(value::Union{Nothing, Bool, Integer, Float64, AbstractString})::Any
    return value
end

function widened_json(::Missing)::Nothing
    return nothing
end

function widened_json(value::Symbol)::String
    return String(value)
end

function widened_json(value::AbstractDict)::OrderedDict{String, Any}
    return OrderedDict{String, Any}(
        string(key) => widened_json(item) for (key, item) in sort!(collect(value); by = pair -> string(pair.first))
    )
end

function widened_json(values::Union{AbstractVector, Tuple})::Vector{Any}
    return Any[widened_json(value) for value in values]
end

function widened_json(values::AbstractArray)::Vector{Any}
    return Any[widened_json(selectdim(values, ndims(values), index)) for index in axes(values, ndims(values))]
end

function widened_json(value::Any)::Any
    return error("a figure holds a value which isn't JSON: $(typeof(value))")
end

# Check that the parsed JSON of a widened figure holds the same values as the parsed JSON of the figure at a path. A
# number may differ only if the widened one is a `Float32` value whose `Float32` is that of the other.
function check_widened(widened::Any, plain::Any, path::AbstractString)::Nothing
    if widened isa AbstractDict && plain isa AbstractDict
        if sort!(collect(keys(widened))) != sort!(collect(keys(plain)))
            error("the keys of $(path) differ: $(sort!(collect(keys(widened)))) != $(sort!(collect(keys(plain))))")
        end
        for (key, item) in widened
            check_widened(item, plain[key], "$(path).$(key)")
        end
    elseif widened isa AbstractVector && plain isa AbstractVector
        if length(widened) != length(plain)
            error("the lengths of $(path) differ: $(length(widened)) != $(length(plain))")
        end
        for (index, item) in enumerate(widened)
            check_widened(item, plain[index], "$(path)[$(index - 1)]")
        end
    elseif widened isa Bool || plain isa Bool || !(widened isa Real && plain isa Real)
        if widened !== plain
            error("the values of $(path) differ: $(widened) != $(plain)")
        end
    elseif widened != plain && !(Float64(Float32(widened)) == widened && Float32(widened) == Float32(plain))
        error("the numbers of $(path) differ: $(widened) != $(plain)")
    end
    return nothing
end

# Write a JSON value to a file, with each character which isn't ASCII escaped, so the file is ASCII.
function write_json(path::AbstractString, json::Any)::Nothing
    text = replace(JSON.json(json), r"[^\x00-\x7f]" => ascii_escapes)
    write(path, text * "\n")
    return nothing
end

# The JSON escapes of a character which isn't ASCII: one per UTF-16 code unit.
function ascii_escapes(character::AbstractString)::String
    return join("\\u$(string(unit; base = 16, pad = 4))" for unit in transcode(UInt16, String(character)))
end

end  # module
