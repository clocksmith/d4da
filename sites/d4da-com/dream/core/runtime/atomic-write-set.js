import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

// Build up a batch of file writes (JSON or raw bytes), then commit the whole
// batch atomically: every file is staged via tmp+rename so each individual
// write is POSIX-atomic, and if any write in the batch fails the previously
// committed files are restored from their pre-write snapshots.
//
// Use case: scripts/promote-model.js mutates a model file plus a cascade of
// lock files. A mid-cascade failure used to leave the repo half-promoted.
// Wrap the whole cascade in a write-set and you get all-or-nothing semantics.

export function createWriteSet() {
  return {
    operations: [],
    snapshots: new Map(), // absPath -> { existed, bytes }
    committed: []
  };
}

export function addJsonWrite(set, absPath, value) {
  if (!set || !Array.isArray(set.operations)) throw new Error("addJsonWrite: set required");
  if (typeof absPath !== "string" || !absPath.length) throw new Error("addJsonWrite: absPath required");
  set.operations.push({
    kind: "json",
    absPath,
    bytes: Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8")
  });
}

export function addBytesWrite(set, absPath, bytes) {
  if (!set || !Array.isArray(set.operations)) throw new Error("addBytesWrite: set required");
  if (!Buffer.isBuffer(bytes)) throw new Error("addBytesWrite: bytes must be a Buffer");
  set.operations.push({ kind: "bytes", absPath, bytes });
}

export function addCopy(set, absSrc, absDst) {
  if (!set || !Array.isArray(set.operations)) throw new Error("addCopy: set required");
  set.operations.push({ kind: "copy", absSrc, absPath: absDst });
}

async function snapshot(absPath) {
  try {
    const bytes = await fs.readFile(absPath);
    return { existed: true, bytes };
  } catch (err) {
    if (err && err.code === "ENOENT") return { existed: false, bytes: null };
    throw err;
  }
}

async function writeAtomically(absPath, bytes) {
  const dir = path.dirname(absPath);
  const base = path.basename(absPath);
  const tmp = path.join(dir, `.${base}.tmp.${crypto.randomBytes(8).toString("hex")}`);
  await fs.writeFile(tmp, bytes);
  try {
    await fs.rename(tmp, absPath);
  } catch (err) {
    try { await fs.unlink(tmp); } catch { /* tmp may already be gone */ }
    throw err;
  }
}

async function restore(absPath, snap) {
  if (!snap.existed) {
    try { await fs.unlink(absPath); } catch { /* nothing to undo */ }
    return;
  }
  await writeAtomically(absPath, snap.bytes);
}

export async function commitWriteSet(set, { dryRun = false } = {}) {
  if (!set || !Array.isArray(set.operations)) throw new Error("commitWriteSet: set required");
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      planned: set.operations.length,
      paths: set.operations.map((op) => op.absPath)
    };
  }

  const resolvedOps = [];
  for (const op of set.operations) {
    if (op.kind === "copy") {
      const bytes = await fs.readFile(op.absSrc);
      resolvedOps.push({ kind: "bytes", absPath: op.absPath, bytes });
    } else {
      resolvedOps.push(op);
    }
  }

  for (const op of resolvedOps) {
    if (set.snapshots.has(op.absPath)) continue;
    set.snapshots.set(op.absPath, await snapshot(op.absPath));
  }

  for (const op of resolvedOps) {
    try {
      await writeAtomically(op.absPath, op.bytes);
      set.committed.push(op.absPath);
    } catch (err) {
      const rollbackErrors = [];
      for (const written of set.committed.slice().reverse()) {
        try {
          await restore(written, set.snapshots.get(written));
        } catch (restoreErr) {
          rollbackErrors.push({ path: written, error: String(restoreErr?.message || restoreErr) });
        }
      }
      const summary = {
        ok: false,
        failedPath: op.absPath,
        failedKind: op.kind,
        error: String(err?.message || err),
        rolledBack: set.committed.length - rollbackErrors.length,
        rollbackErrors
      };
      set.committed = [];
      const out = new Error(`commitWriteSet: failed at ${op.absPath}: ${err?.message || err}`);
      out.summary = summary;
      throw out;
    }
  }

  return {
    ok: true,
    written: set.committed.length,
    paths: set.committed.slice()
  };
}
