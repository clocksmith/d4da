export const RESOURCE_ID = "google.gmail.messages.list.v0";

export function buildRequest({ query } = {}) {
  const q = query && typeof query === "object" ? query : {};
  const params = new URLSearchParams();
  if (q.q) params.set("q", String(q.q));
  if (Array.isArray(q.labelIds)) {
    for (const label of q.labelIds) {
      const v = String(label || "").trim();
      if (v) params.append("labelIds", v);
    }
  }
  if (q.maxResults != null) params.set("maxResults", String(q.maxResults));
  if (q.pageToken) params.set("pageToken", String(q.pageToken));
  return {
    method: "GET",
    path: "/gmail/v1/users/me/messages",
    params,
    meta: {}
  };
}

export function normalizeResponse({ json }) {
  const rows = Array.isArray(json?.messages) ? json.messages : [];
  return {
    ok: true,
    resource: RESOURCE_ID,
    items: rows.map((row) => ({
      messageId: String(row?.id || ""),
      threadId: String(row?.threadId || "")
    })),
    nextPageToken: json?.nextPageToken ? String(json.nextPageToken) : null,
    resultSizeEstimate: Number.isFinite(json?.resultSizeEstimate)
      ? Number(json.resultSizeEstimate)
      : null
  };
}
