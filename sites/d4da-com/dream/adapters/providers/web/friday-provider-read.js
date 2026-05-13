const WEB_PROVIDER_ID = "web";
export const FRIDAY_WEB_RESTAURANTS_RESOURCE = "web.friday.restaurants.search.v0";
export const FRIDAY_WEB_MOVIES_RESOURCE = "web.friday.movies.search.v0";
export const FRIDAY_WEB_ROUTE_RESOURCE = "web.friday.route.eta.v0";

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function asFiniteNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asIsoOrNull(value) {
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function inferCuisineTag(item) {
  const text = `${String(item?.type || "")} ${String(item?.class || "")} ${String(item?.display_name || "")}`.toLowerCase();
  if (text.includes("sushi")) return "sushi";
  if (text.includes("pizza")) return "pizza";
  if (text.includes("thai")) return "thai";
  if (text.includes("indian")) return "indian";
  if (text.includes("mex")) return "mexican";
  return "restaurant";
}

async function fetchJson(fetchImpl, url) {
  const res = await fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json"
    }
  });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    return {
      ok: false,
      status: Number(res.status) || 0,
      error: {
        code: "web.http_error",
        message: `HTTP ${res.status}`,
        body: json || text || null
      }
    };
  }
  if (!json || typeof json !== "object") {
    return {
      ok: false,
      status: Number(res.status) || 0,
      error: {
        code: "web.invalid_json",
        message: "Expected JSON object/array response"
      }
    };
  }
  return {
    ok: true,
    status: Number(res.status) || 200,
    json
  };
}

function restaurantQueryFromRequest(request) {
  const q = request?.query && typeof request.query === "object" ? request.query : {};
  const locationQuery = asNonEmptyString(q.locationQuery) || "san francisco";
  const cuisineHint = asNonEmptyString(q.cuisineHint);
  const limit = Math.max(4, Math.min(40, Math.floor(asFiniteNumber(q.limit, 16) || 16)));
  const terms = ["restaurants", locationQuery, cuisineHint].filter(Boolean).join(" ");
  return {
    locationQuery,
    cuisineHint,
    limit,
    terms
  };
}

function normalizeRestaurantRows(json, { limit }) {
  const rows = Array.isArray(json) ? json : (Array.isArray(json?.items) ? json.items : []);
  return rows
    .map((row, idx) => {
      const osmId = asNonEmptyString(row?.osm_id || row?.place_id || `row_${idx + 1}`);
      const name = asNonEmptyString(row?.name || String(row?.display_name || "").split(",")[0]);
      const lat = asFiniteNumber(row?.lat, null);
      const lon = asFiniteNumber(row?.lon, null);
      return {
        id: `osm:${osmId}`,
        name: name || `Restaurant ${idx + 1}`,
        cuisine: inferCuisineTag(row),
        priceTier: 2,
        rating: Math.max(3, Math.min(5, Number((3.5 + (Number(row?.importance) || 0) * 1.5).toFixed(1)))),
        lat,
        lon,
        avgDinnerMinutes: 75
      };
    })
    .filter((row) => row.name)
    .slice(0, limit);
}

function movieQueryFromRequest(request) {
  const q = request?.query && typeof request.query === "object" ? request.query : {};
  const term = asNonEmptyString(q.term) || "popular movies";
  const locationQuery = asNonEmptyString(q.locationQuery) || "san francisco";
  const limit = Math.max(3, Math.min(25, Math.floor(asFiniteNumber(q.limit, 12) || 12)));
  return { term, locationQuery, limit };
}

function normalizeMovieRows(json, { limit, theaterId, showtimeStartIso }) {
  const raw = Array.isArray(json?.results) ? json.results : (Array.isArray(json) ? json : []);
  const startMs = Date.parse(String(showtimeStartIso || ""));
  const baseMs = Number.isFinite(startMs) ? startMs : (Date.now() + (2 * 60 * 60 * 1000));

  return raw.slice(0, limit).map((row, idx) => {
    const trackId = asNonEmptyString(row?.trackId || row?.collectionId || `m_${idx + 1}`);
    const runtimeMinutes = Math.max(75, Math.min(180, Math.round((asFiniteNumber(row?.trackTimeMillis, 7200000) || 7200000) / 60000)));
    const showtimeIso = new Date(baseMs + (idx * 30 * 60 * 1000)).toISOString();
    const genre = asNonEmptyString(row?.primaryGenreName) || "movie";
    return {
      id: `itunes:${trackId}`,
      title: asNonEmptyString(row?.trackName || row?.collectionName) || `Movie ${idx + 1}`,
      runtimeMinutes,
      genres: [genre],
      rating: 4.0,
      theaterId,
      showtimeIso
    };
  });
}

function normalizeRouteRows(json) {
  const rows = Array.isArray(json?.routes) ? json.routes : [];
  return rows.map((route) => ({
    from: "restaurant",
    to: "theater",
    mode: "drive",
    minutes: Math.max(1, Math.round((asFiniteNumber(route?.duration, 0) || 0) / 60)),
    distanceKm: Number(((asFiniteNumber(route?.distance, 0) || 0) / 1000).toFixed(1))
  }));
}

export function createFridayWebProviderReadAdapter({
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null)
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("createFridayWebProviderReadAdapter: fetch implementation is required");
  }

  return async function readFridayWebProvider(request) {
    const provider = asNonEmptyString(request?.provider);
    if (provider !== WEB_PROVIDER_ID) {
      throw new Error(`friday web provider: unsupported provider '${provider || "(missing)"}'`);
    }

    const resource = asNonEmptyString(request?.resource);

    if (resource === FRIDAY_WEB_RESTAURANTS_RESOURCE) {
      const q = restaurantQueryFromRequest(request);
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${encodeURIComponent(String(q.limit))}&q=${encodeURIComponent(q.terms)}`;
      const response = await fetchJson(fetchImpl, url);
      if (!response.ok) {
        return {
          ok: false,
          provider,
          resource,
          status: response.status,
          error: response.error
        };
      }
      return {
        ok: true,
        provider,
        resource,
        dataSource: "real",
        query: q,
        items: normalizeRestaurantRows(response.json, { limit: q.limit })
      };
    }

    if (resource === FRIDAY_WEB_MOVIES_RESOURCE) {
      const q = movieQueryFromRequest(request);
      const theaterId = "t_city_center";
      const theaters = [
        {
          id: theaterId,
          name: `${q.locationQuery} central cinema`,
          lat: 37.7858,
          lon: -122.4064
        }
      ];
      const url = `https://itunes.apple.com/search?media=movie&entity=movie&limit=${encodeURIComponent(String(q.limit))}&term=${encodeURIComponent(q.term)}`;
      const response = await fetchJson(fetchImpl, url);
      if (!response.ok) {
        return {
          ok: false,
          provider,
          resource,
          status: response.status,
          error: response.error
        };
      }
      return {
        ok: true,
        provider,
        resource,
        dataSource: "real",
        query: q,
        theaters,
        items: normalizeMovieRows(response.json, {
          limit: q.limit,
          theaterId,
          showtimeStartIso: request?.query?.showtimeStartIso || null
        })
      };
    }

    if (resource === FRIDAY_WEB_ROUTE_RESOURCE) {
      const q = request?.query && typeof request.query === "object" ? request.query : {};
      const fromLon = asFiniteNumber(q.fromLon, -122.4094);
      const fromLat = asFiniteNumber(q.fromLat, 37.7849);
      const toLon = asFiniteNumber(q.toLon, -122.4064);
      const toLat = asFiniteNumber(q.toLat, 37.7858);
      const profile = asNonEmptyString(q.mode) || "driving";
      const coords = `${fromLon},${fromLat};${toLon},${toLat}`;
      const url = `https://router.project-osrm.org/route/v1/${encodeURIComponent(profile)}/${coords}?overview=false&steps=false`;
      const response = await fetchJson(fetchImpl, url);
      if (!response.ok) {
        return {
          ok: false,
          provider,
          resource,
          status: response.status,
          error: response.error
        };
      }
      return {
        ok: true,
        provider,
        resource,
        dataSource: "real",
        routes: normalizeRouteRows(response.json)
      };
    }

    throw new Error(`friday web provider: unsupported resource '${resource || "(missing)"}'`);
  };
}

export function composeProviderReadAdapters(adapters = []) {
  const list = Array.isArray(adapters) ? adapters.filter((fn) => typeof fn === "function") : [];
  if (!list.length) {
    throw new Error("composeProviderReadAdapters: at least one adapter function is required");
  }

  return async function composedProviderRead(request, ctx) {
    let lastError = null;
    for (const adapter of list) {
      try {
        return await adapter(request, ctx);
      } catch (error) {
        const msg = String(error?.message || error || "").toLowerCase();
        const unsupported = msg.includes("unsupported provider") || msg.includes("unsupported resource");
        if (!unsupported) throw error;
        lastError = error;
      }
    }
    throw lastError || new Error("composeProviderReadAdapters: no adapter handled request");
  };
}
