# Tests of the golden module of the fixture schema (in scripts/test/golden/julia). They run as the tests of a package
# under build/ whose source is a copy of the golden module, and whose `test` is a link to this directory.
import Clustering
using JSON
using NamedArrays
using OrderedCollections
using REPL
using SomeGraphsSchema
using Test

# The canonical wire cases of every language.
const ROUND_TRIP_DIRECTORY = joinpath(realpath(@__DIR__), "..", "round_trip")

# Parse JSON text into mutable dictionaries and vectors, as the tests modify them.
function parsed(json)::Any
    return JSON.parse(JSON.json(json); dicttype = Dict{String, Any})
end

# A canonical case (or the list of the invalid cases), from its file.
function read_case(path::AbstractString)::Any
    return parsed(JSON.parse(read(path, String)))
end

# The valid cases, which every language reads and writes back unchanged.
const VALID_CASES = [
    path for path in sort(readdir(ROUND_TRIP_DIRECTORY; join = true)) if
    endswith(path, ".json") && basename(path) != "invalid.json"
]

# The invalid cases, which every language fails to read with the same message, at the same path.
const INVALID_CASES = read_case(joinpath(ROUND_TRIP_DIRECTORY, "invalid.json"))

# The float32 buffers of a canonical case.
function case_buffers(buffers::AbstractVector)::Vector{Vector{UInt8}}
    return Vector{UInt8}[
        collect(reinterpret(UInt8, htol.(Float32[Float32(value) for value in values]))) for values in buffers
    ]
end

# A path of a canonical case (keys, and 0-based indices) as Julia writes it, starting with `value`.
function julia_path(path::AbstractVector)::String
    text = "value"
    for part in path
        if part isa AbstractString
            text = "$(text).$(part)"
        elseif endswith(text, "]")
            text = "$(chop(text)), $(part + 1)]"
        else
            text = "$(text)[$(part + 1)]"
        end
    end
    return text
end

# The name of the type, the value and the buffers of an invalid case: its base case's value with its patches, or its
# own value, and its own buffers (as float32 values or as bytes), or its base case's.
function invalid_case(case::AbstractDict)::Tuple{String, Any, Vector{Vector{UInt8}}}
    if haskey(case, "base")
        base = read_case(joinpath(ROUND_TRIP_DIRECTORY, case["base"]))
        type_name = base["type"]
        value = base["value"]
        buffers = case_buffers(base["buffers"])
    else
        type_name = case["type"]
        value = case["value"]
        buffers = Vector{UInt8}[]
    end
    for patch in get(case, "patches", [])
        path = haskey(patch, "set") ? patch["set"] : patch["remove"]
        container = value
        for key in path[1:(end - 1)]
            container = container[key]
        end
        if haskey(patch, "set")
            container[path[end]] = patch["to"]
        else
            delete!(container, path[end])
        end
    end
    if haskey(case, "byte_buffers")
        buffers = Vector{UInt8}[UInt8[byte for byte in bytes] for bytes in case["byte_buffers"]]
    elseif haskey(case, "buffers")
        buffers = case_buffers(case["buffers"])
    end
    return (type_name, value, buffers)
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
        configuration.palette = [0 => "white", 1.5 => "red"]
        @test configuration.palette isa ContinuousPalette
        @test configuration.palette.values == [0, 1.5]
        @test configuration.palette.colors == ["white", "red"]
        configuration.palette = [(2, "blue")]
        @test configuration.palette.values == [2]
        configuration.palette = OrderedDict("A" => "red", "B" => "blue")
        @test configuration.palette isa CategoricalPalette
        @test configuration.palette.keys == ["A", "B"]
        @test configuration.palette.colors == ["red", "blue"]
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
        @test_throws MethodError configuration.palette = ["A" => "red"]
        @test_throws MethodError configuration.box = (1, 2, 3)
        @test_throws MethodError configuration.shape = "round"
    end

    @testset "tuples" begin
        @test convert(Circle, (2,)).radius == 2
        @test convert(Square, (2, 30)).angle == 30
        @test convert(NamedPalette, ("Reds",)).name == "Reds"
        @test convert(CategoricalPalette, (["A"], ["red"])).colors == ["red"]
        @test convert(ContinuousPalette, ([0], ["red"])).values == [0]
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

        @testset "inline arrays" begin
            json, _ = to_wire(PointsGraphData())
            json = parsed(json)
            json["xs"] = [1, 2.5]
            @test from_wire(PointsGraphData, json).xs == [1.0, 2.5]
        end
    end

    @testset "round trip" begin
        for path in VALID_CASES
            @testset "$(basename(path))" begin
                case = read_case(path)
                type = getfield(SomeGraphsSchema, Symbol(case["type"]))
                buffers = case_buffers(case["buffers"])
                json, written_buffers = to_wire(from_wire(type, case["value"], buffers))
                @test parsed(json) == case["value"]
                @test written_buffers == buffers
                if get(case, "is_default", false)
                    json, written_buffers = to_wire(type())
                    @test parsed(json) == case["value"]
                    @test written_buffers == buffers
                end
            end
        end
    end

    @testset "invalid" begin
        for case in INVALID_CASES
            @testset "$(case["name"])" begin
                type_name, value, buffers = invalid_case(case)
                type = getfield(SomeGraphsSchema, Symbol(type_name))
                message =
                    replace(case["error"]["message"], r"\{(\d+)\}" => text -> string(parse(Int, text[2:(end - 1)]) + 1))
                exception = try
                    from_wire(type, value, buffers)
                    nothing
                catch caught
                    caught
                end
                @test exception isa ArgumentError
                @test exception.msg == "$(julia_path(case["error"]["path"])): $(message)"
            end
        end
    end
end
