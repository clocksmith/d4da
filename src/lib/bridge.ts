/**
 * Zero-copy helpers for moving Arrow table data to the renderer.
 * Phase 1: Proper Arrow typing for Worker integration.
 */
import type { Table } from 'apache-arrow';

/**
 * Extracts a contiguous Float64Array for a given column.
 * Handles BigInt64Array (timestamps) by converting to Float64.
 * If the column is chunked, Arrow's toArray() materializes it.
 */
export function extractFloat64Column(
  table: Table,
  columnName: string
): Float64Array {
  const vector = table?.getChild?.(columnName);
  if (!vector) return new Float64Array(0);

  const arr = vector.toArray();
  const hasNulls = vector.nullCount > 0;
  if (arr instanceof Float64Array && !hasNulls) return arr.subarray(0, vector.length);
  if (arr instanceof Float64Array) {
    const output = arr.slice(0, vector.length);
    for (let i = 0; i < output.length; i++) if (!vector.isValid(i)) output[i] = NaN;
    return output;
  }
  const output = new Float64Array(vector.length);
  const numeric = arr instanceof BigInt64Array || arr instanceof BigUint64Array || arr instanceof Float32Array ||
    arr instanceof Int8Array || arr instanceof Uint8Array || arr instanceof Int16Array || arr instanceof Uint16Array ||
    arr instanceof Int32Array || arr instanceof Uint32Array;
  const maxExact = BigInt(Number.MAX_SAFE_INTEGER), minExact = BigInt(Number.MIN_SAFE_INTEGER);
  for (let i = 0; i < output.length; i++) {
    const value: unknown = numeric ? (hasNulls && !vector.isValid(i) ? null : arr[i]) : vector.get(i);
    if (value === null) { output[i] = NaN; continue; }
    if (typeof value !== 'number' && typeof value !== 'bigint') throw new Error('Render column is not numeric: ' + columnName);
    if (typeof value === 'bigint' && (value > maxExact || value < minExact)) {
      throw new Error('Integer exceeds exact rendering range: ' + columnName);
    }
    output[i] = Number(value);
  }
  return output;
}

export interface TransferablePacket<T> {
  payload: T;
  transfer: ArrayBuffer[];
}

export function packTransferable(
  data: Float64Array
): TransferablePacket<Float64Array> {
  return {
    payload: data,
    transfer: [data.buffer as ArrayBuffer],
  };
}

export function extractRenderFrame(
  table: Table,
  timeCol: string,
  valueCol: string
): { t: Float64Array; v: Float64Array } {
  return {
    t: extractFloat64Column(table, timeCol),
    v: extractFloat64Column(table, valueCol),
  };
}

/**
 * Worker <-> Main thread message protocol for zero-copy data transfer.
 */
export interface WorkerMessage {
  type: 'query_result' | 'error' | 'storage_info';
  id: string;
  data?: unknown;
  error?: string;
}

export interface QueryResultMessage extends WorkerMessage {
  type: 'query_result';
  timestamps: Float64Array;
  values: Float64Array;
}

/**
 * Send data from Worker to Main thread using transferable objects.
 * The Float64Array buffers are transferred (zero-copy), not cloned.
 */
export function sendQueryResult(
  worker: Worker | typeof globalThis,
  id: string,
  timestamps: Float64Array,
  values: Float64Array
): void {
  const message: QueryResultMessage = {
    type: 'query_result',
    id,
    timestamps,
    values,
  };

  if ('postMessage' in worker) {
    (worker as Worker).postMessage(message, [...new Set([
      timestamps.buffer as ArrayBuffer,
      values.buffer as ArrayBuffer,
    ])]);
  }
}

/**
 * Create a promise-based query handler for Main thread.
 * Returns a function that sends queries to Worker and waits for responses.
 */
export function createWorkerQueryBridge(worker: Worker) {
  const pending = new Map<string, { resolve: (data: unknown) => void; reject: (err: Error) => void }>();

  const handler = (event: MessageEvent<WorkerMessage>) => {
    const { id, type, error } = event.data;
    const entry = pending.get(id);
    if (!entry) return;

    pending.delete(id);

    if (type === 'error') {
      entry.reject(new Error(error ?? 'Unknown worker error'));
    } else {
      entry.resolve(event.data);
    }
  };

  worker.addEventListener('message', handler);

  return {
    query: (seriesId: string): Promise<QueryResultMessage> => {
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
        worker.postMessage({ type: 'query_series', id, seriesId });
      });
    },
    asofJoin: (leftId: string, rightId: string): Promise<QueryResultMessage> => {
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
        worker.postMessage({ type: 'asof_join', id, leftId, rightId });
      });
    },
    cleanup: () => {
      worker.removeEventListener('message', handler);
      for (const [, entry] of pending) {
        entry.reject(new Error('Bridge destroyed'));
      }
      pending.clear();
    },
  };
}
