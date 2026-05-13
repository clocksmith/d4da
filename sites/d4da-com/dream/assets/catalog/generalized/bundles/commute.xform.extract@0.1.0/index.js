import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import distance from "../../primitives/place.distance.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asSignals(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function summarize(signals) {
  if (!signals || typeof signals !== "object") return [];
  const out = [];
  if (signals.from) out.push({ label: "from", value: String(signals.from) });
  if (signals.to) out.push({ label: "to", value: String(signals.to) });
  if (signals.mode) out.push({ label: "mode", value: String(signals.mode) });
  if (signals.tripMinutes != null) out.push({ label: "trip", value: String(signals.tripMinutes) + " min" });
  if (signals.distanceMeters != null) out.push({ label: "distance m", value: String(Math.round(Number(signals.distanceMeters))) });
  if (signals.transfers != null) out.push({ label: "transfers", value: String(signals.transfers) });
  if (signals.fare != null) out.push({ label: "fare", value: String(signals.fare) });
  if (signals.crowding) out.push({ label: "crowding", value: String(signals.crowding) });
  return out.slice(0, 8);
}

function readExtractStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    return count > 0
      ? { state: "neutral", text: count + " signals visible" }
      : { state: "pending", text: "awaiting extract compute" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "extracting signals" };
  if (out?.ok === false) return { state: "err", text: "extract failed" };
  return count > 0
    ? { state: "ok", text: count + " signals extracted" }
    : { state: "warn", text: "extract returned 0 signals" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "xform.extract";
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
      signals: node?.params?.signals ?? inputs?.signals ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const titleSlot = doc.createElement("div");
    panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Extract" });

    const distSlot = doc.createElement("div");
    panel.appendChild(distSlot);
    const distHandle = distance.mount(distSlot, { unit: "auto", label: "trip" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no signals extracted"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "extracting signals" });

    return {
      async update({ node, outputs, ctx }) {
        const signals = asSignals(outputs?.signals);
        const entries = summarize(signals);
        const count = entries.length;

        titleHandle.update({
          level: 3,
          text: signals ? "Extract (" + count + " fields)" : "Extract"
        });
        distHandle.update({
          meters: Number(signals?.distanceMeters),
          etaMin: Number(signals?.tripMinutes),
          mode: signals?.mode || "unknown",
          label: "trip"
        });
        listHandle.update({
          entries,
          emptyMessage: signals ? "signals object has no recognized fields" : "no signals extracted"
        });
        statusHandle.update(readExtractStatus(node, ctx, count));
      }
    };
  }
};

export default withChoreography(bundle);
