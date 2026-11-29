#!/usr/bin/env python3
"""Hold the two promises the page makes, statically.

    python3 tools/check_budget.py

1. **Nothing leaves the device.** Every script, stylesheet and icon the page loads
   is a file in this repository. An anchor to another site is fine; a resource is
   not.
2. **Less file.** The shell has a byte budget, printed every run. It is a ratchet:
   the number may go down freely, and going up needs a reason in the commit.
3. **The offline cache is complete.** Every file the page loads is listed in the
   service worker's shell, and every file it lists exists. A cache that names a
   missing file fails at install, in the dark.

Stdlib only. No network.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "index.html"
BUDGET = 200 * 1024          # bytes of the shell, uncompressed
RESOURCE = re.compile(r'<(script|link|img|source)\b[^>]*?(?:src|href)\s*=\s*"([^"]+)"', re.I)


def shell_files(page_text: str) -> list[str]:
    found = []
    for _, url in RESOURCE.findall(page_text):
        if url.startswith(("http://", "https://", "//", "data:")):
            continue
        found.append(url)
    return found


def service_worker_shell(sw_text: str) -> list[str]:
    block = re.search(r"const SHELL = \[(.*?)\];", sw_text, re.S)
    if not block:
        return []
    return re.findall(r'"([^"]+)"', block.group(1))


def main() -> int:
    problems: list[str] = []
    page = PAGE.read_text(encoding="utf-8")

    # 1. no resource from another origin
    for tag, url in RESOURCE.findall(page):
        if url.startswith(("http://", "https://", "//")):
            problems.append(f"<{tag}> loads {url} from another origin")

    # 2. every local resource exists, and the shell fits the budget
    loaded = shell_files(page)
    total = len(page.encode("utf-8"))
    for path in loaded:
        local = ROOT / path.split("?")[0]
        if not local.exists():
            problems.append(f"the page loads {path}, which does not exist")
            continue
        total += local.stat().st_size
    print(f"shell: {total:,} bytes of {BUDGET:,} ({total * 100 // BUDGET}%) across {len(loaded) + 1} files")
    if total > BUDGET:
        problems.append(f"the shell is {total:,} bytes, over the {BUDGET:,}-byte budget")

    # 3. the offline cache names files that exist, and misses none the page loads
    sw = ROOT / "sw.js"
    if not sw.exists():
        problems.append("sw.js is missing")
    else:
        listed = service_worker_shell(sw.read_text(encoding="utf-8"))
        if not listed:
            problems.append("sw.js has no SHELL list")
        for name in listed:
            if name in ("./", ""):
                continue
            if not (ROOT / name).exists():
                problems.append(f"sw.js caches {name}, which does not exist")
        for path in loaded:
            if path not in listed:
                problems.append(f"the page loads {path}, but sw.js does not cache it — it would be missing offline")
        print(f"service worker: {len(listed)} entries, {len(loaded)} resources on the page")

    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the shell is local, inside its budget, and fully cached")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
