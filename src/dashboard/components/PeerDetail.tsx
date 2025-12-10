/**
 * PeerDetail - Modal showing detailed information about a specific peer
 */

import { useState, useEffect } from 'preact/hooks';
import type { PeerInfo } from '../../network/types';

// =============================================================================
// Types
// =============================================================================

interface Props {
  peer: PeerInfo;
  onClose: () => void;
}

interface TransferRecord {
  id: string;
  timestamp: number;
  contentHash: string;
  sizeBytes: number;
  success: boolean;
  durationMs: number;
}

// =============================================================================
// Styles
// =============================================================================

const styles = {
  overlay: {
    position: 'fixed' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(0, 0, 0, 0.8)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modal: {
    background: '#0f0f0f',
    border: '1px solid #333',
    borderRadius: '12px',
    width: '90%',
    maxWidth: '600px',
    maxHeight: '80vh',
    overflow: 'auto',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '20px 24px',
    borderBottom: '1px solid #222',
  },
  title: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#daf902',
  },
  closeButton: {
    background: 'transparent',
    border: 'none',
    color: '#666',
    fontSize: '24px',
    cursor: 'pointer',
    padding: '0',
    lineHeight: 1,
  },
  content: {
    padding: '24px',
  },
  section: {
    marginBottom: '24px',
  },
  sectionTitle: {
    fontSize: '12px',
    color: '#666',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
    marginBottom: '12px',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '8px 0',
    borderBottom: '1px solid #1a1a1a',
  },
  label: {
    color: '#888',
  },
  value: {
    color: '#ccc',
    fontFamily: 'monospace',
  },
  peerId: {
    color: '#00eeee',
    fontFamily: 'monospace',
    fontSize: '12px',
    wordBreak: 'break-all' as const,
    background: '#1a1a1a',
    padding: '8px 12px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  copyButton: {
    background: '#333',
    border: 'none',
    color: '#888',
    padding: '4px 8px',
    borderRadius: '3px',
    cursor: 'pointer',
    fontSize: '11px',
  },
  stateConnected: {
    color: '#7fff7f',
  },
  stateConnecting: {
    color: '#daf902',
  },
  stateDisconnected: {
    color: '#666',
  },
  stateFailed: {
    color: '#ff4444',
  },
  reputationBar: {
    width: '100%',
    height: '8px',
    background: '#333',
    borderRadius: '4px',
    overflow: 'hidden',
    marginTop: '8px',
  },
  reputationFill: {
    height: '100%',
    borderRadius: '4px',
    transition: 'width 0.3s',
  },
  transferList: {
    maxHeight: '200px',
    overflow: 'auto',
  },
  transferItem: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '8px',
    background: '#1a1a1a',
    borderRadius: '4px',
    marginBottom: '4px',
    fontSize: '12px',
  },
  transferSuccess: {
    color: '#7fff7f',
  },
  transferFailed: {
    color: '#ff4444',
  },
  empty: {
    color: '#666',
    textAlign: 'center' as const,
    padding: '20px',
    fontSize: '13px',
  },
};

// =============================================================================
// Helpers
// =============================================================================

function getStateStyle(state: string) {
  switch (state) {
    case 'connected':
      return styles.stateConnected;
    case 'connecting':
      return styles.stateConnecting;
    case 'failed':
      return styles.stateFailed;
    default:
      return styles.stateDisconnected;
  }
}

function getReputationColor(reputation: number): string {
  if (reputation >= 80) return '#7fff7f';
  if (reputation >= 50) return '#daf902';
  if (reputation >= 20) return '#ffcc00';
  return '#ff4444';
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function truncateHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

// =============================================================================
// Component
// =============================================================================

export function PeerDetail({ peer, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);

  // Close on escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // TODO: Fetch transfer history for this peer from DuckDB
  // For now, show empty state

  const handleCopy = async () => {
    await navigator.clipboard.writeText(peer.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOverlayClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).getAttribute('data-overlay')) {
      onClose();
    }
  };

  return (
    <div style={styles.overlay} data-overlay="true" onClick={handleOverlayClick as any}>
      <div style={styles.modal}>
        <header style={styles.header}>
          <span style={styles.title}>Peer Details</span>
          <button style={styles.closeButton} onClick={onClose}>
            ×
          </button>
        </header>

        <div style={styles.content}>
          {/* Peer ID */}
          <div style={styles.section}>
            <div style={styles.sectionTitle}>Peer ID</div>
            <div style={styles.peerId}>
              <span>{peer.id}</span>
              <button style={styles.copyButton} onClick={handleCopy}>
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Connection Info */}
          <div style={styles.section}>
            <div style={styles.sectionTitle}>Connection</div>
            <div style={styles.row}>
              <span style={styles.label}>State</span>
              <span style={{ ...styles.value, ...getStateStyle(peer.state) }}>{peer.state}</span>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>Address</span>
              <span style={styles.value}>{truncateHash(peer.address)}</span>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>RTT</span>
              <span style={styles.value}>{peer.rtt ? `${peer.rtt}ms` : '-'}</span>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>Last Seen</span>
              <span style={styles.value}>{formatTime(peer.lastSeen)}</span>
            </div>
          </div>

          {/* Reputation */}
          <div style={styles.section}>
            <div style={styles.sectionTitle}>Reputation</div>
            <div style={styles.row}>
              <span style={styles.label}>Score</span>
              <span style={{ ...styles.value, color: getReputationColor(peer.reputation) }}>
                {peer.reputation}/100
              </span>
            </div>
            <div style={styles.reputationBar}>
              <div
                style={{
                  ...styles.reputationFill,
                  width: `${peer.reputation}%`,
                  background: getReputationColor(peer.reputation),
                }}
              />
            </div>
          </div>

          {/* Transfer Stats */}
          <div style={styles.section}>
            <div style={styles.sectionTitle}>Transfers</div>
            <div style={styles.row}>
              <span style={styles.label}>Total Transfers</span>
              <span style={styles.value}>{peer.transferCount}</span>
            </div>
          </div>

          {/* Transfer History */}
          <div style={styles.section}>
            <div style={styles.sectionTitle}>Recent Transfers</div>
            {transfers.length === 0 ? (
              <div style={styles.empty}>No transfer history recorded yet</div>
            ) : (
              <div style={styles.transferList}>
                {transfers.map((t) => (
                  <div key={t.id} style={styles.transferItem}>
                    <span style={{ color: '#00eeee' }}>{truncateHash(t.contentHash)}</span>
                    <span>{formatBytes(t.sizeBytes)}</span>
                    <span>{t.durationMs}ms</span>
                    <span style={t.success ? styles.transferSuccess : styles.transferFailed}>
                      {t.success ? '✓' : '✗'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
