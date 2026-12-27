# The development gate of somegraphsts: the TypeScript and C equivalents of the Julia (JuliaPackageTools) and Python
# gates. `make -j ci` checks everything; `make reformat` reformats the sources; `make pc` also checks all is staged.

# Every recipe fails on the first failing command, including inside pipelines, and on unset variables.
SHELL := bash
.SHELLFLAGS := -e -u -o pipefail -c

CONDA_ENV ?= $(HOME)/anaconda3/envs/dev-somegraphsts
# Julia is from juliaup, without the variables a conda environment may set for its own Julia. This holds for every
# Julia, including those which the generator and the Julia packages' scripts run.
export PATH := $(CONDA_ENV)/bin:$(HOME)/.juliaup/bin:$(PATH)
unexport JULIA_PROJECT JULIA_DEPOT_PATH JULIA_LOAD_PATH
# Requests to the local test server must never go through a proxy which the environment may name for other addresses.
export no_proxy := $(no_proxy),127.0.0.1,localhost
export NO_PROXY := $(no_proxy)
NPX = cd ts && npx --no-install
# The TypeScript tools run from the root (with ts/'s configurations) for the scripts, which live outside ts/.
TS_TOOLS = ts/node_modules/.bin
NODE = node

C_SOURCES = $(wildcard c/src/*.c)
C_HEADERS = $(wildcard c/src/*.h)
C_TESTS = $(wildcard c/test/*.c)
# Each C test is a program of its own, built from its source and all the C sources.
C_TEST_NAMES = $(basename $(notdir $(C_TESTS)))
C_TEST_HEADERS = $(wildcard c/test/*.h)
C_ALL = $(C_SOURCES) $(C_HEADERS) $(C_TESTS) $(C_TEST_HEADERS)
C_WARNINGS = -Wall -Wextra -Werror -Wdocumentation
# No floating point operations are fused (e.g. into a multiply-add), so the native and the WebAssembly builds round
# alike.
C_FLOATS = -ffp-contract=off
C_NATIVE = -I$(CONDA_ENV)/include $(C_WARNINGS) $(C_FLOATS)
TS_LIBRARY = $(wildcard ts/src/*.ts) $(wildcard ts/src/render/*.ts)
TS_SOURCES = $(TS_LIBRARY) $(wildcard ts/test/*.ts) $(wildcard ts/browser_tests/*.ts)
# The consumer of the packed package, whose examples the usage page shows.
TS_CONSUMER = $(wildcard ts/test/consumer/*)
TS_DOCS = ts/usage.md $(TS_CONSUMER)
# The tracked scripts and the untracked ones which aren't ignored (so not e.g. the coverage files of the Julia tests).
SCRIPTS = $(shell git ls-files --cached --others --exclude-standard scripts)
TS_CONFIGS = ts/package.json ts/tsconfig.json ts/eslint.config.js ts/.prettierrc.json ts/playwright.config.ts
# The schema files, in the order of the generator's parameters.
SCHEMAS = schema/somegraphs.schema.json schema/somegraphs.outputs.schema.json schema/somegraphs.views.json \
    schema/somegraphs.views.schema.json schema/somegraphs.constants.json schema/somegraphs.constants.schema.json \
    schema/somegraphs.functions.json schema/somegraphs.functions.schema.json
WASM_TS = ts/src/generated/somegraphs_wasm.ts
# The page templates, which the bundle holds for its downloads of a graph as a page.
PAGE_TEMPLATES_TS = ts/src/generated/page_templates.ts
SCHEMA_TS = ts/src/schema/types.ts ts/src/schema/keys.ts ts/src/schema/parts.ts ts/src/schema/constants.ts \
    ts/src/schema/internal_constants.ts ts/src/schema/check_schema.js ts/src/schema/check_schema.d.ts
# wawoff2's WOFF2 decoder, which the subsetter entry bundles (see scripts/woff2_decoder.ts).
WOFF2_DECODER = ts/src/generated/woff2_decoder.cjs
# svg-to-pdfkit with our fixes, which the PDF entry bundles (see scripts/svg_to_pdfkit.ts).
SVG_TO_PDFKIT = ts/src/generated/svg_to_pdfkit.cjs
GENERATED_TS = $(WASM_TS) $(PAGE_TEMPLATES_TS) $(SCHEMA_TS) $(WOFF2_DECODER) $(SVG_TO_PDFKIT)
WASM = dist/wasm/somegraphs.wasm
# The npm package's entry is the unminified module, with its bundled declarations. The minified bundle beside them is
# for direct use in a page and in Kaleido.
BUNDLE = dist/js/somegraphs.js
MODULE = dist/js/somegraphs.mjs
DECLARATIONS = dist/js/somegraphs.d.ts
# The minified bundle as a classic script, which defines the global `SomeGraphs`, for a page's inline script.
IIFE = dist/js/somegraphs.iife.js
# The templates of a standalone page and of a small page, which every language fills (see ts/usage.md). The small page
# loads plotly.js and the classic script from jsDelivr, from the files of these packages.
STANDALONE_TEMPLATE_SOURCE = ts/src/render/standalone_page.html
STANDALONE_TEMPLATE = dist/js/somegraphs.standalone.html
SMALL_TEMPLATE_SOURCE = ts/src/render/small_page.html
SMALL_TEMPLATE = dist/js/somegraphs.small.html
PAGE_TEMPLATE_SOURCES = $(STANDALONE_TEMPLATE_SOURCE) $(SMALL_TEMPLATE_SOURCE)
# The templates of the notebook outputs, which every language fills (see ts/usage.md): of an HTML drawing, of a PNG or
# an SVG drawing, and of a PDF drawing; and the part which the page of an HTML drawing's output holds.
NOTEBOOK_TEMPLATE_NAMES = notebook_page notebook_image notebook_pdf notebook_part
NOTEBOOK_TEMPLATE_SOURCES = $(NOTEBOOK_TEMPLATE_NAMES:%=ts/src/render/%.html)
NOTEBOOK_TEMPLATES = $(NOTEBOOK_TEMPLATE_NAMES:%=dist/js/somegraphs.%.html)
PLOTLY_PACKAGE = ts/node_modules/plotly.js-dist-min
# The pinned plotly.js, which the export page loads from beside it, and a standalone page inlines. It isn't tracked:
# each wrapper fetches the pinned file, and checks it against its integrity in the small page's template.
PLOTLY = dist/js/plotly.min.js
# The export page, which a driver loads over file:// to compile and render graphs (see ts/usage.md), and its entry: a
# classic script which uses the classic bundle's global, so users' pages never hold it.
EXPORT_PAGE_SOURCE = ts/src/render/export_page.html
EXPORT_PAGE = dist/js/somegraphs.export.html
EXPORT_ENTRY = dist/js/somegraphs.export.js
# The reference test of the export drivers (see ts/usage.md): the test page (the export page with the test script),
# the test script, and the test page's font, Lato's regular face. The npm package holds none of them. The font isn't
# tracked.
EXPORT_TEST_PAGE = dist/js/somegraphs.export_test.html
EXPORT_TEST_ENTRY = dist/js/somegraphs.export_test.js
EXPORT_TEST_FONT = dist/js/somegraphs.export_test.woff2
LATO_REGULAR_WOFF2 = ts/node_modules/lato-webfont/fonts/Lato-Regular.woff2
# The PDF code: a classic script which defines the global `SomeGraphsPdf` (see ts/src/render/pdf_code.ts). The bundle
# loads it when it first makes a PDF.
PDF_ENTRY = dist/js/somegraphs.pdf.js
# The subsetter code: a classic script which defines the global `SomeGraphsSubset` (see
# ts/src/render/subset_code.ts). The export page loads it, and the bundle loads it when it first makes a PDF.
SUBSET_ENTRY = dist/js/somegraphs.subset.js
JULIA_SCHEMA = dist/julia/SomeGraphsSchema.jl
PYTHON_SCHEMA = dist/python/somegraphs_schema.py
# The list of the enums, which the Python package vendors as its `enums` module. It is generated with the schema's.
PYTHON_ENUMS = dist/python/somegraphs_enums.py
R_SCHEMA = dist/r/somegraphs_schema.R
DIST = $(WASM) $(BUNDLE) $(MODULE) $(DECLARATIONS) $(IIFE) $(STANDALONE_TEMPLATE) $(SMALL_TEMPLATE) \
    $(NOTEBOOK_TEMPLATES) $(PLOTLY) $(EXPORT_PAGE) $(EXPORT_ENTRY) $(EXPORT_TEST_PAGE) $(EXPORT_TEST_ENTRY) \
    $(EXPORT_TEST_FONT) $(PDF_ENTRY) $(SUBSET_ENTRY) $(JULIA_SCHEMA) $(PYTHON_SCHEMA) $(PYTHON_ENUMS) $(R_SCHEMA)
# julia/ is SomeGraphsSchemaHarness, the Julia package of the real schema's module, with the Julia packages' toolchain
# in julia/deps. Its source includes the module (`src/schema.jl`, a link to the module in dist/), re-exports it, and
# runs the module's workload, as a package which uses the module does. The golden module of the fixture schema is
# checked as a package under build/, with the same source around it, whose tests are the tests of the generated code.
JULIA_TOOLS = $(wildcard julia/deps/*.*)
JULIA_HARNESS = julia/src/SomeGraphsSchemaHarness.jl julia/src/workloads.jl
JULIA_TESTS = scripts/test/julia
JULIA_GOLDEN = scripts/test/golden/julia/SomeGraphsSchema.jl
GOLDEN_PACKAGE = build/julia_golden
JULIA_FORMAT_ENV = build/.did.julia-format-env
# The R tests source the golden file of the fixture schema.
R_TESTS = scripts/test/r
R_GOLDEN = scripts/test/golden/r
# The Python tests import the golden module of the fixture schema and the module of the real schema, each by its own
# name. No Python tool writes caches into the sources. The module of the real schema imports the types of the results
# of drawing a graph from somegraphspy, only for type checking. So mypy reads a stub of them.
PYTHON_TESTS = scripts/test/python
PYTHON_GOLDEN = scripts/test/golden/python
PYTHON_STUBS = scripts/test/python_stubs
PYTHON_PATH = $(PYTHON_GOLDEN):$(dir $(PYTHON_SCHEMA))
PYTHON_ENV = PYTHONPATH=$(PYTHON_PATH) MYPYPATH=$(PYTHON_PATH):$(PYTHON_STUBS) PYTHONDONTWRITEBYTECODE=1
# The generated modules are compared with snapshots of the types of the reference packages (see `make reference`).
# Each snapshot is read from the sources of a sibling repository, which the gate never reads.
SOMEGRAPHS_JL = ../SomeGraphs.jl
SOMEGRAPHSPY = ../somegraphspy
REFERENCE = scripts/test/reference
REFERENCE_ENV = build/.did.reference-env
READ_JULIA = julia --project=scripts/reference scripts/reference/read_julia.jl
READ_PYTHON = PYTHONDONTWRITEBYTECODE=1 python scripts/reference/read_python.py
# The parity fixtures: each graph of the tests of SomeGraphs.jl, with its figure (see `make parity_fixture`).
PARITY = scripts/test/parity
# The placement fixtures: heatmaps with placement options and sizes the parity fixtures lack, with their placements
# (see `make parity_fixture`).
PLACEMENT_PARITY = scripts/test/placement_parity
# The expected offsets of the random cases of the placement of point labels (see `make label_placement_fixture`).
LABEL_PLACEMENT_FIXTURE = ts/test/label_placement.json
# The page fixture, which every language's page writer passes (see `make page_fixture`).
PAGE_FIXTURE = scripts/test/pages
# The template filler's fixture, which every language's template filler passes (see `make template_filler_fixture`).
TEMPLATE_FILLER_FIXTURE = scripts/test/template_filler
# The puts' and copies' fixture, which every language's puts and copies pass (see `make puts_and_copies_fixture`).
PUTS_AND_COPIES_FIXTURE = scripts/test/puts_and_copies
# The flips' fixture, which every language's flips of the axes pass (see `make flips_fixture`).
FLIPS_FIXTURE = scripts/test/flips
# The helpers' fixture, which every language's helpers pass (see `make helpers_fixture`).
HELPERS_FIXTURE = scripts/test/helpers
# The wrapper shape's fixture, which every language's graph objects pass (see `make wrapper_shape_fixture`).
WRAPPER_SHAPE_FIXTURE = scripts/test/wrapper_shape
# The notebook outputs' fixture, which every language's display of a drawing passes (see
# `make notebook_outputs_fixture`).
NOTEBOOK_OUTPUTS_FIXTURE = scripts/test/notebook_outputs
PYTHON_SCRIPTS = scripts/reference/read_python.py
ISORT = isort --line-length 120 --force-single-line-imports
BLACK = black --line-length 120 --target-version py311
MYPY = mypy --strict --python-version 3.11 --cache-dir build/mypy
# The pylint settings of somegraphspy.
PYLINT = pylint --good-names=X --disable=fixme,protected-access,wrong-import-position,no-name-in-module,bare-except \
    --disable=too-many-arguments,too-many-locals,too-many-public-methods,too-few-public-methods,line-too-long
# Spelled indirectly, so the check for leftover temporary code doesn't find its own name in this file.
TODO = todo
TODO_X = $(TODO)x

.PHONY: ci pc reformat format text lint typecheck analyze outputs test coverage docs exports pack $(TODO_X) staged \
    clean reference parity_fixture label_placement_fixture page_fixture template_filler_fixture \
    puts_and_copies_fixture flips_fixture helpers_fixture wrapper_shape_fixture notebook_outputs_fixture \
    publish_docs

ci: format text lint typecheck analyze test coverage docs exports pack $(TODO_X)

pc: ci staged

# Formatting.

format: build/.did.format-ts build/.did.format-c build/.did.format-python build/.did.format-julia

build/.did.format-ts: $(TS_SOURCES) $(PAGE_TEMPLATE_SOURCES) $(NOTEBOOK_TEMPLATE_SOURCES) $(TS_DOCS) $(SCRIPTS) \
    $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) prettier --check .
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --check scripts
	@touch $@

build/.did.format-c: $(C_ALL) c/.clang-format | build
	clang-format --style=file:c/.clang-format --dry-run --Werror $(C_ALL)
	@touch $@

build/.did.format-python: $(SCRIPTS) | build
	$(ISORT) --check-only $(PYTHON_TESTS) $(PYTHON_SCRIPTS)
	$(BLACK) --check $(PYTHON_TESTS) $(PYTHON_SCRIPTS)
	@touch $@

# The generated Julia code is formatted by the generator, and the tests and scripts by `make reformat`. This checks all.
build/.did.format-julia: $(JULIA_SCHEMA) $(SCRIPTS) $(wildcard julia/test/*) $(JULIA_FORMAT_ENV) | build
	scripts/check_julia_format.sh $(dir $(JULIA_SCHEMA)) julia/test $(JULIA_TESTS) $(dir $(JULIA_GOLDEN)) \
	    scripts/reference
	@touch $@

# The environment of JuliaFormatter is a project of the package's workspace. The workspace is resolved once, so the
# parallel runs of the formatter never write its manifest. Nothing is compiled here, since the package's source is the
# generated module, which needs the formatter.
$(JULIA_FORMAT_ENV): julia/Project.toml julia/test/Project.toml $(wildcard julia/deps/*_env/Project.toml) | build
	JULIA_PKG_PRECOMPILE_AUTO=0 julia --project=julia -e 'using Pkg; Pkg.resolve(); Pkg.instantiate()'
	@touch $@

reformat: $(JULIA_FORMAT_ENV)
	$(NPX) prettier --write .
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --write scripts
	clang-format --style=file:c/.clang-format -i $(C_ALL)
	$(ISORT) $(PYTHON_TESTS) $(PYTHON_SCRIPTS)
	$(BLACK) $(PYTHON_TESTS) $(PYTHON_SCRIPTS)
	scripts/format_julia.sh julia/test
	scripts/format_julia.sh $(JULIA_TESTS)
	scripts/format_julia.sh scripts/reference

# Plain text checks of every tracked source file.

text: build/.did.text

build/.did.text: $(TS_SOURCES) $(PAGE_TEMPLATE_SOURCES) $(NOTEBOOK_TEMPLATE_SOURCES) $(TS_DOCS) $(SCRIPTS) $(SCHEMAS) \
    $(SCHEMA_TS) $(C_ALL) | build
	scripts/check_text.sh
	@touch $@

# Lint and static analysis.

lint: build/.did.lint-ts build/.did.lint-c build/.did.lint-python build/.did.lint-r

build/.did.lint-ts: $(TS_SOURCES) $(SCRIPTS) $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) eslint --max-warnings 0 src test browser_tests playwright.config.ts
	$(TS_TOOLS)/eslint --config ts/eslint.config.js --max-warnings 0 scripts
	@touch $@

build/.did.lint-c: $(C_ALL) c/.clang-tidy | build
	clang-tidy --config-file=c/.clang-tidy --quiet $(C_SOURCES) $(C_TESTS) -- $(C_NATIVE)
	@touch $@

# The lists of the enums import the schema's module relative to their package, which they are linted outside of.
build/.did.lint-python: $(SCRIPTS) $(PYTHON_SCHEMA) $(PYTHON_ENUMS) | build
	flake8 --max-line-length 120 $(PYTHON_TESTS) $(PYTHON_GOLDEN) $(PYTHON_SCHEMA) $(PYTHON_ENUMS) $(PYTHON_SCRIPTS)
	$(PYTHON_ENV) $(PYLINT) --ignore=somegraphs_enums.py $(PYTHON_TESTS) $(PYTHON_GOLDEN)
	$(PYLINT) $(PYTHON_SCHEMA) $(PYTHON_SCRIPTS)
	$(PYLINT) --disable=relative-beyond-top-level $(PYTHON_GOLDEN)/somegraphs_enums.py $(PYTHON_ENUMS)
	@touch $@

build/.did.lint-r: $(SCRIPTS) $(R_SCHEMA) .lintr | build
	Rscript scripts/lint_r.R scripts/lint_r.R scripts/test_r.R $(wildcard $(R_TESTS)/*.R) $(wildcard $(R_GOLDEN)/*.R) \
	    $(R_SCHEMA)
	@touch $@

typecheck: build/.did.typecheck build/.did.typecheck-python

# An explicit export of the package which hides a star-exported one passes tsc, so a script checks for it.
build/.did.typecheck: $(TS_SOURCES) $(SCRIPTS) $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) tsc --noEmit
	$(NODE) scripts/shadowed_exports.ts ts/src/index.ts
	@touch $@

# The tests import the golden module and the real module, so this checks them too.
build/.did.typecheck-python: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	$(PYTHON_ENV) $(MYPY) $(PYTHON_TESTS) $(PYTHON_SCRIPTS)
	@touch $@

analyze: build/.did.analyze

build/.did.analyze: $(C_ALL) | build
	for source in $(C_SOURCES); do clang --analyze -Xclang -analyzer-werror $(C_NATIVE) $$source -o /dev/null; done
	@touch $@

# Building the published outputs.

outputs: $(DIST)

$(WASM): $(C_SOURCES) $(C_HEADERS)
	clang --target=wasm32 -O3 -msimd128 -nostdlib -Wl,--no-entry -Wl,--strip-all $(C_WARNINGS) $(C_FLOATS) -o $@ \
	    $(C_SOURCES)

$(WASM_TS): $(WASM) scripts/embed_wasm.ts scripts/typescript_tools.ts
	@mkdir -p $(dir $@)
	$(NODE) scripts/embed_wasm.ts $< $@

$(WOFF2_DECODER): ts/node_modules/wawoff2/build/decompress_binding.js scripts/woff2_decoder.ts ts/package-lock.json
	@mkdir -p $(dir $@)
	$(NODE) scripts/woff2_decoder.ts $< $@

$(SVG_TO_PDFKIT): ts/node_modules/svg-to-pdfkit/source.js scripts/svg_to_pdfkit.ts ts/package-lock.json
	@mkdir -p $(dir $@)
	$(NODE) scripts/svg_to_pdfkit.ts $< $@

# The TypeScript code of the schema is committed, like the docs.
$(SCHEMA_TS) &: $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) typescript ts/src/schema

# The Julia code of the schema, which SomeGraphs.jl vendors.
$(JULIA_SCHEMA): $(SCHEMAS) $(SCRIPTS) $(JULIA_FORMAT_ENV)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) julia $(dir $@)

# The Python code of the schema and the list of its enums, which the Python package vendors.
$(PYTHON_SCHEMA) $(PYTHON_ENUMS) &: $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) python $(dir $@)

# The R code of the schema, which the R package vendors.
$(R_SCHEMA): $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) r $(dir $@)

# The bundles include plotly.js's color module, whose CommonJS dependencies give only a `main` field. Its logger
# imports d3 through plotly.js's notifier, but nothing in the bundles calls d3. The bundles hold a stub in its place
# (see ts/src/render/plotly_d3_stub.ts).
ESBUILD = $(NPX) esbuild src/index.ts --bundle --platform=neutral --main-fields=module,main \
    --alias:@plotly/d3=./src/render/plotly_d3_stub.ts

# Each bundle starts with the license comment of what it holds (see scripts/license_banner.ts), which esbuild keeps as
# it is. The comment is written from esbuild's metafile of the bundle's inputs, which every bundle shares.
BUNDLE_METAFILE = build/bundle/metafile.json
LICENSE_BANNER = build/bundle/license_banner.js
BANNER = --banner:js="$$(cat ../$(LICENSE_BANNER))"
# The export entry holds other code, so it has its own metafile and license comment (see below). So do the PDF entry
# and the subsetter entry.
EXPORT_METAFILE = build/bundle/export_metafile.json
EXPORT_LICENSE_BANNER = build/bundle/export_license_banner.js
PDF_METAFILE = build/bundle/pdf_metafile.json
PDF_LICENSE_BANNER = build/bundle/pdf_license_banner.js
SUBSET_METAFILE = build/bundle/subset_metafile.json
SUBSET_LICENSE_BANNER = build/bundle/subset_license_banner.js

$(BUNDLE_METAFILE): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json | build
	@mkdir -p $(dir $@)
	$(ESBUILD) --format=esm --metafile=../$@ --outfile=../$(dir $@)bundle.js

$(LICENSE_BANNER): $(BUNDLE_METAFILE) LICENSE.md scripts/license_banner.ts
	$(NODE) scripts/license_banner.ts $< ts LICENSE.md $@

BUNDLE_OPTIONS = --format=esm --minify $(BANNER)
MODULE_OPTIONS = --format=esm $(BANNER)
IIFE_OPTIONS = --format=iife --global-name=SomeGraphs --minify $(BANNER)

$(BUNDLE): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(BUNDLE_OPTIONS) --outfile=../$@

$(MODULE): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(MODULE_OPTIONS) --outfile=../$@

$(IIFE): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(IIFE_OPTIONS) --outfile=../$@

# The coverage of the browser tests maps the bundles which they load to the sources (see
# ts/browser_tests/coverage_lcov.ts).
# So each such bundle is built again in build/maps/, with the same options and its source map. The shipped bundle
# holds no link to the map. The coverage checks that both builds of a bundle are the same.
SOURCE_MAPS = build/maps
SOURCE_MAP = --sourcemap=external
MAPPED_BUNDLES = $(addprefix $(SOURCE_MAPS)/,$(notdir $(BUNDLE) $(MODULE) $(IIFE) $(EXPORT_ENTRY) $(EXPORT_TEST_ENTRY) \
    $(PDF_ENTRY) $(SUBSET_ENTRY)))

$(SOURCE_MAPS)/$(notdir $(BUNDLE)): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(BUNDLE_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(MODULE)): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(MODULE_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(IIFE)): $(TS_LIBRARY) $(GENERATED_TS) $(LICENSE_BANNER)
	$(ESBUILD) $(IIFE_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(EXPORT_ENTRY)): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json \
    $(EXPORT_LICENSE_BANNER)
	$(NPX) esbuild $(EXPORT_ENTRY_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(EXPORT_TEST_ENTRY)): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json
	$(NPX) esbuild $(EXPORT_TEST_ENTRY_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(PDF_ENTRY)): $(TS_LIBRARY) $(GENERATED_TS) ts/package.json ts/package-lock.json \
    $(PDF_LICENSE_BANNER)
	$(NPX) esbuild $(PDF_ENTRY_OPTIONS) $(SOURCE_MAP) --outfile=../$@

$(SOURCE_MAPS)/$(notdir $(SUBSET_ENTRY)): $(TS_LIBRARY) $(WOFF2_DECODER) ts/package.json ts/package-lock.json \
    $(SUBSET_LICENSE_BANNER)
	$(NPX) esbuild $(SUBSET_ENTRY_OPTIONS) $(SOURCE_MAP) --outfile=../$@

# The standalone page's template holds the integrity of the classic script, which the bundle gives the pages it writes.
# Its build fails unless plotly.js, the classic script, the PDF code and the subsetter code can be in its inline script
# elements.
$(STANDALONE_TEMPLATE): $(STANDALONE_TEMPLATE_SOURCE) scripts/standalone_page.ts scripts/small_page.ts \
    scripts/license_banner.ts scripts/typescript_tools.ts ts/src/render/error_box.ts $(IIFE) $(PDF_ENTRY) \
    $(SUBSET_ENTRY) dist/js/package.json $(PLOTLY_PACKAGE)/plotly.min.js
	$(NODE) scripts/standalone_page.ts $< dist/js $(PLOTLY_PACKAGE)/plotly.min.js $@

$(PLOTLY): $(PLOTLY_PACKAGE)/plotly.min.js ts/package-lock.json
	cp $< $@

$(EXPORT_PAGE): $(EXPORT_PAGE_SOURCE)
	cp $< $@

$(NOTEBOOK_TEMPLATES): dist/js/somegraphs.%.html: ts/src/render/%.html
	cp $< $@

# The export entry imports only the types of the bundle and of the subsetter code, so it holds only its own code. It
# starts with its own license comment.
EXPORT_ENTRY_OPTIONS = src/render/export_page.ts --bundle --format=iife --minify \
    --banner:js="$$(cat ../$(EXPORT_LICENSE_BANNER))"

$(EXPORT_METAFILE): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json | build
	@mkdir -p $(dir $@)
	$(NPX) esbuild src/render/export_page.ts --bundle --format=iife --metafile=../$@ --outfile=../$(dir $@)export.js

$(EXPORT_LICENSE_BANNER): $(EXPORT_METAFILE) LICENSE.md scripts/license_banner.ts
	$(NODE) scripts/license_banner.ts $< ts LICENSE.md $@

$(EXPORT_ENTRY): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json $(EXPORT_LICENSE_BANNER)
	$(NPX) esbuild $(EXPORT_ENTRY_OPTIONS) --outfile=../$@

# The test page is the export page with the test script right after the feature check, before the other scripts.
$(EXPORT_TEST_PAGE): $(EXPORT_PAGE_SOURCE)
	sed 's|^\( *\)<script src="plotly.min.js"></script>$$|\1<script src="somegraphs.export_test.js"></script>\n&|' \
	    $< > $@.tmp
	grep -q '<script src="somegraphs.export_test.js"></script>' $@.tmp
	mv $@.tmp $@

EXPORT_TEST_ENTRY_OPTIONS = src/render/export_test_page.ts --bundle --format=iife --minify
$(EXPORT_TEST_ENTRY): $(TS_LIBRARY) $(GENERATED_TS) ts/package-lock.json
	$(NPX) esbuild $(EXPORT_TEST_ENTRY_OPTIONS) --outfile=../$@

$(EXPORT_TEST_FONT): $(LATO_REGULAR_WOFF2) ts/package-lock.json
	cp $< $@

# The PDF entry holds PDFKit with the metrics of its standard fonts, svg-to-pdfkit, and fontkit with only its TrueType
# format (see ts/src/render/fontkit_ttf.ts). It decodes WOFF2 fonts with the subsetter code's decoder. PDFKit finds
# its color profile by `import.meta.url`, which a classic script has none of, so the build gives it one.
#
# The entry starts with its own license comment. Its metafile lists the packages which it holds. The build copies
# svg-to-pdfkit, so the comment names it explicitly.
PDF_BUNDLE_OPTIONS = src/render/pdf_code.ts --bundle --format=iife --global-name=SomeGraphsPdf \
    --define:import.meta.url='"pdfkit:/"' --alias:fontkit=./src/render/fontkit_ttf.ts --external:fs --external:path
PDF_ENTRY_OPTIONS = $(PDF_BUNDLE_OPTIONS) --minify --banner:js="$$(cat ../$(PDF_LICENSE_BANNER))"

$(PDF_METAFILE): $(TS_LIBRARY) $(SVG_TO_PDFKIT) ts/package.json ts/package-lock.json | build
	@mkdir -p $(dir $@)
	$(NPX) esbuild $(PDF_BUNDLE_OPTIONS) --metafile=../$@ --outfile=../$(dir $@)pdf.js

$(PDF_LICENSE_BANNER): $(PDF_METAFILE) LICENSE.md scripts/license_banner.ts
	$(NODE) scripts/license_banner.ts $< ts LICENSE.md $@ ts/node_modules/svg-to-pdfkit

$(PDF_ENTRY): $(TS_LIBRARY) $(SVG_TO_PDFKIT) ts/package.json ts/package-lock.json $(PDF_LICENSE_BANNER)
	$(NPX) esbuild $(PDF_ENTRY_OPTIONS) --outfile=../$@

# The subsetter entry holds HarfBuzz's subsetter (see ts/src/render/font_subsets.ts), with its WebAssembly as its
# bytes, and wawoff2's WOFF2 decoder (see ts/src/render/woff_fonts.ts). The decoder requires Node's modules only under
# Node.
#
# The entry starts with its own license comment. Its metafile lists HarfBuzz. The build copies wawoff2's decoder, which
# holds Brotli's decoder without Brotli's notice. So the comment names both explicitly.
SUBSET_BUNDLE_OPTIONS = src/render/subset_code.ts --bundle --format=iife --global-name=SomeGraphsSubset \
    --loader:.wasm=binary --external:fs --external:path
SUBSET_ENTRY_OPTIONS = $(SUBSET_BUNDLE_OPTIONS) --minify --banner:js="$$(cat ../$(SUBSET_LICENSE_BANNER))"

$(SUBSET_METAFILE): $(TS_LIBRARY) $(WOFF2_DECODER) ts/package.json ts/package-lock.json | build
	@mkdir -p $(dir $@)
	$(NPX) esbuild $(SUBSET_BUNDLE_OPTIONS) --metafile=../$@ --outfile=../$(dir $@)subset.js

$(SUBSET_LICENSE_BANNER): $(SUBSET_METAFILE) LICENSE.md licenses/brotli.txt scripts/license_banner.ts
	$(NODE) scripts/license_banner.ts $< ts LICENSE.md $@ ts/node_modules/wawoff2 \
	    --notice "Brotli, which wawoff2 holds (MIT)" licenses/brotli.txt

$(SUBSET_ENTRY): $(TS_LIBRARY) $(WOFF2_DECODER) ts/package.json ts/package-lock.json $(SUBSET_LICENSE_BANNER)
	$(NPX) esbuild $(SUBSET_ENTRY_OPTIONS) --outfile=../$@

# The small page's template holds the jsDelivr URL and the integrity of each script it loads: plotly.js at the version
# of the lockfile, and the classic script at the version of the package. It also holds the code of the error box, from
# the same source as the bundle's.
$(SMALL_TEMPLATE): $(SMALL_TEMPLATE_SOURCE) scripts/small_page.ts scripts/typescript_tools.ts \
    ts/src/render/error_box.ts $(IIFE) dist/js/package.json ts/package-lock.json
	$(NODE) scripts/small_page.ts $< $(PLOTLY_PACKAGE) dist/js $@

# Both templates for the bundle, which keep the token of the classic script's integrity, and the integrities of the PDF
# code and of the subsetter code.
$(PAGE_TEMPLATES_TS): $(SMALL_TEMPLATE_SOURCE) $(STANDALONE_TEMPLATE_SOURCE) scripts/page_templates.ts \
    scripts/small_page.ts scripts/standalone_page.ts scripts/typescript_tools.ts ts/src/render/error_box.ts \
    $(PDF_ENTRY) $(SUBSET_ENTRY) dist/js/package.json ts/package-lock.json
	@mkdir -p $(dir $@)
	$(NODE) scripts/page_templates.ts $(SMALL_TEMPLATE_SOURCE) $(STANDALONE_TEMPLATE_SOURCE) $(PLOTLY_PACKAGE) dist/js $@

# The declarations keep the doc comments, so editors show them. The generator also type-checks what it wrote.
$(DECLARATIONS): $(TS_LIBRARY) $(GENERATED_TS) ts/tsconfig.json
	$(NPX) dts-bundle-generator --project tsconfig.json --no-banner --silent --out-file ../$@ src/index.ts

# Tests: the C natively (also under the sanitizers), the determinism of the WebAssembly build against the native one,
# the TypeScript unit tests, the browser tests of the published bundle, the tests of the scripts, and the tests of the
# generated Julia, Python and R code. The Julia packages also run their toolchain's checks. The generated Julia and
# Python types are compared with those of the reference packages.

test: build/.did.test-c build/.did.test-c-sanitizers build/.did.determinism build/.did.test-ts build/.did.test-browser \
    build/.did.test-scripts build/.did.julia-package build/.did.julia-golden build/.did.julia-golden-json-021 \
    build/.did.test-python build/.did.test-python-pandas-2 build/.did.test-r build/.did.reference

build/native/%: c/test/%.c $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O2 $(C_NATIVE) $(C_SOURCES) $< -lm -o $@

build/native/%_sanitizers: c/test/%.c $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer $(C_NATIVE) \
	    $(C_SOURCES) $< -lm -o $@

build/.did.test-c: $(C_TEST_NAMES:%=build/native/%)
	for name in $(C_TEST_NAMES); do build/native/$$name; done
	@touch $@

build/.did.test-c-sanitizers: $(C_TEST_NAMES:%=build/native/%_sanitizers)
	for name in $(C_TEST_NAMES); do build/native/$${name}_sanitizers; done
	@touch $@

# With --print, each C test prints the bits of what its function gives for fixed inputs. Given the test's name,
# ts/test/determinism.ts prints the same from the WebAssembly build.
build/.did.determinism: $(C_TEST_NAMES:%=build/native/%) $(GENERATED_TS) ts/test/determinism.ts
	@mkdir -p build/determinism
	for name in $(C_TEST_NAMES); do \
	    build/native/$$name --print > build/determinism/$$name.native.txt; \
	    $(NODE) ts/test/determinism.ts $$name > build/determinism/$$name.wasm.txt; \
	    diff build/determinism/$$name.native.txt build/determinism/$$name.wasm.txt; \
	done
	@touch $@

# The renderer's tests load the generated code of the schema, which isn't covered here (the scripts' round trips test
# it). Giving c8 an exclude replaces its defaults, so those which matter are repeated.
build/.did.test-ts: $(TS_SOURCES) $(PAGE_TEMPLATE_SOURCES) $(SCRIPTS) $(GENERATED_TS) \
    $(wildcard $(PAGE_FIXTURE)/*.json) $(wildcard $(TEMPLATE_FILLER_FIXTURE)/*.json) \
    $(wildcard $(PUTS_AND_COPIES_FIXTURE)/*.json) $(wildcard $(FLIPS_FIXTURE)/*.json) \
    $(wildcard $(HELPERS_FIXTURE)/*.json) $(wildcard $(WRAPPER_SHAPE_FIXTURE)/*.json) \
    $(wildcard $(NOTEBOOK_OUTPUTS_FIXTURE)/*.json) | build
	$(NPX) c8 --reporter=lcovonly --reports-dir=../build/coverage/ts --temp-directory=../build/coverage/ts/tmp \
	    --src=src --all=false --exclude 'test/**' --exclude '**/*.d.ts' --exclude 'src/schema/**' \
	    node --test 'test/*.test.ts'
	@touch $@

# The browser tests draw with the pinned plotly.js, and show graphs of the parity fixtures, also in standalone pages,
# and in small pages whose requests to jsDelivr are served from the local files. They compare the widths of texts which
# the Node tests measure with Chromium's. At most 16 workers run them. With Playwright's default of half the cores,
# they timed out on a loaded machine. The pages of the tests record the coverage of the bundles' code (see
# ts/browser_tests/coverage.ts), which ts/browser_tests/coverage_lcov.ts maps to the sources.
build/.did.test-browser: $(DIST) $(wildcard ts/browser_tests/*) ts/playwright.config.ts scripts/serve.ts \
    ts/package-lock.json ts/test/parity_fixtures.ts ts/test/text_measurer.ts ts/test/plotly_globals.ts \
    $(wildcard $(PARITY)/*.json) $(MAPPED_BUNDLES) | build
	rm -rf build/coverage/browser
	cd ts && LD_LIBRARY_PATH=$(CONDA_ENV)/lib SOMEGRAPHS_BROWSER_COVERAGE=../build/coverage/browser/recorded \
	    npx --no-install playwright test --project=chromium --workers=16
	cd ts && $(NODE) browser_tests/coverage_lcov.ts ../build/coverage/browser/recorded ../dist/js ../$(SOURCE_MAPS) \
	    ../build/coverage/browser/lcov.info
	@touch $@

# Only the scripts are covered here (the TS sources the tests import are covered by their own tests), without the
# generated goldens. Giving c8 an exclude replaces its defaults, so those which matter are repeated.
build/.did.test-scripts: $(SCRIPTS) $(TS_LIBRARY) $(SCHEMA_TS) $(JULIA_FORMAT_ENV) $(REFERENCE_ENV) | build
	$(TS_TOOLS)/c8 --reporter=lcovonly --reports-dir=build/coverage/scripts \
	    --temp-directory=build/coverage/scripts/tmp --src=scripts --all=false \
	    --include 'scripts/**' --exclude '**/*.test.ts' --exclude '**/*.d.ts' --exclude 'scripts/test/golden/**' \
	    node --test 'scripts/test/*.test.ts'
	@touch $@

# Each package runs its checks in parallel, after its `precompile` resolves and compiles its workspace. They share the
# jobs of the top `make -j`.
build/.did.julia-package: $(JULIA_SCHEMA) julia/Project.toml julia/Makefile $(JULIA_HARNESS) $(wildcard julia/test/*) \
    $(JULIA_TOOLS) | build
	$(MAKE) -C julia check_tools lint floss jet aqua test
	@touch $@

# The golden package is a workspace of its own, since it has the harness package's name and UUID. Its tests are a
# project of its workspace, so they are a real directory: a linked directory would be activated at the path it points
# to, outside the workspace. The directory holds a copy of the tests' project, and links to the tests' scripts, so the
# package's checks (e.g. floss) read the scripts themselves.
$(GOLDEN_PACKAGE)/src/SomeGraphsSchemaHarness.jl: $(JULIA_GOLDEN) julia/Project.toml julia/Makefile $(JULIA_HARNESS) \
    $(JULIA_TOOLS) $(JULIA_TESTS)/Project.toml | build
	rm -rf $(GOLDEN_PACKAGE)
	mkdir -p $(dir $@) $(GOLDEN_PACKAGE)/test
	cp julia/Project.toml julia/Makefile $(GOLDEN_PACKAGE)/
	cp -r julia/deps $(GOLDEN_PACKAGE)/deps
	rm -f $(GOLDEN_PACKAGE)/deps/.did.*
	cp $(JULIA_TESTS)/Project.toml $(GOLDEN_PACKAGE)/test/
	ln -s $(abspath $(JULIA_TESTS))/runtests.jl $(GOLDEN_PACKAGE)/test/runtests.jl
	ln -s $(abspath $(JULIA_TESTS))/compile_test.jl $(GOLDEN_PACKAGE)/test/compile_test.jl
	ln -s $(abspath $(JULIA_TESTS))/compile_executor.jl $(GOLDEN_PACKAGE)/test/compile_executor.jl
	cp $(JULIA_GOLDEN) $(dir $@)schema.jl
	cp $(JULIA_HARNESS) $(dir $@)

# The golden package's workspace is resolved and compiled once, before its checks and the tests with the old JSON.jl.
build/.did.julia-golden-precompile: $(GOLDEN_PACKAGE)/src/SomeGraphsSchemaHarness.jl $(JULIA_SCHEMA) $(SCRIPTS) | build
	$(MAKE) -C $(GOLDEN_PACKAGE) precompile
	@touch $@

build/.did.julia-golden: build/.did.julia-golden-precompile | build
	$(MAKE) -C $(GOLDEN_PACKAGE) lint floss jet aqua untested_lines
	@touch $@

# The tests of the golden module again, with the old JSON.jl (0.21), which its compat also allows. They run in their own
# environment, outside the golden package's workspace, whose manifest has one JSON.jl. The environment is a copy of the
# tests' one whose compat allows only the old JSON.jl, without its `[sources]`, since the copy isn't beside the package.
# It needs the golden package resolved and compiled, and runs beside the golden package's checks. It compiles the same
# package against the old JSON.jl. Julia writes that to a cache file of its own, and waits on the package's lock while
# another process compiles it.
JSON_021_ENV = build/julia_golden_json_021
build/.did.julia-golden-json-021: build/.did.julia-golden-precompile | build
	rm -rf $(JSON_021_ENV)
	mkdir -p $(JSON_021_ENV)
	sed -e 's/^JSON = "0.21, 1"$$/JSON = "0.21"/' -e '/^\[sources\]$$/,/^$$/d' $(JULIA_TESTS)/Project.toml \
	    > $(JSON_021_ENV)/Project.toml
	julia --project=$(JSON_021_ENV) -e 'using Pkg; Pkg.develop(; path = "$(GOLDEN_PACKAGE)"); Pkg.instantiate()'
	julia --project=$(JSON_021_ENV) -e 'using JSON; @assert pkgversion(JSON) < v"1"'
	julia --project=$(JSON_021_ENV) $(JULIA_TESTS)/runtests.jl
	@touch $@

# The coverage of the golden module, whose data file is kept out of the sources.
build/.did.test-python: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	@mkdir -p build/coverage
	$(PYTHON_ENV) COVERAGE_FILE=build/coverage/python.data pytest -p no:cacheprovider --quiet \
	    --cov=fixture_somegraphs_schema --cov-report=lcov:build/coverage/python.lcov $(PYTHON_TESTS)
	@touch $@

# The tests of the golden module again, with pandas 2, which the generated code also supports (the environment has
# pandas 3). pandas 2 (and pytz, which only it needs) is installed under build/, without the dependencies the
# environment already has, and comes first in the path. The coverage is that of the run with pandas 3.
PANDAS_2_ENV = build/python_pandas_2
build/.did.test-python-pandas-2: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	rm -rf $(PANDAS_2_ENV)
	pip install --quiet --no-deps --target $(PANDAS_2_ENV) "pandas<3" pytz
	PYTHONPATH=$(PANDAS_2_ENV) python -c 'import pandas; assert pandas.__version__.startswith("2.")'
	PYTHONPATH=$(PANDAS_2_ENV):$(PYTHON_PATH) PYTHONDONTWRITEBYTECODE=1 pytest -p no:cacheprovider --quiet \
	    $(PYTHON_TESTS)
	@touch $@

build/.did.test-r: $(SCRIPTS) $(R_SCHEMA) | build
	@mkdir -p build/coverage
	Rscript scripts/test_r.R $(R_GOLDEN)/somegraphs_schema.R $(R_TESTS)/test_schema.R build/coverage/r.lcov
	@touch $@

# The environment of the Julia reader, resolved once, like that of JuliaFormatter.
$(REFERENCE_ENV): scripts/reference/Project.toml | build
	julia --project=scripts/reference -e 'using Pkg; Pkg.resolve(); Pkg.instantiate()'
	@touch $@

build/reference/julia.json: $(JULIA_SCHEMA) $(SCRIPTS) $(REFERENCE_ENV) | build
	@mkdir -p $(dir $@)
	$(READ_JULIA) $(JULIA_SCHEMA) > $@

build/reference/python.json: $(PYTHON_SCHEMA) $(SCRIPTS) | build
	@mkdir -p $(dir $@)
	$(READ_PYTHON) $(PYTHON_SCHEMA) > $@

build/.did.reference: build/reference/julia.json build/reference/python.json $(SCRIPTS)
	$(NODE) scripts/reference/compare.ts julia $(REFERENCE)/somegraphs_jl.json build/reference/julia.json \
	    $(REFERENCE)/differences.json
	$(NODE) scripts/reference/compare.ts python $(REFERENCE)/somegraphspy.json build/reference/python.json \
	    $(REFERENCE)/differences.json
	@touch $@

# Snapshot the types of the reference packages, with the commits they are read from. Their sources must be committed.
reference: $(REFERENCE_ENV)
	test -z "$$(git -C $(SOMEGRAPHS_JL) status --porcelain -- src)"
	test -z "$$(git -C $(SOMEGRAPHSPY) status --porcelain -- somegraphspy)"
	{ printf '{ "commit": "%s", "definitions": ' "$$(git -C $(SOMEGRAPHS_JL) rev-parse HEAD)"; \
	    $(READ_JULIA) $(SOMEGRAPHS_JL)/src/*.jl; printf '}\n'; } > $(REFERENCE)/somegraphs_jl.json
	{ printf '{ "commit": "%s", "definitions": ' "$$(git -C $(SOMEGRAPHSPY) rev-parse HEAD)"; \
	    $(READ_PYTHON) $(SOMEGRAPHSPY)/somegraphspy/*.py; printf '}\n'; } > $(REFERENCE)/somegraphspy.json
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --write $(REFERENCE)/somegraphs_jl.json \
	    $(REFERENCE)/somegraphspy.json

# Record the parity fixtures and the placement fixtures from what the current renderer gives for their inputs (see
# ts/test/parity_drawings.ts): each graph's figure, sizes and hover texts, each heatmap's placement, and each invalid
# graph's error. Their tests expect exactly these. The gate never runs this.
parity_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_parity_fixture.ts
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(PARITY) $(PLACEMENT_PARITY)

# Record the offsets which the current placement of point labels gives the labels of its random cases (see
# ts/test/label_placement_cases.ts), which its tests expect. The gate never runs this.
label_placement_fixture:
	$(NODE) scripts/record_label_placement.ts $(LABEL_PLACEMENT_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(LABEL_PLACEMENT_FIXTURE)

# Record the page fixture: the cases of ts/test/page_cases.ts, with the exact page which the current filling of the
# page templates writes for each. Its tests check every case's page, and every other language's page writer passes it.
# The gate never runs this.
page_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_page_fixture.ts $(PAGE_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(PAGE_FIXTURE)

# Record the template filler's fixture: the cases of ts/test/template_filler_cases.ts, with the text each fills. Its
# tests fill every case, and every other language's template filler passes it. The gate never runs this.
template_filler_fixture:
	$(NODE) scripts/record_template_filler_fixture.ts $(TEMPLATE_FILLER_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(TEMPLATE_FILLER_FIXTURE)

# Record the puts' and copies' fixture: the cases of ts/test/puts_and_copies_cases.ts, with the data of the graph after
# each put, or what each get returns. Its tests run every case, and every other language's puts and copies pass it. The
# gate never runs this.
puts_and_copies_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_puts_and_copies_fixture.ts $(PUTS_AND_COPIES_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(PUTS_AND_COPIES_FIXTURE)

# Record the flips' fixture: the cases of ts/test/flips_cases.ts, with each graph after its axes are flipped. Its tests
# run every case, and every other language's flips pass it. The gate never runs this.
flips_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_flips_fixture.ts $(FLIPS_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(FLIPS_FIXTURE)

# Record the helpers' fixture: the cases of ts/test/helpers_cases.ts, with what each helper returns, and the values of
# the constants. Its tests run every case, and every other language's helpers pass it. The gate never runs this.
helpers_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_helpers_fixture.ts $(HELPERS_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(HELPERS_FIXTURE)

# Record the wrapper shape's fixture: the cases of ts/test/wrapper_shape_cases.ts, with the fields of each result. Its
# tests run every case, and every other language's graph objects pass it. The gate never runs this.
wrapper_shape_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_wrapper_shape_fixture.ts $(WRAPPER_SHAPE_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(WRAPPER_SHAPE_FIXTURE)

# Record the notebook outputs' fixture: the cases of ts/test/notebook_outputs_cases.ts, with the output of each. Its
# tests run every case, and every other language's display of a drawing passes it. The gate never runs this.
notebook_outputs_fixture: $(GENERATED_TS)
	$(NODE) scripts/record_notebook_outputs_fixture.ts $(NOTEBOOK_OUTPUTS_FIXTURE)
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --log-level warn --write $(NOTEBOOK_OUTPUTS_FIXTURE)

# Coverage: every uncovered line must be marked UNTESTED (see scripts/untested_lines.ts).

coverage: build/.did.coverage

build/native/%_coverage: c/test/%.c $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O0 -fprofile-instr-generate -fcoverage-mapping $(C_NATIVE) $(C_SOURCES) $< -lm -o $@

# The coverage of the C sources by all the C tests together.
C_COVERAGE_TESTS = $(C_TEST_NAMES:%=build/native/%_coverage)
build/coverage/c.lcov: $(C_COVERAGE_TESTS)
	@mkdir -p $(dir $@)
	for name in $(C_TEST_NAMES); do \
	    LLVM_PROFILE_FILE=build/coverage/$$name.profraw build/native/$${name}_coverage --print > /dev/null; \
	done
	llvm-profdata merge -o build/coverage/c.profdata $(C_TEST_NAMES:%=build/coverage/%.profraw)
	llvm-cov export -format=lcov -instr-profile=build/coverage/c.profdata $(firstword $(C_COVERAGE_TESTS)) \
	    $(addprefix -object=,$(wordlist 2,$(words $(C_COVERAGE_TESTS)),$(C_COVERAGE_TESTS))) $(C_SOURCES) > $@

# Each lcov file names its sources relative to where its tests ran: ts/ for the TypeScript sources, the root for the C
# sources, the scripts and the golden Python and R modules.
build/.did.coverage: build/.did.test-ts build/.did.test-browser build/.did.test-scripts build/.did.test-python \
    build/.did.test-r build/coverage/c.lcov scripts/untested_lines.ts
	cd ts && $(NODE) ../scripts/untested_lines.ts ../build/coverage/ts/lcov.info ../build/coverage/browser/lcov.info
	$(NODE) scripts/untested_lines.ts build/coverage/c.lcov build/coverage/scripts/lcov.info \
	    build/coverage/python.lcov build/coverage/r.lcov
	@touch $@

# Documentation: TypeDoc for the TypeScript API and its usage page, Doxygen for the C API. Both fail on any warning.
# The manual of the version goes in docs/v<version>, with an index of its 2 parts. Git ignores it: `make
# publish_docs` publishes it on the branch gh-pages, after main is pushed (see scripts/publish_docs.sh).

MANUAL = docs/v$(shell sed -n 's/^    "version": "\(.*\)",$$/\1/p' ts/package.json)

docs: build/.did.docs

build/.did.docs: $(TS_SOURCES) $(TS_DOCS) ts/typedoc.json $(GENERATED_TS) $(C_HEADERS) c/Doxyfile \
    scripts/manual_index.html | build
	$(NPX) typedoc
	doxygen c/Doxyfile
	cp scripts/manual_index.html $(MANUAL)/index.html
	@touch $@

publish_docs: docs
	scripts/publish_docs.sh

# Package checks: the exports of the WebAssembly module, and the contents of the published package.

exports: build/.did.exports

build/.did.exports: $(WASM) c/exports.txt scripts/wasm_exports.ts | build
	$(NODE) scripts/wasm_exports.ts $(WASM) | diff c/exports.txt -
	@touch $@

pack: build/.did.pack build/.did.pack-consumer build/.did.pdf-size build/.did.subset-size

# The npm package is dist/js: the module, its declarations, the minified bundle and the classic script (each with the
# WebAssembly module embedded), the PDF code, the subsetter code, the templates of the standalone and the small pages,
# the templates of the notebook outputs, and its package.json.
PACKED = build/pack/somegraphsts.tgz
$(PACKED): $(BUNDLE) $(MODULE) $(DECLARATIONS) $(IIFE) $(PDF_ENTRY) $(SUBSET_ENTRY) $(STANDALONE_TEMPLATE) \
    $(SMALL_TEMPLATE) $(NOTEBOOK_TEMPLATES) dist/js/package.json | build
	rm -rf $(dir $@)
	mkdir -p $(dir $@)
	cd dist/js && npm pack --quiet --pack-destination ../../$(dir $@) > /dev/null
	mv $(dir $@)somegraphsts-*.tgz $@

build/.did.pack: $(PACKED)
	tar -tzf $(PACKED) | sort | diff - <(printf 'package/%s\n' package.json somegraphs.d.ts somegraphs.iife.js \
	    somegraphs.js somegraphs.mjs somegraphs.notebook_image.html somegraphs.notebook_page.html \
	    somegraphs.notebook_part.html somegraphs.notebook_pdf.html somegraphs.pdf.js somegraphs.small.html \
	    somegraphs.standalone.html somegraphs.subset.js)
	@touch $@

# A page which makes a PDF downloads the PDF code, which must stay within 176 KB gzipped.
PDF_ENTRY_MAX_GZIPPED_BYTES = 176000
build/.did.pdf-size: $(PDF_ENTRY) | build
	n_bytes=$$(gzip -c $(PDF_ENTRY) | wc -c); \
	if [ $$n_bytes -gt $(PDF_ENTRY_MAX_GZIPPED_BYTES) ]; then \
	    echo "$(PDF_ENTRY) is $$n_bytes bytes gzipped, over $(PDF_ENTRY_MAX_GZIPPED_BYTES)" >&2; exit 1; \
	fi
	@touch $@

# A page which makes a PDF, or an SVG with subsets of its fonts, downloads the subsetter code, which must stay within
# 512 KB gzipped.
SUBSET_ENTRY_MAX_GZIPPED_BYTES = 512000
build/.did.subset-size: $(SUBSET_ENTRY) | build
	n_bytes=$$(gzip -c $(SUBSET_ENTRY) | wc -c); \
	if [ $$n_bytes -gt $(SUBSET_ENTRY_MAX_GZIPPED_BYTES) ]; then \
	    echo "$(SUBSET_ENTRY) is $$n_bytes bytes gzipped, over $(SUBSET_ENTRY_MAX_GZIPPED_BYTES)" >&2; exit 1; \
	fi
	@touch $@

# A consumer project installs the packed package, and imports it by its name. It is type-checked with the bundler and
# the nodenext resolutions, then run. npm installs the package with its dependency on plotly.js, offline, from npm's
# cache, which installing ts/ fills.
CONSUMER = build/consumer
build/.did.pack-consumer: $(PACKED) $(TS_CONSUMER)
	rm -rf $(CONSUMER)
	mkdir -p $(CONSUMER)
	cp ts/test/consumer/* $(CONSUMER)/
	cd $(CONSUMER) && npm install --offline --no-audit --no-fund --silent ../../$(PACKED)
	test -f $(CONSUMER)/node_modules/plotly.js-dist-min/plotly.min.js
	$(TS_TOOLS)/tsc --project $(CONSUMER) --module esnext --moduleResolution bundler
	$(TS_TOOLS)/tsc --project $(CONSUMER) --module nodenext --moduleResolution nodenext
	$(NODE) $(CONSUMER)/consumer.ts
	@touch $@

# Nothing must be left marked as temporary, and everything must be staged for the commit.

# Like grep, git grep exits with 1 when it finds nothing, and with more on an error.
$(TODO_X):
	@status=0; git grep -i -n "$(TODO_X)" -- ':!docs' ':!julia/deps' || status=$$?; \
	if [ $$status -eq 0 ]; then echo "temporary code is left" >&2; exit 1; fi; \
	if [ $$status -ne 1 ]; then exit $$status; fi

# The generated outputs which are committed are staged here, after everything is built. Parallel `git add`s would race.
staged: ci
	@git add -A docs dist ts/src/schema julia/src
	@changes=$$(git status --porcelain); status=0; grep -E '^(.[^ ]|\?\?)' <<< "$$changes" || status=$$?; \
	if [ $$status -eq 0 ]; then echo "not everything is staged" >&2; exit 1; fi; \
	if [ $$status -ne 1 ]; then exit $$status; fi

# The directory of the build. A rule which needs it to exist names it as an order-only prerequisite.
build:
	@mkdir -p build

clean:
	rm -rf build ts/src/generated ts/test-results ts/playwright-report
