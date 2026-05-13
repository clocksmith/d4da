import fs from "node:fs/promises";

export function pickFidelityFloor(datasetId, floorMap, fallback) {
  if (floorMap && typeof floorMap.get === "function") {
    const v = floorMap.get(String(datasetId));
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  }
  return Number.isFinite(fallback) ? fallback : 0;
}

export function parseFidelityFloors(parsed) {
  const datasets = parsed && parsed.datasets && typeof parsed.datasets === "object"
    ? parsed.datasets
    : {};
  const out = new Map();
  for (const [id, row] of Object.entries(datasets)) {
    const f = Number(row?.floor);
    if (Number.isFinite(f) && f >= 0 && f <= 1) out.set(id, f);
  }
  return out;
}

export async function loadFidelityFloorsFile(filePath) {
  try {
    const text = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(text);
    return { floors: parseFidelityFloors(parsed), source: filePath };
  } catch (err) {
    if (err && err.code === "ENOENT") return { floors: new Map(), source: null };
    throw err;
  }
}
