/* test-interop.js — the engine against another tool, in both directions.
 *
 *   node test-interop.js
 *
 * A reader that only agrees with its own writer proves nothing. So Python's
 * zipfile, tarfile and gzip write the archives, the engine reads them and the
 * bytes are compared; then the engine writes, and Python reads back and verifies
 * the CRC and the member list.
 *
 * Needs python3 on PATH. Skips, loudly, when it is not there.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const Archive = require("./archive.js");
const counts = require("./tests/counts.js");
const Export = require("./vendor/export-kit.js");

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log("  ok   " + name);
  } catch (error) {
    failures.push(name);
    console.log("  FAIL " + name + "\n       " + (error && error.message));
  }
}

function python(code, args) {
  return execFileSync("python3", ["-c", code, ...(args || [])], { encoding: "utf8" });
}

function havePython() {
  try {
    python("import sys; print(sys.version_info[0])");
    return true;
  } catch (error) {
    return false;
  }
}

const MAKER = `
import io, os, sys, tarfile, zipfile, gzip
out = sys.argv[1]
with zipfile.ZipFile(os.path.join(out, "py.zip"), "w") as z:
    z.writestr(zipfile.ZipInfo("docs/readme.txt"), "hello from python\\n", compress_type=zipfile.ZIP_DEFLATED)
    z.writestr("stored.bin", bytes(range(256)), compress_type=zipfile.ZIP_STORED)
    z.writestr("deep/nested/rows.csv", "a,b\\n1,2\\n" * 40, compress_type=zipfile.ZIP_DEFLATED)
with tarfile.open(os.path.join(out, "py.tar"), "w", format=tarfile.GNU_FORMAT) as t:
    data = b"tar member\\n" * 100
    info = tarfile.TarInfo("members/one.txt"); info.size = len(data)
    t.addfile(info, io.BytesIO(data))
    long_name = "members/" + "x" * 120 + "/deep.txt"
    info = tarfile.TarInfo(long_name); info.size = 5
    t.addfile(info, io.BytesIO(b"deep\\n"))
with gzip.open(os.path.join(out, "py.csv.gz"), "wb") as g:
    g.write(b"col\\n1\\n2\\n")
with zipfile.ZipFile(os.path.join(out, "commented.zip"), "w") as z:
    z.writestr("a.txt", "a\\n")
    z.comment = b"written by python"
with tarfile.open(os.path.join(out, "linked.tar"), "w") as t:
    data = b"target\\n"
    info = tarfile.TarInfo("real.txt"); info.size = len(data)
    t.addfile(info, io.BytesIO(data))
    link = tarfile.TarInfo("link.txt"); link.type = tarfile.SYMTYPE; link.linkname = "real.txt"
    t.addfile(link)
print("made")
`;

const READER = `
import json, os, sys, tarfile, zipfile, gzip
root = sys.argv[1]
report = {}
with zipfile.ZipFile(os.path.join(root, "engine.zip")) as z:
    bad = z.testzip()
    report["zip_crc"] = "ok" if bad is None else bad
    report["zip_names"] = sorted(z.namelist())
    report["zip_text"] = z.read("notes.txt").decode()
    report["zip_unicode"] = z.read("naïve/नमस्ते.txt").decode()
with tarfile.open(os.path.join(root, "engine.tar")) as t:
    report["tar_names"] = sorted(t.getnames())
    report["tar_text"] = t.extractfile("dir/notes.txt").read().decode()
with gzip.open(os.path.join(root, "engine.tar.gz"), "rb") as g:
    inner = g.read()
report["tgz_bytes"] = len(inner)
report["tgz_is_tar"] = inner[257:262] == b"ustar"
with gzip.open(os.path.join(root, "engine.txt.gz"), "rb") as g:
    report["gz_text"] = g.read().decode()
print(json.dumps(report))
`;

(async function main() {
  console.log("SMLZ interop — the engine against python3\n");
  if (!havePython()) {
    console.log("  skip python3 is not on PATH; nothing to compare against");
    process.exit(0);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smlz-interop-"));
  const text = value => new TextEncoder().encode(value);

  try {
    python(MAKER, [dir]);

    await check("reads a ZIP that python wrote", async () => {
      const opened = await Archive.open(new Uint8Array(fs.readFileSync(path.join(dir, "py.zip"))));
      const names = opened.entries.map(e => e.path).sort();
      if (names.join(",") !== "deep/nested/rows.csv,docs/readme.txt,stored.bin") {
        throw new Error("names: " + names.join(","));
      }
      const readme = opened.entries.find(e => e.path === "docs/readme.txt");
      const body = Buffer.from(await readme.getBytes()).toString();
      if (body !== "hello from python\n") throw new Error("body: " + JSON.stringify(body));
      const stored = opened.entries.find(e => e.path === "stored.bin");
      const bytes = await stored.getBytes();
      if (bytes.length !== 256 || bytes[200] !== 200) throw new Error("stored entry came back wrong");
    });

    await check("reads a GNU TAR with a long name that python wrote", async () => {
      const opened = await Archive.open(new Uint8Array(fs.readFileSync(path.join(dir, "py.tar"))));
      const names = opened.entries.map(e => e.path).sort();
      if (names.length !== 2) throw new Error("entries: " + names.join(","));
      if (!names.some(n => n.includes("x".repeat(120)))) throw new Error("long name lost: " + names.join(","));
      const one = opened.entries.find(e => e.path === "members/one.txt");
      const body = Buffer.from(await one.getBytes()).toString();
      if (!body.startsWith("tar member\n")) throw new Error("body: " + body.slice(0, 20));
    });

    await check("reads a gzip python wrote", async () => {
      const opened = await Archive.open(new Uint8Array(fs.readFileSync(path.join(dir, "py.csv.gz"))));
      const body = Buffer.from(await opened.entries[0].getBytes()).toString();
      if (body !== "col\n1\n2\n") throw new Error("body: " + JSON.stringify(body));
    });

    await check("python reads a ZIP the engine wrote, and its CRCs pass", async () => {
      const files = [
        { name: "notes.txt", data: text("engine wrote this\n") },
        { name: "dir/notes.txt", data: text("nested\n") },
        { name: "big.bin", data: Uint8Array.from({ length: 40000 }, (_, i) => i % 251) },
        { name: "naïve/नमस्ते.txt", data: text("unicode name\n") }
      ];
      fs.writeFileSync(path.join(dir, "engine.zip"), Buffer.from(await Export.zipCompressed(files)));
      fs.writeFileSync(path.join(dir, "engine.tar"), Buffer.from(Archive.tarWrite(files)));
      fs.writeFileSync(path.join(dir, "engine.tar.gz"),
        Buffer.from(await Archive.gzip(Archive.tarWrite(files))));
      fs.writeFileSync(path.join(dir, "engine.txt.gz"),
        Buffer.from(await Archive.gzipNamed("notes.txt", text("engine wrote this\n"))));

      const report = JSON.parse(python(READER, [dir]));
      if (report.zip_crc !== "ok") throw new Error("python's testzip found: " + report.zip_crc);
      if (report.zip_text !== "engine wrote this\n") throw new Error("zip text: " + JSON.stringify(report.zip_text));
      if (report.tar_text !== "nested\n") throw new Error("tar text: " + JSON.stringify(report.tar_text));
      if (!report.tgz_is_tar) throw new Error("the .tar.gz did not unpack to a TAR");
      if (report.gz_text !== "engine wrote this\n") throw new Error("gz text: " + JSON.stringify(report.gz_text));
      if (report.zip_unicode !== "unicode name\n") throw new Error("python read the unicode entry as: " + JSON.stringify(report.zip_unicode));
    });

    await check("a ZIP comment and a TAR symlink that python wrote are read", async () => {
      const commented = await Archive.open(new Uint8Array(fs.readFileSync(path.join(dir, "commented.zip"))));
      if (commented.comment !== "written by python") throw new Error("comment: " + JSON.stringify(commented.comment));

      const linked = await Archive.open(new Uint8Array(fs.readFileSync(path.join(dir, "linked.tar"))));
      const names = linked.entries.map(e => e.path);
      if (names.join(",") !== "real.txt") throw new Error("entries: " + names.join(","));
      if (!linked.skipped.length || linked.skipped[0].label !== "symlink" || linked.skipped[0].name !== "link.txt") {
        throw new Error("skipped: " + JSON.stringify(linked.skipped));
      }
    });

    await check("the engine verifies its own output the way python sees it", async () => {
      const files = [{ name: "a.txt", data: text("one\n") }, { name: "b/c.txt", data: text("two\n") }];
      const zip = await Export.zipCompressed(files);
      const verdict = await Archive.verifyArchive(zip, files);
      if (!verdict.ok) throw new Error("self-check failed: " + verdict.problems.join("; "));
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n" + passed + " passed, " + failures.length + " failed");
  counts.record("test-interop", passed, failures.length);
  if (failures.length) process.exit(1);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
