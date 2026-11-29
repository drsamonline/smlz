/* lib.js — the parts of the screen that do not touch the screen.
 *
 * Filtering, sorting, sampling and the "what to do next" of an error are pure
 * functions: given the same input they return the same output, so they can be
 * tested in node instead of only through a browser. app.js keeps the DOM.
 *
 * Classic script, not a module: the app is opened from a folder over file://,
 * where an ES module import is refused by the browser's own CORS rule.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SMLZLib = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* Entries as the list should show them: filtered by a needle, then ordered. */
  function visible(entries, needle, sort) {
    var text = String(needle || "").trim().toLowerCase();
    var list = (entries || []).filter(function (entry) {
      return !text || String(entry.path).toLowerCase().indexOf(text) !== -1;
    });
    if (sort === "size") list.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    else if (sort === "size-asc") list.sort(function (a, b) { return (a.size || 0) - (b.size || 0); });
    else list.sort(function (a, b) { return String(a.path).localeCompare(String(b.path)); });
    return list;
  }

  /* Where to read a sample from: head, middle and tail of a large file. */
  function sampleOffsets(size, want) {
    var window = want || 64 * 1024;
    if (size <= window * 3) return [[0, size]];
    return [
      [0, window],
      [Math.max(0, Math.floor(size / 2 - window / 2)), Math.floor(size / 2 - window / 2) + window],
      [Math.max(0, size - window), size]
    ];
  }

  /* A message says what happened. This says what to do about it. */
  var NEXT_STEPS = [
    [/password-protected|did not open/i, "Enter the password in the Password field, then try again."],
    [/CRC check|damaged|could not be inflated/i, "The archive is damaged. Ask for it again rather than trusting this copy."],
    [/truncated|shorter than|past the end/i, "The download is incomplete. Get the whole file, or all of its volumes, and try again."],
    /* Only a real CHCE refusal earns this hint: the sentence for an unknown
       format mentions CHCE too, and telling a plain text file about ziptastic
       is worse than saying nothing. */
    [/ziptastic \.dr|CHCE stream|CHCE \(ziptastic\)/i, "ziptastic decodes .dr streams; heavenzip runs a whole pipeline."],
    [/7-Zip|RAR|Zstandard|bzip2|XZ|method \d+|LZMA|PPMd/i, "kosh or 7-Zip opens this format."],
    [/safety limit/i, "Split the work: unpack or pack fewer files at a time."],
    [/not a format|no ZIP|no gzip|not a TAR|No .* signature/i, "Check that the file really is the archive you meant to choose."],
    [/250 MB|300 MB|100 MB/i, "Work in smaller batches; the limits are per run."],
    [/password/i, "Enter the password, then try again."]
  ];

  function nextStep(message) {
    var text = String(message || "");
    for (var i = 0; i < NEXT_STEPS.length; i++) {
      if (NEXT_STEPS[i][0].test(text)) return NEXT_STEPS[i][1];
    }
    return "";
  }

  /* A manifest is written from what came out; this assembles it. */
  function manifestOf(meta, rows) {
    return {
      tool: "smlz",
      version: meta.version || "",
      created: meta.created || new Date().toISOString(),
      source: meta.source || [],
      format: meta.format || "archive",
      entries: (rows || []).map(function (row) {
        return { path: row.path, size: row.size, crc32: row.crc32, sha256: row.sha256 };
      })
    };
  }

  return {
    visible: visible,
    sampleOffsets: sampleOffsets,
    nextStep: nextStep,
    manifestOf: manifestOf
  };
});
