/**
 * Seed Loader
 *
 * On first app load, seeds OPFS/DuckDB with pre-fetched historical data
 * bundled at build time. Transparent to the rest of the app — series IDs
 * are the sole dedup key, decoupled from how data was obtained.
 *
 * The room capture catalog supplies the release examples.
 * Run `npm run prepare:starters` to reconstruct public/data/seed.json offline.
 * The broader seed:generate command remains a separate origin acquisition tool.
 */

import type { DatabaseService } from '../lib/db';
import type { BiTemporalPoint } from '../lib/types';

export interface SeedEntry {
  /** Series ID — must match the ID produced by buildDataSources(). */
  id: string;
  /** Parallel timestamp array (Unix ms). */
  t: number[];
  /** Parallel value array. */
  v: number[];
  sourceHash?: string;
  attribution?: string;
  licenseUrl?: string;
}

interface SeedFile {
  version: number;
  generated: string;
  series: SeedEntry[];
}

let seedFilePromise: Promise<SeedFile | null> | null = null;

async function readSeedFile(): Promise<SeedFile | null> {
  if (!seedFilePromise) {
    seedFilePromise = fetch('/data/seed.json')
      .then(async (response) => response.ok ? await response.json() as SeedFile : null)
      .catch(() => null);
  }
  return seedFilePromise;
}

/**
 * Read a bundled example without writing it into the origin/cache namespace.
 * The caller must preserve the snapshot label throughout the result lifecycle.
 */
export async function getBundledSnapshot(seriesId: string): Promise<SeedEntry | null> {
  const seed = await readSeedFile();
  return seed?.series.find((entry) => entry.id === seriesId) ?? null;
}

export async function hasBundledSnapshots(): Promise<boolean> {
  const seed = await readSeedFile();
  return Boolean(seed?.series.length);
}

/**
 * Seeds the database from the bundled seed file if not already done.
 * Safe to call multiple times — idempotent via per-series existence check.
 *
 * Note: we don't gate on a localStorage marker because the DuckDB Wasm
 * instance may be ephemeral (in-memory) while localStorage persists,
 * causing the seed to be skipped on reload with an empty DB.
 * The per-series querySeries check is fast enough and always correct.
 */
export async function seedIfNeeded(db: DatabaseService): Promise<void> {
  try {
    const seed = await readSeedFile();
    if (!seed) return;
    if (!Array.isArray(seed.series) || seed.series.length === 0) return;

    const now = Date.now();

    for (const entry of seed.series) {
      if (!entry.id || !entry.t?.length) continue;

      // Dedup: series ID is the cache key — skip if data already exists.
      // This keeps pre-fetched data from overwriting user-fetched or P2P data.
      const existing = await db.querySeries(entry.id);
      if (existing.timestamps.length > 0) continue;

      const points: BiTemporalPoint[] = entry.t.map((t, i) => ({
        eventTime: t,
        ingestTime: now,
        value: entry.v[i] ?? 0,
      }));

      await db.insertPoints(points, entry.id);
    }
  } catch {
    // Non-critical — app works without seed data
  }
}
