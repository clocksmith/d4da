import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { getLocalSource, useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { ApiKeyManager } from './components/ApiKeyManager';
import { ProvenancePanel } from './components/ProvenancePanel';
import { API_KEY_DEFS, getApiKey, type ApiKeyProvider } from '../../lib/api-keys';
import { formatDate, formatExactValue } from './format';
import { chartTimeDomain } from './chart-time';
import { trackProductEvent } from '../../lib/product-analytics';
import { navigateRoute } from '../../lib/route-navigation';

const KEY_REQUIRED_PROVIDERS = Object.keys(API_KEY_DEFS) as ApiKeyProvider[];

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
    case 'file':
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

    snapshotAvailable,
    snapshots,

    clearNotices,

    exploreSource,
    removeSeries,
    runQuestion,
    searchDatasets,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

  const [keysOpen, setKeysOpen] = useState(false);
  const [highlightKeyProvider, setHighlightKeyProvider] = useState<string | null>(null);
  const keyDialog = useRef<HTMLDialogElement>(null);
  const keyClose = useRef<HTMLButtonElement>(null);
  const keyOpener = useRef<HTMLElement | null>(null);

  function openKeys(opener: HTMLElement, provider: string | null = null) {
    keyOpener.current = opener;
    setHighlightKeyProvider(provider);
    setKeysOpen(true);
  }

  useEffect(() => {
    if (!keysOpen) return;
    keyDialog.current?.showModal();
    keyClose.current?.focus();
  }, [keysOpen]);

  const [showAllSources, setShowAllSources] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Track API key config — incremented by ApiKeyManager when keys change
  const [keyVersion, setKeyVersion] = useState(0);
  const missingKeyProviders = useMemo(() => {
    void keyVersion;
    const missing = new Set<string>();
    for (const p of KEY_REQUIRED_PROVIDERS) {
      if (!getApiKey(p)) missing.add(p);
    }
    return missing;
  }, [keyVersion]);

  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const query = searchText.trim();
  const searchResults = useMemo(() => query ? searchDatasets(query) : [], [query, searchDatasets]);
  const searchSources = searchResults.flatMap(result => {
    const source = dataSources.find(candidate => candidate.id === result.entry.id);
    return source ? [source] : [];
  });
  const searchMatchIds = useMemo(() => new Set(searchResults.map(result => result.entry.id)), [searchResults]);

  // Sort & filter catalog: ready snapshots first, live no-key APIs second, key-gated last (only when expanded)
  const { visibleCatalogSources, hiddenCount } = useMemo(() => {
    const scored = dataSources.map((src, index) => {
      const hasSnap = Boolean(snapshots?.has(src.id));
      const needsKey = missingKeyProviders.has(src.provider);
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
      if (!item.src.supported && !item.isActive) continue;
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

  const [routeNotice, setRouteNotice] = useState('');
  const restoredUrlRef = useRef(false);
  const [urlRestored, setUrlRestored] = useState(false);

  useEffect(() => {
    if (restoredUrlRef.current || snapshots === null) return;
    restoredUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const selection = params.get('series');
    const ids = [...new Set((selection ?? '').split(',').filter(Boolean))];
    const requestedView = params.get('view');
    if (requestedView === 'chart' || requestedView === 'table') setViewMode(requestedView);
    if (selection === '') { setUrlRestored(true); return; }

    const sources = ids.map(id => dataSources.find(source => source.id === id) ?? getLocalSource(id))
      .filter((source): source is (typeof dataSources)[number] => Boolean(source));
    if (ids.length && sources.length !== ids.length) {
      setRouteNotice('Some series in this link are unavailable. You can reimport local files or choose another series.');
    }
    if (ids.length && !sources.length) { setUrlRestored(true); return; }
    const question = sources.length ? { question: sources.map(source => source.label).join(' × '), description: '', datasets: sources }
      : exampleQuestions[0]!;
    void runQuestion(question, { snapshot: !ids.length || params.get('mode') === 'snapshot',
      preferSnapshots: true }).finally(() => setUrlRestored(true));
  }, [snapshots, dataSources, exampleQuestions, runQuestion, setViewMode]);

  // Write the URL in the same commit that shows the change: a passive effect runs after paint, so a
  // reload right after the Table view appears could still read the old view.
  useLayoutEffect(() => {
    if (!urlRestored) return;
    const url = new URL(window.location.href);
    if (series.length > 0) {
      url.searchParams.set('series', series.map(entry => entry.id).join(','));
      url.searchParams.set('view', viewMode);
      if (series.every(entry => entry.source === 'demo')) url.searchParams.set('mode', 'snapshot');
      else url.searchParams.delete('mode');
    } else {
      url.searchParams.set('series', '');
      url.searchParams.delete('mode');
      url.searchParams.delete('view');
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [series, viewMode, urlRestored]);

  const surprise = () => {
    const candidates = exampleQuestions.filter(q => {
      const ids = getQuestionSources(q).map(source => source.id);
      return ids.every(id => snapshots?.has(id)) && !(ids.length === series.length && ids.every(id => loadedSeriesIds.has(id)));
    });
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    if (next) void runQuestion(next, { snapshot: true });
  };

  const dateRange = chartTimeDomain(series);

  const compareSearchResults = (event: Event) => {
    event.preventDefault();
    if (!searchOpen || !searchSources.length || searchSources.some(source => loadingIds.has(source.id))) return;
    const unavailable = searchSources.find(source => !snapshots?.has(source.id) && missingKeyProviders.has(source.provider));
    if (unavailable) {
      const opener = document.activeElement;
      if (opener instanceof HTMLElement) openKeys(opener, unavailable.provider);
      return;
    }
    setRouteNotice('');
    void runQuestion({ question: query, description: '', datasets: searchSources }, { preferSnapshots: true });
    setSearchOpen(false);
    setSearchText('');
  };

  const navigateClean = (hash: '' | '#rooms' | '#release') => (ev: Event) => {
    ev.preventDefault();
    navigateRoute(hash);
  };

  const handleCatalogClick = (src: (typeof dataSources)[number], opener: HTMLElement) => {
    setRouteNotice('');
    const isActive = series.some((s) => s.id === src.id);
    const hasSnap = Boolean(snapshots?.has(src.id));
    const needsKey = missingKeyProviders.has(src.provider);

    if (isActive) {
      removeSeries(src.id);
      return;
    }

    if (needsKey && !hasSnap) {
      openKeys(opener, src.provider);
      return;
    }

    trackProductEvent('catalog_source_selected', {
      series_id: src.id,
      provider: src.provider,
    });
    void exploreSource(src);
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
            <form onSubmit={compareSearchResults} className="d4-compare-bar__search" role="search"
              onKeyDown={event => {
                if (event.key !== 'Escape' || !searchOpen) return;
                event.stopPropagation();
                event.currentTarget.querySelector('input')?.focus();
                setSearchOpen(false);
              }}
            >
              <label className="d4-visually-hidden" for="dataset-search">Search or add a time series</label>
              <input
                id="dataset-search"
                className="d4-input"
                type="text"
                placeholder="Find a series, e.g. oil"
                value={searchText}
                onInput={event => { setSearchText(event.currentTarget.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                aria-controls={searchOpen && query ? 'd4-search-matches' : undefined}
              />
              {searchOpen && query && (
                <div id="d4-search-matches" className="d4-search-matches">
                  <span role="status" className="d4-text-muted">
                    {searchSources.length ? `${searchSources.length} ${searchSources.length === 1 ? 'match' : 'matches'}` :
                      'No matching series. Try a source name like oil, Bitcoin, or temperature.'}
                  </span>
                  {searchSources.map(source => (
                    <button
                      key={source.id}
                      type="button"
                      className="d4-btn d4-btn--sm d4-search-match"
                      onClick={event => handleCatalogClick(source, event.currentTarget)}
                      disabled={loadingIds.has(source.id)}
                      aria-pressed={loadedSeriesIds.has(source.id)}
                    >
                      {source.label}{snapshots?.has(source.id) ? ' · snapshot' :
                        missingKeyProviders.has(source.provider) ? ' · API key' : ' · live'}
                    </button>
                  ))}
                  {searchSources.length > 1 && (
                    <button type="submit" className="d4-btn d4-btn--sm d4-btn--primary"
                      disabled={searchSources.some(source => loadingIds.has(source.id))}>
                      Compare matches
                    </button>
                  )}
                </div>
              )}
            </form>

            <div className="d4-compare-bar__actions">
              <button
                type="button"
                className="d4-btn d4-btn--ghost"
                disabled={!snapshotAvailable}
                onClick={() => { setRouteNotice(''); surprise(); }}
              >
                Random
              </button>
              <button
                type="button"
                className="d4-btn d4-btn--ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
              >
                {importing ? 'Importing…' : 'Import CSV'}
              </button>
              <input
                ref={fileInputRef}
                hidden
                type="file"
                multiple
                accept=".csv,.parquet,.json"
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
              const available = sources.length > 0 && sources.every(source => snapshots?.has(source.id));
              const selected = sources.length === series.length && sources.every(source => loadedSeriesIds.has(source.id));
              const shortLabel = PRESET_SHORT_LABELS[q.question] ?? q.question;
              return (
                <button
                  key={q.question}
                  type="button"
                  className={`d4-btn d4-btn--sm d4-preset-pill${selected ? ' d4-preset-pill--active' : ''}`}
                  aria-pressed={selected}
                  aria-label={`${shortLabel}: ${q.question}`}
                  title={q.description}
                  disabled={!available || snapshots === null}
                  onClick={() => {
                    setRouteNotice('');
                    trackProductEvent('comparison_started', { mode: 'snapshot' });
                    void runQuestion(q, { snapshot: true });
                  }}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
        </section>

        <div className="d4-explorer-feedback" role="status">
          {status && <span className="d4-text-lime">{status}</span>}
          {importing && <span>Importing local data…</span>}
          {isLoadingAny && <span>Loading {dataSources.filter(source => loadingIds.has(source.id)).map(source => source.label).join(', ')}…</span>}
          {routeNotice && <span className="d4-text-warning">{routeNotice}</span>}
          {notices.map(notice => <span key={notice} className="d4-text-warning">{notice}</span>)}
          {(notices.length > 0 || routeNotice) && (
            <button type="button" className="d4-btn d4-btn--sm d4-btn--ghost" onClick={() => {
              clearNotices();
              setRouteNotice('');
            }}>
              Dismiss
            </button>
          )}
        </div>

        <section className="d4-card d4-explore-chart" aria-label="Comparison chart">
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
                      height={canvasWidth < 600 ? 220 : 380}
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
                        {s.source === 'demo' ? 'SNAPSHOT' : s.source === 'file' ? 'LOCAL FILE' : s.source.toUpperCase()}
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
              <h2>{!urlRestored || isLoadingAny ? 'Loading comparison…' : 'Choose a comparison above'}</h2>
              {!urlRestored || isLoadingAny ? null : (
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
                type="button"
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={event => openKeys(event.currentTarget)}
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
              const activeSeries = series.find(entry => entry.id === src.id);
              const isActive = Boolean(activeSeries);
              const isLoading = loadingIds.has(src.id);
              const hasSnap = Boolean(snapshots?.has(src.id));
              const needsKey = missingKeyProviders.has(src.provider);
              const isHighlighted = !isActive && (highlightedSourceIds.has(src.id) || searchMatchIds.has(src.id));
              return (
                <button
                  key={src.id}
                  type="button"
                  className={`d4-btn d4-btn--sm d4-catalog-item${isActive ? ' d4-catalog-item--active' : ''}${isHighlighted ? ' d4-catalog-item--highlight' : ''}${isLoading ? ' d4-chip--loading' : ''}${needsKey && !hasSnap && !isActive ? ' d4-catalog-item--keyed' : ''}`}
                  onClick={event => handleCatalogClick(src, event.currentTarget)}
                  aria-pressed={isActive}
                  aria-busy={isLoading}
                  disabled={!src.supported || isLoading}
                >
                  <span className="d4-catalog-item__title">{src.label}</span>
                  <span className="d4-catalog__meta">
                    {src.category ?? 'other'} · {src.provider}
                  </span>
                  {activeSeries ? (
                    <span className="d4-badge d4-badge--success">
                      ACTIVE · {activeSeries.source === 'demo' ? 'SNAPSHOT' : activeSeries.source === 'cache' ? 'LOCAL CACHE' :
                        activeSeries.source === 'p2p' ? 'PEER' : 'LIVE API'}
                    </span>
                  ) : hasSnap ? (
                    <span className="d4-badge d4-badge--neutral">SNAPSHOT</span>
                  ) : needsKey ? (
                    <span className="d4-badge d4-badge--warning">API KEY</span>
                  ) : (
                    <span className="d4-badge d4-badge--cyan">LIVE API</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <dialog
        ref={keyDialog}
        id="d4-system-panel"
        aria-labelledby="d4-system-title"
        className="d4-system-panel"
        onClose={() => {
          setKeysOpen(false);
          if (keyOpener.current?.isConnected) keyOpener.current.focus();
        }}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        {keysOpen && (
          <div style={{ flex: 1, overflow: 'auto', padding: 'var(--d4-space-8)' }}>
            <div className="d4-flex d4-items-center d4-justify-between" style={{ marginBottom: 'var(--d4-space-6)' }}>
              <h2 id="d4-system-title" style={{ color: 'var(--d4-text-primary)', fontSize: 'var(--d4-text-xl)', margin: 0 }}>
                Origin API keys
              </h2>
              <button
                type="button"
                className="d4-btn d4-btn--sm d4-btn--ghost"
                ref={keyClose}
                onClick={() => keyDialog.current?.close()}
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
      </dialog>
    </div>
  );
}
