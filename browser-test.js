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
const http = require("http");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const Archive = require("./archive.js");
const counts = require("./tests/counts.js");
const { AES256_ZIP, PIXEL_PNG } = require("./tests/fixtures.js");

const ROOT = __dirname;
const DL = path.join(ROOT, "..", "downloads-test");
const FILES = path.join(ROOT, "..", "testfiles");
const errors = [];

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".png": "image/png",
  ".svg": "image/svg+xml", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8"
};

/* A static server for this one directory. The app is tested over file:// for most
   checks, but a service worker needs an origin and https-or-localhost, so the
   offline check gets a real one. */
function serve(root) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const clean = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html";
      const file = path.join(root, clean);
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404).end("not found");
        return;
      }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}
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

/* Wait until no job is running. Not "the button is clickable": it is legitimately
   disabled when nothing is selected, which is not the same thing as busy. */
async function settle(page) {
  /* The cancel button is shown for exactly as long as a job runs. The progress
     panel is not: it stays at 100% afterwards, showing the outcome, which is the
     behaviour we want and therefore not a signal of busy. */
  await page.waitForFunction(() => {
    const cancel = document.getElementById("cancelBtn");
    return !cancel || cancel.hidden;
  }, { timeout: 20000 }).catch(async error => {
    const state = await page.evaluate(() => ({
      cancelHidden: document.getElementById("cancelBtn").hidden,
      progressHidden: document.getElementById("progressWrap").hidden,
      status: document.getElementById("statusText").textContent,
      message: document.getElementById("message").textContent.slice(0, 90),
      button: document.getElementById("buttonText").textContent,
      rows: document.querySelectorAll("#fileList .row").length
    }));
    throw new Error("app never went idle: " + JSON.stringify(state));
  });
}

/* A download is complete when its size stops changing. Reading it as soon as the
   name appears is how a test reads half a file and blames the app. */
function readWhenComplete(file, timeout = 15000) {
  const started = Date.now();
  let last = -1;
  while (Date.now() - started < timeout) {
    if (fs.existsSync(file)) {
      const size = fs.statSync(file).size;
      if (size > 0 && size === last) return fs.readFileSync(file);
      last = size;
    }
  }
  throw new Error("download never settled: " + file);
}

/* A download is complete when the browser has stopped writing it. Copy only a
   file that has a size, and say so if it never gets one. */
function copyWhenComplete(src, dest, timeout = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (fs.existsSync(src) && fs.statSync(src).size > 0) {
      fs.copyFileSync(src, dest);
      if (fs.statSync(dest).size > 0) return dest;
    }
  }
  throw new Error("never got a complete copy of " + src);
}

/* Eight accessibility rules, run inside the page: no axe, no dependency, and a
   failure message that says what to fix rather than which rule number failed. */
async function a11y(page) {
  return page.evaluate(() => {
    const problems = [];
    const text = el => (el.textContent || "").trim();
    const name = el => (el.getAttribute("aria-label") || "").trim() || text(el) ||
      (el.getAttribute("aria-labelledby") ? "labelled" : "");

    if (!document.documentElement.getAttribute("lang")) problems.push("html has no lang");

    document.querySelectorAll("button").forEach(el => {
      if (!name(el)) problems.push("button with no accessible name: " + el.outerHTML.slice(0, 60));
    });

    document.querySelectorAll("input, select, textarea").forEach(el => {
      const labelled = el.getAttribute("aria-label") ||
        (el.id && document.querySelector(`label[for="${el.id}"]`)) ||
        el.closest("label");
      if (!labelled) problems.push("field with no label: " + (el.id || el.type));
    });

    document.querySelectorAll("img").forEach(el => {
      if (!el.hasAttribute("alt")) problems.push("image without alt: " + (el.getAttribute("src") || ""));
    });

    let previous = 0;
    document.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach(el => {
      const level = Number(el.tagName[1]);
      if (previous && level > previous + 1) problems.push(`heading jumps from h${previous} to h${level}: ${text(el).slice(0, 40)}`);
      previous = level;
    });

    const ids = {};
    document.querySelectorAll("[id]").forEach(el => { ids[el.id] = (ids[el.id] || 0) + 1; });
    Object.keys(ids).forEach(id => { if (ids[id] > 1) problems.push("duplicate id: " + id); });

    document.querySelectorAll("a[href]").forEach(el => {
      if (!name(el)) problems.push("link with no text: " + el.getAttribute("href"));
    });

    /* Contrast for visible text: walk up for the first opaque background. */
    const parse = value => {
      const match = /rgba?\(([^)]+)\)/.exec(value || "");
      if (!match) return null;
      const parts = match[1].split(",").map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] };
    };
    const luminance = colour => {
      const channel = value => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
    };
    /* Composite every background up the tree, alpha and all. Skipping anything
       translucent reads a half-transparent button as the page behind it, which is
       how this audit first reported white-on-white in forced colours. */
    const backgroundOf = el => {
      const layers = [];
      let node = el;
      while (node) {
        const colour = parse(getComputedStyle(node).backgroundColor);
        if (colour && colour.a > 0) layers.push(colour);
        node = node.parentElement;
      }
      let base = { r: 255, g: 255, b: 255 };
      for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        base = {
          r: Math.round(layer.r * layer.a + base.r * (1 - layer.a)),
          g: Math.round(layer.g * layer.a + base.g * (1 - layer.a)),
          b: Math.round(layer.b * layer.a + base.b * (1 - layer.a))
        };
      }
      return base;
    };
    const samples = [...document.querySelectorAll("p, small, b, h1, h2, h3, span, a, button, label, option, .tag, .note")].slice(0, 500);
    samples.forEach(el => {
      if (!text(el) || el.offsetParent === null) return;
      const style = getComputedStyle(el);
      const foreground = parse(style.color);
      if (!foreground) return;
      const background = backgroundOf(el);
      const lightest = Math.max(luminance(foreground), luminance(background));
      const darkest = Math.min(luminance(foreground), luminance(background));
      const ratio = (lightest + 0.05) / (darkest + 0.05);
      const size = parseFloat(style.fontSize);
      const bold = Number(style.fontWeight) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const floor = large ? 3 : 4.5;
      if (ratio < floor - 0.05) {
        problems.push(`contrast ${ratio.toFixed(2)} (needs ${floor}) on "${text(el).slice(0, 30)}"`);
      }
    });

    return problems;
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
  fs.writeFileSync(path.join(FILES, "encrypted-aes256.zip"), AES256_ZIP);

  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--allow-file-access-from-files"]
  });
  const { server, port } = await serve(ROOT);
  const origin = `http://127.0.0.1:${port}/`;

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
    const bytes = new Uint8Array(readWhenComplete(file));
    const opened = await Archive.open(bytes);
    const names = opened.entries.map(e => e.path).sort();
    if (names.join(",") !== "notes.txt,table.csv") throw new Error("unexpected entries: " + names);
    const notes = await opened.entries.find(e => e.path === "notes.txt").getBytes();
    const original = fs.readFileSync(path.join(FILES, "notes.txt"));
    if (Buffer.compare(Buffer.from(notes), original) !== 0) throw new Error("notes.txt came back changed");
    const stats = await page.$eval("#stats", el => el.hidden);
    if (stats) throw new Error("compression stats were not shown");
    copyWhenComplete(file, path.join(FILES, "roundtrip.zip"));
  });

  await check("TAR.GZ is built and downloads", async () => {
    reset(DL);
    await page.select("#archiveFormat", "TAR.GZ");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.tar\.gz$/);
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    if (opened.format !== "tar.gz") throw new Error("format read as " + opened.format);
    const names = opened.entries.map(e => e.path).sort();
    if (names.join(",") !== "notes.txt,table.csv") throw new Error("unexpected entries: " + names);
  });

  await check("GZIP keeps the file name inside the stream", async () => {
    reset(DL);
    await page.select("#archiveFormat", "GZIP");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.gz$/);
    const info = Archive.gzipInfo(new Uint8Array(readWhenComplete(file)));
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
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    const names = opened.entries.map(e => e.path).sort();
    if (!names.includes("smlz-manifest.json")) throw new Error("manifest missing from the ZIP: " + names);
    if (!names.includes("notes.txt") || !names.includes("table.csv")) throw new Error("files missing: " + names);
    const manifest = JSON.parse(Buffer.from(await opened.entries.find(e => e.path === "smlz-manifest.json").getBytes()).toString());
    if (!manifest.entries.every(e => e.sha256)) throw new Error("manifest carries no digests: " + JSON.stringify(manifest).slice(0, 200));
    const report = await page.$eval("#report", el => el.hidden);
    if (report) throw new Error("the report panel stayed hidden");
  });

  await check("the entry list can be filtered, sorted and read", async () => {
    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "roundtrip.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 2, { timeout: 15000 });

    await page.type("#filterText", "table");
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 1, { timeout: 5000 });
    const shown = await page.$eval("#fileList", el => el.innerText);
    if (!/table\.csv/.test(shown)) throw new Error("filter showed: " + shown);

    await page.$eval("#filterText", el => { el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 2, { timeout: 5000 });

    await page.select("#sortOrder", "size");
    const sizes = await page.$$eval("#fileList .row .num", els => els.map(el => el.textContent));
    if (sizes.length < 2) throw new Error("no sizes rendered");
    const counter = await page.$eval("#filterCount", el => el.textContent);
    if (!/entries|entry|shown/.test(counter)) throw new Error("count reads: " + counter);
  });

  await check("an entry can be left out of the unpack", async () => {
    reset(DL);
    await settle(page);
    const three = Archive.tarWrite([
      { name: "keep-one.txt", data: new TextEncoder().encode("one\n") },
      { name: "keep-two.txt", data: new TextEncoder().encode("two\n") },
      { name: "leave-me-out.txt", data: new TextEncoder().encode("three\n") }
    ]);
    if (!three || !three.length) throw new Error("the three-entry TAR fixture came out empty");
    fs.writeFileSync(path.join(FILES, "three.tar"), Buffer.from(three));
    if (!fs.statSync(path.join(FILES, "three.tar")).size) throw new Error("the three.tar fixture is 0 bytes on disk");
    await page.click("#extractMode");
    const picker = await page.$("#fileInput");
    await picker.uploadFile(path.join(FILES, "three.tar"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 3, { timeout: 15000 });

    await page.$$eval("#fileList .pick", els => {
      els[0].checked = false;
      els[0].dispatchEvent(new Event("change", { bubbles: true }));
    });
    const label = await page.$eval("#buttonText", el => el.textContent);
    if (!/\(2\/3\)/.test(label)) throw new Error("button reads: " + label);

    await page.click("#mainBtn");
    const file = await waitForFile(DL, /^smlz-unpacked\.zip$/);
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    const names = opened.entries.map(e => e.path).sort();
    if (names.includes("leave-me-out.txt")) throw new Error("the excluded entry was written: " + names);
    if (!names.includes("keep-one.txt") || !names.includes("keep-two.txt")) throw new Error("kept entries missing: " + names);
    if (!names.includes("smlz-manifest.json")) throw new Error("manifest missing: " + names);
  });

  await check("the archive is checked against its own contents before download", async () => {
    reset(DL);
    await settle(page);
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "notes.txt"), path.join(FILES, "table.csv"));
    await page.waitForSelector("#workspace:not([hidden])");
    await page.click("#mainBtn");
    await waitForFile(DL, /\.zip$/);
    const report = await page.$eval("#reportList", el => el.innerText);
    if (!/verified/.test(report)) throw new Error("no self-check line: " + report);
  });

  await check("a running job can be stopped", async () => {
    const big = path.join(FILES, "bulk.bin");
    if (!fs.existsSync(big)) {
      const chunk = Buffer.alloc(1024 * 1024);
      const out = fs.openSync(big, "w");
      for (let i = 0; i < 80; i++) { crypto.randomFillSync(chunk); fs.writeSync(out, chunk); }
      fs.closeSync(out);
    }
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(big);
    await page.waitForSelector("#workspace:not([hidden])");
    await page.waitForSelector("#mainBtn:not([disabled])", { timeout: 10000 });
    await page.click("#mainBtn");
    await page.waitForFunction(() => !document.getElementById("cancelBtn").hidden, { timeout: 10000 });
    await page.click("#cancelBtn");
    await page.waitForFunction(() => {
      const box = document.getElementById("message");
      return box && !box.hidden && /Cancelled/i.test(box.textContent);
    }, { timeout: 20000 });
  });

  await check("the folder picker exists and is offered only where it applies", async () => {
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const compress = await page.evaluate(() => {
      const input = document.getElementById("folderInput");
      return { folder: !!input && input.hasAttribute("webkitdirectory"),
               button: !document.getElementById("addFolder").hidden };
    });
    if (!compress.folder || !compress.button) throw new Error("folder picker missing: " + JSON.stringify(compress));
    await page.click("#extractMode");
    const hiddenInExtract = await page.$eval("#addFolder", el => el.hidden);
    if (!hiddenInExtract) throw new Error("folder button offered in unpack mode");
    await page.click("#compressMode");
  });

  await check("an encrypted ZIP asks for its password and opens with it", async () => {
    reset(DL);
    await settle(page);
    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "encrypted-aes256.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 2, { timeout: 15000 });

    const shown = await page.$eval("#passwordWrap", el => el.hidden);
    if (shown) throw new Error("no password field appeared for an encrypted archive");

    /* Without a password the run must stop and say so, not write half a file. */
    await page.click("#mainBtn");
    await page.waitForFunction(() => {
      const box = document.getElementById("message");
      return box && !box.hidden && /password/i.test(box.textContent);
    }, { timeout: 15000 });

    await page.type("#password", "correct horse");
    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.zip$/);
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    const note = opened.entries.find(e => e.path === "secret/note.txt");
    const body = Buffer.from(await note.getBytes()).toString();
    if (body !== "encrypted with AES-256\n") throw new Error("decrypted body: " + JSON.stringify(body));
  });

  await check("verify mode checks files against a manifest", async () => {
    reset(DL);
    await settle(page);
    /* Make a manifest the honest way: unpack something, then hand the result back. */
    const source = path.join(FILES, "verify-source");
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, "alpha.txt"), "alpha\n");
    fs.writeFileSync(path.join(source, "beta.txt"), "beta\n");
    const tar = Archive.tarWrite([
      { name: "alpha.txt", data: new TextEncoder().encode("alpha\n") },
      { name: "beta.txt", data: new TextEncoder().encode("beta\n") }
    ]);
    fs.writeFileSync(path.join(FILES, "verify-source.tar"), Buffer.from(tar));

    await page.click("#extractMode");
    let input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "verify-source.tar"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 2, { timeout: 15000 });
    await page.click("#mainBtn");
    const zipFile = await waitForFile(DL, /^smlz-unpacked\.zip$/);

    /* Unpack that ZIP on disk, then verify the manifest against its files. */
    const unpacked = path.join(FILES, "verify-unpacked");
    fs.rmSync(unpacked, { recursive: true, force: true });
    fs.mkdirSync(unpacked, { recursive: true });
    const opened = await Archive.open(new Uint8Array(fs.readFileSync(zipFile)));
    for (const entry of opened.entries) {
      fs.writeFileSync(path.join(unpacked, Archive.baseName(entry.path)), Buffer.from(await entry.getBytes()));
    }

    await page.click("#verifyMode");
    input = await page.$("#fileInput");
    await input.uploadFile(
      path.join(unpacked, "smlz-manifest.json"),
      path.join(unpacked, "alpha.txt"),
      path.join(unpacked, "beta.txt")
    );
    await page.waitForFunction(() => {
      const box = document.getElementById("filterCount");
      return box && /digest matched/.test(box.textContent);
    }, { timeout: 20000 });

    const chips = await page.$$eval("#fileList .row .note", els => els.map(el => el.textContent));
    if (!chips.length || chips.some(c => c !== "matches")) throw new Error("chips: " + chips.join(","));

    /* Now change one byte and check that it is caught. */
    fs.writeFileSync(path.join(unpacked, "beta.txt"), "BETA\n");
    await page.click("#verifyMode");
    await page.click("#extractMode");
    await page.click("#verifyMode");
    input = await page.$("#fileInput");
    await input.uploadFile(
      path.join(unpacked, "smlz-manifest.json"),
      path.join(unpacked, "alpha.txt"),
      path.join(unpacked, "beta.txt")
    );
    await page.waitForFunction(() => {
      const chips = [...document.querySelectorAll("#fileList .row .note")];
      return chips.some(c => /mismatch/.test(c.textContent));
    }, { timeout: 20000 });
  });

  await check("the estimate appears before the work is done", async () => {
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "notes.txt"));
    await page.waitForFunction(() => {
      const line = document.getElementById("estimate");
      return line && !line.hidden && /Estimate/.test(line.textContent);
    }, { timeout: 10000 });
    const text = await page.$eval("#estimate", el => el.textContent);
    if (!/%|no gain/.test(text)) throw new Error("estimate reads: " + text);
  });

  await check("a dropped folder is walked into relative paths", async () => {
    const names = await page.evaluate(async () => {
      const file = (name, text) => ({
        isFile: true, isDirectory: false, name,
        file: cb => cb(new File([text], name, { type: "text/plain" }))
      });
      const dir = (name, children) => ({
        isFile: false, isDirectory: true, name,
        createReader: () => {
          let served = false;
          return { readEntries: cb => { cb(served ? [] : children); served = true; } };
        }
      });
      const tree = dir("pack", [
        dir("sub", [file("deep.txt", "deep")]),
        file("top.txt", "top")
      ]);
      const dropped = await window.smlzInternals.collectDropped({
        items: [{ webkitGetAsEntry: () => tree }],
        files: []
      });
      return dropped.map(entry => entry.name).sort();
    });
    const expected = ["pack/sub/deep.txt", "pack/top.txt"];
    if (names.join(",") !== expected.join(",")) throw new Error("walked: " + names.join(","));
  });

  await check("a file can be renamed and moved before packing", async () => {
    reset(DL);
    await settle(page);
    /* Start from an empty selection: an earlier check may have left files behind,
       and a duplicate upload is skipped by name, size and mtime. */
    await page.click("#extractMode");
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "notes.txt"), path.join(FILES, "table.csv"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 2, { timeout: 10000 });

    /* Rename the first row, then move it down. */
    await page.click("#fileList .row:first-child .what b");
    await page.waitForSelector("#fileList .rename");
    /* Type and confirm in one go: a blur between the two would commit the name
       and rebuild the row, leaving the next keystroke on a detached node. */
    await page.$eval("#fileList .rename", el => {
      el.value = "renamed.txt";
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await page.waitForFunction(() => {
      const first = document.querySelector("#fileList .row .what b");
      return first && first.textContent === "renamed.txt";
    }, { timeout: 5000 });

    await page.click("#fileList .row:first-child .nudge:last-child");
    await page.waitForFunction(() => {
      const names = [...document.querySelectorAll("#fileList .row .what b")].map(b => b.textContent);
      return names[0] === "table.csv" && names[1] === "renamed.txt";
    }, { timeout: 5000 });

    await page.click("#mainBtn");
    const file = await waitForFile(DL, /\.zip$/);
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    const names = opened.entries.map(e => e.path);
    if (names.join(",") !== "table.csv,renamed.txt") throw new Error("entries: " + names.join(","));
    const body = Buffer.from(await opened.entries[1].getBytes()).toString();
    if (!body.includes("smlz end to end")) throw new Error("renamed entry kept the wrong bytes");
  });

  await check("the page speaks Hindi and Gujarati, and goes back to English", async () => {
    const label = () => page.$eval("#compressMode span", el => el.textContent);

    await page.select("#langSelect", "hi");
    await page.waitForFunction(() => document.querySelector("#compressMode span").textContent === "कंप्रेस", { timeout: 5000 });
    const drop = await page.$eval("#dropTitle", el => el.textContent);
    if (!/ड्रॉप/.test(drop)) throw new Error("Hindi drop title: " + drop);

    await page.select("#langSelect", "gu");
    await page.waitForFunction(() => document.querySelector("#compressMode span").textContent === "કમ્પ્રેસ", { timeout: 5000 });
    const title = await page.$eval("#dropTitle", el => el.textContent);
    if (!/ડ્રોપ/.test(title)) throw new Error("Gujarati drop title: " + title);

    await page.select("#langSelect", "en");
    await page.waitForFunction(() => document.querySelector("#compressMode span").textContent === "Compress", { timeout: 5000 });
    if (await label() !== "Compress") throw new Error("did not return to English");
  });

  await check("an error says what to do next, not only what happened", async () => {
    const truncated = path.join(FILES, "truncated.zip");
    const whole = readWhenComplete(path.join(FILES, "roundtrip.zip"));
    fs.writeFileSync(truncated, whole.subarray(0, Math.floor(whole.length / 2)));

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(truncated);
    await page.waitForFunction(() => {
      const box = document.getElementById("message");
      return box && !box.hidden && document.querySelector("#message .nextstep");
    }, { timeout: 15000 });
    const step = await page.$eval("#message .nextstep", el => el.textContent);
    if (!/incomplete|whole file/i.test(step)) throw new Error("next step reads: " + step);
  });

  await check("a split archive is joined from its volumes", async () => {
    /* Info-ZIP can cut one archive into volumes; use it when it is here. */
    let made = false;
    try {
      const dir = path.join(FILES, "volumes");
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "big.bin"), crypto.randomBytes(200 * 1024));
      execFileSync("zip", ["-q", "-s", "64k", "split.zip", "big.bin"], { cwd: dir });
      made = fs.existsSync(path.join(dir, "split.z01"));
    } catch (error) {
      console.log("       skip zip is not available");
      return;
    }
    if (!made) { console.log("       skip the archive did not split"); return; }

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(
      path.join(FILES, "volumes", "split.z01"),
      path.join(FILES, "volumes", "split.zip")
    );
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 1, { timeout: 20000 });
    const name = await page.$eval("#fileList .row .what b", el => el.textContent);
    if (name !== "big.bin") throw new Error("entry: " + name);
  });

  await check("an entry can be previewed before it is unpacked", async () => {
    const archive = Archive.tarWrite([
      { name: "readme.txt", data: new TextEncoder().encode("preview me\nsecond line\n") },
      { name: "pixel.png", data: new Uint8Array(PIXEL_PNG) }
    ]);
    fs.writeFileSync(path.join(FILES, "preview.tar"), Buffer.from(archive));

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "preview.tar"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 2, { timeout: 15000 });

    /* Entries sort by name, so pick the text one by its name rather than by order. */
    const textRow = await page.evaluateHandle(() => {
      const rows = [...document.querySelectorAll("#fileList .row")];
      return rows.find(row => /readme\.txt/.test(row.textContent)).querySelector(".what b");
    });
    await textRow.asElement().click();
    await page.waitForFunction(() => {
      const pre = document.getElementById("previewText");
      return !document.getElementById("preview").hidden && !pre.hidden && /preview me/.test(pre.textContent);
    }, { timeout: 10000 });

    /* The image entry shows an image, not its bytes. */
    const imageRow = await page.evaluateHandle(() => {
      const rows = [...document.querySelectorAll("#fileList .row")];
      return rows.find(row => /pixel\.png/.test(row.textContent)).querySelector(".what b");
    });
    await imageRow.asElement().click();
    await page.waitForFunction(() => {
      const img = document.getElementById("previewImage");
      return !img.hidden && img.src.startsWith("blob:");
    }, { timeout: 10000 });

    await page.click("#previewClose");
    const closed = await page.$eval("#preview", el => el.hidden);
    if (!closed) throw new Error("the preview did not close");
  });

  await check("an entry whose local header disagrees with the directory is flagged", async () => {
    const zip = Uint8Array.from(await Archive.zipCompressed === undefined ? [] : []);
    void zip;
    const whole = readWhenComplete(path.join(FILES, "roundtrip.zip"));
    const list = Archive.zipList(new Uint8Array(whole));
    const tampered = Buffer.from(whole);
    tampered[list[0].localOffset + 14] ^= 0xff;
    fs.writeFileSync(path.join(FILES, "tampered-header.zip"), tampered);

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "tampered-header.zip"));
    await page.waitForFunction(() => {
      const chips = [...document.querySelectorAll("#fileList .row .note")];
      return chips.some(chip => chip.textContent === "crc");
    }, { timeout: 15000 });
  });

  await check("the folder writer writes paths, not one flat pile", async () => {
    /* The picker itself cannot be clicked by a machine, so the walk is driven with
       a mock directory: same code, same writes, no native dialog. */
    const written = await page.evaluate(async () => {
      const files = {};
      const handle = (path) => ({
        kind: "file",
        createWritable: async () => {
          let buffer = new Uint8Array(0);
          return {
            write: async bytes => { buffer = bytes; },
            close: async () => { files[path] = buffer.length; }
          };
        }
      });
      const dir = (prefix) => ({
        kind: "directory",
        name: prefix || "root",
        getDirectoryHandle: async (name) => dir((prefix ? prefix + "/" : "") + name),
        getFileHandle: async (name) => handle((prefix ? prefix + "/" : "") + name)
      });
      const entries = [
        { path: "deep/nested/one.txt", size: 5, getBytes: async () => new TextEncoder().encode("one\n") },
        { path: "two.txt", size: 5, getBytes: async () => new TextEncoder().encode("two\n") }
      ];
      const count = await window.smlzInternals.writeEntriesToDirectory(dir(""), entries);
      return { count, files };
    });
    if (written.count !== 2) throw new Error("wrote " + written.count);
    const paths = Object.keys(written.files).sort().join(",");
    if (paths !== "deep/nested/one.txt,two.txt") throw new Error("paths: " + paths);
  });

  await check("DEFLATE can be written raw or wrapped, and says which", async () => {
    await settle(page);
    reset(DL);
    await page.click("#extractMode");
    await page.click("#compressMode");
    await page.select("#archiveFormat", "DEFLATE");
    await page.select("#deflateWrapper", "raw");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "notes.txt"));
    await page.waitForSelector("#workspace:not([hidden])");
    await page.click("#mainBtn");

    const file = await waitForFile(DL, /\.raw\.deflate$/);
    const opened = await Archive.open(new Uint8Array(readWhenComplete(file)));
    const body = Buffer.from(await opened.entries[0].getBytes()).toString();
    if (!body.includes("smlz end to end")) throw new Error("raw stream did not read back");
    const note = await page.$eval("#reportNote", el => el.innerText);
    if (!/raw DEFLATE/i.test(note)) throw new Error("report note reads: " + note);
  });

  await check("a gzip's own header is shown with the result", async () => {
    await settle(page);
    reset(DL);
    await page.select("#archiveFormat", "GZIP");
    await page.click("#mainBtn");
    await waitForFile(DL, /\.gz$/);
    const report = await page.$eval("#reportList", el => el.innerText);
    if (!/gzip header/i.test(report)) throw new Error("report reads: " + report);
    if (!/name notes\.txt/.test(report)) throw new Error("header detail: " + report);
  });

  await check("shortcuts, paste and remembered choices work", async () => {
    await settle(page);
    await page.click("#compressMode");

    /* Escape closes the preview and clears a message. */
    await page.keyboard.press("Escape");

    /* The format choice survives a reload. */
    await page.select("#archiveFormat", "TAR.GZ");
    await page.reload({ waitUntil: "load" });
    const remembered = await page.$eval("#archiveFormat", el => el.value);
    if (remembered !== "TAR.GZ") throw new Error("remembered format: " + remembered);
    await page.select("#archiveFormat", "ZIP");

    /* A pasted file lands in the selection. */
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(["pasted\n"], "pasted.txt", { type: "text/plain" }));
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll("#fileList .row .what b")];
      return rows.some(row => row.textContent === "pasted.txt");
    }, { timeout: 10000 });

    /* "/" puts the cursor in the filter once there is an entry list. */
    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "roundtrip.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 2, { timeout: 15000 });
    await page.keyboard.press("/");
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.id);
    if (focused !== "filterText") throw new Error("focus went to: " + focused);
    await page.keyboard.press("Escape");
  });

  await check("the page is accessible in both themes, with and without a workspace", async () => {
    const audit = async () => {
      const problems = await a11y(page);
      if (problems.length) throw new Error(problems.length + " issue(s): " + problems.slice(0, 6).join(" | "));
    };

    await audit();

    /* Dark theme, then back. The 300 ms wait is the colour transition: measuring
       contrast mid-transition reads a half-faded colour and blames the page. */
    await page.click("#themeToggle");
    await new Promise(resolve => setTimeout(resolve, 300));
    await audit();
    await page.click("#themeToggle");
    await new Promise(resolve => setTimeout(resolve, 300));

    /* With a workspace open: rows, checkboxes, buttons. */
    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "notes.txt"), path.join(FILES, "table.csv"));
    await page.waitForSelector("#workspace:not([hidden])");
    await audit();
  });

  await check("the other pages are accessible too, and raise no errors", async () => {
    const errors = [];
    for (const path of ["pending.html", "404.html"]) {
      const view = await browser.newPage();
      const raised = [];
      view.on("pageerror", error => raised.push(path + ": " + error.message));
      view.on("console", message => {
        /* A browser asks for /favicon.ico whatever the page declares, and the URL
           is in location(), not in the text — which is how CI caught this twice. */
        const url = (message.location() || {}).url || "";
        if (message.type() !== "error" || /favicon\.ico/.test(url) || /favicon\.ico/.test(message.text())) return;
        raised.push(path + ": " + message.text() + (url ? " (" + url + ")" : ""));
      });
      const response = await view.goto(origin + path, { waitUntil: "load" });
      if (!response || response.status() !== 200) throw new Error(path + " answered " + (response && response.status()));

      const problems = await a11y(view);
      await view.close();
      if (raised.length) errors.push(...raised);
      if (problems.length) {
        throw new Error(path + ": " + problems.length + " issue(s): " + problems.slice(0, 5).join(" | "));
      }
    }
    if (errors.length) throw new Error(errors.join(" | "));
  });

  await check("the page survives forced colours", async () => {
    /* Windows High Contrast replaces the author's palette. Puppeteer has no
       emulateMediaFeatures for it, so this goes through CDP directly. */
    const view = await browser.newPage();
    const cdp = await view.target().createCDPSession();
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    await view.goto(origin, { waitUntil: "load" });

    const state = await view.evaluate(() => {
      const style = el => getComputedStyle(el);
      const drop = style(document.getElementById("dropzone"));
      const button = style(document.querySelector(".btn-primary"));
      const body = style(document.body);
      return {
        forced: matchMedia("(forced-colors: active)").matches,
        dropBorder: parseFloat(drop.borderTopWidth),
        buttonBackground: button.backgroundColor,
        pageBackground: body.backgroundColor
      };
    });

    const problems = await a11y(view);
    await view.close();

    if (!state.forced) throw new Error("forced colours did not emulate");
    if (!(state.dropBorder > 0)) throw new Error("the dropzone lost its border in forced colours");
    if (state.buttonBackground === state.pageBackground) {
      throw new Error("the primary button is indistinguishable from the page in forced colours");
    }
    if (problems.length) throw new Error(problems.length + " issue(s): " + problems.slice(0, 4).join(" | "));
  });

  await check("a real archive with traversal names is listed without them", async () => {
    /* python writes the archive, so the names are not ones our own writer would
       produce. The rows must show the sanitised path, not the one in the file. */
    const dir = path.join(FILES, "traversal");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("python3", ["-c", `
import zipfile
with zipfile.ZipFile("${dir}/traversal.zip", "w") as z:
    z.writestr("../../escape.txt", "escaped?\\n")
    z.writestr("ok/../inside.txt", "inside\\n")
`]);

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(dir, "traversal.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length === 2, { timeout: 15000 });
    const rows = await page.$$eval("#fileList .row .what b", els => els.map(el => el.textContent).sort());
    if (rows.join(",") !== "escape.txt,ok/inside.txt") throw new Error("rows: " + rows.join(","));
  });

  await check("an archive with thousands of entries does not lock the tab", async () => {
    /* 5,000 entries: enough that building a row for each would be felt. Python
       writes the archive — 5,000 deflate streams through export-kit runs Node out
       of memory, which is a fact about the fixture, not about the app. */
    execFileSync("python3", ["-c", `
import zipfile
with zipfile.ZipFile("${path.join(FILES, "many.zip")}", "w", zipfile.ZIP_STORED) as z:
    for i in range(5000):
        z.writestr("many/file-%04d.txt" % i, "x")
`]);

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    const started = Date.now();
    await input.uploadFile(path.join(FILES, "many.zip"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length > 0, { timeout: 30000 });
    const elapsed = Date.now() - started;

    const state = await page.evaluate(() => ({
      rows: document.querySelectorAll("#fileList .row").length,
      note: (document.querySelector("#fileList .rowsmore") || {}).textContent || "",
      count: document.getElementById("fileCount").textContent
    }));

    if (state.rows > 500) throw new Error("drew " + state.rows + " rows");

    /* A bound on DOM nodes as well as rows: the row cap could be removed without
       the row count changing if someone drew the rest another way. */
    const listNodes = await page.evaluate(() => document.querySelectorAll("#fileList *").length);
    if (listNodes > 6000) throw new Error("the list built " + listNodes + " nodes for 5,000 entries");

    /* A bound on DOM nodes as well as rows: the row cap could be removed without
       the row count changing if someone drew the rest another way. */
    const nodes = await page.evaluate(() => document.querySelectorAll("#fileList *").length);
    if (nodes > 6000) throw new Error("the list built " + nodes + " nodes for 5,000 entries");
    if (!/Showing 500 of 5,?000/.test(state.note)) throw new Error("note reads: " + state.note);
    if (state.count !== "(5000)") throw new Error("count reads: " + state.count);
    if (elapsed > 20000) throw new Error("opening 5,000 entries took " + elapsed + " ms");
  });

  await check("a printed page is the list, not the interface", async () => {
    await page.emulateMediaType("print");
    const state = await page.evaluate(() => {
      const visible = selector => {
        const el = document.querySelector(selector);
        if (!el) return false;
        return getComputedStyle(el).display !== "none";
      };
      return {
        bar: visible(".bar"),
        drop: visible(".drop"),
        actions: visible(".actions"),
        rows: visible("#fileList"),
        rowsDrawn: document.querySelectorAll("#fileList .row").length
      };
    });
    await page.emulateMediaType(null);

    if (state.bar) throw new Error("the header still prints");
    if (state.drop) throw new Error("the dropzone still prints");
    if (state.actions) throw new Error("the buttons still print");
    if (!state.rows || state.rowsDrawn === 0) throw new Error("the list does not print");
  });

  await check("a second job waits its turn, and the app recovers", async () => {
    await settle(page);
    /* A big enough file that the first job is still running when the second lands. */
    const big = path.join(FILES, "second-job.bin");
    fs.writeFileSync(big, crypto.randomBytes(40 * 1024 * 1024));

    await page.click("#compressMode");
    await page.select("#archiveFormat", "ZIP");
    const input = await page.$("#fileInput");
    await input.uploadFile(big);
    await page.waitForSelector("#workspace:not([hidden])");
    await page.click("#mainBtn");

    /* While it runs, a drop must be announced rather than swallowed. */
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(["x"], "during-job.txt", { type: "text/plain" }));
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    const said = await page.evaluate(() => {
      const box = document.getElementById("message");
      return box.hidden ? "" : box.textContent;
    });
    if (!/still working|One at a time/i.test(said)) throw new Error("a drop during a job said: " + said);

    await settle(page);
    const after = await page.evaluate(() => ({
      rows: [...document.querySelectorAll("#fileList .row .what b")].map(el => el.textContent),
      button: document.getElementById("buttonText").textContent
    }));
    if (after.rows.indexOf("during-job.txt") !== -1) throw new Error("the dropped file slipped into the running job");

    /* And the app is usable afterwards. */
    await input.uploadFile(path.join(FILES, "notes.txt"));
    await page.waitForFunction(() => document.getElementById("mainBtn") && !document.getElementById("mainBtn").disabled, { timeout: 10000 });
  });

  await check("blob URLs are handed back, not accumulated", async () => {
    await settle(page);
    /* Preview five entries and close each: every object URL must be revoked. */
    const outstanding = await page.evaluate(async () => {
      const live = new Set();
      const create = URL.createObjectURL.bind(URL);
      const revoke = URL.revokeObjectURL.bind(URL);
      window.__blobsCreated = 0;
      URL.createObjectURL = blob => { const url = create(blob); live.add(url); window.__blobsCreated++; return url; };
      URL.revokeObjectURL = url => { live.delete(url); return revoke(url); };
      window.__liveBlobs = live;
      return live.size;
    });
    if (outstanding !== 0) throw new Error("blob bookkeeping started at " + outstanding);

    /* An image entry, because only the image branch creates an object URL — the
       first version of this check previewed text and could not have failed. */
    const archive = Archive.tarWrite([{ name: "pixel.png", data: new Uint8Array(PIXEL_PNG) }]);
    fs.writeFileSync(path.join(FILES, "preview-image.tar"), Buffer.from(archive));

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(path.join(FILES, "preview-image.tar"));
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 1, { timeout: 15000 });

    for (let i = 0; i < 5; i++) {
      const title = await page.$("#fileList .row .what b");
      await title.click();
      await page.waitForFunction(() => !document.getElementById("previewImage").hidden, { timeout: 10000 });
      await page.click("#previewClose");
    }

    const state = await page.evaluate(() => ({ left: window.__liveBlobs.size, created: window.__blobsCreated }));
    if (state.created < 5) throw new Error("only " + state.created + " blob URL(s) were made — the check would pass vacuously");
    if (state.left !== 0) throw new Error(state.left + " preview blob URL(s) were never revoked");
  });

  await check("ten unpack runs leave nothing behind", async () => {
    await settle(page);
    await page.click("#extractMode");
    const input = await page.$("#fileInput");

    let rows = 0;
    for (let i = 0; i < 10; i++) {
      await input.uploadFile(path.join(FILES, "roundtrip.zip"));
      await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length >= 2, { timeout: 15000 });
      rows = await page.evaluate(() => document.querySelectorAll("#fileList .row").length);
      await settle(page);
    }

    const state = await page.evaluate(() => ({
      rows: document.querySelectorAll("#fileList .row").length,
      rowsMore: document.querySelectorAll("#fileList .rowsmore").length,
      reports: document.querySelectorAll("#report").length,
      message: document.getElementById("message").hidden ? "" : document.getElementById("message").textContent
    }));

    if (state.rows !== rows) throw new Error("rows grew from " + rows + " to " + state.rows);
    if (state.rowsMore > 1) throw new Error("more than one 'showing' note");
    if (state.message) throw new Error("a message was left behind: " + state.message);
  });

  await check("a second version reaches a returning reader, and the old cache goes", async () => {
    /* A deploy is a change to the files and to the worker's cache name. This
       copies the site, loads it, then ships a new version into the copy and asks
       whether the returning reader gets it — the one path the versioned cache name
       implies and nothing else proves. */
    const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "smlz-deploy-"));
    const copy = ["index.html", "theme.css", "styles.css", "archive.js", "lib.js", "strings.js",
                  "app.js", "sw.js", "manifest.webmanifest", "favicon.svg"];
    for (const name of copy) fs.copyFileSync(path.join(ROOT, name), path.join(dir, name));
    fs.mkdirSync(path.join(dir, "vendor"), { recursive: true });
    fs.copyFileSync(path.join(ROOT, "vendor", "export-kit.js"), path.join(dir, "vendor", "export-kit.js"));

    const site = await serve(dir);
    const base = "http://127.0.0.1:" + site.port + "/";
    const reader = await browser.newPage();

    try {
      await reader.goto(base, { waitUntil: "load" });
      const first = await reader.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        const names = await caches.keys();
        return { scope: registration.scope, names };
      });
      if (!first.names.length) throw new Error("nothing was cached on the first visit");
      const oldCache = first.names[0];

      /* Ship a new version: a marker in the page, a marker in the script, and a
         new cache name, which is what a release does. */
      const pageFile = path.join(dir, "index.html");
      fs.writeFileSync(pageFile, fs.readFileSync(pageFile, "utf8").replace("<title>", "<title data-ship=\"two\">"));
      fs.appendFileSync(path.join(dir, "app.js"), "\n/* shipped in version two */\n");
      const swFile = path.join(dir, "sw.js");
      fs.writeFileSync(swFile, fs.readFileSync(swFile, "utf8").replace(/smlz-[0-9.]+/, "smlz-999.0.0"));

      const second = await reader.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration.update();
        /* skipWaiting is in install and clients.claim in activate. The new cache
           appears at install and the old one goes at activate, so wait for both —
           checking after install alone is a race, and it reported one. */
        for (let i = 0; i < 80; i++) {
          const names = await caches.keys();
          if (names.includes("smlz-999.0.0") && names.length === 1) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        const names = await caches.keys();
        const cache = await caches.open("smlz-999.0.0");
        const cached = await cache.match("app.js");
        const text = cached ? await cached.text() : "";
        return { names, hasNewScript: /shipped in version two/.test(text) };
      });

      await reader.reload({ waitUntil: "load" });
      const served = await reader.evaluate(() => document.querySelector("title").getAttribute("data-ship"));

      if (!second.names.includes("smlz-999.0.0")) throw new Error("the new cache was never created: " + second.names.join(","));
      if (second.names.includes(oldCache)) throw new Error("the old cache " + oldCache + " was not deleted");
      if (!second.hasNewScript) throw new Error("the new cache does not hold the new script");
      if (served !== "two") throw new Error("the returning reader was served the old page");
    } finally {
      await reader.close();
      site.server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await check("a 7z file says 7-Zip extracts it and kosh inspects it", async () => {
    await settle(page);
    /* A real 7z signature, then nothing: the refusal must come before any parse. */
    const file = path.join(FILES, "thing.7z");
    fs.writeFileSync(file, Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4, 0, 0, 0, 0]));

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(file);
    await page.waitForFunction(() => !document.getElementById("message").hidden, { timeout: 15000 });

    const said = await page.evaluate(() => {
      const box = document.getElementById("message");
      const link = box.querySelector("a");
      return {
        text: box.textContent,
        href: link ? link.getAttribute("href") : "",
        label: link ? link.textContent.trim() : ""
      };
    });

    if (!/7-Zip/.test(said.text)) throw new Error("the message does not name the format: " + said.text);
    if (!/7-Zip itself extracts this/.test(said.text)) throw new Error("the message does not say who extracts it: " + said.text);
    if (!/kosh/.test(said.text)) throw new Error("the message does not say who inspects it: " + said.text);
    if (!/github\.com\/drsamonline\/kosh/.test(said.href)) throw new Error("the link goes to: " + said.href);
    if (said.label !== "Open kosh") throw new Error("the link says: " + said.label);
  });

  await check("a .dr stream points at ziptastic, which decodes it", async () => {
    await settle(page);
    const file = path.join(FILES, "thing.dr");
    fs.writeFileSync(file, Buffer.from([0x43, 0x48, 0x43, 0x45, 1, 5, 0, 0, 0, 0, 0, 0]));

    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    await input.uploadFile(file);
    await page.waitForFunction(() => !document.getElementById("message").hidden, { timeout: 15000 });

    const said = await page.evaluate(() => {
      const link = document.getElementById("message").querySelector("a");
      return { label: link ? link.textContent.trim() : "", href: link ? link.getAttribute("href") : "" };
    });
    if (said.label !== "Open ziptastic") throw new Error("the link says: " + said.label);
    if (!/drsamonline\/ziptastic/.test(said.href)) throw new Error("the link goes to: " + said.href);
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

  await check("the manifest and the service worker make it installable and offline", async () => {
    const worker = await browser.newPage();
    await worker.goto(origin, { waitUntil: "load" });

    const manifest = await worker.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link) return { ok: false, why: "no manifest link" };
      const response = await fetch(link.href);
      const data = await response.json();
      return { ok: response.ok, name: data.short_name, icons: data.icons.length, display: data.display };
    });
    if (!manifest.ok || !manifest.icons) throw new Error("manifest: " + JSON.stringify(manifest));
    if (manifest.display !== "standalone") throw new Error("display: " + manifest.display);

    const registered = await worker.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      /* ready resolves with an active registration; the worker itself may still
         be activating, so wait for the state rather than assume it. */
      for (let i = 0; i < 60 && reg.active && reg.active.state !== "activated"; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return { scope: reg.scope, state: (reg.active || {}).state };
    });
    if (registered.state !== "activated") throw new Error("worker state: " + registered.state);

    /* Cache the shell, then pull the plug and reload. */
    await worker.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
    await worker.setOfflineMode(true);
    await worker.reload({ waitUntil: "load" });
    const offline = await worker.evaluate(() => ({
      hasDropzone: !!document.getElementById("dropzone"),
      hasEngine: typeof window.Archive === "object",
      title: document.title
    }));
    await worker.setOfflineMode(false);
    await worker.close();

    if (!offline.hasDropzone || !offline.hasEngine) throw new Error("offline reload lost the app: " + JSON.stringify(offline));
  });

  await check("no page errors were raised along the way", async () => {
    const real = errors.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/i.test(e));
    if (real.length) throw new Error(real.join(" | "));
  });

  await browser.close();
  server.close();
  console.log("\n" + passed + " passed, " + failures.length + " failed");
  counts.record("browser-test", passed, failures.length);
  if (failures.length) process.exit(1);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
