// The comparison of 2 Plotly figures, as parsed JSON, for the parity of the renderer with SomeGraphs.jl. Numbers
// compare within a relative tolerance, and at a pixel path also within a pixel. So do the numbers inside a text which
// is a list of numbers or an SVG path. At a color path, the channels of a color may differ by 1. Everything else
// compares exactly. A few values of a few fixtures differ deliberately, and are listed with our values.

import type { PlotlyFigure } from "../src/render/common.ts";

// A pattern of the paths of pixel values, where numbers may also differ by a pixel, and why. The path is written as
// `first_difference` writes it, with `[*]` for any index (e.g. `layout.annotations[*].xshift`). It covers every path
// under it.
export interface PixelPath {
    readonly path: string;
    readonly reason: string;
}

// The pixel paths of the figures. The renderer rounds as natural JavaScript code does, and SomeGraphs.jl rounds its
// Float32 values, so a pixel value may be off by one.
export const PIXEL_PATHS: readonly PixelPath[] = [
    {
        path: "layout.margin",
        reason:
            "A margin holds texts, and is rounded up to whole pixels. The tests measure texts by HarfBuzz in Lato " +
            "2.015, while SomeGraphs.jl used tables of Kaleido's Lato 2.007, so a text may be a bit wider or narrower.",
    },
];

// A pattern of the paths of colors, where each channel of a color may also differ by 1, and why. The path is written
// as for a `PixelPath`. A color is `#RRGGBB`, `#RRGGBBAA`, `rgb(R, G, B)` or `rgba(R, G, B, A)`. Its format must be
// the same, and so must the opacity of `rgba`.
export interface ColorPath {
    readonly path: string;
    readonly reason: string;
}

// The color paths of the figures.
export const COLOR_PATHS: readonly ColorPath[] = [
    {
        path: "layout.annotations[*].font.color",
        reason:
            "A label is in the color of its point. SomeGraphs.jl stores the stops of the named color scales as " +
            "Float32, so a blend which lands on an exact rounding tie may round the other way. Ours is the color " +
            "which Plotly's own `makeColorScaleFunc` draws.",
    },
    {
        path: "layout.annotations[*].hoverlabel.bgcolor",
        reason:
            "A label hovers in the color of its point. This color may differ by the same rounding tie as the color " +
            "of its font.",
    },
];

// A deliberate difference of our figure of a fixture from SomeGraphs.jl's: the fixture, the path (written as
// `first_difference` writes it), our value there, and why it differs.
export interface DeliberateDifference {
    readonly fixture: string;
    readonly path: string;
    readonly value: unknown;
    readonly reason: string;
}

// Why the unified points of stacked lines differ.
const UNIFIED_LINES_REASON =
    "SomeGraphs.jl's `unify_lines_points` pushes the X of a line's last point twice, but its 0 only once, where the " +
    "line ends before the others (and likewise where a line starts after them). So its Xs and Ys are misaligned, and " +
    "its run of zeros stops one X early. Ours pushes each step as an (X, Y) pair: the second line ends at 90 with " +
    "(90, 0), then (100, 0).";

// The Xs of the 2nd line of the stacked lines fixtures, which ends at 90, before the 1st line ends at 100.
const UNIFIED_SECOND_LINE_XS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 90, 100];

// Why an unnamed series isn't in the legend.
const UNNAMED_SERIES_REASON =
    "SomeGraphs.jl shows every series in the legend when some series has a name, but the legend's labels (and its " +
    "size) are only of the named series. So Plotly shows an unnamed series as `trace 1`. Ours shows only the named " +
    "series.";

// Why an unfilled curve, violin or box has a fill of no color.
const UNFILLED_REASON =
    "SomeGraphs.jl gives an unfilled curve, violin or box no `fillcolor`, so Plotly fills it anyway, with the color " +
    "of its line at half its opacity. Ours gives it a fill of no color.";

// The deliberate difference of a distribution fixture whose curve, violin or box isn't filled. It is at the trace of
// an index (by default, the first).
function unfilled_difference(fixture: string, trace_index = 0): DeliberateDifference {
    return {
        fixture,
        path: `data[${String(trace_index)}].fillcolor`,
        value: "rgba(0,0,0,0)",
        reason: UNFILLED_REASON,
    };
}

// The deliberate differences of a distributions fixture whose 2 curves, violins or boxes aren't filled.
function unfilled_pair_differences(fixture: string): DeliberateDifference[] {
    return [unfilled_difference(fixture, 0), unfilled_difference(fixture, 1)];
}

// Why a margin beside the tick labels of a log axis differs.
const EDGE_LABEL_REASON =
    "Julia's tick estimator drops an edge label which Plotly draws; ours counts the labels as Plotly chooses them " +
    "(range widened by 1e-4 of its span)";

// The deliberate difference of a fixture whose (right or top) margin holds an edge label of a log axis.
function edge_label_difference(fixture: string, margin: "r" | "t", value: number): DeliberateDifference {
    return { fixture, path: `layout.margin.${margin}`, value, reason: EDGE_LABEL_REASON };
}

// Why the far axes of the alternating names of a heatmap have tick marks.
const ALTERNATE_TICKS_REASON =
    "When the labels alternate between the 2 sides of an axis, each tick is drawn only on the side of its label, " +
    "so half the ticks are on one side and half on the other. Plotly draws tick marks by default only on the axes " +
    "of the heatmap trace, so SomeGraphs.jl's far axes have none. Ours ask for them.";

// The deliberate differences of a heatmap fixture whose rows and columns both have alternating names, on the far axis
// of each.
function alternate_ticks_differences(fixture: string): DeliberateDifference[] {
    return ["xaxis3", "yaxis3"].map((axis) => ({
        fixture,
        path: `layout.${axis}.ticks`,
        value: "outside",
        reason: ALTERNATE_TICKS_REASON,
    }));
}

// Why the right margin of a heatmap holds the names on its far side.
const FAR_NAMES_MARGIN_REASON =
    "The far-side names count in the right margin, as the top ones do in the top margin. SomeGraphs.jl counts them " +
    "only beside a side panel, so without one its far-side row names are clipped.";

// Why the horizontal axes of a heatmap with far-side row names have other domains.
const FAR_NAMES_DOMAINS_REASON =
    "The far-side names of the rows count in the right margin, so the plot is narrower. The domains of the " +
    "horizontal axes are fractions of the plot's width, so they move with it.";

// Why the hovers of integer values have decimals.
const INTEGER_HOVERS_REASON =
    "SomeGraphs.jl's hover values are integers, which it shows in full. The fixture holds them as Float64 values, " +
    "which ours show with 3 significant digits, as SomeGraphs.jl shows Float64 values.";

// Why the colors of the cells of a heatmap are Float32.
const FLOAT32_CELLS_REASON =
    "SomeGraphs.jl writes the `z` of a heatmap in the element type of its colors, so an unscaled Float64 matrix " +
    "gives `f8`. Ours is always `f4` (Float32), which colors need no more than.";

// Why the sizes of a figure whose texts have other widths differ.
const TEXT_WIDTHS_REASON =
    "The tests measure texts by HarfBuzz in Lato 2.015 (a page measures them in the browser), while SomeGraphs.jl " +
    "used tables of Kaleido's Lato 2.007. So `maybe` is 0.14 pixels wider, which widens the right margin by a pixel. " +
    "The domains and the gaps between bars are fractions of the plot's size, so they move with it. The colorbar's " +
    "padding holds the legend's width. And `\u2264 3` is 7 pixels narrower: SomeGraphs.jl's table lacks `\u2264`, " +
    "so it counted as its widest character.";

// Why the size of a figure drawn at the size of an image is stated.
const DRAWN_SIZE_REASON =
    "SomeGraphs.jl drew the figure as an image (`StaticFigure`) at Plotly's default size, which its layout leaves " +
    "implicit. The test gives ours the same size (see `DRAWN_SIZES`), which its layout states.";

// The deliberate differences of a fixture whose texts have other widths: our value at each path.
function text_widths_differences(fixture: string, values: Readonly<Record<string, number>>): DeliberateDifference[] {
    return Object.entries(values).map(([path, value]) => ({ fixture, path, value, reason: TEXT_WIDTHS_REASON }));
}

// Why the legends of groups of traces isolate a group on a double click, and those of colors or sizes take no clicks.
const LEGEND_CLICKS_REASON =
    "A double click on an entry of a legend of groups of traces (categories, lines, series or distributions) " +
    'shows only its group (its `itemdoubleclick` is "toggleothers"), as SomeGraphs.jl decided on 2026-12-09. ' +
    "No click on a legend of colors or sizes inside traces (of annotations, or of the sizes of points) changes " +
    "anything (its `itemclick`, `itemdoubleclick` and `titleclick` are false). SomeGraphs.jl's figures here were " +
    "captured before this.";

// The deliberate differences of the clicks of some legends (see `LEGEND_CLICKS_REASON`): our value of each of the
// `fields`, in each legend (by its name) of a fixture.
function legend_clicks_differences(
    fields: Readonly<Record<string, unknown>>,
    legends: readonly (readonly [string, string])[],
): DeliberateDifference[] {
    return legends.flatMap(([fixture, legend]) =>
        Object.entries(fields).map(([field, value]) => ({
            fixture,
            path: `layout.${legend}.${field}`,
            value,
            reason: LEGEND_CLICKS_REASON,
        })),
    );
}

// Why every edge of a category, and its outline, is in the category's legend group.
const EDGE_GROUPS_REASON =
    "Every edge of a category and its outline are in the category's legend group (`Edges <category>`, also for the " +
    "empty category), and edges without categories are in the group `Edges`, so a click on the legend hides or shows " +
    "them all. SomeGraphs.jl's figures here were captured when only the first edge of a category had its group.";

// The deliberate differences of the legend groups of the edges of a fixture (see `EDGE_GROUPS_REASON`): the (0-based)
// indices of the traces of each group.
function edge_groups_differences(
    fixture: string,
    groups: Readonly<Record<string, readonly number[]>>,
): DeliberateDifference[] {
    return Object.entries(groups).flatMap(([group, trace_indices]) =>
        trace_indices.map((trace_index) => ({
            fixture,
            path: `data[${String(trace_index)}].legendgroup`,
            value: group,
            reason: EDGE_GROUPS_REASON,
        })),
    );
}

// The legend group of the edges without categories of a fixture whose 10 edges are the traces after the first one.
const TEN_EDGES_GROUPS = { Edges: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] };

// The deliberate differences of our figures from SomeGraphs.jl's.
export const DELIBERATE_DIFFERENCES: readonly DeliberateDifference[] = [
    { fixture: "lines.values", path: "data[1].x", value: UNIFIED_SECOND_LINE_XS, reason: UNIFIED_LINES_REASON },
    { fixture: "lines.values.fill", path: "data[1].x", value: UNIFIED_SECOND_LINE_XS, reason: UNIFIED_LINES_REASON },
    { fixture: "lines.fractions", path: "data[1].x", value: UNIFIED_SECOND_LINE_XS, reason: UNIFIED_LINES_REASON },
    {
        fixture: "lines.fractions.fill",
        path: "data[1].x",
        value: UNIFIED_SECOND_LINE_XS,
        reason: UNIFIED_LINES_REASON,
    },
    {
        fixture: "lines.fractions.percent",
        path: "data[1].x",
        value: UNIFIED_SECOND_LINE_XS,
        reason: UNIFIED_LINES_REASON,
    },
    {
        fixture: "lines.points.stacked",
        path: "data[1].x",
        value: UNIFIED_SECOND_LINE_XS,
        reason: UNIFIED_LINES_REASON,
    },
    { fixture: "series_bars.nothing", path: "data[1].showlegend", value: false, reason: UNNAMED_SERIES_REASON },
    unfilled_difference("distribution.box.horizontal.line"),
    unfilled_difference("distribution.box.vertical.line"),
    unfilled_difference("distribution.box_outliers.horizontal.line"),
    unfilled_difference("distribution.box_outliers.vertical.line"),
    unfilled_difference("distribution.curve.horizontal.line"),
    unfilled_difference("distribution.curve.vertical.line"),
    unfilled_difference("distribution.curve_box.horizontal.line"),
    unfilled_difference("distribution.curve_box.vertical.line"),
    unfilled_difference("distribution.violin.horizontal.line"),
    unfilled_difference("distribution.violin.vertical.line"),
    unfilled_difference("distribution.violin_box.horizontal.line"),
    unfilled_difference("distribution.violin_box.vertical.line"),
    edge_label_difference("distribution.box.horizontal.log10", "r", 21),
    edge_label_difference("distribution.box.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.box.vertical.log10", "t", 16),
    edge_label_difference("distribution.box.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.box_outliers.horizontal.log10", "r", 21),
    edge_label_difference("distribution.box_outliers.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.box_outliers.vertical.log10", "t", 16),
    edge_label_difference("distribution.box_outliers.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.cumulative.counts.horizontal.log10", "r", 21),
    edge_label_difference("distribution.cumulative.counts.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.cumulative.counts.vertical.log10", "t", 16),
    edge_label_difference("distribution.cumulative.counts.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.cumulative.fractions.horizontal.log10", "r", 21),
    edge_label_difference("distribution.cumulative.fractions.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.cumulative.fractions.vertical.log10", "t", 16),
    edge_label_difference("distribution.cumulative.fractions.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.cumulative.percents.horizontal.log10", "r", 21),
    edge_label_difference("distribution.cumulative.percents.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.cumulative.percents.vertical.log10", "t", 16),
    edge_label_difference("distribution.cumulative.percents.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.curve.horizontal.log10", "r", 21),
    edge_label_difference("distribution.curve.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.curve.vertical.log10", "t", 16),
    edge_label_difference("distribution.curve.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.curve_box.horizontal.log10", "r", 21),
    edge_label_difference("distribution.curve_box.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.curve_box.vertical.log10", "t", 16),
    edge_label_difference("distribution.curve_box.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.histogram.horizontal.log10", "r", 21),
    edge_label_difference("distribution.histogram.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.histogram.vertical.log10", "t", 16),
    edge_label_difference("distribution.histogram.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.violin.horizontal.log10", "r", 21),
    edge_label_difference("distribution.violin.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.violin.vertical.log10", "t", 16),
    edge_label_difference("distribution.violin.vertical.percent.log10", "t", 16),
    edge_label_difference("distribution.violin_box.horizontal.log10", "r", 21),
    edge_label_difference("distribution.violin_box.horizontal.percent.log10", "r", 25),
    edge_label_difference("distribution.violin_box.vertical.log10", "t", 16),
    edge_label_difference("distribution.violin_box.vertical.percent.log10", "t", 16),
    ...unfilled_pair_differences("distributions.box.horizontal.line"),
    ...unfilled_pair_differences("distributions.box.vertical.line"),
    ...unfilled_pair_differences("distributions.curve.horizontal.line"),
    ...unfilled_pair_differences("distributions.curve.vertical.line"),
    ...unfilled_pair_differences("distributions.curve_box.horizontal.line"),
    ...unfilled_pair_differences("distributions.curve_box.vertical.line"),
    ...unfilled_pair_differences("distributions.violin.horizontal.line"),
    ...unfilled_pair_differences("distributions.violin.vertical.line"),
    ...unfilled_pair_differences("distributions.violin_box.horizontal.line"),
    ...unfilled_pair_differences("distributions.violin_box.vertical.line"),
    ...alternate_ticks_differences("heatmap.names.alternate"),
    { fixture: "heatmap.names.alternate", path: "layout.margin.r", value: 23, reason: FAR_NAMES_MARGIN_REASON },
    ...alternate_ticks_differences("heatmap.names.alternate.legend"),
    ...alternate_ticks_differences("heatmap.names.alternate.dendogram"),
    {
        fixture: "heatmap.names.alternate.dendogram",
        path: "layout.margin.r",
        value: 23,
        reason: FAR_NAMES_MARGIN_REASON,
    },
    ...(
        [
            ["xaxis", [0, 0.9541284403669725]],
            ["xaxis2", [0.9541284403669725, 1]],
            ["xaxis3", [0, 0.9541284403669725]],
        ] as const
    ).map(([axis, domain]) => ({
        fixture: "heatmap.names.alternate.dendogram",
        path: `layout.${axis}.domain`,
        value: domain,
        reason: FAR_NAMES_DOMAINS_REASON,
    })),
    {
        fixture: "heatmap.reorder.order_by.groups",
        path: "data[1].customdata",
        value: ["1.00", "3.00", "2.00", "4.00"],
        reason: INTEGER_HOVERS_REASON,
    },
    {
        fixture: "heatmap.subgroups.gaps",
        path: "data[0].z",
        value: {
            dtype: "f4",
            bdata:
                "MzMDQDMzg0BmZoY/ZmYGQAAAwH8AAMB/uB6FP7geBUBcjwJAXI+CQAAAwH8AAMB/hesBQIXrgUAK14M/CtcDQAAAwH8" +
                "AAMB/XI+CP1yPAkCuRwFArkeBQAAAwH8AAMB/16MAQNejgECuR4E/rkcBQAAAwH8AAMB/AACAPwAAAEAAAABAAACAQA==",
            shape: "17,2",
        },
        reason: FLOAT32_CELLS_REASON,
    },
    ...(
        [
            ["width", 700],
            ["height", 450],
        ] as const
    ).map(([field, value]) => ({
        fixture: "points.same_scale.page",
        path: `layout.${field}`,
        value,
        reason: DRAWN_SIZE_REASON,
    })),
    ...text_widths_differences("bars.horizontal.categorical.legend", {
        "layout.xaxis.domain[1]": 0.0274442538593482,
        "layout.xaxis2.domain[0]": 0.03945111492281304,
    }),
    ...text_widths_differences("bars.vertical.categorical.legend", { "layout.bargap": 0.014311270125223614 }),
    ...text_widths_differences("heatmap.annotations.automatic", {
        "layout.xaxis.domain[1]": 0.02872531418312388,
        "layout.xaxis2.domain[0]": 0.03231597845601436,
    }),
    ...text_widths_differences("heatmap.annotations.legend", {
        "layout.coloraxis.colorbar.xpad": 102,
        "layout.xaxis.domain[1]": 0.031936127744510975,
        "layout.xaxis2.domain[0]": 0.03592814371257485,
    }),
    ...text_widths_differences("points.sizes.legend.minimum", { "layout.margin.r": 83 }),
    ...text_widths_differences("series_bars.horizontal.categorical.legend", {
        "layout.xaxis.domain[1]": 0.0274442538593482,
        "layout.xaxis2.domain[0]": 0.03430531732418525,
    }),
    ...text_widths_differences("series_bars.horizontal.gap.categorical.legend", {
        "layout.xaxis.domain[1]": 0.0274442538593482,
        "layout.xaxis2.domain[0]": 0.03430531732418525,
        "layout.xaxis3.domain[0]": 0.5343053173241852,
    }),
    ...text_widths_differences("series_bars.horizontal.values.categorical.legend", {
        "layout.xaxis.domain[1]": 0.0274442538593482,
        "layout.xaxis2.domain[0]": 0.03430531732418525,
    }),
    ...text_widths_differences("series_bars.vertical.categorical.legend", { "layout.bargap": 0.03914590747330961 }),
    ...text_widths_differences("series_bars.vertical.gap.categorical.legend", { "layout.bargap": 0.03914590747330961 }),
    ...text_widths_differences("series_bars.vertical.values.categorical.legend", {
        "layout.bargap": 0.03914590747330961,
    }),
    // The legends of groups of traces.
    ...legend_clicks_differences({ itemdoubleclick: "toggleothers" }, [
        ["distributions.cumulative.counts.horizontal.!gap.names", "legend"],
        ["distributions.cumulative.counts.vertical.!gap.names", "legend"],
        ["distributions.cumulative.fractions.horizontal.!gap.names", "legend"],
        ["distributions.cumulative.fractions.vertical.!gap.names", "legend"],
        ["distributions.cumulative.percents.horizontal.!gap.names", "legend"],
        ["distributions.cumulative.percents.vertical.!gap.names", "legend"],
        ["distributions.curve.horizontal.!gap.names", "legend"],
        ["distributions.curve.vertical.!gap.names", "legend"],
        ["distributions.histogram.horizontal.!gap.names", "legend"],
        ["distributions.histogram.vertical.!gap.names", "legend"],
        ["distributions.violin.horizontal.!gap.names", "legend"],
        ["distributions.violin.vertical.!gap.names", "legend"],
        ["lines.legend", "legend"],
        ["points.automatic.empty", "legend"],
        ["points.automatic.empty.color", "legend"],
        ["points.automatic.empty.hidden", "legend"],
        ["points.automatic.legend", "legend"],
        ["points.borders.categorical.legend", "legend"],
        ["points.borders.categorical.legend.empty", "legend"],
        ["points.categorical.legend", "legend"],
        ["points.categorical.legend.absent", "legend"],
        ["points.categorical.legend.empty", "legend"],
        ["points.categorical.named", "legend"],
        ["points.categorical.ordered", "legend"],
        ["points.clamped", "legend"],
        ["points.clamped.automatic", "legend"],
        ["points.continuous.log10.legend.categorical", "legend"],
        ["points.continuous.log10.legend.fonts", "legend"],
        ["points.continuous.log10.legend.fonts.styled", "legend"],
        ["points.continuous.log2.legend.categorical", "legend"],
        ["points.continuous.log2.legend.fonts", "legend"],
        ["points.continuous.log2.legend.fonts.styled", "legend"],
        ["points.edges.automatic.empty", "legend"],
        ["points.edges.categorical.legend", "legend"],
        ["points.edges.categorical.legend.empty", "legend"],
        ["points.offsets.no-colors", "legend"],
        ["points.offsets.no-colors", "legend2"],
        ["points.offsets.no-colors", "legend3"],
        ["points.offsets.one-colors", "legend"],
        ["points.offsets.one-colors", "legend2"],
        ["points.offsets.two-colors", "legend"],
        ["points.sizes.legend.categorical", "legend"],
        ["series_bars.horizontal.values.categorical", "legend"],
        ["series_bars.horizontal.values.categorical.legend", "legend"],
        ["series_bars.horizontal.values.continuous", "legend"],
        ["series_bars.horizontal.values.continuous.legend", "legend"],
        ["series_bars.horizontal.values.legend", "legend"],
        ["series_bars.is_shown", "legend"],
        ["series_bars.nothing", "legend"],
        ["series_bars.order", "legend"],
        ["series_bars.stacked.is_shown", "legend"],
        ["series_bars.stacked.order", "legend"],
        ["series_bars.values.horizontal.both", "legend"],
        ["series_bars.values.vertical.both", "legend"],
        ["series_bars.vertical.values.categorical", "legend"],
        ["series_bars.vertical.values.categorical.legend", "legend"],
        ["series_bars.vertical.values.continuous", "legend"],
        ["series_bars.vertical.values.continuous.legend", "legend"],
        ["series_bars.vertical.values.legend", "legend"],
    ]),
    // The legends of the colors of annotations, whose `itemdoubleclick` is false in both.
    ...legend_clicks_differences({ itemclick: false, titleclick: false }, [
        ["bars.horizontal.categorical.legend", "legend"],
        ["bars.vertical.categorical.legend", "legend"],
        ["heatmap.annotations.automatic", "legend"],
        ["heatmap.annotations.automatic.empty", "legend"],
        ["heatmap.annotations.automatic.empty.hidden", "legend"],
        ["heatmap.annotations.empty.legend", "legend"],
        ["heatmap.annotations.legend", "legend"],
        ["series_bars.horizontal.categorical.legend", "legend"],
        ["series_bars.horizontal.gap.categorical.legend", "legend"],
        ["series_bars.horizontal.values.categorical.legend", "legend2"],
        ["series_bars.vertical.categorical.legend", "legend"],
        ["series_bars.vertical.gap.categorical.legend", "legend"],
        ["series_bars.vertical.values.categorical.legend", "legend2"],
    ]),
    // The legends of the sizes of points, whose `itemclick` and `itemdoubleclick` are false in both.
    ...legend_clicks_differences({ titleclick: false }, [
        ["points.borders.sizes.legend", "legend"],
        ["points.edges.sizes.legend", "legend"],
        ["points.same_scale.page", "legend"],
        ["points.same_scale.sized", "legend"],
        ["points.sizes.legend", "legend"],
        ["points.sizes.legend.categorical", "legend2"],
        ["points.sizes.legend.colors", "legend"],
        ["points.sizes.legend.configuration", "legend"],
        ["points.sizes.legend.log10", "legend"],
        ["points.sizes.legend.log2", "legend"],
        ["points.sizes.legend.minimum", "legend"],
        ["points.sizes.legend.override", "legend"],
    ]),
    ...edge_groups_differences("points.edges", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.automatic.empty", { "Edges ": [2, 3, 6, 7], "Edges Foo": [8, 9] }),
    ...edge_groups_differences("points.edges.below", { Edges: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }),
    ...edge_groups_differences("points.edges.categorical", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.categorical.legend", { "Edges Bar": [7, 8], "Edges Foo": [9, 10] }),
    ...edge_groups_differences("points.edges.categorical.legend.empty", {
        "Edges ": [3, 4, 7, 8],
        "Edges Foo": [9, 10],
    }),
    ...edge_groups_differences("points.edges.categorical.priorities", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.hovers", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.mask", { Edges: [1, 2, 3, 4, 5, 6] }),
    ...edge_groups_differences("points.edges.named", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.outline.black", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.outline.none", { Edges: [1, 2, 3, 4, 5] }),
    ...edge_groups_differences("points.edges.size", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.sizes", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.sizes.legend", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.style", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.edges.styles", TEN_EDGES_GROUPS),
    ...edge_groups_differences("points.offsets.no-colors", { "Edges Bar-E": [12, 13], "Edges Foo-E": [14, 15] }),
    ...edge_groups_differences("points.offsets.one-colors", { "Edges Bar-E": [10, 11], "Edges Foo-E": [12, 13] }),
    ...edge_groups_differences("points.offsets.two-colors", { "Edges Bar-E": [8, 9], "Edges Foo-E": [10, 11] }),
];

// A field which our figures add to every figure of a fixture, and SomeGraphs.jl's figures don't have: its path (the
// fields to it, separated by `.`), our value there, and why it is added.
export interface AddedField {
    readonly path: string;
    readonly value: unknown;
    readonly reason: string;
}

// The fields which our figures add to every figure of a fixture.
export const ADDED_FIELDS: readonly AddedField[] = [
    {
        path: "config.showSendToCloud",
        value: false,
        reason:
            "Plotly's mode bar has a button which uploads the figure, with its data, to Plotly Cloud, unless the " +
            "configuration turns it off. Ours does. SomeGraphs.jl's figures leave it on.",
    },
    {
        path: "layout.hoverlabel.font",
        value: { family: "Lato, sans-serif" },
        reason:
            "Our hover labels are in the figure's font family, which the tests make Lato's. SomeGraphs.jl's are in " +
            "Plotly's default font family.",
    },
    {
        path: "layout.hovermode",
        value: "closest",
        reason:
            "The page shows the hover of the point closest to the mouse (see `show_graph`). Plotly's default is " +
            "the same, which SomeGraphs.jl's figures leave implicit.",
    },
];

// The `hovertemplate` of SomeGraphs.jl's traces with hovers, by the field which holds their hover texts.
const HOVER_TEMPLATES: ReadonlyMap<string, string> = new Map([
    ["%{text}<extra></extra>", "text"],
    ["%{customdata}<extra></extra>", "customdata"],
]);

// Remove the hover texts of each trace of SomeGraphs.jl's figure (see `expected_figure`) whose hovers our figure leaves
// to the page. SomeGraphs.jl's figures hold the hover text of every point, and Plotly draws its label. Ours hold none,
// and Plotly draws no label: the page builds the text of the hovered point and shows it (see `show_graph`). Such a
// trace has a `hoverinfo` of `none` in our figure, and none in SomeGraphs.jl's, which has a `hovertemplate` of its
// hover texts. The template and the field of the texts are removed, and the trace gets our `hoverinfo`. This gives the
// removed hover texts of each of these traces, by its index, to compare with the texts which ours builds.
export function removed_hover_texts(expected: unknown, figure: unknown): Map<number, readonly unknown[]> {
    const hover_texts_per_trace = new Map<number, readonly unknown[]>();
    const expected_traces = is_container(expected) ? expected["data"] : undefined;
    const traces = is_container(figure) ? figure["data"] : undefined;
    if (!Array.isArray(expected_traces) || !Array.isArray(traces)) {
        throw new Error("figures without traces");
    }
    expected_traces.forEach((expected_trace: unknown, trace_index) => {
        const trace: unknown = traces[trace_index];
        if (!is_container(expected_trace) || !is_container(trace) || trace["hoverinfo"] !== "none") {
            return;
        }
        const template = expected_trace["hovertemplate"];
        const field = typeof template === "string" ? HOVER_TEMPLATES.get(template) : undefined;
        if (field === undefined || Object.hasOwn(expected_trace, "hoverinfo")) {
            return;
        }
        const hover_texts = expected_trace[field];
        if (!Array.isArray(hover_texts)) {
            throw new Error(`no hover texts in the ${field} of the trace ${String(trace_index)}`);
        }
        hover_texts_per_trace.set(trace_index, hover_texts);
        delete expected_trace["hovertemplate"];
        Reflect.deleteProperty(expected_trace, field);
        expected_trace["hoverinfo"] = "none";
    });
    return hover_texts_per_trace;
}

// The fields and the indices of a path (written as `first_difference` writes it).
const PATH_PARTS = /([^.[\]]+)|\[(\d+)\]/g;

// A JSON object or array, whose values are reached by field or by index.
type JsonContainer = Record<string | number, unknown>;

// Whether a value is a JSON object or array.
function is_container(value: unknown): value is JsonContainer {
    return typeof value === "object" && value !== null;
}

// The figure we expect for a fixture: SomeGraphs.jl's figure, with our value at the path of each deliberate difference
// of the fixture, which is added to the `used_differences`. Our value there must differ from SomeGraphs.jl's. It may
// be a field which SomeGraphs.jl's figure doesn't have, of an object which it has. Each added field is then added,
// with the objects of its path which SomeGraphs.jl's figure lacks. SomeGraphs.jl's figure must not have the field.
// Last, each trace gets the `uid` of the trace of the same index in `our_figure`, and the layout gets the `uirevision`
// of its layout, where ours has them (see `copy_our_field`).
export function expected_figure(
    fixture: string,
    julia_figure: unknown,
    our_figure: unknown,
    used_differences: Set<DeliberateDifference>,
): unknown {
    const figure = structuredClone(julia_figure);
    for (const difference of DELIBERATE_DIFFERENCES) {
        if (difference.fixture === fixture) {
            const keys = Array.from(difference.path.matchAll(PATH_PARTS), ([, field, index]) => field ?? Number(index));
            const last_key = keys.pop();
            let container: unknown = figure;
            for (const key of keys) {
                container = is_container(container) ? container[key] : undefined;
            }
            // An object may get a new field, but an array can't get a new entry.
            if (
                last_key === undefined ||
                !is_container(container) ||
                (Array.isArray(container) ? !Object.hasOwn(container, last_key) : typeof last_key !== "string")
            ) {
                throw new Error(`${fixture}: no ${difference.path} for a deliberate difference`);
            }
            if (first_difference(difference.value, container[last_key]) === null) {
                throw new Error(`${fixture}: a deliberate difference which is SomeGraphs.jl's ${difference.path}`);
            }
            container[last_key] = difference.value;
            used_differences.add(difference);
        }
    }
    for (const added_field of ADDED_FIELDS) {
        const keys = added_field.path.split(".");
        const last_key = keys.pop() as string;
        let container: unknown = figure;
        for (const key of keys) {
            if (is_container(container)) {
                container = container[key] ??= {};
            }
        }
        if (!is_container(container) || Array.isArray(container)) {
            throw new Error(`${fixture}: no object of ${added_field.path} for an added field`);
        }
        if (Object.hasOwn(container, last_key)) {
            throw new Error(`${fixture}: an added field which SomeGraphs.jl's figure has: ${added_field.path}`);
        }
        container[last_key] = structuredClone(added_field.value);
    }
    if (is_container(figure) && is_container(our_figure)) {
        const traces = figure["data"];
        const our_traces = our_figure["data"];
        if (Array.isArray(traces) && Array.isArray(our_traces)) {
            traces.forEach((trace: unknown, trace_index) => {
                copy_our_field(fixture, trace, our_traces[trace_index], "uid", `data[${String(trace_index)}]`);
            });
        }
        copy_our_field(fixture, figure["layout"], our_figure["layout"], "uirevision", "layout");
    }
    return figure;
}

// Give an object of SomeGraphs.jl's figure (at a path) the value of a field of the same object of our figure, if both
// objects exist and ours has the field (see `expected_figure`). SomeGraphs.jl's object must not have the field. A
// missing object is a difference which the comparison of the figures reports.
function copy_our_field(fixture: string, object: unknown, our_object: unknown, field: string, path: string): void {
    if (!is_container(object) || !is_container(our_object) || !Object.hasOwn(our_object, field)) {
        return;
    }
    if (Object.hasOwn(object, field)) {
        throw new Error(`${fixture}: SomeGraphs.jl's figure has ${path}.${field}`);
    }
    object[field] = our_object[field];
}

// A figure without the `uirevision` of its layout, which is of its graph's whole data. The figures of 2 graphs whose
// data differs only in what isn't drawn are the same without it.
export function without_uirevision(figure: PlotlyFigure): PlotlyFigure {
    return { ...figure, layout: { ...figure.layout, uirevision: null } };
}

// The patterns of the pixel paths and of the color paths.
interface PathPatterns {
    readonly pixel: readonly RegExp[];
    readonly color: readonly RegExp[];
}

// The first path where 2 figures differ, with the actual and the expected values there (`undefined` for a missing
// one).
export interface FigureDifference {
    readonly path: string;
    readonly actual: unknown;
    readonly expected: unknown;
}

// The relative difference within which numbers are the same: a few Float32 ulps.
const RELATIVE_TOLERANCE = 1e-6;

// The difference within which numbers at a pixel path are the same.
const PIXEL_DIFFERENCE = 1;

// A Plotly binary array: its dtype, its base64 bytes, and its shape (by default, a vector of all its values).
interface BinaryArray {
    readonly dtype: string;
    readonly bdata: string;
    readonly shape?: unknown;
}

// The type of a typed array of numbers.
interface NumbersArrayType {
    new (buffer: ArrayBuffer): ArrayLike<number>;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the typed arrays' name.
    readonly BYTES_PER_ELEMENT: number;
}

// The typed array of each Plotly dtype.
const BINARY_ARRAY_TYPES: Readonly<Record<string, NumbersArrayType>> = {
    f4: Float32Array,
    f8: Float64Array,
    i1: Int8Array,
    u1: Uint8Array,
    i2: Int16Array,
    u2: Uint16Array,
    i4: Int32Array,
    u4: Uint32Array,
};

// The first difference between an actual figure and an expected one, or `null` if they are the same. Objects are the
// same if they have the same keys, with the same values. Their keys are compared in sorted order. Arrays are the same
// if they have the same length, and the same values in the same order. A binary array is the same as another binary
// array with the same dtype, the same shape, and the same decoded values. Numbers are the same if they are equal (so
// `0` and `-0` are), both `NaN`, or within the relative tolerance. At a path which a pixel path covers, they are also
// the same if they differ by at most a pixel. Texts which are lists of numbers or SVG paths are the same if they have
// the same tokens, except that their numbers are compared as numbers (so `1.0e37` is the same as `1e+37`). At a path
// which a color path covers, colors of the same format are the same if each channel differs by at most 1. Anything
// else is the same if it is identical.
export function first_difference(
    actual: unknown,
    expected: unknown,
    pixel_paths: readonly PixelPath[] = [],
    color_paths: readonly ColorPath[] = [],
): FigureDifference | null {
    return difference_at(actual, expected, "", {
        pixel: pixel_paths.map(({ path }) => path_pattern(path)),
        color: color_paths.map(({ path }) => path_pattern(path)),
    });
}

// The regular expression of a pixel or color path: the path, with any index for each `[*]`, then either its end or a
// deeper part of the path.
function path_pattern(path: string): RegExp {
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\[\\*\\]", "\\[\\d+\\]");
    return new RegExp(`^${escaped}(?=$|[.[])`);
}

// The first difference between 2 values at a path, or `null`.
function difference_at(
    actual: unknown,
    expected: unknown,
    path: string,
    patterns: PathPatterns,
): FigureDifference | null {
    if (is_binary_array(actual) && is_binary_array(expected)) {
        return binary_arrays_difference(actual, expected, path, patterns);
    }
    if (is_binary_array(actual) || is_binary_array(expected)) {
        return { path, actual, expected };
    }
    if (Array.isArray(actual) && Array.isArray(expected)) {
        return arrays_difference(actual, expected, path, patterns);
    }
    if (is_object(actual) && is_object(expected)) {
        return objects_difference(actual, expected, path, patterns);
    }
    if (typeof actual === "number" && typeof expected === "number") {
        return is_same_number(actual, expected, path, patterns) ? null : { path, actual, expected };
    }
    if (typeof actual === "string" && typeof expected === "string") {
        return is_same_text(actual, expected, path, patterns) ? null : { path, actual, expected };
    }
    return actual === expected ? null : { path, actual, expected };
}

// A number in a text which is a list of numbers or an SVG path, as JavaScript or Julia writes it.
const NUMBER_TOKEN = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

// A command in an SVG path.
const PATH_COMMAND_TOKEN = /^[MLHVCSQTAZ]$/i;

// The separators of the tokens of a list of numbers or an SVG path, kept as tokens of their own.
const TOKENS_SEPARATORS = /([ ,]+)/;

// Whether 2 texts at a path are the same. At a color path, colors are compared by their channels. If both are lists
// of numbers or SVG paths, their numbers are compared as numbers, and their other tokens exactly.
function is_same_text(actual: string, expected: string, path: string, patterns: PathPatterns): boolean {
    if (actual === expected) {
        return true;
    }
    if (patterns.color.some((pattern) => pattern.test(path))) {
        const actual_color = parsed_color(actual);
        const expected_color = parsed_color(expected);
        if (actual_color !== null && expected_color !== null) {
            return is_same_color(actual_color, expected_color);
        }
    }
    const actual_tokens = numbers_text_tokens(actual);
    const expected_tokens = numbers_text_tokens(expected);
    if (actual_tokens === null || expected_tokens === null || actual_tokens.length !== expected_tokens.length) {
        return false;
    }
    return actual_tokens.every((actual_token, index) => {
        const expected_token = expected_tokens[index] as string;
        if (NUMBER_TOKEN.test(actual_token) && NUMBER_TOKEN.test(expected_token)) {
            return is_same_number(Number(actual_token), Number(expected_token), path, patterns);
        }
        return actual_token === expected_token;
    });
}

// The tokens of a text which is a list of numbers or an SVG path, with the separators between them, or `null` for any
// other text. A single number isn't a list, so its text is compared exactly.
function numbers_text_tokens(text: string): string[] | null {
    const tokens = text.split(TOKENS_SEPARATORS);
    const is_numbers_text =
        tokens.length > 1 &&
        tokens.some((token) => NUMBER_TOKEN.test(token)) &&
        tokens.every((token, index) => index % 2 === 1 || NUMBER_TOKEN.test(token) || PATH_COMMAND_TOKEN.test(token));
    return is_numbers_text ? tokens : null;
}

// The difference within which the channels of colors at a color path are the same.
const COLOR_CHANNEL_DIFFERENCE = 1;

// A color as a figure writes it: its format (its text without its channels), its channels (each from 0 to 255), and
// whether its hex digits are upper case (`null` if it has no hex letters).
interface ParsedColor {
    readonly format: string;
    readonly channels: readonly number[];
    readonly is_upper_case: boolean | null;
}

// A hex color: `#RRGGBB` or `#RRGGBBAA`.
const HEX_COLOR = /^#((?:[0-9a-fA-F]{2}){3,4})$/;

// A color of red, green and blue channels, with an opacity for `rgba`: `rgb(R, G, B)` or `rgba(R, G, B, A)`.
const RGB_COLOR = /^(rgba?)\((\s*\d+\s*),(\s*\d+\s*),(\s*\d+\s*)(,[^)]*)?\)$/;

// A color text, parsed, or `null` if it isn't a color of one of the formats.
function parsed_color(text: string): ParsedColor | null {
    const hex = HEX_COLOR.exec(text);
    if (hex !== null) {
        const digits = hex[1] as string;
        const bytes = digits.match(/../g) as string[];
        return {
            format: `#${"__".repeat(bytes.length)}`,
            channels: bytes.map((byte) => parseInt(byte, 16)),
            is_upper_case: /[A-F]/.test(digits) ? true : /[a-f]/.test(digits) ? false : null,
        };
    }
    const rgb = RGB_COLOR.exec(text);
    if (rgb === null) {
        return null;
    }
    const [, name, red, green, blue, opacity] = rgb as unknown as [string, string, string, string, string, string?];
    if ((name === "rgba") !== (opacity !== undefined)) {
        return null;
    }
    const channels = [red, green, blue];
    return {
        format: `${name}(${channels.map((channel) => channel.replace(/\d+/, "_")).join(",")}${opacity ?? ""})`,
        channels: channels.map(Number),
        is_upper_case: null,
    };
}

// Whether 2 colors are the same: the same format, and channels which differ by at most 1.
function is_same_color(actual: ParsedColor, expected: ParsedColor): boolean {
    return (
        actual.format === expected.format &&
        (actual.is_upper_case === null ||
            expected.is_upper_case === null ||
            actual.is_upper_case === expected.is_upper_case) &&
        actual.channels.every(
            (channel, index) => Math.abs(channel - (expected.channels[index] as number)) <= COLOR_CHANNEL_DIFFERENCE,
        )
    );
}

// The first difference between 2 arrays at a path, or `null`.
function arrays_difference(
    actual: readonly unknown[],
    expected: readonly unknown[],
    path: string,
    patterns: PathPatterns,
): FigureDifference | null {
    if (actual.length !== expected.length) {
        return { path: `${path}.length`, actual: actual.length, expected: expected.length };
    }
    for (const [index, item] of actual.entries()) {
        const difference = difference_at(item, expected[index], `${path}[${String(index)}]`, patterns);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// The first difference between 2 objects at a path, or `null`.
function objects_difference(
    actual: Readonly<Record<string, unknown>>,
    expected: Readonly<Record<string, unknown>>,
    path: string,
    patterns: PathPatterns,
): FigureDifference | null {
    const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort();
    for (const key of keys) {
        const key_path = path === "" ? key : `${path}.${key}`;
        if (!Object.hasOwn(actual, key) || !Object.hasOwn(expected, key)) {
            return { path: key_path, actual: actual[key], expected: expected[key] };
        }
        const difference = difference_at(actual[key], expected[key], key_path, patterns);
        if (difference !== null) {
            return difference;
        }
    }
    return null;
}

// The first difference between 2 binary arrays at a path, or `null`. A difference of values is at the index of the
// value, in the order of the bytes.
function binary_arrays_difference(
    actual: BinaryArray,
    expected: BinaryArray,
    path: string,
    patterns: PathPatterns,
): FigureDifference | null {
    if (actual.dtype !== expected.dtype) {
        return { path: `${path}.dtype`, actual: actual.dtype, expected: expected.dtype };
    }
    const actual_values = decoded_values(actual, path);
    const expected_values = decoded_values(expected, path);
    const actual_shape = shape_of(actual, actual_values.length, path);
    const expected_shape = shape_of(expected, expected_values.length, path);
    if (actual_shape.join(",") !== expected_shape.join(",")) {
        return { path: `${path}.shape`, actual: actual_shape, expected: expected_shape };
    }
    return arrays_difference(Array.from(actual_values), Array.from(expected_values), path, patterns);
}

// Whether 2 numbers at a path are the same.
function is_same_number(actual: number, expected: number, path: string, patterns: PathPatterns): boolean {
    if (actual === expected || (Number.isNaN(actual) && Number.isNaN(expected))) {
        return true;
    }
    const difference = Math.abs(actual - expected);
    if (difference <= RELATIVE_TOLERANCE * Math.max(Math.abs(actual), Math.abs(expected))) {
        return true;
    }
    return difference <= PIXEL_DIFFERENCE && patterns.pixel.some((pattern) => pattern.test(path));
}

// Whether a value is a Plotly binary array.
function is_binary_array(value: unknown): value is BinaryArray {
    return is_object(value) && typeof value.bdata === "string" && typeof value.dtype === "string";
}

// Whether a value is a JSON object.
function is_object(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The values of a binary array at a path, decoded from its bytes.
function decoded_values(binary_array: BinaryArray, path: string): ArrayLike<number> {
    const array_type = BINARY_ARRAY_TYPES[binary_array.dtype];
    if (array_type === undefined) {
        throw new Error(`${path}: a binary array of an unknown dtype: ${binary_array.dtype}`);
    }
    const bytes = Uint8Array.from(atob(binary_array.bdata), (character) => character.charCodeAt(0));
    if (bytes.length % array_type.BYTES_PER_ELEMENT !== 0) {
        throw new Error(`${path}: a binary array of ${String(bytes.length)} bytes of ${binary_array.dtype}`);
    }
    return new array_type(bytes.buffer);
}

// The shape of a binary array at a path, as its dimensions. Without a shape, it is a vector of its values. A shape is
// given as the text of its dimensions, separated by commas, or as an array of them.
function shape_of(binary_array: BinaryArray, n_values: number, path: string): number[] {
    const { shape } = binary_array;
    if (shape === undefined) {
        return [n_values];
    }
    if (typeof shape === "string") {
        return shape.split(",").map(Number);
    }
    if (Array.isArray(shape) && shape.every((dimension) => typeof dimension === "number")) {
        return shape;
    }
    throw new Error(`${path}: a binary array of an invalid shape: ${JSON.stringify(shape)}`);
}
