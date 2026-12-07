/* test-node.js — headless checks for the SMLZ archive engine.
 *
 *   node test-node.js
 *
 * The engine is the whole app's risk surface, so it is tested without a browser:
 * byte-for-byte round trips, archives written by another tool, damaged archives
 * that must be refused, and paths that must not escape the folder they land in.
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const Archive = require("./archive.js");
const counts = require("./tests/counts.js");
const Export = require("./vendor/export-kit.js");
const { AES256_ZIP, AES128_ZIP, ZIPC_ZIP } = require("./tests/fixtures.js");
const LIB = require("./lib.js");

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("  ok   " + name);
  } catch (error) {
    failures.push({ name, error });
    console.log("  FAIL " + name + "\n       " + (error && error.message));
  }
}

/* A ZIP written by Python's zipfile, not by our own writer: three entries,
   one stored, two deflated, one of them nested two folders deep. */
const PY_ZIP = Buffer.from(
  "UEsDBBQAAAAIAAAAIQA8COnyDQAAAAsAAAAPAAAAZG9jcy9yZWFkbWUudHh0y0jNyclXKM7NqeICAFBLAwQUAAAAAADTmnxdc4wF"
  + "KQABAAAAAQAACQAAAHN0b3JlLmJpbgABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fICEiIyQlJicoKSorLC0uLzAxMjM0"
  + "NTY3ODk6Ozw9Pj9AQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVpbXF1eX2BhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ent8fX5/"
  + "gIGCg4SFhoeIiYqLjI2Oj5CRkpOUlZaXmJmam5ydnp+goaKjpKWmp6ipqqusra6vsLGys7S1tre4ubq7vL2+v8DBwsPExcbHyMnK"
  + "y8zNzs/Q0dLT1NXW19jZ2tvc3d7f4OHi4+Tl5ufo6err7O3u7/Dx8vP09fb3+Pn6+/z9/v9QSwMEFAAAAAgA05p8XTM0l6wNAAAA"
  + "oAAAABQAAABkZWVwL25lc3RlZC9kYXRhLmNzdkvUSeIy1DHiShykNABQSwECFAMUAAAACAAAACEAPAjp8g0AAAALAAAADwAAAAAA"
  + "AAAAAAAAgAEAAAAAZG9jcy9yZWFkbWUudHh0UEsBAhQDFAAAAAAA05p8XXOMBSkAAQAAAAEAAAkAAAAAAAAAAAAAAIABOgAAAHN0"
  + "b3JlLmJpblBLAQIUAxQAAAAIANOafF0zNJesDQAAAKAAAAAUAAAAAAAAAAAAAACAAWEBAABkZWVwL25lc3RlZC9kYXRhLmNzdlBL"
  + "BQYAAAAAAwADALYAAACgAQAAAAA=",
  "base64"
);

function bytesOf(text) {
  return new TextEncoder().encode(text);
}

function textOf(bytes) {
  return new TextDecoder().decode(bytes);
}

(async function run() {
  console.log("SMLZ archive engine — " + Archive.version + "\n");

  await test("crc32 matches the standard check value", () => {
    assert.strictEqual(Archive.crc32(bytesOf("123456789")), 0xcbf43926);
    assert.strictEqual(Archive.crc32(new Uint8Array(0)), 0);
  });

  await test("sha256 matches a known digest", async () => {
    assert.strictEqual(await Archive.sha256(bytesOf("abc")),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  await test("detect names containers by their bytes", () => {
    assert.strictEqual(Archive.detect(PY_ZIP).format, "zip");
    assert.strictEqual(Archive.detect(new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).format, "gzip");
    assert.strictEqual(Archive.detect(bytesOf("CHCE" + "x".repeat(60))).format, "chce");
    assert.strictEqual(Archive.detect(bytesOf("CHCE" + "x".repeat(60))).decodable, false);
    assert.strictEqual(Archive.detect(bytesOf("plain text, no signature at all")).format, "unknown");
    const tarHeader = new Uint8Array(512);
    tarHeader.set(bytesOf("ustar"), 257);
    assert.strictEqual(Archive.detect(tarHeader).format, "tar");
  });

  await test("a .zip that is really a gzip stream still opens", async () => {
    const gz = await Archive.gzip(bytesOf("mislabelled"));
    const opened = await Archive.open(gz);
    assert.strictEqual(opened.format, "gzip");
    assert.strictEqual(textOf(await opened.entries[0].getBytes()), "mislabelled");
  });

  await test("reads a ZIP written by another tool", async () => {
    const opened = await Archive.open(PY_ZIP);
    assert.strictEqual(opened.format, "zip");
    const paths = opened.entries.map(e => e.path).sort();
    assert.deepStrictEqual(paths, ["deep/nested/data.csv", "docs/readme.txt", "store.bin"]);
    const readme = opened.entries.find(e => e.path === "docs/readme.txt");
    assert.strictEqual(textOf(await readme.getBytes()), "hello smlz\n");
    const stored = opened.entries.find(e => e.path === "store.bin");
    const bytes = await stored.getBytes();
    assert.strictEqual(bytes.length, 256);
    assert.strictEqual(bytes[255], 255);
    const csv = opened.entries.find(e => e.path === "deep/nested/data.csv");
    assert.strictEqual(textOf(await csv.getBytes()), "a,b\n1,2\n".repeat(20));
  });

  await test("zipList reports methods and CRCs without reading data", () => {
    const list = Archive.zipList(PY_ZIP);
    const stored = list.find(e => e.name === "store.bin");
    assert.strictEqual(stored.method, 0);
    assert.strictEqual(stored.size, 256);
    assert.strictEqual(stored.crc, Archive.crc32(Uint8Array.from({ length: 256 }, (_, i) => i)));
    assert.strictEqual(list.find(e => e.name === "docs/readme.txt").method, 8);
  });

  await test("a truncated ZIP is refused, not half-read", () => {
    assert.throws(() => Archive.zipList(PY_ZIP.subarray(0, 200)), /truncated|end-of-central-directory/);
  });

  await test("a damaged entry fails its CRC check", async () => {
    const damaged = Buffer.from(PY_ZIP);
    const list = Archive.zipList(damaged);
    const stored = list.find(e => e.name === "store.bin");
    const lo = stored.localOffset;
    const dataStart = lo + 30 + damaged.readUInt16LE(lo + 26) + damaged.readUInt16LE(lo + 28);
    damaged[dataStart] ^= 0xff;
    await assert.rejects(Archive.zipEntryData(damaged, stored), /CRC/);

    /* A deflated entry damaged at its head fails inside the inflater, and says so. */
    const readme = list.find(e => e.name === "docs/readme.txt");
    const readmeStart = readme.localOffset + 30 +
      damaged.readUInt16LE(readme.localOffset + 26) + damaged.readUInt16LE(readme.localOffset + 28);
    damaged[readmeStart] ^= 0xff;
    await assert.rejects(Archive.zipEntryData(damaged, readme), /damaged/);
  });

  await test("ZIP written by export-kit reads back byte for byte", async () => {
    const files = [
      { name: "a.txt", data: bytesOf("first file\n") },
      { name: "nested/b.bin", data: Uint8Array.from({ length: 5000 }, (_, i) => i % 251) },
      { name: "c.txt", data: bytesOf("compressible ".repeat(400)) }
    ];
    const zip = await Export.zipCompressed(files);
    const opened = await Archive.open(zip);
    assert.strictEqual(opened.entries.length, 3);
    for (const file of files) {
      const entry = opened.entries.find(e => e.path === file.name);
      assert.ok(entry, "missing " + file.name);
      assert.deepStrictEqual(await entry.getBytes(), file.data);
    }
  });

  await test("TAR round-trips, including a long path and unicode", async () => {
    const longName = "a".repeat(60) + "/" + "b".repeat(60) + "/deeply/nested/file.txt";
    const files = [
      { name: "one.txt", data: bytesOf("one\n"), mtime: new Date("2026-01-02T03:04:05Z") },
      { name: longName, data: bytesOf("long\n") },
      { name: "naïve/नमस्ते.txt", data: bytesOf("unicode\n") }
    ];
    const tar = Archive.tarWrite(files);
    assert.strictEqual(tar.length % 512, 0);
    const entries = Archive.tarRead(tar);
    assert.strictEqual(entries.length, 3);
    assert.deepStrictEqual(entries.map(e => e.name), files.map(f => f.name));
    for (let i = 0; i < files.length; i++) {
      assert.deepStrictEqual(entries[i].data, files[i].data);
    }
    assert.strictEqual(entries[0].mtime.getTime(), files[0].mtime.getTime());
  });

  await test("a TAR with a broken header checksum is refused", () => {
    const tar = Archive.tarWrite([{ name: "one.txt", data: bytesOf("one\n") }]);
    const broken = tar.slice();
    broken[0] = "X".charCodeAt(0);
    assert.throws(() => Archive.tarRead(broken), /checksum/);
  });

  await test("gzip keeps the original name it was given", async () => {
    const payload = bytesOf("name me\n");
    const deflated = await Archive.deflateRaw(payload);
    const name = bytesOf("report.csv");
    const header = new Uint8Array(10 + name.length + 1);
    header.set([0x1f, 0x8b, 0x08, 0x08], 0);
    header.set([0x00, 0x00, 0x00, 0x00], 4);           // mtime 0
    header[8] = 0x00; header[9] = 0x03;                 // no extra flags, Unix
    header.set(name, 10);
    const trailer = new Uint8Array(8);
    new DataView(trailer.buffer).setUint32(0, Archive.crc32(payload), true);
    new DataView(trailer.buffer).setUint32(4, payload.length, true);
    const stream = Archive.bytes.concat([header, deflated, trailer]);

    const info = Archive.gzipInfo(stream);
    assert.strictEqual(info.name, "report.csv");
    const opened = await Archive.open(stream);
    assert.strictEqual(opened.entries[0].path, "report.csv");
    assert.deepStrictEqual(await opened.entries[0].getBytes(), payload);
  });

  await test("gzip written by SMLZ keeps the file's own name", async () => {
    const stream = await Archive.gzipNamed("quarterly report.csv", bytesOf("a,b\n1,2\n"));
    assert.strictEqual(Archive.gzipInfo(stream).name, "quarterly report.csv");
    const opened = await Archive.open(stream);
    assert.strictEqual(opened.entries[0].path, "quarterly report.csv");
    assert.strictEqual(textOf(await opened.entries[0].getBytes()), "a,b\n1,2\n");
  });

  await test("a bare deflate stream is read whether wrapped or raw", async () => {
    const payload = bytesOf("wrapped or raw\n");
    for (const stream of [await Archive.deflate(payload), await Archive.deflateRaw(payload)]) {
      const opened = await Archive.open(stream);
      assert.strictEqual(textOf(await opened.entries[0].getBytes()), "wrapped or raw\n");
    }
  });

  await test("a .tar.gz unpacks to the files inside the TAR", async () => {
    const tar = Archive.tarWrite([
      { name: "docs/readme.txt", data: bytesOf("inside\n") },
      { name: "data.csv", data: bytesOf("a,b\n") }
    ]);
    const gz = await Archive.gzip(tar);
    const opened = await Archive.open(gz);
    assert.strictEqual(opened.format, "tar.gz");
    assert.deepStrictEqual(opened.entries.map(e => e.path), ["docs/readme.txt", "data.csv"]);
  });

  await test("a format we cannot decode is named, not guessed at", async () => {
    const zstd = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0, 0, 0, 0]);
    await assert.rejects(Archive.open(zstd), /Zstandard/);
    const chce = bytesOf("CHCE" + "\0".repeat(200));
    await assert.rejects(Archive.open(chce), /ziptastic/);
  });

  await test("unpacked paths cannot escape their folder", () => {
    assert.strictEqual(Archive.safePath("../../etc/passwd"), "etc/passwd");
    assert.strictEqual(Archive.safePath("/absolute/path.txt"), "absolute/path.txt");
    assert.strictEqual(Archive.safePath("C:\\Windows\\system.ini"), "Windows/system.ini");
    assert.strictEqual(Archive.safePath("ok/../still-ok.txt"), "ok/still-ok.txt");
    assert.strictEqual(Archive.safePath("..."), "...");
    assert.strictEqual(Archive.safePath(""), "file");
    assert.strictEqual(Archive.baseName("deep/nested/data.csv"), "data.csv");
  });

  await test("duplicate names are told apart", () => {
    const taken = new Set();
    assert.strictEqual(Archive.uniqueName("a.txt", taken), "a.txt");
    assert.strictEqual(Archive.uniqueName("a.txt", taken), "a (2).txt");
    assert.strictEqual(Archive.uniqueName("A.TXT", taken), "A (3).TXT");
    assert.strictEqual(Archive.uniqueName("noext", taken), "noext");
    assert.strictEqual(Archive.uniqueName("noext", taken), "noext (2)");
  });

  await test("advice knows what is already compressed", () => {
    assert.strictEqual(Archive.advice("photo.png").packed, true);
    assert.strictEqual(Archive.advice("clip.mp4").packed, true);
    assert.strictEqual(Archive.advice("archive.dr").packed, true);
    assert.strictEqual(Archive.advice("notes.txt").packed, false);
    assert.strictEqual(Archive.advice("tiny.txt", 40).packed, false);
    assert.match(Archive.advice("tiny.txt", 40).note, /200 bytes/);
  });

  await test("a refusal names the ZIP method, not its number", () => {
    assert.strictEqual(Archive.methodName(8), "deflate (method 8)");
    assert.strictEqual(Archive.methodName(93), "Zstandard (method 93)");
    assert.strictEqual(Archive.methodName(200), "method 200");
  });

  await test("more containers are recognised and named", () => {
    const cases = [
      [bytesOf("MSCF" + "\0".repeat(40)), "cab"],
      [bytesOf("!<arch>\n" + "\0".repeat(40)), "ar"],
      [bytesOf("xar!" + "\0".repeat(40)), "xar"],
      [bytesOf("070701" + "\0".repeat(40)), "cpio"],
      [new Uint8Array([0x11, 0x22, 0x2d, 0x6c, 0x68, 0x35, 0x2d]), "lzh"]
    ];
    for (const [bytes, format] of cases) {
      const kind = Archive.detect(bytes);
      assert.strictEqual(kind.format, format, format + " was read as " + kind.format);
      assert.strictEqual(kind.decodable, false, format + " must not claim to be decodable");
      assert.ok(kind.reason, format + " has no reason");
    }
    const iso = new Uint8Array(32774);
    iso.set(bytesOf("CD001"), 32769);
    assert.strictEqual(Archive.detect(iso).format, "iso");
  });

  await test("TAR links and directories are counted, not silently dropped", () => {
    function header(name, type, size, body) {
      const h = new Uint8Array(512);
      const put = (offset, length, value) => h.set(bytesOf(value).subarray(0, length), offset);
      put(0, 100, name);
      put(100, 8, "0000644\0");
      put(108, 8, "0000000\0");
      put(116, 8, "0000000\0");
      put(124, 12, Math.max(0, size).toString(8).padStart(11, "0") + "\0");
      put(136, 12, "00000000000\0");
      h.fill(32, 148, 156);
      put(156, 1, type);
      put(257, 6, "ustar\0");
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += h[i];
      put(148, 8, sum.toString(8).padStart(6, "0") + "\0 ");
      const parts = [h];
      if (size > 0) {
        parts.push(bytesOf(body));
        const pad = (512 - (size % 512)) % 512;
        if (pad) parts.push(new Uint8Array(pad));
      }
      return parts;
    }
    const tar = Archive.bytes.concat([
      ...header("real.txt", "0", 6, "hello\n"),
      ...header("link.txt", "2", 0, ""),
      ...header("folder/", "5", 0, ""),
      new Uint8Array(1024)
    ]);
    const entries = Archive.tarRead(tar);
    assert.strictEqual(entries.length, 1);
    assert.strictEqual(entries[0].name, "real.txt");
    assert.deepStrictEqual(entries.skipped.map(s => s.label), ["symlink", "directory"]);
    assert.deepStrictEqual(entries.skipped.map(s => s.name), ["link.txt", "folder/"]);
  });

  await test("an archive can be verified against what was written", async () => {
    const files = [
      { name: "one.txt", data: bytesOf("one\n") },
      { name: "two/three.bin", data: Uint8Array.from({ length: 900 }, (_, i) => i % 256) }
    ];
    const tar = Archive.tarWrite(files);
    const good = await Archive.verifyArchive(tar, files);
    assert.deepStrictEqual(good, { ok: true, checked: 2, problems: [] });

    const zip = await Export.zipCompressed(files);
    assert.strictEqual((await Archive.verifyArchive(zip, files)).ok, true);

    const tampered = tar.slice();
    tampered[512 + 1] ^= 0xff;
    const bad = await Archive.verifyArchive(tampered, files);
    assert.strictEqual(bad.ok, false);
    assert.match(bad.problems[0], /different bytes/);

    const missing = await Archive.verifyArchive(tar, [...files, { name: "never.txt", data: bytesOf("x") }]);
    assert.strictEqual(missing.ok, false);
    assert.match(missing.problems.join(" "), /missing|entries/);
  });

  await test("hostile input never hangs and never escapes as an unhandled throw", async () => {
    /* Not a fuzz corpus: a property. Every entry point must settle, either with
       a value or with an Error, for bytes nobody meant as an archive. */
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const samples = [];
    for (let i = 0; i < 120; i++) {
      const length = Math.floor(rand() * 600);
      const bytes = new Uint8Array(length);
      for (let j = 0; j < length; j++) bytes[j] = Math.floor(rand() * 256);
      samples.push(bytes);
    }
    const seeds = [PY_ZIP, Archive.tarWrite([{ name: "a.txt", data: bytesOf("abc") }]), await Archive.gzip(bytesOf("gzip me"))];
    for (const seedBytes of seeds) {
      for (let cut = 1; cut < seedBytes.length; cut += 7) samples.push(seedBytes.subarray(0, cut));
    }

    let settled = 0;
    for (const sample of samples) {
      await Archive.open(sample).then(() => { settled++; }, error => {
        settled++;
        assert.ok(error instanceof Error, "rejection was not an Error");
        assert.ok(String(error.message).length > 0, "rejection had no message");
      });
      try { Archive.zipList(sample); } catch (error) { assert.ok(error instanceof Error); }
      try { Archive.tarRead(sample); } catch (error) { assert.ok(error instanceof Error); }
    }
    assert.strictEqual(settled, samples.length);
  });

  /* Encrypted ZIPs, written by two other tools and carried here as bytes so the
     suite needs nothing installed: pyzipper wrote the AES pair (WinZip AE-1 and
     AE-2), Info-ZIP wrote the traditional one. Password, all three:
     "correct horse". */
  await test("the AES block cipher matches the published FIPS-197 vectors", () => {
    const key128 = Uint8Array.from({ length: 16 }, (_, i) => i);
    const key256 = Uint8Array.from({ length: 32 }, (_, i) => i);
    const block = Uint8Array.from([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
                                   0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
    const hex = bytes => Buffer.from(bytes).toString("hex");
    assert.strictEqual(hex(Archive._aesEncryptBlock(block, key128)), "69c4e0d86a7b0430d8cdb78070b4c55a");
    assert.strictEqual(hex(Archive._aesEncryptBlock(block, key256)), "8ea2b7ca516745bfeafc49904b496089");
  });

  await test("an AES-256 ZIP written by pyzipper opens with its password", async () => {
    const opened = await Archive.open(new Uint8Array(AES256_ZIP));
    assert.deepStrictEqual(opened.entries.map(e => e.path), ["secret/note.txt", "plain.bin"]);
    assert.strictEqual(opened.entries[0].encrypted, true);
    assert.strictEqual(opened.entries[0].aes, 3);
    const body = textOf(await opened.entries[0].getBytes("correct horse"));
    assert.strictEqual(body, "encrypted with AES-256\n");
    const plain = await opened.entries[1].getBytes("correct horse");
    assert.strictEqual(plain.length, 64);
    assert.strictEqual(plain[63], 63);
  });

  await test("an AES-128 ZIP (AE-1) opens the same way", async () => {
    const opened = await Archive.open(new Uint8Array(AES128_ZIP));
    assert.strictEqual(opened.entries[0].aes, 1);
    assert.strictEqual(textOf(await opened.entries[0].getBytes("correct horse")), "encrypted with AES-128\n");
  });

  await test("a traditional ZipCrypto ZIP written by Info-ZIP opens", async () => {
    const opened = await Archive.open(new Uint8Array(ZIPC_ZIP));
    assert.strictEqual(opened.entries[0].encrypted, true);
    assert.strictEqual(opened.entries[0].aes, null);
    assert.strictEqual(textOf(await opened.entries[0].getBytes("correct horse")), "zipcrypto secret\n");
  });

  await test("a wrong password, or none, is refused in words", async () => {
    for (const bytes of [AES256_ZIP, AES128_ZIP, ZIPC_ZIP]) {
      const opened = await Archive.open(new Uint8Array(bytes));
      await assert.rejects(opened.entries[0].getBytes(), /password-protected/);
      await assert.rejects(opened.entries[0].getBytes("wrong horse"), /did not open/);
    }
  });

  await test("a gzip holding several members is read as all of them", async () => {
    const one = await Archive.gzipNamed("one.txt", bytesOf("first member\n"));
    const two = await Archive.gzipNamed("two.txt", bytesOf("second member\n"));
    const both = new Uint8Array(one.length + two.length);
    both.set(one, 0);
    both.set(two, one.length);

    const members = await Archive.gzipMembers(both);
    assert.deepStrictEqual(members.map(m => m.name), ["one.txt", "two.txt"]);
    assert.deepStrictEqual(members.map(m => textOf(m.data)), ["first member\n", "second member\n"]);

    const opened = await Archive.open(both);
    assert.strictEqual(opened.members, 2);
    assert.strictEqual(textOf(await opened.entries[0].getBytes()), "first member\nsecond member\n");
  });

  await test("a gzip header inside compressed data does not split the stream", async () => {
    /* 1f 8b 08 in the payload is the shape of a gzip header. Only the trailer
       check proves a boundary, and this data has no trailer to match. */
    const payload = bytesOf("x".repeat(10) + String.fromCharCode(0x1f, 0x8b, 0x08) + "y".repeat(6000));
    const stream = await Archive.gzipNamed("tricky.txt", payload);
    const members = await Archive.gzipMembers(stream);
    assert.strictEqual(members.length, 1);
    assert.deepStrictEqual(members[0].data, payload);
  });

  await test("the size estimate tracks text and tells the truth about noise", async () => {
    const text = bytesOf("the archive is a container of entries and each entry has a name\n".repeat(2000));
    const textEstimate = await Archive.estimate([text], text.length * 4);
    assert.ok(textEstimate.ratio < 0.5, "text estimate was " + textEstimate.ratio);
    assert.ok(textEstimate.projected < text.length * 4);

    /* xorshift, not a linear walk: (i * k) % 256 repeats every 256 bytes and
       deflate eats it, which is how the first version of this check passed a
       "random" sample that was not random. */
    let seed = 123456789;
    const random = Uint8Array.from({ length: 40000 }, () => {
      seed ^= seed << 13; seed >>>= 0;
      seed ^= seed >>> 17;
      seed ^= seed << 5; seed >>>= 0;
      return seed & 0xff;
    });
    const noiseEstimate = await Archive.estimate([random], random.length);
    assert.ok(noiseEstimate.ratio > 0.98, "noise estimate was " + noiseEstimate.ratio);

    const empty = await Archive.estimate([], 1234);
    assert.deepStrictEqual(empty, { sampled: 0, projected: 1234, ratio: 1 });
  });

  await test("a TAR name too long for ustar is written as a GNU long-name member", () => {
    const long = "a".repeat(120) + "/" + "b".repeat(120) + "/deep.txt";
    const tar = Archive.tarWrite([
      { name: long, data: bytesOf("deep\n") },
      { name: "plain.txt", data: bytesOf("p\n") }
    ]);
    /* The member that carries the name is type 'L'. */
    assert.strictEqual(String.fromCharCode(tar[156]), "L");
    const entries = Archive.tarRead(tar);
    assert.deepStrictEqual(entries.map(e => e.name), [long, "plain.txt"]);
    assert.strictEqual(textOf(entries[0].data), "deep\n");
  });

  await test("a ZIP comment is read and kept with its own archive", async () => {
    const zip = Uint8Array.from(await Export.zipCompressed([{ name: "a.txt", data: bytesOf("a\n") }]));
    /* Append a comment the way a writer would: set the length, then the bytes. */
    const comment = bytesOf("packed by the test suite");
    let eocd = zip.length - 22;
    while (eocd >= 0 && !(zip[eocd] === 0x50 && zip[eocd + 1] === 0x4b && zip[eocd + 2] === 0x05 && zip[eocd + 3] === 0x06)) eocd--;
    const withComment = new Uint8Array(zip.length + comment.length);
    withComment.set(zip);
    withComment[eocd + 20] = comment.length & 0xff;
    withComment[eocd + 21] = (comment.length >> 8) & 0xff;
    withComment.set(comment, zip.length);

    const list = Archive.zipList(withComment);
    assert.strictEqual(list.comment, "packed by the test suite");
    const opened = await Archive.open(withComment);
    assert.strictEqual(opened.comment, "packed by the test suite");
    assert.strictEqual(textOf(await opened.entries[0].getBytes()), "a\n");
  });

  await test("a Unix mode in a ZIP's external attributes is read", async () => {
    const { MODES_ZIP } = require("./tests/fixtures.js");
    const list = Archive.zipList(MODES_ZIP);
    const run = list.find(e => e.name === "run.sh");
    const plain = list.find(e => e.name === "plain.txt");
    assert.strictEqual(run.mode & 0o777, 0o755);
    assert.strictEqual(plain.mode & 0o777, 0o644);

    const opened = await Archive.open(new Uint8Array(MODES_ZIP));
    assert.strictEqual(opened.entries.find(e => e.path === "run.sh").mode & 0o777, 0o755);
    assert.strictEqual(textOf(await opened.entries.find(e => e.path === "run.sh").getBytes()), "echo hi\n");
  });

  await test("a TAR keeps the mode it was given", () => {
    const tar = Archive.tarWrite([{ name: "run.sh", data: bytesOf("#!/bin/sh\n"), mode: 0o755 }]);
    const entries = Archive.tarRead(tar);
    assert.strictEqual(entries[0].mode & 0o777, 0o755);
  });

  await test("split volumes are joined in order and open as one archive", async () => {
    /* Built the way Info-ZIP does it: the stream cut into volumes, every volume
       after the first prefixed with PK\x07\x08, and the directory offset left
       pointing into the last volume rather than at the joined stream. */
    const files = [
      { name: "one.txt", data: bytesOf("first\n") },
      { name: "two.txt", data: bytesOf("second\n") }
    ];
    const whole = Uint8Array.from(await Export.zipCompressed(files));
    const cut = Math.floor(whole.length / 2);
    const first = whole.subarray(0, cut);
    const second = whole.subarray(cut);

    /* The EOCD sits at the end of the last volume; make its offset disk-relative. */
    const tail = new Uint8Array(second.length);
    tail.set(second);
    let eocd = tail.length - 22;
    while (eocd >= 0 && !(tail[eocd] === 0x50 && tail[eocd + 1] === 0x4b && tail[eocd + 2] === 0x05 && tail[eocd + 3] === 0x06)) eocd--;
    const cdOffset = (tail[eocd + 16] | (tail[eocd + 17] << 8) | (tail[eocd + 18] << 16) | (tail[eocd + 19] << 24)) >>> 0;
    const relative = cdOffset - cut;
    tail[eocd + 16] = relative & 0xff;
    tail[eocd + 17] = (relative >> 8) & 0xff;
    tail[eocd + 18] = (relative >> 16) & 0xff;
    tail[eocd + 19] = (relative >> 24) & 0xff;

    const marked = new Uint8Array(4 + tail.length);
    marked.set([0x50, 0x4b, 0x07, 0x08], 0);
    marked.set(tail, 4);

    const joined = Archive.joinVolumes([
      { name: "set.z01", data: first },
      { name: "set.zip", data: marked }
    ]);
    assert.strictEqual(joined.joined.length, 1);
    assert.strictEqual(joined.joined[0].volumes, 2);
    assert.strictEqual(joined.joined[0].name, "set.zip");

    const opened = await Archive.open(joined.joined[0].data);
    assert.deepStrictEqual(opened.entries.map(e => e.path).sort(), ["one.txt", "two.txt"]);
    assert.strictEqual(textOf(await opened.entries.find(e => e.path === "one.txt").getBytes()), "first\n");
  });

  await test("a lone .zip is not mistaken for a volume set", () => {
    const solo = Archive.joinVolumes([{ name: "solo.zip", data: bytesOf("PK") }]);
    assert.strictEqual(solo.joined.length, 0);
    assert.strictEqual(solo.rest.length, 1);
    const generic = Archive.joinVolumes([
      { name: "pack.001", data: bytesOf("a") },
      { name: "pack.002", data: bytesOf("b") }
    ]);
    assert.strictEqual(generic.joined.length, 1);
    assert.strictEqual(generic.joined[0].name, "pack.zip");
  });

  await test("the entry list filters and sorts as asked", () => {
    const entries = [
      { path: "b.txt", size: 10 },
      { path: "a/deep.csv", size: 300 },
      { path: "a/deep.txt", size: 20 }
    ];
    assert.deepStrictEqual(LIB.visible(entries, "deep", "name").map(e => e.path), ["a/deep.csv", "a/deep.txt"]);
    assert.deepStrictEqual(LIB.visible(entries, "", "size").map(e => e.path), ["a/deep.csv", "a/deep.txt", "b.txt"]);
    assert.deepStrictEqual(LIB.visible(entries, "DEEP", "size-asc").map(e => e.path), ["a/deep.txt", "a/deep.csv"]);
    assert.deepStrictEqual(LIB.visible(entries, "nothing", "name"), []);

    /* Ties: two entries the same size, in both size orders and by name. */
    const tied = [{ path: "b.txt", size: 5 }, { path: "a.txt", size: 5 }, { path: "c.txt", size: 5 }];
    assert.strictEqual(LIB.visible(tied, "", "size").length, 3);
    assert.strictEqual(LIB.visible(tied, "", "size-asc").length, 3);
    assert.deepStrictEqual(LIB.visible(tied, "", "name").map(e => e.path), ["a.txt", "b.txt", "c.txt"]);

    /* A sample of a file with no size at all. */
    assert.deepStrictEqual(LIB.sampleOffsets(0), [[0, 0]]);
  });

  await test("a sample comes from the head, middle and tail of a large file", () => {
    assert.deepStrictEqual(LIB.sampleOffsets(100), [[0, 100]]);
    const ranges = LIB.sampleOffsets(10 * 1024 * 1024);
    assert.strictEqual(ranges.length, 3);
    assert.strictEqual(ranges[0][0], 0);
    assert.ok(ranges[1][0] > ranges[0][1]);
    assert.strictEqual(ranges[2][1], 10 * 1024 * 1024);
  });

  await test("an error carries a next step, and an unknown one carries none", () => {
    assert.match(LIB.nextStep("notes.txt is password-protected. Enter the password to open it."), /Password/);
    assert.match(LIB.nextStep("This ZIP is truncated."), /incomplete/);
    assert.match(LIB.nextStep("entry is stored with Zstandard (method 93)"), /7-Zip|kosh/);
    assert.strictEqual(LIB.nextStep("something nobody predicted"), "");
  });

  await test("the manifest is assembled from what came out", () => {
    const manifest = LIB.manifestOf(
      { version: "1.0.0", source: ["a.zip"], format: "zip" },
      [{ path: "a.txt", size: 3, crc32: 1, sha256: "ab" }]
    );
    assert.strictEqual(manifest.tool, "smlz");
    assert.strictEqual(manifest.entries[0].sha256, "ab");
    assert.ok(manifest.created);
  });

  await test("a local header that disagrees with the directory is flagged", async () => {
    const zip = Uint8Array.from(await Export.zipCompressed([{ name: "a.txt", data: bytesOf("hello\n") }]));
    const clean = Archive.zipList(zip);
    assert.strictEqual(clean[0].crcMismatch, false);
    assert.strictEqual(clean[0].localCrc, clean[0].crc);

    /* Change the CRC in the local header only: the bytes and the directory stay. */
    const tampered = zip.slice();
    tampered[clean[0].localOffset + 14] ^= 0xff;
    const list = Archive.zipList(tampered);
    assert.strictEqual(list[0].crcMismatch, true);
    assert.strictEqual(list[0].crc, clean[0].crc);

    const opened = await Archive.open(tampered);
    assert.strictEqual(opened.entries[0].crcMismatch, true);
  });

  await test("a gzip header's own fields are reported", async () => {
    const stream = await Archive.gzipNamed("note.txt", bytesOf("hi\n"));
    const info = Archive.gzipInfo(stream);
    assert.strictEqual(info.os, 3);            /* Unix, as the writer sets */
    assert.strictEqual(info.extraFlags, 0);    /* the platform sets neither fast nor max */
    const opened = await Archive.open(stream);
    assert.strictEqual(opened.gzip.name, "note.txt");
    assert.strictEqual(opened.gzip.os, 3);
    assert.ok(opened.gzip.mtime instanceof Date);
  });

  await test("a raw DEFLATE stream reads without its wrapper", async () => {
    const payload = bytesOf("no wrapper here\n");
    const raw = await Archive.deflateRaw(payload);
    const wrapped = await Archive.deflate(payload);
    assert.notStrictEqual(raw.length, wrapped.length);
    for (const stream of [raw, wrapped]) {
      const opened = await Archive.open(stream);
      assert.strictEqual(textOf(await opened.entries[0].getBytes()), "no wrapper here\n");
    }
  });

  await test("an empty file is described as empty, not as a format nobody knows", async () => {
    await assert.rejects(Archive.open(new Uint8Array(0)), /empty — there is nothing in it to unpack/);
    const kind = Archive.detect(new Uint8Array(0));
    assert.strictEqual(kind.format, "empty");
    assert.ok(kind.reason);
  });

  await test("the ziptastic hint is only for a ziptastic file", () => {
    const unknown = Archive.detect(bytesOf("plain text, no signature at all"));
    assert.match(LIB.nextStep(unknown.reason), /really is the archive/);
    assert.strictEqual(LIB.nextStep("This is a ziptastic .dr stream. Its codecs live elsewhere."),
      "ziptastic decodes .dr streams; heavenzip runs a whole pipeline.");
  });

  await test("a format SMLZ cannot read says who can, and links there", () => {
    const SIBLINGS = [
      "https://github.com/drsamonline/ziptastic",
      "https://github.com/drsamonline/kosh"
    ];
    /* Only .dr is decoded by a fleet member (ziptastic). kosh extracts the tar
       wrappers and inspects the rest; the bare streams belong to their own tools. */
    const cases = [
      ["chce", [0x43, 0x48, 0x43, 0x45], "ziptastic"],
      ["7z", [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], "kosh"],
      ["xz", [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00], "kosh"],
      ["zstd", [0x28, 0xb5, 0x2f, 0xfd], "kosh"],
      ["bzip2", [0x42, 0x5a, 0x68, 0x39], "kosh"],
      ["lz4", [0x04, 0x22, 0x4d, 0x18], "kosh"],
      ["cab", [0x4d, 0x53, 0x43, 0x46], "kosh"],
      ["xar", [0x78, 0x61, 0x72, 0x21], "kosh"],
      ["cpio", [0x30, 0x37, 0x30, 0x37, 0x30, 0x31], "kosh"]
    ];

    for (const [name, magic, sibling] of cases) {
      const kind = Archive.detect(Uint8Array.from(magic));
      assert.strictEqual(kind.format, name, `${name} was read as ${kind.format}`);
      assert.ok(kind.decodable === false, `${name} should not claim to be decodable`);
      assert.strictEqual(kind.toolLabel, sibling, `${name} points at ${kind.toolLabel}`);
      assert.ok(SIBLINGS.indexOf(kind.tool) !== -1, `${name} links to ${kind.tool}, which is not a known sibling`);
      assert.ok(kind.reason && kind.reason.length > 20, `${name} gives no reason`);
    }

    /* A reason must name the tool that actually does the job, not a sibling that
       happens to exist — that is how the first version of this went wrong. */
    for (const [name, magic] of cases) {
      const kind = Archive.detect(Uint8Array.from(magic));
      const named = /ziptastic|kosh|7-Zip|xz|zstd|lz4|bzip2|unrar/.test(kind.reason);
      assert.ok(named, `${name} names no tool in its reason: ${kind.reason}`);
    }

    /* The same handoff must survive the trip through open(), which is what the page sees. */
    return Archive.open(Uint8Array.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 0, 0, 0])).then(
      () => { throw new Error("a 7z opened, which it should not"); },
      error => {
        assert.strictEqual(error.format, "7z");
        assert.strictEqual(error.toolLabel, "kosh");
        assert.ok(SIBLINGS.indexOf(error.tool) !== -1);
      }
    );
  });

  await test("every language says the same things, and the page asks for real keys", () => {
    /* strings.js wants a window; give it one and read the table back. */
    const sandbox = { window: {} };
    new Function("window", fs.readFileSync("./strings.js", "utf8"))(sandbox.window);
    const table = sandbox.window.I18N.strings;
    const english = Object.keys(table.en).sort();

    for (const language of Object.keys(table)) {
      const keys = Object.keys(table[language]).sort();
      assert.deepStrictEqual(keys, english, `${language} has ${keys.length} keys, en has ${english.length}`);
      for (const key of keys) {
        assert.ok(String(table[language][key]).trim().length > 0, `${language}: ${key} is empty`);
      }
    }

    /* A misspelt data-i18n shows the raw key to the reader. */
    for (const page of ["index.html", "pending.html", "404.html"]) {
      if (!fs.existsSync(page)) continue;
      const html = fs.readFileSync(page, "utf8");
      for (const [, key] of html.matchAll(/data-i18n="([^"]+)"/g)) {
        assert.ok(english.indexOf(key) !== -1, `${page} asks for "${key}", which is not a string`);
      }
    }
    assert.ok(english.length > 30, "the table has only " + english.length + " strings");
  });

  await test("human sizes read the way people say them", () => {
    assert.strictEqual(Archive.human(512), "512 B");
    assert.strictEqual(Archive.human(1536), "1.5 KB");
    assert.strictEqual(Archive.human(5 * 1024 * 1024), "5.0 MB");
    assert.strictEqual(Archive.human(null), "—");
  });

  console.log("\n" + passed + " passed, " + failures.length + " failed");
  counts.record("test-node", passed, failures.length);
  if (failures.length) process.exit(1);
})();
