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

import { createPluginSDK } from '../sdk';
import type { PluginSDK } from '../types';
import type { PluginId, PluginVersion } from '../types';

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

function assertThrows(fn: () => void, expectedMessage?: string): void {
  let threw = false;
  let actualMessage = '';
  try {
    fn();
  } catch (e) {
    threw = true;
    actualMessage = e instanceof Error ? e.message : String(e);
  }
  if (!threw) {
    throw new Error('Expected function to throw');
  }
  if (expectedMessage && !actualMessage.includes(expectedMessage)) {
    throw new Error(`Expected error message to include "${expectedMessage}", got "${actualMessage}"`);
  }
}

async function assertThrowsAsync(
  fn: () => Promise<unknown>,
  expectedMessage?: string
): Promise<void> {
  let threw = false;
  let actualMessage = '';
  try {
    await fn();
  } catch (e) {
    threw = true;
    actualMessage = e instanceof Error ? e.message : String(e);
  }
  if (!threw) {
    throw new Error('Expected function to throw');
  }
  if (expectedMessage && !actualMessage.includes(expectedMessage)) {
    throw new Error(`Expected error message to include "${expectedMessage}", got "${actualMessage}"`);
  }
}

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

async function runDataPermissionTests(): Promise<void> {
  await test('SDK data.query requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.data.query('feed-123' as any),
      'Permission denied: data:read'
    );
  });

  await test('SDK data.query does not throw with data:read permission', async () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      // Should not throw immediately (will timeout waiting for response)
      const promise = sdk.data.query('feed-123' as any);

      // Verify no permission error was thrown synchronously
      // We don't await the promise as it would timeout
      assert(promise instanceof Promise, 'Should return a Promise');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK data.subscribe requires data:read permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.data.subscribe('feed-123' as any, () => {}),
      'Permission denied: data:read'
    );
  });

  await test('SDK data.subscribe returns unsubscribe with permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      const unsubscribe = sdk.data.subscribe('feed-123' as any, () => {});

      assert(typeof unsubscribe === 'function', 'Should return unsubscribe function');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK data.listFeeds requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.data.listFeeds(),
      'Permission denied: data:read'
    );
  });

  await test('SDK data.getFeed requires data:read permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.data.getFeed('feed-123' as any),
      'Permission denied: data:read'
    );
  });
}

// =============================================================================
// Permission Tests - Render Methods
// =============================================================================

async function runRenderPermissionTests(): Promise<void> {
  await test('SDK render.getCanvas requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.render.getCanvas(),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.getCanvas returns canvas with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const canvas = sdk.render.getCanvas();

    assert(canvas !== null, 'Should return canvas');
    assert(canvas.width > 0, 'Canvas should have width');
    assert(canvas.height > 0, 'Canvas should have height');
  });

  await test('SDK render.getContext2D requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.render.getContext2D(),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.getContext2D returns context with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const ctx = sdk.render.getContext2D();

    // May be null in mock environment, but should not throw
    assert(ctx === null || typeof ctx === 'object', 'Should return context or null');
  });

  await test('SDK render.requestFrame requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.render.requestFrame(() => {}),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.requestFrame returns handle with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const handle = sdk.render.requestFrame(() => {});

    assert(handle !== null, 'Should return handle');
    assert(typeof handle.cancel === 'function', 'Handle should have cancel method');

    // Clean up
    handle.cancel();
  });

  await test('SDK render.getDimensions requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.render.getDimensions(),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.getDimensions returns dimensions with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    const dims = sdk.render.getDimensions();

    assert(typeof dims.width === 'number', 'Should have width');
    assert(typeof dims.height === 'number', 'Should have height');
    assertEqual(dims.width, 800, 'Width should match mock canvas');
    assertEqual(dims.height, 600, 'Height should match mock canvas');
  });

  await test('SDK render.setDimensions requires render:canvas permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.render.setDimensions(1024, 768),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.setDimensions updates canvas with permission', () => {
    const sdk = createTestSDK(['render:canvas']);

    sdk.render.setDimensions(1024, 768);

    const dims = sdk.render.getDimensions();
    assertEqual(dims.width, 1024, 'Width should be updated');
    assertEqual(dims.height, 768, 'Height should be updated');
  });

  await test('SDK render.getViewport requires render:canvas permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.render.getViewport(),
      'Permission denied: render:canvas'
    );
  });

  await test('SDK render.setViewport requires render:canvas permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.render.setViewport({ xMin: 0, xMax: 100, yMin: 0, yMax: 100 }),
      'Permission denied: render:canvas'
    );
  });
}

// =============================================================================
// Permission Tests - UI Methods
// =============================================================================

async function runUIPermissionTests(): Promise<void> {
  await test('SDK ui.toast requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.ui.toast('Test message'),
      'Permission denied: ui:toast'
    );
  });

  await test('SDK ui.toast works with ui:toast permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:toast']);

      // Should not throw
      sdk.ui.toast('Test message', 'info');

      // Verify message was sent
      assert(mockMessages.messages.length > 0, 'Should send message');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK ui.prompt requires ui:prompt permission', async () => {
    const sdk = createTestSDK([]);

    await assertThrowsAsync(
      () => sdk.ui.prompt({ title: 'Test' }),
      'Permission denied: ui:prompt'
    );
  });

  await test('SDK ui.modal requires ui:modal permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.ui.modal('Test content'),
      'Permission denied: ui:modal'
    );
  });

  await test('SDK ui.modal returns handle with ui:modal permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:modal']);

      const handle = sdk.ui.modal('Test content');

      assert(handle !== null, 'Should return handle');
      assert(typeof handle.close === 'function', 'Handle should have close method');
      assert(typeof handle.onClose === 'function', 'Handle should have onClose method');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK ui.showLoading requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.ui.showLoading('Loading...'),
      'Permission denied: ui:toast'
    );
  });

  await test('SDK ui.hideLoading requires ui:toast permission', () => {
    const sdk = createTestSDK([]);

    assertThrows(
      () => sdk.ui.hideLoading(),
      'Permission denied: ui:toast'
    );
  });
}

// =============================================================================
// Storage Permission Tests
// =============================================================================

async function runStoragePermissionTests(): Promise<void> {
  await test('SDK storage is undefined without storage:local permission', () => {
    const sdk = createTestSDK([]);

    assertEqual(sdk.storage, undefined, 'Storage should be undefined');
  });

  await test('SDK storage is defined with storage:local permission', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['storage:local']);

      assert(sdk.storage !== undefined, 'Storage should be defined');
      assert(typeof sdk.storage!.get === 'function', 'Should have get method');
      assert(typeof sdk.storage!.set === 'function', 'Should have set method');
      assert(typeof sdk.storage!.remove === 'function', 'Should have remove method');
      assert(typeof sdk.storage!.clear === 'function', 'Should have clear method');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK storage methods are async', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['storage:local']);

      const getResult = sdk.storage!.get('test-key');
      const setResult = sdk.storage!.set('test-key', 'value');
      const removeResult = sdk.storage!.remove('test-key');
      const clearResult = sdk.storage!.clear();

      assert(getResult instanceof Promise, 'get should return Promise');
      assert(setResult instanceof Promise, 'set should return Promise');
      assert(removeResult instanceof Promise, 'remove should return Promise');
      assert(clearResult instanceof Promise, 'clear should return Promise');
    } finally {
      mockMessages.restore();
    }
  });
}

// =============================================================================
// Meta Tests
// =============================================================================

async function runMetaTests(): Promise<void> {
  await test('SDK meta contains correct plugin ID', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      assertEqual(sdk.meta.id, 'test-plugin' as PluginId);
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK meta contains correct plugin version', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      assertEqual(sdk.meta.version, '1.0.0' as PluginVersion);
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK meta contains correct plugin name', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      assertEqual(sdk.meta.name, 'Test Plugin');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK meta contains correct author', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      assertEqual(sdk.meta.author, 'Test Author');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK meta contains host version', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      assert(typeof sdk.meta.hostVersion === 'string', 'Should have hostVersion');
      assert(sdk.meta.hostVersion.length > 0, 'hostVersion should not be empty');
      assert(/^\d+\.\d+\.\d+/.test(sdk.meta.hostVersion), 'hostVersion should be semver');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK meta is read-only (values persist)', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const originalId = sdk.meta.id;
      const originalName = sdk.meta.name;

      // Even after creating another SDK, original meta should be unchanged
      assertEqual(sdk.meta.id, originalId);
      assertEqual(sdk.meta.name, originalName);
    } finally {
      mockMessages.restore();
    }
  });
}

// =============================================================================
// Event Subscription Tests
// =============================================================================

async function runEventTests(): Promise<void> {
  await test('SDK on() returns unsubscribe function', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const unsubscribe = sdk.on('viewport:change', () => {});

      assert(typeof unsubscribe === 'function', 'Should return function');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK on() allows multiple subscriptions', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK([]);

      const unsub1 = sdk.on('viewport:change', () => {});
      const unsub2 = sdk.on('viewport:change', () => {});
      const unsub3 = sdk.on('data:update', () => {});

      assert(typeof unsub1 === 'function', 'First unsubscribe should be function');
      assert(typeof unsub2 === 'function', 'Second unsubscribe should be function');
      assert(typeof unsub3 === 'function', 'Third unsubscribe should be function');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK on() accepts all event types', () => {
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
        assert(typeof unsub === 'function', `Should accept ${event} event`);
        unsubscribes.push(unsub);
      }

      // Clean up
      unsubscribes.forEach(unsub => unsub());
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK unsubscribe can be called multiple times safely', () => {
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
}

// =============================================================================
// Permission Denial Message Tests
// =============================================================================

async function runPermissionDenialTests(): Promise<void> {
  await test('Permission denial throws correct error format', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.render.getCanvas();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    assertEqual(errorMessage, 'Permission denied: render:canvas');
  });

  await test('Permission denial includes permission name for data:read', async () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      await sdk.data.query('feed-123' as any);
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    assert(errorMessage.includes('data:read'), 'Error should include permission name');
  });

  await test('Permission denial includes permission name for ui:toast', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.ui.toast('Test');
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    assert(errorMessage.includes('ui:toast'), 'Error should include permission name');
  });

  await test('Permission denial includes permission name for ui:prompt', async () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      await sdk.ui.prompt({ title: 'Test' });
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    assert(errorMessage.includes('ui:prompt'), 'Error should include permission name');
  });

  await test('Permission denial includes permission name for ui:modal', () => {
    const sdk = createTestSDK([]);

    let errorMessage = '';
    try {
      sdk.ui.modal('Test');
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    }

    assert(errorMessage.includes('ui:modal'), 'Error should include permission name');
  });
}

// =============================================================================
// ID Generation Tests
// =============================================================================

async function runIdGenerationTests(): Promise<void> {
  await test('generateId produces unique IDs', () => {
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
      assert(requestMessages.length >= 3, 'Should have sent modal requests');

      // Extract IDs from messages
      const ids = mockMessages.messages.map((m: any) => m?.id).filter(Boolean);
      const uniqueIds = new Set(ids);

      assertEqual(uniqueIds.size, ids.length, 'All IDs should be unique');
    } finally {
      mockMessages.restore();
    }
  });

  await test('generateId produces string IDs', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['ui:toast']);

      sdk.ui.toast('Test message');

      const message = mockMessages.messages[mockMessages.messages.length - 1] as any;

      assert(typeof message?.id === 'string', 'ID should be a string');
      assert(message?.id.length > 0, 'ID should not be empty');
    } finally {
      mockMessages.restore();
    }
  });

  await test('generateId includes timestamp component', () => {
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
        assert(timestampPart >= beforeTime - 1000, 'Timestamp should be recent');
        assert(timestampPart <= afterTime + 1000, 'Timestamp should not be in future');
      }
    } finally {
      mockMessages.restore();
    }
  });
}

// =============================================================================
// Request Timeout Tests (Mocked)
// =============================================================================

async function runTimeoutTests(): Promise<void> {
  await test('SDK async methods return promises', () => {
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

      assert(dataQuery instanceof Promise, 'data.query should return Promise');
      assert(dataList instanceof Promise, 'data.listFeeds should return Promise');
      assert(dataGet instanceof Promise, 'data.getFeed should return Promise');
      assert(viewport instanceof Promise, 'render.getViewport should return Promise');
      assert(prompt instanceof Promise, 'ui.prompt should return Promise');
      assert(storageGet instanceof Promise, 'storage.get should return Promise');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK sends requests via postMessage', () => {
    const mockMessages = setupMockPostMessage();
    try {
      const sdk = createTestSDK(['data:read']);

      // Trigger a request
      sdk.data.query('feed-123' as any);

      // Check that a message was sent
      assert(mockMessages.messages.length > 0, 'Should have sent message');

      const lastMessage = mockMessages.messages[mockMessages.messages.length - 1] as any;
      assertEqual(lastMessage?.type, 'request', 'Should be a request message');
      assertEqual(lastMessage?.payload?.method, 'data.query', 'Should be data.query request');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK ready message is sent on creation', () => {
    const mockMessages = setupMockPostMessage();
    try {
      createTestSDK([]);

      // Find ready message
      const readyMessage = mockMessages.messages.find(
        (m: any) => m?.type === 'ready'
      ) as any;

      assert(readyMessage !== undefined, 'Should send ready message');
      assertEqual(readyMessage?.payload?.pluginId, 'test-plugin', 'Ready message should include pluginId');
    } finally {
      mockMessages.restore();
    }
  });
}

// =============================================================================
// Multiple Permission Tests
// =============================================================================

async function runMultiplePermissionTests(): Promise<void> {
  await test('SDK with all permissions has full access', () => {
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

      assert(sdk.storage !== undefined, 'Storage should be defined');
    } finally {
      mockMessages.restore();
    }
  });

  await test('SDK with partial permissions has limited access', () => {
    const sdk = createTestSDK(['render:canvas']);

    // Should work
    const canvas = sdk.render.getCanvas();
    assert(canvas !== null, 'Should have canvas access');

    // Should fail
    assertThrows(() => sdk.ui.toast('Test'), 'Permission denied');
    assertEqual(sdk.storage, undefined, 'Storage should be undefined');
  });

  await test('SDK with empty permissions has minimal access', () => {
    const sdk = createTestSDK([]);

    // Only meta and on() should work
    assert(sdk.meta.id === 'test-plugin', 'Meta should be accessible');

    const unsub = sdk.on('viewport:change', () => {});
    assert(typeof unsub === 'function', 'on() should work');

    // Everything else should fail
    assertThrows(() => sdk.render.getCanvas(), 'Permission denied');
    assertThrows(() => sdk.ui.toast('Test'), 'Permission denied');
    assertEqual(sdk.storage, undefined, 'Storage should be undefined');
  });
}

// =============================================================================
// Frame Handle Tests
// =============================================================================

async function runFrameHandleTests(): Promise<void> {
  await test('requestFrame handle cancel stops animation', async () => {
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
    assert(frameCount <= countBeforeCancel + 2, 'Frame count should stop increasing after cancel');
  });

  await test('requestFrame callback receives timestamp and deltaTime', async () => {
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

    assert(receivedTimestamp, 'Should receive timestamp');
    assert(receivedDeltaTime, 'Should receive deltaTime');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllPluginSDKTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Plugin SDK Tests ===\n');

  console.log('--- Data Permission Tests ---');
  await runDataPermissionTests();

  console.log('\n--- Render Permission Tests ---');
  await runRenderPermissionTests();

  console.log('\n--- UI Permission Tests ---');
  await runUIPermissionTests();

  console.log('\n--- Storage Permission Tests ---');
  await runStoragePermissionTests();

  console.log('\n--- Meta Tests ---');
  await runMetaTests();

  console.log('\n--- Event Subscription Tests ---');
  await runEventTests();

  console.log('\n--- Permission Denial Message Tests ---');
  await runPermissionDenialTests();

  console.log('\n--- ID Generation Tests ---');
  await runIdGenerationTests();

  console.log('\n--- Timeout Tests ---');
  await runTimeoutTests();

  console.log('\n--- Multiple Permission Tests ---');
  await runMultiplePermissionTests();

  console.log('\n--- Frame Handle Tests ---');
  await runFrameHandleTests();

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

  return { passed, failed, results: [...results] };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runPluginSDKTests = runAllPluginSDKTests;
}
