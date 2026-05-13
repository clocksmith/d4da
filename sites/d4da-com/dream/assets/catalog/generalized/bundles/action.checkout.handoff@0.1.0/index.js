import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  return [];
}

function firstString(values) {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

function firstNumber(values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizePriceCents(raw) {
  const numberValue = firstNumber([raw?.amountCents, raw?.priceCents, raw?.cents, raw]);
  if (numberValue == null) return null;
  if (numberValue > 0 && numberValue < 100) return Math.round(numberValue * 100);
  return Math.round(numberValue);
}

function normalizeCandidate(entry, idx) {
  const item = entry && typeof entry === "object" ? entry : {};
  const id = firstString([item.itemId, item.id, item.sku, `item-${idx + 1}`]) || `item-${idx + 1}`;
  const title = firstString([item.title, item.name, item.label, item.productName, item.itemName]) || `Option ${idx + 1}`;
  const merchant = firstString([item.merchant, item.vendor, item.store, item.provider]);
  const score = firstNumber([item.score, item.rankScore, item.similarity]);
  const quantity = Math.max(1, Math.floor(firstNumber([item.quantity, item.qty]) || 1));
  const priceCents = normalizePriceCents(item.price);
  const unitPriceCents = normalizePriceCents(item.unitPrice) ?? priceCents;
  return {
    id,
    title,
    merchant,
    score,
    quantity,
    unitPriceCents
  };
}

function extractRankedCandidates(node, inputs) {
  const ranked =
    node?.params?.ranked ??
    inputs?.ranked ??
    inputs?.items ??
    null;
  if (Array.isArray(ranked)) return ranked;
  if (ranked && typeof ranked === "object") {
    if (Array.isArray(ranked.items)) return ranked.items;
    if (Array.isArray(ranked.candidates)) return ranked.candidates;
    if (Array.isArray(ranked.ranked)) return ranked.ranked;
    if (Array.isArray(ranked.options)) return ranked.options;
  }
  return [];
}

function buildCheckoutDraft(node, inputs) {
  const candidates = extractRankedCandidates(node, inputs)
    .map((entry, idx) => normalizeCandidate(entry, idx));
  const selected = candidates.slice(0, 3);
  const hasKnownPrices = selected.every((item) => Number.isFinite(item.unitPriceCents));
  const subtotalCents = hasKnownPrices
    ? selected.reduce((sum, item) => sum + (item.unitPriceCents * item.quantity), 0)
    : null;
  return {
    schemaVersion: 0,
    sourceModelType: "checkout-handoff",
    items: selected,
    summary: {
      candidateCount: candidates.length,
      selectedCount: selected.length,
      subtotalCents
    }
  };
}

function formatCents(cents) {
  if (!Number.isFinite(cents)) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    const explicit = node?.params?.checkout ?? inputs?.checkout ?? null;
    if (explicit != null) {
      return { checkout: explicit };
    }
    return {
      checkout: buildCheckoutDraft(node, inputs)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Checkout handoff"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const heading = el("div");
    heading.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(heading);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const items = el("div");
    items.style.display = "grid";
    items.style.gap = "6px";
    card.appendChild(items);

    const status = el("div");
    status.style.display = "grid";
    status.style.gap = "6px";
    card.appendChild(status);

    const handoffRow = el("div", "ui-row");
    handoffRow.appendChild(el("span", "ui-row-title", "Handoff"));
    const handoffMeta = el("span", "ui-row-meta", "pending");
    handoffRow.appendChild(handoffMeta);
    status.appendChild(handoffRow);

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const handoffReq = reqs.find((r) => r?.type === "Share.Handoff") || null;
        const handoffOutcome = handoffReq?.effectId ? ctx?.outcomesByEffectId?.get?.(handoffReq.effectId) : null;
        const checkout = outputs?.checkout && typeof outputs.checkout === "object" ? outputs.checkout : null;
        const checkoutItems = asArray(checkout?.items);
        const summary = checkout?.summary && typeof checkout.summary === "object" ? checkout.summary : {};

        heading.textContent = checkoutItems.length ? "Checkout draft ready" : "Checkout draft pending";
        subtitle.textContent = checkoutItems.length
          ? `${checkoutItems.length} items selected · subtotal ${formatCents(summary.subtotalCents)}`
          : "Waiting for ranked candidates from upstream";

        clearEl(items);
        if (!checkoutItems.length) {
          items.appendChild(el("div", "ui-row-meta", "no ranked items available"));
        } else {
          for (const item of checkoutItems) {
            const row = el("div", "ui-row");
            row.appendChild(el("span", "ui-row-title", `${item.title} ×${item.quantity || 1}`));
            const metaParts = [];
            if (item.merchant) metaParts.push(item.merchant);
            if (Number.isFinite(item.unitPriceCents)) metaParts.push(formatCents(item.unitPriceCents));
            if (Number.isFinite(item.score)) metaParts.push(`score ${item.score.toFixed(3)}`);
            row.appendChild(el("span", "ui-row-meta", metaParts.join(" · ") || "—"));
            items.appendChild(row);
          }
        }

        if (!handoffReq) handoffMeta.textContent = "not requested";
        else if (!handoffOutcome) handoffMeta.textContent = "requested";
        else handoffMeta.textContent = handoffOutcome.ok === false ? "failed" : "sent";
      }
    };
  }
};

export default withChoreography(bundle);
