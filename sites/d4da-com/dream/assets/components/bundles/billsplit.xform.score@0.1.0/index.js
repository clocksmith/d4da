import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asRanked(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.ranked)) return value.ranked;
    if (Array.isArray(value.candidates)) return value.candidates;
  }
  return [];
}

function entryLabel(entry) {
  const item = entry?.item ?? entry;
  return String(item?.id ?? item?.itemId ?? item?.title ?? item?.name ?? item?.merchant ?? "candidate");
}

function entryScore(entry) {
  const n = Number(entry?.score);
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

function readScoreStatus(node, ctx, rankedCount) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (rankedCount > 0) return { state: "ok", text: rankedCount + " candidates ranked" };
    return { state: "neutral", text: "awaiting score request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "scoring candidates" };
  if (out?.ok === false) return { state: "err", text: "score failed" };
  return { state: "ok", text: rankedCount + " candidates ranked" };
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

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no ranked candidates"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "scoring candidates" });

    return {
      async update({ node, outputs, ctx }) {
        const ranked = asRanked(outputs?.ranked);
        titleHandle.update({
          level: 3,
          text: ranked.length ? "Score (" + ranked.length + " candidates)" : "Score"
        });
        listHandle.update({
          entries: rankedItems(ranked),
          emptyMessage: "no ranked candidates yet"
        });
        statusHandle.update(readScoreStatus(node, ctx, ranked.length));
      }
    };
  }
};

export default withChoreography(bundle);
