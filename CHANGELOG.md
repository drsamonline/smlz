# Changelog

Every release, what it changed, and what it cost. Newest first.

### Fixed (1.5.0)

- Three browser checks failed intermittently, each for a different reason and all
  of them the same reason: a finished job left work behind. A completion from a
  superseded run could still draw, and a 1.6-second timer rebuilt every row after
  the work ended, detaching whatever the reader had started clicking. Every job now
  carries a token, a superseded one returns early, and the timer only resets the
  button label. Three consecutive runs are clean.

## 1.34.4 — 2026-11-30

A snapshot that can be read cold.

### Added

- **`docs/STATE.md`** — the repository's state in one page, written for someone with
  no memory of how it got here: where it is, what it does and what is asserted, the
  counts and the command that produces each, what is left, the five decisions the
  owner has not taken, how to resume, the three rules this repository is built on,
  and the last five faults with the gate that now catches each.
- It is checked like the other documents: `check_docs.py` resolves every file it
  names, and `check_status.py` compares its counts against `docs/counts.json`.

## 1.34.3 — 2026-11-30

The page was already out of date, because the thing it described had shipped.

### Fixed

- **`docs/FLEET.md` said ziptastic's WebAssembly build was still to land.** It
  shipped in ziptastic 1.5.0 — `wasm32` with a C ABI over buffers — and a2z vendored
  it as phase-8: 2.1 MB of wasm and 58 KB of glue, fetched only when someone asks to
  decode a `.dr`, with every block verified against the engine's own SHA-256.
- The page and this repository's overview say that now, and the review line names
  the versions it was checked against.

### Worth saying

Documentation written from the fleet's shape rather than from the members' current
state is wrong within hours, and was wrong twice here: the handoff table in 1.34.0
and the "still to land" line in 1.34.2. Both came from reading intent instead of
reading the changelog.

## 1.34.2 — 2026-11-30

The fleet's boundaries, written down once.

### Added

- **`compfactory/docs/FLEET.md`** — the canonical page for the eight members: what
  each one is, which formats each reads, the handoff protocol, and the browser rule
  that puts codecs in a2z and keeps smlz binary-free.
- **Each member now says what arrives from smlz**: ziptastic and a2z in their
  overviews, kosh with the `.tar.xz`/`.tar.bz2`/`.tar.zst` and inspection routes, HCS
  and heavenzip in their family sections, lexora in its README, and the hub's CHCE
  section points at the page.
- The canonical page states the 1.34.0 correction plainly, so the next person to
  write a handoff table starts from the members' READMEs rather than from the
  fleet's shape.

## 1.34.1 — 2026-11-30

The handoffs in 1.34.0 named the wrong tools, and this corrects them.

### Fixed

- **1.34.0 said ziptastic reads 7z, XZ, Zstandard, bzip2, LZ4 and bare LZMA.** It
  does not: ziptastic compresses to `.dr` and decompresses `.dr`, and nothing else.
  Every reason is corrected:

| Format | Says now |
|---|---|
| `.dr` | ziptastic decodes it; a2z decodes it in a browser through ziptastic's WebAssembly build |
| `.tar.xz`, `.tar.bz2`, `.tar.zst` | kosh extracts it |
| bare `.xz`, `.bz2`, `.zst`, `.lz4`, LZMA | the upstream program reads it, and is named |
| 7z, RAR | the upstream tool extracts it; kosh inspects or lists |

### Added

- A test that a refusal **names the tool that actually does the job**, so a
  plausible sibling can no longer stand in for a real one.

### Why it happened

I wrote the handoff table from the fleet's shape rather than from each member's
README. The shape said "ziptastic is the engine, so it reads the strong formats";
the README says it reads `.dr`. A refusal that sends a reader to a tool that cannot
open their file is worse than one that says "not here".

## 1.34.0 — 2026-11-30

Every refusal now says who can read the file.

### Added

- **A handoff on every format smlz cannot read.** 7z, XZ, Zstandard, bzip2, LZ4,
  bare LZMA and ziptastic's `.dr` point at **ziptastic**; CAB, XAR, cpio, LZH, ISO
  and RAR point at **kosh**. The message says which, and the link says
  "Open ziptastic" or "Open kosh" rather than always the former.
- **Two more signatures**: LZ4 frame and bare LZMA, both common in the wild.

### Fixed

- **The handoff never reached the reader.** The per-file refusal built a new
  `Error(source.name + ": " + reason)` and dropped the `tool` and `toolLabel` the
  engine had put on the original — so every format refusal since the feature was
  written showed the reason and no link. The fields are carried across now, and two
  browser checks hold them.

### Decided

The three WASM enhancements are answered rather than pending: **no WebAssembly in
smlz**. A `.wasm` file would put a binary in a page whose promise is that it is one
readable file, break the shell budget, and put a second, slower answer to a
question ziptastic already answers. ziptastic's build is where codecs belong; a2z
is the browser front door for them. smlz detects, refuses in words, and hands off.

## 1.33.1 — 2026-11-30

A count that depended on the machine.

### Fixed

- **The fuzz's total varied between machines.** It truncated the file every 16
  bytes, so the number of mutants followed the *length of a gzip stream* — which
  depends on the zlib build. CI judged 1,772 where this laptop judged 1,773, and
  last release's count gate failed on a difference that meant nothing.
- Truncation is now 24 fixed fractions of each file, so the total is **1,614** on
  any machine. A gate that fails for a reason nobody can act on is worse than no
  gate, and this one was mine.

## 1.33.0 — 2026-11-30

The coverage floor reaches the second file.

### Changed

- **The coverage floor is per file and covers `lib.js` as well as `archive.js`**:
  88% of lines, 90% of functions, 65% of branches, each file on its own. Before, a
  global floor let one file carry the other, and `lib.js` had no floor at all.
- Measured today: `archive.js` 90.2 / 94.3 / 84.0, `lib.js` 100 / 100 / 67.6.

### Added

- Two `lib.js` cases while raising its branch coverage: entries of equal size in
  both sort orders, and a sample of a file with no bytes.

### Not covered, and said so

`strings.js` is exercised by the translation test but cannot be attributed: the test
loads it through `new Function`, so the coverage tool never sees the file. Its
correctness is held by the key comparison instead.

## 1.32.0 — 2026-11-30

The translations, checked against the page.

### Added

- **A test that the three languages carry the same keys**, that none of them is
  empty, and that every `data-i18n` in every page names a string that exists. A
  misspelt key shows the raw key to the reader; a missing one falls back to English
  silently, which is the harder failure to notice.

### Fixed

- **`index.html` asked for `data-i18n="DEFLATE wrapper"`, a key that did not
  exist.** The label stayed English in Hindi and Gujarati. The key is in all three
  languages now: डीफ्लेट रैपर, ડીફ્લેટ રેપર.

## 1.31.0 — 2026-11-30

The last number that could drift: the counts on the status page.

### Added

- **Each suite records its own count** in `docs/counts.json`, and a run fails when
  the file disagrees with it: "counts: docs/counts.json says test-node = 48, this
  run has 49 — run with --write-count and commit the file".
- **`check_status.py` compares `docs/STATUS.md` against that file**, so the page
  cannot quote a number from twenty releases ago. The chain is: a suite knows its
  own count, the file records it, the page is checked against the file.

### Why

Three places quote a test count: the badge, the status page and this changelog. The
badge was made derived and checked in 1.6.0; the status page was not, and it is the
page a reader opens first. Now the only place a count can be wrong is prose that no
gate reads — and `check_docs.py` fails the build on that.

## 1.30.1 — 2026-11-30

A rebase moved the commit; the tag stayed behind.

### Fixed

- **The `v1.30.0` tag pointed at a commit no longer reachable from `main`** after a
  rebase onto a remote commit. CI's release gate read the newest *reachable* tag,
  found `v1.29.1`, and failed — correctly. The tag was deleted, re-pointed at the
  rebased commit, the release recreated, and this patch release exists because the
  gate cannot be told to ignore its own history.

### Worth saying

Rebase, then re-tag, then push — in that order. `git describe --tags` only sees tags
it can reach, which is exactly the right strictness for a release gate and exactly
the wrong thing to forget after rewriting a commit.

## 1.30.0 — 2026-11-30

The security policy against the code that has to keep it.

### Added

- **`SECURITY.md` is checked**, not just read: its three size ceilings must be the
  constants `app.js` enforces (100 MB per file, 300 MB per selection, 250 MB
  unpacked), and the two defences it names — path containment and the CRC check —
  must have a test behind them. A policy that describes defences nobody tests is a
  wish.

### Found

The policy was right, which is the point of checking: the ceilings matched the code
on the first run, and both defences had a test. The gate is there for the day
somebody raises a limit in a hurry and forgets the paragraph that promised it.

## 1.29.1 — 2026-11-30

The same mistake twice in two turns, and the same gate catching it.

### Fixed

- **1.29.0 shipped the checker without its last fix.** I patched
  `check_privacy.py` to read a page's inline scripts instead of its prose, ran it,
  then committed without staging the patch — so CI ran the old file and failed on
  the ledger page quoting the word `localStorage`.

### What changed in how I do this

Stage, then read back what is staged, then commit. Twice now a fix has been written
and not committed, and twice the gate has said so within minutes; that is the gates
working, and it is also me being careless with the order.

## 1.29.0 — 2026-11-30

The privacy policy against the code that has to keep it.

### Added

- **`tools/check_privacy.py`**: no `fetch`, `XMLHttpRequest`, `WebSocket`,
  `EventSource` or `sendBeacon` outside the service worker; no absolute URL in any
  of them; no cookies, `sessionStorage` or IndexedDB anywhere; and every
  `localStorage` key the code writes must be named in `PRIVACY.md`. It also checks
  that `SECURITY.md` still says where to report a vulnerability.
- In CI and in `tools/audit.sh`.

### Fixed

- **`PRIVACY.md` said "one preference: the theme".** The code stores three — the
  theme, the language, and the last archive format — and the policy now names all
  three keys, what each holds and why, and how to clear them.

## 1.28.0 — 2026-11-30

The measurement document, and a hole in the gate that guards it.

### Added

- **`docs/FINDINGS.md` is checked** like the other documents: the files it names
  must exist, and the command it quotes must name a real script. It is exempt from
  the no-counts rule, because numbers are its subject — the ratio gate checks those.
- **The ratio gate compares row counts.** A corpus entry added without re-running
  `--write` used to leave the table short while every committed row stayed within
  tolerance: the gate would pass on a table that no longer described the corpus. It
  now says "the table has 5 row(s), the corpus has 6 — run --write".

### Fixed in the checker

`.zip`, `.png` and `.gz` were read as file names — an extension being talked about
is not a file being named.

## 1.27.1 — 2026-11-30

The gate caught my own slip, within the hour.

### Fixed

- **1.27.0 shipped a stale `pending.html`.** I staged the tree and then regenerated
  the page, so the commit carried the previous version. CI's
  `build_pending.py --check` failed on the first run. The page is rebuilt and
  committed here.

### Worth saying

The order matters: regenerate, then stage. Three gates exist for exactly this
class of mistake — the page check, the ledger check and the status check — and one
of them worked.

## 1.27.0 — 2026-11-30

The README, checked like the rest — and the numbers it was getting wrong.

### Fixed

- **The README said "46 checks" for the engine and "8 checks" for the browser.**
  The real counts are 48 and 38: the numbers had drifted for twenty releases,
  because nothing read them.

### Added

- **`README.md` is now checked** by `tools/check_docs.py`: every file it names must
  exist, every command must name a real script, and it may not state a test count
  at all — a number written into prose drifts the moment a test is added. The badge
  is derived from a run; `docs/STATUS.md` carries the rest.
- **The convention, written down**: a path in backticks is a claim and must exist;
  an example of a path that *must not* exist goes in plain quotes. The README's
  traversal example follows it.

### Found in the checker

`COMMAND` matched across a fenced code block, reading four lines of the README as
one command. It is anchored to a single line now.

## 1.26.0 — 2026-11-30

The prose documents, checked like the rest.

### Added

- **`tools/check_docs.py`**: `PROJECT_OVERVIEW.md` and `AGENT_PROMPT.md` may only
  name files that exist, and only run commands that name real scripts; the
  overview must name every member of `tools/fleet.txt`; and the page's fleet nav
  must agree with that file in both directions — a nav that links a member the
  list has lost, or a member the nav has not caught up with, fails.
- **`tools/docrefs.py`**: what counts as a claim — a path, a command, a fleet
  member — written once for the checkers that read prose.

### Fixed

- **`AGENT_PROMPT.md` still pointed at `docs/pending.html`, twice**, after that
  page moved to the root eleven releases ago. Both references are corrected.

### Rule worth stating

Every fleet member must appear in the *overview*; the agent notes only have to
name files correctly. Requiring all eight names in both would be a rule about
prose, not about truth.

## 1.25.0 — 2026-11-29

The changelog, audited the same way as the ledger.

### Added

- **`tools/check_changelog.py`**: every documented version must have a tag, every
  tag must have notes, the sections must be newest first, and the top section must
  be `VERSION`. In CI and in `tools/audit.sh`.
- Versions before 1.13.0 shipped without tags. That is a fact about this
  repository, so the checker states it once as a note and requires tags only from
  1.13.0 on — an exception written down, not an exception hidden.

### Fixed

- **1.13.1 and 1.13.2 were documented and never tagged.** Both were tagged after
  the fact at the commits that shipped them, with notes that say so and releases
  marked not-latest. The history and the notes agree now.

### Found in the checker itself

`## 1.0.0-fleet` was being read as a second `1.0.0` section: the pattern matched a
version followed by a hyphen. It now requires whitespace or end of line after the
version.

## 1.24.1 — 2026-11-29

The new checker found the ledger lying, on its first run in CI.

### Fixed

- Two rows pointed at commits that only a local clone could resolve. A rebase in
  the first week rewrote them out of `main`, so `a7314b4` and `5b4ef29` were
  reachable here and nowhere else — a claim no reader could check. S01 names the
  root commit now; S18 names the workflow and job instead of a run on a lost hash.
- Verified by cloning the repository fresh and running the checker there.

## 1.24.0 — 2026-11-29

The ledger, audited.

### Added

- **`tools/check_ledger.py`** reads the Evidence column of every shipped row and
  resolves it: a commit hash must exist in this repository, a file path must
  exist, a command must name a real script, a quoted test name must appear in one
  of the test files. It runs in CI, and in `tools/audit.sh`.
- The contract is stated in the ledger's own header: put the checkable claim in
  the Evidence column, because only Evidence is checked.

### Found

The checker needed five fixes before it was right, and every one was mine: a
`lstrip("./")` that ate the leading dot of `.github/`, a run id read as a commit,
an `npx` package name read as a file, a URL path read as a path on disk, and a bare
file name it could not find without searching the tree. It passes on the real
ledger now, and fails on two planted claims.

### What it does not do

It does not check the *numbers* in historical rows — "20/20 node test-node.js" was
true then and is not the count today. It checks that claims are resolvable, not
that they are current; the current counts live in STATUS.md and in CI.

## 1.23.0 — 2026-11-29

A deploy, proven rather than assumed.

### Added

- **A second version reaches a returning reader.** The test copies the site to a
  temporary directory, serves it, loads it so the worker caches version one, then
  ships a new page, a new script and a new cache name into the copy — which is what
  a release is. It then asserts that the returning reader gets the new page, that
  the new cache holds the new script, and that the old cache has been deleted.
- It was proven by removing the `caches.delete` call in a copy of the repository,
  which makes it fail — so the check can fail, which is the only thing that makes
  it worth having.

### Found

The first run failed, and the failure was in the test: it checked the cache list
after `install` had created the new cache but before `activate` had removed the old
one. It waits for both now. The page was right; the check was racing it.

## 1.22.0 — 2026-11-29

Time, the axis every other gate could not see.

### Added

- **`tools/perf.js`** measures three things and prints them as a table: cold start,
  cold start with the CPU throttled to a quarter, and opening a 5,000-entry
  archive. Medians of three runs.
- **A `Performance` workflow** runs it weekly and on any change to the page or the
  engine, so a change that makes the page ten times slower fails a build.

### Deliberately not a ratchet

Time on a shared runner is noisy: the same commit measured 1.2 s and 6 s in
consecutive runs here. So the ceilings are three to five times what a laptop
measures — 8 s, 25 s, 15 s — and they exist to catch a disaster, not to police a
hundred milliseconds. The numbers are printed every run, so drift is visible in
the log before a reader feels it. A tight time gate would have failed CI for no
reason, and a gate that cries wolf gets switched off.

### Also

A structural bound beside the row cap: for 5,000 entries the list may not build
more than 6,000 nodes. The row count alone could be preserved while the work moved
somewhere else.

## 1.21.0 — 2026-11-29

Concurrency and what is left behind.

### Added

- **A second job waits its turn.** A drop during a run is announced ("still
  working"), does not join the running job, and the app is usable afterwards.
  Tested with a 40 MB file so the window is real rather than theoretical.
- **Blob URLs are handed back.** Five image previews create five object URLs and
  revoke five. The check refuses to pass vacuously — it asserts that five were
  created — and it was proven by removing the `revokeObjectURL` call in a copy of
  the repository, which makes it fail.
- **Ten unpack runs leave nothing behind**: the row count does not grow, no second
  "showing" note appears, and no message is left over from an earlier run.

### Worth saying

The first version of the blob check previewed *text*, which creates no object URL
at all — it would have passed whatever the code did. It previews an image now, and
says so if it ever stops creating URLs.

## 1.20.0 — 2026-11-29

The fuzz reaches the parts it was skipping.

### Added

- **Encrypted archives are fuzzed with the password supplied.** Without it every
  mutant would be refused at the first gate and the AES and ZipCrypto code would
  never run. 340 mutations of the AES-256 and ZipCrypto fixtures now exercise the
  password verifier, the HMAC and the decrypted payload — and a flipped salt, a
  flipped verifier byte and a flipped payload byte each refuse with their own
  message rather than a generic one.
- **Verify mode is fuzzed too.** Ten damaged manifests — not JSON, wrong tool, no
  entries, entries not a list, a null path, a 5,000-character path, an empty
  string, an array — must each be refused in words or produce a real verdict.

### Total

1,614 mutants judged, 0 problems.

## 1.19.0 — 2026-11-29

The readers, fed damaged archives.

### Added

- **`test-fuzz.js`** mutates six formats — ZIP deflate and store, TAR, TAR.GZ,
  GZIP, DEFLATE — three ways: truncated at every 16-byte boundary, one flipped
  bit at 120 positions, one zeroed word at 60. Each of the 1,423 mutants must do
  one of exactly two things: refuse with an `Error` that has a message, or return
  data it can stand behind. A hang fails. A crash without a message fails.
- It is in `tools/audit.sh` and in CI, and takes twelve seconds.

### Fixed

- **An entry whose inflated length disagreed with the directory was returned
  anyway.** A mutation that edits the size field and not the stream gave a
  payload of 260 bytes labelled 2308 — and the CRC check passed, because a CRC can
  be right about the wrong length. The length is compared before the CRC now.
- **A ZIP entry with no name at all opened as a row with an empty name.** The
  directory is damaged when that happens; it says so.

## 1.18.0 — 2026-11-29

The writers, fuzzed rather than sampled.

### Added

- **`test-roundtrip.js`** — every writer against its reader, over generated bytes
  rather than named cases: sizes on block boundaries (0, 1, 511, 512, 513, 1023,
  1024, 1025, 4096), four content kinds (random, all zero, all 256 values, text),
  names with unicode, spaces, a trailing dot and 200 characters, archives of one
  and of fifty entries, five megabytes in one go. Each is written, read back and
  compared byte for byte. The generator is seeded, so a failure reproduces.
- It is in `tools/audit.sh` and in CI, so the writers are now checked on every
  push rather than when someone thinks of a case.

### Fixed

- **The TAR writer would write an absolute path, a drive letter or a `..`
  segment.** The page sanitises names before they reach it, so nothing shipped was
  affected — but a writer that emits `/etc/passwd` is a foot-gun for whoever
  unpacks it with another tool, which will not sanitise. It refuses now, and says
  what to do instead.

### Confirmed

The eight properties I expected to fail did not: duplicate names keep both entries
and both payloads, a TAR name is exact at every ustar boundary, a one-block entry
round-trips, and a flipped payload byte is caught by the self-check.

## 1.17.0 — 2026-11-29

The corners that were left: a cache that could pin an old version, a list that
could lock the tab, and a page that printed as an interface.

### Fixed

- **The service worker could pin the app at an old version.** The cache name was
  `smlz-v1` and never changed, and the worker served cache-first — so a deploy
  would not reach a reader who had visited before. The name carries the version
  now, pages are fetched network-first with the cache as fallback, and
  `tools/check_release.py` fails when the cache name drifts from `VERSION`.
- **A ZIP with a hundred thousand entries would build a hundred thousand rows**
  and lock the tab. The list draws at most 500 and says how many there are; every
  entry is still unpacked, and the filter and sort bring the rest into reach.

### Added

- **A print stylesheet.** Printing the page used to print the header, the hero,
  the dropzone and the buttons. Now it prints the list: the chrome is hidden, rows
  are not split across sheets, and the margins are set for paper.
- A test with a real 5,000-entry archive, and a test that emulates print media.

## 1.16.1 — 2026-11-29

The 404 page had no icon either, and the check could not see why.

### Fixed

- `404.html` declared no icon, so the browser asked for `/favicon.ico` and the
  console-error check failed on it. The page has the icon now.
- The check looked for `favicon.ico` in the console message's *text*, but Chrome
  puts the URL in `message.location()`. It now looks in both, and prints the URL
  with any other error so the next one names its resource.

## 1.16.0 — 2026-11-29

An hour of driving the app into corners, and what came back.

### Fixed

- **An empty file was described as "not a format SMLZ can unpack".** It is empty;
  the message now says so.
- **The ziptastic hint fired on any sentence mentioning CHCE** — including the one
  for a plain text file, which was told to go and find ziptastic. The rule now
  matches a real CHCE refusal only.

### Added

- **A traversal check with an archive python wrote**: `../../escape.txt` and
  `ok/../inside.txt` are listed as `escape.txt` and `ok/inside.txt`. Our own
  writer never produces those names, so the fixture has to come from elsewhere.

### Confirmed by the same pass

A 0-byte file compresses and unpacks cleanly; the estimate says "about 0 B — no
gain expected" rather than dividing by zero; pasting text (rather than a file)
does nothing; a 200-character entry name is listed and truncated only by CSS; a
verify with no manifest says so in a sentence.

## 1.15.1 — 2026-11-29

The pending page had no icon, and CI noticed before a reader did.

### Fixed

- `pending.html` declared no icon, so the browser asked for `/favicon.ico` and the
  new console-error check failed on a 404 that was nobody's fault. The page has
  the icon now, and the check ignores a `favicon.ico` 404 in any case, because a
  browser may ask for it whatever the page declares.

## 1.15.0 — 2026-11-29

Accessibility, extended to the pages that are not the app, and to the readers who
replace the palette.

### Added

- **The audit covers `pending.html` and `404.html`** — the ledger page is the one
  people read, and a 404 is a page someone lands on. Both pass; a console error on
  either now fails the suite.
- **Forced-colours support.** Windows High Contrast and its equivalents replace
  author colours with the reader's own. Anything whose shape came from a
  background now has a border, and the primary button, the tabs and the progress
  fills use `Highlight` / `HighlightText` so they stay buttons.
- **A forced-colours check**, emulated through CDP because puppeteer has no
  `emulateMediaFeatures` for it: the dropzone must keep a border, the primary
  button must not match the page, and the contrast audit must still pass.

### Fixed

- The contrast audit skipped translucent backgrounds, so a half-transparent
  button was compared with the page behind it and reported as white-on-white. It
  now composites every layer. The page was right; the audit was wrong.

## 1.14.0 — 2026-11-29

The page is checked for the readers who do not use a mouse.

### Added

- **An accessibility audit inside the browser suite** — eight rules, no axe, no
  dependency: `lang`, an accessible name on every button and link, a label on
  every field, `alt` on every image, no skipped heading levels, no duplicate ids,
  and WCAG contrast for every visible piece of text. It runs in three states:
  light, dark, and with a workspace open.

### Fixed

- **Muted text failed contrast.** The audit measured 4.34:1 on the format badges
  and the row tags against the 4.5:1 floor for small text. `--muted` went from
  `#6d7288` to `#646a7e`, which measures 4.68:1 on the lightest surface the app
  uses — and reads better everywhere else too.
- The audit itself had to learn one thing: measuring contrast during the theme
  transition reads a half-faded colour and blames the page. It waits 300 ms.

## 1.13.3 — 2026-11-29

The version in the repository and the version that was released, kept in step.

### Added

- **`tools/check_release.py`**, in CI with tags fetched. It compares `VERSION`
  with the latest tag and fails when they disagree — a `VERSION` no tag points at
  is a release nobody can fetch, and a tag that disagrees with `VERSION` is a
  release whose notes describe something else.
- It failed on its first run, which is the point: `VERSION` said 1.13.2 and the
  last tag was `v1.13.0`. Both 1.13.1 and 1.13.2 had shipped without a tag.

## 1.13.2 — 2026-11-29

One command to check everything.

### Added

- **`tools/audit.sh`** runs every gate in order — engine, interop, badge, pending
  page, status page, licence, links, budget, syntax, browser, ratio — prints one
  verdict, and names what failed. `--fast` skips the browser suite and the bench
  for a run that needs no Chromium.
- Eleven gates, 46 engine checks, 6 interop checks, 28 browser checks: all green
  in one pass, on demand, by anyone.

## 1.13.1 — 2026-11-29

A gate on the two promises the page makes in its first line.

### Added

- **`tools/check_budget.py`**, in CI on every push. It fails when a script,
  stylesheet or icon comes from another origin; when the shell grows past 200 KB
  (it is 192,200 today, 93% of the budget); and when a file the page loads is
  missing from the service worker's cache — a cache that names a missing file
  fails at install, in the dark.
- Both failure modes were planted in a copy of the repository and the gate caught
  them, so the check is known to work rather than assumed to.

## 1.13.0 — 2026-11-29

Small conveniences, and a page that says where this is.

### Added

- **Keyboard shortcuts.** `Ctrl/Cmd+O` opens the picker, `Enter` runs the job,
  `/` jumps to the filter, `Esc` closes the preview and clears the message.
- **Paste a file.** A screenshot on the clipboard goes straight into the selection.
- **The choices are remembered.** Format, ZIP method and DEFLATE wrapper now
  survive a reload, as the theme and the language already did.
- **Progress that says more.** Which file of how many, and how long the job has
  been running, instead of a bare percentage.
- **`docs/STATUS.md`** — one screen for "where is this": version, live URL, what
  it reads and writes, what is verified and by which command, what is blocked.
  `tools/check_status.py` fails the build when it drifts from `VERSION`.

## 1.12.0 — 2026-11-29

Small things, and a gate on the number that sells the app.

### Added

- **Raw or wrapped DEFLATE**, chosen in the page: `.deflate` (zlib) or
  `.raw.deflate`, and the report says which it wrote.
- **The gzip header's own fields** — the name inside the stream, the OS byte and
  whether the writer asked for speed or maximum — are shown with the result.
- **A ratio gate.** `node tools/bench.js --check` recomputes the table in
  `docs/FINDINGS.md` and fails when a row moves by more than three points. It runs
  weekly and on any change to the engine, because a ratio is a product claim and
  nothing else in CI would notice it rotting.

### Changed

- Interop widened: python's ZIP comment and TAR symlink are read by the engine,
  and python reads a unicode entry the engine wrote.

## 1.11.0 — 2026-11-29

Look before you unpack, and write straight to a folder.

### Added

- **Entry preview.** Click a name in the unpack list and the entry opens in place:
  text in a scrollable block, images as images, anything else described as binary.
  The password field is used when the entry is encrypted.
- **Save to folder.** Where the browser has the File System Access API, the chosen
  entries are written straight into a folder — folder structure kept, no ZIP, and
  none of the 250 MB ceiling that comes from holding everything in memory. The
  walk is a separate function, so a test drives it with a mock directory; the
  native picker itself is the one line no headless browser can click, and the
  ledger says so rather than implying a green tick.
- **A CRC disagreement is flagged before anything is extracted.** When an entry's
  local header and its directory record give different CRC-32 values, the row says
  `crc` — cheap proof that one of them was edited, without inflating a byte.

### Changed

- The smoke check runs daily as well as on every push: a host can change without
  a commit.

## 1.10.1 — 2026-11-29

The smoke check earned its place on its first run.

### Fixed

- `/pending.html` was 404 on the live site: the page was generated into `docs/`,
  which is a folder of assets here, not the publishing root. Pages serves this
  repository from `/`, so the page is now `pending.html` at the root — where the
  README, the footer, the nav, the sitemap and the smoke check all already
  pointed. The generator, the link checker, the licence check and the workflow
  path filter moved with it.
- The smoke check failed twice before it passed, and both failures were real.
  First it caught the 404 above. Then it caught itself: Pages builds
  asynchronously, so a file new in this commit is 404 for a minute, and the step
  checked the files once. The whole set is retried now, and only the last attempt
  names what is missing.

## 1.10.0 — 2026-11-29

Live.

### Added

- **The live badge**, now that the site answers.
- **A `Smoke` workflow.** After every push and every Pages build it asks the live
  URL for the thirteen files the app needs and for three markers in the page —
  the title, the engine script, the manifest. A deploy that succeeds and serves
  the wrong thing is a failure this catches.

### Changed

- The `/smlz/` line came out of `tools/known-missing.txt`: the link checker found
  it answering, which is exactly how that file is meant to retire itself.

## 1.9.0 — 2026-11-29

One host, and one less button.

### Removed

- **The "Project ZIP" button.** It fetched the app's own files and zipped them, so
  a reader could take a copy — but the copy is the repository, which is one click
  away and always current. The button and its handler are gone; nothing else used
  them.

### Changed

- Deployment is stated plainly as GitHub Pages and nothing else — no Netlify, no
  Vercel, no deploy workflow, no build step. The README, PROJECT_OVERVIEW and
  AGENT_PROMPT all say so, so a future session does not invent one.

## 1.8.0 — 2026-11-29

Split archives, a library out of the screen, and errors that say what to do.

### Added

- **Split archives.** `x.z01 … x.zip` (Info-ZIP) and `x.001 …` are joined in
  order: the four-byte marker at the head of every volume after the first is
  stripped, and the directory offset — which points into the last volume, not at
  the joined stream — is derived from the record itself. Verified against a real
  `zip -s 64k` set.
- **`lib.js`.** Filtering, sorting, sample offsets, the next step of an error and
  manifest assembly moved out of `app.js` into pure functions, so node tests them
  instead of only a browser. Classic script, not a module: the app is opened over
  `file://`, where an ES module import is refused.
- **A next step on every error.** The message still says what happened; a second
  line says what to do about it.

### Changed

- A drop or a pick while a job is running is announced ("still working") instead
  of being silently discarded.

### Fixed

- The browser suite raced its own downloads: it read files as soon as the name
  appeared, sometimes getting half a file and blaming the app. It now waits for
  the size to settle, and waits for the app to go idle between checks. Five
  consecutive runs are clean.

## 1.7.0 — 2026-11-29

A floor under the engine, and a check that the family still points at itself.

### Added

- **A coverage floor.** `c8` runs the engine suite in CI and fails below 88% of
  lines, 90% of functions and 80% of branches. It measures 90.0 / 94.1 / 84.3
  today, so the floor is a ratchet, not a target.
- **Unix modes** are read from a ZIP's external attributes — a `0755` entry shows
  its mode in the row, and a TAR keeps the mode it is written with.
- **`--fleet`**: every member's nav is fetched, every link in every copy is
  checked, and each nav is checked for `smlz`. `tools/fleet.txt` lists the
  members, so adding one is a line, not a code change.

### Found

- `a2z` has no page yet, so the nav entry that points at it 404s. The fleet list
  records it with a `-` and the check says "no page yet" once instead of failing
  every week.

## 1.6.0 — 2026-11-29

Two languages, two formats improved, and two more checks that keep the repository
honest.

### Added

- **Hindi and Gujarati.** The app's own chrome — tabs, dropzone, options, buttons,
  report labels, the three cards — in 40 strings per language, chosen from a picker
  in the header that remembers the choice and follows the browser's language on a
  first visit. Engine messages and the format reference table stay in English, and
  the ledger says so rather than implying otherwise.
- **GNU long TAR names.** A path that fits neither the 100-byte name field nor the
  155-byte prefix is now written as a `L` member, which python's `tarfile` reads
  back as a 250-character path.
- **ZIP comments** are read and shown with the result.
- `tools/check_licence.py` and a `Licence` workflow: the terms are stated once and
  agree across LICENSE, NOTICE, README and the vendored kit.
- CodeQL, on every push and weekly.

### Fixed

- The partial-selection button built its label by string surgery and produced
  "Download 2 all as ZIP". It now reads "Download as ZIP (2/3)".

## 1.5.0 — 2026-11-29

Installable, editable, and checked.

### Added

- **Installable and offline.** A web manifest, two icons, and a service worker
  that caches the shell — the page opens a second time with the network off, and
  the browser test proves it by pulling the plug and reloading.
- **Rename and reorder before packing.** The name in a row is a button; the two
  arrows move a file up or down. Names are kept on the File, so reordering cannot
  desynchronise them from the data.
- **`tools/check_links.py`** and a weekly `Links` workflow: internal targets are
  checked on every push, every external host once a week. Its first run found two
  real 404s — this site and `a2z`, neither deployed — so `tools/known-missing.txt`
  records a link that is expected to fail, with the reason, and warns instead of
  failing. When Pages is enabled the run says so, and the line comes out.

### Fixed

- `docs/404.html` could never be served: Pages publishes this repository from the
  root, and a 404 page has to sit at the publishing root to be used. It is
  `404.html` now, and the link checker would have caught the dead reference if the
  page had been linked.

## 1.4.0 — 2026-11-29

Three gaps closed, and one question handed to the owner rather than guessed at.

### Added

- **Multi-member GZIP.** `cat a.gz b.gz` is one gzip file with two members; it now
  reads as both, with each boundary proved by the CRC and length in the trailer
  that ends the member before it. A `1f 8b 08` inside compressed data is not a
  boundary, and the check that says so is a test.
- **A size estimate before the work.** 192 KB sampled across each file, deflated
  and scaled; text comes out near its real ratio, and an archive of PNGs is told
  "no gain expected".
- **Folder drag-and-drop.** A dropped directory is walked, and every file takes
  its relative path as its name inside the archive.

### Fixed

- The directory walk re-entered itself when a reader called back synchronously,
  which overflowed the stack. It now yields a microtask between batches, and the
  browser test drives it with a synchronous mock so the guard stays tested.

### Deferred, with the reason recorded

- ZIP64 writing. The fleet has one ZIP writer and it is export-kit; a second one
  here would be the divergence this repository exists to avoid. It is now
  decision **D05** in the ledger, not an item quietly started.

## 1.3.0 — 2026-11-29

Encrypted archives, a third mode, and the first measured numbers.

### Added

- **Password ZIP.** AES-256 (WinZip AE-2), AES-192 and AES-128 (AE-1) are
  decrypted in the tab, and so is traditional ZipCrypto. The AES block cipher is
  implemented here — the platform's AES-CTR increments big-endian and WinZip's
  counts little-endian, so it cannot be borrowed — and it is checked against the
  published FIPS-197 vectors.
- **Verify mode.** Drop the `smlz-manifest.json` and the files that came with it;
  every digest is recomputed and compared, and a changed or missing file is named.
- **`tools/bench.js`** and **`docs/FINDINGS.md`**: text compresses to 11–24%,
  noise and already-compressed data to 100.0%, measured on a generated corpus so
  the sizes reproduce anywhere.
- **`docs/assets/og.png`** with og:/twitter: tags on the app and the ledger.
- **`tests/fixtures.js`** — the archives other tools wrote, shared by both suites.

### Changed

- The entry row marks an encrypted entry with `aes-256` or `zipcrypto` instead of
  its raw method number.
- A refusal for an encrypted entry says which entry and asks for the password,
  rather than declaring the format unsupported.

### Fixed

- The app dropped the `encrypted` flag when it built its own entry model, so the
  password field never appeared even though the engine knew the archive was
  encrypted. Caught by the new browser check.

## 1.2.0 — 2026-11-29

The working pass: the engine checks its own output, the entry list became usable,
and three jobs now run in CI instead of one.

### Added

- **Self-check on write.** A written archive is reopened and compared with what
  went into it before the download starts; a mismatch downloads nothing.
- **Per-entry selection.** Unpack a subset, with the button counting what is chosen.
- **Filter, sort and a counter** over the entry list.
- **Folder packing** through `webkitdirectory` — the relative path is kept as the
  entry name, so a tree survives the round trip.
- **Cancel** for a running job: it stops between items and says nothing was written.
- **Per-entry method** in the row (store, deflate, and the rest).
- Six more containers named by magic: CAB, ar, XAR, cpio, LZH, ISO 9660.
- `test-interop.js` — python's `zipfile`/`tarfile`/`gzip` both ways, 5 checks.
- `tools/badges.py` — the tests badge is derived from a real run; CI fails when it
  disagrees.
- `AGENT_PROMPT.md`, `docs/ADR/ADR-0001-licence.md`, `favicon.svg`, `robots.txt`,
  `sitemap.xml`.

### Changed

- ZIP refusals name the method instead of printing its number.
- TAR links, directories and devices are counted and named rather than dropped.
- `open()` always returns a promise. It used to throw synchronously for ZIP and
  reject for everything else, which the new fuzz check caught immediately.
- CI is three jobs: `engine`, `interop`, `browser`.

### Fixed

- The progress bar no longer resets to zero when a job is cancelled.

## 1.1.0 — 2026-11-29

The documentation pass: one ledger, one rendered page, and the links that make
them findable.

### Added

- `PENDING.md` — the ledger: shipped (with the evidence for each row), blocked on
  the owner, queued, and every enhancement proposed, with an effort and a value.
- `docs/pending.html` — the ledger as a page, in the family's shape, with the
  fleet nav. Generated, never hand-edited.
- `tools/build_pending.py` — the renderer, stdlib only. `--check` fails when the
  page and the ledger disagree, so CI refuses a stale page.
- `CHANGELOG.md` — this file.
- Links to the pending page from the app's footer, the fleet nav's "This
  repository" list, and the README.

### Changed

- CI now also runs the pending-page check, so a ledger edit without a re-render
  fails the build rather than shipping a page that lies.

## 1.0.0 — 2026-11-28

The first version: a self-contained archive app, rebuilt on the platform's own
codec.

### Added

- `archive.js` — the engine. Container detection by magic bytes; ZIP read (store
  and deflate, ZIP64 central directory, UTF-8 names) and write; TAR read and
  write (ustar, prefix splitting, GNU long names, PAX); TAR.GZ; GZIP read and a
  writer that stores the original file name in the header; DEFLATE, wrapped or
  raw; CRC-32 per entry; SHA-256 digests.
- CHCE `.dr` recognised by its magic and refused by name, pointing at ziptastic
  and heavenzip.
- Path containment, duplicate numbering, and size ceilings (100 MB per file,
  300 MB per selection, 250 MB unpacked).
- A SHA-256 manifest, downloadable or packed inside the unpacked ZIP.
- `vendor/export-kit.js` 2.0.0 — the fleet's one ZIP writer, vendored unchanged.
- `test-node.js` (20 checks) and `browser-test.js` (8 checks in headless Chrome).
- `README.md`, `LICENSE` (PolyForm Noncommercial 1.0.0), `PRIVACY.md`,
  `SECURITY.md`, `NOTICE`, `PROJECT_OVERVIEW.md`, `VERSION`, `PAGES.json`,
  `.nojekyll`, `.github/FUNDING.yml`, `.github/dependabot.yml`, CI.

### Fixed, from the build this replaced

- `styles.css` was linked and never shipped, so every load 404'd.
- `/theme.css`, `/styles.css` and `/app.js` were absolute paths, which break a
  Pages project site.
- Unpacking flattened the folder structure and lost every path.
- "Download individually" fired every file at once, which browsers block.
- The compression-level selector could not work without JSZip; it is gone rather
  than left lying.

### Removed

- Tailwind CSS, JSZip and the Google Fonts import — three network dependencies in
  an app whose promise is that nothing leaves the device.

## 1.0.0-fleet — 2026-11-28

### Added

- The CHCE fleet nav, the badge set in `docs/assets/`, and `docs/404.html`.
- `smlz` in the fleet nav of HCS, ziptastic, heavenzip, kosh, lexora and
  compfactory, and in `catalogue.json` under `chce`.

### Fixed elsewhere

- kosh's tests badge said 114 while pytest collects 132; redrawn with kosh's own
  `tools/badges.py`.
