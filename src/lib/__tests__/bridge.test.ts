/**
 * Bridge Module Unit Tests
 *
 * Tests for Arrow IPC helpers including Float64Array extraction,
 * data transformation, buffer handling, and transfer utilities.
 * Uses mocks for Arrow Table since full Arrow testing requires WASM.
 */

import { describe, it, expect } from 'vitest';
import { Table, Float64, Int64, vectorFromArray, tableFromArrays } from 'apache-arrow';

import {
  extractFloat64Column,
  packTransferable,
  extractRenderFrame,
  type TransferablePacket,
  type WorkerMessage,
  type QueryResultMessage,
} from '../bridge';

// =============================================================================
// Mock Arrow Table Utilities
// =============================================================================

interface MockVector {
  length: number;
  nullCount: number;
  get: (index: number) => number | bigint;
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
        data: [{ values }], length: values.length, nullCount: 0, get: i => values[i],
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
        data: chunks.map((values) => ({ values })), length: materialized.length, nullCount: 0, get: i => materialized[i],
        toArray: () => materialized,
      };
    },
  };
}

function assertArrayEqual(actual: ArrayLike<number>, expected: ArrayLike<number>): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i++) {
    expect(actual[i]).toBe(expected[i]);
  }
}

// =============================================================================
// Float64Array Extraction Tests
// =============================================================================

describe('Float64Array Extraction', () => {
  it('preserves actual Arrow validity, offsets, and multiple chunks', () => {
    const first = vectorFromArray([999, 2, null, 4, 888], new Float64()).slice(1, 4);
    const next = vectorFromArray([5, null, 7], new Float64());
    const table = new Table({ value: first.concat(next) });
    expect([...extractFloat64Column(table, 'value')]).toEqual([2, NaN, 4, 5, NaN, 7]);
    expect([...extractFloat64Column(tableFromArrays({ value: new Float64Array([1, 2, 3, 4]) }).slice(1, 3), 'value')]).toEqual([2, 3]);
  });

  it('rejects actual Arrow integers that cannot be rendered exactly', () => {
    const table = new Table({ value: vectorFromArray([BigInt(Number.MAX_SAFE_INTEGER) + 1n], new Int64()) });
    expect(() => extractFloat64Column(table, 'value')).toThrow('exceeds exact');
  });
  it('extractFloat64Column returns empty array for missing column', () => {
    const table = createMockTable({ price: new Float64Array([1, 2, 3]) });
    const result = extractFloat64Column(table as any, 'nonexistent');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(0);
  });

  it('extractFloat64Column returns empty array for null table', () => {
    const result = extractFloat64Column(null as any, 'price');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(0);
  });

  it('extractFloat64Column returns empty array for undefined table', () => {
    const result = extractFloat64Column(undefined as any, 'price');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(0);
  });

  it('extractFloat64Column extracts Float64Array column directly', () => {
    const expected = new Float64Array([1.5, 2.5, 3.5, 4.5]);
    const table = createMockTable({ price: expected });
    const result = extractFloat64Column(table as any, 'price');

    expect(result instanceof Float64Array).toBe(true);
    assertArrayEqual(result, expected);
  });

  it('extractFloat64Column converts BigInt64Array to Float64Array', () => {
    const bigIntData = new BigInt64Array([1000n, 2000n, 3000n, 4000n]);
    const table = createMockTable({ timestamp: bigIntData });
    const result = extractFloat64Column(table as any, 'timestamp');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(4);
    expect(result[0]).toBe(1000);
    expect(result[1]).toBe(2000);
    expect(result[2]).toBe(3000);
    expect(result[3]).toBe(4000);
  });

  it('extractFloat64Column handles large BigInt values', () => {
    const now = BigInt(Date.now());
    const bigIntData = new BigInt64Array([now, now + 1000n, now + 2000n]);
    const table = createMockTable({ timestamp: bigIntData });
    const result = extractFloat64Column(table as any, 'timestamp');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(3);
    expect(Math.abs(result[0] - Number(now)) < 1).toBe(true);
  });

  it('extractFloat64Column handles chunked data via toArray()', () => {
    const chunk1 = new Float64Array([1, 2]);
    const chunk2 = new Float64Array([3, 4]);
    const table = createChunkedMockTable({ price: [chunk1, chunk2] });
    const result = extractFloat64Column(table as any, 'price');

    expect(result instanceof Float64Array).toBe(true);
    expect(result.length).toBe(4);
    assertArrayEqual(result, new Float64Array([1, 2, 3, 4]));
  });

  it('extractFloat64Column handles single-element arrays', () => {
    const data = new Float64Array([42.5]);
    const table = createMockTable({ value: data });
    const result = extractFloat64Column(table as any, 'value');

    expect(result.length).toBe(1);
    expect(result[0]).toBe(42.5);
  });

  it('extractFloat64Column handles empty arrays', () => {
    const data = new Float64Array(0);
    const table = createMockTable({ value: data });
    const result = extractFloat64Column(table as any, 'value');

    expect(result.length).toBe(0);
  });
});

// =============================================================================
// Transferable Packet Tests
// =============================================================================

describe('Transferable Packet', () => {
  it('packTransferable creates packet with payload', () => {
    const data = new Float64Array([1, 2, 3, 4, 5]);
    const packet = packTransferable(data);

    expect(packet.payload).toBe(data);
  });

  it('packTransferable includes buffer in transfer array', () => {
    const data = new Float64Array([1, 2, 3, 4, 5]);
    const packet = packTransferable(data);

    expect(packet.transfer.length).toBe(1);
    expect(packet.transfer[0]).toBe(data.buffer);
  });

  it('packTransferable handles empty array', () => {
    const data = new Float64Array(0);
    const packet = packTransferable(data);

    expect(packet.payload.length).toBe(0);
    expect(packet.transfer.length).toBe(1);
  });

  it('packTransferable handles large array', () => {
    const size = 100000;
    const data = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      data[i] = i * 0.1;
    }
    const packet = packTransferable(data);

    expect(packet.payload.length).toBe(size);
    expect(packet.transfer[0].byteLength).toBe(size * 8);
  });

  it('TransferablePacket type structure', () => {
    const data = new Float64Array([1, 2, 3]);
    const packet: TransferablePacket<Float64Array> = packTransferable(data);

    expect('payload' in packet).toBe(true);
    expect('transfer' in packet).toBe(true);
    expect(Array.isArray(packet.transfer)).toBe(true);
    expect(packet.transfer[0] instanceof ArrayBuffer).toBe(true);
  });
});

// =============================================================================
// Render Frame Extraction Tests
// =============================================================================

describe('Render Frame Extraction', () => {
  it('extractRenderFrame extracts both columns', () => {
    const timestamps = new Float64Array([1000, 2000, 3000]);
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ time: timestamps, price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertArrayEqual(frame.t, timestamps);
    assertArrayEqual(frame.v, values);
  });

  it('extractRenderFrame handles missing time column', () => {
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    expect(frame.t.length).toBe(0);
    assertArrayEqual(frame.v, values);
  });

  it('extractRenderFrame handles missing value column', () => {
    const timestamps = new Float64Array([1000, 2000, 3000]);
    const table = createMockTable({ time: timestamps });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    assertArrayEqual(frame.t, timestamps);
    expect(frame.v.length).toBe(0);
  });

  it('extractRenderFrame handles both columns missing', () => {
    const table = createMockTable({});

    const frame = extractRenderFrame(table as any, 'time', 'price');

    expect(frame.t.length).toBe(0);
    expect(frame.v.length).toBe(0);
  });

  it('extractRenderFrame converts BigInt timestamps', () => {
    const timestamps = new BigInt64Array([1000n, 2000n, 3000n]);
    const values = new Float64Array([10.5, 20.5, 30.5]);
    const table = createMockTable({ time: timestamps, price: values });

    const frame = extractRenderFrame(table as any, 'time', 'price');

    expect(frame.t instanceof Float64Array).toBe(true);
    expect(frame.t[0]).toBe(1000);
    expect(frame.t[1]).toBe(2000);
    expect(frame.t[2]).toBe(3000);
  });

  it('extractRenderFrame with arbitrary column names', () => {
    const data1 = new Float64Array([1, 2, 3]);
    const data2 = new Float64Array([4, 5, 6]);
    const table = createMockTable({ col_a: data1, col_b: data2 });

    const frame = extractRenderFrame(table as any, 'col_a', 'col_b');

    assertArrayEqual(frame.t, data1);
    assertArrayEqual(frame.v, data2);
  });
});

// =============================================================================
// Worker Message Types Tests
// =============================================================================

describe('Worker Message Types', () => {
  it('WorkerMessage type supports query_result', () => {
    const msg: WorkerMessage = {
      type: 'query_result',
      id: 'test-123',
      data: { foo: 'bar' },
    };

    expect(msg.type).toBe('query_result');
    expect(msg.id).toBe('test-123');
  });

  it('WorkerMessage type supports error', () => {
    const msg: WorkerMessage = {
      type: 'error',
      id: 'test-456',
      error: 'Something went wrong',
    };

    expect(msg.type).toBe('error');
    expect(msg.error).toBe('Something went wrong');
  });

  it('WorkerMessage type supports storage_info', () => {
    const msg: WorkerMessage = {
      type: 'storage_info',
      id: 'test-789',
      data: { totalBytes: 1024 },
    };

    expect(msg.type).toBe('storage_info');
  });

  it('QueryResultMessage includes Float64Arrays', () => {
    const timestamps = new Float64Array([1, 2, 3]);
    const values = new Float64Array([4, 5, 6]);

    const msg: QueryResultMessage = {
      type: 'query_result',
      id: 'query-001',
      timestamps,
      values,
    };

    expect(msg.type).toBe('query_result');
    assertArrayEqual(msg.timestamps, timestamps);
    assertArrayEqual(msg.values, values);
  });
});

// =============================================================================
// Buffer Handling Tests
// =============================================================================

describe('Buffer Handling', () => {
  it('Float64Array buffer is accessible', () => {
    const data = new Float64Array([1, 2, 3, 4]);
    const buffer = data.buffer;

    expect(buffer instanceof ArrayBuffer).toBe(true);
    expect(buffer.byteLength).toBe(32);
  });

  it('Multiple Float64Arrays can share buffer via view', () => {
    const buffer = new ArrayBuffer(64);
    const view1 = new Float64Array(buffer, 0, 4);
    const view2 = new Float64Array(buffer, 32, 4);

    view1[0] = 1.5;
    view2[0] = 2.5;

    expect(view1[0]).toBe(1.5);
    expect(view2[0]).toBe(2.5);
    expect(view1.buffer).toBe(view2.buffer);
  });

  it('Buffer byteOffset is preserved', () => {
    const buffer = new ArrayBuffer(64);
    const view = new Float64Array(buffer, 16, 4);

    expect(view.byteOffset).toBe(16);
    expect(view.length).toBe(4);
  });

  it('Transferable buffers are detachable concept', () => {
    const data = new Float64Array([1, 2, 3]);
    const packet = packTransferable(data);

    const buffer = packet.transfer[0];
    expect(buffer instanceof ArrayBuffer).toBe(true);
    expect(buffer.byteLength).toBe(24);
  });

  it('Empty Float64Array has zero-byte buffer', () => {
    const data = new Float64Array(0);
    expect(data.buffer.byteLength).toBe(0);
  });

  it('BigInt64Array to Float64Array conversion preserves precision', () => {
    const safeIntegers = new BigInt64Array([
      BigInt(Number.MIN_SAFE_INTEGER),
      0n,
      BigInt(Number.MAX_SAFE_INTEGER),
    ]);

    const float64 = new Float64Array(safeIntegers.length);
    for (let i = 0; i < safeIntegers.length; i++) {
      float64[i] = Number(safeIntegers[i]);
    }

    expect(float64[0]).toBe(Number.MIN_SAFE_INTEGER);
    expect(float64[1]).toBe(0);
    expect(float64[2]).toBe(Number.MAX_SAFE_INTEGER);
  });
});

// =============================================================================
// Data Transformation Tests
// =============================================================================

describe('Data Transformation', () => {
  it('Float64Array preserves decimal precision', () => {
    const original = [1.123456789, 2.987654321, 3.141592653];
    const data = new Float64Array(original);

    for (let i = 0; i < original.length; i++) {
      expect(data[i]).toBe(original[i]);
    }
  });

  it('Float64Array handles special values', () => {
    const data = new Float64Array([
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.MAX_VALUE,
      Number.MIN_VALUE,
      0,
      -0,
    ]);

    expect(data[0]).toBe(Number.POSITIVE_INFINITY);
    expect(data[1]).toBe(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(data[2])).toBe(true);
    expect(data[3]).toBe(Number.MAX_VALUE);
    expect(data[4]).toBe(Number.MIN_VALUE);
    expect(data[5]).toBe(0);
    expect(Object.is(data[6], -0)).toBe(true);
  });

  it('Float64Array subarray creates view without copy', () => {
    const original = new Float64Array([1, 2, 3, 4, 5]);
    const view = original.subarray(1, 4);

    expect(view.length).toBe(3);
    assertArrayEqual(view, new Float64Array([2, 3, 4]));

    view[0] = 99;
    expect(original[1]).toBe(99);
  });

  it('Float64Array slice creates copy', () => {
    const original = new Float64Array([1, 2, 3, 4, 5]);
    const copy = original.slice(1, 4);

    expect(copy.length).toBe(3);
    assertArrayEqual(copy, new Float64Array([2, 3, 4]));

    copy[0] = 99;
    expect(original[1]).toBe(2);
  });

  it('TypedArray set() for efficient bulk copy', () => {
    const dest = new Float64Array(5);
    const src = new Float64Array([10, 20, 30]);

    dest.set(src, 1);

    assertArrayEqual(dest, new Float64Array([0, 10, 20, 30, 0]));
  });
});

// =============================================================================
// Edge Cases and Error Handling Tests
// =============================================================================

describe('Edge Cases and Error Handling', () => {
  it('extractFloat64Column with table missing getChild method', () => {
    const badTable = {} as any;
    const result = extractFloat64Column(badTable, 'col');

    expect(result.length).toBe(0);
  });

  it('extractFloat64Column with vector missing data property', () => {
    const table = {
      getChild: () => ({
        length: 3, nullCount: 0,
        toArray: () => new Float64Array([1, 2, 3]),
      }),
    } as any;

    const result = extractFloat64Column(table, 'col');

    expect(result.length).toBe(3);
  });

  it('packTransferable with typed array from sliced buffer', () => {
    const buffer = new ArrayBuffer(80);
    const view = new Float64Array(buffer, 16, 6);
    view[0] = 100;
    view[5] = 600;

    const packet = packTransferable(view);

    expect(packet.transfer[0] === buffer).toBe(true);
    expect(packet.payload[0]).toBe(100);
    expect(packet.payload[5]).toBe(600);
  });

  it('Large dataset extraction simulation', () => {
    const size = 50000;
    const timestamps = new Float64Array(size);
    const values = new Float64Array(size);

    for (let i = 0; i < size; i++) {
      timestamps[i] = Date.now() + i * 1000;
      values[i] = Math.random() * 100;
    }

    const table = createMockTable({ ts: timestamps, val: values });
    const frame = extractRenderFrame(table as any, 'ts', 'val');

    expect(frame.t.length).toBe(size);
    expect(frame.v.length).toBe(size);
    expect(frame.t[0]).toBe(timestamps[0]);
    expect(frame.v[size - 1]).toBe(values[size - 1]);
  });

  it('Concurrent packet creation', () => {
    const data1 = new Float64Array([1, 2, 3]);
    const data2 = new Float64Array([4, 5, 6]);
    const data3 = new Float64Array([7, 8, 9]);

    const packet1 = packTransferable(data1);
    const packet2 = packTransferable(data2);
    const packet3 = packTransferable(data3);

    expect(packet1.transfer[0] !== packet2.transfer[0]).toBe(true);
    expect(packet2.transfer[0] !== packet3.transfer[0]).toBe(true);

    expect(packet1.payload[0]).toBe(1);
    expect(packet2.payload[0]).toBe(4);
    expect(packet3.payload[0]).toBe(7);
  });
});
