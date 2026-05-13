// core/compute/geo-haversine.js
//
// Pure-JS haversine distance + initial bearing for the `geo.haversine.v0`
// Compute.Run op. Consumes either an explicit `{lat, lon}` pair in
// params or an upstream Location.Now outcome via params.sourceEffectId,
// plus a target `{targetLat, targetLon, label?}`, and returns
// `{ distanceKm, bearingDeg, label }`.

const EARTH_RADIUS_KM = 6371.0088;

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function toRad(deg) { return (deg * Math.PI) / 180; }
function toDeg(rad) { return (rad * 180) / Math.PI; }

function readSourceCoords(value) {
  if (!value || typeof value !== "object") return null;
  const lat = isFiniteNumber(value.latitude) ? value.latitude
    : isFiniteNumber(value.lat) ? value.lat : null;
  const lon = isFiniteNumber(value.longitude) ? value.longitude
    : isFiniteNumber(value.lon) ? value.lon : null;
  if (lat == null || lon == null) return null;
  return { lat, lon };
}

export function runGeoHaversine({ lat, lon, sourceCoords, targetLat, targetLon, label, nowIso } = {}) {
  let originLat = isFiniteNumber(lat) ? lat : null;
  let originLon = isFiniteNumber(lon) ? lon : null;
  if (originLat == null || originLon == null) {
    const src = readSourceCoords(sourceCoords);
    if (src) { originLat = src.lat; originLon = src.lon; }
  }
  if (originLat == null || originLon == null) {
    return { ok: false, error: { code: "geo.haversine.no_origin", message: "geo.haversine.v0: origin lat/lon could not be resolved" } };
  }
  if (!isFiniteNumber(targetLat) || !isFiniteNumber(targetLon)) {
    return { ok: false, error: { code: "geo.haversine.no_target", message: "geo.haversine.v0: targetLat/targetLon required" } };
  }
  if (originLat < -90 || originLat > 90 || targetLat < -90 || targetLat > 90) {
    return { ok: false, error: { code: "geo.haversine.invalid_lat", message: "geo.haversine.v0: lat outside [-90,90]" } };
  }
  if (originLon < -180 || originLon > 180 || targetLon < -180 || targetLon > 180) {
    return { ok: false, error: { code: "geo.haversine.invalid_lon", message: "geo.haversine.v0: lon outside [-180,180]" } };
  }

  const phi1 = toRad(originLat);
  const phi2 = toRad(targetLat);
  const dPhi = toRad(targetLat - originLat);
  const dLambda = toRad(targetLon - originLon);
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceKm = EARTH_RADIUS_KM * c;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  const bearingDeg = (toDeg(theta) + 360) % 360;

  return {
    ok: true,
    origin: { lat: originLat, lon: originLon },
    target: { lat: targetLat, lon: targetLon },
    distanceKm: Number(distanceKm.toFixed(6)),
    bearingDeg: Number(bearingDeg.toFixed(4)),
    label: typeof label === "string" ? label : "",
    nowIso: typeof nowIso === "string" ? nowIso : "",
    provenance: { method: "haversine-v0", deterministic: true }
  };
}
