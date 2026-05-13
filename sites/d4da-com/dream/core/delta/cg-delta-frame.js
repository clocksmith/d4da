// CGDeltaFrame is the stable streaming contract from refinement.
//
// projection: "what to show" (best current discrete projection; renderer does not need to apply ops)
// ops: optional "what changed internally" (for audit/debug/replay tools)
export function assertCGDeltaFrame(frame) {
  if (!frame || typeof frame !== "object") throw new Error("CGDeltaFrame must be an object");
  if (!Number.isInteger(frame.step) || frame.step < 0) throw new Error("CGDeltaFrame.step must be >= 0 integer");
  if (!Number.isFinite(frame.energy)) throw new Error("CGDeltaFrame.energy must be finite number");
  if (!frame.violations || typeof frame.violations !== "object") throw new Error("CGDeltaFrame.violations must be object");
  if (!frame.projection || typeof frame.projection !== "object") throw new Error("CGDeltaFrame.projection must be object");
  if (frame.ops != null && !Array.isArray(frame.ops)) throw new Error("CGDeltaFrame.ops must be array when present");
  if (frame.energyBreakdown != null && typeof frame.energyBreakdown !== "object") {
    throw new Error("CGDeltaFrame.energyBreakdown must be object when present");
  }
  if (frame.synthDeltas != null && !Array.isArray(frame.synthDeltas)) {
    throw new Error("CGDeltaFrame.synthDeltas must be array when present");
  }
  if (frame.projectedTopK != null && !Array.isArray(frame.projectedTopK)) {
    throw new Error("CGDeltaFrame.projectedTopK must be array when present");
  }
}
