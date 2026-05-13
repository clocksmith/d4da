// core/effects/handlers/background.js
//
// Sync.Background, Sync.Periodic, Push.Subscribe, Storage.Persist,
// Storage.IndexedDB, Storage.Cache.

import { EffectStream } from "../effect-stream.js";

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

async function getServiceWorkerRegistration(nav) {
  if (!nav?.serviceWorker?.ready) throw new Error("ServiceWorker registration unavailable");
  return await nav.serviceWorker.ready;
}

export function makeSyncBackgroundHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    try {
      const reg = await getServiceWorkerRegistration(nav);
      if (!reg.sync) return { ok: false, error: { code: "sync_background.unavailable", message: "Sync.Background: SyncManager unavailable" } };
      const tag = String(eff?.args?.tag || "default");
      await reg.sync.register(tag);
      return { ok: true, tag };
    } catch (err) {
      return { ok: false, error: { code: "sync_background.unavailable", message: `Sync.Background: ${String(err?.message || err)}` } };
    }
  };
}

export function makeSyncPeriodicHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    try {
      const reg = await getServiceWorkerRegistration(nav);
      if (!reg.periodicSync) return { ok: false, error: { code: "sync_periodic.unavailable", message: "Sync.Periodic: PeriodicSyncManager unavailable" } };
      const tag = String(eff?.args?.tag || "default");
      const minInterval = Math.max(60_000, Number(eff?.args?.intervalMs) || 12 * 60 * 60 * 1000);
      await reg.periodicSync.register(tag, { minInterval });
      return { ok: true, tag, minInterval };
    } catch (err) {
      return { ok: false, error: { code: "sync_periodic.unavailable", message: `Sync.Periodic: ${String(err?.message || err)}` } };
    }
  };
}

export function makePushSubscribeHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    try {
      const reg = await getServiceWorkerRegistration(nav);
      if (!reg.pushManager) return { ok: false, error: { code: "push_subscribe.unavailable", message: "Push.Subscribe: PushManager unavailable" } };
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: String(eff?.args?.publicVapidKey || "")
      });
      const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Push.Subscribe" });
      stream.setMeta({ endpoint: subscription?.endpoint || null });
      return { ok: true, stream, cancel: async (reason = "cancel") => { try { await subscription.unsubscribe(); } catch (_) {} stream.close(reason); } };
    } catch (err) {
      return { ok: false, error: { code: "push_subscribe.unavailable", message: `Push.Subscribe: ${String(err?.message || err)}` } };
    }
  };
}

export function makeStoragePersistHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.storage?.persist) return { ok: false, error: { code: "storage_persist.unavailable", message: "Storage.Persist: navigator.storage.persist unavailable" } };
    const persisted = await nav.storage.persist();
    return { ok: true, persisted: !!persisted };
  };
}

export function makeStorageIndexedDBHandler({ indexedDB: idbInjected = null } = {}) {
  return async (eff) => {
    const idb = idbInjected || (typeof indexedDB !== "undefined" ? indexedDB : null);
    if (!idb) return { ok: false, error: { code: "storage_indexeddb.unavailable", message: "Storage.IndexedDB: indexedDB unavailable" } };
    const namespace = String(eff?.args?.namespace || eff?.args?.namespace_in || "default");
    return new Promise((resolve) => {
      const req = idb.open(namespace, 1);
      req.onerror = () => resolve({ ok: false, error: { code: "storage_indexeddb.open_failed", message: String(req.error?.message || "open failed") } });
      req.onsuccess = () => {
        const db = req.result;
        const objectStores = Array.from(db.objectStoreNames || []);
        try { db.close(); } catch (_) {}
        resolve({ ok: true, namespace, objectStores });
      };
      req.onupgradeneeded = () => { /* schema is operator-managed; we just probe */ };
    });
  };
}

export function makeStorageCacheHandler({ caches: cachesInjected = null } = {}) {
  return async (eff) => {
    const c = cachesInjected || (typeof caches !== "undefined" ? caches : null);
    if (!c?.open) return { ok: false, error: { code: "storage_cache.unavailable", message: "Storage.Cache: Cache API unavailable" } };
    const namespace = String(eff?.args?.namespace || "default");
    const cache = await c.open(namespace);
    const keys = await cache.keys();
    return { ok: true, namespace, entries: keys.length };
  };
}
