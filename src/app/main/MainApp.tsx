import { useState, useCallback, useMemo, useEffect, useRef } from 'preact/hooks';
import { RotatingFour, LoadingFour } from '../../components/RotatingFour';
import { useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { ApiKeyManager } from './components/ApiKeyManager';
import { getApiKey, type ApiKeyProvider } from '../../lib/api-keys';
import { formatDate, formatValue } from './format';

const KEY_REQUIRED_PROVIDERS = new Set<string>(['noaa', 'epa', 'fred', 'bls']);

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
}) {
  const allSources = useMemo(() => getQuestionSources(question), [question, getQuestionSources]);
  const isCardLoading = allSources.some((s) => loadingIds.has(s.id));
  const isCardDone = allSources.length > 0 && allSources.every((s) => loadedSeriesIds.has(s.id));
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

    peerStatus,
    showPeerList,
    setShowPeerList,

    fetchLog,
    showFetchLog,
    setShowFetchLog,
    clearFetchLog,
    p2pAvailableIds,
    clearNotices,

    walletState,
    walletInfo,
    connectWallet,
    disconnectWallet,

    fetchSeries,
    runQuestion,
    runSearchQuery,
    searchDatasets,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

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
        highlightedSourceIds.has(src.id) ||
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
  }, [dataSources, series, loadingIds, highlightedSourceIds, previewSourceIds, searchMatchIds, showAllSources, missingKeyProviders]);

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
              <div className="d4-flex d4-items-center d4-gap-2" style={{ position: 'relative' }}>
                <button
                  className="d4-btn d4-btn--sm d4-btn--ghost"
                  onClick={() => peerStatus.networkPeerList.length > 0 && setShowPeerList(!showPeerList)}
                  title="Peers"
                  disabled={peerStatus.networkPeerList.length === 0}
                >
                  ☍ {peerStatus.meshPeers || peerStatus.networkPeers} peers
                </button>
                {showPeerList && peerStatus.networkPeerList.length > 0 && (
                  <div className="d4-main-popover">
                    <div style={{ padding: 'var(--d4-space-4) var(--d4-space-6)', borderBottom: '1px solid var(--d4-border-subtle)' }}>
                      <span className="d4-text-muted">Network Peers ({peerStatus.networkPeerList.length})</span>
                    </div>
                    {peerStatus.networkPeerList.map((peer) => (
                      <div key={peer} style={{ padding: 'var(--d4-space-4) var(--d4-space-6)' }}>
                        <span className="d4-td--peer">{peer.length > 16 ? `${peer.slice(0, 8)}...${peer.slice(-4)}` : peer}</span>
                        {peer === peerStatus.peerId && <span className="d4-text-muted" style={{ marginLeft: '8px' }}>(you)</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <a className="d4-btn d4-btn--sm d4-btn--ghost" href="/dash/">
                ☙ Monitor
              </a>

              <div style={{ position: 'relative' }}>
                <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={() => setShowFetchLog(!showFetchLog)}>
                  ☙ Log {fetchLog.length > 0 ? `(${fetchLog.length})` : ''}
                </button>
                {showFetchLog && (
                  <div className="d4-main-popover">
                    <div className="d4-flex d4-items-center d4-justify-between" style={{ padding: 'var(--d4-space-4) var(--d4-space-6)', borderBottom: '1px solid var(--d4-border-subtle)' }}>
                      <span className="d4-text-muted">Fetch Activity Log</span>
                      {p2pAvailableIds.size > 0 && (
                        <span className="d4-badge d4-badge--success">
                          ☍ P2P READY ({p2pAvailableIds.size})
                        </span>
                      )}
                      {fetchLog.length > 0 && (
                        <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={clearFetchLog}>
                          ☈ Clear
                        </button>
                      )}
                    </div>
                    {fetchLog.length === 0 ? (
                      <div className="d4-text-muted" style={{ padding: 'var(--d4-space-8)', textAlign: 'center' }}>
                        No fetches yet
                      </div>
                    ) : (
                      fetchLog.map((entry) => (
                        <div key={entry.id} style={{ padding: 'var(--d4-space-4) var(--d4-space-6)', borderBottom: '1px solid var(--d4-border-subtle)' }}>
                          <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-2)' }}>
                            <span style={{ color: 'var(--d4-text-primary)', fontWeight: 600 }}>{entry.label}</span>
                            <span
                              className={`d4-badge ${
                                entry.source === 'p2p'
                                  ? 'd4-badge--success'
                                  : entry.source === 'api'
                                    ? 'd4-badge--cyan'
                                    : entry.source === 'demo'
                                      ? 'd4-badge--warning'
                                      : 'd4-badge--neutral'
                              }`}
                            >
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

            <div>
              {walletState === 'connected' && walletInfo ? (
                <div className="d4-flex d4-items-center d4-gap-4">
                  <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
                    ⚿ {walletInfo.address.slice(0, 6)}...{walletInfo.address.slice(-4)} ({walletInfo.chainName})
                  </span>
                  <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={disconnectWallet}>
                    Disconnect
                  </button>
                </div>
              ) : (
                <button className="d4-btn d4-btn--sm d4-btn--primary" onClick={connectWallet} disabled={walletState === 'connecting'}>
                  {walletState === 'connecting' ? 'Connecting...' : 'Connect Wallet'}
                </button>
              )}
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
                onClick={() => scrollToCard(Math.max(0, carouselIndex - 1))}
                disabled={carouselIndex === 0}
                aria-label="Previous query"
              >◂</button>
              <button
                className="d4-btn d4-btn--sm d4-btn--ghost"
                onClick={() => scrollToCard(Math.min(sortedQuestions.length - 1, carouselIndex + 1))}
                disabled={carouselIndex === sortedQuestions.length - 1}
                aria-label="Next query"
              >▸</button>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} style={{ marginBottom: 'var(--d4-space-6)' }}>
            <input
              className="d4-input"
              type="text"
              placeholder="oil vs inflation, bitcoin vs developer activity..."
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
            {sortedQuestions.map((q) => (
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
                onClick={() => scrollToCard(i)}
              />
            ))}
          </div>

          <div
            className="d4-section-title"
            style={{ marginTop: 'var(--d4-space-10)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', userSelect: 'none' }}
            onClick={() => setShowAllSources((v) => !v)}
          >
            <span>
              <span className="d4-text-lime">$</span> sources --add
              {collapsedCount > 0 && (
                <span className="d4-badge d4-badge--neutral" style={{ marginLeft: 'var(--d4-space-4)' }}>
                  +{collapsedCount} more
                </span>
              )}
            </span>
            <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>
              {showAllSources ? '▲ collapse' : '▼ show all'}
            </span>
          </div>

          <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-4)' }}>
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
                needsKey ? 'No API key — will use demo data. Add key in $ keys --configure.' : null,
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

              <div className="d4-text-muted" style={{ marginTop: 'var(--d4-space-6)', minHeight: '18px' }}>
                {hoverData ? `☛ ${hoverData.date}` : ''}
              </div>

              <div ref={canvasContainerRef} style={{ marginTop: 'var(--d4-space-8)', width: '100%' }}>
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
        <span style={{ margin: '0 12px', color: 'var(--d4-border-default)' }}>|</span>
        See <a href="/dash/" className="d4-text-cyan">network monitor</a>.
      </div>
    </div>
  );
}
