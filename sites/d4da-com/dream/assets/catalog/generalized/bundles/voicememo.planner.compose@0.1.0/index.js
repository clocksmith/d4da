import { withChoreography } from "../_shared/choreography.js";
import heading from "../../primitives/text.heading.js";
import statusRow from "../../primitives/feedback.status-row.js";
import metricCard from "../../primitives/data.metric-card.js";
import bullets from "../../primitives/data.bullets.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function planFromNode(node) {
  const plan = node?.params?.plan;
  if (!plan || typeof plan !== "object") return null;
  return plan;
}

function highlightsToBullets(plan, { highlightLimit = 4, actionLimit = 3 } = {}) {
  if (!plan) return [];
  const out = [];
  if (plan.title) out.push({ kind: "insight", text: "title", hint: String(plan.title) });
  if (plan.summary) out.push({ kind: "neutral", text: "summary", hint: String(plan.summary) });
  if (Array.isArray(plan.highlights)) {
    for (const h of plan.highlights.slice(0, Math.max(1, highlightLimit))) {
      const text = typeof h === "string" ? h : String(h?.text || "");
      if (text) out.push({ kind: "positive", text });
    }
  }
  if (Array.isArray(plan.actionItems)) {
    for (const a of plan.actionItems.slice(0, Math.max(1, actionLimit))) {
      const text = typeof a === "string" ? a : String(a?.text || "");
      if (text) out.push({ kind: "caution", text: "todo", hint: text });
    }
  }
  return out;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      plan: node?.params?.plan ?? inputs?.plan ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo Plan" });

    const metricSlot = doc.createElement("div");
    root.appendChild(metricSlot);
    const metricHandle = metricCard.mount(metricSlot, {
      label: "memo length",
      value: "0",
      unit: "highlights",
      caption: "compose pending"
    });

    const bulletsSlot = doc.createElement("div");
    root.appendChild(bulletsSlot);
    const bulletsHandle = bullets.mount(bulletsSlot, { items: [], emptyMessage: "no plan composed yet" });

    const computeSlot = doc.createElement("div");
    root.appendChild(computeSlot);
    const computeHandle = statusRow.mount(computeSlot, { status: "neutral", label: "Compute.Run", value: "pending" });

    return {
      async update({ node, ctx }) {
        const plan = planFromNode(node);
        const signals = readSignals(node);
        const highlightLimit = pickListLimit(signals, { dense: 8, sparse: 2, compact: 3, detailed: 7, normal: 4 });
        const actionLimit = pickListLimit(signals, { dense: 6, sparse: 1, compact: 2, detailed: 5, normal: 3 });
        const items = highlightsToBullets(plan, { highlightLimit, actionLimit });
        bulletsHandle.update({ items, emptyMessage: "no plan composed yet" });

        const highlightCount = Array.isArray(plan?.highlights) ? plan.highlights.length : 0;
        metricHandle.update({
          label: "memo length",
          value: String(highlightCount),
          unit: highlightCount === 1 ? "highlight" : "highlights",
          caption: plan ? "plan ready" : "compose pending"
        });

        const computeReq = findEffect(node, "Compute.Run");
        const computeOutcome = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
        if (!computeOutcome) computeHandle.update({ status: "neutral", label: "Compute.Run", value: "pending" });
        else if (computeOutcome?.ok === false) computeHandle.update({ status: "error", label: "Compute.Run", value: "failed" });
        else computeHandle.update({ status: "success", label: "Compute.Run", value: "plan ready" });

        titleHandle.update({ level: 3, text: plan ? "Voicememo Plan ready" : "Voicememo Plan" });
      }
    };
  }
};

export default withChoreography(bundle);
