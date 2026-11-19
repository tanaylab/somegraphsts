# The development gate of SomeGraphs.js: the TypeScript and C equivalents of the Julia (JuliaPackageTools) and Python
# gates. `make -j ci` checks everything; `make reformat` reformats the sources; `make pc` also checks all is staged.

# Every recipe fails on the first failing command, including inside pipelines, and on unset variables.
SHELL := bash
.SHELLFLAGS := -e -u -o pipefail -c

CONDA_ENV ?= $(HOME)/anaconda3/envs/somegraphs-js
export PATH := $(CONDA_ENV)/bin:$(PATH)
# Requests to the local test server must never go through a proxy which the environment may name for other addresses.
export no_proxy := $(no_proxy),127.0.0.1,localhost
export NO_PROXY := $(no_proxy)
NPX = cd ts && npx --no-install
# The TypeScript tools run from the root (with ts/'s configurations) for the scripts, which live outside ts/.
TS_TOOLS = ts/node_modules/.bin
NODE = node
# Julia from juliaup, without the variables a conda environment may set for its own Julia.
JULIA = env -u JULIA_PROJECT -u JULIA_DEPOT_PATH -u JULIA_LOAD_PATH PATH=$(HOME)/.juliaup/bin:$$PATH \
    julia --startup-file=no --project=scripts/test/julia

C_SOURCES = $(wildcard c/src/*.c)
C_HEADERS = $(wildcard c/src/*.h)
C_TESTS = $(wildcard c/test/*.c)
C_TEST_HEADERS = $(wildcard c/test/*.h)
C_ALL = $(C_SOURCES) $(C_HEADERS) $(C_TESTS) $(C_TEST_HEADERS)
C_WARNINGS = -Wall -Wextra -Werror -Wdocumentation
C_NATIVE = -I$(CONDA_ENV)/include $(C_WARNINGS)
TS_SOURCES = $(wildcard ts/src/*.ts) $(wildcard ts/test/*.ts) $(wildcard ts/browser_tests/*.ts)
SCRIPTS = $(shell find scripts -type f)
TS_CONFIGS = ts/package.json ts/tsconfig.json ts/eslint.config.js ts/.prettierrc.json ts/playwright.config.ts
SCHEMAS = schema/somegraphs.schema.json schema/somegraphs.outputs.schema.json
WASM_TS = ts/src/generated/somegraphs_wasm.ts
SCHEMA_TS = ts/src/schema/types.ts ts/src/schema/check_schema.js ts/src/schema/check_schema.d.ts
GENERATED_TS = $(WASM_TS) $(SCHEMA_TS)
WASM = dist/wasm/somegraphs.wasm
BUNDLE = dist/js/somegraphs.js
JULIA_SCHEMA = dist/julia/SomeGraphsSchema.jl
PYTHON_SCHEMA = dist/python/somegraphs_schema.py
R_SCHEMA = dist/r/somegraphs_schema.R
DIST = $(WASM) $(BUNDLE) $(JULIA_SCHEMA) $(PYTHON_SCHEMA) $(R_SCHEMA)
# The R tests source the golden file of the fixture schema.
R_TESTS = scripts/test/r
R_GOLDEN = scripts/test/golden/r
# The Python tests import the golden module of the fixture schema. No Python tool writes caches into the sources.
PYTHON_TESTS = scripts/test/python
PYTHON_GOLDEN = scripts/test/golden/python
PYTHON_ENV = PYTHONPATH=$(PYTHON_GOLDEN) MYPYPATH=$(PYTHON_GOLDEN) PYTHONDONTWRITEBYTECODE=1
ISORT = isort --line-length 120 --force-single-line-imports
BLACK = black --line-length 120 --target-version py311
MYPY = mypy --strict --python-version 3.11 --cache-dir build/mypy
# Spelled indirectly, so the check for leftover temporary code doesn't find its own name in this file.
TODO = todo
TODO_X = $(TODO)x

.PHONY: ci pc reformat format text lint typecheck analyze build test coverage docs exports pack $(TODO_X) staged clean

ci: format text lint typecheck analyze test coverage docs exports pack $(TODO_X)

pc: ci staged

# Formatting.

format: build/.did.format-ts build/.did.format-c build/.did.format-python

build/.did.format-ts: $(TS_SOURCES) $(SCRIPTS) $(TS_CONFIGS) $(SCHEMA_TS) | build
	$(NPX) prettier --check .
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --check scripts
	@touch $@

build/.did.format-c: $(C_ALL) c/.clang-format | build
	clang-format --style=file:c/.clang-format --dry-run --Werror $(C_ALL)
	@touch $@

build/.did.format-python: $(SCRIPTS) | build
	$(ISORT) --check-only $(PYTHON_TESTS)
	$(BLACK) --check $(PYTHON_TESTS)
	@touch $@

reformat:
	$(NPX) prettier --write .
	$(TS_TOOLS)/prettier --config ts/.prettierrc.json --write scripts
	clang-format --style=file:c/.clang-format -i $(C_ALL)
	$(ISORT) $(PYTHON_TESTS)
	$(BLACK) $(PYTHON_TESTS)

# Plain text checks of every tracked source file.

text: build/.did.text

build/.did.text: $(TS_SOURCES) $(SCRIPTS) $(SCHEMAS) $(SCHEMA_TS) $(C_ALL) | build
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

build/.did.lint-python: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	flake8 --max-line-length 120 $(PYTHON_TESTS) $(PYTHON_GOLDEN) $(PYTHON_SCHEMA)
	@touch $@

build/.did.lint-r: $(SCRIPTS) $(R_SCHEMA) .lintr | build
	Rscript scripts/lint_r.R scripts/lint_r.R $(wildcard $(R_TESTS)/*.R) $(wildcard $(R_GOLDEN)/*.R) $(R_SCHEMA)
	@touch $@

typecheck: build/.did.typecheck build/.did.typecheck-python

build/.did.typecheck: $(TS_SOURCES) $(SCRIPTS) $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) tsc --noEmit
	@touch $@

# The tests import the golden module, so this checks it too. The real module has the same name, so it is checked alone.
build/.did.typecheck-python: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	$(PYTHON_ENV) $(MYPY) $(PYTHON_TESTS)
	$(MYPY) $(PYTHON_SCHEMA)
	@touch $@

analyze: build/.did.analyze

build/.did.analyze: $(C_ALL) | build
	clang --analyze -Xclang -analyzer-werror $(C_NATIVE) $(C_SOURCES) -o /dev/null
	@touch $@

# Building the published outputs.

build: $(DIST)

$(WASM): $(C_SOURCES) $(C_HEADERS)
	clang --target=wasm32 -O3 -msimd128 -nostdlib -Wl,--no-entry -Wl,--strip-all $(C_WARNINGS) -o $@ $(C_SOURCES)

$(WASM_TS): $(WASM) scripts/embed_wasm.ts scripts/typescript_tools.ts
	@mkdir -p $(dir $@)
	$(NODE) scripts/embed_wasm.ts $< $@

# The TypeScript code of the schema is committed, like the docs.
$(SCHEMA_TS) &: $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) typescript ts/src/schema

# The Julia code of the schema, which the Julia package vendors.
$(JULIA_SCHEMA): $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) julia $(dir $@)

# The Python code of the schema, which the Python package vendors.
$(PYTHON_SCHEMA): $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) python $(dir $@)

# The R code of the schema, which the R package vendors.
$(R_SCHEMA): $(SCHEMAS) $(SCRIPTS)
	$(NODE) scripts/generator/generate.ts $(SCHEMAS) r $(dir $@)

$(BUNDLE): $(wildcard ts/src/*.ts) $(GENERATED_TS)
	$(NPX) esbuild src/index.ts --bundle --format=esm --platform=neutral --minify --outfile=../$@

# Tests: the C natively (also under the sanitizers), the determinism of the WebAssembly build against the native one,
# the TypeScript unit tests, the browser tests of the published bundle, the tests of the scripts, and the tests of the
# generated Julia, Python and R code.

test: build/.did.test-c build/.did.test-c-sanitizers build/.did.determinism build/.did.test-ts build/.did.test-browser \
    build/.did.test-scripts build/.did.test-julia build/.did.test-python build/.did.test-r

build/native/test_sum: $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O2 $(C_NATIVE) $(C_SOURCES) c/test/test_sum.c -lm -o $@

build/native/test_sum_sanitizers: $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer $(C_NATIVE) \
	    $(C_SOURCES) c/test/test_sum.c -lm -o $@

build/.did.test-c: build/native/test_sum
	build/native/test_sum
	@touch $@

build/.did.test-c-sanitizers: build/native/test_sum_sanitizers
	build/native/test_sum_sanitizers
	@touch $@

build/.did.determinism: build/native/test_sum $(GENERATED_TS) ts/test/determinism.ts
	build/native/test_sum --print > build/determinism.native.txt
	$(NODE) ts/test/determinism.ts > build/determinism.wasm.txt
	diff build/determinism.native.txt build/determinism.wasm.txt
	@touch $@

build/.did.test-ts: $(TS_SOURCES) $(SCRIPTS) $(GENERATED_TS) | build
	$(NPX) c8 --reporter=lcovonly --reports-dir=../build/coverage/ts --src=src --all=false \
	    node --test 'test/*.test.ts'
	@touch $@

build/.did.test-browser: $(DIST) $(wildcard ts/browser_tests/*) ts/playwright.config.ts scripts/serve.ts | build
	cd ts && LD_LIBRARY_PATH=$(CONDA_ENV)/lib npx --no-install playwright test
	@touch $@

# Only the scripts are covered here (the TS sources the tests import are covered by their own tests), without the
# generated goldens. Giving c8 an exclude replaces its defaults, so those which matter are repeated.
build/.did.test-scripts: $(SCRIPTS) | build
	$(TS_TOOLS)/c8 --reporter=lcovonly --reports-dir=build/coverage/scripts --src=scripts --all=false \
	    --include 'scripts/**' --exclude '**/*.test.ts' --exclude '**/*.d.ts' --exclude 'scripts/test/golden/**' \
	    node --test 'scripts/test/*.test.ts'
	@touch $@

build/.did.test-julia: $(SCRIPTS) $(JULIA_SCHEMA) | build
	$(JULIA) -e 'import Pkg; Pkg.instantiate()'
	$(JULIA) scripts/test/julia/runtests.jl
	@touch $@

build/.did.test-python: $(SCRIPTS) $(PYTHON_SCHEMA) | build
	$(PYTHON_ENV) pytest -p no:cacheprovider --quiet $(PYTHON_TESTS)
	@touch $@

build/.did.test-r: $(SCRIPTS) $(R_SCHEMA) | build
	Rscript -e 'testthat::test_file("$(R_TESTS)/test_schema.R", stop_on_failure = TRUE)'
	@touch $@

# Coverage: every uncovered line must be marked UNTESTED (see scripts/untested_lines.ts).

coverage: build/.did.coverage

build/native/test_sum_coverage: $(C_ALL) | build
	@mkdir -p $(dir $@)
	clang -O0 -fprofile-instr-generate -fcoverage-mapping $(C_NATIVE) $(C_SOURCES) c/test/test_sum.c -lm -o $@

build/coverage/c.lcov: build/native/test_sum_coverage
	@mkdir -p $(dir $@)
	LLVM_PROFILE_FILE=build/coverage/test_sum.profraw build/native/test_sum_coverage --print > /dev/null
	llvm-profdata merge -o build/coverage/test_sum.profdata build/coverage/test_sum.profraw
	llvm-cov export -format=lcov -instr-profile=build/coverage/test_sum.profdata build/native/test_sum_coverage \
	    $(C_SOURCES) > $@

# Each lcov file names its sources relative to where its tests ran: ts/ for the TypeScript sources, the root for the C
# sources and for the scripts.
build/.did.coverage: build/.did.test-ts build/.did.test-scripts build/coverage/c.lcov scripts/untested_lines.ts
	cd ts && $(NODE) ../scripts/untested_lines.ts ../build/coverage/ts/lcov.info
	$(NODE) scripts/untested_lines.ts build/coverage/c.lcov build/coverage/scripts/lcov.info
	@touch $@

# Documentation: TypeDoc for the TypeScript API, Doxygen for the C API. Both fail on any warning.

docs: build/.did.docs

build/.did.docs: $(TS_SOURCES) ts/typedoc.json $(GENERATED_TS) $(C_HEADERS) c/Doxyfile | build
	$(NPX) typedoc
	doxygen c/Doxyfile
	@touch $@

# Package checks: the exports of the WebAssembly module, and the contents of the published package.

exports: build/.did.exports

build/.did.exports: $(WASM) c/exports.txt scripts/wasm_exports.ts | build
	$(NODE) scripts/wasm_exports.ts $(WASM) | diff c/exports.txt -
	@touch $@

pack: build/.did.pack

# The npm package is dist/js: the bundle (with the WebAssembly module embedded) and its package.json.
build/.did.pack: $(BUNDLE) dist/js/package.json | build
	cd dist/js && npm pack --dry-run 2>&1 | grep -E 'somegraphs\.js$$' | wc -l | grep -qx 1
	@touch $@

# Nothing must be left marked as temporary, and everything must be staged for the commit.

# Like grep, git grep exits with 1 when it finds nothing, and with more on an error.
$(TODO_X):
	@status=0; git grep -i -n "$(TODO_X)" -- ':!docs' || status=$$?; \
	if [ $$status -eq 0 ]; then echo "temporary code is left" >&2; exit 1; fi; \
	if [ $$status -ne 1 ]; then exit $$status; fi

# The generated outputs which are committed are staged here, after everything is built. Parallel `git add`s would race.
staged: ci
	@git add -A docs dist ts/src/schema
	@changes=$$(git status --porcelain); status=0; grep -E '^(.[^ ]|\?\?)' <<< "$$changes" || status=$$?; \
	if [ $$status -eq 0 ]; then echo "not everything is staged" >&2; exit 1; fi; \
	if [ $$status -ne 1 ]; then exit $$status; fi

build:
	@mkdir -p build

clean:
	rm -rf build ts/src/generated ts/test-results ts/playwright-report
