import { useState, useCallback, useMemo } from 'preact/hooks';
import { RotatingFour, LoadingFour } from '../../components/RotatingFour';
import { useMainController } from './controller';
import { MultiSeriesCanvas } from './components/MultiSeriesCanvas';
import { SeriesTable } from './components/SeriesTable';
import { CorrelationPanel } from './components/CorrelationPanel';
import { formatDate, formatValue } from './format';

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
  disabled,
}: {
  question: ExampleQuestion;
  getQuestionSources: (q: ExampleQuestion) => { id: string; label: string }[];
  runQuestion: (q: ExampleQuestion, selectedIds?: Set<string>) => void;
  previewQuestionSources: (q: ExampleQuestion) => void;
  clearPreviewQuestionSources: () => void;
  disabled: boolean;
}) {
  const allSources = useMemo(() => getQuestionSources(question), [question, getQuestionSources]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(allSources.map((s) => s.id)));

  const toggleSource = useCallback((id: string, e: Event) => {
    e.stopPropagation();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  return (
    <div
      className="d4-card d4-card--interactive"
      onMouseEnter={() => previewQuestionSources(question)}
      onMouseLeave={() => clearPreviewQuestionSources()}
      style={{ textAlign: 'left', display: 'flex', flexDirection: 'column' }}
    >
      <div style={{ color: 'var(--d4-text-primary)', fontWeight: 600, marginBottom: 'var(--d4-space-2)' }}>{question.question}</div>
      <div className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginBottom: 'var(--d4-space-4)' }}>{question.description}</div>
      <div className="d4-flex d4-items-center" style={{ gap: 'var(--d4-space-3)', flexWrap: 'wrap', marginBottom: 'var(--d4-space-4)' }}>
        {allSources.map((s) => {
          const isOn = selected.has(s.id);
          return (
            <button
              key={s.id}
              onClick={(e: Event) => toggleSource(s.id, e)}
              className={`d4-badge ${isOn ? 'd4-badge--success' : 'd4-badge--neutral'}`}
              style={{
                cursor: 'pointer',
                border: 'none',
                opacity: isOn ? 1 : 0.5,
                transition: 'opacity 0.15s',
              }}
              title={isOn ? 'Click to exclude' : 'Click to include'}
            >
              {isOn ? '●' : '○'} {s.label}
            </button>
          );
        })}
      </div>
      <button
        className="d4-btn d4-btn--sm d4-btn--primary"
        onClick={() => runQuestion(question, selected)}
        disabled={disabled || selected.size === 0}
        style={{ alignSelf: 'flex-start', marginTop: 'auto' }}
      >
        Fetch {selected.size} source{selected.size !== 1 ? 's' : ''}
      </button>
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

    walletState,
    walletInfo,
    connectWallet,
    disconnectWallet,

    fetchSeries,
    runQuestion,
  } = useMainController();

  const isLoadingAny = loadingIds.size > 0;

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
            <div className="d4-section-title">Notices</div>
            <ul style={{ listStyle: 'none' }}>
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
          <div className="d4-section-title">
            <span className="d4-text-lime">$</span> query --correlate
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--d4-space-6)' }}>
            {exampleQuestions.map((q) => (
              <QuestionCard
                key={q.question}
                question={q}
                getQuestionSources={getQuestionSources}
                runQuestion={runQuestion}
                previewQuestionSources={previewQuestionSources}
                clearPreviewQuestionSources={clearPreviewQuestionSources}
                disabled={isLoadingAny}
              />
            ))}
          </div>

          <div className="d4-section-title" style={{ marginTop: 'var(--d4-space-10)' }}>
            <span className="d4-text-lime">$</span> sources --add
          </div>

          <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-4)' }}>
            {dataSources.map((src) => {
              const isActive = series.some((s) => s.id === src.id);
              const isLoading = loadingIds.has(src.id);
              const activeSeries = series.find((s) => s.id === src.id) ?? null;
              const isP2PReady = !activeSeries && p2pAvailableIds.has(src.id);
              const isHighlighted = !activeSeries && highlightedSourceIds.has(src.id);
              const isPreview = !activeSeries && previewSourceIds.has(src.id);
              const disabled = !src.supported || isLoading;
              const titleParts = [
                !src.supported ? 'Not supported in client' : null,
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
                    color: isActive ? 'var(--d4-color-success)' : undefined,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 'var(--d4-space-3)',
                    boxShadow: isPreview ? '0 0 0 1px var(--d4-color-lime), 0 0 10px rgba(218, 249, 2, 0.15)' : undefined,
                    background: isPreview ? 'var(--d4-color-lime-glow)' : isHighlighted ? 'rgba(218, 249, 2, 0.08)' : undefined,
                    borderWidth: isPreview ? '1px' : undefined,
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
                  {isP2PReady && (
                    <span className="d4-badge d4-badge--success" title="Available from peers">
                      ☍ P2P
                    </span>
                  )}
                  {isPreview && (
                    <span className="d4-badge d4-badge--lime" title="Recommended for this query">
                      ☛ REC
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="d4-card" style={{ marginTop: 'var(--d4-space-10)' }}>
          {series.length > 0 ? (
            <>
              <div className="d4-flex d4-justify-between" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-6)' }}>
                <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-4)' }}>
                  {series.map((s) => (
                    <div key={s.id} className="d4-card d4-card--elevated" style={{ padding: 'var(--d4-space-6)', minWidth: '220px', borderLeft: `3px solid ${s.color}` }}>
                      <div className="d4-flex d4-justify-between d4-items-center">
                        <span style={{ color: s.color, fontWeight: 700 }}>{s.label}</span>
                        <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={() => setSeries((prev) => prev.filter((x) => x.id !== s.id))} title="Remove">
                          ✄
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

              <div style={{ marginTop: 'var(--d4-space-8)' }}>
                {viewMode === 'chart' ? (
                  <>
                    <MultiSeriesCanvas width={1060} height={400} series={series} onHover={setHoverData} transition={transition} />
                    {series[0] && (
                      <div className="d4-flex d4-justify-between d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)', marginTop: 'var(--d4-space-4)' }}>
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
                      // Highlight the selected pair in the chart
                      console.log('[Correlation] Selected pair:', a, b);
                    }}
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
