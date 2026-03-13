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
import { batchCorrelation, batchLagSearch, type PairCorrelation, type LagResult } from '../../../lib/gpu-stats';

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

/**
 * Two-tailed p-value for Pearson r using a t-distribution.
 * Uses the A&S 26.2.17 rational approximation for the normal CDF tail,
 * which is accurate to ~7 significant figures and reasonable for df >= 5.
 */
function correlationPValue(r: number, n: number): number {
  if (n < 4) return 1;
  if (Math.abs(r) >= 1) return 0;
  const df = n - 2;
  const t = Math.abs(r) * Math.sqrt(df / (1 - r * r));
  // For df >= 30 the normal approximation is very accurate.
  // For df < 30 inflate by (1 + 2.5/df) to approximate the heavier t-tails.
  const z = t;
  const k = 1 / (1 + 0.2316419 * z);
  const poly = k * (0.319381530 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  const pNormal = 2 * poly * Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  const tailCorrection = df < 30 ? Math.max(1, 1 + 2.5 / df) : 1;
  return Math.min(1, pNormal * tailCorrection);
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
): { valuesA: Float64Array; valuesB: Float64Array; overlapStart: number; overlapEnd: number } {
  const empty = { valuesA: new Float64Array(0), valuesB: new Float64Array(0), overlapStart: 0, overlapEnd: 0 };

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

  // LOCF scan: advance j while the next other timestamp is still <= spine[i].
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = spine.ts[i]!;
    while (j + 1 < other.ts.length && other.ts[j + 1]! <= t) j++;
    otherVals[i] = other.ts[j]! <= t ? other.vs[j]! : NaN;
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
  return { valuesA, valuesB, overlapStart: start, overlapEnd: end };
}

// =============================================================================
// Component
// =============================================================================

export const CorrelationPanel: FunctionComponent<CorrelationPanelProps> = ({
  series,
  onSelectPair,
  onAddSuggested,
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
        labelA: string; labelB: string;
        idA: string; idB: string;
      }> = [];

      for (let i = 0; i < series.length; i++) {
        for (let j = i + 1; j < series.length; j++) {
          const sA = series[i]!;
          const sB = series[j]!;
          const { valuesA, valuesB, overlapStart, overlapEnd } = locfAlign(sA, sB);
          if (valuesA.length < 10) continue;
          pairMeta.push({
            i, j, valuesA, valuesB, overlapStart, overlapEnd,
            labelA: sA.label, labelB: sB.label,
            idA: sA.id, idB: sB.id,
          });
        }
      }

      if (cancelled || pairMeta.length === 0) { setCorrelations([]); return; }

      // Step 2: Find max overlap length and pad shorter pairs for batch GPU dispatch.
      // For GPU: all series must be same length N. We use the maximum overlap length
      // and zero-pad shorter pairs. Zero-padded tails don't affect correlation
      // significantly because the batch GPU path produces per-pair results.
      // However, for correctness we use per-pair lengths on CPU for stats that
      // the GPU doesn't compute (slope, spearman, p-value, trend).

      // Step 3: GPU batch — Pearson correlation + lag search.
      // Interleave A and B per pair into flat series array for batch dispatch.
      // All series zero-padded to maxN (GPU needs uniform length).
      const maxN = Math.max(...pairMeta.map(p => p.valuesA.length));
      const alignedSeries: Float64Array[] = [];
      const pairIndicesForCorr: Array<{ si: number; sj: number }> = [];

      for (let p = 0; p < pairMeta.length; p++) {
        const pm = pairMeta[p]!;
        const padA = new Float64Array(maxN);
        const padB = new Float64Array(maxN);
        padA.set(pm.valuesA);
        padB.set(pm.valuesB);
        alignedSeries.push(padA, padB);
        pairIndicesForCorr.push({ si: p * 2, sj: p * 2 + 1 });
      }

      // Run GPU batch correlation
      let gpuCorrs: PairCorrelation[] | null = null;
      let gpuLags: LagResult[] | null = null;
      try {
        const [corrResults, lagResults] = await Promise.all([
          batchCorrelation({ alignedSeries, n: maxN }),
          batchLagSearch({ alignedSeries, n: maxN }, 30),
        ]);
        // Filter to our actual pairs (indices 0,1  2,3  4,5 ...)
        gpuCorrs = corrResults.filter(c =>
          pairIndicesForCorr.some(pi => pi.si === c.i && pi.sj === c.j)
        );
        gpuLags = lagResults.filter(l =>
          pairIndicesForCorr.some(pi => pi.si === l.i && pi.sj === l.j)
        );
      } catch {
        // GPU failed, fall through to CPU
      }

      if (cancelled) return;

      // Step 4: Build results — use GPU Pearson + lag where available, CPU for the rest.
      const results: CorrelationResult[] = [];

      for (let p = 0; p < pairMeta.length; p++) {
        const pm = pairMeta[p]!;
        const n = pm.valuesA.length;

        // Pearson r: always use CPU with exact per-pair length.
        // GPU batch zero-pads shorter pairs to maxN, which distorts r.
        const correlation = pearsonCorrelation(pm.valuesA, pm.valuesB);

        // Lag: prefer GPU result
        const gpuLag = gpuLags?.find(l => l.i === p * 2 && l.j === p * 2 + 1);
        const lag = gpuLag ? gpuLag.bestLag : findOptimalLag(pm.valuesA, pm.valuesB).lag;
        const lagCorrelation = gpuLag ? gpuLag.bestCorrelation : findOptimalLag(pm.valuesA, pm.valuesB).correlation;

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
          trendWarning,
        });
      }

      if (!cancelled) setCorrelations(results);
    })();

    return () => { cancelled = true; };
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
    const dir = c.correlation >= 0 ? 'positively correlated' : 'inversely correlated';
    const strength = abs >= 0.7 ? 'Strongly' : abs >= 0.4 ? 'Moderately' : 'Weakly';
    const sig = c.pValue < 0.05 ? ` (statistically significant, p=${c.pValue < 0.001 ? '<0.001' : c.pValue.toFixed(3)})` : ' (not statistically significant)';
    const lagPart = c.lag !== 0
      ? ` ${c.lag > 0 ? c.labelA : c.labelB} leads by ${Math.abs(c.lag)} observation periods.`
      : '';
    return `${strength} ${dir} — ${(c.r2 * 100).toFixed(0)}% of variance shared.${lagPart}${sig}`;
  }, []);

  // Shortened label for display
  const short = (label: string, max = 22) =>
    label.length > max ? label.slice(0, max - 1) + '…' : label;

  // Color for r value
  const rColor = (r: number) => {
    const abs = Math.abs(r);
    if (abs < 0.3) return 'var(--d4-text-muted)';
    if (r > 0) return abs > 0.7 ? '#00ff00' : '#7fff7f';
    return abs > 0.7 ? '#ff5555' : '#ff9f9f';
  };

  if (series.length < 2) {
    return (
      <div className="d4-card" style={{ padding: '16px' }}>
        <div className="d4-section-title" style={{ marginBottom: '6px' }}>Correlation Analysis</div>
        <p className="d4-text-muted" style={{ margin: 0, fontSize: '12px' }}>
          Load at least 2 data series to see how they move together.
        </p>
      </div>
    );
  }

  return (
    <div className="d4-card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <span className="d4-section-title" style={{ display: 'inline' }}>Correlation Analysis</span>
          <span className="d4-text-muted" style={{ fontSize: '11px', marginLeft: '8px' }}>
            {correlations.length} pair{correlations.length !== 1 ? 's' : ''} · aligned by LOCF · {correlations.filter(c => c.pValue < 0.05).length} significant
          </span>
        </div>

        {/* Controls */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={sortBy}
            onChange={(e) => setSortBy((e.target as HTMLSelectElement).value as any)}
            className="d4-mono"
            style={{
              padding: '3px 6px', fontSize: '11px',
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
            style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--d4-text-muted)', cursor: 'pointer', userSelect: 'none' }}
          >
            <input
              type="checkbox"
              checked={showOnlySignificant}
              onChange={(e) => setShowOnlySignificant((e.target as HTMLInputElement).checked)}
            />
            p &lt; 0.05 only
          </label>
        </div>
      </div>

      {/* Bar axis legend */}
      <div style={{ position: 'relative', height: '14px', fontSize: '9px', color: 'var(--d4-text-dim)', userSelect: 'none' }}>
        <span style={{ position: 'absolute', left: 0 }}>−1 inverse</span>
        <span style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>0 no relation</span>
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
            <div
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
                // snap back to selected pair, or clear if nothing is selected
                const sel = selectedCorrRef.current;
                onHoverPair?.(sel ? sel.seriesA : null, sel ? sel.seriesB : null);
              }}
              style={{
                padding: '8px 10px',
                backgroundColor: isSelected ? 'rgba(218,249,2,0.07)' : 'var(--d4-bg-elevated)',
                border: `1px solid ${isSelected ? 'var(--d4-color-lime)' : 'transparent'}`,
                borderRadius: 'var(--d4-radius-sm)',
                cursor: 'pointer',
              }}
            >
              {/* Row 1: names + r value */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '5px' }}>
                <span style={{ fontSize: '11px', color: 'var(--d4-text-primary)', fontWeight: 500 }} title={`${c.labelA} vs ${c.labelB}`}>
                  {short(c.labelA)} <span className="d4-text-muted">vs</span> {short(c.labelB)}
                </span>
                <span title="Pearson r — linear correlation coefficient (−1 to +1). Values near 0 mean no linear relationship; ±1 means perfect linear co-movement." style={{ fontSize: '13px', fontWeight: 700, fontFamily: 'monospace', color: col, marginLeft: '8px', flexShrink: 0, cursor: 'help' }}>
                  r = {(c.correlation >= 0 ? '+' : '') + c.correlation.toFixed(2)}
                </span>
              </div>

              {/* Bar: −1 ←── 0 ──→ +1 */}
              <div style={{ position: 'relative', height: '6px', backgroundColor: 'var(--d4-bg-base)', borderRadius: '3px', marginBottom: '6px', overflow: 'hidden' }}>
                {/* center tick */}
                <div style={{ position: 'absolute', left: '50%', top: 0, width: '1px', height: '100%', backgroundColor: 'var(--d4-border-subtle)' }} />
                {/* fill */}
                <div style={{
                  position: 'absolute',
                  top: 0, height: '100%',
                  backgroundColor: col,
                  left: c.correlation < 0 ? `${50 - Math.abs(c.correlation) * 50}%` : '50%',
                  width: `${Math.abs(c.correlation) * 50}%`,
                  borderRadius: '2px',
                }} />
              </div>

              {/* Row 2: compact stats with tooltips */}
              <div style={{ display: 'flex', gap: '12px', fontSize: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span title="R² — share of variance explained (0–1). 0.50 means 50% of the movement is shared." style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                  R² <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'monospace' }}>{c.r2.toFixed(2)}</span>
                </span>
                <span title="Spearman rank correlation — measures monotonic association (robust to outliers and non-linear monotonic relationships, but not arbitrary non-linear ones)." style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                  Sp <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'monospace' }}>{(c.spearman >= 0 ? '+' : '') + c.spearman.toFixed(2)}</span>
                </span>
                <span title="p-value (two-tailed t-test). p < 0.05 = significant. * p<0.05  ** p<0.01  *** p<0.001" style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                  p <span style={{ fontFamily: 'monospace', color: c.pValue < 0.001 ? '#00bfff' : c.pValue < 0.05 ? '#7fff7f' : 'var(--d4-text-dim)' }}>
                    {c.pValue < 0.001 ? '<0.001***' : c.pValue < 0.01 ? c.pValue.toFixed(3) + '**' : c.pValue < 0.05 ? c.pValue.toFixed(3) + '*' : c.pValue.toFixed(3)}
                  </span>
                </span>
                <span title="Number of paired observations used (after LOCF alignment to the sparser series)." style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                  n <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'monospace' }}>{c.n}</span>
                </span>
                {c.trendWarning && (
                  <span
                    title="Both series are monotonically trending. The correlation may be spurious — driven by a shared upward/downward trend rather than a real relationship. Consider detrending."
                    style={{ color: '#ff9f1c', cursor: 'help', fontWeight: 600 }}
                  >
                    ⚠ trend
                  </span>
                )}
              </div>

              {/* Row 3: detail — shown when selected */}
              {isSelected && (
                <div style={{ marginTop: '8px', padding: '6px 8px', backgroundColor: 'rgba(218,249,2,0.04)', borderLeft: '2px solid var(--d4-color-lime)', fontSize: '11px', color: 'var(--d4-text-secondary)', lineHeight: 1.5 }}>
                  {interpret(c)}
                  <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '6px', fontSize: '10px' }}>
                    <span title={`β (OLS slope, zero-lag) — when ${short(c.labelA, 16)} moves 1 unit, ${short(c.labelB, 16)} moves β units on average at the same observation time.`} style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                      β <span style={{ color: 'var(--d4-text-primary)', fontFamily: 'monospace' }}>{c.slope.toFixed(3)}</span>
                    </span>
                    {c.lag !== 0 && (
                      <span title={`Optimal lead/lag: ${c.lag > 0 ? c.labelA + ' leads ' + c.labelB : c.labelB + ' leads ' + c.labelA} by ${Math.abs(c.lag)} observation periods (1 period ≈ the sparser series' sampling frequency, typically 1 day). r at this lag = ${c.lagCorrelation.toFixed(3)}.`} style={{ color: 'var(--d4-text-muted)', cursor: 'help' }}>
                        lag <span style={{ color: '#ff9f1c', fontFamily: 'monospace' }}>{c.lag > 0 ? `+${c.lag}` : c.lag}</span>
                        <span style={{ color: 'var(--d4-text-dim)', marginLeft: '3px' }}>
                          ({c.lag > 0 ? short(c.labelA, 10) : short(c.labelB, 10)} leads)
                        </span>
                      </span>
                    )}
                  </div>
                  {c.trendWarning && (
                    <span style={{ display: 'block', marginTop: '4px', color: '#ff9f1c' }}>
                      ⚠ Both series are trending over this window — the correlation may be a shared trend, not a real relationship.
                    </span>
                  )}
                  {c.overlapStart > 0 && (
                    <span className="d4-text-dim" style={{ display: 'block', marginTop: '3px', fontSize: '10px' }}>
                      Period: {new Date(c.overlapStart).toISOString().slice(0, 10)} — {new Date(c.overlapEnd).toISOString().slice(0, 10)}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--d4-text-dim)', borderTop: '1px solid var(--d4-border-subtle)', paddingTop: '8px' }}>
        <span>{sortedCorrelations.length} pairs · LOCF alignment · sparser series as spine</span>
        <span>{correlations.filter(c => Math.abs(c.correlation) > 0.7).length} strong (|r| &gt; 0.7)</span>
      </div>
    </div>
  );
};
