/* test-fuzz.js — mutated archives must never hang, and must never lie.
 *
 *   node test-fuzz.js
 *
 * The engine's readers are the attack surface: a file from anywhere, in a format
 * that promises nothing about its own integrity. So each reader is fed three
 * kinds of damage — truncation at every boundary, one flipped byte, one zeroed
 * word — and must do exactly one of two things: refuse with an Error that has a
 * message, or return data it can stand behind (the CRC check is the engine's own
 * promise). A hang fails. A crash without a message fails.
 *
 * Seeded, so a failure reproduces.
 */
"use strict";

const Archive = require("./archive.js");
const Export = require("./vendor/export-kit.js");
const counts = require("./tests/counts.js");

let checked = 0;
const problems = [];

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state;
  };
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("HUNG after " + ms + " ms: " + label)), ms))
  ]);
}

/* One mutant, one verdict: settle, and be a proper refusal or real data. */
async function judge(bytes, label, password) {
  checked++;
  let opened;
  try {
    opened = await withTimeout(Archive.open(bytes), 4000, label);
  } catch (error) {
    if (/HUNG/.test(error.message)) {
      problems.push(label + ": " + error.message);
      return;
    }
    if (!(error instanceof Error) || !error.message) {
      problems.push(label + ": refused without a message");
    }
    return;
  }

  /* It opened. Every entry it claims to have must be readable, or refuse cleanly. */
  for (const entry of opened.entries) {
    try {
      const data = await withTimeout(entry.getBytes(password), 4000, label + " :: " + entry.path);
      if (!(data instanceof Uint8Array)) problems.push(label + ": " + entry.path + " returned " + typeof data);
      if (data.length !== entry.size) {
        problems.push(label + ": " + entry.path + " is " + data.length + " bytes, the directory says " + entry.size);
      }
    } catch (error) {
      if (/HUNG/.test(error.message)) problems.push(label + ": " + error.message);
      else if (!(error instanceof Error) || !error.message) problems.push(label + ": entry refused without a message");
    }
  }
}

async function main() {
  const random = seeded(20261129);

  const files = [
    { name: "a.txt", data: new TextEncoder().encode("hello, world\n".repeat(20)) },
    { name: "b.bin", data: Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff) }
  ];

  const corpus = {
    zip: new Uint8Array(await Export.zipCompressed(files)),
    "zip-store": new Uint8Array(Export.zip(files)),
    tar: Archive.tarWrite(files),
    "tar.gz": await Archive.gzip(Archive.tarWrite(files)),
    gzip: await Archive.gzipNamed("a.txt", files[0].data),
    deflate: await Archive.deflate(files[0].data)
  };

  console.log("SMLZ reader fuzz — truncated, flipped and zeroed archives");

  for (const [format, bytes] of Object.entries(corpus)) {
    /* 1. truncate at a fixed 24 fractions of the file, plus the awkward last few.
       Fixed, not one per 16 bytes: a gzip stream's length depends on the zlib build,
       so a byte-stepped cut count differs between machines and the recorded total
       would be right nowhere. 24 cuts is 24 cuts whatever the file weighs. */
    const cuts = new Set();
    for (let i = 1; i <= 24; i++) cuts.add(Math.floor((bytes.length * i) / 25));
    [1, 2, 3, 4, bytes.length - 1, bytes.length - 2, bytes.length - 10].forEach(at => {
      if (at > 0 && at < bytes.length) cuts.add(at);
    });
    for (const at of [...cuts].sort((a, b) => a - b)) {
      await judge(bytes.slice(0, at), `${format} truncated to ${at}`);
    }

    /* 2. one flipped byte, and 3. one zeroed word. */
    for (let i = 0; i < 120; i++) {
      const at = random() % bytes.length;
      const mutant = bytes.slice();
      mutant[at] ^= 1 << (random() % 8);
      await judge(mutant, `${format} flipped byte at ${at}`);
    }
    for (let i = 0; i < 60; i++) {
      const at = random() % Math.max(1, bytes.length - 4);
      const mutant = bytes.slice();
      mutant.fill(0, at, at + 4);
      await judge(mutant, `${format} zeroed word at ${at}`);
    }

    console.log(`  ${format}: ${bytes.length} bytes, ${checked} mutants judged so far`);
  }

  /* Encrypted archives, judged *with* the password: without it every mutant would
     be refused at the first gate and the AES and ZipCrypto code would never run. */
  const { AES256_ZIP, ZIPC_ZIP } = require("./tests/fixtures.js");
  for (const [label, bytes] of [["aes-256", new Uint8Array(AES256_ZIP)], ["zipcrypto", new Uint8Array(ZIPC_ZIP)]]) {
    for (let i = 0; i < 150; i++) {
      const at = random() % bytes.length;
      const mutant = bytes.slice();
      mutant[at] ^= 1 << (random() % 8);
      await judge(mutant, `${label} flipped byte at ${at}`, "correct horse");
    }
    for (let i = 1; i <= 24; i++) {
      const at = Math.floor((bytes.length * i) / 25);
      await judge(bytes.slice(0, at), `${label} truncated to ${at}`, "correct horse");
    }
    console.log(`  ${label}: ${bytes.length} bytes, ${checked} mutants judged so far`);
  }

  /* Verify mode: a manifest is JSON from outside, so it is damaged the same way. */
  const manifestEntries = [{ path: "a.txt", size: 13, crc32: 1, sha256: "ab" }];
  const manifest = { tool: "smlz", version: "1.0.0", created: "2026-11-29T00:00:00Z", source: ["x.zip"], format: "zip", entries: manifestEntries };
  const shapes = [
    ["not json", "{oops"],
    ["no tool", JSON.stringify({ entries: manifestEntries })],
    ["wrong tool", JSON.stringify({ tool: "other", entries: files })],
    ["no entries", JSON.stringify({ tool: "smlz" })],
    ["entries not a list", JSON.stringify({ tool: "smlz", entries: "nope" })],
    ["entry without a path", JSON.stringify({ tool: "smlz", entries: [{ size: 1 }] })],
    ["entry with a null path", JSON.stringify({ tool: "smlz", entries: [{ path: null }] })],
    ["very long path", JSON.stringify({ tool: "smlz", entries: [{ path: "x".repeat(5000) }] })],
    ["empty string", ""],
    ["array not object", "[]"]
  ];
  for (const [label, text] of shapes) {
    checked++;
    try {
      const parsed = Archive.parseManifest(text);
      const result = await withTimeout(Archive.verifyManifest(parsed, []), 4000, "manifest " + label);
      if (!result || typeof result.ok !== "boolean") problems.push("manifest " + label + ": verify returned " + JSON.stringify(result));
    } catch (error) {
      if (/HUNG/.test(error.message)) problems.push("manifest " + label + ": " + error.message);
      else if (!(error instanceof Error) || !error.message) problems.push("manifest " + label + ": refused without a message");
    }
  }
  console.log(`  manifests: ${shapes.length} shapes judged`);

  console.log(`\n${checked} mutants judged, ${problems.length} problem(s)`);
  counts.record("test-fuzz", checked, problems.length);
  problems.slice(0, 12).forEach(problem => console.log("  FAIL " + problem));
  if (problems.length) process.exit(1);
  console.log("every mutant either refused in words or returned data it could stand behind");
}

main();
