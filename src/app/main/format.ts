export function formatValue(val: number): string {
  if (!Number.isFinite(val)) return '\u2014';
  if (Math.abs(val) >= 1_000_000) return (val / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(val) >= 1_000) return (val / 1_000).toFixed(1) + 'K';
  if (Math.abs(val) < 1) return val.toFixed(3);
  return val.toFixed(1);
}

const EXACT_NUMBER_FMT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 3,
});

export function formatExactValue(val: number): string {
  if (!Number.isFinite(val)) return '\u2014';
  return EXACT_NUMBER_FMT.format(val);
}

export function formatDate(ts: number): string {
  if (!Number.isFinite(ts)) return '\u2014';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatShortTickDate(ts: number, showYear: boolean): string {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(showYear ? { year: '2-digit' as const } : {}),
    timeZone: 'UTC',
  });
}

