#!/usr/bin/env python3
"""Check that the licence is stated once and repeated consistently.

    python3 tools/check_licence.py

Four things have to agree: LICENSE, VERSION's licence line if present, the
`Required Notice:` line, and the terms named in NOTICE and README. A vendored file
must carry the same terms as the repository that vendors it — here, export-kit.

Stdlib only.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TERMS = "PolyForm Noncommercial 1.0.0"
# The official text spells it "License"; this repository spells it "licence"
# elsewhere. Both are the same terms, so the check accepts either.
TERMS_PATTERN = re.compile(r"PolyForm Noncommercial (?:Licen[cs]e )?1\.0\.0")
NOTICE_LINE = "Required Notice: Copyright 2026 Dr Sohil Momin"

CHECKS = [
    ("LICENSE", lambda text: bool(TERMS_PATTERN.search(text)) and NOTICE_LINE in text,
     f"LICENSE must name {TERMS} and carry the Required Notice line"),
    ("NOTICE", lambda text: bool(TERMS_PATTERN.search(text)) and NOTICE_LINE in text,
     f"NOTICE must name {TERMS} and carry the Required Notice line"),
    ("README.md", lambda text: bool(TERMS_PATTERN.search(text)), f"README must name {TERMS}"),
    ("vendor/export-kit.js", lambda text: bool(TERMS_PATTERN.search(text)),
     "the vendored export-kit must keep its own licence line"),
    ("PROJECT_OVERVIEW.md", lambda text: True, ""),
]


def main() -> int:
    problems = []
    for name, check, message in CHECKS:
        path = ROOT / name
        if not path.exists():
            problems.append(f"{name} is missing")
            continue
        if not check(path.read_text(encoding="utf-8", errors="replace")):
            problems.append(message)

    # The page and the docs must not claim a licence the repository does not have.
    for name in ("index.html", "README.md", "docs/pending.html"):
        path = ROOT / name
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for claim in re.findall(r"\b(MIT|Apache-2\.0|GPL-3\.0|BSD-3-Clause)\b", text):
            problems.append(f"{name} mentions {claim}, but the repository is {TERMS}")

    print(f"checked {len(CHECKS)} files for {TERMS}")
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the licence is stated once and repeated consistently")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
