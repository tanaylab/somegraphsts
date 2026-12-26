"""
A package which includes the generated module of the SomeGraphs schema (`SomeGraphsSchema`), re-exports it, and runs its
precompile workload, as SomeGraphs.jl does. It also adds a method to each body of the functions, as SomeGraphs.jl adds
its own, which records each call for the tests.
"""
module SomeGraphsSchemaHarness

using Reexport

include("schema.jl")
@reexport using .SomeGraphsSchema

include("workloads.jl")

"""
The calls of the bodies of the functions, for the tests: the name of each body, its positional arguments, and its
keyword arguments.
"""
const BODY_CALLS = Tuple{Symbol, Tuple, NamedTuple}[]

"""
The result of each body of the functions, by its name, for the tests. A body which isn't here returns `nothing`.
"""
const BODY_RESULTS = Dict{Symbol, Any}()

# Each body records its call and returns its result. So JET finds a method for the call of each front.
for name in names(SomeGraphsSchema; all = true)
    if occursin(r"_body!?$", String(name))
        @eval function SomeGraphsSchema.$name(arguments...; keyword_arguments...)
            push!(BODY_CALLS, ($(QuoteNode(name)), arguments, NamedTuple(keyword_arguments)))
            return get(BODY_RESULTS, $(QuoteNode(name)), nothing)
        end
    end
end

end  # module
