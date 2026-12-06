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
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CanvasSeries } from './MultiSeriesCanvas';
import { computeExactLagResults, correlationPValue } from '../analysis';

// =============================================================================
// Types
// =============================================================================

export interface CorrelationResult {
  seriesA: string;
  seriesB: string;
  labelA: string;
  labelB: string;
  correlation: number;   // Pearson r
  r2: number;            // R² = r²
  slope: number;         // OLS β: units of B per unit of A
  spearman: number;      // Spearman ρ (rank correlation)
  pValue: number;        // two-tailed t-test p-value
  lag: number;           // optimal lag in data points (positive = A leads B)
  lagCorrelation: number;
  surpriseScore: number;
  n: number;             // overlapping observations used
  overlapStart: number;  // ms timestamp
  overlapEnd: number;    // ms timestamp
  observationPeriodMs: number;
  locfFillCount: number;
  droppedCount: number;
  trendWarning: boolean; // both series have |Spearman(time)| > 0.5 — correlation may be spurious
}

export interface CorrelationPanelProps {
  series: CanvasSeries[];
  onSelectPair?: (seriesA: string, seriesB: string) => void;
  onAddSuggested?: (feedName: string) => void;
  onHoverPair?: (a: string | null, b: string | null) => void;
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

/** OLS slope β (units of y per unit of x). */
function calcSlope(x: Float64Array, y: Float64Array): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i]!; sumY += y[i]!;
    sumXY += x[i]! * y[i]!; sumX2 += x[i]! * x[i]!;
  }
  const denom = n * sumX2 - sumX * sumX;
  return denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
}

/** Compute ranks (with tie averaging) for Spearman. */
function rankArray(arr: Float64Array): Float64Array {
  const indexed = Array.from(arr, (v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);
  const out = new Float64Array(arr.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1]!.v === indexed[j]!.v) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[indexed[k]!.i] = rank;
    i = j + 1;
  }
  return out;
}

function spearmanCorrelation(x: Float64Array, y: Float64Array): number {
  return pearsonCorrelation(rankArray(x), rankArray(y));
}

/** Monotonic trend strength: |Spearman(timeIndex, values)|. >0.5 = trending. */
function trendScore(values: Float64Array): number {
  const n = values.length;
  const idx = new Float64Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  return Math.abs(spearmanCorrelation(idx, values));
}

/**
 * Find optimal lag between two series.
 * Returns the lag (in data points) that maximizes correlation.
 * Positive lag means x leads y.
 */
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
    crypto: ['bitcoin', 'btc', 'eth', 'ethereum', 'crypto', 'sol', 'ada', 'doge', 'defi', 'tvl', 'hash'],
    macro: ['gdp', 'fed', 'cpi', 'inflation', 'unemployment', 'rate', 'payroll', 'labor', 'imf'],
    equities: ['s&p', 'sp500', 'vix', 'volatility', 'index', 'stock', 'equity'],
    commodities: ['gold', 'oil', 'crude', 'wti', 'silver', 'wheat', 'cocoa', 'coffee', 'sugar', 'fao', 'commodity'],
    forex: ['usd', 'eur', 'jpy', 'gbp', 'exchange rate', 'currency', 'ecb', 'frankfurter'],
    health: ['cdc', 'flu', 'covid', 'mortality', 'ili', 'health'],
    weather: ['temperature', 'weather', 'hdd', 'cdd', 'degree', 'open-meteo', 'heat'],
    geophysical: ['earthquake', 'usgs', 'seismic', 'magnitude', 'kp', 'geomagnetic', 'solar', 'sunspot'],
    transport: ['subway', 'ridership', 'mta', 'commuter', 'bus'],
    software: ['npm', 'pypi', 'downloads', 'crates', 'sdk', 'pytorch', 'openai'],
    research: ['arxiv', 'papers', 'hackernews', 'hn'],
    social: ['wikipedia', 'interest', 'github', 'pageview'],
    prediction: ['manifold', 'polymarket', 'election', 'prediction'],
    air: ['aqi', 'air', 'quality', 'epa', 'pollution'],
    energy: ['eia', 'power', 'generation', 'solar gen', 'co2', 'methane', 'energy'],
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
 * Align two series using LOCF (last-observation-carried-forward), consistent
 * with the ASOF JOIN used in SeriesTable.
 *
 * Strategy: use the SPARSER series as the spine (real observation timestamps).
 * For each spine point t, find the latest value in the denser series where
 * ts <= t (same semantics as DuckDB ASOF JOIN ON ts >= r.ts).
 * Points where no prior observation exists in the other series are dropped.
 */
function locfAlign(
  seriesA: CanvasSeries,
  seriesB: CanvasSeries,
): {
  valuesA: Float64Array;
  valuesB: Float64Array;
  overlapStart: number;
  overlapEnd: number;
  observationPeriodMs: number;
  locfFillCount: number;
  droppedCount: number;
} {
  const empty = {
    valuesA: new Float64Array(0),
    valuesB: new Float64Array(0),
    overlapStart: 0,
    overlapEnd: 0,
    observationPeriodMs: 0,
    locfFillCount: 0,
    droppedCount: 0,
  };

  const startA = seriesA.timestamps[0] ?? 0;
  const endA   = seriesA.timestamps[seriesA.timestamps.length - 1] ?? 0;
  const startB = seriesB.timestamps[0] ?? 0;
  const endB   = seriesB.timestamps[seriesB.timestamps.length - 1] ?? 0;

  const start = Math.max(startA, startB);
  const end   = Math.min(endA, endB);
  if (start >= end) return empty;

  // Slice each series to the overlapping range.
  const clip = (s: CanvasSeries) => {
    let lo = 0, hi = s.timestamps.length - 1;
    while (lo <= hi && s.timestamps[lo]! < start) lo++;
    while (hi >= lo && s.timestamps[hi]! > end)   hi--;
    return { ts: s.timestamps.subarray(lo, hi + 1), vs: s.values.subarray(lo, hi + 1) };
  };

  const ca = clip(seriesA);
  const cb = clip(seriesB);
  if (ca.ts.length === 0 || cb.ts.length === 0) return empty;

  // Spine = sparser series; other = denser series.
  const aIsSparse = ca.ts.length <= cb.ts.length;
  const spine = aIsSparse ? ca : cb;
  const other = aIsSparse ? cb : ca;

  const n = spine.ts.length;
  const spineVals = spine.vs;
  const otherVals = new Float64Array(n);
  let locfFillCount = 0;

  // LOCF scan: advance j while the next other timestamp is still <= spine[i].
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = spine.ts[i]!;
    while (j + 1 < other.ts.length && other.ts[j + 1]! <= t) j++;
    otherVals[i] = other.ts[j]! <= t ? other.vs[j]! : NaN;
    if (other.ts[j] !== t && !isNaN(otherVals[i]!)) locfFillCount++;
  }

  // Drop any spine points where LOCF had no prior observation.
  let validN = 0;
  for (let i = 0; i < n; i++) if (!isNaN(otherVals[i]!)) validN++;
  if (validN === 0) return empty;

  const outSpine = new Float64Array(validN);
  const outOther = new Float64Array(validN);
  let k = 0;
  for (let i = 0; i < n; i++) {
    if (!isNaN(otherVals[i]!)) {
      outSpine[k] = spineVals[i]!;
      outOther[k] = otherVals[i]!;
      k++;
    }
  }

  const valuesA = aIsSparse ? outSpine : outOther;
  const valuesB = aIsSparse ? outOther : outSpine;
  const steps = Array.from({ length: Math.max(0, spine.ts.length - 1) }, (_, index) =>
    spine.ts[index + 1]! - spine.ts[index]!,
  ).filter((step) => step > 0).sort((left, right) => left - right);
  const observationPeriodMs = steps.length > 0 ? steps[Math.floor(steps.length / 2)]! : 0;
  return {
    valuesA,
    valuesB,
    overlapStart: start,
    overlapEnd: end,
    observationPeriodMs,
    locfFillCount,
    droppedCount: n - validN,
  };
}

// =============================================================================
// Component
// =============================================================================

export const CorrelationPanel: FunctionComponent<CorrelationPanelProps> = ({
  series,
  onSelectPair,
  onAddSuggested: _onAddSuggested,
  onHoverPair,
}) => {
  const [sortBy, setSortBy] = useState<'correlation' | 'surprise' | 'lag'>('correlation');
  const [showOnlySignificant, setShowOnlySignificant] = useState(false);
  const [selectedPair, setSelectedPair] = useState<string | null>(null);
  // selectedCorr is the CorrelationResult for the clicked row (for mouseleave snap-back)
  const selectedCorrRef = useRef<CorrelationResult | null>(null);

  // Calculate all pairwise correlations (GPU-accelerated with CPU fallback).
  // Uses useEffect because batchCorrelation/batchLagSearch are async (GPU readback).
  const [correlations, setCorrelations] = useState<CorrelationResult[]>([]);

  // Stable identity ref for series to avoid re-running on every render
  const seriesRef = useRef(series);
  seriesRef.current = series;

  useEffect(() => {
    if (series.length < 2) { setCorrelations([]); return; }
    let cancelled = false;

    (async () => {
      // Step 1: CPU-side LOCF alignment (irregular timestamps can't go on GPU)
      const pairMeta: Array<{
        i: number; j: number;
        valuesA: Float64Array; valuesB: Float64Array;
        overlapStart: number; overlapEnd: number;
        observationPeriodMs: number; locfFillCount: number; droppedCount: number;
        labelA: string; labelB: string;
        idA: string; idB: string;
      }> = [];

      for (let i = 0; i < series.length; i++) {
        for (let j = i + 1; j < series.length; j++) {
          const sA = series[i]!;
          const sB = series[j]!;
          const alignment = locfAlign(sA, sB);
          const { valuesA, valuesB, overlapStart, overlapEnd } = alignment;
          if (valuesA.length < 10) continue;
          pairMeta.push({
            i, j, valuesA, valuesB, overlapStart, overlapEnd,
            observationPeriodMs: alignment.observationPeriodMs,
            locfFillCount: alignment.locfFillCount,
            droppedCount: alignment.droppedCount,
            labelA: sA.label, labelB: sB.label,
            idA: sA.id, idB: sB.id,
          });
        }
      }

      if (cancelled || pairMeta.length === 0) { setCorrelations([]); return; }

      // Step 2: GPU/CPU lag search. Each pair keeps its exact aligned length;
      // synthetic padding would change the winning lag and its correlation.
      const exactLags = await computeExactLagResults(pairMeta);

      if (cancelled) return;

      // Step 4: Build results — use GPU Pearson + lag where available, CPU for the rest.
      const results: CorrelationResult[] = [];

      for (let p = 0; p < pairMeta.length; p++) {
        const pm = pairMeta[p]!;
        const n = pm.valuesA.length;

        // Pearson r: always use CPU with exact per-pair length.
        // GPU batch zero-pads shorter pairs to maxN, which distorts r.
        const correlation = pearsonCorrelation(pm.valuesA, pm.valuesB);

        const exactLag = exactLags[p] ?? { lag: 0, correlation };
        const lag = exactLag.lag;
        const lagCorrelation = exactLag.correlation;

        // These stay CPU (not worth GPU dispatch for O(1) or sort-dependent ops)
        const r2 = correlation * correlation;
        const slope = calcSlope(pm.valuesA, pm.valuesB);
        const spearman = spearmanCorrelation(pm.valuesA, pm.valuesB);
        const pValue = correlationPValue(correlation, n);
        const surpriseScore = calculateSurpriseScore(pm.labelA, pm.labelB, correlation);
        const trendWarning = trendScore(pm.valuesA) > 0.5 && trendScore(pm.valuesB) > 0.5;

        results.push({
          seriesA: pm.idA,
          seriesB: pm.idB,
          labelA: pm.labelA,
          labelB: pm.labelB,
          correlation, r2, slope, spearman, pValue,
          lag, lagCorrelation, surpriseScore,
          n, overlapStart: pm.overlapStart, overlapEnd: pm.overlapEnd,
          observationPeriodMs: pm.observationPeriodMs,
          locfFillCount: pm.locfFillCount,
          droppedCount: pm.droppedCount,
          trendWarning,
        });
      }

      if (!cancelled) setCorrelations(results);
    })();

    return () => { cancelled = true; };
  }, [series]);

  const [detailsOpen, setDetailsOpen] = useState(false);

  // Reset highlighted/selected pair cleanly whenever the loaded series list changes
  // The parent passes a new onHoverPair on each of its renders, and calling it re-renders the
  // parent. Depending on its identity here made every hover or click undo itself.
  const onHoverPairRef = useRef(onHoverPair);
  onHoverPairRef.current = onHoverPair;
  useEffect(() => {
    setSelectedPair(null);
    selectedCorrRef.current = null;
    onHoverPairRef.current?.(null, null);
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

  // Plain-English interpretation of a correlation result
  const interpret = useCallback((c: CorrelationResult): string => {
    const abs = Math.abs(c.correlation);
    const dir = c.correlation >= 0 ? 'positively associated' : 'inversely associated';
    const strength = abs >= 0.7 ? 'Strongly' : abs >= 0.4 ? 'Moderately' : 'Weakly';
    const sig = c.pValue < 0.05
      ? ` (statistically significant, ${c.pValue < 0.001 ? 'p < 0.001' : `p = ${c.pValue.toFixed(3)}`})`
      : ' (not statistically significant)';
    const lagPart = c.lag !== 0
      ? ` Strongest shifted match places ${c.lag > 0 ? c.labelA : c.labelB} ${Math.abs(c.lag)} periods earlier.`
      : '';
    return `${strength} ${dir}; linear fit R² = ${c.r2.toFixed(2)}.${lagPart}${sig}`;
  }, []);

  const topSummary = useMemo(() => {
    if (correlations.length === 0) return null;
    const top = [...correlations].sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation))[0]!;
    const abs = Math.abs(top.correlation);
    const strength = abs >= 0.7 ? 'Strong' : abs >= 0.4 ? 'Moderate' : 'Weak';
    const dir = top.correlation >= 0 ? 'positive' : 'inverse';
    const rText = `${top.correlation >= 0 ? '+' : ''}${top.correlation.toFixed(2)}`;
    if (correlations.length === 1) {
      return `${strength} ${dir} association (r = ${rText} across ${top.n.toLocaleString()} points · association ≠ causation)`;
    }
    return `Strongest pair: ${top.labelA} vs ${top.labelB} (r = ${rText}) · ${correlations.length} pairs · association ≠ causation`;
  }, [correlations]);

  // Shortened label for display without needlessly clipping readable titles
  const short = (label: string, max = 44) =>
    label.length > max ? label.slice(0, max - 1) + '…' : label;

  // Color for r value
  const rColor = (r: number) => {
    const abs = Math.abs(r);
    if (abs < 0.3) return 'var(--d4-text-muted)';
    if (r > 0) return abs > 0.7 ? 'var(--d4-color-lime)' : 'var(--d4-color-success)';
    return abs > 0.7 ? 'var(--d4-color-error)' : 'var(--d4-color-warning)';
  };

  if (series.length < 2) {
    return null;
  }

  const pairCountLabel = `${sortedCorrelations.length} ${sortedCorrelations.length === 1 ? 'pair' : 'pairs'}`;

  return (
    <section className="d4-correlation-block" aria-labelledby="correlation-title">
      <div className="d4-correlation-summary-row">
        <p id="correlation-title" className="d4-correlation-takeaway">
          {topSummary ?? 'Computing association across overlapping dates…'}
        </p>
        {correlations.length > 0 && (
          <button
            type="button"
            className="d4-btn d4-btn--sm d4-btn--ghost"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? 'Hide details ▾' : 'Correlation details ▸'}
          </button>
        )}
      </div>

      {detailsOpen && (
        <div className="d4-card d4-correlation-panel">
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <span className="d4-section-title" style={{ display: 'inline' }}>Correlation details</span>
              <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginLeft: '8px' }}>
                {correlations.length} {correlations.length === 1 ? 'pair' : 'pairs'} · {correlations.filter(c => c.pValue < 0.05).length} significant
              </span>
            </div>

            {correlations.length > 1 && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(
                    (e.target as HTMLSelectElement).value as 'correlation' | 'surprise' | 'lag',
                  )}
                  className="d4-mono"
                  style={{
                    padding: '4px 8px', fontSize: '12px',
                    backgroundColor: 'var(--d4-bg-elevated)',
                    border: '1px solid var(--d4-border-subtle)',
                    borderRadius: 'var(--d4-radius-sm)',
                    color: 'var(--d4-text-primary)', cursor: 'pointer',
                  }}
                >
                  <option value="correlation">Sort: strongest r</option>
                  <option value="surprise">Sort: cross-category</option>
                  <option value="lag">Sort: longest lag</option>
                </select>

                <label
                  title="Only show pairs where p < 0.05 and |r| > 0.3"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--d4-text-muted)', cursor: 'pointer', userSelect: 'none' }}
                >
                  <input
                    type="checkbox"
                    checked={showOnlySignificant}
                    onChange={(e) => setShowOnlySignificant((e.target as HTMLInputElement).checked)}
                  />
                  p &lt; 0.05 only
                </label>
              </div>
            )}
          </div>

          <div className="d4-analysis-disclosure" role="note">
            <strong>Association, not causation.</strong> Aligned on overlapping dates using the prior
            observation where needed. Open a pair for lag, sample size, and shared-trend checks.
          </div>

          {/* Bar axis legend */}
          <div style={{ position: 'relative', height: '16px', fontSize: '10px', color: 'var(--d4-text-dim)', userSelect: 'none' }}>
            <span style={{ position: 'absolute', left: 0 }}>−1 inverse</span>
            <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>0 none</span>
            <span style={{ position: 'absolute', right: 0 }}>+1 in sync</span>
          </div>

          {/* Pair list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto', overflowX: 'hidden' }}>
            {sortedCorrelations.length === 0 ? (
              <p className="d4-text-muted" style={{ margin: 0, fontSize: '12px' }}>No pairs match the current filter.</p>
            ) : sortedCorrelations.slice(0, 20).map((c) => {
              const pairKey = `${c.seriesA}:${c.seriesB}`;
              const isSelected = selectedPair === pairKey;
              const col = rColor(c.correlation);

              return (
                <button
                  type="button"
                  key={pairKey}
                  onClick={() => {
                    const nowSelected = !isSelected;
                    setSelectedPair(nowSelected ? pairKey : null);
                    selectedCorrRef.current = nowSelected ? c : null;
                    onSelectPair?.(c.seriesA, c.seriesB);
                    onHoverPair?.(nowSelected ? c.seriesA : null, nowSelected ? c.seriesB : null);
                  }}
                  onMouseEnter={() => onHoverPair?.(c.seriesA, c.seriesB)}
                  onMouseLeave={() => {
                    const sel = selectedCorrRef.current;
                    onHoverPair?.(sel ? sel.seriesA : null, sel ? sel.seriesB : null);
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    color: 'inherit',
                    font: 'inherit',
                    backgroundColor: isSelected ? 'var(--d4-color-lime-glow)' : 'var(--d4-bg-elevated)',
                    border: `1px solid ${isSelected ? 'var(--d4-color-lime)' : 'var(--d4-border-subtle)'}`,
                    borderRadius: 'var(--d4-radius-sm)',
                    cursor: 'pointer',
                  }}
                  aria-expanded={isSelected}
                >
                  {/* Row 1: names + r value */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12px', color: 'var(--d4-text-primary)', fontWeight: 500 }} title={`${c.labelA} vs ${c.labelB}`}>
                      {short(c.labelA)} <span className="d4-text-muted">vs</span> {short(c.labelB)}
                    </span>
                    <span title="Pearson r linear correlation (−1 to +1)" style={{ fontSize: '13px', fontWeight: 700, fontFamily: 'var(--d4-font-mono)', color: col, flexShrink: 0 }}>
                      r = {(c.correlation >= 0 ? '+' : '') + c.correlation.toFixed(2)}
                    </span>
                  </div>

                  {/* Bar: −1 ←── 0 ──→ +1 */}
                  <div style={{ position: 'relative', height: '6px', backgroundColor: 'var(--d4-bg-base)', borderRadius: '3px', marginBottom: '8px', overflow: 'hidden' }}>
                    <div style={{ position: 'absolute', left: '50%', top: 0, width: '1px', height: '100%', backgroundColor: 'var(--d4-border-subtle)' }} />
                    <div style={{
                      position: 'absolute',
                      top: 0, height: '100%',
                      backgroundColor: col,
                      left: c.correlation < 0 ? `${50 - Math.abs(c.correlation) * 50}%` : '50%',
                      width: `${Math.abs(c.correlation) * 50}%`,
                      borderRadius: '2px',
                    }} />
                  </div>

                  {/* Row 2: compact stats */}
                  <div style={{ display: 'flex', gap: '12px', fontSize: '11px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span title="R² for the zero-lag linear fit (0–1)" style={{ color: 'var(--d4-text-muted)' }}>
                      R² <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'var(--d4-font-mono)' }}>{c.r2.toFixed(2)}</span>
                    </span>
                    <span title="Spearman rank correlation" style={{ color: 'var(--d4-text-muted)' }}>
                      Spearman <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'var(--d4-font-mono)' }}>{(c.spearman >= 0 ? '+' : '') + c.spearman.toFixed(2)}</span>
                    </span>
                    <span title="Two-tailed p-value" style={{ color: 'var(--d4-text-muted)' }}>
                      <span style={{ fontFamily: 'var(--d4-font-mono)', color: c.pValue < 0.05 ? 'var(--d4-color-cyan)' : 'var(--d4-text-dim)' }}>
                        {c.pValue < 0.001 ? 'p < 0.001' : `p = ${c.pValue.toFixed(3)}`}
                      </span>
                    </span>
                    <span title="Overlapping observations" style={{ color: 'var(--d4-text-muted)' }}>
                      {c.n.toLocaleString()} pts
                    </span>
                    {c.trendWarning && (
                      <span
                        title="Both series have strong time trends; shared trend may inflate correlation."
                        style={{ color: 'var(--d4-color-warning)', fontWeight: 600 }}
                      >
                        shared trend
                      </span>
                    )}
                  </div>

                  {/* Row 3: detail — shown when selected */}
                  {isSelected && (
                    <div style={{ marginTop: '8px', padding: '8px 10px', backgroundColor: 'var(--d4-bg-base)', borderLeft: '2px solid var(--d4-color-lime)', fontSize: '12px', color: 'var(--d4-text-secondary)', lineHeight: 1.5 }}>
                      {interpret(c)}
                      {c.lag !== 0 && (
                        <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--d4-text-muted)' }}>
                          Best shifted match: <strong style={{ color: 'var(--d4-color-warning)' }}>{c.lag > 0 ? `+${c.lag}` : c.lag} periods</strong> ({c.lag > 0 ? short(c.labelA, 28) : short(c.labelB, 28)} earlier, r = {c.lagCorrelation.toFixed(2)})
                        </div>
                      )}
                      {c.overlapStart > 0 && (
                        <div className="d4-text-dim" style={{ marginTop: '4px', fontSize: '11px' }}>
                          Overlap: {new Date(c.overlapStart).toISOString().slice(0, 10)} to {new Date(c.overlapEnd).toISOString().slice(0, 10)}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Footer */}
          <div className="d4-correlation-footer">
            <span>{pairCountLabel} · overlapping dates</span>
            <span>{correlations.filter(c => Math.abs(c.correlation) > 0.7).length} strong (|r| &gt; 0.7)</span>
          </div>
        </div>
      )}
    </section>
  );
};
