// core/effects/cost-meter.js
//
// Per-intent cost meter: aggregates network bytes, capture seconds, and
// compute work units per effect dispatch. Each handler outcome is sniffed
// for declared cost dimensions; the meter keeps running totals that the
// audit log can attach to a receipt or an audit event for a coherent
// "this dream cost the user X" view.
//
// Cost contract: an outcome may carry a `_cost` field shaped:
//   { networkBytes?: number, captureSeconds?: number, computeUnits?: number }
// Handlers can also expose costs implicitly: Net.Fetch sets `bytesBase64`
// (length / 1.33) so the meter can derive networkBytes if `_cost` absent.

const ZERO = Object.freeze({ networkBytes: 0, captureSeconds: 0, computeUnits: 0 });

function isFiniteNumber(n) { return typeof n === "number" && Number.isFinite(n); }

function deriveImplicitCost(effectType, outcome) {
  if (!outcome || typeof outcome !== "object") return ZERO;
  if (effectType === "Net.Fetch" && typeof outcome.bytesBase64 === "string") {
    const bytes = Math.floor(outcome.bytesBase64.length * 0.75); // base64 inflation factor
    return { networkBytes: bytes, captureSeconds: 0, computeUnits: 0 };
  }
  if ((effectType === "Capture.Photo" || effectType === "Capture.Audio" || effectType === "Capture.Video") && isFiniteNumber(outcome.bytes)) {
    return { networkBytes: 0, captureSeconds: isFiniteNumber(outcome.durationMs) ? outcome.durationMs / 1000 : 0, computeUnits: 0 };
  }
  if (effectType === "Compute.Run" && outcome?.viaWorker) {
    return { networkBytes: 0, captureSeconds: 0, computeUnits: 1 };
  }
  return ZERO;
}

export class CostMeter {
  constructor() {
    this._byEffectId = new Map();
    this._totals = { networkBytes: 0, captureSeconds: 0, computeUnits: 0 };
  }

  record({ effectId, type, outcome }) {
    const declared = outcome?._cost && typeof outcome._cost === "object" ? outcome._cost : null;
    const derived = deriveImplicitCost(type, outcome);
    const merged = {
      networkBytes: isFiniteNumber(declared?.networkBytes) ? declared.networkBytes : (derived.networkBytes || 0),
      captureSeconds: isFiniteNumber(declared?.captureSeconds) ? declared.captureSeconds : (derived.captureSeconds || 0),
      computeUnits: isFiniteNumber(declared?.computeUnits) ? declared.computeUnits : (derived.computeUnits || 0)
    };
    if (effectId) this._byEffectId.set(String(effectId), merged);
    this._totals.networkBytes += merged.networkBytes;
    this._totals.captureSeconds += merged.captureSeconds;
    this._totals.computeUnits += merged.computeUnits;
    return merged;
  }

  totals() { return { ...this._totals }; }
  byEffect() { return Object.fromEntries(this._byEffectId.entries()); }
}
