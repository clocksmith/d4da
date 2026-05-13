const ROLE_LIBRARY = Object.freeze({
  "source.collect": Object.freeze({
    outputKey: "items",
    status: "collected",
    itemKind: "source"
  }),
  "xform.extract": Object.freeze({
    outputKey: "signals",
    status: "extracted",
    itemKind: "signal"
  }),
  "xform.score": Object.freeze({
    outputKey: "ranked",
    status: "ranked",
    itemKind: "candidate"
  }),
  "planner.compose": Object.freeze({
    outputKey: "plan",
    status: "planned",
    itemKind: "step"
  }),
  "state.track": Object.freeze({
    outputKey: "state",
    status: "tracked",
    itemKind: "state"
  }),
  "action.handoff": Object.freeze({
    outputKey: "artifact",
    status: "ready",
    itemKind: "handoff"
  })
});

function clean(value, fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function itemForRole({ role, family, componentId, index }) {
  const spec = ROLE_LIBRARY[role];
  const label = clean(family, "dream");
  return {
    id: `${clean(componentId, role)}:${index + 1}`,
    label: `${label} ${spec.itemKind} ${index + 1}`,
    status: spec.status,
    role
  };
}

export function synthesizeBundleRoleOutcome({
  role,
  family = "",
  componentId = "",
  count = 3
} = {}) {
  const normalizedRole = clean(role);
  const spec = ROLE_LIBRARY[normalizedRole];
  if (!spec) {
    throw new Error(`synth-library: no synthesizable outcome for bundle role '${normalizedRole}'`);
  }
  const size = Math.max(1, Math.min(12, Math.floor(Number(count) || 3)));
  const items = Array.from({ length: size }, (_, index) =>
    itemForRole({ role: normalizedRole, family, componentId, index })
  );
  return {
    ok: true,
    role: normalizedRole,
    family: clean(family, "dream"),
    componentId: clean(componentId, normalizedRole),
    [spec.outputKey]: spec.outputKey === "state"
      ? { status: spec.status, items }
      : items
  };
}

export function bundleRoleSynthCoverage(roles) {
  const required = Array.from(new Set((Array.isArray(roles) ? roles : []).map((r) => clean(r)).filter(Boolean))).sort();
  const covered = Object.keys(ROLE_LIBRARY).sort();
  const missing = required.filter((role) => !ROLE_LIBRARY[role]);
  return {
    required,
    covered,
    missing,
    ok: missing.length === 0
  };
}

export { ROLE_LIBRARY as SYNTHESIZABLE_BUNDLE_ROLES };
