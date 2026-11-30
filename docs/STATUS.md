# STATUS — smlz, in one screen

<!-- version: 1.33.0 -->

| Field | Value |
|---|---|
| Verify everything | `tools/audit.sh` — eleven gates, one verdict |
| Version | 1.33.0 |
| Live | https://drsamonline.github.io/smlz/ |
| Ledger | [PENDING.md](../PENDING.md) · [as a page](../pending.html) |
| Changes | [CHANGELOG.md](../CHANGELOG.md) |
| Releases | [v1.20.0](https://github.com/drsamonline/smlz/releases) — tagged; `tools/check_release.py` keeps VERSION, the tag and the worker's cache name in step |
| Boundary | [PROJECT_OVERVIEW.md](../PROJECT_OVERVIEW.md) |
| Licence | PolyForm Noncommercial 1.0.0 |
| Host | GitHub Pages, branch `main`, folder `/` — nothing else |

## What it is

A browser front door for the CHCE fleet: pack and unpack archives in a tab, with
no install, no server, no upload and no network after the page loads.

## What it does

| Direction | Formats |
|---|---|
| Writes | ZIP (deflate or store), TAR (ustar + GNU long names), TAR.GZ, GZIP (named), DEFLATE (raw or wrapped) |
| Reads | ZIP (incl. AES-256/192/128, ZipCrypto, split volumes, ZIP64 directory), TAR (incl. PAX, long names), TAR.GZ, GZIP (multi-member), DEFLATE |
| Refuses by name | 7Z, RAR, XZ, Zstandard, bzip2, CAB, cpio, LZH, ISO 9660, CHCE `.dr` |
| Also | verify mode against a manifest, entry preview, save to folder, install offline, English / हिन्दी / ગુજરાતી |

## What is verified, and how

| Suite | Checks | Command |
|---|---|---|
| Engine | 49 | `node test-node.js` |
| Round trips (writers vs readers) | 13 properties | `node test-roundtrip.js` |
| Reader fuzz | 1,773 mutants, including encrypted archives and manifests | `node test-fuzz.js` |
| Browser (headless Chrome) | 38 | `node browser-test.js` |
| Accessibility | 8 rules × 5 states (light, dark, workspace, the two other pages, forced colours) | inside `browser-test.js` — no axe, no dependency |
| Interop (python both ways) | 6 | `node test-interop.js` |
| Coverage floor | per file: 88% lines / 90% funcs / 65% branches | `npx c8 --per-file --check-coverage …` |
| Ratio gate | 5 corpus rows, ±3 points, row count compared | `node tools/bench.js --check` |
| Links | internal, external, 7 fleet navs | `python3 tools/check_links.py` |
| Shell budget | 192,200 of 204,800 bytes, 93% | `python3 tools/check_budget.py` |
| Licence | 5 files agree | `python3 tools/check_licence.py` |
| Privacy and security | policy against code: no network, no cookies, three named keys, ceilings and defences | `python3 tools/check_privacy.py` |
| Ledger | every claim resolves | `python3 tools/check_ledger.py` |
| Changelog | 32 sections, 18 tags, newest first | `python3 tools/check_changelog.py` |
| Documents | README, overview, agent notes, FINDINGS and fleet nav agree with `tools/fleet.txt`; no counts in prose | `python3 tools/check_docs.py` |
| Live site | 13 files + 3 markers | `Smoke` workflow |
| Performance | 1.1 s cold start, 0.7 s for 5,000 entries (ceilings 8 s / 15 s) | `node tools/perf.js` |

| Workflow | When |
|---|---|
| `test` | every push — engine, interop, browser |
| `smoke` | every push, daily — the live URL |
| `ratio` | engine changes, weekly — the FINDINGS table |
| `links` | pushes touching pages, weekly — every link, every fleet nav |
| `licence` | every push — the terms agree |
| `codeql` | every push, weekly — static analysis |

## What is not done

| ID | Item | Waiting on |
|---|---|---|
| B05 | Hub refresh | owner: Actions → *Refresh project hub* (or the 03:37 UTC run) |
| D01–D05 | Codec policy, ZIP64 home, kosh test, compfactory prose, CLI parity | owner: five decisions |
| — | 13 enhancements | see the ledger |

## One thing that is implemented but not machine-verified

| Item | Why |
|---|---|
| `Save to folder…` | the native directory picker cannot be driven by a headless browser. The write path is tested with a mock directory; the picker line is not |
