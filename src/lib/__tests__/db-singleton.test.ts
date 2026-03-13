/**
 * Database Singleton Unit Tests
 *
 * Tests for the database singleton pattern:
 * - getDatabaseService() returns same instance
 * - isDatabaseReady() reflects state correctly
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub Worker for Node test environment (DatabaseService constructor uses `new Worker(...)`)
beforeAll(() => {
  vi.stubGlobal('Worker', class MockWorker {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    postMessage(_data: unknown, _transfer?: Transferable[]): void {}
    terminate(): void {}
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import { getDatabaseService, isDatabaseReady } from '../db-singleton';
import { DatabaseService } from '../db';

// =============================================================================
// Tests: getDatabaseService
// =============================================================================

describe('getDatabaseService', () => {
  it('should return DatabaseService instance', () => {
    const service = getDatabaseService();
    expect(service).toBeDefined();
    expect(service instanceof DatabaseService).toBe(true);
  });

  it('should return same instance on multiple calls', () => {
    const service1 = getDatabaseService();
    const service2 = getDatabaseService();
    const service3 = getDatabaseService();

    expect(service1).toBe(service2);
    expect(service2).toBe(service3);
  });

  it('instance should be stable across test runs', () => {
    const firstRef = getDatabaseService();

    for (let i = 0; i < 100; i++) {
      const ref = getDatabaseService();
      expect(ref).toBe(firstRef);
    }
  });
});

// =============================================================================
// Tests: isDatabaseReady
// =============================================================================

describe('isDatabaseReady', () => {
  it('should return true after getDatabaseService called', () => {
    getDatabaseService();

    const ready = isDatabaseReady();
    expect(ready).toBe(true);
  });

  it('should return boolean', () => {
    const ready = isDatabaseReady();
    expect(typeof ready).toBe('boolean');
  });
});

// =============================================================================
// Tests: Singleton Pattern Integrity
// =============================================================================

describe('Singleton Pattern Integrity', () => {
  it('DatabaseService methods should be accessible', () => {
    const service = getDatabaseService();

    expect(typeof service.init === 'function').toBe(true);
    expect(typeof service.insertPoints === 'function').toBe(true);
    expect(typeof service.querySeries === 'function').toBe(true);
  });

  it('should maintain state across calls', () => {
    const service1 = getDatabaseService();
    const service2 = getDatabaseService();

    expect(service1 === service2).toBe(true);
  });
});
