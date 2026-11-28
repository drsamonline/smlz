# smlz

**Pack, compress and unpack files in the browser. No upload, no account, no CDN.**

SMLZ reads and writes ZIP and TAR, reads TAR.GZ, GZIP and DEFLATE, and does all of
it in the tab you opened. There is no server, nothing is uploaded, and the page
makes no request after it loads — no fonts, no analytics, no framework from a
CDN. It works from a folder, a USB stick, or GitHub Pages.

Live: **https://drsamonline.github.io/smlz/**

![the app](docs/shot.png)

## What it does

| Format | Pack | Unpack | Notes |
|---|---|---|---|
| ZIP | yes | yes | Deflate or store, per file; folder names and UTF-8 names kept |
| TAR | yes | yes | ustar; long paths split into prefix and name; GNU long names and PAX read |
| TAR.GZ | yes | yes | Unpacks to the files inside, not to one blob |
| GZIP | yes | yes | The stream carries the original name, so `report.csv.gz` comes back as `report.csv` |
| DEFLATE | yes | yes | zlib-wrapped or raw, both read |

It also reports what it cannot do, in words, instead of failing quietly: 7Z, RAR,
XZ, Zstandard, bzip2, password-protected ZIP, and the ziptastic `.dr` (CHCE)
format are named and refused.

## What makes it different from a wrapper around a JS library

- **The container is identified by its magic bytes, not its extension.** A `.zip`
  that is really a gzip stream still opens; a file that is not an archive at all
  is refused before anything is half-read.
- **Every entry is checked.** The CRC-32 in each ZIP entry is verified as it comes
  out, and a mismatch is an error, not a warning. A SHA-256 manifest of what was
  unpacked can be downloaded, or travels inside the unpacked ZIP.
- **Unpacked paths are contained.** `../../etc/passwd` becomes `etc/passwd`; a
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
- **Not a replacement for [ziptastic](https://github.com/drsamonline/ziptastic).**
  That is the native engine, and it compresses 20–36% smaller than `xz -9` on the
  formats it recognises. SMLZ is the browser front door; it recognises a CHCE
  stream and says where to take it.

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
app.js                the screen: state, rendering, downloads
vendor/export-kit.js  the ZIP writer and CRC-32 from drsamonline/export-kit
test-node.js          headless tests for the engine (node test-node.js)
browser-test.js       end-to-end tests in headless Chrome (node browser-test.js)
```

## Tests

```bash
node test-node.js        # 20 checks, no dependencies
node browser-test.js     # 8 checks, needs puppeteer-core and a Chromium
```

`test-node.js` covers the parts that can silently corrupt a file: byte-for-byte
round trips, a ZIP written by Python's `zipfile` (so the reader is not just
agreeing with our own writer), truncated and damaged archives that must be
refused, the gzip name header, path containment, and the digest.

`browser-test.js` drives the real page: it packs files, catches the download,
opens it with the engine, unpacks it again, and checks the manifest. It also
fails if the page ever reaches outside itself for a script or stylesheet.

## Where the code came from

- **`vendor/export-kit.js`** — [export-kit](https://github.com/drsamonline/export-kit) 2.0.0,
  unchanged. Its `zipCompressed()` writes method 8 and keeps whichever of stored
  and deflated is smaller; its CRC-32 table is the one the ZIP writer needs. The
  app calls it rather than carrying a second copy of that code.
- **The engine's habits** — from [ziptastic](https://github.com/drsamonline/ziptastic):
  detection by magic rather than name, a digest carried with the data, and
  naming the formats it cannot read. No ziptastic code is in this repository; its
  codecs are C and belong in its own binary.
- **`archive.js`, `app.js`, the CSS and the page** — written for SMLZ.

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
