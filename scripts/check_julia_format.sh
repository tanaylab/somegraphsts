#!/bin/bash
# Check that the Julia files under directories are already formatted as scripts/format_julia.sh formats them. Each
# directory is formatted in a scratch copy, which must not change.
#
# Usage: scripts/check_julia_format.sh <directory> ...
set -e -u -o pipefail
if [ $# -eq 0 ]; then
    echo "usage: scripts/check_julia_format.sh <directory> ..." >&2
    exit 1
fi
SCRATCH=$(mktemp -d)
trap 'rm -rf "$SCRATCH"' EXIT
STATUS=0
for DIRECTORY in "$@"; do
    COPY="$SCRATCH/$DIRECTORY"
    mkdir -p "$COPY"
    # A copied link would let the formatter change the file it links to.
    cp -r -L "$DIRECTORY/." "$COPY/"
    "$(dirname "$0")/format_julia.sh" "$COPY"
    diff -r -u "$DIRECTORY" "$COPY" || STATUS=$?
done
if [ $STATUS -ne 0 ]; then
    echo "the Julia files above aren't formatted as scripts/format_julia.sh formats them" >&2
fi
exit $STATUS
