// Number and status formatting. The rule that matters: an unknown value renders as the
// word "unknown", never as 0, a dash that reads as zero, or an empty cell.
export const UNKNOWN = 'unknown';

export function formatNumber(value, { digits = 3 } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return UNKNOWN;
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (abs >= 10) return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (abs >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: digits - 1 });
  return value.toLocaleString('en-US', { maximumSignificantDigits: digits });
}

export function formatMetric(metric) {
  if (!metric) return UNKNOWN;
  if (metric.value === null || metric.value === undefined) return UNKNOWN;
  return `${formatNumber(metric.value)}${metric.unit ? ` ${metric.unit}` : ''}`;
}

export function formatRatio(ratio) {
  if (ratio === null || ratio === undefined) return UNKNOWN;
  return `${formatNumber(ratio, { digits: 3 })}×`;
}

export function formatDate(iso) {
  if (!iso) return UNKNOWN;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toISOString().slice(0, 10);
}

export function formatDateTime(iso) {
  if (!iso) return UNKNOWN;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function text(value) {
  return value === null || value === undefined || value === '' ? UNKNOWN : String(value);
}

export function plural(count, noun, nounPlural = `${noun}s`) {
  return `${count.toLocaleString('en-US')} ${count === 1 ? noun : nounPlural}`;
}

// Shape and tone encode status alongside the text badge, so color is never the only channel.
export function validityTone(valid) {
  if (valid === true) return { tone: 'ok', shape: 'circle', label: 'comparable' };
  if (valid === false) return { tone: 'bad', shape: 'cross', label: 'not comparable' };
  return { tone: 'muted', shape: 'ring', label: 'undecided' };
}

export function executionTone(status) {
  switch (status) {
    case 'succeeded': case 'completed': return { tone: 'ok', shape: 'circle' };
    case 'failed': case 'incomplete': return { tone: 'bad', shape: 'cross' };
    case 'not-run': return { tone: 'muted', shape: 'square' };
    default: return { tone: 'muted', shape: 'ring' };
  }
}

export function claimTone(status) {
  switch (status) {
    case 'claim-ready': case 'claimable': return { tone: 'ok', shape: 'circle' };
    case 'failed': return { tone: 'bad', shape: 'cross' };
    case 'superseded-baseline': case 'withdrawn': return { tone: 'warn', shape: 'triangle' };
    case 'candidate': case 'local-comparable': return { tone: 'muted', shape: 'ring' };
    case null: case undefined: return { tone: 'muted', shape: 'square' };
    default: return { tone: 'muted', shape: 'square' };
  }
}

export function platformTone(status) {
  switch (status) {
    case 'verified': case 'benchmarked': return { tone: 'ok', shape: 'circle', word: 'pass' };
    case 'failed': return { tone: 'bad', shape: 'cross', word: 'fail' };
    case 'missing': return { tone: 'muted', shape: 'square', word: 'unmeasured' };
    default: return { tone: 'muted', shape: 'ring', word: text(status) };
  }
}

// Display names only; source metric IDs and units remain unchanged in receipts.
export function metricLabel(metric) {
  const labels = {
    decodeTokensPerSec: 'Text generation', promptTokensPerSecToFirstToken: 'Prompt processing',
    prefillTokensPerSec: 'Prompt processing', firstTokenMs: 'First token', modelLoadMs: 'Model loading',
    maxRssMiB: 'Peak memory', cpuMs: 'CPU time', complete: 'Complete operation',
    compileNs: 'Shader compilation', setupNs: 'Setup time', teardownNs: 'Cleanup time',
    cold_first_job_ms: 'First task', 'first.completion': 'First GPU completion', 'first.encode': 'First encoding',
    medianEmbeddingMs: 'Embedding time', avgEmbeddingsPerSec: 'Embedding throughput', medianRerankMs: 'Reranking time',
  };
  return labels[metric.name] ?? metric.label ?? metric.name;
}
