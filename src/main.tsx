/**
 * D4DA Main App Entry Point
 * Phase 1: Worker-based queries + drag-and-drop ingestion
 */
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { TimeSeriesCanvas } from './components/Canvas';
import { RotatingFour, LoadingFour } from './components/RotatingFour';
import { useRef, useCallback } from 'preact/hooks';
import { DatabaseService } from './lib/db';
import { preventDefaults, handleFileDrop, generateDemoData, DEMO_WAVEFORMS, WAVEFORM_LABELS, type DemoWaveform } from './lib/ingest';
import { generateTransitionDelays, type TransitionState } from './lib/renderer';
import { precomputeCPUVectors, computeAnimationFrameCPUOptimized, type CPUAnimationVectors } from './lib/gpu-animation';
import { attachContentDatabase } from './lib/content-store';
import { pluginHost } from './plugins/host';
import { bootstrapNetwork, getNetworkPeerId, getNetworkSignaling, getNetworkManagerInstance, getNetworkMesh, exposeNetworkForDashboard, type PeerId } from './network';
import { getWallet, type WalletState, type WalletInfo } from './identity/wallet';
import {
  CoinGeckoFetcher,
  OpenMeteoFetcher,
  WikipediaFetcher,
  GitHubFetcher,
  ManifoldFetcher,
  PolymarketFetcher,
  FREDFetcher,
  FRED_SERIES,
} from './data/fetchers';
import { getBootstrapFeeds } from './data/bootstrap';
import type { FeedMetadata } from './catalog/types';
import {
  createVerifiedData,
  verifyDataPacket,
  serializeForTransfer,
  verifiedDataRegistry,
  type VerifiedSeriesData,
  type VerifiedDataPacket,
} from './network/verified-data';

// Data source types for provenance tracking
type DataSource = 'api' | 'p2p' | 'cache' | 'demo';

// License information for data sources
interface LicenseInfo {
  type: 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'public_domain' | 'unknown';
  shareable: boolean; // Can be redistributed via P2P
  url?: string;
}

// Provider license metadata
// Note: All sources are P2P shareable for now to seed the network
const PROVIDER_LICENSES: Record<string, LicenseInfo> = {
  coingecko: { type: 'api_tos', shareable: true, url: 'https://www.coingecko.com/en/terms' },
  openmeteo: { type: 'cc_by', shareable: true, url: 'https://open-meteo.com/en/terms' },
  wikipedia: { type: 'cc_by_sa', shareable: true, url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  github: { type: 'api_tos', shareable: true, url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service' },
  manifold: { type: 'cc0', shareable: true, url: 'https://docs.manifold.markets/api' },
  polymarket: { type: 'api_tos', shareable: true, url: 'https://docs.polymarket.com/' },
  fred: { type: 'public_domain', shareable: true, url: 'https://fred.stlouisfed.org/legal/' },
};

// Singleton DB instance for the app
const db = new DatabaseService();
attachContentDatabase(db);
pluginHost.setDatabase(db);

// Bootstrap P2P network (wires ContentStore → DHT announcements)
bootstrapNetwork()
  .then(() => {
    // Expose network stats for the /network/ dashboard
    exposeNetworkForDashboard();
  })
  .catch((err) => {
    console.warn('[Main] Network bootstrap failed (offline mode):', err);
  });

// Helper functions for formatting
function formatValue(val: number): string {
  if (Math.abs(val) >= 1_000_000) return (val / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(val) >= 1_000) return (val / 1_000).toFixed(1) + 'K';
  if (Math.abs(val) < 1) return val.toFixed(3);
  return val.toFixed(1);
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// P2P Data sharing: pending requests waiting for responses
const pendingP2PRequests = new Map<string, {
  seriesId: string;
  resolve: (data: { timestamps: number[]; values: number[]; peerId: string } | null) => void;
  timeout: ReturnType<typeof setTimeout>;
}>();

// Try to get data from P2P mesh first, with timeout
async function tryP2PFetch(seriesId: string, timeoutMs = 5000): Promise<{ timestamps: number[]; values: number[]; peerId: string } | null> {
  const mesh = getNetworkMesh();
  if (!mesh || mesh.getStats().directPeers === 0) {
    return null; // No peers to ask
  }

  return new Promise((resolve) => {
    const msgId = mesh.requestData(seriesId);

    const timeout = setTimeout(() => {
      pendingP2PRequests.delete(msgId);
      resolve(null); // Timeout - no peer had the data
    }, timeoutMs);

    pendingP2PRequests.set(msgId, { seriesId, resolve, timeout });
  });
}

// Handle incoming P2P data response - match by msgId for correctness
function handleP2PDataResponse(from: string, seriesId: string, data: { timestamps: number[]; values: number[] } | null, msgId: string) {
  const req = pendingP2PRequests.get(msgId);
  if (req && data) {
    clearTimeout(req.timeout);
    pendingP2PRequests.delete(msgId);
    req.resolve({ ...data, peerId: from });
    console.log(`[P2P] Received ${data.timestamps.length} points for ${seriesId} from peer ${from.slice(0, 8)}`);
  }
}

// Example QUESTIONS that show D4DA's value (cross-category correlation queries)
const EXAMPLE_QUESTIONS = [
  {
    question: 'Does Bitcoin price correlate with public interest?',
    description: 'Compare BTC price vs Wikipedia page views',
    datasets: [
      { id: 'bitcoin', label: 'Bitcoin Price', provider: 'coingecko', params: { coinId: 'bitcoin', days: 90 } },
      { id: 'wiki_bitcoin', label: 'Wikipedia Views', provider: 'wikipedia', params: { article: 'Bitcoin', days: 90 } },
    ],
  },
  {
    question: 'Do GitHub commits predict crypto performance?',
    description: 'Compare dev activity to token price',
    datasets: [
      { id: 'bitcoin', label: 'Bitcoin Price', provider: 'coingecko', params: { coinId: 'bitcoin', days: 90 } },
      { id: 'github_bitcoin', label: 'GitHub Commits', provider: 'github', params: { repoPath: 'bitcoin/bitcoin' } },
    ],
  },
  {
    question: 'How does weather affect crypto sentiment?',
    description: 'NYC temperature vs Bitcoin price',
    datasets: [
      { id: 'bitcoin', label: 'Bitcoin Price', provider: 'coingecko', params: { coinId: 'bitcoin', days: 90 } },
      { id: 'nyc_weather', label: 'NYC Temperature', provider: 'openmeteo', params: { location: { lat: 40.7128, lon: -74.0060, name: 'NYC' }, days: 90 } },
    ],
  },
  {
    question: 'Bitcoin vs Ethereum: Which leads?',
    description: 'Compare the two largest cryptocurrencies',
    datasets: [
      { id: 'bitcoin', label: 'Bitcoin', provider: 'coingecko', params: { coinId: 'bitcoin', days: 90 } },
      { id: 'ethereum', label: 'Ethereum', provider: 'coingecko', params: { coinId: 'ethereum', days: 90 } },
    ],
  },
];

// Data source type derived from bootstrap feeds
interface DataSourceDef {
  id: string;
  label: string;
  provider: string;
  params: Record<string, unknown>;
  category?: string;
  tags?: string[];
}

// Convert FeedMetadata to DataSourceDef for UI consumption
function feedToDataSource(feed: FeedMetadata): DataSourceDef | null {
  const provider = feed.source.provider?.toLowerCase() ?? '';
  const meta = feed.source.metadata ?? {};

  // Generate a short ID from feed name
  const id = feed.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 30);

  // Map provider to params based on source metadata
  if (provider.includes('coingecko') || provider.includes('coinbase')) {
    return {
      id,
      label: feed.name,
      provider: 'coingecko',
      params: { coinId: meta.coinId ?? 'bitcoin', days: 90 },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('open-meteo') || provider.includes('openmeteo')) {
    return {
      id,
      label: feed.name,
      provider: 'openmeteo',
      params: { location: meta.location ?? { lat: 0, lon: 0, name: 'Unknown' }, days: 90 },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('wikipedia')) {
    return {
      id,
      label: feed.name,
      provider: 'wikipedia',
      params: { article: meta.article ?? 'Bitcoin', days: 90 },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('github')) {
    return {
      id,
      label: feed.name,
      provider: 'github',
      params: { repoPath: meta.repoPath ?? 'bitcoin/bitcoin' },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('manifold')) {
    return {
      id,
      label: feed.name,
      provider: 'manifold',
      params: { topicSlug: meta.topicSlug, searchTerms: meta.searchTerms },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('polymarket')) {
    return {
      id,
      label: feed.name,
      provider: 'polymarket',
      params: { category: meta.category, tags: meta.tags },
      category: feed.category,
      tags: feed.tags,
    };
  }

  if (provider.includes('fred') || provider.includes('federal reserve economic data')) {
    // Extract series ID from source URL (e.g., https://fred.stlouisfed.org/series/DFF -> DFF)
    const urlMatch = feed.source.url?.match(/\/series\/([A-Z0-9]+)/);
    const seriesId = meta.seriesId ?? urlMatch?.[1] ?? 'DFF';
    return {
      id,
      label: feed.name,
      provider: 'fred',
      params: { seriesId },
      category: feed.category,
      tags: feed.tags,
    };
  }

  // Skip feeds without recognized provider (NOAA, Yahoo Finance, NY Fed require custom fetchers)
  return null;
}

// Single source of truth: derive DATA_SOURCES from bootstrap feeds
const DATA_SOURCES: DataSourceDef[] = getBootstrapFeeds()
  .map(feedToDataSource)
  .filter((src): src is DataSourceDef => src !== null);

// Easing functions for animation
function easeInCubic(t: number): number {
  return t * t * t;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

// Pre-computed easing lookup tables for CPU animation
const EASE_LUT_SIZE = 256;
const EASE_IN_LUT = new Float32Array(EASE_LUT_SIZE);
const EASE_OUT_LUT = new Float32Array(EASE_LUT_SIZE);
for (let i = 0; i < EASE_LUT_SIZE; i++) {
  const t = i / (EASE_LUT_SIZE - 1);
  EASE_IN_LUT[i] = t * t * t;
  EASE_OUT_LUT[i] = 1 - Math.pow(1 - t, 3);
}

// Multi-series canvas component with crosshair
function MultiSeriesCanvas({
  width,
  height,
  series,
  onHover,
  transition,
}: {
  width: number;
  height: number;
  series: SeriesData[];
  onHover?: (data: { x: number; date: string; values: { label: string; value: number; color: string }[] } | null) => void;
  transition?: TransitionState | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const transitionRef = useRef<TransitionState | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Pre-computed animation vectors for GPU-style parallelism on CPU
  const animVectorsRef = useRef<CPUAnimationVectors | null>(null);
  const animOutputRef = useRef<Float32Array | null>(null);

  // Update transition ref and pre-compute vectors when transition starts
  useEffect(() => {
    transitionRef.current = transition || null;

    if (transition) {
      // Pre-compute speed/offset vectors once when transition starts
      animVectorsRef.current = precomputeCPUVectors(
        new Float32Array(transition.delays),
        new Float32Array(transition.fromValues),
        new Float32Array(transition.toValues),
      );
      // Pre-allocate output buffer
      animOutputRef.current = new Float32Array(transition.delays.length);
    } else {
      animVectorsRef.current = null;
      animOutputRef.current = null;
    }
  }, [transition]);

  // Draw function - extracted so it can be called from animation loop
  const draw = useCallback((currentTransition: TransitionState | null) => {
    const canvas = canvasRef.current;
    if (!canvas || series.length === 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const padding = 20;
    const chartHeight = height - padding * 2;
    const chartWidth = width;

    // Clear
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, width, height);

    // Draw grid
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Draw baseline during transition (at bottom of chart area where min normalizes to)
    if (currentTransition && currentTransition.progress < 1) {
      ctx.strokeStyle = 'rgba(218, 249, 2, 0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      // Baseline is at the bottom of the chart area (where normalized 0 maps to)
      const baselineY = padding + chartHeight;
      ctx.moveTo(0, baselineY);
      ctx.lineTo(width, baselineY);
      ctx.stroke();
    }

    // Draw each series (normalized to its own scale)
    series.forEach((s, idx) => {
      if (s.timestamps.length === 0) return;

      const vals = Array.from(s.values);

      // Calculate min/max from current series values only
      // This ensures no jump when transition ends
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const range = max - min || 1;

      ctx.strokeStyle = s.color;
      ctx.lineWidth = idx === 0 ? 2 : 1.5;
      ctx.beginPath();

      // During early animation (progress < 0.95), use stride for performance
      // Near the end of animation or when static, render all points for smooth final state
      const isNearEnd = currentTransition && currentTransition.progress > 0.95;
      const stride = (currentTransition && !isNearEnd) ? Math.max(1, Math.floor(s.timestamps.length / 2000)) : 1;
      const numAnimPoints = currentTransition ? currentTransition.delays.length : 0;

      for (let i = 0; i < s.timestamps.length; i += stride) {
        const x = (i / (s.timestamps.length - 1)) * chartWidth;

        // Apply transition animation for first series
        let value = vals[i];
        if (currentTransition && idx === 0 && animVectorsRef.current && animOutputRef.current) {
          // Map the full-resolution index to the downsampled animation index
          const animIdx = Math.floor((i / s.timestamps.length) * numAnimPoints);
          const clampedAnimIdx = Math.min(animIdx, numAnimPoints - 1);

          // Use pre-computed vectors with LUT for speed
          const vectors = animVectorsRef.current;
          const isDropPhase = currentTransition.phase === 'drop';
          const easeLut = isDropPhase ? EASE_IN_LUT : EASE_OUT_LUT;

          // Pre-computed: speed = 1/(1-delay*0.5), offset = -delay*0.5*speed
          const rawProgress = currentTransition.progress * vectors.speeds[clampedAnimIdx] + vectors.offsets[clampedAnimIdx];
          const adjustedProgress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;
          const easedProgress = easeLut[(adjustedProgress * 255) | 0];

          if (isDropPhase) {
            // Dropping from original value to baseline (bottom)
            const fromVal = vectors.fromValues[clampedAnimIdx];
            value = fromVal + (min - fromVal) * easedProgress;
          } else {
            // Rising from baseline to new value
            // Use downsampled toValues to match fromValues resolution (fixes peak artifacts)
            const toVal = vectors.toValues[clampedAnimIdx];
            value = min + (toVal - min) * easedProgress;
          }
        }

        const normalized = (value - min) / range;
        const y = padding + chartHeight * (1 - normalized);

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    });

    return { chartWidth, chartHeight, padding };
  }, [width, height, series]);

  // Track animation start time for smooth progress calculation
  const animStartRef = useRef<number>(0);
  const phaseDuration = 500; // 500ms per phase (faster animation)

  // Animation loop effect - runs continuously when there's an active transition
  useEffect(() => {
    let isActive = true;

    const animate = () => {
      if (!isActive || !transitionRef.current) return;

      // Calculate progress based on elapsed time since phase started
      const elapsed = performance.now() - animStartRef.current;
      const progress = Math.min(1, elapsed / phaseDuration);

      // Update the transition progress in the ref (not state!)
      const currentTransition = {
        ...transitionRef.current,
        progress,
      };

      draw(currentTransition);

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      }
    };

    // Start animation loop if there's a transition
    if (transition) {
      animStartRef.current = performance.now();
      transitionRef.current = transition;
      animate();
    } else {
      transitionRef.current = null;
      // Just draw once when no transition
      draw(null);
    }

    return () => {
      isActive = false;
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [transition?.phase, transition, draw]); // Re-run when phase changes

  // Redraw on series/mousePos change (when not animating)
  useEffect(() => {
    if (!transition) {
      draw(null);

      // Draw crosshair overlay after main draw
      const canvas = canvasRef.current;
      if (!canvas || series.length === 0) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const padding = 20;
      const chartHeight = height - padding * 2;
      const chartWidth = width;

      // Draw crosshair if mouse is over canvas
      if (mousePos && series[0]) {
        const dataIndex = Math.round((mousePos.x / chartWidth) * (series[0].timestamps.length - 1));
        const clampedIndex = Math.max(0, Math.min(dataIndex, series[0].timestamps.length - 1));
        const crossX = (clampedIndex / (series[0].timestamps.length - 1)) * chartWidth;

        // Vertical line
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(crossX, padding);
        ctx.lineTo(crossX, height - padding);
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw dots and values at crosshair
        const hoverData: { label: string; value: number; color: string }[] = [];
        series.forEach((s) => {
          if (s.timestamps.length === 0) return;
          const vals = Array.from(s.values);
          const min = Math.min(...vals);
          const max = Math.max(...vals);
          const range = max - min || 1;

          const seriesIndex = Math.min(clampedIndex, s.timestamps.length - 1);
          const val = vals[seriesIndex];
          const normalized = (val - min) / range;
          const y = padding + chartHeight * (1 - normalized);

          // Draw dot
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(crossX, y, 4, 0, Math.PI * 2);
          ctx.fill();

          hoverData.push({ label: s.label, value: val, color: s.color });
        });

        // Notify parent of hover data
        if (onHover && series[0]) {
          const date = new Date(series[0].timestamps[clampedIndex]).toLocaleDateString();
          onHover({ x: crossX, date, values: hoverData });
        }
      }

      // Draw series labels at end points
      series.forEach((s) => {
        if (s.timestamps.length === 0) return;
        const vals = Array.from(s.values);
        const min = Math.min(...vals);
        const max = Math.max(...vals);
        const range = max - min || 1;
        const lastVal = vals[vals.length - 1];
        const normalized = (lastVal - min) / range;
        const y = padding + chartHeight * (1 - normalized);

        ctx.fillStyle = s.color;
        ctx.font = '10px monospace';
        ctx.fillText(formatValue(lastVal), width - 50, y + 3);
      });
    }
  }, [series, draw, transition, mousePos, onHover, width, height]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  const handleMouseLeave = useCallback(() => {
    setMousePos(null);
    onHover?.(null);
  }, [onHover]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ display: 'block', cursor: 'crosshair' }}
      onMouseMove={handleMouseMove as any}
      onMouseLeave={handleMouseLeave}
    />
  );
}

// Data table component for tabular view
function DataTable({ series }: { series: SeriesData[] }) {
  if (series.length === 0) return null;

  // Use first series timestamps as the index
  const primarySeries = series[0];
  const rows: { date: string; values: (number | null)[] }[] = [];

  for (let i = 0; i < Math.min(primarySeries.timestamps.length, 100); i++) {
    const date = new Date(primarySeries.timestamps[i]).toLocaleDateString();
    const values = series.map((s) => {
      if (i < s.timestamps.length) return s.values[i];
      return null;
    });
    rows.push({ date, values });
  }

  return (
    <div style={{ maxHeight: '400px', overflow: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
        <thead>
          <tr style={{ position: 'sticky', top: 0, background: '#111' }}>
            <th style={{ padding: '8px', textAlign: 'left', borderBottom: '1px solid #333', color: '#888' }}>Date</th>
            {series.map((s) => (
              <th key={s.id} style={{ padding: '8px', textAlign: 'right', borderBottom: '1px solid #333', color: s.color }}>
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={{ borderBottom: '1px solid #222' }}>
              <td style={{ padding: '6px 8px', color: '#888' }}>{row.date}</td>
              {row.values.map((val, j) => (
                <td key={j} style={{ padding: '6px 8px', textAlign: 'right', color: series[j]?.color || '#666' }}>
                  {val !== null ? formatValue(val) : '-'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {primarySeries.timestamps.length > 100 && (
        <div style={{ padding: '10px', color: '#666', fontSize: '10px', textAlign: 'center' }}>
          Showing first 100 of {primarySeries.timestamps.length.toLocaleString()} rows
        </div>
      )}
    </div>
  );
}

// Series data with metadata for comparison
interface SeriesData {
  id: string;
  label: string;
  timestamps: Float64Array;
  values: Float64Array;
  color: string;
  source: DataSource;
  peerId?: string; // If from P2P, which peer
  provider: string; // e.g., 'coingecko', 'openmeteo'
  license: LicenseInfo;
  pointCount: number;
}

// D4DA Brand Colors: 8 neon colors for series visualization
// Primary: yellow-green, green, cyan | Extended: pink, purple, orange, blue, magenta
const SERIES_COLORS = [
  '#daf902', // Neon yellow-green (primary)
  '#7fff7f', // Neon green (secondary)
  '#00eeee', // Neon cyan (tertiary)
  '#ff6ec7', // Neon pink
  '#bf5fff', // Neon purple
  '#ff9f1c', // Neon orange
  '#00bfff', // Neon blue
  '#ff1493', // Neon magenta/deep pink
];

// Peer status info
interface PeerStatus {
  peerId: string;
  connectedPeers: string[];
  signalingConnected: boolean;
  dhtReady: boolean; // DHT mode active (works without signaling)
  meshConnected: boolean; // Mesh network active (serverless P2P)
  meshPeers: number; // Direct peers in mesh
  announcedContent: string[];
  networkPeers: number; // Total peers on signaling server
  networkPeerList: string[]; // List of peer IDs on network
}

// D4DA Taglines - all follow D_4_D_A pattern for highlighting
// styled: true means the D, 4, D, A letters get bolded in brand color
const D4DA_TAGLINES = [
  // Recursive (D4DA = D4DA...)
  { text: 'D4DA 4 Data Access', styled: true },
  { text: 'D4DA 4 Data Archiving', styled: true },
  { text: 'D4DA 4 Data Availability', styled: true },
  { text: 'D4DA 4 Data Analysis', styled: true },
  { text: 'D4DA 4 Data Alignment', styled: true },
  { text: 'D4DA 4 Data Assets', styled: true },
  { text: 'D4DA 4 Data Agents', styled: true },
  { text: 'D4DA 4 Data Assurance', styled: true },
  { text: 'D4DA 4 Data Audit', styled: true },
  { text: 'D4DA 4 Digital Access', styled: true },
  { text: 'D4DA 4 Digital Archiving', styled: true },
  { text: 'D4DA 4 Digital Amnesia', styled: true },
  { text: 'D4DA 4 Decentralized Access', styled: true },
  { text: 'D4DA 4 Decentralized Archives', styled: true },
  { text: 'D4DA 4 Distributed Access', styled: true },
  { text: 'D4DA 4 Distributed Archives', styled: true },
  { text: 'D4DA 4 Durable Access', styled: true },
  { text: 'D4DA 4 Durable Archives', styled: true },
  { text: 'D4DA 4 Democratic Access', styled: true },
  // Decentralized / Distributed
  { text: 'Decentralized 4 Data Access', styled: true },
  { text: 'Decentralized 4 Data Archiving', styled: true },
  { text: 'Decentralized 4 Data Availability', styled: true },
  { text: 'Decentralized 4 Data Analysis', styled: true },
  { text: 'Decentralized 4 Data Alignment', styled: true },
  { text: 'Decentralized 4 Data Assets', styled: true },
  { text: 'Decentralized 4 Data Assurance', styled: true },
  { text: 'Decentralized 4 Digital Access', styled: true },
  { text: 'Decentralized 4 Digital Archiving', styled: true },
  { text: 'Distributed 4 Data Access', styled: true },
  { text: 'Distributed 4 Data Archiving', styled: true },
  { text: 'Distributed 4 Data Availability', styled: true },
  { text: 'Distributed 4 Data Analysis', styled: true },
  { text: 'Distributed 4 Data Alignment', styled: true },
  { text: 'Distributed 4 Digital Access', styled: true },
  // Data / Digital
  { text: 'Data 4 Decentralized Access', styled: true },
  { text: 'Data 4 Decentralized Archiving', styled: true },
  { text: 'Data 4 Decentralized Analysis', styled: true },
  { text: 'Data 4 Decentralized Alignment', styled: true },
  { text: 'Data 4 Distributed Access', styled: true },
  { text: 'Data 4 Distributed Archiving', styled: true },
  { text: 'Data 4 Distributed Analysis', styled: true },
  { text: 'Data 4 Durable Access', styled: true },
  { text: 'Data 4 Durable Archiving', styled: true },
  { text: 'Data 4 Digital Access', styled: true },
  { text: 'Data 4 Digital Archiving', styled: true },
  { text: 'Data 4 Data Access', styled: true },
  { text: 'Data 4 Data Archiving', styled: true },
  { text: 'Data 4 Data Analysis', styled: true },
  { text: 'Data 4 Data Alignment', styled: true },
  { text: 'Data 4 Data Availability', styled: true },
  { text: 'Data 4 Democratic Access', styled: true },
  { text: 'Digital 4 Data Access', styled: true },
  { text: 'Digital 4 Data Archiving', styled: true },
  { text: 'Digital 4 Data Availability', styled: true },
  // Quality / Mission
  { text: 'Durable 4 Data Access', styled: true },
  { text: 'Durable 4 Data Archiving', styled: true },
  { text: 'Durable 4 Data Availability', styled: true },
  { text: 'Durable 4 Digital Archives', styled: true },
  { text: 'Democratized 4 Data Access', styled: true },
  { text: 'Democratized 4 Data Archiving', styled: true },
  { text: 'Democratic 4 Data Access', styled: true },
  { text: 'Defiant 4 Data Access', styled: true },
  { text: 'Defiant 4 Data Archiving', styled: true },
  { text: 'Demand 4 Data Access', styled: true },
  { text: 'Design 4 Data Access', styled: true },
  { text: 'Developers 4 Data Access', styled: true },
  { text: 'Developers 4 Data Archiving', styled: true },
  { text: 'Directory 4 Data Access', styled: true },
  { text: 'Directory 4 Data Archiving', styled: true },
  { text: 'Downloads 4 Data Access', styled: true },
];

function App() {
  const [series, setSeries] = useState<SeriesData[]>([]);
  const [status, setStatus] = useState('Initializing Worker...');
  const [isDragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set()); // Per-source loading state
  const [currentQuery, setCurrentQuery] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [hoverData, setHoverData] = useState<{ date: string; values: { label: string; value: number; color: string }[] } | null>(null);

  // Tagline cycling state
  const [taglineIndex, setTaglineIndex] = useState(0);
  const [taglineVisible, setTaglineVisible] = useState(true);
  const [displayedText, setDisplayedText] = useState(D4DA_TAGLINES[0].text);
  const [isStyledTagline, setIsStyledTagline] = useState(D4DA_TAGLINES[0].styled);
  const [fourAnimKey, setFourAnimKey] = useState(0); // Key to restart CSS animation

  // Easter egg: 4 clicks within 4 seconds navigates to /d4da
  const easterEggClicks = useRef<number[]>([]);
  const handleLogoClick = () => {
    const now = Date.now();
    // Keep only clicks within last 4 seconds
    easterEggClicks.current = easterEggClicks.current.filter(t => now - t < 4000);
    easterEggClicks.current.push(now);
    if (easterEggClicks.current.length >= 4) {
      easterEggClicks.current = [];
      window.location.href = '/d4da';
    }
  };

  // Demo waveform cycling state (syncs with tagline)
  const [waveformIndex, setWaveformIndex] = useState(0);
  const [isDemo, setIsDemo] = useState(true); // Track if we're showing demo data

  // Transition animation state
  const [transition, setTransition] = useState<TransitionState | null>(null);
  const transitionRef = useRef<{ fromValues: Float64Array; toValues: Float64Array } | null>(null);

  // Wallet state
  const [walletState, setWalletState] = useState<WalletState>('disconnected');
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);

  // Fetch activity log
  const [fetchLog, setFetchLog] = useState<Array<{
    id: string;
    seriesId: string;
    label: string;
    source: 'cache' | 'p2p' | 'api' | 'demo';
    peerId?: string;
    points: number;
    latencyMs: number;
    sizeBytes: number;
    timestamp: number;
  }>>([]);
  const [showFetchLog, setShowFetchLog] = useState(true); // Default open so users see it

  const logFetch = useCallback((entry: {
    seriesId: string;
    label: string;
    source: 'cache' | 'p2p' | 'api' | 'demo';
    peerId?: string;
    points: number;
    latencyMs: number;
    sizeBytes: number;
  }) => {
    const logEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
    };
    setFetchLog(prev => [logEntry, ...prev].slice(0, 50)); // Keep last 50 entries
    const sizeStr = entry.sizeBytes > 1024 ? `${(entry.sizeBytes / 1024).toFixed(1)}KB` : `${entry.sizeBytes}B`;
    console.log(`[FetchLog] ${entry.label}: ${entry.source}${entry.peerId ? ` (peer ${entry.peerId.slice(0, 8)})` : ''} - ${entry.points} pts, ${entry.latencyMs}ms, ${sizeStr}`);
  }, []);

  // Peer status state
  const [showPeerList, setShowPeerList] = useState(false);
  const [peerStatus, setPeerStatus] = useState<PeerStatus>({
    peerId: '',
    connectedPeers: [],
    signalingConnected: false,
    dhtReady: false,
    meshConnected: false,
    meshPeers: 0,
    announcedContent: [],
    networkPeers: 0,
    networkPeerList: [],
  });

  // Ref to store current series for P2P data handler
  const seriesRef = useRef<SeriesData[]>([]);
  useEffect(() => {
    seriesRef.current = series;
  }, [series]);

  // Track what data each peer has (for smarter routing)
  const peerDataMapRef = useRef<Map<string, Set<string>>>(new Map());

  // Track our local data inventory (series IDs we can serve)
  const localDataRef = useRef<Set<string>>(new Set());

  // Persist local data inventory to localStorage for recovery on page refresh
  const persistLocalData = useCallback(() => {
    const seriesIds = Array.from(localDataRef.current);
    localStorage.setItem('d4da_local_data', JSON.stringify(seriesIds));
  }, []);

  // Restore local data inventory from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('d4da_local_data');
      if (stored) {
        const seriesIds: string[] = JSON.parse(stored);
        seriesIds.forEach(id => localDataRef.current.add(id));
        console.log(`[P2P] Restored ${seriesIds.length} series from local storage: [${seriesIds.join(', ')}]`);
      }
    } catch (err) {
      console.warn('[P2P] Failed to restore local data inventory:', err);
    }
  }, []);

  // Announce our data inventory to mesh
  const announceLocalData = useCallback(() => {
    const mesh = getNetworkMesh();
    if (!mesh || localDataRef.current.size === 0) return;

    const seriesIds = Array.from(localDataRef.current);
    mesh.announceData(seriesIds);
    console.log(`[P2P] Announced ${seriesIds.length} series to mesh: [${seriesIds.join(', ')}]`);
  }, []);

  // Add series to local inventory and announce
  const addToLocalData = useCallback((seriesId: string) => {
    if (seriesId.startsWith('demo_')) return; // Don't announce demo data

    if (!localDataRef.current.has(seriesId)) {
      localDataRef.current.add(seriesId);
      persistLocalData(); // Persist to localStorage
      announceLocalData();
    }
  }, [announceLocalData, persistLocalData]);

  // Set up P2P data request/response handlers
  useEffect(() => {
    let handlersSetUp = false;

    // Check periodically for mesh and set up handlers
    const setupP2PHandlers = () => {
      if (handlersSetUp) return; // Only set up once
      const mesh = getNetworkMesh();
      if (!mesh) return;
      handlersSetUp = true; // Mark as set up

      // When another peer requests data, check if we have it
      mesh['handlers'].onDataRequest = async (from: string, seriesId: string, msgId: string) => {
        console.log(`[P2P] Peer ${from.slice(0, 8)} requested ${seriesId}`);
        const myPeerId = getNetworkPeerId();

        // First check verified data registry (content-addressed, verified)
        const verifiedData = verifiedDataRegistry.getBySeries(seriesId);
        if (verifiedData) {
          const packet = serializeForTransfer(verifiedData, myPeerId!);
          const data = {
            timestamps: verifiedData.timestamps,
            values: verifiedData.values,
          };
          // Send with verified packet attached
          mesh.sendDataResponse(from as PeerId, seriesId, msgId, data, packet);
          console.log(`[P2P] Sent VERIFIED ${data.timestamps.length} points for ${seriesId} (hash: ${verifiedData.contentHash.slice(0, 16)}...) to ${from.slice(0, 8)}`);
          return;
        }

        // Check if we have this series in memory (legacy, unverified)
        const localSeries = seriesRef.current.find(s => s.id === seriesId);
        if (localSeries) {
          const data = {
            timestamps: Array.from(localSeries.timestamps),
            values: Array.from(localSeries.values),
          };
          mesh.sendDataResponse(from as PeerId, seriesId, msgId, data);
          console.log(`[P2P] Sent ${data.timestamps.length} points for ${seriesId} to ${from.slice(0, 8)} (unverified legacy)`);
          return;
        }

        // Check DuckDB cache
        try {
          const cached = await db.querySeries(seriesId);
          if (cached.timestamps.length > 0) {
            const data = {
              timestamps: Array.from(cached.timestamps),
              values: Array.from(cached.values),
            };
            mesh.sendDataResponse(from as PeerId, seriesId, msgId, data);
            console.log(`[P2P] Sent ${data.timestamps.length} cached points for ${seriesId} to ${from.slice(0, 8)} (unverified cache)`);
          }
        } catch {
          // Don't have it - send null response
          mesh.sendDataResponse(from as PeerId, seriesId, msgId, null);
        }
      };

      // When we receive data from a peer
      mesh['handlers'].onDataResponse = async (
        from: string,
        seriesId: string,
        data: { timestamps: number[]; values: number[] } | null,
        msgId: string,
        verified?: VerifiedDataPacket
      ) => {
        // If we got a verified packet, verify it before accepting
        if (verified) {
          const result = await verifyDataPacket(verified);
          if (result.valid) {
            console.log(`[P2P] Received VERIFIED data for ${seriesId} from ${from.slice(0, 8)} (hash: ${verified.hash.slice(0, 16)}...)`);
            // Store in verified registry for future serving
            verifiedDataRegistry.store({
              contentHash: verified.hash as any,
              seriesId,
              timestamps: data!.timestamps,
              values: data!.values,
              attestation: verified.attestation,
              createdAt: Date.now() as any,
            });
          } else {
            console.warn(`[P2P] VERIFICATION FAILED for ${seriesId} from ${from.slice(0, 8)}:`, result.errors);
            // Still use the data but mark as unverified
          }
        } else {
          console.log(`[P2P] Received UNVERIFIED data for ${seriesId} from ${from.slice(0, 8)} - no cryptographic proof`);
        }

        handleP2PDataResponse(from, seriesId, data, msgId);
      };

      // When a peer announces what data they have
      mesh['handlers'].onDataHave = (from: string, seriesIds: string[]) => {
        console.log(`[P2P] Peer ${from.slice(0, 8)} has ${seriesIds.length} series: [${seriesIds.join(', ')}]`);

        // Update our tracking map
        if (!peerDataMapRef.current.has(from)) {
          peerDataMapRef.current.set(from, new Set());
        }
        const peerData = peerDataMapRef.current.get(from)!;
        seriesIds.forEach(id => peerData.add(id));

        // Proactive replication: if we don't have this data, consider fetching it
        // This helps ensure data survives even if original peer leaves
        seriesIds.forEach(async (seriesId) => {
          // Skip if we already have it
          if (localDataRef.current.has(seriesId)) return;

          // Count how many peers have this data
          let replicaCount = 0;
          for (const [_, peerDataSet] of peerDataMapRef.current) {
            if (peerDataSet.has(seriesId)) replicaCount++;
          }

          // If only 1-2 peers have it and we're connected to enough peers, replicate
          // This creates redundancy across the mesh
          const meshStats = mesh.getStats();
          if (replicaCount <= 2 && meshStats.directPeers >= 2) {
            console.log(`[P2P] Low replica count (${replicaCount}) for ${seriesId}, fetching for redundancy`);

            // Request the data
            const msgId = mesh.requestData(seriesId);

            // Set up one-time handler to store the replicated data
            const timeout = setTimeout(() => {
              pendingP2PRequests.delete(msgId);
            }, 5000);

            pendingP2PRequests.set(msgId, {
              seriesId,
              resolve: async (data) => {
                if (data) {
                  // Store in DuckDB for future serving
                  const dbPoints = data.timestamps.map((ts, i) => ({
                    seriesId,
                    eventTime: ts,
                    ingestTime: Date.now(),
                    value: data.values[i],
                  }));
                  await db.insertPoints(dbPoints, seriesId);
                  localDataRef.current.add(seriesId);
                  console.log(`[P2P] Replicated ${seriesId} (${data.timestamps.length} points) for redundancy`);
                  announceLocalData();
                }
              },
              timeout,
            });
          }
        });
      };

      // When a new peer connects, announce our data to them
      const originalOnPeerConnected = mesh['handlers'].onPeerConnected;
      mesh['handlers'].onPeerConnected = (peerId: PeerId) => {
        originalOnPeerConnected?.(peerId);

        // Announce our data inventory to new peer after a short delay
        setTimeout(() => {
          if (localDataRef.current.size > 0) {
            const seriesIds = Array.from(localDataRef.current);
            mesh.announceData(seriesIds);
            console.log(`[P2P] Announced ${seriesIds.length} series to new peer ${peerId.slice(0, 8)}`);
          }
        }, 500);
      };

      // When a peer disconnects, clean up their data from our map
      const originalOnPeerDisconnected = mesh['handlers'].onPeerDisconnected;
      mesh['handlers'].onPeerDisconnected = (peerId: PeerId) => {
        originalOnPeerDisconnected?.(peerId);
        peerDataMapRef.current.delete(peerId);
      };
    };

    // Try immediately with aggressive retry until handlers are set up
    setupP2PHandlers();

    // Fast initial polling (100ms) for the first 2 seconds, then slow down
    let attempts = 0;
    const fastInterval = setInterval(() => {
      if (attempts++ < 20) {
        setupP2PHandlers(); // Fast polling for 2 seconds
      }
    }, 100);

    // Fallback slower polling if fast polling didn't catch it
    const slowInterval = setInterval(setupP2PHandlers, 1000);

    // Stop all checking after 30 seconds
    const timeout = setTimeout(() => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
    }, 30000);

    return () => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
      clearTimeout(timeout);
    };
  }, []);

  // Update peer status periodically
  useEffect(() => {
    const updatePeerStatus = async () => {
      const peerId = getNetworkPeerId();
      const signaling = getNetworkSignaling();
      const manager = getNetworkManagerInstance();
      const mesh = getNetworkMesh();

      // Get stats from manager if available
      const stats = manager?.getStats?.();
      const connectedCount = stats?.discovery?.connectedPeers || 0;

      // Get mesh stats
      const meshStats = mesh?.getStats?.();
      const meshPeers = meshStats?.directPeers || 0;
      const meshConnected = mesh?.isReady?.() || false;

      // Use mesh stats directly - no need for external stats server
      const networkPeers = meshPeers;
      const networkPeerList: string[] = mesh?.getConnectedPeers?.() || [];

      setPeerStatus({
        peerId: peerId || 'Not connected',
        connectedPeers: mesh?.getConnectedPeers?.() || [],
        signalingConnected: signaling?.isReady?.() || false,
        dhtReady: !!peerId, // DHT is ready if we have a peer ID
        meshConnected,
        meshPeers,
        announcedContent: [],
        networkPeers,
        networkPeerList,
      });
    };

    updatePeerStatus();
    const interval = setInterval(updatePeerStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  // Ref to track current series values without triggering re-renders
  const seriesValuesRef = useRef<Float64Array>(new Float64Array(0));
  useEffect(() => {
    if (series.length > 0 && series[0]?.values) {
      seriesValuesRef.current = series[0].values;
    }
  }, [series]);

  // Tagline cycling effect with terminal-style animation
  // Also cycles waveforms in sync when showing demo data
  useEffect(() => {
    let taglineIdx = taglineIndex;
    let waveformIdx = waveformIndex;

    const cycleInterval = setInterval(async () => {
      // Change tagline immediately (no fade out for perfect sync)
      taglineIdx = (taglineIdx + 1) % D4DA_TAGLINES.length;
      setTaglineIndex(taglineIdx);
      const tagline = D4DA_TAGLINES[taglineIdx];
      const newText = tagline.text;
      setIsStyledTagline(tagline.styled);

      // Restart the 4s animation by changing key
      setFourAnimKey(prev => prev + 1);

      // Cycle waveform if showing demo data
      if (isDemo && db) {
        waveformIdx = (waveformIdx + 1) % DEMO_WAVEFORMS.length;
        setWaveformIndex(waveformIdx);
        const waveform = DEMO_WAVEFORMS[waveformIdx];

        // Store current values for animation (from ref, not state)
        const currentValues = seriesValuesRef.current;

        // Generate new demo data with the new waveform
        const points = generateDemoData(1000, waveform);
        await db.insertPoints(points, `demo_${waveform}`);
        const res = await db.querySeries(`demo_${waveform}`);

        // Generate staggered delays for animation (use fewer points for performance)
        const animPoints = Math.min(2000, res.values.length);
        const delays = generateTransitionDelays(animPoints);

        // Store from/to values for animation (downsampled for performance)
        const stride = Math.max(1, Math.floor(res.values.length / animPoints));
        const fromSampled = new Float64Array(animPoints);
        const toSampled = new Float64Array(animPoints);
        for (let i = 0; i < animPoints; i++) {
          const srcIdx = Math.min(i * stride, currentValues.length - 1);
          fromSampled[i] = currentValues[srcIdx] || 0;
          toSampled[i] = res.values[Math.min(i * stride, res.values.length - 1)] || 0;
        }

        transitionRef.current = {
          fromValues: fromSampled,
          toValues: toSampled,
        };

        // Animation timing: 500ms drop + 500ms rise = 1s total, leaving 3.4s for static view
        const dropDuration = 500;
        const riseDuration = 500;

        // Start drop animation (keep OLD series data during drop)
        setTransition({
          progress: 0,
          phase: 'drop',
          delays,
          fromValues: fromSampled,
          toValues: toSampled,
        });

        // After drop completes: update series data, then start rise
        setTimeout(() => {
          // Update series data to new waveform
          setSeries([{
            id: `demo_${waveform}`,
            label: WAVEFORM_LABELS[waveform],
            timestamps: res.timestamps,
            values: res.values,
            color: SERIES_COLORS[0],
            source: 'demo' as DataSource,
            provider: 'demo',
            license: { type: 'public_domain', shareable: true },
            pointCount: res.timestamps.length,
          }]);

          // Start rise animation
          setTransition({
            progress: 0,
            phase: 'rise',
            delays,
            fromValues: fromSampled,
            toValues: toSampled,
          });
        }, dropDuration);

        setTimeout(() => {
          setTransition(null);
        }, dropDuration + riseDuration);
      }

      // Typewriter effect
      let charIndex = 0;
      setDisplayedText('');

      const typeInterval = setInterval(() => {
        charIndex++;
        setDisplayedText(newText.slice(0, charIndex));
        if (charIndex >= newText.length) {
          clearInterval(typeInterval);
        }
      }, 30); // 30ms per character
    }, 4444); // Change every 4444ms (D4DA Easter egg)

    return () => clearInterval(cycleInterval);
  }, [isDemo, db]); // Only re-create interval when isDemo or db changes

  // Wallet connection handler
  const connectWallet = async () => {
    const wallet = getWallet();
    setWalletState('connecting');
    const result = await wallet.connect();
    if (result.ok) {
      setWalletState('connected');
      setWalletInfo(result.value);
    } else {
      setWalletState('error');
      console.error('Wallet connection failed:', result.error);
    }
  };

  const disconnectWallet = () => {
    const wallet = getWallet();
    wallet.disconnect();
    setWalletState('disconnected');
    setWalletInfo(null);
  };

  useEffect(() => {
    // Initialize Worker and generate demo data
    db.init()
      .then(async () => {
        setStatus('Worker initialized. Generating demo data...');

        // Generate first waveform (Game of Life)
        const firstWaveform = DEMO_WAVEFORMS[0];
        const points = generateDemoData(1000, firstWaveform);
        await db.insertPoints(points, `demo_${firstWaveform}`);

        // Query back from Worker (tests zero-copy transfer)
        const res = await db.querySeries(`demo_${firstWaveform}`);
        setSeries([{
          id: `demo_${firstWaveform}`,
          label: WAVEFORM_LABELS[firstWaveform],
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[0],
          source: 'demo',
          provider: 'demo',
          license: { type: 'public_domain', shareable: true },
          pointCount: res.timestamps.length,
        }]);
        setIsDemo(true);
        setStatus('Ready');
      })
      .catch((err) => {
        console.error('Initialization failed:', err);
        setStatus(`☒ Initialization failed: ${err.message}`);
      });

    // Prevent default drag-and-drop behavior globally
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
      document.body.addEventListener(eventName, preventDefaults);
    });

    return () => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        document.body.removeEventListener(eventName, preventDefaults);
      });
    };
  }, []);

  const onDrop = async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;

    await handleFileDrop(db, e.dataTransfer.files, setStatus);

    // Visualize the first dropped file
    const lastFile = e.dataTransfer.files[0];
    const seriesId = lastFile.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    try {
      const res = await db.querySeries(seriesId);
      setSeries((prev) => {
        const filtered = prev.filter((s) => s.id !== seriesId);
        const newSeries: SeriesData = {
          id: seriesId,
          label: lastFile.name,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[filtered.length % SERIES_COLORS.length],
          source: 'cache',
          provider: 'file_upload',
          license: { type: 'unknown', shareable: false },
          pointCount: res.timestamps.length,
        };
        return [...filtered, newSeries];
      });
      setStatus(`Loaded ${res.timestamps.length.toLocaleString()} points`);
    } catch (err) {
      console.error('Could not query dropped series:', err);
      setStatus(`☒ Could not visualize ${seriesId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Find matching DATA_SOURCE by provider and params
  const findMatchingSource = (dataset: { provider: string; params: Record<string, unknown> }): typeof DATA_SOURCES[0] | null => {
    return DATA_SOURCES.find(src => {
      if (src.provider !== dataset.provider) return false;
      // Match by key param based on provider
      switch (dataset.provider) {
        case 'coingecko': return src.params.coinId === dataset.params.coinId;
        case 'wikipedia': return src.params.article === dataset.params.article;
        case 'github': return src.params.repoPath === dataset.params.repoPath;
        case 'openmeteo': {
          const srcLoc = src.params.location as { lat: number; lon: number } | undefined;
          const dsLoc = dataset.params.location as { lat: number; lon: number } | undefined;
          return srcLoc && dsLoc && Math.abs(srcLoc.lat - dsLoc.lat) < 0.1 && Math.abs(srcLoc.lon - dsLoc.lon) < 0.1;
        }
        default: return false;
      }
    }) ?? null;
  };

  // Run a question by fetching all its datasets (non-blocking, parallel)
  const runQuestion = async (question: typeof EXAMPLE_QUESTIONS[0]) => {
    setSeries([]); // Clear existing series for new question
    setIsDemo(false); // Stop demo cycling
    setStatus(`Loading: ${question.question}`);

    // Find matching DATA_SOURCES for each dataset
    const matchedSources = question.datasets.map(ds => findMatchingSource(ds) ?? ds);

    // Mark all as loading
    const ids = matchedSources.map(s => s.id);
    setLoadingIds(prev => new Set([...prev, ...ids]));

    // Fetch all in parallel (non-blocking)
    const results = await Promise.allSettled(
      matchedSources.map((source, i) => fetchExample(source, i, false))
    );

    // Remove from loading
    setLoadingIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => next.delete(id));
      return next;
    });

    const failures = results.filter(r => r.status === 'rejected');
    if (failures.length > 0) {
      setStatus(`★ ${question.question} (${failures.length} failed)`);
    } else {
      setStatus(`★ ${question.question}`);
    }
  };

  // Fetch data from a single data source
  const fetchExample = async (query: typeof DATA_SOURCES[0], colorIndex?: number, clearDemo = true) => {
    const startTime = performance.now();

    // Add to per-source loading state (non-blocking)
    setLoadingIds(prev => new Set([...prev, query.id]));
    setCurrentQuery(query.id);
    setIsDemo(false); // Stop demo cycling when user loads real data

    // Always clear demo waveforms when loading real data
    setSeries((prev) => prev.filter((s) => s.source !== 'demo'));

    // Helper to calculate size of Float64Arrays (8 bytes per element)
    const calcSize = (timestamps: { length: number }, values: { length: number }) =>
      (timestamps.length + values.length) * 8;

    // 1. Check local cache first (DuckDB)
    try {
      const cached = await db.querySeries(query.id);
      if (cached.timestamps.length > 0) {
        const latencyMs = Math.round(performance.now() - startTime);
        const sizeBytes = calcSize(cached.timestamps, cached.values);
        logFetch({ seriesId: query.id, label: query.label, source: 'cache', points: cached.timestamps.length, latencyMs, sizeBytes });
        setStatus(`★ ${query.label} (from cache)`);

        const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };
        setSeries((prev) => {
          const filtered = prev.filter((s) => s.id !== query.id);
          const newSeries: SeriesData = {
            id: query.id,
            label: query.label,
            timestamps: cached.timestamps,
            values: cached.values,
            color: SERIES_COLORS[(colorIndex ?? filtered.length) % SERIES_COLORS.length],
            source: 'cache',
            provider: query.provider,
            license,
            pointCount: cached.timestamps.length,
          };
          return [...filtered, newSeries];
        });
        setLoadingIds(prev => { const next = new Set(prev); next.delete(query.id); return next; });
        return;
      }
    } catch (e) {
      // No cached data
    }

    // 2. Try P2P network
    let p2pResult: { timestamps: number[]; values: number[]; peerId: string } | null = null;
    const mesh = getNetworkMesh();
    if (mesh && mesh.getStats().directPeers > 0) {
      setStatus(`Asking ${mesh.getStats().directPeers} peers for ${query.label}...`);
      p2pResult = await tryP2PFetch(query.id, 5000);
    }

    if (p2pResult) {
      // Got data from P2P!
      const latencyMs = Math.round(performance.now() - startTime);
      const sizeBytes = calcSize(p2pResult.timestamps, p2pResult.values);
      logFetch({ seriesId: query.id, label: query.label, source: 'p2p', peerId: p2pResult.peerId, points: p2pResult.timestamps.length, latencyMs, sizeBytes });
      setStatus(`★ ${query.label} (from peer ${p2pResult.peerId.slice(0, 8)})`);

      // Insert into local DB
      const dbPoints = p2pResult.timestamps.map((ts, i) => ({
        seriesId: query.id,
        eventTime: ts,
        ingestTime: Date.now(),
        value: p2pResult!.values[i],
      }));
      await db.insertPoints(dbPoints, query.id);

      const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };
      setSeries((prev) => {
        const filtered = prev.filter((s) => s.id !== query.id);
        const newSeries: SeriesData = {
          id: query.id,
          label: query.label,
          timestamps: new Float64Array(p2pResult.timestamps),
          values: new Float64Array(p2pResult.values),
          color: SERIES_COLORS[(colorIndex ?? filtered.length) % SERIES_COLORS.length],
          source: 'p2p',
          peerId: p2pResult.peerId,
          provider: query.provider,
          license,
          pointCount: p2pResult.timestamps.length,
        };
        return [...filtered, newSeries];
      });
      // Announce that we now have this data (for redistribution if license allows)
      if (license.shareable) {
        addToLocalData(query.id);
      }
      setLoadingIds(prev => { const next = new Set(prev); next.delete(query.id); return next; });
      return;
    }

    // 3. Fallback to API (last resort)
    setStatus(`Fetching ${query.label} from API...`);

    try {
      let points: { timestamp: number; value: number }[] = [];
      let forceDemoSource = false; // Set to true if API fails and we use demo data

      switch (query.provider) {
        case 'coingecko': {
          const fetcher = new CoinGeckoFetcher();
          const result = await fetcher.fetchSeries(query.params.coinId as string, query.params.days as number);
          if (result.ok) {
            points = result.value.points.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value
            }));
          } else {
            throw new Error(result.error.message);
          }
          break;
        }
        case 'openmeteo': {
          const fetcher = new OpenMeteoFetcher();
          const loc = query.params.location as { lat: number; lon: number; name: string };
          const result = await fetcher.fetchSeries(loc, query.params.days as number);
          if (result.ok) {
            points = result.value.points.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value
            }));
          } else {
            throw new Error(result.error.message);
          }
          break;
        }
        case 'wikipedia': {
          const fetcher = new WikipediaFetcher();
          const result = await fetcher.fetchSeries(query.params.article as string, query.params.days as number);
          if (result.ok) {
            points = result.value.points.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value
            }));
          } else {
            throw new Error(result.error.message);
          }
          break;
        }
        case 'github': {
          const fetcher = new GitHubFetcher();
          const result = await fetcher.fetchSeries(query.params.repoPath as string);
          if (result.ok) {
            points = result.value.points.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value
            }));
          } else {
            throw new Error(result.error.message);
          }
          break;
        }
        case 'manifold': {
          try {
            const fetcher = new ManifoldFetcher();
            const topicSlug = (query.params.topicSlug as string) ?? 'us-politics';
            // Fetch markets by topic and get probability history for top market
            const marketsResult = await fetcher.fetchMarketsByTopic(topicSlug, { limit: 10 });
            if (marketsResult.ok && marketsResult.value.length > 0) {
              // Get the highest-volume market
              const topMarket = marketsResult.value.sort((a, b) => (b.volume || 0) - (a.volume || 0))[0];
              const seriesResult = await fetcher.fetchSeries(topMarket.id);
              if (seriesResult.ok) {
                points = seriesResult.value.points.map((p) => ({
                  timestamp: Number(p.eventTime),
                  value: p.value * 100 // Convert probability to percentage
                }));
              } else {
                throw new Error(seriesResult.error.message);
              }
            } else {
              throw new Error(marketsResult.ok ? 'No markets found' : marketsResult.error.message);
            }
          } catch (e) {
            // Fallback to demo data if API fails (CORS, network, etc.)
            console.warn('[Manifold] API failed, using demo data:', e);
            const { createDemoManifoldData } = await import('./data/fetchers/manifold');
            const demoPoints = createDemoManifoldData(query.id, 180, 0.5);
            points = demoPoints.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value * 100
            }));
            forceDemoSource = true;
          }
          break;
        }
        case 'polymarket': {
          // Polymarket API has CORS restrictions - use demo data in browser
          // Real fetching works server-side or via proxy
          console.warn('[Polymarket] Using demo data (CORS blocks browser requests)');
          const { createDemoPolymarketData } = await import('./data/fetchers/polymarket');
          const demoPoints = createDemoPolymarketData(query.id, 180, 0.5);
          points = demoPoints.map((p) => ({
            timestamp: Number(p.eventTime),
            value: p.value * 100 // Convert probability to percentage
          }));
          forceDemoSource = true;
          break;
        }
        case 'fred': {
          try {
            const fetcher = new FREDFetcher(); // Uses DEMO_KEY by default
            const seriesId = query.params.seriesId as string;
            const result = await fetcher.fetchSeries(seriesId);
            if (result.ok) {
              points = result.value.points.map((p) => ({
                timestamp: Number(p.eventTime),
                value: p.value
              }));
            } else {
              throw new Error(result.error.message);
            }
          } catch (e) {
            // Fallback to demo data if API fails (rate limiting, CORS, etc.)
            console.warn('[FRED] API failed, using demo data:', e);
            const { createDemoFREDData } = await import('./data/fetchers/fred');
            const seriesId = query.params.seriesId as string;
            const demoPoints = createDemoFREDData(seriesId, 365);
            points = demoPoints.map((p) => ({
              timestamp: Number(p.eventTime),
              value: p.value
            }));
            forceDemoSource = true;
          }
          break;
        }
        default:
          throw new Error(`Unknown provider: ${query.provider}`);
      }

      if (points.length === 0) {
        throw new Error('No data returned');
      }

      // Insert into DuckDB
      const dbPoints = points.map((p) => ({
        seriesId: query.id,
        eventTime: p.timestamp,
        ingestTime: Date.now(),
        value: p.value,
      }));
      await db.insertPoints(dbPoints, query.id);

      // Determine source type and license
      const isDemo = query.provider.startsWith('demo') || forceDemoSource;
      const source: DataSource = isDemo ? 'demo' : 'api';
      const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };

      // Log the fetch
      const latencyMs = Math.round(performance.now() - startTime);
      const sizeBytes = points.length * 16; // timestamp (8) + value (8) per point
      logFetch({ seriesId: query.id, label: query.label, source: isDemo ? 'demo' : 'api', points: points.length, latencyMs, sizeBytes });

      // Query back and add to series
      const res = await db.querySeries(query.id);

      // Create verified data with cryptographic attestation
      const myPeerId = getNetworkPeerId();
      if (myPeerId && license.shareable) {
        const verifiedData = await createVerifiedData({
          seriesId: query.id,
          timestamps: Array.from(res.timestamps),
          values: Array.from(res.values),
          sourcePeerId: myPeerId,
          provider: query.provider,
          license: license.type,
          shareable: license.shareable,
          sourceUrl: license.url,
        });
        verifiedDataRegistry.store(verifiedData);
        console.log(`[Data] Created verified data for ${query.id} (hash: ${verifiedData.contentHash.slice(0, 16)}...)`);
      }

      setSeries((prev) => {
        const filtered = prev.filter((s) => s.id !== query.id);
        const newSeries: SeriesData = {
          id: query.id,
          label: query.label,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[(colorIndex ?? filtered.length) % SERIES_COLORS.length],
          source,
          provider: query.provider,
          license,
          pointCount: res.timestamps.length,
        };
        return [...filtered, newSeries];
      });
      // Announce that we have this data (for redistribution if license allows)
      if (license.shareable) {
        addToLocalData(query.id);
      }
      setStatus(`★ ${query.label}`);
    } catch (err) {
      console.error('Fetch failed:', err);
      setStatus(`☒ ${query.label} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingIds(prev => { const next = new Set(prev); next.delete(query.id); return next; });
    }
  };

  return (
    <div
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop as any}
      style={{
        minHeight: '100vh',
        background: '#0a0a0a',
        color: '#ccc',
        border: isDragOver ? '3px dashed #fff' : 'none',
        transition: 'border 0.2s',
      }}
    >
      {/* Header with Wallet Connect */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '10px 20px',
        maxWidth: '1234px',
        margin: '0 auto',
        width: 'calc(100% - 40px)',
        boxSizing: 'border-box',
        flexWrap: 'wrap',
        gap: '10px',
      }}>
        {/* Left: Logo + Tagline */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
        }}>
          {/* D4DA Logo - tap 4 times in 4 seconds for easter egg */}
          <h1
            onClick={handleLogoClick}
            style={{
              margin: 0,
              fontFamily: '"SF Pro Display", "Helvetica Neue", Arial, sans-serif',
              fontWeight: 200,
              fontSize: '32px',
              letterSpacing: '2px',
              display: 'flex',
              alignItems: 'center',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            D<RotatingFour size={1} animKey={fourAnimKey} />DA
          </h1>

          {/* Cycling tagline with terminal animation */}
          <div style={{
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#888',
            display: 'flex',
            alignItems: 'center',
            width: '280px',
            overflow: 'hidden',
          }}>
            <span style={{ color: '#daf902', marginRight: '6px' }}>$</span>
            <span
              className={taglineVisible ? '' : 'glitch-out'}
              style={{
                display: 'inline',
                transition: taglineVisible ? 'none' : 'all 0.3s ease',
                opacity: taglineVisible ? 1 : 0,
                transform: taglineVisible ? 'translateX(0)' : 'translateX(-10px)',
                filter: taglineVisible ? 'none' : 'blur(2px)',
              }}
            >
              {(() => {
                const text = displayedText;
                const words = text.split(' ');
                return words.map((word, wordIndex) => (
                  <span key={wordIndex}>
                    {wordIndex > 0 && ' '}
                    {word.split('').map((char, charIndex) => (
                      <span
                        key={charIndex}
                        style={{
                          color: charIndex === 0 ? '#daf902' : '#7fff7f',
                          fontWeight: charIndex === 0 ? 'bold' : 'normal',
                        }}
                      >
                        {char}
                      </span>
                    ))}
                  </span>
                ));
              })()}
            </span>
            <span style={{
              display: 'inline-block',
              width: '8px',
              height: '14px',
              background: '#daf902',
              marginLeft: '2px',
              animation: 'blink 1s step-end infinite',
            }} />
          </div>
        </div>

        {/* Center: Peer Status (compact) */}
        <div style={{
          display: 'flex',
          gap: '16px',
          fontSize: '11px',
          alignItems: 'center',
          fontFamily: 'monospace',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              className={peerStatus.dhtReady && !peerStatus.meshPeers ? 'mesh-connecting' : ''}
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: peerStatus.meshPeers > 0 ? '#7fff7f' : peerStatus.meshConnected ? '#daf902' : peerStatus.dhtReady ? '#00eeee' : '#666',
                display: 'inline-block',
                boxShadow: peerStatus.meshPeers > 0 ? '0 0 6px #7fff7f' : peerStatus.meshConnected ? '0 0 6px #daf902' : 'none',
                color: peerStatus.dhtReady && !peerStatus.meshPeers ? '#00eeee' : 'inherit',
              }}
            />
            <span style={{ color: peerStatus.meshPeers > 0 ? '#7fff7f' : peerStatus.meshConnected ? '#daf902' : peerStatus.dhtReady ? '#00eeee' : '#666' }}>
              {peerStatus.meshPeers > 0 ? `Mesh (${peerStatus.meshPeers})` : peerStatus.meshConnected ? 'Mesh' : peerStatus.dhtReady ? 'Local' : 'Offline'}
              {peerStatus.dhtReady && !peerStatus.meshPeers && (
                <span style={{ color: '#666', fontSize: '9px', marginLeft: '4px' }}>connecting...</span>
              )}
            </span>
          </div>
          <span style={{ color: '#888' }}>
            {peerStatus.peerId ? `${peerStatus.peerId.slice(0, 8)}...` : 'N/A'}
          </span>
          {/* Peer count with click dropdown */}
          <div style={{ position: 'relative' }}>
            <span
              onClick={() => peerStatus.networkPeerList.length > 0 && setShowPeerList(!showPeerList)}
              style={{
                color: '#888',
                cursor: peerStatus.networkPeerList.length > 0 ? 'pointer' : 'default',
                userSelect: 'none',
              }}
            >
              <span style={{
                color: peerStatus.networkPeers > 1 ? '#7fff7f' : '#ccc',
                fontWeight: 600,
              }}>
                {peerStatus.networkPeers}
              </span>
              {' '}{peerStatus.networkPeers === 1 ? 'peer' : 'peers'}
              {peerStatus.networkPeerList.length > 0 && (
                <span style={{ marginLeft: '4px', color: '#666' }}>{showPeerList ? '▴' : '▾'}</span>
              )}
            </span>
            {/* Dropdown with peer list */}
            {showPeerList && peerStatus.networkPeerList.length > 0 && (
              <div style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '8px',
                background: '#111',
                border: '1px solid #333',
                borderRadius: '6px',
                padding: '8px 0',
                minWidth: '180px',
                maxHeight: '200px',
                overflowY: 'auto',
                zIndex: 1000,
                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
              }}>
                <div style={{ padding: '4px 12px 8px', color: '#666', fontSize: '10px', borderBottom: '1px solid #222' }}>
                  Network Peers ({peerStatus.networkPeerList.length})
                </div>
                {peerStatus.networkPeerList.map((peer, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '6px 12px',
                      color: peer === peerStatus.peerId ? '#7fff7f' : '#ccc',
                      fontSize: '11px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <span style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: peer === peerStatus.peerId ? '#7fff7f' : '#666',
                      flexShrink: 0,
                    }} />
                    <span style={{ fontFamily: 'monospace' }}>
                      {peer.length > 16 ? `${peer.slice(0, 8)}...${peer.slice(-4)}` : peer}
                    </span>
                    {peer === peerStatus.peerId && (
                      <span style={{ color: '#666', fontSize: '9px' }}>(you)</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Network Monitor Link */}
          <a
            href="/dash/"
            style={{
              color: '#666',
              textDecoration: 'none',
              fontSize: '11px',
              padding: '4px 8px',
              border: '1px solid #333',
              borderRadius: '4px',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              (e.target as HTMLElement).style.color = '#daf902';
              (e.target as HTMLElement).style.borderColor = '#daf902';
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLElement).style.color = '#666';
              (e.target as HTMLElement).style.borderColor = '#333';
            }}
          >
            Monitor
          </a>
          {/* Fetch Log Button */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setShowFetchLog(!showFetchLog)}
              style={{
                color: fetchLog.length > 0 ? '#daf902' : '#666',
                background: 'transparent',
                border: '1px solid #333',
                borderRadius: '4px',
                fontSize: '11px',
                padding: '4px 8px',
                cursor: 'pointer',
                transition: 'all 0.2s',
              }}
              onMouseEnter={(e) => {
                (e.target as HTMLElement).style.borderColor = '#daf902';
              }}
              onMouseLeave={(e) => {
                (e.target as HTMLElement).style.borderColor = '#333';
              }}
            >
              Log {fetchLog.length > 0 && `(${fetchLog.length})`}
            </button>
            {showFetchLog && (
              <div style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '8px',
                background: '#0a0a0a',
                border: '1px solid #333',
                borderRadius: '6px',
                padding: '0',
                minWidth: '320px',
                maxHeight: '300px',
                overflowY: 'auto',
                zIndex: 1000,
                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
              }}>
                <div style={{ padding: '8px 12px', color: '#888', fontSize: '10px', borderBottom: '1px solid #222', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Fetch Activity Log</span>
                  {fetchLog.length > 0 && (
                    <button
                      onClick={() => setFetchLog([])}
                      style={{ background: 'transparent', border: 'none', color: '#666', cursor: 'pointer', fontSize: '10px' }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {fetchLog.length === 0 ? (
                  <div style={{ padding: '16px', color: '#555', fontSize: '11px', textAlign: 'center' }}>
                    No fetches yet
                  </div>
                ) : (
                  fetchLog.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        padding: '8px 12px',
                        borderBottom: '1px solid #1a1a1a',
                        fontSize: '11px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ color: '#ccc', fontWeight: 500 }}>{entry.label}</span>
                        <span style={{
                          color: entry.source === 'cache' ? '#888' : entry.source === 'p2p' ? '#7fff7f' : entry.source === 'api' ? '#00eeee' : '#ff9f1c',
                          textTransform: 'uppercase',
                          fontSize: '9px',
                          padding: '2px 6px',
                          background: entry.source === 'cache' ? '#1a1a1a' : entry.source === 'p2p' ? '#0a1a0a' : entry.source === 'api' ? '#0a1a1a' : '#1a150a',
                          borderRadius: '3px',
                        }}>
                          {entry.source}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#666', fontSize: '10px' }}>
                        <span>
                          {entry.points.toLocaleString()} pts
                          {entry.peerId && ` · peer ${entry.peerId.slice(0, 8)}`}
                        </span>
                        <span style={{ display: 'flex', gap: '8px' }}>
                          <span style={{ color: entry.latencyMs < 100 ? '#7fff7f' : entry.latencyMs < 500 ? '#daf902' : '#ff9f1c' }}>
                            {entry.latencyMs}ms
                          </span>
                          <span>{entry.sizeBytes > 1024 ? `${(entry.sizeBytes / 1024).toFixed(1)}KB` : `${entry.sizeBytes}B`}</span>
                          <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Wallet Connect Button */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {walletState === 'connected' && walletInfo ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                padding: '6px 12px',
                background: '#1a1a1a',
                border: '1px solid #333',
                borderRadius: '4px',
                fontSize: '11px',
                color: '#ccc',
              }}>
                {walletInfo.address.slice(0, 6)}...{walletInfo.address.slice(-4)}
                <span style={{ marginLeft: '6px', color: walletInfo.isBase ? '#7fff7f' : '#888' }}>
                  ({walletInfo.chainName})
                </span>
              </span>
              <button
                onClick={disconnectWallet}
                style={{
                  padding: '6px 12px',
                  background: 'transparent',
                  color: '#daf902',
                  border: '1px solid #daf902',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontSize: '11px',
                }}
              >Disconnect</button>
            </div>
          ) : (
            <button
              onClick={connectWallet}
              disabled={walletState === 'connecting'}
              style={{
                padding: '8px 16px',
                background: walletState === 'connecting' ? '#333' : 'transparent',
                color: walletState === 'connecting' ? '#888' : '#daf902',
                border: `1px solid ${walletState === 'connecting' ? '#444' : '#daf902'}`,
                borderRadius: '4px',
                cursor: walletState === 'connecting' ? 'wait' : 'pointer',
                fontSize: '12px',
              }}
            >
              {walletState === 'connecting' ? 'Connecting...' : 'Connect Wallet'}
            </button>
          )}
        </div>
      </div>

      {/* Status message - only show when loading or error */}
      {(loading || status.startsWith('☒')) && (
        <div class="info">
          <span class="status">{status}</span>
        </div>
      )}

      {/* Query Panel - Terminal aesthetic */}
      <div style={{
        margin: '10px auto 20px',
        width: 'calc(100% - 40px)',
        maxWidth: '1234px',
        padding: '20px',
        background: 'linear-gradient(180deg, #0d0d0d 0%, #0a0a0a 100%)',
        borderRadius: '8px',
        border: '1px solid #1a1a1a',
        fontFamily: 'monospace',
        boxSizing: 'border-box',
      }}>
        {/* Query prompt */}
        <div style={{
          color: '#666',
          fontSize: '11px',
          letterSpacing: '0.5px',
          marginBottom: '16px',
          textTransform: 'uppercase',
        }}>
          <span style={{ color: '#daf902' }}>$</span> query --correlate
        </div>

        {/* Question grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '12px',
          marginBottom: '24px',
        }}>
          {EXAMPLE_QUESTIONS.map((q, idx) => (
            <button
              key={idx}
              onClick={() => runQuestion(q)}
              disabled={loading}
              style={{
                padding: '16px 18px',
                background: '#111',
                color: '#fff',
                border: '1px solid #222',
                borderRadius: '6px',
                cursor: loading ? 'wait' : 'pointer',
                fontSize: '13px',
                textAlign: 'left',
                opacity: loading ? 0.6 : 1,
                transition: 'all 0.15s ease',
                lineHeight: '1.5',
              }}
              onMouseEnter={(e) => {
                if (!loading) {
                  e.currentTarget.style.borderColor = '#daf902';
                  e.currentTarget.style.background = '#151515';
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#222';
                e.currentTarget.style.background = '#111';
              }}
            >
              <div style={{ color: '#fff', marginBottom: '6px', fontWeight: 500 }}>{q.question}</div>
              <div style={{ color: '#666', fontSize: '12px' }}>{q.description}</div>
            </button>
          ))}
        </div>

        {/* Sources prompt */}
        <div style={{
          color: '#666',
          fontSize: '11px',
          letterSpacing: '0.5px',
          marginBottom: '12px',
          textTransform: 'uppercase',
        }}>
          <span style={{ color: '#daf902' }}>$</span> sources --add
        </div>

        {/* Source chips */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {DATA_SOURCES.map((src) => {
            const isActive = series.some((s) => s.id === src.id);
            const isLoading = loadingIds.has(src.id);
            return (
              <button
                key={src.id}
                onClick={() => {
                  if (isActive) {
                    // Toggle off - remove from series
                    setSeries((prev) => prev.filter((s) => s.id !== src.id));
                  } else {
                    // Toggle on - fetch and add (don't clear existing)
                    fetchExample(src, undefined, false);
                  }
                }}
                disabled={isLoading}
                className={isLoading ? 'd4-chip--loading' : ''}
                style={{
                  padding: '8px 14px',
                  background: isActive ? '#1a2a1a' : isLoading ? 'rgba(218, 249, 2, 0.08)' : 'transparent',
                  color: isLoading ? '#daf902' : isActive ? '#7fff7f' : '#666',
                  border: `1px solid ${isLoading ? '#daf902' : isActive ? '#7fff7f33' : '#333'}`,
                  borderRadius: '4px',
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                  fontSize: '12px',
                  fontFamily: 'monospace',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  if (!isLoading && !isActive) {
                    e.currentTarget.style.borderColor = '#daf902';
                    e.currentTarget.style.color = '#daf902';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive && !isLoading) {
                    e.currentTarget.style.borderColor = '#333';
                    e.currentTarget.style.color = '#666';
                  }
                }}
              >
                {src.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-series chart/table with tabs */}
      <div style={{ position: 'relative', margin: '0 auto', maxWidth: '1200px' }}>
        {series.length > 0 ? (
          <>
            {/* Header: Legend + View Mode Tabs + Hover Data */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', flexWrap: 'wrap', gap: '12px', padding: '0 70px' }}>
              {/* Legend with Full Provenance Info */}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'stretch' }}>
                {/* Loading placeholder for series being fetched */}
                {loading && currentQuery && !series.some(s => s.id === currentQuery) && (() => {
                  const loadingSrc = DATA_SOURCES.find(s => s.id === currentQuery);
                  if (!loadingSrc) return null;
                  const nextColor = SERIES_COLORS[series.length % SERIES_COLORS.length];
                  return (
                    <div
                      key={`loading-${currentQuery}`}
                      className="d4-chip--loading"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        padding: '12px 16px',
                        background: 'linear-gradient(180deg, #0d0d0d 0%, #0a0a0a 100%)',
                        borderRadius: '6px',
                        fontFamily: 'monospace',
                        minWidth: '160px',
                        border: `1px solid ${nextColor}22`,
                        borderLeft: `3px solid ${nextColor}`,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ color: nextColor, fontWeight: 600, fontSize: '14px', letterSpacing: '-0.3px' }}>{loadingSrc.label}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '12px', color: '#666', fontSize: '12px' }}>
                        <span>Loading...</span>
                        <span style={{ color: '#daf902', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          {loadingSrc.provider}
                        </span>
                      </div>
                    </div>
                  );
                })()}
                {series.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      padding: '12px 16px',
                      background: 'linear-gradient(180deg, #0d0d0d 0%, #0a0a0a 100%)',
                      borderRadius: '6px',
                      fontFamily: 'monospace',
                      minWidth: '160px',
                      border: `1px solid ${s.color}22`,
                      borderLeft: `3px solid ${s.color}`,
                    }}
                  >
                    {/* Header row */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ color: s.color, fontWeight: 600, fontSize: '14px', letterSpacing: '-0.3px' }}>{s.label}</span>
                      <button
                        onClick={() => setSeries((prev) => prev.filter((x) => x.id !== s.id))}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#555',
                          cursor: 'pointer',
                          padding: '2px 6px',
                          fontSize: '16px',
                          lineHeight: 1,
                          borderRadius: '3px',
                          transition: 'all 0.15s',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = '#fff'; e.currentTarget.style.background = '#333'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = '#555'; e.currentTarget.style.background = 'transparent'; }}
                        title="Remove series"
                      >×</button>
                    </div>
                    {/* Stats row */}
                    <div style={{ display: 'flex', gap: '12px', color: '#888', fontSize: '12px' }}>
                      <span>{s.pointCount.toLocaleString()} pts</span>
                      <span style={{
                        color: s.source === 'p2p' ? '#7fff7f' : s.source === 'api' ? '#00eeee' : '#888',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                      }}>
                        {s.source}
                        {s.source === 'p2p' && s.peerId && (
                          <span style={{ color: '#666', marginLeft: '4px', fontSize: '10px' }}>
                            ({s.peerId.slice(0, 8)})
                          </span>
                        )}
                      </span>
                    </div>
                    {/* License row */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
                      <span style={{
                        padding: '3px 8px',
                        background: s.license.shareable ? '#1a2a1a' : '#2a1a1a',
                        color: s.license.shareable ? '#7fff7f' : '#ff7f7f',
                        borderRadius: '3px',
                        fontWeight: 500,
                      }}>
                        {s.license.shareable ? '↗ Shareable' : '⊘ Local'}
                      </span>
                      {s.license.url ? (
                        <a href={s.license.url} target="_blank" rel="noopener" style={{ color: '#666', textDecoration: 'none', fontSize: '10px' }} title={s.license.type}>
                          {s.license.type.replace('_', ' ').toUpperCase()}
                        </a>
                      ) : (
                        <span style={{ color: '#666', fontSize: '10px' }}>{s.license.type.replace('_', ' ').toUpperCase()}</span>
                      )}
                    </div>
                  </div>
                ))}
                {series.length > 1 && (
                  <button
                    onClick={() => setSeries([])}
                    style={{
                      background: 'transparent',
                      border: '1px solid #333',
                      color: '#666',
                      cursor: 'pointer',
                      padding: '12px 16px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      alignSelf: 'center',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#daf902'; e.currentTarget.style.color = '#daf902'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#333'; e.currentTarget.style.color = '#666'; }}
                  >
                    Clear All
                  </button>
                )}
              </div>

              {/* View Mode Tabs - Modern holo style */}
              <div style={{
                display: 'flex',
                gap: '0',
                background: 'linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)',
                borderRadius: '8px',
                padding: '3px',
                border: '1px solid #333',
                boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.5), 0 1px 0 rgba(255,255,255,0.05)',
              }}>
                <button
                  onClick={() => setViewMode('chart')}
                  style={{
                    padding: '8px 16px',
                    background: viewMode === 'chart'
                      ? 'linear-gradient(180deg, #daf902 0%, #b8d400 100%)'
                      : 'transparent',
                    color: viewMode === 'chart' ? '#0a0a0a' : '#666',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 600,
                    letterSpacing: '0.5px',
                    textTransform: 'uppercase',
                    transition: 'all 0.2s ease',
                    boxShadow: viewMode === 'chart'
                      ? '0 2px 8px rgba(218, 249, 2, 0.3), inset 0 1px 0 rgba(255,255,255,0.2)'
                      : 'none',
                  }}
                >Chart</button>
                <button
                  onClick={() => setViewMode('table')}
                  style={{
                    padding: '8px 16px',
                    background: viewMode === 'table'
                      ? 'linear-gradient(180deg, #daf902 0%, #b8d400 100%)'
                      : 'transparent',
                    color: viewMode === 'table' ? '#0a0a0a' : '#666',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 600,
                    letterSpacing: '0.5px',
                    textTransform: 'uppercase',
                    transition: 'all 0.2s ease',
                    boxShadow: viewMode === 'table'
                      ? '0 2px 8px rgba(218, 249, 2, 0.3), inset 0 1px 0 rgba(255,255,255,0.2)'
                      : 'none',
                  }}
                >Table</button>
              </div>
            </div>

            {/* Hover Data Display (only in chart mode) - fixed height to prevent layout shift */}
            {viewMode === 'chart' && (
              <div style={{
                background: hoverData ? '#111' : 'transparent',
                border: hoverData ? '1px solid #333' : '1px solid transparent',
                borderRadius: '4px',
                padding: '8px 12px',
                margin: '0 70px 10px',
                display: 'flex',
                gap: '20px',
                alignItems: 'center',
                fontSize: '12px',
                minHeight: '36px',
                visibility: hoverData ? 'visible' : 'hidden',
              }}>
                {hoverData && (
                  <>
                    <span style={{ color: '#bbb' }}>{hoverData.date}</span>
                    {hoverData.values.map((v, i) => (
                      <span key={i} style={{ color: v.color }}>
                        {v.label}: <strong>{formatValue(v.value)}</strong>
                      </span>
                    ))}
                  </>
                )}
              </div>
            )}

            {viewMode === 'chart' ? (
              /* Chart container with Y-axis labels */
              <div style={{ display: 'flex', alignItems: 'stretch' }}>
                {/* Left Y-axis (first series) */}
                {series[0] && (() => {
                  const vals = Array.from(series[0].values);
                  const min = Math.min(...vals);
                  const max = Math.max(...vals);
                  const mid = (max + min) / 2;
                  return (
                    <div style={{
                      width: '70px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      padding: '20px 5px',
                      fontSize: '10px',
                      color: series[0].color,
                      textAlign: 'right',
                    }}>
                      <div>
                        <div style={{ fontSize: '9px', color: '#666', marginBottom: '2px' }}>{series[0].label}</div>
                        <span>{formatValue(max)}</span>
                      </div>
                      <span>{formatValue(mid)}</span>
                      <span>{formatValue(min)}</span>
                    </div>
                  );
                })()}

                {/* Canvas */}
                <div style={{ flex: 1, position: 'relative' }}>
                  <MultiSeriesCanvas width={1060} height={400} series={series} onHover={setHoverData} transition={transition} />

                  {/* X-axis labels */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '5px 0',
                    fontSize: '10px',
                    color: '#888',
                  }}>
                    {series[0] && (
                      <>
                        <span>{formatDate(series[0].timestamps[0])}</span>
                        <span>{formatDate(series[0].timestamps[Math.floor(series[0].timestamps.length / 2)])}</span>
                        <span>{formatDate(series[0].timestamps[series[0].timestamps.length - 1])}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Right Y-axis (second series if exists) */}
                {series[1] && (() => {
                  const vals = Array.from(series[1].values);
                  const min = Math.min(...vals);
                  const max = Math.max(...vals);
                  const mid = (max + min) / 2;
                  return (
                    <div style={{
                      width: '70px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      padding: '20px 5px',
                      fontSize: '10px',
                      color: series[1].color,
                      textAlign: 'left',
                    }}>
                      <div>
                        <div style={{ fontSize: '9px', color: '#666', marginBottom: '2px' }}>{series[1].label}</div>
                        <span>{formatValue(max)}</span>
                      </div>
                      <span>{formatValue(mid)}</span>
                      <span>{formatValue(min)}</span>
                    </div>
                  );
                })()}
              </div>
            ) : (
              /* Table view */
              <DataTable series={series} />
            )}
          </>
        ) : loading && currentQuery ? (
          /* Show loading state with pulsing placeholder when fetching first source */
          (() => {
            const loadingSrc = DATA_SOURCES.find(s => s.id === currentQuery);
            return (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px', padding: '60px 20px' }}>
                <LoadingFour label={`Fetching ${loadingSrc?.label ?? 'data'}...`} size={2} />
                <div
                  className="d4-chip--loading"
                  style={{
                    padding: '16px 24px',
                    background: '#0d0d0d',
                    borderRadius: '8px',
                    border: '1px solid var(--d4-color-lime)',
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    color: 'var(--d4-color-lime)',
                  }}
                >
                  {loadingSrc?.label ?? currentQuery}
                </div>
              </div>
            );
          })()
        ) : (
          <LoadingFour label="Click a query above to fetch data" size={2} />
        )}
      </div>

      {/* Info bar fixed at bottom of screen */}
      <div style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        background: 'linear-gradient(to top, rgba(10, 10, 10, 0.95), rgba(10, 10, 10, 0.8))',
        borderTop: '1px solid #222',
        padding: '12px 20px',
        textAlign: 'center',
        fontSize: '12px',
        color: '#999',
        backdropFilter: 'blur(8px)',
        zIndex: 100,
      }}>
        Click any query above to fetch real data, or drag-and-drop a <code style={{ color: '#daf902' }}>.csv</code> / <code style={{ color: '#daf902' }}>.parquet</code> file.
        <span style={{ margin: '0 12px', color: '#444' }}>|</span>
        Check <a href="/bench/" style={{ color: '#7fff7f', textDecoration: 'none' }}>benchmarks</a> for performance validation
        <span style={{ margin: '0 12px', color: '#444' }}>|</span>
        <a href="/dash/" style={{ color: '#00eeee', textDecoration: 'none' }}>network monitor</a> for P2P stats.
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
