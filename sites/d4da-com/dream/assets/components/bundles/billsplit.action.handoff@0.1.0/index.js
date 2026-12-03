import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import totalsBlock from "../../primitives/commerce.totals-block.js";
import splitBar from "../../primitives/commerce.split-bar.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function getArtifact(outputs) {
  const a = outputs?.artifact;
  if (a == null) return null;
  if (typeof a === "object") return a;
  return { value: a };
}

function artifactTotals(artifact) {
  const t = artifact?.totals && typeof artifact.totals === "object" ? artifact.totals : {};
  return {
    subtotal: Number(t?.subtotal),
    tax: Number(t?.tax),
    tip: Number(t?.tip),
    total: Number(t?.total ?? t?.totalAmount ?? artifact?.total ?? artifact?.totalAmount ?? 0),
    currency: String(t?.currency || artifact?.currency || "USD")
  };
}

function artifactShares(artifact) {
  const list = Array.isArray(artifact?.splits) ? artifact.splits
    : Array.isArray(artifact?.shares) ? artifact.shares
    : [];
  return list.map((s) => ({
    payer: String(s?.payer || s?.name || s?.payee || s?.toName || s?.id || "?"),
    amount: Number(s?.amount ?? s?.share ?? s?.total ?? 0),
    color: s?.color
  })).filter((s) => Number.isFinite(s.amount));
}

function primaryFields(artifact) {
  if (!artifact || typeof artifact !== "object") return [];
  const out = [];
  if (artifact.id) out.push({ label: "artifact id", value: String(artifact.id) });
  if (artifact.target) out.push({ label: "target", value: String(artifact.target) });
  if (artifact.channel) out.push({ label: "channel", value: String(artifact.channel) });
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
      artifact: node?.params?.artifact ?? inputs?.artifact ?? inputs?.plan ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Action" });

    const totalsSlot = doc.createElement("div");
    panel.appendChild(totalsSlot);
    const totalsHandle = totalsBlock.mount(totalsSlot, { total: 0, currency: "USD" });

    const splitSlot = doc.createElement("div");
    panel.appendChild(splitSlot);
    const splitHandle = splitBar.mount(splitSlot, { shares: [], currency: "USD" });

    const fieldsSlot = doc.createElement("div");
    panel.appendChild(fieldsSlot);
    const fieldsHandle = keyValueList.mount(fieldsSlot, { entries: [], emptyMessage: "no artifact fields" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "preparing artifact" });

    return {
      async update({ node, outputs, ctx }) {
        const artifact = getArtifact(outputs);
        const totals = artifactTotals(artifact || {});
        const shares = artifactShares(artifact || {});

        titleHandle.update({
          level: 3,
          text: artifact ? "Action" : "Action (preparing)"
        });
        totalsHandle.update(totals);
        splitHandle.update({ shares, currency: totals.currency });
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
