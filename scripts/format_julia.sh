#!/bin/bash
# Format the Julia files under a directory, in place, as the format script of the Julia packages (julia/deps/format.sh)
# formats a package: reflow the comments, run JuliaFormatter, and fix the spaces before a `do` comment. The formatter's
# environment (julia/deps/format_env) must already be instantiated.
#
# Usage: scripts/format_julia.sh <directory>
set -e -u -o pipefail
if [ $# -ne 1 ] || [ ! -d "$1" ]; then
    echo "usage: scripts/format_julia.sh <directory>" >&2
    exit 1
fi
DEPS=$(cd "$(dirname "$0")/../julia/deps" && pwd)
cd "$1"
FILES=$(find . -name '*.jl' | sort)
if [ -z "$FILES" ]; then
    echo "no Julia files in $1" >&2
    exit 1
fi
# JuliaFormatter isn't idempotent: a pass may leave what it rewrote (e.g. a conditional turned into an `if`) indented
# wrongly, which the next pass fixes. So the formatting repeats until a pass changes nothing.
for PASS in 1 2 3; do
    BEFORE=$(cat $FILES | sha256sum)
    python3 "$DEPS/reflow.py" $FILES
    julia --project="$DEPS/format_env" --color=no "$DEPS/format.jl"
    sed -i 's/do  [ ]*#/do  #/' $FILES
    if [ "$(cat $FILES | sha256sum)" == "$BEFORE" ]; then
        exit 0
    fi
done
echo "the Julia files in $1 still change after $PASS formatting passes" >&2
exit 1
