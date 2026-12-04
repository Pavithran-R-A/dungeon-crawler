#!/bin/bash
# Run every tests/harness/mc-*.cjs harness in $1 (tree dir) and write a
# per-harness summary to $2. Each harness gets a 600s timeout.
# Usage: run-suite.sh <tree-dir> <out-file>
set -u
TREE="$1"
OUT="$2"
: > "$OUT"
run_one() {
  local f="$1"
  local base
  base=$(basename "$f")
  local tmp
  tmp=$(mktemp)
  timeout 600 node "$f" >"$tmp" 2>&1
  local ec=$?
  local summary
  summary=$(grep -E ": [0-9]+ PASS, [0-9]+ FAIL" "$tmp" | tail -1)
  if [ -z "$summary" ]; then summary=$(tail -1 "$tmp" | head -c 200); fi
  local fails
  fails=$(grep -E "^FAIL \|" "$tmp" | sed 's/^FAIL | //' | head -20 | tr '\n' ';')
  echo "$base exit=$ec summary=[$summary] fails=[$fails]" >> "$OUT"
  rm -f "$tmp"
}
export -f run_one
export OUT
cd "$TREE" || exit 1
ls tests/harness/mc-*.cjs | xargs -P "${PAR:-4}" -I{} bash -c 'run_one "$@"' _ {}
sort -o "$OUT" "$OUT"
echo "done: $(wc -l < "$OUT") harnesses, results in $OUT"
