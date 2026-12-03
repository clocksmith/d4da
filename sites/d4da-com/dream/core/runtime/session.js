import { assertTaskCoverage } from "./task-coverage.js";
import { createFreezeController, defaultFreezePolicy } from "../freeze/freeze-policy.js";
import { compileWithBackend } from "../graphs/compiler-backends.js";
import { checkWithBackend } from "../boundary/checker-backends.js";
import { EffectDispatcher } from "../effects/dispatcher.js";
import { bindEffectOutcomesToCG } from "./bind-effects.js";
import { repairCGFromTrace } from "./repair-from-trace.js";
import { sha256HexJSON } from "../util/hash.js";
import { commitCheck, intentRevisionHash } from "./commit-check.js";
import { isObj } from "../util/helpers.js";

// Canonical Dream runtime entrypoint:
// intent -> (optional refine) -> committed CG -> compile EG -> check -> dispatch -> hydrated CG
//
// This is the function demos/tests should call so the chain stays consistent.

function monotonicNowMs() {
  return (globalThis.performance && typeof globalThis.performance.now === "function")
    ? globalThis.performance.now()
    : null;
}

function elapsedMs(startMs) {
  const end = monotonicNowMs();
  if (!Number.isFinite(startMs) || !Number.isFinite(end)) return null;
  return Math.max(0, end - startMs);
}

export async function runIntent({
  intentText = "",
  nowIso = null,
  policy,
  manifests,

  // Provide either a committed CG (skip refine) or a refine generator.
  cgCommitted = null,
  refine = null, // async generator fn: ({ intentText, nowIso }) => AsyncIterator<CGDeltaFrame>
  freezePolicy = null,
  onFrame = null,

  taskContract = null,
  conceptGraph = null,
  prepareComposition = null,

  // Dispatch configuration
  dispatch = true,
  makeHandlers = null, // ({ cg, eg, receipt, policy, nowIso }) => handlers map
  handlers = null,
  auditLog = null,
  repairOnReject = { enabled: true, maxAttempts: 1 },
  compileFn = null,
  compileBackendId = "deterministic_js",
  compileBackendRegistry = null,
  checkFn = null,
  checkBackendId = "js",
  checkerBackendRegistry = null,

  // Optional Phase 1 revision binding. When supplied, the final receipt is
  // promoted to scope: "committed" via commitCheck, which enforces hash
  // equality against the revision (and, when present, against the
  // speculative decision). The dispatcher is then invoked with
  // `expectedIntentRevisionHash` so a superseded revision cannot be
  // dispatched. Omit for legacy untagged-receipt behavior.
  intentRevisionBinding = null,   // { revisionEntry, speculativeDecision?, envCaps? }
  envCaps = null                  // used when intentRevisionBinding is present
} = {}) {
  if (!policy) throw new Error("runIntent: policy required");
  if (!manifests) throw new Error("runIntent: manifests required");

  const createdAt = nowIso || new Date().toISOString();

  let committed = cgCommitted;
  let committedReason = "provided";

  if (!committed) {
    if (typeof refine !== "function") throw new Error("runIntent: either cgCommitted or refine() required");
    const freeze = createFreezeController({
      ...defaultFreezePolicy(),
      ...(freezePolicy || {})
    });

    let lastFrame = null;
    for await (const frame of refine({ intentText, nowIso: createdAt })) {
      lastFrame = frame;
      onFrame?.(frame);

      auditLog?.recordRefineStep?.({
        step: frame.step,
        energy: frame.energy,
        violations: frame.violations,
        projectionHash: frame.projectionHash,
        energyBreakdown: frame.energyBreakdown || null,
        synthDeltas: Array.isArray(frame.synthDeltas) ? frame.synthDeltas : null,
        nowIso: createdAt
      });

      const f = freeze.observe(frame);
      if (f.committed) {
        committed = f.committed;
        committedReason = f.reason || "freeze";
        break;
      }
    }

    if (!committed) {
      const tailHash = lastFrame?.projection ? sha256HexJSON(lastFrame.projection) : null;
      throw new Error(`runIntent: failed to commit (lastProjectionHash=${tailHash || "null"})`);
    }
  }

  const repairsEnabled =
    repairOnReject !== false && (repairOnReject == null || repairOnReject.enabled !== false);
  const repairMaxAttempts = Math.max(
    0,
    Math.min(4, Math.floor(Number((repairOnReject && repairOnReject.maxAttempts) ?? 1)))
  );

  let activeCG = committed;
  let activeEG = null;
  let activeDecision = null;
  let repairAttempt = 0;
  const repairHistory = [];
  const compileGraph = (typeof compileFn === "function")
    ? compileFn
    : ({ cg, nowIso: compileNowIso }) => compileWithBackend({
      backendId: compileBackendId,
      cg,
      manifests,
      nowIso: compileNowIso,
      ...(compileBackendRegistry ? { registry: compileBackendRegistry } : {})
    });
  const checkPolicy = (typeof checkFn === "function")
    ? checkFn
    : (policyInput, egInput, cgInput, { nowIso: checkNowIso } = {}) => checkWithBackend({
      backendId: checkBackendId,
      policy: policyInput,
      eg: egInput,
      cg: cgInput,
      nowIso: checkNowIso,
      ...(checkerBackendRegistry ? { registry: checkerBackendRegistry } : {})
    });

  while (true) {
    assertTaskCoverage({ cg: activeCG, taskContract, conceptGraph, manifests });
    await prepareComposition?.(activeCG);
    activeEG = await compileGraph({ cg: activeCG, manifests, nowIso: createdAt });
    const egHash = sha256HexJSON(activeEG);

    activeDecision = await checkPolicy(policy, activeEG, activeCG, { nowIso: createdAt });
    auditLog?.recordCheck?.({
      decision: activeDecision.kind,
      egHash,
      receiptOrTraceHash: sha256HexJSON(activeDecision.kind === "accept" ? activeDecision.receipt : activeDecision.trace),
      nowIso: createdAt,
      attempt: repairAttempt
    });

    if (activeDecision.kind !== "reject") break;
    if (!repairsEnabled || repairAttempt >= repairMaxAttempts) break;

    const repaired = repairCGFromTrace({ cg: activeCG, trace: activeDecision.trace, policy });
    if (!repaired.changed) break;

    repairAttempt += 1;
    repairHistory.push({
      attempt: repairAttempt,
      beforeCgHash: repaired.beforeCgHash,
      afterCgHash: repaired.afterCgHash,
      repairs: repaired.repairs
    });
    auditLog?.recordRepair?.({
      nowIso: createdAt,
      attempt: repairAttempt,
      beforeCgHash: repaired.beforeCgHash,
      afterCgHash: repaired.afterCgHash,
      beforeEgHash: egHash,
      repairs: repaired.repairs
    });
    activeCG = repaired.cg;
  }

  const cgHash = sha256HexJSON(activeCG);
  auditLog?.recordFreeze?.({ cgHash, freezeReason: committedReason, nowIso: createdAt });
  const commitInfo = {
    cgHash,
    freezeReason: committedReason,
    ...(repairHistory.length ? { repairAttempts: repairHistory.length } : {})
  };

  if (activeDecision.kind === "reject") {
    return {
      intentText,
      nowIso: createdAt,
      commitInfo,
      committedCG: activeCG,
      eg: activeEG,
      decision: activeDecision,
      trace: activeDecision.trace,
      ...(repairHistory.length ? { repairs: repairHistory } : {})
    };
  }

  const uncommittedReceipt = activeDecision.receipt;

  // When the caller supplies a revision binding, upgrade the receipt to
  // scope: "committed" via commitCheck so dispatch can enforce
  // expectedIntentRevisionHash. Failure here is a reject — the speculative
  // draft's binding didn't match, or runtime policy/env drifted, so the side
  // effect chain must not fire.
  let committedReceipt = null;
  let expectedRevisionHashHex = null;
  let commitRejection = null;
  if (isObj(intentRevisionBinding) && isObj(intentRevisionBinding.revisionEntry)) {
    const committed = await commitCheck({
      revisionEntry: intentRevisionBinding.revisionEntry,
      compositionGraph: activeCG,
      effectGraph: activeEG,
      policy,
      envCaps: intentRevisionBinding.envCaps ?? envCaps ?? null,
      checkBackendId,
      speculativeDecision: intentRevisionBinding.speculativeDecision || null,
      nowIso: createdAt
    });
    if (committed.status !== "accept") {
      commitRejection = committed;
    } else {
      committedReceipt = committed.receipt;
      expectedRevisionHashHex = committedReceipt.inputs.intentRevisionHash;
      auditLog?.recordCheck?.({
        decision: "commit_check",
        egHash: committedReceipt.inputs.effectGraphHash,
        receiptOrTraceHash: sha256HexJSON(committedReceipt),
        nowIso: createdAt,
        attempt: repairAttempt + 1
      });
    }
  }

  if (commitRejection) {
    return {
      intentText,
      nowIso: createdAt,
      commitInfo,
      committedCG: activeCG,
      eg: activeEG,
      decision: activeDecision,
      commitRejection,
      ...(repairHistory.length ? { repairs: repairHistory } : {})
    };
  }

  const receipt = committedReceipt || uncommittedReceipt;

  if (!dispatch) {
    return {
      intentText,
      nowIso: createdAt,
      commitInfo,
      committedCG: activeCG,
      eg: activeEG,
      decision: activeDecision,
      receipt
    };
  }

  let effHandlers = handlers;
  if (typeof makeHandlers === "function") {
    effHandlers = await makeHandlers({ cg: activeCG, eg: activeEG, receipt, policy, nowIso: createdAt });
  }
  if (!effHandlers) throw new Error("runIntent: dispatch requested but no handlers provided");

  const dispatcher = new EffectDispatcher({ handlers: effHandlers });
  const dispatchStartedAt = monotonicNowMs();
  const outcomes = await dispatcher.dispatch({
    policy,
    eg: activeEG,
    receipt,
    ...(expectedRevisionHashHex ? { expectedIntentRevisionHash: expectedRevisionHashHex } : {})
  });
  const dispatchMs = elapsedMs(dispatchStartedAt);
  auditLog?.recordDispatch?.({ outcomes, nowIso: createdAt });

  const hydratedCG = bindEffectOutcomesToCG({ cg: activeCG, outcomes, nowIso: createdAt });

  return {
    intentText,
    nowIso: createdAt,
    commitInfo,
    committedCG: activeCG,
    eg: activeEG,
    decision: activeDecision,
    receipt,
    outcomes,
    hydratedCG,
    runtimeMetrics: { dispatchMs },
    ...(repairHistory.length ? { repairs: repairHistory } : {})
  };
}
