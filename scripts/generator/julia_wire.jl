"""
    to_wire(value; name::AbstractString = "value")::Tuple{String, Vector{Vector{UInt8}}}

Convert a value of a type of the schema to its wire form: JSON text, and the binary buffers it refers to. The text is
the message `{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}`, whose `buffers` describe the binary buffers
(the `dtype` and the `length` of a vector, or the `dtype`, `rows`, `columns` and `layout` of a matrix). A single index
becomes 0-based, and trees become the SciPy linkage layout.

Every vector of numbers, integers, indices, booleans or strings, and every matrix of them, is written as a buffer. A
vector or a matrix whose element type is one of the buffer dtypes (`Float32`, `Float64`, `Int8` to `Int32`, `UInt8` to
`UInt32`, `Bool`, or strings) keeps it. Any other one is converted to the default dtype of its field: `Float32` for
numbers, `Int32` for integers and indices. There are no 64-bit integer dtypes, since JS holds every number as a double.
A field converts a vector or a matrix of `Int64` or `UInt64` when it is set: to `Float64` numbers, which hold them
exactly up to 2^53, or to `Int32` integers and indices. A vector or a matrix of numbers or strings is strings if its
element type is a string type, and numbers otherwise. A vector of
indices keeps its 1-based values, in a buffer whose reference has the base 1. A `Matrix` is written in column-major
order. A `transpose` or an `adjoint` of a real `Matrix`, and a `PermutedDimsArray(matrix, (2, 1))` of any `Matrix`, are
written in row-major order, from their parent. Any other matrix is copied to a `Matrix` first. A vector or a matrix in
several fields (the same object, with the same dtype) is written as one buffer, which all of them reference.

Fails with an `ArgumentError` naming the path (starting with the `name`) of a value which can't be on the wire, such as
an empty vector of scalars, a non-finite number, a value which doesn't fit in the dtype it is converted to, or 64-bit
integers which got into a field around its conversion.
"""
Base.@nospecializeinfer function to_wire(
    @nospecialize(value);
    name::AbstractString = "value",
)::Tuple{String, Vector{Vector{UInt8}}}
    writer = WireWriter()
    json = Core.invokelatest(write_struct, value, writer, String(name))::Dict{String, Any}
    message = Dict{String, Any}("version" => SCHEMA_VERSION, "buffers" => writer.descriptions, "value" => json)
    io = IOBuffer()
    write_json(io, message)
    return (String(take!(io)), writer.buffers)
end

# Write the JSON text of a written value: a dictionary, a vector, a string, a number, an integer, a boolean, or
# `nothing` (`null`). Each method sees a concrete type, and an element of a dictionary or a vector is matched to its
# concrete type (see `write_json_value`). So no code over `Any` values is compiled. A package loaded later could
# invalidate such code. The module's imports do this to JSON.jl's writer.
function write_json(io::IOBuffer, value::Dict{String, Any})::Nothing
    print(io, '{')
    is_first = true
    for (key, item) in value
        if !is_first
            print(io, ',')
        end
        is_first = false
        write_json(io, key)
        print(io, ':')
        write_json_value(io, item)
    end
    print(io, '}')
    return nothing
end

function write_json(io::IOBuffer, value::Vector)::Nothing
    print(io, '[')
    is_first = true
    for item in value
        if !is_first
            print(io, ',')
        end
        is_first = false
        write_json_value(io, item)
    end
    print(io, ']')
    return nothing
end

# Write the JSON text of an element of a dictionary or a vector, of one of the types the writers produce.
Base.@nospecializeinfer function write_json_value(io::IOBuffer, @nospecialize(value))::Nothing
    if value isa Dict{String, Any}
        write_json(io, value)
    elseif value isa Vector{Any}
        write_json(io, value)
    elseif value isa Vector{Dict{String, Any}}
        write_json(io, value)
    elseif value isa Vector{String}
        write_json(io, value)
    elseif value isa Vector{Union{Nothing, String}}
        write_json(io, value)
    elseif value isa Vector{Int}
        write_json(io, value)
    elseif value isa Vector{Float64}
        write_json(io, value)
    elseif value isa String
        write_json(io, value)
    elseif value isa Float32
        write_json(io, value)
    elseif value isa Float64
        write_json(io, value)
    elseif value isa Int
        write_json(io, value)
    elseif value isa Bool
        write_json(io, value)
    elseif value === nothing
        write_json(io, value)
    else
        throw(MethodError(write_json, (io, value)))
    end
    return nothing
end

# A string escapes its quotes, its backslashes, and its control characters (as `\u00XX`).
function write_json(io::IOBuffer, value::AbstractString)::Nothing
    print(io, '"')
    for character in value
        if character == '"'
            print(io, "\\\"")
        elseif character == '\\'
            print(io, "\\\\")
        elseif character < ' '
            print(io, "\\u", string(UInt16(character); base = 16, pad = 4))
        else
            print(io, character)
        end
    end
    print(io, '"')
    return nothing
end

# A number is the shortest decimal which reads back as the same value, as JSON.jl writes it.
function write_json(io::IOBuffer, value::Union{Float32, Float64})::Nothing
    print(io, Base.Ryu.writeshortest(value))
    return nothing
end

function write_json(io::IOBuffer, value::Integer)::Nothing
    print(io, value)
    return nothing
end

function write_json(io::IOBuffer, ::Nothing)::Nothing
    print(io, "null")
    return nothing
end

"""
    from_wire(
        struct_type::Type,
        json::AbstractString,
        buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
        name::AbstractString = "value",
    )

Build a value of a `struct_type` of the schema from its wire form: the `json` text of the message
`{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}`, and the binary buffers it refers to, which its `buffers`
describe. Indices become 1-based, and trees become `Hclust`.

A vector or a matrix sent as a buffer keeps the buffer's dtype. A matrix in column-major order is a `reshape` of the
buffer's values, and one in row-major order is a `PermutedDimsArray` of them. A vector or a matrix sent inline (as a
JSON array, of rows for a matrix) gets the default dtype of its field: `Float32` for numbers, `Int32` for integers and
indices. Numbers which are all integers that fit in an `Int32` are `Int32`, as TS and Python read them. An inline
vector or matrix of numbers or strings is all numbers or all `String`s, as its first element is. A number field is a
`Float32`. The references which read a buffer the same way get the same vector or matrix.

Fails with an `ArgumentError` naming the path (starting with the `name`) of anything which doesn't fit the type, if the
message is of another version of the schema, and if a buffer isn't described or isn't referenced.
"""
function from_wire(
    struct_type::Type{T},
    json::AbstractString,
    buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
    name::AbstractString = "value",
)::T where {T}
    parsed = Core.invokelatest(JSON.parse, json; dicttype = Dict{String, Any})
    return wire_value(struct_type, parsed, buffers, String(name))
end

# The value of a `type` of the schema, from the parsed JSON of its wire form (see `from_wire`).
Base.@nospecializeinfer function wire_value(
    type::Type{T},
    @nospecialize(json),
    buffers::AbstractVector{<:AbstractVector{UInt8}},
    path::String,
)::T where {T}
    if !(json isa Dict{String, Any}) ||
       length(json) != 3 ||
       !haskey(json, "version") ||
       !haskey(json, "value") ||
       !(get(json, "buffers", nothing) isa Vector{Any})
        wire_error(path, "expected {version, buffers, value}")
    end
    version = json["version"]
    if !(version isa String && version == SCHEMA_VERSION)
        wire_error(path, "has the schema version $(json_text(version)), not $(repr(SCHEMA_VERSION))")
    end
    reader = WireReader(buffers, json["buffers"]::Vector{Any}, path)
    value = read_struct(type, json["value"], reader, path)
    for (index, is_referenced) in enumerate(reader.is_referenced)
        if !is_referenced
            wire_error(path, "the buffer $(index - 1) isn't referenced")
        end
    end
    return value
end

"""
    precompile_wire(values...)::Nothing

Convert each of the `values` to the wire and back (by [`to_wire`](@ref) and [`from_wire`](@ref)), to compile the code
of their types. A package which uses this module calls it in its precompile workload, with values holding the types it
actually uses (e.g. a `PyArray` in a vector field).
"""
function precompile_wire(values...)::Nothing
    for value in values
        json, buffers = to_wire(value)
        from_wire(typeof(value), json, buffers)
    end
    return nothing
end

# The driver which makes the calls of the SomeGraphs page (see `set_driver`), or `nothing` before one is set.
const DRIVER = Ref{Any}(nothing)

"""
    set_driver(driver)::Nothing

Set the driver which makes the calls of the SomeGraphs page, or clear it with `nothing`. SomeGraphs.jl sets its driver
when it is loaded. A driver takes the name of a call and a vector of its arguments (JSON values, in which a
`JSON.JSONText` is JSON text as is), and returns the reply (a parsed JSON value). For an error of the page, it throws an
`ArgumentError` if the graph is invalid, an `IOError` if a font failed to load, and another error otherwise.
"""
Base.@nospecializeinfer function set_driver(@nospecialize(driver))::Nothing
    DRIVER[] = driver
    return nothing
end

# The reply of a call of the SomeGraphs page, which the driver makes. Fails if no driver is set.
Base.@nospecializeinfer function call_driver(
    call_name::AbstractString,
    @nospecialize(call_arguments::AbstractVector),
)::Any
    driver = DRIVER[]
    if driver === nothing
        error("no driver is set to make the call $(call_name) of the SomeGraphs page (using SomeGraphs)")
    end
    return driver(call_name, call_arguments)
end

# The text of the message of a page of a value: `{"message": <wire JSON>, "buffers": [<base64>, ...]}`. Each `<` is
# written as its JSON escape, so the text can be in a script element.
Base.@nospecializeinfer function page_message(@nospecialize(value), name::AbstractString)::String
    message, buffers = to_wire(value; name)
    buffers_json = join(("\"$(Base64.base64encode(buffer))\"" for buffer in buffers), ",")
    return replace("{\"message\":$(message),\"buffers\":[$(buffers_json)]}", "<" => "\\u003c")
end

# The value of a `type` of the schema, given the text of its message of a page (see `page_message`).
Base.@nospecializeinfer function page_message_value(
    @nospecialize(text),
    type::Type{T},
    name::AbstractString,
)::T where {T}
    path = String(name)
    message = text isa AbstractString ? Core.invokelatest(JSON.parse, text; dicttype = Dict{String, Any}) : nothing
    if !(message isa Dict{String, Any}) ||
       length(message) != 2 ||
       !haskey(message, "message") ||
       !(get(message, "buffers", nothing) isa Vector{Any}) ||
       !all(buffer -> buffer isa String, message["buffers"])
        wire_error(path, "expected the text of {\"message\": ..., \"buffers\": [<base64>, ...]}")
    end
    buffers = Vector{UInt8}[Base64.base64decode(buffer::String) for buffer in message["buffers"]::Vector{Any}]
    return wire_value(type, message["message"], buffers, path)
end

# The binary buffers of a value being written to the wire: their bytes, their descriptions, and the buffer of each
# vector already written, by the vector's identity and dtype.
struct WireWriter
    buffers::Vector{Vector{UInt8}}
    descriptions::Vector{Any}
    buffer_indices::IdDict{Any, Int}
end

function WireWriter()::WireWriter
    return WireWriter(Vector{UInt8}[], Any[], IdDict{Any, Int}())
end

# The binary buffers of a value being read from the wire: their dtypes, their numbers of elements, the shape (rows and
# columns) of each matrix (or `nothing` for a vector), which matrices are in row-major order, which buffers it
# referenced, the values of each buffer it read, and the 1-based indices of each buffer of 0-based indices it read.
struct WireReader{B <: AbstractVector{<:AbstractVector{UInt8}}}
    buffers::B
    dtypes::Vector{String}
    lengths::Vector{Int}
    shapes::Vector{Maybe{Tuple{Int, Int}}}
    is_row_major::Vector{Bool}
    is_referenced::Vector{Bool}
    values::Vector{Any}
    one_based_indices::Vector{Any}
end

# The reader of the binary `buffers` of a message, after checking their `descriptions`.
function WireReader(
    buffers::AbstractVector{<:AbstractVector{UInt8}},
    descriptions::Vector{Any},
    path::AbstractString,
)::WireReader
    n_buffers = length(buffers)
    if length(descriptions) != n_buffers
        wire_error(path, "there are $(length(descriptions)) buffer descriptions, but $(n_buffers) buffers")
    end
    dtypes = String[]
    lengths = Int[]
    shapes = Maybe{Tuple{Int, Int}}[]
    is_row_major = Bool[]
    for (position, description) in enumerate(descriptions)
        index = position - 1
        described_size = buffer_size(description)
        if described_size === nothing
            wire_error(path, "the buffer $(index) isn't described as {dtype, length} or {dtype, rows, columns, layout}")
        end
        n_values, shape, is_row_major_order = described_size
        dtype = (description::Dict{String, Any})["dtype"]::String
        if dtype != "string" && !haskey(DTYPE_TYPES, dtype)
            wire_error(path, "the buffer $(index) has an unknown dtype: $(repr(dtype))")
        end
        push!(dtypes, dtype)
        push!(lengths, n_values)
        push!(shapes, shape)
        push!(is_row_major, is_row_major_order)
    end
    return WireReader(
        buffers,
        dtypes,
        lengths,
        shapes,
        is_row_major,
        fill(false, n_buffers),
        Vector{Any}(nothing, n_buffers),
        Vector{Any}(nothing, n_buffers),
    )
end

# The number of elements of a buffer, the shape (rows and columns) of a matrix (or `nothing` for a vector), and whether
# a matrix is in row-major order, from a description which is exactly `{dtype, length}` or `{dtype, rows, columns,
# layout}`. Its sizes must be positive, and its layout `row_major` or `column_major`. Otherwise, `nothing`.
Base.@nospecializeinfer function buffer_size(
    @nospecialize(description),
)::Maybe{Tuple{Int, Maybe{Tuple{Int, Int}}, Bool}}
    if !(description isa Dict{String, Any}) || !(get(description, "dtype", nothing) isa String)
        return nothing
    end
    if length(description) == 2
        n_values = positive_size(get(description, "length", nothing))
        return n_values === nothing ? nothing : (n_values, nothing, false)
    end
    n_rows = positive_size(get(description, "rows", nothing))
    n_columns = positive_size(get(description, "columns", nothing))
    layout = get(description, "layout", nothing)
    if length(description) != 4 ||
       n_rows === nothing ||
       n_columns === nothing ||
       !(layout isa String) ||
       !(layout == "row_major" || layout == "column_major")
        return nothing
    end
    n_values, is_overflow = Base.mul_with_overflow(n_rows, n_columns)
    return is_overflow ? nothing : (n_values, (n_rows, n_columns), layout == "row_major")
end

# A JSON value as a positive whole number, or `nothing` if it isn't one.
Base.@nospecializeinfer function positive_size(@nospecialize(json))::Maybe{Int}
    if json isa Int64 && json >= 1
        return json
    elseif json isa Float64 && isinteger(json) && 1 <= json < 2.0^63
        return Int(json)
    else
        return nothing
    end
end

# Fail with the path of the problem.
function wire_error(path::AbstractString, message::AbstractString)::Union{}
    throw(ArgumentError("$(path): $(message)"))
end

# The path of an element of a vector. Consecutive indices share the brackets, as in `matrix[1, 2]`.
function element_path(path::AbstractString, index::Integer)::String
    if endswith(path, "]")
        return "$(chop(path)), $(index)]"
    else
        return "$(path)[$(index)]"
    end
end

# A parsed JSON value as JSON text, for an error message.
Base.@nospecializeinfer function json_text(@nospecialize(json))::String
    if json isa String
        return repr(json)
    elseif json isa Int64 || json isa Float64 || json isa Bool || json isa BigInt
        return string(json)
    elseif json === nothing
        return "null"
    elseif json isa Vector{Any}
        return "an array"
    else
        return "an object"
    end
end

function write_boolean(value::Bool, ::AbstractString)::Bool
    return value
end

function write_integer(value::Integer, ::AbstractString)::Int
    return Int(value)
end

# A number of a field, which JSON writes as the shortest decimal which reads back as the same `Float32`.
function write_number(value::Float32, path::AbstractString)::Float32
    if !isfinite(value)
        wire_error(path, "is not finite: $(non_finite_text(value))")
    end
    return value
end

function write_number(value::Real, path::AbstractString)::Float64
    number = Float64(value)
    if !isfinite(number)
        wire_error(path, "is not finite: $(non_finite_text(number))")
    end
    return number
end

# The text of a number which isn't finite, which every language spells the same way.
function non_finite_text(value::Real)::String
    if isnan(value)
        return "NaN"
    elseif value > 0
        return "Inf"
    else
        return "-Inf"
    end
end

# Fail unless all the numbers of an array are finite, at the path of the first one which isn't. Integers and strings
# need no check. The array may be the storage of a flipped matrix, whose `[row, column]` is the `[column, row]` of the
# field.
function check_finite(values::AbstractArray, path::AbstractString, is_flipped::Bool)::Nothing
    if !(eltype(values) <: Union{Integer, AbstractString}) && !all(isfinite, values)  # NOJET
        for (index, value) in pairs(IndexCartesian(), values)
            if !isfinite(value)
                element = finite_element_path(path, Tuple(index), is_flipped)
                wire_error(element, "is not finite: $(non_finite_text(value))")
            end
        end
    end
    return nothing
end

# The path of the element at an index of an array: of a vector, or of the storage of a (maybe flipped) matrix.
function finite_element_path(path::AbstractString, index::Tuple{Int}, ::Bool)::String
    return element_path(path, index[1])
end

function finite_element_path(path::AbstractString, index::Tuple{Int, Int}, is_flipped::Bool)::String
    row, column = is_flipped ? (index[2], index[1]) : index
    return element_path(element_path(path, row), column)
end

function write_string(value::AbstractString, ::AbstractString)::String
    return String(value)
end

function write_index(value::Integer, path::AbstractString)::Int
    if value < 1
        wire_error(path, "is not a (1-based) index: $(value)")
    end
    return Int(value) - 1
end

# The elements of a vector which may not be a buffer, each written by `write_element(element, element_path)`.
function write_vector(
    ::Type{T},
    write_element::F,
    values::AbstractVector,
    path::AbstractString,
)::Vector{T} where {T, F}
    return T[write_element(value, element_path(path, index)) for (index, value) in enumerate(values)]
end

# The elements of a vector of scalars which may not be a buffer, which fails if it is empty.
function write_scalars(
    ::Type{T},
    write_element::F,
    values::AbstractVector,
    path::AbstractString,
)::Vector{T} where {T, F}
    if isempty(values)
        wire_error(path, "is empty")
    end
    return write_vector(T, write_element, values, path)
end

# The element types of the buffers of each dtype (except for strings).
const DTYPE_TYPES = Dict{String, DataType}(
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

const INTEGER_DTYPES = ["int8", "int16", "int32", "uint8", "uint16", "uint32"]

# The dtypes of the buffers of the elements of each kind, and the name of these elements in errors.
const ELEMENT_DTYPES = Dict{Symbol, Vector{String}}(
    :number => ["float32", "float64", INTEGER_DTYPES...],
    :integer => INTEGER_DTYPES,
    :index => INTEGER_DTYPES,
    :boolean => ["bool"],
    :string => ["string"],
    :number_or_string => ["float32", "float64", INTEGER_DTYPES..., "string"],
)

const ELEMENT_NAMES = Dict{Symbol, String}(
    :number => "numbers",
    :integer => "integers",
    :index => "integers",
    :boolean => "booleans",
    :string => "strings",
    :number_or_string => "numbers or strings",
)

# Write a vector of elements of some `element` kind as a reference to a buffer, which fails if it is empty or if one of
# its numbers isn't finite. A vector whose element type isn't a dtype of its `element` kind is converted to the default
# dtype. A vector of indices keeps its 1-based values, and its reference has the base 1. A vector already written with
# the same dtype isn't written again.
function write_buffer(
    values::AbstractVector,
    writer::WireWriter,
    path::AbstractString,
    element::Symbol,
)::Dict{String, Any}
    if isempty(values)
        wire_error(path, "is empty")
    end
    check_finite(values, path, false)
    if element == :index
        for (index, value) in enumerate(values)
            if value < 1
                wire_error(element_path(path, index), "is not a (1-based) index: $(value)")
            end
        end
    end
    dtype = written_dtype(eltype(values), element, path)
    key = (values, dtype)
    buffer_index = get(writer.buffer_indices, key, nothing)
    if buffer_index === nothing
        push!(writer.buffers, buffer_bytes(values, dtype, path, nothing, false))
        push!(writer.descriptions, Dict{String, Any}("dtype" => dtype, "length" => length(values)))
        buffer_index = length(writer.buffers) - 1
        writer.buffer_indices[key] = buffer_index
    end
    reference = Dict{String, Any}("\$buffer" => buffer_index)
    if element == :index
        reference["base"] = 1
    end
    return reference
end

# Write a matrix of elements of some `element` kind as a reference to a buffer, which fails if it is empty or if one of
# its numbers isn't finite. It is written from its storage (see `matrix_storage`). A matrix whose element type isn't a
# dtype of its `element` kind is converted to the default dtype. A matrix already written with the same dtype isn't
# written again.
function write_buffer(
    values::AbstractMatrix,
    writer::WireWriter,
    path::AbstractString,
    element::Symbol,
)::Dict{String, Any}
    if isempty(values)
        wire_error(path, "is empty")
    end
    dtype = written_dtype(eltype(values), element, path)
    key = (values, dtype)
    buffer_index = get(writer.buffer_indices, key, nothing)
    if buffer_index === nothing
        storage, is_row_major = matrix_storage(values, path, false)
        push!(writer.buffers, buffer_bytes(vec(storage), dtype, path, size(values), is_row_major))
        n_rows, n_columns = size(values)
        layout = is_row_major ? "row_major" : "column_major"
        description = Dict{String, Any}("dtype" => dtype, "rows" => n_rows, "columns" => n_columns, "layout" => layout)
        push!(writer.descriptions, description)
        buffer_index = length(writer.buffers) - 1
        writer.buffer_indices[key] = buffer_index
    end
    return Dict{String, Any}("\$buffer" => buffer_index)
end

# The column-major storage of a matrix, and whether it holds the matrix in row-major order. The storage is the matrix
# under the wrappers. Each flip (a transpose, or a permutation of the dimensions) toggles the order, and any other
# wrapper keeps it. A `Matrix` is its own storage. Any other matrix is copied to a `Matrix` in its own order. Either
# way, the matrix under the wrappers is checked to be finite (see `check_finite`) before it is copied. The `is_flipped`
# flag says whether the wrappers above `values` flip it.
function matrix_storage(values::Matrix{T}, path::AbstractString, is_flipped::Bool)::Tuple{Matrix{T}, Bool} where {T}
    check_finite(values, path, is_flipped)
    return (values, is_flipped)
end

function matrix_storage(
    values::Union{LinearAlgebra.Transpose{T, <:AbstractMatrix}, LinearAlgebra.Adjoint{T, <:AbstractMatrix}},
    path::AbstractString,
    is_flipped::Bool,
)::Tuple{Matrix{T}, Bool} where {T <: Real}
    return matrix_storage(parent(values), path, !is_flipped)
end

function matrix_storage(
    values::PermutedDimsArray{T, 2, P, IP, <:AbstractMatrix},
    path::AbstractString,
    is_flipped::Bool,
)::Tuple{Matrix{T}, Bool} where {T, P, IP}
    if P == (1, 2)
        return matrix_storage(parent(values), path, is_flipped)
    else
        @assert P == (2, 1)
        return matrix_storage(parent(values), path, !is_flipped)
    end
end

function matrix_storage(
    values::Union{NamedMatrix{T}, SparseArrays.ReadOnly{T, 2, <:AbstractMatrix}},
    path::AbstractString,
    is_flipped::Bool,
)::Tuple{Matrix{T}, Bool} where {T}
    return matrix_storage(parent(values), path, is_flipped)
end

function matrix_storage(
    values::AbstractMatrix{T},
    path::AbstractString,
    is_flipped::Bool,
)::Tuple{Matrix{T}, Bool} where {T}
    check_finite(values, path, is_flipped)
    return (Matrix{T}(values), is_flipped)
end

# The dtype a vector of an element type is written as, for an `element` kind: its own, if it is a dtype of the kind, or
# else the default one. Numbers or strings are strings if the element type is a string type. 64-bit integers fail,
# since a field converts them when it is set (see `checked_numbers` and `checked_integers`), so they got into it around
# that.
function written_dtype(type::Type, element::Symbol, path::AbstractString)::String
    is_strings = element == :string || (element == :number_or_string && type <: AbstractString)
    dtype = is_strings ? "string" : buffer_dtype_of(type)
    if dtype !== nothing && dtype in ELEMENT_DTYPES[element]
        return dtype
    elseif type === Int64 || type === UInt64
        wire_error(path, "has 64-bit integers, which its field converts when it is set")
    elseif element == :number || element == :number_or_string
        return "float32"
    else
        @assert element == :integer || element == :index  # A vector of booleans always has the `bool` dtype.
        return "int32"
    end
end

# The bytes of a buffer of a dtype holding the values of a vector, converting them if the dtype isn't their own. The
# values may be those of a matrix of a `shape` (rows and columns), in row-major or column-major order.
function buffer_bytes(
    values::AbstractVector,
    dtype::String,
    path::AbstractString,
    shape::Maybe{Tuple{Int, Int}},
    is_row_major::Bool,
)::Vector{UInt8}
    if dtype == "string"
        return string_bytes(values, path, shape, is_row_major)
    elseif dtype == buffer_dtype_of(eltype(values))
        return typed_bytes(values)
    elseif dtype == "float32"
        return typed_bytes(
            Float32[
                fitted_float32(value, buffer_element_path(path, position, shape, is_row_major)) for
                (position, value) in enumerate(values)
            ],
        )
    else
        @assert dtype == "int32"
        return typed_bytes(
            Int32[
                fitted_int32(value, buffer_element_path(path, position, shape, is_row_major)) for
                (position, value) in enumerate(values)
            ],
        )
    end
end

# The path of the element at a (1-based) position in a buffer: of a vector, or of a matrix of a `shape` (rows and
# columns), whose elements are in row-major or column-major order.
function buffer_element_path(
    path::AbstractString,
    position::Integer,
    shape::Maybe{Tuple{Int, Int}},
    is_row_major::Bool,
)::String
    if shape === nothing
        return element_path(path, position)
    end
    n_rows, n_columns = shape
    if is_row_major
        row = div(position - 1, n_columns) + 1
        column = rem(position - 1, n_columns) + 1
    else
        row = rem(position - 1, n_rows) + 1
        column = div(position - 1, n_rows) + 1
    end
    return element_path(element_path(path, row), column)
end

# The little-endian bytes of a vector whose element type is a buffer dtype.
function typed_bytes(values::AbstractVector{T})::Vector{UInt8} where {T}
    bytes = Vector{UInt8}(undef, sizeof(T) * length(values))
    reinterpret(T, bytes) .= htol.(values)
    return bytes
end

# The dtype of the buffers of an element type, or `nothing` if it isn't one of them.
function buffer_dtype_of(type::Type)::Maybe{String}
    for (dtype, dtype_type) in DTYPE_TYPES
        if dtype_type === type
            return dtype
        end
    end
    return nothing
end

# A number as a `Float32`, which may round it, but fails if it overflows.
function fitted_float32(value::Real, path::AbstractString)::Float32
    number = Float32(value)
    if isinf(number) && !isinf(value)
        wire_error(path, "does not fit in a float32")
    end
    return number
end

# An integer as a `Float64`, which fails unless its magnitude is at most 2^53, so the `Float64` holds it exactly.
function exact_float64(value::Integer, path::AbstractString)::Float64
    if !(-2^53 <= value <= 2^53)
        wire_error(path, "does not fit exactly in a float64")
    end
    return Float64(value)
end

# An integer as an `Int32`, which fails if it doesn't fit.
function fitted_int32(value::Integer, path::AbstractString)::Int32
    if !(typemin(Int32) <= value <= typemax(Int32))
        wire_error(path, "does not fit in an int32")
    end
    return Int32(value)
end

# The largest magnitude of an integer field. Every language holds it, including R, whose integers are 32 bits but don't
# hold `typemin(Int32)`.
const MAX_FIELD_INTEGER = 2^31 - 1

# The value of an integer field, which fails unless its magnitude is at most `MAX_FIELD_INTEGER`.
function checked_integer(value, path::AbstractString)::Int
    integer = convert(Int, value)::Int
    if !(-MAX_FIELD_INTEGER <= integer <= MAX_FIELD_INTEGER)
        wire_error(path, "does not fit in an int32")
    end
    return integer
end

# The value of a number field, which may round it, but fails if it overflows a `Float32`.
function checked_number(value, path::AbstractString)::Float32
    return fitted_float32(convert(Real, value)::Real, path)
end

# The value of a field of a vector or a matrix of numbers. No dtype holds 64-bit integers, since JS holds every
# number as a double. So a vector or a matrix of them becomes one of `Int32` if each value fits in an `Int32`, and else
# one of `Float64`. The latter fails unless each magnitude is at most 2^53. Any other value is left for the field to
# check.
function checked_numbers(value, ::AbstractString)
    return value
end

function checked_numbers(
    values::AbstractArray{<:Union{Int64, UInt64}},
    path::AbstractString,
)::Union{Array{Int32}, Array{Float64}}
    if all(value -> typemin(Int32) <= value <= typemax(Int32), values)
        return Int32.(values)
    else
        return Float64[
            exact_float64(values[index], finite_element_path(path, Tuple(index), false)) for
            index in CartesianIndices(values)
        ]
    end
end

# The value of a field of a vector or a matrix of integers or of indices. A vector or a matrix of 64-bit integers
# becomes one of `Int32`, which fails if one doesn't fit (see `checked_numbers`). Any other value is left for the
# field to check.
function checked_integers(value, ::AbstractString)
    return value
end

function checked_integers(values::AbstractArray{<:Union{Int64, UInt64}}, path::AbstractString)::Array{Int32}
    return Int32[
        fitted_int32(values[index], finite_element_path(path, Tuple(index), false)) for
        index in CartesianIndices(values)
    ]
end

# The value of a field of a vector or a matrix of strings. A categorical array of strings becomes an array of its
# strings, unless it holds a `missing`. Then it stays, so the field rejects it, as it rejects any other array holding a
# `missing`. Any other value is left for the field to check.
function checked_strings(value)
    return value
end

function checked_strings(values::CategoricalArrays.CategoricalArray{<:Union{Missing, AbstractString}})::AbstractArray
    if any(ismissing, values)
        return values
    else
        return String[String(value::CategoricalArrays.CategoricalValue) for value in values]
    end
end

# The value of a field of a vector or a matrix of nullable strings. A categorical array of strings becomes an array of
# its strings, where a `missing` becomes `nothing`. Any other value is left for the field to check.
function checked_nullable_strings(value)
    return value
end

function checked_nullable_strings(values::CategoricalArrays.CategoricalArray{<:Union{Missing, AbstractString}})::Array
    if any(ismissing, values)
        return Maybe{String}[value === missing ? nothing : String(value) for value in values]
    else
        return String[String(value::CategoricalArrays.CategoricalValue) for value in values]
    end
end

# The value of a field of a vector of a union. A vector of other values becomes a vector of the union, converting each
# element, so each may be a shorthand. A vector of the union stays as it is. Any other value is left for the field to
# check.
function checked_elements(::Type, value)
    return value
end

function checked_elements(::Type{T}, values::AbstractVector)::Vector{T} where {T}
    return T[convert(T, value) for value in values]
end

function checked_elements(::Type{T}, values::AbstractVector{<:T})::AbstractVector{<:T} where {T}
    return values
end

# The bytes of a buffer of strings: each in UTF-8, followed by a NUL. The strings may be those of a matrix of a `shape`
# (rows and columns), in row-major or column-major order.
function string_bytes(
    values::AbstractVector{<:AbstractString},
    path::AbstractString,
    shape::Maybe{Tuple{Int, Int}},
    is_row_major::Bool,
)::Vector{UInt8}
    bytes = IOBuffer()
    for (position, value) in enumerate(values)
        text::String = String(value)
        if !isvalid(text)
            wire_error(buffer_element_path(path, position, shape, is_row_major), "is not UTF-8")
        end
        if contains(text, '\0')
            wire_error(buffer_element_path(path, position, shape, is_row_major), "contains a NUL")
        end
        write(bytes, text, 0x00)
    end
    return take!(bytes)
end

function write_tree(hclust::Hclust, path::AbstractString)::Dict{String, Any}
    n_leaves = length(hclust.order)
    lefts = Int[wire_node(node, n_leaves) for node in hclust.merges[:, 1]]
    rights = Int[wire_node(node, n_leaves) for node in hclust.merges[:, 2]]
    sizes = Int[]
    for (left, right) in zip(lefts, rights)
        push!(sizes, wire_node_size(left, sizes, n_leaves) + wire_node_size(right, sizes, n_leaves))
    end
    heights = Float64[
        write_number(Float64(height), element_path("$(path).heights", index)) for
        (index, height) in enumerate(hclust.heights)
    ]
    order = hclust.order .- 1
    check_tree(lefts, rights, heights, sizes, order, path)
    return Dict{String, Any}(
        "lefts" => lefts,
        "rights" => rights,
        "heights" => heights,
        "sizes" => sizes,
        "order" => order,
        "linkage" => String(hclust.linkage),
    )
end

# The wire node of an `Hclust` node: the leaf `-i` is `i - 1`, and the merge `i` is `n_leaves + i - 1`. A node which is
# neither is `-1`, which the tree check rejects.
function wire_node(node::Integer, n_leaves::Integer)::Int
    if -n_leaves <= node <= -1
        return -node - 1
    elseif node >= 1
        return n_leaves + node - 1
    else
        return -1
    end
end

# The number of leaves under a wire node, given the sizes of the merges so far. A node which isn't a leaf or an earlier
# merge has none, and the tree check rejects it.
function wire_node_size(node::Integer, sizes::AbstractVector{<:Integer}, n_leaves::Integer)::Int
    if 0 <= node < n_leaves
        return 1
    elseif n_leaves <= node < n_leaves + length(sizes)
        return sizes[node - n_leaves + 1]
    else
        return 0
    end
end

# The JSON object, after checking it has exactly the `names` (and the `kind`, if given).
Base.@nospecializeinfer function read_object(
    @nospecialize(json),
    path::AbstractString,
    names::Tuple{Vararg{String}},
    kind::Maybe{String},
)::Dict{String, Any}
    if !(json isa Dict{String, Any})
        wire_error(path, "expected an object")
    end
    for key in keys(json)
        if !(key in names) && !(kind !== nothing && key == "kind")
            wire_error("$(path).$(key)", "is not a field")
        end
    end
    for name in names
        if !haskey(json, name)
            wire_error("$(path).$(name)", "is missing")
        end
    end
    if kind !== nothing
        json_kind = get(json, "kind", nothing)
        if !(json_kind isa String && json_kind == kind)
            wire_error("$(path).kind", "expected $(repr(kind))")
        end
    end
    return json
end

# The `kind` of an object of a union.
Base.@nospecializeinfer function read_kind(@nospecialize(json), path::AbstractString)::String
    if !(json isa Dict{String, Any})
        wire_error(path, "expected an object")
    end
    return read_string(get(json, "kind", nothing), "$(path).kind")
end

Base.@nospecializeinfer function read_boolean(@nospecialize(json), path::AbstractString)::Bool
    if !(json isa Bool)
        wire_error(path, "expected a boolean")
    end
    return json
end

# As in JSON Schema, a number without a fraction (such as `300.0`) is an integer.
Base.@nospecializeinfer function read_integer(@nospecialize(json), path::AbstractString)::Int
    if json isa Int64
        return json
    elseif json isa Float64 && isinteger(json) && -(2.0^63) <= json < 2.0^63
        return Int(json)
    elseif json isa BigInt
        wire_error(path, "does not fit in an int64")
    else
        wire_error(path, "expected an integer")
    end
end

Base.@nospecializeinfer function read_number(@nospecialize(json), path::AbstractString)::Float64
    if json isa Float64
        return json
    elseif json isa Int64
        return Float64(json)
    elseif json isa BigInt
        return Float64(json)
    else
        wire_error(path, "expected a number")
    end
end

Base.@nospecializeinfer function read_string(@nospecialize(json), path::AbstractString)::String
    if !(json isa String)
        wire_error(path, "expected a string")
    end
    return json
end

Base.@nospecializeinfer function read_index(@nospecialize(json), path::AbstractString)::Int
    index = read_integer(json, path)
    if index < 0
        wire_error(path, "expected a (0-based) index")
    end
    return index + 1
end

Base.@nospecializeinfer function read_enum(::Type{E}, @nospecialize(json), path::AbstractString)::E where {E <: Enum}
    text = read_string(json, path)
    for value in instances(E)
        if string(value) == text
            return value
        end
    end
    return wire_error(path, "is not a $(E): $(repr(text))")
end

# A vector of elements of the type `T`, each read by `read_element(element_json, element_path)`.
Base.@nospecializeinfer function read_vector(
    ::Type{T},
    read_element::F,
    @nospecialize(json),
    path::AbstractString,
)::Vector{T} where {T, F}
    if !(json isa Vector{Any})
        wire_error(path, "expected an array")
    end
    return T[read_element(element, element_path(path, index)) for (index, element) in enumerate(json)]
end

# A vector of scalars of the type `T`, which fails if it is empty.
Base.@nospecializeinfer function read_scalars(
    ::Type{T},
    read_element::F,
    @nospecialize(json),
    path::AbstractString,
)::Vector{T} where {T, F}
    if json isa Vector{Any} && isempty(json)
        wire_error(path, "is empty")
    end
    return read_vector(T, read_element, json, path)
end

# A vector of elements of some `element` kind, given either inline or as a reference to a binary buffer. An inline
# vector gets the default dtype of its elements. An inline vector of numbers or strings is strings if its first element
# is a string.
Base.@nospecializeinfer function read_bufferable(
    @nospecialize(json),
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractVector
    if json isa Dict{String, Any}
        return read_buffer(json, reader, path, element)
    elseif element == :number
        return read_numbers(json, path, read_float32)
    elseif element == :integer
        return read_scalars(Int32, read_int32, json, path)
    elseif element == :index
        return read_scalars(Int32, read_index32, json, path)
    elseif element == :boolean
        return read_scalars(Bool, read_boolean, json, path)
    elseif element == :string
        return read_scalars(String, read_string, json, path)
    else
        @assert element == :number_or_string
        first_element = json isa Vector{Any} && !isempty(json) ? json[1] : nothing
        if first_element isa String
            return read_scalars(String, read_mixed_string, json, path)
        else
            return read_numbers(json, path, read_mixed_float32)
        end
    end
end

# An inline vector of numbers: of `Int32` if each element is an integer which fits in one, as TS and Python read it, and
# else of `Float32`, each element read by `read_float(element_json, element_path)`.
Base.@nospecializeinfer function read_numbers(
    @nospecialize(json),
    path::AbstractString,
    read_float::F,
)::AbstractVector where {F}
    if is_int32_jsons(json)
        return read_scalars(Int32, read_int32, json, path)
    else
        return read_scalars(Float32, read_float, json, path)
    end
end

# Whether a JSON array holds only integers which fit in an `Int32`.
Base.@nospecializeinfer function is_int32_jsons(@nospecialize(json))::Bool
    return json isa Vector{Any} &&
           all(element -> element isa Int64 && typemin(Int32) <= element <= typemax(Int32), json)
end

# A matrix of elements of some `element` kind, given either inline (as a list of rows) or as a reference to a binary
# buffer. An inline matrix gets the default dtype of its elements. An inline matrix of numbers or strings is strings if
# its first element is a string.
Base.@nospecializeinfer function read_bufferable_matrix(
    @nospecialize(json),
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractMatrix
    if json isa Dict{String, Any}
        return read_matrix_buffer(json, reader, path, element)
    elseif element == :number
        return read_number_rows(json, path, read_float32)
    elseif element == :integer
        return read_rows(Int32, read_int32, json, path)
    elseif element == :boolean
        return read_rows(Bool, read_boolean, json, path)
    elseif element == :string
        return read_rows(String, read_string, json, path)
    else
        @assert element == :number_or_string
        first_row = json isa Vector{Any} && !isempty(json) ? json[1] : nothing
        first_element = first_row isa Vector{Any} && !isempty(first_row) ? first_row[1] : nothing
        if first_element isa String
            return read_rows(String, read_mixed_string, json, path)
        else
            return read_number_rows(json, path, read_mixed_float32)
        end
    end
end

# An inline matrix of numbers: of `Int32` if each element is an integer which fits in one, as TS and Python read it, and
# else of `Float32`, each element read by `read_float(element_json, element_path)`.
Base.@nospecializeinfer function read_number_rows(
    @nospecialize(json),
    path::AbstractString,
    read_float::F,
)::AbstractMatrix where {F}
    if json isa Vector{Any} && all(is_int32_jsons, json)
        return read_rows(Int32, read_int32, json, path)
    else
        return read_rows(Float32, read_float, json, path)
    end
end

# An element of an inline array of numbers or strings whose first element is a number. A string fails as not being a
# number, and anything else as being neither.
Base.@nospecializeinfer function read_mixed_float32(@nospecialize(json), path::AbstractString)::Float32
    check_number_or_string(json, path)
    return read_float32(json, path)
end

# An element of an inline array of numbers or strings whose first element is a string. A number fails as not being a
# string, and anything else as being neither.
Base.@nospecializeinfer function read_mixed_string(@nospecialize(json), path::AbstractString)::String
    check_number_or_string(json, path)
    return read_string(json, path)
end

# Fail unless an element of an inline array of numbers or strings is a number or a string.
Base.@nospecializeinfer function check_number_or_string(@nospecialize(json), path::AbstractString)::Nothing
    if !(json isa String || json isa Int64 || json isa Float64 || json isa BigInt)
        wire_error(path, "expected a number or a string")
    end
    return nothing
end

# A matrix of elements of the type `T`, given as a non-empty list of non-empty rows of the same length, each element
# read by `read_element(element_json, element_path)`.
Base.@nospecializeinfer function read_rows(
    ::Type{T},
    read_element::F,
    @nospecialize(json),
    path::AbstractString,
)::Matrix{T} where {T, F}
    if !(json isa Vector{Any})
        wire_error(path, "expected an array")
    end
    if isempty(json)
        wire_error(path, "is empty")
    end
    first_row = json[1]
    n_columns = first_row isa Vector{Any} ? length(first_row) : 0
    matrix = Matrix{T}(undef, length(json), n_columns)
    for (row, row_json) in enumerate(json)
        row_path = element_path(path, row)
        if !(row_json isa Vector{Any})
            wire_error(row_path, "expected an array")
        end
        if isempty(row_json)
            wire_error(row_path, "is empty")
        end
        if length(row_json) != n_columns
            wire_error(row_path, "has $(length(row_json)) elements, but the first row has $(n_columns)")
        end
        for (column, element) in enumerate(row_json)
            matrix[row, column] = read_element(element, element_path(row_path, column))
        end
    end
    return matrix
end

Base.@nospecializeinfer function read_float32(@nospecialize(json), path::AbstractString)::Float32
    return fitted_float32(read_number(json, path), path)
end

Base.@nospecializeinfer function read_int32(@nospecialize(json), path::AbstractString)::Int32
    return fitted_int32(read_integer(json, path), path)
end

Base.@nospecializeinfer function read_index32(@nospecialize(json), path::AbstractString)::Int32
    return fitted_int32(read_index(json, path), path)
end

# An integer field, whose magnitude is at most `MAX_FIELD_INTEGER`.
Base.@nospecializeinfer function read_field_integer(@nospecialize(json), path::AbstractString)::Int
    return checked_integer(read_integer(json, path), path)
end

# An index field, whose (1-based) value is at most `MAX_FIELD_INTEGER`.
Base.@nospecializeinfer function read_field_index(@nospecialize(json), path::AbstractString)::Int
    return checked_integer(read_index(json, path), path)
end

# A vector of elements of some `element` kind, given as a reference to a binary buffer. A reference of indices may give
# their base (by default 0).
function read_buffer(
    json::Dict{String, Any},
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractVector
    index, base = referenced_buffer(json, reader, path, element, false)
    values = buffer_values(reader, index, path)::AbstractVector
    if element != :index
        return values
    end
    return Core.invokelatest(one_based_indices, values, reader, index, base, path)::AbstractVector
end

# A matrix of elements of some `element` kind, given as a reference to a binary buffer.
function read_matrix_buffer(
    json::Dict{String, Any},
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractMatrix
    index, _ = referenced_buffer(json, reader, path, element, true)
    return buffer_values(reader, index, path)::AbstractMatrix
end

# The index of the buffer a reference refers to, and the base of its indices (by default 0), after checking that the
# buffer is a matrix (or a vector) of a dtype of the `element` kind. Only a reference of indices may give a base.
function referenced_buffer(
    json::Dict{String, Any},
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
    is_matrix::Bool,
)::Tuple{Int, Int}
    for key in keys(json)
        if !(key == "\$buffer" || (key == "base" && element == :index))
            wire_error("$(path).$(key)", "is not a field")
        end
    end
    if !haskey(json, "\$buffer")
        wire_error("$(path).\$buffer", "is missing")
    end
    index = read_integer(json["\$buffer"], "$(path).\$buffer")
    base = haskey(json, "base") ? read_base(json["base"], "$(path).base") : 0
    if index < 0 || index >= length(reader.buffers)
        wire_error(path, "refers to the buffer $(index), but there are only $(length(reader.buffers))")
    end
    if (reader.shapes[index + 1] !== nothing) != is_matrix
        wire_error(path, "refers to the buffer $(index), which is a $(is_matrix ? "vector" : "matrix")")
    end
    dtype = reader.dtypes[index + 1]
    if !(dtype in ELEMENT_DTYPES[element])
        wire_error(path, "is not a dtype of $(ELEMENT_NAMES[element]): $(repr(dtype))")
    end
    reader.is_referenced[index + 1] = true
    return (index, base)
end

# The base of the indices of a buffer: 0 or 1.
Base.@nospecializeinfer function read_base(@nospecialize(json), path::AbstractString)::Int
    if (json isa Int64 || json isa Float64) && (json == 0 || json == 1)
        return Int(json)
    end
    return wire_error(path, "is not a base (0 or 1): $(json_text(json))")
end

# The values of a buffer (a vector, or a matrix), decoded when it is first read.
function buffer_values(reader::WireReader, index::Int, path::AbstractString)::AbstractArray
    values = reader.values[index + 1]
    if values === nothing
        bytes = reader.buffers[index + 1]
        dtype = reader.dtypes[index + 1]
        n_values = reader.lengths[index + 1]
        shape = reader.shapes[index + 1]
        is_row_major = reader.is_row_major[index + 1]
        if dtype == "string"
            values = shaped(read_strings(bytes, index, n_values, path), shape, is_row_major)
        else
            type = DTYPE_TYPES[dtype]
            values =
                Core.invokelatest(read_typed, type, bytes, index, n_values, shape, is_row_major, path)::AbstractArray
        end
        reader.values[index + 1] = values
    end
    return values::AbstractArray
end

# The values of a buffer of the element type `T`: of a vector, or of a matrix of a `shape` (rows and columns), whose
# elements are in row-major or column-major order. Its numbers must be finite.
function read_typed(
    ::Type{T},
    bytes::AbstractVector{UInt8},
    index::Int,
    n_values::Int,
    shape::Maybe{Tuple{Int, Int}},
    is_row_major::Bool,
    path::AbstractString,
)::AbstractArray{T} where {T}
    if length(bytes) != widemul(sizeof(T), n_values)
        dtype = buffer_dtype_of(T)::String
        wire_error(
            path,
            "the buffer $(index) has $(length(bytes)) bytes, " *
            "but $(n_values) $(dtype) elements need $(widemul(sizeof(T), n_values))",
        )
    end
    if T === Bool
        for (position, byte) in enumerate(bytes)
            if byte > 1
                element = buffer_element_path(path, position, shape, is_row_major)
                wire_error(element, "expected a bool byte (0 or 1): $(byte)")
            end
        end
        return shaped(T[byte == 1 for byte in bytes], shape, is_row_major)
    end
    values = ltoh.(collect(reinterpret(T, Vector{UInt8}(bytes))))
    if T <: AbstractFloat && !all(isfinite, values)
        position = findfirst(!isfinite, values)::Int
        element = buffer_element_path(path, position, shape, is_row_major)
        wire_error(element, "is not finite: $(non_finite_text(values[position]))")
    end
    return shaped(values, shape, is_row_major)
end

# The values of a buffer as they are (for a vector), or as a matrix of a `shape` (rows and columns), whose values are in
# row-major or column-major order.
function shaped(values::Vector{T}, shape::Maybe{Tuple{Int, Int}}, is_row_major::Bool)::AbstractArray{T} where {T}
    if shape === nothing
        return values
    end
    n_rows, n_columns = shape
    if is_row_major
        return PermutedDimsArray(reshape(values, n_columns, n_rows), (2, 1))
    else
        return reshape(values, n_rows, n_columns)
    end
end

# The 1-based indices of the values of a buffer, whose indices have a `base`. Those of base 1 are the values themselves.
# Those of base 0 are converted when they are first read, to a wider element type if the largest one wouldn't fit.
function one_based_indices(
    values::AbstractVector{T},
    reader::WireReader,
    index::Int,
    base::Int,
    path::AbstractString,
)::AbstractVector{<:Integer} where {T <: Integer}
    if base == 1
        for (position, value) in enumerate(values)
            if value < 1
                wire_error(element_path(path, position), "expected a (1-based) index")
            end
        end
        return values
    end
    indices = reader.one_based_indices[index + 1]
    if indices === nothing
        is_largest_present = false
        for (position, value) in enumerate(values)
            if value < 0
                wire_error(element_path(path, position), "expected a (0-based) index")
            elseif value == typemax(T)
                is_largest_present = true
            end
        end
        if is_largest_present
            indices = widen(T).(values) .+ one(widen(T))
        else
            indices = values .+ one(T)
        end
        reader.one_based_indices[index + 1] = indices
    end
    return indices::AbstractVector{<:Integer}
end

# The strings of a buffer: each in UTF-8, followed by a NUL.
function read_strings(bytes::AbstractVector{UInt8}, index::Int, n_values::Int, path::AbstractString)::Vector{String}
    if !isempty(bytes) && bytes[end] != 0
        wire_error(path, "the buffer $(index) doesn't end with a NUL")
    end
    n_strings = count(==(0), bytes)
    if n_strings != n_values
        wire_error(path, "the buffer $(index) has $(n_strings) strings, but the length is $(n_values)")
    end
    text::String = String(Vector{UInt8}(bytes))
    if !isvalid(text)
        wire_error(path, "the buffer $(index) isn't UTF-8")
    end
    return String[String(part) for part in split(text, '\0')[1:(end - 1)]]
end

Base.@nospecializeinfer function read_tree(@nospecialize(json), path::AbstractString)::Hclust{Float64}
    names = ("lefts", "rights", "heights", "sizes", "order", "linkage")
    object = read_object(json, path, names, nothing)
    lefts = read_vector(Int, read_integer, object["lefts"], "$(path).lefts")
    rights = read_vector(Int, read_integer, object["rights"], "$(path).rights")
    heights = read_vector(Float64, read_number, object["heights"], "$(path).heights")
    sizes = read_vector(Int, read_integer, object["sizes"], "$(path).sizes")
    order = read_vector(Int, read_index, object["order"], "$(path).order")
    linkage = read_string(object["linkage"], "$(path).linkage")
    check_tree(lefts, rights, heights, sizes, order .- 1, path)
    n_leaves = length(order)
    hclust_node = node -> node < n_leaves ? -(node + 1) : node - n_leaves + 1
    merges = hcat(hclust_node.(lefts), hclust_node.(rights))
    return Hclust(merges, heights, order, Symbol(linkage))
end

# Fail unless a tree in SciPy's linkage layout (with 0-based nodes and leaves) is valid: each merge joins two earlier
# nodes which no other merge joins, its size is the number of leaves under it, and the order is the left-first order of
# the merges' leaves (a permutation of the leaves).
function check_tree(
    lefts::AbstractVector{<:Integer},
    rights::AbstractVector{<:Integer},
    heights::AbstractVector{<:Real},
    sizes::AbstractVector{<:Integer},
    order::AbstractVector{<:Integer},
    path::AbstractString,
)::Nothing
    n_merges = length(lefts)
    if length(rights) != n_merges || length(heights) != n_merges || length(sizes) != n_merges
        wire_error(path, "expected as many lefts, rights, heights and sizes")
    end
    n_leaves = length(order)
    if n_merges == 0 ? n_leaves > 1 : n_leaves != n_merges + 1
        wire_error(path, "expected one more leaf in the order than merges")
    end
    if sort(order) != 0:(n_leaves - 1)
        wire_error("$(path).order", "expected a permutation of the leaves")
    end
    is_joined = fill(false, n_leaves + n_merges)
    for merge in 1:n_merges
        n_merged_leaves = 0
        for node in (lefts[merge], rights[merge])
            if node < 0 || node >= n_leaves + merge - 1 || is_joined[node + 1]
                wire_error(path, "expected merge $(merge) to join two earlier nodes which no other merge joins")
            end
            is_joined[node + 1] = true
            n_merged_leaves += node < n_leaves ? 1 : sizes[node - n_leaves + 1]
        end
        if sizes[merge] != n_merged_leaves
            wire_error("$(path).sizes", "expected the size of merge $(merge) to be the number of leaves under it")
        end
    end
    check_left_first_order(lefts, rights, sizes, order, path)
    return nothing
end

# Fail unless the order of a valid tree (with 0-based nodes and leaves) is the left-first order of the merges' leaves.
# Each merge's leaves take a range of positions, the root's (the last merge's) all of them. A merge's left node takes
# the start of its range, and its right node the rest. Each merge's nodes are its earlier nodes, so going down from the
# root visits each merge after its parent.
function check_left_first_order(
    lefts::AbstractVector{<:Integer},
    rights::AbstractVector{<:Integer},
    sizes::AbstractVector{<:Integer},
    order::AbstractVector{<:Integer},
    path::AbstractString,
)::Nothing
    n_merges = length(lefts)
    n_leaves = length(order)
    starts = zeros(Int, n_merges)
    for merge in n_merges:-1:1
        start = starts[merge]
        for node in (lefts[merge], rights[merge])
            if node >= n_leaves
                starts[node - n_leaves + 1] = start
                start += sizes[node - n_leaves + 1]
            elseif order[start + 1] == node
                start += 1
            else
                wire_error(
                    "$(path).order",
                    "expected the left-first order of the merges, with leaf $(node + 1) at position $(start + 1)",
                )
            end
        end
    end
    return nothing
end
