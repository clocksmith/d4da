import { withChoreography } from "../_shared/choreography.js";
import heading from "../../primitives/text.heading.js";
import statusRow from "../../primitives/feedback.status-row.js";
import bullets from "../../primitives/data.bullets.js";
import metricCard from "../../primitives/data.metric-card.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function classify(value) {
  if (Array.isArray(value)) return { kind: "neutral", hint: value.length + " items" };
  if (typeof value === "number") return { kind: "neutral", hint: String(value) };
  if (typeof value === "boolean") return { kind: value ? "positive" : "negative", hint: value ? "yes" : "no" };
  return { kind: "neutral", hint: String(value) };
}

function signalsFromNode(node) {
  const sig = node?.params?.signals;
  if (!sig || typeof sig !== "object") return [];
  return Object.entries(sig).map(([k, v]) => {
    const c = classify(v);
    return { kind: c.kind, text: k, hint: c.hint };
  });
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      signals: node?.params?.signals ?? inputs?.signals ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo Extract" });

    const metricSlot = doc.createElement("div");
    root.appendChild(metricSlot);
    const metricHandle = metricCard.mount(metricSlot, {
      label: "signals",
      value: "0",
      caption: "extraction pending"
    });

    const bulletsSlot = doc.createElement("div");
    root.appendChild(bulletsSlot);
    const bulletsHandle = bullets.mount(bulletsSlot, { items: [], emptyMessage: "no signals extracted yet" });

    const computeSlot = doc.createElement("div");
    root.appendChild(computeSlot);
    const computeHandle = statusRow.mount(computeSlot, { status: "neutral", label: "Compute.Run", value: "pending" });

    return {
      async update({ node, ctx }) {
        const items = signalsFromNode(node);
        bulletsHandle.update({ items, emptyMessage: "no signals extracted yet" });
        metricHandle.update({
          label: "signals",
          value: String(items.length),
          unit: items.length === 1 ? "signal" : "signals",
          caption: items.length ? "extracted" : "extraction pending"
        });

        const computeReq = findEffect(node, "Compute.Run");
        const computeOutcome = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
        if (!computeOutcome) computeHandle.update({ status: "neutral", label: "Compute.Run", value: "pending" });
        else if (computeOutcome?.ok === false) computeHandle.update({ status: "error", label: "Compute.Run", value: "failed" });
        else computeHandle.update({ status: "success", label: "Compute.Run", value: items.length + " signals extracted" });

        titleHandle.update({ level: 3, text: items.length ? "Voicememo Extract (" + items.length + ")" : "Voicememo Extract" });
      }
    };
  }
};

export default withChoreography(bundle);
