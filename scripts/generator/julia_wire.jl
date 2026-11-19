"""
    to_wire(value; name::AbstractString = "value")::Tuple{Dict{String, Any}, Vector{Vector{UInt8}}}

Convert a value of a type of the schema to its wire form: JSON-able data (to give to `JSON.json`), and the binary
buffers it refers to. Indices become 0-based, and trees become the SciPy linkage layout. Fails with an `ArgumentError`
naming the path (starting with the `name`) of a value which can't be on the wire, such as a non-finite number.
"""
function to_wire(value; name::AbstractString = "value")::Tuple{Dict{String, Any}, Vector{Vector{UInt8}}}
    buffers = Vector{UInt8}[]
    return (write_struct(value, buffers, name), buffers)
end

"""
    from_wire(
        type::Type,
        json,
        buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
        name::AbstractString = "value",
    )

Build a value of a `type` of the schema from its wire form: parsed JSON (e.g. by `JSON.parse`), and the binary buffers
it refers to. Indices become 1-based, and trees become `Hclust`. Fails with an `ArgumentError` naming the path (starting
with the `name`) of anything which doesn't fit the type, and if a buffer isn't referenced.
"""
function from_wire(
    type::Type,
    json,
    buffers::AbstractVector{<:AbstractVector{UInt8}} = Vector{UInt8}[];
    name::AbstractString = "value",
)
    reader = WireReader(buffers, fill(false, length(buffers)))
    value = read_struct(type, json, reader, name)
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

function write_buffer(
    values::AbstractVector{<:Real},
    buffers::Vector{Vector{UInt8}},
    ::AbstractString,
)::Dict{String, Any}
    push!(buffers, collect(reinterpret(UInt8, htol.(Float32.(values)))))
    return Dict{String, Any}("\$buffer" => length(buffers) - 1, "dtype" => "float32", "length" => length(values))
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

# A numeric vector, given either inline or as a reference to a binary buffer.
function read_bufferable(json, reader::WireReader, path::AbstractString)::AbstractVector{<:Real}
    if json isa AbstractDict
        return read_buffer(json, reader, path)
    else
        return read_vector(Float64, read_number, json, path)
    end
end

function read_buffer(json, reader::WireReader, path::AbstractString)::Vector{Float32}
    read_object(json, path, ("\$buffer", "dtype", "length"), nothing)
    index = read_integer(json["\$buffer"], "$(path).\$buffer")
    dtype = read_string(json["dtype"], "$(path).dtype")
    n_values = read_integer(json["length"], "$(path).length")
    if dtype != "float32"
        wire_error("$(path).dtype", "expected \"float32\"")
    end
    if index < 0 || index >= length(reader.buffers)
        wire_error(path, "refers to the buffer $(index), but there are only $(length(reader.buffers))")
    end
    bytes = reader.buffers[index + 1]
    if n_values < 0 || length(bytes) != 4 * n_values
        wire_error(
            path,
            "the buffer $(index) has $(length(bytes)) bytes, but $(n_values) float32 elements need $(4 * n_values)",
        )
    end
    reader.is_referenced[index + 1] = true
    return ltoh.(collect(reinterpret(Float32, Vector{UInt8}(bytes))))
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
