export const RESOURCE_ID = "google.tasks.tasklists.list.v0";

function toIsoOrNull(value) {
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function buildRequest({ query } = {}) {
  const q = query && typeof query === "object" ? query : {};
  const params = new URLSearchParams();
  if (q.maxResults != null) params.set("maxResults", String(q.maxResults));
  if (q.pageToken) params.set("pageToken", String(q.pageToken));
  return {
    method: "GET",
    path: "/tasks/v1/users/@me/lists",
    params,
    meta: {}
  };
}

export function normalizeResponse({ json }) {
  const rows = Array.isArray(json?.items) ? json.items : [];
  return {
    ok: true,
    resource: RESOURCE_ID,
    items: rows.map((row) => ({
      tasklistId: String(row?.id || ""),
      title: String(row?.title || ""),
      updatedAt: toIsoOrNull(row?.updated)
    })),
    nextPageToken: json?.nextPageToken ? String(json.nextPageToken) : null
  };
}
