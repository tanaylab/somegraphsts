# Read the structs and the enums of Julia source files, as written, without loading them. Write them as JSON: each
# struct's fields (with their types and defaults, as source text), each enum's values, and the exported names (sorted).
#
# The exported names are those of the package's top module: its own `export` statements, and those of each module it
# re-exports with `@reexport using .Module`. The top module is the one defined by a file named after it, as `SomeGraphs`
# is by `SomeGraphs.jl`. Exactly one of the files must define it.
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

# The names a module exports with its own `export` statements, and the arguments of its `@reexport`s.
struct ModuleExports
    exports::Set{String}
    reexports::Vector{SyntaxNode}
end

# The field of a node in the body of a struct (which may be documented, or `@atomic`), or `nothing` if the node is an
# inner constructor.
function field_text(node::SyntaxNode)::Union{FieldText, Nothing}
    if kind(node) == K"doc"
        node = children(node)[end]
    end
    if kind(node) == K"macrocall"
        macro_name, arguments... = children(node)
        if sourcetext(macro_name) == "atomic" && length(arguments) == 1
            node = arguments[1]
        end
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

# Add the structs, the enums and the modules of a node and of the nodes in it. The node is in the module named
# `module_name`, or in no module if it is `nothing`.
function collect_definitions!(
    structs::Dict{String, Any},
    enums::Dict{String, Any},
    modules::Dict{String, ModuleExports},
    module_name::Union{AbstractString, Nothing},
    node::SyntaxNode,
)::Nothing
    node_kind = kind(node)
    if node_kind in (K"toplevel", K"block")
        for child in children(node)
            collect_definitions!(structs, enums, modules, module_name, child)
        end
    elseif node_kind == K"module"
        name, body = children(node)
        if haskey(modules, sourcetext(name))
            error("the module $(sourcetext(name)) is defined twice")
        end
        modules[sourcetext(name)] = ModuleExports(Set{String}(), SyntaxNode[])
        collect_definitions!(structs, enums, modules, sourcetext(name), body)
    elseif node_kind == K"doc"
        collect_definitions!(structs, enums, modules, module_name, children(node)[end])
    elseif node_kind == K"export"
        if module_name === nothing
            error("an export outside a module: $(sourcetext(node))")
        end
        for name in children(node)
            push!(modules[module_name].exports, sourcetext(name))
        end
    elseif node_kind == K"struct"
        add_struct!(structs, node)
    elseif node_kind == K"macrocall"
        macro_name, arguments... = children(node)
        if sourcetext(macro_name) == "kwdef" && length(arguments) == 1 && kind(arguments[1]) == K"struct"
            add_struct!(structs, arguments[1])
        elseif sourcetext(macro_name) == "enum" && length(arguments) >= 1
            add_enum!(enums, arguments[1], arguments[2:end])
        elseif sourcetext(macro_name) == "reexport"
            if module_name === nothing
                error("a @reexport outside a module: $(sourcetext(node))")
            end
            append!(modules[module_name].reexports, arguments)
        end
    end
    return nothing
end

# The name of the module which a parsed file defines at its top level, if the file is named after it.
function top_module_name(path::AbstractString, tree::SyntaxNode)::Union{String, Nothing}
    for node in children(tree)
        if kind(node) == K"doc"
            node = children(node)[end]
        end
        if kind(node) == K"module" && basename(path) == sourcetext(children(node)[1]) * ".jl"
            return sourcetext(children(node)[1])
        end
    end
    return nothing
end

# Whether the path of a `using` names a module of the files, as `.Module` does.
function is_module_path(path::SyntaxNode)::Bool
    return kind(path) == K"importpath" &&
           length(children(path)) == 2 &&
           kind(children(path)[1]) == K"." &&
           kind(children(path)[2]) == K"Identifier"
end

# The names of the modules which the argument of a `@reexport` of the top module re-exports. Only modules of the files
# can be re-exported, as in `@reexport using .Module`.
function reexported_module_names(argument::SyntaxNode)::Vector{String}
    if kind(argument) != K"using" || !all(is_module_path, children(argument))
        error("the top module re-exports something other than modules of the files: @reexport $(sourcetext(argument))")
    end
    return [sourcetext(children(path)[2]) for path in children(argument)]
end

function main(paths::AbstractVector{<:AbstractString})::Nothing
    if isempty(paths)
        error("usage: julia --project=scripts/reference scripts/reference/read_julia.jl <file.jl> ...")
    end
    structs = Dict{String, Any}()
    enums = Dict{String, Any}()
    modules = Dict{String, ModuleExports}()
    top_names = String[]
    for path in paths
        tree = parseall(SyntaxNode, read(path, String); filename = path)
        collect_definitions!(structs, enums, modules, nothing, tree)
        top_name = top_module_name(path, tree)
        if top_name !== nothing
            push!(top_names, top_name)
        end
    end
    if isempty(top_names)
        error("none of the files defines the top module (a module named like its file)")
    elseif length(top_names) > 1
        error("several files define a top module: $(join(top_names, ", "))")
    end
    top_module = modules[only(top_names)]
    exports = copy(top_module.exports)
    for argument in top_module.reexports
        for name in reexported_module_names(argument)
            if !haskey(modules, name)
                error("the top module re-exports the module $(name), which none of the files defines")
            end
            union!(exports, modules[name].exports)
        end
    end
    JSON.print(stdout, Dict("structs" => structs, "enums" => enums, "exports" => sort!(collect(exports))), 4)
    println()
    return nothing
end

main(ARGS)
