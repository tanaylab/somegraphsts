#!/bin/bash
# Check the plain text of every tracked source file: no trailing spaces, no tabs, a final newline, and at most 120
# characters per line. Generated and vendored files (package-lock.json, dist/, docs/, and the Julia packages' toolchain
# in julia/deps/) are not checked. Schema files, views files, constants files and functions files are exempt from the
# line length: a JSON string can't be split across lines, and each description is one string. So are the snapshots
# of the reference packages, whose strings are source text, and the parity fixtures, whose strings are those of
# figures (e.g. binary arrays and SVG paths). So are the expected number texts, whose strings have all the digits of
# tiny and huge numbers, and the page fixture, whose strings are templates, pages and wire JSON texts. So is the
# notebook outputs' fixture, whose strings are pages and the outputs filled from the notebook templates.
set -e -u -o pipefail

SOURCES='\.(ts|js|c|h|sh|py|jl|R|json|yml|md|html)$|(^|/)(Makefile|Doxyfile|\.clang-format|\.clang-tidy)$'
GENERATED='(^|/)package-lock\.json$|^dist/|^docs/|^julia/deps/'
LONG_STRINGS='\.(schema|views|constants|functions)\.json$|^scripts/test/reference/(somegraphs_jl|somegraphspy)\.json$'
LONG_STRINGS+='|^scripts/test/parity/|^ts/test/number_texts\.json$|^scripts/test/pages/|^scripts/test/notebook_outputs/'
LONG_LINES='length($0) > 120 { print FILENAME ":" FNR ": " length($0) " characters"; found = 1 } END { exit !found }'

# Run a search which exits like grep: 0 if it found something, 1 if it didn't, and more on an error. Succeed exactly
# when it found something. Abort the whole check on an error.
found() {
    local status=0
    "$@" || status=$?
    if [ "$status" -gt 1 ]; then
        echo "failed with status $status: $*" >&2
        exit "$status"
    fi
    return "$status"
}

# The tracked files, and the new ones which aren't ignored (so a file is checked before it is staged).
FILES=$(git ls-files --cached --others --exclude-standard)
STATUS=0
while IFS= read -r FILE; do
    if [[ ! "$FILE" =~ $SOURCES ]] || [[ "$FILE" =~ $GENERATED ]]; then
        continue
    fi
    if found grep -H -n -E ' +$' "$FILE"; then
        echo "trailing spaces in $FILE" >&2
        STATUS=1
    fi
    if [ "${FILE##*/}" != "Makefile" ] && found grep -H -n -P '\t' "$FILE"; then
        echo "tabs in $FILE" >&2
        STATUS=1
    fi
    if [ -s "$FILE" ]; then
        LAST_CHARACTER=$(tail -c 1 "$FILE")
        if [ -n "$LAST_CHARACTER" ]; then
            echo "no final newline in $FILE" >&2
            STATUS=1
        fi
    fi
    if [[ ! "$FILE" =~ $LONG_STRINGS ]] && found awk "$LONG_LINES" "$FILE"; then
        echo "lines longer than 120 characters in $FILE" >&2
        STATUS=1
    fi
done <<< "$FILES"
exit $STATUS
