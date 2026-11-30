/* tests/counts.js — the number of checks each suite runs, kept where it can be checked.
 *
 * Every suite ends by calling `record(suite, passed, failed)`:
 *
 *   node test-node.js --write-count   # update docs/counts.json
 *   node test-node.js                 # fail if the file disagrees with this run
 *
 * That is what stops docs/STATUS.md quoting a number from twenty releases ago: the
 * page is checked against this file, and this file is checked against a real run.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "docs", "counts.json");

function record(suite, passed, failed) {
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch (error) {
    data = {};
  }

  const previous = data[suite];
  data[suite] = { passed, failed };

  const sorted = {};
  Object.keys(data).sort().forEach(key => { sorted[key] = data[key]; });

  if (process.argv.includes("--write-count")) {
    fs.writeFileSync(FILE, JSON.stringify(sorted, null, 2) + "\n");
    console.log(`counts: wrote ${suite} = ${passed}`);
    return;
  }

  if (!previous) {
    console.log(`counts: ${suite} is not in docs/counts.json — run this suite with --write-count`);
    return;
  }
  if (previous.passed !== passed) {
    console.log(`counts: docs/counts.json says ${suite} = ${previous.passed}, this run has ${passed}`);
    console.log("counts: run with --write-count and commit the file, or docs/STATUS.md will be wrong");
    process.exitCode = 1;
  }
}

module.exports = { record };
