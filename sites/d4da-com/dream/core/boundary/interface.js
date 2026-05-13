// Checker contract: pure + synchronous (Lean-portable).
//
// check(policy, eg, cg?) -> { kind: "accept", receipt } | { kind: "reject", trace }
export function check(_policy, _eg, _cg) {
  throw new Error("Checker not implemented");
}

