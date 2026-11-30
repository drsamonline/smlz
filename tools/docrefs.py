"""Shared resolution for the document checkers.

The convention these checkers enforce: **a path in backticks is a claim** and
must exist; an example of a path that must not exist goes in plain quotes.
That is why the README writes an illustrative "../.." path without backticks.

Two checkers read prose and resolve what it names: the ledger's Evidence column,
and the overview and agent notes. This is the part they have in common, so a rule
about what counts as a claim is written once.

Stdlib only.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

COMMAND = re.compile(r"`((?:node|python3|npx|bash)\s+[^`\n]+)`")   # inline, not across a fenced block
BACKTICK = re.compile(r"`([^`]+)`")
QUOTED = re.compile(r'"([^"]{8,80})"')

_tracked: list[str] | None = None


def tracked() -> list[str]:
    global _tracked
    if _tracked is None:
        out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True)
        _tracked = [line.strip() for line in out.stdout.splitlines() if line.strip()]
    return _tracked


def fleet_members() -> list[str]:
    """The members listed in tools/fleet.txt, in file order."""
    members = []
    for line in (ROOT / "tools" / "fleet.txt").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if parts:
            members.append(parts[0])
    return members


def path_exists(token: str) -> bool:
    """Is this token a file in the repository? Handles ./x, /x and bare names."""
    candidate = token.split("#")[0]
    if candidate.startswith("./"):
        candidate = candidate[2:]
    if (ROOT / candidate).exists():
        return True
    if token.startswith("/") and (ROOT / candidate[1:]).exists():
        return True
    if "/" not in candidate:
        return any(path == candidate or path.endswith("/" + candidate) for path in tracked())
    return False


EXTENSION = re.compile(r"^\.[a-z0-9]+$", re.I)


def looks_like_path(token: str) -> bool:
    if token.startswith(("node ", "python3 ", "npx ", "http", "smlz-")):
        return False
    # `.zip` is an extension being talked about, not a file being named.
    if EXTENSION.match(token):
        return False
    if any(char in token for char in "*<>") or " " in token:
        return False
    return "/" in token or token.endswith(
        (".js", ".py", ".md", ".yml", ".sh", ".html", ".css", ".svg", ".txt", ".json", ".webmanifest")
    )
