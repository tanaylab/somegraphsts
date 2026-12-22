# Tests of the module of the real schema. The generated code is tested in depth on the golden module of the fixture
# schema (see scripts/test/julia).
import JSON
using SomeGraphsSchemaHarness
using Test

include(joinpath(@__DIR__, "..", "..", "scripts", "test", "julia", "compile_test.jl"))

# The cases of the workload which still compile (see `test_compiles`).
const KNOWN_COMPILE_GAPS = Set{String}()

# The views file of the real schema.
const VIEWS_FILE = joinpath(@__DIR__, "..", "..", "schema", "somegraphs.views.json")

# The object a dotted path of a view leads to, from an object (a graph, or a part).
function at_path(object::Any, path::AbstractString)::Any
    for name in split(path, ".")
        object = getproperty(object, Symbol(name))
    end
    return object
end

# The exported function of the module with a name.
function exported_function(name::AbstractString)::Function
    @test Base.isexported(SomeGraphsSchemaHarness.SomeGraphsSchema, Symbol(name))
    return getfield(SomeGraphsSchemaHarness.SomeGraphsSchema, Symbol(name))::Function
end

# Test the functions of a view of a graph kind, as the views file describes it, on a new graph.
function test_view(graph_name::AbstractString, name::AbstractString, view::AbstractDict)::Nothing
    graph = getfield(SomeGraphsSchemaHarness.SomeGraphsSchema, Symbol(graph_name))()
    kind = view["view"]
    if kind == "entities"
        @test exported_function("$(name)_entities")(graph) === at_path(graph, view["entities"])
    elseif kind == "arrangement"
        @test exported_function(name)(graph) === at_path(graph, view["arrangement"])
    elseif kind == "side"
        side = exported_function(name)(graph)
        @test side_data(side) === at_path(graph, view["data"])
        @test side_configuration(side) === at_path(graph, view["configuration"])
    elseif kind == "vector_data"
        fields = exported_function("$(name)_vector_data_fields")(graph)
        @test fields.values === at_path(graph, view["values"])
        @test fields.entities === at_path(graph, view["entities"])
    elseif kind in ("axis", "colors", "sizes")
        fields = exported_function("$(name)_vector_fields")(graph)
        @test fields.data.values === at_path(graph, view["values"])
        @test fields.data.entities === at_path(graph, view["entities"])
        @test getfield(fields.configuration, Symbol(kind)) === at_path(graph, view["configuration"])
    elseif kind == "matrix"
        fields = exported_function("$(name)_matrix_fields")(graph)
        @test fields.data.values === at_path(graph, view["values"])
        @test fields.data.entities === at_path(graph, view["entities"])
        @test fields.data.rows_entities === at_path(graph, view["rows"])
        @test fields.data.columns_entities === at_path(graph, view["columns"])
        @test fields.configuration.colors === at_path(graph, view["configuration"])
    elseif kind == "annotations"
        get_annotation = exported_function("$(name)_colors_vector_fields")
        @test exported_function("add_$(view["part"])!")(graph) == 1
        annotation = at_path(graph, view["array"])[1]
        fields = get_annotation(graph; index = 1)
        @test fields.data.values === at_path(annotation, view["values"])
        @test fields.data.entities === at_path(graph, view["entities"])
        @test fields.configuration.colors === at_path(annotation, view["configuration"])
        @test_throws ArgumentError get_annotation(graph; index = 2)
    else
        @assert kind == "parts"
        get_part = exported_function("$(view["part"])_part_fields")
        added = exported_function("add_$(view["part"])!")(graph)
        @test added.index == 1
        @test added.data === at_path(graph, view["array"])[1]
        part = get_part(graph; index = 1)
        @test part.data === added.data
        @test part.entities === getproperty(part.data, Symbol(view["entities"]))
        for role in ("x", "y", "values")
            if haskey(view["roles"], role)
                fields = getproperty(part, Symbol(role))
                @test fields.data.values === at_path(part.data, view["roles"][role]["values"])
                @test fields.data.entities === part.entities
                @test fields.configuration.axis === at_path(graph, view["roles"][role]["configuration"])
            else
                @test_throws "no $(role) role for" getproperty(part, Symbol(role))
            end
        end
        @test_throws ArgumentError get_part(graph; index = 2)
    end
    return nothing
end

@testset "SomeGraphsSchema" begin
    @test PixelSize(; width = 1, height = 2).height == 2

    @testset "views" begin
        for (graph_name, views) in JSON.parsefile(VIEWS_FILE)["views"]
            for (name, view) in views
                @testset "$(graph_name).$(name)" begin
                    test_view(graph_name, name, view)
                end
            end
        end

        @testset "writing" begin
            graph = PointsGraph()
            x_axis_vector_fields(graph).data.values.title = "X"
            @test graph.data.x.title == "X"
            lines = LinesGraph()
            line = add_line!(lines, LineData(; name = "first"))
            @test lines.data.lines[1].name == "first"
            line.name = "second"
            @test lines.data.lines[1].name == "second"
            points = VectorEntitiesData()
            line.entities = points
            @test lines.data.lines[1].points === points
            @test :entities in propertynames(line)
            @test !(:points in propertynames(line))
            @test_throws "can't set graph of a PartFields" setproperty!(line, :graph, lines)
            @test_throws "can't set the x role of a PartFields" setproperty!(line, :x, nothing)
        end

        @testset "placement" begin
            graph = HeatmapGraph()
            placement = HeatmapGraphPlacement(;
                rows = SidePlacement(; order = [3, 1, 2], hclust = nothing),
                columns = SidePlacement(; order = [2, 1], hclust = nothing),
            )
            reply = Dict{String, Any}(
                "placement" => SomeGraphsSchemaHarness.SomeGraphsSchema.page_message(placement, "placement"),
            )
            calls = Tuple{String, Any}[]
            set_driver((call_name, call_arguments) -> (push!(calls, (call_name, JSON.json(call_arguments))); reply))
            try
                @test side_placement(rows_side(graph)).order == [3, 1, 2]
                @test side_placement(columns_side(graph)).order == [2, 1]
                call_name, call_arguments = calls[1]
                @test call_name == "place_heatmap"
                @test JSON.parse(call_arguments)[1]["message"]["value"]["kind"] == "HeatmapGraph"
                set_driver((_, _) -> Dict{String, Any}())
                @test_throws "placement: expected the text of" side_placement(rows_side(graph))
            finally
                set_driver(nothing)
            end
            @test_throws "no driver is set to make the call place_heatmap" side_placement(rows_side(graph))
        end
    end

    @testset "workloads" begin
        @testset "run_workload" begin
            @test SomeGraphsSchemaHarness.SomeGraphsSchema.Workloads.run_workload() === nothing
        end

        @testset "compiles" begin
            test_compiles("VectorValuesData", KNOWN_COMPILE_GAPS)
        end
    end
end
