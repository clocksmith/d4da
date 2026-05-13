import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import avatarStack from "../../primitives/social.avatar-stack.js";
import whenCaption from "../../primitives/time.when-caption.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function getArtifact(outputs) {
  const a = outputs?.artifact;
  if (a == null) return null;
  if (typeof a === "object") return a;
  return { value: a };
}

function attendees(artifact) {
  if (!artifact) return [];
  if (Array.isArray(artifact.attendees)) return artifact.attendees;
  if (Array.isArray(artifact.invitees)) return artifact.invitees;
  if (Array.isArray(artifact.guests)) return artifact.guests;
  return [];
}

function primaryFields(artifact) {
  if (!artifact || typeof artifact !== "object") return [];
  const out = [];
  if (artifact.id) out.push({ label: "artifact id", value: String(artifact.id) });
  if (artifact.target) out.push({ label: "target", value: String(artifact.target) });
  if (artifact.channel) out.push({ label: "channel", value: String(artifact.channel) });
  if (artifact.title) out.push({ label: "event", value: String(artifact.title) });
  if (artifact.location) out.push({ label: "where", value: String(artifact.location) });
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

function makeRow(doc, justify) {
  const row = doc.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.justifyContent = justify || "space-between";
  row.style.gap = tokens.space[6] + "px";
  return row;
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

    const header = makeRow(doc, "space-between");
    panel.appendChild(header);

    const titleSlot = doc.createElement("div");
    header.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Action" });

    const stackSlot = doc.createElement("div");
    header.appendChild(stackSlot);
    const stackHandle = avatarStack.mount(stackSlot, { people: [], max: 5, size: 26 });

    const whenSlot = doc.createElement("div");
    panel.appendChild(whenSlot);
    const whenHandle = whenCaption.mount(whenSlot, { iso: "", mode: "auto" });

    const fieldsSlot = doc.createElement("div");
    panel.appendChild(fieldsSlot);
    const fieldsHandle = keyValueList.mount(fieldsSlot, { entries: [], emptyMessage: "no artifact fields" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "preparing artifact" });

    return {
      async update({ node, outputs, ctx }) {
        const artifact = getArtifact(outputs);
        const people = attendees(artifact);
        const whenIso = artifact?.whenIso || artifact?.when || artifact?.startsAt || "";
        const nowIso = node?.params?.nowIso;

        titleHandle.update({
          level: 3,
          text: artifact ? "Action" : "Action (preparing)"
        });
        stackHandle.update({ people, max: 5, size: 26 });
        whenHandle.update({ iso: whenIso, nowIso, mode: "auto" });
        fieldsHandle.update({
          entries: primaryFields(artifact),
          emptyMessage: artifact ? "artifact has no primary fields" : "artifact pending"
        });
        statusHandle.update(readDispatchStatus(node, ctx, !!artifact));
      }
    };
  }
};

export default withChoreography(bundle);
