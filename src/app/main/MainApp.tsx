import { lazy, Suspense } from 'preact/compat';
import { useState, useCallback, useMemo, useEffect, useRef } from 'preact/hooks';
import { RotatingFour, LoadingFour } from '../../components/RotatingFour';
import { useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { ApiKeyManager } from './components/ApiKeyManager';
import { ProvenancePanel } from './components/ProvenancePanel';
import { getApiKey, type ApiKeyProvider } from '../../lib/api-keys';
import { formatDate } from './format';
import { chartTimeDomain } from './chart-time';
import { trackProductEvent } from '../../lib/product-analytics';

const LazyNetworkPanel = lazy(async () => {
  const module = await import('../../dash/NetworkPanel');
  return { default: module.NetworkPanel };
});

const KEY_REQUIRED_PROVIDERS = new Set<string>(['noaa', 'epa', 'fred', 'bls', 'eia']);

function getSourceBadgeClass(source: string) {
  switch (source) {
    case 'p2p':
      return 'd4-badge d4-badge--success';
    case 'api':
      return 'd4-badge d4-badge--cyan';
    case 'demo':
      return 'd4-badge d4-badge--warning';
    case 'cache':
      return 'd4-badge d4-badge--neutral';
    default:
      return 'd4-badge d4-badge--neutral';
  }
}

type ExampleQuestion = { question: string; description: string; datasets: { id: string; label: string; provider: string; params: Record<string, unknown> }[] };
function QuestionCard({ question, selected, available, loading, onExplore }: {
  question: ExampleQuestion; selected: boolean; available: boolean; loading: boolean;
  onExplore: () => void;
}) {
  return <button type="button" className="d4-card d4-question-card" aria-pressed={selected}
    disabled={!available || loading} onClick={onExplore}>
    <span className="d4-question-card__label">{question.question}</span>
    <span className="d4-text-muted">{question.description}</span>
    <span className="d4-text-lime">{selected ? 'Viewing snapshot' : available ? 'Explore snapshot →' : 'Snapshot unavailable'}</span>
  </button>;
}

export function MainApp() {
  const {
    dataSources,
    sourceMetadataById,
    exampleQuestions,
    getQuestionSources,

    series,
    status,
    notices,
    highlightedSourceIds,
    previewSourceIds,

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
    displayedText,
    fourAnimKey,
    handleLogoClick,
    searchPlaceholder,
    isDemo,
    snapshotAvailable,
    snapshots,

    peerStatus,

    fetchLog,
    clearFetchLog,
    p2pAvailableIds,
    clearNotices,


    exploreSource,
    removeSeries,
    runQuestion,
    runSearchQuery,
    searchDatasets,
    stopDemo,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

  // Slide-out panel: null = closed, 'network' = monitor, 'log' = fetch log
  const [panelView, setPanelView] = useState<'network' | 'log' | 'settings' | null>(null);
  const systemButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!panelView) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPanelView(null);
      systemButtonRef.current?.focus();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [panelView]);

  // Sources list: hide key-required sources by default
  const [showAllSources, setShowAllSources] = useState(false);
  const querySectionRef = useRef<HTMLElement>(null);
  const chartSectionRef = useRef<HTMLElement>(null);
  const catalogSectionRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Track API key config — incremented by ApiKeyManager when keys change
  const [keyVersion, setKeyVersion] = useState(0);
  const missingKeyProviders = useMemo(() => {
    // keyVersion is referenced so this re-runs when keys change
    void keyVersion;
    const missing = new Set<string>();
    for (const p of KEY_REQUIRED_PROVIDERS) {
      if (!getApiKey(p as ApiKeyProvider)) missing.add(p);
    }
    return missing;
  }, [keyVersion]);

  // Free-text search state (declared early so prioritySources memo can reference it)
  const [searchText, setSearchText] = useState('');
  const [searchMatchIds, setSearchMatchIds] = useState<Set<string>>(new Set());
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Partition sources: "priority" (active, loading, highlighted, previewed, search-matched) vs rest
  const { prioritySources, collapsedCount } = useMemo(() => {
    const priority: typeof dataSources = [];
    let collapsed = 0;
    for (const src of dataSources) {
      const isActive = series.some((s) => s.id === src.id);
      const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
      const isFeatured = src.supported && (snapshots?.has(src.id) || (priority.length < 8 && !needsKey));
      const isPriority =
        isActive ||
        loadingIds.has(src.id) ||
        (!isDemo && highlightedSourceIds.has(src.id)) ||
        searchMatchIds.has(src.id) ||
        (!showAllSources && isFeatured);
      if (isPriority) {
        priority.push(src);
      } else if (!showAllSources) {
        collapsed++;
      } else {
        // showAllSources: include everything except unsupported/key-gated
        if (!src.supported) collapsed++;
        else priority.push(src);
      }
    }
    return { prioritySources: priority, collapsedCount: collapsed };
  }, [dataSources, series, loadingIds, highlightedSourceIds, searchMatchIds, showAllSources, missingKeyProviders, isDemo, snapshots]);

  const sortedQuestions = exampleQuestions;
  // Responsive canvas width
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(900);
  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setCanvasWidth(Math.floor(w));
    });
    ro.observe(el);
    // Set initial width
    setCanvasWidth(Math.floor(el.getBoundingClientRect().width) || 900);
    return () => ro.disconnect();
  }, []);

  const loadedSeriesIds = useMemo(() => new Set(series.map((s) => s.id)), [series]);

  const [emphasizedIds, setEmphasizedIds] = useState<Set<string> | null>(null);
  const restoredUrlRef = useRef(false);

  const [urlRestored, setUrlRestored] = useState(false);
  useEffect(() => {
    if (restoredUrlRef.current || snapshots === null) return;
    restoredUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const ids = (params.get('series') ?? '').split(',').filter(Boolean).slice(0, 4);
    const requestedView = params.get('view');
    if (requestedView === 'chart' || requestedView === 'table') setViewMode(requestedView);
    const sources = ids.map(id => dataSources.find(source => source.id === id))
      .filter((source): source is (typeof dataSources)[number] => Boolean(source));
    const question = sources.length ? { question: sources.map(s => s.label).join(' × '), description: '', datasets: sources }
      : exampleQuestions[0]!;
    // Opening the explorer chooses captured data explicitly; network requests
    // retain their own mode and are never silently replaced by examples.
    void runQuestion(question, undefined, { snapshot: !ids.length || params.get('mode') === 'snapshot' })
      .finally(() => setUrlRestored(true));
  }, [snapshots, dataSources, exampleQuestions, runQuestion, setViewMode]);

  useEffect(() => {
    if (!urlRestored || !series.length || transition) return;
    const url = new URL(window.location.href);
    url.searchParams.set('series', series.map(entry => entry.id).join(','));
    url.searchParams.set('view', viewMode);
    if (series.every(entry => entry.source === 'demo')) url.searchParams.set('mode', 'snapshot');
    else url.searchParams.delete('mode');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [series, viewMode, urlRestored, transition]);

  const surprise = () => {
    const candidates = exampleQuestions.filter(q => {
      const ids = getQuestionSources(q).map(source => source.id);
      return ids.every(id => snapshots?.has(id)) && !(ids.length === series.length && ids.every(id => loadedSeriesIds.has(id)));
    });
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    if (next) void runQuestion(next, undefined, { snapshot: true });
  };
  const dateRange = chartTimeDomain(series);
  // Free-text search — live debounced handlers
  const handleSearchInput = useCallback((value: string) => {
    setSearchText(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    const q = value.trim();
    if (!q) {
      setSearchMatchIds(new Set());
      return;
    }
    searchDebounceRef.current = setTimeout(() => {
      const results = searchDatasets(q);
      setSearchMatchIds(new Set(results.map(r => r.entry.id)));
    }, 150);
  }, [searchDatasets]);

  const handleSearchSubmit = useCallback((e: Event) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q || isLoadingAny) return;
    runSearchQuery(q);
    chartSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setSearchText('');
    setSearchMatchIds(new Set());
  }, [searchText, isLoadingAny, runSearchQuery]);

  // Clean up debounce on unmount
  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
  }, []);

  // Carousel
  const carouselTrackRef = useRef<HTMLDivElement>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);

  const scrollToCard = useCallback((index: number) => {
    const track = carouselTrackRef.current;
    if (!track) return;
    const item = track.children[index] as HTMLElement | undefined;
    if (!item) return;
    track.scrollTo({ left: item.offsetLeft, behavior: 'smooth' });
    setCarouselIndex(index);
  }, []);

  // Stop demo on direct user interaction with the carousel track
  // (pointer/touch/wheel events only fire from real user input, never from scrollToCard)
  useEffect(() => {
    const track = carouselTrackRef.current;
    if (!track || !isDemo) return;
    const stop = () => stopDemo();
    track.addEventListener('pointerdown', stop);
    track.addEventListener('wheel', stop, { passive: true });
    return () => {
      track.removeEventListener('pointerdown', stop);
      track.removeEventListener('wheel', stop);
    };
  }, [isDemo, stopDemo]);

  const handleCarouselScroll = useCallback(() => {
    const track = carouselTrackRef.current;
    if (!track) return;
    const scrollLeft = track.scrollLeft;
    let closestIdx = 0;
    let closestDist = Infinity;
    Array.from(track.children).forEach((child, i) => {
      const dist = Math.abs((child as HTMLElement).offsetLeft - scrollLeft);
      if (dist < closestDist) { closestDist = dist; closestIdx = i; }
    });
    setCarouselIndex(closestIdx);
  }, []);

  return (
    <div
      className="d4-page"
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => void onDrop(event as unknown as DragEvent)}
      style={{
        border: isDragOver ? '3px dashed var(--d4-text-primary)' : 'none',
        transition: 'border 0.2s',
      }}
    >
      <div className="d4-container" style={{ paddingBottom: '80px' }}>
        <header className="d4-main-header">
          <div>
            <button
              type="button"
              className="d4-brand-button"
              onClick={handleLogoClick}
              title="Open the D4DA project after four activations"
              aria-label="D4DA historical data archive"
            >
              D<RotatingFour size={1} animKey={fourAnimKey} />DA
            </button>
            <div className="d4-main-tagline" aria-label={`D4DA principle: ${displayedText}`}>
              <span className="d4-text-lime" style={{ marginRight: '6px' }}>$</span>
              <span className={taglineVisible ? '' : 'd4-main-glitch-out'}>{displayedText}</span>
              <span className="d4-main-cursor" aria-hidden="true" />
            </div>
          </div>

          <nav className="d4-main-nav" aria-label="D4DA">
            <a
              href="#release"
              onClick={(ev) => {
                ev.preventDefault();
                window.history.pushState(null, '', `${window.location.pathname}#release`);
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
            >
              EIA Release
            </a>
            <a href="#explorer" aria-current="page">Explore</a>
            <a href="#rooms">Forecast rooms</a>
          <button
            ref={systemButtonRef}
            className="d4-btn d4-btn--ghost"
            onClick={() => setPanelView((view) => view ? null : 'network')}
            aria-expanded={panelView !== null}
            aria-controls="d4-system-panel"
          >
            System
            {(peerStatus.meshPeers || peerStatus.networkPeers) > 0
              ? ` · ${peerStatus.meshPeers || peerStatus.networkPeers} peers`
              : ' · local'}
          </button>
          </nav>
        </header>

        <section className="d4-main-hero" aria-labelledby="d4-main-heading">
          <h1 id="d4-main-heading">Data Explorer</h1>
          <p>Weather, markets, public attention. Put different histories on the same timeline.</p>
          <div className="d4-main-hero__actions">
            <button type="button" className="d4-btn d4-btn--primary" disabled={!snapshotAvailable} onClick={surprise}>Surprise me</button>
            <button
              type="button"
              className="d4-btn d4-btn--ghost"
              onClick={() => fileInputRef.current?.click()}
            >
              Import local file
            </button>
            <input
              ref={fileInputRef}
              className="d4-visually-hidden"
              type="file"
              accept=".csv,.parquet"
              onChange={(event) => {
                const files = (event.currentTarget as HTMLInputElement).files;
                if (files?.length) void ingestFiles(files);
                (event.currentTarget as HTMLInputElement).value = '';
              }}
            />
          </div>
        </section>

        {notices.length > 0 && (
          <div className="d4-card" style={{ marginTop: 'var(--d4-space-8)' }}>
            <div className="d4-flex d4-items-center d4-justify-between" style={{ marginBottom: 'var(--d4-space-2)' }}>
              <div className="d4-section-title" style={{ margin: 0 }}>Notices</div>
              <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={clearNotices}>Dismiss</button>
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {notices.map((n) => (
                <li key={n} className="d4-text-warning" style={{ marginBottom: 'var(--d4-space-2)' }}>
                  {n}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isLoadingAny || status.startsWith('☒') ? (
          <div className="d4-text-muted" style={{ marginTop: 'var(--d4-space-6)' }}>
            <span className="d4-mono">{status}</span>
          </div>
        ) : null}

        <section ref={chartSectionRef} className="d4-card d4-explore-chart" aria-label="Comparison chart">
          <div ref={canvasContainerRef} style={{ width: '100%' }} />
          <div className="d4-explore-chart__toolbar">
            <div className="d4-series-legend">
              {series.map(s => <span key={s.id} style={{ color: s.color }}>
                {s.label.replace(/ \(.*\)$/, '')}
                <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={() => removeSeries(s.id)} aria-label={`Remove ${s.label}`}>×</button>
              </span>)}
            </div>
            <div className="d4-btn-group d4-btn-group--compact">
              <button className={`d4-btn d4-btn--sm ${viewMode === 'chart' ? 'd4-btn--primary' : ''}`} aria-pressed={viewMode === 'chart'} onClick={() => setViewMode('chart')}>Chart</button>
              <button className={`d4-btn d4-btn--sm ${viewMode === 'table' ? 'd4-btn--primary' : ''}`} aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>Table</button>
            </div>
          </div>
          {series.length ? <>
            <p className="d4-chart-caption">
              {series.every(s => s.source === 'demo') ? 'Captured historical snapshots · not live' : 'Data route shown per source below'}
              {' · '}{formatDate(dateRange[0])} – {formatDate(dateRange[1])}
            </p>
            {viewMode === 'chart' ? <>
              <MultiSeriesCanvas width={canvasWidth} height={canvasWidth < 600 ? 280 : 370} series={series} onHover={setHoverData} transition={transition} emphasizedIds={emphasizedIds} />
              <div className="d4-chart-dates"><span>{formatDate(dateRange[0])}</span><span>{formatDate(dateRange[1])}</span></div>
              <p className="d4-chart-caption">Shared date axis · each line uses its own value range{series.length > 2 ? '; value axes show the first two series' : ''}.</p>
              <p className="d4-chart-hover" aria-live="off">{hoverData ? `${hoverData.date} · nearest observations (dates shown on chart)` : 'Move across the chart to inspect observations.'}</p>
            </> : <SeriesTable series={series} />}
            <details className="d4-chart-sources">
              <summary>Sources, dates & receipts · {series.length}</summary>
              <div className="d4-chart-sources__grid">
                {series.map(s => <div key={`${s.id}:${s.loadedAt}`} className="d4-series-card" style={{ borderLeft: `2px solid ${s.color}` }}>
                  <strong style={{ color: s.color }}>{s.label}</strong>
                  <span className={getSourceBadgeClass(s.source)}>{s.source === 'demo' ? 'SNAPSHOT' : s.source.toUpperCase()}</span>
                  <p className="d4-text-muted">{s.pointCount.toLocaleString()} observations · {s.license.shareable ? 'Shareable under source terms' : 'Local use'}</p>
                  {s.note && <p className="d4-text-muted">{s.note}</p>}
                  <ProvenancePanel series={s} metadata={sourceMetadataById.get(s.id)} />
                </div>)}
              </div>
              {series.every(s => dataSources.some(source => source.id === s.id)) && <button className="d4-btn d4-btn--sm" disabled={isLoadingAny} onClick={() => {
                const sources = series.map(s => dataSources.find(source => source.id === s.id)!);
                void runQuestion({ question: 'Archive comparison', description: '', datasets: sources });
              }}>Load from cache, peers or origin</button>}
            </details>
            {series.length >= 2 && <CorrelationPanel series={series} onHoverPair={(a, b) => setEmphasizedIds(a && b ? new Set([a, b]) : null)} />}
          </> : <div className="d4-empty-state">
            <h2>{snapshots === null || isLoadingAny ? 'Loading comparison…' : 'Choose a comparison'}</h2>
            {snapshots === null || isLoadingAny ? null : (
              <button className="d4-btn d4-btn--primary" disabled={!snapshotAvailable} onClick={surprise}>{snapshotAvailable ? 'Explore a snapshot' : 'No bundled snapshots available'}</button>
            )}
          </div>}
        </section>

        <section ref={querySectionRef} className="d4-card d4-explore-controls" aria-labelledby="query-heading">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--d4-space-6)' }}>
            <div id="query-heading">
              <div className="d4-section-title" style={{ margin: 0 }}>Compare series</div>
            </div>
            <div className="d4-carousel__controls" style={{ display: 'flex', alignItems: 'center', gap: 'var(--d4-space-3)' }}>
              <span className="d4-text-muted d4-mono" style={{ fontSize: '11px', minWidth: '36px', textAlign: 'right' }}>
                {carouselIndex + 1} / {sortedQuestions.length}
              </span>
              <button
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => { stopDemo(); scrollToCard(Math.max(0, carouselIndex - 1)); }}
                disabled={carouselIndex === 0}
                aria-label="Previous query"
              >◂</button>
              <button
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => { stopDemo(); scrollToCard(Math.min(sortedQuestions.length - 1, carouselIndex + 1)); }}
                disabled={carouselIndex === sortedQuestions.length - 1}
                aria-label="Next query"
              >▸</button>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} style={{ marginBottom: 'var(--d4-space-6)' }} role="search">
            <label className="d4-visually-hidden" for="dataset-search">Search the historical data catalog</label>
            <input
              id="dataset-search"
              className="d4-input"
              type="text"
              placeholder={searchPlaceholder}
              value={searchText}
              onInput={(e) => handleSearchInput((e.target as HTMLInputElement).value)}
              disabled={isLoadingAny}
              style={{ width: '100%' }}
            />
            {searchMatchIds.size > 0 && (
              <div style={{ display: 'flex', gap: 'var(--d4-space-3)', flexWrap: 'wrap', marginTop: 'var(--d4-space-4)' }}>
                <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', alignSelf: 'center' }}>
                  {searchMatchIds.size} matched
                </span>
                {dataSources
                  .filter(s => searchMatchIds.has(s.id))
                  .map(s => (
                    <button
                      key={s.id}
                      type="button"
                      className="d4-btn d4-btn--sm"
                      onClick={() => exploreSource(s)}
                      disabled={isLoadingAny || !s.supported}
                      style={{
                        borderColor: 'var(--d4-color-lime)',
                        background: 'var(--d4-color-lime-glow)',
                        boxShadow: '0 0 0 1px var(--d4-color-lime), 0 0 8px rgba(218, 249, 2, 0.15)',
                      }}
                    >
                      {s.label}{snapshots?.has(s.id) ? ' · snapshot' : ' · fetch'}
                    </button>
                  ))}
                <button
                  type="submit"
                  className="d4-btn d4-btn--sm d4-btn--primary"
                  disabled={isLoadingAny}
                >
                  {dataSources.filter(s => searchMatchIds.has(s.id)).every(s => snapshots?.has(s.id)) ? 'Compare snapshots' : 'Compare selected'}
                </button>
              </div>
            )}
          </form>

          <div
            ref={carouselTrackRef}
            className="d4-carousel__track"
            onScroll={handleCarouselScroll}
          >
            {sortedQuestions.map((q) => (
              <div key={q.question} className="d4-carousel__item">
                <QuestionCard question={q}
                  available={getQuestionSources(q).every(source => snapshots?.has(source.id))}
                  selected={getQuestionSources(q).length === series.length && getQuestionSources(q).every(source => loadedSeriesIds.has(source.id))}
                  loading={snapshots === null}
                  onExplore={() => {
                    trackProductEvent('comparison_started', { mode: 'snapshot' });
                    void runQuestion(q, undefined, { snapshot: true });
                    chartSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                  }} />
              </div>
            ))}
          </div>

          <div className="d4-carousel__dots" aria-label="Query cards">
            {sortedQuestions.map((_, i) => (
              <button
                key={i}
                aria-current={i === carouselIndex ? 'true' : undefined}
                aria-label={`Card ${i + 1}`}
                className={`d4-carousel__dot${i === carouselIndex ? ' d4-carousel__dot--active' : ''}`}
                onClick={() => { stopDemo(); scrollToCard(i); }}
              />
            ))}
          </div>

          <section ref={catalogSectionRef} className="d4-catalog" aria-labelledby="catalog-heading">
            <div className="d4-catalog__header">
              <div>
                <h2 id="catalog-heading">Data catalog</h2>
              </div>
            {collapsedCount > 0 && (
              <button
                type="button"
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => setShowAllSources((value) => !value)}
                aria-expanded={showAllSources}
              >
                {showAllSources ? '▲ collapse' : '▼ show all'}
              </button>
            )}
            </div>

          <div className="d4-catalog__grid">
            {prioritySources.map((src) => {
              const isActive = series.some((s) => s.id === src.id);
              const isLoading = loadingIds.has(src.id);
              const activeSeries = series.find((s) => s.id === src.id) ?? null;
              const isP2PReady = !activeSeries && p2pAvailableIds.has(src.id);
              const isHighlighted = !activeSeries && highlightedSourceIds.has(src.id);
              const isPreview = !activeSeries && previewSourceIds.has(src.id);
              const isSearchMatch = !activeSeries && searchMatchIds.has(src.id);
              const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
              const disabled = !src.supported || isLoading;
              const titleParts = [
                !src.supported ? 'Not supported in client' : null,
                snapshots?.has(src.id) ? 'Open captured historical snapshot' : needsKey ? 'Tries local cache and peers first. Origin refresh needs a key in System → Settings.' : null,
                ...(src.limitations ?? []),
              ].filter(Boolean);
              return (
                <button
                  key={src.id}
                  className={`d4-btn d4-btn--sm ${isLoading ? 'd4-chip--loading' : ''}`}
                  onClick={() => {
                    if (disabled) return;
                    if (isActive) removeSeries(src.id);
                    else {
                      trackProductEvent('catalog_source_selected', {
                        series_id: src.id,
                        provider: src.provider,
                      });
                      void exploreSource(src);
                    }
                  }}
                  disabled={disabled}
                  title={titleParts.join(' | ')}
                  style={{
                    borderColor: isActive ? 'var(--d4-color-success)' : undefined,
                    color: isActive ? 'var(--d4-color-success)' : needsKey && !isActive && !snapshots?.has(src.id) ? 'var(--d4-text-dim)' : undefined,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 'var(--d4-space-3)',
                    opacity: needsKey && !isActive && !snapshots?.has(src.id) ? 0.45 : undefined,
                    boxShadow: (isPreview || isSearchMatch) ? '0 0 0 1px var(--d4-color-lime), 0 0 10px rgba(218, 249, 2, 0.15)' : undefined,
                    background: (isPreview || isSearchMatch) ? 'var(--d4-color-lime-glow)' : isHighlighted ? 'rgba(218, 249, 2, 0.08)' : undefined,
                    borderWidth: (isPreview || isSearchMatch) ? '1px' : undefined,
                  }}
                >
                  <span>
                    {src.supported ? '' : '☡ '}
                    {src.label}
                  </span>
                  <span className="d4-catalog__meta">
                    {src.category ?? 'other'} · {src.provider}
                  </span>
                  {activeSeries && (
                    <span className={getSourceBadgeClass(activeSeries.source)}>
                      {activeSeries.source === 'demo' ? 'SNAPSHOT' : activeSeries.source.toUpperCase()}
                    </span>
                  )}
                  {!activeSeries && snapshots?.has(src.id) && <span className="d4-badge d4-badge--neutral">SNAPSHOT</span>}
                  {needsKey && !activeSeries && !snapshots?.has(src.id) && (
                    <span className="d4-badge d4-badge--neutral" title="Add API key to unlock real data">
                      ⚿ key
                    </span>
                  )}
                  {isP2PReady && (
                    <span className="d4-badge d4-badge--success" title="Available from peers">
                      ☍ P2P
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          </section>
        </section>


      </div>

      <footer className="d4-main-footer">
        <span>Drop a <code className="d4-text-cyan">.csv</code> or <code className="d4-text-cyan">.parquet</code> file to import.</span>
      </footer>

      {/* Slide-out panel (Network / Log) */}
      {panelView && (
        <div
          aria-hidden="true"
          className="d4-system-scrim"
          onClick={() => setPanelView(null)}
        />
      )}
      <div
        id="d4-system-panel"
        role="dialog"
        aria-modal={panelView ? 'true' : undefined}
        aria-label="System tools"
        aria-hidden={panelView === null}
        inert={panelView === null}
        className="d4-system-panel"
        data-open={panelView !== null ? 'true' : 'false'}
      >
        {/* Panel tab bar */}
        {panelView && (
          <div className="d4-flex d4-items-center" style={{ borderBottom: '1px solid var(--d4-border-subtle)', flexShrink: 0 }}>
            <button
              className={`d4-tab ${panelView === 'network' ? 'd4-tab--active' : ''}`}
              onClick={() => setPanelView('network')}
              style={{ fontSize: 'var(--d4-text-sm)', padding: 'var(--d4-space-4) var(--d4-space-8)' }}
            >
              ☍ Network
            </button>
            <button
              className={`d4-tab ${panelView === 'log' ? 'd4-tab--active' : ''}`}
              onClick={() => setPanelView('log')}
              style={{ fontSize: 'var(--d4-text-sm)', padding: 'var(--d4-space-4) var(--d4-space-8)' }}
            >
              ☷ Log{fetchLog.length > 0 ? ` (${fetchLog.length})` : ''}
            </button>
            <button
              className={`d4-tab ${panelView === 'settings' ? 'd4-tab--active' : ''}`}
              onClick={() => setPanelView('settings')}
              style={{ fontSize: 'var(--d4-text-sm)', padding: 'var(--d4-space-4) var(--d4-space-8)' }}
            >
              Settings
            </button>
            <div style={{ flex: 1 }} />
            <button
              className="d4-btn d4-btn--sm d4-btn--ghost"
              onClick={() => setPanelView(null)}
              style={{ marginRight: 'var(--d4-space-4)' }}
              title="Close panel"
            >
              ✗
            </button>
          </div>
        )}

        {/* Network Monitor */}
        {panelView === 'network' && (
          <div style={{ flex: 1, overflow: 'hidden' }}>
            <Suspense fallback={<LoadingFour label="Loading network monitor…" size={1} />}>
              <LazyNetworkPanel showTitle={false} />
            </Suspense>
          </div>
        )}

        {panelView === 'settings' && (
          <div style={{ flex: 1, overflow: 'auto', padding: 'var(--d4-space-8)' }}>
            <h2 style={{ color: 'var(--d4-text-primary)', fontSize: 'var(--d4-text-xl)', marginBottom: 'var(--d4-space-4)' }}>
              Origin access
            </h2>
            <p className="d4-text-muted" style={{ marginBottom: 'var(--d4-space-8)' }}>
              Keys stay in this browser and are used only when you request an origin that requires one.
            </p>
            <ApiKeyManager onKeysChange={() => setKeyVersion((value) => value + 1)} />
            <div style={{ marginTop: 'var(--d4-space-12)' }}>
              <a href="/bench/">Open local benchmarks</a>
            </div>
          </div>
        )}

        {/* Fetch Log */}
        {panelView === 'log' && (
          <div style={{ flex: 1, overflow: 'auto' }}>
            <div className="d4-flex d4-items-center d4-justify-between" style={{ padding: 'var(--d4-space-6) var(--d4-space-8)', borderBottom: '1px solid var(--d4-border-subtle)', flexShrink: 0 }}>
              <span style={{ fontWeight: 700, color: 'var(--d4-text-primary)' }}>Fetch Activity</span>
              <div className="d4-flex d4-items-center d4-gap-3">
                {p2pAvailableIds.size > 0 && (
                  <span className="d4-badge d4-badge--success">
                    ☍ P2P READY ({p2pAvailableIds.size})
                  </span>
                )}
                {fetchLog.length > 0 && (
                  <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={clearFetchLog}>
                    Clear
                  </button>
                )}
              </div>
            </div>
            {fetchLog.length === 0 ? (
              <div className="d4-text-muted" style={{ padding: 'var(--d4-space-12)', textAlign: 'center' }}>
                No fetches yet — click a source or run a query.
              </div>
            ) : (
              fetchLog.map((entry) => (
                <div key={entry.id} style={{ padding: 'var(--d4-space-4) var(--d4-space-8)', borderBottom: '1px solid var(--d4-border-subtle)' }}>
                  <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-2)' }}>
                    <span style={{ color: 'var(--d4-text-primary)', fontWeight: 600 }}>{entry.label}</span>
                    <span className={getSourceBadgeClass(entry.source)}>
                      {entry.source.toUpperCase()}
                    </span>
                  </div>
                  <div className="d4-flex d4-justify-between d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
                    <span>
                      {entry.points.toLocaleString()} pts
                      {entry.peerId ? ` | peer ${entry.peerId.slice(0, 8)}` : ''}
                    </span>
                    <span className={entry.latencyMs < 100 ? 'd4-text-success' : entry.latencyMs < 500 ? 'd4-text-warning' : 'd4-text-error'}>
                      {entry.latencyMs}ms
                      <span className="d4-text-muted"> | </span>
                      <span className="d4-text-muted">
                        {entry.sizeBytes > 1024 ? `${(entry.sizeBytes / 1024).toFixed(1)}KB` : `${entry.sizeBytes}B`}
                      </span>
                    </span>
                  </div>
                  {entry.note && (
                    <div className="d4-text-warning" style={{ fontSize: 'var(--d4-text-sm)', marginTop: 'var(--d4-space-2)' }}>
                      {entry.note}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
