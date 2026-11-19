# Tests of the golden module of the fixture schema (in scripts/test/golden/julia). They run as the tests of a package
# under build/ whose source is a copy of the golden module, and whose `test` is a link to this directory.
import Clustering
using JSON
using NamedArrays
using OrderedCollections
using REPL
using SomeGraphsSchema
using Test

# The canonical wire cases, which every language reads and writes back unchanged.
const ROUND_TRIP_DIRECTORY = joinpath(realpath(@__DIR__), "..", "round_trip")

# Parse JSON text into mutable dictionaries and vectors, as the tests modify them.
function parsed(json)::Any
    return JSON.parse(JSON.json(json); dicttype = Dict{String, Any})
end

# Send a value through the wire (as JSON text) and back.
function round_trip(type::Type, value)::Any
    json, buffers = to_wire(value)
    return from_wire(type, parsed(json), buffers)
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

    @testset "tuples" begin
        @test convert(Circle, (2,)).radius == 2
        @test convert(Square, (2, 30)).angle == 30
        @test convert(NamedPalette, ("Reds",)).name == "Reds"
        @test convert(CategoricalPalette, (["A"], ["red"])).colors == ["red"]
        data = convert(PointsGraphData, ([1.0], nothing, nothing, [nothing], [1], [[1.0]], nothing, nothing))
        @test data.order == [1]
        configuration = convert(
            PointsGraphConfiguration,
            (fast, Circle(), AutomaticColors(), Box(), Size(; width = 1, height = 1), nothing, true, "T"),
        )
        @test configuration.title == "T"
        placement = convert(Placement, ([1], nothing, Box(), slow, [1.0], complete))
        @test placement.status == complete
        @test convert(Drawn, (placement,)).placement === placement
        @test convert(Failed, ("oops",)).message == "oops"
    end

    @testset "outputs" begin
        placement =
            Placement(; order = [1], tree = nothing, bounds = Box(), mode = slow, scales = [1.0], status = complete)
        placement.status = partial
        @test placement.status == partial
        @test_throws UndefKeywordError Placement(; order = [1])
        @test convert(Outcome, "oops") isa Failed
    end

    @testset "completion" begin
        # The completions the REPL offers at the end of a line, of the globals of `Main`.
        function completions(line::AbstractString)::Vector{String}
            found, _, _ = REPL.REPLCompletions.completions(line, lastindex(line), Main)
            return sort!([REPL.REPLCompletions.completion_text(completion) for completion in found])
        end
        global completed_graph = PointsGraph()
        field_names = sort!([string(name) for name in fieldnames(PointsGraphConfiguration)])
        @test completions("completed_graph.configuration.") == field_names
        @test completions("completed_graph.configuration.box.") == ["x0", "x1"]
        @test isempty(completions("completed_graph.configuration.palette."))
        @test completions("PointsGraphConfiguration(; pa") == ["palette="]
    end

    @testset "wire" begin
        @testset "graph" begin
            graph = PointsGraph(;
                data = PointsGraphData(;
                    xs = [1.5, 2.5],
                    names = ["a", "b"],
                    labels = ["x", nothing],
                    order = [2, 1],
                    matrix = [[1.0, 2.0], [3.0, 4.0]],
                    selection = Box(; x0 = 1, x1 = 2),
                ),
                configuration = PointsGraphConfiguration(;
                    mode = slow,
                    shape = Circle(; radius = 2),
                    palette = ["A" => "red"],
                    width = 600,
                ),
            )
            json, buffers = to_wire(graph)
            @test json["kind"] == "PointsGraph"
            @test json["data"]["kind"] == "PointsGraphData"
            @test json["data"]["order"] == [1, 0]
            @test json["data"]["xs"] == Dict("\$buffer" => 0, "dtype" => "float32", "length" => 2)
            @test reinterpret(Float32, buffers[1]) == Float32[1.5, 2.5]
            @test json["data"]["sizes"] === nothing
            @test json["configuration"]["shape"] == Dict("kind" => "Circle", "radius" => 2.0)
            @test json["configuration"]["mode"] == "slow"
            back = round_trip(PointsGraph, graph)
            @test back isa PointsGraph
            @test back.data.xs == [1.5, 2.5]
            @test back.data.sizes === nothing
            @test back.data.order == [2, 1]
            @test back.data.labels == ["x", nothing]
            @test back.data.matrix == [[1.0, 2.0], [3.0, 4.0]]
            @test back.data.selection.x1 == 2
            @test back.configuration.mode == slow
            @test back.configuration.shape isa Circle
            @test back.configuration.shape.radius == 2
            @test back.configuration.palette.keys == ["A"]
            @test back.configuration.width == 600
            @test round_trip(Graph, graph) isa PointsGraph
        end

        @testset "tree" begin
            hclust = Clustering.hclust([0.0 1.0 4.0; 1.0 0.0 2.0; 4.0 2.0 0.0]; linkage = :average)
            data = PointsGraphData(; tree = hclust)
            json, _ = to_wire(data)
            @test length(json["tree"]["lefts"]) == 2
            @test json["tree"]["sizes"] == [2, 3]
            @test json["tree"]["linkage"] == "average"
            back = round_trip(PointsGraphData, data).tree
            @test back.merges == hclust.merges
            @test back.heights == hclust.heights
            @test back.order == hclust.order
            @test back.linkage == hclust.linkage
        end

        @testset "outputs" begin
            placement = Placement(;
                order = [3, 1, 2],
                tree = nothing,
                bounds = Box(),
                mode = fast,
                scales = [0.5],
                status = partial,
            )
            back = round_trip(Placement, placement)
            @test back.order == [3, 1, 2]
            @test back.status == partial
            @test back.scales == [0.5]
            @test round_trip(Outcome, Failed(; message = "oops")).message == "oops"
        end

        @testset "failures to write" begin
            @test_throws "value.x0: is not finite: NaN" to_wire(Box(; x0 = NaN))
            @test_throws "value.order[1]: is not a (1-based) index: 0" to_wire(PointsGraphData(; order = [0]))
            @test_throws "value.tree: expected merge 1 to join two earlier nodes which no other merge joins" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 -1], [1.0], [1, 2], :ward)),
            )
            @test_throws "value.tree: expected merge 1 to join two earlier nodes which no other merge joins" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 0], [1.0], [1, 2], :ward)),
            )
            @test_throws "value.tree.order: expected a permutation of the leaves" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 -2], [1.0], [1, 1], :ward)),
            )
        end

        @testset "failures to read" begin
            wire, buffers = to_wire(PointsGraph())
            json = parsed(wire)
            # Read a modified copy of the graph's JSON, with the graph's buffers.
            function read_modified(modify::Function, read_buffers = buffers)::Any
                modified = deepcopy(json)
                modify(modified)
                return from_wire(PointsGraph, modified, read_buffers; name = "graph")
            end
            @test_throws "graph.configuration.shape.kind: is not a kind of Shape: \"Hexagon\"" read_modified(
                modified -> modified["configuration"]["shape"]["kind"] = "Hexagon",
            )
            @test_throws "graph.data.names: is missing" read_modified(modified -> delete!(modified["data"], "names"))
            @test_throws "graph.data.sise: is not a field" read_modified(modified -> modified["data"]["sise"] = 1)
            @test_throws "graph.configuration.title: expected a string" read_modified(
                modified -> modified["configuration"]["title"] = 3,
            )
            @test_throws "graph.configuration.mode: is not a Mode: \"medium\"" read_modified(
                modified -> modified["configuration"]["mode"] = "medium",
            )
            @test_throws "graph.kind: expected \"PointsGraph\"" read_modified(
                modified -> modified["kind"] = "BarsGraph",
            )
            @test_throws "graph.data.order[2]: expected a (0-based) index" read_modified(
                modified -> modified["data"]["order"] = [0, -1],
            )
            @test_throws "graph.data.matrix[1, 2]: expected a number" read_modified(
                modified -> modified["data"]["matrix"] = [[1, "x"]],
            )
            @test_throws "graph.data.tree.order: expected a permutation of the leaves" read_modified(
                modified ->
                    modified["data"]["tree"] = Dict{String, Any}(
                        "lefts" => [0, 3],
                        "rights" => [1, 2],
                        "heights" => [1.0, 2.0],
                        "sizes" => [2, 3],
                        "order" => [0, 0, 1],
                        "linkage" => "ward",
                    ),
            )
            @test_throws "graph.data.xs: refers to the buffer 0, but there are only 0" read_modified(
                modified -> nothing,
                Vector{UInt8}[],
            )
            @test_throws "graph.data.xs: the buffer 0 has 2 bytes, but 0 float32 elements need 0" read_modified(
                modified -> nothing,
                [UInt8[1, 2]],
            )
            @test_throws "graph: the buffer 1 isn't referenced" read_modified(
                modified -> nothing,
                [buffers..., UInt8[]],
            )
            @test_throws "value: expected an object" from_wire(Box, 5)
            @test_throws "value: expected an object" from_wire(Outcome, 5)
            @test_throws "graph.configuration.is_shown: expected a boolean" read_modified(
                modified -> modified["configuration"]["is_shown"] = 1,
            )
            @test_throws "graph.configuration.width: expected an integer" read_modified(
                modified -> modified["configuration"]["width"] = 1.5,
            )
            @test_throws "graph.data.names: expected an array" read_modified(modified -> modified["data"]["names"] = 5)
            @test_throws "graph.data.xs.dtype: expected \"float32\"" read_modified(
                modified -> modified["data"]["xs"]["dtype"] = "float64",
            )
            @test_throws "graph.configuration.palette.kind: is not a kind of Palette: \"Mauve\"" read_modified(
                modified -> modified["configuration"]["palette"]["kind"] = "Mauve",
            )
            @test_throws "value.kind: is not a kind of Graph: \"BarsGraph\"" from_wire(
                Graph,
                Dict{String, Any}("kind" => "BarsGraph"),
            )
            @test_throws "value.kind: is not a kind of Outcome: \"Lost\"" from_wire(
                Outcome,
                Dict{String, Any}("kind" => "Lost"),
            )
            # A tree of one merge, with some of its parts replaced.
            function tree_json(replacements::Pair...)::Dict{String, Any}
                return Dict{String, Any}(
                    "lefts" => [0],
                    "rights" => [1],
                    "heights" => [1.0],
                    "sizes" => [2],
                    "order" => [0, 1],
                    "linkage" => "ward",
                    replacements...,
                )
            end
            @test_throws "graph.data.tree: expected as many lefts, rights, heights and sizes" read_modified(
                modified -> modified["data"]["tree"] = tree_json("rights" => Int[]),
            )
            @test_throws "graph.data.tree: expected one more leaf in the order than merges" read_modified(
                modified -> modified["data"]["tree"] = tree_json("order" => [0, 1, 2]),
            )
            @test_throws "graph.data.tree.sizes: expected the size of merge 1 to be the number of leaves under it" read_modified(
                modified -> modified["data"]["tree"] = tree_json("sizes" => [3]),
            )
        end

        @testset "inline arrays" begin
            json, _ = to_wire(PointsGraphData())
            json = parsed(json)
            json["xs"] = [1, 2.5]
            @test from_wire(PointsGraphData, json).xs == [1.0, 2.5]
        end

        @testset "unions" begin
            configuration = PointsGraphConfiguration(; shape = Triangle(), palette = "Blues")
            back = round_trip(PointsGraphConfiguration, configuration)
            @test back.shape isa Triangle
            @test back.palette isa NamedPalette
            @test back.palette.name == "Blues"
            json, _ = to_wire(Square(; side = 2))
            @test from_wire(Polygon, parsed(json)).side == 2
            json, _ = to_wire(Triangle())
            @test from_wire(Polygon, parsed(json)) isa Triangle
            @test_throws "value.kind: is not a kind of Polygon: \"Circle\"" from_wire(
                Polygon,
                Dict{String, Any}("kind" => "Circle"),
            )
            @test_throws "value.kind: is not a kind of AbstractGraphData: \"Box\"" from_wire(
                AbstractGraphData,
                Dict{String, Any}("kind" => "Box"),
            )
            @test_throws "value.kind: is not a kind of AbstractGraphConfiguration: \"Box\"" from_wire(
                AbstractGraphConfiguration,
                Dict{String, Any}("kind" => "Box"),
            )
            json, buffers = to_wire(PointsGraphData())
            @test from_wire(AbstractGraphData, parsed(json), buffers) isa PointsGraphData
            json, _ = to_wire(PointsGraphConfiguration())
            @test from_wire(AbstractGraphConfiguration, parsed(json)) isa PointsGraphConfiguration
        end
    end

    @testset "round trip" begin
        for path in sort(readdir(ROUND_TRIP_DIRECTORY; join = true))
            @testset "$(basename(path))" begin
                case = parsed(JSON.parse(read(path, String)))
                buffers = Vector{UInt8}[
                    collect(reinterpret(UInt8, htol.(Float32[Float32(value) for value in values]))) for
                    values in case["buffers"]
                ]
                value = from_wire(getfield(SomeGraphsSchema, Symbol(case["type"])), case["value"], buffers)
                json, written_buffers = to_wire(value)
                @test parsed(json) == case["value"]
                @test written_buffers == buffers
            end
        end
    end
end
