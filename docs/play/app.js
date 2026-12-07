/* app.js — the SMLZ screen. All the file handling is in archive.js; this file
 * only moves state around and draws it.
 *
 * Three rules worth keeping in mind while reading it:
 *   - nothing is uploaded, so every path here is a Blob in this tab;
 *   - every failure says what happened in words a person can act on;
 *   - a long job can always be stopped, and a written archive is checked
 *     against what went into it before it is handed over.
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
  var MAX_INDIVIDUAL = 20;

  var $ = function (id) { return document.getElementById(id); };
  var fmt = A.human;
  var LIB = window.SMLZLib || { visible: function (entries) { return entries; }, sampleOffsets: function (size) { return [[0, size]]; }, nextStep: function () { return ""; }, manifestOf: function () { return {}; } };
  var I18N = window.I18N || { t: function (text) { return text; }, apply: function () {}, setLang: function () {}, guess: function () { return "en"; }, lang: function () { return "en"; } };
  var t = function (text) { return I18N.t(text); };

  var state = {
    mode: "compress",
    files: [],
    opened: null,
    selected: new Set(),
    verified: null,
    filter: "",
    sort: "name",
    busy: false,
    cancelled: false,
    job: 0,
    messageTimer: 0
  };

  /* ------------------------------------------------------------- plumbing */

  function showMessage(text, link) {
    var box = $("message");
    box.replaceChildren();
    box.append(document.createTextNode(text));
    var step = LIB.nextStep(text);
    if (step) {
      var hint = document.createElement("span");
      hint.className = "nextstep";
      hint.textContent = step;
      box.append(document.createTextNode(" "));
      box.append(hint);
    }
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

  var progressStarted = 0;

  function progress(percent, text) {
    var wrap = $("progressWrap");
    if (wrap.hidden) progressStarted = Date.now();
    wrap.hidden = false;
    if (percent != null) $("progressBar").style.width = Math.max(0, Math.min(100, percent)) + "%";
    if (text != null) {
      var elapsed = progressStarted ? Math.round((Date.now() - progressStarted) / 1000) : 0;
      $("statusText").textContent = text + (elapsed >= 2 ? " · " + elapsed + " s" : "");
    }
  }

  function hideProgress() {
    $("progressWrap").hidden = true;
    $("progressBar").style.width = "0%";
    $("statusText").textContent = "";
    $("cancelBtn").hidden = true;
  }

  /* Every loop over files asks this before its next item. Cancelling is a flag,
     not a race: the job stops between items, so nothing is left half-written. */
  function checkpoint() {
    if (state.cancelled) throw new Error("Cancelled. Nothing was written.");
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

  /* A folder upload gives every file a relative path. That path is the name it
     should have inside the archive, so the tree survives the round trip. A name
     typed into the row wins over both, and is kept on the File rather than in a
     parallel array, so reordering cannot desynchronise it. */
  var nameOverrides = new WeakMap();

  function packName(file) {
    var override = nameOverrides.get(file);
    return A.safePath(override || file.webkitRelativePath || file.name);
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
    state.selected = new Set();
    state.verified = null;
    state.filter = "";
    $("fileInput").value = "";
    $("folderInput").value = "";
    $("filterText").value = "";
    hideProgress();
    closePreview();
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
    var verifying = state.mode === "verify";
    var format = $("archiveFormat").value;

    $("compressMode").setAttribute("aria-pressed", String(state.mode === "compress"));
    $("extractMode").setAttribute("aria-pressed", String(extracting));
    $("verifyMode").setAttribute("aria-pressed", String(verifying));
    $("dropTitle").textContent = t(verifying
      ? "Drop a manifest and the files it describes"
      : extracting ? "Drop archives to unpack" : "Drop files or a folder to compress");
    $("dropSubtitle").textContent = verifying
      ? "smlz-manifest.json + the files it describes"
      : t("or browse to choose");
    $("compressOptions").hidden = state.mode !== "compress";
    $("zipSettings").hidden = format !== "ZIP";
    $("deflateSettings").hidden = format !== "DEFLATE";
    $("fileTypeBadges").innerHTML = state.mode === "compress"
      ? "<span>zip · tar · tar.gz · gzip · deflate</span><span>100 MB each · 300 MB total</span>"
      : verifying
        ? "<span>smlz-manifest.json</span><span>digests checked on this device</span>"
        : "<span>zip · tar · tar.gz · gzip · deflate</span><span>read on this device</span>";

    $("fileInput").multiple = state.mode !== "compress" || !isSingleStream();
    $("fileInput").setAttribute("aria-label",
      verifying ? "Choose the manifest and the files" : extracting ? "Choose archives to unpack" : "Choose files to compress");
    $("folderInput").disabled = state.mode !== "compress" || isSingleStream();
    $("addFolder").hidden = state.mode !== "compress" || isSingleStream();
    $("addMore").textContent = verifying ? "+ Add files" : "+ Add files";

    var hasFiles = verifying ? !!(state.verified || state.files.length)
      : extracting ? !!(state.opened && state.opened.entries.length)
      : state.files.length > 0;
    $("workspace").hidden = !hasFiles;
    $("filters").hidden = !extracting || !state.opened;
    $("passwordWrap").hidden = !extracting || !state.opened ||
      !state.opened.entries.some(function (entry) { return entry.encrypted; });

    $("workspaceHint").textContent = verifying
      ? (state.verified
          ? "Each file was hashed here and compared with the digest in the manifest."
          : "Choose the manifest and the files that came with it.")
      : extracting
        ? (state.opened ? "What this archive holds. Nothing is written until you ask for it." : "Choose an archive to look inside it.")
        : hintForFormat();

    $("totalLabel").textContent = t(verifying ? "Files checked"
      : extracting ? "Unpacked size" : "Total selected");

    if (verifying) {
      $("buttonText").textContent = t("Choose files to verify");
      $("mainBtn").disabled = state.busy;
      $("secondBtn").hidden = true;
    } else if (extracting) {
      var chosen = state.selected.size;
      var total = state.opened ? state.opened.entries.length : 0;
      $("buttonText").textContent = chosen === 0
        ? t("Choose files to verify")
        : chosen === 1 ? t("Download as ZIP")
        : chosen === total ? t("Download all as ZIP")
        : t("Download as ZIP") + " (" + chosen + "/" + total + ")";
      $("secondBtn").hidden = chosen === 0;
      $("secondBtn").textContent = chosen > 1 ? t("Download individually") : t("Download as ZIP");
      $("mainBtn").disabled = chosen === 0 || state.busy;
    } else {
      $("buttonText").textContent = format === "ZIP" || format === "TAR" || format === "TAR.GZ"
        ? t("Compress & download")
        : "Create ." + format.toLowerCase() + " file";
      $("secondBtn").hidden = true;
      $("mainBtn").disabled = !hasFiles || state.busy;
    }

    drawRows();
    refreshEstimate();
  }

  function visibleEntries() {
    if (!state.opened) return [];
    return LIB.visible(state.opened.entries, state.filter, state.sort);
  }

  /* A ZIP can hold a hundred thousand entries. Building a row for each one locks
     the tab for seconds and helps nobody: the list is filtered and sorted, so what
     a reader needs is the top of it and a way to narrow. */
  var ROW_LIMIT = 500;

  function drawRows() {
    var list = $("fileList");
    list.replaceChildren();

    if (state.mode === "verify") {
      if (!state.verified) {
        $("fileCount").textContent = state.files.length ? "(" + state.files.length + ")" : "";
        $("totalSize").textContent = "—";
        $("filterCount").textContent = "";
        return;
      }
      var rows = state.verified.result.results;
      var counts = state.verified.result.counts;
      $("fileCount").textContent = "(" + rows.length + ")";
      $("totalSize").textContent = String(counts.ok) + " / " + rows.length;
      $("filterCount").textContent = counts.mismatch || counts.missing
        ? counts.mismatch + " changed, " + counts.missing + " missing"
        : "every digest matched";
      rows.forEach(function (row) {
        var built = baseRow(row.path, tagFor(row.path));
        var sub = document.createElement("small");
        sub.textContent = row.detail || "";
        built.what.append(sub);
        var chip = document.createElement("span");
        chip.className = "note " + (row.state === "ok" ? "ok" : "bad");
        chip.textContent = row.state === "ok" ? "matches" : row.state;
        built.node.append(chip);
        list.append(built.node);
      });
      return;
    }

    if (state.mode === "extract") {
      if (!state.opened) {
        $("fileCount").textContent = "";
        $("totalSize").textContent = "0 B";
        $("filterCount").textContent = "";
        return;
      }
      var all = state.opened.entries;
      var shown = visibleEntries();
      var chosenSize = all.reduce(function (sum, entry) {
        return state.selected.has(entry.path) ? sum + (entry.size || 0) : sum;
      }, 0);

      $("fileCount").textContent = "(" + all.length + ")";
      $("totalSize").textContent = fmt(chosenSize);
      $("filterCount").textContent = state.filter.trim() || state.sort !== "name"
        ? shown.length + " of " + all.length + " shown"
        : all.length + (all.length === 1 ? " entry" : " entries");

      if (!shown.length) {
        var none = document.createElement("p");
        none.className = "empty";
        none.textContent = "No entry matches “" + state.filter.trim() + "”.";
        list.append(none);
        return;
      }

      shown.slice(0, ROW_LIMIT).forEach(function (entry) {
        var isChosen = state.selected.has(entry.path);
        var node = entryRow(entry, isChosen);
        list.append(node);
      });

      if (shown.length > ROW_LIMIT) {
        var more = document.createElement("p");
        more.className = "rowsmore";
        more.textContent = "Showing " + ROW_LIMIT + " of " + shown.length.toLocaleString() +
          " — filter or sort to bring the rest into reach. All " + shown.length.toLocaleString() +
          " are still unpacked.";
        list.append(more);
      }
      return;
    }

    $("fileCount").textContent = state.files.length ? "(" + state.files.length + ")" : "";
    $("totalSize").textContent = fmt(totalSize());

    state.files.forEach(function (file, index) {
      var name = packName(file);
      var advice = A.advice(name, file.size);
      var small = fmt(file.size) + (advice.note ? " · " + advice.note : "");
      var node = fileRow(name, file, small, advice.packed, index);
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

  var TAGS = { zip: "zip", tar: "tar", gz: "gz", tgz: "gz", gzip: "gz", deflate: "gz" };

  function tagFor(name) {
    var ext = String(name).split(".").pop().toLowerCase();
    if (/\.tar\.gz$/i.test(name)) ext = "tgz";
    return { label: (ext || "file").slice(0, 4).toUpperCase(), className: TAGS[ext] || "" };
  }

  function baseRow(name, tag) {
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
    node.append(what);
    return { node: node, what: what };
  }

  function fileRow(name, file, small, warn, index) {
    var built = baseRow(name, tagFor(name));

    /* The name is a button: click it and it becomes an input. */
    var title = built.what.querySelector("b");
    title.setAttribute("role", "button");
    title.setAttribute("tabindex", "0");
    title.setAttribute("title", "Rename this file inside the archive");
    title.addEventListener("click", function () { startRename(); });
    title.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); startRename(); }
    });

    function startRename() {
      var input = document.createElement("input");
      input.type = "text";
      input.className = "rename";
      input.value = packName(file);
      input.setAttribute("aria-label", "Name inside the archive");
      built.what.replaceChild(input, title);
      input.focus();
      input.select();

      var done = false;
      function commit(save) {
        if (done) return;
        done = true;
        if (save) {
          var next = input.value.trim();
          if (next && next !== name) nameOverrides.set(file, A.safePath(next));
        }
        draw();
      }
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); commit(true); }
        if (event.key === "Escape") { event.preventDefault(); commit(false); }
      });
      input.addEventListener("blur", function () { commit(true); });
    }

    var sub = document.createElement("small");
    sub.textContent = small || "";
    if (warn) sub.className = "warn";
    built.what.append(sub);

    var num = document.createElement("span");
    num.className = "num";
    num.textContent = fmt(file.size);
    built.node.append(num);

    var order = document.createElement("span");
    order.className = "order";
    [[-1, "\u2191", "Move up"], [1, "\u2193", "Move down"]].forEach(function (spec) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "nudge";
      button.textContent = spec[1];
      button.setAttribute("aria-label", spec[2] + ": " + name);
      button.disabled = index + spec[0] < 0 || index + spec[0] >= state.files.length;
      button.addEventListener("click", function () {
        var target = index + spec[0];
        if (target < 0 || target >= state.files.length) return;
        var moved = state.files.splice(index, 1)[0];
        state.files.splice(target, 0, moved);
        $("stats").hidden = true;
        draw();
      });
      order.append(button);
    });
    built.node.append(order);

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "drop-file";
    remove.setAttribute("aria-label", "Remove " + name);
    remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    built.node.append(remove);
    return built.node;
  }

  function entryRow(entry, isChosen) {
    var built = baseRow(entry.path, tagFor(entry.path));
    if (!isChosen) built.node.classList.add("muted");

    /* The name opens a preview; the checkbox still chooses it for extraction. */
    var title = built.what.querySelector("b");
    title.setAttribute("role", "button");
    title.setAttribute("tabindex", "0");
    title.setAttribute("title", "Preview this entry");
    title.addEventListener("click", function () { previewEntry(entry); });
    title.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); previewEntry(entry); }
    });

    if (entry.crcMismatch) {
      var warn = document.createElement("span");
      warn.className = "note bad";
      warn.textContent = "crc";
      warn.setAttribute("title", "The local header and the directory record different CRC-32 values for this entry");
      built.node.append(warn);
    }

    var pick = document.createElement("input");
    pick.type = "checkbox";
    pick.className = "pick";
    pick.checked = isChosen;
    pick.setAttribute("aria-label", "Include " + entry.path);
    pick.addEventListener("change", function () {
      if (pick.checked) state.selected.add(entry.path);
      else state.selected.delete(entry.path);
      draw();
    });
    built.node.insertBefore(pick, built.node.firstChild);

    var note = [];
    if (entry.source) note.push("from " + entry.source);
    var sub = document.createElement("small");
    sub.textContent = note.join(" · ");
    built.what.append(sub);

    var num = document.createElement("span");
    num.className = "num";
    num.textContent = fmt(entry.size);
    built.node.append(num);

    if (entry.mode != null && (entry.mode & 0o777) && (entry.mode & 0o777) !== 0o644) {
      var mode = document.createElement("span");
      mode.className = "note";
      mode.textContent = (entry.mode & 0o777).toString(8);
      mode.setAttribute("title", "Unix mode " + (entry.mode & 0o777).toString(8));
      built.node.append(mode);
    }

    if (entry.encrypted) {
      var lock = document.createElement("span");
      lock.className = "note";
      lock.textContent = entry.aes ? "aes-" + ({ 1: "128", 2: "192", 3: "256" }[entry.aes] || "256") : "zipcrypto";
      built.node.append(lock);
    } else if (entry.method != null) {
      var method = document.createElement("span");
      method.className = "note";
      method.textContent = A.methodName(entry.method).replace(/ \(method \d+\)$/, "");
      built.node.append(method);
    }
    return built.node;
  }

  /* A dropped folder is not a File list: it is a tree of entries that has to be
     walked. Each file is renamed to its relative path, which is what the archive
     needs and what the row then shows. */
  function collectDropped(dataTransfer) {
    var items = dataTransfer && dataTransfer.items ? Array.prototype.slice.call(dataTransfer.items) : [];
    var entries = items.map(function (item) {
      return item && item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
    }).filter(Boolean);

    if (!entries.length) {
      return Promise.resolve(Array.prototype.slice.call((dataTransfer && dataTransfer.files) || []));
    }

    var collected = [];

    function walk(entry, prefix) {
      if (!entry) return Promise.resolve();
      if (entry.isFile) {
        return new Promise(function (resolve) {
          entry.file(function (file) {
            try {
              collected.push(new File([file], prefix + entry.name, {
                type: file.type,
                lastModified: file.lastModified
              }));
            } catch (error) {
              /* A browser that refuses the copy keeps the plain file. */
              collected.push(file);
            }
            resolve();
          }, function () { resolve(); });
        });
      }
      if (entry.isDirectory) {
        var reader = entry.createReader();
        var batch = new Promise(function (resolve) {
          var all = [];
          (function readMore() {
            /* A microtask between batches: a reader that calls back synchronously
               would otherwise re-enter this function until the stack ran out. */
            Promise.resolve().then(function () {
              reader.readEntries(function (children) {
                if (!children.length) { resolve(all); return; }
                all = all.concat(Array.prototype.slice.call(children));
                readMore();
              }, function () { resolve(all); });
            });
          })();
        });
        return batch.then(function (children) {
          return children.reduce(function (chain, child) {
            return chain.then(function () { return walk(child, prefix + entry.name + "/"); });
          }, Promise.resolve());
        });
      }
      return Promise.resolve();
    }

    return entries.reduce(function (chain, entry) {
      return chain.then(function () { return walk(entry, ""); });
    }, Promise.resolve()).then(function () { return collected; });
  }

  /* -------------------------------------------------------------- preview */

  var IMAGE_TYPES = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml",
    ico: "image/x-icon"
  };
  var previewUrl = null;

  function looksBinary(bytes) {
    var limit = Math.min(bytes.length, 4096), control = 0, i;
    for (i = 0; i < limit; i++) {
      var byte = bytes[i];
      if (byte === 0) return true;
      if (byte < 9 || (byte > 13 && byte < 32)) control++;
    }
    return limit > 0 && control / limit > 0.1;
  }

  function closePreview() {
    $("preview").hidden = true;
    $("previewText").hidden = true;
    $("previewImage").hidden = true;
    $("previewText").textContent = "";
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  }

  function previewEntry(entry) {
    var panel = $("preview");
    var text = $("previewText");
    var image = $("previewImage");

    panel.hidden = false;
    $("previewName").textContent = entry.path;
    $("previewMeta").textContent = fmt(entry.size) + (entry.encrypted ? " · encrypted" : "");
    text.hidden = true;
    image.hidden = true;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }

    entry.getBytes($("password").value || undefined).then(function (bytes) {
      var extension = String(entry.path).split(".").pop().toLowerCase();
      if (IMAGE_TYPES[extension] && bytes.length < 8 * 1024 * 1024) {
        previewUrl = URL.createObjectURL(new Blob([bytes], { type: IMAGE_TYPES[extension] }));
        image.src = previewUrl;
        image.hidden = false;
        return;
      }
      if (looksBinary(bytes)) {
        text.textContent = "Not text — " + fmt(bytes.length) + " of binary data.";
      } else {
        var slice = bytes.subarray(0, 65536);
        text.textContent = new TextDecoder().decode(slice) +
          (bytes.length > slice.length ? "\n… " + fmt(bytes.length - slice.length) + " more" : "");
      }
      text.hidden = false;
    }).catch(function (error) {
      text.textContent = error.message || "That entry could not be read.";
      text.hidden = false;
    });
  }

  /* ------------------------------------------------------------ file intake */

  function addFiles(fileList, fromFolder) {
    if (state.busy) {
      /* A drop while a job is running used to vanish without a word. */
      showMessage("Still working on the last job. One at a time — drop these when it finishes.");
      return;
    }
    var incoming = Array.prototype.slice.call(fileList || []);
    if (!incoming.length) return;
    clearMessage();

    if (state.mode === "extract") {
      state.files = incoming.slice(0, 12);
      readArchives();
      return;
    }

    if (state.mode === "verify") {
      state.files = incoming.slice(0, 500);
      readVerification();
      return;
    }

    var tooBig = incoming.filter(function (file) { return file.size > MAX_FILE; });
    if (tooBig.length) {
      showMessage(tooBig.map(function (file) { return packName(file); }).join(", ") +
        (tooBig.length === 1 ? " is" : " are") + " over the 100 MB per-file limit.");
    }
    var usable = incoming.filter(function (file) { return file.size <= MAX_FILE; });

    if (isSingleStream()) {
      if (usable.length + state.files.length > 1) {
        showMessage("GZIP and DEFLATE hold one file each. Choose one, or pick ZIP to bundle several.");
        usable = state.files.length ? [] : usable.slice(0, 1);
      }
    }

    var known = new Set(state.files.map(function (file) { return packName(file) + "|" + file.size + "|" + file.lastModified; }));
    var running = totalSize();
    var added = 0;
    usable.forEach(function (file) {
      var key = packName(file) + "|" + file.size + "|" + file.lastModified;
      if (known.has(key)) return;
      if (running + file.size > MAX_TOTAL) {
        showMessage("The selection is capped at 300 MB. Remove a file, or pack them in two runs.");
        return;
      }
      known.add(key);
      running += file.size;
      state.files.push(file);
      added++;
    });

    if (fromFolder && !added && usable.length) {
      showMessage("That folder held nothing new, or nothing under the size limit.");
    }

    $("stats").hidden = true;
    draw();
  }

  /* ------------------------------------------------------------- estimate */

  var estimateToken = 0;

  function sampleOf(file) {
    var ranges = LIB.sampleOffsets(file.size, 64 * 1024);
    if (ranges.length === 1) return bytesOf(file);
    return Promise.all(ranges.map(function (range) {
      return file.slice(range[0], range[1]).arrayBuffer();
    })).then(function (buffers) {
      var total = buffers.reduce(function (sum, buffer) { return sum + buffer.byteLength; }, 0);
      var out = new Uint8Array(total), at = 0;
      buffers.forEach(function (buffer) {
        out.set(new Uint8Array(buffer), at);
        at += buffer.byteLength;
      });
      return out;
    });
  }

  function refreshEstimate() {
    var line = $("estimate");
    if (state.mode !== "compress" || !state.files.length) {
      line.hidden = true;
      return;
    }
    var token = ++estimateToken;
    var total = totalSize();
    Promise.all(state.files.slice(0, 12).map(sampleOf)).then(function (parts) {
      if (token !== estimateToken) return null;
      return A.estimate(parts, total).then(function (result) {
        if (token !== estimateToken) return;
        var share = Math.round(result.ratio * 100);
        line.textContent = "Estimate: about " + fmt(result.projected) + " — " +
          (share >= 100 ? "no gain expected" : share + "% of " + fmt(total)) +
          ", from a " + fmt(result.sampled) + " sample.";
        line.hidden = false;
      });
    }).catch(function () { line.hidden = true; });
  }

  /* --------------------------------------------------------------- reading */

  function readArchives() {
    if (!state.files.length) return;
    state.busy = true;
    state.cancelled = false;
    var job = ++state.job;
    draw();
    progress(8, "Reading the archive…");

    var parts = [];

    var read = state.files.reduce(function (chain, file, index) {
      return chain.then(function () {
        checkpoint();
        progress(8 + Math.round((index / state.files.length) * 40), (index + 1) + " of " + state.files.length + " · reading " + file.name + "…");
        return bytesOf(file).then(function (bytes) {
          parts.push({ name: packName(file), data: bytes, source: file.name });
        });
      });
    }, Promise.resolve());

    read.then(function () {
      checkpoint();
      /* Volumes of one split archive are put back together before anything is
         opened; the rest are opened as they are. */
      var sets = A.joinVolumes(parts.map(function (part) {
        return { name: part.name, data: part.data };
      }));
      var sources = sets.joined.map(function (joined) {
        return { name: joined.name, data: joined.data, volumes: joined.volumes };
      }).concat(sets.rest.map(function (part) {
        return { name: part.name, data: part.data };
      }));

      var combined = [];
      var formats = [];
      var comment = "";
      var skipped = [];
      var multiple = sources.length > 1;

      return sources.reduce(function (chain, source, index) {
        return chain.then(function () {
          checkpoint();
          progress(45 + Math.round((index / sources.length) * 40), "Opening " + source.name + "…");
          var kind = A.detect(source.data);
          return A.open(source.data).then(function (result) {
            var prefix = multiple ? source.name.replace(/\.[^.]+$/, "") + "/" : "";
            result.entries.forEach(function (entry) {
              combined.push({
                path: A.safePath(prefix + entry.path),
                size: entry.size,
                crc: entry.crc,
                crcMismatch: entry.crcMismatch,
                method: entry.method,
                mode: entry.mode,
                encrypted: entry.encrypted,
                aes: entry.aes,
                source: multiple ? source.name : "",
                getBytes: entry.getBytes
              });
            });
            if (result.comment) comment = result.comment;
            if (result.skipped) {
              result.skipped.forEach(function (item) {
                skipped.push(item.name + " (" + item.label + ")");
              });
            }
            if (source.volumes) {
              skipped.push(source.volumes + " volumes joined into " + source.name);
            }
            formats.push(result.format);
            return result.format;
          }, function (error) {
            var reason = kind.decodable ? (error.message || "could not be read.") : (kind.reason || "not a format SMLZ can unpack.");
            /* A new Error loses the handoff the engine put on the old one, and the
               reader then gets a refusal with nowhere to go. Carry it across. */
            var refusal = new Error(source.name + ": " + reason);
            refusal.format = kind.format;
            refusal.tool = error.tool || kind.tool;
            refusal.toolLabel = error.toolLabel || kind.toolLabel;
            throw refusal;
          });
        });
      }, Promise.resolve()).then(function () {
        if (job !== state.job) return;
        var unpacked = combined.reduce(function (sum, entry) { return sum + (entry.size || 0); }, 0);
        if (unpacked > MAX_OUTPUT) {
          throw new Error("This unpacks to " + fmt(unpacked) + ", past the 250 MB safety limit for one run.");
        }
        state.opened = {
          entries: combined,
          sources: sources.length,
          format: formats.join(" + ") || "archive",
          comment: comment,
          skipped: skipped
        };
        state.selected = new Set(combined.map(function (entry) { return entry.path; }));
        $("report").hidden = true;
        $("stats").hidden = true;
        state.busy = false;
        hideProgress();
        draw();
      });
    }).catch(function (error) {
      if (job !== state.job) return;
      state.opened = null;
      state.selected = new Set();
      state.busy = false;
      hideProgress();
      draw();
      showMessage(error.message, error.tool ? { href: error.tool, label: "Open " + (error.toolLabel || "ziptastic") } : null);
    });
  }

  /* ---------------------------------------------------------------- verify */

  function readVerification() {
    if (!state.files.length) return;
    state.busy = true;
    state.cancelled = false;
    state.verified = null;
    var job = ++state.job;
    $("cancelBtn").hidden = false;
    draw();
    progress(10, "Reading the files…");

    Promise.all(state.files.map(function (file) {
      return bytesOf(file).then(function (bytes) { return { name: packName(file), data: bytes }; });
    })).then(function (list) {
      var manifest = null, manifestIndex = -1;
      for (var i = 0; i < list.length; i++) {
        try {
          manifest = A.parseManifest(list[i].data);
          manifestIndex = i;
          break;
        } catch (error) { /* not this one */ }
      }
      if (!manifest) {
        throw new Error("None of those files is an SMLZ manifest. Choose the smlz-manifest.json that came out with the unpack.");
      }
      var rest = list.filter(function (item, index) { return index !== manifestIndex; });
      progress(40, "Hashing " + rest.length + (rest.length === 1 ? " file…" : " files…"));
      return A.verifyManifest(manifest, rest).then(function (result) {
        if (job !== state.job) return;
        state.verified = {
          result: result,
          manifest: list[manifestIndex].name,
          created: manifest.created || "",
          format: manifest.format || ""
        };
        state.busy = false;
        hideProgress();
        draw();
        var counts = result.counts;
        showReport(result.ok ? "Every digest matches" : "Some files do not match", result.ok
          ? "Each file was hashed here and compared with the digest the manifest recorded when it was unpacked."
          : "A file whose digest differs has changed since it was unpacked, or is not the file the manifest describes.", [
          ["manifest", list[manifestIndex].name],
          ["recorded", manifest.created || "—"],
          ["checked", String(result.results.length)],
          ["matched", String(counts.ok)],
          ["changed", String(counts.mismatch)],
          ["missing", String(counts.missing)]
        ], null);
      });
    }).catch(function (error) {
      if (job !== state.job) return;
      state.busy = false;
      state.verified = null;
      hideProgress();
      draw();
      showMessage(error.message || "Could not check those files.");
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
        checkpoint();
        return bytesOf(file).then(function (bytes) {
          payload.push({ name: A.uniqueName(packName(file), names), data: bytes, date: new Date(file.lastModified || Date.now()) });
          progress(5 + Math.round(((index + 1) / state.files.length) * 30), (index + 1) + " of " + state.files.length + " · " + packName(file));
        });
      });
    });

    return chain.then(function () {
      checkpoint();
      progress(40, "Compressing…");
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
        return A.gzipNamed(packName(file), payload[0].data, new Date(file.lastModified || Date.now())).then(function (bytes) {
          var info = A.gzipInfo(bytes);
          return { name: packName(file) + ".gz", bytes: bytes, mime: "application/gzip",
                   gzip: info,
                   note: "The stream carries the name " + packName(file) + ", so it unpacks as itself." };
        });
      }
      var raw = $("deflateWrapper").value === "raw";
      var pack = raw ? A.deflateRaw(payload[0].data) : A.deflate(payload[0].data);
      return pack.then(function (bytes) {
        return {
          name: packName(state.files[0]) + (raw ? ".raw.deflate" : ".deflate"),
          bytes: bytes,
          mime: "application/octet-stream",
          note: raw ? "A raw DEFLATE stream, no wrapper." : "A zlib-wrapped DEFLATE stream."
        };
      });
    }).then(function (result) {
      checkpoint();
      /* Self-check: reopen what was just written and compare it with what went in.
         An archive that cannot restore itself is not a download, it is a bug. */
      var checkable = format === "ZIP" || format === "TAR" || format === "TAR.GZ";
      if (!checkable) return { result: result, verdict: null, gzip: result.gzip || null };
      progress(75, "Checking the archive against its contents…");
      return A.verifyArchive(result.bytes, payload).then(function (verdict) {
        if (!verdict.ok) {
          throw new Error("The archive failed its own check: " + verdict.problems.join("; ") + ". Nothing was downloaded.");
        }
        return { result: result, verdict: verdict, gzip: result.gzip || null };
      });
    }).then(function (out) {
      checkpoint();
      var result = out.result;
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

      var pairs = [
        ["archive", result.name],
        ["files", String(payload.length)],
        ["size", fmt(result.bytes.length) + " of " + fmt(original)],
        ["self-check", out.verdict ? "verified — reopened and compared, " + out.verdict.checked + " of " + payload.length + " entries" : "not applicable to a single stream"]
      ];
      if (out.gzip) {
        pairs.push(["gzip header", "name " + (out.gzip.name || "—") + ", os " + out.gzip.os +
          (out.gzip.extraFlags === 2 ? ", maximum effort" : out.gzip.extraFlags === 4 ? ", fastest" : "")]);
      }
      showReport(t("What was written"), result.note, pairs, null);
      return result;
    });
  }

  /* ---------------------------------------------------------------- unpack */

  function unpack(individual) {
    var chosen = state.opened.entries.filter(function (entry) { return state.selected.has(entry.path); });
    if (!chosen.length) return Promise.reject(new Error("Select at least one entry first."));

    var taken = new Set();
    var prepared = [];
    var manifest = [];

    progress(5, "Unpacking…");

    var chain = Promise.resolve();
    chosen.forEach(function (entry, index) {
      chain = chain.then(function () {
        checkpoint();
        return entry.getBytes($("password").value || undefined).then(function (bytes) {
          var path = A.uniqueName(A.safePath(entry.path), taken);
          prepared.push({ path: path, bytes: bytes });
          return A.sha256(bytes).then(function (digest) {
            manifest.push({ path: path, size: bytes.length, crc32: entry.crc != null ? entry.crc : A.crc32(bytes), sha256: digest });
            progress(5 + Math.round(((index + 1) / chosen.length) * 70), (index + 1) + " of " + chosen.length + " · " + path);
          });
        });
      });
    });

    return chain.then(function () {
      checkpoint();
      var json = JSON.stringify(LIB.manifestOf({
        version: A.version,
        source: state.files.map(function (file) { return file.name; }),
        format: state.opened.format
      }, manifest), null, 2);

      if (individual) {
        if (prepared.length > MAX_INDIVIDUAL) {
          throw new Error("Twenty files at a time is the most a browser will let through. Use Download as ZIP for " + prepared.length + ".");
        }
        progress(80, "Saving " + prepared.length + (prepared.length === 1 ? " file…" : " files…"));
        var step = Promise.resolve();
        prepared.forEach(function (item) {
          step = step.then(function () {
            checkpoint();
            download(A.baseName(item.path), item.bytes);
            return new Promise(function (resolve) { window.setTimeout(resolve, 180); });
          });
        });
        return step.then(function () {
          showReport(t("What came out"), "Saved one file at a time. Take the manifest if you want to check them later.", [
            ["format", state.opened.format],
            ["files", String(prepared.length)],
            ["size", fmt(prepared.reduce(function (sum, item) { return sum + item.bytes.length; }, 0))]
          ], { json: json, name: "smlz-manifest.json" });
          return prepared.length + (prepared.length === 1 ? " file is ready." : " files are ready.");
        });
      }

      progress(80, "Building the ZIP…");
      if (prepared.length === 1) {
        download(A.baseName(prepared[0].path), prepared[0].bytes);
        showReport(t("What came out"), "One file, saved as it was named inside the archive.", [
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
        var note = "Folder shapes kept, CRCs checked as each file was read, and the manifest travels inside the ZIP.";
        if (state.opened.skipped && state.opened.skipped.length) {
          note += " " + state.opened.skipped.length + " non-file member" +
            (state.opened.skipped.length === 1 ? " was" : "s were") +
            " not extracted: " + state.opened.skipped.slice(0, 4).join(", ") +
            (state.opened.skipped.length > 4 ? ", …" : "") + ".";
        }
        var pairs = [
          ["format", state.opened.format],
          ["files", String(prepared.length)],
          ["size", fmt(prepared.reduce(function (sum, item) { return sum + item.bytes.length; }, 0))],
          ["zip", fmt(bytes.length)]
        ];
        if (state.opened.comment) pairs.push(["comment", state.opened.comment]);
        showReport(t("What came out"), note, pairs, { json: json, name: "smlz-manifest.json" });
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

  /* ------------------------------------------------------- write to a folder */

  /* Where the browser has the File System Access API, the files can be written
     straight into a folder the reader chooses — no ZIP, no 250 MB ceiling. The
     walk is a separate function so a test can hand it a mock directory. */
  function writeEntriesToDirectory(rootHandle, entries) {
    var written = 0;
    return entries.reduce(function (chain, entry) {
      return chain.then(function () {
        checkpoint();
        var parts = A.safePath(entry.path).split("/");
        var name = parts.pop() || "file";
        return parts.reduce(function (dirChain, part) {
          return dirChain.then(function (dir) { return dir.getDirectoryHandle(part, { create: true }); });
        }, Promise.resolve(rootHandle)).then(function (dir) {
          return dir.getFileHandle(name, { create: true });
        }).then(function (handle) {
          return entry.getBytes($("password").value || undefined).then(function (bytes) {
            return handle.createWritable().then(function (writable) {
              return writable.write(bytes).then(function () { return writable.close(); }).then(function () {
                written++;
                progress(60 + Math.round((written / entries.length) * 35), "Writing " + entry.path + "…");
              });
            });
          });
        });
      });
    }, Promise.resolve()).then(function () { return written; });
  }

  /* --------------------------------------------------------------- actions */

  function run(task) {
    if (state.busy) return;
    state.busy = true;
    state.cancelled = false;
    state.job++;
    clearMessage();
    $("stats").hidden = true;
    $("report").hidden = true;
    $("mainBtn").disabled = true;
    $("secondBtn").disabled = true;
    $("cancelBtn").hidden = false;
    $("buttonText").textContent = state.mode === "extract" ? "Unpacking…" : "Compressing…";
    progress(2, "Starting…");

    var job = state.job;
    task.then(function (message) {
      if (job !== state.job) return;
      if (message) progress(100, message);
      state.busy = false;
      $("mainBtn").disabled = false;
      $("secondBtn").disabled = false;
      $("cancelBtn").hidden = true;
      $("buttonText").textContent = "Done";
      var finished = state.job;
      /* Only the label goes back: a full redraw here rebuilt the rows a second and
         a half after the work ended, which detached whatever the reader was
         already clicking. */
      window.setTimeout(function () {
        if (state.job !== finished || state.busy) return;
        $("buttonText").textContent = state.mode === "extract" ? "Download file"
          : state.mode === "verify" ? "Choose files to verify"
          : ($("archiveFormat").value === "ZIP" || $("archiveFormat").value === "TAR" || $("archiveFormat").value === "TAR.GZ")
            ? "Compress & download"
            : "Create ." + $("archiveFormat").value.toLowerCase() + " file";
      }, 1600);
    }).catch(function (error) {
      if (job !== state.job) return;
      state.busy = false;
      hideProgress();
      $("mainBtn").disabled = false;
      $("secondBtn").disabled = false;
      draw();
      if (state.cancelled) {
        showMessage("Cancelled. Nothing was written to your device.");
        state.cancelled = false;
        return;
      }
      showMessage(error.message || "That did not work. Check the file and try again.",
        error.tool ? { href: error.tool, label: "Open " + (error.toolLabel || "ziptastic") } : null);
    });
  }

  /* ---------------------------------------------------------------- wiring */

  $("compressMode").addEventListener("click", function () { setMode("compress"); });
  $("extractMode").addEventListener("click", function () { setMode("extract"); });
  $("verifyMode").addEventListener("click", function () { setMode("verify"); });

  /* The theme and the language are remembered; so should the format be. */
  var PREF_KEY = "smlz-prefs";
  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        format: $("archiveFormat").value,
        zipMethod: $("zipMethod").value,
        wrapper: $("deflateWrapper").value
      }));
    } catch (error) { /* private mode */ }
  }
  function loadPrefs() {
    try {
      var saved = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      if (saved.format) $("archiveFormat").value = saved.format;
      if (saved.zipMethod) $("zipMethod").value = saved.zipMethod;
      if (saved.wrapper) $("deflateWrapper").value = saved.wrapper;
    } catch (error) { /* private mode, or an older shape */ }
  }

  $("archiveFormat").addEventListener("change", function () {
    if (isSingleStream() && state.files.length > 1) {
      state.files = state.files.slice(0, 1);
      showMessage("GZIP and DEFLATE take one file at a time.");
    }
    $("stats").hidden = true;
    savePrefs();
    draw();
  });

  $("zipMethod").addEventListener("change", savePrefs);
  $("deflateWrapper").addEventListener("change", savePrefs);

  $("addMore").addEventListener("click", function (event) {
    event.stopPropagation();
    $("fileInput").click();
  });

  $("addFolder").addEventListener("click", function (event) {
    event.stopPropagation();
    $("folderInput").click();
  });

  $("dropzone").addEventListener("click", function (event) {
    if (event.target.closest("select, label, button, input")) return;
    $("fileInput").click();
  });

  $("dropzone").addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("fileInput").click();
    }
  });

  $("fileInput").addEventListener("change", function (event) {
    addFiles(event.target.files, false);
    event.target.value = "";
  });

  $("folderInput").addEventListener("change", function (event) {
    addFiles(event.target.files, true);
    event.target.value = "";
  });

  $("filterText").addEventListener("input", function (event) {
    state.filter = event.target.value;
    draw();
  });

  $("sortOrder").addEventListener("change", function (event) {
    state.sort = event.target.value;
    draw();
  });

  $("previewClose").addEventListener("click", closePreview);

  var canPickFolder = typeof window.showDirectoryPicker === "function";
  $("saveFolderBtn").hidden = !canPickFolder;
  $("saveFolderBtn").addEventListener("click", function () {
    if (state.busy || !state.opened) return;
    var chosen = state.opened.entries.filter(function (entry) { return state.selected.has(entry.path); });
    if (!chosen.length) { showMessage("Select at least one entry first."); return; }

    window.showDirectoryPicker({ mode: "readwrite" }).then(function (directory) {
      state.busy = true;
      state.cancelled = false;
      state.job++;
      var job = state.job;
      $("cancelBtn").hidden = false;
      progress(5, "Writing " + chosen.length + (chosen.length === 1 ? " file…" : " files…"));
      return writeEntriesToDirectory(directory, chosen).then(function (written) {
        if (job !== state.job) return;
        state.busy = false;
        hideProgress();
        draw();
        showReport(t("What came out"), "Written straight into the folder you chose — no ZIP, and no memory ceiling.", [
          ["folder", directory.name],
          ["files", String(written)],
          ["size", fmt(chosen.reduce(function (sum, entry) { return sum + (entry.size || 0); }, 0))]
        ], null);
      });
    }).catch(function (error) {
      state.busy = false;
      hideProgress();
      draw();
      if (error && error.name === "AbortError") return;   /* the reader closed the picker */
      showMessage(error.message || "Could not write to that folder.");
    });
  });

  $("cancelBtn").addEventListener("click", function () {
    state.cancelled = true;
    $("cancelBtn").hidden = true;
    progress(null, "Stopping…");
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
    if (!event.dataTransfer) return;
    collectDropped(event.dataTransfer).then(function (files) {
      addFiles(files, files.some(function (file) { return /\//.test(file.webkitRelativePath || file.name); }));
    }).catch(function () {
      addFiles(event.dataTransfer.files, false);
    });
  });
  document.addEventListener("dragover", function (event) { event.preventDefault(); });
  document.addEventListener("drop", function (event) { event.preventDefault(); });

  $("mainBtn").addEventListener("click", function () {
    if (state.mode === "verify") {
      $("fileInput").click();
      return;
    }
    run(state.mode === "extract" ? unpack(false) : compress());
  });

  $("secondBtn").addEventListener("click", function () {
    run(unpack(state.selected.size > 1));
  });

  /* ---------------------------------------------------------- shortcuts */

  document.addEventListener("keydown", function (event) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target.tagName || "").toUpperCase());
    var meta = event.metaKey || event.ctrlKey;

    if (meta && event.key.toLowerCase() === "o") {
      event.preventDefault();
      $("fileInput").click();
      return;
    }
    if (typing) return;

    if (event.key === "/" && !$("filters").hidden) {
      event.preventDefault();
      $("filterText").focus();
      return;
    }
    if (event.key === "Escape") {
      closePreview();
      clearMessage();
      return;
    }
    if (event.key === "Enter" && !state.busy && !$("mainBtn").disabled) {
      event.preventDefault();
      $("mainBtn").click();
    }
  });

  /* A screenshot on the clipboard is a file: paste it into the selection. */
  document.addEventListener("paste", function (event) {
    var items = (event.clipboardData && event.clipboardData.items) || [];
    var files = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].kind === "file") {
        var file = items[i].getAsFile();
        if (file) files.push(file);
      }
    }
    if (!files.length) return;
    event.preventDefault();
    addFiles(files, false);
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

  /* Offline install: the shell is cached so a second visit needs no network.
     It is a bonus, never a requirement — a failure here changes nothing else. */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () { /* served from somewhere without one */ });
    });
  }

  /* Test hook: the folder walk needs a real drag to reach, which no headless
     browser can perform. browser-test.js drives it with a mock entry tree. */
  window.smlzInternals = {
    collectDropped: collectDropped,
    packName: packName,
    writeEntriesToDirectory: writeEntriesToDirectory
  };

  var LANG_KEY = "smlz-lang";
  var langSelect = $("langSelect");
  if (langSelect) {
    langSelect.addEventListener("change", function () {
      I18N.setLang(langSelect.value);
    });
  }
  loadPrefs();
  I18N.setLang(I18N.guess());
  if (langSelect) langSelect.value = I18N.lang();
  document.addEventListener("smlz:lang", function (event) {
    if (langSelect) langSelect.value = event.detail.lang;
    draw();
  });

  draw();
})();
