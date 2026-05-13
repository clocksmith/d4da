import { sha256HexJSON } from "../util/hash.js";

export function defaultFreezePolicy() {
  return {
    policyId: "dream.freeze.v0",
    // Freeze when energy delta stays below this threshold for N consecutive steps.
    maxEnergyDelta: 1e-4,
    stableSteps: 5,
    // If violations are non-zero, do not freeze.
    maxViolations: 0,
    // Safety valve.
    maxSteps: 64
  };
}

export function freezePolicyHash(policy) {
  return sha256HexJSON(policy);
}

// FreezeController consumes a CGDeltaFrame stream and decides when to commit.
export function createFreezeController(policy = defaultFreezePolicy()) {
  const state = {
    policy,
    lastEnergy: null,
    stableEnergyCount: 0,
    lastProjectionHash: null,
    stableProjectionCount: 0,
    lastStep: -1,
    committed: null,
    reason: null
  };

  function observe(frame) {
    if (state.committed) return { committed: state.committed, reason: state.reason };

    state.lastStep = frame.step;
    const vCount = countViolations(frame.violations);
    if (vCount > state.policy.maxViolations) {
      // Reset stability; we continue observing.
      state.stableEnergyCount = 0;
      state.stableProjectionCount = 0;
      state.lastEnergy = frame.energy;
      state.lastProjectionHash = sha256HexJSON(frame.projection);
      return { committed: null, reason: null };
    }

    if (state.lastEnergy != null) {
      const dE = Math.abs(frame.energy - state.lastEnergy);
      state.stableEnergyCount = dE <= state.policy.maxEnergyDelta ? state.stableEnergyCount + 1 : 0;
    }
    state.lastEnergy = frame.energy;

    const projHash = sha256HexJSON(frame.projection);
    state.stableProjectionCount =
      state.lastProjectionHash && projHash === state.lastProjectionHash ? state.stableProjectionCount + 1 : 0;
    state.lastProjectionHash = projHash;

    const converged =
      state.stableEnergyCount >= state.policy.stableSteps &&
      state.stableProjectionCount >= state.policy.stableSteps;

    if (converged) {
      state.committed = frame.projection;
      state.reason = "converged";
      return { committed: state.committed, reason: state.reason };
    }

    if (frame.step >= state.policy.maxSteps) {
      state.committed = frame.projection;
      state.reason = "max_steps";
      return { committed: state.committed, reason: state.reason };
    }

    return { committed: null, reason: null };
  }

  return { state, observe };
}

function countViolations(violations) {
  if (!violations || typeof violations !== "object") return Number.POSITIVE_INFINITY;
  let total = 0;
  for (const v of Object.values(violations)) {
    if (!Number.isFinite(v)) continue;
    total += v;
  }
  return total;
}

