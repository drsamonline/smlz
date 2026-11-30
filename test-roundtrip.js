/* test-roundtrip.js — every writer against its reader, over awkward bytes.
 *
 *   node test-roundtrip.js
 *
 * The unit suite checks named cases. This one generates them: sizes that sit on
 * block boundaries, contents that are all zero and all 256 byte values, names
 * with unicode, spaces and length, and archives of one and of fifty entries. Each
 * is written, read back, and compared byte for byte. A writer that loses a byte at
 * 1024, or a reader that trims a trailing zero, fails here and nowhere else.
 *
 * The generator is seeded, so a failure is reproducible.
 */
"use strict";

const assert = require("assert");
const Archive = require("./archive.js");
const Export = require("./vendor/export-kit.js");
const counts = require("./tests/counts.js");

let passed = 0;
const failures = [];

async function test(name, body) {
  try {
    await body();
    passed++;
    console.log("  ok   " + name);
  } catch (error) {
    failures.push(name + ": " + (error && error.message));
    console.log("  FAIL " + name + "\n       " + (error && error.message));
  }
}

/* xorshift, seeded: the same corpus every run, and a different one for a new seed. */
function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state;
  };
}

function bytes(random, length, kind) {
  const out = new Uint8Array(length);
  if (kind === "zero") return out;
  if (kind === "count") { for (let i = 0; i < length; i++) out[i] = i & 0xff; return out; }
  if (kind === "text") {
    const text = new TextEncoder().encode("the quick brown fox jumps over the lazy dog. ".repeat(64));
    for (let i = 0; i < length; i++) out[i] = text[i % text.length];
    return out;
  }
  for (let i = 0; i < length; i++) out[i] = random() & 0xff;
  return out;
}

const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

async function main() {
  const random = seeded(20261129);
  const sizes = [0, 1, 511, 512, 513, 1023, 1024, 1025, 4096];
  const kinds = ["random", "zero", "count", "text"];
  const names = [
    "plain.txt",
    "with space.txt",
    "dash-and_underscore.txt",
    "naïve.txt",
    "नमस्ते.txt",
    "deep/nested/path/file.bin",
    "x".repeat(200) + ".txt",
    "trailing-dot."
  ];

  console.log("SMLZ round trips — writers against readers");

  await test("ZIP deflate round-trips every size and kind", async () => {
    for (const size of sizes) {
      for (const kind of kinds) {
        const data = bytes(random, size, kind);
        const zip = await Export.zipCompressed([{ name: "a.bin", data }]);
        const opened = await Archive.open(new Uint8Array(zip));
        const back = await opened.entries[0].getBytes();
        assert.ok(same(back, data), `size ${size} ${kind}: ${back.length} bytes back, ${data.length} written`);
      }
    }
  });

  await test("ZIP store round-trips every size and kind", async () => {
    for (const size of sizes) {
      for (const kind of kinds) {
        const data = bytes(random, size, kind);
        const zip = Export.zip([{ name: "a.bin", data }]);
        const opened = await Archive.open(new Uint8Array(zip));
        const back = await opened.entries[0].getBytes();
        assert.ok(same(back, data), `size ${size} ${kind} (store)`);
      }
    }
  });

  await test("TAR round-trips every name, including unicode and 200 characters", async () => {
    for (const name of names) {
      const data = bytes(random, 777, "random");
      const tar = Archive.tarWrite([{ name, data }]);
      const opened = await Archive.open(tar);
      assert.strictEqual(opened.entries.length, 1, "entries for " + name);
      assert.strictEqual(opened.entries[0].path, name, "name survived: " + opened.entries[0].path);
      assert.ok(same(await opened.entries[0].getBytes(), data), "bytes for " + name);
    }
  });

  await test("TAR.GZ round-trips fifty entries", async () => {
    const files = [];
    for (let i = 0; i < 50; i++) files.push({ name: `many/file-${i}.bin`, data: bytes(random, i * 7, "count") });
    const tar = Archive.tarWrite(files);
    const gz = await Archive.gzip(tar);
    const opened = await Archive.open(gz);
    assert.strictEqual(opened.entries.length, 50);
    for (let i = 0; i < 50; i++) {
      const entry = opened.entries.find(e => e.path === `many/file-${i}.bin`);
      assert.ok(entry, "missing entry " + i);
      assert.ok(same(await entry.getBytes(), files[i].data), "bytes for entry " + i);
    }
  });

  await test("GZIP keeps the name and the bytes, empty included", async () => {
    for (const size of [0, 1, 1024]) {
      const data = bytes(random, size, "random");
      const gz = await Archive.gzipNamed("named file.bin", data);
      const opened = await Archive.open(gz);
      assert.strictEqual(opened.entries[0].path, "named file.bin");
      assert.ok(same(await opened.entries[0].getBytes(), data), "size " + size);
    }
  });

  await test("DEFLATE raw and wrapped both round-trip", async () => {
    for (const size of [0, 1, 512, 4096]) {
      const data = bytes(random, size, "text");
      for (const stream of [await Archive.deflate(data), await Archive.deflateRaw(data)]) {
        const opened = await Archive.open(stream);
        assert.ok(same(await opened.entries[0].getBytes(), data), "size " + size);
      }
    }
  });

  await test("a written archive passes its own verification", async () => {
    const files = [
      { name: "one.bin", data: bytes(random, 4096, "random") },
      { name: "two.txt", data: bytes(random, 513, "text") }
    ];
    const zip = await Export.zipCompressed(files);
    const verdict = await Archive.verifyArchive(new Uint8Array(zip), files);
    assert.ok(verdict.ok, JSON.stringify(verdict.problems));
    assert.strictEqual(verdict.checked, 2);
  });

  await test("a single flipped byte in the payload is caught", async () => {
    const files = [{ name: "a.bin", data: bytes(random, 4096, "random") }];
    const zip = Uint8Array.from(await Export.zipCompressed(files));
    /* Flip a byte inside the compressed payload, past the local header. */
    const list = Archive.zipList(zip);
    const at = list[0].localOffset + 30 + list[0].name.length + 2;
    zip[at] ^= 0xff;
    let caught = false;
    try {
      const verdict = await Archive.verifyArchive(zip, files);
      caught = !verdict.ok;
    } catch (error) {
      caught = true;
    }
    assert.ok(caught, "a flipped payload byte went unnoticed");
  });

  await test("duplicate names keep both entries and both payloads", async () => {
    const zip = await Export.zipCompressed([
      { name: "same.txt", data: new TextEncoder().encode("first") },
      { name: "same.txt", data: new TextEncoder().encode("second") }
    ]);
    const opened = await Archive.open(new Uint8Array(zip));
    assert.strictEqual(opened.entries.length, 2);
    const bodies = [];
    for (const entry of opened.entries) bodies.push(new TextDecoder().decode(await entry.getBytes()));
    assert.deepStrictEqual(bodies, ["first", "second"]);
  });

  await test("a TAR name is exact at every ustar boundary", async () => {
    for (const length of [99, 100, 101, 154, 155, 156, 200]) {
      const name = "n".repeat(length - 4) + ".txt";
      const tar = Archive.tarWrite([{ name, data: new Uint8Array(3) }]);
      const opened = await Archive.open(tar);
      assert.strictEqual(opened.entries[0].path, name, "length " + length + " came back as " + opened.entries[0].path);
    }
  });

  await test("an entry of exactly one block round-trips", async () => {
    for (const size of [511, 512, 513]) {
      const data = bytes(random, size, "count");
      const tar = Archive.tarWrite([{ name: "block.bin", data }]);
      const opened = await Archive.open(tar);
      assert.ok(same(await opened.entries[0].getBytes(), data), "size " + size);
    }
  });

  await test("the writer refuses a path it should not write", () => {
    for (const name of ["/abs.txt", "../up.txt", "a/../../x.txt", "C:/win.txt"]) {
      assert.throws(() => Archive.tarWrite([{ name, data: new Uint8Array(1) }]), /Refusing to write/);
    }
    assert.ok(Archive.tarWrite([{ name: Archive.safePath("/abs.txt"), data: new Uint8Array(1) }]).length > 0);
  });

  await test("five megabytes survive ZIP deflate and come back byte for byte", async () => {
    const data = bytes(random, 5 * 1024 * 1024, "random");
    const zip = await Export.zipCompressed([{ name: "big.bin", data }]);
    const opened = await Archive.open(new Uint8Array(zip));
    assert.ok(same(await opened.entries[0].getBytes(), data), "5 MB round trip");
  });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  counts.record("test-roundtrip", passed, failures.length);
  if (failures.length) {
    failures.forEach(failure => console.log("  - " + failure));
    process.exit(1);
  }
}

main();
