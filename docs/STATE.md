# STATE — a resumable snapshot

Written to be read cold, by someone (or something) with no memory of how this got here.
Updated whenever the work stops.

Snapshot: **2026-11-30**, smlz **1.34.4**, commit `HEAD` + this file.

## Where it is

| | |
|---|---|
| Repository | https://github.com/drsamonline/smlz |
| Live | https://drsamonline.github.io/smlz/ — GitHub Pages, branch `main`, folder `/`, no build step |
| Pending page | https://drsamonline.github.io/smlz/pending.html — rendered from `PENDING.md` by `tools/build_pending.py` |
| CI | `.github/workflows/test.yml` (engine, interop, browser), `smoke.yml` (live site), `ratio.yml`, `links.yml`, `licence.yml`, `perf.yml`, `codeql.yml` |
| One command | `bash tools/audit.sh` — 19 gates, the same ones CI runs |
| Licence | MIT for the app; `vendor/export-kit.js` is MIT with its own notice |
| Family | the CHCE fleet — eight repos; the format boundaries are canonical in [the fleet page](https://github.com/drsamonline/compfactory/blob/main/docs/FLEET.md) |

## What it does

Packs, compresses and unpacks files in the browser. No upload, no account, no server,
no telemetry, no CDN, no binary — one page and one engine, on the platform's own codec.

| Action | State |
|---|---|
| ZIP read (store, deflate, ZIP64 directory, UTF-8, split volumes) | working, asserted |
| ZIP write (deflate, store, reproducible) | working, asserted |
| TAR, TAR.GZ, GZIP, raw and wrapped DEFLATE — read and write | working, asserted |
| AES-256/192/128 and ZipCrypto decryption | working, asserted against pyzipper and Info-ZIP fixtures |
| Detection by magic, with a handoff to the member that reads the format | working, asserted |
| CRC-32 per entry, SHA-256 manifest, self-verify | working, asserted |
| 500-row render cap, print stylesheet, versioned service worker | working, asserted |
| Hindi and Gujarati chrome (41 strings × 3 languages) | working, asserted |

## Verification, as it stands

| Suite | Count | Command |
|---|---|---|
| Engine | 50 | `node test-node.js` |
| Writers against readers | 13 properties | `node test-roundtrip.js` |
| Readers against damage | 1,614 mutants | `node test-fuzz.js` |
| Headless Chromium | 40 | `node browser-test.js` |
| Interop with python | 6 | `node test-interop.js` |
| Coverage, per file | archive 90.2 / lib 100 lines | `npx c8 --per-file --check-coverage …` |
| Weight | 192 KB of a 200 KB shell budget | `python3 tools/check_budget.py` |
| Time | 1.1 s cold start, 0.7 s for 5,000 entries | `node tools/perf.js` |

The counts live in `docs/counts.json`, written by each suite and checked by
`tools/check_status.py` against `docs/STATUS.md`. A number in prose is forbidden by
`tools/check_docs.py`, because a number in prose drifts.

## What is left

| Item | State |
|---|---|
| Shipped rows in the ledger | 158 |
| Blocked on the owner | 1 — **B05**, the hub has not picked smlz up; only the owner can run *Refresh project hub* |
| Enhancements open | 7, each gated on a decision below |
| Decisions open | 5 — D01 to D05 in `PENDING.md` |
| Known findings | 1 — F01, `.hzpkg` has no magic bytes, so detection is impossible by design |

## Decisions the owner has not taken

| ID | Question | Why it blocks something |
|---|---|---|
| D01 | Does smlz ever ship a WASM codec? | the WASM enhancements: the answer in practice has been no — codecs live in ziptastic and a2z — but the row is not formally closed |
| D02 | Is smlz inside compfactory's coordination scope? | compfactory's README and licence table |
| D03 | Fix kosh's ELF test? | kosh's red CI is a pre-existing platform assumption |
| D04 | CLI parity in smlz? | E56 — kosh owns the CLI |
| D05 | Where does ZIP64 writing live? | E01 — export-kit or a second writer here |

## How to resume

```bash
git clone https://github.com/drsamonline/smlz.git && cd smlz
node test-node.js            # 50 checks, no install needed
node test-roundtrip.js       # 13 properties, no install
node test-fuzz.js            # 1,614 mutants, no install
node test-interop.js         # needs python3
node browser-test.js         # needs puppeteer-core and a Chromium
bash tools/audit.sh          # all 19 gates
```

Read in this order: `README.md` (what it is) → `docs/STATUS.md` (what is done, with the
command that proves each) → `PENDING.md` (the ledger: shipped, blocked, next) →
`PROJECT_OVERVIEW.md` (the boundary and why it is drawn there) → `AGENT_PROMPT.md`
(the rules this repository is built by).

## The three rules this repository is built on

1. **A claim without a command is a wish.** Every number in the README, the badges,
   `docs/STATUS.md` and `PENDING.md` is produced by a script, and CI diffs it. The
   checker for each document exists because that document was wrong once.
2. **Never report a wrong result as a right one.** A refusal says what the file is and
   who reads it; a damaged archive says which byte failed; a limit says what the limit
   is. The fuzz suite exists to hold that line.
3. **Regenerate, then stage, then commit — and read back what you staged.** Three
   releases shipped a fix that was written but not staged, or a page built before the
   edit; each time a gate caught it within minutes.

## The last five things that went wrong, and what now stops them

| Fault | Now caught by |
|---|---|
| the handoff named ziptastic for 7z and XZ, which it cannot read | a test that a refusal names the tool that does the job |
| the per-file refusal dropped the `tool` field, so no link ever showed | two browser checks on the 7z and `.dr` messages |
| two ledger rows pointed at commits a rebase had removed | `tools/check_ledger.py`, which failed in CI on its first run |
| the fuzz total depended on gzip's output length, so CI and a laptop disagreed | truncation at 24 fixed fractions; `docs/counts.json` |
| `v1.30.0`'s tag pointed at a commit no longer reachable after a rebase | `tools/check_release.py`, which reads `git describe --tags` |
