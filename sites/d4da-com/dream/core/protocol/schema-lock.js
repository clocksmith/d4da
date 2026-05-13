import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { sha256HexBytes } from "../util/hash.js";

const DEFAULT_LOCK_PATH = resolve(import.meta.dirname, "../../protocol/schema-lock.json");

export async function readSchemaLock(lockPath = DEFAULT_LOCK_PATH) {
  const text = await readFile(lockPath, "utf8");
  return JSON.parse(text);
}

export async function verifySchemasLocked(lockPath = DEFAULT_LOCK_PATH) {
  const lock = await readSchemaLock(lockPath);
  const lockDir = dirname(lockPath);
  const schemasDir = resolve(lockDir, lock.schemasDir);
  const failures = [];

  for (const entry of lock.schemas ?? []) {
    const path = resolve(schemasDir, entry.file);
    const bytes = await readFile(path);
    const got = sha256HexBytes(bytes);
    if (got !== entry.sha256) {
      failures.push({ file: entry.file, expected: entry.sha256, got });
    }
  }

  return { ok: failures.length === 0, failures, lock };
}
