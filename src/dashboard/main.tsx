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
import { useState, useEffect, useCallback } from 'preact/hooks';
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
import type { PeerInfo } from '../network/types';

// Bootstrap network if not already available (standalone dashboard mode)
declare global {
  interface Window {
    __D4DA_NETWORK__?: unknown;
  }
}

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
// Styles
// =============================================================================

const styles = {
  container: {
    minHeight: '100vh',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '24px',
    paddingBottom: '16px',
    borderBottom: '1px solid #222',
  },
  title: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  h1: {
    fontSize: '24px',
    fontWeight: 600,
    color: '#daf902',
    letterSpacing: '-0.5px',
  },
  backLink: {
    color: '#666',
    textDecoration: 'none',
    fontSize: '13px',
    padding: '6px 12px',
    border: '1px solid #333',
    borderRadius: '4px',
    transition: 'all 0.2s',
  },
  actions: {
    display: 'flex',
    gap: '8px',
  },
  button: {
    padding: '8px 16px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    cursor: 'pointer',
    fontSize: '13px',
    transition: 'all 0.2s',
  },
  buttonPrimary: {
    background: '#daf902',
    color: '#000',
    border: '1px solid #daf902',
    fontWeight: 600,
  },
  tabs: {
    display: 'flex',
    gap: '4px',
    marginBottom: '20px',
    borderBottom: '1px solid #222',
    paddingBottom: '12px',
  },
  tab: {
    padding: '8px 16px',
    background: 'transparent',
    border: 'none',
    borderRadius: '4px 4px 0 0',
    color: '#888',
    cursor: 'pointer',
    fontSize: '13px',
    transition: 'all 0.2s',
  },
  tabActive: {
    background: '#1a1a1a',
    color: '#daf902',
    borderBottom: '2px solid #daf902',
  },
  content: {
    background: '#0f0f0f',
    border: '1px solid #222',
    borderRadius: '8px',
    padding: '20px',
    minHeight: '400px',
  },
  status: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '12px',
    color: '#666',
  },
  statusDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
  },
  loading: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '200px',
    color: '#666',
  },
};

// =============================================================================
// Main Dashboard Component
// =============================================================================

function NetworkDashboard() {
  const [activeTab, setActiveTab] = useState<Tab>('peers');
  const [selectedPeer, setSelectedPeer] = useState<PeerInfo | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const { stats, isLoading, error, refresh } = useNetworkStats(2000); // 2s polling

  const handleRefresh = useCallback(() => {
    refresh();
    setRefreshKey((k) => k + 1);
  }, [refresh]);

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

  const getStatusColor = () => {
    if (!stats) return '#666';
    if (stats.state === 'connected') return '#7fff7f';
    if (stats.state === 'connecting') return '#daf902';
    if (stats.state === 'error') return '#ff4444';
    return '#666';
  };

  const getStatusText = () => {
    if (!stats) return 'Loading...';
    if (stats.state === 'connected') {
      const peerCount = stats.discovery?.connectedPeers ?? 0;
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
    <div style={styles.container}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.title}>
          <h1 style={styles.h1}>D4DA Network Monitor</h1>
          <a href="/" style={styles.backLink}>
            Back to App
          </a>
        </div>
        <div style={styles.actions}>
          <div style={styles.status}>
            <div
              style={{
                ...styles.statusDot,
                background: getStatusColor(),
                boxShadow: `0 0 8px ${getStatusColor()}`,
              }}
            />
            <span>{getStatusText()}</span>
          </div>
          <button style={styles.button} onClick={handleRefresh}>
            Refresh
          </button>
          <button style={{ ...styles.button, ...styles.buttonPrimary }} onClick={handleExport}>
            Export
          </button>
        </div>
      </header>

      {/* Overview Cards */}
      <NetworkOverview stats={stats} isLoading={isLoading} />

      {/* Tabs */}
      <div style={styles.tabs}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            style={{
              ...styles.tab,
              ...(activeTab === tab.id ? styles.tabActive : {}),
            }}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div style={styles.content}>
        {error && (
          <div style={{ color: '#ff4444', marginBottom: '16px' }}>Error: {error.message}</div>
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

        {activeTab === 'charts' && <StatsChart refreshKey={refreshKey} />}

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
