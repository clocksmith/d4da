// core/effects/handlers/file-extras.js
//
// Directory.Pick (showDirectoryPicker), Directory.Watch (streaming
// observer of directory contents), File.DragDrop (drop-zone receive),
// File.Handle (File Handling API: register + accept launches).

import { EffectStream } from "../effect-stream.js";

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makeDirectoryPickHandler({ window: winInjected = null } = {}) {
  return async () => {
    const w = winInjected || (typeof window !== "undefined" ? window : null);
    if (typeof w?.showDirectoryPicker !== "function") return { ok: false, error: { code: "directory_pick.unavailable", message: "Directory.Pick: showDirectoryPicker unavailable" } };
    const handle = await w.showDirectoryPicker();
    const entries = [];
    if (typeof handle?.values === "function") {
      for await (const entry of handle.values()) {
        entries.push({ name: entry.name, kind: entry.kind });
      }
    }
    return { ok: true, name: handle?.name || null, entries };
  };
}

export function makeDirectoryWatchHandler({ window: winInjected = null } = {}) {
  return async (eff) => {
    const w = winInjected || (typeof window !== "undefined" ? window : null);
    if (typeof w?.showDirectoryPicker !== "function") return { ok: false, error: { code: "directory_watch.unavailable", message: "Directory.Watch: showDirectoryPicker unavailable" } };
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Directory.Watch" });
    const handle = await w.showDirectoryPicker();
    let cancelled = false;
    const intervalMs = Math.max(500, Number(eff?.args?.intervalMs) || 5000);
    const seen = new Map();
    const tick = async () => {
      if (cancelled) return;
      try {
        const next = new Map();
        if (typeof handle?.values === "function") {
          for await (const entry of handle.values()) next.set(entry.name, entry.kind);
        }
        for (const [name, kind] of next) {
          if (!seen.has(name)) stream.emit({ kind: "added", at: new Date().toISOString(), name, entryKind: kind });
        }
        for (const name of seen.keys()) {
          if (!next.has(name)) stream.emit({ kind: "removed", at: new Date().toISOString(), name });
        }
        seen.clear();
        for (const [k, v] of next) seen.set(k, v);
      } catch (err) {
        stream.emitError({ message: String(err?.message || err) });
      }
      if (!cancelled) setTimeout(tick, intervalMs);
    };
    setTimeout(tick, 0);
    return { ok: true, stream, cancel: (reason = "cancel") => { cancelled = true; stream.close(reason); } };
  };
}

export function makeFileDragDropHandler({ document: docInjected = null } = {}) {
  return async (eff) => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    if (!doc) return { ok: false, error: { code: "file_dragdrop.unavailable", message: "File.DragDrop: document unavailable" } };
    const dropZoneId = String(eff?.args?.dropZoneId || "");
    const target = dropZoneId ? doc.getElementById(dropZoneId) : doc.body;
    if (!target) return { ok: false, error: { code: "file_dragdrop.no_target", message: `File.DragDrop: drop zone '${dropZoneId}' not found` } };
    return new Promise((resolve) => {
      const onDrop = (ev) => {
        ev.preventDefault();
        target.removeEventListener("drop", onDrop);
        target.removeEventListener("dragover", onDragOver);
        const files = Array.from(ev.dataTransfer?.files || []);
        resolve({ ok: true, files: files.map((f) => ({ name: f.name, mime: f.type, size: f.size })) });
      };
      const onDragOver = (ev) => ev.preventDefault();
      target.addEventListener("drop", onDrop);
      target.addEventListener("dragover", onDragOver);
    });
  };
}

export function makeFileHandleHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.launchQueue) return { ok: false, error: { code: "file_handle.unavailable", message: "File.Handle: navigator.launchQueue unavailable" } };
    return { ok: true, launchQueueAvailable: true };
  };
}
