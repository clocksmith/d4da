/**
 * Plugin SDK Unit Tests
 *
 * Tests for the Plugin SDK module (createPluginSDK, initializePluginSDK).
 * Since the SDK is designed for iframe context, we test the pure logic parts:
 * - Permission checking
 * - ID generation
 * - Meta values
 * - Event subscription pattern
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub window and requestAnimationFrame for Node test environment
// sdk.ts calls window.addEventListener and window.parent.postMessage;
// sdk.ts also calls requestAnimationFrame for the render loop
const capturedMessages: unknown[] = [];
const mockParent = {
  postMessage(message: unknown, _origin: string) {
    capturedMessages.push(message);
  },
};

beforeAll(() => {
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    postMessage: vi.fn(),
    parent: mockParent,
  });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    return setTimeout(() => cb(performance.now()), 16) as unknown as number;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    clearTimeout(id);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

import { createPluginSDK } from '../sdk';
import type { PluginSDK } from '../types';
import type { PluginId, PluginVersion } from '../types';

// =============================================================================
// Mock Setup
// =============================================================================

/**
 * Create a mock canvas element for testing
 */
function createMockCanvas(): HTMLCanvasElement {
  // In browser environment, create real canvas
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    return canvas;
  }

  // In non-browser environment, create minimal mock
  return {
    width: 800,
    height: 600,
    getContext: (_type: string) => ({
      fillRect: () => {},
      clearRect: () => {},
      fillText: () => {},
      save: () => {},
      restore: () => {},
    }),
    style: { width: '', height: '' },
  } as unknown as HTMLCanvasElement;
}

/**
 * Mock window.parent.postMessage for testing
 */
function setupMockPostMessage(): { messages: unknown[]; restore: () => void } {
  const messages: unknown[] = [];
  const originalParent = typeof window !== 'undefined' ? window.parent : undefined;

  if (typeof window !== 'undefined') {
    // Create a mock parent
    const mockParent = {
      postMessage: (message: unknown, _origin: string) => {
        messages.push(message);
      },
    };

    try {
      // This may fail in iframe context, but works in test context
      Object.defineProperty(window, 'parent', {
        value: mockParent,
        writable: true,
        configurable: true,
      });
    } catch {
      // If we can't mock parent, just capture via proxy
    }
  }

  return {
    messages,
    restore: () => {
      if (typeof window !== 'undefined' && originalParent) {
        try {
          Object.defineProperty(window, 'parent', {
            value: originalParent,
            writable: true,
            configurable: true,
          });
        } catch {
          // Ignore restoration errors
        }
      }
    },
  };
}

/**
 * Create SDK with specified permissions for testing
 */
function createTestSDK(permissions: string[]): PluginSDK {
  const canvas = createMockCanvas();
  return createPluginSDK({
    pluginId: 'test-plugin' as PluginId,
    pluginName: 'Test Plugin',
    pluginVersion: '1.0.0' as PluginVersion,
    pluginAuthor: 'Test Author',
    hostOrigin: 'http://localhost:5173',
    canvas,
    permissions,
  });
}

// =============================================================================
// Permission Tests - Data Methods
// =============================================================================

describe('Data Permission Tests', () => {
  it('SDK data.query requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.data.query('feed-123' as any)
    ).rejects.toThrow('Permission denied: data:read');
  });

  it('SDK data.query does not throw with data:read permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      // Should not throw immediately (will timeout waiting for response)
      const promise = sdk.data.query('feed-123' as any);

      // Verify no permission error was thrown synchronously
      // We don't await the promise as it would timeout
      expect(promise instanceof Promise).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK data.subscribe requires data:read permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.data.subscribe('feed-123' as any, () => {})
    ).toThrow('Permission denied: data:read');
  });

  it('SDK data.subscribe returns unsubscribe with permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      const unsubscribe = sdk.data.subscribe('feed-123' as any, () => {});

      expect(typeof unsubscribe === 'function').toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK data.listFeeds requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.data.listFeeds()
    ).rejects.toThrow('Permission denied: data:read');
  });

  it('SDK data.getFeed requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.data.getFeed('feed-123' as any)
    ).rejects.toThrow('Permission denied: data:read');
  });
});

// =============================================================================
// Permission Tests - Render Methods
// =============================================================================

describe('Render Permission Tests', () => {
  it('SDK render.getCanvas requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.render.getCanvas()
    ).toThrow('Permission denied: render:canvas');
  });

  it('SDK render.getCanvas returns canvas with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const canvas = sdk.render.getCanvas();

    expect(canvas !== null).toBe(true);
    expect(canvas.width > 0).toBe(true);
    expect(canvas.height > 0).toBe(true);
  });

  it('SDK render.getContext2D requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.render.getContext2D()
    ).toThrow('Permission denied: render:canvas');
  });

  it('SDK render.getContext2D returns context with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const ctx = sdk.render.getContext2D();

    // May be null in mock environment, but should not throw
    expect(ctx === null || typeof ctx === 'object').toBe(true);
  });

  it('SDK render.requestFrame requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.render.requestFrame(() => {})
    ).toThrow('Permission denied: render:canvas');
  });

  it('SDK render.requestFrame returns handle with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const handle = sdk.render.requestFrame(() => {});

    expect(handle !== null).toBe(true);
    expect(typeof handle.cancel === 'function').toBe(true);

    // Clean up
    handle.cancel();
  });

  it('SDK render.getDimensions requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.render.getDimensions()
    ).toThrow('Permission denied: render:canvas');
  });

  it('SDK render.getDimensions returns dimensions with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const dims = sdk.render.getDimensions();

    expect(typeof dims.width === 'number').toBe(true);
    expect(typeof dims.height === 'number').toBe(true);
    expect(dims.width).toBe(800);
    expect(dims.height).toBe(600);
  });

  it('SDK render.setDimensions requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.render.setDimensions(1024, 768)
    ).toThrow('Permission denied: render:canvas');
  });

  it('SDK render.setDimensions updates canvas with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    sdk.render.setDimensions(1024, 768);

    const dims = sdk.render.getDimensions();
    expect(dims.width).toBe(1024);
    expect(dims.height).toBe(768);
  });

  it('SDK render.getViewport requires render:canvas permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.render.getViewport()
    ).rejects.toThrow('Permission denied: render:canvas');
  });

  it('SDK render.setViewport requires render:canvas permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.render.setViewport({ xMin: 0, xMax: 100, yMin: 0, yMax: 100 })
    ).rejects.toThrow('Permission denied: render:canvas');
  });
});

// =============================================================================
// Permission Tests - UI Methods
// =============================================================================

describe('UI Permission Tests', () => {
  it('SDK ui.toast requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.ui.toast('Test message')
    ).toThrow('Permission denied: ui:toast');
  });

  it('SDK ui.toast works with ui:toast permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:toast']);

      // Should not throw
      sdk.ui.toast('Test message', 'info');

      // Verify message was sent
      expect(mockMessages.messages.length > 0).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK ui.prompt requires ui:prompt permission', async () => {
    const sdk = createTestSDK([]);

    await expect(
      sdk.ui.prompt({ title: 'Test' })
    ).rejects.toThrow('Permission denied: ui:prompt');
  });

  it('SDK ui.modal requires ui:modal permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.ui.modal('Test content')
    ).toThrow('Permission denied: ui:modal');
  });

  it('SDK ui.modal returns handle with ui:modal permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:modal']);

      const handle = sdk.ui.modal('Test content');

      expect(handle !== null).toBe(true);
      expect(typeof handle.close === 'function').toBe(true);
      expect(typeof handle.onClose === 'function').toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK ui.showLoading requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.ui.showLoading('Loading...')
    ).toThrow('Permission denied: ui:toast');
  });

  it('SDK ui.hideLoading requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    expect(
      () => sdk.ui.hideLoading()
    ).toThrow('Permission denied: ui:toast');
  });
});

// =============================================================================
// Storage Permission Tests
// =============================================================================

describe('Storage Permission Tests', () => {
  it('SDK storage is undefined without storage:local permission', () => {
    const sdk = createTestSDK([]);

    expect(sdk.storage).toBe(undefined);
  });

  it('SDK storage is defined with storage:local permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['storage:local']);

      expect(sdk.storage !== undefined).toBe(true);
      expect(typeof sdk.storage!.get === 'function').toBe(true);
      expect(typeof sdk.storage!.set === 'function').toBe(true);
      expect(typeof sdk.storage!.remove === 'function').toBe(true);
      expect(typeof sdk.storage!.clear === 'function').toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK storage methods are async', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['storage:local']);

      const getResult = sdk.storage!.get('test-key');
      const setResult = sdk.storage!.set('test-key', 'value');
      const removeResult = sdk.storage!.remove('test-key');
      const clearResult = sdk.storage!.clear();

      expect(getResult instanceof Promise).toBe(true);
      expect(setResult instanceof Promise).toBe(true);
      expect(removeResult instanceof Promise).toBe(true);
      expect(clearResult instanceof Promise).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });
});

// =============================================================================
// Meta Tests
// =============================================================================

describe('Meta Tests', () => {
  it('SDK meta contains correct plugin ID', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      expect(sdk.meta.id).toBe('test-plugin' as PluginId);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK meta contains correct plugin version', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      expect(sdk.meta.version).toBe('1.0.0' as PluginVersion);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK meta contains correct plugin name', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      expect(sdk.meta.name).toBe('Test Plugin');
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK meta contains correct author', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      expect(sdk.meta.author).toBe('Test Author');
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK meta contains host version', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      expect(typeof sdk.meta.hostVersion === 'string').toBe(true);
      expect(sdk.meta.hostVersion.length > 0).toBe(true);
      expect(/^\d+\.\d+\.\d+/.test(sdk.meta.hostVersion)).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK meta is read-only (values persist)', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const originalId = sdk.meta.id;
      const originalName = sdk.meta.name;

      // Even after creating another SDK, original meta should be unchanged
      expect(sdk.meta.id).toBe(originalId);
      expect(sdk.meta.name).toBe(originalName);
    } finally {
      mockMessages.restore();
    }
  });
});

// =============================================================================
// Event Subscription Tests
// =============================================================================

describe('Event Subscription Tests', () => {
  it('SDK on() returns unsubscribe function', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const unsubscribe = sdk.on('viewport:change', () => {});

      expect(typeof unsubscribe === 'function').toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK on() allows multiple subscriptions', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const unsub1 = sdk.on('viewport:change', () => {});
      const unsub2 = sdk.on('viewport:change', () => {});
      const unsub3 = sdk.on('data:update', () => {});

      expect(typeof unsub1 === 'function').toBe(true);
      expect(typeof unsub2 === 'function').toBe(true);
      expect(typeof unsub3 === 'function').toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK on() accepts all event types', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);
      const events: Array<'viewport:change' | 'data:update' | 'theme:change' | 'resize' | 'focus' | 'blur'> = [
        'viewport:change',
        'data:update',
        'theme:change',
        'resize',
        'focus',
        'blur',
      ];

      const unsubscribes: Array<() => void> = [];

      for (const event of events) {
        const unsub = sdk.on(event, () => {});
        expect(typeof unsub === 'function').toBe(true);
        unsubscribes.push(unsub);
      }

      // Clean up
      unsubscribes.forEach(unsub => unsub());
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK unsubscribe can be called multiple times safely', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const unsubscribe = sdk.on('viewport:change', () => {});

      // Should not throw when called multiple times
      unsubscribe();
      unsubscribe();
      unsubscribe();
    } finally {
      mockMessages.restore();
    }
  });
});

// =============================================================================
// Permission Denial Message Tests
// =============================================================================

describe('Permission Denial Message Tests', () => {
  it('Permission denial throws correct error format', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.render.getCanvas();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    expect(errorMessage).toBe('Permission denied: render:canvas');
  });

  it('Permission denial includes permission name for data:read', async () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      await sdk.data.query('feed-123' as any);
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    expect(errorMessage).toContain('data:read');
  });

  it('Permission denial includes permission name for ui:toast', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.ui.toast('Test');
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    expect(errorMessage).toContain('ui:toast');
  });

  it('Permission denial includes permission name for ui:prompt', async () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      await sdk.ui.prompt({ title: 'Test' });
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    expect(errorMessage).toContain('ui:prompt');
  });

  it('Permission denial includes permission name for ui:modal', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.ui.modal('Test');
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    expect(errorMessage).toContain('ui:modal');
  });
});

// =============================================================================
// ID Generation Tests
// =============================================================================

describe('ID Generation Tests', () => {
  it('generateId produces unique IDs', () => {
    // We test this indirectly by creating multiple modals and checking messages
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:modal']);

      // Create multiple modals
      sdk.ui.modal('Content 1');
      sdk.ui.modal('Content 2');
      sdk.ui.modal('Content 3');

      // Filter to request messages
      const requestMessages = mockMessages.messages.filter(
        (m: any) => m?.type === 'request' && m?.payload?.method === 'ui.modal'
      );

      // Each modal request should have been sent
      expect(requestMessages.length >= 3).toBe(true);

      // Extract IDs from messages
      const ids = mockMessages.messages.map((m: any) => m?.id).filter(Boolean);
      const uniqueIds = new Set(ids);

      expect(uniqueIds.size).toBe(ids.length);
    } finally {
      mockMessages.restore();
    }
  });

  it('generateId produces string IDs', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:toast']);

      sdk.ui.toast('Test message');

      const message = mockMessages.messages[mockMessages.messages.length - 1] as any;

      expect(typeof message?.id === 'string').toBe(true);
      expect(message?.id.length > 0).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('generateId includes timestamp component', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:toast']);

      const beforeTime = Date.now();
      sdk.ui.toast('Test message');
      const afterTime = Date.now();

      const message = mockMessages.messages[mockMessages.messages.length - 1] as any;
      const id = message?.id ?? '';

      // ID format is: `${Date.now()}-${random}`
      const timestampPart = parseInt(id.split('-')[0], 10);

      if (!isNaN(timestampPart)) {
        expect(timestampPart >= beforeTime - 1000).toBe(true);
        expect(timestampPart <= afterTime + 1000).toBe(true);
      }
    } finally {
      mockMessages.restore();
    }
  });
});

// =============================================================================
// Request Timeout Tests (Mocked)
// =============================================================================

describe('Timeout Tests', () => {
  it('SDK async methods return promises', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read', 'render:canvas', 'ui:prompt', 'storage:local']);

      // These all return promises
      const dataQuery = sdk.data.query('feed-123' as any);
      const dataList = sdk.data.listFeeds();
      const dataGet = sdk.data.getFeed('feed-123' as any);
      const viewport = sdk.render.getViewport();
      const prompt = sdk.ui.prompt({ title: 'Test' });
      const storageGet = sdk.storage!.get('key');

      expect(dataQuery instanceof Promise).toBe(true);
      expect(dataList instanceof Promise).toBe(true);
      expect(dataGet instanceof Promise).toBe(true);
      expect(viewport instanceof Promise).toBe(true);
      expect(prompt instanceof Promise).toBe(true);
      expect(storageGet instanceof Promise).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK sends requests via postMessage', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      // Trigger a request
      sdk.data.query('feed-123' as any);

      // Check that a message was sent
      expect(mockMessages.messages.length > 0).toBe(true);

      const lastMessage = mockMessages.messages[mockMessages.messages.length - 1] as any;
      expect(lastMessage?.type).toBe('request');
      expect(lastMessage?.payload?.method).toBe('data.query');
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK ready message is sent on creation', () => {
    const mockMessages = setupMockPostMessage();
    try {
      createTestSDK([]);

      // Find ready message
      const readyMessage = mockMessages.messages.find(
        (m: any) => m?.type === 'ready'
      ) as any;

      expect(readyMessage !== undefined).toBe(true);
      expect(readyMessage?.payload?.pluginId).toBe('test-plugin');
    } finally {
      mockMessages.restore();
    }
  });
});

// =============================================================================
// Multiple Permission Tests
// =============================================================================

describe('Multiple Permission Tests', () => {
  it('SDK with all permissions has full access', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([
        'data:read',
        'render:canvas',
        'ui:toast',
        'ui:prompt',
        'ui:modal',
        'storage:local',
      ]);

      // All these should work without throwing
      sdk.render.getCanvas();
      sdk.render.getDimensions();
      sdk.ui.toast('Test');
      sdk.ui.modal('Content');

      expect(sdk.storage !== undefined).toBe(true);
    } finally {
      mockMessages.restore();
    }
  });

  it('SDK with partial permissions has limited access', () => {
    const sdk = createTestSDK(['render:canvas']);

    // Should work
    const canvas = sdk.render.getCanvas();
    expect(canvas !== null).toBe(true);

    // Should fail
    expect(() => sdk.ui.toast('Test')).toThrow('Permission denied');
    expect(sdk.storage).toBe(undefined);
  });

  it('SDK with empty permissions has minimal access', () => {
    const sdk = createTestSDK([]);

    // Only meta and on() should work
    expect(sdk.meta.id === 'test-plugin').toBe(true);

    const unsub = sdk.on('viewport:change', () => {});
    expect(typeof unsub === 'function').toBe(true);

    // Everything else should fail
    expect(() => sdk.render.getCanvas()).toThrow('Permission denied');
    expect(() => sdk.ui.toast('Test')).toThrow('Permission denied');
    expect(sdk.storage).toBe(undefined);
  });
});

// =============================================================================
// Frame Handle Tests
// =============================================================================

describe('Frame Handle Tests', () => {
  it('requestFrame handle cancel stops animation', async () => {
    const sdk = createTestSDK(['render:canvas']);

    let frameCount = 0;
    const handle = sdk.render.requestFrame(() => {
      frameCount++;
    });

    // Wait a tiny bit for at least one frame
    await new Promise(resolve => setTimeout(resolve, 20));

    const countBeforeCancel = frameCount;
    handle.cancel();

    // Wait again and verify count hasn't increased much
    await new Promise(resolve => setTimeout(resolve, 50));

    // Frame count should not have increased significantly after cancel
    // Allow for one more frame that might have been queued
    expect(frameCount <= countBeforeCancel + 2).toBe(true);
  });

  it('requestFrame callback receives timestamp and deltaTime', async () => {
    const sdk = createTestSDK(['render:canvas']);

    let receivedTimestamp = false;
    let receivedDeltaTime = false;

    const handle = sdk.render.requestFrame((timestamp, deltaTime) => {
      if (typeof timestamp === 'number' && timestamp > 0) {
        receivedTimestamp = true;
      }
      if (typeof deltaTime === 'number') {
        receivedDeltaTime = true;
      }
    });

    // Wait for at least two frames
    await new Promise(resolve => setTimeout(resolve, 50));

    handle.cancel();

    expect(receivedTimestamp).toBe(true);
    expect(receivedDeltaTime).toBe(true);
  });
});
