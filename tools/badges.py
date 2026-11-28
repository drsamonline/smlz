#!/usr/bin/env python3
"""Draw the tests badge from a run that actually happened.

A hand-written badge is a claim. kosh learned this the hard way: its badge said
114 while pytest collected 132, and its CI gate caught it. This script is that
gate, applied here before the badge can drift — the number comes from
`node test-node.js`, or the badge is not written.

    python3 tools/badges.py            # run the suite, write docs/assets/badge-tests.svg
    python3 tools/badges.py --check    # fail if the badge disagrees with a real run

Stdlib only. No network.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BADGE = ROOT / "docs" / "assets" / "badge-tests.svg"
COLOURS = {"green": "#2e6b45", "amber": "#8a6415", "dark": "#14110e"}


def run_suite() -> int:
    """Run the engine tests and return the number that passed."""
    result = subprocess.run(
        ["node", "test-node.js"], cwd=ROOT, capture_output=True, text=True, timeout=300
    )
    tail = (result.stdout or "") + (result.stderr or "")
    match = re.search(r"(\d+) passed, (\d+) failed", tail)
    if not match:
        raise SystemExit("could not read a result out of node test-node.js:\n" + tail[-800:])
    passed, failed = int(match.group(1)), int(match.group(2))
    if failed:
        raise SystemExit(f"the suite is failing ({passed} passed, {failed} failed) — not writing a badge")
    return passed


def badge_svg(label: str, value: str, colour: str = "green") -> str:
    label_w = 7 * len(label) + 10
    value_w = 7 * len(value) + 10
    width = label_w + value_w
    mid = label_w + value_w / 2
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="22" role="img" '
        f'aria-label="{label}: {value}"><title>{label}: {value}</title>'
        '<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".08"/>'
        '<stop offset="1" stop-color="#000" stop-opacity=".10"/></linearGradient>'
        f'<clipPath id="r"><rect width="{width}" height="22" rx="4" fill="#fff"/></clipPath>'
        f'<g clip-path="url(#r)"><rect width="{label_w}" height="22" fill="{COLOURS["dark"]}"/>'
        f'<rect x="{label_w}" width="{value_w}" height="22" fill="{COLOURS.get(colour, colour)}"/>'
        f'<rect width="{width}" height="22" fill="url(#s)"/></g>'
        '<g fill="#f7f2e9" font-family="ui-sans-serif,Segoe UI,Helvetica,Arial,sans-serif" '
        'font-size="11" text-anchor="middle">'
        f'<text x="{label_w / 2}" y="15">{label}</text><text x="{mid}" y="15">{value}</text></g></svg>\n'
    )


def badge_number(path: Path) -> int | None:
    if not path.exists():
        return None
    found = re.search(r"tests: (\d+) passed", path.read_text(encoding="utf-8"))
    return int(found.group(1)) if found else None


def main(argv: list[str]) -> int:
    passed = run_suite()
    svg = badge_svg("tests", f"{passed} passed", "green")

    if "--check" in argv:
        on_disk = badge_number(BADGE)
        if on_disk is None:
            print("docs/assets/badge-tests.svg is missing or unreadable", file=sys.stderr)
            return 1
        if on_disk != passed:
            print(
                f"docs/assets/badge-tests.svg says {on_disk} tests, the suite collects {passed}. "
                "Run python3 tools/badges.py",
                file=sys.stderr,
            )
            return 1
        print(f"the tests badge matches the suite ({passed} passed)")
        return 0

    BADGE.parent.mkdir(parents=True, exist_ok=True)
    BADGE.write_text(svg, encoding="utf-8")
    print(f"wrote {BADGE.relative_to(ROOT)} — tests: {passed} passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
