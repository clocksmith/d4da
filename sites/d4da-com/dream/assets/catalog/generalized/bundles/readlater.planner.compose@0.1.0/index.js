import { withChoreography } from "../_shared/choreography.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function pretty(x) {
  try { return JSON.stringify(x, null, 2); } catch { return String(x); }
}

function summarizeValue(value, maxChars = 96) {
  if (value == null) return "none";
  if (Array.isArray(value)) return `${value.length} item(s)`;
  if (typeof value === "object") {
    const keys = Object.keys(value);
    return `${keys.length} field(s)`;
  }
  const raw = String(value);
  const cap = Math.max(40, maxChars);
  return raw.length > cap ? `${raw.slice(0, cap - 3)}...` : raw;
}

function summarizeEffects(reqs) {
  const byType = new Map();
  for (const req of reqs) {
    const type = String(req?.type || "(unknown)");
    byType.set(type, (byType.get(type) || 0) + 1);
  }
  return Array.from(byType.entries())
    .map(([type, count]) => `${type} x${count}`)
    .join(" · ");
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

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      plan: (node?.params?.plan ?? inputs?.plan ?? null)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Readlater Planner Compose"));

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
    const debugPre = el("pre", "mono", "—");
    debug.appendChild(debugSummary);
    debug.appendChild(debugPre);
    card.appendChild(debug);

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const out = outputs?.plan ?? null;
        const resolved = countResolvedOutcomes(reqs, ctx?.outcomesByEffectId);
        const effectsDone = reqs.length > 0 && resolved >= reqs.length;

        const signals = readSignals(node);
        const summaryChars = pickListLimit(signals, { dense: 200, sparse: 56, compact: 72, detailed: 160, normal: 96 });

        title.textContent = out == null ? "plan composition pending" : "plan composition ready";
        subtitle.textContent = `dispatch ${resolved}/${reqs.length} effects`;

        rows.innerHTML = "";
        const rowA = el("div", "ui-row");
        rowA.appendChild(el("span", "ui-row-title", "Plan"));
        rowA.appendChild(el("span", "ui-row-meta", summarizeValue(out, summaryChars)));
        rows.appendChild(rowA);

        const rowB = el("div", "ui-row");
        rowB.appendChild(el("span", "ui-row-title", "Effects"));
        rowB.appendChild(el("span", "ui-row-meta", reqs.length ? summarizeEffects(reqs) : "none"));
        rows.appendChild(rowB);

        const rowC = el("div", "ui-row");
        rowC.appendChild(el("span", "ui-row-title", "Dispatch"));
        rowC.appendChild(el("span", "ui-row-meta", effectsDone ? "complete" : "in progress"));
        rows.appendChild(rowC);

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
