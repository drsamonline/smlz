#!/usr/bin/env python3
"""The privacy policy against the code that has to keep it.

    python3 tools/check_privacy.py

`PRIVACY.md` says nothing is collected, nothing leaves the device, and the only
storage is the browser's own for the theme, the language and the last choices. That
is a claim about code, so this reads the code:

  * no network primitive outside the service worker, and none of them anywhere
    with an absolute URL
  * no cookies, no sessionStorage, no IndexedDB
  * localStorage only for the keys the policy names, and every key the code uses
    must be named in the policy

`SECURITY.md` has to say where to report a vulnerability. It is checked too, because
a policy that does not say where to send a report is a policy nobody can use.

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

    print(f"{len(SCRIPTS)} scripts, {len(PAGES)} pages, {len(keys)} storage key(s): {', '.join(sorted(keys)) or 'none'}")
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the code keeps the policy it publishes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
