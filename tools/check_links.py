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

# The fleet nav is copied into each member's page by hand. This is the map of who
# carries one, and where. `--fleet` walks all of them and checks every link in
# every copy, because eight hand-maintained lists drift.
FLEET_FILE = ROOT / "tools" / "fleet.txt"


def fleet() -> dict[str, str]:
    """repo -> path to its page, or "" when the member has no page yet."""
    members = {}
    for line in FLEET_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if len(parts) >= 2:
            members[parts[0]] = "" if parts[1] == "-" else parts[1]
    return members
RAW = "https://raw.githubusercontent.com/drsamonline/{repo}/main/{path}"
NAV = re.compile(r"<!--\s*fleet-nav:start\s*-->(.*?)<!--\s*fleet-nav:end\s*-->", re.S)
HREF = re.compile(r'href\s*=\s*"([^"]+)"', re.I)

SAMPLE = """<html><body>
<!-- fleet-nav:start -->
<nav><ul>
  <li><a href="https://drsamonline.github.io/ziptastic/">ziptastic</a></li>
  <li><a href="https://drsamonline.github.io/smlz/">smlz</a></li>
</ul></nav>
<!-- fleet-nav:end -->
</body></html>"""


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


def nav_links(text: str) -> list[str] | None:
    """Every href inside the fleet-nav block, or None when there is no block."""
    block = NAV.search(text)
    if not block:
        return None
    return HREF.findall(block.group(1))


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "smlz-link-check"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        return response.read().decode("utf-8", "replace")


def check_fleet(from_dir: str | None, offline: bool) -> list[str]:
    problems: list[str] = []
    seen: dict[str, str] = {}

    members = fleet()
    for repo, path in sorted(members.items()):
        if not path:
            print(f"  {repo}: no page yet — nothing to walk")
            continue
        if from_dir:
            local = Path(from_dir) / f"{repo}.html"
            if not local.exists():
                problems.append(f"{repo}: no saved nav at {local}")
                continue
            text = local.read_text(encoding="utf-8", errors="replace")
        else:
            try:
                text = fetch(RAW.format(repo=repo, path=path))
            except Exception as error:                      # noqa: BLE001
                problems.append(f"{repo}: could not fetch its page ({type(error).__name__})")
                continue

        links = nav_links(text)
        if links is None:
            problems.append(f"{repo}: has no fleet-nav block")
            continue
        if not any(link.rstrip("/").endswith("/smlz") for link in links):
            problems.append(f"{repo}: its fleet nav does not list smlz")
        print(f"  {repo}: {len(links)} links in its nav")
        for link in links:
            seen.setdefault(link, repo)

    if offline:
        return problems

    known = known_missing()
    for url, repo in sorted(seen.items()):
        if not url.startswith(("http://", "https://")):
            # A relative link inside a nav is internal to that repository; the
            # internal pass above already checks smlz's own.
            continue
        finding = check_external(url)
        if not finding:
            continue
        if url in known:
            print(f"  WARN {url} ({repo}'s nav): {known[url]}")
        else:
            problems.append(f"{url} (in {repo}'s nav): {finding.split(': ', 1)[-1]}")
    print(f"  {len(seen)} distinct links across {len([r for r, p in members.items() if p])} navs")
    return problems


def main(argv: list[str]) -> int:
    if "--selftest" in argv:
        links = nav_links(SAMPLE)
        assert links == ["https://drsamonline.github.io/ziptastic/", "https://drsamonline.github.io/smlz/"], links
        assert nav_links("<html>no nav here</html>") is None
        print("nav extraction: ok")
        return 0

    offline = "--offline" in argv
    from_dir = None
    if "--from-dir" in argv:
        from_dir = argv[argv.index("--from-dir") + 1]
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

    if "--fleet" in argv or from_dir:
        print("the fleet's navs")
        problems.extend(check_fleet(from_dir, offline))
        print()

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
