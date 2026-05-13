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

function summarizeValue(value) {
  if (value == null) return "none";
  if (Array.isArray(value)) return `${value.length} item(s)`;
  if (typeof value === "object") {
    const keys = Object.keys(value);
    return `${keys.length} field(s)`;
  }
  const raw = String(value);
  return raw.length > 96 ? `${raw.slice(0, 93)}...` : raw;
}

function summarizeEffects(reqs) {
  const byType = new Map();
  for (const req of reqs) {
    const type = String(req?.type || "(unknown)");
    byType.set(type, (byType.get(type) || 0) + 1);
  }
  return Array.from(byType.entries())
    .map(([type, count]) => `${type} x${count}`)
    .join(" \u00b7 ");
}

function countResolvedOutcomes(reqs, outcomesByEffectId) {
  let resolved = 0;
  for (const req of reqs) {
    const effectId = String(req?.effectId || "");
    if (!effectId) continue;
    if (outcomesByEffectId?.get?.(effectId)) resolved += 1;
  }
  return resolved;
}

function countWords(s) {
  const t = String(s || "").trim();
  if (!t) return 0;
  return t.split(/\s+/).length;
}

// Phase 1A: surface "extracted N pages / N words" or "extracted M characters"
// for the resolved Compute.Run extract outcomes (markdown/pdf/html). The
// bundle never invokes the op itself; the planner attaches the right
// `effectRequests` and the dispatcher resolves them.
function summarizeExtractStatus(reqs, outcomesByEffectId) {
  const pieces = [];
  for (const req of reqs) {
    if (req?.type !== "Compute.Run") continue;
    const opId = String(req?.args?.opId || "");
    if (!["pdf.extract.v0", "markdown.parse.v0", "html.extract.v0"].includes(opId)) continue;
    const out = outcomesByEffectId?.get?.(req.effectId);
    if (!out) continue;
    const value = out?.outcome ?? out?.value ?? out;
    if (!value || value.ok === false) {
      pieces.push(`${opId.split(".")[0]} extract failed`);
      continue;
    }
    if (opId === "pdf.extract.v0") {
      const pages = Number(value.pageCount || (Array.isArray(value.pages) ? value.pages.length : 0));
      const words = countWords(value.plainText);
      pieces.push(`extracted ${pages} pages / ${words} words`);
    } else if (opId === "markdown.parse.v0") {
      const headings = Array.isArray(value.headings) ? value.headings.length : 0;
      const words = countWords(value.plainText);
      pieces.push(`parsed ${headings} headings / ${words} words`);
    } else if (opId === "html.extract.v0") {
      const title = value.title ? `"${value.title}"` : "(no title)";
      const words = countWords(value.plainText);
      pieces.push(`extracted ${title} / ${words} words`);
    }
  }
  return pieces.join(" \u00b7 ");
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      signals: (node?.params?.signals ?? inputs?.signals ?? null)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Readlater Extract"));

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

    const rows = el("div");
    rows.style.display = "grid";
    rows.style.gap = "6px";
    card.appendChild(rows);

    const debug = el("details");
    const debugSummary = el("summary", null, "debug payload");
    const debugPre = el("pre", "mono", "\u2014");
    debug.appendChild(debugSummary);
    debug.appendChild(debugPre);
    card.appendChild(debug);

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const out = outputs?.signals ?? null;
        const resolved = countResolvedOutcomes(reqs, ctx?.outcomesByEffectId);
        const effectsDone = reqs.length > 0 && resolved >= reqs.length;
        const extractStatus = summarizeExtractStatus(reqs, ctx?.outcomesByEffectId);

        title.textContent = out == null ? "signal extraction pending" : "signal extraction ready";
        subtitle.textContent = `dispatch ${resolved}/${reqs.length} effects`;

        rows.innerHTML = "";
        const rowA = el("div", "ui-row");
        rowA.appendChild(el("span", "ui-row-title", "Signals"));
        rowA.appendChild(el("span", "ui-row-meta", summarizeValue(out)));
        rows.appendChild(rowA);

        const rowB = el("div", "ui-row");
        rowB.appendChild(el("span", "ui-row-title", "Effects"));
        rowB.appendChild(el("span", "ui-row-meta", reqs.length ? summarizeEffects(reqs) : "none"));
        rows.appendChild(rowB);

        const rowC = el("div", "ui-row");
        rowC.appendChild(el("span", "ui-row-title", "Dispatch"));
        rowC.appendChild(el("span", "ui-row-meta", effectsDone ? "complete" : "in progress"));
        rows.appendChild(rowC);

        if (extractStatus) {
          const rowD = el("div", "ui-row");
          rowD.appendChild(el("span", "ui-row-title", "Extract"));
          rowD.appendChild(el("span", "ui-row-meta", extractStatus));
          rows.appendChild(rowD);
        }

        const outcomes = Object.fromEntries(reqs.map((r) => [
          r?.effectId || "(missing)",
          r?.effectId ? (ctx?.outcomesByEffectId?.get?.(r.effectId)?.outcome ?? null) : null
        ]));
        debugPre.textContent = pretty({ inputs, outputs, effectRequests: reqs, outcomes });
      }
    };
  }
};

export default withChoreography(bundle);
