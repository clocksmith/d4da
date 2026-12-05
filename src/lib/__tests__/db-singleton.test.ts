/**
 * Database Singleton Unit Tests
 *
 * Tests for the database singleton pattern:
 * - getDatabaseService() returns same instance
 * - isDatabaseReady() reflects state correctly
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Only the singleton allocation contract uses this stub; browser tests qualify durable worker behavior.
beforeAll(() => {
  vi.stubGlobal('Worker', class MockWorker {
    onmessage = null; postMessage() {} terminate() {}
    onerror: ((e: ErrorEvent) => void) | null = null;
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

it('seals new work immediately and shares a single detach between callers', async () => {
  const messages: { id: string; type: string }[] = [];
  let reply: (data: unknown) => void = () => {};
  vi.stubGlobal('Worker', class {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror = null;
    constructor() { reply = data => this.onmessage?.({ data }); }
    postMessage(message: { id: string; type: string }) { messages.push(message); }
    terminate() {}
  });
  const client = new DatabaseService();
  try {
    const closing = client.close();
    expect(client.close()).toBe(closing);
    await expect(client.init()).rejects.toThrow('closed');
    await expect(client.flush()).rejects.toThrow('closed');
    expect(messages.map(message => message.type)).toEqual(['detach']);
    reply({ id: messages[0]!.id, type: 'detached' });
    await closing;
  } finally {
    vi.unstubAllGlobals();
  }
});
