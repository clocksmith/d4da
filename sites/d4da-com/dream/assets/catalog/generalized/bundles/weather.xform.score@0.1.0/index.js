import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import gauge from "../../primitives/data.gauge.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asRanked(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.ranked)) return value.ranked;
    if (Array.isArray(value.candidates)) return value.candidates;
    if (Array.isArray(value.windows)) return value.windows;
  }
  return [];
}

function entryLabel(entry) {
  return String(entry?.id ?? entry?.window ?? entry?.label ?? entry?.name ?? "candidate");
}

function entryScore(entry) {
  const n = Number(entry?.score ?? entry?.comfort ?? entry?.suitability);
  return Number.isFinite(n) ? n : null;
}

function rankedItems(ranked) {
  return ranked.slice(0, 8).map((entry) => {
    const score = entryScore(entry);
    return {
      label: entryLabel(entry),
      value: score == null ? "—" : score.toFixed(3),
      tone: score == null ? "muted" : (score >= 0.66 ? "positive" : (score >= 0.33 ? "info" : "warning"))
    };
  });
}

function topScore(ranked) {
  let best = null;
  for (const e of ranked) {
    const s = entryScore(e);
    if (s == null) continue;
    if (best == null || s > best) best = s;
  }
  return best;
}

function readScoreStatus(node, ctx, rankedCount) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (rankedCount > 0) return { state: "ok", text: rankedCount + " windows ranked" };
    return { state: "neutral", text: "awaiting score request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "scoring windows" };
  if (out?.ok === false) return { state: "err", text: "score failed" };
  return { state: "ok", text: rankedCount + " windows ranked" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "xform.score";
  panel.style.display = "flex";
  panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px";
  panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px";
  panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      ranked: node?.params?.ranked ?? inputs?.ranked ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Score" });

    const gaugeSlot = doc.createElement("div");
    panel.appendChild(gaugeSlot);
    const gaugeHandle = gauge.mount(gaugeSlot, {
      value: 0, min: 0, max: 1, label: "top comfort", kind: "linear"
    });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no ranked windows"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "scoring windows" });

    return {
      async update({ node, outputs, ctx }) {
        const ranked = asRanked(outputs?.ranked);
        const top = topScore(ranked);

        titleHandle.update({
          level: 3,
          text: ranked.length ? "Score (" + ranked.length + " windows)" : "Score"
        });
        gaugeHandle.update({
          value: top == null ? 0 : top,
          min: 0, max: 1,
          label: top == null ? "no top score" : "top comfort",
          kind: "linear",
          tone: top == null ? "neutral" : (top >= 0.66 ? "up" : (top >= 0.33 ? "highlight" : "down"))
        });
        listHandle.update({
          entries: rankedItems(ranked),
          emptyMessage: "no ranked windows yet"
        });
        statusHandle.update(readScoreStatus(node, ctx, ranked.length));
      }
    };
  }
};

export default withChoreography(bundle);
