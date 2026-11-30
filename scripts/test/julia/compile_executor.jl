# Run the compile test's cases (the workload's `COMPILE_CASES`, then the canary) in a fresh process, as
# `julia --project=<package> --trace-compile=<trace> compile_executor.jl <trace> <canary>`. The `canary` names a struct
# of the module whose positional constructor takes a vector of numbers or strings, and a title. When anything compiles
# during a case (the `trace` grows), this prints `RAISED <case>`, then the new lines of the trace. It first prints
# `CACHE <path>`, the compiled cache of the package it loaded.

using SomeGraphsSchemaHarness

import SomeGraphsSchemaHarness.SomeGraphsSchema.Workloads.COMPILE_CASES
import SomeGraphsSchemaHarness.SomeGraphsSchema.Workloads.CompileCase

# A vector type which only this test defines, so no workload can cover it.
struct CanaryVector <: AbstractVector{Float32}
    vector::Vector{Float32}
end

function Base.size(canary::CanaryVector)::Tuple{Int}
    return size(canary.vector)
end

function Base.getindex(canary::CanaryVector, index::Int)::Float32
    return canary.vector[index]
end

# The struct whose constructor the canary calls. It is a constant, so the canary reaches the constructor's code for a
# `CanaryVector` without a dynamic dispatch.
const CANARY_TYPE = getfield(SomeGraphsSchemaHarness.SomeGraphsSchema, Symbol(ARGS[2]))

# The case which must always compile: a public constructor given a `CanaryVector`.
const CANARY = CompileCase("canary", () -> CANARY_TYPE(CanaryVector(Float32[1, 2, 3]), ""))

# Apply the `call` to the `arguments`, and print what it compiled, if anything, as the case named `case_name`. This
# isn't specialized on the `call` and the `arguments`. Otherwise, everything the call reaches without a dynamic dispatch
# would compile with this function, before the trace is measured.
function report_compiles(
    @nospecialize(call::Function),
    @nospecialize(arguments::Tuple),
    trace::AbstractString,
    case_name::AbstractString,
)::Nothing
    size_before = filesize(trace)
    call(arguments...)
    size_after = filesize(trace)
    if size_after > size_before
        println("RAISED $(case_name)")
        open(trace) do file
            seek(file, size_before)
            print(read(file, String))
            return nothing
        end
    end
    return nothing
end

function main(trace::AbstractString)::Nothing
    # The compiled cache of the package which this process loaded, since what compiles depends on it.
    println("CACHE $(Base.pkgorigins[Base.PkgId(SomeGraphsSchemaHarness)].cachepath)")

    # Compile `report_compiles` itself before the first case.
    report_compiles(identity, (nothing,), trace, "warmup")

    for compile_case in [COMPILE_CASES; CANARY]
        println("CASE $(compile_case.name)")
        report_compiles(compile_case.call, (), trace, compile_case.name)
    end
    return nothing
end

main(ARGS[1])
