# PROJECT_OVERVIEW

Where smlz sits in the CHCE fleet, what it may do, and what it must never do.

## The one sentence

SMLZ is the fleet's browser front door: it packs and unpacks the ordinary archive
formats in a tab, with no install, no server and no network — and it says which
CHCE formats it cannot read and where to take them.

## The boundary

| | |
|---|---|
| **Is** | a static page — ZIP and TAR read/write, TAR.GZ, GZIP and DEFLATE, detection by magic bytes, CRC-32 verification, SHA-256 manifest |
| **Is not** | a codec, an engine, an orchestrator, a file workbench, a text canonicaliser, or a rule set |
| **Uses** | the platform's `CompressionStream` / `DecompressionStream` and `crypto.subtle`; `vendor/export-kit.js` for ZIP writing and CRC-32 |
| **Never** | links GPL/LGPL code, spawns a process, fetches anything at run time, decodes CHCE, or guesses at a format it does not know |
| **Deploys** | GitHub Pages only — branch `main`, folder `/`. No Netlify, no Vercel, no deploy workflow, no build step |

## Why the boundary is drawn here

ziptastic buys its ratio with codecs — rANS, BWT, PPMd, LZMA2 — and they are C,
linked into one binary. A browser cannot link that, and shipping a weaker
JavaScript imitation of it would put a second, worse answer to the same question
into the fleet. So smlz does the opposite job: it handles the wrappers people
actually meet (ZIP, TAR, GZIP) properly, on the platform's own codec, and hands
anything stronger to the member that has it.

The direction matters too. Someone holding `assets.dr` does not need a browser app
to open it; someone holding a ZIP of PNGs wants to look inside it without
installing anything. smlz is for the second person.

### Who reads what

A format smlz cannot read is not a dead end: the refusal names the member that
reads it, and links there.

| Format | Read by | How |
|---|---|---|
| ZIP, TAR, TAR.GZ, GZIP, DEFLATE | **smlz** | the platform's own codec, no binary |
| `.dr` (CHCE) | **ziptastic**, and **a2z** in a browser | the engine's own format; ziptastic v1.5.0 compiles to WebAssembly and a2z vendors that build, fetching it only when asked — a decoded `.dr` is verified block by block |
| `.tar.xz`, `.tar.bz2`, `.tar.zst` | **kosh** | extracts them with Python's own decoders |
| 7z, RAR, CAB, XAR, cpio, LZH, ISO | **kosh** inspects; the upstream tool extracts | 7-Zip, unrar and friends do the decoding |
| bare `.xz`, `.bz2`, `.zst`, `.lz4`, LZMA | the upstream program | `xz`, `bzip2`, `zstd`, `lz4` |

ziptastic is not a 7z or XZ reader: it compresses to `.dr` and decompresses `.dr`.
Saying otherwise in a refusal message would be a lie a reader could act on, and the
first draft of this table did exactly that — corrected in 1.34.1.

### Why there is no WebAssembly here

ziptastic's WebAssembly build — shipped in v1.5.0 — is the right place for codecs,
and it is the wrong place to put them twice. A `.wasm` file in smlz would mean a binary in a page whose
promise is that it is one readable file, a shell budget that no longer fits, and a
second, slower answer to a question ziptastic already answers. When that build
lands, the browser front door for it is **a2z**, which is the member that hosts
codecs; smlz keeps its job — the wrappers people actually meet, on the platform's
own codec, with nothing to download.

## The three habits it shares with ziptastic

1. **Identify by content, never by name.** `detect()` reads magic bytes: ZIP, TAR
   (`ustar` at 257), GZIP, and the CHCE `CHCE` magic. A `.zip` that is really a
   gzip stream opens as gzip; a renamed `.dr` is still recognised as CHCE.
2. **Carry a digest.** Every ZIP entry's CRC-32 is checked on the way out; a
   mismatch aborts that entry. What is unpacked can be described by a SHA-256
   manifest, and that manifest travels inside the unpacked ZIP by default.
3. **Say when it cannot.** Unsupported containers (7Z, RAR, XZ, Zstandard, bzip2,
   CHCE) are named with the reason and, where one exists, the tool that can.

## Invariants that must not be broken

- **No network at run time.** Not a font, not a badge, not a script. The page is
  tested for it: `browser-test.js` fails if any `script` or `link` points off the
  page's own origin.
- **No file leaves the tab.** There is no upload path in the code.
- **Containment.** Unpacked paths are sanitised; `..`, drive prefixes and control
  characters cannot escape the folder the files are saved into.
- **Ceilings.** 100 MB per file, 300 MB per selection, 250 MB unpacked.
- **Honest copy.** The page does not promise a format it cannot open, and the
  README does not promise a ratio it has not measured.

## Where the rest of the fleet is

- [HCS](https://github.com/drsamonline/HCS) — the vendored sources
- [ziptastic](https://github.com/drsamonline/ziptastic) — the engine, `.dr`
- [heavenzip](https://github.com/drsamonline/heavenzip) — the orchestrator, `.hzpkg`
- [kosh](https://github.com/drsamonline/kosh) — the file workbench
- [lexora](https://github.com/drsamonline/lexora) — the text canonicaliser
- [compfactory](https://github.com/drsamonline/compfactory) — the rules
- [a2z](https://github.com/drsamonline/a2z) — the CHCE reader: it opens the `.dr` this page hands on
- [export-kit](https://github.com/drsamonline/export-kit) — the ZIP writer this repository vendors
