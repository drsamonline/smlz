#!/usr/bin/env python3
"""Every documented version is a released version, and every release has notes.

    python3 tools/check_changelog.py

Three rules, all of them things that went wrong here before:

  1. a `## X.Y.Z` section in CHANGELOG.md must have a tag `vX.Y.Z`
  2. a tag `vX.Y.Z` must have a section — a release with no notes is a release
     nobody can read
  3. the sections are newest first, and the top one is VERSION

Versions before 1.13.0 shipped without tags. That is a fact about this
repository's history, recorded here rather than hidden: they are reported once as
a note, and only versions from 1.13.0 on are required to be tagged.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHANGELOG = ROOT / "CHANGELOG.md"
TAGGED_FROM = (1, 13, 0)
# A section is `## X.Y.Z` — and nothing else. `## 1.0.0-fleet` is a heading, not a
# version, and the first version of this pattern counted it as a second 1.0.0.
SECTION = re.compile(r"^## (\d+)\.(\d+)\.(\d+)(?=\s|$)", re.M)


def tags() -> set[str]:
    out = subprocess.run(["git", "tag", "--list", "v*"], cwd=ROOT, capture_output=True, text=True)
    return {line.strip().lstrip("v") for line in out.stdout.splitlines() if line.strip()}


def version_tuple(text: str) -> tuple[int, ...]:
    return tuple(int(part) for part in text.split("."))


def main() -> int:
    if not CHANGELOG.exists():
        print("CHANGELOG.md is missing", file=sys.stderr)
        return 1

    text = CHANGELOG.read_text(encoding="utf-8")
    sections = [".".join(match) for match in SECTION.findall(text)]
    if not sections:
        print("CHANGELOG.md has no version sections", file=sys.stderr)
        return 1

    released = tags()
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    problems: list[str] = []

    for section in sections:
        if version_tuple(section) < TAGGED_FROM:
            continue
        if section not in released:
            problems.append(f"CHANGELOG has {section}, but there is no tag v{section}")

    for tag in sorted(released, key=version_tuple):
        if tag not in sections:
            problems.append(f"tag v{tag} has no CHANGELOG section — a release with no notes")

    ordered = [version_tuple(section) for section in sections]
    for index in range(1, len(ordered)):
        if ordered[index] >= ordered[index - 1]:
            problems.append(f"sections are not newest first: {sections[index - 1]} then {sections[index]}")
            break

    if sections[0] != version:
        problems.append(f"the top section is {sections[0]}, VERSION says {version}")

    untagged = [s for s in sections if version_tuple(s) < TAGGED_FROM]
    print(f"{len(sections)} sections, {len(released)} tags, VERSION {version}")
    if untagged:
        print(f"  note {len(untagged)} version(s) before 1.13.0 shipped without a tag: "
              f"{untagged[-1]} … {untagged[0]}")

    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("every documented version is tagged, and every tag has notes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
