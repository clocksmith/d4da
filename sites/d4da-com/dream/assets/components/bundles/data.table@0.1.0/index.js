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

function clearEl(e) {
  while (e.firstChild) e.removeChild(e.firstChild);
}

function normalizeDataset(ds) {
  if (!ds || typeof ds !== "object") return { columns: [], rows: [], meta: {} };
  const rows = Array.isArray(ds.rows) ? ds.rows : [];
  let columns = Array.isArray(ds.columns) ? ds.columns.slice() : [];
  if (!columns.length && rows.length) columns = Object.keys(rows[0] || {});
  return { columns, rows, meta: ds.meta && typeof ds.meta === "object" ? ds.meta : {} };
}

function compare(a, b) {
  const an = typeof a === "number" ? a : Number.NaN;
  const bn = typeof b === "number" ? b : Number.NaN;
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

const bundle = {
  async deriveOutputs() {
    return {};
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Table view"));

    const controls = el("div", "", "");
    controls.style.display = "flex";
    controls.style.gap = "10px";
    controls.style.alignItems = "center";
    controls.style.margin = "6px 0 10px";

    const filter = document.createElement("input");
    filter.type = "text";
    filter.placeholder = "filter…";
    filter.style.flex = "1";
    filter.style.background = "rgba(255,255,255,0.03)";
    filter.style.color = "var(--fg)";
    filter.style.border = "1px solid var(--border)";
    filter.style.padding = "8px 10px";
    filter.style.fontFamily = "var(--mono)";

    const info = el("div", "ui-row-meta", "");
    info.style.whiteSpace = "nowrap";

    controls.appendChild(filter);
    controls.appendChild(info);
    root.appendChild(controls);

    const tableWrap = el("div", "", "");
    tableWrap.style.overflow = "auto";
    tableWrap.style.maxHeight = "360px";
    root.appendChild(tableWrap);

    const table = document.createElement("table");
    table.style.width = "100%";
    table.style.borderCollapse = "collapse";
    tableWrap.appendChild(table);

    let sort = { col: null, dir: 1 };

    function render({ node, inputs }) {
      const view = node?.params?.view && typeof node.params.view === "object" ? node.params.view : {};
      const maxRows = Number.isFinite(view.maxRows) ? Math.max(1, Math.min(5000, Math.floor(view.maxRows))) : 200;
      const { columns, rows, meta } = normalizeDataset(inputs?.dataset);

      const q = String(filter.value || "").trim().toLowerCase();
      let out = rows;
      if (q) {
        out = out.filter((r) => String(JSON.stringify(r) || "").toLowerCase().includes(q));
      }
      if (sort.col) {
        const c = sort.col;
        out = out.slice().sort((a, b) => compare(a?.[c], b?.[c]) * sort.dir);
      }

      const shown = out.slice(0, maxRows);
      info.textContent = `${shown.length}/${out.length} rows${meta?.truncated ? " (truncated)" : ""}`;

      clearEl(table);
      const thead = document.createElement("thead");
      const trh = document.createElement("tr");
      for (const c of columns) {
        const th = document.createElement("th");
        th.textContent = c;
        th.style.textAlign = "left";
        th.style.padding = "6px 8px";
        th.style.borderBottom = "1px solid rgba(233, 238, 247, 0.12)";
        th.style.cursor = "pointer";
        th.style.userSelect = "none";
        th.addEventListener("click", () => {
          if (sort.col === c) sort.dir = -sort.dir;
          else sort = { col: c, dir: 1 };
          render({ node, inputs });
        });
        trh.appendChild(th);
      }
      thead.appendChild(trh);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const r of shown) {
        const tr = document.createElement("tr");
        for (const c of columns) {
          const td = document.createElement("td");
          const v = r?.[c];
          td.textContent = (v == null) ? "" : String(v);
          td.style.padding = "6px 8px";
          td.style.borderBottom = "1px solid rgba(233, 238, 247, 0.08)";
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    }

    filter.addEventListener("input", () => {
      // update uses latest node/inputs; no-op here (update will re-render soon)
    });

    return {
      async update({ node, inputs }) {
        render({ node, inputs });
      }
    };
  }
};

export default withChoreography(bundle);
