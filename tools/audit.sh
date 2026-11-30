#!/usr/bin/env bash
# tools/audit.sh — every gate, one command, one verdict.
#
#   tools/audit.sh          everything, including the browser and the bench
#   tools/audit.sh --fast   skip the two slowest (needs no Chromium, no bench)
#
# Exit code is 0 only when every gate passed. Each gate prints its own output, so
# a failure can be read where it happened rather than reconstructed from a summary.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2

FAST=0
[ "${1:-}" = "--fast" ] && FAST=1

pass=0
fail=0
failed=()

run() {
  local name="$1"; shift
  printf '\n\033[1m— %s\033[0m\n' "$name"
  if "$@"; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    failed+=("$name")
  fi
}

run "engine tests"        node test-node.js
run "round trips"         node test-roundtrip.js
run "reader fuzz"        node test-fuzz.js
run "interop with python" node test-interop.js
run "tests badge"         python3 tools/badges.py --check
run "pending page"        python3 tools/build_pending.py --check
run "status page"         python3 tools/check_status.py
run "ledger claims"      python3 tools/check_ledger.py
run "changelog"          python3 tools/check_changelog.py
run "documents"          python3 tools/check_docs.py
run "licence"             python3 tools/check_licence.py
run "privacy"             python3 tools/check_privacy.py
run "links (offline)"     python3 tools/check_links.py --offline
run "shell budget"        python3 tools/check_budget.py
run "syntax"              bash -c 'for f in archive.js app.js lib.js strings.js sw.js tools/bench.js browser-test.js test-interop.js test-node.js; do node --check "$f" || exit 1; done && echo "every script parses"'

if [ "$FAST" -eq 0 ]; then
  run "browser tests"     node browser-test.js
  run "ratio gate"        node tools/bench.js --check
  run "performance"       node tools/perf.js --check
run "coverage"          bash -c "npx c8 --include=archive.js --include=lib.js --per-file --check-coverage --lines 88 --functions 90 --branches 65 node test-node.js > /dev/null"
  run "performance"       node tools/perf.js --check
fi

printf '\n\033[1m%d passed, %d failed\033[0m\n' "$pass" "$fail"
if [ "$fail" -ne 0 ]; then
  printf 'failed: %s\n' "${failed[*]}"
  exit 1
fi
echo "every gate agrees with the repository"
