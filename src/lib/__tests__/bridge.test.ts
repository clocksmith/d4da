/**
 * Bridge Module Unit Tests
 *
 * Tests for Arrow IPC helpers including Float64Array extraction,
 * data transformation, buffer handling, and transfer utilities.
 * Uses mocks for Arrow Table since full Arrow testing requires WASM.
 */

import {
  extractFloat64Column,
  packTransferable,
  extractRenderFrame,
  type TransferablePacket,
  type WorkerMessage,
  type QueryResultMessage,
} from '../bridge';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertArrayEqual(actual: ArrayLike<number>, expected: ArrayLike<number>, message?: string): void {
  if (actual.length !== expected.length) {
    throw new Error(message ?? `Array length mismatch: expected ${expected.length}, got ${actual.length}`);
  }
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(message ?? `Array mismatch at index ${i}: expected ${expected[i]}, got ${actual[i]}`);
    }
  }
}

// =============================================================================
// Mock Arrow Table Utilities
// =============================================================================

interface MockVector {
  data?: { values: Float64Array | BigInt64Array }[];
  toArray: () => Float64Array | BigInt64Array;
}

interface MockTable {
  getChild: (name: string) => MockVector | null;
}

function createMockTable(columns: Record<string, Float64Array | BigInt64Array | null>): MockTable {
  return {
    getChild: (name: string): MockVector | null => {
      const values = columns[name];
      if (values === null || values === undefined) {
        return null;
      }
      return {
        data: [{ values }],
        toArray: () => values,
      };
    },
  };
}

function createChunkedMockTable(columns: Record<string, (Float64Array | BigInt64Array)[]>): MockTable {
  return {
    getChild: (name: string): MockVector | null => {
      const chunks = columns[name];
      if (!chunks || chunks.length === 0) {
        return null;
      }
      // Simulate chunked data by having multiple data entries
      // toArray() should materialize all chunks into one array
      const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const materialized = new Float64Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        for (let i = 0; i < chunk.length; i++) {
          materialized[offset + i] = Number(chunk[i]);
        }
        offset += chunk.length;
      }
      return {
        data: chunks.map((values) => ({ values })),
        toArray: () => materialized,
      };
    },
  };
}

// =============================================================================
// Float64Array Extraction Tests
// =============================================================================

async function runExtractionTests(): Promise<void> {
  await test('extractFloat64Column returns empty array for missing column', () => {
    const table = createMockTable({ price: new Float64Array([1, 2, 3]) });
    const result = extractFloat64Column(table as any, 'nonexistent');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 0, 'Should be empty');
  });

  await test('extractFloat64Column returns empty array for null table', () => {
    const result = extractFloat64Column(null as any, 'price');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 0, 'Should be empty');
  });

  await test('extractFloat64Column returns empty array for undefined table', () => {
    const result = extractFloat64Column(undefined as any, 'price');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 0, 'Should be empty');
  });

  await test('extractFloat64Column extracts Float64Array column directly', () => {
    const expected = new Float64Array([1.5, 2.5, 3.5, 4.5]);
    const table = createMockTable({ price: expected });
    const result = extractFloat64Column(table as any, 'price');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertArrayEqual(result, expected);
  });

  await test('extractFloat64Column converts BigInt64Array to Float64Array', () => {
    const bigIntData = new BigInt64Array([1000n, 2000n, 3000n, 4000n]);
    const table = createMockTable({ timestamp: bigIntData });
    const result = extractFloat64Column(table as any, 'timestamp');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 4);
    assertEqual(result[0], 1000);
    assertEqual(result[1], 2000);
    assertEqual(result[2], 3000);
    assertEqual(result[3], 4000);
  });

  await test('extractFloat64Column handles large BigInt values', () => {
    // Test with timestamp-like values (milliseconds since epoch)
    const now = BigInt(Date.now());
    const bigIntData = new BigInt64Array([now, now + 1000n, now + 2000n]);
    const table = createMockTable({ timestamp: bigIntData });
    const result = extractFloat64Column(table as any, 'timestamp');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 3);
    // Verify conversion preserves values (within floating point precision)
    assert(Math.abs(result[0] - Number(now)) < 1, 'Should preserve large BigInt value');
  });

  await test('extractFloat64Column handles chunked data via toArray()', () => {
    const chunk1 = new Float64Array([1, 2]);
    const chunk2 = new Float64Array([3, 4]);
    const table = createChunkedMockTable({ price: [chunk1, chunk2] });
    const result = extractFloat64Column(table as any, 'price');

    assert(result instanceof Float64Array, 'Should return Float64Array');
    assertEqual(result.length, 4);
    assertArrayEqual(result, new Float64Array([1, 2, 3, 4]));
  });

  await test('extractFloat64Column handles single-element arrays', () => {
    const data = new Float64Array([42.5]);
    const table = createMockTable({ value: data });
    const result = extractFloat64Column(table as any, 'value');

    assertEqual(result.length, 1);
    assertEqual(result[0], 42.5);
  });

  await test('extractFloat64Column handles empty arrays', () => {
    const data = new Float64Array(0);
    const table = createMockTable({ value: data });
    const result = extractFloat64Column(table as any, 'value');

    assertEqual(result.length, 0);
  });
}

// =============================================================================
// Transferable Packet Tests
// =============================================================================

async function runTransferableTests(): Promise<void> {
  await test('packTransferable creates packet with payload', () => {
    const data = new Float64Array([1, 2, 3, 4, 5]);
    const packet = packTransferable(data);

    assertEqual(packet.payload, data, 'Payload should reference original data');
  });

  await test('packTransferable includes buffer in transfer array', () => {
    const data = new Float64Array([1, 2, 3, 4, 5]);
    const packet = packTransferable(data);

    assertEqual(packet.transfer.length, 1, 'Should have one transfer buffer');
    assertEqual(packet.transfer[0], data.buffer, 'Transfer should include data buffer');
  });

  await test('packTransferable handles empty array', () => {
    const data = new Float64Array(0);
    const packet = packTransferable(data);

    assertEqual(packet.payload.length, 0);
    assertEqual(packet.transfer.length, 1);
  });

  await test('packTransferable handles large array', () => {
    const size = 100000;
    const data = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      data[i] = i * 0.1;
    }
    const packet = packTransferable(data);

    assertEqual(packet.payload.length, size);
    assertEqual(packet.transfer[0].byteLength, size * 8); // Float64 = 8 bytes
  });

  await test('TransferablePacket type structure', () => {
    const data = new Float64Array([1, 2, 3]);
    const packet: TransferablePacket<Float64Array> = packTransferable(data);

    // Verify type structure
    assert('payload' in packet, 'Should have payload property');
    assert('transfer' in packet, 'Should have transfer property');
    assert(Array.isArray(packet.transfer), 'Transfer should be array');
    assert(packet.transfer[0] instanceof ArrayBuffer, 'Transfer should contain ArrayBuffer');
  });
}

// =============================================================================
// Render Frame Extraction Tests
// =============================================================================

async function runRenderFrameTests(): Promise<void> {
  await test('extractRenderFrame extracts both columns', () => {
    const timestamps = new Float64Array([1000, 2000, 3000]);
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ time: timestamps, price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertArrayEqual(frame.t, timestamps);
    assertArrayEqual(frame.v, values);
  });

  await test('extractRenderFrame handles missing time column', () => {
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertEqual(frame.t.length, 0, 'Should return empty time array');
    assertArrayEqual(frame.v, values);
  });

  await test('extractRenderFrame handles missing value column', () => {
    const timestamps = new Float64Array([1000, 2000, 3000]);
    const table = createMockTable({ time: timestamps });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertArrayEqual(frame.t, timestamps);
    assertEqual(frame.v.length, 0, 'Should return empty value array');
  });

  await test('extractRenderFrame handles both columns missing', () => {
    const table = createMockTable({});

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertEqual(frame.t.length, 0);
    assertEqual(frame.v.length, 0);
  });

  await test('extractRenderFrame converts BigInt timestamps', () => {
    const timestamps = new BigInt64Array([1000n, 2000n, 3000n]);
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ time: timestamps, price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assert(frame.t instanceof Float64Array, 'Timestamps should be Float64Array');
    assertEqual(frame.t[0], 1000);
    assertEqual(frame.t[1], 2000);
    assertEqual(frame.t[2], 3000);
  });

  await test('extractRenderFrame with arbitrary column names', () => {
    const data1 = new Float64Array([1, 2, 3]);
    const data2 = new Float64Array([4, 5, 6]);
    const table = createMockTable({ col_a: data1, col_b: data2 });

    const frame = extractRenderFrame(table as any, 'col_a', 'col_b');

    assertArrayEqual(frame.t, data1);
    assertArrayEqual(frame.v, data2);
  });
}

// =============================================================================
// Worker Message Types Tests
// =============================================================================

async function runMessageTypeTests(): Promise<void> {
  await test('WorkerMessage type supports query_result', () => {
    const msg: WorkerMessage = {
      type: 'query_result',
      id: 'test-123',
      data: { foo: 'bar' },
    };

    assertEqual(msg.type, 'query_result');
    assertEqual(msg.id, 'test-123');
  });

  await test('WorkerMessage type supports error', () => {
    const msg: WorkerMessage = {
      type: 'error',
      id: 'test-456',
      error: 'Something went wrong',
    };

    assertEqual(msg.type, 'error');
    assertEqual(msg.error, 'Something went wrong');
  });

  await test('WorkerMessage type supports storage_info', () => {
    const msg: WorkerMessage = {
      type: 'storage_info',
      id: 'test-789',
      data: { totalBytes: 1024 },
    };

    assertEqual(msg.type, 'storage_info');
  });

  await test('QueryResultMessage includes Float64Arrays', () => {
    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([4, 5, 6]);

    const msg: QueryResultMessage = {
      type: 'query_result',
      id: 'query-001',
      timestamps,
      values,
    };

    assertEqual(msg.type, 'query_result');
    assertArrayEqual(msg.timestamps, timestamps);
    assertArrayEqual(msg.values, values);
  });
}

// =============================================================================
// Buffer Handling Tests
// =============================================================================

async function runBufferTests(): Promise<void> {
  await test('Float64Array buffer is accessible', () => {
    const data = new Float64Array([1, 2, 3, 4]);
    const buffer = data.buffer;

    assert(buffer instanceof ArrayBuffer, 'Buffer should be ArrayBuffer');
    assertEqual(buffer.byteLength, 32); // 4 elements * 8 bytes
  });

  await test('Multiple Float64Arrays can share buffer via view', () => {
    const buffer = new ArrayBuffer(64);
    const view1 = new Float64Array(buffer, 0, 4);
    const view2 = new Float64Array(buffer, 32, 4);

    view1[0] = 1.5;
    view2[0] = 2.5;

    assertEqual(view1[0], 1.5);
    assertEqual(view2[0], 2.5);
    assertEqual(view1.buffer, view2.buffer, 'Should share same buffer');
  });

  await test('Buffer byteOffset is preserved', () => {
    const buffer = new ArrayBuffer(64);
    const view = new Float64Array(buffer, 16, 4);

    assertEqual(view.byteOffset, 16);
    assertEqual(view.length, 4);
  });

  await test('Transferable buffers are detachable concept', () => {
    // Simulate transfer preparation - verify buffer can be listed for transfer
    const data = new Float64Array([1, 2, 3]);
    const packet = packTransferable(data);

    // The buffer should be suitable for postMessage transfer
    const buffer = packet.transfer[0];
    assert(buffer instanceof ArrayBuffer, 'Should be valid ArrayBuffer');
    assertEqual(buffer.byteLength, 24); // 3 * 8 bytes
  });

  await test('Empty Float64Array has zero-byte buffer', () => {
    const data = new Float64Array(0);
    assertEqual(data.buffer.byteLength, 0);
  });

  await test('BigInt64Array to Float64Array conversion preserves precision', () => {
    // Values within safe integer range should convert exactly
    const safeIntegers = new BigInt64Array([
      BigInt(Number.MIN_SAFE_INTEGER),
      0n,
      BigInt(Number.MAX_SAFE_INTEGER),
    ]);

    const float64 = new Float64Array(safeIntegers.length);
    for (let i = 0; i < safeIntegers.length; i++) {
      float64[i] = Number(safeIntegers[i]);
    }

    assertEqual(float64[0], Number.MIN_SAFE_INTEGER);
    assertEqual(float64[1], 0);
    assertEqual(float64[2], Number.MAX_SAFE_INTEGER);
  });
}

// =============================================================================
// Data Transformation Tests
// =============================================================================

async function runTransformationTests(): Promise<void> {
  await test('Float64Array preserves decimal precision', () => {
    const original = [1.123456789, 2.987654321, 3.141592653];
    const data = new Float64Array(original);

    for (let i = 0; i < original.length; i++) {
      assertEqual(data[i], original[i]);
    }
  });

  await test('Float64Array handles special values', () => {
    const data = new Float64Array([
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.MAX_VALUE,
      Number.MIN_VALUE,
      0,
      -0,
    ]);

    assertEqual(data[0], Number.POSITIVE_INFINITY);
    assertEqual(data[1], Number.NEGATIVE_INFINITY);
    assert(Number.isNaN(data[2]), 'Should preserve NaN');
    assertEqual(data[3], Number.MAX_VALUE);
    assertEqual(data[4], Number.MIN_VALUE);
    assertEqual(data[5], 0);
    assertEqual(Object.is(data[6], -0), true, 'Should preserve negative zero');
  });

  await test('Float64Array subarray creates view without copy', () => {
    const original = new Float64Array([1, 2, 3, 4, 5]);
    const view = original.subarray(1, 4);

    assertEqual(view.length, 3);
    assertArrayEqual(view, new Float64Array([2, 3, 4]));

    // Modifying view affects original
    view[0] = 99;
    assertEqual(original[1], 99);
  });

  await test('Float64Array slice creates copy', () => {
    const original = new Float64Array([1, 2, 3, 4, 5]);
    const copy = original.slice(1, 4);

    assertEqual(copy.length, 3);
    assertArrayEqual(copy, new Float64Array([2, 3, 4]));

    // Modifying copy does not affect original
    copy[0] = 99;
    assertEqual(original[1], 2, 'Original should be unchanged');
  });

  await test('TypedArray set() for efficient bulk copy', () => {
    const dest = new Float64Array(5);
    const src = new Float64Array([10, 20, 30]);

    dest.set(src, 1);

    assertArrayEqual(dest, new Float64Array([0, 10, 20, 30, 0]));
  });
}

// =============================================================================
// Edge Cases and Error Handling Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('extractFloat64Column with table missing getChild method', () => {
    const badTable = {} as any;
    const result = extractFloat64Column(badTable, 'col');

    assertEqual(result.length, 0, 'Should return empty array for invalid table');
  });

  await test('extractFloat64Column with vector missing data property', () => {
    const table = {
      getChild: () => ({
        toArray: () => new Float64Array([1, 2, 3]),
      }),
    } as any;

    const result = extractFloat64Column(table, 'col');

    // Should fall through to toArray()
    assertEqual(result.length, 3);
  });

  await test('packTransferable with typed array from sliced buffer', () => {
    const buffer = new ArrayBuffer(80);
    const view = new Float64Array(buffer, 16, 6);
    view[0] = 100;
    view[5] = 600;

    const packet = packTransferable(view);

    // The transfer array gets the underlying buffer, not a new one
    assert(packet.transfer[0] === buffer, 'Should reference original buffer');
    assertEqual(packet.payload[0], 100);
    assertEqual(packet.payload[5], 600);
  });

  await test('Large dataset extraction simulation', () => {
    const size = 50000;
    const timestamps = new Float64Array(size);
    const values = new Float64Array(size);

    for (let i = 0; i < size; i++) {
      timestamps[i] = Date.now() + i * 1000;
      values[i] = Math.random() * 100;
    }

    const table = createMockTable({ ts: timestamps, val: values });
    const frame = extractRenderFrame(table as any, 'ts', 'val');

    assertEqual(frame.t.length, size);
    assertEqual(frame.v.length, size);
    assertEqual(frame.t[0], timestamps[0]);
    assertEqual(frame.v[size - 1], values[size - 1]);
  });

  await test('Concurrent packet creation', () => {
    const data1 = new Float64Array([1, 2, 3]);
    const data2 = new Float64Array([4, 5, 6]);
    const data3 = new Float64Array([7, 8, 9]);

    const packet1 = packTransferable(data1);
    const packet2 = packTransferable(data2);
    const packet3 = packTransferable(data3);

    // Each packet should have independent transfers
    assert(packet1.transfer[0] !== packet2.transfer[0], 'Buffers should be independent');
    assert(packet2.transfer[0] !== packet3.transfer[0], 'Buffers should be independent');

    assertEqual(packet1.payload[0], 1);
    assertEqual(packet2.payload[0], 4);
    assertEqual(packet3.payload[0], 7);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllBridgeTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Bridge Module Tests ===\n');

  console.log('--- Float64Array Extraction Tests ---');
  await runExtractionTests();

  console.log('\n--- Transferable Packet Tests ---');
  await runTransferableTests();

  console.log('\n--- Render Frame Extraction Tests ---');
  await runRenderFrameTests();

  console.log('\n--- Worker Message Type Tests ---');
  await runMessageTypeTests();

  console.log('\n--- Buffer Handling Tests ---');
  await runBufferTests();

  console.log('\n--- Data Transformation Tests ---');
  await runTransformationTests();

  console.log('\n--- Edge Cases and Error Handling Tests ---');
  await runEdgeCaseTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runBridgeTests = runAllBridgeTests;
}
