import type { FunctionComponent } from 'preact';
import { formatValue } from '../format';

export type TableSeries = {
  id: string;
  label: string;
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

export const SeriesTable: FunctionComponent<{
  series: TableSeries[];
  maxRows?: number;
}> = ({ series, maxRows = 100 }) => {
  if (series.length === 0) return null;

  const primary = series[0]!;
  const rowCount = Math.min(primary.timestamps.length, maxRows);

  return (
    <div className="d4-table-container" style={{ maxHeight: '420px', overflowY: 'auto' }}>
      <table className="d4-table">
        <thead>
          <tr style={{ position: 'sticky', top: 0, background: 'var(--d4-bg-surface)' }}>
            <th style={{ width: '180px' }}>Time (UTC)</th>
            {series.map((s) => (
              <th key={s.id} className="d4-th--right" style={{ color: s.color }}>
                {s.label}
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
                  {new Date(t).toISOString().replace('T', ' ').replace('.000Z', '')}
                </td>
                {series.map((s) => {
                  const value = asOfValue(s, t);
                  return (
                    <td key={s.id} className="d4-td--right" style={{ color: s.color }}>
                      {value === null ? 'n/a' : formatValue(value)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {primary.timestamps.length > rowCount && (
        <div className="d4-text-muted" style={{ paddingTop: 'var(--d4-space-6)', fontSize: 'var(--d4-text-sm)', textAlign: 'center' }}>
          Showing first {rowCount.toLocaleString()} of {primary.timestamps.length.toLocaleString()} rows (time-aligned ASOF)
        </div>
      )}
    </div>
  );
};
