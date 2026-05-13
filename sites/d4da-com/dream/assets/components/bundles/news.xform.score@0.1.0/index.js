import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import rankedList from "../../primitives/data.ranked-list.js";
import histogram from "../../primitives/data.histogram.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";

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
  return String(entry?.title ?? entry?.label ?? entry?.id ?? entry?.itemId ?? "candidate");
}

function entryHint(entry) {
  const source = entry?.source ? String(entry.source) : entry?.host ? String(entry.host) : "";
  const topic = entry?.topic ? String(entry.topic) : "";
  return [source, topic].filter(Boolean).join(" \u00b7 ");
}

function entryScore(entry) {
  const n = Number(entry?.score ?? entry?.relevance);
  return Number.isFinite(n) ? n : null;
}

function rankedRows(ranked, limit = 8) {
  return ranked.slice(0, Math.max(2, limit)).map((entry) => ({
    id: entry?.id != null ? String(entry.id) : entryLabel(entry),
    label: entryLabel(entry),
    hint: entryHint(entry),
    score: entryScore(entry),
    scoreKind: "score"
  }));
}

function scoreBins(ranked) {
  const buckets = [
    { label: "0.0\u20130.2", min: 0.0, max: 0.2, value: 0, tone: "down" },
    { label: "0.2\u20130.4", min: 0.2, max: 0.4, value: 0, tone: "down" },
    { label: "0.4\u20130.6", min: 0.4, max: 0.6, value: 0, tone: "neutral" },
    { label: "0.6\u20130.8", min: 0.6, max: 0.8, value: 0, tone: "up" },
    { label: "0.8\u20131.0", min: 0.8, max: 1.01, value: 0, tone: "up" }
  ];
  for (const e of ranked) {
    const s = entryScore(e);
    if (s == null) continue;
    const b = buckets.find((bk) => s >= bk.min && s < bk.max);
    if (b) b.value += 1;
  }
  return buckets.map((b) => ({ label: b.label, value: b.value, tone: b.tone }));
}

function readScoreStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (count > 0) return { state: "ok", text: count + " articles ranked" };
    return { state: "neutral", text: "awaiting score request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "scoring articles" };
  if (out?.ok === false) return { state: "err", text: "score failed" };
  return { state: "ok", text: count + " articles ranked" };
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
    const listHandle = rankedList.mount(listSlot, {
      items: [],
      showScore: true,
      emptyMessage: "no ranked articles"
    });

    const histSlot = doc.createElement("div");
    panel.appendChild(histSlot);
    const histHandle = histogram.mount(histSlot, {
      bins: [],
      orientation: "horizontal",
      valueFormat: "count",
      emptyMessage: "no score distribution"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "scoring articles" });

    return {
      async update({ node, outputs, ctx }) {
        const ranked = asRanked(outputs?.ranked);
        const signals = readSignals(node);
        const rowLimit = pickListLimit(signals, { dense: 14, sparse: 4, compact: 6, detailed: 12, normal: 8 });
        const rows = rankedRows(ranked, rowLimit);
        const bins = scoreBins(ranked);

        titleHandle.update({
          level: 3,
          text: ranked.length ? "Score (" + ranked.length + " articles)" : "Score"
        });
        listHandle.update({
          items: rows,
          showScore: true,
          emptyMessage: "no ranked articles yet"
        });
        histHandle.update({
          bins,
          orientation: "horizontal",
          valueFormat: "count",
          emptyMessage: "no score distribution yet"
        });
        statusHandle.update(readScoreStatus(node, ctx, ranked.length));
      }
    };
  }
};

export default withChoreography(bundle);
