# Tests of the generated Julia code: the golden module of the fixture schema (in scripts/test/golden/julia), and that
# the module of the real schema (in dist/julia) loads.
using NamedArrays
using OrderedCollections
using Test

include(joinpath(@__DIR__, "..", "golden", "julia", "SomeGraphsSchema.jl"))
using .SomeGraphsSchema

# The module of the real schema has the same name, so it is loaded inside another module.
module RealSchema
include(joinpath(@__DIR__, "..", "..", "..", "dist", "julia", "SomeGraphsSchema.jl"))
end

@testset "SomeGraphsSchema" begin
    @testset "defaults" begin
        configuration = PointsGraphConfiguration()
        @test configuration.mode == fast
        @test configuration.shape isa Square
        @test configuration.shape.side == 1
        @test configuration.palette isa AutomaticColors
        @test configuration.box.x0 == 0
        @test configuration.box.x1 == 5
        @test configuration.size.width == 400
        @test configuration.width === nothing
        @test configuration.title == "Points of \"\$x\""
        data = PointsGraphData()
        @test data.order == [1, 2]
        @test data.matrix == [[1.0, 2.5]]
        @test data.labels == Union{Nothing, String}[]
        @test data.tree === nothing
    end

    @testset "required fields" begin
        @test_throws UndefKeywordError Size(; width = 1)
        @test Size(; width = 1, height = 2).height == 2
        @test_throws UndefKeywordError NamedPalette()
    end

    @testset "abstract types" begin
        @test Square <: Polygon
        @test Polygon <: Shape
        @test Circle <: Shape
        @test PointsGraphData <: AbstractGraphData
        @test PointsGraphConfiguration <: AbstractGraphConfiguration
        @test Failed <: Outcome
    end

    @testset "graphs" begin
        graph = PointsGraph()
        @test graph isa Graph{PointsGraphData, PointsGraphConfiguration}
        @test graph.data isa PointsGraphData
        @test PointsGraph(; configuration = PointsGraphConfiguration(; title = "T")).configuration.title == "T"
        @test Graph(PointsGraphData(), PointsGraphConfiguration()) isa PointsGraph
    end

    @testset "enums" begin
        @test instances(Mode) == (fast, slow)
        @test string(slow) == "slow"
    end

    @testset "shorthands" begin
        configuration = PointsGraphConfiguration(; palette = "Blues")
        @test configuration.palette isa NamedPalette
        @test configuration.palette.name == "Blues"
        configuration.palette = ["A" => "red", "B" => "blue"]
        @test configuration.palette isa CategoricalPalette
        @test configuration.palette.keys == ["A", "B"]
        @test configuration.palette.colors == ["red", "blue"]
        configuration.palette = [("A", "red")]
        @test configuration.palette.keys == ["A"]
        configuration.palette = OrderedDict("C" => "green")
        @test configuration.palette.keys == ["C"]
        configuration.palette = NamedArray(["pink"], (["D"],))
        @test configuration.palette.keys == ["D"]
        @test configuration.palette.colors == ["pink"]
        configuration.shape = 3
        @test configuration.shape isa Circle
        @test configuration.shape.radius == 3
        configuration.box = (2, 4)
        @test configuration.box.x0 == 2
        @test configuration.box.x1 == 4
        configuration.size = (10, 20)
        @test configuration.size.width == 10
        data = PointsGraphData()
        data.selection = (1, 2)
        @test data.selection isa Box
        @test_throws MethodError configuration.palette = Dict("A" => "red")
        @test_throws MethodError configuration.box = (1, 2, 3)
        @test_throws MethodError configuration.shape = "round"
    end

    @testset "outputs" begin
        placement = Placement(;
            order = [1],
            tree = nothing,
            bounds = Box(),
            mode = slow,
            scales = [1.0],
            status = complete,
        )
        placement.status = partial
        @test placement.status == partial
        @test_throws UndefKeywordError Placement(; order = [1])
        @test convert(Outcome, "oops") isa Failed
    end

    @testset "real schema" begin
        @test RealSchema.SomeGraphsSchema.PixelSize(; width = 1, height = 2).height == 2
    end
end
