/* tools/bench.js — what this engine actually achieves, measured.
 *
 *   node tools/bench.js            # print the table
 *   node tools/bench.js --write    # rewrite the table inside docs/FINDINGS.md
 *
 * The corpus is generated here rather than downloaded, so the numbers can be
 * reproduced on any machine: the absolute times will differ, the sizes will not.
 *
 * What it measures: the four things this app can produce, on five kinds of file.
 * What it does not measure: any codec smlz does not ship. ziptastic's numbers
 * belong to ziptastic and are quoted there, not here.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const Archive = require("../archive.js");
const Export = require("../vendor/export-kit.js");

const ROOT = path.join(__dirname, "..");
const FINDINGS = path.join(ROOT, "docs", "FINDINGS.md");
const BEGIN = "<!-- bench:start -->";
const TOLERANCE = 3;   /* percentage points of the original size */
const END = "<!-- bench:end -->";

/* Deterministic pseudo-random bytes: a generator, not Math.random, so the same
   corpus is produced on every run. */
function noise(bytes) {
  const out = new Uint8Array(bytes);
  let seed = 0x2545f491;
  for (let i = 0; i < bytes; i++) {
    seed ^= seed << 13; seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5; seed >>>= 0;
    out[i] = seed & 0xff;
  }
  return out;
}

function prose(bytes) {
  const words = ("the archive is a container of entries and each entry carries a name a size a crc "
    + "and the bytes themselves so a reader can find one without walking the whole file ").split(" ");
  const parts = [];
  let n = 0, i = 0;
  while (n < bytes) {
    const line = words[(i * 7) % words.length] + " " + words[(i * 13) % words.length] + " "
      + words[(i * 29) % words.length] + " " + (i % 97) + "\n";
    parts.push(line);
    n += line.length;
    i++;
  }
  return new TextEncoder().encode(parts.join(""));
}

function csv(rows) {
  const lines = ["id,name,quantity,unit_price,note"];
  for (let i = 0; i < rows; i++) {
    lines.push(`${i},item-${i % 500},${(i * 37) % 900},${(i % 1000) / 100},${i % 11 === 0 ? "restock" : ""}`);
  }
  return new TextEncoder().encode(lines.join("\n") + "\n");
}

function json(bytes) {
  const rows = [];
  let n = 0, i = 0;
  while (n < bytes) {
    const row = { id: i, kind: i % 3 ? "read" : "write", size: (i * 17) % 4096, tags: ["a", "b", i % 5] };
    rows.push(row);
    n += JSON.stringify(row).length + 1;
    i++;
  }
  return new TextEncoder().encode(JSON.stringify(rows));
}

async function timed(fn) {
  const started = process.hrtime.bigint();
  const result = await fn();
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const size = result instanceof Uint8Array ? result.length : result;
  return { size, ms };
}

async function main() {
  const corpus = [
    { name: "prose 2 MB", data: prose(2 * 1024 * 1024), kind: "text" },
    { name: "csv 1 MB", data: csv(16000), kind: "text" },
    { name: "json 1 MB", data: json(1024 * 1024), kind: "text" },
    { name: "random 1 MB", data: noise(1024 * 1024), kind: "incompressible" },
    /* A gzip of noise is already compressed *and* incompressible, which is the
       honest "packing this again buys nothing" case. */
    { name: "gzip of noise 1 MB", data: await Archive.gzip(noise(1024 * 1024)), kind: "incompressible" }
  ];

  const rows = [];
  for (const item of corpus) {
    const files = [{ name: "sample", data: item.data }];
    const zip = await timed(() => Export.zipCompressed(files));
    const stored = await timed(() => Export.zip(files));
    const tar = await timed(() => Archive.tarWrite(files));
    const tgz = await timed(async () => Archive.gzip(Archive.tarWrite(files)));
    const gz = await timed(() => Archive.gzip(item.data));

    const pct = size => ((size / item.data.length) * 100).toFixed(1) + "%";
    rows.push({
      name: item.name,
      original: item.data.length,
      zip: `${pct(zip.size)} (${zip.ms.toFixed(0)} ms)`,
      store: pct(stored.size),
      tar: pct(tar.size),
      tgz: `${pct(tgz.size)} (${tgz.ms.toFixed(0)} ms)`,
      gz: pct(gz.size)
    });
  }

  const live = {};
  rows.forEach(row => { live[row.name] = parseFloat(row.zip); });

  const head = "| file | original | ZIP deflate | ZIP store | TAR | TAR.GZ | GZIP |\n"
    + "|---|---|---|---|---|---|---|";
  const body = rows.map(r => `| ${r.name} | ${(r.original / 1024).toFixed(0)} KB | ${r.zip} | ${r.store} | ${r.tar} | ${r.tgz} | ${r.gz} |`).join("\n");
  const stamp = `Measured ${new Date().toISOString().slice(0, 10)} on Node ${process.versions.node} / ${process.platform}-${process.arch}. Sizes are the share of the original; times are one run, not a benchmark.`;
  const block = `${BEGIN}\n${head}\n${body}\n\n${stamp}\n${END}`;

  if (process.argv.includes("--check")) {
    /* The table in FINDINGS.md is a claim about the engine. Recompute and compare:
       a change in the engine that quietly costs ten points of ratio should fail a
       build, and nothing else in CI would notice. */
    const committed = fs.readFileSync(FINDINGS, "utf8");
    const block = committed.slice(committed.indexOf(BEGIN) + BEGIN.length, committed.indexOf(END));
    const rows = block.split("\n").filter(line => line.startsWith("| ") && !line.startsWith("| file"));
    const expected = {};
    rows.forEach(line => {
      const cells = line.split("|").map(cell => cell.trim());
      expected[cells[1]] = parseFloat(cells[3]);   /* the ZIP deflate column */
    });

    const problems = [];

    /* A corpus entry added without re-running --write leaves the table short, and
       every committed row would still be within tolerance. */
    const liveRows = Object.keys(live).length;
    if (liveRows !== rows.length) {
      problems.push(`the table has ${rows.length} row(s), the corpus has ${liveRows} — run --write`);
    }
    rows.forEach((line, index) => {
      const cells = line.split("|").map(cell => cell.trim());
      const name = cells[1];
      const want = expected[name];
      const got = parseFloat(rows[index] && live[name] ? live[name] : "NaN");
      if (Number.isNaN(want) || Number.isNaN(got)) return;
      if (Math.abs(got - want) > TOLERANCE) {
        problems.push(`${name}: the table says ${want}%, this run measures ${got}%`);
      }
    });

    if (problems.length) {
      problems.forEach(problem => console.log("  FAIL " + problem));
      console.log(`\n${problems.length} problem(s) between the table and the engine`);
      process.exit(1);
    }
    console.log(`every row is within ${TOLERANCE} points of the committed table`);
    return;
  }

  if (process.argv.includes("--write")) {
    const current = fs.readFileSync(FINDINGS, "utf8");
    if (!current.includes(BEGIN) || !current.includes(END)) {
      throw new Error("docs/FINDINGS.md has no bench block to replace");
    }
    const next = current.slice(0, current.indexOf(BEGIN)) + block + current.slice(current.indexOf(END) + END.length);
    fs.writeFileSync(FINDINGS, next);
    console.log("wrote the table into docs/FINDINGS.md");
  } else {
    console.log(block);
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
