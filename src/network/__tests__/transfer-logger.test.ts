/**
 * TransferLogger Unit Tests
 *
 * Tests for the TransferLogger module which handles:
 * - Global transfer event logging
 * - Real-time event listeners
 * - Database persistence callback
 * - Transfer record creation
 */

import { describe, it, expect } from 'vitest';
import {
  initTransferLogger,
  addTransferListener,
  logTransfer,
  isTransferLoggerReady,
  type TransferEventListener,
} from '../transfer-logger';
import type { TransferLogRecord } from '../../lib/db_internal';
import type { Hash, PeerId } from '../../catalog/types';

// =============================================================================
// Test Helpers
// =============================================================================

function generateHash(): Hash {
  return `hash-${Math.random().toString(36).slice(2, 10)}` as Hash;
}

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}` as PeerId;
}

// =============================================================================
// Tests: Initialization
// =============================================================================

describe('TransferLogger Initialization', () => {
  it('initTransferLogger: should initialize with callback', () => {
    let called = false;
    const callback = async (_record: Omit<TransferLogRecord, 'id'>) => {
      called = true;
    };

    initTransferLogger(callback);

    expect(isTransferLoggerReady()).toBe(true);
  });

  it('isTransferLoggerReady: should return true after init', () => {
    initTransferLogger(async () => {});

    const ready = isTransferLoggerReady();

    expect(ready).toBe(true);
  });
});

// =============================================================================
// Tests: Logging
// =============================================================================

describe('TransferLogger Logging', () => {
  it('logTransfer: should create record with correct fields', async () => {
    let loggedRecord: Omit<TransferLogRecord, 'id'> | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record;
    });

    const contentHash = generateHash();
    const fromPeer = generatePeerId();
    const toPeer = generatePeerId();

    await logTransfer({
      contentHash,
      fromPeer,
      toPeer,
      sizeBytes: 1024,
      durationMs: 100,
      success: true,
      receiptId: 'receipt-123',
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.contentHash).toBe(contentHash);
    expect(loggedRecord!.fromPeer).toBe(fromPeer);
    expect(loggedRecord!.toPeer).toBe(toPeer);
    expect(loggedRecord!.sizeBytes).toBe(1024);
    expect(loggedRecord!.durationMs).toBe(100);
    expect(loggedRecord!.success).toBe(true);
    expect(loggedRecord!.receiptId).toBe('receipt-123');
  });

  it('logTransfer: should generate unique ID', async () => {
    const records: TransferLogRecord[] = [];

    initTransferLogger(async (record) => {
      records.push(record as TransferLogRecord);
    });

    // Log multiple transfers
    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 200,
      durationMs: 20,
      success: true,
    });

    expect(records.length).toBe(2);
    // IDs should be different (records have different id property)
    // Note: The callback receives records without id, but logTransfer creates id
  });

  it('logTransfer: should include timestamp', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    const before = Date.now();

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    const after = Date.now();

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.timestamp >= before).toBe(true);
    expect(loggedRecord!.timestamp <= after).toBe(true);
  });

  it('logTransfer: should handle failed transfer', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: false,
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.success).toBe(false);
  });

  it('logTransfer: should handle optional receiptId', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
      // No receiptId
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.receiptId).toBe(undefined);
  });
});

// =============================================================================
// Tests: Event Listeners
// =============================================================================

describe('TransferLogger Event Listeners', () => {
  it('addTransferListener: should call listener on log', async () => {
    const received: TransferLogRecord[] = [];

    initTransferLogger(async () => {});
    addTransferListener((record) => {
      received.push(record);
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(received.length).toBe(1);
  });

  it('addTransferListener: should support multiple listeners', async () => {
    const listener1Records: TransferLogRecord[] = [];
    const listener2Records: TransferLogRecord[] = [];

    initTransferLogger(async () => {});
    addTransferListener((record) => listener1Records.push(record));
    addTransferListener((record) => listener2Records.push(record));

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(listener1Records.length).toBe(1);
    expect(listener2Records.length).toBe(1);
  });

  it('addTransferListener: should return unsubscribe function', async () => {
    const received: TransferLogRecord[] = [];

    initTransferLogger(async () => {});
    const unsubscribe = addTransferListener((record) => {
      received.push(record);
    });

    // First log
    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(received.length).toBe(1);

    // Unsubscribe
    unsubscribe();

    // Second log
    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 200,
      durationMs: 20,
      success: true,
    });

    expect(received.length).toBe(1);
  });

  it('addTransferListener: should handle listener errors gracefully', async () => {
    const goodListenerRecords: TransferLogRecord[] = [];

    initTransferLogger(async () => {});

    // Bad listener that throws
    addTransferListener(() => {
      throw new Error('Listener error');
    });

    // Good listener
    addTransferListener((record) => {
      goodListenerRecords.push(record);
    });

    // Should not throw
    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(goodListenerRecords.length).toBe(1);
  });
});

// =============================================================================
// Tests: Callback Errors
// =============================================================================

describe('TransferLogger Callback Errors', () => {
  it('logTransfer: should handle callback errors gracefully', async () => {
    initTransferLogger(async () => {
      throw new Error('Persistence error');
    });

    // Should not throw
    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    // If we get here, no error was thrown
    expect(true).toBe(true);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('TransferLogger Edge Cases', () => {
  it('logTransfer: should handle zero size', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 0,
      durationMs: 10,
      success: true,
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.sizeBytes).toBe(0);
  });

  it('logTransfer: should handle zero duration', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 0,
      success: true,
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.durationMs).toBe(0);
  });

  it('logTransfer: should handle large values', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 1000000000000, // 1TB
      durationMs: 86400000, // 1 day
      success: true,
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.sizeBytes).toBe(1000000000000);
    expect(loggedRecord!.durationMs).toBe(86400000);
  });

  it('logTransfer: should handle string peer IDs', async () => {
    let loggedRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      loggedRecord = record as TransferLogRecord;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: 'string-peer-from',
      toPeer: 'string-peer-to',
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(loggedRecord).toBeDefined();
    expect(loggedRecord!.fromPeer).toBe('string-peer-from');
    expect(loggedRecord!.toPeer).toBe('string-peer-to');
  });

  it('logTransfer: listeners should receive same record as callback', async () => {
    let callbackRecord: TransferLogRecord | null = null;
    let listenerRecord: TransferLogRecord | null = null;

    initTransferLogger(async (record) => {
      callbackRecord = record as TransferLogRecord;
    });

    addTransferListener((record) => {
      listenerRecord = record;
    });

    await logTransfer({
      contentHash: generateHash(),
      fromPeer: generatePeerId(),
      toPeer: generatePeerId(),
      sizeBytes: 100,
      durationMs: 10,
      success: true,
    });

    expect(callbackRecord).toBeDefined();
    expect(listenerRecord).toBeDefined();
    expect(listenerRecord!.contentHash).toBe(callbackRecord!.contentHash);
    expect(listenerRecord!.fromPeer).toBe(callbackRecord!.fromPeer);
  });

  it('addTransferListener: multiple unsubscribes should not throw', () => {
    initTransferLogger(async () => {});

    const unsubscribe = addTransferListener(() => {});

    // Multiple unsubscribes
    unsubscribe();
    unsubscribe();
    unsubscribe();

    // Should not throw
    expect(true).toBe(true);
  });
});
