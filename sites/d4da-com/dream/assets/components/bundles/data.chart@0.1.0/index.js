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

function asNum(x) {
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? n : null;
}

function extent(nums) {
  let lo = Infinity, hi = -Infinity;
  for (const n of nums) {
    if (!Number.isFinite(n)) continue;
    if (n < lo) lo = n;
    if (n > hi) hi = n;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) return [lo - 1, hi + 1];
  return [lo, hi];
}

function scaleLinear([d0, d1], [r0, r1]) {
  const m = (r1 - r0) / ((d1 - d0) || 1);
  return (x) => r0 + (x - d0) * m;
}

const bundle = {
  async deriveOutputs() {
    return {};
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Chart view"));

    const host = el("div", "", "");
    host.style.border = "1px solid rgba(233, 238, 247, 0.10)";
    host.style.borderRadius = "10px";
    host.style.background = "rgba(255,255,255,0.02)";
    host.style.padding = "10px";
    root.appendChild(host);

    const meta = el("div", "ui-row-meta", "");
    meta.style.marginBottom = "8px";
    host.appendChild(meta);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "220");
    svg.style.display = "block";
    host.appendChild(svg);

    const debug = el("pre", "mono", "");
    debug.style.marginTop = "8px";
    debug.style.opacity = "0.8";
    host.appendChild(debug);

    function renderChart({ node, inputs }) {
      const view = node?.params?.view && typeof node.params.view === "object" ? node.params.view : {};
      const type = String(view.type || "bar");
      const xField = String(view.xField || "");
      const yField = String(view.yField || "");

      const { rows } = normalizeDataset(inputs?.dataset);
      meta.textContent = `${type} (${xField || "x"} vs ${yField || "y"}) • ${rows.length} rows`;

      clearEl(svg);

      const W = 640;
      const H = 220;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

      const pad = { l: 36, r: 12, t: 10, b: 26 };
      const innerW = W - pad.l - pad.r;
      const innerH = H - pad.t - pad.b;

      const gx0 = pad.l, gy0 = pad.t;
      const gx1 = pad.l + innerW, gy1 = pad.t + innerH;

      const axis = (x1, y1, x2, y2) => {
        const ln = document.createElementNS("http://www.w3.org/2000/svg", "line");
        ln.setAttribute("x1", x1); ln.setAttribute("y1", y1);
        ln.setAttribute("x2", x2); ln.setAttribute("y2", y2);
        ln.setAttribute("stroke", "rgba(233,238,247,0.18)");
        ln.setAttribute("stroke-width", "1");
        svg.appendChild(ln);
      };
      axis(gx0, gy1, gx1, gy1);
      axis(gx0, gy0, gx0, gy1);

      const pts = rows
        .map((r, i) => ({
          i,
          x: xField ? r?.[xField] : i,
          y: yField ? r?.[yField] : null
        }))
        .map((p) => ({ ...p, yNum: asNum(p.y) }))
        .filter((p) => p.yNum != null);

      if (!pts.length) {
        debug.textContent = pretty({ error: "no numeric y values", sample: rows.slice(0, 3) });
        return;
      }

      if (type === "scatter") {
        const xs = pts.map((p) => asNum(p.x)).filter((n) => n != null);
        const xDom = xs.length ? extent(xs) : [0, pts.length - 1];
        const yDom = extent(pts.map((p) => p.yNum));
        const sx = scaleLinear(xDom, [gx0 + 4, gx1 - 4]);
        const sy = scaleLinear(yDom, [gy1 - 4, gy0 + 4]);
        for (const p of pts.slice(0, 2000)) {
          const cx = sx(asNum(p.x) ?? p.i);
          const cy = sy(p.yNum);
          const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          c.setAttribute("cx", cx);
          c.setAttribute("cy", cy);
          c.setAttribute("r", "2");
          c.setAttribute("fill", "rgba(125,211,252,0.85)");
          svg.appendChild(c);
        }
        debug.textContent = "";
        return;
      }

      if (type === "line") {
        const ys = pts.map((p) => p.yNum);
        const yDom = extent(ys);
        const sx = scaleLinear([0, Math.max(1, pts.length - 1)], [gx0 + 2, gx1 - 2]);
        const sy = scaleLinear(yDom, [gy1 - 2, gy0 + 2]);
        let d = "";
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const x = sx(i);
          const y = sy(p.yNum);
          d += (i === 0 ? "M" : "L") + `${x.toFixed(2)} ${y.toFixed(2)} `;
        }
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", d.trim());
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "rgba(52,211,153,0.9)");
        path.setAttribute("stroke-width", "2");
        svg.appendChild(path);
        debug.textContent = "";
        return;
      }

      // bar
      const yDom = extent(pts.map((p) => p.yNum));
      const sy = scaleLinear(yDom, [gy1 - 2, gy0 + 2]);
      const barW = Math.max(2, Math.floor(innerW / Math.min(60, pts.length)));
      const maxBars = Math.min(60, pts.length);
      for (let i = 0; i < maxBars; i++) {
        const p = pts[i];
        const x = gx0 + i * (barW + 2);
        const y = sy(p.yNum);
        const h = (gy1 - y);
        const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rect.setAttribute("x", x);
        rect.setAttribute("y", y);
        rect.setAttribute("width", barW);
        rect.setAttribute("height", Math.max(1, h));
        rect.setAttribute("rx", "2");
        rect.setAttribute("fill", "rgba(251,191,36,0.85)");
        svg.appendChild(rect);
      }
      debug.textContent = "";
    }

    return {
      async update({ node, inputs }) {
        renderChart({ node, inputs });
      }
    };
  }
};

export default withChoreography(bundle);
