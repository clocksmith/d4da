// core/compute/weather-fetch.js
//
// Pure-JS parser for the `weather.fetch.v0` Compute.Run op. Consumes an
// upstream Net.Fetch outcome whose response body is the JSON returned by
// api.open-meteo.com (or any provider with a structurally compatible
// `current_weather` block) and emits a deterministic structured weather
// summary.
//
// The op never makes network calls itself — it is a pure parser. The
// fetch is performed by an upstream Net.Fetch effect whose URL is built
// via the urlTemplate / urlTemplateBindings surface, so the request is
// receipt-bound and the policy checker has already validated origin
// allowlist + binding shape before this op runs.

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

const WEATHERCODE_DESCRIPTIONS = {
  0: "clear sky",
  1: "mainly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "depositing rime fog",
  51: "light drizzle",
  53: "drizzle",
  55: "dense drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  80: "rain showers",
  81: "heavy rain showers",
  82: "violent rain showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with heavy hail"
};

function describeWeathercode(code) {
  if (!isFiniteNumber(code)) return "unknown";
  return WEATHERCODE_DESCRIPTIONS[code] || "unknown";
}

export function runWeatherFetch({ responseText, responseJson } = {}) {
  let payload = null;
  if (responseJson && typeof responseJson === "object") {
    payload = responseJson;
  } else if (typeof responseText === "string" && responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch (err) {
      return { ok: false, error: { code: "weather.fetch.parse_failed", message: `weather.fetch.v0: response JSON parse failed: ${String(err?.message || err)}` } };
    }
  }
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: { code: "weather.fetch.no_payload", message: "weather.fetch.v0: no upstream response body resolved" } };
  }

  const cw = payload.current_weather || payload.current || null;
  if (!cw || typeof cw !== "object") {
    return { ok: false, error: { code: "weather.fetch.no_current_block", message: "weather.fetch.v0: response has no current_weather/current block" } };
  }
  const tempC = isFiniteNumber(cw.temperature)
    ? cw.temperature
    : isFiniteNumber(cw.temperature_2m) ? cw.temperature_2m : null;
  const windKph = isFiniteNumber(cw.windspeed)
    ? cw.windspeed
    : isFiniteNumber(cw.windspeed_10m) ? cw.windspeed_10m : null;
  const code = isFiniteNumber(cw.weathercode)
    ? cw.weathercode
    : isFiniteNumber(cw.weather_code) ? cw.weather_code : null;
  const condition = describeWeathercode(code);
  const observedAt = typeof cw.time === "string" ? cw.time : "";

  if (tempC == null && code == null && windKph == null) {
    return { ok: false, error: { code: "weather.fetch.empty_current", message: "weather.fetch.v0: current block contained no temperature/code/windspeed fields" } };
  }

  return {
    ok: true,
    tempC: tempC == null ? null : Number(tempC.toFixed(2)),
    windKph: windKph == null ? null : Number(windKph.toFixed(2)),
    weathercode: code,
    condition,
    observedAt,
    summary: tempC == null ? condition : `${condition}, approx ${tempC.toFixed(0)}°C`,
    provenance: {
      method: "open-meteo-current-v0",
      synthetic: false
    }
  };
}
