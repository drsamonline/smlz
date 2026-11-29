#!/usr/bin/env python3
"""Keep docs/STATUS.md honest.

    python3 tools/check_status.py

Three things must agree: the version in STATUS.md, the one in VERSION, and the
one the page claims. A status page that drifts is worse than none, because it is
the page people read instead of checking.

Stdlib only.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATUS = ROOT / "docs" / "STATUS.md"


def main() -> int:
    if not STATUS.exists():
        print("docs/STATUS.md is missing", file=sys.stderr)
        return 1

    text = STATUS.read_text(encoding="utf-8")
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    problems = []

    marked = re.search(r"<!--\s*version:\s*([0-9.]+)\s*-->", text)
    if not marked:
        problems.append("STATUS.md has no <!-- version: x.y.z --> marker")
    elif marked.group(1) != version:
        problems.append(f"STATUS.md says {marked.group(1)}, VERSION says {version}")

    stated = re.search(r"^\|\s*Version\s*\|\s*([0-9.]+)\s*\|", text, re.M)
    if not stated:
        problems.append("STATUS.md has no Version row")
    elif stated.group(1) != version:
        problems.append(f"the Version row says {stated.group(1)}, VERSION says {version}")

    for required in ("https://drsamonline.github.io/smlz/", "PENDING.md", "test-node.js"):
        if required not in text:
            problems.append(f"STATUS.md no longer mentions {required}")

    print(f"checked STATUS.md against VERSION {version}")
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the status page agrees with the repository")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
