"""
    to_wire(value; name::AbstractString = "value")::Tuple{String, Vector{Vector{UInt8}}}

Convert a value of a type of the schema to its wire form: JSON text, and the binary buffers it refers to. The text is
the message `{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}`, whose `buffers` describe the binary buffers
(the `dtype` and the `length` of each). A single index becomes 0-based, and trees become the SciPy linkage layout.

Every non-empty vector of numbers, integers, indices, booleans or strings is written as a buffer, and an empty one
inline (as an empty JSON array). A vector whose element type is one of the buffer dtypes (`Float32`, `Float64`, `Int8`
to `Int64`, `UInt8` to `UInt64`, `Bool`, or strings) keeps it. Any other vector is converted to the default dtype of its
field: `Float32` for numbers, `Int32` for integers and indices. A vector of indices keeps its 1-based values, in a
buffer whose reference has the base 1. A vector in several fields (the same object, with the same dtype) is written as
one buffer, which all of them reference.

Fails with an `ArgumentError` naming the path (starting with the `name`) of a value which can't be on the wire, such as
a non-finite number, or a value which doesn't fit in the default dtype.
"""
function to_wire(value; name::AbstractString = "value")::Tuple{String, Vector{Vector{UInt8}}}
    writer = WireWriter()
    json = write_struct(value, writer, String(name))
    message = Dict{String, Any}("version" => SCHEMA_VERSION, "buffers" => writer.descriptions, "value" => json)
    return (Core.invokelatest(JSON.json, message)::String, writer.buffers)
end

"""
    from_wire(
        type::Type,
        text::AbstractString,
        buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
        name::AbstractString = "value",
    )

Build a value of a `type` of the schema from its wire form: the JSON text of the message
`{"version": SCHEMA_VERSION, "buffers": [...], "value": ...}`, and the binary buffers it refers to, which its `buffers`
describe. Indices become 1-based, and trees become `Hclust`.

A vector sent as a buffer keeps the buffer's dtype. A vector sent inline (as a JSON array) gets the default dtype of its
field: `Float32` for numbers, `Int32` for integers and indices. A number field is a `Float32`. The references which read
a buffer the same way get the same vector.

Fails with an `ArgumentError` naming the path (starting with the `name`) of anything which doesn't fit the type, if the
message is of another version of the schema, and if a buffer isn't described or isn't referenced.
"""
function from_wire(
    type::Type{T},
    text::AbstractString,
    buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
    name::AbstractString = "value",
)::T where {T}
    path = String(name)
    json = Core.invokelatest(JSON.parse, text; dicttype = Dict{String, Any})  # NOLINT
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
        text, buffers = to_wire(value)
        from_wire(typeof(value), text, buffers)
    end
    return nothing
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

# The binary buffers of a value being read from the wire: their dtypes and lengths, which of them it referenced, the
# values of each buffer it read, and the 1-based indices of each buffer of 0-based indices it read.
struct WireReader{B <: AbstractVector{<:AbstractVector{UInt8}}}
    buffers::B
    dtypes::Vector{String}
    lengths::Vector{Int}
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
    for (position, description) in enumerate(descriptions)
        index = position - 1
        if !(description isa Dict{String, Any}) ||
           length(description) != 2 ||
           !(get(description, "dtype", nothing) isa String) ||
           !is_count(get(description, "length", nothing))
            wire_error(path, "the buffer $(index) isn't described as {dtype, length}")
        end
        dtype = description["dtype"]::String
        if dtype != "string" && !haskey(DTYPE_TYPES, dtype)
            wire_error(path, "the buffer $(index) has an unknown dtype: $(repr(dtype))")
        end
        push!(dtypes, dtype)
        push!(lengths, read_integer(description["length"], path))
    end
    return WireReader(
        buffers,
        dtypes,
        lengths,
        fill(false, n_buffers),
        Vector{Any}(nothing, n_buffers),
        Vector{Any}(nothing, n_buffers),
    )
end

# Whether a JSON value is a non-negative whole number.
function is_count(@nospecialize(json))::Bool
    return (json isa Int64 && json >= 0) || (json isa Float64 && isinteger(json) && 0 <= json < 2.0^63)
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
function json_text(@nospecialize(json))::String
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
        wire_error(path, "is not finite: $(value)")
    end
    return value
end

function write_number(value::Real, path::AbstractString)::Float64
    number = Float64(value)
    if !isfinite(number)
        wire_error(path, "is not finite: $(value)")
    end
    return number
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

# The element types of the buffers of each dtype (except for strings).
const DTYPE_TYPES = Dict{String, DataType}(
    "float32" => Float32,
    "float64" => Float64,
    "int8" => Int8,
    "int16" => Int16,
    "int32" => Int32,
    "int64" => Int64,
    "uint8" => UInt8,
    "uint16" => UInt16,
    "uint32" => UInt32,
    "uint64" => UInt64,
    "bool" => Bool,
)

const INTEGER_DTYPES = ["int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64"]

# The dtypes of the buffers of the elements of each kind, and the name of these elements in errors.
const ELEMENT_DTYPES = Dict{Symbol, Vector{String}}(
    :number => ["float32", "float64", INTEGER_DTYPES...],
    :integer => INTEGER_DTYPES,
    :index => INTEGER_DTYPES,
    :boolean => ["bool"],
    :string => ["string"],
)

const ELEMENT_NAMES = Dict{Symbol, String}(
    :number => "numbers",
    :integer => "integers",
    :index => "integers",
    :boolean => "booleans",
    :string => "strings",
)

# Write a vector of elements of some `element` kind as a reference to a buffer, unless it is empty, which is written
# inline. A vector whose element type isn't a dtype of its `element` kind is converted to the default dtype. A vector of
# indices keeps its 1-based values, and its reference has the base 1. A vector already written with the same dtype isn't
# written again.
function write_buffer(
    values::AbstractVector,
    writer::WireWriter,
    path::AbstractString,
    element::Symbol,
)::Union{Dict{String, Any}, Vector{Any}}
    if isempty(values)
        return Any[]
    end
    if element == :index
        for (index, value) in enumerate(values)
            if value < 1
                wire_error(element_path(path, index), "is not a (1-based) index: $(value)")
            end
        end
    end
    dtype = written_dtype(eltype(values), element)
    key = (values, dtype)
    buffer_index = get(writer.buffer_indices, key, nothing)
    if buffer_index === nothing
        push!(writer.buffers, buffer_bytes(values, dtype, path))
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

# The dtype a vector of an element type is written as, for an `element` kind: its own, if it is a dtype of the kind, or
# else the default one.
function written_dtype(type::Type, element::Symbol)::String
    dtype = element == :string ? "string" : buffer_dtype_of(type)
    if dtype !== nothing && dtype in ELEMENT_DTYPES[element]
        return dtype
    elseif element == :number
        return "float32"
    else
        @assert element == :integer || element == :index  # A vector of booleans always has the `bool` dtype.
        return "int32"
    end
end

# The bytes of a buffer of a dtype holding the values of a vector, converting them if the dtype isn't their own.
function buffer_bytes(values::AbstractVector, dtype::String, path::AbstractString)::Vector{UInt8}
    if dtype == "string"
        return string_bytes(values, path)
    elseif dtype == buffer_dtype_of(eltype(values))
        return typed_bytes(values)
    elseif dtype == "float32"
        return typed_bytes(
            Float32[fitted_float32(value, element_path(path, index)) for (index, value) in enumerate(values)],
        )
    else
        @assert dtype == "int32"
        return typed_bytes(
            Int32[fitted_int32(value, element_path(path, index)) for (index, value) in enumerate(values)],
        )
    end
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

# The bytes of a buffer of strings: each in UTF-8, followed by a NUL.
function string_bytes(values::AbstractVector{<:AbstractString}, path::AbstractString)::Vector{UInt8}
    bytes = IOBuffer()
    for (index, value) in enumerate(values)
        text::String = String(value)
        if !isvalid(text)
            wire_error(element_path(path, index), "is not UTF-8")
        end
        if contains(text, '\0')
            wire_error(element_path(path, index), "contains a NUL")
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
function read_object(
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
function read_kind(@nospecialize(json), path::AbstractString)::String
    if !(json isa Dict{String, Any})
        wire_error(path, "expected an object")
    end
    return read_string(get(json, "kind", nothing), "$(path).kind")
end

function read_boolean(@nospecialize(json), path::AbstractString)::Bool
    if !(json isa Bool)
        wire_error(path, "expected a boolean")
    end
    return json
end

# As in JSON Schema, a number without a fraction (such as `300.0`) is an integer.
function read_integer(@nospecialize(json), path::AbstractString)::Int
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

function read_number(@nospecialize(json), path::AbstractString)::Float64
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

function read_string(@nospecialize(json), path::AbstractString)::String
    if !(json isa String)
        wire_error(path, "expected a string")
    end
    return json
end

function read_index(@nospecialize(json), path::AbstractString)::Int
    index = read_integer(json, path)
    if index < 0
        wire_error(path, "expected a (0-based) index")
    end
    return index + 1
end

function read_enum(::Type{E}, @nospecialize(json), path::AbstractString)::E where {E <: Enum}
    text = read_string(json, path)
    for value in instances(E)
        if string(value) == text
            return value
        end
    end
    return wire_error(path, "is not a $(E): $(repr(text))")
end

# A vector of elements of the type `T`, each read by `read_element(element_json, element_path)`.
function read_vector(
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

# A vector of elements of some `element` kind, given either inline or as a reference to a binary buffer. An inline
# vector gets the default dtype of its elements.
function read_bufferable(
    @nospecialize(json),
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractVector
    if json isa Dict{String, Any}
        return read_buffer(json, reader, path, element)
    elseif element == :number
        return read_vector(Float32, read_float32, json, path)
    elseif element == :integer
        return read_vector(Int32, read_int32, json, path)
    elseif element == :index
        return read_vector(Int32, read_index32, json, path)
    elseif element == :boolean
        return read_vector(Bool, read_boolean, json, path)
    else
        @assert element == :string
        return read_vector(String, read_string, json, path)
    end
end

function read_float32(@nospecialize(json), path::AbstractString)::Float32
    return fitted_float32(read_number(json, path), path)
end

function read_int32(@nospecialize(json), path::AbstractString)::Int32
    return fitted_int32(read_integer(json, path), path)
end

function read_index32(@nospecialize(json), path::AbstractString)::Int32
    return fitted_int32(read_index(json, path), path)
end

# An integer field, whose magnitude is at most `MAX_FIELD_INTEGER`.
function read_field_integer(@nospecialize(json), path::AbstractString)::Int
    return checked_integer(read_integer(json, path), path)
end

# An index field, whose (1-based) value is at most `MAX_FIELD_INTEGER`.
function read_field_index(@nospecialize(json), path::AbstractString)::Int
    return checked_integer(read_index(json, path), path)
end

# A vector of elements of some `element` kind, given as a reference to a binary buffer, whose description gives its
# dtype and length. A reference of indices may give their base (by default 0).
function read_buffer(
    json::Dict{String, Any},
    reader::WireReader,
    path::AbstractString,
    element::Symbol,
)::AbstractVector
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
    dtype = reader.dtypes[index + 1]
    if !(dtype in ELEMENT_DTYPES[element])
        wire_error(path, "is not a dtype of $(ELEMENT_NAMES[element]): $(repr(dtype))")
    end
    reader.is_referenced[index + 1] = true
    values = buffer_values(reader, index, path)
    if element != :index
        return values
    end
    return Core.invokelatest(one_based_indices, values, reader, index, base, path)::AbstractVector
end

# The base of the indices of a buffer: 0 or 1.
function read_base(@nospecialize(json), path::AbstractString)::Int
    if (json isa Int64 || json isa Float64) && (json == 0 || json == 1)
        return Int(json)
    end
    return wire_error(path, "is not a base (0 or 1): $(json_text(json))")
end

# The values of a buffer, decoded when it is first read.
function buffer_values(reader::WireReader, index::Int, path::AbstractString)::AbstractVector
    values = reader.values[index + 1]
    if values === nothing
        bytes = reader.buffers[index + 1]
        dtype = reader.dtypes[index + 1]
        n_values = reader.lengths[index + 1]
        if dtype == "string"
            values = read_strings(bytes, index, n_values, path)
        else
            values = Core.invokelatest(read_typed, DTYPE_TYPES[dtype], bytes, index, n_values, path)::AbstractVector
        end
        reader.values[index + 1] = values
    end
    return values::AbstractVector
end

# The values of a buffer of the element type `T`.
function read_typed(
    ::Type{T},
    bytes::AbstractVector{UInt8},
    index::Int,
    n_values::Int,
    path::AbstractString,
)::Vector{T} where {T}
    if length(bytes) != sizeof(T) * n_values
        dtype = buffer_dtype_of(T)::String
        wire_error(
            path,
            "the buffer $(index) has $(length(bytes)) bytes, " *
            "but $(n_values) $(dtype) elements need $(sizeof(T) * n_values)",
        )
    end
    if T === Bool
        for (position, byte) in enumerate(bytes)
            if byte > 1
                wire_error(element_path(path, position), "expected a bool byte (0 or 1): $(byte)")
            end
        end
        return T[byte == 1 for byte in bytes]
    end
    return ltoh.(collect(reinterpret(T, Vector{UInt8}(bytes))))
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

function read_tree(@nospecialize(json), path::AbstractString)::Hclust{Float64}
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
# nodes which no other merge joins, its size is the number of leaves under it, and the order is a permutation of the
# leaves.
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
    return nothing
end
