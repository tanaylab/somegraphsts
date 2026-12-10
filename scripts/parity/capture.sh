#!/bin/bash
# Capture the parity fixtures from the tests of SomeGraphs.jl at a commit. The tests run in a detached worktree of the
# package beside it, made by its `make worktree`, with `runtests.patch` applied. The patch makes every `test_html` write
# the fixtures of its graph beside its page (see `test_html_hook.jl`). The tests still check every page. The worktree's
# sources also get `src.patch`, which makes every graph that fails to validate or to draw write its fixture under
# `invalid/`, with its error. A graph which the schema rejects is only listed in the summary. The fixtures then replace
# the contents of the fixtures directory, with `capture.json`, which names the commit. The worktree is removed at the
# end, whether the capture succeeded or not.
#
# The schema module, which the hook loads, takes its dependencies from the environment of its harness package (julia/),
# which must already be resolved. It comes after the tests' environment in the load path.
#
# The optional test prefixes run only some of the tests (as `test_prefixes` takes them), to try a capture quickly.
#
# Usage: scripts/parity/capture.sh <SomeGraphs.jl directory> <commit> <fixtures directory> [<test prefix> ...]
set -e -u -o pipefail
if [ $# -lt 3 ] || [ ! -d "$1" ]; then
    echo "usage: scripts/parity/capture.sh <SomeGraphs.jl directory> <commit> <fixtures directory> [<prefix> ...]" >&2
    exit 1
fi
PACKAGE=$(cd "$1" && pwd)
COMMIT=$(git -C "$PACKAGE" rev-parse --verify "$2^{commit}")
FIXTURES=$3
shift 3
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
TAG=parity_capture
WORKTREE="$PACKAGE.$TAG"
# Julia keeps at most this many compiled files of each package, and deletes the oldest (see the coordination rules).
export JULIA_MAX_NUM_PRECOMPILE_FILES=100

make -C "$PACKAGE" --no-print-directory worktree TAG=$TAG COMMIT="$COMMIT"
trap 'git -C "$PACKAGE" worktree remove --force "$WORKTREE"' EXIT
git -C "$WORKTREE" apply "$ROOT/scripts/parity/runtests.patch"
git -C "$WORKTREE" apply "$ROOT/scripts/parity/src.patch"

# A version of the tests which doesn't call `run_nested_tests` itself only registers its tests (the workspace's
# NestedTests runs them in that call). Calling it again after a version which does is harmless, since it runs only the
# registered tests which haven't run. No debug messages are logged, as in the tests of SomeGraphs.jl.
cd "$WORKTREE/test"
SOME_GRAPHS_JS="$ROOT" JULIA_LOAD_PATH="@:$ROOT/julia:@stdlib" JULIA_DEBUG="" \
    julia --project=. --color=no -e 'include("runtests.jl"); run_nested_tests()' "$@"

if [ -e actual/capture_failures.txt ]; then
    echo "the capture failed to convert these graphs:" >&2
    cat actual/capture_failures.txt >&2
    exit 1
fi
# The fixtures of the valid graphs, which are beside their pages, outside actual/invalid.
valid_files() {
    find actual -path actual/invalid -prune -o -name "$1" -print
}
N_PAGES=$(valid_files '*.html' | wc -l)
N_INPUTS=$(valid_files '*.input.json' | wc -l)
N_FIGURES=$(valid_files '*.figure.json' | wc -l)
N_SIZES=$(valid_files '*.sizes.json' | wc -l)
if [ "$N_INPUTS" -ne "$N_PAGES" ] || [ "$N_FIGURES" -ne "$N_PAGES" ] || [ "$N_SIZES" -ne "$N_PAGES" ]; then
    echo "the capture wrote $N_INPUTS inputs, $N_FIGURES figures and $N_SIZES sizes for $N_PAGES pages" >&2
    exit 1
fi
if [ -e actual/invalid_rejected.txt ]; then
    N_REJECTED=$(grep -c -v '^ ' actual/invalid_rejected.txt)
    REJECTED=$(cat actual/invalid_rejected.txt)
else
    N_REJECTED=0
    REJECTED=""
fi

mkdir -p actual/invalid

cd "$ROOT"
rm -rf "$FIXTURES"
mkdir -p "$FIXTURES/invalid"
ACTUAL="$WORKTREE/test/actual"
find "$ACTUAL" -path "$ACTUAL/invalid" -prune -o -name '*.json' -exec mv -t "$FIXTURES" {} +
find "$ACTUAL/invalid" -name '*.json' -exec mv -t "$FIXTURES/invalid" {} +
printf '{ "commit": "%s" }\n' "$COMMIT" > "$FIXTURES/capture.json"
echo "captured $N_PAGES graphs, with $(find "$FIXTURES" -name '*.placement.json' | wc -l) placements, at $COMMIT"
echo "captured $(find "$FIXTURES/invalid" -name '*.json' | wc -l) invalid graphs, of the kinds:"
find "$FIXTURES/invalid" -name '*.json' -exec sed -n 's/^{"type":"\([A-Za-z]*\)".*$/\1/p' {} + | sort | uniq -c
echo "the schema rejected $N_REJECTED invalid graphs, which have no fixtures:"
echo "$REJECTED"
