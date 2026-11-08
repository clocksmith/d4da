// Shared filter and selection state. Views subscribe; the URL hash mirrors filters so a
// filtered view is shareable. One selection object is shared by table, charts and detail.
const listeners = new Set();

export const state = {
  route: { name: 'explore', params: {} },
  filters: { ledger: '', implementation: '', family: '', quantization: '', backend: '', surface: '', workload: '', device: '', claim: '', execution: '', validity: '', from: '', to: '', q: '' },
  metric: 'decodeTokensPerSec',
  chart: 'scatter',
  selectedId: null,
  theme: null,
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function update(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}

export function setFilters(patch) {
  update({ filters: { ...state.filters, ...patch } });
}

export function setSelected(id) {
  if (state.selectedId !== id) update({ selectedId: id });
}

export function filtersToQuery(filters = state.filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (state.metric && state.metric !== 'decodeTokensPerSec') params.set('metric', state.metric);
  if (state.chart && state.chart !== 'scatter') params.set('chart', state.chart);
  return params.toString();
}

export function filtersFromQuery(query) {
  const params = new URLSearchParams(query);
  const filters = { ...state.filters };
  for (const key of Object.keys(filters)) filters[key] = params.get(key) ?? '';
  const metric = params.get('metric') || state.metric;
  const chart = ['scatter', 'dumbbell', 'dots', 'compat', 'status', 'timeline'].includes(params.get('chart')) ? params.get('chart') : 'scatter';
  return { filters, metric, chart };
}
