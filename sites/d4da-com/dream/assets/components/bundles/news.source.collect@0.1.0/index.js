import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import rankedList from "../../primitives/data.ranked-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.articles)) return value.articles;
  }
  return [];
}

function articleHint(raw) {
  const source = raw?.source ? String(raw.source) : raw?.host ? String(raw.host) : "";
  const ts = raw?.publishedAt ? String(raw.publishedAt) : raw?.timestamp ? String(raw.timestamp) : "";
  return [source, ts].filter(Boolean).join(" \u00b7 ");
}

function normalizeArticle(raw) {
  const title = String(raw?.title ?? raw?.headline ?? raw?.label ?? raw?.id ?? "untitled");
  const id = raw?.id ? String(raw.id) : (raw?.url ? String(raw.url) : title);
  return { id, label: title, hint: articleHint(raw) };
}

function readSourceStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const readReq = reqs.find((r) => r?.type === "Store.Read" || r?.type === "Net.Fetch") || null;
  if (!readReq) {
    if (count > 0) return { state: "ok", text: count + " articles loaded" };
    return { state: "neutral", text: "no source request" };
  }
  const out = readReq?.effectId ? ctx?.outcomesByEffectId?.get?.(readReq.effectId) : null;
  if (!out) return { state: "pending", text: "fetching feed" };
  if (out?.ok === false) return { state: "err", text: "feed error" };
  return { state: "ok", text: count + " articles loaded" };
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
    return {
      items: node?.params?.items ?? inputs?.items ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Feed" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = rankedList.mount(listSlot, {
      items: [],
      showScore: false,
      emptyMessage: "waiting for feed"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "fetching feed" });

    return {
      async update({ node, outputs, ctx }) {
        const articles = asArray(outputs?.items).map(normalizeArticle);
        titleHandle.update({
          level: 3,
          text: articles.length ? "Feed (" + articles.length + " articles)" : "Feed"
        });
        listHandle.update({
          items: articles.slice(0, 8),
          showScore: false,
          emptyMessage: "no articles collected yet"
        });
        statusHandle.update(readSourceStatus(node, ctx, articles.length));
      }
    };
  }
};

export default withChoreography(bundle);
