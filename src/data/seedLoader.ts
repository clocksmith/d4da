/**
 * Seed Loader
 *
 * On first app load, seeds OPFS/DuckDB with pre-fetched historical data
 * bundled at build time. Transparent to the rest of the app — series IDs
 * are the sole dedup key, decoupled from how data was obtained.
 *
 * Run `npm run seed:generate` to regenerate public/data/seed.json.
 */

import type { DatabaseService } from '../lib/db';
import type { BiTemporalPoint } from '../lib/types';

interface SeedEntry {
  /** Series ID — must match the ID produced by buildDataSources(). */
  id: string;
  /** Parallel timestamp array (Unix ms). */
  t: number[];
  /** Parallel value array. */
  v: number[];
}

interface SeedFile {
  version: number;
  generated: string;
  series: SeedEntry[];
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
    const resp = await fetch('/data/seed.json');
    if (!resp.ok) return;

    const seed: SeedFile = await resp.json();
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
