"""
    to_wire(value; name::AbstractString = "value")::Tuple{Dict{String, Any}, Vector{Vector{UInt8}}}

Convert a value of a type of the schema to its wire form: JSON-able data (to give to `JSON.json`), and the binary
buffers it refers to. The data is the message `{"version": SCHEMA_VERSION, "value": ...}`. Indices become 0-based, and
trees become the SciPy linkage layout.

Every non-empty vector of numbers, integers, indices, booleans or strings is written as a buffer, and an empty one
inline (as an empty JSON array). A vector whose element type is
one of the buffer dtypes (`Float32`, `Float64`, `Int8` to `Int64`, `UInt8` to `UInt64`, `Bool`, or strings) keeps it.
Any other vector is converted to the default dtype of its field: `Float32` for numbers, `Int32` for integers and
indices.

Fails with an `ArgumentError` naming the path (starting with the `name`) of a value which can't be on the wire, such as
a non-finite number, or a value which doesn't fit in the default dtype.
"""
function to_wire(value; name::AbstractString = "value")::Tuple{Dict{String, Any}, Vector{Vector{UInt8}}}
    buffers = Vector{UInt8}[]
    message = Dict{String, Any}("version" => SCHEMA_VERSION, "value" => write_struct(value, buffers, name))
    return (message, buffers)
end

"""
    from_wire(
        type::Type,
        json,
        buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
        name::AbstractString = "value",
    )

Build a value of a `type` of the schema from its wire form: parsed JSON (e.g. by `JSON.parse`) of the message
`{"version": SCHEMA_VERSION, "value": ...}`, and the binary buffers it refers to. Indices become 1-based, and trees
become `Hclust`.

A vector sent as a buffer keeps the buffer's dtype. A vector sent inline (as a JSON array) gets the default dtype of its
field: `Float32` for numbers, `Int32` for integers and indices.

Fails with an `ArgumentError` naming the path (starting with the `name`) of anything which doesn't fit the type, if the
message is of another version of the schema, and if a buffer isn't referenced.
"""
function from_wire(
    type::Type,
    json,
    buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
    name::AbstractString = "value",
)
    if !(json isa AbstractDict) || length(json) != 2 || !haskey(json, "version") || !haskey(json, "value")
        wire_error(name, "expected {version, value}")
    end
    if json["version"] != SCHEMA_VERSION
        wire_error(name, "has the schema version $(repr(json["version"])), not $(repr(SCHEMA_VERSION))")
    end
    reader = WireReader(buffers, fill(false, length(buffers)))
    value = read_struct(type, json["value"], reader, name)
    for (index, is_referenced) in enumerate(reader.is_referenced)
        if !is_referenced
            wire_error(name, "the buffer $(index - 1) isn't referenced")
        end
    end
    return value
end

# The binary buffers of a value being read from the wire, and which of them it referenced.
struct WireReader
    buffers::AbstractVector{<:AbstractVector{UInt8}}
    is_referenced::Vector{Bool}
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

function write_boolean(value::Bool, ::AbstractString)::Bool
    return value
end

function write_integer(value::Integer, ::AbstractString)::Int
    return Int(value)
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

const INTEGER_DTYPES = ("int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64")

# The dtypes of the buffers of the elements of each kind, and the name of these elements in errors.
const ELEMENT_DTYPES = Dict{Symbol, Tuple{Vararg{String}}}(
    :number => ("float32", "float64", INTEGER_DTYPES...),
    :integer => INTEGER_DTYPES,
    :index => INTEGER_DTYPES,
    :boolean => ("bool",),
    :string => ("string",),
)

const ELEMENT_NAMES = Dict{Symbol, String}(
    :number => "numbers",
    :integer => "integers",
    :index => "integers",
    :boolean => "booleans",
    :string => "strings",
)

# Write a vector of elements of some `element` kind as a buffer, unless it is empty, which is written inline.
function write_buffer(
    values::AbstractVector,
    buffers::Vector{Vector{UInt8}},
    path::AbstractString,
    element::Symbol,
)::Union{Dict{String, Any}, Vector{Any}}
    if isempty(values)
        return Any[]
    elseif element == :string
        dtype = "string"
        bytes = string_bytes(values, path)
    else
        typed = element == :index ? wire_indices(values, path) : typed_values(values, path, element)
        dtype = buffer_dtype_of(eltype(typed))::String
        bytes = Vector{UInt8}(undef, sizeof(eltype(typed)) * length(typed))
        reinterpret(eltype(typed), bytes) .= htol.(typed)
    end
    push!(buffers, bytes)
    return Dict{String, Any}("\$buffer" => length(buffers) - 1, "dtype" => dtype, "length" => length(values))
end

# The values, if their element type is a dtype of the `element` kind, or else converted to its default dtype.
function typed_values(values::AbstractVector, path::AbstractString, element::Symbol)::AbstractVector
    if buffer_dtype_of(eltype(values)) in ELEMENT_DTYPES[element]
        return values
    elseif element == :number
        return Float32[fitted_float32(value, element_path(path, index)) for (index, value) in enumerate(values)]
    else
        @assert element == :integer  # A vector of booleans always has the `bool` dtype.
        return Int32[fitted_int32(value, element_path(path, index)) for (index, value) in enumerate(values)]
    end
end

# The 0-based indices of 1-based ones, in their own element type, if it is a dtype of integers, or else as `Int32`.
function wire_indices(values::AbstractVector{<:Integer}, path::AbstractString)::AbstractVector{<:Integer}
    for (index, value) in enumerate(values)
        if value < 1
            wire_error(element_path(path, index), "is not a (1-based) index: $(value)")
        end
    end
    if buffer_dtype_of(eltype(values)) in INTEGER_DTYPES
        return values .- one(eltype(values))
    else
        return Int32[fitted_int32(value - 1, element_path(path, index)) for (index, value) in enumerate(values)]
    end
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
        write_number(height, element_path("$(path).heights", index)) for (index, height) in enumerate(hclust.heights)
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

# Fail unless the JSON is an object with exactly the `names` (and the `kind`, if given).
function read_object(json, path::AbstractString, names::Tuple, kind::Union{Nothing, AbstractString})::AbstractDict
    if !(json isa AbstractDict)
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
    if kind !== nothing && get(json, "kind", nothing) != kind
        wire_error("$(path).kind", "expected $(repr(kind))")
    end
    return json
end

# The `kind` of an object of a union.
function read_kind(json, path::AbstractString)::String
    if !(json isa AbstractDict)
        wire_error(path, "expected an object")
    end
    return read_string(get(json, "kind", nothing), "$(path).kind")
end

function read_boolean(json, path::AbstractString)::Bool
    if !(json isa Bool)
        wire_error(path, "expected a boolean")
    end
    return json
end

# As in JSON Schema, a number without a fraction (such as `300.0`) is an integer.
function read_integer(json, path::AbstractString)::Int
    if json isa AbstractFloat && isinteger(json) && -(2.0^63) <= json < 2.0^63
        return Int(json)
    elseif !(json isa Integer) || json isa Bool
        wire_error(path, "expected an integer")
    end
    return json
end

function read_number(json, path::AbstractString)::Float64
    if !(json isa Real) || json isa Bool
        wire_error(path, "expected a number")
    end
    return json
end

function read_string(json, path::AbstractString)::String
    if !(json isa AbstractString)
        wire_error(path, "expected a string")
    end
    return json
end

function read_index(json, path::AbstractString)::Int
    index = read_integer(json, path)
    if index < 0
        wire_error(path, "expected a (0-based) index")
    end
    return index + 1
end

function read_enum(type::Type{<:Enum}, json, path::AbstractString)
    text = read_string(json, path)
    for value in instances(type)
        if string(value) == text
            return value
        end
    end
    return wire_error(path, "is not a $(type): $(repr(text))")
end

# A vector of elements of the type `T`, each read by `read_element(element_json, element_path)`.
function read_vector(::Type{T}, read_element::Function, json, path::AbstractString)::Vector{T} where {T}
    if !(json isa AbstractVector)
        wire_error(path, "expected an array")
    end
    return T[read_element(element, element_path(path, index)) for (index, element) in enumerate(json)]
end

# A vector of elements of some `element` kind, given either inline or as a reference to a binary buffer. An inline
# vector gets the default dtype of its elements.
function read_bufferable(json, reader::WireReader, path::AbstractString, element::Symbol)::AbstractVector
    if json isa AbstractDict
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

function read_float32(json, path::AbstractString)::Float32
    return fitted_float32(read_number(json, path), path)
end

function read_int32(json, path::AbstractString)::Int32
    return fitted_int32(read_integer(json, path), path)
end

function read_index32(json, path::AbstractString)::Int32
    return fitted_int32(read_index(json, path), path)
end

function read_buffer(json, reader::WireReader, path::AbstractString, element::Symbol)::AbstractVector
    read_object(json, path, ("\$buffer", "dtype", "length"), nothing)
    index = read_integer(json["\$buffer"], "$(path).\$buffer")
    dtype = read_string(json["dtype"], "$(path).dtype")
    n_values = read_integer(json["length"], "$(path).length")
    if !(dtype in ELEMENT_DTYPES[element])
        wire_error("$(path).dtype", "is not a dtype of $(ELEMENT_NAMES[element]): $(repr(dtype))")
    end
    if index < 0 || index >= length(reader.buffers)
        wire_error(path, "refers to the buffer $(index), but there are only $(length(reader.buffers))")
    end
    bytes = reader.buffers[index + 1]
    reader.is_referenced[index + 1] = true
    if dtype == "string"
        return read_strings(bytes, index, n_values, path)
    end
    type = DTYPE_TYPES[dtype]
    if n_values < 0 || length(bytes) != sizeof(type) * n_values
        wire_error(
            path,
            "the buffer $(index) has $(length(bytes)) bytes, " *
            "but $(n_values) $(dtype) elements need $(sizeof(type) * n_values)",
        )
    end
    if type === Bool
        for (position, byte) in enumerate(bytes)
            if byte > 1
                wire_error(element_path(path, position), "expected a bool byte (0 or 1): $(byte)")
            end
        end
        return Bool[byte == 1 for byte in bytes]
    end
    values = ltoh.(collect(reinterpret(type, Vector{UInt8}(bytes))))
    if element == :index
        for (position, value) in enumerate(values)
            if value < 0
                wire_error(element_path(path, position), "expected a (0-based) index")
            elseif value == typemax(type)
                wire_error(element_path(path, position), "does not fit in a 1-based $(dtype) index")
            end
        end
        values .+= one(type)
    end
    return values
end

# The strings of a buffer: each in UTF-8, followed by a NUL.
function read_strings(
    bytes::AbstractVector{UInt8},
    index::Integer,
    n_values::Integer,
    path::AbstractString,
)::Vector{String}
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

function read_tree(json, path::AbstractString)::Hclust
    names = ("lefts", "rights", "heights", "sizes", "order", "linkage")
    read_object(json, path, names, nothing)
    lefts = read_vector(Int, read_integer, json["lefts"], "$(path).lefts")
    rights = read_vector(Int, read_integer, json["rights"], "$(path).rights")
    heights = read_vector(Float64, read_number, json["heights"], "$(path).heights")
    sizes = read_vector(Int, read_integer, json["sizes"], "$(path).sizes")
    order = read_vector(Int, read_index, json["order"], "$(path).order")
    linkage = read_string(json["linkage"], "$(path).linkage")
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
