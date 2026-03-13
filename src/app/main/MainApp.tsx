import { useState, useCallback, useMemo, useEffect, useRef } from 'preact/hooks';
import { RotatingFour, LoadingFour } from '../../components/RotatingFour';
import { useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { ApiKeyManager } from './components/ApiKeyManager';
import { NetworkPanel } from '../../dash/NetworkPanel';
import { getApiKey, type ApiKeyProvider } from '../../lib/api-keys';
import { formatDate, formatValue } from './format';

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
const FREE_DEMO_COUNT = 4;

function QuestionCard({
  question,
  getQuestionSources,
  runQuestion,
  previewQuestionSources,
  clearPreviewQuestionSources,
  isAnyLoading,
  loadingIds,
  loadedSeriesIds,
  missingKeyProviders,
  isDemoActive,
}: {
  question: ExampleQuestion;
  getQuestionSources: (q: ExampleQuestion) => { id: string; label: string; provider: string }[];
  runQuestion: (q: ExampleQuestion) => void;
  previewQuestionSources: (q: ExampleQuestion) => void;
  clearPreviewQuestionSources: () => void;
  isAnyLoading: boolean;
  loadingIds: Set<string>;
  loadedSeriesIds: Set<string>;
  missingKeyProviders: Set<string>;
  isDemoActive?: boolean;
}) {
  const allSources = useMemo(() => getQuestionSources(question), [question, getQuestionSources]);
  const isCardLoading = allSources.some((s) => loadingIds.has(s.id));
  const isCardDone = isDemoActive || (allSources.length > 0 && allSources.every((s) => loadedSeriesIds.has(s.id)));
  const isDisabled = isAnyLoading && !isCardLoading;

  return (
    <div
      className="d4-card d4-card--interactive"
      onClick={() => !isDisabled && !isCardLoading && runQuestion(question)}
      onMouseEnter={() => previewQuestionSources(question)}
      onMouseLeave={() => clearPreviewQuestionSources()}
      style={{
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        cursor: isCardLoading ? 'wait' : isDisabled ? 'not-allowed' : 'pointer',
        opacity: isDisabled ? 0.45 : 1,
        borderColor: isCardDone ? 'var(--d4-color-lime)' : undefined,
        transition: 'opacity 0.2s, border-color 0.2s',
      }}
    >
      <div style={{ color: 'var(--d4-text-primary)', fontWeight: 600, marginBottom: 'var(--d4-space-2)' }}>{question.question}</div>
      <div className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginBottom: 'var(--d4-space-6)' }}>{question.description}</div>
      <div style={{ display: 'flex', gap: 'var(--d4-space-3)', flexWrap: 'wrap', marginTop: 'auto' }}>
        {allSources.map((s) => {
          const isLoading = loadingIds.has(s.id);
          const isDone = loadedSeriesIds.has(s.id);
          const needsKey = KEY_REQUIRED_PROVIDERS.has(s.provider) && missingKeyProviders.has(s.provider);
          return (
            <span
              key={s.id}
              className={`d4-badge ${isDone ? 'd4-badge--success' : isLoading ? 'd4-badge--warning' : 'd4-badge--neutral'}`}
              style={{ opacity: needsKey && !isDone && !isLoading ? 0.5 : 1 }}
              title={needsKey ? `Requires ${s.provider.toUpperCase()} API key — will use demo data` : undefined}
            >
              {isLoading ? '↻' : isDone ? '✓' : '○'} {s.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function MainApp() {
  const {
    dataSources,
    exampleQuestions,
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
    demoCycleTick,
    isDemo,

    peerStatus,

    fetchLog,
    clearFetchLog,
    p2pAvailableIds,
    clearNotices,


    fetchSeries,
    runQuestion,
    runSearchQuery,
    searchDatasets,
    stopDemo,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

  // Slide-out panel: null = closed, 'network' = monitor, 'log' = fetch log
  const [panelView, setPanelView] = useState<'network' | 'log' | null>(null);

  // Sources list: hide key-required sources by default
  const [showAllSources, setShowAllSources] = useState(false);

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
      const isPriority =
        isActive ||
        loadingIds.has(src.id) ||
        (!isDemo && highlightedSourceIds.has(src.id)) ||
        previewSourceIds.has(src.id) ||
        searchMatchIds.has(src.id);
      if (isPriority) {
        priority.push(src);
      } else if (!showAllSources) {
        collapsed++;
      } else {
        // showAllSources: include everything except unsupported/key-gated
        const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
        if (needsKey || !src.supported) collapsed++;
        else priority.push(src);
      }
    }
    return { prioritySources: priority, collapsedCount: collapsed };
  }, [dataSources, series, loadingIds, highlightedSourceIds, previewSourceIds, searchMatchIds, showAllSources, missingKeyProviders, isDemo]);

  // Sort questions: fully-available first, key-gated last (re-sorts when keys are added)
  const sortedQuestions = useMemo(() => {
    return [...exampleQuestions].sort((a, b) => {
      const aMissing = a.datasets.filter(d => KEY_REQUIRED_PROVIDERS.has(d.provider) && missingKeyProviders.has(d.provider)).length;
      const bMissing = b.datasets.filter(d => KEY_REQUIRED_PROVIDERS.has(d.provider) && missingKeyProviders.has(d.provider)).length;
      return aMissing - bMissing;
    });
  }, [exampleQuestions, missingKeyProviders]);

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

  // Free-text search — live debounced handlers
  const handleSearchInput = useCallback((value: string) => {
    if (isDemo) stopDemo();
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
  }, [searchDatasets, isDemo, stopDemo]);

  const handleSearchSubmit = useCallback((e: Event) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q || isLoadingAny) return;
    runSearchQuery(q);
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

  // Sync carousel to demo cycle.
  // demoCycleTick is monotonically increasing (1, 2, 3, ...). 0 = no tick yet.
  // The question shown is (tick - 1) % 4 (same formula the controller uses).
  useEffect(() => {
    if (!isDemo || demoCycleTick === 0) return;
    const showing = (demoCycleTick - 1) % FREE_DEMO_COUNT;
    scrollToCard(showing);
  }, [demoCycleTick, isDemo, scrollToCard]);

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
      onDrop={onDrop as any}
      style={{
        border: isDragOver ? '3px dashed var(--d4-text-primary)' : 'none',
        transition: 'border 0.2s',
      }}
    >
      <div className="d4-container" style={{ paddingBottom: '80px' }}>
        <header className="d4-flex d4-items-center d4-justify-between d4-gap-8" style={{ flexWrap: 'wrap' }}>
          <div className="d4-flex d4-items-center d4-gap-6" style={{ flexWrap: 'wrap' }}>
            <h1
              className="d4-title"
              onClick={handleLogoClick}
              style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '2px' }}
              title="Click 4 times within 4 seconds"
            >
              D<RotatingFour size={1} animKey={fourAnimKey} />DA
            </h1>

            <div className="d4-text-dim d4-mono" style={{ display: 'flex', alignItems: 'center', minWidth: '300px' }}>
              <span className="d4-text-lime" style={{ marginRight: '6px' }}>$</span>
              <span className={taglineVisible ? '' : 'd4-main-glitch-out'}>{displayedText}</span>
              <span className="d4-main-cursor" />
            </div>
          </div>

          <div className="d4-flex d4-items-center d4-gap-6" style={{ flexWrap: 'wrap' }}>
            <div className="d4-flex d4-items-center d4-gap-4">
              <button
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => setPanelView(v => v === 'network' ? null : 'network')}
                style={{ borderColor: panelView === 'network' ? 'var(--d4-color-lime)' : undefined }}
              >
                ☍ Network{(peerStatus.meshPeers || peerStatus.networkPeers) > 0
                  ? ` · ${peerStatus.meshPeers || peerStatus.networkPeers} peer${(peerStatus.meshPeers || peerStatus.networkPeers) === 1 ? '' : 's'}`
                  : ''}
              </button>

              <button
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => setPanelView(v => v === 'log' ? null : 'log')}
                style={{ borderColor: panelView === 'log' ? 'var(--d4-color-lime)' : undefined }}
              >
                ☷ Log{fetchLog.length > 0 ? ` (${fetchLog.length})` : ''}
              </button>
            </div>

          </div>
        </header>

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

        <div className="d4-card" style={{ marginTop: 'var(--d4-space-10)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--d4-space-6)' }}>
            <div className="d4-section-title" style={{ margin: 0 }}>
              <span className="d4-text-lime">$</span> query --correlate
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--d4-space-3)' }}>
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

          <form onSubmit={handleSearchSubmit} style={{ marginBottom: 'var(--d4-space-6)' }}>
            <input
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
                      onClick={() => fetchSeries(s)}
                      disabled={isLoadingAny || !s.supported}
                      style={{
                        borderColor: 'var(--d4-color-lime)',
                        background: 'var(--d4-color-lime-glow)',
                        boxShadow: '0 0 0 1px var(--d4-color-lime), 0 0 8px rgba(218, 249, 2, 0.15)',
                      }}
                    >
                      {s.label}
                    </button>
                  ))}
                <button
                  type="submit"
                  className="d4-btn d4-btn--sm d4-btn--primary"
                  disabled={isLoadingAny}
                >
                  Fetch all
                </button>
              </div>
            )}
          </form>

          <div
            ref={carouselTrackRef}
            className="d4-carousel__track"
            onScroll={handleCarouselScroll}
          >
            {sortedQuestions.map((q, i) => (
              <div key={q.question} className="d4-carousel__item">
                <QuestionCard
                  question={q}
                  getQuestionSources={getQuestionSources}
                  runQuestion={(question) => runQuestion(question)}
                  previewQuestionSources={previewQuestionSources}
                  clearPreviewQuestionSources={clearPreviewQuestionSources}
                  isAnyLoading={isLoadingAny}
                  loadingIds={loadingIds}
                  loadedSeriesIds={loadedSeriesIds}
                  missingKeyProviders={missingKeyProviders}
                  isDemoActive={isDemo && demoCycleTick > 0 && i === (demoCycleTick - 1) % FREE_DEMO_COUNT}
                />
              </div>
            ))}
          </div>

          <div className="d4-carousel__dots" role="tablist" aria-label="Query cards">
            {sortedQuestions.map((_, i) => (
              <button
                key={i}
                role="tab"
                aria-selected={i === carouselIndex}
                aria-label={`Card ${i + 1}`}
                className={`d4-carousel__dot${i === carouselIndex ? ' d4-carousel__dot--active' : ''}`}
                onClick={() => { stopDemo(); scrollToCard(i); }}
              />
            ))}
          </div>

          <div
            className="d4-section-title"
            style={{ marginTop: 'var(--d4-space-10)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: collapsedCount > 0 ? 'pointer' : 'default', userSelect: 'none' }}
            onClick={() => collapsedCount > 0 && setShowAllSources((v) => !v)}
          >
            <span>
              <span className="d4-text-lime">$</span> sources --add
            </span>
            {collapsedCount > 0 && (
              <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
                {showAllSources ? '▲ collapse' : '▼ show all'}
              </span>
            )}
          </div>

          <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-4)', minHeight: '2rem' }}>
            {prioritySources.map((src) => {
              const isActive = series.some((s) => s.id === src.id);
              const isLoading = loadingIds.has(src.id);
              const activeSeries = series.find((s) => s.id === src.id) ?? null;
              const isP2PReady = !activeSeries && p2pAvailableIds.has(src.id);
              const isHighlighted = !activeSeries && highlightedSourceIds.has(src.id);
              const isPreview = !activeSeries && previewSourceIds.has(src.id);
              const isSearchMatch = !activeSeries && searchMatchIds.has(src.id);
              const needsKey = KEY_REQUIRED_PROVIDERS.has(src.provider) && missingKeyProviders.has(src.provider);
              const disabled = !src.supported || isLoading || needsKey;
              const titleParts = [
                !src.supported ? 'Not supported in client' : null,
                needsKey ? 'Requires API key — add in $ keys --configure' : null,
                ...(src.limitations ?? []),
              ].filter(Boolean);
              return (
                <button
                  key={src.id}
                  className={`d4-btn d4-btn--sm ${isLoading ? 'd4-chip--loading' : ''}`}
                  onClick={() => {
                    if (disabled) return;
                    if (isActive) setSeries((prev) => prev.filter((s) => s.id !== src.id));
                    else fetchSeries(src);
                  }}
                  disabled={disabled}
                  title={titleParts.join(' | ')}
                  style={{
                    borderColor: isActive ? 'var(--d4-color-success)' : undefined,
                    color: isActive ? 'var(--d4-color-success)' : needsKey && !isActive ? 'var(--d4-text-dim)' : undefined,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 'var(--d4-space-3)',
                    opacity: needsKey && !isActive ? 0.45 : undefined,
                    boxShadow: (isPreview || isSearchMatch) ? '0 0 0 1px var(--d4-color-lime), 0 0 10px rgba(218, 249, 2, 0.15)' : undefined,
                    background: (isPreview || isSearchMatch) ? 'var(--d4-color-lime-glow)' : isHighlighted ? 'rgba(218, 249, 2, 0.08)' : undefined,
                    borderWidth: (isPreview || isSearchMatch) ? '1px' : undefined,
                  }}
                >
                  <span>
                    {src.supported ? '' : '☡ '}
                    {src.label}
                  </span>
                  {activeSeries && (
                    <span className={getSourceBadgeClass(activeSeries.source)}>
                      {activeSeries.source.toUpperCase()}
                    </span>
                  )}
                  {needsKey && !activeSeries && (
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

          <ApiKeyManager onKeysChange={() => setKeyVersion((v) => v + 1)} />
        </div>

        <div className="d4-card" style={{ marginTop: 'var(--d4-space-10)' }}>
          {/* Always-mounted width probe — ResizeObserver must attach at mount, not after series load */}
          <div ref={canvasContainerRef} style={{ width: '100%' }} />
          {series.length > 0 ? (
            <>
              <div className="d4-flex d4-justify-between" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-6)' }}>
                <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-4)' }}>
                  {series.map((s) => (
                    <div key={s.id} className="d4-card d4-card--elevated" style={{ padding: 'var(--d4-space-6)', minWidth: '220px', borderLeft: `3px solid ${s.color}`, opacity: emphasizedIds && emphasizedIds.size > 0 && !emphasizedIds.has(s.id) ? 0.3 : 1, transition: 'opacity 0.15s' }}>
                      <div className="d4-flex d4-justify-between d4-items-center">
                        <span style={{ color: s.color, fontWeight: 700 }}>{s.label}</span>
                        <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={() => setSeries((prev) => prev.filter((x) => x.id !== s.id))} title="Remove">
                          ✗
                        </button>
                      </div>
                      <div className="d4-flex d4-items-center d4-justify-between" style={{ marginTop: 'var(--d4-space-2)' }}>
                        <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
                          {s.pointCount.toLocaleString()} pts
                          {s.source === 'p2p' && s.peerId ? ` | peer ${s.peerId.slice(0, 8)}` : ''}
                        </span>
                        <span className={getSourceBadgeClass(s.source)}>
                          {s.source.toUpperCase()}
                        </span>
                      </div>
                      <div className="d4-text-muted" style={{ marginTop: 'var(--d4-space-2)', fontSize: 'var(--d4-text-sm)' }}>
                        <span className={s.license.shareable ? 'd4-text-success' : 'd4-text-warning'}>
                          {s.license.shareable ? '✓ Shareable' : '⚿ Local'}
                        </span>
                        {s.license.url ? (
                          <a style={{ marginLeft: '10px' }} href={s.license.url} target="_blank" rel="noopener">
                            {s.license.type.replace('_', ' ').toUpperCase()}
                          </a>
                        ) : (
                          <span style={{ marginLeft: '10px' }}>{s.license.type.replace('_', ' ').toUpperCase()}</span>
                        )}
                      </div>
                      {s.note && (
                        <div className="d4-text-warning" style={{ marginTop: 'var(--d4-space-2)', fontSize: 'var(--d4-text-sm)' }}>
                          {s.note}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="d4-btn-group d4-btn-group--compact" style={{ alignSelf: 'flex-start' }}>
                  <button
                    className={`d4-btn d4-btn--sm ${viewMode === 'chart' ? 'd4-btn--primary' : ''}`}
                    onClick={() => setViewMode('chart')}
                  >
                    Chart
                  </button>
                  <button
                    className={`d4-btn d4-btn--sm ${viewMode === 'table' ? 'd4-btn--primary' : ''}`}
                    onClick={() => setViewMode('table')}
                  >
                    Table
                  </button>
                </div>
              </div>

              <div className="d4-text-muted" style={{ marginTop: 'var(--d4-space-6)', height: '1.5em', lineHeight: '1.5em' }}>
                {hoverData ? `☛ ${hoverData.date}` : '\u00A0'}
              </div>

              <div style={{ marginTop: 'var(--d4-space-8)', width: '100%' }}>
                {viewMode === 'chart' ? (
                  <>
                    <MultiSeriesCanvas width={canvasWidth} height={400} series={series} onHover={setHoverData} transition={transition} emphasizedIds={emphasizedIds} />
                    {series[0] && (
                      <div className="d4-flex d4-justify-between d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginTop: 'var(--d4-space-4)', padding: '0 2px' }}>
                        <span>{formatDate(series[0].timestamps[0]!)}</span>
                        <span>{formatDate(series[0].timestamps[Math.floor(series[0].timestamps.length / 2)]!)}</span>
                        <span>{formatDate(series[0].timestamps[series[0].timestamps.length - 1]!)}</span>
                      </div>
                    )}
                    {series[0] && (
                      <div className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginTop: 'var(--d4-space-4)' }}>
                        {(() => {
                          const vals = Array.from(series[0].values);
                          const min = Math.min(...vals);
                          const max = Math.max(...vals);
                          return <span>Range: {formatValue(min)} to {formatValue(max)}</span>;
                        })()}
                      </div>
                    )}
                  </>
                ) : (
                  <SeriesTable series={series} />
                )}
              </div>

              {/* Correlation Panel - shows when 2+ series loaded */}
              {series.length >= 2 && (
                <div style={{ marginTop: 'var(--d4-space-10)' }}>
                  <CorrelationPanel
                    series={series}
                    onSelectPair={(a, b) => {
                      console.log('[Correlation] Selected pair:', a, b);
                    }}
                    onHoverPair={(a, b) => setEmphasizedIds(a && b ? new Set([a, b]) : null)}
                  />
                </div>
              )}
            </>
          ) : isLoadingAny && currentQuery ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--d4-space-8)', padding: 'var(--d4-space-12)' }}>
              <LoadingFour label={`Fetching ${currentQuery}...`} size={2} />
            </div>
          ) : (
            <LoadingFour label="Click a query above to fetch data" size={2} />
          )}
        </div>
      </div>

      <div className="d4-main-sticky-bottom">
        Drag-and-drop a <code className="d4-text-cyan">.csv</code> / <code className="d4-text-cyan">.parquet</code> file to ingest locally.
        <span style={{ margin: '0 12px', color: 'var(--d4-border-default)' }}>|</span>
        Check <a href="/bench/" className="d4-text-success">benchmarks</a>
      </div>

      {/* Slide-out panel (Network / Log) */}
      {panelView && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setPanelView(null)}
        />
      )}
      <div
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 'min(520px, 90vw)',
          zIndex: 901,
          background: 'var(--d4-bg-surface, #0f0f0f)',
          borderLeft: '1px solid var(--d4-border-subtle)',
          boxShadow: panelView ? '-4px 0 24px rgba(0,0,0,0.3)' : 'none',
          transform: panelView ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.25s ease',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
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
            <NetworkPanel />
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
