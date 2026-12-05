import type { DataSource, LicenseInfo, DataSourceDef, SeriesData, SourceMetadata } from './types';
export type { DataSource, LicenseInfo, DataSourceDef, SeriesData, SourceMetadata } from './types';
import { SERIES_COLORS, EXAMPLE_QUESTIONS } from './presentation';
import { buildDataSources, sourceLicense } from '../../data/source-registry';
import { fetchExplorerSeries } from '../../data/fetchers/registry';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DatabaseService, type NetworkStatsSnapshot, type PeerHistoryRecord } from '../../lib/db';
import { attachContentDatabase } from '../../lib/content-store';
import { pluginHost } from '../../plugins/host';
import { preventDefaults, parseExplorerCsv } from '../../lib/ingest';
import { generateTransitionDelays, type TransitionState } from '../../lib/renderer';
import { bootstrapNetwork, exposeNetworkForDashboard, getNetworkManagerInstance, getNetworkMesh, getNetworkPeerId } from '../../network';
import { getBootstrapFeeds } from '../../data/bootstrap';
import { getBundledSnapshots, type SeedEntry } from '../../data/seedLoader';

import { createVerifiedData, verifiedDataRegistry } from '../../network/verified-data';
import { SeriesExchange } from '../../network/series-exchange';
import { getApiKey, isApiKeyProvider } from '../../lib/api-keys';
import { IntentSearchIndex, type SearchResult } from '../../lib/intent-search';
import { trackProductEvent } from '../../lib/product-analytics';
import { shouldPersistFetchedSeries } from './data-policy';

const P2P_INVENTORY_ANNOUNCE_MS = 15000;
let explorerNetwork: ReturnType<typeof bootstrapNetwork> | undefined;

export function getLocalSource(id: string): DataSourceDef | undefined {
  if (!/^file:[0-9a-f-]{36}$/.test(id)) return;
  try {
    const label = sessionStorage.getItem(`d4da:${id}`);
    if (label) return { id, label, provider: 'file_upload', params: {}, supported: true };
  } catch { /* Session storage can be restricted. */ }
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
  const db = useMemo(() => new DatabaseService(), []);
  useEffect(() => {
    const detachContent = attachContentDatabase(db);
    const detachPlugins = pluginHost.setDatabase(db);
    return () => {
      detachPlugins();
      detachContent();
      void db.close().catch(error => console.error('[Main] Database close failed', error));
    };
  }, [db]);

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
  const sourcesById = useMemo(() => new Map(dataSources.map(source => [source.id, source])), [dataSources]);
  const searchIndex = useMemo(() => {
    const index = new IntentSearchIndex();
    dataSources.forEach((source, position) => {
      if (source.supported) index.addEntry(
        source.id, source.label, source.provider, source.params, bootstrapFeeds[position]!.description, source.tags,
      );
    });
    return index;
  }, [bootstrapFeeds, dataSources]);

  const [series, setSeries] = useState<SeriesData[]>([]);
  const seriesRef = useRef<SeriesData[]>([]);
  const [status, setStatus] = useState('');
  const [importing, setImporting] = useState(false);
  const importInFlight = useRef(false);
  const [notices, setNotices] = useState<string[]>([]);
  const [highlightedSourceIds, setHighlightedSourceIds] = useState<Set<string>>(new Set());
  const [isDragOver, setDragOver] = useState(false);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [hoverData, setHoverData] = useState<{ date: string; values: { label: string; unit?: string; value: number; color: string }[] } | null>(null);

  const [snapshots, setSnapshots] = useState<Map<string, SeedEntry> | null>(null);
  const comparisonRevision = useRef(0);
  const pendingFetches = useRef(new Map<string, symbol>());
  useEffect(() => () => { comparisonRevision.current++; clearAnimTimeouts(); }, []);

  // Transition animation state
  const [transition, setTransition] = useState<TransitionState | null>(null);
  const animRunIdRef = useRef(0);
  const animTimeoutsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clearAnimTimeouts = useCallback(() => {
    animTimeoutsRef.current.forEach(clearTimeout);
    animTimeoutsRef.current = [];
  }, []);

  const ANIM_PHASE_MS = 120;

  // Animate out old series, swap in newSeries, animate in.
  // Cold first load renders immediately so chart interaction is never delayed.
  const replaceSeriesAnimated = useCallback((newSeries: typeof series) => {
    clearAnimTimeouts();
    const runId = ++animRunIdRef.current;
    const oldSeries = seriesRef.current;
    if (oldSeries.length === 0 || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setTransition(null);
      setSeries(newSeries);
      seriesRef.current = newSeries;
      return;
    }

    const allLens = [...oldSeries.map(s => s.values.length), ...newSeries.map(s => s.values.length)];
    const animPoints = Math.min(2000, Math.max(...allLens, 100));
    const delays = generateTransitionDelays(animPoints);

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

    const risePerSeries = newSeries.map(entry => ({
      fromValues: new Float64Array(animPoints),
      toValues: sample(entry.values),
    }));

    seriesRef.current = newSeries;
    setSeries(newSeries);
    setTransition({ progress: 0, phase: 'rise', delays, perSeries: risePerSeries });
    animTimeoutsRef.current.push(setTimeout(() => {
      if (animRunIdRef.current === runId) setTransition(null);
    }, ANIM_PHASE_MS));
  }, [clearAnimTimeouts]);

  const stopTransition = useCallback(() => {
    clearAnimTimeouts();
    setTransition(null);
  }, [clearAnimTimeouts]);

  const reportSeriesLoaded = useCallback((seriesId: string, source: DataSource, points: number) => {
    trackProductEvent('series_loaded', {
      series_id: seriesId,
      route: source,
      points,
    });
  }, []);

  const addNotice = useCallback((message: string) => {
    setNotices((prev) => (prev.includes(message) ? prev : [message, ...prev].slice(0, 3)));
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

  const loadLocalSeries = useCallback(async (id: string, label: string, colorIndex: number): Promise<SeriesData> => {
    const { timestamps, values } = await db.querySeries(id);
    if (!timestamps.length) throw new Error('The file has no numeric observations.');
    return {
      id, label, timestamps, values, color: SERIES_COLORS[colorIndex % SERIES_COLORS.length]!,
      source: 'file', provider: 'file_upload', license: { type: 'unknown', shareable: false },
      pointCount: timestamps.length, loadedAt: Date.now(), note: 'Imported on this device.',
    };
  }, [db]);

  const ingestFiles = useCallback(async (files: FileList) => {
    if (!files.length || importInFlight.current) return;
    importInFlight.current = true;
    const revision = ++comparisonRevision.current;
    stopTransition();
    setStatus('');
    setNotices([]);
    setImporting(true);

    const added: SeriesData[] = [];
    const errors: string[] = [];
    try {
      for (const file of Array.from(files)) {
        if (revision !== comparisonRevision.current) break;
        const id = `file:${crypto.randomUUID()}`;
        const extension = file.name.split('.').at(-1)?.toLowerCase();
        try {
          if (!file.size) throw new Error('Choose a file with data rows.');
          if (extension === 'csv') {
            if (file.size > 16 * 1024 * 1024) throw new Error('Choose a CSV smaller than 16 MiB.');
            const points = parseExplorerCsv(await file.text(), id, Date.now());
            if (points && !points.length) throw new Error('The file has no numeric observations.');
            if (points) await db.insertPoints(points, id);
            else await db.ingestFile(file, id);
          } else if (extension === 'parquet' || extension === 'json') {
            await db.ingestFile(file, id);
          } else {
            throw new Error('Choose a CSV, Parquet, or JSON file.');
          }
          const entry = await loadLocalSeries(id, file.name, seriesRef.current.length + added.length);
          if (revision !== comparisonRevision.current) break;
          try { sessionStorage.setItem(`d4da:${id}`, file.name); } catch { /* Optional route restore. */ }
          added.push(entry);
        } catch (error) {
          console.warn('Explorer import failed', error);
          const detail = error instanceof Error && !/Binder Error|Catalog Error|RuntimeError|Worker error/i.test(error.message)
            ? error.message : 'Check the file format and try again. CSV files can use date,value headers.';
          errors.push(`Could not import ${file.name}. ${detail}`);
        }
      }
      if (revision !== comparisonRevision.current) return;
      errors.forEach(addNotice);
      if (added.length) {
        replaceSeriesAnimated([...seriesRef.current, ...added]);
        setStatus(added.length === 1 ? `Imported ${added[0]!.label}.` : `Imported ${added.length} files.`);
      }
    } finally {
      importInFlight.current = false;
      setImporting(false);
    }
  }, [addNotice, db, loadLocalSeries, replaceSeriesAnimated, stopTransition]);

  const onDrop = useCallback(async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;
    await ingestFiles(e.dataTransfer.files);
  }, [ingestFiles]);

  const localDataRef = useRef<Set<string>>(new Set());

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
  }, [announceLocalData]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const startNetwork = () => {
      explorerNetwork ??= bootstrapNetwork().catch(error => { explorerNetwork = undefined; throw error; });
      void explorerNetwork.then(({ mesh, peerId }) => {
        if (!active) return;
        exposeNetworkForDashboard();
        if (!mesh) return;
        exchangeRef.current = new SeriesExchange(mesh, peerId, seriesId => {
          const source = dataSources.find(source => source.id === seriesId);
          return !!source && sourceLicense(source).shareable;
        }, verifiedDataRegistry, seriesId => localDataRef.current.has(seriesId));
        unsubscribe = mesh.subscribePeerConnections(announceLocalData);
      }).catch(error => console.warn('[Main] Network bootstrap failed (offline mode):', error));
    };
    const idle = typeof window.requestIdleCallback === 'function';
    const timer = idle ? window.requestIdleCallback(startNetwork, { timeout: 1500 }) : window.setTimeout(startNetwork, 300);
    return () => {
      active = false;
      if (idle) window.cancelIdleCallback(timer);
      else window.clearTimeout(timer);
      unsubscribe?.();
      exchangeRef.current?.close();
      exchangeRef.current = null;
    };
  }, [announceLocalData, dataSources]);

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

  // Database is needed for uploads and archive retrieval, not captured charts.
  useEffect(() => {
    let alive = true;
    let interval: ReturnType<typeof setInterval> | null = null;

    db.init()
      .then(() => {
        if (!alive) return;
        // Initial sample (best-effort; network can be offline).
        recordNetworkStats().catch(() => {});

        interval = setInterval(() => {
          if (!alive) return;
          recordNetworkStats().catch(() => {});
        }, 30000);
      })
      .catch((err) => {
        if (!alive) return;
        console.warn('Explorer storage initialization failed:', err);
      });

    return () => {
      alive = false;
      if (interval) clearInterval(interval);
    };
  }, [db, recordNetworkStats]);

  // Examples render immediately; database/network initialization is independent.
  useEffect(() => {
    let active = true;
    void getBundledSnapshots().then(entries => {
      if (active) setSnapshots(new Map(entries.map(entry => [entry.id, entry])));
    });
    return () => { active = false; };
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
      addNotice(`${query.label} is unavailable in this browser.`);
      return;
    }

    if (pendingFetches.current.has(query.id)) return;

    // Direct UI click (no onResult) should stop demo; batch calls from runQuestion skip this
    // since runQuestion handles stopTransition itself.
    if (!onResult) {
      stopTransition();
    }

    const revision = onResult ? comparisonRevision.current : ++comparisonRevision.current;
    const token = Symbol(query.id);
    pendingFetches.current.set(query.id, token);
    const current = () => comparisonRevision.current === revision;
    const accept = (entry: SeriesData) => {
      if (!current()) return;
      if (onResult) onResult(entry);
      else {
        replaceSeriesAnimated([...seriesRef.current.filter(s => s.id !== query.id), entry]);
        setStatus(`Added ${query.label}.`);
      }
    };
    setLoadingIds((prev) => new Set([...prev, query.id]));

    try {
      // 1) Cache
      try {
        if (bypassLocalCache) throw new Error('Explicit network fetch');
        const cached = await db.querySeries(query.id);
        if (cached.timestamps.length > 0) {
          reportSeriesLoaded(query.id, 'cache', cached.timestamps.length);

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
        const p2pResult = await exchangeRef.current?.request(query.id, { timeoutMs: 5000 });
        if (p2pResult) {
          reportSeriesLoaded(query.id, 'p2p', p2pResult.timestamps.length);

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

      reportSeriesLoaded(query.id, source, points.length);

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
    } catch (err) {
      console.error('Fetch failed:', err);
      if (current()) addNotice(`Couldn't load ${query.label}. Try again or choose a historical snapshot.`);
    } finally {
      if (pendingFetches.current.get(query.id) === token) {
        pendingFetches.current.delete(query.id);
        setLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(query.id);
          return next;
        });
      }
    }
  }, [addNotice, addToLocalData, db, reportSeriesLoaded, replaceSeriesAnimated, stopTransition]);

  const getQuestionSources = useCallback((question: (typeof EXAMPLE_QUESTIONS)[0]): DataSourceDef[] =>
    [...new Set(question.datasets.map(source => source.id))].flatMap(id => {
      const source = sourcesById.get(id) ?? getLocalSource(id);
      return source?.supported ? [source] : [];
    }), [sourcesById]);

  const searchDatasets = useCallback((query: string): SearchResult[] =>
    searchIndex.searchCorrelation(query, 1).slice(0, 3), [searchIndex]);

  const runQuestion = useCallback(async (
    question: (typeof EXAMPLE_QUESTIONS)[0],
    { snapshot = false, preferSnapshots = false }: { snapshot?: boolean; preferSnapshots?: boolean } = {},
  ) => {
    const revision = ++comparisonRevision.current;
    stopTransition();
    setStatus('');
    setNotices([]);
    const matchedSources = getQuestionSources(question);
    if (matchedSources.length !== new Set(question.datasets.map(source => source.id)).size || !matchedSources.length) {
      addNotice('Some series in this comparison are unavailable. Choose another comparison or search the catalog.');
      return;
    }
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
      // Preserve documented retrieval order: local cache, authorized peers, origin.
      await Promise.all(matchedSources.map((source, i) => {
        if (source.provider === 'file_upload') return loadLocalSeries(source.id, source.label, i)
          .then(entry => { collected[i] = entry; })
          .catch(error => { console.warn('Could not reopen local series', error); });
        const captured = preferSnapshots ? snapshots?.get(source.id) : null;
        if (captured) { collected[i] = capturedSeries(source, captured, i); return; }
        return fetchSeries(source, i, entry => { collected[i] = entry; });
      }));
      if (revision !== comparisonRevision.current) return;
      if (collected.filter(Boolean).length !== matchedSources.length) {
        addNotice("Not all requested sources could be loaded. Try again, pick a snapshot, or check the source’s key under API keys.");
        return;
      }
    }
    if (revision !== comparisonRevision.current) return;
    setNotices([]);
    replaceSeriesAnimated(collected);

  }, [addNotice, fetchSeries, getQuestionSources, loadLocalSeries, replaceSeriesAnimated, stopTransition, snapshots]);

  const exploreSource = useCallback(async (source: DataSourceDef) => {
    setStatus('');
    setNotices([]);
    if (!snapshots?.has(source.id)) return fetchSeries(source);
    ++comparisonRevision.current;
    stopTransition();
    const data = snapshots.get(source.id)!;
    const previous = seriesRef.current.filter(s => s.id !== source.id);
    replaceSeriesAnimated([...previous, capturedSeries(source, data, previous.length)]);
    setStatus(`Added ${source.label}.`);
  }, [fetchSeries, snapshots, stopTransition, replaceSeriesAnimated]);

  const removeSeries = useCallback((id: string) => {
    ++comparisonRevision.current;
    stopTransition();
    const removed = seriesRef.current.find(entry => entry.id === id);
    const remaining = seriesRef.current.filter(entry => entry.id !== id);
    seriesRef.current = remaining;
    setSeries(remaining);
    if (removed) setStatus(`Removed ${removed.label}.`);
  }, [stopTransition]);

  return {
    dataSources,
    sourceMetadataById,
    exampleQuestions: EXAMPLE_QUESTIONS,
    getQuestionSources,

    series,
    status,
    importing,
    notices,
    highlightedSourceIds,

    isDragOver,
    setDragOver,
    onDrop,
    ingestFiles,

    loadingIds,

    viewMode,
    setViewMode,
    hoverData,
    setHoverData,
    transition,

    snapshots,
    snapshotAvailable: Boolean(snapshots?.size),

    clearNotices: () => setNotices([]),

    exploreSource,
    removeSeries,
    runQuestion,
    searchDatasets,
  };
}
