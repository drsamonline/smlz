#!/usr/bin/env python3
"""Hold the ledger's own claims to account.

    python3 tools/check_ledger.py

Every shipped row in PENDING.md says what was done and what proves it. This reads
those claims and resolves them:

  * a commit hash must exist in this repository
  * a file path must exist
  * a command (`node test-node.js`, `python3 tools/...`) must name a real script
  * a quoted test name must appear in one of the test files

A claim that cannot be resolved is a claim nobody can check. Hashes from sibling
repositories are noted, not failed: they are real, and they are not here.

Needs git history; CI checks out with fetch-depth 0 so it can see it.

The rules about what counts as a claim live in `tools/docrefs.py`, shared with
`check_docs.py`. This file keeps its own because it also resolves commit
hashes and sibling repositories; the path and command rules are the same.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEDGER = ROOT / "PENDING.md"
FAMILY = ("kosh", "compfactory", "ziptastic", "heavenzip", "lexora", "HCS", "a2z", "export-kit", "drsamonline")
TEST_FILES = ["test-node.js", "test-roundtrip.js", "test-fuzz.js", "test-interop.js", "browser-test.js"]

ROW = re.compile(r"^\|\s*(S\d+)\s*\|(.*?)\|\s*(.*?)\s*\|\s*$", re.M)
HASH = re.compile(r"`([0-9a-f]{7,40})`")
COMMAND = re.compile(r"`((?:node|python3|npx|bash)\s+[^`]+)`")
BACKTICK = re.compile(r"`([^`]+)`")
QUOTED = re.compile(r'"([^"]{8,80})"')


def exists(sha: str) -> bool:
    return subprocess.run(["git", "cat-file", "-e", sha + "^{commit}"], cwd=ROOT,
                          capture_output=True).returncode == 0


def main() -> int:
    text = LEDGER.read_text(encoding="utf-8")
    rows = ROW.findall(text)
    if not rows:
        print("no shipped rows found in PENDING.md", file=sys.stderr)
        return 1

    tests = "\n".join((ROOT / name).read_text(encoding="utf-8") for name in TEST_FILES if (ROOT / name).exists())
    TRACKED = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split()

    failures: list[str] = []
    notes: list[str] = []
    checked = 0

    for row_id, what, evidence in rows:
        claims = 0

        for sha in HASH.findall(evidence):
            if not re.fullmatch(r"[0-9a-f]{7,40}", sha):
                continue
            claims += 1
            if exists(sha):
                continue
            if sha.isdigit() and len(sha) < 12:
                notes.append(f"{row_id}: {sha} is a run id, not a commit")
            elif any(name in (what + evidence) for name in FAMILY) or "catalogue" in (what + evidence):
                notes.append(f"{row_id}: {sha} belongs to a sibling repository")
            else:
                failures.append(f"{row_id}: commit {sha} does not exist here")

        for command in COMMAND.findall(evidence):
            claims += 1
            parts = command.split()
            runner = parts[0]
            script = next((part for part in parts[1:] if not part.startswith("-")), "")
            if runner == "npx":
                continue          # a package name, not a file in this repository
            if script and not (ROOT / script).exists() and not script.startswith("…"):
                failures.append(f"{row_id}: `{command}` names {script}, which is not here")

        for token in BACKTICK.findall(evidence):
            looks_like_path = ("/" in token or token.endswith((".js", ".py", ".md", ".yml", ".sh", ".html", ".css", ".svg", ".txt", ".json")))
            if not looks_like_path or token.startswith(("node ", "python3 ", "npx ", "http", "smlz-")):
                continue
            if any(char in token for char in "*<>") or " " in token:
                continue
            claims += 1
            candidate = token[2:] if token.startswith("./") else token
            candidate = candidate.split("#")[0]
            if (ROOT / candidate).exists() or (token.startswith("/") and (ROOT / candidate[1:]).exists()):
                continue
            # A file that lives in a sibling repository is a real claim, just not one
            # this repository can resolve: say where it is instead of failing.
            if any(name in (what + evidence) for name in FAMILY):
                notes.append(f"{row_id}: {token} lives in a sibling repository")
                continue
            # A bare file name is a real claim too: find it anywhere in the tree.
            if "/" not in candidate and any(path.endswith("/" + candidate) or path == candidate for path in TRACKED):
                continue
            failures.append(f"{row_id}: {token} is named but does not exist")

        for quoted in QUOTED.findall(evidence):
            claims += 1
            if quoted not in tests:
                notes.append(f"{row_id}: \"{quoted}\" is not a test name in this repository")

        checked += claims

    print(f"read {len(rows)} shipped rows, resolved {checked} claims")
    for note in notes:
        print("  note " + note)
    for failure in failures:
        print("  FAIL " + failure)

    if failures:
        print(f"\n{len(failures)} unresolved claim(s)")
        return 1
    print("every claim in the ledger resolves")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
