# Terminology

The terms of SomeGraphs and of the packages built on it, in every language. This page covers everything that isn't
specific to one analysis package. The terms of the metacells analysis packages are in the `TERMINOLOGY.md` of
`metacellsgraphsts`, which refers to this page and doesn't repeat it.

- "Graph" is never used alone. It is always qualified: graph kind, graph object, analysis graph.
- "Query" means only DAF's query strings.
- "TBD" marks a decision not made yet. "New" marks a package not written yet.

## Packages

Bottom-up. A version is the package's `version` field, and the commit it was read at.

| Package | Language | Scope | Version described |
| --- | --- | --- | --- |
| somegraphsts | TS | graph kinds schema, type generator, renderer, puts and copies | 0.1.0 (83b6bb5) |
| somegraphsts/editor | TS | generic widgets, editor, editor protocol | new |
| somegraphspy | Python | graph object API, puts and copies, `[editor]` extra | 0.2.0 (d363468) |
| SomeGraphs.jl | Julia | graph object API, puts and copies, editor extension | 0.2.0 (bd66e508) |
| somegraphsr | R | graph object API, puts and copies | new |

- `somegraphsts` is this repository. `somegraphsts/editor` is a bundle of it.
- The puts and copies are a TS template in `somegraphsts`. Python, Julia and R port it.
- An analysis package is one package, in one language, built on these. It defines kinds and analysis graphs, with
  their data access. `metacellsgraphsts` and `MetacellsGraphs.jl` are analysis packages.
- Until release day, each version is named by its commit. Release day tags every package.

## Entities

### Entities: What they are

| Level | Entity | What it is | Example |
| --- | --- | --- | --- |
| Drawing | Graph kind | A kind of drawing | points, heatmap, bars |
| Drawing | Graph object | One instance of a graph kind | a points graph object |
| Drawing | View | A named role in a graph kind | the points' colors |
| Drawing | Plotly figure | Plotly traces and layout, compiled from a graph object | |
| Drawing | Drawing | What render makes from a graph object | an interactive drawing, an SVG |
| Drawing | Drawings | A list of drawings, displayed in order | the drawings of a loop's shows |
| Drawing | Renderer | Renders graph objects into drawings | |
| Data | Kind | A type of data source | fixed; the metacells kinds |
| Data | Data source | One data object of a kind | a daf file |
| Data | Property | A quantity a kind puts into a view | size 6 (fixed) |
| Data | Bucket | How one kind of quantity is shown | size, fold, category |
| Analysis | Analysis graph | A graph about the data, on one graph kind | gene-gene (on points) |
| Analysis | Slot | An analysis graph parameter that fills a view | gene-gene's colors |
| Analysis | Recipe | Parameters, slots and defaults, as data | gene-gene: `x_gene`, colors |
| Analysis | Tweak | Changes a graph object after it is built | figure size, a user's template |
| Analysis | Ingredients | A recipe's argument values and tweaks, as data | gene-gene of Foxa1, Gata4 |
| Editing | Widget | A control for one parameter type | number box, property picker |
| Editing | Editor | Widgets for one recipe's ingredients, plus the drawing | gene-gene editor |
| Editing | Host | Holds the data source, serves the editor | Jupyter kernel, a page's worker |

- Every bucket has a configuration put and a values put, the same for all kinds. Each property is in one bucket. Its
  fill ends with its bucket's values put.
- One recipe has many possible sets of ingredients. An ingredient is one argument value (`x_gene = Foxa1`).
- A drawing is interactive (in a browser page, or saved in an HTML file) or static (a PNG, an SVG or a PDF file).
  "Drawing" alone means either.
- A drawing holds its format, its content and its sizes. A plotly figure holds its sizes too. A graph object has no
  sizes, since it has no size until compile or render picks one. An HTML drawing has no sizes either: its page lays
  out the graph object at each size.

### Entities: Where they live

"Defined in" is the source of truth. The language columns name the package that gives access.

| Entity | Defined in | TS | Python | Julia | R |
| --- | --- | --- | --- | --- | --- |
| Graph kind | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Graph object | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| View | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Plotly figure | Plotly | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Drawing | Plotly | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Renderer | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Fixed kind | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Other kinds | analysis package | analysis package | analysis package | analysis package | analysis package |
| Analysis graph | TS analysis package | analysis package | analysis package | analysis package | analysis package |
| Slot | TS analysis package | analysis package | analysis package | analysis package | analysis package |
| Recipe | TS analysis package | analysis package | analysis package | analysis package | analysis package |
| Tweak, built-in | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| Tweak, user's | a session | - | the session | the session | the session |
| Ingredients | somegraphsts | a page's URL | somegraphspy | SomeGraphs.jl | TBD |
| Widget | somegraphsts | somegraphsts | - | - | - |
| Editor | somegraphsts | a page | somegraphspy | SomeGraphs.jl | TBD |
| Host | the editor parts | a page's worker | somegraphspy | SomeGraphs.jl | TBD |

- The graph kinds are defined by the schema in `somegraphsts`. Each language's types are generated from it.
- The renderer runs only in a browser. Python, Julia and R send it their graph objects, for an interactive drawing in
  a notebook or an HTML file. For a static drawing, each of them drives a current Chrome holding the export page.
- The fixed kind is proposed, not decided.
- A property lives with its kind. An analysis graph is declared as data in the TS analysis package, in a format
  defined by `somegraphsts`.
- The Editing rows name each package's editor part: `somegraphsts/editor`, `somegraphspy[editor]`, the editor
  extension of `SomeGraphs.jl`.
- A tweak's parameters are declared as data, so the editor shows generic widgets for them. A user's tweak is code in
  the session's language (a notebook), registered there. A page has no session code, so it offers the built-in tweaks
  only.

## Operations

### Operations: What they are

| Operation | Takes | Effect | Result | Description |
| --- | --- | --- | --- | --- |
| get | a data source | returns | data in hand | Reads or computes from a data source |
| put | data in hand | writes | a graph object's view | Writes data into a view |
| fill | a data source | writes | a graph object's view | get, then put |
| copy | a graph object's view | writes | another graph object's view | Copies a view |
| constructor | data in hand | returns | a new graph object | Makes a graph object |
| analysis graph builder | data source, arguments | returns | a new graph object | gets, constructor, fills |
| default properties | a data source | returns | a property per slot | Defaults for the slots |
| availability | a data source | returns | what the source has | Lists what to offer |
| lookup | a widget's request | returns | values (gene names, ...) | Answers a widget |
| build | ingredients | returns | a graph object, or an error | Builds from ingredients |
| print | ingredients | returns | code text | Prints them as code |
| render | a graph object or a plotly figure | returns | a drawing | compile, then Plotly |
| compile | a graph object | returns | a plotly figure | Rarely used directly |
| show | a drawing | returns | the drawing | Saves it if given a directory; a notebook displays it |
| save | a drawing | writes | a file | Writes the drawing's content |

- Every computation on the data is a get. A constructor and an analysis graph builder compute nothing. For example,
  picking the genes whose fold is significant is a get.
- A put takes its quantity in its natural units, such as folds, Booleans or counts. It writes the quantity in the form
  the graph object draws it in. A fold is written as its ratio (2 to the power of the fold), on a log2 scale. A Boolean
  is written as the string `"true"` or `"false"`, so a categorical palette colors it. So data in hand needs no
  conversion before a put.
- A put takes the entities' names as optional. Given names must match the names the entities already have, or the put
  fails. Without names, the entities keep their names.
- A user adds their own kinds, properties and analysis graphs by registering them in the host's language. The
  availability answer reports them, so the editor offers them. A JS-only page, such as McLuffy's, offers only what is
  registered in TS.
- Render is the way to get a drawing. Compile is for whoever needs the plotly figure itself.
- A graph object's show and save render it first. Its render of HTML never compiles in the host: the page compiles
  the graph object at each size. So HTML renders only from a graph object, and a plotly figure renders only to PNG,
  SVG or PDF.
- Show never displays. A notebook displays the drawing when it is a cell's value. A `Drawings` holds a list of
  drawings, and displays them in order when it is a cell's value. In a page, TS's show draws a graph object into an
  element instead, and returns the shown graph.
- Ingredients are one call of their recipe's analysis graph builder, with a property per slot as a parameter. Build
  makes that call.

### Operations: Where they live

"Per kind" stands for the per-kind operations: get, fill, analysis graph builder, default properties, availability
and lookup.

| Operation | Defined in | TS | Python | Julia | R |
| --- | --- | --- | --- | --- | --- |
| per kind | the kind's package | the kind's | the kind's | the kind's | the kind's |
| put, copy | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| constructor | TS analysis package | analysis package | analysis package | analysis package | analysis package |
| build | somegraphsts | a page's worker | somegraphspy | SomeGraphs.jl | TBD |
| print | somegraphsts | somegraphsts/editor | - | - | - |
| render | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| compile | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |
| show, save | somegraphsts | somegraphsts | somegraphspy | SomeGraphs.jl | somegraphsr |

- The fixed kind's per-kind operations are in the somegraphs packages.
- Put, copy and the constructors are TS templates with fixtures. Python, Julia and R port them.
- Build's protocol is defined in `somegraphsts/editor`. Each host implements it.
- Print runs only in `somegraphsts/editor`, for every language. A host gives it only the names its session uses, and
  where the call sits in the cell.
- Python, Julia and R render by sending the graph object to the renderer. Only the drawing comes back. Their compile
  brings the plotly figure back to them, and their render of a plotly figure sends it to the renderer again. So
  rendering a graph object directly is the cheaper way.
