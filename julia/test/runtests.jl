# Tests of the module of the real schema. The generated code is tested in depth on the golden module of the fixture
# schema (see scripts/test/julia).
using SomeGraphsSchema
using Test

@testset "SomeGraphsSchema" begin
    @test PixelSize(; width = 1, height = 2).height == 2
end
