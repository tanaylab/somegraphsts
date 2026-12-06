#!/bin/bash
# Capture the placement fixtures from SomeGraphs.jl at a commit: the heatmaps of `placement_cases.jl`, each with the
# placement SomeGraphs.jl computes for it. The cases run in a detached worktree of the package beside it, made by its
# `make worktree`, in the environment of its tests, as `capture.sh` runs them. The worktree uses the live tree of
# Slanter.jl, which must have no uncommitted changes in its sources. The fixtures then replace the contents of the
# fixtures directory, with `capture.json`, which names the commits of SomeGraphs.jl and Slanter.jl. The worktree is
# removed at the end, whether the capture succeeded or not.
#
# Usage: scripts/parity/capture_placements.sh <SomeGraphs.jl directory> <commit> <fixtures directory>
set -e -u -o pipefail
if [ $# -ne 3 ] || [ ! -d "$1" ]; then
    echo "usage: scripts/parity/capture_placements.sh <SomeGraphs.jl directory> <commit> <fixtures directory>" >&2
    exit 1
fi
PACKAGE=$(cd "$1" && pwd)
COMMIT=$(git -C "$PACKAGE" rev-parse --verify "$2^{commit}")
FIXTURES=$3
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SLANTER=$(cd "$PACKAGE/../Slanter.jl" && pwd)
if ! git -C "$SLANTER" diff --quiet HEAD -- src; then
    echo "$SLANTER has uncommitted changes in its sources" >&2
    exit 1
fi
SLANTER_COMMIT=$(git -C "$SLANTER" rev-parse HEAD)
TAG=parity_placements
WORKTREE="$PACKAGE.$TAG"
# Julia keeps at most this many compiled files of each package, and deletes the oldest (see the coordination rules).
export JULIA_MAX_NUM_PRECOMPILE_FILES=100

make -C "$PACKAGE" --no-print-directory worktree TAG=$TAG COMMIT="$COMMIT"
trap 'git -C "$PACKAGE" worktree remove --force "$WORKTREE"' EXIT

ACTUAL="$WORKTREE/test/actual/placement"
mkdir -p "$ACTUAL"
cd "$WORKTREE/test"
SOME_GRAPHS_JS="$ROOT" JULIA_LOAD_PATH="@:$ROOT/julia:@stdlib" JULIA_DEBUG="" \
    julia --project=. --color=no "$ROOT/scripts/parity/placement_cases.jl" "$ACTUAL"

cd "$ROOT"
rm -rf "$FIXTURES"
mkdir -p "$FIXTURES"
mv -t "$FIXTURES" "$ACTUAL"/*.json
printf '{ "commit": "%s", "slanter_commit": "%s" }\n' "$COMMIT" "$SLANTER_COMMIT" > "$FIXTURES/capture.json"
N_PLACEMENTS=$(find "$FIXTURES" -name '*.placement.json' | wc -l)
echo "captured $N_PLACEMENTS placements, at $COMMIT, with Slanter.jl $SLANTER_COMMIT"
