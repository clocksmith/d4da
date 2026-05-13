import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import bullets from "../../primitives/data.bullets.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function getArtifact(outputs) {
  const a = outputs?.artifact;
  if (a == null) return null;
  if (typeof a === "object") return a;
  return { value: a };
}

function digestBullets(artifact) {
  if (!artifact) return [];
  const raw = Array.isArray(artifact.digest) ? artifact.digest
    : Array.isArray(artifact.bullets) ? artifact.bullets
    : Array.isArray(artifact.items) ? artifact.items
    : Array.isArray(artifact.entries) ? artifact.entries
    : [];
  const out = [];
  for (const r of raw) {
    if (r == null) continue;
    if (typeof r === "string") { out.push({ text: r, kind: "insight" }); continue; }
    if (typeof r !== "object") continue;
    const text = String(r.text ?? r.title ?? r.headline ?? r.label ?? "").trim();
    if (!text) continue;
    const hint = r.source ? String(r.source) : (r.hint != null ? String(r.hint) : "");
    out.push({ text, kind: r.kind || "insight", hint });
  }
  return out.slice(0, 8);
}

function metaEntries(artifact) {
  if (!artifact) return [];
  const out = [];
  if (artifact.id) out.push({ label: "artifact id", value: String(artifact.id) });
  if (artifact.target) out.push({ label: "target", value: String(artifact.target) });
  if (artifact.channel) out.push({ label: "channel", value: String(artifact.channel) });
  if (artifact.recipient) out.push({ label: "recipient", value: String(artifact.recipient) });
  if (artifact.url) out.push({ label: "url", value: String(artifact.url) });
  if (artifact.deliveredAt) out.push({ label: "delivered", value: String(artifact.deliveredAt) });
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

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Handoff" });

    const digestSlot = doc.createElement("div");
    panel.appendChild(digestSlot);
    const digestHandle = bullets.mount(digestSlot, {
      items: [],
      emptyMessage: "no final digest"
    });

    const metaSlot = doc.createElement("div");
    panel.appendChild(metaSlot);
    const metaHandle = keyValueList.mount(metaSlot, {
      entries: [],
      emptyMessage: "no artifact metadata"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "preparing artifact" });

    return {
      async update({ node, outputs, ctx }) {
        const artifact = getArtifact(outputs);
        const items = digestBullets(artifact);
        const meta = metaEntries(artifact);

        titleHandle.update({
          level: 3,
          text: artifact ? "Handoff (" + items.length + " items)" : "Handoff (preparing)"
        });
        digestHandle.update({
          items,
          emptyMessage: artifact ? "artifact has no digest items" : "no final digest yet"
        });
        metaHandle.update({
          entries: meta,
          emptyMessage: artifact ? "artifact has no recognized fields" : "no artifact metadata"
        });
        statusHandle.update(readDispatchStatus(node, ctx, !!artifact));
      }
    };
  }
};

export default withChoreography(bundle);
