/**
 * Correlation Panel Component
 *
 * Displays correlation analysis between loaded time-series data.
 * Features:
 * - Pearson correlation matrix
 * - Lagged correlation detection
 * - "Surprise Me" feature to find unexpected correlations
 * - Visual correlation bars
 */

import type { FunctionComponent } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import type { CanvasSeries } from './MultiSeriesCanvas';

// =============================================================================
// Types
// =============================================================================

export interface CorrelationResult {
  seriesA: string;
  seriesB: string;
  labelA: string;
  labelB: string;
  correlation: number;
  pValue: number;
  lag: number;  // Optimal lag in data points (positive = A leads B)
  lagCorrelation: number;  // Correlation at optimal lag
  surpriseScore: number;  // How unexpected (0-1, higher = more surprising)
}

export interface CorrelationPanelProps {
  series: CanvasSeries[];
  onSelectPair?: (seriesA: string, seriesB: string) => void;
  onAddSuggested?: (feedName: string) => void;
}

// =============================================================================
// Statistics Functions
// =============================================================================

/**
 * Calculate Pearson correlation coefficient.
 */
function pearsonCorrelation(x: Float64Array, y: Float64Array): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return 0;

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += x[i]!;
    sumY += y[i]!;
    sumXY += x[i]! * y[i]!;
    sumX2 += x[i]! * x[i]!;
    sumY2 += y[i]! * y[i]!;
  }

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

  if (denominator === 0) return 0;
  return numerator / denominator;
}

/**
 * Approximate p-value for correlation (two-tailed).
 */
function correlationPValue(r: number, n: number): number {
  if (n < 3) return 1;
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  // Approximate using normal distribution for large n
  const df = n - 2;
  const absT = Math.abs(t);
  // Simple approximation
  const p = Math.exp(-0.5 * absT * absT / df) * 2;
  return Math.min(1, Math.max(0, p));
}

/**
 * Find optimal lag between two series.
 * Returns the lag (in data points) that maximizes correlation.
 * Positive lag means x leads y.
 */
function findOptimalLag(
  x: Float64Array,
  y: Float64Array,
  maxLag: number = 30
): { lag: number; correlation: number } {
  const n = Math.min(x.length, y.length);
  if (n < maxLag + 10) maxLag = Math.max(1, Math.floor(n / 4));

  let bestLag = 0;
  let bestCorr = pearsonCorrelation(x, y);

  for (let lag = 1; lag <= maxLag; lag++) {
    // x leads y (x shifted forward)
    const xSlice = x.slice(0, n - lag);
    const ySlice = y.slice(lag);
    const corr = pearsonCorrelation(xSlice, ySlice);

    if (Math.abs(corr) > Math.abs(bestCorr)) {
      bestCorr = corr;
      bestLag = lag;
    }

    // y leads x (y shifted forward)
    const xSlice2 = x.slice(lag);
    const ySlice2 = y.slice(0, n - lag);
    const corr2 = pearsonCorrelation(xSlice2, ySlice2);

    if (Math.abs(corr2) > Math.abs(bestCorr)) {
      bestCorr = corr2;
      bestLag = -lag;
    }
  }

  return { lag: bestLag, correlation: bestCorr };
}

/**
 * Calculate surprise score for a correlation.
 * High surprise = strong correlation between unrelated categories.
 */
function calculateSurpriseScore(
  labelA: string,
  labelB: string,
  correlation: number
): number {
  const absCorr = Math.abs(correlation);

  // Define category keywords
  const categories: Record<string, string[]> = {
    crypto: ['bitcoin', 'btc', 'eth', 'ethereum', 'crypto', 'sol', 'ada', 'doge'],
    macro: ['gdp', 'fed', 'cpi', 'inflation', 'unemployment', 'rate', 'payroll'],
    health: ['cdc', 'flu', 'covid', 'mortality', 'ili', 'health'],
    weather: ['temperature', 'weather', 'hdd', 'cdd', 'degree', 'noaa'],
    earthquake: ['earthquake', 'usgs', 'seismic', 'magnitude'],
    social: ['wikipedia', 'interest', 'github', 'pageview'],
    prediction: ['manifold', 'polymarket', 'election', 'prediction'],
    air: ['aqi', 'air', 'quality', 'epa', 'pollution'],
  };

  // Find categories for each label
  const getCats = (label: string): string[] => {
    const lower = label.toLowerCase();
    return Object.entries(categories)
      .filter(([, keywords]) => keywords.some(k => lower.includes(k)))
      .map(([cat]) => cat);
  };

  const catsA = getCats(labelA);
  const catsB = getCats(labelB);

  // Same category = less surprising
  const sharedCats = catsA.filter(c => catsB.includes(c));
  const categoryDiff = sharedCats.length === 0 ? 1 : 0.3;

  // Strong correlation + different categories = high surprise
  return absCorr * categoryDiff;
}

/**
 * Align two series by timestamp and resample to common grid.
 */
function alignSeries(
  seriesA: CanvasSeries,
  seriesB: CanvasSeries
): { valuesA: Float64Array; valuesB: Float64Array } {
  // Find overlapping time range
  const startA = seriesA.timestamps[0]!;
  const endA = seriesA.timestamps[seriesA.timestamps.length - 1]!;
  const startB = seriesB.timestamps[0]!;
  const endB = seriesB.timestamps[seriesB.timestamps.length - 1]!;

  const start = Math.max(startA, startB);
  const end = Math.min(endA, endB);

  if (start >= end) {
    return { valuesA: new Float64Array(0), valuesB: new Float64Array(0) };
  }

  // Resample to common grid (use smaller of the two lengths)
  const numPoints = Math.min(
    seriesA.timestamps.length,
    seriesB.timestamps.length,
    1000  // Cap for performance
  );

  const valuesA = new Float64Array(numPoints);
  const valuesB = new Float64Array(numPoints);

  for (let i = 0; i < numPoints; i++) {
    const t = start + (end - start) * (i / (numPoints - 1));

    // Linear interpolation for series A
    let idxA = 0;
    while (idxA < seriesA.timestamps.length - 1 && seriesA.timestamps[idxA + 1]! < t) {
      idxA++;
    }
    if (idxA >= seriesA.timestamps.length - 1) {
      valuesA[i] = seriesA.values[seriesA.values.length - 1]!;
    } else {
      const t0 = seriesA.timestamps[idxA]!;
      const t1 = seriesA.timestamps[idxA + 1]!;
      const v0 = seriesA.values[idxA]!;
      const v1 = seriesA.values[idxA + 1]!;
      valuesA[i] = v0 + (v1 - v0) * ((t - t0) / (t1 - t0));
    }

    // Linear interpolation for series B
    let idxB = 0;
    while (idxB < seriesB.timestamps.length - 1 && seriesB.timestamps[idxB + 1]! < t) {
      idxB++;
    }
    if (idxB >= seriesB.timestamps.length - 1) {
      valuesB[i] = seriesB.values[seriesB.values.length - 1]!;
    } else {
      const t0 = seriesB.timestamps[idxB]!;
      const t1 = seriesB.timestamps[idxB + 1]!;
      const v0 = seriesB.values[idxB]!;
      const v1 = seriesB.values[idxB + 1]!;
      valuesB[i] = v0 + (v1 - v0) * ((t - t0) / (t1 - t0));
    }
  }

  return { valuesA, valuesB };
}

// =============================================================================
// Component
// =============================================================================

export const CorrelationPanel: FunctionComponent<CorrelationPanelProps> = ({
  series,
  onSelectPair,
  onAddSuggested,
}) => {
  const [sortBy, setSortBy] = useState<'correlation' | 'surprise' | 'lag'>('correlation');
  const [showOnlySignificant, setShowOnlySignificant] = useState(false);
  const [selectedPair, setSelectedPair] = useState<string | null>(null);

  // Calculate all pairwise correlations
  const correlations = useMemo(() => {
    if (series.length < 2) return [];

    const results: CorrelationResult[] = [];

    for (let i = 0; i < series.length; i++) {
      for (let j = i + 1; j < series.length; j++) {
        const seriesA = series[i]!;
        const seriesB = series[j]!;

        const { valuesA, valuesB } = alignSeries(seriesA, seriesB);
        if (valuesA.length < 10) continue;

        const correlation = pearsonCorrelation(valuesA, valuesB);
        const pValue = correlationPValue(correlation, valuesA.length);
        const { lag, correlation: lagCorrelation } = findOptimalLag(valuesA, valuesB);
        const surpriseScore = calculateSurpriseScore(seriesA.label, seriesB.label, correlation);

        results.push({
          seriesA: seriesA.id,
          seriesB: seriesB.id,
          labelA: seriesA.label,
          labelB: seriesB.label,
          correlation,
          pValue,
          lag,
          lagCorrelation,
          surpriseScore,
        });
      }
    }

    return results;
  }, [series]);

  // Sort and filter correlations
  const sortedCorrelations = useMemo(() => {
    let filtered = correlations;

    if (showOnlySignificant) {
      filtered = filtered.filter(c => c.pValue < 0.05 && Math.abs(c.correlation) > 0.3);
    }

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'correlation':
          return Math.abs(b.correlation) - Math.abs(a.correlation);
        case 'surprise':
          return b.surpriseScore - a.surpriseScore;
        case 'lag':
          return Math.abs(b.lag) - Math.abs(a.lag);
        default:
          return 0;
      }
    });
  }, [correlations, sortBy, showOnlySignificant]);

  // Handle surprise button
  const handleSurpriseMe = useCallback(() => {
    const surprising = correlations
      .filter(c => Math.abs(c.correlation) > 0.4 && c.surpriseScore > 0.3)
      .sort((a, b) => b.surpriseScore - a.surpriseScore);

    if (surprising.length > 0) {
      const top = surprising[0]!;
      setSelectedPair(`${top.seriesA}:${top.seriesB}`);
      onSelectPair?.(top.seriesA, top.seriesB);
    }
  }, [correlations, onSelectPair]);

  // Format correlation value
  const formatCorr = (r: number) => {
    const sign = r >= 0 ? '+' : '';
    return sign + r.toFixed(2);
  };

  // Get color for correlation
  const getCorrelationColor = (r: number) => {
    const abs = Math.abs(r);
    if (abs < 0.3) return 'var(--d4-text-muted)';
    if (r > 0) return abs > 0.7 ? '#00ff00' : '#7fff7f';
    return abs > 0.7 ? '#ff0000' : '#ff7f7f';
  };

  // Get bar width for correlation
  const getBarWidth = (r: number) => `${Math.abs(r) * 100}%`;

  if (series.length < 2) {
    return (
      <div style={{
        padding: '16px',
        border: '1px solid var(--d4-border-subtle)',
        borderRadius: 'var(--d4-radius-md)',
        backgroundColor: 'var(--d4-bg-surface)',
      }}>
        <h3 style={{ margin: '0 0 8px 0', color: 'var(--d4-text-primary)', fontSize: '14px' }}>
          Correlation Explorer
        </h3>
        <p style={{ margin: 0, color: 'var(--d4-text-muted)', fontSize: '12px' }}>
          Load at least 2 data series to analyze correlations.
        </p>
      </div>
    );
  }

  return (
    <div style={{
      padding: '12px',
      border: '1px solid var(--d4-border-subtle)',
      borderRadius: 'var(--d4-radius-md)',
      backgroundColor: 'var(--d4-bg-surface)',
      maxHeight: '400px',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '12px',
        flexWrap: 'wrap',
        gap: '8px',
      }}>
        <h3 style={{ margin: 0, color: 'var(--d4-text-primary)', fontSize: '14px' }}>
          Correlation Explorer
        </h3>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {/* Sort dropdown */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy((e.target as HTMLSelectElement).value as any)}
            style={{
              padding: '4px 8px',
              fontSize: '11px',
              backgroundColor: 'var(--d4-bg-elevated)',
              border: '1px solid var(--d4-border-subtle)',
              borderRadius: 'var(--d4-radius-sm)',
              color: 'var(--d4-text-primary)',
              cursor: 'pointer',
            }}
          >
            <option value="correlation">By Correlation</option>
            <option value="surprise">By Surprise</option>
            <option value="lag">By Lead/Lag</option>
          </select>

          {/* Significant only toggle */}
          <label style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11px',
            color: 'var(--d4-text-secondary)',
            cursor: 'pointer',
          }}>
            <input
              type="checkbox"
              checked={showOnlySignificant}
              onChange={(e) => setShowOnlySignificant((e.target as HTMLInputElement).checked)}
              style={{ cursor: 'pointer' }}
            />
            Significant only
          </label>

          {/* Surprise Me button */}
          <button
            onClick={handleSurpriseMe}
            style={{
              padding: '4px 12px',
              fontSize: '11px',
              fontWeight: 600,
              backgroundColor: 'var(--d4-accent-primary)',
              border: 'none',
              borderRadius: 'var(--d4-radius-sm)',
              color: '#000',
              cursor: 'pointer',
            }}
          >
            Surprise Me
          </button>
        </div>
      </div>

      {/* Correlation list */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        overflowX: 'hidden',
      }}>
        {sortedCorrelations.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--d4-text-muted)', fontSize: '12px' }}>
            No correlations found with current filters.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {sortedCorrelations.slice(0, 20).map((c, idx) => {
              const pairKey = `${c.seriesA}:${c.seriesB}`;
              const isSelected = selectedPair === pairKey;

              return (
                <div
                  key={pairKey}
                  onClick={() => {
                    setSelectedPair(pairKey);
                    onSelectPair?.(c.seriesA, c.seriesB);
                  }}
                  style={{
                    padding: '8px',
                    backgroundColor: isSelected
                      ? 'rgba(218, 249, 2, 0.1)'
                      : 'var(--d4-bg-elevated)',
                    border: isSelected
                      ? '1px solid var(--d4-accent-primary)'
                      : '1px solid transparent',
                    borderRadius: 'var(--d4-radius-sm)',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s',
                  }}
                >
                  {/* Series labels */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '4px',
                  }}>
                    <span style={{
                      fontSize: '11px',
                      color: 'var(--d4-text-primary)',
                      fontWeight: 500,
                    }}>
                      {c.labelA} <span style={{ color: 'var(--d4-text-muted)' }}>vs</span> {c.labelB}
                    </span>
                    <span style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      fontFamily: 'monospace',
                      color: getCorrelationColor(c.correlation),
                    }}>
                      {formatCorr(c.correlation)}
                    </span>
                  </div>

                  {/* Correlation bar */}
                  <div style={{
                    height: '4px',
                    backgroundColor: 'var(--d4-bg-base)',
                    borderRadius: '2px',
                    overflow: 'hidden',
                    marginBottom: '4px',
                  }}>
                    <div style={{
                      width: getBarWidth(c.correlation),
                      height: '100%',
                      backgroundColor: getCorrelationColor(c.correlation),
                      marginLeft: c.correlation < 0 ? `${(1 - Math.abs(c.correlation)) * 50}%` : '50%',
                      transition: 'width 0.3s',
                    }} />
                  </div>

                  {/* Metadata row */}
                  <div style={{
                    display: 'flex',
                    gap: '12px',
                    fontSize: '10px',
                    color: 'var(--d4-text-muted)',
                  }}>
                    {c.lag !== 0 && (
                      <span>
                        Lead: {c.lag > 0 ? `${c.labelA} by ${c.lag}` : `${c.labelB} by ${-c.lag}`}
                      </span>
                    )}
                    {c.surpriseScore > 0.3 && (
                      <span style={{ color: '#ff9f1c' }}>
                        Surprise: {(c.surpriseScore * 100).toFixed(0)}%
                      </span>
                    )}
                    {c.pValue < 0.01 && (
                      <span style={{ color: '#00bfff' }}>
                        p &lt; 0.01
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Summary footer */}
      <div style={{
        marginTop: '8px',
        paddingTop: '8px',
        borderTop: '1px solid var(--d4-border-subtle)',
        fontSize: '10px',
        color: 'var(--d4-text-muted)',
        display: 'flex',
        justifyContent: 'space-between',
      }}>
        <span>
          {sortedCorrelations.length} pairs analyzed
        </span>
        <span>
          {sortedCorrelations.filter(c => Math.abs(c.correlation) > 0.7).length} strong correlations
        </span>
      </div>
    </div>
  );
};
