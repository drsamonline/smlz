# smlz

<!-- visual:start -->
<p align="center">
  <img src="assets/readme/card.svg" alt="smlz: Pack, compress and unpack files in the browser. No upload, no account, no CDN." width="100%">
</p>
<!-- visual:end -->

**Pack, compress and unpack files in the browser. No upload, no account, no CDN.**

<p>
  <img alt="build: green" src="docs/assets/badge-build.svg">
  <img alt="tests: in CI" src="docs/assets/badge-tests.svg">
  <img alt="licence: PolyForm NC 1.0.0" src="docs/assets/badge-licence.svg">
  <img alt="offline: no network" src="docs/assets/badge-offline.svg">
  <img alt="deps: 0 runtime" src="docs/assets/badge-deps.svg">
  <a href="https://drsamonline.github.io/smlz/"><img alt="live: online" src="docs/assets/badge-live.svg"></a>
</p>

SMLZ reads and writes ZIP and TAR, reads TAR.GZ, GZIP and DEFLATE, and does all of
it in the tab you opened. There is no server, nothing is uploaded, and the page
makes no request after it loads — no fonts, no analytics, no framework from a
CDN. It works from a folder, a USB stick, or GitHub Pages.

It is the browser front door of the **CHCE fleet** — the compression family built
around [ziptastic](https://github.com/drsamonline/ziptastic) and
[heavenzip](https://github.com/drsamonline/heavenzip).

Live: **https://drsamonline.github.io/smlz/** — GitHub Pages, branch `main`, folder `/`.

Deployment is GitHub Pages and nothing else: no Netlify, no Vercel, no deploy
workflow, no build step. What is committed is what is served.

Releases: [v1.13.0](https://github.com/drsamonline/smlz/releases) — tagged, with the
notes from the changelog.

What shipped, what is blocked and every enhancement proposed: **[the ledger](PENDING.md)** · [as a page](pending.html).

![the app](docs/shot.png)

## Where it sits in the CHCE fleet

The fleet is a set of single-purpose repositories; the boundaries are the safety
mechanism. SMLZ is the member that needs no install.

| Repository | Its one job |
|---|---|
| [HCS](https://github.com/drsamonline/HCS) | the vendored compressor sources the engines are built from |
| [ziptastic](https://github.com/drsamonline/ziptastic) | the native engine — the `CHCE` / `.dr` stream format |
| [heavenzip](https://github.com/drsamonline/heavenzip) | the orchestrator — chains prebuilt binaries, writes `.hzpkg` |
| [kosh](https://github.com/drsamonline/kosh) | the file workbench — split, squeeze, archive, verify, inspect |
| [lexora](https://github.com/drsamonline/lexora) | the text canonicaliser |
| [compfactory](https://github.com/drsamonline/compfactory) | the rules |
| **smlz** | **the browser front door — ZIP and TAR in a tab, no install** |
| [a2z](https://github.com/drsamonline/a2z) | the CHCE reader — opens the `.dr` stream this page hands on |

What that boundary means here, in both directions:

- **SMLZ implements no codec.** It calls the platform's `CompressionStream`, and
  writes ZIP through the fleet's own [export-kit](https://github.com/drsamonline/export-kit).
  A second, better deflate is not this repository's job.
- **SMLZ does not decode CHCE.** A `.dr` file is recognised by its magic and named
  as a CHCE stream, with the two tools that can read it. Guessing would be worse
  than saying so.
- **What the fleet gains from it:** a member that opens on any machine with a
  browser, and that can inspect and repack the ZIP and TAR wrappers around a CHCE
  payload without anyone installing a binary.

## What it does

| Format | Pack | Unpack | Notes |
|---|---|---|---|
| ZIP | yes | yes | Deflate or store, per file; folder names and UTF-8 names kept |
| TAR | yes | yes | ustar; long paths split into prefix and name; GNU long names and PAX read |
| TAR.GZ | yes | yes | Unpacks to the files inside, not to one blob |
| GZIP | yes | yes | The stream carries the original name, so `report.csv.gz` comes back as `report.csv` |
| GZIP, several members | — | yes | `cat a.gz b.gz` reads as the joined data, member by member |
| DEFLATE | yes | yes | written zlib-wrapped or raw, both read |
| Encrypted ZIP | no | yes | AES-256/192/128 (WinZip AE-1/AE-2) and traditional ZipCrypto |
| Several gzip members | — | yes | `cat a.gz b.gz` reads as the joined data |
| TAR with very long names | yes | yes | names that fit neither ustar field are written as GNU `L` members |
| Unix modes | — | yes | read from the ZIP external attributes and shown when not `0644` |
| Split archives | — | yes | `x.z01…x.zip` and `x.001…` are joined, marker and all |

It also reports what it cannot do, in words, instead of failing quietly: 7Z, RAR,
XZ, Zstandard, bzip2, CAB, cpio, LZH, ISO 9660 and the CHCE `.dr` stream are named
and refused.

Three modes: **Compress**, **Unpack**, and **Verify** — drop a manifest and the
files that came out with it, and every SHA-256 is recomputed and compared.

In English, Hindi or Gujarati — the chrome is translated, the format reference is
not. Rename and reorder files before packing; drop a folder and its paths are kept.
Preview an entry — text or image — before you unpack it, and on a browser with the
File System Access API write the files straight into a folder instead of a ZIP.
The page installs as an app and opens with the network off, because the shell is
cached the first time it loads.

Measured, not claimed: `docs/FINDINGS.md` holds the ratio and time this engine
achieves on a generated corpus, written by `node tools/bench.js`.

## What makes it different from a wrapper around a JS library

- **The container is identified by its magic bytes, not its extension.** A `.zip`
  that is really a gzip stream still opens; a file that is not an archive at all
  is refused before anything is half-read. Same rule as ziptastic.
- **Every entry is checked.** The CRC-32 in each ZIP entry is verified as it comes
  out, and a mismatch is an error, not a warning. A SHA-256 manifest of what was
  unpacked can be downloaded, or travels inside the unpacked ZIP.
- **Unpacked paths are contained.** An entry named "../../etc/passwd" arrives as "etc/passwd"; a
  Windows drive prefix is stripped; duplicate names are numbered rather than
  overwritten.
- **No dependencies.** ZIP, TAR, GZIP and the digest all run on the platform's own
  `CompressionStream` / `DecompressionStream` and `crypto.subtle`. There is no
  JSZip, no Tailwind, no build step.

## What it is not

- **Not a codec playground.** If a format needs a decoder the browser does not
  ship, SMLZ says so and points at the tool that has one.
- **Not for huge archives.** 100 MB per file, 300 MB per selection, 250 MB
  unpacked, because the work happens in one tab's memory.
- **Not a replacement for ziptastic.** That is the native engine, and it
  compresses 20–36% smaller than `xz -9` on the formats it recognises. SMLZ is the
  front door, not the engine.

## Running it

It is a static folder. Open `index.html`, or serve it:

```bash
python3 -m http.server 8000     # then http://localhost:8000
```

## Files

```
index.html            the page
theme.css             colour, type and shape tokens (light and dark)
styles.css            the layout, hand-written
archive.js            the engine: detection, ZIP, TAR, GZIP, DEFLATE, CRC-32, SHA-256
lib.js                filtering, sorting, sampling, next-step hints — no DOM
app.js                the screen: state, rendering, downloads
vendor/export-kit.js  the ZIP writer and CRC-32 from drsamonline/export-kit
test-node.js          headless tests for the engine (node test-node.js)
browser-test.js       end-to-end tests in headless Chrome (node browser-test.js)
docs/STATUS.md       one screen: version, live URL, what is verified, what is blocked
NOTICE                what came from where
manifest.webmanifest  the install metadata
sw.js                 the service worker: the shell, cached
strings.js            the words, in English, Hindi and Gujarati
PROJECT_OVERVIEW.md   the boundary this repository keeps
PENDING.md            the ledger: shipped, blocked, queued, every enhancement
CHANGELOG.md          every release and what it changed
pending.html          the ledger as a page (generated by tools/build_pending.py)
tools/build_pending.py  renders the page; --check fails when it is stale
tools/check_links.py      internal, external and fleet-nav link checks
tools/check_licence.py    the terms, stated once and agreeing everywhere
tools/fleet.txt           the CHCE members and where their pages live
```

## Tests

One command runs every gate and prints one verdict:

```bash
tools/audit.sh           # everything, including the browser and the bench
tools/audit.sh --fast    # skip the two slowest
```

Or one at a time:

```bash
node test-node.js        # the engine, no dependencies
node test-roundtrip.js   # every writer against its reader
node test-fuzz.js        # every reader against damaged input
node test-interop.js     # the engine against python, both ways
node browser-test.js     # the real page, needs puppeteer-core and a Chromium
```

`browser-test.js` also audits accessibility: eight rules, in both themes and with
a workspace open.

The counts live in the badge above and in [docs/STATUS.md](docs/STATUS.md), because a
number written into prose is a number that drifts. `tools/check_docs.py` fails
the build if one is written here.

`test-node.js` covers the parts that can silently corrupt a file: byte-for-byte
round trips, a ZIP written by Python's `zipfile` (so the reader is not just
agreeing with our own writer), truncated and damaged archives that must be
refused, the gzip name header, path containment, and the digest.

`browser-test.js` drives the real page: it packs files, catches the download,
opens it with the engine, unpacks it again, and checks the manifest. It also
fails if the page ever reaches outside itself for a script or stylesheet.

`test-interop.js` puts the engine against python's `zipfile`, `tarfile` and
`gzip` in both directions — a reader that only agrees with its own writer proves
nothing.

CI runs all three as separate jobs (`engine`, `interop`, `browser`), and fails if
the tests badge or the pending page has drifted from its source.

## Where the code came from

- **`vendor/export-kit.js`** — [export-kit](https://github.com/drsamonline/export-kit) 2.0.0,
  unchanged. Its `zipCompressed()` writes method 8 and keeps whichever of stored
  and deflated is smaller; its CRC-32 table is the one the ZIP writer needs.
- **The engine's habits** — from [ziptastic](https://github.com/drsamonline/ziptastic):
  detection by magic rather than name, a digest carried with the data, and naming
  the formats it cannot read. No ziptastic code is in this repository; its codecs
  are C and belong in its own binary.
- **`archive.js`, `app.js`, the CSS and the page** — written for SMLZ.
- **The badges and the fleet nav** — the CHCE family convention, copied from the
  fleet's own pages so the seven members read as one project.

Full attribution: [NOTICE](NOTICE).

## Support

| | |
|---|---|
| UPI (India) | `drsohilboi@ybl` |
| GitHub Sponsors | [github.com/sponsors/drsamonline](https://github.com/sponsors/drsamonline) |
| Ko-fi | [ko-fi.com/matneo](https://ko-fi.com/matneo) |
| PayPal | [paypal.me/drsohilmomin](https://paypal.me/drsohilmomin?locale.x=en_GB&country.x=IN) |
| Books | [Amazon author page](https://www.amazon.com/stores/author/B08ZT331LY/allbooks) |
| Everything else | [drsamonline.github.io](https://drsamonline.github.io/) |

## Licence

PolyForm Noncommercial 1.0.0 — see [LICENSE](LICENSE). `vendor/export-kit.js` is
under the same licence, by the same author.

## Tests

```
node test-node.js
50 passed, 0 failed
```

The line above is the suite's own output, not a sentence: `tools/check_docs.py` refuses a count written
into prose, and a fenced block is a transcript of a command. The fleet's `claims` check reads this line.
