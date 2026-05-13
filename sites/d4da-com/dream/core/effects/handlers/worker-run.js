// Worker.Run: dispatches a Compute.Run-shaped op (opId + params) onto an
// off-main-thread worker so that long-running compute (OCR, transcription,
// embedding, large markdown/html parsing) does not block the UI.
//
// The provider seam is `workerComputeProvider`: production wiring spawns a
// dedicated Web Worker (browser) or a worker_thread (node) that mounts the
// same Compute.Run dispatch surface. Tests inject a deterministic mock
// provider that runs the op inline and returns its result. The schema is
// intentionally `args.opId` + `args.params` mirroring Compute.Run, so a
// Worker.Run effect always has an obvious peer Compute.Run effect that
// would have produced the same logical outcome.

function readUpstreamOutcome(ctx, sourceEffectId) {
  if (!sourceEffectId || !ctx?.getOutcome) return null;
  const outcome = ctx.getOutcome(String(sourceEffectId));
  if (!outcome || typeof outcome !== "object") return null;
  return outcome.value !== undefined ? outcome.value : outcome;
}

export function makeWorkerRunHandler({ workerComputeProvider = null } = {}) {
  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const opId = String(args.opId || "");
    if (!opId) {
      return { ok: false, error: { code: "worker_run.no_op", message: "Worker.Run: args.opId required" } };
    }
    if (!workerComputeProvider || typeof workerComputeProvider.run !== "function") {
      return { ok: false, error: { code: "worker_run.provider_missing", message: "Worker.Run: workerComputeProvider not configured" } };
    }
    const params = (args.params && typeof args.params === "object") ? args.params : {};
    const upstream = (typeof params.sourceEffectId === "string" && params.sourceEffectId)
      ? readUpstreamOutcome(ctx, params.sourceEffectId)
      : null;

    const timeoutMs = Number.isFinite(Number(args.timeoutMs)) ? Math.max(100, Math.floor(Number(args.timeoutMs))) : 60_000;

    let resolved = false;
    let timer = null;
    try {
      const racePromise = (async () => {
        const out = await workerComputeProvider.run({
          opId,
          params,
          upstream,
          workerScript: args.workerScript ? String(args.workerScript) : null,
          nowIso: ctx?.nowIso || new Date().toISOString()
        });
        resolved = true;
        return out;
      })();
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (!resolved) reject(new Error(`Worker.Run: timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      const out = await Promise.race([racePromise, timeoutPromise]);
      if (!out || typeof out !== "object" || typeof out.ok !== "boolean") {
        return { ok: false, error: { code: "worker_run.bad_response", message: "Worker.Run: provider must return { ok, ... }" } };
      }
      return { ...out, viaWorker: true, opId };
    } catch (err) {
      const code = String(err?.message || "").includes("timeout") ? "worker_run.timeout" : "worker_run.failed";
      return { ok: false, error: { code, message: `Worker.Run: ${String(err?.message || err)}` } };
    } finally {
      if (timer != null) clearTimeout(timer);
    }
  };
}
