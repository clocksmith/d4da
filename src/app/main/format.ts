export function formatValue(val: number): string {
  if (!Number.isFinite(val)) return '\u2014';
  if (Math.abs(val) >= 1_000_000) return (val / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(val) >= 1_000) return (val / 1_000).toFixed(1) + 'K';
  if (Math.abs(val) < 1) return val.toFixed(3);
  return val.toFixed(1);
}

export function formatDate(ts: number): string {
  if (!Number.isFinite(ts)) return '\u2014';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

