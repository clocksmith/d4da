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
// Helpers
// =============================================================================

function getStateClass(state: string): string {
  switch (state) {
    case 'connected':
      return 'd4-state--connected';
    case 'connecting':
      return 'd4-state--connecting';
    case 'failed':
      return 'd4-state--failed';
    default:
      return 'd4-state--disconnected';
  }
}

function getReputationColor(reputation: number): string {
  if (reputation >= 80) return 'var(--d4-color-success)';
  if (reputation >= 50) return 'var(--d4-color-lime)';
  if (reputation >= 20) return 'var(--d4-color-warning)';
  return 'var(--d4-color-error)';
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
    <div className="d4-modal-overlay" data-overlay="true" onClick={handleOverlayClick as any}>
      <div className="d4-modal">
        <header className="d4-modal__header">
          <span className="d4-modal__title">Peer Details</span>
          <button className="d4-modal__close" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="d4-modal__body">
          {/* Peer ID */}
          <div className="d4-modal__section">
            <div className="d4-modal__section-title">Peer ID</div>
            <div className="d4-flex d4-items-center d4-gap-4" style={{ background: 'var(--d4-bg-elevated)', padding: 'var(--d4-space-4) var(--d4-space-6)', borderRadius: 'var(--d4-radius-md)' }}>
              <span className="d4-text-cyan d4-mono" style={{ flex: 1, wordBreak: 'break-all', fontSize: 'var(--d4-text-base)' }}>{peer.id}</span>
              <button className="d4-btn d4-btn--sm" onClick={handleCopy}>
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Connection Info */}
          <div className="d4-modal__section">
            <div className="d4-modal__section-title">Connection</div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">State</span>
              <span className={`d4-info-row__value ${getStateClass(peer.state)}`}>{peer.state}</span>
            </div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">Address</span>
              <span className="d4-info-row__value">{truncateHash(peer.address)}</span>
            </div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">RTT</span>
              <span className="d4-info-row__value">{peer.rtt ? `${peer.rtt}ms` : '-'}</span>
            </div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">Last Seen</span>
              <span className="d4-info-row__value">{formatTime(peer.lastSeen)}</span>
            </div>
          </div>

          {/* Reputation */}
          <div className="d4-modal__section">
            <div className="d4-modal__section-title">Reputation</div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">Score</span>
              <span className="d4-info-row__value" style={{ color: getReputationColor(peer.reputation) }}>
                {peer.reputation}/100
              </span>
            </div>
            <div className="d4-progress__bar" style={{ width: '100%', height: '8px', marginTop: 'var(--d4-space-4)' }}>
              <div
                className="d4-progress__fill"
                style={{
                  width: `${peer.reputation}%`,
                  background: getReputationColor(peer.reputation),
                }}
              />
            </div>
          </div>

          {/* Transfer Stats */}
          <div className="d4-modal__section">
            <div className="d4-modal__section-title">Transfers</div>
            <div className="d4-info-row">
              <span className="d4-info-row__label">Total Transfers</span>
              <span className="d4-info-row__value">{peer.transferCount}</span>
            </div>
          </div>

          {/* Transfer History */}
          <div className="d4-modal__section">
            <div className="d4-modal__section-title">Recent Transfers</div>
            {transfers.length === 0 ? (
              <div className="d4-empty">No transfer history recorded yet</div>
            ) : (
              <div style={{ maxHeight: '200px', overflow: 'auto' }}>
                {transfers.map((t) => (
                  <div key={t.id} className="d4-flex d4-justify-between d4-items-center" style={{ padding: 'var(--d4-space-4)', background: 'var(--d4-bg-elevated)', borderRadius: 'var(--d4-radius-md)', marginBottom: 'var(--d4-space-2)', fontSize: 'var(--d4-text-base)' }}>
                    <span className="d4-text-cyan">{truncateHash(t.contentHash)}</span>
                    <span>{formatBytes(t.sizeBytes)}</span>
                    <span>{t.durationMs}ms</span>
                    <span className={t.success ? 'd4-text-success' : 'd4-text-error'}>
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
