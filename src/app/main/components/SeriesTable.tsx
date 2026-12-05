import type { FunctionComponent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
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

function escapeCsvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export const SeriesTable: FunctionComponent<{
  series: TableSeries[];
  maxRows?: number;
}> = ({ series, maxRows = 100 }) => {
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setShowAll(false);
  }, [series]);

  if (series.length === 0) return null;

  const primary = series[0]!;
  const totalRows = primary.timestamps.length;
  const rowCount = showAll ? totalRows : Math.min(totalRows, maxRows);

  let dailyMidnightOnly = true;
  for (let i = 0; i < totalRows; i++) {
    if (primary.timestamps[i]! % 86_400_000 !== 0) {
      dailyMidnightOnly = false;
      break;
    }
  }

  const formatTimestamp = (t: number) =>
    dailyMidnightOnly
      ? new Date(t).toISOString().slice(0, 10)
      : new Date(t).toISOString().replace('T', ' ').replace('.000Z', '');

  const downloadCsv = () => {
    const header = [
      dailyMidnightOnly ? 'date_utc' : 'timestamp_utc',
      ...series.map((s) => escapeCsvCell(s.unit ? `${s.label} (${s.unit})` : s.label)),
    ].join(',');
    const rows: string[] = [header];
    for (let i = 0; i < totalRows; i++) {
      const t = primary.timestamps[i]!;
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
          Showing {rowCount === totalRows ? `all ${totalRows.toLocaleString()}` : `1–${rowCount.toLocaleString()} of ${totalRows.toLocaleString()}`} rows
        </span>
        <div className="d4-table-meta__actions">
          {totalRows > maxRows && !showAll && (
            <button
              type="button"
              className="d4-btn d4-btn--sm"
              onClick={() => setShowAll(true)}
            >
              Show all {totalRows.toLocaleString()} rows
            </button>
          )}
          <button
            type="button"
            className="d4-btn d4-btn--sm d4-btn--ghost"
            onClick={downloadCsv}
          >
            Download CSV
          </button>
        </div>
      </div>

      <div className="d4-table-container" style={{ maxHeight: '420px', overflowY: 'auto' }}>
        <table className="d4-table">
          <thead>
            <tr style={{ position: 'sticky', top: 0, background: 'var(--d4-bg-surface)' }}>
              <th style={{ width: '150px' }}>{dailyMidnightOnly ? 'Date (UTC)' : 'Time (UTC)'}</th>
              {series.map((s) => (
                <th key={s.id} className="d4-th--right" style={{ color: s.color }}>
                  {s.label}{s.unit ? ` (${s.unit})` : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rowCount }).map((_, i) => {
              const t = primary.timestamps[i]!;
              return (
                <tr key={i}>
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
