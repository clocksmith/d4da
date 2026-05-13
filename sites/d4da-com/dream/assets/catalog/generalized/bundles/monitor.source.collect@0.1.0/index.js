import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import rankedList from "../../primitives/data.ranked-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asMessages(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray(value.messages)) return value.messages;
  return [];
}

function normalizeMessage(raw) {
  const id = raw?.id ? String(raw.id) : (raw?.at ? String(raw.at) : `msg_${raw?.from || "?"}`);
  const author = raw?.from ? String(raw.from) : raw?.author ? String(raw.author) : "anon";
  const text = raw?.text ? String(raw.text) : "";
  const at = raw?.at ? String(raw.at) : "";
  return { id, label: `${author}: ${text.slice(0, 64)}`, hint: at };
}

function readStreamStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const streamReq = reqs.find((r) => r?.type === "Stream.Open" || r?.type === "Stream.Subscribe") || null;
  if (!streamReq) return count > 0 ? { state: "ok", text: count + " messages buffered" } : { state: "neutral", text: "no stream open" };
  const out = streamReq.effectId ? ctx?.outcomesByEffectId?.get?.(streamReq.effectId) : null;
  if (!out) return { state: "pending", text: "opening stream" };
  if (out?.ok === false) return { state: "err", text: "stream error" };
  return { state: "ok", text: count + " messages buffered" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "source.collect";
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
    return { messages: node?.params?.messages ?? inputs?.messages ?? null };
  },
  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);
    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Chat" });
    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = rankedList.mount(listSlot, { items: [], showScore: false, emptyMessage: "no messages yet" });
    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "opening stream" });
    return {
      async update({ node, outputs, ctx }) {
        const items = asMessages(outputs?.messages).map(normalizeMessage);
        titleHandle.update({ level: 3, text: items.length ? `Chat (${items.length})` : "Chat" });
        listHandle.update({ items: items.slice(-12), showScore: false, emptyMessage: "no messages yet" });
        statusHandle.update(readStreamStatus(node, ctx, items.length));
      }
    };
  }
};

export default withChoreography(bundle);
