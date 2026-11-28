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
const Archive = require("./archive.js");
const Export = require("./vendor/export-kit.js");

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

  await test("human sizes read the way people say them", () => {
    assert.strictEqual(Archive.human(512), "512 B");
    assert.strictEqual(Archive.human(1536), "1.5 KB");
    assert.strictEqual(Archive.human(5 * 1024 * 1024), "5.0 MB");
    assert.strictEqual(Archive.human(null), "—");
  });

  console.log("\n" + passed + " passed, " + failures.length + " failed");
  if (failures.length) process.exit(1);
})();
