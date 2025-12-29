/**
 * Transfer Logger - Global transfer event logging
 *
 * This module provides a central point for logging all data transfers
 * to the DuckDB transfer_log table. It bridges the network layer
 * with the dashboard's historical data.
 */

import type { TransferLogRecord } from '../lib/db_internal';
import type { Hash, PeerId } from '../catalog/types';

// Transfer event listener type
export type TransferEventListener = (record: TransferLogRecord) => void;

// Global state
let logCallback: ((record: Omit<TransferLogRecord, 'id'>) => Promise<void>) | null = null;
const eventListeners: TransferEventListener[] = [];

/**
 * Initialize the transfer logger with a callback to persist records.
 * Call this from the dashboard or main app after database is ready.
 */
export function initTransferLogger(
  callback: (record: Omit<TransferLogRecord, 'id'>) => Promise<void>
): void {
  logCallback = callback;
  console.log('[TransferLogger] Initialized');
}

/**
 * Add a listener for real-time transfer events.
 * Used by dashboard components for live updates.
 */
export function addTransferListener(listener: TransferEventListener): () => void {
  eventListeners.push(listener);
  return () => {
    const idx = eventListeners.indexOf(listener);
    if (idx >= 0) eventListeners.splice(idx, 1);
  };
}

/**
 * Log a completed transfer.
 * Called by DataTransfer after each successful or failed transfer.
 */
export async function logTransfer(params: {
  contentHash: Hash;
  fromPeer: PeerId | string;
  toPeer: PeerId | string;
  sizeBytes: number;
  durationMs: number;
  success: boolean;
  receiptId?: string;
}): Promise<void> {
  const record: TransferLogRecord = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    contentHash: params.contentHash,
    fromPeer: params.fromPeer,
    toPeer: params.toPeer,
    sizeBytes: params.sizeBytes,
    durationMs: params.durationMs,
    success: params.success,
    receiptId: params.receiptId,
  };

  // Persist to database if callback is set
  if (logCallback) {
    try {
      await logCallback(record);
    } catch (err) {
      console.warn('[TransferLogger] Failed to persist transfer:', err);
    }
  }

  // Notify all listeners for real-time updates
  for (const listener of eventListeners) {
    try {
      listener(record);
    } catch (err) {
      console.warn('[TransferLogger] Listener error:', err);
    }
  }

  console.log(
    `[TransferLogger] ${params.success ? 'OK' : 'FAIL'} ${params.contentHash.slice(0, 8)}... ` +
    `${params.fromPeer.slice(0, 8)} -> ${params.toPeer.slice(0, 8)} ` +
    `${params.sizeBytes}B in ${params.durationMs}ms`
  );
}

/**
 * Check if transfer logging is initialized.
 */
export function isTransferLoggerReady(): boolean {
  return logCallback !== null;
}
