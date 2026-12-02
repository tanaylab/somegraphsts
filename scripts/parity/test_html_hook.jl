# The `test_html` of SomeGraphs.jl's tests, when they run to capture the parity fixtures (see `capture.sh`). Its patch
# (`runtests.patch`) renames the tests' own `test_html` to `original_test_html`, and includes this file instead. It also
# sets the hook which `src.patch` adds, so every graph which fails to validate or to draw is captured too.
include(joinpath(@__DIR__, "parity_capture.jl"))

SomeGraphs.Common.INVALID_GRAPH_HOOK[] = ParityCapture.capture_invalid_graph

# Write the parity fixtures of the graph beside its page, then save and check the page as the tests do.
function test_html(graph::Graph, path::AbstractString; expected::AbstractString = path)::Nothing
    ParityCapture.capture_graph(graph, "actual/" * path)
    original_test_html(graph, path; expected)
    return nothing
end
