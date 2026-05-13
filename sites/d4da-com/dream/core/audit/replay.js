import { sha256HexJSON } from "../util/hash.js";

// replay: given an audit log segment and the original artifacts,
// verify that reprocessing produces identical hashes.
//
// This is the "same intent + same inputs -> same CG hash -> same EG
// -> same Receipt" proof. It does NOT re-run inference; it verifies
// the enforcement chain is deterministic given a committed CG.
export function replayEnforcementChain({ cg, policy, compileFn, checkFn, nowIso }) {
  const cgHash = sha256HexJSON(cg);
  const policyHash = sha256HexJSON(policy);

  const eg = compileFn({ cg, nowIso });
  const egHash = sha256HexJSON(eg);

  const decision = checkFn(policy, eg, null, { nowIso });
  const resultHash = decision.kind === "accept"
    ? sha256HexJSON(decision.receipt)
    : sha256HexJSON(decision.trace);

  return { cgHash, egHash, resultHash, decision };
}

// verifyReplay: run the chain twice and assert all hashes match.
export function verifyReplay({ cg, policy, compileFn, checkFn, nowIso }) {
  const a = replayEnforcementChain({ cg, policy, compileFn, checkFn, nowIso });
  const b = replayEnforcementChain({ cg, policy, compileFn, checkFn, nowIso });

  return {
    match: a.cgHash === b.cgHash && a.egHash === b.egHash && a.resultHash === b.resultHash,
    a,
    b
  };
}

// verifyAgainstLog: check that a replay produces hashes matching
// those recorded in an audit log segment.
export function verifyAgainstLog({ logSegment, cg, policy, compileFn, checkFn, nowIso }) {
  const result = replayEnforcementChain({ cg, policy, compileFn, checkFn, nowIso });

  const records = Array.isArray(logSegment?.records) ? logSegment.records : [];
  const freezeRecord = [...records].reverse().find((r) => r.kind === "freeze");
  const checkRecord = [...records].reverse().find((r) => r.kind === "check");

  const cgMatch = freezeRecord ? result.cgHash === freezeRecord.cgHash : null;
  const egMatch = checkRecord ? result.egHash === checkRecord.egHash : null;
  const resultMatch = checkRecord ? result.resultHash === checkRecord.receiptOrTraceHash : null;

  return { cgMatch, egMatch, resultMatch, result };
}
