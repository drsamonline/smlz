#!/usr/bin/env python3
"""The version in the repository and the version that was released must agree.

    python3 tools/check_release.py

A `VERSION` file that no tag points at is a release nobody can fetch; a tag that
disagrees with `VERSION` is a release whose notes describe something else. This
compares them, and says so plainly when it cannot tell (no tags fetched).

Only version tags count — `vX.Y.Z`, the same list `check_changelog.py` reads. The
repository also carries a moving `app-latest` tag (the "Latest build" release), and
`git describe --tags` answers that one the moment it is the newest tag on the
commit, which fails this check for a reason that is not about VERSION at all.

Stdlib only.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def git(*args: str) -> str | None:
    try:
        out = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return out.stdout.strip()


def version_tags() -> list[str]:
    """Every `vX.Y.Z` tag, newest first — the release list, not every tag.

    `git describe --tags` answers the newest tag of any name, so the moving
    `app-latest` build tag hides the version that was actually released. The
    version sort is git's own (`v:refname`), so v1.34.10 sorts above v1.34.9.
    """

    out = git("tag", "--list", "v*", "--sort=-v:refname")
    if not out:
        return []
    return [line.strip() for line in out.splitlines() if line.strip()]


def main() -> int:
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    tags = version_tags()
    tag = tags[0] if tags else None

    if not tag:
        print("no tags in this checkout — skipping (CI needs fetch-depth: 0 to check this)")
        return 0

    latest = tag.lstrip("v")
    print(f"VERSION {version} · latest tag {tag}")
    if latest != version:
        print(f"  FAIL VERSION says {version}, the latest tag is {tag}")
        print("  Either tag the release, or set VERSION to what was released.")
        return 1
    sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    marked = re.search(r'const CACHE = "smlz-([0-9.]+)"', sw)
    if not marked:
        print("  FAIL sw.js has no versioned CACHE name")
        return 1
    if marked.group(1) != version:
        print(f"  FAIL sw.js caches under smlz-{marked.group(1)}, but VERSION says {version}")
        print("  A cache name that does not change pins the app at whatever it cached first.")
        return 1

    print("the repository's version is the version that was released")
    print(f"the service worker caches under smlz-{version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
