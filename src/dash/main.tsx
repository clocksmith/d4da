/**
 * D4DA Network Monitor - Main Entry Point
 *
 * A comprehensive dashboard for monitoring P2P network stats including:
 * - Real-time peer connections and mesh status
 * - DHT routing table and content distribution
 * - Transfer history and receipts
 * - Historical stats as time-series data sources
 */

import { render } from 'preact';
import { useState, useEffect, useCallback, useMemo } from 'preact/hooks';
import { NetworkOverview } from './components/NetworkOverview';
import { PeerList } from './components/PeerList';
import { PeerDetail } from './components/PeerDetail';
import { TransferHistory } from './components/TransferHistory';
import { ContentMap } from './components/ContentMap';
import { ReceiptManager } from './components/ReceiptManager';
import { StatsChart } from './components/StatsChart';
import { StorageManager } from './components/StorageManager';
import { useNetworkStats } from './hooks/useNetworkStats';
import { bootstrapNetwork, exposeNetworkForDashboard } from '../network';
import { DatabaseService } from '../lib/db';
import type { PeerInfo } from '../network/types';

// Bootstrap network if not already available (standalone dashboard mode)
if (!window.__D4DA_NETWORK__) {
  console.log('[Dashboard] No network found, bootstrapping standalone...');
  bootstrapNetwork()
    .then(() => {
      exposeNetworkForDashboard();
      console.log('[Dashboard] Network bootstrapped successfully');
    })
    .catch((err) => {
      console.warn('[Dashboard] Network bootstrap failed:', err);
    });
} else {
  console.log('[Dashboard] Using existing network from main app');
}

// =============================================================================
// Types
// =============================================================================

type Tab = 'peers' | 'transfers' | 'content' | 'receipts' | 'charts' | 'storage';

// =============================================================================
// Styles - Using CSS classes from design system
// =============================================================================

// Dynamic color helper for status dot
const getStatusDotClass = (state: string | undefined) => {
  if (!state) return 'd4-status-dot d4-status-dot--disconnected';
  switch (state) {
    case 'connected':
      return 'd4-status-dot d4-status-dot--connected';
    case 'connecting':
      return 'd4-status-dot d4-status-dot--connecting';
    case 'error':
      return 'd4-status-dot d4-status-dot--error';
    default:
      return 'd4-status-dot d4-status-dot--disconnected';
  }
};

// =============================================================================
// Main Dashboard Component
// =============================================================================

function NetworkDashboard() {
  const [activeTab, setActiveTab] = useState<Tab>('peers');
  const [selectedPeer, setSelectedPeer] = useState<PeerInfo | null>(null);
  const [dbReady, setDbReady] = useState(false);

  const { stats, isLoading, error } = useNetworkStats(2000); // 2s polling

  const db = useMemo(() => new DatabaseService(), []);

  useEffect(() => {
    let alive = true;
    db.init()
      .then(() => {
        if (!alive) return;
        setDbReady(true);
      })
      .catch((err) => {
        console.warn('[Dashboard] DB init failed:', err);
      });
    return () => {
      alive = false;
    };
  }, [db]);

  // Child components use stats.timestamp as refresh trigger (auto-increments every 2s)
  const refreshKey = stats?.timestamp ?? 0;

  const handleExport = useCallback(() => {
    if (!stats) return;

    const exportData = {
      timestamp: Date.now(),
      stats,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `d4da-network-stats-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [stats]);

  const getStatusText = () => {
    if (!stats) return 'Loading...';
    // Use mesh peers as primary peer count (discovery is legacy)
    const peerCount = stats.mesh?.directPeers ?? 0;
    if (stats.state === 'connected' || peerCount > 0) {
      return `Connected (${peerCount} peer${peerCount !== 1 ? 's' : ''})`;
    }
    if (stats.state === 'connecting') return 'Connecting...';
    if (stats.state === 'error') return 'Error';
    return 'Disconnected';
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'peers', label: 'Peers' },
    { id: 'transfers', label: 'Transfers' },
    { id: 'content', label: 'Content' },
    { id: 'receipts', label: 'Receipts' },
    { id: 'charts', label: 'Charts' },
    { id: 'storage', label: 'Storage' },
  ];

  return (
    <div className="d4-page">
      {/* Header */}
      <header className="d4-flex d4-items-center d4-justify-between" style={{ marginBottom: 'var(--d4-space-12)', paddingBottom: 'var(--d4-space-8)', borderBottom: '1px solid var(--d4-border-subtle)' }}>
        <div className="d4-flex d4-items-center d4-gap-6">
          <h1 className="d4-title">D4DA Network Monitor</h1>
          <a href="/" className="d4-btn d4-btn--ghost d4-btn--sm">
            Back to App
          </a>
        </div>
        <div className="d4-flex d4-items-center d4-gap-4">
          <div className="d4-status">
            <div className={getStatusDotClass(stats?.state)} />
            <span>{getStatusText()}</span>
          </div>
          <button className="d4-btn d4-btn--primary" onClick={handleExport}>
            Export
          </button>
        </div>
      </header>

      {/* Overview Cards */}
      <NetworkOverview stats={stats} isLoading={isLoading} />

      {/* Tabs */}
      <div className="d4-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`d4-tab ${activeTab === tab.id ? 'd4-tab--active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="d4-panel">
        {error && (
          <div className="d4-text-error" style={{ marginBottom: 'var(--d4-space-8)' }}>Error: {error.message}</div>
        )}

        {activeTab === 'peers' && (
          <PeerList
            stats={stats}
            onSelectPeer={setSelectedPeer}
            refreshKey={refreshKey}
          />
        )}

        {activeTab === 'transfers' && <TransferHistory refreshKey={refreshKey} />}

        {activeTab === 'content' && <ContentMap stats={stats} refreshKey={refreshKey} />}

        {activeTab === 'receipts' && <ReceiptManager refreshKey={refreshKey} />}

        {activeTab === 'charts' && <StatsChart refreshKey={refreshKey} db={dbReady ? db : undefined} />}

        {activeTab === 'storage' && <StorageManager refreshKey={refreshKey} />}
      </div>

      {/* Peer Detail Modal */}
      {selectedPeer && (
        <PeerDetail peer={selectedPeer} onClose={() => setSelectedPeer(null)} />
      )}
    </div>
  );
}

// =============================================================================
// Render
// =============================================================================

render(<NetworkDashboard />, document.getElementById('app')!);
