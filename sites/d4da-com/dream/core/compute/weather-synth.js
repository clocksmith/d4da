// core/compute/weather-synth.js
//
// Pure-JS deterministic synthetic-weather summary for the
// `weather.synth.v0` Compute.Run op. Consumes either explicit `{lat,
// lon}` in params or an upstream Location.Now outcome via
// params.sourceEffectId, plus an explicit `nowIso`, and returns a
// schema-stable weather-shaped object derived from coarse climate-zone
// rules over the input coordinates and the day-of-year.
//
// IMPORTANT: this op DOES NOT fetch real weather. Its provenance is
// marked synthetic-coarse-v0 so callers can reason about it. Real
// weather requires an upstream Net.Fetch chain to a provider such as
// api.open-meteo.com plus dynamic-URL templating, which is tracked as
// Phase 1D in docs/effect-handler-roadmap.md. Until that lands, this op
// gives the planner a real, deterministic Compute.Run to bind the
// "weather at my location" intent to.

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function readSourceCoords(value) {
  if (!value || typeof value !== "object") return null;
  const lat = isFiniteNumber(value.latitude) ? value.latitude
    : isFiniteNumber(value.lat) ? value.lat : null;
  const lon = isFiniteNumber(value.longitude) ? value.longitude
    : isFiniteNumber(value.lon) ? value.lon : null;
  if (lat == null || lon == null) return null;
  return { lat, lon };
}

function dayOfYearFromIso(iso) {
  const d = new Date(String(iso || ""));
  if (Number.isNaN(d.getTime())) return null;
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const diff = d.getTime() - start;
  return Math.floor(diff / 86400000);
}

function climateZone(lat) {
  const a = Math.abs(lat);
  if (a >= 66.5) return "polar";
  if (a >= 50) return "subpolar";
  if (a >= 35) return "temperate";
  if (a >= 23.5) return "subtropical";
  return "tropical";
}

function seasonalTempBaseC(lat, dayOfYear) {
  const zoneBase = {
    polar: -15,
    subpolar: -2,
    temperate: 12,
    subtropical: 22,
    tropical: 27
  }[climateZone(lat)];
  const hemisphereSign = lat >= 0 ? 1 : -1;
  const phase = ((dayOfYear - 172) / 365) * 2 * Math.PI;
  const swing = Math.cos(phase) * hemisphereSign * (climateZone(lat) === "tropical" ? 2 : 8);
  return zoneBase + swing;
}

function conditionForLonDay(lon, dayOfYear) {
  const conditions = ["clear", "partly_cloudy", "cloudy", "light_rain", "rain", "windy"];
  const idx = Math.abs((Math.round(lon * 1000) + dayOfYear) % conditions.length);
  return conditions[idx];
}

export function runWeatherSynth({ lat, lon, sourceCoords, nowIso } = {}) {
  let resolvedLat = isFiniteNumber(lat) ? lat : null;
  let resolvedLon = isFiniteNumber(lon) ? lon : null;
  if (resolvedLat == null || resolvedLon == null) {
    const src = readSourceCoords(sourceCoords);
    if (src) { resolvedLat = src.lat; resolvedLon = src.lon; }
  }
  if (resolvedLat == null || resolvedLon == null) {
    return { ok: false, error: { code: "weather.synth.no_location", message: "weather.synth.v0: lat/lon could not be resolved" } };
  }
  if (resolvedLat < -90 || resolvedLat > 90 || resolvedLon < -180 || resolvedLon > 180) {
    return { ok: false, error: { code: "weather.synth.invalid_coords", message: "weather.synth.v0: coords out of range" } };
  }
  const isoStr = String(nowIso || "");
  if (!isoStr) {
    return { ok: false, error: { code: "weather.synth.no_now", message: "weather.synth.v0: nowIso required" } };
  }
  const doy = dayOfYearFromIso(isoStr);
  if (doy == null) {
    return { ok: false, error: { code: "weather.synth.bad_now", message: "weather.synth.v0: nowIso unparseable" } };
  }

  const zone = climateZone(resolvedLat);
  const tempC = seasonalTempBaseC(resolvedLat, doy);
  const condition = conditionForLonDay(resolvedLon, doy);
  const humidity = zone === "tropical" ? 78 : zone === "subtropical" ? 60 : zone === "temperate" ? 55 : zone === "subpolar" ? 65 : 70;

  return {
    ok: true,
    lat: resolvedLat,
    lon: resolvedLon,
    nowIso: isoStr,
    climateZone: zone,
    tempC: Number(tempC.toFixed(2)),
    humidityPct: humidity,
    condition,
    summary: `${zone} climate, approx ${tempC.toFixed(0)}°C, ${condition.replace(/_/g, " ")}`,
    provenance: {
      method: "synthetic-coarse-v0",
      synthetic: true,
      note: "Deterministic placeholder; real weather requires Net.Fetch + provider chain (Phase 1D)."
    }
  };
}
