# The placement cases of SomeGraphs.js: heatmaps with the placement options and the sizes which the tests of
# SomeGraphs.jl don't cover, on seeded random data. Each case writes `placement.<name>.input.json` and
# `placement.<name>.placement.json` into the directory given as the only argument (see `capture_placements.sh`).

include(joinpath(@__DIR__, "parity_capture.jl"))

import Clustering
import Random

using Distances
using SomeGraphs

if length(ARGS) != 1
    error("usage: placement_cases.jl <fixtures directory>")
end

# The directory the fixtures are written to.
const FIXTURES = ARGS[1]

# The linkages, with the names of their cases.
const LINKAGES = (
    (SingleLinkage, "single"),
    (AverageLinkage, "average"),
    (CompleteLinkage, "complete"),
    (WardLinkage, "ward"),
    (WardPreSquaredLinkage, "ward_presquared"),
)

# The metrics, with the names of their cases.
const METRICS =
    ((Euclidean(), "euclidean"), (CorrDist(), "correlation"), (CosineDist(), "cosine"), (Cityblock(), "cityblock"))

# Values in blocks: each row and each column falls in one of `n_blocks` blocks, and each value is the centre of its
# row's and column's blocks, plus a standard normal noise. The values are rounded to 3 decimals, which keeps the
# fixtures small.
function blocks_values(seed::Integer, n_rows::Integer, n_columns::Integer; n_blocks::Integer = 4)::Matrix{Float64}
    random = Random.MersenneTwister(seed)
    block_per_row = rand(random, 1:n_blocks, n_rows)
    block_per_column = rand(random, 1:n_blocks, n_columns)
    centre_per_block_per_block = 2 .* randn(random, n_blocks, n_blocks)
    values = centre_per_block_per_block[block_per_row, block_per_column] .+ randn(random, n_rows, n_columns)
    return round.(values; digits = 3)
end

# A random order of some entries.
function random_order(seed::Integer, n_entries::Integer)::Vector{Int}
    return Random.randperm(Random.MersenneTwister(seed), n_entries)
end

# A heatmap of some values, with the default configuration.
function values_heatmap(values::AbstractMatrix{<:Real})::HeatmapGraph
    return heatmap_graph(; entries = MatrixValuesData(values))
end

# Write the fixtures of a case.
function capture(name::AbstractString, graph::HeatmapGraph)::Nothing
    ParityCapture.capture_placement(graph, joinpath(FIXTURES, "placement.$(name)"))
    return nothing
end

# Both sides clustered, with each linkage and metric, ordered as R does (which has no known difference).
function capture_linkages_and_metrics()::Nothing
    for (linkage_index, (linkage, linkage_name)) in enumerate(LINKAGES)
        for (metric_index, (metric, metric_name)) in enumerate(METRICS)
            graph = values_heatmap(blocks_values(10 * linkage_index + metric_index, 24, 18))
            for side_configuration in (graph.configuration.rows, graph.configuration.columns)
                side_configuration.tree_source = ClusteredTree
                side_configuration.order_source = RCompatibleTreeReorder
                side_configuration.linkage = linkage
                side_configuration.metric = metric
            end
            capture("linkage.$(linkage_name).$(metric_name)", graph)
        end
    end
    return nothing
end

# Both sides clustered, ordered by Gruvaeus and Wainer, the default.
function capture_gruvaeus_wainer()::Nothing
    graph = values_heatmap(blocks_values(100, 30, 20))
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.columns.tree_source = ClusteredTree
    capture("gruvaeus_wainer", graph)
    return nothing
end

# Both sides clustered, ordered by the banded anti-Robinson method, with the moves of fewer than 300 leaves (and the
# columns by correlation). Then 360 rows, with the moves of 300 leaves or more.
function capture_banded_anti_robinson()::Nothing
    graph = values_heatmap(blocks_values(105, 30, 20))
    for side_configuration in (graph.configuration.rows, graph.configuration.columns)
        side_configuration.tree_source = ClusteredTree
        side_configuration.order_source = BandedAntiRobinsonTreeReorder
    end
    graph.configuration.columns.metric = CorrDist()
    capture("banded_anti_robinson", graph)

    graph = values_heatmap(blocks_values(106, 360, 12; n_blocks = 6))
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.rows.order_source = BandedAntiRobinsonTreeReorder
    capture("banded_anti_robinson.many", graph)
    return nothing
end

# Trees built around a given order, the entries order and a joint slant.
function capture_order_trees()::Nothing
    graph = values_heatmap(blocks_values(110, 20, 16))
    graph.data.rows.entities.order = random_order(111, 20)
    graph.configuration.rows.tree_source = OrderTree
    graph.configuration.rows.linkage = AverageLinkage
    graph.configuration.columns.tree_source = OrderTree
    graph.configuration.columns.order_source = EntryOrder
    capture("order_tree.given", graph)

    graph = values_heatmap(blocks_values(112, 20, 16))
    for side_configuration in (graph.configuration.rows, graph.configuration.columns)
        side_configuration.tree_source = OrderTree
        side_configuration.order_source = SlantedOrder
    end
    capture("order_tree.slanted", graph)
    return nothing
end

# Slants: of both sides, pre-squared or not; of one side, against the entries order, a given order and a clustered
# order of the other side; and in the same mode.
function capture_slants()::Nothing
    graph = values_heatmap(blocks_values(120, 30, 20))
    graph.configuration.rows.order_source = SlantedOrder
    graph.configuration.columns.order_source = SlantedOrder
    capture("slanted.both", graph)

    graph = values_heatmap(abs.(blocks_values(121, 20, 16)))
    graph.configuration.rows.order_source = SlantedPreSquaredOrder
    graph.configuration.columns.order_source = SlantedPreSquaredOrder
    capture("slanted_pre_squared.both", graph)

    graph = values_heatmap(abs.(blocks_values(122, 20, 16)))
    graph.configuration.rows.order_source = SlantedPreSquaredOrder
    capture("slanted_pre_squared.rows", graph)

    graph = values_heatmap(blocks_values(123, 20, 16))
    graph.configuration.rows.order_source = SlantedOrder
    graph.data.columns.entities.order = random_order(124, 16)
    capture("slanted.rows.given_columns", graph)

    graph = values_heatmap(blocks_values(125, 20, 16))
    graph.configuration.columns.order_source = SlantedOrder
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.rows.order_source = RCompatibleTreeReorder
    capture("slanted.columns.clustered_rows", graph)

    graph = values_heatmap(blocks_values(126, 16, 16))
    graph.configuration.rows.order_source = SlantedOrder
    graph.configuration.columns.order_source = SameOrder
    capture("slanted.rows.same", graph)
    return nothing
end

# The columns share the tree of the clustered rows, as it is ordered or toward a given order.
function capture_same_trees()::Nothing
    graph = values_heatmap(blocks_values(130, 16, 16))
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.rows.order_source = RCompatibleTreeReorder
    graph.configuration.columns.tree_source = SameTree
    capture("same_tree", graph)

    graph = values_heatmap(blocks_values(131, 16, 16))
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.rows.order_source = RCompatibleTreeReorder
    graph.configuration.columns.tree_source = SameTree
    graph.configuration.columns.order_source = GivenOrder
    graph.data.columns.entities.order = random_order(132, 16)
    capture("same_tree.given_order", graph)
    return nothing
end

# Clustered rows in numbered groups, and in numbered or named subgroups, with and without a given order.
function capture_groups()::Nothing
    n_rows = 24
    groups = [[3, 1, 2][index % 3 + 1] for index in 1:n_rows]
    numbered_subgroups = [index % 2 for index in 1:n_rows]
    named_subgroups = [["a", "b"][div(index, 3) % 2 + 1] for index in 1:n_rows]
    given_order = random_order(141, n_rows)

    for (name, subgroups, order_source, order) in (
        ("groups.numbered", nothing, RCompatibleTreeReorder, nothing),
        ("groups.numbered.gruvaeus_wainer", nothing, GruvaeusWainerTreeReorder, nothing),
        ("groups.numbered.banded_anti_robinson", nothing, BandedAntiRobinsonTreeReorder, nothing),
        ("groups.numbered.given_order", nothing, GivenOrder, given_order),
        ("subgroups.numbered", numbered_subgroups, RCompatibleTreeReorder, nothing),
        ("subgroups.numbered.banded_anti_robinson", numbered_subgroups, BandedAntiRobinsonTreeReorder, nothing),
        ("subgroups.numbered.given_order", numbered_subgroups, GivenOrder, given_order),
        ("subgroups.named", named_subgroups, RCompatibleTreeReorder, nothing),
    )
        graph = values_heatmap(blocks_values(140, n_rows, 12))
        graph.data.rows.arrangement.groups.vector = groups
        graph.data.rows.arrangement.subgroups.vector = subgroups
        graph.data.rows.entities.order = order
        graph.configuration.rows.tree_source = ClusteredTree
        graph.configuration.rows.order_source = order_source
        capture(name, graph)
    end

    graph = values_heatmap(blocks_values(140, n_rows, 12))
    graph.data.rows.arrangement.groups.vector = ["G$(group)" for group in groups]
    graph.data.rows.entities.order = given_order
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.rows.order_source = GivenOrder
    capture("groups.named.given_order", graph)
    return nothing
end

# Masked rows, which take part in the placement or don't, also of a slanted side and of a given order.
function capture_masks()::Nothing
    rows_mask = [index % 5 != 0 for index in 1:24]
    columns_mask = [index % 4 != 1 for index in 1:16]

    for (name, is_hidden_included) in (("mask.hidden_included", true), ("mask.hidden_excluded", false))
        graph = values_heatmap(blocks_values(150, 24, 16))
        graph.data.rows.entities.mask = rows_mask
        graph.configuration.rows.include_hidden = is_hidden_included
        for side_configuration in (graph.configuration.rows, graph.configuration.columns)
            side_configuration.tree_source = ClusteredTree
            side_configuration.order_source = RCompatibleTreeReorder
        end
        capture(name, graph)
    end

    graph = values_heatmap(blocks_values(151, 24, 16))
    graph.data.rows.entities.mask = rows_mask
    graph.data.columns.entities.mask = columns_mask
    graph.configuration.rows.include_hidden = false
    graph.configuration.columns.include_hidden = false
    graph.configuration.rows.tree_source = ClusteredTree
    graph.configuration.columns.tree_source = ClusteredTree
    capture("mask.both_excluded", graph)

    graph = values_heatmap(blocks_values(152, 24, 16))
    graph.data.rows.entities.mask = rows_mask
    graph.configuration.rows.include_hidden = false
    graph.configuration.rows.order_source = SlantedOrder
    graph.configuration.columns.order_source = SlantedOrder
    capture("mask.slanted_excluded", graph)

    graph = values_heatmap(blocks_values(153, 24, 16))
    graph.data.rows.entities.mask = rows_mask
    graph.data.rows.entities.order = random_order(154, 24)
    graph.configuration.rows.include_hidden = false
    capture("mask.given_order_excluded", graph)
    return nothing
end

# A given tree of the rows, reordered toward a given order and toward a slant.
function capture_given_trees()::Nothing
    for (name, seed) in (("given_tree.given_order", 160), ("given_tree.slanted", 162))
        values = blocks_values(seed, 20, 16)
        graph = values_heatmap(values)
        distances = pairwise(Euclidean(), values; dims = 1)
        graph.data.rows.arrangement.hclust = Clustering.hclust(distances; linkage = :average)
        if name == "given_tree.given_order"
            graph.data.rows.entities.order = random_order(seed + 1, 20)
        else
            graph.configuration.rows.order_source = SlantedOrder
        end
        capture(name, graph)
    end
    return nothing
end

# Large heatmaps, both sides clustered by default (Ward, Euclidean, ordered by Gruvaeus and Wainer): 100 x 1,050,
# 1,050 x 100, and as many metacells and genes as a typical atlas shows (2,411 x 100).
function capture_large()::Nothing
    for (name, seed, n_rows, n_columns, n_blocks) in
        (("large.wide", 170, 100, 1050, 8), ("large.tall", 171, 1050, 100, 8), ("large.metacells", 172, 2411, 100, 16))
        graph = values_heatmap(blocks_values(seed, n_rows, n_columns; n_blocks))
        graph.configuration.rows.tree_source = ClusteredTree
        graph.configuration.columns.tree_source = ClusteredTree
        capture(name, graph)
    end
    return nothing
end

capture_linkages_and_metrics()
capture_gruvaeus_wainer()
capture_banded_anti_robinson()
capture_order_trees()
capture_slants()
capture_same_trees()
capture_groups()
capture_masks()
capture_given_trees()
capture_large()
