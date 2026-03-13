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

  let arr: Float64Array | BigInt64Array;

  if (vector.data && vector.data.length === 1) {
    arr = vector.data[0].values as Float64Array | BigInt64Array;
  } else {
    arr = vector.toArray();
  }

  // Convert BigInt64Array to Float64Array (for BIGINT timestamp columns)
  if (arr instanceof BigInt64Array) {
    const float64 = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      float64[i] = Number(arr[i]);
    }
    return float64;
  }

  return arr as Float64Array;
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
    (worker as Worker).postMessage(message, [
      timestamps.buffer as ArrayBuffer,
      values.buffer as ArrayBuffer,
    ]);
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
