import { useState, useCallback, useMemo, useEffect, useRef } from 'preact/hooks';
import { useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { ApiKeyManager } from './components/ApiKeyManager';
import { ProvenancePanel } from './components/ProvenancePanel';
import { getApiKey, type ApiKeyProvider } from '../../lib/api-keys';
import { formatDate, formatExactValue } from './format';
import { chartTimeDomain } from './chart-time';
import { trackProductEvent } from '../../lib/product-analytics';

const KEY_REQUIRED_PROVIDERS = new Set<string>(['noaa', 'epa', 'fred', 'bls', 'eia']);

const PRESET_SHORT_LABELS: Record<string, string> = {
  'Does the internet notice a solar storm?': 'Solar storms',
  'Does earthquake attention outlast the shaking?': 'Earthquakes',
  'How do energy prices and interest rates move?': 'Oil vs Fed rate',
  'What changes with the weather?': 'Weather vs oil',
  'When does attention to AI change?': 'AI vs Fed rate',
  'Which patterns are seasonal?': 'Seasonal temp vs AI',
};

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

    viewMode,
    setViewMode,
    hoverData,
    setHoverData,
    transition,

    snapshotAvailable,
    snapshots,

    clearNotices,

    exploreSource,
    removeSeries,
    runQuestion,
    runSearchQuery,
    searchDatasets,
    stopDemo,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

  // Slide-out drawer: null = closed, 'settings' = API key setup
  const [panelView, setPanelView] = useState<'settings' | null>(null);
  const [highlightKeyProvider, setHighlightKeyProvider] = useState<string | null>(null);
  const apiKeysButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!panelView) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPanelView(null);
      setHighlightKeyProvider(null);
      apiKeysButtonRef.current?.focus();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [panelView]);

  const [showAllSources, setShowAllSources] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const chartSectionRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Track API key config — incremented by ApiKeyManager when keys change
  const [keyVersion, setKeyVersion] = useState(0);
  const missingKeyProviders = useMemo(() => {
    void keyVersion;
    const missing = new Set<string>();
    for (const p of KEY_REQUIRED_PROVIDERS) {
      if (!getApiKey(p as ApiKeyProvider)) missing.add(p);
    }
    return missing;
  }, [keyVersion]);

  // Free-text search state
  const [searchText, setSearchText] = useState('');
  const [searchMatchIds, setSearchMatchIds] = useState<Set<string>>(new Set());
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sort & filter catalog: ready snapshots first, live no-key APIs second, key-gated last (only when expanded)
  const { visibleCatalogSources, hiddenCount } = useMemo(() => {
    const scored = dataSources.map((src, index) => {
      const hasSnap = Boolean(snapshots?.has(src.id));
      const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
      const isActive = series.some((s) => s.id === src.id);
      const isLoading = loadingIds.has(src.id);
      const isMatch = searchMatchIds.has(src.id);
      const rank = hasSnap ? 0 : (src.supported && !needsKey) ? 1 : src.supported ? 2 : 3;
      return { src, index, rank, hasSnap, needsKey, isActive, isLoading, isMatch };
    });

    scored.sort((a, b) => a.rank - b.rank || a.index - b.index);

    const visible: typeof dataSources = [];
    let hidden = 0;

    for (const item of scored) {
      if (!item.src.supported && !item.isActive) {
        hidden++;
        continue;
      }
      const important =
        item.isActive ||
        item.isLoading ||
        item.isMatch ||
        item.hasSnap ||
        (!item.needsKey && visible.length < 12);

      if (showAllSources || important) {
        visible.push(item.src);
      } else {
        hidden++;
      }
    }

    return { visibleCatalogSources: visible, hiddenCount: hidden };
  }, [dataSources, series, loadingIds, searchMatchIds, showAllSources, missingKeyProviders, snapshots]);

  // Responsive canvas width attached whenever chart container is rendered
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(900);
  const hasChartMounted = series.length > 0 && viewMode === 'chart';
  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setCanvasWidth(w);
    };
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    updateWidth();
    return () => ro.disconnect();
  }, [hasChartMounted]);

  const loadedSeriesIds = useMemo(() => new Set(series.map((s) => s.id)), [series]);

  const [emphasizedIds, setEmphasizedIds] = useState<Set<string> | null>(null);

  // Never let previous pair dimming carry over when series change
  useEffect(() => {
    setEmphasizedIds(null);
  }, [series]);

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
    void runQuestion(question, undefined, { snapshot: !ids.length || params.get('mode') === 'snapshot' })
      .finally(() => setUrlRestored(true));
  }, [snapshots, dataSources, exampleQuestions, runQuestion, setViewMode]);

  useEffect(() => {
    if (!urlRestored || transition) return;
    const url = new URL(window.location.href);
    if (series.length > 0) {
      url.searchParams.set('series', series.map(entry => entry.id).join(','));
      url.searchParams.set('view', viewMode);
      if (series.every(entry => entry.source === 'demo')) url.searchParams.set('mode', 'snapshot');
      else url.searchParams.delete('mode');
    } else {
      url.searchParams.delete('series');
      url.searchParams.delete('mode');
      url.searchParams.delete('view');
    }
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
    chartSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setSearchText('');
    setSearchMatchIds(new Set());
  }, [searchText, isLoadingAny, runSearchQuery]);

  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
  }, []);

  useEffect(() => {
    if (!actionFeedback) return;
    const timer = window.setTimeout(() => setActionFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [actionFeedback]);

  const navigateClean = (hash: '' | '#rooms' | '#release') => (ev: Event) => {
    ev.preventDefault();
    window.history.pushState(null, '', `${window.location.pathname}${hash}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleCatalogClick = (src: (typeof dataSources)[number]) => {
    const isActive = series.some((s) => s.id === src.id);
    const hasSnap = Boolean(snapshots?.has(src.id));
    const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);

    if (isActive) {
      removeSeries(src.id);
      setActionFeedback(`Removed ${src.label}.`);
      return;
    }

    if (needsKey && !hasSnap) {
      setHighlightKeyProvider(src.provider);
      setPanelView('settings');
      setActionFeedback(`${src.label} needs a free ${src.provider.toUpperCase()} API key to fetch live.`);
      return;
    }

    trackProductEvent('catalog_source_selected', {
      series_id: src.id,
      provider: src.provider,
    });
    void exploreSource(src);
    setActionFeedback(`Added ${src.label}.`);
    chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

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
      <div className="d4-container" style={{ paddingBottom: 'var(--d4-space-16)' }}>
        <header className="d4-main-header">
          <a
            href="#explorer"
            className="d4-brand-link"
            onClick={(ev) => {
              ev.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            D4DA
          </a>

          <nav className="d4-main-nav" aria-label="D4DA">
            <a href="#explorer" aria-current="page" onClick={(ev) => ev.preventDefault()}>Explore</a>
            <a href="#rooms" onClick={navigateClean('#rooms')}>Forecast rooms</a>
            <a href="#release" onClick={navigateClean('#release')}>EIA Release</a>
          </nav>
        </header>

        <section className="d4-main-hero" aria-labelledby="d4-main-heading">
          <h1 id="d4-main-heading">Data Explorer</h1>
          <p>Compare historical time series on the same timeline.</p>

          <div className="d4-compare-bar">
            <form onSubmit={handleSearchSubmit} className="d4-compare-bar__search" role="search">
              <label className="d4-visually-hidden" for="dataset-search">Search or add a time series</label>
              <input
                id="dataset-search"
                className="d4-input"
                type="text"
                placeholder="Search or add a series (e.g. oil, temperature, aurora)"
                value={searchText}
                onInput={(e) => handleSearchInput((e.target as HTMLInputElement).value)}
                disabled={isLoadingAny}
              />
              {searchMatchIds.size > 0 && (
                <div className="d4-search-matches">
                  <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', alignSelf: 'center' }}>
                    {searchMatchIds.size} matched
                  </span>
                  {dataSources
                    .filter(s => searchMatchIds.has(s.id))
                    .map(s => (
                      <button
                        key={s.id}
                        type="button"
                        className="d4-btn d4-btn--sm d4-search-match"
                        onClick={() => {
                          handleCatalogClick(s);
                          setSearchText('');
                          setSearchMatchIds(new Set());
                        }}
                        disabled={isLoadingAny || !s.supported}
                      >
                        {s.label}{snapshots?.has(s.id) ? ' · snapshot' : ' · live'}
                      </button>
                    ))}
                  <button
                    type="submit"
                    className="d4-btn d4-btn--sm d4-btn--primary"
                    disabled={isLoadingAny}
                  >
                    Compare matched
                  </button>
                </div>
              )}
            </form>

            <div className="d4-compare-bar__actions">
              <button
                type="button"
                className="d4-btn d4-btn--ghost"
                disabled={!snapshotAvailable}
                onClick={surprise}
              >
                Random
              </button>
              <button
                type="button"
                className="d4-btn d4-btn--ghost"
                onClick={() => fileInputRef.current?.click()}
              >
                Import CSV
              </button>
              <input
                ref={fileInputRef}
                className="d4-visually-hidden"
                type="file"
                tabIndex={-1}
                accept=".csv,.parquet"
                onChange={(event) => {
                  const files = (event.currentTarget as HTMLInputElement).files;
                  if (files?.length) void ingestFiles(files);
                  (event.currentTarget as HTMLInputElement).value = '';
                }}
              />
            </div>
          </div>

          <div className="d4-preset-strip" role="group" aria-label="Quick comparisons">
            {exampleQuestions.map((q) => {
              const sources = getQuestionSources(q);
              const available = sources.every(source => snapshots?.has(source.id));
              const selected = sources.length === series.length && sources.every(source => loadedSeriesIds.has(source.id));
              const shortLabel = PRESET_SHORT_LABELS[q.question] ?? q.question;
              return (
                <button
                  key={q.question}
                  type="button"
                  className={`d4-btn d4-btn--sm d4-preset-pill${selected ? ' d4-preset-pill--active' : ''}`}
                  aria-pressed={selected}
                  aria-label={q.question}
                  title={q.description}
                  disabled={!available || snapshots === null}
                  onClick={() => {
                    stopDemo();
                    trackProductEvent('comparison_started', { mode: 'snapshot' });
                    void runQuestion(q, undefined, { snapshot: true });
                  }}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
        </section>

        {(notices.length > 0 || status.startsWith('☒') || actionFeedback) && (
          <div className="d4-explorer-feedback" role="status">
            {actionFeedback && <span className="d4-text-lime">{actionFeedback}</span>}
            {status.startsWith('☒') && <span className="d4-text-warning">{status}</span>}
            {notices.map((n) => (
              <span key={n} className="d4-text-warning">{n}</span>
            ))}
            {notices.length > 0 && (
              <button type="button" className="d4-btn d4-btn--sm d4-btn--ghost" onClick={clearNotices}>
                Dismiss
              </button>
            )}
          </div>
        )}

        <section ref={chartSectionRef} className="d4-card d4-explore-chart" aria-label="Comparison chart">
          <div className="d4-explore-chart__toolbar">
            <div className="d4-series-legend">
              {series.map(s => (
                <span key={s.id} className="d4-series-pill" style={{ borderColor: s.color }}>
                  <span className="d4-series-pill__dot" style={{ backgroundColor: s.color }} aria-hidden="true" />
                  <span className="d4-series-pill__label">
                    {s.label.replace(/ \(.*\)$/, '')}
                    {s.unit ? <small className="d4-series-pill__unit"> ({s.unit})</small> : null}
                  </span>
                  <button
                    type="button"
                    className="d4-series-pill__remove"
                    onClick={() => removeSeries(s.id)}
                    aria-label={`Remove ${s.label}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            {series.length > 0 && (
              <div className="d4-btn-group d4-btn-group--compact">
                <button
                  type="button"
                  className={`d4-btn d4-btn--sm ${viewMode === 'chart' ? 'd4-btn--primary' : ''}`}
                  aria-pressed={viewMode === 'chart'}
                  onClick={() => setViewMode('chart')}
                >
                  Chart
                </button>
                <button
                  type="button"
                  className={`d4-btn d4-btn--sm ${viewMode === 'table' ? 'd4-btn--primary' : ''}`}
                  aria-pressed={viewMode === 'table'}
                  onClick={() => setViewMode('table')}
                >
                  Table
                </button>
              </div>
            )}
          </div>

          {series.length ? (
            <>
              <p className="d4-chart-caption">
                {series.every(s => s.source === 'demo') ? 'Historical snapshot · not live' : 'Source route shown below'}
                {' · '}{formatDate(dateRange[0])} – {formatDate(dateRange[1])}
                {series.length > 2 ? ` · Axes: ${series[0]!.label.replace(/ \(.*\)$/, '')} (left), ${series[1]!.label.replace(/ \(.*\)$/, '')} (right)` : ''}
              </p>

              {viewMode === 'chart' ? (
                <>
                  <div ref={canvasContainerRef} style={{ width: '100%' }}>
                    <MultiSeriesCanvas
                      width={canvasWidth}
                      height={canvasWidth < 600 ? 300 : 380}
                      series={series}
                      onHover={setHoverData}
                      transition={transition}
                      emphasizedIds={emphasizedIds}
                    />
                  </div>
                  <p className="d4-chart-hover" aria-live="off">
                    {hoverData && hoverData.values.length > 0 ? (
                      <span>
                        <strong>{hoverData.date}</strong>
                        {' · '}
                        {hoverData.values
                          .map((v) => `${v.label.replace(/ \(.*\)$/, '')}: ${formatExactValue(v.value)}${v.unit ? ` ${v.unit}` : ''}`)
                          .join(' · ')}
                      </span>
                    ) : (
                      <>
                        <span className="d4-desktop-only">Hover across chart to inspect values.</span>
                        <span className="d4-touch-only">Tap or drag across chart to inspect values.</span>
                      </>
                    )}
                  </p>
                </>
              ) : (
                <SeriesTable series={series} />
              )}

              {series.length >= 2 && (
                <CorrelationPanel
                  series={series}
                  onHoverPair={(a, b) => setEmphasizedIds(a && b ? new Set([a, b]) : null)}
                />
              )}

              <details className="d4-chart-sources">
                <summary>Sources &amp; dates · {series.length}</summary>
                <div className="d4-chart-sources__grid">
                  {series.map(s => (
                    <div key={`${s.id}:${s.loadedAt}`} className="d4-series-card" style={{ borderLeft: `2px solid ${s.color}` }}>
                      <strong style={{ color: s.color }}>{s.label}</strong>
                      <span className={getSourceBadgeClass(s.source)}>
                        {s.source === 'demo' ? 'SNAPSHOT' : s.source.toUpperCase()}
                      </span>
                      <p className="d4-text-muted">
                        {s.pointCount.toLocaleString()} observations{s.unit ? ` · ${s.unit}` : ''} · {s.license.shareable ? 'Shareable' : 'Local use'}
                      </p>
                      {s.note && <p className="d4-text-muted">{s.note}</p>}
                      <ProvenancePanel series={s} metadata={sourceMetadataById.get(s.id)} />
                    </div>
                  ))}
                </div>
              </details>
            </>
          ) : (
            <div className="d4-empty-state">
              <h2>{snapshots === null || isLoadingAny ? 'Loading comparison…' : 'Choose a comparison above'}</h2>
              {snapshots === null || isLoadingAny ? null : (
                <button
                  type="button"
                  className="d4-btn d4-btn--primary"
                  disabled={!snapshotAvailable}
                  onClick={surprise}
                >
                  {snapshotAvailable ? 'Load a comparison' : 'No bundled snapshots available'}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="d4-card d4-explore-controls" aria-labelledby="catalog-heading">
          <div className="d4-catalog__header">
            <div>
              <h2 id="catalog-heading">Data catalog</h2>
              <p>Snapshots open instantly; live APIs fetch current history.</p>
            </div>
            <div className="d4-catalog__header-actions">
              <button
                ref={apiKeysButtonRef}
                type="button"
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => {
                  setHighlightKeyProvider(null);
                  setPanelView('settings');
                }}
              >
                API keys
              </button>
              {hiddenCount > 0 || showAllSources ? (
                <button
                  type="button"
                  className="d4-btn d4-btn--sm d4-btn--ghost"
                  onClick={() => setShowAllSources((value) => !value)}
                  aria-expanded={showAllSources}
                >
                  {showAllSources ? 'Show fewer' : `Show all (${hiddenCount} more)`}
                </button>
              ) : null}
            </div>
          </div>

          <div className="d4-catalog__grid">
            {visibleCatalogSources.map((src) => {
              const isActive = series.some((s) => s.id === src.id);
              const isLoading = loadingIds.has(src.id);
              const hasSnap = Boolean(snapshots?.has(src.id));
              const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
              const isHighlighted = !isActive && (highlightedSourceIds.has(src.id) || previewSourceIds.has(src.id) || searchMatchIds.has(src.id));
              return (
                <button
                  key={src.id}
                  type="button"
                  className={`d4-btn d4-btn--sm d4-catalog-item${isActive ? ' d4-catalog-item--active' : ''}${isHighlighted ? ' d4-catalog-item--highlight' : ''}${isLoading ? ' d4-chip--loading' : ''}${needsKey && !hasSnap && !isActive ? ' d4-catalog-item--keyed' : ''}`}
                  onClick={() => handleCatalogClick(src)}
                  disabled={!src.supported || isLoading}
                >
                  <span className="d4-catalog-item__title">{src.label}</span>
                  <span className="d4-catalog__meta">
                    {src.category ?? 'other'} · {src.provider}
                  </span>
                  {hasSnap && (
                    <span className={`d4-badge ${isActive ? 'd4-badge--success' : 'd4-badge--neutral'}`}>
                      {isActive ? 'ACTIVE · SNAPSHOT' : 'SNAPSHOT'}
                    </span>
                  )}
                  {!hasSnap && src.supported && !needsKey && (
                    <span className={`d4-badge ${isActive ? 'd4-badge--success' : 'd4-badge--cyan'}`}>
                      {isActive ? 'ACTIVE · LIVE API' : 'LIVE API'}
                    </span>
                  )}
                  {!hasSnap && needsKey && (
                    <span className="d4-badge d4-badge--warning">
                      API KEY
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* API Keys Slide-Out Panel */}
      {panelView && (
        <div
          aria-hidden="true"
          className="d4-system-scrim"
          onClick={() => {
            setPanelView(null);
            setHighlightKeyProvider(null);
          }}
        />
      )}
      <div
        id="d4-system-panel"
        role="dialog"
        aria-modal={panelView ? 'true' : undefined}
        aria-label="API keys"
        aria-hidden={panelView === null}
        inert={panelView === null}
        className="d4-system-panel"
        data-open={panelView !== null ? 'true' : 'false'}
      >
        {panelView === 'settings' && (
          <div style={{ flex: 1, overflow: 'auto', padding: 'var(--d4-space-8)' }}>
            <div className="d4-flex d4-items-center d4-justify-between" style={{ marginBottom: 'var(--d4-space-6)' }}>
              <h2 style={{ color: 'var(--d4-text-primary)', fontSize: 'var(--d4-text-xl)', margin: 0 }}>
                Origin API keys
              </h2>
              <button
                type="button"
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => {
                  setPanelView(null);
                  setHighlightKeyProvider(null);
                  apiKeysButtonRef.current?.focus();
                }}
              >
                Close
              </button>
            </div>
            <p className="d4-text-muted" style={{ marginBottom: 'var(--d4-space-6)' }}>
              Optional free keys stay in this browser and unlock live origin fetches for FRED, NOAA, EPA, BLS, and EIA.
            </p>
            <ApiKeyManager
              defaultOpen
              highlightProvider={highlightKeyProvider}
              onKeysChange={() => setKeyVersion((value) => value + 1)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
