export const RESOURCE_ID = "google.tasks.tasks.list.v0";

function toIsoOrNull(value) {
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function buildRequest({ query } = {}) {
  const q = query && typeof query === "object" ? query : {};
  const tasklistId = String(q.tasklistId || "").trim();
  if (!tasklistId) {
    throw new Error(`${RESOURCE_ID}: query.tasklistId required`);
  }

  const params = new URLSearchParams();
  if (q.showCompleted != null) params.set("showCompleted", String(!!q.showCompleted));
  if (q.showHidden != null) params.set("showHidden", String(!!q.showHidden));
  if (q.dueMin) params.set("dueMin", String(q.dueMin));
  if (q.dueMax) params.set("dueMax", String(q.dueMax));
  if (q.maxResults != null) params.set("maxResults", String(q.maxResults));
  if (q.pageToken) params.set("pageToken", String(q.pageToken));

  return {
    method: "GET",
    path: `/tasks/v1/lists/${encodeURIComponent(tasklistId)}/tasks`,
    params,
    meta: { tasklistId }
  };
}

export function normalizeResponse({ json, requestMeta }) {
  const rows = Array.isArray(json?.items) ? json.items : [];
  return {
    ok: true,
    resource: RESOURCE_ID,
    tasklistId: requestMeta?.tasklistId || null,
    items: rows.map((row) => ({
      taskId: String(row?.id || ""),
      title: String(row?.title || ""),
      status: String(row?.status || "needsAction"),
      dueAt: toIsoOrNull(row?.due),
      completedAt: toIsoOrNull(row?.completed),
      parentId: row?.parent ? String(row.parent) : null,
      position: row?.position ? String(row.position) : null
    })),
    nextPageToken: json?.nextPageToken ? String(json.nextPageToken) : null
  };
}
