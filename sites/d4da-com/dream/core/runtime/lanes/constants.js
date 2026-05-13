// core/runtime/lanes/constants.js
//
// Shared lane priority constants. Keep in sync with the orchestrator's
// internal LANE_PRIORITY constant; this re-export is purely so lane
// factories don't have to reach into the orchestrator's module surface.

export const LANE_PRIORITY = Object.freeze({
  HIGH: 0,
  MEDIUM: 1,
  LOW: 2,
  IDLE: 3
});

export class LaneCancelledError extends Error {
  constructor(laneId, reason) {
    super(`lane-cancelled:${laneId}${reason ? ":" + reason : ""}`);
    this.name = "LaneCancelledError";
    this.laneId = laneId;
    this.cancelled = true;
  }
}

export function throwIfCancelled(laneId, cancel) {
  if (cancel?.cancelled) throw new LaneCancelledError(laneId, cancel.reasons?.[0]);
}

export function ensureProvider(laneId, provider, methodNames) {
  if (!provider || typeof provider !== "object") {
    throw new Error(`${laneId}: provider required`);
  }
  for (const m of methodNames) {
    if (typeof provider[m] !== "function") {
      throw new Error(`${laneId}: provider.${m} required`);
    }
  }
}
