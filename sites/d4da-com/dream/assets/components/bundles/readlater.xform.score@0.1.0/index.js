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

// Phase 1A: surface "embedded" / "embedded N dim" once a text.embed.v0
// outcome arrives. Provenance fields (modelId, modelHashHex) are not
// rendered in the surface UI to avoid noise; they live in the receipt.
function summarizeEmbedStatus(reqs, outcomesByEffectId) {
  for (const req of reqs) {
    if (req?.type !== "Compute.Run") continue;
    const opId = String(req?.args?.opId || "");
    if (opId !== "text.embed.v0") continue;
    const out = outcomesByEffectId?.get?.(req.effectId);
    if (!out) return "embedding pending";
    const value = out?.outcome ?? out?.value ?? out;
    if (!value || value.ok === false) return "embed failed";
    const dim = Number(value.dim || (value.embedding?.length || 0));
    return dim > 0 ? `embedded (${dim} dim)` : "embedded";
  }
  return "";
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      ranked: (node?.params?.ranked ?? inputs?.ranked ?? null)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Readlater Score"));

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
        const out = outputs?.ranked ?? null;
        const resolved = countResolvedOutcomes(reqs, ctx?.outcomesByEffectId);
        const effectsDone = reqs.length > 0 && resolved >= reqs.length;
        const embedStatus = summarizeEmbedStatus(reqs, ctx?.outcomesByEffectId);

        title.textContent = out == null ? "scoring pending" : "scoring ready";
        subtitle.textContent = `dispatch ${resolved}/${reqs.length} effects`;

        rows.innerHTML = "";
        const rowA = el("div", "ui-row");
        rowA.appendChild(el("span", "ui-row-title", "Ranked"));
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

        if (embedStatus) {
          const rowD = el("div", "ui-row");
          rowD.appendChild(el("span", "ui-row-title", "Embed"));
          rowD.appendChild(el("span", "ui-row-meta", embedStatus));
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
