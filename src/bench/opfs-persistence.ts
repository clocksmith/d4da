/**
 * OPFS Persistence Verification Benchmark
 *
 * Tests the critical path: data written to the database survives a simulated
 * browser refresh. This validates that OPFS/IndexedDB persistence is working
 * correctly for DuckDB-Wasm.
 *
 * Test sequence:
 *   1. Write known test data to a dedicated series
 *   2. Flush and terminate the database connection
 *   3. Create a fresh DatabaseService instance (simulates page reload)
 *   4. Query the data and verify integrity
 *   5. Report success/failure with timing metrics
 */
import { DatabaseService } from '../lib/db';
import { BiTemporalPoint } from '../lib/types';
import type { BenchmarkResult } from './opfs-throughput';

// Unique series ID to avoid conflicts with other benchmarks
const PERSISTENCE_SERIES_ID = 'bench_persistence_verify';

// Test data configuration
const TEST_ROW_COUNT = 1000;
const EXPECTED_CHECKSUM_SEED = 42; // Deterministic seed for verification

/**
 * Generate deterministic test data for verification.
 * Uses a simple PRNG seeded with EXPECTED_CHECKSUM_SEED to ensure
 * data can be reproduced and verified.
 */
function generateTestData(count: number, seed: number): BiTemporalPoint[] {
  const baseTime = 1700000000000; // Fixed base timestamp for reproducibility
  const points: BiTemporalPoint[] = [];

  // Simple mulberry32 PRNG for deterministic values
  let state = seed;
  const random = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    points.push({
      eventTime: baseTime + i * 1000,
      ingestTime: baseTime + i * 1000 + 100,
      value: random() * 1000,
      metadata: { idx: i, seed },
    });
  }

  return points;
}

/**
 * Compute a simple checksum over the retrieved data.
 * Verifies both row count and value integrity.
 */
function computeChecksum(timestamps: Float64Array, values: Float64Array): number {
  if (timestamps.length !== values.length) {
    return -1; // Invalid data
  }

  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    // Include both timestamp position and value in checksum
    sum += timestamps[i] * 0.000001 + values[i];
  }

  return sum;
}

export async function runPersistenceBenchmark(): Promise<BenchmarkResult> {
  const metrics: Record<string, number> = {};
  const startTotal = performance.now();

  try {
    // -------------------------------------------------------------------------
    // Phase 1: Write test data
    // -------------------------------------------------------------------------
    const db1 = new DatabaseService();
    await db1.init();

    // Clear any existing test data from previous runs
    await db1.clearSeries(PERSISTENCE_SERIES_ID);

    const testData = generateTestData(TEST_ROW_COUNT, EXPECTED_CHECKSUM_SEED);

    const writeStart = performance.now();
    await db1.insertPoints(testData, PERSISTENCE_SERIES_ID);
    await db1.flush(); // Ensure data is persisted
    metrics.writeDurationMs = performance.now() - writeStart;

    // Compute expected checksum from source data
    const expectedTimestamps = new Float64Array(testData.map((p) => p.eventTime));
    const expectedValues = new Float64Array(testData.map((p) => p.value));
    const expectedChecksum = computeChecksum(expectedTimestamps, expectedValues);
    metrics.expectedChecksum = expectedChecksum;

    // Verify immediate read works
    const immediateResult = await db1.querySeries(PERSISTENCE_SERIES_ID);
    if (immediateResult.timestamps.length !== TEST_ROW_COUNT) {
      return {
        name: 'OPFS Persistence Verification',
        success: false,
        metrics,
        error: `Pre-reload: Expected ${TEST_ROW_COUNT} rows, got ${immediateResult.timestamps.length}`,
      };
    }

    // -------------------------------------------------------------------------
    // Phase 2: Simulate reload by creating a fresh DatabaseService
    // -------------------------------------------------------------------------
    // Note: In a real browser, we cannot fully terminate the Worker from the
    // main thread without page navigation. However, creating a new DatabaseService
    // will create a new Worker and a new DuckDB connection, which reads from
    // the persisted IndexedDB storage. This is sufficient to verify persistence.
    const reloadStart = performance.now();
    const db2 = new DatabaseService();
    await db2.init();
    metrics.reloadDurationMs = performance.now() - reloadStart;

    // -------------------------------------------------------------------------
    // Phase 3: Verify data integrity after "reload"
    // -------------------------------------------------------------------------
    const verifyStart = performance.now();
    const result = await db2.querySeries(PERSISTENCE_SERIES_ID);
    metrics.verifyDurationMs = performance.now() - verifyStart;

    const retrievedCount = result.timestamps.length;
    metrics.retrievedRows = retrievedCount;

    if (retrievedCount !== TEST_ROW_COUNT) {
      return {
        name: 'OPFS Persistence Verification',
        success: false,
        metrics,
        error: `Row count mismatch: Expected ${TEST_ROW_COUNT}, got ${retrievedCount}`,
      };
    }

    // Verify data integrity via checksum
    const actualChecksum = computeChecksum(result.timestamps, result.values);
    metrics.actualChecksum = actualChecksum;

    // Allow small floating-point tolerance (0.01% of checksum)
    const checksumTolerance = Math.abs(expectedChecksum) * 0.0001;
    const checksumDiff = Math.abs(actualChecksum - expectedChecksum);
    metrics.checksumDiff = checksumDiff;

    if (checksumDiff > checksumTolerance) {
      return {
        name: 'OPFS Persistence Verification',
        success: false,
        metrics,
        error: `Checksum mismatch: Expected ${expectedChecksum.toFixed(2)}, got ${actualChecksum.toFixed(2)} (diff: ${checksumDiff.toFixed(4)})`,
      };
    }

    // Verify ordering (timestamps should be ascending)
    for (let i = 1; i < result.timestamps.length; i++) {
      if (result.timestamps[i] < result.timestamps[i - 1]) {
        return {
          name: 'OPFS Persistence Verification',
          success: false,
          metrics,
          error: `Data ordering violation at index ${i}`,
        };
      }
    }

    // -------------------------------------------------------------------------
    // Phase 4: Cleanup
    // -------------------------------------------------------------------------
    await db2.clearSeries(PERSISTENCE_SERIES_ID);

    metrics.totalDurationMs = performance.now() - startTotal;

    return {
      name: 'OPFS Persistence Verification',
      success: true,
      metrics,
      error: null,
    };
  } catch (err) {
    metrics.totalDurationMs = performance.now() - startTotal;
    return {
      name: 'OPFS Persistence Verification',
      success: false,
      metrics,
      error: `Exception: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
