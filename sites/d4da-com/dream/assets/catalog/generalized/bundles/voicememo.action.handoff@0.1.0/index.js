import { withChoreography } from "../_shared/choreography.js";
import heading from "../../primitives/text.heading.js";
import statusRow from "../../primitives/feedback.status-row.js";
import chip from "../../primitives/display.chip.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function artifactFromNode(node) {
  const artifact = node?.params?.artifact;
  if (!artifact || typeof artifact !== "object") return null;
  return artifact;
}

function summarize(outcome, label) {
  if (!outcome) return { status: "neutral", label, value: "pending" };
  if (outcome?.ok === false) return { status: "error", label, value: "failed" };
  return { status: "success", label, value: "ok" };
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      artifact: node?.params?.artifact ?? inputs?.artifact ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo Handoff" });

    const chipSlot = doc.createElement("span");
    chipSlot.style.display = "inline-block";
    chipSlot.style.marginTop = "4px";
    root.appendChild(chipSlot);
    const targetChipHandle = chip.mount(chipSlot, { label: "no target", color: "#e0e0e0", textColor: "#333" });

    const handoffSlot = doc.createElement("div");
    root.appendChild(handoffSlot);
    const handoffHandle = statusRow.mount(handoffSlot, { status: "neutral", label: "Share.Handoff", value: "pending" });

    const notifySlot = doc.createElement("div");
    root.appendChild(notifySlot);
    const notifyHandle = statusRow.mount(notifySlot, { status: "neutral", label: "Notify", value: "pending" });

    const writeSlot = doc.createElement("div");
    root.appendChild(writeSlot);
    const writeHandle = statusRow.mount(writeSlot, { status: "neutral", label: "Store.Write", value: "pending" });

    return {
      async update({ node, ctx }) {
        const artifact = artifactFromNode(node);

        const handoffReq = findEffect(node, "Share.Handoff");
        const notifyReq = findEffect(node, "Notify");
        const writeReq = findEffect(node, "Store.Write");
        const handoffOut = handoffReq?.effectId ? ctx?.outcomesByEffectId?.get?.(handoffReq.effectId) : null;
        const notifyOut = notifyReq?.effectId ? ctx?.outcomesByEffectId?.get?.(notifyReq.effectId) : null;
        const writeOut = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;

        handoffHandle.update(summarize(handoffOut, "Share.Handoff"));
        notifyHandle.update(summarize(notifyOut, "Notify"));
        writeHandle.update(summarize(writeOut, "Store.Write"));

        const target = artifact?.target ? String(artifact.target) : "no target";
        targetChipHandle.update({
          label: target,
          color: artifact ? "#bbdefb" : "#e0e0e0",
          textColor: "#333"
        });

        titleHandle.update({
          level: 3,
          text: artifact ? "Voicememo Handoff ready" : "Voicememo Handoff"
        });
      }
    };
  }
};

export default withChoreography(bundle);
