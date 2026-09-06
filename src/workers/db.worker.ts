/**
 * DuckDB Worker - Runs database operations off the main thread
 * Phase 1 Critical #3: Non-blocking queries
 */
import { DatabaseInternal } from '../lib/db_internal';
import { extractFloat64Column, extractRenderFrame } from '../lib/bridge';

const db = new DatabaseInternal();
const instance = crypto.randomUUID();
let queue = Promise.resolve();

// Helper for sending responses with zero-copy transfers
async function handle(e: MessageEvent) {
  let response: { message: Record<string, unknown>; transfer: Transferable[] } | undefined;
  const reply = (id: string, type: string, payload: Record<string, unknown> = {}, transfer: Transferable[] = []) => {
    // Arrow columns may be views into the same IPC buffer, particularly small
    // query results. Transfer each backing buffer exactly once.
    response = { message: { id, type, ...payload }, transfer: [...new Set(transfer)] };
  };
  const data = e.data;
  if (!data || typeof data.id !== 'string' || typeof data.type !== 'string' || !data.payload || typeof data.payload !== 'object') {
    self.postMessage({ type: 'error', id: data?.id, error: 'Invalid database request envelope' }); return;
  }
  const { id, type, payload } = data;

  try {
    if (type === 'detach') { await db.close(); self.postMessage({ id, type: 'detached' }); self.close(); return; }
    await db.withDatabase(async () => {
    switch (type) {
      case 'owner_info':
        reply(id, 'owner_info', { instance, storage: 'opfs://d4da/explorer.duckdb', clients: 1, access: 'exclusive-request-lock' });
        break;
      case 'init':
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
        const table = await db.querySeries(payload.seriesId, payload.options);
        const { t, v } = extractRenderFrame(table, 't_event', 'value');
        // Zero-copy transfer of the resulting Float64Arrays
        reply(id, 'query_result', { timestamps: t, values: v }, [t.buffer, v.buffer]);
        break;
      }

      case 'clear_series':
        await db.clearSeries(payload.seriesId);
        reply(id, 'clear_series_complete');
        break;

      case 'asof_join': {
        const start = performance.now();
        const table = await db.runAsofJoin(payload.leftId, payload.rightId, payload.options);
        const queryMs = performance.now() - start;
        // Extract both left and right values
        const { t, v } = extractRenderFrame(table, 't_event', 'left_val');
        const rightVals = extractFloat64Column(table, 'right_val');
        reply(id, 'asof_result', { timestamps: t, leftVals: v, rightVals, queryMs, conversionMs: performance.now() - start - queryMs }, [
          t.buffer,
          v.buffer,
          rightVals.buffer,
        ]);
        break;
      }

      case 'execute_query': {
        const table = await db.executeQuery(payload.sql, payload.params);
        const rows = table.toArray().map((row) => row.toJSON());
        reply(id, 'execute_query_result', { rows });
        break;
      }

      case 'flush':
        reply(id, 'flush_complete');
        break;

      case 'storage_info': {
        const info = await db.getStorageInfo();
        reply(id, 'storage_info', { info });
        break;
      }

      // Phase 7: Content hash indexing
      case 'index_content':
        await db.indexContent(payload.hash, payload.feedId, payload.sizeBytes);
        reply(id, 'index_content_complete');
        break;

      case 'get_content_index': {
        const index = await db.getContentIndex(payload.hash);
        reply(id, 'get_content_index', { index });
        break;
      }

      case 'update_content_access':
        await db.updateContentAccess(payload.hash);
        reply(id, 'update_content_access_complete');
        break;

      case 'get_content_stats': {
        const stats = await db.getContentStats();
        reply(id, 'get_content_stats', { stats });
        break;
      }

      case 'cleanup_old_content': {
        const removed = await db.cleanupOldContent(payload.maxAge);
        reply(id, 'cleanup_old_content', { removed });
        break;
      }

      case 'list_content_hashes': {
        const hashes = await db.listContentHashes();
        reply(id, 'list_content_hashes', { hashes });
        break;
      }

      // Network stats persistence
      case 'insert_network_stats':
        await db.insertNetworkStats({ ...payload.stats, producerId: instance });
        reply(id, 'insert_network_stats_complete');
        break;

      case 'query_network_stats': {
        const stats = await db.queryNetworkStats(payload.fromTime, payload.toTime, payload.limit);
        reply(id, 'query_network_stats', { stats });
        break;
      }

      case 'get_latest_network_stats': {
        const latest = await db.getLatestNetworkStats();
        reply(id, 'get_latest_network_stats', { stats: latest });
        break;
      }

      case 'insert_peer_history':
        await db.insertPeerHistory(payload.peers);
        reply(id, 'insert_peer_history_complete');
        break;

      case 'query_peer_history': {
        const history = await db.queryPeerHistory(payload.peerId, payload.fromTime, payload.toTime);
        reply(id, 'query_peer_history', { history });
        break;
      }

      case 'insert_transfer_log':
        await db.insertTransferLog(payload.transfer);
        reply(id, 'insert_transfer_log_complete');
        break;

      case 'query_transfer_log': {
        const transfers = await db.queryTransferLog(payload.fromTime, payload.toTime, payload.limit);
        reply(id, 'query_transfer_log', { transfers });
        break;
      }

      case 'prune_network_stats': {
        const pruned = await db.pruneNetworkStats(payload.olderThan);
        reply(id, 'prune_network_stats', { pruned });
        break;
      }

      case 'get_stats_count': {
        const counts = await db.getStatsCount();
        reply(id, 'get_stats_count', { counts });
        break;
      }

      default:
        throw new Error(`Unknown message type: ${type}`);
    }
    });
  } catch (err) {
    console.error(`Worker error [${type}]:`, err);
    reply(id, 'error', { error: err instanceof Error ? err.message : String(err) });
  }
  if (response) {
    if (type === 'asof_join' && response.message.type === 'asof_result') response.message.timing = db.lastRequestTiming;
    self.postMessage(response.message, { transfer: response.transfer });
  }
}

// Requests from this client are ordered; the path lock coordinates all clients and application versions.
self.onmessage = event => { queue = queue.then(() => handle(event)).catch(error => {
  self.postMessage({ type: 'error', id: event.data?.id, error: String(error) });
}); };
