#!/bin/bash
# Check the plain text of every tracked source file: no trailing spaces, no tabs, a final newline, and at most 120
# characters per line. Generated and vendored files (package-lock.json, dist/, docs/) are not checked.
set -e -o pipefail

SOURCES='\.(ts|js|c|h|sh|json|yml|md|html)$|(^|/)(Makefile|Doxyfile|\.clang-format|\.clang-tidy)$'
GENERATED='(^|/)package-lock\.json$|^dist/|^docs/'
FILES=$(git ls-files | grep -E "$SOURCES" | grep -v -E "$GENERATED")
STATUS=0
for FILE in $FILES; do
    if grep -n -E ' +$' "$FILE" | sed "s|^|$FILE:|" | grep .; then
        echo "trailing spaces in $FILE" >&2
        STATUS=1
    fi
    if [ "${FILE##*/}" != "Makefile" ] && grep -n -P '\t' "$FILE" | sed "s|^|$FILE:|" | grep .; then
        echo "tabs in $FILE" >&2
        STATUS=1
    fi
    if [ -s "$FILE" ] && [ -n "$(tail -c 1 "$FILE")" ]; then
        echo "no final newline in $FILE" >&2
        STATUS=1
    fi
    LONG_LINES='length($0) > 120 { print file ":" NR ": " length($0) " characters"; found = 1 } END { exit !found }'
    if awk -v file="$FILE" "$LONG_LINES" "$FILE"; then
        echo "lines longer than 120 characters in $FILE" >&2
        STATUS=1
    fi
done
exit $STATUS
