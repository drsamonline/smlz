# AGENT_PROMPT — how to work on smlz

Read `PROJECT_OVERVIEW.md` first: it is the boundary. This file is the method.

## Rules that override your defaults

| # | Rule | Why |
|---|---|---|
| 1 | No network at run time. Not a font, not a badge, not a script. | the app's only promise is that nothing leaves the device |
| 2 | No runtime dependency. `vendor/export-kit.js` is the one exception, and it is vendored. | a CDN is a dependency with an outage schedule |
| 3 | Identify a container by its magic bytes, never by its extension. | a `.zip` that is a gzip stream still opens; a renamed `.dr` is still CHCE |
| 4 | A format the engine cannot read is named, with the reason, and refused. | a half-read archive is worse than a refusal |
| 5 | Every claim in the README, the page or the ledger has a command or a commit behind it. | the badge that lied in kosh is the cautionary tale |
| 6 | Never edit `pending.html` by hand. Edit `PENDING.md`, then run `python3 tools/build_pending.py`. | CI fails on drift |
| 7 | Nothing is "done" until `node test-node.js`, `node browser-test.js` and `python3 tools/build_pending.py --check` have run and their output has been read. | a green commit is not a passing test |
| 9 | Add a test and the count changes: run that suite with `--write-count`, commit `docs/counts.json`, then the status page still agrees. | three places quote the number; one of them is checked against a real run |
| 8 | Deploy to GitHub Pages and nothing else. No Netlify, no Vercel, no deploy workflow. | one host, one behaviour: what is committed is what is served |

## The loop

| Step | Command |
|---|---|
| 1. Change the engine | `archive.js` |
| 2. Prove it | add a check to `test-node.js`, run `node test-node.js` |
| 3. Change the screen | `app.js`, `index.html`, `styles.css` |
| 4. Prove it in a browser | add a check to `browser-test.js`, run `node browser-test.js` |
| 5. Record it | move the row in `PENDING.md` from the enhancement table to **Shipped**, with the evidence |
| 6. Re-render | `python3 tools/build_pending.py && python3 tools/build_pending.py --check` |
| 7. Note the release | `CHANGELOG.md`, `VERSION` |

## What not to do

| Don't | Because |
|---|---|
| Add JSZip, fflate, Tailwind, or any CDN tag | the page is tested for zero off-origin `src`/`href` |
| Implement a codec (rANS, BWT, PPMd, LZMA2) | that is ziptastic's job, in C, in its own binary |
| Decode CHCE or `.hzpkg` | they belong to ziptastic and heavenzip; name them and hand on |
| Claim a ratio smlz has not measured | quote ziptastic's numbers as ziptastic's, or measure your own |
| Rewrite compfactory's prose about the fleet | that is a decision for the owner (`PENDING.md` D02) |
| Push to another fleet repo without a one-line reason in the message | seven navs are hand-maintained; a silent edit is a silent divergence |

## Where things are

| Path | Job |
|---|---|
| `archive.js` | the engine — detection, ZIP, TAR, GZIP, DEFLATE, CRC-32, SHA-256, verification |
| `app.js` | the screen — state, rendering, downloads, cancel |
| `index.html`, `styles.css`, `theme.css` | the page and its tokens |
| `vendor/export-kit.js` | the fleet's ZIP writer, vendored |
| `test-node.js`, `browser-test.js` | the two test suites |
| `PENDING.md` → `pending.html` | the ledger and its rendered page |
