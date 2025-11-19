/**
 * DatabaseService - Main thread proxy for Worker-based DuckDB
 * Phase 1 Critical #3: Non-blocking queries via Worker
 */
import { BiTemporalPoint } from './types';

interface QueryResultMessage {
  timestamps: Float64Array;
  values: Float64Array;
}

interface AsofResultMessage {
  timestamps: Float64Array;
  leftVals: Float64Array;
  rightVals: Float64Array;
}

interface StorageInfoMessage {
  info: { used: number; quota: number; percentUsed: number } | null;
}

export class DatabaseService {
  private worker: Worker;
  private pending = new Map<string, { resolve: Function; reject: Function }>();

  constructor() {
    this.worker = new Worker(new URL('../workers/db.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (e) => {
      const { id, type, error, ...data } = e.data;
      const p = this.pending.get(id);
      if (!p) return;

      this.pending.delete(id);
      if (type === 'error') {
        p.reject(new Error(error));
      } else {
        p.resolve(data);
      }
    };

    this.worker.onerror = (err) => {
      console.error('Worker error:', err);
    };
  }

  private send<T>(type: string, payload: any = {}, transfer: Transferable[] = []): Promise<T> {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, payload }, transfer as any);
    });
  }

  async init(): Promise<void> {
    return this.send<void>('init');
  }

  async insertPoints(points: BiTemporalPoint[], seriesId: string): Promise<void> {
    return this.send<void>('insert_points', { points, seriesId });
  }

  async ingestFile(file: File, seriesId: string): Promise<void> {
    const buffer = await file.arrayBuffer();
    return this.send<void>(
      'ingest_file',
      { fileName: file.name, seriesId, buffer },
      [buffer] // Transfer ownership of buffer to worker
    );
  }

  async querySeries(seriesId: string): Promise<{ timestamps: Float64Array; values: Float64Array }> {
    const res = await this.send<QueryResultMessage>('query_series', { seriesId });
    return { timestamps: res.timestamps, values: res.values };
  }

  async runAsofJoin(
    leftId: string,
    rightId: string
  ): Promise<{ timestamps: Float64Array; leftVals: Float64Array; rightVals: Float64Array }> {
    const res = await this.send<AsofResultMessage>('asof_join', { leftId, rightId });
    return { timestamps: res.timestamps, leftVals: res.leftVals, rightVals: res.rightVals };
  }

  async flush(): Promise<void> {
    return this.send<void>('flush');
  }

  async getStorageInfo(): Promise<{ used: number; quota: number; percentUsed: number } | null> {
    const res = await this.send<StorageInfoMessage>('storage_info');
    return res.info;
  }

  async isStorageNearLimit(): Promise<boolean> {
    const info = await this.getStorageInfo();
    return info ? info.percentUsed > 80 : false;
  }
}
