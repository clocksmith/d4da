import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_RECEIPTS = 4096;
const MAX_VINTAGES = 260;

async function atomicWriteJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n', 'utf8');
  await fs.rename(tempPath, filePath);
}

function trimMap(map, limit) {
  while (map.size > limit) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function createFirestoreClient({ projectId, databaseId = '(default)', fetcher = fetch }) {
  let cachedToken = null;
  let expiresAtMs = 0;

  async function getAccessToken() {
    if (cachedToken && Date.now() < expiresAtMs - 60000) {
      return cachedToken;
    }
    const resp = await fetcher(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000) },
    );
    if (!resp.ok) {
      throw new Error(`Metadata token request failed: HTTP ${resp.status}`);
    }
    const data = await resp.json();
    cachedToken = data.access_token;
    expiresAtMs = Date.now() + Number(data.expires_in ?? 300) * 1000;
    return cachedToken;
  }

  function docUrl(collection, docId) {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  }

  function collectionUrl(collection) {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collection)}?pageSize=300&mask.fieldPaths=json`;
  }

  return {
    async getDoc(collection, docId) {
      const token = await getAccessToken();
      const resp = await fetcher(docUrl(collection, docId), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.status === 404) return null;
      if (!resp.ok) throw new Error(`Firestore get ${collection}/${docId} failed: HTTP ${resp.status}`);
      const doc = await resp.json();
      const jsonStr = doc.fields?.json?.stringValue;
      return typeof jsonStr === 'string' ? JSON.parse(jsonStr) : null;
    },

    async putDoc(collection, docId, payload, originBodyBase64) {
      const token = await getAccessToken();
      const resp = await fetcher(docUrl(collection, docId), {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            json: { stringValue: JSON.stringify(payload) },
            ...(originBodyBase64 ? { originBody: { bytesValue: originBodyBase64 } } : {}),
            updatedAt: { timestampValue: new Date().toISOString() },
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        throw new Error(`Firestore put ${collection}/${docId} failed: HTTP ${resp.status}`);
      }
    },

    async listDocs(collection) {
      const token = await getAccessToken();
      const resp = await fetcher(collectionUrl(collection), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`Firestore list ${collection} failed: HTTP ${resp.status}`);
      const body = await resp.json();
      const docs = Array.isArray(body.documents) ? body.documents : [];
      const rows = [];
      for (const doc of docs) {
        const jsonStr = doc.fields?.json?.stringValue;
        if (typeof jsonStr === 'string') {
          rows.push(JSON.parse(jsonStr));
        }
      }
      return rows;
    },
  };
}

/**
 * Persistence adapter for pre-release receipts and immutable server-captured vintages.
 * Supports Firestore REST on Cloud Run, atomic file storage on disks, or bounded memory.
 * @param {{ env?: Record<string, string | undefined>; storeDir?: string; legacyReceiptFile?: string; fetcher?: typeof fetch }} [options]
 */
export function createReleaseStore({
  env = process.env,
  storeDir = env.D4DA_RELEASE_DATA_DIR,
  legacyReceiptFile,
  fetcher = fetch,
} = {}) {
  const firestoreProject = env.D4DA_FIRESTORE_PROJECT?.trim() || '';
  const firestoreDb = env.D4DA_FIRESTORE_DB?.trim() || '(default)';
  const backend = firestoreProject ? 'firestore' : storeDir || legacyReceiptFile ? 'file' : 'memory';
  const durable = backend !== 'memory';

  const receiptMap = new Map();
  const vintageMaps = new Map();
  let fileLoaded = false;
  let fsClient = null;
  if (backend === 'firestore') {
    fsClient = createFirestoreClient({
      projectId: firestoreProject,
      databaseId: firestoreDb,
      fetcher,
    });
  }

  function receiptsFilePath() {
    if (legacyReceiptFile) return legacyReceiptFile;
    if (storeDir) return path.join(storeDir, 'receipts.json');
    return null;
  }

  function vintagesFilePath(seriesId) {
    if (!storeDir) return null;
    return path.join(storeDir, `vintages-${seriesId}.json`);
  }

  async function ensureFileLoaded() {
    if (fileLoaded || backend !== 'file') return;
    fileLoaded = true;
    const rPath = receiptsFilePath();
    if (rPath) {
      try {
        const raw = JSON.parse(await fs.readFile(rPath, 'utf8'));
        if (Array.isArray(raw)) {
          for (const row of raw.slice(-MAX_RECEIPTS)) {
            if (row && typeof row.receiptId === 'string' && row.call && row.receipt) {
              receiptMap.set(row.receiptId, row);
            }
          }
        }
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }

    const vPath = vintagesFilePath('eia-natgas');
    if (vPath) {
      try {
        const raw = JSON.parse(await fs.readFile(vPath, 'utf8'));
        if (Array.isArray(raw)) {
          const map = new Map();
          for (const v of raw.slice(-MAX_VINTAGES)) {
            if (v && typeof v.id === 'string' && v.isPointInTime) {
              map.set(v.id, v);
            }
          }
          vintageMaps.set('eia-natgas', map);
        }
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }
  }

  return {
    backend,
    durable,

    async getReceipt(receiptId) {
      if (backend === 'firestore') {
        const cached = receiptMap.get(receiptId);
        if (cached) return cached;
        const remote = await fsClient.getDoc('d4da_release_receipts', receiptId);
        if (remote) {
          receiptMap.set(receiptId, remote);
          trimMap(receiptMap, MAX_RECEIPTS);
        }
        return remote;
      }
      await ensureFileLoaded();
      return receiptMap.get(receiptId) ?? null;
    },

    async putReceipt(receiptId, entry) {
      await ensureFileLoaded();
      receiptMap.set(receiptId, entry);
      trimMap(receiptMap, MAX_RECEIPTS);

      if (backend === 'firestore') {
        await fsClient.putDoc('d4da_release_receipts', receiptId, entry);
        return;
      }
      const rPath = receiptsFilePath();
      if (rPath) {
        await atomicWriteJson(rPath, [...receiptMap.values()]);
      }
    },

    async listVintages(seriesId) {
      if (backend === 'firestore') {
        const docs = await fsClient.listDocs('d4da_release_vintages');
        return docs
          .filter((doc) => doc && doc.seriesId === seriesId && doc.isPointInTime)
          .sort((a, b) => String(a.releaseInstant).localeCompare(String(b.releaseInstant)));
      }
      await ensureFileLoaded();
      const map = vintageMaps.get(seriesId);
      if (!map) return [];
      return [...map.values()].sort((a, b) =>
        String(a.releaseInstant).localeCompare(String(b.releaseInstant)),
      );
    },

    async putVintage(seriesId, vintage) {
      await ensureFileLoaded();
      let map = vintageMaps.get(seriesId);
      if (!map) {
        map = new Map();
        vintageMaps.set(seriesId, map);
      }
      map.set(vintage.id, vintage);
      trimMap(map, MAX_VINTAGES);

      if (backend === 'firestore') {
        const { originBodyBase64, ...summary } = vintage;
        await fsClient.putDoc('d4da_release_vintages', `${seriesId}__${vintage.id}`, summary, originBodyBase64);
        return;
      }
      const vPath = vintagesFilePath(seriesId);
      if (vPath) {
        await atomicWriteJson(vPath, [...map.values()]);
      }
    },
  };
}
