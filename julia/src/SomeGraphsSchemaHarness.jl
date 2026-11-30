"""
A package which includes the generated module of the SomeGraphs schema (`SomeGraphsSchema`), re-exports it, and runs its
precompile workload, as SomeGraphs.jl does.
"""
module SomeGraphsSchemaHarness

using Reexport

include("schema.jl")
@reexport using .SomeGraphsSchema

include("workloads.jl")

end  # module
