#!/usr/bin/env python3
"""Check every link the pages carry.

    python3 tools/check_links.py --offline   # no network: internal targets exist, external URLs are well formed
    python3 tools/check_links.py             # also HEAD each external link

The fleet nav is hand-maintained in eight repositories, so a link that rots is a
matter of when, not whether. `--offline` is what a developer runs; the weekly
workflow runs the real thing.

Stdlib only. Nothing is fetched unless the network mode is asked for.
"""

from __future__ import annotations

import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = ["index.html", "404.html", "docs/pending.html"]
ATTR = re.compile(r'(?:href|src)\s*=\s*"([^"]+)"', re.IGNORECASE)
TIMEOUT = 20
KNOWN = ROOT / "tools" / "known-missing.txt"


def links_of(path: Path) -> list[str]:
    if not path.exists():
        return []
    return ATTR.findall(path.read_text(encoding="utf-8"))


def classify(link: str) -> str:
    if link.startswith(("mailto:", "tel:", "data:", "javascript:")):
        return "skip"
    if link.startswith("#"):
        return "skip"
    if link.startswith(("http://", "https://", "//")):
        return "external"
    return "internal"


def check_internal(page: Path, link: str) -> str | None:
    target = link.split("#")[0].split("?")[0]
    if not target:
        return None
    resolved = (page.parent / target).resolve()
    if not str(resolved).startswith(str(ROOT)):
        return f"{page.name}: {link} points outside the site"
    if resolved.is_dir():
        resolved = resolved / "index.html"
    if not resolved.exists():
        return f"{page.name}: {link} does not exist ({resolved.relative_to(ROOT)})"
    return None


def known_missing() -> dict[str, str]:
    """Links that are expected to fail, and why. A known one warns instead of failing."""
    if not KNOWN.exists():
        return {}
    known = {}
    for line in KNOWN.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line.startswith("#") or "://" not in line:
            continue
        parts = line.lstrip("#").split(None, 1)
        if len(parts) == 2 and parts[0].startswith("http"):
            known[parts[0]] = parts[1].strip()
    return known


def check_external(url: str) -> str | None:
    if url.startswith("//"):
        url = "https:" + url
    if not url.startswith("https://"):
        return f"{url}: not https"
    host = url.split("//", 1)[1].split("/")[0]
    if "." not in host:
        return f"{url}: host looks wrong"
    request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "smlz-link-check"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            if response.status >= 400:
                return f"{url}: HTTP {response.status}"
    except urllib.error.HTTPError as error:
        if error.code in (403, 405, 429):      # these hosts refuse HEAD, not the page
            return None
        return f"{url}: HTTP {error.code}"
    except Exception as error:                  # noqa: BLE001 - any failure is a finding
        return f"{url}: {type(error).__name__}"
    return None


def main(argv: list[str]) -> int:
    offline = "--offline" in argv
    problems: list[str] = []
    external: dict[str, list[str]] = {}
    internal = 0

    for name in PAGES:
        page = ROOT / name
        if not page.exists():
            problems.append(f"{name} is missing")
            continue
        for link in links_of(page):
            kind = classify(link)
            if kind == "internal":
                internal += 1
                finding = check_internal(page, link)
                if finding:
                    problems.append(finding)
            elif kind == "external":
                external.setdefault(link, []).append(name)

    warnings: list[str] = []
    if not offline:
        known = known_missing()
        for url in sorted(external):
            finding = check_external(url)
            if not finding:
                if url in known:
                    warnings.append(f"{url} answers now — remove its line from tools/known-missing.txt")
                continue
            if url in known:
                warnings.append(f"{url}: {finding.split(': ', 1)[-1]} — known: {known[url]}")
            else:
                problems.append(finding)

    print(f"{len(PAGES)} pages, {internal} internal links, {len(external)} external")
    print("mode: " + ("offline (internal targets only)" if offline else "network"))
    for warning in warnings:
        print("  WARN " + warning)
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("every link checked here is fine")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
