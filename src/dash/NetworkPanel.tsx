/**
 * NetworkPanel — Embeddable network monitor panel.
 *
 * Extracted from the standalone dashboard so it can be rendered
 * inside the main app's slide-out drawer without page navigation.
 * Assumes the network is already bootstrapped by the main app.
 */

import { useState, useEffect, useCallback, useMemo } from 'preact/hooks';
import { NetworkOverview } from './components/NetworkOverview';
import { PeerList } from './components/PeerList';
import { PeerDetail } from './components/PeerDetail';
import { TransferHistory } from './components/TransferHistory';
import { ContentMap } from './components/ContentMap';
import { ReceiptManager } from './components/ReceiptManager';
import { StatsChart } from './components/StatsChart';
import { StorageManager } from './components/StorageManager';
import { PeerActivityTimeline } from './components/PeerActivityTimeline';
import { useNetworkStats } from './hooks/useNetworkStats';
import { DatabaseService } from '../lib/db';
import type { PeerInfo } from '../network/types';

type Tab = 'peers' | 'activity' | 'transfers' | 'content' | 'receipts' | 'charts' | 'storage';

const STATUS_DOT: Record<string, string> = {
  connected: 'd4-status-dot d4-status-dot--connected',
  connecting: 'd4-status-dot d4-status-dot--connecting',
  error: 'd4-status-dot d4-status-dot--error',
};

export function NetworkPanel({ showTitle = true }: { showTitle?: boolean } = {}) {
  const [activeTab, setActiveTab] = useState<Tab>('peers');
  const [selectedPeer, setSelectedPeer] = useState<PeerInfo | null>(null);
  const [dbReady, setDbReady] = useState(false);

  const { stats, isLoading, error } = useNetworkStats(2000);
  const db = useMemo(() => new DatabaseService(), []);

  useEffect(() => {
    let alive = true;
    db.init().then(() => { if (alive) setDbReady(true); }).catch(() => {});
    return () => { alive = false; void db.close().catch(error => console.error('[NetworkPanel] Database close failed', error)); };
  }, [db]);

  const refreshKey = stats?.timestamp ?? 0;

  const handleExport = useCallback(() => {
    if (!stats) return;
    const blob = new Blob([JSON.stringify({ timestamp: Date.now(), stats }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `d4da-network-stats-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [stats]);

  const peerCount = stats?.mesh?.directPeers ?? 0;
  const statusText = !stats ? 'Loading...'
    : (stats.state === 'connected' || peerCount > 0) ? `Connected (${peerCount} peer${peerCount !== 1 ? 's' : ''})`
    : stats.state === 'connecting' ? 'Connecting...'
    : stats.state === 'error' ? 'Error'
    : 'Disconnected';

  const tabs: { id: Tab; label: string }[] = [
    { id: 'peers', label: 'Peers' },
    { id: 'activity', label: 'Activity' },
    { id: 'transfers', label: 'Transfers' },
    { id: 'content', label: 'Content' },
    { id: 'receipts', label: 'Receipts' },
    { id: 'charts', label: 'Charts' },
    { id: 'storage', label: 'Storage' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div className="d4-flex d4-items-center d4-justify-between" style={{ padding: 'var(--d4-space-6) var(--d4-space-8)', borderBottom: '1px solid var(--d4-border-subtle)', flexShrink: 0 }}>
        <div className="d4-flex d4-items-center d4-gap-4">
          {showTitle && <span style={{ fontWeight: 700, color: 'var(--d4-text-primary)' }}>Network Monitor</span>}
          <div className="d4-flex d4-items-center d4-gap-2">
            <div className={STATUS_DOT[stats?.state ?? ''] ?? 'd4-status-dot d4-status-dot--disconnected'} />
            <span className="d4-text-muted" style={{ fontSize: 'var(--d4-text-sm)' }}>{statusText}</span>
          </div>
        </div>
        <button className="d4-btn d4-btn--sm d4-btn--ghost" onClick={handleExport} title="Export stats">Export</button>
      </div>

      {/* Overview cards */}
      <div style={{ padding: 'var(--d4-space-6) var(--d4-space-8)', borderBottom: '1px solid var(--d4-border-subtle)', flexShrink: 0 }}>
        <NetworkOverview stats={stats} isLoading={isLoading} />
      </div>

      {/* Tabs */}
      <div className="d4-tabs" style={{ padding: '0 var(--d4-space-8)', flexShrink: 0 }}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`d4-tab ${activeTab === tab.id ? 'd4-tab--active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
            style={{ fontSize: 'var(--d4-text-sm)' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ flex: 1, overflow: 'auto', padding: 'var(--d4-space-6) var(--d4-space-8)' }}>
        {error && (
          <div className="d4-text-error" style={{ marginBottom: 'var(--d4-space-8)' }}>Error: {error.message}</div>
        )}

        {activeTab === 'peers' && <PeerList stats={stats} onSelectPeer={setSelectedPeer} refreshKey={refreshKey} />}
        {activeTab === 'activity' && <PeerActivityTimeline refreshKey={refreshKey} />}
        {activeTab === 'transfers' && <TransferHistory refreshKey={refreshKey} />}
        {activeTab === 'content' && <ContentMap stats={stats} refreshKey={refreshKey} />}
        {activeTab === 'receipts' && <ReceiptManager refreshKey={refreshKey} />}
        {activeTab === 'charts' && <StatsChart refreshKey={refreshKey} db={dbReady ? db : undefined} />}
        {activeTab === 'storage' && <StorageManager refreshKey={refreshKey} />}
      </div>

      {selectedPeer && <PeerDetail peer={selectedPeer} onClose={() => setSelectedPeer(null)} />}
    </div>
  );
}
