// Canonical KV namespaces for this repo (locked list).
//
// Namespace is the policy boundary for Store.Read/Store.Write. Journeys should
// be conservative: allowlist only what they need.
//
// Adding a new namespace requires updating:
// - docs/dream/how-it-works.md (storage policy and namespace usage)
// - this file
// - any relevant policies (allowlists.storageNamespaces)

export const CANONICAL_KV_NAMESPACES = Object.freeze({
  creative: { purpose: "Creative journey drafts + exports." },
  data: { purpose: "User-imported datasets + saved views." },
  exports: { purpose: "Outbound export artifacts (Share.Handoff/download sources)." },
  feed: { purpose: "Feed digests + derived artifacts (non-pack)." },
  friday: { purpose: "Friday-night planning state." },
  group: { purpose: "Group planning polls + booking drafts." },
  imports: { purpose: "Inbound staged artifacts prior to import/install." },
  packs: { purpose: "Installed offline pack manifests." },
  thread: { purpose: "Thread summaries + decision ledgers." },
  travel: { purpose: "Travel itinerary planning state." },
  chat: { purpose: "Live chat thread state (channels, unread counts, last-seen)." },
  monitor: { purpose: "Monitor state (alert windows, breach counts, last alert)." },
  livefeed: { purpose: "Live feed cursor + pin set + last-seen ids." }
});

export const CANONICAL_KV_NAMESPACE_IDS = Object.freeze(Object.keys(CANONICAL_KV_NAMESPACES).sort());
