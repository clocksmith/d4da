/**
 * StatsChart - Time-series visualization of network metrics
 * Now powered by historical data from DuckDB
 */

import { useState, useEffect, useRef } from 'preact/hooks';
import { DatabaseService } from '../../lib/db';
import { useHistoricalStats, extractMetricSeries, AVAILABLE_METRICS, type TimeRange, type MetricId } from '../hooks/useHistoricalStats';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
  db?: DatabaseService;
}

interface DataPoint {
  timestamp: number;
  value: number;
}

// =============================================================================
// Metric Groups for UI
// =============================================================================

const METRIC_GROUPS = [
  { id: 'peers.connected' as MetricId, label: 'Peers' },
  { id: 'transfer.bytes' as MetricId, label: 'Volume' },
  { id: 'transfer.success' as MetricId, label: 'Transfers' },
  { id: 'storage.items' as MetricId, label: 'Storage' },
  { id: 'receipts.total' as MetricId, label: 'Receipts' },
];

function formatValue(value: number, metricId: MetricId): string {
  if (metricId.includes('bytes')) {
    if (value === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(value) / Math.log(k));
    return `${(value / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  }
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return value.toFixed(0);
}

function getMetricColor(metricId: MetricId): string {
  const metric = AVAILABLE_METRICS.find(m => m.id === metricId);
  return metric?.color ?? 'var(--d4-color-lime)';
}

// =============================================================================
// Component
// =============================================================================

export function StatsChart({ refreshKey, db }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedMetric, setSelectedMetric] = useState<MetricId>('peers.connected');
  const [timeRange, setTimeRange] = useState<TimeRange>('24h');
  const [chartData, setChartData] = useState<DataPoint[]>([]);

  // Use db if provided, otherwise create a temporary one
  // In real usage, db should always be provided from the dashboard
  const historicalStats = db ? useHistoricalStats({
    db,
    refreshInterval: 30000,
    initialTimeRange: timeRange,
  }) : null;

  // Extract time-series data for selected metric
  useEffect(() => {
    if (!historicalStats?.networkStats) {
      setChartData([]);
      return;
    }

    const { timestamps, values } = extractMetricSeries(historicalStats.networkStats, selectedMetric);
    const data: DataPoint[] = timestamps.map((t, i) => ({
      timestamp: t,
      value: values[i],
    }));

    setChartData(data);
  }, [historicalStats?.networkStats, selectedMetric]);

  // Handle time range change
  const handleTimeRangeChange = (range: TimeRange) => {
    setTimeRange(range);
    historicalStats?.setTimeRange(range);
  };

  // Draw chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || chartData.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Get actual canvas dimensions
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

    const width = rect.width;
    const height = rect.height;
    const padding = { top: 20, right: 20, bottom: 40, left: 60 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // Clear canvas
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, width, height);

    // Find data range
    const values = chartData.map((d) => d.value);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const valueRange = maxValue - minValue || 1;
    const paddedMax = maxValue + valueRange * 0.1;
    const paddedMin = Math.max(0, minValue - valueRange * 0.1);
    const paddedRange = paddedMax - paddedMin || 1;

    const minTime = Math.min(...chartData.map((d) => d.timestamp));
    const maxTime = Math.max(...chartData.map((d) => d.timestamp));
    const timeRangeMs = maxTime - minTime || 1;

    // Draw grid
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // Horizontal grid lines
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
    }

    ctx.setLineDash([]);

    // Draw Y-axis labels
    ctx.fillStyle = '#666';
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const value = paddedMax - (paddedRange / 4) * i;
      const y = padding.top + (chartHeight / 4) * i;
      ctx.fillText(formatValue(value, selectedMetric), padding.left - 8, y + 4);
    }

    // Draw X-axis labels
    ctx.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
      const time = minTime + (timeRangeMs / 4) * i;
      const x = padding.left + (chartWidth / 4) * i;
      const date = new Date(time);
      let label: string;
      if (timeRange === '7d' || timeRange === '30d') {
        label = `${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getDate().toString().padStart(2, '0')}`;
      } else {
        label = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
      }
      ctx.fillText(label, x, height - padding.bottom + 20);
    }

    const color = getMetricColor(selectedMetric);
    // Convert CSS variable to actual color for canvas
    const computedColor = color.startsWith('var(') ? '#daf902' : color;

    // Draw line
    ctx.strokeStyle = computedColor;
    ctx.lineWidth = 2;
    ctx.beginPath();

    chartData.forEach((point, i) => {
      const x = padding.left + ((point.timestamp - minTime) / timeRangeMs) * chartWidth;
      const y = padding.top + ((paddedMax - point.value) / paddedRange) * chartHeight;

      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    // Draw area fill
    ctx.fillStyle = computedColor + '22';
    ctx.beginPath();
    chartData.forEach((point, i) => {
      const x = padding.left + ((point.timestamp - minTime) / timeRangeMs) * chartWidth;
      const y = padding.top + ((paddedMax - point.value) / paddedRange) * chartHeight;

      if (i === 0) {
        ctx.moveTo(x, padding.top + chartHeight);
        ctx.lineTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight);
    ctx.closePath();
    ctx.fill();

    // Draw data points (only if not too many)
    if (chartData.length <= 100) {
      ctx.fillStyle = computedColor;
      chartData.forEach((point) => {
        const x = padding.left + ((point.timestamp - minTime) / timeRangeMs) * chartWidth;
        const y = padding.top + ((paddedMax - point.value) / paddedRange) * chartHeight;

        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }, [chartData, selectedMetric, timeRange]);

  // Calculate summary stats
  const summaryStats = {
    current: chartData.length > 0 ? chartData[chartData.length - 1].value : 0,
    min: chartData.length > 0 ? Math.min(...chartData.map((d) => d.value)) : 0,
    max: chartData.length > 0 ? Math.max(...chartData.map((d) => d.value)) : 0,
    avg: chartData.length > 0 ? chartData.reduce((sum, d) => sum + d.value, 0) / chartData.length : 0,
  };

  const color = getMetricColor(selectedMetric);

  // If no db provided, show message
  if (!db) {
    return (
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">Database not available</p>
          <p className="d4-empty__description">
            Historical stats require database initialization
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Metric Selection */}
      <div className="d4-metric-group">
        {METRIC_GROUPS.map((m) => (
          <button
            key={m.id}
            className={`d4-metric-btn ${selectedMetric === m.id ? 'd4-metric-btn--active' : ''}`}
            onClick={() => setSelectedMetric(m.id)}
          >
            {m.label}
          </button>
        ))}
        <select
          className="d4-select"
          style={{ marginLeft: 'auto' }}
          value={timeRange}
          onChange={(e) => handleTimeRangeChange((e.target as HTMLSelectElement).value as TimeRange)}
        >
          <option value="1h">Last Hour</option>
          <option value="6h">Last 6 Hours</option>
          <option value="24h">Last 24 Hours</option>
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="all">All Time</option>
        </select>
      </div>

      {/* Loading State */}
      {historicalStats?.loading && (
        <div className="d4-empty">Loading historical data...</div>
      )}

      {/* Error State */}
      {historicalStats?.error && (
        <div className="d4-card" style={{ background: 'var(--d4-color-error-bg)', borderColor: 'var(--d4-color-error)' }}>
          <p className="d4-text-error">Error: {historicalStats.error}</p>
        </div>
      )}

      {/* Chart */}
      <div className="d4-card d4-card--elevated" style={{ padding: 'var(--d4-space-10)' }}>
        {chartData.length === 0 && !historicalStats?.loading ? (
          <div className="d4-empty">
            <p className="d4-empty__title">No historical data available yet</p>
            <p className="d4-empty__description">
              Stats will be recorded as the network runs (every 30s)
            </p>
          </div>
        ) : (
          <canvas ref={canvasRef} style={{ width: '100%', height: '300px' }} />
        )}
      </div>

      {/* Data Info */}
      {chartData.length > 0 && (
        <div className="d4-text-dim" style={{ textAlign: 'right', marginTop: 'var(--d4-space-4)', fontSize: 'var(--d4-text-sm)' }}>
          {chartData.length} data points
          {historicalStats?.counts && ` • ${historicalStats.counts.networkStats} total snapshots`}
        </div>
      )}

      {/* Summary Stats */}
      {chartData.length > 0 && (
        <div className="d4-stat-grid" style={{ marginTop: 'var(--d4-space-8)', gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="d4-stat-card">
            <div className="d4-stat-card__label">Current</div>
            <div className="d4-stat-card__value" style={{ color, fontSize: 'var(--d4-text-3xl)' }}>
              {formatValue(summaryStats.current, selectedMetric)}
            </div>
          </div>
          <div className="d4-stat-card">
            <div className="d4-stat-card__label">Minimum</div>
            <div className="d4-stat-card__value" style={{ color: 'var(--d4-text-muted)', fontSize: 'var(--d4-text-3xl)' }}>
              {formatValue(summaryStats.min, selectedMetric)}
            </div>
          </div>
          <div className="d4-stat-card">
            <div className="d4-stat-card__label">Maximum</div>
            <div className="d4-stat-card__value" style={{ color: 'var(--d4-text-muted)', fontSize: 'var(--d4-text-3xl)' }}>
              {formatValue(summaryStats.max, selectedMetric)}
            </div>
          </div>
          <div className="d4-stat-card">
            <div className="d4-stat-card__label">Average</div>
            <div className="d4-stat-card__value" style={{ color: 'var(--d4-text-muted)', fontSize: 'var(--d4-text-3xl)' }}>
              {formatValue(summaryStats.avg, selectedMetric)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
