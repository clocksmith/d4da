// Friday Night refine adapter (v0 "real" path).
//
// This is not a pre-baked interpolation toward a golden CG.
// Given intent + fixture data, it performs deterministic, iterative
// constraint satisfaction and emits a CGDeltaFrame stream.
//
// The "EBRM" here is a toy/heuristic energy function, but it is grounded:
// energy is computed from real schedule/cuisine/distance constraints and
// the projection actually changes as the solver improves.
import { sha256HexJSON } from "../../core/util/hash.js";

export async function* fridayNightRefine({
  intentText = "",
  seed = null,
  nowIso = null,
  maxSteps = 24,
  origin = null,
  fixtures = null,
  initialCandidate = null,
  policyRef = { policyId: "friday-night", version: "0.1.0" }
} = {}) {
  if (!fixtures || typeof fixtures !== "object") {
    throw new Error("fridayNightRefine: fixtures required (restaurants + movies)");
  }
  const restaurants = fixtures.restaurants || fixtures?.restaurants?.restaurants;
  const movies = fixtures.movies || fixtures?.movies?.movies;
  const theaters = fixtures.theaters || fixtures?.movies?.theaters || [];
  if (!Array.isArray(restaurants) || !restaurants.length) throw new Error("fridayNightRefine: fixtures.restaurants missing/empty");
  if (!Array.isArray(movies) || !movies.length) throw new Error("fridayNightRefine: fixtures.movies missing/empty");

  const createdAt = nowIso || new Date().toISOString();
  const effectiveSeed = (seed ?? hashSeed32(intentText)) >>> 0;
  const rng = mulberry32(effectiveSeed);

  const constraints = parseIntentConstraints(intentText, { restaurants, movies });
  const baseOrigin = origin || constraints.originHint || "https://fixtures.local";

  const stepCount = Math.max(8, Math.min(64, Math.floor(maxSteps)));
  const base = {
    graphId: `cg_friday_${sha256HexJSON({ intentText, createdAt }).slice(0, 12)}`,
    createdAt,
    title: "Plan Friday Night",
    policyRef,
    provenance: {
      intentText,
      intentTextHash: { alg: "sha256", hex: sha256HexJSON(intentText) },
      seed: effectiveSeed
    }
  };

  // Start from an optional external seed (e.g., a prefill-selected template),
  // otherwise from a deliberately "bad" deterministic candidate so convergence is visible.
  let best = normalizeCandidate(initialCandidate) || initialCandidateFromFixtures({ restaurants, movies, theaters, constraints, rng, createdAt });
  let bestScore = scoreCandidate(best, { restaurants, movies, theaters, constraints });

  // Keep a small beam so we can stabilize without random oscillation.
  const beam = [{ cand: best, score: bestScore }];
  let noImprove = 0;

  for (let step = 0; step <= stepCount; step++) {
    // After we stop improving for a few steps, emit stable frames so FreezePolicy can commit.
    const stable = noImprove >= 4;
    const projected = buildFridayCG({
      base,
      cand: best,
      baseOrigin,
      constraints
    });

    const violations = {
      time_conflict: bestScore.violations.time_conflict,
      forbidden_cuisine: bestScore.violations.forbidden_cuisine
    };

    // Energy is a single scalar; lower is better.
    // Stable frames use identical energy to make freeze deterministic.
    const energy = stable ? bestScore.energy : bestScore.energy + rng() * 1e-6;

    yield {
      step,
      energy,
      violations,
      ops: stable ? [{ op: "stable", detail: "projection stable; waiting for freeze" }] : bestScore.ops,
      projection: projected,
      projectionHash: sha256HexJSON(projected)
    };

    if (stable) continue;

    // Generate neighbors and update beam.
    const neighbors = proposeNeighbors(best, { restaurants, movies, theaters, constraints, rng, createdAt });
    for (const cand of neighbors) {
      const s = scoreCandidate(cand, { restaurants, movies, theaters, constraints });
      beam.push({ cand, score: s });
    }
    beam.sort((a, b) => a.score.energy - b.score.energy);
    beam.length = Math.min(6, beam.length);

    const next = beam[0];
    if (next.score.energy + 1e-9 < bestScore.energy) {
      best = next.cand;
      bestScore = next.score;
      noImprove = 0;
    } else {
      noImprove++;
    }
  }
}

function normalizeCandidate(c) {
  if (!c || typeof c !== "object") return null;
  const restaurantId = c.restaurantId != null ? String(c.restaurantId) : "";
  const movieId = c.movieId != null ? String(c.movieId) : "";
  const showtimeIso = c.showtimeIso != null ? String(c.showtimeIso) : "";
  const dinnerStartIso = c.dinnerStartIso != null ? String(c.dinnerStartIso) : "";
  const theaterId = c.theaterId != null ? String(c.theaterId) : null;
  if (!restaurantId || !movieId || !showtimeIso || !dinnerStartIso) return null;
  if (!Number.isFinite(Date.parse(showtimeIso))) return null;
  if (!Number.isFinite(Date.parse(dinnerStartIso))) return null;
  return { restaurantId, movieId, showtimeIso, dinnerStartIso, theaterId };
}

function initialCandidateFromFixtures({ restaurants, movies, theaters, constraints, rng, createdAt }) {
  // Pick a restaurant that is likely to violate "no pizza" if present.
  const pizza = restaurants.find((r) => String(r.cuisine).toLowerCase() === "pizza");
  const rest = pizza || restaurants[Math.floor(rng() * restaurants.length)];

  // Pick a movie/showtime that is likely to conflict: earliest showtime of a random movie.
  const movie = movies[Math.floor(rng() * movies.length)];
  const showtimeIso = movie.showtimesIso?.[0] || createdAt;
  const dinnerStartIso = shiftMinutes(showtimeIso, -30); // intentionally too late for dinner+travel

  const theater = theaters.find((t) => t.id === movie.theaterId) || theaters[0] || null;
  return {
    restaurantId: rest.id,
    movieId: movie.id,
    showtimeIso,
    dinnerStartIso,
    theaterId: theater?.id || movie.theaterId || null
  };
}

function proposeNeighbors(cand, { restaurants, movies, theaters, constraints, rng, createdAt }) {
  const out = [];

  // 1) Try a better restaurant (non-forbidden cuisine) based on rating/price.
  const sortedRestaurants = restaurants.slice().sort((a, b) => (b.rating - a.rating) || (a.priceTier - b.priceTier));
  for (const r of sortedRestaurants.slice(0, 3)) {
    if (r.id !== cand.restaurantId) {
      out.push({ ...cand, restaurantId: r.id });
    }
  }

  // 2) Try a better movie (genre match first).
  const prefer = constraints.preferGenres;
  const sortedMovies = movies.slice().sort((a, b) => {
    const am = genreMatch(a, prefer);
    const bm = genreMatch(b, prefer);
    if (bm !== am) return bm - am;
    return (b.rating - a.rating) || (a.runtimeMinutes - b.runtimeMinutes);
  });
  for (const m of sortedMovies.slice(0, 3)) {
    if (m.id !== cand.movieId) {
      const st = pickBestShowtime(m, cand, { restaurants, theaters, constraints }) || m.showtimesIso?.[0] || createdAt;
      out.push({ ...cand, movieId: m.id, showtimeIso: st, theaterId: m.theaterId || null });
    }
  }

  // 3) Try different showtime for current movie.
  const m = movies.find((x) => x.id === cand.movieId);
  if (m?.showtimesIso?.length) {
    for (const st of m.showtimesIso.slice(0, 3)) {
      if (st !== cand.showtimeIso) out.push({ ...cand, showtimeIso: st });
    }
  }

  // 4) Adjust dinner start earlier in 15-minute increments (most common fix).
  for (const d of [15, 30, 45, 60]) {
    out.push({ ...cand, dinnerStartIso: shiftMinutes(cand.dinnerStartIso, -d) });
  }

  // 5) A small stochastic restaurant swap so we can escape local minima, but deterministic via seeded RNG.
  if (restaurants.length > 1) {
    const r = restaurants[Math.floor(rng() * restaurants.length)];
    if (r.id !== cand.restaurantId) out.push({ ...cand, restaurantId: r.id });
  }

  return out;
}

function scoreCandidate(cand, { restaurants, movies, theaters, constraints }) {
  const rest = restaurants.find((r) => r.id === cand.restaurantId);
  const mov = movies.find((m) => m.id === cand.movieId);
  const theater = theaters.find((t) => t.id === (cand.theaterId || mov?.theaterId)) || null;

  const violations = { time_conflict: 0, forbidden_cuisine: 0 };
  let energy = 0;
  const ops = [];

  // Hard constraint: forbidden cuisine.
  const cuisine = String(rest?.cuisine || "").toLowerCase();
  if (constraints.excludeCuisines.has(cuisine)) {
    violations.forbidden_cuisine = 1;
    energy += 1000;
    ops.push({ op: "penalty", code: "forbidden_cuisine", detail: cuisine });
  }

  // Preference: rating and price.
  if (Number.isFinite(rest?.rating)) energy += (5 - rest.rating) * 2;
  if (Number.isFinite(rest?.priceTier)) energy += rest.priceTier * 0.5;

  if (Number.isFinite(mov?.rating)) energy += (5 - mov.rating) * 1.5;
  energy += (genreMatch(mov, constraints.preferGenres) ? 0 : 0.75);

  // Schedule + travel.
  const dinnerMinutes = Number.isFinite(rest?.avgDinnerMinutes) ? rest.avgDinnerMinutes : 70;
  const dinnerStartMs = Date.parse(cand.dinnerStartIso);
  const showMs = Date.parse(cand.showtimeIso);
  if (!Number.isFinite(dinnerStartMs) || !Number.isFinite(showMs)) {
    energy += 100;
    violations.time_conflict = 1;
    ops.push({ op: "penalty", code: "invalid_time" });
  } else {
    const dinnerEndMs = dinnerStartMs + dinnerMinutes * 60_000;
    const travelMin = estimateTravelMinutes(rest, theater);
    const latestArrivalMs = dinnerEndMs + travelMin * 60_000;
    const slackMin = (showMs - latestArrivalMs) / 60_000;

    // Time conflict is a hard-ish constraint: large penalty if negative slack.
    if (slackMin < 0) {
      violations.time_conflict = 1;
      energy += Math.min(500, (-slackMin) * 8);
      ops.push({ op: "penalty", code: "time_conflict", minutes: Math.round(-slackMin) });
    } else {
      // Being too early is slightly annoying but not invalid.
      energy += Math.max(0, 30 - slackMin) * 0.05;
    }

    // Distance penalty (soft).
    energy += estimateDistanceKm(rest, theater) * 0.1;
  }

  // Keep energy >= 0, deterministic rounding for stability.
  energy = Math.max(0, Math.round(energy * 1e6) / 1e6);
  if (ops.length === 0) ops.push({ op: "refine", detail: "local improvement" });

  return { energy, violations, ops };
}

function resolveFixtureBaseUrl(origin) {
  const globalBase =
    typeof globalThis !== "undefined"
    && typeof globalThis.__DREAM_FIXTURES_BASE_URL__ === "string"
    ? globalThis.__DREAM_FIXTURES_BASE_URL__.trim()
    : "";
  if (globalBase) return globalBase.replace(/\/+$/, "");
  const o = String(origin || "${ORIGIN}").replace(/\/+$/, "");
  return `${o}/dream/app/fixtures`;
}

function buildFridayCG({ base, cand, baseOrigin, constraints }) {
  // Build URLs that are origin-consistent for allowlisting.
  // The demo can host these fixture paths under the same origin.
  const fixturesBaseUrl = resolveFixtureBaseUrl(baseOrigin);
  const restaurantsUrl = `${fixturesBaseUrl}/restaurants.json`;
  const moviesUrl = `${fixturesBaseUrl}/movies.json`;
  const mapUrl = `${fixturesBaseUrl}/directions.json`;

  const restaurantSelection = { restaurantId: cand.restaurantId };
  const movieSelection = { movieId: cand.movieId, showtimeIso: cand.showtimeIso, theaterId: cand.theaterId };
  const finalPlan = {
    restaurantId: cand.restaurantId,
    movieId: cand.movieId,
    showtimeIso: cand.showtimeIso,
    dinnerStartIso: cand.dinnerStartIso
  };

  const reminderPayload = {
    kind: "reminder",
    atIso: shiftMinutes(cand.showtimeIso, -90),
    title: "Friday Night",
    message: "Leave soon"
  };

  const restValueHash = { alg: "sha256", hex: sha256HexJSON(restaurantSelection) };
  const movieValueHash = { alg: "sha256", hex: sha256HexJSON(movieSelection) };
  const planValueHash = { alg: "sha256", hex: sha256HexJSON(finalPlan) };
  const notifyHash = { alg: "sha256", hex: sha256HexJSON(reminderPayload) };

  // Heuristic bytes: stable JSON string length.
  const restBytes = JSON.stringify(restaurantSelection).length;
  const movieBytes = JSON.stringify(movieSelection).length;
  const planBytes = JSON.stringify(finalPlan).length;

  return {
    ...base,
    nodes: [
      {
        nodeId: "n1",
        componentId: "friday.restaurant",
        componentVersion: "0.1.0",
        componentBundleHash: { alg: "sha256", hex: "0000000000000000000000000000000000000000000000000000000000000000" },
        params: {
          selection: restaurantSelection,
          effectRequests: [
            {
              effectId: "e_rest_fetch",
              type: "Net.Fetch",
              args: { origin: baseOrigin, method: "GET", url: restaurantsUrl }
            },
            {
              effectId: "e_rest_save",
              type: "Store.Write",
              args: {
                namespace: "friday",
                key: "restaurant_selection",
                value: restaurantSelection,
                valueHash: restValueHash,
                bytes: restBytes
              },
              dependsOn: ["e_rest_fetch"]
            }
          ]
        }
      },
      {
        nodeId: "n2",
        componentId: "friday.movie",
        componentVersion: "0.1.0",
        componentBundleHash: { alg: "sha256", hex: "0000000000000000000000000000000000000000000000000000000000000000" },
        params: {
          selection: movieSelection,
          effectRequests: [
            {
              effectId: "e_movie_fetch",
              type: "Net.Fetch",
              args: { origin: baseOrigin, method: "GET", url: moviesUrl }
            },
            {
              effectId: "e_movie_save",
              type: "Store.Write",
              args: {
                namespace: "friday",
                key: "movie_selection",
                value: movieSelection,
                valueHash: movieValueHash,
                bytes: movieBytes
              },
              dependsOn: ["e_movie_fetch"]
            }
          ]
        }
      },
      {
        nodeId: "n3",
        componentId: "friday.schedule",
        componentVersion: "0.1.0",
        componentBundleHash: { alg: "sha256", hex: "0000000000000000000000000000000000000000000000000000000000000000" },
        params: {
          plan: finalPlan,
          effectRequests: [
            {
              effectId: "e_plan_save",
              type: "Store.Write",
              args: {
                namespace: "friday",
                key: "final_plan",
                value: finalPlan,
                valueHash: planValueHash,
                bytes: planBytes
              },
              dependsOn: ["e_rest_save", "e_movie_save"]
            },
            {
              effectId: "e_reminder",
              type: "Notify",
              args: { payload: reminderPayload, payloadHash: notifyHash },
              dependsOn: ["e_plan_save"]
            }
          ]
        }
      },
      {
        nodeId: "n4",
        componentId: "friday.map",
        componentVersion: "0.1.0",
        componentBundleHash: { alg: "sha256", hex: "0000000000000000000000000000000000000000000000000000000000000000" },
        params: {
          effectRequests: [
            {
              effectId: "e_map_fetch",
              type: "Net.Fetch",
              args: { origin: baseOrigin, method: "GET", url: mapUrl },
              dependsOn: ["e_rest_save", "e_movie_save"]
            }
          ]
        }
      }
    ],
    links: [
      { from: { nodeId: "n1", portId: "time" }, to: { nodeId: "n3", portId: "dinner_time" } },
      { from: { nodeId: "n2", portId: "time" }, to: { nodeId: "n3", portId: "movie_time" } },
      { from: { nodeId: "n1", portId: "selection" }, to: { nodeId: "n4", portId: "venues" } },
      { from: { nodeId: "n2", portId: "selection" }, to: { nodeId: "n4", portId: "venues" } }
    ]
  };
}

function parseIntentConstraints(intentText, { restaurants, movies }) {
  const t = String(intentText || "").toLowerCase();
  const excludeCuisines = new Set();
  const preferGenres = new Set();

  // "no X" / "not X" patterns for cuisines.
  const cuisineWords = uniqueLower(restaurants.map((r) => r.cuisine).filter(Boolean));
  for (const c of cuisineWords) {
    if (t.includes(`no ${c}`) || t.includes(`not ${c}`) || t.includes(`${c} yesterday`)) {
      excludeCuisines.add(c);
    }
  }

  // Simple genre preferences.
  const genreWords = uniqueLower(
    movies.flatMap((m) => Array.isArray(m.genres) ? m.genres : []).filter(Boolean)
  );
  for (const g of genreWords) {
    if (t.includes(g)) preferGenres.add(g);
  }

  // Optional origin hint, for tests/demo overrides.
  let originHint = null;
  const m = t.match(/origin\s*=\s*(https?:\/\/[^\s]+)/);
  if (m) originHint = m[1];

  return { excludeCuisines, preferGenres, originHint };
}

function uniqueLower(arr) {
  const s = new Set();
  for (const x of arr) s.add(String(x).toLowerCase());
  return Array.from(s);
}

function genreMatch(movie, preferGenres) {
  if (!movie || !preferGenres || preferGenres.size === 0) return 0;
  const gs = Array.isArray(movie.genres) ? movie.genres : [];
  for (const g of gs) if (preferGenres.has(String(g).toLowerCase())) return 1;
  return 0;
}

function pickBestShowtime(movie, cand, { restaurants, theaters, constraints }) {
  if (!movie?.showtimesIso?.length) return null;
  const rest = restaurants.find((r) => r.id === cand.restaurantId);
  const theater = theaters.find((t) => t.id === movie.theaterId) || null;
  const dinnerMinutes = Number.isFinite(rest?.avgDinnerMinutes) ? rest.avgDinnerMinutes : 70;
  const travelMin = estimateTravelMinutes(rest, theater);

  let best = null;
  let bestEnergy = Number.POSITIVE_INFINITY;
  for (const st of movie.showtimesIso) {
    const dinnerStartMs = Date.parse(cand.dinnerStartIso);
    const showMs = Date.parse(st);
    if (!Number.isFinite(dinnerStartMs) || !Number.isFinite(showMs)) continue;
    const dinnerEndMs = dinnerStartMs + dinnerMinutes * 60_000;
    const latestArrivalMs = dinnerEndMs + travelMin * 60_000;
    const slackMin = (showMs - latestArrivalMs) / 60_000;
    const e = slackMin < 0 ? 100 + (-slackMin) * 8 : Math.max(0, 30 - slackMin) * 0.05;
    if (e < bestEnergy) {
      bestEnergy = e;
      best = st;
    }
  }
  return best;
}

function estimateTravelMinutes(rest, theater) {
  const km = estimateDistanceKm(rest, theater);
  if (!Number.isFinite(km)) return 20;
  // Heuristic: 18 km/h urban.
  return Math.max(5, Math.round((km / 18) * 60));
}

function estimateDistanceKm(a, b) {
  if (!a || !b) return 0;
  const lat1 = Number(a.lat), lon1 = Number(a.lon);
  const lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return 0;
  return haversineKm(lat1, lon1, lat2, lon2);
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const a = s1 * s1 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * s2 * s2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function shiftMinutes(iso, minutes) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms + minutes * 60_000).toISOString();
}

function hashSeed32(text) {
  // Derive a stable 32-bit seed from sha256HexJSON(text) (first 8 hex chars).
  const h = sha256HexJSON(String(text || ""));
  return parseInt(h.slice(0, 8), 16) >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), 1 | x);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
