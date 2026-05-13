export const RESOURCE_ID = "google.calendar.events.list.v0";

function toIsoOrNull(value) {
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function normalizeEvent(item) {
  const startDateTime = item?.start?.dateTime || item?.start?.date || null;
  const endDateTime = item?.end?.dateTime || item?.end?.date || null;
  const allDay = !String(item?.start?.dateTime || "");
  return {
    eventId: String(item?.id || ""),
    title: String(item?.summary || item?.description || "(untitled)"),
    startAt: toIsoOrNull(startDateTime),
    endAt: toIsoOrNull(endDateTime),
    allDay,
    location: item?.location ? String(item.location) : null,
    attendeeCount: Array.isArray(item?.attendees) ? item.attendees.length : 0
  };
}

export function buildRequest({ query } = {}) {
  const q = query && typeof query === "object" ? query : {};
  const calendarId = String(q.calendarId || "primary");
  const params = new URLSearchParams();
  params.set("singleEvents", "true");
  params.set("orderBy", "startTime");
  if (q.timeMin) params.set("timeMin", String(q.timeMin));
  if (q.timeMax) params.set("timeMax", String(q.timeMax));
  if (q.maxResults != null) params.set("maxResults", String(q.maxResults));
  if (q.pageToken) params.set("pageToken", String(q.pageToken));
  return {
    method: "GET",
    path: `/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    params,
    meta: { calendarId }
  };
}

export function normalizeResponse({ json, requestMeta }) {
  const rows = Array.isArray(json?.items) ? json.items : [];
  return {
    ok: true,
    resource: RESOURCE_ID,
    calendarId: requestMeta?.calendarId || "primary",
    items: rows.map(normalizeEvent),
    nextPageToken: json?.nextPageToken ? String(json.nextPageToken) : null
  };
}
