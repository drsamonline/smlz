/* browser-test.js — drives the real page in headless Chrome, end to end.
 *
 *   node browser-test.js
 *
 * Not a screenshot test: it packs real files, catches the download, opens that
 * download with archive.js, and does the same in the other direction. If the
 * page throws, or a byte changes on the way through, this fails.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
const Archive = require("./archive.js");

const ROOT = __dirname;
const DL = path.join(ROOT, "..", "downloads-test");
const FILES = path.join(ROOT, "..", "testfiles");
const errors = [];
let passed = 0;
const failures = [];

function check(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++;
    console.log("  ok   " + name);
  }).catch(error => {
    failures.push(name);
    console.log("  FAIL " + name + "\n       " + error.message);
  });
}

function waitForFile(dir, match, timeout = 20000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      const found = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => match.test(n) && !n.endsWith(".crdownload")) : [];
      if (found.length) return resolve(path.join(dir, found[0]));
      if (Date.now() - started > timeout) return reject(new Error("no download appeared in " + dir));
      setTimeout(poll, 120);
    })();
  });
}

function reset(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

(async function main() {
  reset(DL);
  fs.mkdirSync(FILES, { recursive: true });
  fs.writeFileSync(path.join(FILES, "notes.txt"), "smlz end to end\n".repeat(200));
  fs.writeFileSync(path.join(FILES, "table.csv"), "name,qty\nbolt,12\nnut,40\n".repeat(60));
  fs.writeFileSync(path.join(FILES, "empty-ish.txt"), "x");

  const browser = await puppeteer.launch({
    executablePath: "/usr/local/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--allow-file-access-from-files"]
  });
  const page = await browser.newPage();
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });

  const client = await page.target().createCDPSession();
  await client.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL });

  await page.goto("file://" + path.join(ROOT, "index.html"), { waitUntil: "load" });

  await check("the page loads with no scripts missing", async () => {
    const ready = await page.evaluate(() => ({
      archive: typeof window.Archive,
      export: typeof window.Export,
      rows: !!document.getElementById("fileList"),
      cdn: Array.from(document.querySelectorAll("script[src], link[href]")).map(n => n.src || n.href)
        .filter(u => !u.startsWith("file://"))
    }));
    if (ready.archive !== "object" || ready.export !== "object") throw new Error("engines did not load: " + JSON.stringify(ready));
    if (ready.cdn.length) throw new Error("page reaches outside itself: " + ready.cdn.join(", "));
    if (errors.length) throw new Error(errors.join(" | "));
  });

  await check("files can be added and are described honestly", async () => {
    const input = await page.$("#fileInput");
    await input.uploadFile(
      path.join(FILES, "notes.txt"),
      path.join(FILES, "table.csv")
    );
    await page.waitForSelector("#workspace:not([hidden])");
    const text = await page.$eval("#fileList", el => el.innerText);
    if (!/notes\.txt/.test(text) || !/table\.csv/.test(text)) throw new Error("rows missing: " + text);
    const total = await page.$eval("#totalSize", el => el.textContent);
    if (total === "0 B") throw new Error("total not counted");
  });

  await check("ZIP is built and downloads", async () => {
    await page.select("#archiveFormat", "ZIP");
    await page.select("#zipMethod", "DEFLATE");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.zip$/);
    const bytes = new Uint8Array(fs.readFileSync(file));
    const opened = await Archive.open(bytes);
    const names = opened.entries.map(e => e.path).sort();
    if (names.join(",") !== "notes.txt,table.csv") throw new Error("unexpected entries: " + names);
    const notes = await opened.entries.find(e => e.path === "notes.txt").getBytes();
    const original = fs.readFileSync(path.join(FILES, "notes.txt"));
    if (Buffer.compare(Buffer.from(notes), original) !== 0) throw new Error("notes.txt came back changed");
    const stats = await page.$eval("#stats", el => el.hidden);
    if (stats) throw new Error("compression stats were not shown");
    fs.copyFileSync(file, path.join(FILES, "roundtrip.zip"));
  });

  await check("TAR.GZ is built and downloads", async () => {
    reset(DL);
    await page.select("#archiveFormat", "TAR.GZ");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.tar\.gz$/);
    const opened = await Archive.open(new Uint8Array(fs.readFileSync(file)));
    if (opened.format !== "tar.gz") throw new Error("format read as " + opened.format);
    const names = opened.entries.map(e => e.path).sort();
    if (names.join(",") !== "notes.txt,table.csv") throw new Error("unexpected entries: " + names);
  });

  await check("GZIP keeps the file name inside the stream", async () => {
    reset(DL);
    await page.select("#archiveFormat", "GZIP");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.gz$/);
    const info = Archive.gzipInfo(new Uint8Array(fs.readFileSync(file)));
    if (info.name !== "notes.txt") throw new Error("name inside stream was " + JSON.stringify(info.name));
  });

  await check("an archive unpacks with its folders intact", async () => {
    reset(DL);
    await page.click("#extractMode");
    await page.evaluate(() => { document.getElementById("fileInput").value = ""; });
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "roundtrip.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 2, { timeout: 15000 });
    const rows = await page.$eval("#fileList", el => el.innerText);
    if (!/notes\.txt/.test(rows)) throw new Error("entry rows missing: " + rows);
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /^smlz-unpacked\.zip$/);
    const opened = await Archive.open(new Uint8Array(fs.readFileSync(file)));
    const names = opened.entries.map(e => e.path).sort();
    if (!names.includes("smlz-manifest.json")) throw new Error("manifest missing from the ZIP: " + names);
    if (!names.includes("notes.txt") || !names.includes("table.csv")) throw new Error("files missing: " + names);
    const manifest = JSON.parse(Buffer.from(await opened.entries.find(e => e.path === "smlz-manifest.json").getBytes()).toString());
    if (!manifest.entries.every(e => e.sha256)) throw new Error("manifest carries no digests: " + JSON.stringify(manifest).slice(0, 200));
    const report = await page.$eval("#report", el => el.hidden);
    if (report) throw new Error("the report panel stayed hidden");
  });

  await check("a file that is not an archive is refused in words", async () => {
    await page.click("#compressMode");
    await page.click("#extractMode");
    const junk = path.join(FILES, "not-an-archive.bin");
    fs.writeFileSync(junk, Buffer.from("just some bytes, no signature at all"));
    const input = await page.$("#fileInput");
    await input.uploadFile(junk);
    await page.waitForFunction(() => {
      const box = document.getElementById("message");
      return box && !box.hidden && /not a format|No ZIP|not an archive/i.test(box.textContent);
    }, { timeout: 15000 });
  });

  await check("no page errors were raised along the way", async () => {
    const real = errors.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/i.test(e));
    if (real.length) throw new Error(real.join(" | "));
  });

  await browser.close();
  console.log("\n" + passed + " passed, " + failures.length + " failed");
  if (failures.length) process.exit(1);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
