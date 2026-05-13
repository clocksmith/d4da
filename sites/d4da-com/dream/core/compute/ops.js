// Deterministic compute ops for Dream's Compute.Run.
//
// Security model: ops must be deterministic and must not perform side effects.
// Any KV/blob writes must be explicitly planned and bounded in EG args.plan
// and enforced by the policy checker. The ops in this file are pure.

function asInt(x, { min = null, max = null } = {}) {
  const n = Number(x);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  if (min != null && i < min) return min;
  if (max != null && i > max) return max;
  return i;
}

function inferFormat({ format, mime, key } = {}) {
  const f = String(format || "").toLowerCase();
  if (f === "csv" || f === "json") return f;
  const m = String(mime || "").toLowerCase();
  if (m.includes("csv")) return "csv";
  if (m.includes("json")) return "json";
  const k = String(key || "").toLowerCase();
  if (k.endsWith(".csv")) return "csv";
  if (k.endsWith(".json")) return "json";
  return "csv";
}

function coerceScalar(s) {
  if (s == null) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = String(s).trim();
  if (!t) return "";
  // Avoid turning "0012" into 12 unless it is clearly a number.
  if (/^-?\d+(?:\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) return n;
  }
  return t;
}

function parseCSVLine(line) {
  // Minimal CSV parsing with quotes; enough for common datasets.
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === "\"") {
        const next = line[i + 1];
        if (next === "\"") {
          cur += "\"";
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "\"") {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

export function ingestDatasetFromText({
  text,
  format = "auto",
  mime = null,
  key = null,
  maxRows = 2000
} = {}) {
  const t = String(text || "");
  const fmt = inferFormat({ format, mime, key });
  const limit = asInt(maxRows, { min: 1, max: 200_000 }) ?? 2000;

  if (fmt === "json") {
    let json;
    try {
      json = JSON.parse(t);
    } catch (e) {
      return {
        ok: false,
        error: `data.ingest: invalid json (${String(e?.message || e)})`
      };
    }
    const rowsRaw = Array.isArray(json) ? json : (Array.isArray(json?.rows) ? json.rows : null);
    if (!Array.isArray(rowsRaw)) {
      return { ok: false, error: "data.ingest: expected JSON array (or {rows: [...]})" };
    }

    const rows = [];
    const cols = new Set();
    for (let i = 0; i < rowsRaw.length && rows.length < limit; i++) {
      const r = rowsRaw[i];
      if (!r || typeof r !== "object" || Array.isArray(r)) continue;
      const out = {};
      for (const [k2, v] of Object.entries(r)) {
        cols.add(k2);
        out[k2] = coerceScalar(v);
      }
      rows.push(out);
    }
    return {
      ok: true,
      dataset: {
        version: "dataset.v0",
        format: "json",
        columns: Array.from(cols),
        rows,
        meta: { maxRows: limit, truncated: rowsRaw.length > rows.length }
      }
    };
  }

  // CSV
  const lines = t.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (!lines.length) {
    return { ok: true, dataset: { version: "dataset.v0", format: "csv", columns: [], rows: [], meta: { maxRows: limit, truncated: false } } };
  }
  const header = parseCSVLine(lines[0]).map((h) => String(h || "").trim());
  const columns = header.filter(Boolean);
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < limit; i++) {
    const parts = parseCSVLine(lines[i]);
    const row = {};
    for (let c = 0; c < columns.length; c++) {
      const k2 = columns[c];
      row[k2] = coerceScalar(parts[c] ?? "");
    }
    rows.push(row);
  }
  return {
    ok: true,
    dataset: {
      version: "dataset.v0",
      format: "csv",
      columns,
      rows,
      meta: { maxRows: limit, truncated: (lines.length - 1) > rows.length }
    }
  };
}

function requireDataset(x, label) {
  const ds = x && typeof x === "object" ? x : null;
  if (!ds || !Array.isArray(ds.rows)) throw new Error(`${label}: dataset required`);
  return ds;
}

export function xformMap({ dataset, select = null } = {}) {
  const ds = requireDataset(dataset, "xform.map");
  const cols = Array.isArray(select) && select.length ? select.map(String) : (Array.isArray(ds.columns) ? ds.columns.slice() : inferColumns(ds.rows));
  const rows = ds.rows.map((r) => {
    const out = {};
    for (const c of cols) out[c] = r?.[c];
    return out;
  });
  return { ...ds, columns: cols, rows };
}

export function xformFilter({ dataset, where = null } = {}) {
  const ds = requireDataset(dataset, "xform.filter");
  const clauses = Array.isArray(where) ? where : [];
  const okRow = (r) => {
    for (const c of clauses) {
      const field = String(c?.field || "");
      const op = String(c?.op || "eq");
      const val = c?.value;
      const cur = r?.[field];
      if (op === "eq" && cur !== val) return false;
      if (op === "neq" && cur === val) return false;
      if (op === "contains") {
        if (!String(cur ?? "").toLowerCase().includes(String(val ?? "").toLowerCase())) return false;
      }
      if (op === "gt" && !(Number(cur) > Number(val))) return false;
      if (op === "gte" && !(Number(cur) >= Number(val))) return false;
      if (op === "lt" && !(Number(cur) < Number(val))) return false;
      if (op === "lte" && !(Number(cur) <= Number(val))) return false;
    }
    return true;
  };
  const rows = ds.rows.filter(okRow);
  return { ...ds, rows };
}

export function xformDedupe({ dataset, keyField } = {}) {
  const ds = requireDataset(dataset, "xform.dedupe");
  const kf = String(keyField || "");
  if (!kf) throw new Error("xform.dedupe: keyField required");
  const seen = new Set();
  const rows = [];
  for (const r of ds.rows) {
    const k = String(r?.[kf] ?? "");
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push(r);
  }
  return { ...ds, rows };
}

export function xformSchemaMap({ dataset, fields } = {}) {
  const ds = requireDataset(dataset, "xform.schema_map");
  const mapping = (fields && typeof fields === "object") ? fields : {};
  const cols = new Set();
  const rows = ds.rows.map((r) => {
    const out = {};
    for (const [to, from] of Object.entries(mapping)) {
      out[to] = r?.[String(from)];
      cols.add(to);
    }
    // Keep unmapped fields as-is.
    for (const [k, v] of Object.entries(r || {})) {
      if (Object.values(mapping).includes(k)) continue;
      if (k in mapping) continue;
      out[k] = v;
      cols.add(k);
    }
    return out;
  });
  return { ...ds, columns: Array.from(cols), rows };
}

export function xformJoin({
  left,
  right,
  on,
  how = "inner",
  suffixes = ["_l", "_r"]
} = {}) {
  const lds = requireDataset(left, "xform.join");
  const rds = requireDataset(right, "xform.join");
  const lk = String(on?.leftKey || "");
  const rk = String(on?.rightKey || "");
  if (!lk || !rk) throw new Error("xform.join: on.leftKey and on.rightKey required");

  const rIndex = new Map();
  for (const rr of rds.rows) {
    const k = String(rr?.[rk] ?? "");
    if (!rIndex.has(k)) rIndex.set(k, rr);
  }

  const outRows = [];
  for (const lr of lds.rows) {
    const k = String(lr?.[lk] ?? "");
    const rr = rIndex.get(k) || null;
    if (!rr && how === "inner") continue;
    const merged = {};
    for (const [k2, v] of Object.entries(lr || {})) merged[k2] = v;
    if (rr) {
      for (const [k2, v] of Object.entries(rr || {})) {
        if (k2 in merged) merged[`${k2}${suffixes[1]}`] = v;
        else merged[k2] = v;
      }
    }
    outRows.push(merged);
  }
  return { version: "dataset.v0", format: "join", columns: inferColumns(outRows), rows: outRows, meta: { how, on: { leftKey: lk, rightKey: rk } } };
}

export function xformAggregate({ dataset, groupBy, metrics } = {}) {
  const ds = requireDataset(dataset, "xform.aggregate");
  const gb = String(groupBy || "");
  if (!gb) throw new Error("xform.aggregate: groupBy required");
  const ms = Array.isArray(metrics) ? metrics : [{ op: "count", as: "count" }];

  const groups = new Map();
  for (const r of ds.rows) {
    const k = String(r?.[gb] ?? "");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }

  const outRows = [];
  for (const [k, rows] of groups.entries()) {
    const out = { [gb]: k };
    for (const m of ms) {
      const op = String(m?.op || "count");
      const field = m?.field != null ? String(m.field) : null;
      const as = String(m?.as || `${op}_${field || "rows"}`);
      if (op === "count") {
        out[as] = rows.length;
        continue;
      }
      const nums = field ? rows.map((r) => Number(r?.[field])).filter((n) => Number.isFinite(n)) : [];
      if (op === "sum") out[as] = nums.reduce((a, b) => a + b, 0);
      else if (op === "avg") out[as] = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length) : null;
      else if (op === "min") out[as] = nums.length ? Math.min(...nums) : null;
      else if (op === "max") out[as] = nums.length ? Math.max(...nums) : null;
      else out[as] = null;
    }
    outRows.push(out);
  }

  return { version: "dataset.v0", format: "aggregate", columns: inferColumns(outRows), rows: outRows, meta: { groupBy: gb, metrics: ms } };
}

function inferColumns(rows) {
  const cols = new Set();
  for (const r of rows || []) for (const k of Object.keys(r || {})) cols.add(k);
  return Array.from(cols);
}

