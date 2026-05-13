// friday-synth-fallback.js
//
// Bundle-side deterministic data fallback. When a friday.* bundle's
// Provider.Read / Net.Fetch outcome is missing, errored, or pending, the
// bundle calls into this module to synthesize realistic-looking movie /
// restaurant / route data so the rendered UI never shows blank state.
//
// Determinism: every response is a pure function of (kind, seed). The
// status indicator on the bundle's status row distinguishes "ok" (real
// outcome) from "synth" (fallback) so reviewers can tell them apart.
//
// This is bundle-local synthesis only — the real network / OPFS adapter
// path remains the canonical source. The fallback exists so the demo
// always renders an experience worth looking at.

const MOVIE_LIBRARY = [
  { title: "The Quiet Hour", genre: "drama", runtime: 102, rating: 4.4 },
  { title: "Northern Lights", genre: "documentary", runtime: 88, rating: 4.6 },
  { title: "Paper Trains", genre: "comedy", runtime: 95, rating: 4.1 },
  { title: "Slow Tide", genre: "indie", runtime: 110, rating: 4.5 },
  { title: "Two Bridges", genre: "thriller", runtime: 118, rating: 4.2 },
  { title: "Eleventh Hour", genre: "drama", runtime: 124, rating: 4.3 },
  { title: "Glass Garden", genre: "romance", runtime: 99, rating: 4.0 },
  { title: "Field Notes", genre: "documentary", runtime: 92, rating: 4.7 },
  { title: "Lantern Walk", genre: "indie", runtime: 105, rating: 4.2 },
  { title: "Pilot Light", genre: "comedy", runtime: 89, rating: 4.4 }
];

const RESTAURANT_LIBRARY = [
  { name: "The Lantern", cuisine: "japanese", priceTier: 2, rating: 4.6, dinnerMin: 75, lat: 37.7762, lon: -122.4193 },
  { name: "Bramble & Vine", cuisine: "italian", priceTier: 3, rating: 4.5, dinnerMin: 90, lat: 37.7848, lon: -122.4194 },
  { name: "Salt House", cuisine: "american", priceTier: 2, rating: 4.4, dinnerMin: 80, lat: 37.7811, lon: -122.4030 },
  { name: "Olive & Ember", cuisine: "mediterranean", priceTier: 2, rating: 4.3, dinnerMin: 70, lat: 37.7920, lon: -122.4170 },
  { name: "Riverstone Tavern", cuisine: "american", priceTier: 2, rating: 4.5, dinnerMin: 85, lat: 37.7730, lon: -122.4242 },
  { name: "Tinto Bistro", cuisine: "spanish", priceTier: 3, rating: 4.6, dinnerMin: 95, lat: 37.7861, lon: -122.4080 },
  { name: "Kindling", cuisine: "vegetarian", priceTier: 2, rating: 4.4, dinnerMin: 65, lat: 37.7820, lon: -122.4290 },
  { name: "Cardamom Court", cuisine: "indian", priceTier: 2, rating: 4.5, dinnerMin: 70, lat: 37.7708, lon: -122.4144 },
  { name: "Northshore Pier", cuisine: "seafood", priceTier: 3, rating: 4.4, dinnerMin: 95, lat: 37.7937, lon: -122.4147 },
  { name: "Mercato 9", cuisine: "italian", priceTier: 2, rating: 4.3, dinnerMin: 75, lat: 37.7894, lon: -122.4220 }
];

const THEATERS = [
  { id: "t_downtown", name: "Downtown Screen", lat: 37.7850, lon: -122.4065 },
  { id: "t_riverside", name: "Riverside Cinema", lat: 37.7820, lon: -122.4030 },
  { id: "t_grandview", name: "Grandview Theater", lat: 37.7920, lon: -122.4180 }
];

function stringHash(s) {
  const text = String(s || "");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t |= 0; t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleSeeded(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function nextFridayEvening() {
  const now = new Date();
  const day = now.getUTCDay();
  const daysUntilFri = (5 - day + 7) % 7 || 7;
  const friday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilFri, 19, 0, 0, 0));
  return friday;
}

function pad2(n) { return String(n).padStart(2, "0"); }

function isoFromMs(ms) {
  const d = new Date(ms);
  return d.toISOString();
}

export function synthesizeMovies({ seed = "default", limit = 8 } = {}) {
  const rng = mulberry32(stringHash(`movies:${seed}:${limit}`));
  const baseMs = nextFridayEvening().getTime();
  const shuffled = shuffleSeeded(MOVIE_LIBRARY, rng).slice(0, Math.max(3, Math.min(MOVIE_LIBRARY.length, limit)));
  const theaters = THEATERS.slice(0, 2);
  return {
    movies: shuffled.map((row, idx) => ({
      id: `synth:${stringHash(`${row.title}|${seed}`).toString(16)}`,
      title: row.title,
      runtimeMinutes: row.runtime,
      genres: [row.genre],
      rating: Number(row.rating.toFixed(1)),
      theaterId: theaters[idx % theaters.length].id,
      showtimeIso: isoFromMs(baseMs + idx * 30 * 60 * 1000),
      showtimesIso: [
        isoFromMs(baseMs + idx * 30 * 60 * 1000),
        isoFromMs(baseMs + idx * 30 * 60 * 1000 + 60 * 60 * 1000),
        isoFromMs(baseMs + idx * 30 * 60 * 1000 + 90 * 60 * 1000)
      ]
    })),
    theaters
  };
}

export function synthesizeRestaurants({ seed = "default", limit = 10 } = {}) {
  const rng = mulberry32(stringHash(`restaurants:${seed}:${limit}`));
  const shuffled = shuffleSeeded(RESTAURANT_LIBRARY, rng).slice(0, Math.max(4, Math.min(RESTAURANT_LIBRARY.length, limit)));
  return shuffled.map((row, idx) => ({
    id: `synth:${stringHash(`${row.name}|${seed}`).toString(16)}`,
    name: row.name,
    cuisine: row.cuisine,
    priceTier: row.priceTier,
    rating: Number(row.rating.toFixed(1)),
    avgDinnerMinutes: row.dinnerMin,
    lat: row.lat,
    lon: row.lon,
    rank: idx + 1
  }));
}

export function synthesizeRoute({ from = null, to = null, mode = "driving" } = {}) {
  const fromLat = Number(from?.lat ?? 37.7849);
  const fromLon = Number(from?.lon ?? -122.4094);
  const toLat = Number(to?.lat ?? 37.7858);
  const toLon = Number(to?.lon ?? -122.4064);
  const R = 6371;
  const dLat = ((toLat - fromLat) * Math.PI) / 180;
  const dLon = ((toLon - fromLon) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((fromLat * Math.PI) / 180) * Math.cos((toLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(a));
  const speed = mode === "walking" ? 5 : (mode === "cycling" ? 15 : 30);
  const minutes = Math.max(3, Math.round((km / speed) * 60));
  return {
    mode,
    distanceKm: Number(km.toFixed(2)),
    etaMinutes: minutes,
    from: { lat: fromLat, lon: fromLon },
    to: { lat: toLat, lon: toLon },
    polyline: [[fromLat, fromLon], [toLat, toLon]]
  };
}

export function synthesizeSchedule({ dinnerStartIso = null, movieStartIso = null, movieRuntimeMinutes = 105 } = {}) {
  const dinnerStart = Date.parse(dinnerStartIso || "") || nextFridayEvening().getTime();
  const movieStart = Date.parse(movieStartIso || "") || (dinnerStart + 2 * 60 * 60 * 1000);
  const dinnerEnd = dinnerStart + 75 * 60 * 1000;
  const movieEnd = movieStart + movieRuntimeMinutes * 60 * 1000;
  return {
    dinnerStartIso: isoFromMs(dinnerStart),
    dinnerEndIso: isoFromMs(dinnerEnd),
    movieStartIso: isoFromMs(movieStart),
    movieEndIso: isoFromMs(movieEnd),
    bufferMinutes: Math.max(0, Math.round((movieStart - dinnerEnd) / 60000)),
    totalMinutes: Math.round((movieEnd - dinnerStart) / 60000)
  };
}

export const SYNTH_PROVENANCE = Object.freeze({
  source: "bundle.synth.fallback",
  reason: "outcome_missing"
});
