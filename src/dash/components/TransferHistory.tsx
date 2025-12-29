/**
 * TransferHistory - Timeline view of data transfers
 *
 * Queries transfer_log table from DuckDB for historical transfer data.
 * Also supports real-time updates via transfer event listener.
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import { getDatabaseService } from '../../lib/db-singleton';
import { addTransferListener } from '../../network/transfer-logger';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

export interface TransferRecord {
  id: string;
  timestamp: number;
  contentHash: string;
  fromPeer: string;
  toPeer: string;
  sizeBytes: number;
  durationMs: number;
  success: boolean;
  receiptId?: string;
}

type StatusFilter = 'all' | 'success' | 'failed';

// =============================================================================
// Helpers
// =============================================================================

function truncateHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString();
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString();
}

// =============================================================================
// Component
// =============================================================================

export function TransferHistory({ refreshKey }: Props) {
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Fetch transfer history from DuckDB
  useEffect(() => {
    const fetchTransfers = async () => {
      try {
        const db = getDatabaseService();
        await db.init();

        // Query last 7 days of transfers
        const now = Date.now();
        const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
        const records = await db.queryTransferLog(weekAgo, now, 1000);

        const transferRecords: TransferRecord[] = records.map((r) => ({
          id: r.id,
          timestamp: r.timestamp,
          contentHash: r.contentHash,
          fromPeer: r.fromPeer,
          toPeer: r.toPeer,
          sizeBytes: r.sizeBytes,
          durationMs: r.durationMs,
          success: r.success,
          receiptId: r.receiptId,
        }));

        setTransfers(transferRecords);
      } catch (err) {
        console.warn('[TransferHistory] Failed to fetch transfers:', err);
      }
    };

    fetchTransfers();

    // Subscribe to real-time transfer events
    const unsubscribe = addTransferListener((record) => {
      setTransfers((prev) => [
        {
          id: record.id,
          timestamp: record.timestamp,
          contentHash: record.contentHash,
          fromPeer: record.fromPeer,
          toPeer: record.toPeer,
          sizeBytes: record.sizeBytes,
          durationMs: record.durationMs,
          success: record.success,
          receiptId: record.receiptId,
        },
        ...prev,
      ]);
    });

    return () => unsubscribe();
  }, [refreshKey]);

  const filteredTransfers = useMemo(() => {
    let result = [...transfers];

    if (search) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (t) =>
          t.contentHash.toLowerCase().includes(searchLower) ||
          t.fromPeer.toLowerCase().includes(searchLower) ||
          t.toPeer.toLowerCase().includes(searchLower)
      );
    }

    if (statusFilter !== 'all') {
      result = result.filter((t) => (statusFilter === 'success' ? t.success : !t.success));
    }

    return result.sort((a, b) => b.timestamp - a.timestamp);
  }, [transfers, search, statusFilter]);

  const paginatedTransfers = useMemo(() => {
    const start = page * pageSize;
    return filteredTransfers.slice(start, start + pageSize);
  }, [filteredTransfers, page]);

  const totalPages = Math.ceil(filteredTransfers.length / pageSize);

  const stats = useMemo(() => {
    const total = transfers.length;
    const successful = transfers.filter((t) => t.success).length;
    const failed = total - successful;
    const totalBytes = transfers.reduce((sum, t) => sum + t.sizeBytes, 0);
    const avgDuration =
      transfers.length > 0
        ? transfers.reduce((sum, t) => sum + t.durationMs, 0) / transfers.length
        : 0;

    return { total, successful, failed, totalBytes, avgDuration };
  }, [transfers]);

  if (transfers.length === 0) {
    return (
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">No transfers recorded yet</p>
          <p className="d4-empty__description">
            Transfer history will appear here as data is exchanged on the network
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Stats Summary */}
      <div className="d4-flex d4-gap-8" style={{ marginBottom: 'var(--d4-space-8)', padding: 'var(--d4-space-6) var(--d4-space-8)', background: 'var(--d4-bg-elevated)', borderRadius: 'var(--d4-radius-xl)' }}>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total:</span>
          <span className="d4-mono">{stats.total}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Successful:</span>
          <span className="d4-mono d4-text-success">{stats.successful}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Failed:</span>
          <span className="d4-mono d4-text-error">{stats.failed}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Volume:</span>
          <span className="d4-mono">{formatBytes(stats.totalBytes)}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Avg Duration:</span>
          <span className="d4-mono">{stats.avgDuration.toFixed(0)}ms</span>
        </div>
      </div>

      {/* Controls */}
      <div className="d4-table-controls">
        <input
          type="text"
          placeholder="Search by hash or peer..."
          className="d4-input"
          value={search}
          onInput={(e) => {
            setSearch((e.target as HTMLInputElement).value);
            setPage(0);
          }}
        />
        <select
          className="d4-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter((e.target as HTMLSelectElement).value as StatusFilter);
            setPage(0);
          }}
        >
          <option value="all">All Status</option>
          <option value="success">Successful</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <table className="d4-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Content Hash</th>
            <th>From</th>
            <th>To</th>
            <th>Size</th>
            <th>Duration</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {paginatedTransfers.map((transfer) => (
            <tr key={transfer.id}>
              <td>
                <div>{formatTime(transfer.timestamp)}</div>
                <div className="d4-text-dim" style={{ fontSize: 'var(--d4-text-sm)' }}>
                  {formatDate(transfer.timestamp)}
                </div>
              </td>
              <td className="d4-td--hash">{truncateHash(transfer.contentHash)}</td>
              <td className="d4-td--peer">{truncateHash(transfer.fromPeer)}</td>
              <td className="d4-td--peer">{truncateHash(transfer.toPeer)}</td>
              <td>{formatBytes(transfer.sizeBytes)}</td>
              <td>{transfer.durationMs}ms</td>
              <td className={transfer.success ? 'd4-text-success' : 'd4-text-error'}>
                {transfer.success ? 'Success' : 'Failed'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="d4-pagination">
          <button
            className="d4-btn d4-btn--sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            Previous
          </button>
          <span className="d4-text-dim" style={{ alignSelf: 'center' }}>
            Page {page + 1} of {totalPages}
          </span>
          <button
            className="d4-btn d4-btn--sm"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
