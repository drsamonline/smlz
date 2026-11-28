# FINDINGS — what smlz measures, and what it does not

Every number here comes from `node tools/bench.js`, which builds its own corpus
so the run can be repeated on any machine. The sizes will match; the times will
not, and they are printed as one run rather than as a benchmark.

## The table

<!-- bench:start -->
| file | original | ZIP deflate | ZIP store | TAR | TAR.GZ | GZIP |
|---|---|---|---|---|---|---|
| prose 2 MB | 2048 KB | 15.5% (87 ms) | 100.0% | 100.1% | 15.5% (71 ms) | 15.5% |
| csv 1 MB | 383 KB | 24.4% (22 ms) | 100.0% | 100.5% | 24.4% (22 ms) | 24.3% |
| json 1 MB | 1024 KB | 11.2% (29 ms) | 100.0% | 100.2% | 11.2% (30 ms) | 11.2% |
| random 1 MB | 1024 KB | 100.0% (94 ms) | 100.0% | 100.1% | 100.0% (85 ms) | 100.0% |
| gzip of noise 1 MB | 1024 KB | 100.0% (90 ms) | 100.0% | 100.2% | 100.0% (85 ms) | 100.0% |

Measured 2026-11-28 on Node 20.20.2 / linux-x64. Sizes are the share of the original; times are one run, not a benchmark.
<!-- bench:end -->

## How to read it

| Column | What it is |
|---|---|
| ZIP deflate | `Export.zipCompressed` — method 8, the platform's deflate, per entry |
| ZIP store | method 0, no compression: the honest floor, and it is 100% |
| TAR | uncompressed ustar, plus 512-byte headers: slightly over 100% |
| TAR.GZ | the same TAR through GZIP |
| GZIP | one file as a stream, with its name in the header |

## What the numbers say

| Observation | Why it matters |
|---|---|
| Text compresses to 11–24% of its size; noise and already-compressed data to 100.0% | the app is not magic, and it does not pretend to be: it warns before packing a `.png`, `.zip` or `.gz` |
| ZIP deflate and GZIP land within a rounding of each other | both are the platform's deflate; the container costs a header, not a ratio |
| TAR is always slightly larger than the original | headers and 512-byte padding; TAR is a container, not a compressor |
| Every ratio is zlib-level | `CompressionStream` is a fixed effort with no level control, which is why the app has no level selector |

## What this is not

| | |
|---|---|
| Not a claim about ziptastic | ziptastic measures 20–36% smaller than `xz -9` on the formats it recognises. Those are its numbers, published in its own `docs/FINDINGS.md`, and this app does not reproduce them because it ships none of its codecs |
| Not a speed benchmark | one run per cell on a shared machine; use `node tools/bench.js` and time it yourself |
| Not a corpus of real files | generated prose, CSV, JSON and noise — deterministic, so a change in the engine shows up as a change in a cell rather than as noise |

## Reproducing it

```bash
node tools/bench.js           # print the table
node tools/bench.js --write   # rewrite the block above
```
