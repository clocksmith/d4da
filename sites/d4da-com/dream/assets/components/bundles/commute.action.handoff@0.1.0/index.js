import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import routeMap from "../../primitives/place.route-map.js";
import etaPill from "../../primitives/time.eta-pill.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function getArtifact(outputs) {
  const a = outputs?.artifact;
  if (a == null) return null;
  if (typeof a === "object") return a;
  return { value: a };
}

function legsFromArtifact(artifact) {
  if (!artifact || typeof artifact !== "object") return [];
  if (Array.isArray(artifact.legs)) return artifact.legs;
  if (artifact.from || artifact.to) {
    return [{
      from: String(artifact.from || "—"),
      to: String(artifact.to || "—"),
      mode: artifact.mode || "unknown",
      minutes: Number(artifact.tripMinutes ?? artifact.minutes),
      distanceMeters: Number(artifact.distanceMeters)
    }];
  }
  return [];
}

function primaryFields(artifact) {
  if (!artifact || typeof artifact !== "object") return [];
  const out = [];
  if (artifact.id) out.push({ label: "artifact id", value: String(artifact.id) });
  if (artifact.target) out.push({ label: "target", value: String(artifact.target) });
  if (artifact.channel) out.push({ label: "channel", value: String(artifact.channel) });
  if (artifact.mode) out.push({ label: "mode", value: String(artifact.mode) });
  if (artifact.tripMinutes != null) out.push({ label: "trip", value: String(artifact.tripMinutes) + " min" });
  if (artifact.note) out.push({ label: "note", value: String(artifact.note) });
  if (artifact.createdAt) out.push({ label: "created", value: String(artifact.createdAt) });
  return out.slice(0, 6);
}

function readDispatchStatus(node, ctx, hasArtifact) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  if (!reqs.length) {
    return hasArtifact
      ? { state: "neutral", text: "ready to dispatch" }
      : { state: "pending", text: "preparing artifact" };
  }
  let resolved = 0;
  let failed = 0;
  for (const req of reqs) {
    const out = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
    if (!out) continue;
    if (out?.ok === false) failed += 1;
    else resolved += 1;
  }
  if (failed > 0) return { state: "err", text: "dispatch failed (" + failed + "/" + reqs.length + ")" };
  if (resolved >= reqs.length) return { state: "ok", text: "dispatch complete (" + resolved + "/" + reqs.length + ")" };
  return { state: "pending", text: "dispatch progress (" + resolved + "/" + reqs.length + ")" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "action.handoff";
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
      artifact: node?.params?.artifact ?? inputs?.artifact ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const titleSlot = doc.createElement("div");
    panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Handoff" });

    const mapSlot = doc.createElement("div");
    panel.appendChild(mapSlot);
    const mapHandle = routeMap.mount(mapSlot, { legs: [] });

    const etaSlot = doc.createElement("div");
    panel.appendChild(etaSlot);
    const etaHandle = etaPill.mount(etaSlot, { label: "arrive" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no artifact fields"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "preparing artifact" });

    return {
      async update({ node, outputs, ctx }) {
        const artifact = getArtifact(outputs);
        const legs = legsFromArtifact(artifact);
        const fields = primaryFields(artifact);
        const arrival = artifact?.arriveIso || artifact?.etaIso || null;
        const tripMin = Number(artifact?.tripMinutes);

        titleHandle.update({
          level: 3,
          text: artifact ? "Handoff" : "Handoff (preparing)"
        });
        mapHandle.update({
          legs,
          totalMinutes: Number.isFinite(tripMin) ? tripMin : undefined
        });
        etaHandle.update({
          etaIso: arrival || undefined,
          minutesAway: arrival ? undefined : (Number.isFinite(tripMin) ? tripMin : undefined),
          label: "arrive",
          tone: artifact ? "default" : "muted"
        });
        listHandle.update({
          entries: fields,
          emptyMessage: artifact ? "artifact has no primary fields" : "artifact pending"
        });
        statusHandle.update(readDispatchStatus(node, ctx, !!artifact));
      }
    };
  }
};

export default withChoreography(bundle);
