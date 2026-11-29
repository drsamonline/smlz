/* tools/perf.js — how long the page takes, printed so a trend is visible.
 *
 *   node tools/perf.js            # measure and print
 *   node tools/perf.js --check    # fail only above the ceilings
 *
 * Time on a shared CI runner is noisy — the same commit can measure 1.2 s and
 * 6 s — so this is a smoke alarm, not a ratchet: the ceilings are three to five
 * times what a laptop measures, and they exist to catch a change that makes the
 * page ten times slower, not to police a hundred milliseconds. The numbers are
 * printed every run so drift is visible in the log before it is felt.
 *
 * Needs a Chromium. Set CHROME_PATH if it is not at the usual place.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "..");
const PAGE = "file://" + path.join(ROOT, "index.html");
const TMP = path.join(ROOT, ".perf");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/chromium";

/* Ceilings, in milliseconds. Measured on a laptop: cold start 1.4 s, cold start
   at a quarter speed 5.9 s, five thousand entries 0.8 s. */
const CEILINGS = {
  "cold start": 8000,
  "cold start, 4x CPU throttle": 25000,
  "open 5,000 entries": 15000
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function coldStart(browser, rate) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const page = await browser.newPage();
    const cdp = await page.target().createCDPSession();
    if (rate) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const started = Date.now();
    await page.goto(PAGE, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("fileList") && document.getElementById("mainBtn"), { timeout: 60000 });
    runs.push(Date.now() - started);
    await page.close();
  }
  return median(runs);
}

async function openMany(browser, file) {
  const page = await browser.newPage();
  await page.goto(PAGE, { waitUntil: "load" });
  const runs = [];
  for (let i = 0; i < 3; i++) {
    await page.click("#extractMode");
    const input = await page.$("#fileInput");
    const started = Date.now();
    await input.uploadFile(file);
    await page.waitForFunction(() => document.querySelectorAll("#fileList .row").length > 0, { timeout: 60000 });
    runs.push(Date.now() - started);
  }
  await page.close();
  return median(runs);
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  const many = path.join(TMP, "many.zip");
  execFileSync("python3", ["-c", `
import zipfile
with zipfile.ZipFile(r"${many}", "w", zipfile.ZIP_STORED) as z:
    for i in range(5000):
        z.writestr("many/file-%04d.txt" % i, "x" * 20)
`]);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const measured = {
    "cold start": await coldStart(browser, 1),
    "cold start, 4x CPU throttle": await coldStart(browser, 4),
    "open 5,000 entries": await openMany(browser, many)
  };
  await browser.close();

  console.log("| what | median of 3 | ceiling |");
  console.log("|---|---|---|");
  let over = 0;
  for (const [name, ms] of Object.entries(measured)) {
    const ceiling = CEILINGS[name];
    const verdict = ms > ceiling ? " **over**" : "";
    if (ms > ceiling) over++;
    console.log(`| ${name} | ${ms} ms | ${ceiling} ms${verdict} |`);
  }

  if (process.argv.includes("--check") && over) {
    console.log(`\n${over} measurement(s) over the ceiling`);
    process.exit(1);
  }
  console.log("\nmeasured; ceilings are smoke alarms, not ratchets");
}

main().catch(error => { console.error(error); process.exit(1); });
