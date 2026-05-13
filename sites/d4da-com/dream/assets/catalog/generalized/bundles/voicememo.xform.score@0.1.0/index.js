import { withChoreography } from "../_shared/choreography.js";
import heading from "../../primitives/text.heading.js";
import statusRow from "../../primitives/feedback.status-row.js";
import rankedList from "../../primitives/data.ranked-list.js";
import metricCard from "../../primitives/data.metric-card.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function rankedFromNode(node) {
  const arr = Array.isArray(node?.params?.ranked) ? node.params.ranked : [];
  return arr.map((r) => ({
    id: String(r?.id || ""),
    label: String(r?.label || r?.id || "candidate"),
    hint: r?.hint ? String(r.hint) : "",
    score: Number.isFinite(Number(r?.score)) ? Number(r.score) : null
  }));
}

function topScore(items) {
  let best = -Infinity;
  for (const it of items) if (Number.isFinite(it?.score) && it.score > best) best = it.score;
  return Number.isFinite(best) ? best : null;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      ranked: node?.params?.ranked ?? inputs?.ranked ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo Score" });

    const metricSlot = doc.createElement("div");
    root.appendChild(metricSlot);
    const metricHandle = metricCard.mount(metricSlot, {
      label: "best score",
      value: "—",
      caption: "no candidates yet"
    });

    const listSlot = doc.createElement("div");
    root.appendChild(listSlot);
    const listHandle = rankedList.mount(listSlot, { items: [], emptyMessage: "no candidates ranked yet" });

    const computeSlot = doc.createElement("div");
    root.appendChild(computeSlot);
    const computeHandle = statusRow.mount(computeSlot, { status: "neutral", label: "Compute.Run", value: "pending" });

    return {
      async update({ node, ctx }) {
        const items = rankedFromNode(node);
        listHandle.update({ items, emptyMessage: "no candidates ranked yet" });
        const best = topScore(items);
        metricHandle.update({
          label: "best score",
          value: best == null ? "—" : best.toFixed(3),
          caption: items.length ? items.length + " candidates" : "no candidates yet"
        });

        const computeReq = findEffect(node, "Compute.Run");
        const computeOutcome = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
        if (!computeOutcome) computeHandle.update({ status: "neutral", label: "Compute.Run", value: "pending" });
        else if (computeOutcome?.ok === false) computeHandle.update({ status: "error", label: "Compute.Run", value: "failed" });
        else computeHandle.update({ status: "success", label: "Compute.Run", value: items.length + " candidates ranked" });

        titleHandle.update({ level: 3, text: items.length ? "Voicememo Score (" + items.length + ")" : "Voicememo Score" });
      }
    };
  }
};

export default withChoreography(bundle);
