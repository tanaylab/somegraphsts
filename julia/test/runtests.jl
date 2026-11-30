# Tests of the module of the real schema. The generated code is tested in depth on the golden module of the fixture
# schema (see scripts/test/julia).
using SomeGraphsSchemaHarness
using Test

include(joinpath(@__DIR__, "..", "..", "scripts", "test", "julia", "compile_test.jl"))

# The cases of the workload which still compile (see `test_compiles`). The first `to_wire` compiles JSON.jl's writing
# of the message (`JSON.json` of a `Dict{String, Any}`, and `StructUtils.lower` of a `Float32` and of a vector of
# dictionaries). This code is cached, but packages which the module imports, and which load after JSON.jl, invalidate
# it: their methods of `merge!` (DataStructures), `count` and `mapreduce` (StaticArrays), `_simple_count`
# (SparseArrays), `LinearIndices` (CategoricalArrays) and `fixedsizearray` (StructUtils' StaticArraysCore extension)
# change what JSON.jl's writing of a dictionary of `Any` values dispatches to. No case of this module can cover it.
const KNOWN_COMPILE_GAPS = Set{String}(["to_wire.points_graph"])

@testset "SomeGraphsSchema" begin
    @test PixelSize(; width = 1, height = 2).height == 2

    @testset "workloads" begin
        @testset "run_workload" begin
            @test SomeGraphsSchemaHarness.SomeGraphsSchema.Workloads.run_workload() === nothing
        end

        @testset "compiles" begin
            test_compiles("VectorValuesData", KNOWN_COMPILE_GAPS)
        end
    end
end
