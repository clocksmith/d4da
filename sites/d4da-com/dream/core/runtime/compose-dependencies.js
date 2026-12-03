// Complete a ranked proposal with admitted producers before filling spare slots.
// Search is bounded by the caller's node budget and the finite candidate pool.
export function completeCandidateDependencies({ selected, ranked, maxNodes }) {
  const key = (row) => `${row.componentId}@${row.version}`;
  const costs = new Map(ranked.map(row => [key(row), row.manifest?.recipe?.nodes.length || 1]));
  const cost = (keys) => [...keys].reduce((sum, id) => sum + (costs.get(id) || 1), 0);
  const ports = (row, direction) => (row.manifest?.ports || []).filter((p) => p.direction === direction);
  function add(row, chosen, visiting) {
    const id = key(row);
    if (visiting.has(id)) return null;
    if (chosen.has(id)) return chosen;
    if (cost(chosen.keys()) + cost(visiting) + costs.get(id) > maxNodes) return null;
    const pending = new Set(visiting).add(id);
    let next = new Map(chosen);
    for (const input of ports(row, "in")) {
      if ([...next.values()].some((p) => ports(p, "out").some((out) => out.type === input.type))) continue;
      let resolved = null;
      for (const provider of ranked) {
        if (!ports(provider, "out").some((out) => out.type === input.type)) continue;
        resolved = add(provider, next, pending);
        if (resolved) break;
      }
      if (!resolved) return null;
      next = resolved;
    }
    if (cost(next.keys()) + costs.get(id) > maxNodes) return null;
    next.set(id, row);
    return next;
  }
  let chosen = new Map();
  for (const row of selected) {
    const next = add(row, chosen, new Set());
    if (next) chosen = next;
  }
  return [...chosen.values()];
}
