# Tests of the golden module of the fixture schema (in scripts/test/golden/julia). They run as the tests of a package
# under build/ whose source is a copy of the golden module, and whose `test/runtests.jl` is a link to this file. So the
# paths beside this file are found from its real path.
import Clustering

# JET loads Revise, which by default watches the files of every package loaded after it. Polling them instead keeps it
# from running out of file watchers on a busy machine.
ENV["JULIA_REVISE_POLL"] = "1"

import Base64
import CategoricalArrays
import JET
using JSON
using NamedArrays
using OrderedCollections
using REPL
using SomeGraphsSchemaHarness
import SparseArrays
using Test

# The canonical wire cases of every language.
const ROUND_TRIP_DIRECTORY = joinpath(dirname(realpath(@__FILE__)), "..", "round_trip")

# The canonical wire cases of the real schema.
const REAL_ROUND_TRIP_DIRECTORY = joinpath(dirname(realpath(@__FILE__)), "..", "real_round_trip")

# The inputs file of the real schema.
const REAL_SCHEMA_FILE = joinpath(dirname(realpath(@__FILE__)), "..", "..", "..", "schema", "somegraphs.schema.json")

# The module of the real schema, beside the golden one. Its types are distinct from the golden module's.
module RealSchema
include(joinpath(dirname(realpath(@__FILE__)), "..", "..", "..", "dist", "julia", "SomeGraphsSchema.jl"))
end

include(joinpath(dirname(realpath(@__FILE__)), "compile_test.jl"))

# The cases of the golden module's workload which still compile (see `test_compiles`).
const KNOWN_COMPILE_GAPS = Set{String}()

# The completions the REPL offers at the end of a line, of the globals of `Main`.
function completions(line::AbstractString)::Vector{String}
    found, _, _ = REPL.REPLCompletions.completions(line, lastindex(line), Main)
    return sort!([REPL.REPLCompletions.completion_text(completion) for completion in found])
end

# The names of the fields of a type, sorted.
function sorted_field_names(type::Type)::Vector{String}
    return sort!([string(name) for name in fieldnames(type)])
end

# The words of a text, separated by single spaces, so texts compare regardless of their line breaks.
function words(text::AbstractString)::String
    return join(split(text), " ")
end

# Parse JSON text into mutable dictionaries and vectors, as the tests modify them.
function parsed(json)::Any
    return JSON.parse(JSON.json(json); dicttype = Dict{String, Any})
end

# A canonical case (or the list of the invalid cases), from its file.
function read_case(path::AbstractString)::Any
    return parsed(JSON.parse(read(path, String)))
end

# The valid cases, which every language reads and writes back with the same values.
const VALID_CASES = [
    path for path in sort(readdir(ROUND_TRIP_DIRECTORY; join = true)) if
    endswith(path, ".json") && basename(path) != "invalid.json"
]

# The invalid cases, which every language fails to read with the same message, at the same path.
const INVALID_CASES = read_case(joinpath(ROUND_TRIP_DIRECTORY, "invalid.json"))

# The element type of the buffers of each dtype (except for strings).
const CASE_DTYPES = Dict(
    "float32" => Float32,
    "float64" => Float64,
    "int8" => Int8,
    "int16" => Int16,
    "int32" => Int32,
    "uint8" => UInt8,
    "uint16" => UInt16,
    "uint32" => UInt32,
    "bool" => Bool,
)

# The descriptions and the bytes of the buffers of a canonical case. Each buffer is given by its dtype and its values
# (or its bytes). A vector may also give its length, which is the number of its values unless it is given. A matrix
# gives its rows, its columns and its layout, and its values in that layout.
function case_buffers(entries::AbstractVector)::Tuple{Vector{Any}, Vector{Vector{UInt8}}}
    descriptions = Any[]
    buffers = Vector{UInt8}[]
    for entry in entries
        if haskey(entry, "bytes")
            push!(buffers, UInt8[byte for byte in entry["bytes"]])
        else
            push!(buffers, case_buffer(entry["dtype"], entry["values"]))
        end
        description = Dict{String, Any}("dtype" => entry["dtype"])
        if haskey(entry, "rows")
            for key in ("rows", "columns", "layout")
                description[key] = entry[key]
            end
        else
            description["length"] = get(() -> length(entry["values"]), entry, "length")
        end
        push!(descriptions, description)
    end
    return (descriptions, buffers)
end

# The bytes of a buffer of some dtype, from its values.
function case_buffer(dtype::AbstractString, values::AbstractVector)::Vector{UInt8}
    if dtype == "string"
        return UInt8[byte for text in values for byte in (codeunits(text)..., 0x00)]
    end
    type = CASE_DTYPES[dtype]
    return collect(reinterpret(UInt8, htol.(type[type(value) for value in values])))
end

# The values of a buffer of some dtype, from its bytes.
function case_values(dtype::AbstractString, bytes::AbstractVector{UInt8})::Vector
    if dtype == "string"
        return String[String(part) for part in split(String(copy(bytes)), '\0')[1:(end - 1)]]
    end
    return ltoh.(collect(reinterpret(CASE_DTYPES[dtype], copy(bytes))))
end

# A JSON value with each buffer reference replaced by the dtype and the values of its buffer, with indices 0-based, and
# the values of a matrix as its rows. Wire forms which reference the same values differently (e.g. with another base,
# another layout, or another sharing) resolve the same.
function resolved(json, descriptions::AbstractVector, buffers::AbstractVector)::Any
    if json isa AbstractDict && haskey(json, "\$buffer")
        index = Int(json["\$buffer"]) + 1
        description = descriptions[index]
        dtype = description["dtype"]
        values = case_values(dtype, buffers[index])
        if haskey(description, "rows")
            n_rows = Int(description["rows"])
            n_columns = Int(description["columns"])
            @assert length(values) == n_rows * n_columns
            if description["layout"] == "row_major"
                rows = [values[((row - 1) * n_columns + 1):(row * n_columns)] for row in 1:n_rows]
            else
                rows = [values[row:n_rows:end] for row in 1:n_rows]
            end
            return Dict{String, Any}("dtype" => dtype, "rows" => rows)
        end
        @assert length(values) == description["length"]
        if haskey(json, "base")
            values = values .- json["base"]
        end
        return Dict{String, Any}("dtype" => dtype, "values" => values)
    elseif json isa AbstractDict
        return Dict{String, Any}(key => resolved(item, descriptions, buffers) for (key, item) in json)
    elseif json isa AbstractVector
        return Any[resolved(item, descriptions, buffers) for item in json]
    else
        return json
    end
end

# The message of a case's value and the descriptions of its buffers, with the version of the schema (or another one).
function envelope(value, descriptions::AbstractVector; version = SCHEMA_VERSION)::Dict{String, Any}
    return Dict{String, Any}("version" => version, "buffers" => descriptions, "value" => value)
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

# The name of the type, the message and the buffers of an invalid case. The message holds its base case's value with
# its patches, or its own value, with its own version (if any), unless the case gives the whole message. The buffers are
# its own, or its base case's. The message describes them, unless the case gives its own descriptions.
function invalid_case(case::AbstractDict)::Tuple{String, Any, Vector{Vector{UInt8}}}
    if haskey(case, "base")
        base = read_case(joinpath(ROUND_TRIP_DIRECTORY, case["base"]))
        type_name = base["type"]
        value = base["value"]
        descriptions, buffers = case_buffers(base["buffers"])
    else
        type_name = case["type"]
        value = case["value"]
        descriptions, buffers = case_buffers([])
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
    if haskey(case, "buffers")
        descriptions, buffers = case_buffers(case["buffers"])
    end
    descriptions = get(case, "descriptions", descriptions)
    message = get(case, "message", envelope(value, descriptions; version = get(case, "version", SCHEMA_VERSION)))
    return (type_name, message, buffers)
end

# Send a value through the wire (as JSON text) and back.
function round_trip(type::Type, value)::Any
    text, buffers = to_wire(value)
    return from_wire(type, text, buffers)
end

# The JSON of a message, from its text.
function message_json(text::AbstractString)::Any
    return JSON.parse(text; dicttype = Dict{String, Any})
end

# Test that a module of a schema reads a valid case and writes back the same values.
function test_round_trip(schema::Module, path::AbstractString)::Nothing
    case = read_case(path)
    type = getfield(schema, Symbol(case["type"]))
    descriptions, buffers = case_buffers(case["buffers"])
    written = get(case, "written", case)
    expected = resolved(written["value"], case_buffers(written["buffers"])...)
    message = JSON.json(envelope(case["value"], descriptions; version = schema.SCHEMA_VERSION))
    text, written_buffers = schema.to_wire(schema.from_wire(type, message, buffers))
    json = message_json(text)
    @test json["version"] == schema.SCHEMA_VERSION
    @test resolved(json["value"], json["buffers"], written_buffers) == expected
    if get(case, "is_default", false)
        text, written_buffers = schema.to_wire(type())
        json = message_json(text)
        @test resolved(json["value"], json["buffers"], written_buffers) ==
              resolved(case["value"], descriptions, buffers)
    end
    return nothing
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
        @test configuration.hover_format isa NumberFormat
        @test configuration.hover_format.digits === nothing
        data = PointsGraphData()
        @test data.order == [1, 2]
        @test data.matrix == Float32[1 2.5]
        @test data.labels === nothing
        @test data.marks === nothing
        @test data.hovers === nothing
        @test data.cell_hovers === nothing
        @test data.tree === nothing
        @test data.hover_lines isa Vector{HoverLine}
        @test isempty(data.hover_lines)
        @test data.matrix_hover_lines isa Vector{MatrixHoverLine}
        @test isempty(data.matrix_hover_lines)
    end

    @testset "required fields" begin
        @test_throws UndefKeywordError Size(; width = 1)
        @test Size(; width = 1, height = 2).height == 2
        @test_throws UndefKeywordError NamedPalette()
        @test_throws UndefKeywordError LogFormat()
        @test_throws UndefKeywordError HoverTexts()
    end

    @testset "checked fields" begin
        box = Box(; x0 = 0.5)
        @test box.x0 === 0.5f0
        @test_throws "Box.x1: does not fit in a float32" Box(; x1 = 1e39)
        @test_throws "Box.x1: does not fit in a float32" box.x1 = -1e39
        box.x1 = 2
        @test box.x1 === 2.0f0
        @test_throws "Size.width: does not fit in an int32" Size(; width = 2^31, height = 1)
        size = Size(; width = 1, height = 2)
        @test_throws "Size.height: does not fit in an int32" size.height = -2^31
        size.height = 3
        @test size.height === 3
        configuration = PointsGraphConfiguration()
        @test_throws "PointsGraphConfiguration.width: does not fit in an int32" configuration.width = 2^31
        configuration.width = 7
        @test configuration.width === 7
        configuration.width = nothing
        @test configuration.width === nothing
        data = PointsGraphData()
        @test_throws "PointsGraphData.highlighted: does not fit in an int32" data.highlighted = 2^31
        data.highlighted = 2
        @test data.highlighted === 2
        configuration.title = SubString("Title", 1, 3)
        @test configuration.title === "Tit"
        box.x0 = 1
        @test box.x0 === 1.0f0
        @test_throws FieldError box.x2 = 1
        size.width = 4
        @test size.width === 4
        @test_throws FieldError size.depth = 1
        circle = Circle(; radius = 1)
        circle.radius = 2
        @test circle.radius === 2.0f0
        @test_throws FieldError circle.diameter = 1
        square = Square(; side = 1)
        square.side = 3
        @test square.side === 3.0f0
        square.angle = 45
        @test square.angle === 45.0f0
        @test_throws FieldError square.height = 1
        hover_texts = HoverTexts(; texts = ["a"])
        hover_texts.texts = CategoricalArrays.categorical(["b"])
        @test hover_texts.texts == ["b"]
        @test_throws FieldError hover_texts.title = "T"
        hover_values = HoverValues(; values = [1])
        hover_values.values = ["a"]
        hover_values.title = "T"
        @test hover_values.values == ["a"]
        @test hover_values.title == "T"
        matrix_hover_texts = MatrixHoverTexts(; texts = ["a";;])
        matrix_hover_texts.texts = CategoricalArrays.categorical(["b" "c"])
        @test matrix_hover_texts.texts == ["b" "c"]
        @test_throws FieldError matrix_hover_texts.title = "T"
        matrix_hover_values = MatrixHoverValues(; values = [1;;])
        matrix_hover_values.values = ["a";;]
        matrix_hover_values.title = "T"
        @test matrix_hover_values.values == ["a";;]
        @test matrix_hover_values.title == "T"
        number_format = NumberFormat()
        number_format.digits = 2
        @test number_format.digits === 2
        @test_throws "NumberFormat.digits: does not fit in an int32" number_format.digits = 2^31
        @test_throws FieldError number_format.base = 2
        percent_format = PercentFormat(; digits = 1)
        percent_format.digits = nothing
        @test percent_format.digits === nothing
        @test_throws FieldError percent_format.base = 2
        log_format = LogFormat(; format = NumberFormat())
        log_format.log_base = 2
        @test log_format.log_base === 2.0f0
        @test_throws "LogFormat.log_base: does not fit in a float32" log_format.log_base = 1e39
        point = Point(; x = 1, y = 2)
        point.x = 3
        point.y = 4
        @test point.x === 3.0f0
        @test point.y === 4.0f0
        @test_throws "Point.y: does not fit in a float32" point.y = 1e39
        @test_throws FieldError point.z = 1
        edge = Edge(; source = 1, target = 2)
        edge.source = 3
        edge.target = 4
        @test edge.source === 3
        @test edge.target === 4
        @test_throws "Edge.target: does not fit in an int32" edge.target = 2^31
        @test_throws FieldError edge.weight = 1
        sizes = SizesConfiguration()
        sizes.smallest = 1
        sizes.span = 2
        sizes.title = "S"
        @test sizes.smallest === 1.0f0
        @test sizes.span === 2.0f0
        @test sizes.title == "S"
        @test_throws "SizesConfiguration.span: does not fit in a float32" sizes.span = 1e39
        scatters = ScattersConfiguration()
        scatters.sizes = sizes
        scatters.outline_width = 2
        @test scatters.sizes === sizes
        @test scatters.outline_width === 2.0f0
        @test_throws "ScattersConfiguration.outline_width: does not fit in a float32" scatters.outline_width = 1e39
    end

    @testset "categorical values" begin
        names = CategoricalArrays.categorical(["a", "b", "a"])
        data = PointsGraphData(; names)
        @test data.names isa Vector{String}
        @test data.names == ["a", "b", "a"]
        data = PointsGraphData()
        data.names = names
        @test data.names isa Vector{String}
        @test data.names == ["a", "b", "a"]
        data.names = CategoricalArrays.categorical(Union{Missing, String}["c"])
        @test data.names isa Vector{String}
        @test data.names == ["c"]

        with_missing = CategoricalArrays.categorical(["a", missing])
        @test_throws MethodError PointsGraphData(; names = with_missing)
        @test_throws MethodError data.names = with_missing
        @test_throws MethodError PointsGraphData(; names = CategoricalArrays.categorical([1, 2]))

        labels = PointsGraphData(; labels = with_missing).labels
        @test labels isa Vector{Union{Nothing, String}}
        @test isequal(labels, ["a", nothing])
        data.labels = with_missing
        @test isequal(data.labels, ["a", nothing])
        data.labels = names
        @test data.labels isa Vector{String}
        @test data.labels == ["a", "b", "a"]

        marks = CategoricalArrays.categorical(["a" "b"; "c" "a"])
        @test PointsGraphData(; marks).marks isa Matrix{String}
        data.marks = marks
        @test data.marks isa Matrix{String}
        @test data.marks == ["a" "b"; "c" "a"]
        @test_throws MethodError data.marks = CategoricalArrays.categorical(["a" missing])

        palette = CategoricalPalette(;
            keys = CategoricalArrays.categorical(["x"]),
            colors = CategoricalArrays.categorical(["red"]),
        )
        @test palette.keys isa Vector{String}
        @test palette.colors == ["red"]
        palette.colors = CategoricalArrays.categorical(["blue"])
        @test palette.colors isa Vector{String}
        @test palette.colors == ["blue"]
        palette.keys = CategoricalArrays.categorical(["y"])
        @test palette.keys isa Vector{String}
        @test palette.keys == ["y"]
        @test_throws FieldError palette.names = ["z"]

        continuous = ContinuousPalette(; colors = CategoricalArrays.categorical(["black", "white"]))
        @test continuous.colors isa Vector{String}
        continuous.colors = CategoricalArrays.categorical(["white", "black"])
        @test continuous.colors == ["white", "black"]
        continuous.values = [2, 3]
        @test continuous.values == [2, 3]
        @test_throws FieldError continuous.keys = ["z"]

        title = CategoricalArrays.categorical(["Title"])[1]
        configuration = PointsGraphConfiguration(; title)
        @test configuration.title === "Title"
        configuration.title = CategoricalArrays.categorical(["Other"])[1]
        @test configuration.title === "Other"
        named_palette = NamedPalette(; name = title)
        @test named_palette.name === "Title"
        named_palette.name = CategoricalArrays.categorical(["Viridis"])[1]
        @test named_palette.name === "Viridis"

        hovers = PointsGraphData(; hovers = names).hovers
        @test hovers isa Vector{String}
        @test hovers == ["a", "b", "a"]
        data.cell_hovers = marks
        @test data.cell_hovers isa Matrix{String}
        @test data.cell_hovers == ["a" "b"; "c" "a"]
        @test_throws MethodError data.hovers = with_missing
    end

    @testset "numbers or strings" begin
        data = PointsGraphData(; hovers = [1, 2.5], cell_hovers = ["a" "b"])
        @test data.hovers == [1, 2.5]
        @test data.cell_hovers == ["a" "b"]
        data.hovers = SubString.(["a", "b"], 1, 1)
        @test data.hovers == ["a", "b"]
        data.cell_hovers = Int8[1 2]
        @test data.cell_hovers == [1 2]
        @test_throws MethodError PointsGraphData(; hovers = Any[1, "a"])
        @test_throws MethodError data.hovers = Any[1, "a"]
        @test_throws MethodError data.cell_hovers = Any[1 "a"]
        @test_throws MethodError data.hovers = [true, "a"]
    end

    @testset "abstract types" begin
        @test Square <: Polygon
        @test Polygon <: Shape
        @test Circle <: Shape
        @test PointsGraphData <: AbstractGraphData
        @test PointsGraphConfiguration <: AbstractGraphConfiguration
        @test Failed <: Outcome
        @test HoverTexts <: HoverLine
        @test MatrixHoverValues <: MatrixHoverLine
        @test NumberFormat <: BaseHoverFormat
        @test BaseHoverFormat <: HoverFormat
        @test LogFormat <: HoverFormat
        @test !(LogFormat <: BaseHoverFormat)
    end

    @testset "nested unions" begin
        configuration = PointsGraphConfiguration()
        configuration.hover_format = LogFormat(; format = PercentFormat(; digits = 1))
        @test configuration.hover_format.format isa PercentFormat
        @test configuration.hover_format.format.digits === 1
        @test configuration.hover_format.log_base === 10.0f0
        configuration.hover_format.format = NumberFormat()
        @test configuration.hover_format.format isa NumberFormat
        @test_throws MethodError LogFormat(; format = LogFormat(; format = NumberFormat()))
        @test_throws MethodError configuration.hover_format.format = LogFormat(; format = NumberFormat())
    end

    @testset "graphs" begin
        graph = PointsGraph()
        @test graph isa Graph{PointsGraphData, PointsGraphConfiguration}
        @test graph.data isa PointsGraphData
        @test PointsGraph(; configuration = PointsGraphConfiguration(; title = "T")).configuration.title == "T"
        @test Graph(PointsGraphData(), PointsGraphConfiguration()) isa PointsGraph
    end

    @testset "builders" begin
        configuration = PointsGraphConfiguration(; title = "T")
        built = points_graph(; xs = [1, 2], counts = [3, 4], configuration)
        constructed = PointsGraph(; data = PointsGraphData(; xs = [1, 2], counts = [3, 4]), configuration)
        @test to_wire(built) == to_wire(constructed)
        @test to_wire(points_graph()) == to_wire(PointsGraph())
        @test_throws MethodError points_graph(; ys = [1])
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
        configuration.palette = Dict("B" => "blue", "A" => "red", "C" => "green")
        @test configuration.palette isa CategoricalPalette
        @test configuration.palette.keys == ["A", "B", "C"]
        @test configuration.palette.colors == ["red", "blue", "green"]
        configuration.palette = OrderedDict("B" => "blue", "A" => "red")
        @test configuration.palette.keys == ["B", "A"]
        @test_throws MethodError configuration.palette = Dict(1 => "red")
        @test_throws MethodError configuration.palette = ["A" => "red"]
        @test_throws MethodError configuration.box = (1, 2, 3)
        @test_throws MethodError configuration.shape = "round"
        configuration = PointsGraphConfiguration(; palette = CategoricalArrays.categorical(["Reds"])[1])
        @test configuration.palette isa NamedPalette
        @test configuration.palette.name === "Reds"
        configuration.palette = CategoricalArrays.categorical(["Greens"])[1]
        @test configuration.palette.name === "Greens"
        @test convert(Outcome, CategoricalArrays.categorical(["Oops"])[1]).message === "Oops"
        @test_throws MethodError configuration.shape = CategoricalArrays.categorical(["round"])[1]
        @test_throws MethodError configuration.palette = CategoricalArrays.categorical([1])[1]
    end

    @testset "array shorthands" begin
        @test convert(HoverLine, ["a"]).texts == ["a"]
        @test convert(MatrixHoverLine, ["a" "b"]).texts == ["a" "b"]
        data = PointsGraphData(; hover_lines = [["a", "b"], HoverValues(; values = [1, 2])])
        @test data.hover_lines isa Vector{HoverLine}
        @test data.hover_lines[1] isa HoverTexts
        @test data.hover_lines[1].texts == ["a", "b"]
        @test data.hover_lines[2].values == [1, 2]
        data.hover_lines = [SubString.(["c"], 1, 1)]
        @test data.hover_lines[1].texts == ["c"]
        data.hover_lines = [CategoricalArrays.categorical(["d", "e"])]
        @test data.hover_lines[1].texts isa Vector{String}
        @test data.hover_lines[1].texts == ["d", "e"]
        lines = [HoverTexts(; texts = ["f"])]
        data.hover_lines = lines
        @test data.hover_lines === lines
        data.hover_lines = []
        @test data.hover_lines isa Vector{HoverLine}
        @test isempty(data.hover_lines)
        data.matrix_hover_lines =
            [["a" "b"; "c" "d"], CategoricalArrays.categorical(["e" "f"]), MatrixHoverValues(; values = [1 2])]
        @test data.matrix_hover_lines isa Vector{MatrixHoverLine}
        @test data.matrix_hover_lines[1].texts == ["a" "b"; "c" "d"]
        @test data.matrix_hover_lines[2].texts isa Matrix{String}
        @test data.matrix_hover_lines[2].texts == ["e" "f"]
        @test data.matrix_hover_lines[3] isa MatrixHoverValues
        data = PointsGraphData(; matrix_hover_lines = [["g";;]])
        @test data.matrix_hover_lines[1].texts == ["g";;]
        text, buffers = to_wire(data)
        @test message_json(text)["value"]["matrix_hover_lines"][1]["kind"] == "MatrixHoverTexts"
        @test from_wire(PointsGraphData, text, buffers).matrix_hover_lines[1].texts == ["g";;]
        @test_throws MethodError data.hover_lines = [[1, 2]]
        @test_throws MethodError data.hover_lines = [["a";;]]
        @test_throws MethodError data.hover_lines = ["a"]
        @test_throws MethodError data.hover_lines = 5
        @test_throws MethodError data.matrix_hover_lines = [["a", "b"]]
        @test_throws MethodError PointsGraphData(; hover_lines = [CategoricalArrays.categorical(["a", missing])])
    end

    @testset "tuples" begin
        @test convert(Circle, (2,)).radius == 2
        @test convert(Square, (2, 30)).angle == 30
        @test convert(NamedPalette, ("Reds",)).name == "Reds"
        @test convert(CategoricalPalette, (["A"], ["red"])).colors == ["red"]
        @test convert(ContinuousPalette, ([0], ["red"])).values == [0]
        data = convert(
            PointsGraphData,
            (
                [1.0],
                nothing,
                [3],
                nothing,
                nothing,
                [nothing],
                [1],
                1,
                [1.0;;],
                nothing,
                ["h"],
                nothing,
                [["l"]],
                [],
                nothing,
                nothing,
                [Point(; x = 1, y = 2)],
                nothing,
                nothing,
                [nothing, SolidLine],
                [DashLine],
                [LineData()],
            ),
        )
        @test data.outline_styles isa Vector{Union{Nothing, LineStyle}}
        @test isequal(data.outline_styles, [nothing, SolidLine])
        @test data.order == [1]
        @test data.matrix == [1.0;;]
        @test data.highlighted == 1
        @test data.hovers == ["h"]
        @test data.hover_lines[1].texts == ["l"]
        @test data.matrix_hover_lines isa Vector{MatrixHoverLine}
        @test data.polygon[1].y == 2
        @test data.styles == [DashLine]
        @test data.lines[1].name === nothing
        data = PointsGraphData(; polygon = [(1, 2), Point(; x = 3, y = 4)], edges = [(1, 2)])
        @test data.polygon isa Vector{Point}
        @test data.polygon[1].y == 2
        @test data.polygon[2].x == 3
        @test data.edges[1].target == 2
        data.edges = [(2, 3), Edge(; source = 3, target = 4)]
        @test data.edges isa Vector{Edge}
        @test data.edges[1].source == 2
        @test data.edges[2].source == 3
        points = [Point(; x = 5, y = 6)]
        data.polygon = points
        @test data.polygon === points
        lines = [LineData()]
        data.lines = lines
        @test data.lines === lines
        @test_throws MethodError data.edges = [(1, 2, 3)]
        configuration = convert(
            PointsGraphConfiguration,
            (
                fast,
                Circle(),
                AutomaticColors(),
                Box(),
                Size(; width = 1, height = 1),
                nothing,
                true,
                "T",
                PercentFormat(),
                ScattersConfiguration(),
            ),
        )
        @test configuration.title == "T"
        @test configuration.borders.sizes.smallest == 6
        @test configuration.hover_format isa PercentFormat
        @test convert(HoverTexts, (["t"],)).texts == ["t"]
        @test convert(HoverValues, ([1], "v")).title == "v"
        @test convert(MatrixHoverTexts, (["t";;],)).texts == ["t";;]
        @test convert(MatrixHoverValues, ([1;;], "v")).title == "v"
        @test convert(NumberFormat, (2,)).digits == 2
        @test convert(PercentFormat, (nothing,)).digits === nothing
        @test convert(LogFormat, (NumberFormat(), 2)).log_base == 2
        placement = convert(Placement, ([1], nothing, Box(), slow, [1.0], complete))
        @test placement.status == complete
        @test convert(Drawn, (placement,)).placement === placement
        @test convert(Failed, ("oops",)).message == "oops"
        @test convert(Point, (1, 2)).y == 2
        @test convert(Edge, (1, 2)).target == 2
        line = convert(LineData, ([1], "L", BoxDistribution, [ViolinDistribution], DashLine))
        @test line.distributions == [ViolinDistribution]
        @test line.style == DashLine
        @test convert(SizesConfiguration, (1, 2, "S")).title == "S"
        @test convert(ScattersConfiguration, (SizesConfiguration(), 2)).outline_width == 2
    end

    @testset "outputs" begin
        placement =
            Placement(; order = [1], tree = nothing, bounds = Box(), mode = slow, scales = [1.0], status = complete)
        placement.status = partial
        @test placement.status == partial
        placement.order = [2]
        @test placement.order == Int32[2]
        placement.scales = [2]
        @test placement.scales == Float64[2]
        @test_throws UndefKeywordError Placement(; order = [1])
        @test convert(Outcome, "oops") isa Failed
    end

    @testset "completion" begin
        global completed_graph::PointsGraph = PointsGraph()
        @test completions("completed_graph.configuration.") == sorted_field_names(PointsGraphConfiguration)
        @test completions("completed_graph.configuration.box.") == ["x0", "x1"]
        @test isempty(completions("completed_graph.configuration.palette."))
        @test completions("PointsGraphConfiguration(; pa") == ["palette="]
    end

    @testset "real completion" begin
        global real_completed_graph::RealSchema.SomeGraphsSchema.PointsGraph = RealSchema.SomeGraphsSchema.PointsGraph()
        @test completions("real_completed_graph.configuration.") ==
              sorted_field_names(RealSchema.SomeGraphsSchema.PointsGraphConfiguration)
        @test completions("real_completed_graph.configuration.points.colors.") ==
              sorted_field_names(RealSchema.SomeGraphsSchema.ColorsConfiguration)
        @test isempty(completions("real_completed_graph.configuration.points.colors.palette."))
        @test completions("RealSchema.SomeGraphsSchema.PointsGraphConfiguration(; same") == ["same_scale="]
    end

    @testset "real docs" begin
        definition = JSON.parsefile(REAL_SCHEMA_FILE)["\$defs"]["MarginsConfiguration"]
        binding = Base.Docs.Binding(RealSchema.SomeGraphsSchema, :MarginsConfiguration)
        struct_text = words(string(Base.Docs.doc(binding)))
        @test occursin(words(definition["description"]), struct_text)
        for (name, property) in definition["properties"]
            @test occursin(words("`$(name)`: $(property["description"])"), struct_text)
            @test strip(string(REPL.fielddoc(binding, Symbol(name)))) == property["description"]
        end
    end

    @testset "wire" begin
        @testset "tree" begin
            hclust = Clustering.hclust([0.0 1.0 4.0; 1.0 0.0 2.0; 4.0 2.0 0.0]; linkage = :average)
            data = PointsGraphData(; tree = hclust)
            text, _ = to_wire(data)
            tree = message_json(text)["value"]["tree"]
            @test length(tree["lefts"]) == 2
            @test tree["sizes"] == [2, 3]
            @test tree["linkage"] == "average"
            back = round_trip(PointsGraphData, data).tree
            @test back.merges == hclust.merges
            @test back.heights == hclust.heights
            @test back.order == hclust.order
            @test back.linkage == hclust.linkage
        end

        # The text is what JSON.jl writes, for a string which needs escaping and numbers which aren't round.
        @testset "text" begin
            for schema in (SomeGraphsSchemaHarness.SomeGraphsSchema, RealSchema.SomeGraphsSchema)
                title = "\"quoted\" back\\slash new\nline tab\t control\x01 accented\xc3\xa9"
                value = schema.SizesConfiguration(; smallest = 0.1f0, span = 123456.78f0, title)
                text, buffers = schema.to_wire(value)
                writer = schema.WireWriter()
                message = Dict{String, Any}(
                    "version" => schema.SCHEMA_VERSION,
                    "buffers" => writer.descriptions,
                    "value" => schema.write_struct(value, writer, "value"),
                )
                @test message_json(text) == message_json(JSON.json(message))
                back = schema.from_wire(schema.SizesConfiguration, text, buffers)
                @test back.title == title
                @test back.smallest == 0.1f0
                @test back.span == 123456.78f0
            end
            @test_throws MethodError SomeGraphsSchemaHarness.SomeGraphsSchema.write_json_value(IOBuffer(), 1 + 2im)
        end

        @testset "failures to write" begin
            @test_throws "value.x0: is not finite: NaN" to_wire(Box(; x0 = NaN))
            @test_throws "value.order[1]: is not a (1-based) index: 0" to_wire(PointsGraphData(; order = [0]))
            @test_throws "value.order[1]: is not a (1-based) index: 0" to_wire(
                Placement(;
                    order = [0],
                    tree = nothing,
                    bounds = Box(),
                    mode = slow,
                    scales = [1.0],
                    status = complete,
                ),
            )
            @test_throws "value.tree: expected merge 1 to join two earlier nodes which no other merge joins" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 -1], [1.0], [1, 2], :ward)),
            )
            @test_throws "value.tree: expected merge 1 to join two earlier nodes which no other merge joins" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 0], [1.0], [1, 2], :ward)),
            )
            @test_throws "value.tree.order: expected a permutation of the leaves" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 -2], [1.0], [1, 1], :ward)),
            )
            message = "value.tree.order: expected the left-first order of the merges, with leaf 1 at position 1"
            @test_throws message to_wire(PointsGraphData(; tree = Clustering.Hclust([-1 -2], [1.0], [2, 1], :ward)))
            @test_throws "value.tree.heights[1]: is not finite: NaN" to_wire(
                PointsGraphData(; tree = Clustering.Hclust([-1 -2], [NaN], [1, 2], :ward)),
            )
        end

        @testset "failures to write buffers" begin
            @test_throws "value.counts[2]: does not fit in an int32" to_wire(
                PointsGraphData(; counts = Int128[1, 2 ^ 40]),
            )
            @test_throws "value.order[1]: does not fit in an int32" to_wire(PointsGraphData(; order = Int128[2 ^ 40]))
            @test_throws "value.xs[1]: does not fit in a float32" to_wire(PointsGraphData(; xs = BigFloat[1e39]))
            @test_throws "value.names[1]: contains a NUL" to_wire(PointsGraphData(; names = ["a\0b"]))
            @test_throws "value.names[1]: is not UTF-8" to_wire(PointsGraphData(; names = [String([0xff])]))
        end

        @testset "failures to write empty arrays" begin
            @test_throws "value.xs: is empty" to_wire(PointsGraphData(; xs = Float32[]))
            @test_throws "value.matrix: is empty" to_wire(PointsGraphData(; matrix = zeros(Float32, 0, 3)))
            @test_throws "value.labels: is empty" to_wire(PointsGraphData(; labels = Union{Nothing, String}[]))
        end

        @testset "failures to write matrices" begin
            @test_throws "value.matrix[2, 2]: does not fit in a float32" to_wire(
                PointsGraphData(; matrix = BigFloat[1 2; 3 1e39]),
            )
            @test_throws "value.matrix[2, 1]: does not fit in a float32" to_wire(
                PointsGraphData(; matrix = transpose(BigFloat[1 1e39; 3 4])),
            )
            @test_throws "value.marks[1, 2]: contains a NUL" to_wire(PointsGraphData(; marks = ["a" "b\0"]))
            @test_throws "value.marks[1, 2]: contains a NUL" to_wire(
                PointsGraphData(; marks = PermutedDimsArray(["a" "c"; "b\0" "d"], (2, 1))),
            )
        end

        @testset "failures to write non-finite numbers" begin
            @test_throws "value.x0: is not finite: Inf" to_wire(Box(; x0 = Inf))
            @test_throws "value.xs[2]: is not finite: NaN" to_wire(PointsGraphData(; xs = Float32[1, NaN32]))
            @test_throws "value.xs[1]: is not finite: -Inf" to_wire(PointsGraphData(; xs = [-Inf, 1.0]))
            @test_throws "value.xs[2]: is not finite: Inf" to_wire(PointsGraphData(; xs = Real[1, Inf]))
            @test_throws "value.matrix[2, 1]: is not finite: Inf" to_wire(
                PointsGraphData(; matrix = Float32[1 2; Inf32 4]),
            )
            @test_throws "value.matrix[2, 1]: is not finite: NaN" to_wire(
                PointsGraphData(; matrix = transpose(Float64[1 NaN; 3 4])),
            )
            @test_throws "value.matrix[1, 2]: is not finite: -Inf" to_wire(
                PointsGraphData(; matrix = SparseArrays.sparse([0.0 -Inf; 1.0 0.0])),
            )
            @test_throws "value.matrix[2, 1]: is not finite: -Inf" to_wire(
                PointsGraphData(; matrix = transpose(SparseArrays.sparse([0.0 -Inf; 1.0 0.0]))),
            )
        end

        @testset "buffer dtypes" begin
            text, buffers = to_wire(
                PointsGraphData(;
                    xs = Real[1, 2.5],
                    sizes = [true],
                    counts = Int128[3],
                    mask = BitVector([true, false]),
                    order = UInt8[2, 1],
                ),
            )
            json = message_json(text)
            description = name -> json["buffers"][json["value"][name]["\$buffer"] + 1]
            dtypes = Dict(name => description(name)["dtype"] for name in ("xs", "sizes", "counts", "mask", "order"))
            @test dtypes == Dict(
                "xs" => "float32",
                "sizes" => "float32",
                "counts" => "int32",
                "mask" => "bool",
                "order" => "uint8",
            )
            order_index = json["value"]["order"]["\$buffer"]
            @test json["value"]["order"]["base"] == 1
            @test buffers[order_index + 1] == UInt8[2, 1]
            data = from_wire(PointsGraphData, text, buffers)
            @test data.xs == Float32[1, 2.5]
            @test data.mask == [true, false]
            @test data.order isa Vector{UInt8}
            @test data.order == [2, 1]
            json["value"]["order"] = Dict("\$buffer" => order_index)
            @test from_wire(PointsGraphData, JSON.json(json), buffers).order == [3, 2]
            buffers[order_index + 1] = UInt8[255]
            description("order")["length"] = 1
            order = from_wire(PointsGraphData, JSON.json(json), buffers).order
            @test order isa Vector{UInt16}
            @test order == [256]
        end

        @testset "64-bit integer arrays" begin
            data = PointsGraphData(;
                xs = [-(2^53), 2^53],
                sizes = UInt64[2 ^ 53],
                counts = Int64[typemin(Int32), typemax(Int32)],
                order = [typemax(Int32), 1],
                matrix = [1 2^53; 3 4],
            )
            @test data.xs isa Vector{Float64}
            @test data.sizes isa Vector{Float64}
            @test data.counts isa Vector{Int32}
            @test data.order isa Vector{Int32}
            @test data.matrix isa Matrix{Float64}
            data.hovers = [1, 2]
            @test data.hovers isa Vector{Int32}
            data.hovers = [1, 2^31]
            @test data.hovers isa Vector{Float64}
            data.hovers = nothing
            @test data.hovers === nothing
            data.cell_hovers = [1 2]
            @test data.cell_hovers isa Matrix{Int32}
            data.cell_hovers = nothing
            @test data.cell_hovers === nothing
            line = LineData()
            line.ys = [1, 2]
            @test line.ys isa Vector{Int32}
            line.style = DashLine
            @test line.style == DashLine
            text, buffers = to_wire(data)
            json = message_json(text)
            description = name -> json["buffers"][json["value"][name]["\$buffer"] + 1]
            dtypes = Dict(name => description(name)["dtype"] for name in ("xs", "sizes", "counts", "order", "matrix"))
            @test dtypes == Dict(
                "xs" => "float64",
                "sizes" => "float64",
                "counts" => "int32",
                "order" => "int32",
                "matrix" => "float64",
            )
            back = from_wire(PointsGraphData, text, buffers)
            @test back.xs == Float64[-(2 ^ 53), 2 ^ 53]
            @test back.sizes == Float64[2 ^ 53]
            @test back.counts == Int32[typemin(Int32), typemax(Int32)]
            @test back.order == [typemax(Int32), 1]
            @test back.matrix == Float64[1 2^53; 3 4]
            @test_throws "PointsGraphData.xs[2]: does not fit exactly in a float64" PointsGraphData(;
                xs = [1, 2^53 + 1],
            )
            @test_throws "PointsGraphData.xs[1]: does not fit exactly in a float64" data.xs = [-(2^53) - 1]
            @test_throws "PointsGraphData.sizes[1]: does not fit exactly in a float64" data.sizes = UInt64[2 ^ 53 + 1]
            @test_throws "PointsGraphData.matrix[1, 2]: does not fit exactly in a float64" data.matrix = [1 2^53 + 1]
            @test_throws "PointsGraphData.hovers[1]: does not fit exactly in a float64" data.hovers = [2^53 + 1]
            @test_throws "PointsGraphData.counts[1]: does not fit in an int32" data.counts = [typemin(Int32) - 1]
            @test_throws "PointsGraphData.counts[1]: does not fit in an int32" data.counts = UInt64[2 ^ 31]
            @test_throws "PointsGraphData.order[1]: does not fit in an int32" data.order = [2^31]
            # A 64-bit integer array which only gets into a field around its conversion, which `to_wire` still catches.
            setfield!(data, :xs, [1, 2])
            @test_throws "value.xs: has 64-bit integers, which its field converts when it is set" to_wire(data)
        end

        @testset "inline arrays" begin
            text, _ = to_wire(PointsGraphData())
            json = message_json(text)
            json["buffers"] = []
            json["value"]["xs"] = [1, 2.5]
            json["value"]["counts"] = [3]
            json["value"]["order"] = [1, 0]
            json["value"]["matrix"] = [[1, 2], [3, 4], [5, 6]]
            data = from_wire(PointsGraphData, JSON.json(json))
            @test data.xs isa Vector{Float32}
            @test data.xs == [1, 2.5]
            @test data.counts isa Vector{Int32}
            @test data.order == [2, 1]
            @test data.matrix isa Matrix{Int32}
            @test data.matrix == [1 2; 3 4; 5 6]
            json["value"]["xs"] = [1, 2]
            json["value"]["matrix"] = [[1, 2.5]]
            data = from_wire(PointsGraphData, JSON.json(json))
            @test data.xs isa Vector{Int32}
            @test data.xs == [1, 2]
            @test data.matrix isa Matrix{Float32}
            @test data.matrix == [1 2.5]
            reader = SomeGraphsSchemaHarness.SomeGraphsSchema.WireReader(Vector{UInt8}[], Any[], "x")
            integers =
                SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable_matrix(Any[Any[1, 2]], reader, "x", :integer)
            @test integers isa Matrix{Int32}
            @test integers == [1 2]
            booleans = SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable_matrix(
                Any[Any[true], Any[false]],
                reader,
                "x",
                :boolean,
            )
            @test booleans isa Matrix{Bool}
            @test booleans == [true; false;;]
            @test_throws "x: expected an array" SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable_matrix(
                5,
                reader,
                "x",
                :number,
            )
        end

        @testset "shared buffers" begin
            xs = Float64[0.5, 2]
            counts = Int32[2, 1]
            text, buffers = to_wire(PointsGraphData(; xs, sizes = xs, counts, order = counts))
            json = message_json(text)
            @test length(buffers) == 3  # And the default matrix.
            @test json["value"]["sizes"] == json["value"]["xs"]
            @test json["value"]["order"] == Dict("\$buffer" => json["value"]["counts"]["\$buffer"], "base" => 1)
            data = from_wire(PointsGraphData, text, buffers)
            @test data.sizes === data.xs
            @test data.order === data.counts
            json["value"]["order"] = Dict("\$buffer" => json["value"]["counts"]["\$buffer"])
            data = from_wire(PointsGraphData, JSON.json(json), buffers)
            @test data.order == [3, 2]
            @test data.order !== data.counts
            values = Integer[1, 2]
            text, _ = to_wire(PointsGraphData(; xs = values, counts = values))
            json = message_json(text)
            @test json["value"]["xs"] != json["value"]["counts"]
        end

        @testset "matrices" begin
            by_columns = Float64[1 2 3; 4 5 6]
            by_rows = Float64[1 4; 2 5; 3 6]
            for (matrix, parent, layout) in (
                (by_columns, by_columns, "column_major"),
                (transpose(by_rows), by_rows, "row_major"),
                (adjoint(by_rows), by_rows, "row_major"),
                (PermutedDimsArray(by_rows, (2, 1)), by_rows, "row_major"),
                (PermutedDimsArray(by_columns, (1, 2)), by_columns, "column_major"),
                (transpose(PermutedDimsArray(by_columns, (2, 1))), by_columns, "column_major"),
                (NamedArray(by_columns), by_columns, "column_major"),
                (NamedArray(transpose(by_rows)), by_rows, "row_major"),
                (transpose(NamedArray(by_rows)), by_rows, "row_major"),
                (SparseArrays.ReadOnly(by_columns), by_columns, "column_major"),
                (SparseArrays.ReadOnly(transpose(by_rows)), by_rows, "row_major"),
                (view(Float64[1 2 3 0; 4 5 6 0], :, 1:3), by_columns, "column_major"),
                (transpose(SparseArrays.sparse(by_rows)), by_rows, "row_major"),
            )
                text, buffers = to_wire(PointsGraphData(; matrix))
                json = message_json(text)
                index = json["value"]["matrix"]["\$buffer"]
                description = Dict("dtype" => "float64", "rows" => 2, "columns" => 3, "layout" => layout)
                @test json["buffers"][index + 1] == description
                @test buffers[index + 1] == collect(reinterpret(UInt8, vec(parent)))
                data = from_wire(PointsGraphData, text, buffers)
                @test data.matrix == by_columns
                @test data.matrix isa (layout == "row_major" ? PermutedDimsArray : Matrix{Float64})
            end
            text, buffers = to_wire(PointsGraphData(; marks = PermutedDimsArray(["a" "c"; "b" "d"], (2, 1))))
            marks = from_wire(PointsGraphData, text, buffers).marks
            @test marks == ["a" "b"; "c" "d"]
            @test marks isa PermutedDimsArray{String}
        end

        @testset "numbers or strings" begin
            by_rows = Float32[1 3; 2 4]
            for (hovers, cell_hovers, hovers_dtype, cell_hovers_dtype, layout) in (
                (Float64[1.5, 2], ["a" "b"; "c" "d"], "float64", "string", "column_major"),
                (["a", "b"], transpose(by_rows), "string", "float32", "row_major"),
                (Real[1, 2.5], PermutedDimsArray(["a" "c"; "b" "d"], (2, 1)), "float32", "string", "row_major"),
                (
                    CategoricalArrays.categorical(["a", "b"]),
                    CategoricalArrays.categorical(["a" "b"; "c" "d"]),
                    "string",
                    "string",
                    "column_major",
                ),
            )
                data = PointsGraphData(; hovers, cell_hovers)
                text, buffers = to_wire(data)
                json = message_json(text)
                description = name -> json["buffers"][json["value"][name]["\$buffer"] + 1]
                @test description("hovers")["dtype"] == hovers_dtype
                @test description("cell_hovers")["dtype"] == cell_hovers_dtype
                @test description("cell_hovers")["layout"] == layout
                back = from_wire(PointsGraphData, text, buffers)
                @test back.hovers == data.hovers
                @test back.cell_hovers == data.cell_hovers
                @test eltype(back.hovers) == (hovers_dtype == "string" ? String : CASE_DTYPES[hovers_dtype])
            end
            text, buffers = to_wire(PointsGraphData(; cell_hovers = transpose(by_rows)))
            json = message_json(text)
            @test buffers[json["value"]["cell_hovers"]["\$buffer"] + 1] == collect(reinterpret(UInt8, vec(by_rows)))
            @test_throws "value.hovers[2]: is not finite: NaN" to_wire(PointsGraphData(; hovers = [1.0, NaN]))
            @test_throws "value.cell_hovers[1, 2]: is not finite: Inf" to_wire(
                PointsGraphData(; cell_hovers = transpose(Float32[1 2; Inf32 4])),
            )
            @test_throws "value.hovers: is empty" to_wire(PointsGraphData(; hovers = String[]))
            @test_throws "value.hovers[1]: contains a NUL" to_wire(PointsGraphData(; hovers = ["a\0"]))

            text, buffers = to_wire(PointsGraphData())
            json = message_json(text)
            for (hovers, cell_hovers, hovers_type, cell_hovers_type) in (
                ([1, 2.5], [["a", "b"]], Vector{Float32}, Matrix{String}),
                (["a"], [[1], [2.5]], Vector{String}, Matrix{Float32}),
            )
                json["value"]["hovers"] = hovers
                json["value"]["cell_hovers"] = cell_hovers
                data = from_wire(PointsGraphData, JSON.json(json), buffers)
                @test data.hovers isa hovers_type
                @test data.hovers == hovers
                @test data.cell_hovers isa cell_hovers_type
                @test data.cell_hovers == permutedims(reduce(hcat, cell_hovers))
            end
            reader = SomeGraphsSchemaHarness.SomeGraphsSchema.WireReader(Vector{UInt8}[], Any[], "x")
            @test_throws "x: expected an array" SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable(
                5,
                reader,
                "x",
                :number_or_string,
            )
            @test_throws "x: is empty" SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable(
                Any[],
                reader,
                "x",
                :number_or_string,
            )
            @test_throws "x: expected an array" SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable_matrix(
                5,
                reader,
                "x",
                :number_or_string,
            )
            @test_throws "x[1]: is empty" SomeGraphsSchemaHarness.SomeGraphsSchema.read_bufferable_matrix(
                Any[Any[]],
                reader,
                "x",
                :number_or_string,
            )
        end

        @testset "failures to read" begin
            for (version, text) in ((2, "2"), (nothing, "null"), ([], "an array"), (Dict(), "an object"))
                wire_message = JSON.json(envelope(Dict{String, Any}(), []; version))
                error_message = "value: has the schema version $(text), not $(repr(SCHEMA_VERSION))"
                @test_throws error_message from_wire(Box, wire_message)
            end
            for description in (5, Dict("dtype" => "int32", "rows" => 2^62, "columns" => 4, "layout" => "row_major"))
                wire_message = JSON.json(envelope(Dict{String, Any}(), [description]))
                error_message =
                    "value: the buffer 0 isn't described as " * "{dtype, length} or {dtype, rows, columns, layout}"
                @test_throws error_message from_wire(Box, wire_message, [UInt8[]])
            end
            graph = PointsGraph(;
                data = PointsGraphData(; hover_lines = [["a"]], matrix_hover_lines = [["b";;]]),
                configuration = PointsGraphConfiguration(; hover_format = PercentFormat()),
            )
            text, buffers = to_wire(graph)
            @test from_wire(PointsGraph, text, buffers).configuration.hover_format isa PercentFormat
            for (keys, union_name) in (
                (("data", "hover_lines", 1), "HoverLine"),
                (("data", "matrix_hover_lines", 1), "MatrixHoverLine"),
                (("configuration", "hover_format"), "HoverFormat"),
            )
                json = message_json(text)
                container = json["value"]
                for key in keys
                    container = container[key]
                end
                container["kind"] = "Box"
                path = julia_path([key isa Integer ? key - 1 : key for key in keys])
                error_message = "$(path).kind: is not a kind of $(union_name): \"Box\""
                @test_throws error_message from_wire(PointsGraph, JSON.json(json), buffers)
            end
            @test_throws "x: does not fit in an int64" SomeGraphsSchemaHarness.SomeGraphsSchema.read_integer(
                big(2)^70,
                "x",
            )
            @test SomeGraphsSchemaHarness.SomeGraphsSchema.read_number(big(2)^70, "x") == 2.0^70
            @test SomeGraphsSchemaHarness.SomeGraphsSchema.read_field_index(3, "x") === 4
        end
    end

    @testset "driver" begin
        schema = SomeGraphsSchemaHarness.SomeGraphsSchema
        no_driver = "no driver is set to make the call some_call of the SomeGraphs page (using SomeGraphs)"
        @test_throws no_driver schema.call_driver("some_call", Any[])
        calls = Tuple{String, Vector{Any}}[]
        @test set_driver((call_name, call_arguments) -> (push!(calls, (call_name, call_arguments)); "reply")) ===
              nothing
        try
            @test schema.call_driver("some_call", Any[1, "two"]) == "reply"
            @test calls == [("some_call", Any[1, "two"])]
        finally
            set_driver(nothing)
        end
        @test_throws no_driver schema.call_driver("some_call", Any[])
    end

    # Each front checks its arguments, applies its literal defaults, and calls its body (which the harness records) with
    # all of them, and with a computed default only when it is given.
    @testset "functions" begin
        calls = SomeGraphsSchemaHarness.BODY_CALLS
        results = SomeGraphsSchemaHarness.BODY_RESULTS
        point = Point(; x = 0, y = 0)
        empty!(calls)

        @testset "visits" begin
            visitor = (_) -> nothing
            @test visit_data_sinks(visitor, point) === nothing
            @test visit_configuration_sinks(visitor, [point]) === nothing
            graph = PointsGraph()
            @test visit_graph_parts(visitor, graph) === nothing
            @test calls == [
                (:visit_data_sinks_body, (visitor, point), NamedTuple()),
                (:visit_configuration_sinks_body, (visitor, [point]), NamedTuple()),
                (:visit_graph_parts_body, (visitor, graph), NamedTuple()),
            ]
            @test_throws MethodError visit_data_sinks(1, point)
            empty!(calls)
        end

        @testset "defaults" begin
            @test put_values!(point, [1, 2]) === nothing
            @test put_values!(point, ["a"]; title = "T", hover_title = nothing, point = (1.5, 2.5)) === nothing
            (first_name, first_arguments, first_keywords), (_, second_arguments, second_keywords) = calls
            @test first_name === :put_values_body!
            @test first_arguments[1] === point
            @test first_arguments[2] == Int32[1, 2]
            @test first_keywords == (;
                title = nothing,
                mode = slow,
                size = 1.5f0,
                count = 2,
                name = "values",
                is_shown = false,
                point = nothing,
                hover_format = nothing,
            )
            @test second_arguments[2] == ["a"]
            @test second_keywords.title == "T"
            @test second_keywords.hover_title === nothing
            @test second_keywords.point isa Point
            @test (second_keywords.point.x, second_keywords.point.y) == (1.5f0, 2.5f0)
            empty!(calls)
            # A vector takes what its field takes, so a categorical vector of strings becomes its strings.
            @test put_values!(point, CategoricalArrays.categorical(["a", "b"])) === nothing
            @test only(calls)[2][2] isa Vector{String}
            @test only(calls)[2][2] == ["a", "b"]
            empty!(calls)
        end

        @testset "arrays and matrices" begin
            @test put_matrix!(point, [1 2; 3 4]) === nothing
            @test put_matrix!(point, fill("a", 1, 1), fill("b", 1, 1)) === nothing
            @test put_lists!(point, ["a"], [true], [0], fill(1.5, 1, 1); style = SolidLine) === nothing
            @test put_tree!(point, nothing) === nothing
            (_, first, _), (_, second, _), (_, lists, lists_keywords), (_, tree, _) = calls
            @test first[2] == Int32[1 2; 3 4]
            @test first[3] === nothing
            @test second[3] == fill("b", 1, 1)
            @test collect(lists[2:end]) == [["a"], [true], Int32[0], fill(1.5, 1, 1)]
            @test lists_keywords == (; style = SolidLine)
            @test tree == (point, nothing)
            empty!(calls)
        end

        @testset "keywords and results" begin
            @test copy_point!(; destination = point, source = (1, 2)) === nothing
            _, arguments, keywords = only(calls)
            @test arguments == ()
            @test keywords.destination === point
            @test (keywords.source.x, keywords.source.y) == (1.0f0, 2.0f0)
            @test keywords.line === nothing
            @test get_names(point) === nothing
            results[:get_pair_body] = (; first = "a", second = [1, 2])
            results[:scaled_body] = 3.0
            try
                @test get_pair(point) == (; first = "a", second = [1, 2])
                @test scaled(1) == 3.0
                @test calls[end] == (:scaled_body, (1.0f0, 2.0f0), NamedTuple())
                @test scaled(1; offset = 4) == 3.0
                @test calls[end] == (:scaled_body, (1.0f0, 2.0f0), (; offset = 4.0f0))
            finally
                empty!(results)
            end
            empty!(calls)
        end

        @testset "refusals" begin
            @test_throws TypeError put_values!(point, [1]; title = 1)
            @test_throws TypeError put_values!(point, [1]; count = 1.5)
            @test_throws TypeError put_values!(point, [1]; mode = "fast")
            @test_throws MethodError put_values!(point, [1]; hover_title = 1)
            @test_throws MethodError put_values!(point, 1)
            @test_throws MethodError put_lists!(point, [1], [true], [0], fill(1.5, 1, 1); style = SolidLine)
            @test_throws "put_values!: unsupported keyword argument other" put_values!(point, [1]; other = 1)
            @test_throws "put_values!.count: does not fit in an int32" put_values!(point, [1]; count = 2^40)
            @test_throws MethodError put_values!(point, [1]; point = "here")
            @test_throws MethodError put_tree!(point, 1)
            @test_throws MethodError scaled("1")
            @test_throws "scaled.offset: does not fit in a float32" scaled(1; offset = 1e300)
            @test_throws "scaled: unsupported keyword argument other" scaled(1; other = 1)
            @test isempty(calls)
        end
    end

    @testset "page messages" begin
        schema = SomeGraphsSchemaHarness.SomeGraphsSchema
        data = PointsGraphData(; xs = Float64[1, 2])
        text = schema.page_message(data, "data")
        message = message_json(text)
        @test sort!(collect(keys(message))) == ["buffers", "message"]
        _, buffers = to_wire(data; name = "data")
        @test [Base64.base64decode(buffer) for buffer in message["buffers"]] == buffers
        @test schema.page_message_value(text, PointsGraphData, "data").xs == [1, 2]
        sizes = SizesConfiguration(; title = "a <b>")
        sizes_text = schema.page_message(sizes, "sizes")
        @test !occursin("<", sizes_text)
        @test schema.page_message_value(sizes_text, SizesConfiguration, "sizes").title == "a <b>"
        for text in (
            nothing,
            "[]",
            "{\"message\": {}}",
            "{\"message\": {}, \"buffers\": {}}",
            "{\"message\": {}, \"buffers\": [1]}",
            "{\"message\": {}, \"buffers\": [], \"other\": 1}",
        )
            error_message = "sizes: expected the text of {\"message\": ..., \"buffers\": [<base64>, ...]}"
            @test_throws error_message schema.page_message_value(text, SizesConfiguration, "sizes")
        end
        @test_throws "sizes: expected {version, buffers, value}" schema.page_message_value(
            "{\"message\": [], \"buffers\": []}",
            SizesConfiguration,
            "sizes",
        )
    end

    @testset "compiling" begin
        @testset "concrete scalar fields" begin
            for name in names(SomeGraphsSchemaHarness.SomeGraphsSchema)
                type = getfield(SomeGraphsSchemaHarness.SomeGraphsSchema, name)
                if type isa DataType &&
                   isstructtype(type) &&
                   parentmodule(type) === SomeGraphsSchemaHarness.SomeGraphsSchema
                    for field_type in fieldtypes(type)
                        value_type = Base.typesplit(field_type, Nothing)
                        if value_type <: Union{Number, AbstractString}
                            @test isconcretetype(value_type)
                        end
                    end
                end
            end
        end

        @testset "precompile_wire" begin
            @test precompile_wire(PointsGraph(), PointsGraphData(; xs = Float64[1])) === nothing
        end

        @testset "no runtime dispatch" begin
            graph = PointsGraph()
            JET.@test_opt target_modules = (SomeGraphsSchemaHarness.SomeGraphsSchema,) to_wire(graph)
            text, buffers = to_wire(graph)
            JET.@test_opt target_modules = (SomeGraphsSchemaHarness.SomeGraphsSchema,) from_wire(
                PointsGraph,
                text,
                buffers,
            )
        end
    end

    @testset "workloads" begin
        @testset "run_workload" begin
            @test SomeGraphsSchemaHarness.SomeGraphsSchema.Workloads.run_workload() === nothing
        end

        @testset "compiles" begin
            test_compiles("HoverValues", KNOWN_COMPILE_GAPS)
        end
    end

    @testset "round trip" begin
        for path in VALID_CASES
            @testset "$(basename(path))" begin
                test_round_trip(SomeGraphsSchemaHarness.SomeGraphsSchema, path)
            end
        end
    end

    @testset "real round trip" begin
        for path in sort(readdir(REAL_ROUND_TRIP_DIRECTORY; join = true))
            @testset "$(basename(path))" begin
                test_round_trip(RealSchema.SomeGraphsSchema, path)
            end
        end
    end

    @testset "invalid" begin
        for case in INVALID_CASES
            @testset "$(case["name"])" begin
                type_name, wire_message, buffers = invalid_case(case)
                type = getfield(SomeGraphsSchemaHarness.SomeGraphsSchema, Symbol(type_name))
                message =
                    replace(case["error"]["message"], r"\{(\d+)\}" => text -> string(parse(Int, text[2:(end - 1)]) + 1))
                exception = try
                    from_wire(type, JSON.json(wire_message), buffers)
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
