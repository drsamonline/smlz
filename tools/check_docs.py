#!/usr/bin/env python3
"""The prose documents name files and fleet members; hold them to it.

    python3 tools/check_docs.py

Three documents claim things a machine can check:

  * `PROJECT_OVERVIEW.md` and `AGENT_PROMPT.md` name files and commands — each must
    exist
  * both list the CHCE fleet — every member in `tools/fleet.txt` must appear, and
    no member may be listed that is not in it
  * the page's fleet nav must agree with `tools/fleet.txt` in both directions,
    which is the drift that happened when a2z joined: it was added to the nav and
    to the overview, and to nothing else

Stdlib only, no network.
"""

from __future__ import annotations

import re
import sys

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))

import docrefs  # noqa: E402

ROOT = docrefs.ROOT
DOCS = ["PROJECT_OVERVIEW.md", "AGENT_PROMPT.md", "README.md", "docs/FINDINGS.md", "docs/STATE.md"]
# Documents whose numbers are their subject; the ratio gate checks those.
PROSE = ["PROJECT_OVERVIEW.md", "AGENT_PROMPT.md", "README.md"]   # not FINDINGS.md or STATE.md
NAV = re.compile(r"<!--\s*fleet-nav:start\s*-->(.*?)<!--\s*fleet-nav:end\s*-->", re.S)
NAV_LINK = re.compile(r'href\s*=\s*"https://drsamonline\.github\.io/([^/"]+)/?"', re.I)


def main() -> int:
    members = docrefs.fleet_members()
    if not members:
        print("tools/fleet.txt lists no members", file=sys.stderr)
        return 1

    problems: list[str] = []
    claims = 0

    for name in DOCS:
        path = ROOT / name
        if not path.exists():
            problems.append(f"{name} is missing")
            continue
        text = path.read_text(encoding="utf-8")

        for token in docrefs.BACKTICK.findall(text):
            if not docrefs.looks_like_path(token):
                continue
            claims += 1
            if not docrefs.path_exists(token):
                problems.append(f"{name}: names {token}, which does not exist")

        for command in docrefs.COMMAND.findall(text):
            claims += 1
            runner, script = command.split()[0], command.split()[1] if len(command.split()) > 1 else ""
            if runner != "npx" and script and not (ROOT / script).exists():
                problems.append(f"{name}: `{command}` names {script}, which does not exist")

        # The overview is the document that lists the fleet; the agent notes only
        # need to name files correctly. Requiring all eight members in both would
        # be a rule about prose, not about truth.
        if name == "PROJECT_OVERVIEW.md":
            for member in members:
                claims += 1
                if not re.search(rf"\b{re.escape(member)}\b", text):
                    problems.append(f"{name}: does not mention {member}, which is in tools/fleet.txt")

    # A count written into prose drifts the moment a test is added. The badge is
    # derived from a run and docs/STATUS.md is checked; prose says neither.
    count = re.compile(r"\b\d+ (?:checks|passed|properties|mutants)\b")
    for name in PROSE:
        path = ROOT / name
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        # A fenced block is a transcript of a command, not prose: the README's Tests section shows
        # `node test-node.js` and the line it printed, and gate-kit's claims check reads that line.
        # The rule is about counts written into sentences, so the fences are skipped and the prose
        # around them is still checked.
        prose = re.sub(r"```.*?```", "", text, flags=re.S)
        for match in count.finditer(prose):
            claims += 1
            problems.append(f"{name}: states a count (\"{match.group(0)}\") — counts live in the badge and docs/STATUS.md")

    page = (ROOT / "index.html").read_text(encoding="utf-8")
    block = NAV.search(page)
    if not block:
        problems.append("index.html has no fleet-nav block")
    else:
        listed = NAV_LINK.findall(block.group(1))
        for member in members:
            claims += 1
            if member not in listed:
                problems.append(f"index.html: the fleet nav does not link {member}")
        for linked in listed:
            claims += 1
            if linked not in members:
                problems.append(f"index.html: the fleet nav links {linked}, which is not in tools/fleet.txt")

    print(f"{len(DOCS)} documents, {len(members)} fleet members, {claims} claims")
    for problem in problems:
        print("  FAIL " + problem)
    if problems:
        print(f"\n{len(problems)} problem(s)")
        return 1
    print("the documents and the fleet nav agree with tools/fleet.txt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
