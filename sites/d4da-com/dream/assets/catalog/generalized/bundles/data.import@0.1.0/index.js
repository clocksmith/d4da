import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function pretty(x) {
  try { return JSON.stringify(x, null, 2); } catch { return String(x); }
}

function inferFormat({ datasetRef, req, outcome }) {
  const ft = String(datasetRef?.fileType || "").toLowerCase();
  if (ft === "csv" || ft === "json") return ft;
  const mime = String(outcome?.mime || outcome?.contentType || "").toLowerCase();
  if (mime.includes("json")) return "json";
  if (mime.includes("csv")) return "csv";
  const url = String(req?.args?.url || "").toLowerCase();
  const key = String(req?.args?.key || "").toLowerCase();
  if (url.endsWith(".json") || key.endsWith(".json")) return "json";
  if (url.endsWith(".csv") || key.endsWith(".csv")) return "csv";
  return "csv";
}

function coerceScalar(s) {
  if (s == null) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = String(s).trim();
  if (!t) return "";
  if (/^-?\\d+(?:\\.\\d+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) return n;
  }
  return t;
}

function parseCSVLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === "\"") {
        const next = line[i + 1];
        if (next === "\"") { cur += "\""; i++; }
        else inQuotes = false;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "\"") { inQuotes = true; continue; }
    if (ch === ",") { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function ingestDatasetFromText({ text, format, maxRows }) {
  const limit = Number.isFinite(maxRows) ? Math.max(1, Math.min(200000, Math.floor(maxRows))) : 2000;
  const fmt = String(format || "csv").toLowerCase();
  const t = String(text || "");

  if (fmt === "json") {
    const json = JSON.parse(t);
    const rowsRaw = Array.isArray(json) ? json : (Array.isArray(json?.rows) ? json.rows : []);
    const cols = new Set();
    const rows = [];
    for (let i = 0; i < rowsRaw.length && rows.length < limit; i++) {
      const r = rowsRaw[i];
      if (!r || typeof r !== "object" || Array.isArray(r)) continue;
      const out = {};
      for (const [k, v] of Object.entries(r)) { cols.add(k); out[k] = coerceScalar(v); }
      rows.push(out);
    }
    return { version: "dataset.v0", format: "json", columns: Array.from(cols), rows, meta: { maxRows: limit, truncated: rowsRaw.length > rows.length } };
  }

  const lines = t.replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n").split("\\n").filter((l) => l.trim().length > 0);
  if (!lines.length) return { version: "dataset.v0", format: "csv", columns: [], rows: [], meta: { maxRows: limit, truncated: false } };
  const header = parseCSVLine(lines[0]).map((h) => String(h || "").trim());
  const columns = header.filter(Boolean);
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < limit; i++) {
    const parts = parseCSVLine(lines[i]);
    const row = {};
    for (let c = 0; c < columns.length; c++) row[columns[c]] = coerceScalar(parts[c] ?? "");
    rows.push(row);
  }
  return { version: "dataset.v0", format: "csv", columns, rows, meta: { maxRows: limit, truncated: (lines.length - 1) > rows.length } };
}

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    const datasetRef = node?.params?.datasetRef ?? null;

    const ingestReq = reqs.find((r) => r?.type === "Compute.Run" && r?.args?.opId === "data.ingest.v0") || null;
    if (ingestReq?.effectId) {
      const out = ctx?.outcomesByEffectId?.get?.(ingestReq.effectId)?.outcome ?? null;
      const ds = out?.dataset ?? null;
      if (ds) return { dataset: ds };
    }

    const fetchReq = reqs.find((r) => r?.type === "Net.Fetch") || null;
    const readReq = reqs.find((r) => r?.type === "Store.Read") || null;
    const req = fetchReq || readReq;
    const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId)?.outcome ?? null : null;
    const value = outcome?.value ?? outcome;

    // Best-effort inline ingest when no Compute.Run ingest is present.
    let text = null;
    if (value && typeof value === "object") {
      if (typeof value.text === "string") text = value.text;
    }
    if (text == null) return { dataset: { version: "dataset.v0", format: "unknown", columns: [], rows: [], meta: { error: "missing source text" } } };

    const fmt = inferFormat({ datasetRef, req, outcome: value });
    const maxRows = datasetRef?.maxRows ?? 2000;
    try {
      const ds = ingestDatasetFromText({ text, format: fmt, maxRows });
      return { dataset: ds };
    } catch (e) {
      return { dataset: { version: "dataset.v0", format: fmt, columns: [], rows: [], meta: { error: String(e?.message || e) } } };
    }
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Import dataset"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const statsRow = el("div");
    statsRow.style.display = "flex";
    statsRow.style.flexWrap = "wrap";
    statsRow.style.gap = "8px";
    card.appendChild(statsRow);

    const tableWrap = el("div");
    tableWrap.style.overflowX = "auto";
    card.appendChild(tableWrap);

    const effectsRow = el("div");
    effectsRow.style.display = "grid";
    effectsRow.style.gap = "6px";
    card.appendChild(effectsRow);

    const debug = el("details");
    const debugSummary = el("summary", null, "debug payload");
    const debugPre = el("pre", "mono", "—");
    debug.appendChild(debugSummary);
    debug.appendChild(debugPre);
    card.appendChild(debug);

    function pill(label, value) {
      const chip = el("span");
      chip.style.border = "1px solid rgba(233, 238, 247, 0.18)";
      chip.style.borderRadius = "999px";
      chip.style.padding = "2px 8px";
      chip.style.fontFamily = "var(--font-b)";
      chip.style.fontSize = "11px";
      chip.textContent = value == null ? label : (label + ": " + value);
      return chip;
    }

    function clear(node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    }

    function renderDatasetTable(dataset) {
      clear(tableWrap);
      const columns = Array.isArray(dataset?.columns) ? dataset.columns.map((c) => String(c || "")) : [];
      const rows = Array.isArray(dataset?.rows) ? dataset.rows : [];
      if (!columns.length) {
        tableWrap.appendChild(el("div", "ui-note", "no columns detected"));
        return;
      }

      const table = el("table");
      table.style.width = "100%";
      table.style.borderCollapse = "collapse";
      table.style.fontFamily = "var(--font-b)";
      table.style.fontSize = "12px";

      const thead = el("thead");
      const headerTr = el("tr");
      for (const col of columns) {
        const th = el("th", null, col);
        th.style.textAlign = "left";
        th.style.padding = "6px 8px";
        th.style.borderBottom = "1px solid rgba(233, 238, 247, 0.2)";
        th.style.opacity = "0.9";
        headerTr.appendChild(th);
      }
      thead.appendChild(headerTr);
      table.appendChild(thead);

      const tbody = el("tbody");
      for (const row of rows.slice(0, 8)) {
        const tr = el("tr");
        for (const col of columns) {
          const td = el("td", null, String(row?.[col] ?? ""));
          td.style.padding = "6px 8px";
          td.style.borderBottom = "1px solid rgba(233, 238, 247, 0.08)";
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      tableWrap.appendChild(table);
    }

    return {
      async update({ node, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const datasetRef = node?.params?.datasetRef ?? null;
        const dataset = outputs?.dataset ?? null;
        const outcomes = {};
        for (const r of reqs) {
          if (!r?.effectId) continue;
          outcomes[r.effectId] = ctx?.outcomesByEffectId?.get?.(r.effectId)?.outcome ?? null;
        }
        const rows = Array.isArray(dataset?.rows) ? dataset.rows : [];
        const columns = Array.isArray(dataset?.columns) ? dataset.columns : [];
        const fmt = String(dataset?.format || "unknown");
        const truncated = !!dataset?.meta?.truncated;

        title.textContent = rows.length ? "dataset imported" : "import pending";
        subtitle.textContent = rows.length
          ? ("previewing first " + Math.min(rows.length, 8) + " row(s)")
          : "waiting for parsed dataset rows";

        clear(statsRow);
        statsRow.appendChild(pill("format", fmt));
        statsRow.appendChild(pill("rows", rows.length));
        statsRow.appendChild(pill("columns", columns.length));
        statsRow.appendChild(pill("truncated", truncated ? "yes" : "no"));
        if (datasetRef?.fileType) statsRow.appendChild(pill("source", String(datasetRef.fileType)));

        renderDatasetTable(dataset);

        clear(effectsRow);
        for (const req of reqs) {
          const row = el("div", "ui-row");
          row.style.display = "flex";
          row.style.justifyContent = "space-between";
          row.style.gap = "8px";
          row.appendChild(el("span", "ui-row-title", String(req?.type || "effect")));
          const out = req?.effectId ? outcomes[req.effectId] : null;
          let statusText = "pending";
          if (out && typeof out === "object" && "status" in out && out.status != null) {
            statusText = "status " + String(out.status);
          } else if (out && typeof out === "object" && "ok" in out) {
            statusText = out.ok ? "ok" : "error";
          } else if (out != null) {
            statusText = "resolved";
          }
          row.appendChild(el("span", "ui-row-meta", statusText));
          effectsRow.appendChild(row);
        }

        debugPre.textContent = pretty({
          datasetRef,
          effectRequests: reqs.map((r) => ({ effectId: r.effectId, type: r.type, opId: r?.args?.opId || null })),
          outcomes
        });
      }
    };
  }
};

export default withChoreography(bundle);
