import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray(value.candidates)) return value.candidates;
  if (value && typeof value === "object" && Array.isArray(value.options)) return value.options;
  return [];
}

function rowsFromRanked(ranked, limit = 6) {
  return ranked.slice(0, Math.max(2, limit)).map((r, i) => {
    const id = String(r?.id || r?.routeId || r?.label || ("option_" + (i + 1)));
    const score = Number(r?.score ?? r?.utility);
    const value = Number.isFinite(score) ? score.toFixed(3) : "—";
    const hint = r?.mode ? String(r.mode) : (r?.note ? String(r.note) : "");
    return { label: id, value, hint };
  });
}

function readScoreStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    return count > 0
      ? { state: "neutral", text: count + " candidates visible" }
      : { state: "pending", text: "awaiting score compute" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "scoring candidates" };
  if (out?.ok === false) return { state: "err", text: "score failed" };
  return count > 0
    ? { state: "ok", text: count + " candidates ranked" }
    : { state: "warn", text: "score returned 0 candidates" };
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

    const titleSlot = doc.createElement("div");
    panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Score" });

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
        const ranked = asArray(outputs?.ranked);
        const signals = readSignals(node);
        const rowLimit = pickListLimit(signals, { dense: 10, sparse: 3, compact: 4, detailed: 9, normal: 6 });
        const rows = rowsFromRanked(ranked, rowLimit);
        const count = ranked.length;

        titleHandle.update({
          level: 3,
          text: count ? "Score (" + count + " candidates)" : "Score"
        });
        listHandle.update({
          entries: rows,
          emptyMessage: count ? "ranked entries have no recognizable id" : "no ranked candidates"
        });
        statusHandle.update(readScoreStatus(node, ctx, count));
      }
    };
  }
};

export default withChoreography(bundle);
