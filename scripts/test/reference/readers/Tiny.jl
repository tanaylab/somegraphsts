# The top module of the tiny sources. It re-exports Structs, but not More.
"""
A tiny package.
"""
module Tiny

using Reexport

export Own

include("structs.jl")
@reexport using .Structs

include("more.jl")

struct Own end

end
