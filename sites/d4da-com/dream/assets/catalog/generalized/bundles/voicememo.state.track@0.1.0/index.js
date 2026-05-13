import { withChoreography } from "../_shared/choreography.js";
import heading from "../../primitives/text.heading.js";
import statusRow from "../../primitives/feedback.status-row.js";
import metricCard from "../../primitives/data.metric-card.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function stateFromNode(node) {
  const state = node?.params?.state;
  if (!state || typeof state !== "object") return null;
  return state;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      state: node?.params?.state ?? inputs?.state ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo State" });

    const metricSlot = doc.createElement("div");
    root.appendChild(metricSlot);
    const metricHandle = metricCard.mount(metricSlot, {
      label: "memo",
      value: "—",
      caption: "no committed state yet"
    });

    const writeSlot = doc.createElement("div");
    root.appendChild(writeSlot);
    const writeHandle = statusRow.mount(writeSlot, { status: "neutral", label: "Store.Write", value: "pending" });

    return {
      async update({ node, ctx }) {
        const state = stateFromNode(node);

        const writeReq = findEffect(node, "Store.Write");
        const writeOut = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;
        if (!writeOut) writeHandle.update({ status: "neutral", label: "Store.Write", value: "pending" });
        else if (writeOut?.ok === false) writeHandle.update({ status: "error", label: "Store.Write", value: "failed" });
        else writeHandle.update({ status: "success", label: "Store.Write", value: "state persisted" });

        if (!state) {
          metricHandle.update({ label: "memo", value: "—", caption: "no committed state yet" });
          titleHandle.update({ level: 3, text: "Voicememo State" });
          return;
        }
        const memoId = String(state?.memoId || state?.planId || "memo");
        const version = Number.isFinite(Number(state?.version)) ? Number(state.version) : 0;
        metricHandle.update({
          label: "memo",
          value: memoId,
          unit: "v" + version,
          caption: state?.status ? String(state.status) : "tracked"
        });
        titleHandle.update({
          level: 3,
          text: "Voicememo State " + memoId
        });
      }
    };
  }
};

export default withChoreography(bundle);
