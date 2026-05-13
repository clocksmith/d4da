import { withChoreography } from "../_shared/choreography.js";
import statusRow from "../../primitives/feedback.status-row.js";
import heading from "../../primitives/text.heading.js";
import metricCard from "../../primitives/data.metric-card.js";
import chip from "../../primitives/display.chip.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";

function findEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function captureSummary(outcomeEntry) {
  if (!outcomeEntry) return { status: "neutral", label: "Capture.Audio", value: "ready to record" };
  if (outcomeEntry?.ok === false) return { status: "error", label: "Capture.Audio", value: "capture failed" };
  const o = outcomeEntry?.outcome || {};
  const seconds = Number(o?.durationMs);
  const bytes = Number(o?.bytes);
  const parts = [];
  if (Number.isFinite(seconds) && seconds > 0) parts.push((seconds / 1000).toFixed(1) + "s");
  if (Number.isFinite(bytes) && bytes > 0) parts.push(Math.round(bytes / 1024) + " KB");
  return { status: "success", label: "Capture.Audio", value: parts.length ? "audio recorded " + parts.join(" / ") : "audio recorded" };
}

function storeSummary(outcomeEntry, label) {
  if (!outcomeEntry) return { status: "neutral", label, value: "pending" };
  if (outcomeEntry?.ok === false) return { status: "error", label, value: "failed" };
  return { status: "success", label, value: "ok" };
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      items: node?.params?.items ?? inputs?.items ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;

    const titleSlot = doc.createElement("div");
    root.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Voicememo Source Collect" });

    const metricSlot = doc.createElement("div");
    root.appendChild(metricSlot);
    const metricHandle = metricCard.mount(metricSlot, {
      label: "audio",
      value: "0 KB",
      caption: "captured this turn"
    });

    const chipSlot = doc.createElement("span");
    chipSlot.style.display = "inline-block";
    chipSlot.style.marginTop = "4px";
    root.appendChild(chipSlot);
    const chipHandle = chip.mount(chipSlot, { label: "ready", color: "#e0e0e0", textColor: "#333" });

    const captureSlot = doc.createElement("div");
    root.appendChild(captureSlot);
    const captureHandle = statusRow.mount(captureSlot, { status: "neutral", label: "Capture.Audio", value: "pending" });

    const writeSlot = doc.createElement("div");
    root.appendChild(writeSlot);
    const writeHandle = statusRow.mount(writeSlot, { status: "neutral", label: "Store.Write", value: "pending" });

    const readSlot = doc.createElement("div");
    root.appendChild(readSlot);
    const readHandle = statusRow.mount(readSlot, { status: "neutral", label: "Store.Read", value: "pending" });

    const sensorPanel = attachSensorPanel(doc, root);

    return {
      async update({ node, ctx }) {
        sensorPanel.update(node, ctx);
        const captureReq = findEffect(node, "Capture.Audio");
        const writeReq = findEffect(node, "Store.Write");
        const readReq = findEffect(node, "Store.Read");

        const captureOutcome = captureReq?.effectId ? ctx?.outcomesByEffectId?.get?.(captureReq.effectId) : null;
        const writeOutcome = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;
        const readOutcome = readReq?.effectId ? ctx?.outcomesByEffectId?.get?.(readReq.effectId) : null;

        const cap = captureSummary(captureOutcome);
        captureHandle.update(cap);
        writeHandle.update(storeSummary(writeOutcome, "Store.Write"));
        readHandle.update(storeSummary(readOutcome, "Store.Read"));

        const o = captureOutcome?.outcome || {};
        const bytes = Number(o?.bytes) || 0;
        const seconds = Number(o?.durationMs) || 0;
        metricHandle.update({
          label: "audio",
          value: bytes ? Math.round(bytes / 1024) + " KB" : "0 KB",
          unit: bytes ? "captured" : "",
          caption: seconds ? (seconds / 1000).toFixed(1) + "s of memo" : "ready to capture"
        });

        chipHandle.update({
          label: cap.value,
          color: cap.status === "success" ? "#c8e6c9" : (cap.status === "error" ? "#ffcdd2" : "#e0e0e0"),
          textColor: "#333"
        });

        titleHandle.update({
          level: 3,
          text: cap.status === "success" ? "Voicememo captured" : "Voicememo Source Collect"
        });
      }
    };
  }
};

export default withChoreography(bundle);
