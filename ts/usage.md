---
title: Usage
---

# Usage

The package is `somegraphs`. Its entry is an ES module with its TypeScript declarations. A minified bundle,
`somegraphs.js`, is beside it, for direct use in a page. The declarations use the page's types (e.g. `HTMLElement`),
so a TypeScript project which uses them includes the `DOM` library.

{@includeCode test/consumer/consumer.ts#import}

The examples below are from a test, which the gate type-checks and runs against the packed package.

## Building a graph

Each class's constructor takes one options object, as the other languages take keyword arguments. A struct field takes
an instance, its options object, or a shorthand. A setter takes the same values as the constructor's option. Each value
is checked when it is given. A wrong one throws an {@link InvalidGraphError}, naming the field.

{@includeCode test/consumer/consumer.ts#build}

Each graph kind also has a builder, named by the kind in snake case without its `Graph`, followed by `_graph`:
{@link points_graph}, {@link line_graph}, {@link lines_graph}, {@link bars_graph}, {@link series_bars_graph},
{@link distribution_graph}, {@link distributions_graph} and {@link heatmap_graph}. It takes the fields of the graph's
data and its `configuration` in one options object, and returns the graph. So `points_graph({ x, y, configuration })`
is `new PointsGraph({ data: new PointsGraphData({ x, y }), configuration })`. Julia and Python have the same builders,
with the same keywords, generated from the schema.

A graph's `toString()` is its kind and a hint to show it, such as `PointsGraph (use .show() to show the graph)`. Every
language prints a graph so, and a graph which is the value of a notebook cell draws nothing.

## `to_wire` and `from_wire`

{@link to_wire} writes a value as a message: a JSON text and its binary buffers. {@link from_wire} reads one back, given
its type's name. Julia, Python and R read and write the same messages. A graph's `to_wire()` writes the graph, with
`graph` as its name in error paths.

{@includeCode test/consumer/consumer.ts#wire}

## The dtypes

Arrays of numbers are typed arrays. A field keeps a typed array of a dtype it takes, with no copy: `Float32Array`,
`Float64Array`, `Int8Array`, `Int16Array`, `Int32Array`, `Uint8Array`, `Uint16Array` or `Uint32Array` for numbers, and
the integer ones or a `Float64Array` of integers for integers and indices. The message uses the same dtype. A
`BigInt64Array` or a `BigUint64Array` is converted, since the wire has no 64-bit integers: to an `Int32Array`. For
numbers, one with a value which doesn't fit in an int32 becomes a `Float64Array` instead. A plain array of numbers
becomes an `Int32Array` if each number is an integer which fits in an int32, and a `Float32Array` otherwise. JS can't
tell `1.0` from `1`, so an array of whole floating point numbers becomes an `Int32Array` too. A hover shows an integer
in full, and a floating point number with 3 significant digits. Booleans are `boolean[]`, and strings are `string[]`.

{@includeCode test/consumer/consumer.ts#dtypes}

An array is never changed in place once it is in a graph. The renderer knows an array by the hash of its contents,
which it computes once for the array's life, so it would miss a change in place. A setter keeps a typed array it is
given, so copy an array out of WebAssembly memory or scratch memory before setting it. To change some values, set a
new array.

A graph's `show` and {@link place_heatmap} render from a snapshot of the graph: a {@link clone_sharing_data} of it,
taken before anything else. It has new structs, and shares the graph's arrays. So you may set any field of the graph
right after the call, also while the fonts load or the heatmap is placed, and the render doesn't see it. The snapshot
of `show` also has a copy of the placement and of the `buttons` it is given.

## Flipping the axes

Every graph class has 3 methods. `flip_axes` returns a new graph with the axes flipped, and the graph stays as it was.
`flip_axes_in_place` flips the graph's own axes and returns the graph. `clone_sharing_data` returns a clone of the
graph, with new structs, which shares the graph's arrays and matrices.

A points, line or lines graph swaps X and Y: their values, their axes, and their vertical and horizontal bands. Its
diagonal bands flip across the X = Y line. A diagonal band's line is Y = X + offset, with the low band below it and
the high band above it. So the low and the high bands swap, in both the data and the configuration. Each offset is
negated on a linear scale, and inverted on a log scale, where it is a fold. A points graph also swaps the X and Y of
its selection, and mirrors the directions of its labels (e.g. `UpDirection` becomes `RightDirection`). A heatmap graph
swaps its rows and its columns, and transposes its entries, the hover lines of its cells, and the `arrange_by` of each
side. The other graphs have no axes to flip, so their flips throw an {@link InvalidGraphError}.

### The flips' fixture

Every language's flips pass the flips' fixture. Its cases are the JSON files in `scripts/test/flips/` of this
package's repository, one file per case. A case's `inputs` are its `graph`, in the form of the puts' and copies'
fixture, with its whole `configuration`. It expects the flipped `graph` in the same form, or `"error": "invalid"` for a
graph which has no axes to flip. `make flips_fixture` records the fixture, and its tests run each case.

## Drawing a graph

A graph's `compile(options)` validates the graph, then lays it out as a Plotly figure. It is async, since it places a
heatmap graph first. A graph which can't be drawn rejects with an {@link InvalidGraphError}. Its message says what is
wrong, and its `path` names the field of the problem.

A graph's `validate()` validates the graph and lays nothing out. It checks the values the graph holds, as its `check`
does, so it catches what JavaScript code put in a plain field or in an array in place. Then it checks the data against
the configuration, as `compile` does. A problem which only the layout shows, such as a size too small for the
margins, passes it. The paths in its errors start with `graph`.

The figure comes with its sizes (a {@link GraphSizes}), in whole pixels, as it is laid out: the figure, the plot's
area, the data area and the part of it the data is drawn in, the net data area, and the smallest figure the graph fits
in. A figure whose configuration leaves its size free is laid out at Plotly's default size, 700 by 450 pixels. The
`size` of {@link CompileOptions} gives a width and a height for the free dimensions, each optional. A length left out
is Plotly's default. A given length for a dimension which the configuration fixes, by its `size` or its `data_size`,
is an {@link InvalidGraphError}. The figure grows if the graph needs more. A {@link PixelSize} holds whole pixels, so
building one of a fractional size fails. A graph's `show` gives the sizes of the figure it drew, as the shown graph's
`sizes`, and to its `on_sizes` option when they change.

A heatmap graph's {@link HeatmapGraph.data_size} gives the data size whose cells are of a size (see
{@link DataSizeOptions}). A cell may be less than a pixel, and a dimension may be left out. Set the result as the
figure's `data_size` to show the cells at this size. {@link HeatmapGraph.cell_size} is its reverse: the size of the
cells of a data size (see {@link CellSizeOptions}). The data area also holds the gaps between the groups of the shown
entries, so both place the graph first, and are async. Compute them again whenever the shown entries or their groups
change.

The figure, its sizes and the graph's kind (e.g. `"HeatmapGraph"`) are the fields of a {@link GraphFigure}. Its
`to_json()` gives the JSON text which Plotly reads. The rows of a matrix (e.g. the `z` of a heatmap) are one Plotly
typed array, `{"dtype": ..., "bdata": <base64>, "shape": ...}`. A graph rendered in a format is a {@link Drawing}: its
format, its content, its sizes and the graph's kind. Its content is bytes for a PNG or a PDF, and text for the other
formats. An HTML page has no sizes, since it lays out the graph at the size it is shown at.

A graph's `render({ format, size })` gives its {@link Drawing}. A PNG, an SVG or a PDF is drawn as a page shows the
graph, at the size its `compile` with the same `size` lays it out at. It needs a page with plotly.js. An HTML format
writes a page (see "Pages" below), and refuses any given length. A figure's `render({ format })` draws the figure at
its own size. It refuses HTML, which renders only from a graph.

A graph's `save({ format, size, base_path })` renders the graph, then saves the drawing. A drawing's
`save({ base_path })` saves it. In a page, a save is a download: the browser saves the file into its own download
folder, as the download button does. So a given `directory` is an {@link InvalidGraphError}, and so is a base path
with a directory part. The file's name is the base path plus the suffix of the format (e.g. `.png`). The default base
path is the graph kind's (e.g. `heatmap`). A base path which ends with the suffix of a format is an error. Saving a
file of the same name twice in a page is an error too. Pass another base path to save another file. The default format
is a PNG, and {@link set_figure_defaults} sets another.

A drawing's `show(element)` shows it in an element of a page, which may hold nothing else. A PNG and an SVG show as an
image at the drawing's figure size. A PDF shows in the browser's PDF viewer, in a frame which fills the element. The
viewer shows the page at 100%, which is the figure's size, with its PDF toolbar and margins around it. An HTML page
shows in a frame which fills the element. It returns a {@link ShownDrawing}, to close when the drawing is no longer
shown. Closing it removes the drawing from the element. Showing another drawing in the element replaces it.

The layout fits the texts of the figure, so it measures them. All the texts, hover labels included, are in the
`font_family` of the figure's configuration (see {@link FigureConfiguration}). Each text also has its own font: its
size, and whether it is bold and whether it is italic (see {@link FontConfiguration}). In a browser, a canvas measures
the texts (`measureText`) in the face the browser draws them with, so the layout fits whatever font the machine has.
Without a browser (e.g. in Node), give a measurer first with {@link set_text_measurer}. It measures a text in a font
(its size, bold and italic) in a font family (a CSS font-family list). It must pick the face of the family as a
browser would.

{@includeCode test/consumer/consumer.ts#figure}

### The wrapper shape's fixture

Every language's graph objects pass the wrapper shape's fixture. Its cases are the JSON files in
`scripts/test/wrapper_shape/` of this package's repository, one file per case. A case has its `inputs`, and its
`expected` result or `"error": "invalid"`. A case with `"error": "invalid"` must be refused, by an error of a caller's
mistake whose message is the language's own.

The inputs are the `function` (`compile`, `render`, `show` or `save`), the `graph` in the form of the puts' and copies'
fixture, and the arguments which the call gives: its `format`, its `size` (a width and a height, each `null` if it
isn't given) and its `base_path`. A show or a save may give the `default_format` which `set_figure_defaults` sets
before the call. `is_saved_twice` calls the show or the save a second time with the same arguments.

A show gives its `directory`, or the `default_directory` which `set_figure_defaults` sets before the call, so no case
depends on whether it runs in a notebook. A `null` directory saves nothing. A show renders the graph, saves the
drawing if the directory isn't `null`, returns the drawing, and displays nothing. A notebook displays a drawing only
when it is the value of a cell (see "The notebook outputs' fixture" below).

A compile expects the `graph_kind` and the `figure_size` of its figure. A render expects these, the `format` of its
drawing and its `content_type`: `bytes` for a PNG or a PDF, and `text` for the other formats. The figure size of an HTML
drawing is `null`. A save expects the `file_name` of its file, in the directory. A show expects the fields of a render,
and the `file_name` of the file it saved, or `null` if it saved none. `make wrapper_shape_fixture` records the fixture,
and its tests run each case. A page can't name a directory, so TS derives a show's result as the other languages' show
gives it.

### The figure

The sizes are those which the figure is laid out for. A dimension which the layout doesn't state (it is `null`) is laid
out at Plotly's default size, grown if the graph needs more. Plotly draws such a dimension at its own size, but the
sizes hold the one it is laid out for. With the same scale, the `used_data` is the part of the data area which the plot
is laid out in (see below). Plotly may shrink it again after a zoom.

In all the graphs, a `Log10Base` axis is a Plotly log axis. Vertical, horizontal and diagonal bands are lines across
the plot, and the fills between them, which are shapes of the layout. The legends and color bars are placed in the side
panel, right of the plot.

The traces have no hovers: Plotly draws no hover label for them (the `hoverinfo` of every trace is `none`), and the
figure holds no hover texts for them. A graph's `show` shows the hover of the hovered point, bar or cell, as described
below. The labels of the points of a points graph are the one exception (see below).

Each trace has a `uid`: the hex of a key of what it draws (its role, its item and its part). The layout's `uirevision`
is the hex of a key of the graph's kind, the scale configuration of each of its axes, the orientation of its values (if
it has one), its whole data, and the `range` and the `autorange` of each axis of the layout. So editing the figure's
title, or a title which the data gives, changes the `uirevision`. So does an edit of any field of the scale of an axis
(e.g. its `percent` or its `minimum`), and any other configuration edit which moves the ranges of the axes (e.g. an
axis at its `ZeroPosition`). Any other configuration edit (e.g. an axis' title, or a palette) doesn't. The ranges of a
heatmap with gaps depend on the figure's size, and so does its `uirevision`. When a figure of the same `uirevision`
replaces the shown one, Plotly keeps the user's zoom, and keeps each trace which the user hid hidden, by its `uid` (see
"The user's view" below).

The layout's `datarevision` is the hex of a key of the contents of every array of scalars and every typed array in the
figure's traces and layout, each with its path. An array which holds objects or arrays (e.g. the annotations of the
layout) is walked into, rather than hashed whole. So 2 figures of the same data and the same configuration have the
same `datarevision`, as do 2 figures whose labels of points are placed differently. Any change to the contents of an
array of data changes it (e.g. new colors after an edit of a palette). When a figure of the same `datarevision`
replaces the shown one, Plotly doesn't compute its data again, and ignores which of its arrays are new objects. No
trace attribute is a typed array, which Plotly would compare by identity whatever the `datarevision`. The hash of each
array is computed once for its life, so an array is never changed in place once it is in a graph, or in a figure.

In the scatter graphs (points, line and lines), with the same scale, Plotly keeps one unit the same length on both
axes. When both axes have explicit ranges and the figure's size is known (configured in both dimensions, or given by
the options), the plot area is laid out in the size Plotly would shrink it to, at its left and top.

In a points graph, each shown point is a marker. A point outside the explicit range of an axis is clamped to the plot's
border, as an arrow pointing toward its real place. The hover of a point shows its name and its hover lines. The
`customdata` of each marker is the (1-based) index of its point, so a selection can be mapped back to the points.

A border is a larger marker under its point, so it sticks out around it by its own size. An edge is a line between 2
points, drawn under the points or over them. Sizes data scales the sizes of the points, borders or edges. If all the
borders (or all the edges) are hidden, they aren't drawn at all: no traces, no legend and no color bar.

Categorical colors are a trace per category, which a categorical legend may show. Numeric colors are on a color axis,
which a color bar may show. Sizes data may be shown in a legend of sizes.

Points colored `by_density` are colored as by numeric colors data. Each point's value is the density of the shown
points around it, at their drawn positions. So along a log axis, the density is of the logs. The density is a Gaussian
kernel density on a grid of 256 by 256, with Silverman's bandwidth along each axis. It is divided by its largest value,
so the densest point has 1. A hidden point has 1, so it never moves the range of the colors.

A selection is a Plotly selection, which outlines it and highlights the points inside it.

A shown point with a label direction has a label: its name in a box, which is an annotation of the layout. The labels
are placed so they hide each other and the markers as little as possible. A label hovers as its point does. Its
annotation holds its point's hover text, which Plotly shows on the point's color when the label is hovered.

In a line graph, the line goes through the shown points, in the order of the data. A hidden point is left out, so the
line goes straight between the shown points around it. The points may be shown as markers. The hover of a point shows
its name and its hover lines. A filled line is filled down to the bottom of the plot. On a `Log2Base` Y axis, it is
filled down to a hidden line far below the plot. A line without a style isn't drawn, but its points and its fill are.

A lines graph draws each shown line as in a line graph, in the order of the data's `order` (if any), so later lines are
drawn over earlier ones. The hover of a point is the line's hover followed by the point's. The names of the lines may
be shown in a legend. Stacked lines are drawn on top of each other, in the order. Each line is given a point at every X
of every line: interpolated between its own points, or 0 before its first point and after its last one, where it steps
between 0 and its value at the same X. The Xs of a stacked line can't decrease. A stacked line which repeats an X steps
there, and so do the lines above it. Stacking fractions shows each line's part of the total (or its percent, on a
percent Y axis), so the Y axis spans 0 to 1 (or 100). A filled stacked line is filled down to the line under it.

A bars graph draws a bar per shown bar, in the order of the bars' `order` (if any), along the axis of the names of the
bars. The values may be vertical or horizontal. By default, a bar grows from 0, which the value axis then shows; on a
`Log2Base` axis, from the bottom of the plot. The hover of a bar shows its name and its hover lines. The colors of the
bars are as for the points of a points graph, except that a bars graph has no categorical legend. The value bands are
lines across the plot, and the fills between them. Each annotation shows a color per bar, along the bars, at the start
of the value axis, with its title. A categorical annotation may have a legend of its own, and a numeric one a color
bar.

A series bars graph draws each shown series as a bars graph draws its bars, in the order of the data's `order` (if
any). The bars of a series are in its color. A bar which the shared mask or its series' mask hides is left out. The
hover of a bar is the series' hover, then the shared hover of the bar, then the series' hover of the bar. By default,
the series are groups of bars side by side. The names of the series may be shown in a legend; only the named series
are in it. Stacked series are drawn on top of each other, in the order. Stacking fractions shows each bar's part of the
total of its position (or its percent, on a percent value axis), so the value axis spans 0 to 1 (or 100). Separate
sub-graphs draw each series on a value axis of its own, titled by its name. Mirrored series are pairs, whose 1st series
grows away from the 2nd one, on two value axes of the same range. A pair with a hidden side still draws its other side.
When all the pairs share the same two value axes, the annotations are between them.

A distribution graph draws the values of its distribution which its mask shows, along the value axis, in its style.
Plotly computes the density of a curve or a violin, the quartiles and outliers of a box, and the bins of a histogram. A
cumulative curve is a line through the values in ascending order. Each point is at the count of the values up to it
(or down to it, if descending), maybe as a fraction or a percent. A run of equal values is drawn by its two ends. A
filled cumulative curve is filled down to the value axis. An unfilled curve, violin or box has a fill of no color. The
hovers are shown only on the values drawn as points: along a cumulative curve, and on the outliers of a box. So a box
without outliers or a histogram can't have hovers. The density axis shows the counts of a histogram or of a cumulative
curve, and has no ticks otherwise. Plotly picks whatever end of the density range of a histogram isn't given. On a
`Log10Base` value axis, Plotly is given the log values, on a hidden linear axis, so it computes the distribution of the
logs. A twin Plotly log axis over it shows the ticks of the real values. The cumulative bands are lines across the plot
at fractions of the counts, and the fills between them.

A distributions graph draws each shown distribution as a distribution graph draws its distribution, in the order of the
data's `order` (if any), on a shared value axis. The densities of all the distributions have the same scale. By
default, each distribution is a separate sub-graph along the density axis, with a density axis of its own. The value
bands are drawn in each sub-graph. The name of each distribution is shown beside its sub-graph. The series axis may
have a title, past the names. Overlaid distributions share one density axis, and are drawn over each other, in the
order. Overlaid histograms are half-transparent. The names of overlaid distributions may be shown in a legend; only the
named distributions are in it. The box styles can't be overlaid.

A heatmap graph draws a rectangle of color per cell of its matrix. Its rows are along the vertical axis, and its
columns along the horizontal one. Each side shows its shown entries in the order of the placement. The `origin` says at
which end of each axis the first entry is. The names of the entries (if any) label them. Alternating names put every
other label on the far side of the plot, and each label has its tick mark on its own side. Each annotation of a side
shows a color per entry, beside the heatmap, at the near side of the plot. A side which shows a dendrogram draws the
placement's tree of its shown entries at the far side of the plot, in the order the entries are shown. A dendrogram's
line without a style isn't drawn. A gap between the groups (or the subgroups) of a side is blank, across the heatmap
and the side's annotations. The colors are Float32 values on a color axis, which caps them at its range, and which a
color bar may show. The `z` of the heatmap trace is an array of its rows, each a `Float32Array` of the colors of its
cells, with `NaN` in the gaps. So the figure isn't plain JSON. The hover of a cell shows its hover lines, then the
hovers of its row and of its column. The hover of an entry's color in an annotation shows the entry's hover.

## Showing a graph

A graph's `show(element, options)` draws the graph in an element of a page, with Plotly. It returns a
{@link ShownGraph}, to close when the graph is no longer shown. Its options are a {@link ShowOptions}. First, the graph
is validated, and the fonts which its figure bundles (see `FigureConfiguration.fonts`) and its texts use (see
`BundledFont`) are loaded into the page: from their bytes if the options give them. Otherwise, they are fetched from
their URLs. Either way, their bytes are checked against their integrity. A heatmap graph without a placement in the
options is placed by {@link place_heatmap}. Then the graph is drawn, measuring its texts in these fonts.

Each dimension which the graph's configuration leaves free (it gives neither its `size` nor its `data_size`) is of the
element's client size (inside its borders), but never less than the graph needs. A dimension which the configuration
gives keeps its size. The element may hold nothing else. The graph is laid out at each size of its element, as an HTML
page is at each size it is shown at. So the `size` option may give no length: a given length is an
{@link InvalidGraphError}. The figure is drawn again whenever the element's client size changes, at most once per
animation frame.

The shown graph's `sizes` are those of the latest figure which Plotly drew (as `compile` gives them). The `on_sizes`
option (if any) is called with them once the figure is first drawn, before `show` returns. It is called again each
time a resize draws a figure with other sizes. A zoom, a pan, or placing the labels of the points again keeps the
sizes, so it doesn't call it. It isn't called once the graph is closed or replaced.

### The user's view

The user's view is the ranges which a zoom, a pan or a reset of the axes shows, and the traces which a click on the
legend hid. Plotly keeps it when the figure is drawn again: after a resize, when the labels of the points are placed
again, and when a graph shown next in the element has the same data, the same scale configuration of each axis, and
the same ranges of its axes. So a configuration edit which keeps the scales and the ranges (e.g. an axis' title, or a
configured palette) keeps the view. A data edit resets it. So does an edit of any field of the scale of an axis (e.g.
its percent, its minimum or its log base), a configuration edit which moves the ranges (e.g. an axis at its
`ZeroPosition`), another kind of graph, or another orientation of the values (see the figure's `uirevision`). The
figure's title is data, and so are the titles which the data gives, so editing one resets the view. A host which wants
a fresh view closes the shown graph before it shows the next one. A trace which is new to a hidden group of the legend
(e.g. the clamped points of a hidden category) is shown until it is clicked, as Plotly does.

A double click on the plot resets the axes to the ranges of the figure which Plotly drew first in the element. A graph
shown next which resets the view is drawn fresh (see below), so a double click returns to its ranges. A resize keeps the
view. Each axis which the user zoomed or panned keeps its range, and every other axis shows the range for the new size.
After a resize, a double click returns to the ranges of the size the graph was shown at. The ranges differ by the size
only for a heatmap with gaps.

The label of a point of a points graph is shown only while the trace of its point is shown. Hiding or showing a label
doesn't move the other labels.

A zoom, a pan or a reset of the axes keeps the margins and everything else, as in Plotly. Only the labels of the points
move: they are placed again for the ranges which the axes show, also when Plotly keeps the user's zoom in a figure drawn
again. The labels are placed again only when the size of the data area or the ranges differ from those of their last
placement. A click on an end of an axis opens no box to type the end in, since the graph's configuration sets an axis'
range.

The line of an axis which is drawn across the plot (at a `MinimumPosition`, a `ZeroPosition` or a `ValuePosition`)
stays at its value of the other axis through a zoom or a pan. While that value is out of view, the line is at the
nearest edge of the plot. The lines move in the same draw as the labels of the points.

### Drags, selections and hovers

A drag which starts inside the plot area zooms, pans or selects there. This holds also over the line of an axis inside
the plot area (e.g. at the other axis' zero), where Plotly's drag box of that axis would take the drag. So such an axis
can't be dragged by its middle or its ends.

No drag box of the axes of a subplot (the middle or an end of an axis, or a corner) lies over a drag box of another
subplot. So a subplot which shares an axis with another (e.g. a dendrogram and its heatmap, or the stacked subplots of
series bars) can't be dragged by its corners. Its axes can still be dragged by their middles and their ends.

The log axis of a distribution is a twin axis. It is drawn over a hidden linear axis of the logs of the values, and
always shows its range. A drag of the middle or an end of the axis drags the linear axis, and a zoom or a pan moves
both. The log axis follows the linear axis in the same draw as the labels of the points and the lines of the axes.

Inside a drawn selection (one the graph gives, see {@link SelectionData}, or one the user draws), every gesture acts on
the plot, as outside it. A drag zooms, pans or selects. The wheel zooms. A double click resets the axes in the zoom or
the pan mode, and clears the selection in the box or the lasso mode. The points show their hovers. A box or a lasso
drawn there replaces the selection. The mouse can't move, resize or delete a selection.

`show` gives each selection which the user makes in a points graph to its `on_selection` option. A selection is a box
(Plotly's box select) or a polygon (its lasso select). It is a {@link SelectionData} in the units of the graph's `x`
and `y` data, so it can be the graph's own `selection`. It holds no pixels and no points: the host finds the points
inside it from its own data. A clear of the selection (e.g. by a double click) gives null.

The traces of the figure have no hovers. Instead, the hover of the point, bar or cell closest to the mouse is built when
it is hovered, and shown in a label which Plotly draws itself, as it would draw it for the point. The label is filled
with the color the point is drawn in, as Plotly's own label is. A point without a hover shows no label. The labels of
the points (their names in boxes) are the one exception: the figure holds the hover text of each, and Plotly shows it
when the label is hovered. Placing the labels again keeps their hover texts.

### The Plotly toolbar

A host adds its own buttons to the Plotly toolbar by the `buttons` option (e.g. an "Edit" button). Each is a
{@link ShownGraphButton}: a name, a title (its tooltip), an icon (an SVG path in a box, as Plotly's icons are) and an
`on_click`, which gets no arguments. They follow the download button, in their order. Clicking one calls its
`on_click`. Their names are unique, and none is `download`. A name of a button which isn't unique, or which is
`download`, fails the call.

The Plotly toolbar's download button (an arrow down into a tray, with the tooltip "Download plot") replaces Plotly's
own, whose icon is a camera. It shows a menu of the formats: "PNG", "PDF", "SVG", "HTML" and "Standalone HTML". The
file's name is the last part of the `base_path` option, plus the format's suffix in `FILE_SUFFIXES` (e.g.
`.standalone.html`). A PNG, an SVG and a PDF hold the figure as it is shown, with the user's view, at its size. They
are the files which a graph's `render` and `save` make: their texts are in the fonts which the figure bundles, which
Plotly's own PNG lacks. An SVG and a PDF hold the subsets of these fonts, so they need the subsetter code, and a PDF
also the PDF code, which the page loads unless it has them.

"HTML" and "Standalone HTML" write the graph as a small page or a standalone page (as an HTML `render` does), with its
placement and the `base_path` option. The page shows the graph afresh, without the user's view. Only a page which loads
the classic-script bundle `somegraphs.iife.js` by a script element can write them: by its `src` with its `integrity`,
or inline in a standalone page. A standalone page holds the bundle's text, and plotly.js's: that of the page's own
Plotly element, or else fetched from jsDelivr. A download which fails shows its error in an alert, and the shown graph
stays as it is.

A host which shows a static image of a graph gives it the same buttons with {@link show_plotly_toolbar}. It puts a row
which looks like the Plotly toolbar over the image's element. The row has the download button, with the same menu, then
the host's `buttons`. Choosing a format in the menu calls the `on_download` option with it (a {@link DrawingFormat}),
and the host writes the file.

### Showing the next graph

The element may show a graph already, from an earlier `show`. The new graph replaces it only once its figure is built:
then the earlier graph is closed, and the new one is drawn. If the same plotly.js drew the earlier graph, and the new
figure keeps the user's view (it has the same `uirevision`), the new figure is drawn over it (by Plotly's `react`).
Otherwise the earlier figure is removed first (by Plotly's `purge`), and the new one is drawn fresh. Removing a figure
also removes the handlers of Plotly's events which a host attached (by Plotly's `on`). The handlers of the element's DOM
events stay. So a host attaches its handlers of Plotly's events again after each `show`. If Plotly fails to draw, the
new graph is closed. A failure before that keeps the earlier graph (see "Errors" below).

Plotly draws in an element one call at a time, since a call while another is pending may show the ranges of an earlier
figure. A draw which is needed while Plotly draws (e.g. to place the labels again after a zoom, after a resize, or of a
graph shown next) waits until Plotly is done. The draws which wait are done as one, of what is shown then.

With the same scale, Plotly lengthens the ranges of a points graph, which may move its labels and the lines of its axes
which are drawn across the plot. So a graph with the same scale and such labels or lines, when it is drawn fresh, may
be drawn again at once. The element is hidden (its inline `visibility` is `hidden`) until then, so the user sees only
the final figure. Then the element's own inline `visibility` is restored, also if Plotly fails to draw, and `show`
returns. Once a graph is drawn, the page starts loading the code which only the downloads need (the PDF code and the
subsetter code), unless it has that code.

The figure's `datarevision` tells Plotly whether its data changed. So drawing it again after a resize which keeps its
arrays, after a configuration edit which keeps them (e.g. the background color), or to place the labels of its points
again doesn't compute its data again.

Only the latest `show` on an element changes it. A call is stale if a later call on the same element started before
this one drew. A stale call draws nothing, and shows no error box. If it succeeds, it gives a shown graph which is
replaced already, so closing it throws. If it fails, it still throws its error. A call which drew its figure before a
later call started keeps the figure: the later call replaces it, or shows its error box over it.

## Pages

A graph's `render` in the format `"StandaloneHtmlFormat"` or `"HtmlFormat"` writes it as an HTML page. It takes the
files of the page from the bundle, so it needs `somegraphs.iife.js` loaded by a classic `<script>` element. When the
page loads, it calls {@link show_page}. This shows the graph filling the window, and draws it again when the window
is resized. The page's `<body>` holds where the graph's data is drawn as its `data-left`, `data-top`, `data-width`
and `data-height` attributes, in whole pixels from the figure's top-left corner. They follow the window's size. Any
error (e.g. an invalid graph) is shown in the page, in an error box (see "Errors" below). A page is standalone or
small:

- A standalone page (`"StandaloneHtmlFormat"`) holds plotly.js, the classic-script bundle `somegraphs.iife.js`
  (which defines the global `SomeGraphs`), the PDF code `somegraphs.pdf.js` (which defines the global
  `SomeGraphsPdf`), the subsetter code `somegraphs.subset.js` (which defines the global `SomeGraphsSubset`) and the
  graph. So it works offline, e.g. from a `file://` URL.
- A small page (`"HtmlFormat"`) holds only the graph. It loads plotly.js and `somegraphs.iife.js` from jsDelivr,
  each at an exact version. The browser checks each file by its subresource integrity. Without these files
  (e.g. offline, or if a file was changed), the page shows an error box which says "This graph needs an internet
  connection; use the standalone HTML export instead." The page logs the errors in the browser's console.

A figure may bundle fonts: the `fonts` of its configuration (see {@link BundledFont}). Each is one face of a family
(bold or not, and italic or not), the URL of its file, and the file's subresource integrity. A family with several faces
has a font per face. The URL is `http:` or `https:`. A page served over `https:` (e.g. a notebook's) can't fetch an
`http:` font, so its fonts must be `https:`. Before a graph's `show` draws the graph, it loads the fonts which
the figure's texts use into the page. So the texts are drawn and measured in them. The texts use the regular face (the
hover labels are in it), and the face of each font of the configuration (see {@link FontConfiguration}), whether its
part is shown or not. A text in a face which the figure doesn't bundle is drawn in a face which the browser synthesizes
from the nearest bundled face. Each font is fetched, and the page checks its bytes against its integrity. The page
computes the hash itself, so this works in any page, even one served over plain `http:`. The server of the font must
allow the page's origin, e.g. by `Access-Control-Allow-Origin: *`, as jsDelivr does. A font which doesn't load (e.g.
offline, or if its file was changed) is an error, which the page shows.

A standalone page holds the bytes of each font which its figure uses, so it loads them without a request. It checks
them against their integrity as it loads them. A small page holds none, so it loads them from their URLs. Without
bundled fonts, the browser draws the texts with the machine's fonts, and the layout measures them in the same fonts.

The download button of a shown graph also writes the graph as a small page or a standalone page. The bundle
holds both templates for this. It takes its own integrity from the script element which loaded it: the `integrity` of
a script loaded by its `src`, or the `data-integrity` which the build writes in the standalone template. So a page
which loads `somegraphs.iife.js` by its `src` gives it its `integrity`. A page which loads this package as a module
can't write pages, and the download shows an alert. A standalone page which the button writes also holds the PDF code
and the subsetter code. The bundle takes their texts from the shown page, or else fetches `somegraphs.pdf.js` and
`somegraphs.subset.js` from beside `somegraphs.iife.js` and checks their integrities.

Only the downloads need the PDF code and the subsetter code. The button's SVG needs the subsetter code, and its PDF
needs the PDF code. Its PNG needs neither. A page which loads this package as a module can't load them, so there the
download of an SVG or a PDF shows an alert. A page which loads `somegraphs.iife.js` by its `src` loads both from beside
it once a graph's `show` drew the graph, so after the graph's fonts. The two load in parallel.
The subsetter code's fetch has a high priority, for browsers which honor one. A download waits for the code it needs.
A page which holds the code (a standalone page) loads nothing.

### Errors

A graph's `show` shows any failure (validating the graph or the options, loading a font, placing a heatmap, or
drawing) in its element, in an error box (by {@link show_error}), then throws it. The box has the title "This graph
can't be drawn". Then it says the kind of the error: an invalid graph ({@link InvalidGraphError}), a font which can't
be loaded ({@link FontLoadError}), or an internal error. The box of an invalid graph also shows the field's path. Last
is the message, in a monospace block which keeps its line breaks and can be copied. The box is plain DOM with inline
styles, readable in light and dark color schemes.

If the element shows a graph already, a failed `show` keeps that graph, dimmed under the box. The graph still follows
the element's size, and closing it removes the box too. The next `show` on the element which succeeds removes the box,
and replaces the graph. It also removes the box of an element which shows no graph. A host shows its own errors (e.g.
of a data source) in the same box with {@link show_error}.

Only the latest `show` on an element changes it. An earlier call which finishes later draws nothing and shows no box.
It still throws its own error, if it has one.

### The page templates

The templates are `somegraphs.standalone.html` and `somegraphs.small.html`, beside the bundles. Every language writes a
page the same way: it replaces each placeholder of the template by its value, as plain text. Each placeholder is an
HTML comment, which the template holds once. No value can hold a placeholder, so the replacements may be done in any
order. (In JavaScript, `replace` and `replaceAll` treat `$` in a replacement string as special, so give them a function
instead.)

The standalone template holds all the placeholders below. The small template holds only `<!--SOMEGRAPHS_TITLE-->`,
`<!--SOMEGRAPHS_NOTEBOOK_PART-->`, `<!--SOMEGRAPHS_BASE_PATH-->`, `<!--SOMEGRAPHS_GRAPH-->` and
`<!--SOMEGRAPHS_PLACEMENT-->`, whose values are the same in both.

| Placeholder                       | Value                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `<!--SOMEGRAPHS_TITLE-->`         | The plain text title, with `&`, `<`, `>` as `&amp;`, `&lt;`, `&gt;`; or nothing. |
| `<!--SOMEGRAPHS_PLOTLY-->`        | The text of a plotly.js 4.x bundle which defines the global `Plotly`, as is.     |
| `<!--SOMEGRAPHS_BUNDLE-->`        | The text of `somegraphs.iife.js`, as is.                                         |
| `<!--SOMEGRAPHS_PDF-->`           | The text of `somegraphs.pdf.js`, as is.                                          |
| `<!--SOMEGRAPHS_SUBSET-->`        | The text of `somegraphs.subset.js`, as is.                                       |
| `<!--SOMEGRAPHS_NOTEBOOK_PART-->` | Nothing, or the text of `somegraphs.notebook_part.html` in a notebook output.    |
| `<!--SOMEGRAPHS_FONTS-->`         | The fonts text of the figure's bundled fonts.                                    |
| `<!--SOMEGRAPHS_BASE_PATH-->`     | The base path of the page's downloads as a JSON string, or `null`.               |
| `<!--SOMEGRAPHS_GRAPH-->`         | The page message of the graph.                                                   |
| `<!--SOMEGRAPHS_PLACEMENT-->`     | The page message of a heatmap graph's placement, or `null`.                      |

The base path names the files which the page's download button writes: each file's name is the base path's last
part, plus the format's extension. A host's save gives its own base path, so the downloads of a saved page have the
saved file's name. A page whose base path is `null` uses the graph kind's default (see `DEFAULT_BASE_PATHS`). The
JSON string is in the JSON form of a page (see below).

Every host writes the placement of a heatmap graph, so the page doesn't place the graph each time it opens. A graph of
another kind has `null`. An HTML `render` places the graph itself (see {@link place_heatmap}). A host without
placement code gets the placement from its driver's `place_heatmap` call (see below). Its first call starts Chrome,
as a first static export does. So saving a heatmap's page needs the driver, and saving the page of any other graph
doesn't. A page whose heatmap graph has the placement `null` places the graph itself when it shows it.

A host which has no title of its own writes `<!--SOMEGRAPHS_TITLE-->` as nothing. Then the page titles itself when it
opens, by the figure's title as plain text: Plotly's tags are removed (`<br>` becomes a space) and its entities are
decoded. A figure without a title gives "SomeGraphs graph".

The plotly.js bundle is `plotly.min.js` of the `plotly.js-dist-min` package. This package depends on it, at the exact
version which the small page loads. So installing this package also installs that file.

The small template holds the URLs and the integrities of its files. The build writes them from the very files: plotly.js
is `plotly.min.js` of the pinned `plotly.js-dist-min`, and `somegraphs.iife.js` is that of this package's version. The
template also holds the code of the error box, which the build writes from the source of {@link show_error}'s box.

The standalone template holds the integrity of this package's `somegraphs.iife.js`, which the build writes. So the
value of `<!--SOMEGRAPHS_BUNDLE-->` must be that very file.

A page message is `{"message": <wire JSON>, "buffers": ["<base64>", ...]}`. Its `message` is the JSON text of the
value's wire form (see {@link to_wire}), as is. Its `buffers` are the wire form's binary buffers in order, each in
base64. Then every `<` in the message's text is written as its JSON escape: a backslash, then `u003c`. A `<` can
only be inside a JSON string, so this keeps the same JSON. The page reads the graph with `from_wire("Graph", ...)`,
and the placement with `from_wire("HeatmapGraphPlacement", ...)`.

The fonts text is `{"<url>": "<base64>", ...}`. It holds the bytes of the file of each font which the figure bundles and
uses (see above), in base64, by the font's URL as the figure gives it. The fonts are in the order the figure lists
them, and each URL is there once. A figure without fonts gives `{}`. The text is in the JSON form of a page (see
below). To get the bytes, a host fetches each font. A host fails if it can't get the bytes of a font. It needn't
check them. The page checks the bytes of each font against its `integrity` when it opens, and shows an error if they
aren't of it. The integrity is `sha256-`, `sha384-` or `sha512-`, then the base64 of that hash of the bytes.
An HTML `render` fetches the fonts itself.

The JSON form of a page is the form which JavaScript's `JSON.stringify` writes, so a page has the same bytes in every
language. It has no spaces. A string escapes only `"` and `\`, and the control characters: `\b`, `\f`, `\n`, `\r` and
`\t` as these, and any other as a backslash, `u` and 4 lowercase hex digits. Any other character is written as it is,
including `/` and the characters outside ASCII. Then every `<` is written as its JSON escape, as in a page message.

A script is in a standalone page as is, inside a `<script>` element. So it must not hold `</script` (in any case), nor
`<!--` followed by `<script`. The build checks that `somegraphs.iife.js`, `somegraphs.pdf.js`, `somegraphs.subset.js`
and `plotly.min.js` of the pinned version hold neither. So a host inlines them as they are, without checking them. A
page is written as UTF-8.

### The notebook templates

A notebook shows a drawing as one `text/html` output. A host writes it from a notebook template, beside the bundles,
as it writes a page from a page template. A notebook template may hold a placeholder more than once, so a host
replaces every one.

| Template                         | The output of                                        |
| -------------------------------- | ---------------------------------------------------- |
| `somegraphs.notebook_page.html`  | An HTML drawing: its PNG, and its page in an iframe. |
| `somegraphs.notebook_image.html` | A PNG or an SVG drawing, as an image.                |
| `somegraphs.notebook_pdf.html`   | A PDF drawing: its PNG, and an iframe of the PDF.    |

| Placeholder                | Value                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `<!--SOMEGRAPHS_ID-->`     | The output's id: a hash of its PNG and its page (see below).                           |
| `<!--SOMEGRAPHS_IMAGE-->`  | The image's bytes as a base64 data URI, of the type `image/png` or `image/svg+xml`.    |
| `<!--SOMEGRAPHS_WIDTH-->`  | The figure's width in pixels, rounded up to an integer.                                |
| `<!--SOMEGRAPHS_HEIGHT-->` | The figure's height in pixels, rounded up to an integer.                               |
| `<!--SOMEGRAPHS_PAGE-->`   | The page, with `&`, `<`, `>`, `"`, `'` as `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#x27;`. |
| `<!--SOMEGRAPHS_BASE64-->` | The base64 of the PDF's bytes.                                                         |

The output of an HTML drawing holds the drawing's PNG, which the host renders for it, and the drawing's page. The page
is the drawing's standalone or small page, with the text of `somegraphs.notebook_part.html` as its
`<!--SOMEGRAPHS_NOTEBOOK_PART-->`. The output shows the PNG until the page shows the graph or an error box. A notebook
which drops the iframe, such as an untrusted one, shows only the PNG.

The id of an HTML drawing's output is the first 32 hex digits of the SHA-256 of the PNG's bytes followed by the page's
text in UTF-8. So the same drawing writes the same output, and a saved notebook doesn't change when it runs again.
Equal outputs have the same id. Each output's style hides only its own PNG, so this is harmless.

The output of a PDF drawing also holds the drawing's PNG, which the host renders for it. Its script frames the PDF
and hides the PNG. A notebook which drops scripts, such as an untrusted one, shows only the PNG.

A `Drawings` shows as one output: the output of each of its drawings, in order. A single PDF drawing shows as its
`somegraphs.notebook_pdf.html` output, as inside a `Drawings`.

### The notebook outputs' fixture

Every language's display of a drawing passes the notebook outputs' fixture. Its cases are the JSON files in
`scripts/test/notebook_outputs/` of this package's repository, one file per case. A case's `inputs` give the value of
a cell: a single `drawing`, or the `drawings` of a `Drawings`, in order. A drawing has:

- `format`: its {@link DrawingFormat}.
- `content`: its bytes in base64 for a PNG or a PDF, and its text for the other formats.
- `figure_size`: the `width` and the `height` of its figure, or `null` for an HTML drawing.
- `notebook_png`: for an HTML or a PDF drawing which was rendered in a notebook, the PNG of its graph, as its
  `content` in base64 and its `figure_size`. Otherwise `null`.
- `notebook_page`: for an HTML drawing which was rendered in a notebook, its page for the notebook. Otherwise `null`.

The contents are short stand-ins, since a display doesn't read them. A case's `expected` is the value's one `output`,
as its `mime_type` and its `text`, or `null`. A single PNG drawing is its `image/png` output, whose text is its bytes
in base64. A single SVG drawing is its `image/svg+xml` output, whose text is its SVG. Any other value is one
`text/html` output, filled from the notebook templates as above. A `Drawings` with no drawings is an empty one.

An HTML or a PDF drawing which wasn't rendered in a notebook has no PNG. A value which holds one has `null` as its
output: it shows only as its plain text, with no error. A language's plain text of a value is its own. `make
notebook_outputs_fixture` records the fixture, and its tests fill each case's output from the templates.

### The page fixture

Every language's page writer passes the page fixture. Its cases are the JSON files in `scripts/test/pages/` of this
package's repository, one file per case. A case has its `inputs` and its `expected` page text. The inputs are:

- `template`: the text of the page template.
- `is_standalone`: whether the page is standalone.
- `title`: the title, or `null` for none.
- `base_path`: the base path of the page's downloads, or `null`.
- `graph`: the wire form of the graph, as its JSON text `json` and its `buffers` in base64.
- `placement`: the wire form of a heatmap graph's placement in the same way, or `null` for a graph of another kind.
- `fonts`: the bytes of each font which the figure bundles, in base64, by its URL. It is `{}` for a small page.
- `plotly`, `bundle`, `pdf` and `subset`: short stand-ins for the texts of the scripts, or `null` for a small page.
- `notebook_part`: the text of `somegraphs.notebook_part.html` for the page of a notebook output, or `null` for the
  page of a file.

From these inputs, a page writer writes exactly the `expected` text. It writes the graph's `json` as it is, since the
wire JSON of each language is tested on its own. It reads the graph to pick the fonts which the figure uses, as it
does for any page. `make page_fixture` records the fixture by TS's page writer, and its tests check each case.

## Templates of names and titles

A file name or a title of a graph is a template over the graph's parameters, such as `{x_gene}_vs_{y_gene}`.
{@link fill_template} takes the template, then its options: the values of the parameters, the purpose, and the axis of
a file name. There are 3 purposes (see {@link TemplatePurpose}): `FileNamePurpose`, `TitlePurpose` and
`DescriptionPurpose`. A template names them `file_name`, `title` and `description`. The rules:

- `{name}` puts in the value of the parameter `name`. Other text stays as it is.
- A value is a string, a number, a list of names, a part, or a list of parts. A number is written in its shortest form
  which reads back the same, as JavaScript's `String` writes it: `100`, `1.5`, `1e+21`.
- A list of names declares the word which counts it, such as `types`. Up to 2 names are named, and more are counted. A
  file name gets `of_A_B` or `of_3_types`, a title `A, B` or `3 types`, and a description `of types A, B` or
  `of 3 types`. Plain `{name}` takes the form of the purpose. `{name:file_name}`, `{name:title}` or
  `{name:description}` takes the named form.
- A part, such as a gene selection or an entry filter, has its own template for each purpose, and its own parameters.
  It is filled by its template of the purpose. A list of parts is joined by `_` in a file name, and by a space
  otherwise.
- An optional section `[...]` drops out when a list inside it is empty. Sections don't nest.
- Only a file name is made safe. Each character (a Unicode code point) other than an ASCII letter, a digit, `_`, `.` or
  `-` becomes `_`. When the graph has an axis, `.<axis>s` is added first, as in `.metacells`.

A template is an error if its syntax is wrong, if it names a parameter which isn't given, or if it gives a form to a
value which isn't a list of names. So is an axis for a title or a description.

### The template filler's fixture

Every language's template filler passes the template filler's fixture. Its cases are the JSON files in
`scripts/test/template_filler/` of this package's repository, one file per case. A case has its `inputs`, and its
`expected` text or `"error": "invalid"`. A filler must refuse a case with `"error": "invalid"`, by an error of a
caller's mistake whose message is its own. The inputs are the `template`, its `parameters`, the `purpose` (such as
`"TitlePurpose"`), and the `axis` of a file name (or `null`). In the parameters, a list of names is
`{"names": [...], "counted": "..."}`. A part is
`{"templates": {"FileNamePurpose": ..., "TitlePurpose": ..., "DescriptionPurpose": ...}, "parameters": {...}}`. A
list of parts is an array. `make template_filler_fixture` records the fixture, and its tests fill each case.

## Sinks and puts

A put writes data into a graph through its sinks. A sink is a view of the graph (such as `x_axis_vector_fields()`), a
half of a view (its `data` or its `configuration`), a side of a heatmap, or a leaf. A leaf is a values field, an
entities field or an arrangement field of the data. An array of sinks is a collection. A put reaches each leaf once.
So entities which 2 views share get one hover line. A part isn't a sink. Give one of its roles or its entities instead.

- {@link put_vector_data} sets the values and their title. It also adds the values as a hover line of the entities,
  unless `is_hovered` is `false`. The `hover_title` sets the title of the hover line apart from the values' title.
- {@link put_matrix_data} does the same for the entries of a matrix and the hovers of its cells.
- {@link put_vector_names_data} and {@link put_matrix_names_data} name the entities. The matrix put takes
  `name_per_row` and `name_per_column`. Entities which have names already must have the same names.
  {@link get_vector_names_data} returns the names, or `null`. {@link get_matrix_names_data} returns `name_per_row` and
  `name_per_column`, each `null` if they have none.
- {@link put_vector_mask_data}, {@link put_vector_order_data} and {@link put_vector_tree_data} set the mask, the order
  and the clustering tree.
- The `add_hovers` method of entities adds a hover line of texts to them: {@link VectorEntitiesData.add_hovers} and
  {@link MatrixEntitiesData.add_hovers}.
- {@link put_entities_data} and {@link put_arrangement_data} copy entities or an arrangement into the sinks. The copies
  share the arrays.
- {@link put_placement} puts a computed placement into one side of a heatmap, such as `await other.placement()` of a
  side of another heatmap. The side is then placed exactly as the placement says. It also clears the side's inputs
  which then have no effect: its tree and order sources, linkage and metric, its `order_by` values and `arrange_by`
  matrix, and its groups and subgroups whose gap is 0.

A vector put refuses a matrix sink, and a matrix put refuses a vector sink. The puts don't check the lengths of the
arrays. Rendering checks them.

The types of the sinks are those of SomeGraphs.jl and somegraphspy:

- {@link VectorDataLeaf}, {@link MatrixDataLeaf}, {@link DataLeaf} and {@link ConfigurationLeaf} are the leaves, and
  {@link AnyLeaf} is either.
- {@link DataContainer} and {@link ConfigurationContainer} are what holds the leaves of data or of configuration: a
  view, its half, or a side of a heatmap. {@link AnyContainer} is either.
- {@link DataSink}, {@link ConfigurationSink} and {@link AnySink} are one sink which a put writes data,
  configuration, or either into.
- {@link Sinks} is one {@link AnySink}, or an array of them.
- {@link VectorDataSinks} is what a vector put takes: every {@link Sinks} but a {@link MatrixDataLeaf}.
  {@link MatrixDataSinks} is what a matrix put takes: every {@link Sinks} but a {@link VectorDataLeaf}. So the
  types refuse a leaf of the other shape too.

A graph doesn't own its arrays. Don't change an array in place once you give it to a put, or once you read it from a
graph (see "The dtypes"): write a new array instead. The puts of values and matrices keep the arrays they are given,
since these may be big, so you need not copy them.

### The copies

A copy writes what a side of a heatmap, its `source`, has into its `destination`. A copy takes only keywords, such as
`copy_annotations({ destination, source })`.

- {@link copy_entities} copies the entities of the source into the destination's sinks. It is
  {@link put_entities_data} of the source's entities.
- {@link copy_arrangement} copies the arrangement of the source into the destination's sinks. It is
  {@link put_arrangement_data} of the source's arrangement.
- {@link copy_annotations} copies the annotations of the source, and the order they are shown in, into a side.
- {@link copy_configuration} copies the configuration of the source into a side.
- {@link copy_side} copies all 4 into a side, and then puts the source's `placement` into it ({@link put_placement}).
  The side is then laid out exactly as the source, even when the data of their graphs differ.

The `placement` of `copy_side` is `await source.placement()`, taken before the copy. When both sides are in one graph,
the copy changes the source's graph too. A copy writes new structs, which share the source's arrays.

### The puts' and copies' fixture

Every language's puts and copies pass the puts' and copies' fixture. Its cases are the JSON files in
`scripts/test/puts_and_copies/` of this package's repository, one file per case. A case has its `inputs`, and its
`expected` result or `"error": "invalid"`. A case with `"error": "invalid"` must be refused, by an error of a caller's
mistake whose message is the language's own.

The inputs are the `graph`, the `function`, its `sinks` and its `arguments`. Each argument's key is the name of the
function's parameter, such as `value_per_entry` or `hclust`, so a runner passes them on as they are. The graph is its
`kind`, its `data`, and maybe its whole `configuration`. Without one, its configuration is the default. The data, the
configuration, and every struct in the arguments, is the value of a wire message whose arrays are inline. A vector is
an array, and a matrix is an array of its rows. A tree is written as the `hclust` of an arrangement is.

A sink is `{"view": ..., "index": ..., "role": ..., "half": ..., "leaf": ...}`, where only the view is required. The
view is its name in `schema/somegraphs.views.json`. The index picks a part or an annotation. The role (`x`, `y` or
`values`) picks a role of a part. The half is `data` or `configuration`. The leaf is `values`, `entities`,
`arrangement`, `rows_entities` or `columns_entities`. An array of sinks is a collection.

A copy's `sinks` are its `destination`. Its `source` argument is a sink too. The inputs may also give a
`source_graph`, in the form of the `graph`. Then the source is in the `source_graph`. Otherwise it is in the `graph`.

A put or a copy expects the `data` of the graph after it, in the same form as the inputs. A case which gives the
configuration of its `graph` also expects the `configuration` after it. A get expects its `names`, or its
`name_per_row` and `name_per_column`. Indices are 0-based. A language whose indices are 1-based shifts them. Every
number is exact in a `Float32Array`. `make puts_and_copies_fixture` records the fixture, and its tests run each case.

## Helpers

The other languages have these helpers too. {@link number_text}, {@link percent_text} and {@link scientific_text}
write a number as a hover shows it. {@link number_format}, {@link percent_format}, {@link scientific_format} and
{@link log_hover_format} build the hover formats which show numbers so. {@link categorical_palette} gives a
{@link ComputedCategoricalPalette} of some categorical values, whose colors are taken from a color scale when the graph
is drawn. {@link NAMED_COLOR_SCALES} holds the named color scales.
{@link is_specified_field} says whether a field of a configuration differs from its default. {@link is_relevant_field}
says whether the graph draws the field. A heatmap graph's `data_size` and `cell_size` are under "Drawing a graph".

The helpers read the constants of `schema/somegraphs.constants.json`, so every language has the same values from one
source, and writes only the helpers' code by hand. The generator writes them into the generated module. The public
ones are part of the API: {@link NAMED_COLOR_SCALES}, {@link EMPTY_CATEGORY_COLOR} and {@link DEFAULT_HOVER_FORMAT}. The
others are internal: the characters and the digits of the number texts, and the tables of what hides each field of an
axis (`AXIS_FIELD_HIDERS`, `AXIS_FACTS` and `DENSITY_STYLES`). Each constant's doc says what it holds.

### The helpers' fixture

Every language's helpers pass the helpers' fixture. Its cases are the JSON files in `scripts/test/helpers/` of this
package's repository, one file per case. A case has its `inputs`, and its `expected` result or `"error": "invalid"`. A
case with `"error": "invalid"` must be refused, by an error of a caller's mistake whose message is the language's own.

The inputs of a helper's case are its `function`, its `object` and its `arguments`. The object is the positional
argument: the value of a number text, the hover format of `log_hover_format`, the values of `categorical_palette`, the
configuration of `is_specified_field` and `is_relevant_field`, or the heatmap graph of `data_size` and `cell_size`.
The formats have no object. Each argument's key is the name of the helper's parameter, so a runner passes them on as
they are. JSON has no number which isn't finite, so such a number is the string `"NaN"`, `"Inf"` or `"-Inf"`.

A hover format, a configuration, a size and a palette are values of wire messages. The heatmap graph is in the form of
the puts' and copies' fixture.

The inputs of a constant's case are its `constant`: `DEFAULT_HOVER_FORMAT`, `EMPTY_CATEGORY_COLOR` or
`NAMED_COLOR_SCALES`. It expects the constant's value. `NAMED_COLOR_SCALES` is an object of each scale by its name. A
scale is a list of `[value, color]` pairs. `make helpers_fixture` records the fixture, and its tests run each case.

## Static exports

A language exports a graph as a PNG, an SVG or a PDF through the export page, in a headless Chrome. It validates a
graph, and compiles it, through the same page. Its driver loads the page, calls the page's functions, and reads their
replies. This section is the contract of every driver.

### The export page

The export page is `somegraphs.export.html`. It loads 4 scripts from its own directory: `plotly.min.js` (of the pinned
`plotly.js-dist-min`), `somegraphs.iife.js`, the subsetter code `somegraphs.subset.js`, and the export entry
`somegraphs.export.js`. The bundle loads the PDF code `somegraphs.pdf.js` from the same directory when the page first
makes a PDF. A wrapper ships the 6 files in one directory, and the page loads them over `file://`. The npm package
doesn't hold the export page. The page needs the network only for the fonts which a figure bundles.

A process starts Chrome on its first call of the export page, never at import. It keeps one Chrome with one tab until
it exits, and replaces it only to recover from a crash or a hang (see "Heartbeats" below). Before the page loads, the
driver defines the page's global function `somegraphs_beat` (see "Heartbeats" below). For example, the DevTools
protocol's `Runtime.addBinding` defines it.

The page's first script checks the features which the others need, in code which every browser runs. It sets the
global `somegraphs_missing_features` to the names of the missing ones (e.g. `"WebAssembly SIMD"`). The page is ready
once it defines the global `SomeGraphsExport`. Then the driver reads `somegraphs_missing_features`. If it isn't empty,
the driver raises an error which names the Chrome version and the missing features.

### The calls

The driver calls the functions of `SomeGraphsExport`, and awaits each one's promise. A call takes JSON values, and its
reply is a JSON value. A size is `{"width": ..., "height": ...}`, in whole pixels. A format is a {@link DrawingFormat}
of a static drawing: `"PngFormat"`, `"SvgFormat"` or `"PdfFormat"`. A graph is the parsed page message of the graph
(see "Pages" above).

| Call                                   | Reply                                                    |
| -------------------------------------- | -------------------------------------------------------- |
| `validate(graph)`                      | `{}`                                                     |
| `compile(graph, size)`                 | `{"figure": <figure JSON text>, "sizes": <sizes text>}`  |
| `render_graph(graph, format, size)`    | `{"format": ..., "content": ..., "sizes": <sizes text>}` |
| `render_figure(figure, format, sizes)` | `{"format": ..., "content": ...}`                        |
| `place_heatmap(graph)`                 | `{"placement": <placement text>}`                        |

- `validate` validates a graph, as a graph's `validate` does (see "Drawing a graph" above). It lays nothing out, and
  loads no font. A valid graph's reply is empty, and an invalid one's is an `invalid_graph` error.
- `compile` lays a graph out as a Plotly figure, and gives its sizes. The size is of the figure's free dimensions, as a
  graph's `compile` takes it (see "Drawing a graph" above). Each of its lengths may be `null`, for Plotly's default. A
  given length for a dimension which the configuration fixes is an `invalid_graph` error. The figure's JSON writes
  each typed array as Plotly's `{"dtype": ..., "bdata": ...}`, and the rows of a matrix as one, with its `"shape"`.
  Its `layout.meta.some_graphs_fonts` lists the fonts which the figure bundles and uses, with the fields of a
  {@link BundledFont}. Its `layout.meta.some_graphs_kind` names the kind of its graph (e.g. `"HeatmapGraph"`). The
  sizes text is the page message of a {@link GraphSizes}.
- `render_graph` renders a graph as a graph's `render` does: it draws the graph as a page shows it, then exports the
  drawing. The size is as for `compile`.
- `render_figure` renders a figure which `compile` gave, as a figure's `render` does. It takes the sizes text which
  `compile` gave with it.
- `place_heatmap` places the rows and the columns of a heatmap graph, as `compile` and `render_graph` do. The
  placement text is the page message of a {@link HeatmapGraphPlacement}, whose orders are 0-based. The page keeps the
  placements of the sides it placed last. So placing a graph which the page just compiled or rendered clusters
  nothing again. A graph of another kind is an `internal` error.

The content of a PNG is its bytes in base64. The content of an SVG is its text. A PNG or an SVG holds where the graph's
data is drawn, in whole pixels from the image's top-left corner: the `used_data` of its sizes. An SVG holds it as the
attributes `sg:data-left`, `sg:data-top`, `sg:data-width` and `sg:data-height` of its root, in the namespace
`xmlns:sg="https://github.com/tanaylab/SomeGraphs.jl"`. A PNG holds them as text (`tEXt`) chunks with the same
keywords, right after its header. SomeGraphs.jl's images hold them the same way.

An image draws its texts in the fonts which its figure bundles and uses. An SVG holds each such font in a `<style>`
element, as a `@font-face` rule whose source is a data URL. The data URL holds a subset of the font. The subset has
only the glyphs of the SVG's texts. The subset of a WOFF2 or a WOFF font is a TrueType or an OpenType font, without
the compression.

The content of a PDF is its bytes in base64. The page makes the PDF from the drawing's SVG, with PDFKit (see
{@link svg_to_pdf}). It has one page, of the figure's size, at 72 points per 96 pixels. It embeds the subset of each
font for its texts. A text whose figure bundles no font of its families is drawn in the standard font of their
generic family (e.g. Helvetica for `sans-serif`), which the PDF doesn't embed. Each PDF has its own creation date.

A call never throws. A call which fails replies `{"error": {"kind": ..., "message": ...}}`, and the wrapper raises the
error of its kind:

| Kind            | The error                                                                         |
| --------------- | --------------------------------------------------------------------------------- |
| `invalid_graph` | The graph can't be drawn (see {@link InvalidGraphError}), with the message as is. |
| `font_load`     | A font which the figure bundles can't be loaded (see {@link FontLoadError}).      |
| `internal`      | Any other error. The message holds the JavaScript stack.                          |

A call carries only the URLs of a figure's fonts, never their bytes. The page fetches each font itself, checking it by
its integrity. It loads each font once in its life. When the font of a face changes (e.g. a later graph bundles the
same face from another URL), the page replaces the face.

### Heartbeats

The page calls `somegraphs_beat` with the text of a beat:

- `{"kind": "work"}` while the page works, at most once a second.
- `{"kind": "draw", "n_entries": ...}` before each time Plotly draws a figure, which sends nothing while it draws. Its
  `n_entries` is the number of the figure's data entries: of each trace, the most values of its `x`, `y` or `z`.

The page beats while it works in WebAssembly (e.g. while it places a heatmap). It also beats as each chunk of a font's
file arrives.

The driver catches a hang by silence. It allows 3 s with no beat. After a draw's beat, it allows 3 s plus 2 s per 10^4
of its entries. This rate is a setting of each wrapper's defaults. The driver catches a crash at once: with the
DevTools protocol, it listens for `Inspector.targetCrashed`, and fails the pending call itself, since that call never
ends. A dead Chrome ends the driver's connection.

On a crash or a hang, the driver warns, kills Chrome, starts a new one, and makes the call again, once. If it fails
again, the wrapper raises an `internal` error which names the cause.

### The reference test

Every driver's tests run the reference test, which checks the driver against the page. Its files are beside the
export page: the test page `somegraphs.export_test.html`, its script `somegraphs.export_test.js`, and its font
`somegraphs.export_test.woff2`. The test page is the export page with the test script. Its global
`SomeGraphsExportTest` holds the test's calls. The driver calls them as it calls the export page's calls.

The test serves the font from a local `http:` server, e.g. at `http://127.0.0.1:<port>/somegraphs.export_test.woff2`.
Each reply of the server carries `Access-Control-Allow-Origin: *`, so the test page can read it. A request of any
other file gets a 404. The test page fetches its font from the URL in its fragment:
`somegraphs.export_test.html#font_url=<the font's URL, escaped>`.

A driver's test:

1. Starts the font server, and the driver on the test page.
2. Gets the cases from `cases()`. Each case has a `name`, a `call` of the export page, and the call's `arguments`.
3. Makes each case's call. The case's reply is the call's reply. If the driver raises an error, the reply is
   `{"error": {"kind": ..., "message": ...}}`, from the error.
4. Passes the case's name and its reply to `check(case_name, reply)`. The page makes the call itself, and compares the
   replies. Two PDFs may differ only in their creation dates, and their file IDs. `check` replies with the problems it
   finds, and the test expects none.

Then the test checks the driver's recovery. Each of these calls must make the driver warn once, make the call again,
and raise an `internal` error. Give each one a time longer than the driver's limits (e.g. 10 s). After each one, the
driver must go on making calls.

- `hang(seconds)` works without a beat.
- `draw_past_limit(seconds)` sends a draw's beat of no entries, then works without a beat.
- `slow(seconds)` beats while it waits. The test crashes the tab while it waits, each time (e.g. with the DevTools
  protocol's `Page.crash`).

Last, a driver started on the test page with `&missing_feature` added to its fragment must fail. Its error names the
Chrome version and the feature "a feature which the test page fakes as missing".

somegraphsts runs the reference test through its own driver, in TypeScript over the DevTools protocol:
`ts/browser_tests/reference_driver.ts`. When a call falls silent, it pauses the page (`Debugger.pause`) before it
kills Chrome, and its error says where the page was: the top frames, if it paused within 1 s, or that it didn't. A
page busy in JS pauses at once. A page which waits for nothing pauses never.
