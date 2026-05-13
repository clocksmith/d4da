export const RESOURCE_ID = "google.gmail.messages.get.v0";

function headerMap(payload) {
  const out = new Map();
  const headers = Array.isArray(payload?.headers) ? payload.headers : [];
  for (const h of headers) {
    const key = String(h?.name || "").toLowerCase();
    if (!key) continue;
    out.set(key, String(h?.value || ""));
  }
  return out;
}

export function buildRequest({ query } = {}) {
  const q = query && typeof query === "object" ? query : {};
  const messageId = String(q.messageId || "").trim();
  if (!messageId) {
    throw new Error(`${RESOURCE_ID}: query.messageId required`);
  }
  const params = new URLSearchParams();
  params.set("format", q.format ? String(q.format) : "metadata");
  const requestedHeaders = Array.isArray(q.metadataHeaders)
    ? q.metadataHeaders.map((x) => String(x || "").trim()).filter(Boolean)
    : ["From", "To", "Subject", "Date"];
  for (const h of requestedHeaders) params.append("metadataHeaders", h);

  return {
    method: "GET",
    path: `/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}`,
    params,
    meta: { messageId }
  };
}

export function normalizeResponse({ json }) {
  const headers = headerMap(json?.payload);
  return {
    ok: true,
    resource: RESOURCE_ID,
    message: {
      messageId: String(json?.id || ""),
      threadId: String(json?.threadId || ""),
      from: headers.get("from") || null,
      to: headers.get("to") || null,
      subject: headers.get("subject") || null,
      date: headers.get("date") || null,
      snippet: json?.snippet ? String(json.snippet) : ""
    }
  };
}
