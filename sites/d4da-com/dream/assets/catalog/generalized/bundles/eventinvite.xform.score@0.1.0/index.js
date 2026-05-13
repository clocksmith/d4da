import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import memberRow from "../../primitives/social.member-row.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asRanked(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.ranked)) return value.ranked;
    if (Array.isArray(value.candidates)) return value.candidates;
  }
  return [];
}

function entryName(entry) {
  return String(entry?.name ?? entry?.id ?? entry?.guest ?? entry?.invitee ?? "candidate");
}

function entryScore(entry) {
  const n = Number(entry?.score);
  return Number.isFinite(n) ? n : null;
}

function scoreToTone(score) {
  if (score == null) return "default";
  if (score >= 0.66) return "positive";
  if (score >= 0.33) return "info";
  return "warning";
}

function readScoreStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (count > 0) return { state: "ok", text: count + " candidates ranked" };
    return { state: "neutral", text: "awaiting score request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "scoring candidates" };
  if (out?.ok === false) return { state: "err", text: "score failed" };
  return { state: "ok", text: count + " candidates ranked" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "xform.score";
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
      ranked: node?.params?.ranked ?? inputs?.ranked ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Score" });

    const rowsSlot = doc.createElement("div");
    rowsSlot.style.display = "flex";
    rowsSlot.style.flexDirection = "column";
    rowsSlot.style.gap = tokens.space[2] + "px";
    panel.appendChild(rowsSlot);

    const fallbackSlot = doc.createElement("div");
    panel.appendChild(fallbackSlot);
    const fallbackHandle = keyValueList.mount(fallbackSlot, {
      entries: [],
      emptyMessage: "no ranked candidates yet"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "scoring candidates" });

    let memberHandles = [];

    return {
      async update({ node, outputs, ctx }) {
        const ranked = asRanked(outputs?.ranked).slice(0, 6);

        for (const h of memberHandles) {
          try { h.destroy(); } catch (_) { /* noop */ }
        }
        memberHandles = [];
        while (rowsSlot.firstChild) rowsSlot.removeChild(rowsSlot.firstChild);

        for (const entry of ranked) {
          const slot = doc.createElement("div");
          rowsSlot.appendChild(slot);
          const score = entryScore(entry);
          const tone = scoreToTone(score);
          const handle = memberRow.mount(slot, {
            name: entryName(entry),
            role: entry?.role ? String(entry.role) : (score == null ? "candidate" : "score " + score.toFixed(2)),
            badge: score == null ? undefined : { text: score.toFixed(2), tone }
          });
          memberHandles.push(handle);
        }

        fallbackHandle.update({
          entries: [],
          emptyMessage: ranked.length ? "" : "no ranked candidates yet"
        });

        titleHandle.update({
          level: 3,
          text: ranked.length ? "Score (" + ranked.length + " candidates)" : "Score"
        });
        statusHandle.update(readScoreStatus(node, ctx, ranked.length));
      }
    };
  }
};

export default withChoreography(bundle);
