# somegraphsts - Language-agnostic graphs

## Status

Under development, in parallel to [SomeGraphs.jl](https://github.com/tanaylab/SomeGraphs.jl). Nothing works yet.

## Motivation

The goals of this are:

  - Describe every graph by a single schema. The structs of each language (Julia, Python, R) are generated from it, so
    they always agree.

  - Render the graphs (using [Plotly](https://plotly.com/javascript/)) by a single TypeScript implementation. It runs
    in the browser, in Jupyter notebooks of every language, and (through Kaleido) for static images.

  - Do the heavy numeric work (such as ordering the rows and columns of a heatmap) in WebAssembly compiled from C. The
    same binary runs in the browser and on the server, and gives the same results.

Non-goals are:

  - Get the data of the graphs. This is the job of the data sources, which come from outside of this package.

## Terminology

The terms used for graphs, data sources and editors, in every language, are defined in
[TERMINOLOGY.md](TERMINOLOGY.md).

## Architecture

  - `c/` holds the C sources of the numeric functions, and their tests. They are compiled to WebAssembly, and natively
    for the tests (using [SIMDe](https://github.com/simd-everywhere/simde) for the SIMD intrinsics).

  - `ts/` holds the TypeScript sources, their tests, and the browser tests.

  - `schema/` holds the JSON Schema of the graphs: `somegraphs.schema.json` for the inputs (the values the wrappers
    fill), and `somegraphs.outputs.schema.json` for the outputs (the results of drawing). The code of every language is
    generated from them.

  - `scripts/` holds the development tools, and their tests. The generator is in `scripts/generator/`.

  - `dist/` holds the published outputs, with one directory per language. `dist/wasm/` holds the WebAssembly module.
    `dist/js/` holds the npm package. Its entry is the JavaScript module `somegraphs.mjs`, with its TypeScript
    declarations `somegraphs.d.ts`. The minified bundle `somegraphs.js` is for direct use in a page and in Kaleido. Both
    bundles embed the WebAssembly module. The classic script `somegraphs.pdf.js` holds the code which makes the PDF of
    a figure in a page. The classic script `somegraphs.subset.js` holds the subsetter of fonts and the WOFF2 decoder.
    `dist/julia/`, `dist/python/` and `dist/r/` hold the generated code of the language wrappers.
    Consumers only ever use this directory.

  - `julia/` is a Julia package whose source is a link to the generated Julia code in `dist/julia/`. Its `deps/` holds
    the toolchain shared by the Julia packages, which checks the code as it checks every package.

  - `docs/v<version>/` holds the generated manual: the TypeScript API (with its usage page) and the C API. Git ignores
    it. `make publish_docs` publishes it on the branch `gh-pages`, after main is pushed.

## Development

Create the conda environment with `conda env create --file environment.yml`, then install the TypeScript tools with
`cd ts && npm install`. Run `make reformat` to format the sources, and `make -j pc` to check everything before a commit.

## License (MIT)

See [LICENSE.md](LICENSE.md).
