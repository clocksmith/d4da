import {
  RESOURCE_ID as CAL_EVENTS_ID,
  buildRequest as buildCalendarEventsRequest,
  normalizeResponse as normalizeCalendarEventsResponse
} from "./resources/calendar-events-list.v0.js";
import {
  RESOURCE_ID as GMAIL_LIST_ID,
  buildRequest as buildGmailListRequest,
  normalizeResponse as normalizeGmailListResponse
} from "./resources/gmail-messages-list.v0.js";
import {
  RESOURCE_ID as GMAIL_GET_ID,
  buildRequest as buildGmailGetRequest,
  normalizeResponse as normalizeGmailGetResponse
} from "./resources/gmail-message-get.v0.js";
import {
  RESOURCE_ID as TASKLISTS_LIST_ID,
  buildRequest as buildTasklistsListRequest,
  normalizeResponse as normalizeTasklistsListResponse
} from "./resources/tasks-tasklists-list.v0.js";
import {
  RESOURCE_ID as TASKS_LIST_ID,
  buildRequest as buildTasksListRequest,
  normalizeResponse as normalizeTasksListResponse
} from "./resources/tasks-tasks-list.v0.js";

const GOOGLE_PROVIDER_ID = "google";
const DEFAULT_GOOGLE_API_BASE = "https://www.googleapis.com";

const RESOURCE_MAP = Object.freeze({
  [CAL_EVENTS_ID]: {
    buildRequest: buildCalendarEventsRequest,
    normalizeResponse: normalizeCalendarEventsResponse
  },
  [GMAIL_LIST_ID]: {
    buildRequest: buildGmailListRequest,
    normalizeResponse: normalizeGmailListResponse
  },
  [GMAIL_GET_ID]: {
    buildRequest: buildGmailGetRequest,
    normalizeResponse: normalizeGmailGetResponse
  },
  [TASKLISTS_LIST_ID]: {
    buildRequest: buildTasklistsListRequest,
    normalizeResponse: normalizeTasklistsListResponse
  },
  [TASKS_LIST_ID]: {
    buildRequest: buildTasksListRequest,
    normalizeResponse: normalizeTasksListResponse
  }
});

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function resolveBearerToken(authOutcome) {
  if (!authOutcome || typeof authOutcome !== "object") return "";
  const candidates = [
    authOutcome.accessToken,
    authOutcome.token,
    authOutcome.access_token
  ];
  for (const c of candidates) {
    const token = asNonEmptyString(c);
    if (token) return token;
  }
  return "";
}

async function fetchJson({ fetchImpl, url, method = "GET", headers = {} }) {
  const res = await fetchImpl(url, { method, headers });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return {
    ok: res.ok,
    status: Number(res.status) || 0,
    json,
    text
  };
}

export function createGoogleProviderReadAdapter({
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  apiBaseUrl = DEFAULT_GOOGLE_API_BASE
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("google provider-read: fetch implementation is required");
  }
  const base = String(apiBaseUrl || DEFAULT_GOOGLE_API_BASE).replace(/\/+$/, "");

  return async function googleProviderRead(request) {
    const provider = asNonEmptyString(request?.provider);
    if (provider !== GOOGLE_PROVIDER_ID) {
      throw new Error(`google provider-read: unsupported provider '${provider || "(missing)"}'`);
    }

    const resource = asNonEmptyString(request?.resource);
    const spec = RESOURCE_MAP[resource] || null;
    if (!spec) {
      throw new Error(`google provider-read: unsupported resource '${resource || "(missing)"}'`);
    }

    const accessToken = resolveBearerToken(request?.authOutcome);
    if (!accessToken) {
      return {
        ok: false,
        provider,
        resource,
        error: {
          code: "google.auth.missing_access_token",
          message: "Provider.Read requires authOutcome.accessToken from Auth.Token.Resolve"
        }
      };
    }

    const built = spec.buildRequest({ query: request?.query || {} });
    const path = asNonEmptyString(built?.path);
    if (!path) {
      throw new Error(`google provider-read: resource '${resource}' produced empty path`);
    }

    const params = built?.params instanceof URLSearchParams
      ? built.params
      : new URLSearchParams();
    const url = `${base}${path}${params.toString() ? `?${params.toString()}` : ""}`;

    try {
      const response = await fetchJson({
        fetchImpl,
        url,
        method: built?.method || "GET",
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json"
        }
      });

      if (!response.ok) {
        return {
          ok: false,
          provider,
          resource,
          status: response.status,
          error: {
            code: "google.http_error",
            message: `Google API request failed (${response.status})`,
            body: response.json || response.text || null
          }
        };
      }

      return {
        provider,
        resource,
        accountId: asNonEmptyString(request?.accountId) || null,
        ...spec.normalizeResponse({
          json: response.json || {},
          requestMeta: built?.meta || {}
        })
      };
    } catch (error) {
      return {
        ok: false,
        provider,
        resource,
        error: {
          code: "google.network_error",
          message: String(error?.message || error)
        }
      };
    }
  };
}

export const GOOGLE_PROVIDER_RESOURCES = Object.freeze(Object.keys(RESOURCE_MAP).sort((a, b) => a.localeCompare(b)));
