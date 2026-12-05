import type { DataSource, LicenseInfo, DataSourceDef, SeriesData, FetchLogEntry, PeerStatus, SourceMetadata } from './types';
export type { DataSource, LicenseInfo, DataSourceDef, SeriesData, FetchLogEntry, PeerStatus, SourceMetadata } from './types';
import { SERIES_COLORS, EXAMPLE_QUESTIONS, SEARCH_PLACEHOLDERS, D4DA_TAGLINES, TAGLINE_NO_REPEAT, pickNextTagline } from './presentation';
import { buildDataSources, sourceLicense, normalizeNoaaStationId } from '../../data/source-registry';
import { fetchExplorerSeries } from '../../data/fetchers/registry';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DatabaseService, type NetworkStatsSnapshot, type PeerHistoryRecord } from '../../lib/db';
import { attachContentDatabase } from '../../lib/content-store';
import { pluginHost } from '../../plugins/host';
import { preventDefaults, handleFileDrop } from '../../lib/ingest';
import { generateTransitionDelays, type TransitionState } from '../../lib/renderer';
import { bootstrapNetwork, exposeNetworkForDashboard, getNetworkManagerInstance, getNetworkMesh, getNetworkPeerId, getNetworkSignaling, type PeerId } from '../../network';
import { getWallet, type WalletInfo, type WalletState } from '../../identity/wallet';
import { getBootstrapFeeds } from '../../data/bootstrap';
import { getBundledSnapshots, type SeedEntry } from '../../data/seedLoader';

import { createVerifiedData, verifiedDataRegistry } from '../../network/verified-data';
import { SeriesExchange } from '../../network/series-exchange';
import { getApiKey, isApiKeyProvider } from '../../lib/api-keys';
import { buildSearchIndex, type IntentSearchIndex, type SearchResult } from '../../lib/intent-search';
import { trackProductEvent } from '../../lib/product-analytics';
import { shouldPersistFetchedSeries } from './data-policy';

type TabInventoryRecord = {
  updatedAt: number;
  seriesIds: string[];
};

const TAB_INVENTORY_PREFIX = 'd4da_local_data_tab:';
// Note: background tabs throttle timers heavily; keep TTL large enough to avoid
// "flapping" availability when a tab is not in the foreground.
const TAB_INVENTORY_HEARTBEAT_MS = 10000;
const TAB_INVENTORY_TTL_MS = 5 * 60 * 1000;
const P2P_INVENTORY_ANNOUNCE_MS = 15000;

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

function sameNormalizedArray(left: unknown, right: unknown): boolean {
  const leftNorm = normalizeTags(left);
  const rightNorm = normalizeTags(right);
  if (leftNorm.length !== rightNorm.length) return false;
  return leftNorm.every((value, index) => value === rightNorm[index]);
}

// P2P Data sharing: pending requests waiting for responses
function calcSize(timestamps: { length: number }, values: { length: number }) {
  return (timestamps.length + values.length) * 8;
}

function getOrCreateTabId(): string {
  try {
    const key = 'd4da_tab_id';
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function readDeviceTabInventories(nowMs: number): Set<string> {
  const available = new Set<string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(TAB_INVENTORY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const record = JSON.parse(raw) as TabInventoryRecord;
      if (!record?.updatedAt || !Array.isArray(record.seriesIds)) continue;
      if (nowMs - record.updatedAt > TAB_INVENTORY_TTL_MS) continue;
      record.seriesIds.forEach((id) => available.add(id));
    }
  } catch {
    // Ignore malformed or inaccessible storage.
  }
  return available;
}

function cleanSnapshotNote(data: SeedEntry): string {
  const parts: string[] = [];
  if (data.t.length > 0) {
    parts.push(`Captured through ${new Date(data.t.at(-1)!).toISOString().slice(0, 10)}`);
  }
  const cleanedNote = data.note
    ?.replace(/,\s*agent=user\b/gi, '')
    .replace(/\bagent=user\b/gi, '')
    .replace(/\.+$/, '')
    .trim();
  if (cleanedNote) parts.push(cleanedNote);
  const cleanedAttr = data.attribution?.replace(/\.+$/, '').trim();
  if (cleanedAttr) parts.push(cleanedAttr);
  return parts.length > 0 ? `${parts.join('. ')}.` : '';
}

function capturedSeries(source: DataSourceDef, data: SeedEntry, colorIndex: number): SeriesData {
  return { id: source.id, label: source.label, unit: source.unit,
    timestamps: new Float64Array(data.t), values: new Float64Array(data.v),
    color: SERIES_COLORS[colorIndex % SERIES_COLORS.length]!, source: 'demo',
    provider: source.provider, license: sourceLicense(source), pointCount: data.t.length,
    loadedAt: Date.now(), capturedSource: data.sourceHash ? { hash: data.sourceHash, url: data.sourceUrl, capturedAt: data.capturedAt, transformation: data.note } : undefined,
    note: cleanSnapshotNote(data) };
}

export function useMainController() {
  const exchangeRef = useRef<SeriesExchange | null>(null);
  // Services (singleton per hook lifetime)
  const db = useMemo(() => {
    const service = new DatabaseService();
    attachContentDatabase(service);
    pluginHost.setDatabase(service);
    return service;
  }, []);

  // Bootstrap network once
  useEffect(() => () => { void db.close().catch(error => console.error('[Main] Database close failed', error)); }, [db]);
  useEffect(() => {
    bootstrapNetwork()
      .then(() => exposeNetworkForDashboard())
      .catch((err) => console.warn('[Main] Network bootstrap failed (offline mode):', err));
  }, []);

  const bootstrapFeeds = useMemo(() => getBootstrapFeeds(), []);
  const dataSources = useMemo(() => buildDataSources(bootstrapFeeds), [bootstrapFeeds]);
  const sourceMetadataById = useMemo(() => new Map(
    dataSources.map((source, index) => {
      const feed = bootstrapFeeds[index]!;
      return [source.id, {
        sourceUrl: feed.source.url,
        provider: feed.source.provider,
        method: feed.source.method,
        frequency: feed.coverage.frequency,
        coverageStart: Number(feed.coverage.start),
        coverageEnd: Number(feed.coverage.end),
      } satisfies SourceMetadata] as const;
    }),
  ), [bootstrapFeeds, dataSources]);
  const searchIndex = useMemo(() => buildSearchIndex(bootstrapFeeds), [bootstrapFeeds]);
  const tabId = useMemo(() => getOrCreateTabId(), []);

  const [series, setSeries] = useState<SeriesData[]>([]);
  const [status, setStatus] = useState('Initializing Worker...');
  const [notices, setNotices] = useState<string[]>([]);
  const [highlightedSourceIds, setHighlightedSourceIds] = useState<Set<string>>(new Set());
  const [previewSourceIds, setPreviewSourceIds] = useState<Set<string>>(new Set());
  const [isDragOver, setDragOver] = useState(false);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [currentQuery, setCurrentQuery] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [hoverData, setHoverData] = useState<{ date: string; values: { label: string; unit?: string; value: number; color: string }[] } | null>(null);

  // Tagline cycling state
  const [taglineIndex, setTaglineIndex] = useState(0);
  const [displayedText, setDisplayedText] = useState(D4DA_TAGLINES[0].text);
  const [taglineVisible, setTaglineVisible] = useState(true);
  const [fourAnimKey, setFourAnimKey] = useState(0);
  const taglineHistoryRef = useRef<number[]>([0]);
  const [searchPlaceholder, setSearchPlaceholder] = useState(SEARCH_PLACEHOLDERS[0]!);

  const [isDemo, setIsDemo] = useState(false);
  const [snapshots, setSnapshots] = useState<Map<string, SeedEntry> | null>(null);
  const comparisonRevision = useRef(0);
  const pendingFetches = useRef(new Map<string, symbol>());
  useEffect(() => () => { comparisonRevision.current++; clearAnimTimeouts(); }, []);

  // Transition animation state
  const [transition, setTransition] = useState<TransitionState | null>(null);
  const seriesValuesRef = useRef<Float64Array>(new Float64Array(0));
  useEffect(() => {
    if (series.length > 0 && series[0]?.values) seriesValuesRef.current = series[0].values;
  }, [series]);

  const animRunIdRef = useRef(0);
  const animTimeoutsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clearAnimTimeouts = useCallback(() => {
    animTimeoutsRef.current.forEach(clearTimeout);
    animTimeoutsRef.current = [];
  }, []);

  const ANIM_PHASE_MS = 433;

  // Animate out old series, swap in newSeries, animate in.
  // Per-series transitions: every line gets its own drop/rise animation.
  const replaceSeriesAnimated = useCallback((newSeries: typeof series) => {
    clearAnimTimeouts();
    const runId = ++animRunIdRef.current;
    const oldSeries = seriesRef.current;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setTransition(null); setSeries(newSeries); seriesRef.current = newSeries; return;
    }
    const animT0 = performance.now();

    console.log(`[Anim] replaceSeriesAnimated: runId=${runId}, old=${oldSeries.length} series, new=${newSeries.length} series`);

    // Animation resolution from all involved series
    const allLens = [...oldSeries.map(s => s.values.length), ...newSeries.map(s => s.values.length)];
    const animPoints = Math.min(2000, Math.max(...allLens, 100));
    const delays = generateTransitionDelays(animPoints);

    // Sample a Float64Array to animPoints using proportional mapping.
    // Must match the canvas index mapping: animIdx = floor((i / (N-1)) * animPoints)
    // so that at progress=1, animated values exactly equal actual data values.
    const sample = (values: Float64Array): Float64Array => {
      const out = new Float64Array(animPoints);
      if (values.length > 1) {
        for (let j = 0; j < animPoints; j++) {
          const dataIdx = Math.min(Math.floor((j / (animPoints - 1)) * (values.length - 1)), values.length - 1);
          out[j] = values[dataIdx]!;
        }
      } else if (values.length === 1) {
        out.fill(values[0]!);
      }
      return out;
    };

    // Per-series data for each phase
    const dropPerSeries = oldSeries.map(s => ({
      fromValues: sample(s.values),
      toValues: new Float64Array(animPoints),
    }));
    const risePerSeries = newSeries.map(s => ({
      fromValues: new Float64Array(animPoints),
      toValues: sample(s.values),
    }));

    if (oldSeries.length > 0) {
      // Drop old, then rise new
      console.log(`[Anim] DROP start: runId=${runId}, ${oldSeries.length} series, ${animPoints} pts at +${Math.round(performance.now() - animT0)}ms`);
      setTransition({ progress: 0, phase: 'drop', delays, perSeries: dropPerSeries });

      const t1 = setTimeout(() => {
        if (animRunIdRef.current !== runId) {
          console.log(`[Anim] DROP->RISE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
          return;
        }
        console.log(`[Anim] RISE start: runId=${runId}, ${newSeries.length} series at +${Math.round(performance.now() - animT0)}ms`);
        setSeries(newSeries);
        setTransition({ progress: 0, phase: 'rise', delays, perSeries: risePerSeries });

        const t2 = setTimeout(() => {
          if (animRunIdRef.current !== runId) {
            console.log(`[Anim] RISE->DONE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
            return;
          }
          console.log(`[Anim] DONE: runId=${runId} at +${Math.round(performance.now() - animT0)}ms`);
          setTransition(null);
        }, ANIM_PHASE_MS);
        animTimeoutsRef.current.push(t2);
      }, ANIM_PHASE_MS);
      animTimeoutsRef.current.push(t1);
    } else {
      // Nothing to drop — rise immediately
      console.log(`[Anim] RISE (no drop): runId=${runId}, ${newSeries.length} series, ${animPoints} pts`);
      setSeries(newSeries);
      setTransition({ progress: 0, phase: 'rise', delays, perSeries: risePerSeries });

      const t1 = setTimeout(() => {
        if (animRunIdRef.current !== runId) {
          console.log(`[Anim] RISE->DONE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
          return;
        }
        console.log(`[Anim] DONE: runId=${runId} at +${Math.round(performance.now() - animT0)}ms`);
        setTransition(null);
      }, ANIM_PHASE_MS);
      animTimeoutsRef.current.push(t1);
    }
  }, [clearAnimTimeouts]);

  const stopDemo = useCallback(() => {
    clearAnimTimeouts();
    setTransition(null);
    setIsDemo(false);
  }, [clearAnimTimeouts]);

  // Wallet state
  const [walletState, setWalletState] = useState<WalletState>('disconnected');
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);

  // P2P / peer status
  const [peerStatus, setPeerStatus] = useState<PeerStatus>({
    peerId: 'Not connected',
    meshConnected: false,
    meshPeers: 0,
    dhtReady: false,
    signalingConnected: false,
    networkPeers: 0,
    networkPeerList: [],
  });

  // Fetch activity log
  const [fetchLog, setFetchLog] = useState<FetchLogEntry[]>([]);
  const [p2pAvailableIds, setP2PAvailableIds] = useState<Set<string>>(new Set());

  const logFetch = useCallback((entry: Omit<FetchLogEntry, 'id' | 'timestamp'>) => {
    setFetchLog((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
    trackProductEvent('series_loaded', {
      series_id: entry.seriesId,
      route: entry.source,
      points: entry.points,
    });
  }, []);

  const addNotice = useCallback((message: string) => {
    setNotices((prev) => (prev.includes(message) ? prev : [message, ...prev].slice(0, 3)));
  }, []);

  // Easter egg: 4 clicks within 4 seconds navigates to /d4da
  const easterEggClicks = useRef<number[]>([]);
  const handleLogoClick = useCallback(() => {
    const now = Date.now();
    easterEggClicks.current = easterEggClicks.current.filter((t) => now - t < 4000);
    easterEggClicks.current.push(now);
    if (easterEggClicks.current.length >= 4) {
      easterEggClicks.current = [];
      window.location.href = '/d4da';
    }
  }, []);

  // Drag/drop ingestion
  useEffect(() => {
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
      document.body.addEventListener(eventName, preventDefaults);
    });
    return () => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        document.body.removeEventListener(eventName, preventDefaults);
      });
    };
  }, []);

  const ingestFiles = useCallback(async (files: FileList) => {
    if (!files.length) return;
    const revision = ++comparisonRevision.current;
    stopDemo();
    await handleFileDrop(db, files, setStatus);

    const lastFile = files[0]!;
    const seriesId = lastFile.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    try {
      const res = await db.querySeries(seriesId);
      if (revision !== comparisonRevision.current) return;
      {
        const filtered = seriesRef.current.filter((s) => s.id !== seriesId);
        const newSeries: SeriesData = {
          id: seriesId,
          label: lastFile.name,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[filtered.length % SERIES_COLORS.length]!,
          source: 'cache',
          provider: 'file_upload',
          license: { type: 'unknown', shareable: false },
          pointCount: res.timestamps.length,
          loadedAt: Date.now(),
          note: '☛ Local file ingest',
        };
        replaceSeriesAnimated([...filtered, newSeries]);
      }
      setStatus(`Loaded ${res.timestamps.length.toLocaleString()} points`);
    } catch (err) {
      console.error('Could not query dropped series:', err);
      setStatus(`☒ Could not visualize ${seriesId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [db, replaceSeriesAnimated, stopDemo]);

  const onDrop = useCallback(async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;
    await ingestFiles(e.dataTransfer.files);
  }, [ingestFiles]);

  // Peer status polling
  useEffect(() => {
    const updatePeerStatus = () => {
      const peerId = getNetworkPeerId();
      const signaling = getNetworkSignaling();
      const manager = getNetworkManagerInstance();
      const mesh = getNetworkMesh();

      const stats = manager?.getStats?.();
      const meshStats = mesh?.getStats?.();
      const meshPeers = meshStats?.directPeers || 0;
      const meshConnected = mesh?.isReady?.() || false;
      const networkPeerList: string[] = mesh?.getConnectedPeers?.() || [];

      setPeerStatus({
        peerId: peerId || 'Not connected',
        meshConnected,
        meshPeers,
        dhtReady: !!peerId,
        signalingConnected: signaling?.isReady?.() || false,
        networkPeers: meshPeers || (stats?.discovery?.connectedPeers || 0),
        networkPeerList,
      });
    };

    updatePeerStatus();
    const interval = setInterval(updatePeerStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  // Track series for P2P replies (UI state -> refs)
  const seriesRef = useRef<SeriesData[]>([]);
  useEffect(() => {
    seriesRef.current = series;
  }, [series]);

  // Track peer->content map (for replication heuristics)
  const peerDataMapRef = useRef<Map<string, Set<string>>>(new Map());

  const localDataRef = useRef<Set<string>>(new Set());
  const writeTabInventory = useCallback(() => {
    try {
      const key = `${TAB_INVENTORY_PREFIX}${tabId}`;
      const record: TabInventoryRecord = {
        updatedAt: Date.now(),
        seriesIds: Array.from(localDataRef.current),
      };
      localStorage.setItem(key, JSON.stringify(record));
    } catch {
      // Ignore
    }
  }, [tabId]);

  const recomputeP2PAvailable = useCallback(() => {
    const now = Date.now();
    const fromTabs = readDeviceTabInventories(now);

    // Prune stale peer inventories if they're no longer connected.
    const mesh = getNetworkMesh();
    const connectedPeers = new Set<string>(mesh?.getConnectedPeers?.() ?? []);
    for (const peerId of peerDataMapRef.current.keys()) {
      if (!connectedPeers.has(peerId)) {
        peerDataMapRef.current.delete(peerId);
      }
    }

    // Merge in what connected peers have announced (best-effort; may be stale until next announce).
    for (const peerSeries of peerDataMapRef.current.values()) {
      peerSeries.forEach((id) => fromTabs.add(id));
    }

    setP2PAvailableIds(fromTabs);
  }, []);

  useEffect(() => {
    // Seed initial view immediately.
    recomputeP2PAvailable();

    // Heartbeat keeps "current state" accurate per tab.
    writeTabInventory();
    const interval = setInterval(() => {
      writeTabInventory();
      recomputeP2PAvailable();
    }, TAB_INVENTORY_HEARTBEAT_MS);

    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key.startsWith(TAB_INVENTORY_PREFIX)) recomputeP2PAvailable();
    };
    window.addEventListener('storage', onStorage);

    const onBeforeUnload = () => {
      try {
        localStorage.removeItem(`${TAB_INVENTORY_PREFIX}${tabId}`);
      } catch {
        // Ignore
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [recomputeP2PAvailable, tabId, writeTabInventory]);

  const announceLocalData = useCallback(() => {
    const mesh = getNetworkMesh();
    if (!mesh || localDataRef.current.size === 0) return;
    mesh.announceData(Array.from(localDataRef.current));
  }, []);

  // Keep peer inventories fresh even if a peer connects after we've fetched data.
  useEffect(() => {
    const interval = setInterval(() => {
      const mesh = getNetworkMesh();
      if (!mesh || mesh.getStats().directPeers === 0) return;
      announceLocalData();
    }, P2P_INVENTORY_ANNOUNCE_MS);
    return () => clearInterval(interval);
  }, [announceLocalData]);

  const addToLocalData = useCallback((seriesId: string, license: LicenseInfo) => {
    if (!license.shareable) return;
    if (seriesId.startsWith('demo_')) return;
    if (localDataRef.current.has(seriesId)) return;
    localDataRef.current.add(seriesId);
    announceLocalData();
    writeTabInventory();
    recomputeP2PAvailable();
  }, [announceLocalData, recomputeP2PAvailable, writeTabInventory]);

  // P2P request/response handlers
  useEffect(() => {
    let handlersSetUp = false;

    const setupP2PHandlers = () => {
      if (handlersSetUp) return;
      const mesh = getNetworkMesh();
      if (!mesh) return;
      const myPeerId = getNetworkPeerId();
      if (!myPeerId) return;
      handlersSetUp = true;
      exchangeRef.current = new SeriesExchange(mesh, myPeerId, seriesId => {
        const source = dataSources.find(source => source.id === seriesId);
        return !!source && sourceLicense(source).shareable;
      }, verifiedDataRegistry, seriesId => localDataRef.current.has(seriesId));

      mesh['handlers'].onDataHave = (from: string, seriesIds: string[]) => {
        if (!peerDataMapRef.current.has(from)) peerDataMapRef.current.set(from, new Set());
        const peerSet = peerDataMapRef.current.get(from)!;
        seriesIds.forEach((id) => peerSet.add(id));
        recomputeP2PAvailable();
      };

      // Announce what we have as soon as a new peer connects, so other tabs/devices
      // don't need to wait for a later fetch or periodic heartbeat.
      const originalOnPeerConnected = mesh['handlers'].onPeerConnected;
      mesh['handlers'].onPeerConnected = (peerId: PeerId) => {
        originalOnPeerConnected?.(peerId);
        announceLocalData();
      };

      // Best-effort cleanup (prevents permanently stale peer inventory).
      const originalOnPeerDisconnected = mesh['handlers'].onPeerDisconnected;
      mesh['handlers'].onPeerDisconnected = (peerId: PeerId) => {
        originalOnPeerDisconnected?.(peerId);
        peerDataMapRef.current.delete(peerId);
        recomputeP2PAvailable();
      };
    };

    setupP2PHandlers();
    let attempts = 0;
    const fastInterval = setInterval(() => {
      if (attempts++ < 20) setupP2PHandlers();
    }, 100);
    const slowInterval = setInterval(setupP2PHandlers, 1000);
    const timeout = setTimeout(() => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
    }, 30000);

    return () => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
      clearTimeout(timeout);
    };
  }, [db]);

  // Persist lightweight network stats for /dash charts.
  const recordNetworkStats = useCallback(async () => {
    const manager = getNetworkManagerInstance();
    const mesh = getNetworkMesh();

    const baseStats = manager?.getStats?.();
    const discovery = baseStats?.discovery;
    const dht = baseStats?.dht;
    const transfer = baseStats?.transfer;
    const meshStats = mesh?.getStats?.();

    const peerList = mesh?.getConnectedPeers?.() ?? [];

    const snapshot: NetworkStatsSnapshot = {
      timestamp: Date.now(),
      peers: {
        total: discovery?.totalPeers ?? meshStats?.knownPeers ?? peerList.length,
        active: discovery?.activePeers ?? peerList.length,
        connected: discovery?.connectedPeers ?? meshStats?.directPeers ?? peerList.length,
      },
      dht: {
        routingSize: dht?.routingTableSize ?? 0,
        contentHashes: dht?.contentHashes ?? 0,
        providers: dht?.totalProviders ?? 0,
      },
      mesh: {
        direct: meshStats?.directPeers ?? 0,
        known: meshStats?.knownPeers ?? 0,
        relayed: meshStats?.messagesRelayed ?? 0,
      },
      transfer: {
        requests: transfer?.totalRequests ?? 0,
        success: transfer?.successfulTransfers ?? 0,
        failed: transfer?.failedTransfers ?? 0,
        bytes: transfer?.totalBytesReceived ?? 0,
      },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    };

    await db.insertNetworkStats(snapshot);

    if (peerList.length > 0) {
      const peerRecords: PeerHistoryRecord[] = peerList.map((peerId) => ({
        timestamp: snapshot.timestamp,
        peerId,
        state: 'connected',
        reputation: 100,
        transferCount: 0,
      }));
      await db.insertPeerHistory(peerRecords);
    }
  }, [db]);

  useEffect(() => {
    let alive = true;
    let interval: ReturnType<typeof setInterval> | null = null;

    db.init()
      .then(() => {
        if (!alive) return;

        // Initial sample (best-effort; network can be offline).
        recordNetworkStats().catch(() => {});

        interval = setInterval(() => {
          recordNetworkStats().catch(() => {});
        }, 30000);
      })
      .catch(() => {});

    return () => {
      alive = false;
      if (interval) clearInterval(interval);
    };
  }, [db, recordNetworkStats]);

  // Tagline and search-hint cycling.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayedText(D4DA_TAGLINES[0]!.text);
      setSearchPlaceholder(SEARCH_PLACEHOLDERS[0]!);
      setTaglineVisible(true);
      return;
    }

    let typewriterInterval: ReturnType<typeof setInterval> | null = null;
    let localTickCount = 0; // local counter for placeholder cycling

    const tick = async () => {
      if (document.hidden) return;

      // --- Tagline + search placeholder (always runs, even if demo data isn't ready yet) ---
      const nextIdx = pickNextTagline(taglineHistoryRef.current);
      taglineHistoryRef.current = [...taglineHistoryRef.current, nextIdx].slice(-TAGLINE_NO_REPEAT);
      setTaglineIndex(nextIdx);
      setFourAnimKey((prev) => prev + 1);

      // Typewriter — both tagline and placeholder type in sync on the same 30ms clock
      if (typewriterInterval) clearInterval(typewriterInterval);
      const newText = D4DA_TAGLINES[nextIdx]!.text;
      const newPlaceholder = SEARCH_PLACEHOLDERS[localTickCount % SEARCH_PLACEHOLDERS.length]!;
      localTickCount++;
      let charIndex = 0;
      setDisplayedText('');
      setTaglineVisible(true);
      setSearchPlaceholder('');
      typewriterInterval = setInterval(() => {
        charIndex++;
        setDisplayedText(newText.slice(0, charIndex));
        setSearchPlaceholder(newPlaceholder.slice(0, charIndex));
        if (charIndex >= newText.length && charIndex >= newPlaceholder.length) {
          clearInterval(typewriterInterval!);
          typewriterInterval = null;
        }
      }, 30);

    };

    tick();

    const cycleInterval = setInterval(tick, 4444);

    const handleVisibilityChange = () => {
      if (!document.hidden) setFourAnimKey((prev) => prev + 1);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(cycleInterval);
      if (typewriterInterval) clearInterval(typewriterInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Examples render immediately; database/network initialization is independent.
  useEffect(() => {
    let active = true;
    void getBundledSnapshots().then(entries => {
      if (active) setSnapshots(new Map(entries.map(entry => [entry.id, entry])));
    });
    return () => { active = false; };
  }, []);

  // Database is needed for uploads and archive retrieval, not captured charts.
  useEffect(() => {
    db.init()
      .then(() => {
        setStatus(previous => previous === 'Initializing Worker...' ? 'Ready' : previous);
      })
      .catch((err) => {
        console.error('Initialization failed:', err);
        setStatus(`☒ Initialization failed: ${err.message}`);
      });
  }, [db]);

  useEffect(() => () => { exchangeRef.current?.close(); exchangeRef.current = null; }, []);

  const connectWallet = useCallback(async () => {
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
  }, []);

  const disconnectWallet = useCallback(() => {
    const wallet = getWallet();
    wallet.disconnect();
    setWalletState('disconnected');
    setWalletInfo(null);
  }, []);

  const fetchSeries = useCallback(async (
    query: DataSourceDef,
    colorIndex?: number,
    onResult?: (entry: SeriesData) => void,
    {
      allowDemoFallback = false,
      bypassLocalCache = false,
    }: { allowDemoFallback?: boolean; bypassLocalCache?: boolean } = {},
  ) => {
    if (!query.supported) {
      addNotice(`☡ ${query.label}: not supported in this client yet`);
      return;
    }

    // Direct UI click (no onResult) should stop demo; batch calls from runQuestion skip this
    // since runQuestion handles stopDemo itself.
    if (!onResult) {
      stopDemo();
    }

    const revision = onResult ? comparisonRevision.current : ++comparisonRevision.current;
    const token = Symbol(query.id);
    pendingFetches.current.set(query.id, token);
    const current = () => comparisonRevision.current === revision;
    const accept = (entry: SeriesData) => {
      if (!current()) return;
      if (onResult) onResult(entry);
      else replaceSeriesAnimated([...seriesRef.current.filter(s => s.id !== query.id), entry]);
    };
    const startTime = performance.now();
    setLoadingIds((prev) => new Set([...prev, query.id]));
    setCurrentQuery(query.id);

    try {
      // 1) Cache
      try {
        if (bypassLocalCache) throw new Error('Explicit network fetch');
        const cached = await db.querySeries(query.id);
        if (cached.timestamps.length > 0) {
          const latencyMs = Math.round(performance.now() - startTime);
          const sizeBytes = calcSize(cached.timestamps, cached.values);
          logFetch({ seriesId: query.id, label: query.label, source: 'cache', points: cached.timestamps.length, latencyMs, sizeBytes, note: '☛ Cache hit' });
          if (current()) setStatus(`★ ${query.label} (cache)`);

          const license = sourceLicense(query);
          {
            const entry: SeriesData = {
              id: query.id,
              label: query.label,
              unit: query.unit,
              timestamps: cached.timestamps,
              values: cached.values,
              color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
              source: 'cache',
              provider: query.provider,
              license,
              pointCount: cached.timestamps.length,
              loadedAt: Date.now(),
              note: 'Local cache hit; the content digest is recomputed, but this cache schema does not retain the original retrieval time.',
            };
            accept(entry);
          }
          addToLocalData(query.id, license);
          return;
        }
      } catch {
        // ignore cache miss errors
      }

      // 2) P2P
      const mesh = getNetworkMesh();
      if (mesh && mesh.getStats().directPeers > 0) {
        if (current()) setStatus(`☍ Asking ${mesh.getStats().directPeers} peers for ${query.label}...`);
        const p2pResult = await exchangeRef.current?.request(query.id, { timeoutMs: 5000 });
        if (p2pResult) {
          const latencyMs = Math.round(performance.now() - startTime);
          const sizeBytes = calcSize(p2pResult.timestamps, p2pResult.values);
          logFetch({ seriesId: query.id, label: query.label, source: 'p2p', peerId: p2pResult.peerId, points: p2pResult.timestamps.length, latencyMs, sizeBytes, note: '☛ P2P fetch' });
          if (current()) setStatus(`★ ${query.label} (peer ${p2pResult.peerId.slice(0, 8)})`);

          await db.insertPoints(
            p2pResult.timestamps.map((ts, i) => ({ seriesId: query.id, eventTime: ts, ingestTime: Date.now(), value: p2pResult.values[i]! })),
            query.id,
          );

          const license = sourceLicense(query);
          {
            const entry: SeriesData = {
              id: query.id,
              label: query.label,
              unit: query.unit,
              timestamps: new Float64Array(p2pResult.timestamps),
              values: new Float64Array(p2pResult.values),
              color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
              source: 'p2p',
              peerId: p2pResult.peerId,
              provider: query.provider,
              license,
              pointCount: p2pResult.timestamps.length,
              loadedAt: Date.now(),
              note: query.limitations?.[0],
            };
            accept(entry);
          }

          addToLocalData(query.id, license);
          return;
        }
      }

      // 3) API fallback (last resort)
      if (current()) setStatus(`☁ Fetching ${query.label} from API...`);

      const { points, source, note } = await fetchExplorerSeries(query,
        isApiKeyProvider(query.provider) ? getApiKey(query.provider) ?? undefined : undefined);

      if (source === 'demo' && !allowDemoFallback) {
        throw new Error(
          'Live origin data is unavailable from this browser right now.',
        );
      }
      if (points.length === 0) throw new Error('No data returned');

      let res: { timestamps: Float64Array; values: Float64Array };
      if (!shouldPersistFetchedSeries(source)) {
        res = {
          timestamps: new Float64Array(points.map((point) => point.timestamp)),
          values: new Float64Array(points.map((point) => point.value)),
        };
      } else {
        await db.insertPoints(points.map((p) => ({ seriesId: query.id, eventTime: p.timestamp, ingestTime: Date.now(), value: p.value })), query.id);
        res = await db.querySeries(query.id);
      }

      const latencyMs = Math.round(performance.now() - startTime);
      const sizeBytes = points.length * 16;
      logFetch({ seriesId: query.id, label: query.label, source, points: points.length, latencyMs, sizeBytes, note });

      const license = sourceLicense(query);

      // Create verified data for P2P redistribution (only when shareable and we have a peer identity)
      const myPeerId = getNetworkPeerId();
      if (myPeerId && license.shareable && source !== 'demo') {
        const verifiedData = await createVerifiedData({
          seriesId: query.id,
          timestamps: Array.from(res.timestamps),
          values: Array.from(res.values),
          sourcePeerId: myPeerId,
          provider: query.provider,
          license: license.type,
          shareable: license.shareable,
          sourceUrl: query.sourceUrl,
        });
        verifiedDataRegistry.store(verifiedData);
      }

      {
        const entry: SeriesData = {
          id: query.id,
          label: query.label,
          unit: query.unit,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
          source,
          provider: query.provider,
          license,
          pointCount: res.timestamps.length,
          loadedAt: Date.now(),
          note: note ?? query.limitations?.[0],
        };
        accept(entry);
      }

      addToLocalData(query.id, license);
      if (current()) setStatus(`★ ${query.label}`);
    } catch (err) {
      console.error('Fetch failed:', err);
      if (current()) setStatus(`☒ ${query.label} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (pendingFetches.current.get(query.id) === token) {
        pendingFetches.current.delete(query.id);
        setLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(query.id);
          return next;
        });
        setCurrentQuery((prev) => (prev === query.id ? null : prev));
      }
    }
  }, [addNotice, addToLocalData, db, logFetch, replaceSeriesAnimated, stopDemo]);

  const findMatchingSource = useCallback((dataset: { provider: string; params: Record<string, unknown> }): DataSourceDef | null => {
    const normalizeWikipediaTitle = (t: unknown) =>
      String(t ?? '')
        .replace(/_/g, ' ')
        .trim()
        .toLowerCase();

    return dataSources.find((src) => {
      if (src.provider !== dataset.provider) return false;
      switch (dataset.provider) {
        case 'coinbase': return src.params.productId === dataset.params.productId;
        case 'coingecko': return src.params.coinId === dataset.params.coinId;
        case 'wikipedia': return normalizeWikipediaTitle(src.params.article) === normalizeWikipediaTitle(dataset.params.article);
        case 'github': return src.params.repoPath === dataset.params.repoPath;
        case 'fred': return src.params.seriesId === dataset.params.seriesId;
        case 'manifold': return src.params.topicSlug === dataset.params.topicSlug;
        case 'polymarket':
          return src.params.category === dataset.params.category || sameNormalizedArray(src.params.tags, dataset.params.tags);
        case 'cdc':
          return src.params.datasetType === dataset.params.datasetType
            && (dataset.params.region === undefined || src.params.region === dataset.params.region)
            && (dataset.params.state === undefined || src.params.state === dataset.params.state)
            && (dataset.params.jurisdiction === undefined || src.params.jurisdiction === dataset.params.jurisdiction);
        case 'usgs':
          return src.params.queryType === dataset.params.queryType;
        case 'epa':
          return src.params.queryType === dataset.params.queryType && src.params.zipCode === dataset.params.zipCode;
        case 'bls':
          return src.params.seriesId === dataset.params.seriesId;
        case 'noaa':
          return src.params.queryType === dataset.params.queryType
            && normalizeNoaaStationId(src.params.stationId) === normalizeNoaaStationId(dataset.params.stationId);
        case 'worldbank':
          return src.params.indicatorType === dataset.params.indicatorType && src.params.countryCode === dataset.params.countryCode;
        case 'openmeteo': {
          const srcLoc = src.params.location as { lat: number; lon: number } | undefined;
          const dsLoc = dataset.params.location as { lat: number; lon: number } | undefined;
          return !!srcLoc && !!dsLoc && Math.abs(srcLoc.lat - dsLoc.lat) < 0.1 && Math.abs(srcLoc.lon - dsLoc.lon) < 0.1;
        }
        case 'frankfurter':
          return src.params.currency === dataset.params.currency;
        case 'feargreed':
          return true; // Only one Fear & Greed index
        case 'defillama':
          return src.params.target === dataset.params.target;
        case 'npm':
          return src.params.packageName === dataset.params.packageName;
        case 'blockchain':
          return src.params.metric === dataset.params.metric;
        case 'pypi':
          return src.params.packageName === dataset.params.packageName;
        case 'arxiv':
          return src.params.category === dataset.params.category;
        case 'co2':
          return true;  // Single global CO2 series
        case 'ecb_sdw':
          return src.params.seriesKey === dataset.params.seriesKey;
        case 'solar':
          return true;  // Single solar activity series
        case 'hackernews':
          return src.params.keyword === dataset.params.keyword;
        case 'imf':
          return src.params.indicator === dataset.params.indicator && src.params.countryCode === dataset.params.countryCode;
        case 'crates':
          return src.params.crateName === dataset.params.crateName;
        case 'yahoo': return src.params.symbol === dataset.params.symbol;
        case 'eia': return src.params.fuelType === dataset.params.fuelType;
        case 'methane': return true; // Single global series
        case 'mta': return src.params.series === dataset.params.series;
        case 'kpindex': return true; // Single global series
        case 'fao': return src.params.commodity === dataset.params.commodity;
        default: return false;
      }
    }) ?? null;
  }, [dataSources]);

  const getQuestionSources = useCallback((question: (typeof EXAMPLE_QUESTIONS)[0]): DataSourceDef[] => {
    const resolved: DataSourceDef[] = [];

    for (const ds of question.datasets) {
      const match = dataSources.find(source => source.id === ds.id) ?? findMatchingSource(ds);
      if (match) {
        resolved.push(match);
        continue;
      }


    }

    // De-dupe by id while preserving order.
    const uniq: DataSourceDef[] = [];
    const seen = new Set<string>();
    for (const s of resolved) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      uniq.push(s);
    }


    return uniq;
  }, [dataSources, findMatchingSource]);

  const previewQuestionSources = useCallback((question: (typeof EXAMPLE_QUESTIONS)[0]) => {
    const sources = getQuestionSources(question);
    setPreviewSourceIds(new Set(sources.map((s) => s.id)));
  }, [getQuestionSources]);

  const clearPreviewQuestionSources = useCallback(() => {
    setPreviewSourceIds(new Set());
  }, []);

  /**
   * Search datasets by free-text query (Tier 1: BoW + lexical).
   * Returns matching DataSourceDefs ranked by relevance.
   */
  const searchDatasets = useCallback((query: string): SearchResult[] => {
    return searchIndex.searchCorrelation(query, 1).filter(result =>
      dataSources.some(source => source.id === result.entry.id && source.supported)).slice(0, 3);
  }, [searchIndex, dataSources]);

  const runQuestion = useCallback(async (
    question: (typeof EXAMPLE_QUESTIONS)[0],
    selectedIds?: Set<string>,
    { snapshot = false, preferSnapshots = false }: { snapshot?: boolean; preferSnapshots?: boolean } = {},
  ) => {
    const revision = ++comparisonRevision.current;
    stopDemo();
    const matchedSources = getQuestionSources(question).filter(s => !selectedIds?.size || selectedIds.has(s.id));
    if (!matchedSources.length) { addNotice('No supported sources match this comparison.'); return; }
    setHighlightedSourceIds(new Set(matchedSources.map(s => s.id)));
    const collected: SeriesData[] = [];
    if (snapshot) {
      const available = new Map((await getBundledSnapshots()).map(entry => [entry.id, entry]));
      if (revision !== comparisonRevision.current) return;
      const missing = matchedSources.filter(s => !available.has(s.id));
      if (missing.length) {
        addNotice('No captured snapshot for ' + missing.map(s => s.label).join(', ') + '. Previous chart preserved.');
        return;
      }
      for (const [i, source] of matchedSources.entries()) {
        collected.push(capturedSeries(source, available.get(source.id)!, i));
      }
    } else {
      setStatus(`Loading: ${question.question}`);
      // Preserve documented retrieval order: local cache, authorized peers, origin.
      await Promise.all(matchedSources.map((source, i) => {
        const captured = preferSnapshots ? snapshots?.get(source.id) : null;
        if (captured) { collected[i] = capturedSeries(source, captured, i); return; }
        return fetchSeries(source, i, entry => { collected[i] = entry; });
      }));
      if (revision !== comparisonRevision.current) return;
      if (collected.filter(Boolean).length !== matchedSources.length) {
        addNotice('Not all requested sources could be loaded. Previous chart preserved; inspect System → Log or configure origin keys in Settings.');
        return;
      }
    }
    if (revision !== comparisonRevision.current) return;
    setIsDemo(collected.every(entry => entry.source === 'demo'));
    setNotices([]);
    replaceSeriesAnimated(collected);
    setStatus(question.question);
  }, [addNotice, fetchSeries, getQuestionSources, replaceSeriesAnimated, stopDemo, snapshots]);

  const exploreSource = useCallback(async (source: DataSourceDef) => {
    if (!snapshots?.has(source.id)) return fetchSeries(source);
    ++comparisonRevision.current;
    stopDemo();
    const data = snapshots.get(source.id)!;
    const previous = seriesRef.current.filter(s => s.id !== source.id);
    replaceSeriesAnimated([...previous, capturedSeries(source, data, previous.length)]);
  }, [fetchSeries, snapshots, stopDemo, replaceSeriesAnimated]);

  const removeSeries = useCallback((id: string) => {
    ++comparisonRevision.current;
    stopDemo();
    setSeries(previous => previous.filter(s => s.id !== id));
  }, [stopDemo]);

  /**
   * Run a free-text query as if it were a question card.
   * Searches for matching datasets, then fetches and displays them.
   */
  const runSearchQuery = useCallback(async (query: string) => {
    const results = searchDatasets(query);
    if (!results.length) { addNotice('No supported datasets match this search. Try a source from the catalog.'); return; }

    const datasets = results.map(r => ({
      id: r.entry.id,
      label: r.entry.label,
      provider: r.entry.provider,
      params: r.entry.params,
    }));

    const syntheticQuestion = {
      question: query,
      description: `Search: ${results.map(r => r.entry.label).join(' vs ')}`,
      datasets,
    };

    await runQuestion(syntheticQuestion, undefined, { preferSnapshots: true });
  }, [searchDatasets, snapshots, runQuestion, addNotice]);

  return {
    dataSources,
    sourceMetadataById,
    exampleQuestions: EXAMPLE_QUESTIONS,
    getQuestionSources,

    series,
    setSeries,
    status,
    notices,
    highlightedSourceIds,
    previewSourceIds,
    previewQuestionSources,
    clearPreviewQuestionSources,

    isDragOver,
    setDragOver,
    onDrop,
    ingestFiles,

    loadingIds,
    currentQuery,

    viewMode,
    setViewMode,
    hoverData,
    setHoverData,
    transition,

    taglineVisible,
    setTaglineVisible,
    displayedText,
    fourAnimKey,
    handleLogoClick,
    searchPlaceholder,
    isDemo,
    snapshots,
    snapshotAvailable: Boolean(snapshots?.size),

    peerStatus,

    fetchLog,
    clearFetchLog: () => setFetchLog([]),
    p2pAvailableIds,
    clearNotices: () => setNotices([]),

    walletState,
    walletInfo,
    connectWallet,
    disconnectWallet,

    fetchSeries,
    exploreSource,
    removeSeries,
    runQuestion,
    searchDatasets,
    runSearchQuery,
    searchIndex,
    stopDemo,
  };
}
