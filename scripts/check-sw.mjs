/* check-sw.mjs — every file the page loads is cached, and every cached file exists.
 *
 *   node scripts/check-sw.mjs
 *
 * The quiet failure this guards against: somebody adds a <script> to index.html, the app works
 * online, and the installed app cannot start offline because the worker never cached it. That is
 * how `chce-wasm.js` was found missing in a2z.
 *
 * It does NOT require every file in the repository to be cached. A README, a test and a screenshot
 * are not the offline shell, and a check that demanded otherwise would be satisfied by caching a
 * changelog.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const source = readFileSync(join(ROOT, "sw.js"), "utf8");
const m = /const SHELL = \[([\s\S]*?)\];/.exec(source);
if (!m) { console.error("check-sw: sw.js has no SHELL array"); process.exit(1); }
const listed = [...m[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]).map((p) => p.replace(/^\.\//, ""));

const html = readFileSync(join(ROOT, "index.html"), "utf8");
const refs = new Set();
for (const hit of html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
  const url = hit[1];
  if (/^(?:[a-z]+:|\/\/|#|data:)/i.test(url)) continue;
  if (!/\.(?:js|css|woff2?|svg|png|jpe?g|webp|json|wasm)$/i.test(url)) continue;
  refs.add(url.replace(/^\.\//, ""));
}

const uncached = [...refs].filter((r) => !listed.includes(r));
const absent = listed.filter((p) => p && !p.endsWith("/") && !existsSync(join(ROOT, p)));
for (const f of uncached) console.error(`check-sw: index.html loads ${f} and the worker does not cache it — the app fails offline`);
for (const f of absent) console.error(`check-sw: the worker caches ${f} and there is no such file`);
if (uncached.length || absent.length) {
  console.error(`\n${uncached.length} loaded-but-uncached, ${absent.length} cached-but-absent.`);
  process.exit(1);
}
console.log(`check-sw: ${refs.size} file(s) loaded by the page, all cached; ${listed.length} cached, all present`);
