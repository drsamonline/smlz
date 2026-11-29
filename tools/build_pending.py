#!/usr/bin/env python3
"""Turn PENDING.md into pending.html — the page the README and the footer link to.

One source, two surfaces. The ledger is written once in PENDING.md; this script
renders it as a page in the family's shape. `--check` exits non-zero when the
page on disk no longer matches the ledger, so CI can refuse a stale page instead
of a reader finding one.

Stdlib only, no dependencies, no network — the same rule as the app.

    python3 tools/build_pending.py            # write pending.html
    python3 tools/build_pending.py --check    # verify it is current
"""

from __future__ import annotations

import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "PENDING.md"
TARGET = ROOT / "pending.html"

FLEET = [
    ("HCS", "https://drsamonline.github.io/HCS/", "the vendored source vault"),
    ("ziptastic", "https://drsamonline.github.io/ziptastic/", "the engine"),
    ("heavenzip", "https://drsamonline.github.io/heavenzip/", "the orchestrator"),
    ("kosh", "https://drsamonline.github.io/kosh/", "the file workbench"),
    ("lexora", "https://drsamonline.github.io/lexora/", "the text canonicaliser"),
    ("compfactory", "https://drsamonline.github.io/compfactory/", "the rules"),
    ("smlz", "https://drsamonline.github.io/smlz/", "the browser front door"),
    ("a2z", "https://drsamonline.github.io/a2z/", "the CHCE reader"),
]

STYLE = """
  :root {
    --bg:#f7f8fc; --glow:#eeeaff; --surface:#fff; --surface-2:#fbfaff; --text:#191a2d;
    --muted:#6d7288; --line:#e7e8f1; --primary:#6246ea; --soft:#f0edff; --code:#f4f4fa;
    --sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
    --mono:ui-monospace,"SF Mono","Cascadia Mono",Menlo,Consolas,monospace;
    color-scheme:light dark;
  }
  :root[data-theme="dark"] {
    --bg:#0f1115; --glow:#1b1730; --surface:#161922; --surface-2:#1a1e29; --text:#e9eaf2;
    --muted:#9aa0b4; --line:#262b38; --primary:#8b7bff; --soft:#1e2130; --code:#1b1f2b;
  }
  @media (prefers-color-scheme:dark) {
    :root:not([data-theme="light"]) {
      --bg:#0f1115; --glow:#1b1730; --surface:#161922; --surface-2:#1a1e29; --text:#e9eaf2;
      --muted:#9aa0b4; --line:#262b38; --primary:#8b7bff; --soft:#1e2130; --code:#1b1f2b;
    }
  }
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(ellipse 90rem 30rem at 50% -12rem,var(--glow),transparent 70%),var(--bg);
       color:var(--text);font-family:var(--sans);font-size:15.5px;line-height:1.6;-webkit-font-smoothing:antialiased}
  .wrap{max-width:1040px;margin:0 auto;padding:0 20px}
  header{border-bottom:1px solid var(--line);position:sticky;top:0;z-index:10;
         background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px)}
  header .wrap{display:flex;align-items:center;gap:12px;height:58px}
  .brand{font-family:var(--mono);font-size:14px;letter-spacing:-.01em;color:var(--text);text-decoration:none}
  .brand b{color:var(--primary)}
  header nav{margin-left:auto;display:flex;gap:16px;font-size:13px}
  header nav a{color:var(--muted);text-decoration:none}
  header nav a:hover{color:var(--primary)}
  main{padding:38px 0 10px}
  h1{font-size:clamp(1.9rem,4vw,2.6rem);line-height:1.05;letter-spacing:-.035em;margin:0 0 6px}
  h2{font-size:1.15rem;letter-spacing:-.01em;margin:2.4em 0 .5em;padding-top:.2em}
  h3{font-size:1rem;margin:1.8em 0 .4em}
  p{margin:.6em 0}
  a{color:var(--primary);text-underline-offset:2px}
  code{font-family:var(--mono);font-size:.86em;background:var(--code);border-radius:4px;padding:1px 5px}
  .lede{color:var(--muted);margin:.2em 0 1.4em}
  .tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface);margin:.9em 0 1.6em}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  th,td{text-align:left;padding:9px 13px;border-bottom:1px solid var(--line);vertical-align:top}
  thead th{font-family:var(--mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;
           color:var(--muted);background:var(--surface-2);white-space:nowrap}
  tbody tr:last-child td{border-bottom:0}
  td:first-child{white-space:nowrap;font-family:var(--mono);font-size:12px;color:var(--primary)}
  ul{margin:.5em 0 1.2em;padding-left:1.2em}
  li{margin:.2em 0}
  .foot{margin:56px 0 0;padding:22px 0 40px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px}
  .foot a{color:var(--muted)}
  .fleet{margin:44px 0 0;padding-top:22px;border-top:1px solid var(--line);font-size:13px}
  .fleet p{margin:0 0 8px;font-family:var(--mono);font-size:10.5px;letter-spacing:.14em;
           text-transform:uppercase;color:var(--muted)}
  .fleet ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:6px 20px}
  .fleet li{display:flex;gap:7px;align-items:baseline}
  .fleet span{color:var(--muted);font-size:12px}
  @media (max-width:640px){header nav{display:none}}
"""

INLINE = [
    (re.compile(r"`([^`]+)`"), r"<code>\1</code>"),
    (re.compile(r"\*\*([^*]+)\*\*"), r"<strong>\1</strong>"),
    (re.compile(r"\[([^\]]+)\]\((https?://[^)]+)\)"), r'<a href="\2">\1</a>'),
]


def inline(text: str) -> str:
    """Escape first, then apply the three inline forms the ledger uses."""
    out = html.escape(text, quote=False)
    for pattern, replacement in INLINE:
        out = pattern.sub(replacement, out)
    return out


def split_row(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def render(markdown: str) -> str:
    lines = markdown.splitlines()
    out: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]

        if not line.strip():
            i += 1
            continue

        if line.startswith("### "):
            out.append(f"<h3>{inline(line[4:])}</h3>")
            i += 1
            continue
        if line.startswith("## "):
            out.append(f"<h2>{inline(line[3:])}</h2>")
            i += 1
            continue
        if line.startswith("# "):
            out.append(f"<h1>{inline(line[2:])}</h1>")
            i += 1
            continue

        if line.lstrip().startswith("|"):
            block = []
            while i < len(lines) and lines[i].lstrip().startswith("|"):
                block.append(lines[i])
                i += 1
            header = split_row(block[0])
            body = block[2:] if len(block) > 1 and set(block[1].replace("|", "").replace(" ", "")) <= {"-", ":"} else block[1:]
            rows = "".join(
                "<tr>" + "".join(f"<td>{inline(cell)}</td>" for cell in split_row(row)) + "</tr>"
                for row in body
            )
            out.append(
                '<div class="tablewrap"><table><thead><tr>'
                + "".join(f"<th scope=\"col\">{inline(cell)}</th>" for cell in header)
                + f"</tr></thead><tbody>{rows}</tbody></table></div>"
            )
            continue

        if line.lstrip().startswith("- "):
            items = []
            while i < len(lines) and lines[i].lstrip().startswith("- "):
                items.append(f"<li>{inline(lines[i].lstrip()[2:])}</li>")
                i += 1
            out.append("<ul>" + "".join(items) + "</ul>")
            continue

        paragraph = []
        while i < len(lines) and lines[i].strip() and not lines[i].lstrip().startswith(("|", "- ", "#")):
            paragraph.append(lines[i].strip())
            i += 1
        out.append(f"<p>{inline(' '.join(paragraph))}</p>")
    return "\n".join(out)


def build() -> str:
    body = render(SOURCE.read_text(encoding="utf-8"))
    fleet = "\n".join(
        f'      <li><a href="{url}">{html.escape(name)}</a><span>{html.escape(note)}'
        f'{" — you are here" if name == "smlz" else ""}</span></li>'
        for name, url, note in FLEET
    )
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f7f8fc" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f1115" media="(prefers-color-scheme: dark)">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<meta name="description" content="The smlz ledger: what shipped, what is blocked, what is left, and every enhancement proposed for the browser front door of the CHCE fleet.">
<meta property="og:type" content="website">
<meta property="og:title" content="Pending — smlz">
<meta property="og:description" content="What shipped, what is blocked, what is left, and every enhancement proposed.">
<meta property="og:url" content="https://drsamonline.github.io/smlz/pending.html">
<meta property="og:image" content="https://drsamonline.github.io/smlz/docs/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<title>Pending — smlz</title>
<style>{STYLE}</style>
<script>
/* The page follows the same choice the app writes, so a reader who picked dark
   in the app does not get a white page here. No control of its own. */
(function () {{
  try {{
    var s = localStorage.getItem("smlz-theme");
    if (s) document.documentElement.setAttribute("data-theme", s);
  }} catch (e) {{ /* private mode: the media query is enough */ }}
}})();
</script>
</head>
<body>
<header>
  <div class="wrap">
    <a class="brand" href="./index.html">smlz<b>.</b> <span style="color:var(--muted)">/ pending</span></a>
    <nav aria-label="This page">
      <a href="./index.html">the app</a>
      <a href="https://github.com/drsamonline/smlz/blob/main/PENDING.md">PENDING.md</a>
      <a href="https://github.com/drsamonline/smlz">GitHub</a>
    </nav>
  </div>
</header>
<main class="wrap">
{body}
  <nav class="fleet" aria-label="The CHCE fleet">
    <p>The CHCE fleet</p>
    <ul>
{fleet}
    </ul>
  </nav>
  <div class="foot">
    <span>smlz · © 2026 Dr Sohil Momin · rendered from PENDING.md by tools/build_pending.py — do not edit this file by hand</span>
  </div>
</main>
</body>
</html>
"""


def main(argv: list[str]) -> int:
    if not SOURCE.exists():
        print(f"missing {SOURCE}", file=sys.stderr)
        return 2
    page = build()
    if "--check" in argv:
        if not TARGET.exists():
            print("pending.html is missing — run python3 tools/build_pending.py", file=sys.stderr)
            return 1
        if TARGET.read_text(encoding="utf-8") != page:
            print("pending.html is stale — run python3 tools/build_pending.py", file=sys.stderr)
            return 1
        print("pending.html is current")
        return 0
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(page, encoding="utf-8")
    print(f"wrote {TARGET.relative_to(ROOT)} ({len(page):,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
