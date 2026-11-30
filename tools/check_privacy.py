#!/usr/bin/env python3
"""The policies against the code that has to keep them.

    python3 tools/check_privacy.py

`PRIVACY.md` says nothing is collected, nothing leaves the device, and the only
storage is the browser's own for the theme, the language and the last choices. That
is a claim about code, so this reads the code:

  * no network primitive outside the service worker, and none of them anywhere
    with an absolute URL
  * no cookies, no sessionStorage, no IndexedDB
  * localStorage only for the keys the policy names, and every key the code uses
    must be named in the policy

`SECURITY.md` is checked for the same reason: it must say where to report a
vulnerability, its size ceilings must be the ones `app.js` enforces, and the two
defences it names — path containment and the CRC check — must have a test behind
them. A policy that describes defences nobody tests is a wish.

Stdlib only, no network.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ["app.js", "archive.js", "lib.js", "strings.js", "sw.js"]
PAGES = ["index.html", "pending.html", "404.html"]

NETWORK = re.compile(r"\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(")
ABSOLUTE = re.compile(r"""(fetch|XMLHttpRequest\.open|WebSocket)\s*\(\s*["']https?://""")
STORAGE = re.compile(r"\b(document\.cookie|sessionStorage|indexedDB)\b")
LS_KEY = re.compile(r"""localStorage\.(?:get|set|remove)Item\s*\(\s*["']([^"']+)["']""")
LS_VAR = re.compile(r"""localStorage\.(?:get|set|remove)Item\s*\(\s*([A-Z_][A-Z0-9_]*)""")
CONST = re.compile(r"""var\s+([A-Z_][A-Z0-9_]*)\s*=\s*["']([^"']+)["']""")

# The service worker may fetch: it fetches the page's own files, for the cache.
ALLOWED_FETCH = {"sw.js"}


def main() -> int:
    problems: list[str] = []
    policy = (ROOT / "PRIVACY.md").read_text(encoding="utf-8")
    security = (ROOT / "SECURITY.md").read_text(encoding="utf-8")

    keys: set[str] = set()
    for name in SCRIPTS:
        path = ROOT / name
        if not path.exists():
            problems.append(f"{name} is missing")
            continue
        text = path.read_text(encoding="utf-8")

        for match in NETWORK.finditer(text):
            if name in ALLOWED_FETCH:
                continue
            problems.append(f"{name}: uses {match.group(1)}() — the policy says nothing leaves the device")
        for match in ABSOLUTE.finditer(text):
            problems.append(f"{name}: {match.group(1)} to an absolute URL — the policy says nothing leaves the device")
        for match in STORAGE.finditer(text):
            problems.append(f"{name}: uses {match.group(1)} — the policy says the only storage is localStorage")

        constants = dict(CONST.findall(text))
        for literal in LS_KEY.findall(text):
            keys.add(literal)
        for variable in LS_VAR.findall(text):
            if variable in constants:
                keys.add(constants[variable])

    # A page's own code matters, not its prose: the ledger page quotes the word
    # "localStorage" when it describes this work, and that is not a call.
    INLINE = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)
    for page in PAGES:
        path = ROOT / page
        if not path.exists():
            continue
        for block in INLINE.findall(path.read_text(encoding="utf-8")):
            if STORAGE.search(block):
                problems.append(f"{page}: its inline script uses a storage API the policy does not allow")
            if NETWORK.search(block) or ABSOLUTE.search(block):
                problems.append(f"{page}: its inline script reaches the network")

    # Every key the code writes must be covered by the policy.
    for key in sorted(keys):
        if key not in policy:
            problems.append(f"PRIVACY.md does not mention the storage key {key!r}, which the code uses")

    for phrase in ("No analytics", "No telemetry", "local storage"):
        if phrase.lower() not in policy.lower():
            problems.append(f"PRIVACY.md no longer says {phrase!r}")

    if not re.search(r"sohilmomin2000@gmail\.com|/security/advisories", security):
        problems.append("SECURITY.md says nowhere to report a vulnerability")
    if "Supported versions" not in security:
        problems.append("SECURITY.md has no supported-versions section")

    # The size ceilings the policy states must be the ones the code enforces.
    app_text = (ROOT / "app.js").read_text(encoding="utf-8")
    limits = dict(re.findall(r"var\s+(MAX_[A-Z]+)\s*=\s*(\d+)\s*\*\s*1024\s*\*\s*1024", app_text))
    stated = re.findall(r"(\d+)\s*MB", security)
    if not limits:
        problems.append("app.js states no size limits, but SECURITY.md promises three")
    if stated:
        expected = {
            "MAX_FILE": limits.get("MAX_FILE"),
            "MAX_TOTAL": limits.get("MAX_TOTAL"),
            "MAX_OUTPUT": limits.get("MAX_OUTPUT")
        }
        missing = [name for name, value in expected.items() if value is None]
        if missing:
            problems.append(f"app.js is missing {', '.join(missing)}")
        else:
            promised = sorted(int(value) for value in stated[:3])
            enforced = sorted(int(value) for value in expected.values())
            if promised != enforced:
                problems.append(
                    f"SECURITY.md promises {promised} MB, app.js enforces {enforced} MB")
    else:
        problems.append("SECURITY.md no longer states the size ceilings")

    # The two defences the policy names must have a test behind them.
    tests = "\n".join((ROOT / name).read_text(encoding="utf-8")
                      for name in ("browser-test.js", "test-node.js", "test-fuzz.js")
                      if (ROOT / name).exists())
    for phrase, needle in (("path containment", "traversal"), ("CRC", "CRC check")):
        if phrase.lower() not in security.lower():
            problems.append(f"SECURITY.md no longer claims {phrase}")
        elif needle not in tests:
            problems.append(f"SECURITY.md claims {phrase}, and no test names it ({needle!r})")

    print(f"{len(SCRIPTS)} scripts, {len(PAGES)} pages, {len(keys)} storage key(s): {', '.join(sorted(keys)) or 'none'}")
    print(f"size ceilings: {' '.join(sorted(f'{k}={v} MB' for k, v in limits.items())) or 'none stated'}")
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the code keeps the policy it publishes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
