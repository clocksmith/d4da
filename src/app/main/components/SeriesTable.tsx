import type { FunctionComponent } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatExactValue } from '../format';

export type TableSeries = {
  id: string;
  label: string;
  unit?: string;
  color: string;
  timestamps: Float64Array;
  values: Float64Array;
};

function asOfValue(series: TableSeries, t: number): number | null {
  const timestamps = series.timestamps;
  const values = series.values;

  if (timestamps.length === 0) return null;
  if (timestamps[0]! > t) return null;

  let lo = 0;
  let hi = timestamps.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (timestamps[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  return values[lo] ?? null;
}

function escapeCsvHeader(value: string): string {
  const literal = /^[\s]*[=+@-]|^[\t\r]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(literal) ? `"${literal.replace(/"/g, '""')}"` : literal;
}

export const SeriesTable: FunctionComponent<{
  series: TableSeries[];
  maxRows?: number;
}> = ({ series, maxRows = 100 }) => {
  const [page, setPage] = useState(0);
  const timestamps = useMemo(() => {
    const times = new Set<number>();
    for (const item of series) for (const time of item.timestamps) times.add(time);
    return [...times].sort((a, b) => a - b);
  }, [series]);

  useEffect(() => setPage(0), [series]);

  if (!timestamps.length) return null;

  const start = Math.min(page * maxRows, Math.floor((timestamps.length - 1) / maxRows) * maxRows);
  const end = Math.min(start + maxRows, timestamps.length);
  const dailyMidnightOnly = timestamps.every(time => time % 86_400_000 === 0);

  const formatTimestamp = (t: number) =>
    dailyMidnightOnly
      ? new Date(t).toISOString().slice(0, 10)
      : new Date(t).toISOString();

  const downloadCsv = () => {
    const header = [
      dailyMidnightOnly ? 'date_utc' : 'timestamp_utc',
      ...series.map((s) => escapeCsvHeader(s.unit ? `${s.label} (${s.unit})` : s.label)),
    ].join(',');
    const rows: string[] = [header];
    for (const t of timestamps) {
      const cols = [
        formatTimestamp(t),
        ...series.map((s) => {
          const v = asOfValue(s, t);
          return v === null ? '' : String(v);
        }),
      ];
      rows.push(cols.join(','));
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'd4da-comparison.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div>
      <div className="d4-table-meta">
        <span className="d4-text-muted">
          Rows {start + 1}–{end} of {timestamps.length.toLocaleString()} · Latest available value on each date
        </span>
        <div className="d4-table-meta__actions">
          {timestamps.length > maxRows && (
            <>
              <button type="button" className="d4-btn d4-btn--sm" disabled={start === 0}
                onClick={() => setPage(previous => previous - 1)}>Previous</button>
              <button type="button" className="d4-btn d4-btn--sm" disabled={end === timestamps.length}
                onClick={() => setPage(previous => previous + 1)}>Next</button>
            </>
          )}
          <button
            type="button"
            className="d4-btn d4-btn--sm d4-btn--ghost"
            onClick={downloadCsv}
          >
            Download comparison CSV
          </button>
        </div>
      </div>

      <div className="d4-table-container d4-comparison-table" role="region" aria-label="Comparison values" tabIndex={0}>
        <table className="d4-table">
          <thead>
            <tr style={{ position: 'sticky', top: 0, background: 'var(--d4-bg-surface)' }}>
              <th scope="col">{dailyMidnightOnly ? 'Date (UTC)' : 'Time (UTC)'}</th>
              {series.map((s) => (
                <th scope="col" key={s.id} className="d4-th--right" style={{ color: s.color }}>
                  {s.label}{s.unit ? ` (${s.unit})` : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {timestamps.slice(start, end).map((t) => {
              return (
                <tr key={t}>
                  <td className="d4-td--mono d4-text-muted">
                    {formatTimestamp(t)}
                  </td>
                  {series.map((s) => {
                    const value = asOfValue(s, t);
                    return (
                      <td key={s.id} className="d4-td--right" style={{ color: s.color }}>
                        {value === null ? 'n/a' : formatExactValue(value)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
