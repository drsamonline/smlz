#!/usr/bin/env python3
"""The version in the repository and the version that was released must agree.

    python3 tools/check_release.py

A `VERSION` file that no tag points at is a release nobody can fetch; a tag that
disagrees with `VERSION` is a release whose notes describe something else. This
compares them, and says so plainly when it cannot tell (no tags fetched).

Stdlib only.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Only a `v<N>` tag is a version. The build pipeline publishes a rolling `app-latest`
# release on every push to main, and publishing a release creates its tag — so plain
# `git describe --tags --abbrev=0` answered `app-latest` and the gate compared VERSION
# against a name that has no version in it. Red from 2026-12-29T14:36Z (run 52542933877).
VERSION_TAG = "v[0-9]*"


def git(*args: str, cwd: Path | None = None) -> str | None:
    try:
        out = subprocess.run(
            ["git", *args], cwd=cwd or ROOT, capture_output=True, text=True, timeout=20
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return out.stdout.strip()


def latest_version_tag(cwd: Path | None = None) -> str | None:
    """The newest version tag reachable from HEAD, ignoring the rolling `app-latest`."""
    return git("describe", "--tags", "--abbrev=0", "--match", VERSION_TAG, cwd=cwd)


def selftest() -> int:
    """A rolling `app-latest` tag on HEAD must not hide the version tag under it."""
    import tempfile

    def repo(tags: list[str]) -> Path:
        d = Path(tempfile.mkdtemp(prefix="check-release-"))
        git("init", "-q", ".", cwd=d)
        git("config", "user.email", "selftest@example.invalid", cwd=d)
        git("config", "user.name", "selftest", cwd=d)
        (d / "f").write_text("1", encoding="utf-8")
        git("add", "f", cwd=d)
        git("commit", "-qm", "one", cwd=d)
        for name in tags:
            git("tag", name, cwd=d)
        return d

    plain = repo(["v1.34.4"])
    assert latest_version_tag(plain) == "v1.34.4", latest_version_tag(plain)
    assert git("describe", "--tags", "--abbrev=0", cwd=plain) == "v1.34.4"

    # The rolling release tag sits on the newest commit: describe alone answers it.
    rolled = repo(["v1.34.4"])
    (rolled / "f").write_text("2", encoding="utf-8")
    git("commit", "-qam", "two", cwd=rolled)
    git("tag", "app-latest", cwd=rolled)
    assert git("describe", "--tags", "--abbrev=0", cwd=rolled) == "app-latest"
    assert latest_version_tag(rolled) == "v1.34.4", latest_version_tag(rolled)

    # No version tag at all is still None — the caller skips rather than guesses.
    empty = repo([])
    assert latest_version_tag(empty) is None
    print("latest_version_tag: ok (a rolling app-latest tag does not hide the version)")
    return 0


def main() -> int:
    if "--selftest" in sys.argv[1:]:
        return selftest()

    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    tag = latest_version_tag()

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
