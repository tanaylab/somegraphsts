# Read the structs and the enums of Julia source files, as written, without loading them. Write them as JSON: each
# struct's fields (with their types and defaults, as source text), each enum's values, and the exported names (of all
# the `export` statements, sorted).
#
# Usage: julia --project=scripts/reference scripts/reference/read_julia.jl <file.jl> ...
using JSON

using Base.JuliaSyntax: @K_str, children, kind, parseall, sourcetext, SyntaxNode

# A field of a struct, as source text.
struct FieldText
    name::String
    type::Union{String, Nothing}
    default::Union{String, Nothing}
end

# The field of a node in the body of a struct (which may be documented), or `nothing` if the node is an inner
# constructor.
function field_text(node::SyntaxNode)::Union{FieldText, Nothing}
    if kind(node) == K"doc"
        node = children(node)[end]
    end
    default = nothing
    if kind(node) == K"function"
        return nothing
    elseif kind(node) == K"="
        target, value = children(node)
        if kind(target) in (K"call", K"where")
            return nothing
        end
        node = target
        default = sourcetext(value)
    end
    if kind(node) == K"::"
        name, type = children(node)
        return FieldText(sourcetext(name), sourcetext(type), default)
    elseif kind(node) == K"Identifier"
        return FieldText(sourcetext(node), nothing, default)
    else
        error("unexpected $(kind(node)) in the body of a struct: $(sourcetext(node))")
    end
end

# Add the struct of a node to the `structs`, by its name.
function add_struct!(structs::Dict{String, Any}, node::SyntaxNode)::Nothing
    signature, body = children(node)
    if kind(signature) == K"<:"
        signature = children(signature)[1]
    end
    if kind(signature) == K"curly"
        signature = children(signature)[1]
    end
    name = sourcetext(signature)
    fields = Any[]
    for child in children(body)
        field = field_text(child)
        if field !== nothing
            push!(fields, Dict("name" => field.name, "type" => field.type, "default" => field.default))
        end
    end
    if haskey(structs, name)
        error("the struct $(name) is defined twice")
    end
    structs[name] = fields
    return nothing
end

# Add the enum of a name node and value nodes to the `enums`, by its name. The values may be given in a block.
function add_enum!(enums::Dict{String, Any}, name::SyntaxNode, values::AbstractVector{SyntaxNode})::Nothing
    if length(values) == 1 && kind(values[1]) == K"block"
        values = children(values[1])
    end
    texts = String[]
    for value in values
        if kind(value) != K"Identifier"
            error("the enum $(sourcetext(name)) has a value which isn't a plain name: $(sourcetext(value))")
        end
        push!(texts, sourcetext(value))
    end
    if haskey(enums, sourcetext(name))
        error("the enum $(sourcetext(name)) is defined twice")
    end
    enums[sourcetext(name)] = texts
    return nothing
end

# Add the structs, the enums and the exported names of a node and of the nodes in it.
function collect_definitions!(
    structs::Dict{String, Any},
    enums::Dict{String, Any},
    exports::Set{String},
    node::SyntaxNode,
)::Nothing
    node_kind = kind(node)
    if node_kind in (K"toplevel", K"module", K"block")
        for child in children(node)
            collect_definitions!(structs, enums, exports, child)
        end
    elseif node_kind == K"doc"
        collect_definitions!(structs, enums, exports, children(node)[end])
    elseif node_kind == K"export"
        for name in children(node)
            push!(exports, sourcetext(name))
        end
    elseif node_kind == K"struct"
        add_struct!(structs, node)
    elseif node_kind == K"macrocall"
        macro_name, arguments... = children(node)
        if sourcetext(macro_name) == "kwdef" && length(arguments) == 1 && kind(arguments[1]) == K"struct"
            add_struct!(structs, arguments[1])
        elseif sourcetext(macro_name) == "enum" && length(arguments) >= 1
            add_enum!(enums, arguments[1], arguments[2:end])
        end
    end
    return nothing
end

function main(paths::AbstractVector{<:AbstractString})::Nothing
    if isempty(paths)
        error("usage: julia --project=scripts/reference scripts/reference/read_julia.jl <file.jl> ...")
    end
    structs = Dict{String, Any}()
    enums = Dict{String, Any}()
    exports = Set{String}()
    for path in paths
        collect_definitions!(structs, enums, exports, parseall(SyntaxNode, read(path, String); filename = path))
    end
    JSON.print(stdout, Dict("structs" => structs, "enums" => enums, "exports" => sort!(collect(exports))), 4)
    println()
    return nothing
end

main(ARGS)
