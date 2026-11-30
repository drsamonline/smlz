/* archive.js — the SMLZ archive engine. One file, no dependencies.
 *
 * Reads and writes ZIP and TAR, and reads GZIP / DEFLATE, using the platform's
 * own Compression Streams. Nothing here is bundled, nothing is fetched.
 *
 * Three habits are borrowed from ziptastic (github.com/drsamonline/ziptastic),
 * the native CHCE engine:
 *
 *   1. Identify the container by its magic bytes, not by its name. A .zip that
 *      is really a gzip stream still opens, and a file that is not an archive is
 *      refused instead of half-read.
 *   2. Carry a digest. Every entry has a CRC-32; the app can also publish a
 *      SHA-256 manifest of what came out, so an unpack can be checked later.
 *   3. Say when it cannot. A format this engine does not decode is named
 *      plainly, with the tool that does.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Archive = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "1.0.0";
  var A = { version: VERSION };

  var G = typeof globalThis !== "undefined" ? globalThis : this;
  var encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  var decoder = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

  /* ------------------------------------------------------------------ bytes */

  function toBytes(data) {
    if (data == null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === "string") return utf8(data);
    throw new TypeError("archive.js: cannot read " + (typeof data) + " as bytes");
  }

  function utf8(text) {
    if (encoder) return encoder.encode(text);
    return Uint8Array.from(unescape(encodeURIComponent(text)), function (c) { return c.charCodeAt(0); });
  }

  function textOf(bytes) {
    if (decoder) return decoder.decode(bytes);
    return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)));
  }

  function concat(chunks) {
    var total = 0, i, out, off = 0;
    for (i = 0; i < chunks.length; i++) total += chunks[i].length;
    out = new Uint8Array(total);
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
    return out;
  }

  /* ---------------------------------------------------------------- crc-32 */

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256), c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(data) {
    var bytes = toBytes(data), c = 0xffffffff, i;
    for (i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  A.crc32 = crc32;

  /* --------------------------------------------------- compression streams */

  function canStream() {
    return typeof G.CompressionStream !== "undefined" && typeof G.DecompressionStream !== "undefined";
  }
  A.canStream = canStream;

  function transform(bytes, format, kind) {
    if (!canStream()) {
      return Promise.reject(new Error(
        "This browser has no Compression Streams. Use a current Chrome, Edge, Firefox or Safari."));
    }
    var stream = kind === "compress" ? new G.CompressionStream(format) : new G.DecompressionStream(format);
    var writer = stream.writable.getWriter();
    var reader = stream.readable.getReader();
    var chunks = [], total = 0;
    var pump = writer.write(toBytes(bytes)).then(function () { return writer.close(); });
    return new Promise(function (resolve, reject) {
      pump.catch(reject);
      (function read() {
        reader.read().then(function (r) {
          if (r.done) {
            var out = new Uint8Array(total), off = 0, i;
            for (i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
            resolve(out);
          } else { chunks.push(r.value); total += r.value.length; read(); }
        }, reject);
      })();
    });
  }

  A.gzip = function (b) { return transform(b, "gzip", "compress"); };
  A.gunzip = function (b) { return transform(b, "gzip", "decompress"); };
  A.deflate = function (b) { return transform(b, "deflate", "compress"); };
  A.inflate = function (b) { return transform(b, "deflate", "decompress"); };
  A.deflateRaw = function (b) { return transform(b, "deflate-raw", "compress"); };
  A.inflateRaw = function (b) { return transform(b, "deflate-raw", "decompress"); };

  /* ------------------------------------------------------- format sniffing */

  function startsWith(bytes, sig, offset) {
    offset = offset || 0;
    if (bytes.length < offset + sig.length) return false;
    for (var i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
    return true;
  }

  /* The container is named by its bytes. The extension is a hint, never proof. */
  /* The siblings a refusal can point at. SMLZ carries no binary decoders, so a
     format it cannot read is not a dead end: it names what does read it, and says
     which of those is a fleet member. ziptastic decodes .dr and nothing else;
     kosh extracts .tar.xz, .tar.bz2 and .tar.zst and inspects the rest; the bare
     streams belong to their own upstream programs. */
  var TOOL_ZIPTASTIC = "https://github.com/drsamonline/ziptastic";
  var TOOL_KOSH = "https://github.com/drsamonline/kosh";

  function detect(bytes) {
    var b = toBytes(bytes);
    if (!b.length) {
    return { format: "empty", label: "Empty file", decodable: false,
             reason: "That file is empty — there is nothing in it to unpack." };
  }

    if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWith(b, [0x50, 0x4b, 0x07, 0x08])) {
      return { format: "zip", label: "ZIP archive", decodable: true };
    }
    if (startsWith(b, [0x1f, 0x8b])) return { format: "gzip", label: "GZIP stream", decodable: true };
    if (startsWith(b, [0x43, 0x48, 0x43, 0x45])) {
      return {
        format: "chce",
        label: "CHCE stream (ziptastic)",
        decodable: false,
        reason: "This is a ziptastic .dr stream. Its codecs (rANS, BWT, PPMd, LZMA2) live in ziptastic, and a2z decodes a .dr in a browser through ziptastic's WebAssembly build.",
        tool: TOOL_ZIPTASTIC,
        toolLabel: "ziptastic"
      };
    }
    if (startsWith(b, [0x28, 0xb5, 0x2f, 0xfd])) return { format: "zstd", label: "Zstandard", decodable: false, reason: "Zstandard needs a decoder SMLZ does not carry. kosh extracts a .tar.zst; a bare .zst stream needs the zstd program.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return { format: "xz", label: "XZ", decodable: false, reason: "XZ needs an LZMA2 decoder, which SMLZ does not carry. kosh extracts a .tar.xz; a bare .xz stream needs the xz program.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x42, 0x5a, 0x68])) return { format: "bzip2", label: "bzip2", decodable: false, reason: "bzip2 needs a Huffman-stage decoder SMLZ does not carry. kosh extracts a .tar.bz2; a bare .bz2 stream needs the bzip2 program.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { format: "7z", label: "7-Zip", decodable: false, reason: "7-Zip holds LZMA and BCJ filters, and SMLZ carries neither. 7-Zip itself extracts this; kosh will inspect it without unpacking.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return { format: "rar", label: "RAR", decodable: false, reason: "RAR's compression is proprietary; unrar is the only extractor, and neither SMLZ nor kosh carries it. kosh can still list the members.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x04, 0x22, 0x4d, 0x18])) {
      return { format: "lz4", label: "LZ4 frame", decodable: false, reason: "LZ4 is a speed-first codec SMLZ does not carry. The lz4 program reads it; kosh will identify it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    }
    if (b.length >= 13 && b[0] === 0x5d && b[1] === 0x00 && b[2] === 0x00 && u64(b, 5) > 0) {
      return { format: "lzma", label: "LZMA (alone)", decodable: false, reason: "This is a bare LZMA stream, which SMLZ does not carry. The xz program reads it; kosh will identify it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    }
    if (startsWith(b, [0x4d, 0x53, 0x43, 0x46])) return { format: "cab", label: "Microsoft Cabinet", decodable: false, reason: "CAB needs Microsoft's LZX/MSZIP decoder; kosh opens it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x21, 0x3c, 0x61, 0x72, 0x63, 0x68, 0x3e, 0x0a])) return { format: "ar", label: "ar archive (.deb)", decodable: false, reason: "ar is a container of members, not a compressed archive. kosh reads it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x78, 0x61, 0x72, 0x21])) return { format: "xar", label: "XAR archive", decodable: false, reason: "XAR needs Apple's decoder. kosh reads it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    if (startsWith(b, [0x30, 0x37, 0x30, 0x37, 0x30, 0x31]) || startsWith(b, [0x30, 0x37, 0x30, 0x37, 0x30, 0x37])) {
      return { format: "cpio", label: "cpio archive", decodable: false, reason: "cpio is a Unix container SMLZ does not carry. kosh reads it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    }
    if (b.length >= 6 && b[2] === 0x2d && b[3] === 0x6c && (b[4] === 0x68 || b[4] === 0x7a)) {
      return { format: "lzh", label: "LHA / LZH archive", decodable: false, reason: "LZH is a Japanese archive format SMLZ does not carry. kosh reads it.", tool: TOOL_KOSH, toolLabel: "kosh" };
    }
    if (b.length >= 32774 && startsWith(b, [0x43, 0x44, 0x30, 0x30, 0x31], 32769)) {
      return { format: "iso", label: "ISO 9660 image", decodable: false, reason: "An ISO is a filesystem image, not an archive. kosh inspects one.", tool: TOOL_KOSH, toolLabel: "kosh" };
    }
    if (b.length >= 262 && startsWith(b, [0x75, 0x73, 0x74, 0x61, 0x72], 257)) {
      return { format: "tar", label: "TAR archive", decodable: true };
    }
    return { format: "unknown", label: "Not an archive SMLZ recognises", decodable: false, reason: "No ZIP, TAR, GZIP, DEFLATE or CHCE signature at the start of this file." };
  }
  A.detect = detect;

  /* ------------------------------------------------------- AES, for ZIP only */

  /* WinZip's AES entries are AES-CTR with a little-endian block counter. The
     platform's AES-CTR increments big-endian, so it cannot be used directly —
     and there is no AES-ECB to build a keystream from. What is needed is only
     the block cipher, so this is the block cipher: encryption of a 16-byte
     counter, nothing else. It is verified against a ZIP that pyzipper wrote. */

  var SBOX = (function () {
    var box = new Uint8Array(256), p = 1, q = 1;
    do {
      p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
      box[p] = (x ^ 0x63) & 0xff;
    } while (p !== 1);
    box[0] = 0x63;
    return box;
  })();

  function xtime(b) { return ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff; }

  function expandKey(key) {
    var nk = key.length >> 2, rounds = nk + 6, total = 4 * (rounds + 1);
    var w = new Uint8Array(total * 4);
    w.set(key);
    var rcon = 1;
    for (var i = nk; i < total; i++) {
      var t0 = w[(i - 1) * 4], t1 = w[(i - 1) * 4 + 1], t2 = w[(i - 1) * 4 + 2], t3 = w[(i - 1) * 4 + 3];
      if (i % nk === 0) {
        var swap = t0;
        t0 = SBOX[t1] ^ rcon; t1 = SBOX[t2]; t2 = SBOX[t3]; t3 = SBOX[swap];
        rcon = xtime(rcon);
      } else if (nk > 6 && i % nk === 4) {
        t0 = SBOX[t0]; t1 = SBOX[t1]; t2 = SBOX[t2]; t3 = SBOX[t3];
      }
      w[i * 4] = w[(i - nk) * 4] ^ t0;
      w[i * 4 + 1] = w[(i - nk) * 4 + 1] ^ t1;
      w[i * 4 + 2] = w[(i - nk) * 4 + 2] ^ t2;
      w[i * 4 + 3] = w[(i - nk) * 4 + 3] ^ t3;
    }
    return { words: w, rounds: rounds };
  }

  function encryptBlock(input, schedule) {
    var w = schedule.words, rounds = schedule.rounds;
    var s = new Uint8Array(16);
    var i, t, a0, a1, a2, a3;
    for (i = 0; i < 16; i++) s[i] = input[i] ^ w[i];

    for (var round = 1; round <= rounds; round++) {
      /* SubBytes + ShiftRows, in column-major order (s[r + 4c]) */
      for (i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;

      if (round !== rounds) {
        for (var c = 0; c < 4; c++) {
          a0 = s[c * 4]; a1 = s[c * 4 + 1]; a2 = s[c * 4 + 2]; a3 = s[c * 4 + 3];
          var all = a0 ^ a1 ^ a2 ^ a3;
          s[c * 4] = a0 ^ all ^ xtime(a0 ^ a1);
          s[c * 4 + 1] = a1 ^ all ^ xtime(a1 ^ a2);
          s[c * 4 + 2] = a2 ^ all ^ xtime(a2 ^ a3);
          s[c * 4 + 3] = a3 ^ all ^ xtime(a3 ^ a0);
        }
      }
      for (i = 0; i < 16; i++) s[i] ^= w[round * 16 + i];
    }
    return s;
  }

  /* AES-CTR as WinZip defines it: counter starts at 1 and increments as a
     little-endian 128-bit integer, one block at a time. */
  function aesCtr(cipher, key, start) {
    var schedule = expandKey(key);
    var counter = new Uint8Array(16);
    var value = start || 1, i;
    for (i = 0; i < 16; i++) { counter[i] = value & 0xff; value = Math.floor(value / 256); }
    var out = new Uint8Array(cipher.length);
    for (var offset = 0; offset < cipher.length; offset += 16) {
      var stream = encryptBlock(counter, schedule);
      var n = Math.min(16, cipher.length - offset);
      for (i = 0; i < n; i++) out[offset + i] = cipher[offset + i] ^ stream[i];
      for (i = 0; i < 16; i++) { counter[i] = (counter[i] + 1) & 0xff; if (counter[i] !== 0) break; }
    }
    return out;
  }

  A._aesCtr = aesCtr;
  /* Test hooks: the block cipher and its key schedule, so a published vector can
     be checked rather than only a round trip through a ZIP. */
  A._aesEncryptBlock = function (block, key) { return encryptBlock(block, expandKey(key)); };

  /* ----------------------------------------------------- encrypted entries */

  var SALT_BYTES = { 1: 8, 2: 12, 3: 16 };
  var KEY_BYTES = { 1: 16, 2: 24, 3: 32 };

  function subtle() {
    var c = G.crypto && G.crypto.subtle;
    if (!c) throw new Error("This browser cannot decrypt an encrypted ZIP: it has no Web Crypto. Serve the page over https or localhost.");
    return c;
  }

  function deriveAesKeys(password, salt, keyLength) {
    var c = subtle();
    return c.importKey("raw", utf8(password), "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return c.deriveBits({ name: "PBKDF2", salt: salt, iterations: 1000, hash: "SHA-1" }, base, (keyLength * 2 + 2) * 8);
    }).then(function (bits) {
      var derived = new Uint8Array(bits);
      return {
        aesKey: derived.subarray(0, keyLength),
        macKey: derived.subarray(keyLength, keyLength * 2),
        verifier: derived.subarray(keyLength * 2, keyLength * 2 + 2)
      };
    });
  }

  function hmacSha1(key, data) {
    var c = subtle();
    return c.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]).then(function (k) {
      return c.sign("HMAC", k, data);
    }).then(function (signature) { return new Uint8Array(signature); });
  }

  function decryptAes(raw, entry, password) {
    var aes = entry.aes;
    var saltLength = SALT_BYTES[aes.strength] || 16;
    var keyLength = KEY_BYTES[aes.strength] || 32;
    if (raw.length < saltLength + 2 + 10) {
      return Promise.reject(new Error(entry.name + " is shorter than an encrypted entry can be. The archive is damaged."));
    }
    var salt = raw.subarray(0, saltLength);
    var verifier = raw.subarray(saltLength, saltLength + 2);
    var body = raw.subarray(saltLength + 2, raw.length - 10);
    var mac = raw.subarray(raw.length - 10);

    return deriveAesKeys(password, salt, keyLength).then(function (keys) {
      if (keys.verifier[0] !== verifier[0] || keys.verifier[1] !== verifier[1]) {
        throw new Error("That password did not open " + entry.name + ".");
      }
      return hmacSha1(keys.macKey, body).then(function (expected) {
        for (var i = 0; i < 10; i++) {
          if (expected[i] !== mac[i]) {
            throw new Error("That password did not open " + entry.name + ": the authentication code does not match.");
          }
        }
        return aesCtr(body, keys.aesKey, 1);
      });
    });
  }

  /* Traditional ZipCrypto: three CRC-fed keys, one keystream byte per byte. */
  function zipCryptoDecrypt(raw, entry, password) {
    var keys = { k0: 0x12345678, k1: 0x23456789, k2: 0x34567890 };

    function crcUpdate(crc, byte) {
      return (CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
    }
    function update(byte) {
      keys.k0 = crcUpdate(keys.k0, byte);
      /* 134775813 times a 32-bit value overflows a double, so the multiply is
         done in 32-bit with Math.imul. Without this the keys drift after a few
         bytes and only the check byte gives it away. */
      keys.k1 = (Math.imul((keys.k1 + (keys.k0 & 0xff)) >>> 0, 134775813) + 1) >>> 0;
      keys.k2 = crcUpdate(keys.k2, (keys.k1 >>> 24) & 0xff);
    }
    function nextByte() {
      var temp = (keys.k2 | 2) & 0xffff;
      return ((temp * (temp ^ 1)) >>> 8) & 0xff;
    }

    var pass = utf8(password), i;
    for (i = 0; i < pass.length; i++) update(pass[i]);

    var plain = new Uint8Array(raw.length);
    for (i = 0; i < raw.length; i++) {
      plain[i] = raw[i] ^ nextByte();
      update(plain[i]);
    }

    /* The twelfth header byte is a check: the top byte of the CRC, or of the DOS
       time when the entry carried a data descriptor. */
    var check = (entry.flags & 0x0008) ? (entry.dosTime >>> 8) & 0xff : (entry.crc >>> 24) & 0xff;
    if (raw.length < 12 || plain[11] !== check) {
      throw new Error("That password did not open " + entry.name + ".");
    }
    return plain.subarray(12);
  }

  /* --------------------------------------------------------- split archives */

  /* A split archive is one stream cut into volumes: `x.z01, x.z02, x.zip` from
     Info-ZIP, or `x.001, x.002` from other tools. Joined back in order it is an
     ordinary archive, so this only has to put the pieces in the right order and
     refuse to guess when the set is incomplete. */
  function volumeOf(name) {
    var match = /^(.*)\.z(\d{2})$/i.exec(name);
    if (match) return { base: match[1].toLowerCase(), order: parseInt(match[2], 10), numbered: true };
    match = /^(.*)\.(\d{3})$/i.exec(name);
    if (match) return { base: match[1].toLowerCase(), order: parseInt(match[2], 10), numbered: true };
    match = /^(.*)\.zip$/i.exec(name);
    if (match) return { base: match[1].toLowerCase(), order: Infinity, numbered: false };
    return null;
  }

  /* parts: [{ name, data }] -> { joined: [{ name, data, volumes }], rest: [parts] } */
  function joinVolumes(parts) {
    var groups = {}, rest = [], i;

    (parts || []).forEach(function (part) {
      var key = volumeOf(part.name || "");
      if (!key) { rest.push(part); return; }
      if (!groups[key.base]) groups[key.base] = [];
      groups[key.base].push({ part: part, order: key.order, numbered: key.numbered });
    });

    var joined = [];
    Object.keys(groups).forEach(function (base) {
      var members = groups[base];
      var numbered = members.filter(function (m) { return m.numbered; });
      if (members.length < 2 || !numbered.length) {
        members.forEach(function (m) { rest.push(m.part); });
        return;
      }
      members.sort(function (a, b) { return a.order - b.order; });
      /* Every volume after the first starts with the four-byte split marker
         PK\x07\x08. It is not part of the stream, so it comes off. */
      var pieces = members.map(function (member, index) {
        var bytes = toBytes(member.part.data);
        if (index > 0 && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
            bytes[2] === 0x07 && bytes[3] === 0x08) {
          return bytes.subarray(4);
        }
        return bytes;
      });
      joined.push({
        name: base + ".zip",
        data: concat(pieces),
        volumes: members.length
      });
    });

    return { joined: joined, rest: rest };
  }
  A.joinVolumes = joinVolumes;

  /* ------------------------------------------------------------- zip reader */

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function u64(b, o) {
    return u32(b, o) + u32(b, o + 4) * 0x100000000;
  }

  /* ZIP compression methods, named. A refusal that says "method 93" tells a
     person nothing; "Zstandard (method 93)" tells them which tool to reach for. */
  var METHODS = {
    0: "store", 1: "shrink", 2: "reduce 1", 3: "reduce 2", 4: "reduce 3", 5: "reduce 4",
    6: "implode", 8: "deflate", 9: "deflate64", 12: "bzip2", 14: "LZMA", 18: "IBM TERSE",
    19: "IBM LZ77", 93: "Zstandard", 95: "XZ", 96: "JPEG", 97: "WavPack", 98: "PPMd", 99: "AES"
  };
  A.METHODS = METHODS;

  function methodName(method) {
    return METHODS[method] ? METHODS[method] + " (method " + method + ")" : "method " + method;
  }
  A.methodName = methodName;

  function findEOCD(b) {
    var start = Math.max(0, b.length - 66000);
    for (var i = b.length - 22; i >= start; i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) return i;
    }
    return -1;
  }

  function readExtra(extra, wanted) {
    var p = 0;
    while (p + 4 <= extra.length) {
      var id = u16(extra, p), len = u16(extra, p + 2);
      if (id === wanted) return extra.subarray(p + 4, p + 4 + len);
      p += 4 + len;
    }
    return null;
  }

  function decodeEntryName(bytes, flags) {
    if (flags & 0x0800) return textOf(bytes);
    /* Not flagged UTF-8. Most real archives are still UTF-8; fall back to latin1
       rather than throwing, and never lose the name entirely. */
    try {
      var asUtf8 = textOf(bytes);
      if (!/\uFFFD/.test(asUtf8)) return asUtf8;
    } catch (e) { /* fall through */ }
    var out = "", i;
    for (i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  /* Reads the central directory: names, sizes and CRCs without touching file data. */
  function zipList(input) {
    var b = toBytes(input);
    var eocd = findEOCD(b);
    if (eocd < 0) throw new Error("This ZIP has no end-of-central-directory record. It is truncated or not a ZIP.");

    /* +8 is the total entry count; +10 is the count on the last disk. They agree
       for an ordinary archive and only +8 is right for a joined split one. */
    var count = u16(b, eocd + 8);
    var commentLength = u16(b, eocd + 20);
    var cdSize = u32(b, eocd + 12);
    var cdOffset = u32(b, eocd + 16);
    var comment = commentLength ? decodeEntryName(b.subarray(eocd + 22, eocd + 22 + commentLength), 0x0800) : "";

    /* ZIP64: the fields above are 0xFFFF/0xFFFFFFFF when the real values are larger. */
    if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
      var locator = eocd - 20;
      if (locator >= 0 && u32(b, locator) === 0x07064b50) {
        var z64 = u64(b, locator + 8);
        if (u32(b, z64) === 0x06064b50) {
          count = u64(b, z64 + 32);
          cdSize = u64(b, z64 + 40);
          cdOffset = u64(b, z64 + 48);
        }
      }
    }
    /* A split archive records the directory offset relative to the volume it
       sits in, so after joining it points at the wrong place. Find the real one
       by walking back to the last central-directory header. */
    if (cdOffset + 4 > b.length || u32(b, cdOffset) !== 0x02014b50) {
      /* The directory ends where the record begins, less any comment. That is
         exact, whereas scanning backwards can land on a later entry header. */
      var candidate = eocd - commentLength - cdSize;
      if (candidate >= 0 && u32(b, candidate) === 0x02014b50) cdOffset = candidate;
    }
    if (cdOffset + cdSize > b.length) {
      throw new Error("This ZIP's directory points past the end of the file. It is truncated.");
    }

    var entries = [], p = cdOffset, i;
    for (i = 0; i < count && p + 46 <= b.length; i++) {
      if (u32(b, p) !== 0x02014b50) break;
      var flags = u16(b, p + 8);
      var method = u16(b, p + 10);
      var time = u16(b, p + 12);
      var date = u16(b, p + 14);
      var crc = u32(b, p + 16);
      var compSize = u32(b, p + 20);
      var size = u32(b, p + 24);
      var nameLen = u16(b, p + 28);
      var extraLen = u16(b, p + 30);
      var commentLen = u16(b, p + 32);
      var localOffset = u32(b, p + 42);
      var madeBy = u16(b, p + 4);
      var externalAttr = u32(b, p + 38);
      var nameBytes = b.subarray(p + 46, p + 46 + nameLen);
      var extra = b.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);

      if (compSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
        var z = readExtra(extra, 0x0001);
        if (z) {
          var zp = 0;
          if (size === 0xffffffff) { size = u64(z, zp); zp += 8; }
          if (compSize === 0xffffffff) { compSize = u64(z, zp); zp += 8; }
          if (localOffset === 0xffffffff) { localOffset = u64(z, zp); zp += 8; }
        }
      }

      var name = decodeEntryName(nameBytes, flags);
      if (!name) {
        throw new Error("This ZIP has an entry with no name at all. The directory is damaged.");
      }
      var aes = null;
      var aesExtra = readExtra(extra, 0x9901);
      if (aesExtra && aesExtra.length >= 7) {
        /* WinZip's AES extra: version, "AE", strength (1/2/3), then the real method. */
        aes = {
          version: u16(aesExtra, 0),
          vendor: String.fromCharCode(aesExtra[2], aesExtra[3]),
          strength: aesExtra[4],
          method: u16(aesExtra, 5)
        };
      }
      /* A Unix writer puts the mode in the top half of the external attributes;
         a DOS writer puts nothing there and sets a directory bit instead. */
      var mode = null;
      if ((madeBy >> 8) === 3 && externalAttr) mode = (externalAttr >>> 16) & 0xffff;
      else if (externalAttr & 0x10) mode = 0o040755;

      /* The local header repeats the CRC and the sizes. When the entry does not
         use a data descriptor they must agree with the directory, and a
         disagreement is cheap proof that something edited one of them. */
      var localCrc = null, localMismatch = false;
      if (!(flags & 0x0008) && localOffset + 30 <= b.length && u32(b, localOffset) === 0x04034b50) {
        localCrc = u32(b, localOffset + 14);
        if (localCrc !== crc) localMismatch = true;
      }

      entries.push({
        name: name,
        dir: /\/$/.test(name) || (externalAttr & 0x10) !== 0,
        mode: mode,
        localCrc: localCrc,
        crcMismatch: localMismatch,
        method: method,
        flags: flags,
        dosTime: time,
        aes: aes,
        encrypted: !!(flags & 0x0001),
        crc: crc,
        compSize: compSize,
        size: size,
        localOffset: localOffset,
        date: dosToDate(date, time)
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (!entries.length) throw new Error("This ZIP contains no entries.");
    /* The comment lives in the end-of-central-directory record. Attached to the
       list rather than a global, so two archives cannot overwrite each other. */
    entries.comment = comment;
    return entries;
  }
  A.zipList = zipList;

  function dosToDate(date, time) {
    var year = ((date >> 9) & 0x7f) + 1980;
    var month = ((date >> 5) & 0x0f) - 1;
    var day = date & 0x1f;
    var hours = (time >> 11) & 0x1f;
    var minutes = (time >> 5) & 0x3f;
    var seconds = (time & 0x1f) * 2;
    if (month < 0 || day < 1) return null;
    return new Date(year, month, day, hours, minutes, seconds);
  }

  /* Extracts one entry, checking its CRC. A mismatch is reported, never hidden. */
  function zipEntryData(input, entry, password) {
    var b = toBytes(input);
    if (entry.encrypted && !password) {
      return Promise.reject(new Error(entry.name + " is password-protected. Enter the password to open it."));
    }
    var lo = entry.localOffset;
    if (lo + 30 > b.length || u32(b, lo) !== 0x04034b50) {
      return Promise.reject(new Error("The local header for " + entry.name + " is missing or corrupt."));
    }
    var nameLen = u16(b, lo + 26);
    var extraLen = u16(b, lo + 28);
    var start = lo + 30 + nameLen + extraLen;
    var raw = b.subarray(start, start + entry.compSize);
    if (raw.length < entry.compSize) {
      return Promise.reject(new Error(entry.name + " is shorter than its header claims. The archive is truncated."));
    }

    var method = entry.aes ? entry.aes.method : entry.method;
    var payload;

    if (entry.aes) {
      payload = decryptAes(raw, entry, password);
    } else if (entry.encrypted) {
      payload = Promise.resolve().then(function () { return zipCryptoDecrypt(raw, entry, password); });
    } else {
      payload = Promise.resolve(raw);
    }

    var ready = payload.then(function (bytes) {
      if (method === 0) return bytes;
      if (method === 8) {
        return A.inflateRaw(bytes).catch(function () {
          throw new Error(entry.name + " could not be inflated — its compressed data is damaged.");
        });
      }
      throw new Error(entry.name + " is stored with " + methodName(method) +
        ", which SMLZ cannot read. 7-Zip or kosh will open it.");
    });

    return ready.then(function (data) {
      /* The directory is the promise; the stream is the delivery. A mutation that
         edits one and not the other gives a length nobody should trust, and a CRC
         can be right about the wrong length, so this comes first. */
      if (data.length !== entry.size) {
        throw new Error(entry.name + " is " + data.length + " bytes, but the directory says " +
          entry.size + ". The archive is damaged.");
      }
      if (entry.crc && crc32(data) !== entry.crc) {
        throw new Error(entry.name + " failed its CRC check — the data is damaged.");
      }
      return data;
    });
  }
  A.zipEntryData = zipEntryData;

  /* ------------------------------------------------------------- tar reader */

  function tarText(header, start, end) {
    var slice = header.subarray(start, end), stop = slice.length, i;
    for (i = 0; i < slice.length; i++) if (slice[i] === 0) { stop = i; break; }
    return textOf(slice.subarray(0, stop));
  }

  function tarRead(input) {
    var b = toBytes(input);
    var entries = [], offset = 0, longName = null, pax = null;
    /* Links, directories and devices are not regular files, so they cannot come
       out as bytes. Dropping them silently is how a tree loses its symlinks, so
       they are counted and named on the array the caller gets back. */
    var skipped = [];
    var SKIP_LABEL = { "1": "hard link", "2": "symlink", "3": "character device", "4": "block device", "5": "directory", "6": "fifo" };

    while (offset + 512 <= b.length) {
      var header = b.subarray(offset, offset + 512);
      var empty = true, i;
      for (i = 0; i < 512; i++) if (header[i] !== 0) { empty = false; break; }
      if (empty) break;

      var name = tarText(header, 0, 100);
      var sizeText = tarText(header, 124, 136).trim();
      if (!/^[0-7]+$/.test(sizeText) && sizeText !== "") {
        throw new Error("This TAR header has an unreadable size field. The archive is damaged.");
      }
      var size = sizeText ? parseInt(sizeText, 8) : 0;
      var mode = parseInt(tarText(header, 100, 108).trim() || "0", 8) || 0o644;
      var mtime = parseInt(tarText(header, 136, 148).trim() || "0", 8) || 0;
      var type = String.fromCharCode(header[156]) || "0";
      var prefix = tarText(header, 345, 500);
      var checksum = parseInt(tarText(header, 148, 156).trim(), 8);
      var sum = 0;
      for (i = 0; i < 512; i++) sum += (i >= 148 && i < 156) ? 32 : header[i];
      if (checksum && sum !== checksum) {
        throw new Error("This TAR archive fails its header checksum. It is damaged or not a TAR.");
      }

      var fullName = prefix ? prefix + "/" + name : name;
      var dataStart = offset + 512;
      var dataEnd = dataStart + size;
      if (dataEnd > b.length) throw new Error("This TAR archive is truncated: " + fullName + " runs past the end of the file.");
      var payload = b.subarray(dataStart, dataEnd);

      if (type === "L") {                       /* GNU long name */
        longName = textOf(payload).replace(/\0+$/, "");
      } else if (type === "x" || type === "g") { /* PAX extended header */
        var paxText = textOf(payload), lines = paxText.split("\n");
        pax = pax || {};
        lines.forEach(function (line) {
          var m = /^\d+ ([^=]+)=(.*)$/.exec(line);
          if (m) pax[m[1]] = m[2];
        });
      } else {
        if (longName) { fullName = longName; longName = null; }
        if (pax && pax.path) fullName = pax.path;
        if (pax && pax.size && !size) size = parseInt(pax.size, 10) || 0;
        if (type === "0" || type === "\0" || type === "7") {
          entries.push({
            name: fullName,
            size: size,
            mode: mode,
            mtime: mtime ? new Date(mtime * 1000) : null,
            data: payload
          });
        } else if (SKIP_LABEL[type]) {
          skipped.push({ name: fullName, type: type, label: SKIP_LABEL[type] });
        }
        pax = null;
      }
      offset = dataStart + Math.ceil(size / 512) * 512;
    }
    if (!entries.length) throw new Error("This TAR archive contains no regular files.");
    entries.skipped = skipped;
    return entries;
  }
  A.tarRead = tarRead;

  /* ------------------------------------------------------------- tar writer */

  function octal(view, offset, length, value) {
    var text = Math.max(0, Math.floor(value)).toString(8);
    text = text.length > length - 1 ? text.slice(-(length - 1)) : text;
    text = "0".repeat(length - 1 - text.length) + text + "\0";
    view.set(utf8(text).subarray(0, length), offset);
  }

  function writeString(view, offset, length, value) {
    var bytes = utf8(value);
    view.set(bytes.subarray(0, length), offset);
  }

  /* A GNU long-name member: type 'L', the full path as its body, padded to 512. */
  function gnuLongName(name) {
    var body = utf8(name + "\0");
    var header = new Uint8Array(512);
    var view = header;
    writeString(view, 0, 100, "././@LongLink");
    octal(view, 100, 8, 0o644);
    octal(view, 108, 8, 0);
    octal(view, 116, 8, 0);
    octal(view, 124, 12, body.length);
    octal(view, 136, 12, Math.floor(Date.now() / 1000));
    header.fill(32, 148, 156);
    writeString(view, 156, 1, "L");
    writeString(view, 257, 6, "ustar\0");
    writeString(view, 263, 2, "00");
    writeString(view, 265, 32, "user");
    writeString(view, 297, 32, "group");
    var sum = 0, k;
    for (k = 0; k < 512; k++) sum += header[k];
    writeString(view, 148, 8, sum.toString(8).padStart(6, "0") + "\0 ");
    var padding = (512 - (body.length % 512)) % 512;
    return concat([header, body, new Uint8Array(padding)]);
  }

  /* files: [{ name, data, mtime?: Date, mode?: number }] -> Uint8Array */
  function tarWrite(files) {
    var chunks = [], i;
    for (i = 0; i < files.length; i++) {
      var file = files[i];
      var data = toBytes(file.data);
      var name = file.name || ("file" + i);
      /* A writer that emits /etc/passwd or ../../x is a foot-gun for whoever
         unpacks it with another tool, which will not sanitise the way this page
         does. Refuse, and say what to do about it. */
      if (/^\//.test(name) || /^[A-Za-z]:/.test(name) || name.split("/").indexOf("..") !== -1) {
        throw new Error("Refusing to write \"" + name + "\": an absolute path, a drive letter, or .. in it. " +
                        "Pass a relative path — Archive.safePath(name) makes one.");
      }
      var header = new Uint8Array(512);
      var view = header;
      var nameBytes = utf8(name);

      var shortName = name, prefix = "", longHeader = null;
      if (nameBytes.length > 100) {
        var cut = name.lastIndexOf("/");
        var fitsPrefix = cut > 0 &&
          utf8(name.slice(0, cut)).length <= 155 &&
          utf8(name.slice(cut + 1)).length <= 100;
        if (fitsPrefix) {
          prefix = name.slice(0, cut);
          shortName = name.slice(cut + 1);
        } else {
          /* Neither field holds it, so write the name as its own member first —
             the GNU `L` convention every reader understands. */
          longHeader = gnuLongName(name);
          shortName = name.slice(-99);
        }
      }

      writeString(view, 0, 100, shortName);
      octal(view, 100, 8, file.mode || 0o644);
      octal(view, 108, 8, 0);
      octal(view, 116, 8, 0);
      octal(view, 124, 12, data.length);
      octal(view, 136, 12, file.mtime ? Math.floor(file.mtime.getTime() / 1000) : Math.floor(Date.now() / 1000));
      header.fill(32, 148, 156);
      writeString(view, 156, 1, "0");
      writeString(view, 257, 6, "ustar\0");
      writeString(view, 263, 2, "00");
      writeString(view, 265, 32, "user");
      writeString(view, 297, 32, "group");
      writeString(view, 345, 155, prefix);

      var sum = 0, k;
      for (k = 0; k < 512; k++) sum += header[k];
      writeString(view, 148, 8, sum.toString(8).padStart(6, "0") + "\0 ");

      if (longHeader) chunks.push(longHeader);
      chunks.push(header, data);
      var padding = (512 - (data.length % 512)) % 512;
      if (padding) chunks.push(new Uint8Array(padding));
    }
    chunks.push(new Uint8Array(1024));
    return concat(chunks);
  }
  A.tarWrite = tarWrite;

  /* ----------------------------------------------------------- gzip reader */

  /* Reads the gzip header: the original name (FNAME) and the mtime it carries,
     so a .gz gives back the file it was made from instead of "file.gz". */
  function gzipInfo(input) {
    var b = toBytes(input);
    if (b.length < 18 || b[0] !== 0x1f || b[1] !== 0x8b) throw new Error("This is not a GZIP stream.");
    var flags = b[3];
    var mtime = u32(b, 4);
    var p = 10, name = "", comment = "";

    if (flags & 0x04) p += 2 + u16(b, p);                        /* FEXTRA */
    if (flags & 0x08) {                                          /* FNAME */
      var start = p;
      while (p < b.length && b[p] !== 0) p++;
      name = decodeEntryName(b.subarray(start, p), 0x0800);
      p++;
    }
    if (flags & 0x10) {                                          /* FCOMMENT */
      var cStart = p;
      while (p < b.length && b[p] !== 0) p++;
      comment = textOf(b.subarray(cStart, p));
      p++;
    }
    if (flags & 0x02) p += 2;                                    /* FHCRC */
    return {
      name: name,
      comment: comment,
      mtime: mtime ? new Date(mtime * 1000) : null,
      headerSize: p,
      /* XFL: 2 = maximum compression, 4 = fastest. OS: 3 = Unix, 0 = FAT, 255 = unknown. */
      extraFlags: b[8],
      os: b[9]
    };
  }
  A.gzipInfo = gzipInfo;

  /* A gzip file may hold several members back to back: `cat a.gz b.gz` makes one,
     and every tool reads it as the concatenation of its parts. The platform's
     decompressor already returns the joined data; what it cannot say is where one
     member ends, so this walks the stream and proves each boundary by checking
     the CRC and length in the trailer that ends the member before it. */
  function gzipMembers(input) {
    var b = toBytes(input);
    var members = [], offset = 0, guard = 0;

    function trailerMatches(data, end) {
      if (end < 8) return false;
      var crc = u32(b, end - 8);
      var size = u32(b, end - 4);
      return crc32(data) === crc && (data.length >>> 0) === size;
    }

    return (function next() {
      if (offset >= b.length || guard++ > 512) return Promise.resolve(members);
      if (b[offset] !== 0x1f || b[offset + 1] !== 0x8b) {
        /* Trailing zeros are padding; anything else is not a gzip stream. */
        for (var i = offset; i < b.length; i++) {
          if (b[i] !== 0) throw new Error("Bytes at offset " + offset + " are not a gzip member.");
        }
        return Promise.resolve(members);
      }
      var info = gzipInfo(b.subarray(offset));
      var from = offset + info.headerSize;

      /* Candidate boundaries: another gzip header. A false one inside compressed
         data fails the trailer check below, so the scan simply continues. */
      var candidates = [], p = from;
      while (p < b.length - 18) {
        if (b[p] === 0x1f && b[p + 1] === 0x8b && b[p + 2] === 0x08) {
          try { gzipInfo(b.subarray(p)); candidates.push(p); } catch (error) { /* not a header */ }
        }
        p++;
      }

      function tryCandidate(index) {
        if (index >= candidates.length) {
          /* No further member: this one runs to the end of the file. */
          return A.gunzip(b.subarray(offset)).then(function (data) {
            members.push({ name: info.name, mtime: info.mtime, data: data });
            offset = b.length;
            return members;
          });
        }
        var end = candidates[index];
        return A.gunzip(b.subarray(offset, end)).then(function (data) {
          if (!trailerMatches(data, end)) return tryCandidate(index + 1);
          members.push({ name: info.name, mtime: info.mtime, data: data });
          offset = end;
          return next();
        }, function () { return tryCandidate(index + 1); });
      }

      return tryCandidate(0);
    })();
  }
  A.gzipMembers = gzipMembers;


  /* A gzip stream that remembers the file it came from. The platform's gzip
     writes a bare header, so `report.csv.gz` unpacks to nothing in particular;
     this one stores the name, which gzipInfo above then reads back. */
  function gzipNamed(name, data, mtime) {
    var payload = toBytes(data);
    var nameBytes = utf8(String(name || "").slice(0, 255));
    var header = new Uint8Array(10 + nameBytes.length + 1);
    header.set([0x1f, 0x8b, 0x08, 0x08], 0);            /* magic, deflate, FNAME */
    var when = mtime ? Math.floor(mtime.getTime() / 1000) : Math.floor(Date.now() / 1000);
    new DataView(header.buffer).setUint32(4, when >>> 0, true);
    header[8] = 0x00;                                    /* XFL */
    header[9] = 0x03;                                    /* OS: Unix */
    header.set(nameBytes, 10);                           /* name, then the zero already there */

    var trailer = new Uint8Array(8);
    var view = new DataView(trailer.buffer);
    view.setUint32(0, crc32(payload), true);
    view.setUint32(4, payload.length >>> 0, true);

    return A.deflateRaw(payload).then(function (deflated) {
      return concat([header, deflated, trailer]);
    });
  }
  A.gzipNamed = gzipNamed;

  /* --------------------------------------------------------- one entry point */

  /* Opens whatever this is, and hands back uniform entries:
     { path, size, getBytes() -> Promise<Uint8Array>, crc? }
     Always a promise: a reader that throws synchronously for one format and
     rejects for another makes every caller write both kinds of handler. */
  function open(input) {
    try {
      return openSync(input);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  function openSync(input) {
    var b = toBytes(input);
    var kind = detect(b);

    if (kind.format === "zip") {
      var list = zipList(b);
      var files = list.filter(function (e) { return !e.dir && !/\/$/.test(e.name); });
      if (!files.length) throw new Error("This ZIP contains no files, only folders.");
      return Promise.resolve({
        kind: "archive",
        format: "zip",
        comment: list.comment || "",
        entries: files.map(function (e) {
          return {
            path: e.name,
            size: e.size,
            crc: e.crc,
            crcMismatch: e.crcMismatch,
            mode: e.mode,
            method: e.method,
            encrypted: e.encrypted,
            aes: e.aes ? e.aes.strength : null,
            mtime: e.date,
            getBytes: function (password) { return zipEntryData(b, e, password); }
          };
        })
      });
    }

    if (kind.format === "tar") {
      var tarEntries = tarRead(b);
      return Promise.resolve({
        kind: "archive",
        format: "tar",
        skipped: tarEntries.skipped || [],
        entries: tarEntries.map(function (e) {
          return {
            path: e.name,
            size: e.size,
            mode: e.mode == null ? null : e.mode,
            crc: crc32(e.data),
            mtime: e.mtime,
            getBytes: function () { return Promise.resolve(e.data); }
          };
        })
      });
    }

    if (kind.format === "gzip") {
      var info = gzipInfo(b);
      return gzipMembers(b).then(function (members) {
        var joined = members.length === 1
          ? members[0].data
          : concat(members.map(function (member) { return member.data; }));
        return { inner: joined, members: members };
      }).then(function (walked) {
        var inner = walked.inner;
        /* A .tar.gz is a TAR wearing a gzip coat: look inside before deciding. */
        if (detect(inner).format === "tar") {
          return open(inner).then(function (result) {
            result.format = "tar.gz";
            return result;
          });
        }
        var name = info.name || "";
        return {
          kind: "single",
          format: "gzip",
          members: walked.members.length,
          gzip: { name: info.name, comment: info.comment, os: info.os, extraFlags: info.extraFlags, mtime: info.mtime },
          entries: [{
            path: name || "decompressed",
            size: inner.length,
            crc: crc32(inner),
            mtime: info.mtime,
            members: walked.members.length,
            getBytes: function () { return Promise.resolve(inner); }
          }]
        };
      });
    }

    if (kind.format === "empty") return Promise.reject(new Error(kind.reason || "That file is empty."));

    /* Last resort: a bare DEFLATE stream has no header to sniff. Try it zlib-wrapped
       first, then raw — the two differ only in a two-byte wrapper. */
    return A.inflate(b).catch(function () { return A.inflateRaw(b); }).then(function (inner) {
      return {
        kind: "single",
        format: "deflate",
        entries: [{
          path: "decompressed",
          size: inner.length,
          crc: crc32(inner),
          mtime: null,
          getBytes: function () { return Promise.resolve(inner); }
        }]
      };
    }, function () {
      var error = new Error(kind.reason || (kind.label + " is not a format SMLZ can unpack."));
      error.format = kind.format;
      error.tool = kind.tool;
      error.toolLabel = kind.toolLabel;
      throw error;
    });
  }
  A.open = open;

  /* ------------------------------------------------------------ size estimate */

  /* What will this cost? Deflate a sample and scale it up. The answer is an
     estimate and is labelled as one: text extrapolates well, and an archive of
     PNGs is told the truth, which is that nothing will happen. */
  function estimate(parts, totalSize) {
    var sample = concat((parts || []).map(toBytes));
    if (!sample.length) return Promise.resolve({ sampled: 0, projected: totalSize, ratio: 1 });
    return A.deflateRaw(sample).then(function (packed) {
      var ratio = packed.length / sample.length;
      return {
        sampled: sample.length,
        ratio: ratio,
        projected: Math.min(totalSize, Math.round(totalSize * ratio))
      };
    });
  }
  A.estimate = estimate;

  /* ------------------------------------------------------------- self-check */

  /* heavenzip's rule, borrowed: an exit code is not proof. After an archive is
     written, open it again and compare what comes out with what went in. A
     writer that is wrong about its own output is the failure this catches. */
  function verifyArchive(input, expected) {
    return open(input).then(function (result) {
      var byPath = {};
      result.entries.forEach(function (entry) { byPath[entry.path] = entry; });
      var problems = [], checked = 0;

      var chain = expected.reduce(function (carry, item) {
        return carry.then(function () {
          var entry = byPath[item.name];
          if (!entry) {
            problems.push(item.name + " is missing from the archive");
            return;
          }
          return entry.getBytes().then(function (bytes) {
            var want = toBytes(item.data);
            checked++;
            if (bytes.length !== want.length) {
              problems.push(item.name + " is " + bytes.length + " bytes, expected " + want.length);
              return;
            }
            if (crc32(bytes) !== crc32(want)) {
              problems.push(item.name + " came back with different bytes");
            }
          }, function (error) {
            problems.push(item.name + ": " + (error && error.message ? error.message : "unreadable"));
          });
        });
      }, Promise.resolve());

      return chain.then(function () {
        if (result.entries.length !== expected.length) {
          problems.push("the archive holds " + result.entries.length + " entries; " + expected.length + " were written");
        }
        return { ok: problems.length === 0, checked: checked, problems: problems };
      });
    });
  }
  A.verifyArchive = verifyArchive;

  /* ------------------------------------------------------- manifest checking */

  /* A manifest is written when files are unpacked. This is the other direction:
     given a manifest and the files, does each digest still hold? */
  function parseManifest(input) {
    var text = typeof input === "string" ? input : textOf(toBytes(input));
    var data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error("That file is not JSON, so it cannot be an SMLZ manifest.");
    }
    if (!data || data.tool !== "smlz" || !Array.isArray(data.entries)) {
      throw new Error('That JSON is not an SMLZ manifest: it needs "tool": "smlz" and an entries list.');
    }
    return data;
  }
  A.parseManifest = parseManifest;

  function tailMatch(entryPath, fileName) {
    var a = safePath(entryPath).toLowerCase();
    var b = safePath(fileName).toLowerCase();
    if (a === b) return true;
    if (a.length > b.length) return a.slice(-(b.length + 1)) === "/" + b;
    return b.slice(-(a.length + 1)) === "/" + a;
  }

  /* files: [{ name, data }] — what the reader actually has in hand. */
  function verifyManifest(manifest, files) {
    var results = [];
    var used = new Set();

    return manifest.entries.reduce(function (chain, entry) {
      return chain.then(function () {
        var match = null;
        for (var i = 0; i < files.length; i++) {
          if (used.has(i)) continue;
          if (tailMatch(entry.path, files[i].name)) { match = files[i]; used.add(i); break; }
        }
        if (!match) {
          results.push({ path: entry.path, state: "missing", detail: "no file of that name was chosen" });
          return;
        }
        if (!entry.sha256) {
          results.push({ path: entry.path, state: "no-digest", detail: "the manifest carries no SHA-256 for this entry" });
          return;
        }
        return sha256(match.data).then(function (digest) {
          if (digest === entry.sha256) {
            results.push({ path: entry.path, state: "ok", detail: match.name });
          } else {
            results.push({ path: entry.path, state: "mismatch", detail: "digest differs from " + match.name });
          }
        });
      });
    }, Promise.resolve()).then(function () {
      var counts = { ok: 0, mismatch: 0, missing: 0, "no-digest": 0 };
      results.forEach(function (row) { counts[row.state] = (counts[row.state] || 0) + 1; });
      return {
        ok: counts.mismatch === 0 && counts.missing === 0 && counts["no-digest"] === 0,
        counts: counts,
        results: results
      };
    });
  }
  A.verifyManifest = verifyManifest;

  /* ---------------------------------------------------------------- helpers */

  /* A path that cannot escape the folder it is unpacked into. */
  function safePath(name) {
    var cleaned = String(name == null ? "" : name)
      .replace(/\\/g, "/")
      .replace(/^[a-zA-Z]:/, "")
      .split("/")
      .filter(function (part) {
        return part && part !== "." && part !== "..";
      })
      .join("/")
      .replace(/[\u0000-\u001f]/g, "");
    return cleaned || "file";
  }
  A.safePath = safePath;

  function baseName(path) {
    var parts = safePath(path).split("/");
    return parts[parts.length - 1] || "file";
  }
  A.baseName = baseName;

  function uniqueName(name, taken) {
    if (!taken.has(name.toLowerCase())) { taken.add(name.toLowerCase()); return name; }
    var dot = name.lastIndexOf("."), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    var n = 2;
    while (taken.has((base + " (" + n + ")" + ext).toLowerCase())) n++;
    var next = base + " (" + n + ")" + ext;
    taken.add(next.toLowerCase());
    return next;
  }
  A.uniqueName = uniqueName;

  /* Formats that are already compressed. Packing them again buys nothing — the
     point ziptastic makes with measurements rather than opinion. */
  var PACKED = {
    zip: "ZIP", gz: "GZIP", tgz: "TAR.GZ", bz2: "bzip2", xz: "XZ", zst: "Zstandard",
    "7z": "7-Zip", rar: "RAR", br: "Brotli", jpg: "JPEG", jpeg: "JPEG", png: "PNG",
    gif: "GIF", webp: "WebP", avif: "AVIF", heic: "HEIC", mp3: "MP3", m4a: "AAC",
    ogg: "Ogg", opus: "Opus", mp4: "MP4", m4v: "MP4", mov: "QuickTime", mkv: "Matroska",
    webm: "WebM", docx: "DOCX", xlsx: "XLSX", pptx: "PPTX", odp: "ODP", jar: "JAR",
    apk: "APK", epub: "EPUB", woff: "WOFF", woff2: "WOFF2", dr: "ziptastic .dr"
  };

  function advice(name, size) {
    var ext = String(name || "").split(".").pop().toLowerCase();
    var packed = PACKED[ext];
    if (packed) {
      return {
        packed: true,
        note: packed + " is already compressed — packing it again adds a header and saves nothing."
      };
    }
    if (size != null && size < 200) {
      return { packed: false, note: "Under 200 bytes: the archive header may be larger than the saving." };
    }
    return { packed: false, note: "" };
  }
  A.advice = advice;

  /* ------------------------------------------------------------- sha-256 */

  function sha256(input) {
    var bytes = toBytes(input);
    var subtle = G.crypto && G.crypto.subtle;
    if (!subtle) return Promise.resolve(null);
    return subtle.digest("SHA-256", bytes).then(function (buffer) {
      var view = new Uint8Array(buffer), hex = "", i;
      for (i = 0; i < view.length; i++) hex += view[i].toString(16).padStart(2, "0");
      return hex;
    }, function () { return null; });
  }
  A.sha256 = sha256;

  A.human = function (n) {
    if (n == null) return "—";
    if (n < 1024) return n + " B";
    var units = ["KB", "MB", "GB", "TB"], size = n / 1024, i = 0;
    while (size >= 1024 && i < units.length - 1) { size /= 1024; i++; }
    return (size < 10 ? size.toFixed(1) : Math.round(size)) + " " + units[i];
  };

  A.bytes = { toBytes: toBytes, utf8: utf8, textOf: textOf, concat: concat };

  return A;
});
