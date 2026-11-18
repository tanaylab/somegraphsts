# The development gate of SomeGraphs.js: the TypeScript and C equivalents of the Julia (JuliaPackageTools) and Python
# gates. `make -j ci` checks everything; `make reformat` reformats the sources; `make pc` also checks all is staged.

CONDA_ENV ?= $(HOME)/anaconda3/envs/somegraphs-js
export PATH := $(CONDA_ENV)/bin:$(PATH)
# Requests to the local test server must never go through a proxy which the environment may name for other addresses.
export no_proxy := $(no_proxy),127.0.0.1,localhost
export NO_PROXY := $(no_proxy)
NPX = cd ts && npx --no-install
NODE = node

C_SOURCES = $(wildcard c/src/*.c)
C_HEADERS = $(wildcard c/src/*.h)
C_TESTS = $(wildcard c/test/*.c)
C_TEST_HEADERS = $(wildcard c/test/*.h)
C_ALL = $(C_SOURCES) $(C_HEADERS) $(C_TESTS) $(C_TEST_HEADERS)
C_WARNINGS = -Wall -Wextra -Werror -Wdocumentation
C_NATIVE = -I$(CONDA_ENV)/include $(C_WARNINGS)
TS_SOURCES = $(wildcard ts/src/*.ts) $(wildcard ts/test/*.ts) $(wildcard ts/browser_tests/*.ts)
TS_CONFIGS = ts/package.json ts/tsconfig.json ts/eslint.config.js ts/.prettierrc.json ts/playwright.config.ts
GENERATED_TS = ts/src/generated/somegraphs_wasm.ts
DIST = dist/somegraphs.wasm dist/somegraphs.js
# Spelled indirectly, so the check for leftover temporary code doesn't find its own name in this file.
TODO = todo
TODO_X = $(TODO)x

.PHONY: ci pc reformat format text lint typecheck analyze build test coverage docs exports pack $(TODO_X) staged clean

ci: format text lint typecheck analyze test coverage docs exports pack $(TODO_X)

pc: ci staged

# Formatting.

format: build/.did.format-ts build/.did.format-c

build/.did.format-ts: $(TS_SOURCES) $(TS_CONFIGS) | build
	$(NPX) prettier --check .
	@touch $@

build/.did.format-c: $(C_ALL) c/.clang-format | build
	clang-format --style=file:c/.clang-format --dry-run --Werror $(C_ALL)
	@touch $@

reformat:
	$(NPX) prettier --write .
	clang-format --style=file:c/.clang-format -i $(C_ALL)

# Plain text checks of every tracked source file.

text: build/.did.text

build/.did.text: $(TS_SOURCES) $(C_ALL) scripts/check_text.sh | build
	scripts/check_text.sh
	@touch $@

# Lint and static analysis.

lint: build/.did.lint-ts build/.did.lint-c

build/.did.lint-ts: $(TS_SOURCES) $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) eslint --max-warnings 0 src test browser_tests playwright.config.ts
	@touch $@

build/.did.lint-c: $(C_ALL) c/.clang-tidy | build
	clang-tidy --config-file=c/.clang-tidy --quiet $(C_SOURCES) $(C_TESTS) -- $(C_NATIVE)
	@touch $@

typecheck: build/.did.typecheck

build/.did.typecheck: $(TS_SOURCES) $(TS_CONFIGS) $(GENERATED_TS) | build
	$(NPX) tsc --noEmit
	@touch $@

analyze: build/.did.analyze

build/.did.analyze: $(C_ALL) | build
	clang --analyze -Xclang -analyzer-werror $(C_NATIVE) $(C_SOURCES) -o /dev/null
	@touch $@

# Building the published outputs.

build: $(DIST)

dist/somegraphs.wasm: $(C_SOURCES) $(C_HEADERS)
	clang --target=wasm32 -O3 -msimd128 -nostdlib -Wl,--no-entry -Wl,--strip-all $(C_WARNINGS) -o $@ $(C_SOURCES)

$(GENERATED_TS): dist/somegraphs.wasm scripts/embed_wasm.ts
	@mkdir -p $(dir $@)
	$(NODE) scripts/embed_wasm.ts $< $@

dist/somegraphs.js: $(wildcard ts/src/*.ts) $(GENERATED_TS)
	$(NPX) esbuild src/index.ts --bundle --format=esm --platform=neutral --minify --outfile=../$@

# Tests: the C natively (also under the sanitizers), the determinism of the WebAssembly build against the native one,
# the TypeScript unit tests, and the browser tests of the published bundle.

test: build/.did.test-c build/.did.test-c-sanitizers build/.did.determinism build/.did.test-ts build/.did.test-browser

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

build/.did.test-ts: $(TS_SOURCES) $(GENERATED_TS) | build
	$(NPX) c8 --reporter=lcovonly --reports-dir=../build/coverage/ts --src=src --all=false \
	    node --test 'test/*.test.ts'
	@touch $@

build/.did.test-browser: $(DIST) $(wildcard ts/browser_tests/*) ts/playwright.config.ts scripts/serve.ts | build
	cd ts && LD_LIBRARY_PATH=$(CONDA_ENV)/lib npx --no-install playwright test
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

# Each lcov file names its sources relative to where its tests ran: ts/ for c8, the root for llvm-cov.
build/.did.coverage: build/.did.test-ts build/coverage/c.lcov scripts/untested_lines.ts
	cd ts && $(NODE) ../scripts/untested_lines.ts ../build/coverage/ts/lcov.info
	$(NODE) scripts/untested_lines.ts build/coverage/c.lcov
	@touch $@

# Documentation: TypeDoc for the TypeScript API, Doxygen for the C API. Both fail on any warning.

docs: build/.did.docs

build/.did.docs: $(TS_SOURCES) ts/typedoc.json $(GENERATED_TS) $(C_HEADERS) c/Doxyfile | build
	$(NPX) typedoc
	doxygen c/Doxyfile
	@git add -A docs
	@touch $@

# Package checks: the exports of the WebAssembly module, and the contents of the published package.

exports: build/.did.exports

build/.did.exports: dist/somegraphs.wasm c/exports.txt scripts/wasm_exports.ts | build
	$(NODE) scripts/wasm_exports.ts dist/somegraphs.wasm | diff c/exports.txt -
	@touch $@

pack: build/.did.pack

build/.did.pack: $(DIST) dist/package.json | build
	cd dist && npm pack --dry-run 2>&1 | grep -E 'somegraphs\.(js|wasm)$$' | wc -l | grep -qx 2
	@git add -A dist
	@touch $@

# Nothing must be left marked as temporary, and everything must be staged for the commit.

$(TODO_X):
	@if git grep -i -n "$(TODO_X)" -- ':!docs'; then exit 1; fi

staged:
	@git add -A docs dist
	@if git status --porcelain | grep -E '^(.[^ ]|\?\?)'; then echo "not everything is staged" >&2; exit 1; fi

build:
	@mkdir -p build

clean:
	rm -rf build ts/src/generated ts/test-results ts/playwright-report
