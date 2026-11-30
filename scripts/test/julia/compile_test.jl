# The compile test of the workload of the loaded `SomeGraphsSchemaHarness` package, which the tests of the real and of
# the golden package both run. It runs the cases of the workload in a fresh process, which loads the package as a user
# does (see `compile_executor.jl`).

# Test that no case of the workload compiles anything, except the `known_gaps`, and that the canary does. The canary
# calls the constructor of the struct named `canary_type`. The known gaps are the cases which still compile, until the
# workload covers them. A compile shows under the first case which needs it, so covering one may move a gap to a later
# case. The test fails if a known gap stops compiling, so it must then be removed.
function test_compiles(canary_type::AbstractString, known_gaps::AbstractSet{<:AbstractString})::Nothing
    mktempdir() do directory
        trace = joinpath(directory, "trace.jl")
        julia = Base.julia_cmd().exec[1]
        package = pkgdir(SomeGraphsSchemaHarness)
        executor = joinpath(dirname(realpath(@__FILE__)), "compile_executor.jl")
        # Debug logging compiles code a user's session doesn't, so it is off, as for a user.
        flags = `--project=$(package) --startup-file=no --threads=4 --trace-compile=$(trace)`
        output = read(addenv(`$(julia) $(flags) $(executor) $(trace) $(canary_type)`, "JULIA_DEBUG" => ""), String)
        raised = Set{String}(split(line)[2] for line in split(output, "\n") if startswith(line, "RAISED "))
        new_gaps = sort!(collect(setdiff(raised, known_gaps, ["canary"])))
        covered_gaps = sort!(collect(setdiff(known_gaps, raised)))
        if !("canary" in raised) || !isempty(new_gaps)
            print(output)
        end
        @test "canary" in raised
        @test new_gaps == String[]
        @test covered_gaps == String[]
        return nothing
    end
    return nothing
end
