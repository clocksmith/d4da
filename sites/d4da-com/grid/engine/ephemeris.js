const DEG = Math.PI / 180;

export function julianDate(d = new Date()) {
  const ts = d.getTime();
  return ts / 86400000 + 2440587.5;
}

function fract(x) { return x - Math.floor(x); }

export function sunDirection({ date = new Date(), latitudeDeg = 40, longitudeDeg = -74 } = {}) {
  const jd = julianDate(date);
  const n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) * DEG;
  const g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG;
  const epsilon = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(epsilon) * Math.sin(lambda));

  const gmst = (18.697374558 + 24.06570982441908 * n);
  const lst = (gmst + longitudeDeg / 15) * 15 * DEG;
  const ha = lst - ra;

  const lat = latitudeDeg * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const alt = Math.asin(sinAlt);
  const cosAz = (Math.sin(dec) - Math.sin(alt) * Math.sin(lat)) / (Math.cos(alt) * Math.cos(lat));
  const sinAz = -Math.cos(dec) * Math.sin(ha) / Math.cos(alt);
  const az = Math.atan2(sinAz, cosAz);

  return [
    Math.cos(alt) * Math.sin(az),
    Math.sin(alt),
    Math.cos(alt) * Math.cos(az),
  ];
}

export function moonDirection({ date = new Date(), latitudeDeg = 40, longitudeDeg = -74 } = {}) {
  const jd = julianDate(date);
  const T = (jd - 2451545.0) / 36525;
  const L0 = (218.3164477 + 481267.88123421 * T) * DEG;
  const M = (134.9633964 + 477198.8675055 * T) * DEG;
  const lambda = L0 + (6.289 * Math.sin(M)) * DEG;
  const beta = (5.128 * Math.sin((93.272 + 483202.0175233 * T) * DEG)) * DEG;
  const epsilon = (23.439 - 0.0000004 * (jd - 2451545.0)) * DEG;
  const ra = Math.atan2(Math.sin(lambda) * Math.cos(epsilon) - Math.tan(beta) * Math.sin(epsilon), Math.cos(lambda));
  const dec = Math.asin(Math.sin(beta) * Math.cos(epsilon) + Math.cos(beta) * Math.sin(epsilon) * Math.sin(lambda));

  const gmst = (18.697374558 + 24.06570982441908 * (jd - 2451545.0));
  const lst = (gmst + longitudeDeg / 15) * 15 * DEG;
  const ha = lst - ra;
  const lat = latitudeDeg * DEG;
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.cos(dec) * Math.sin(ha), Math.sin(dec) - Math.sin(alt) * Math.sin(lat));

  return [
    Math.cos(alt) * Math.sin(az),
    Math.sin(alt),
    Math.cos(alt) * Math.cos(az),
  ];
}

export function moonPhase(date = new Date()) {
  const jd = julianDate(date);
  const cycles = (jd - 2451550.1) / 29.530588853;
  return fract(cycles);
}

export function timeOfDayFromSun(direction) {
  const altitude = Math.asin(Math.max(-1, Math.min(1, direction[1])));
  const altDeg = altitude / DEG;
  if (altDeg > 50) return 'noon';
  if (altDeg > 10) return 'afternoon';
  if (altDeg > -3) return 'dawn';
  if (altDeg > -12) return 'dusk';
  if (altDeg > -18) return 'twilight';
  return 'night';
}
