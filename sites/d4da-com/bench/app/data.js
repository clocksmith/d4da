// Data access. index.json carries compact list rows; detail rows and the history
// projection load on demand. Filtering is pure so it can be tested in Node.
let indexPromise = null;
let historyPromise = null;
const detailCache = new Map();

export async function loadIndex() {
  indexPromise ??= fetch('data/index.json').then(r => { if (!r.ok) throw new Error(`index ${r.status}`); return r.json(); });
  return indexPromise;
}

export async function loadDetail(entry) {
  if (!detailCache.has(entry.id)) {
    detailCache.set(entry.id, fetch(`data/${entry.detail}`).then(r => { if (!r.ok) throw new Error(`detail ${r.status}`); return r.json(); }));
  }
  return detailCache.get(entry.id);
}

let modelsPromise = null;
export async function loadModels() {
  modelsPromise ??= fetch('data/models.json').then(r => { if (!r.ok) throw new Error(`models ${r.status}`); return r.json(); });
  return modelsPromise;
}

export async function loadHistory() {
  historyPromise ??= fetch('data/history.json').then(r => { if (!r.ok) throw new Error(`history ${r.status}`); return r.json(); }).then(decodeHistory);
  return historyPromise;
}

export function decodeHistory(packed) {
  const rows = packed.data.map(values => Object.fromEntries(packed.columns.map((col, i) => [col, values[i]])));
  return { ...packed, rows, families: packed.families };
}

export function deviceLabel(row) {
  if (row.device.gpu || row.device.os) return [row.device.gpu, row.device.os].filter(Boolean).join(' · ');
  return row.device.isolated ? 'unknown machine (isolated)' : 'unknown';
}

const within = (iso, from, to) => {
  if (!from && !to) return true;
  if (!iso) return false;
  const day = iso.slice(0, 10);
  return (!from || day >= from) && (!to || day <= to);
};

export function applyFilters(rows, filters) {
  const q = filters.q?.trim().toLowerCase();
  return rows.filter(row => {
    if (filters.ledger && row.ledger !== filters.ledger) return false;
    if (filters.implementation && row.subject.implementation !== filters.implementation) return false;
    if (filters.family && row.subject.family !== filters.family) return false;
    if (filters.quantization && (row.subject.quantization ?? 'unknown') !== filters.quantization) return false;
    if (filters.backend && (row.workload.backend ?? 'unknown') !== filters.backend) return false;
    if (filters.surface && (row.subject.surface ?? 'unknown') !== filters.surface) return false;
    if (filters.workload && (row.workload.id ?? 'unknown') !== filters.workload) return false;
    if (filters.device && deviceLabel(row) !== filters.device) return false;
    if (filters.claim && (row.status.claim ?? 'none') !== filters.claim) return false;
    if (filters.execution && (row.status.execution ?? 'none') !== filters.execution) return false;
    if (filters.validity) {
      const v = row.comparability.valid === true ? 'valid' : row.comparability.valid === false ? 'invalid' : 'undecided';
      if (v !== filters.validity) return false;
    }
    if (!within(row.clocks.executedAt, filters.from, filters.to)) return false;
    if (q) {
      const hay = [row.id, row.subject.model, row.subject.modelLabel, row.subject.implementation, row.workload.id, row.comparator?.name, row.comparator?.model].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function facets(rows) {
  const count = (pick) => {
    const m = new Map();
    for (const row of rows) { const key = pick(row) ?? 'unknown'; m.set(key, (m.get(key) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  };
  return {
    ledger: count(r => r.ledger),
    implementation: count(r => r.subject.implementation),
    family: count(r => r.subject.family),
    quantization: count(r => r.subject.quantization),
    backend: count(r => r.workload.backend),
    surface: count(r => r.subject.surface),
    workload: count(r => r.workload.id),
    device: count(r => deviceLabel(r)),
    claim: count(r => r.status.claim ?? 'none'),
    execution: count(r => r.status.execution ?? 'none'),
    validity: count(r => (r.comparability.valid === true ? 'valid' : r.comparability.valid === false ? 'invalid' : 'undecided')),
  };
}

export function metricCatalog(rows) {
  const m = new Map();
  for (const row of rows) for (const metric of row.metrics) {
    const entry = m.get(metric.name) ?? { name: metric.name, label: metric.label, unit: metric.unit, direction: metric.direction, kind: metric.kind, rows: 0, paired: 0 };
    entry.rows++;
    if (metric.comparatorValue !== null && metric.value !== null) entry.paired++;
    m.set(metric.name, entry);
  }
  return [...m.values()].sort((a, b) => b.paired - a.paired || b.rows - a.rows);
}

// Rows may be ranked against each other only inside one comparability group and only
// when both decisions are valid. Mirrors adapters/comparability.js rankable().
export function rankable(a, b) {
  return Boolean(a && b && a.comparability.group === b.comparability.group && a.comparability.valid === true && b.comparability.valid === true);
}

export function groupRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.comparability.group;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}
