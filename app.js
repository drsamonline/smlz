/* app.js — the SMLZ screen. All the file handling is in archive.js; this file
 * only moves state around and draws it.
 *
 * Two habits worth keeping in mind while reading it:
 *   - nothing is uploaded, so every path here is a Blob in this tab;
 *   - every failure says what happened in words a person can act on.
 */
(function () {
  "use strict";

  var A = window.Archive;
  var E = window.Export;

  if (!A || !E) {
    var warning = document.getElementById("message");
    if (warning) {
      warning.hidden = false;
      warning.textContent = "Part of the app did not load. Reload the page, or take the files from the repository.";
    }
    return;
  }

  var MAX_FILE = 100 * 1024 * 1024;
  var MAX_TOTAL = 300 * 1024 * 1024;
  var MAX_OUTPUT = 250 * 1024 * 1024;

  var $ = function (id) { return document.getElementById(id); };
  var fmt = A.human;

  var state = {
    mode: "compress",
    files: [],
    opened: null,
    busy: false,
    messageTimer: 0
  };

  /* ------------------------------------------------------------- plumbing */

  function showMessage(text, link) {
    var box = $("message");
    box.replaceChildren();
    box.append(document.createTextNode(text));
    if (link) {
      box.append(document.createTextNode(" "));
      var a = document.createElement("a");
      a.href = link.href;
      a.textContent = link.label;
      a.target = "_blank";
      a.rel = "noreferrer";
      box.append(a);
    }
    box.hidden = false;
    window.clearTimeout(state.messageTimer);
    state.messageTimer = window.setTimeout(function () { box.hidden = true; }, 9000);
  }

  function clearMessage() {
    window.clearTimeout(state.messageTimer);
    $("message").hidden = true;
  }

  function progress(percent, text) {
    $("progressWrap").hidden = false;
    $("progressBar").style.width = Math.max(0, Math.min(100, percent)) + "%";
    if (text != null) $("statusText").textContent = text;
  }

  function hideProgress() {
    $("progressWrap").hidden = true;
    $("progressBar").style.width = "0%";
    $("statusText").textContent = "";
  }

  function download(name, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    return blob;
  }

  function bytesOf(file) {
    return file.arrayBuffer().then(function (buffer) { return new Uint8Array(buffer); });
  }

  function totalSize() {
    return state.files.reduce(function (sum, file) { return sum + file.size; }, 0);
  }

  /* --------------------------------------------------------------- the tabs */

  function setMode(mode) {
    if (state.busy) return;
    state.mode = mode;
    state.files = [];
    state.opened = null;
    $("fileInput").value = "";
    hideProgress();
    $("stats").hidden = true;
    $("report").hidden = true;
    clearMessage();
    draw();
  }

  function isSingleStream() {
    var format = $("archiveFormat").value;
    return format === "GZIP" || format === "DEFLATE";
  }

  function hintForFormat() {
    switch ($("archiveFormat").value) {
      case "ZIP": return "Files will be bundled into one ZIP archive.";
      case "TAR": return "Files will be bundled into one uncompressed TAR archive.";
      case "TAR.GZ": return "Files will be bundled into a TAR, then compressed with GZIP.";
      default: return "GZIP and DEFLATE turn one file into one stream, and keep its name inside the stream.";
    }
  }

  function draw() {
    var extracting = state.mode === "extract";
    var format = $("archiveFormat").value;

    $("compressMode").setAttribute("aria-pressed", String(!extracting));
    $("extractMode").setAttribute("aria-pressed", String(extracting));
    $("dropTitle").textContent = extracting ? "Drop archives to unpack" : "Drop files to compress";
    $("dropSubtitle").innerHTML = 'or <b>browse to choose</b>';
    $("compressOptions").hidden = extracting;
    $("zipSettings").hidden = format !== "ZIP";
    $("fileTypeBadges").innerHTML = extracting
      ? "<span>zip · tar · tar.gz · gzip · deflate</span><span>read on this device</span>"
      : "<span>zip · tar · tar.gz · gzip · deflate</span><span>100 MB each · 300 MB total</span>";

    $("fileInput").accept = extracting ? "" : "";
    $("fileInput").multiple = extracting || !isSingleStream();
    $("fileInput").setAttribute("aria-label", extracting ? "Choose archives to unpack" : "Choose files to compress");

    $("workspaceHint").textContent = extracting
      ? (state.opened ? "What this archive holds. Nothing is written until you ask for it." : "Choose an archive to look inside it.")
      : hintForFormat();

    $("totalLabel").textContent = extracting ? "Unpacked size" : "Total selected";

    var hasFiles = extracting ? !!(state.opened && state.opened.entries.length) : state.files.length > 0;
    $("workspace").hidden = !hasFiles;
    $("mainBtn").disabled = !hasFiles || state.busy;

    if (extracting) {
      var count = state.opened ? state.opened.entries.length : 0;
      $("buttonText").textContent = count > 1 ? "Download all as ZIP" : "Download file";
      $("secondBtn").hidden = count === 0;
      $("secondBtn").textContent = count > 1 ? "Download individually" : "Download as ZIP";
    } else {
      $("buttonText").textContent = format === "ZIP" || format === "TAR" || format === "TAR.GZ"
        ? "Compress & download"
        : "Create ." + format.toLowerCase() + " file";
      $("secondBtn").hidden = true;
    }

    drawRows();
  }

  function drawRows() {
    var list = $("fileList");
    list.replaceChildren();

    if (state.mode === "extract") {
      if (!state.opened) {
        $("fileCount").textContent = "";
        $("totalSize").textContent = "0 B";
        return;
      }
      var entries = state.opened.entries;
      $("fileCount").textContent = "(" + entries.length + ")";
      $("totalSize").textContent = fmt(entries.reduce(function (sum, e) { return sum + e.size; }, 0));
      entries.forEach(function (entry) {
        list.append(row(entry.path, tagFor(entry.path), fmt(entry.size),
          state.opened.sources > 1 ? "from " + entry.source : ""));
      });
      return;
    }

    $("fileCount").textContent = state.files.length ? "(" + state.files.length + ")" : "";
    $("totalSize").textContent = fmt(totalSize());

    state.files.forEach(function (file, index) {
      var advice = A.advice(file.name, file.size);
      var small = fmt(file.size) + (advice.note ? " · " + advice.note : "");
      var node = row(file.name, tagFor(file.name), "", "", small, advice.packed);
      var button = node.querySelector(".drop-file");
      button.addEventListener("click", function () {
        state.files.splice(index, 1);
        $("stats").hidden = true;
        hideProgress();
        draw();
      });
      list.append(node);
    });
  }

  function row(name, tag, right, note, small, warn) {
    var node = document.createElement("div");
    node.className = "row";

    var badge = document.createElement("span");
    badge.className = "tag " + tag.className;
    badge.textContent = tag.label;
    node.append(badge);

    var what = document.createElement("div");
    what.className = "what";
    var title = document.createElement("b");
    title.textContent = name;
    title.title = name;
    what.append(title);
    var sub = document.createElement("small");
    sub.textContent = small || note || "";
    if (warn) sub.className = "warn";
    what.append(sub);
    node.append(what);

    if (right) {
      var num = document.createElement("span");
      num.className = "num";
      num.textContent = right;
      node.append(num);
    }

    if (state.mode === "compress") {
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "drop-file";
      remove.setAttribute("aria-label", "Remove " + name);
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
      node.append(remove);
    }
    return node;
  }

  var TAGS = {
    zip: "zip", tar: "tar", gz: "gz", tgz: "gz", gzip: "gz", deflate: "gz"
  };

  function tagFor(name) {
    var ext = String(name).split(".").pop().toLowerCase();
    if (/\.tar\.gz$/i.test(name)) ext = "tgz";
    return { label: (ext || "file").slice(0, 4).toUpperCase(), className: TAGS[ext] || "" };
  }

  /* ------------------------------------------------------------ file intake */

  function addFiles(fileList) {
    if (state.busy) return;
    var incoming = Array.prototype.slice.call(fileList);
    if (!incoming.length) return;
    clearMessage();

    if (state.mode === "extract") {
      state.files = incoming.slice(0, 12);
      readArchives();
      return;
    }

    var tooBig = incoming.filter(function (f) { return f.size > MAX_FILE; });
    if (tooBig.length) {
      showMessage(tooBig.map(function (f) { return f.name; }).join(", ") + (tooBig.length === 1 ? " is" : " are") + " over the 100 MB per-file limit.");
    }
    var usable = incoming.filter(function (f) { return f.size <= MAX_FILE; });

    if (isSingleStream()) {
      if (usable.length + state.files.length > 1) {
        showMessage("GZIP and DEFLATE hold one file each. Choose one, or pick ZIP to bundle several.");
        usable = state.files.length ? [] : usable.slice(0, 1);
      }
    }

    var known = new Set(state.files.map(function (f) { return f.name + "|" + f.size + "|" + f.lastModified; }));
    var running = totalSize();
    usable.forEach(function (file) {
      var key = file.name + "|" + file.size + "|" + file.lastModified;
      if (known.has(key)) return;
      if (running + file.size > MAX_TOTAL) {
        showMessage("The selection is capped at 300 MB. Remove a file, or pack them in two runs.");
        return;
      }
      known.add(key);
      running += file.size;
      state.files.push(file);
    });

    $("stats").hidden = true;
    draw();
  }

  /* --------------------------------------------------------------- reading */

  function readArchives() {
    if (!state.files.length) return;
    state.busy = true;
    draw();
    progress(8, "Reading the archive…");

    var combined = [];
    var sources = state.files.length;
    var formats = [];
    var chain = Promise.resolve();

    state.files.forEach(function (file, index) {
      chain = chain.then(function () {
        progress(8 + Math.round((index / sources) * 60), "Reading " + file.name + "…");
        return bytesOf(file).then(function (bytes) {
          var kind = A.detect(bytes);
          return A.open(bytes).then(function (result) {
            var prefix = sources > 1 ? file.name.replace(/\.[^.]+$/, "") + "/" : "";
            result.entries.forEach(function (entry) {
              combined.push({
                path: A.safePath(prefix + entry.path),
                size: entry.size,
                crc: entry.crc,
                source: file.name,
                getBytes: entry.getBytes
              });
            });
            formats.push(result.format);
            return result.format;
          }, function (error) {
            /* One archive that will not open must not sink the others. */
            var reason = kind.decodable ? (error.message || "could not be read.") : (kind.reason || "not a format SMLZ can unpack.");
            throw new Error(file.name + ": " + reason);
          });
        });
      });
    });

    chain.then(function () {
      var unpacked = combined.reduce(function (sum, e) { return sum + (e.size || 0); }, 0);
      if (unpacked > MAX_OUTPUT) {
        throw new Error("This unpacks to " + fmt(unpacked) + ", past the 250 MB safety limit for one run.");
      }
      state.opened = { entries: combined, sources: sources, format: formats.join(" + ") || "archive" };
      $("report").hidden = true;
      $("stats").hidden = true;
      hideProgress();
      state.busy = false;
      draw();
    }).catch(function (error) {
      state.opened = null;
      state.busy = false;
      hideProgress();
      draw();
      showMessage(error.message, error.tool ? { href: error.tool, label: "Open ziptastic" } : null);
    });
  }

  /* -------------------------------------------------------------- compress */

  function compress() {
    var format = $("archiveFormat").value;
    var original = totalSize();
    var names = new Set();

    if (!state.files.length) return Promise.reject(new Error("Add a file first."));
    if (isSingleStream() && state.files.length !== 1) {
      return Promise.reject(new Error(format + " takes one file at a time. Choose ZIP, TAR or TAR.GZ to bundle several."));
    }

    progress(5, "Reading your files…");

    var payload = [];
    var chain = Promise.resolve();
    state.files.forEach(function (file, index) {
      chain = chain.then(function () {
        return bytesOf(file).then(function (bytes) {
          payload.push({ name: A.uniqueName(file.name, names), data: bytes, date: new Date(file.lastModified || Date.now()) });
          progress(5 + Math.round(((index + 1) / state.files.length) * 35), "Reading " + file.name + "…");
        });
      });
    });

    return chain.then(function () {
      progress(45, "Compressing…");
      if (format === "ZIP") {
        var store = $("zipMethod").value === "STORE";
        return (store ? Promise.resolve(E.zip(payload)) : E.zipCompressed(payload)).then(function (bytes) {
          return { name: "smlz-files.zip", bytes: bytes, mime: "application/zip",
                   note: store ? "Stored without compression, as asked." : "Deflated, per file, keeping whichever is smaller." };
        });
      }
      if (format === "TAR") {
        return { name: "smlz-files.tar", bytes: A.tarWrite(payload), mime: "application/x-tar", note: "ustar, uncompressed." };
      }
      if (format === "TAR.GZ") {
        return A.gzip(A.tarWrite(payload)).then(function (bytes) {
          return { name: "smlz-files.tar.gz", bytes: bytes, mime: "application/gzip", note: "A TAR, compressed with GZIP." };
        });
      }
      if (format === "GZIP") {
        var file = state.files[0];
        return A.gzipNamed(file.name, payload[0].data, new Date(file.lastModified || Date.now())).then(function (bytes) {
          return { name: file.name + ".gz", bytes: bytes, mime: "application/gzip",
                   note: "The stream carries the name " + file.name + ", so it unpacks as itself." };
        });
      }
      return A.deflate(payload[0].data).then(function (bytes) {
        return { name: state.files[0].name + ".deflate", bytes: bytes, mime: "application/octet-stream", note: "A raw DEFLATE stream, zlib-wrapped." };
      });
    }).then(function (result) {
      progress(90, "Writing the download…");
      download(result.name, result.bytes, result.mime);
      progress(100, result.name + " — " + fmt(result.bytes.length));

      $("stats").hidden = false;
      $("resultSize").textContent = fmt(result.bytes.length);
      var saved = original - result.bytes.length;
      $("savedAmount").textContent = (saved >= 0 ? fmt(saved) : fmt(-saved) + " larger") +
        (original ? " (" + Math.round((saved / original) * 100) + "%)" : "");
      var share = original ? (result.bytes.length / original) * 100 : 0;
      $("ratioText").textContent = original ? Math.round(share) + "% of the original" : "—";
      $("ratioBar").style.width = Math.max(3, Math.min(100, share)) + "%";

      showReport("What was written", result.note, [
        ["archive", result.name],
        ["files", String(state.files.length)],
        ["size", fmt(result.bytes.length) + " of " + fmt(original)]
      ], null);
      return result;
    });
  }

  /* ---------------------------------------------------------------- unpack */

  function unpack(individual) {
    var entries = state.opened.entries;
    var taken = new Set();
    var prepared = [];
    var manifest = [];

    progress(5, "Unpacking…");

    var chain = Promise.resolve();
    entries.forEach(function (entry, index) {
      chain = chain.then(function () {
        return entry.getBytes().then(function (bytes) {
          var path = A.uniqueName(A.safePath(entry.path), taken);
          prepared.push({ path: path, bytes: bytes });
          return A.sha256(bytes).then(function (digest) {
            manifest.push({ path: path, size: bytes.length, crc32: entry.crc != null ? entry.crc : A.crc32(bytes), sha256: digest });
            progress(5 + Math.round(((index + 1) / entries.length) * 70), "Unpacking " + path + "…");
          });
        });
      });
    });

    return chain.then(function () {
      var json = JSON.stringify({
        tool: "smlz",
        version: A.version,
        created: new Date().toISOString(),
        source: state.files.map(function (f) { return f.name; }),
        format: state.opened.format,
        entries: manifest
      }, null, 2);

      if (individual) {
        if (prepared.length > 20) {
          throw new Error("Twenty files at a time is the most a browser will let through. Use Download all as ZIP for " + prepared.length + ".");
        }
        progress(80, "Saving " + prepared.length + (prepared.length === 1 ? " file…" : " files…"));
        var step = Promise.resolve();
        prepared.forEach(function (item) {
          step = step.then(function () {
            download(A.baseName(item.path), item.bytes);
            return new Promise(function (resolve) { window.setTimeout(resolve, 180); });
          });
        });
        return step.then(function () {
          showReport("What came out", "Saved one file at a time. Take the manifest if you want to check them later.", [
            ["format", state.opened.format],
            ["files", String(prepared.length)],
            ["size", fmt(prepared.reduce(function (s, i) { return s + i.bytes.length; }, 0))]
          ], { json: json, name: "smlz-manifest.json" });
          return prepared.length + (prepared.length === 1 ? " file is ready." : " files are ready.");
        });
      }

      progress(80, "Building the ZIP…");
      if (prepared.length === 1) {
        download(A.baseName(prepared[0].path), prepared[0].bytes);
        showReport("What came out", "One file, saved as it was named inside the archive.", [
          ["format", state.opened.format],
          ["file", prepared[0].path],
          ["size", fmt(prepared[0].bytes.length)]
        ], { json: json, name: "smlz-manifest.json" });
        return prepared[0].path + " is ready.";
      }

      var files = prepared.map(function (item) { return { name: item.path, data: item.bytes }; });
      files.push({ name: "smlz-manifest.json", data: new TextEncoder().encode(json) });
      return E.zipCompressed(files).then(function (bytes) {
        download("smlz-unpacked.zip", bytes, "application/zip");
        showReport("What came out", "Folder shapes kept, CRCs checked as each file was read, and the manifest travels inside the ZIP.", [
          ["format", state.opened.format],
          ["files", String(prepared.length)],
          ["size", fmt(prepared.reduce(function (s, i) { return s + i.bytes.length; }, 0))],
          ["zip", fmt(bytes.length)]
        ], { json: json, name: "smlz-manifest.json" });
        return prepared.length + " files unpacked, with a SHA-256 manifest inside the ZIP.";
      });
    });
  }

  function showReport(title, note, pairs, manifest) {
    $("report").hidden = false;
    $("reportTitle").textContent = title;
    var noteNode = $("reportNote");
    noteNode.replaceChildren(document.createTextNode(note));

    if (manifest) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "link-btn";
      button.textContent = "Download " + manifest.name;
      button.style.padding = "2px 0";
      button.addEventListener("click", function () {
        download(manifest.name, new TextEncoder().encode(manifest.json), "application/json");
      });
      noteNode.append(document.createTextNode(" "));
      noteNode.append(button);
    }

    var list = $("reportList");
    list.replaceChildren();
    pairs.forEach(function (pair) {
      var dt = document.createElement("dt");
      dt.textContent = pair[0];
      var dd = document.createElement("dd");
      dd.textContent = pair[1];
      list.append(dt, dd);
    });
  }

  /* --------------------------------------------------------------- actions */

  function run(task) {
    if (state.busy) return;
    state.busy = true;
    clearMessage();
    $("stats").hidden = true;
    $("report").hidden = true;
    $("mainBtn").disabled = true;
    $("secondBtn").disabled = true;
    $("buttonText").textContent = state.mode === "extract" ? "Unpacking…" : "Compressing…";
    progress(2, "Starting…");

    task.then(function (message) {
      if (message) progress(100, message);
      state.busy = false;
      $("mainBtn").disabled = false;
      $("secondBtn").disabled = false;
      $("buttonText").textContent = "Done";
      window.setTimeout(function () { draw(); }, 1600);
    }).catch(function (error) {
      state.busy = false;
      hideProgress();
      $("mainBtn").disabled = false;
      $("secondBtn").disabled = false;
      draw();
      showMessage(error.message || "That did not work. Check the file and try again.",
        error.tool ? { href: error.tool, label: "Open ziptastic" } : null);
    });
  }

  /* ---------------------------------------------------------------- wiring */

  $("compressMode").addEventListener("click", function () { setMode("compress"); });
  $("extractMode").addEventListener("click", function () { setMode("extract"); });

  $("archiveFormat").addEventListener("change", function () {
    if (isSingleStream() && state.files.length > 1) {
      state.files = state.files.slice(0, 1);
      showMessage("GZIP and DEFLATE take one file at a time.");
    }
    $("stats").hidden = true;
    draw();
  });

  $("addMore").addEventListener("click", function (event) {
    event.stopPropagation();
    $("fileInput").click();
  });

  $("dropzone").addEventListener("click", function (event) {
    if (event.target.closest("select, label, button")) return;
    $("fileInput").click();
  });

  $("dropzone").addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("fileInput").click();
    }
  });

  $("fileInput").addEventListener("change", function (event) {
    addFiles(event.target.files);
    event.target.value = "";
  });

  ["dragenter", "dragover"].forEach(function (type) {
    $("dropzone").addEventListener(type, function (event) {
      event.preventDefault();
      $("dropzone").classList.add("is-over");
    });
  });
  ["dragleave", "drop"].forEach(function (type) {
    $("dropzone").addEventListener(type, function (event) {
      event.preventDefault();
      $("dropzone").classList.remove("is-over");
    });
  });
  $("dropzone").addEventListener("drop", function (event) {
    if (event.dataTransfer && event.dataTransfer.files) addFiles(event.dataTransfer.files);
  });
  document.addEventListener("dragover", function (event) { event.preventDefault(); });
  document.addEventListener("drop", function (event) { event.preventDefault(); });

  $("mainBtn").addEventListener("click", function () {
    run(state.mode === "extract" ? unpack(false) : compress());
  });

  $("secondBtn").addEventListener("click", function () {
    run(unpack(state.opened && state.opened.entries.length > 1));
  });

  /* theme: follow the system unless a choice was made */
  var THEME_KEY = "smlz-theme";
  $("themeToggle").addEventListener("click", function () {
    var dark = document.documentElement.getAttribute("data-theme") === "dark" ||
      (!document.documentElement.hasAttribute("data-theme") &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "light" : "dark");
    try { localStorage.setItem(THEME_KEY, dark ? "light" : "dark"); } catch (e) { /* private mode */ }
  });
  try {
    var stored = localStorage.getItem(THEME_KEY);
    if (stored) document.documentElement.setAttribute("data-theme", stored);
  } catch (e) { /* private mode: the system preference is enough */ }

  /* the source, zipped, from the same folder this page was served from */
  var PROJECT_FILES = ["index.html", "theme.css", "styles.css", "archive.js", "app.js", "vendor/export-kit.js", "README.md"];

  $("downloadProject").addEventListener("click", function () {
    var button = $("downloadProject");
    var label = button.querySelector(".label");
    var original = label.textContent;
    button.disabled = true;
    label.textContent = "Packing…";

    Promise.all(PROJECT_FILES.map(function (path) {
      return fetch(path).then(function (response) {
        if (!response.ok) throw new Error("missing");
        return response.text().then(function (text) { return { name: path, data: text }; });
      });
    })).then(function (files) {
      return E.zipCompressed(files).then(function (bytes) {
        download("smlz-project.zip", bytes, "application/zip");
      });
    }).catch(function () {
      showMessage("The source files could not be read here. They are in the repository instead.",
        { href: "https://github.com/drsamonline/smlz", label: "Open the repository" });
    }).then(function () {
      button.disabled = false;
      label.textContent = original;
    });
  });

  draw();
})();
