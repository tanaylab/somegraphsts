# Tests of the module of the real schema. The generated code is tested in depth on the golden module of the fixture
# schema (see scripts/test/julia).
using SomeGraphsSchemaHarness
using Test

include(joinpath(@__DIR__, "..", "..", "scripts", "test", "julia", "compile_test.jl"))

# The cases of the workload which still compile (see `test_compiles`).
const KNOWN_COMPILE_GAPS = Set{String}()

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
