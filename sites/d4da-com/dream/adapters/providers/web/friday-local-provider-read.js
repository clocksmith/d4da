// adapters/providers/web/friday-local-provider-read.js
//
// Deterministic offline-first provider for the FRIDAY_WEB_* resources.
// Returns the same response shape as friday-provider-read.js but generates
// the contents locally — no network, no CORS, no rate limits. The intended
// use is as a fallback adapter behind the live web adapter so demo panels
// always have realistic data to render.
//
// Determinism: every response is a pure function of the request query; the
// same intent text reliably produces the same movie / restaurant list, so
// receipts and replays remain stable.

import {
  FRIDAY_WEB_RESTAURANTS_RESOURCE,
  FRIDAY_WEB_MOVIES_RESOURCE,
  FRIDAY_WEB_ROUTE_RESOURCE
} from "./friday-provider-read.js";

const WEB_PROVIDER_ID = "web";

// Curated, intentionally generic-feeling content. The point is to look like
// real movie / restaurant listings, not to reflect any specific catalogue.
const MOVIE_LIBRARY = Object.freeze([
  { title: "The Quiet Hour", genre: "drama", runtime: 102, rating: 4.4 },
  { title: "Northern Lights", genre: "documentary", runtime: 88, rating: 4.6 },
  { title: "Paper Trains", genre: "comedy", runtime: 95, rating: 4.1 },
  { title: "Slow Tide", genre: "indie", runtime: 110, rating: 4.5 },
  { title: "Two Bridges", genre: "thriller", runtime: 118, rating: 4.2 },
  { title: "Eleventh Hour", genre: "drama", runtime: 124, rating: 4.3 },
  { title: "Glass Garden", genre: "romance", runtime: 99, rating: 4.0 },
  { title: "After the Rain", genre: "comedy", runtime: 92, rating: 4.5 },
  { title: "Long Way Home", genre: "drama", runtime: 131, rating: 4.6 },
  { title: "Late Night Diner", genre: "comedy", runtime: 86, rating: 4.2 },
  { title: "City of Echoes", genre: "thriller", runtime: 114, rating: 4.4 },
  { title: "Side Streets", genre: "indie", runtime: 101, rating: 4.3 },
  { title: "Saturday Sketch", genre: "animation", runtime: 84, rating: 4.7 },
  { title: "Open Water", genre: "documentary", runtime: 96, rating: 4.5 },
  { title: "Midwinter", genre: "drama", runtime: 108, rating: 4.1 }
]);

const RESTAURANT_TEMPLATES = Object.freeze([
  { name: "Sora Sushi Bar", cuisine: "sushi", priceTier: 3, rating: 4.6, lat: 37.7869, lon: -122.4078, dinner: 75 },
  { name: "Pico Cantina", cuisine: "mexican", priceTier: 2, rating: 4.4, lat: 37.7833, lon: -122.4090, dinner: 60 },
  { name: "Lotus Thai Kitchen", cuisine: "thai", priceTier: 2, rating: 4.5, lat: 37.7841, lon: -122.4101, dinner: 70 },
  { name: "The Olive Counter", cuisine: "mediterranean", priceTier: 2, rating: 4.5, lat: 37.7825, lon: -122.4079, dinner: 70 },
  { name: "Maple & Rye", cuisine: "american", priceTier: 3, rating: 4.4, lat: 37.7855, lon: -122.4044, dinner: 80 },
  { name: "Nikko Ramen Bar", cuisine: "ramen", priceTier: 2, rating: 4.6, lat: 37.7872, lon: -122.4096, dinner: 55 },
  { name: "Verde Vegetariano", cuisine: "vegetarian", priceTier: 2, rating: 4.7, lat: 37.7847, lon: -122.4088, dinner: 70 },
  { name: "Banyan Plant Kitchen", cuisine: "vegetarian", priceTier: 2, rating: 4.6, lat: 37.7836, lon: -122.4055, dinner: 65 },
  { name: "Salt + Coal", cuisine: "steakhouse", priceTier: 4, rating: 4.5, lat: 37.7820, lon: -122.4063, dinner: 95 },
  { name: "Bistro Argan", cuisine: "moroccan", priceTier: 3, rating: 4.4, lat: 37.7861, lon: -122.4115, dinner: 80 },
  { name: "Spruce Pasta Bar", cuisine: "italian", priceTier: 2, rating: 4.5, lat: 37.7850, lon: -122.4052, dinner: 70 },
  { name: "Indus Spice House", cuisine: "indian", priceTier: 2, rating: 4.5, lat: 37.7864, lon: -122.4042, dinner: 75 },
  { name: "Driftwood Seafood", cuisine: "seafood", priceTier: 3, rating: 4.4, lat: 37.7838, lon: -122.4029, dinner: 85 },
  { name: "Shoreline Bakery", cuisine: "cafe", priceTier: 1, rating: 4.6, lat: 37.7878, lon: -122.4070, dinner: 45 },
  { name: "Gold Hour Diner", cuisine: "diner", priceTier: 1, rating: 4.3, lat: 37.7821, lon: -122.4098, dinner: 50 },
  { name: "Casa Verde Tacos", cuisine: "mexican", priceTier: 1, rating: 4.5, lat: 37.7831, lon: -122.4112, dinner: 55 }
]);

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function asFiniteNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Stable string hash → unsigned 32-bit. Used as a deterministic seed.
function stringHash(input) {
  const s = String(input || "");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function pickByCuisine(rng, cuisineHint, limit) {
  const hint = String(cuisineHint || "").toLowerCase();
  const matched = [];
  const others = [];
  for (const row of RESTAURANT_TEMPLATES) {
    if (hint && row.cuisine.includes(hint)) matched.push(row);
    else if (hint === "vegetarian" && (row.cuisine === "vegetarian" || row.cuisine === "indian" || row.cuisine === "thai" || row.cuisine === "mediterranean")) {
      matched.push(row);
    } else {
      others.push(row);
    }
  }
  // Shuffle deterministically so different cuisines pick different orderings.
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }
  const ordered = shuffle(matched).concat(shuffle(others));
  return ordered.slice(0, limit);
}

function buildRestaurantResponse(query) {
  const limit = Math.max(4, Math.min(40, Math.floor(asFiniteNumber(query.limit, 16) || 16)));
  const cuisineHint = asNonEmptyString(query.cuisineHint);
  const seedInput = `${query.locationQuery || ""}|${cuisineHint}|${limit}`;
  const rng = mulberry32(stringHash(seedInput));
  const picks = pickByCuisine(rng, cuisineHint, limit);
  return picks.map((row, idx) => ({
    id: `local:${stringHash(`${row.name}|${seedInput}`).toString(16)}`,
    name: row.name,
    cuisine: row.cuisine,
    priceTier: row.priceTier,
    rating: Number(row.rating.toFixed(1)),
    lat: row.lat,
    lon: row.lon,
    avgDinnerMinutes: row.dinner,
    rank: idx + 1
  }));
}

function buildMovieResponse(query, theaterId, showtimeStartIso) {
  const limit = Math.max(3, Math.min(25, Math.floor(asFiniteNumber(query.limit, 12) || 12)));
  const term = asNonEmptyString(query.term);
  const startMs = Date.parse(String(showtimeStartIso || ""));
  const baseMs = Number.isFinite(startMs) ? startMs : (Date.now() + (2 * 60 * 60 * 1000));
  const seedInput = `${term}|${query.locationQuery || ""}|${limit}`;
  const rng = mulberry32(stringHash(seedInput));

  // Deterministic shuffle of MOVIE_LIBRARY weighted by genre hints in term.
  const t = term.toLowerCase();
  const wantsComedy = /comedy|funny|light|chill/.test(t);
  const wantsDrama = /drama|serious|thoughtful/.test(t);
  const wantsDoc = /documentary|true story/.test(t);
  const wantsThriller = /thriller|crime|tense/.test(t);
  const wantsAnimation = /animat|kids|family/.test(t);

  function score(row) {
    if (wantsComedy && row.genre === "comedy") return 1.0;
    if (wantsDrama && row.genre === "drama") return 1.0;
    if (wantsDoc && row.genre === "documentary") return 1.0;
    if (wantsThriller && row.genre === "thriller") return 1.0;
    if (wantsAnimation && row.genre === "animation") return 1.0;
    return 0.5 + rng() * 0.3;
  }

  const ranked = MOVIE_LIBRARY
    .map((row) => ({ row, s: score(row) + rng() * 0.05 }))
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map(({ row }) => row);

  return ranked.map((row, idx) => ({
    id: `local:${stringHash(`${row.title}|${seedInput}`).toString(16)}`,
    title: row.title,
    runtimeMinutes: row.runtime,
    genres: [row.genre],
    rating: Number(row.rating.toFixed(1)),
    theaterId,
    showtimeIso: new Date(baseMs + (idx * 30 * 60 * 1000)).toISOString()
  }));
}

function buildRouteResponse(query) {
  const fromLat = asFiniteNumber(query.fromLat, 37.7849);
  const fromLon = asFiniteNumber(query.fromLon, -122.4094);
  const toLat = asFiniteNumber(query.toLat, 37.7858);
  const toLon = asFiniteNumber(query.toLon, -122.4064);
  const profile = asNonEmptyString(query.mode) || "driving";
  // Haversine distance for a realistic minute estimate.
  const R = 6371; // km
  const dLat = ((toLat - fromLat) * Math.PI) / 180;
  const dLon = ((toLon - fromLon) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((fromLat * Math.PI) / 180)
      * Math.cos((toLat * Math.PI) / 180)
      * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(a));
  // Speeds (km/h): driving 30 (urban), walking 5, cycling 15.
  const speed = profile === "walking" ? 5 : (profile === "cycling" ? 15 : 30);
  const minutes = Math.max(1, Math.round((km / Math.max(0.001, speed)) * 60));
  return [{
    from: "restaurant",
    to: "theater",
    mode: profile === "driving" ? "drive" : profile,
    minutes,
    distanceKm: Number(km.toFixed(1))
  }];
}

export function createFridayLocalProviderReadAdapter() {
  return async function readFridayLocalProvider(request) {
    const provider = asNonEmptyString(request?.provider);
    if (provider !== WEB_PROVIDER_ID) {
      throw new Error(`friday local provider: unsupported provider '${provider || "(missing)"}'`);
    }
    const resource = asNonEmptyString(request?.resource);

    if (resource === FRIDAY_WEB_RESTAURANTS_RESOURCE) {
      const q = request?.query && typeof request.query === "object" ? request.query : {};
      const locationQuery = asNonEmptyString(q.locationQuery) || "san francisco";
      const cuisineHint = asNonEmptyString(q.cuisineHint);
      const limit = Math.max(4, Math.min(40, Math.floor(asFiniteNumber(q.limit, 16) || 16)));
      return {
        ok: true,
        provider,
        resource,
        dataSource: "local",
        query: { locationQuery, cuisineHint, limit, terms: ["restaurants", locationQuery, cuisineHint].filter(Boolean).join(" ") },
        items: buildRestaurantResponse({ locationQuery, cuisineHint, limit })
      };
    }

    if (resource === FRIDAY_WEB_MOVIES_RESOURCE) {
      const q = request?.query && typeof request.query === "object" ? request.query : {};
      const term = asNonEmptyString(q.term) || "popular movies";
      const locationQuery = asNonEmptyString(q.locationQuery) || "san francisco";
      const limit = Math.max(3, Math.min(25, Math.floor(asFiniteNumber(q.limit, 12) || 12)));
      const theaterId = "t_city_center";
      const theaters = [{ id: theaterId, name: `${locationQuery} central cinema`, lat: 37.7858, lon: -122.4064 }];
      return {
        ok: true,
        provider,
        resource,
        dataSource: "local",
        query: { term, locationQuery, limit },
        theaters,
        items: buildMovieResponse({ term, locationQuery, limit }, theaterId, q.showtimeStartIso || null)
      };
    }

    if (resource === FRIDAY_WEB_ROUTE_RESOURCE) {
      const q = request?.query && typeof request.query === "object" ? request.query : {};
      return {
        ok: true,
        provider,
        resource,
        dataSource: "local",
        routes: buildRouteResponse(q)
      };
    }

    throw new Error(`friday local provider: unsupported resource '${resource || "(missing)"}'`);
  };
}

// A live-then-local composer: tries the live adapter first; if it returns a
// non-ok shape (HTTP error, invalid JSON, network failure surfaced as
// thrown error) falls back to the deterministic local adapter so the demo
// never strands the UI on "fetch: pending".
export function createLiveThenLocalAdapter({ liveAdapter, localAdapter }) {
  if (typeof liveAdapter !== "function" || typeof localAdapter !== "function") {
    throw new Error("createLiveThenLocalAdapter: liveAdapter and localAdapter required");
  }
  return async function readWithLocalFallback(request, ctx) {
    let liveResult = null;
    let liveError = null;
    try {
      liveResult = await liveAdapter(request, ctx);
    } catch (error) {
      liveError = error;
    }
    if (liveResult && liveResult.ok === true) return liveResult;
    try {
      const local = await localAdapter(request, ctx);
      if (liveError) {
        local.fallbackReason = `live_error: ${String(liveError?.message || liveError)}`;
      } else if (liveResult && liveResult.ok === false) {
        local.fallbackReason = `live_not_ok: ${liveResult?.error?.code || "unknown"}`;
      }
      return local;
    } catch (localError) {
      // If even the local adapter rejects (e.g. unsupported resource), surface
      // the live result if it had one, else the live error, else the local
      // error.
      if (liveResult) return liveResult;
      throw liveError || localError;
    }
  };
}
