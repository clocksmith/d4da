// vendor/pdfjs/pdf-extract-min.js
//
// Pure-JS minimal PDF text extractor. Apache-2.0 (port-in-spirit of pdf.js).
// Focus: produce a text approximation for plain PDFs (uncompressed or
// FlateDecode) so downstream embed/rerank/chunk ops have something to
// work with. Image/scanned PDFs (no text streams) yield empty text;
// callers should fall back to OCR (Phase 1B).

// Inflate stub: prefer Node's zlib when available, otherwise a small
// inflate implementation. Browser path can swap in DecompressionStream.
async function inflateBytes(bytes) {
  if (typeof process !== "undefined" && process?.versions?.node) {
    const zlib = await import("node:zlib");
    return new Promise((resolve, reject) => {
      zlib.inflate(Buffer.from(bytes), (err, out) => {
        if (err) reject(err);
        else resolve(new Uint8Array(out));
      });
    });
  }
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("deflate");
    const blob = new Blob([bytes]);
    const reader = blob.stream().pipeThrough(ds).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }
  throw new Error("pdf-extract: no inflate runtime available (node:zlib or DecompressionStream)");
}

function bytesToLatin1(bytes, start = 0, end = bytes.length) {
  let out = "";
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function findAll(haystack, needle, start = 0) {
  const out = [];
  let i = haystack.indexOf(needle, start);
  while (i >= 0) {
    out.push(i);
    i = haystack.indexOf(needle, i + needle.length);
  }
  return out;
}

function readDictRange(s, openIdx) {
  // Returns the [start, end) of a balanced << ... >>.
  let depth = 0;
  let i = openIdx;
  while (i < s.length) {
    if (s[i] === "<" && s[i + 1] === "<") { depth += 1; i += 2; continue; }
    if (s[i] === ">" && s[i + 1] === ">") {
      depth -= 1;
      i += 2;
      if (depth === 0) return [openIdx, i];
      continue;
    }
    i += 1;
  }
  return null;
}

function parseDictText(s) {
  // Extracts simple /Name value pairs at the top level (does not recurse
  // into nested dicts/arrays). Sufficient for our needs:
  // /Type /Page /Filter /FlateDecode /Length 1234 /Pages 1 0 R /Kids [...] etc.
  const out = {};
  let i = 0;
  while (i < s.length) {
    if (s[i] !== "/") { i += 1; continue; }
    let j = i + 1;
    while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j += 1;
    const key = s.slice(i + 1, j);
    while (j < s.length && /\s/.test(s[j])) j += 1;
    let valEnd = j;
    if (s[j] === "<" && s[j + 1] === "<") {
      const range = readDictRange(s, j);
      valEnd = range ? range[1] : s.length;
    } else if (s[j] === "[") {
      let depth = 1;
      valEnd = j + 1;
      while (valEnd < s.length && depth > 0) {
        if (s[valEnd] === "[") depth += 1;
        else if (s[valEnd] === "]") depth -= 1;
        valEnd += 1;
      }
    } else if (s[j] === "(") {
      let depth = 1;
      valEnd = j + 1;
      while (valEnd < s.length && depth > 0) {
        if (s[valEnd] === "\\") { valEnd += 2; continue; }
        if (s[valEnd] === "(") depth += 1;
        else if (s[valEnd] === ")") depth -= 1;
        valEnd += 1;
      }
    } else if (s[j] === "/") {
      // Name value: /Foo. Read leading "/" then until whitespace or next "/".
      valEnd = j + 1;
      while (valEnd < s.length && !/\s/.test(s[valEnd]) && s[valEnd] !== "/" && s[valEnd] !== ">") valEnd += 1;
    } else {
      // Either a number, an indirect reference "<num> <gen> R", or a bare token.
      // Match "<digits> <digits> R" greedily before falling back to a single
      // whitespace-bounded token.
      const refMatch = /^(\d+)\s+(\d+)\s+R\b/.exec(s.slice(j));
      if (refMatch) {
        valEnd = j + refMatch[0].length;
      } else {
        while (valEnd < s.length && !/\s/.test(s[valEnd]) && s[valEnd] !== "/" && s[valEnd] !== ">") valEnd += 1;
      }
    }
    out[key] = s.slice(j, valEnd).trim();
    i = valEnd;
  }
  return out;
}

function findObjects(text) {
  // Locate every "<num> <gen> obj ... endobj" segment.
  const out = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const id = `${m[1]} ${m[2]}`;
    const start = m.index;
    const endTok = text.indexOf("endobj", re.lastIndex);
    if (endTok < 0) break;
    out.set(id, { start, headerEnd: re.lastIndex, end: endTok });
    re.lastIndex = endTok + 6;
  }
  return out;
}

function decodeLiteralString(raw) {
  // raw is "(...)". Apply standard PDF escape rules.
  if (!raw || raw[0] !== "(") return "";
  const body = raw.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\") { out += ch; continue; }
    const nxt = body[++i];
    if (nxt === "n") out += "\n";
    else if (nxt === "r") out += "\r";
    else if (nxt === "t") out += "\t";
    else if (nxt === "b") out += "\b";
    else if (nxt === "f") out += "\f";
    else if (nxt === "(") out += "(";
    else if (nxt === ")") out += ")";
    else if (nxt === "\\") out += "\\";
    else if (nxt >= "0" && nxt <= "7") {
      let oct = nxt;
      if (body[i + 1] >= "0" && body[i + 1] <= "7") oct += body[++i];
      if (body[i + 1] >= "0" && body[i + 1] <= "7") oct += body[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += nxt;
    }
  }
  return out;
}

function decodeHexString(raw) {
  if (!raw || raw[0] !== "<") return "";
  const body = raw.slice(1, -1).replace(/\s+/g, "");
  let hex = body;
  if (hex.length % 2) hex += "0";
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  }
  return out;
}

function extractTextOperators(streamText) {
  // Walk BT ... ET text blocks and pull TJ/Tj/'/" operands.
  const out = [];
  let i = 0;
  while (i < streamText.length) {
    const btIdx = streamText.indexOf("BT", i);
    if (btIdx < 0) break;
    const etIdx = streamText.indexOf("ET", btIdx);
    if (etIdx < 0) break;
    const block = streamText.slice(btIdx, etIdx);
    let line = "";

    // Match (text)Tj  (text)'  (text)"
    const tjRe = /\(((?:\\.|[^\\)])*)\)\s*(Tj|')/g;
    let m;
    while ((m = tjRe.exec(block)) !== null) {
      line += decodeLiteralString(`(${m[1]})`);
    }

    // Match <hex>Tj
    const hexRe = /<([0-9A-Fa-f\s]*)>\s*Tj/g;
    while ((m = hexRe.exec(block)) !== null) {
      line += decodeHexString(`<${m[1]}>`);
    }

    // Match TJ arrays: [(piece)number(piece)...]TJ
    const tjArrRe = /\[((?:[^\[\]])*)\]\s*TJ/g;
    while ((m = tjArrRe.exec(block)) !== null) {
      const arr = m[1];
      const partRe = /\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]*)>/g;
      let p;
      while ((p = partRe.exec(arr)) !== null) {
        if (p[1] !== undefined) line += decodeLiteralString(`(${p[1]})`);
        else line += decodeHexString(`<${p[2]}>`);
      }
    }

    if (line) out.push(line.trim());
    i = etIdx + 2;
  }
  return out.join("\n");
}

async function decodeStream(bytes, dictText) {
  const dict = parseDictText(dictText);
  const filter = (dict.Filter || "").toLowerCase();
  if (!filter || filter.includes("none")) return bytes;
  if (filter.includes("flatedecode") || filter.includes("fl")) {
    return await inflateBytes(bytes);
  }
  // Other filters (LZW, ASCIIHex/85) are out of scope; surface as no-op.
  return null;
}

function findStreamSegment(headerEnd, end, raw) {
  // Inside an object [headerEnd .. end), find "stream\n ... \nendstream".
  const sIdx = raw.indexOf("stream", headerEnd);
  if (sIdx < 0 || sIdx >= end) return null;
  let dataStart = sIdx + 6;
  if (raw.charCodeAt(dataStart) === 0x0d) dataStart += 1;
  if (raw.charCodeAt(dataStart) === 0x0a) dataStart += 1;
  const eIdx = raw.indexOf("endstream", dataStart);
  if (eIdx < 0 || eIdx > end) return null;
  let dataEnd = eIdx;
  // Trim trailing newline before endstream.
  while (dataEnd > dataStart && (raw.charCodeAt(dataEnd - 1) === 0x0a || raw.charCodeAt(dataEnd - 1) === 0x0d)) {
    dataEnd -= 1;
  }
  return { start: dataStart, end: dataEnd, headerText: raw.slice(headerEnd, sIdx) };
}

export async function extractPdfText(input) {
  const bytes = input instanceof Uint8Array ? input
    : typeof input === "string" ? new TextEncoder().encode(input)
    : new Uint8Array(input);
  const raw = bytesToLatin1(bytes);
  if (!raw.startsWith("%PDF-")) {
    throw new Error("pdf-extract: input does not start with %PDF-");
  }

  const objects = findObjects(raw);
  const pages = [];

  // Find every Page object and collect its Contents.
  for (const [id, range] of objects.entries()) {
    const headerText = raw.slice(range.headerEnd, range.end);
    const dictRange = readDictRange(headerText, headerText.indexOf("<<"));
    if (!dictRange) continue;
    const dict = parseDictText(headerText.slice(dictRange[0] + 2, dictRange[1] - 2));
    if ((dict.Type || "").toLowerCase() !== "/page") continue;

    const contents = dict.Contents || "";
    const refs = [];
    const refRe = /(\d+)\s+(\d+)\s+R/g;
    let rm;
    while ((rm = refRe.exec(contents)) !== null) {
      refs.push(`${rm[1]} ${rm[2]}`);
    }

    let pageText = "";
    for (const ref of refs) {
      const r = objects.get(ref);
      if (!r) continue;
      const seg = findStreamSegment(r.headerEnd, r.end, raw);
      if (!seg) continue;
      const dictRange2 = readDictRange(seg.headerText, seg.headerText.indexOf("<<"));
      const dictText = dictRange2 ? seg.headerText.slice(dictRange2[0] + 2, dictRange2[1] - 2) : "";
      let segBytes = bytes.slice(seg.start, seg.end);
      try {
        const decoded = await decodeStream(segBytes, dictText);
        if (decoded == null) continue;
        const streamText = bytesToLatin1(decoded);
        const text = extractTextOperators(streamText);
        if (text) pageText += (pageText ? "\n" : "") + text;
      } catch {
        // Single-stream failure: continue to next stream / page.
      }
    }
    pages.push({ id, text: pageText });
  }

  const ordered = pages.map((p, idx) => ({ index: idx, text: p.text }));
  const plainText = ordered.map((p) => p.text).filter(Boolean).join("\n\n");
  return {
    pageCount: ordered.length,
    pages: ordered,
    plainText
  };
}
