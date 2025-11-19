/**
 * DuckDB Worker - Runs database operations off the main thread
 * Phase 1 Critical #3: Non-blocking queries
 */
import { DatabaseInternal } from '../lib/db_internal';
import { extractRenderFrame } from '../lib/bridge';

const db = new DatabaseInternal();
let initialized = false;

// Helper for sending responses with zero-copy transfers
const reply = (id: string, type: string, payload: any = {}, transfer: Transferable[] = []) => {
  self.postMessage({ id, type, ...payload }, transfer as any);
};

self.onmessage = async (e: MessageEvent) => {
  const { id, type, payload } = e.data;

  try {
    switch (type) {
      case 'init':
        if (!initialized) {
          await db.init();
          initialized = true;
        }
        reply(id, 'init_complete');
        break;

      case 'insert_points':
        await db.insertPoints(payload.points, payload.seriesId);
        reply(id, 'insert_complete');
        break;

      case 'ingest_file':
        // payload.buffer is a Transferable ArrayBuffer from main thread
        await db.ingestFile(new Uint8Array(payload.buffer), payload.fileName, payload.seriesId);
        reply(id, 'ingest_complete');
        break;

      case 'query_series': {
        const table = await db.querySeries(payload.seriesId);
        const { t, v } = extractRenderFrame(table, 't_event', 'value');
        // Zero-copy transfer of the resulting Float64Arrays
        reply(id, 'query_result', { timestamps: t, values: v }, [t.buffer, v.buffer]);
        break;
      }

      case 'asof_join': {
        const table = await db.runAsofJoin(payload.leftId, payload.rightId);
        // Extract both left and right values
        const { t, v } = extractRenderFrame(table, 't_event', 'left_val');
        const rightVals = extractRenderFrame(table, 't_event', 'right_val').v;
        reply(id, 'asof_result', { timestamps: t, leftVals: v, rightVals }, [
          t.buffer,
          v.buffer,
          rightVals.buffer,
        ]);
        break;
      }

      case 'flush':
        await db.flush();
        reply(id, 'flush_complete');
        break;

      case 'storage_info': {
        const info = await db.getStorageInfo();
        reply(id, 'storage_info', { info });
        break;
      }

      default:
        throw new Error(`Unknown message type: ${type}`);
    }
  } catch (err: any) {
    console.error(`Worker error [${type}]:`, err);
    reply(id, 'error', { error: err.message || String(err) });
  }
};
