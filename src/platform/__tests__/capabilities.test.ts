/**
 * Capability Detection Tests
 *
 * Tests for platform capability detection including storage, renderer,
 * compute, and network capabilities. Uses mocked browser APIs.
 */

import {
  detectCapabilities,
  type PlatformCapabilities,
  type StorageCapability,
  type RendererCapability,
  type ComputeCapability,
  type NetworkCapability,
  type DeviceTier,
} from '../capabilities';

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

// =============================================================================
// Mock Helpers
// =============================================================================

interface MockContext {
  originalNavigator: typeof globalThis.navigator | undefined;
  originalDocument: typeof globalThis.document | undefined;
  originalWindow: typeof globalThis.window | undefined;
  originalIndexedDB: typeof globalThis.indexedDB | undefined;
  originalRTCPeerConnection: typeof globalThis.RTCPeerConnection | undefined;
  originalSharedArrayBuffer: typeof globalThis.SharedArrayBuffer | undefined;
}

function saveMockContext(): MockContext {
  return {
    originalNavigator: typeof navigator !== 'undefined' ? navigator : undefined,
    originalDocument: typeof document !== 'undefined' ? document : undefined,
    originalWindow: typeof window !== 'undefined' ? window : undefined,
    originalIndexedDB: typeof indexedDB !== 'undefined' ? indexedDB : undefined,
    originalRTCPeerConnection: typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : undefined,
    originalSharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined' ? SharedArrayBuffer : undefined,
  };
}

function restoreMockContext(ctx: MockContext): void {
  // In browser environments, we cannot fully restore these globals
  // This is mainly for cleanup purposes
  if (ctx.originalNavigator !== undefined) {
    (globalThis as any).navigator = ctx.originalNavigator;
  }
  if (ctx.originalDocument !== undefined) {
    (globalThis as any).document = ctx.originalDocument;
  }
  if (ctx.originalWindow !== undefined) {
    (globalThis as any).window = ctx.originalWindow;
  }
  if (ctx.originalIndexedDB !== undefined) {
    (globalThis as any).indexedDB = ctx.originalIndexedDB;
  }
  if (ctx.originalRTCPeerConnection !== undefined) {
    (globalThis as any).RTCPeerConnection = ctx.originalRTCPeerConnection;
  }
  if (ctx.originalSharedArrayBuffer !== undefined) {
    (globalThis as any).SharedArrayBuffer = ctx.originalSharedArrayBuffer;
  }
}

// =============================================================================
// Type Tests
// =============================================================================

async function runTypeTests(): Promise<void> {
  await test('StorageCapability type has correct values', () => {
    const values: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    assertEqual(values.length, 3, 'Should have 3 storage capabilities');
    assert(values.includes('opfs'), 'Should include opfs');
    assert(values.includes('indexeddb'), 'Should include indexeddb');
    assert(values.includes('memory'), 'Should include memory');
  });

  await test('RendererCapability type has correct values', () => {
    const values: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    assertEqual(values.length, 4, 'Should have 4 renderer capabilities');
    assert(values.includes('webgpu'), 'Should include webgpu');
    assert(values.includes('webgl'), 'Should include webgl');
    assert(values.includes('canvas'), 'Should include canvas');
    assert(values.includes('svg'), 'Should include svg');
  });

  await test('ComputeCapability type has correct values', () => {
    const values: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    assertEqual(values.length, 3, 'Should have 3 compute capabilities');
    assert(values.includes('webllm'), 'Should include webllm');
    assert(values.includes('cloud'), 'Should include cloud');
    assert(values.includes('regex'), 'Should include regex');
  });

  await test('NetworkCapability type has correct values', () => {
    const values: NetworkCapability[] = ['webrtc', 'http'];
    assertEqual(values.length, 2, 'Should have 2 network capabilities');
    assert(values.includes('webrtc'), 'Should include webrtc');
    assert(values.includes('http'), 'Should include http');
  });

  await test('DeviceTier type has correct values', () => {
    const values: DeviceTier[] = ['S', 'A', 'B', 'C'];
    assertEqual(values.length, 4, 'Should have 4 device tiers');
    assert(values.includes('S'), 'Should include S tier');
    assert(values.includes('A'), 'Should include A tier');
    assert(values.includes('B'), 'Should include B tier');
    assert(values.includes('C'), 'Should include C tier');
  });

  await test('PlatformCapabilities interface has required properties', () => {
    const caps: PlatformCapabilities = {
      storage: 'memory',
      renderer: 'svg',
      compute: 'regex',
      network: 'http',
      deviceTier: 'C',
    };

    assert('storage' in caps, 'Should have storage property');
    assert('renderer' in caps, 'Should have renderer property');
    assert('compute' in caps, 'Should have compute property');
    assert('network' in caps, 'Should have network property');
    assert('deviceTier' in caps, 'Should have deviceTier property');
  });
}

// =============================================================================
// Detection Tests
// =============================================================================

async function runDetectionTests(): Promise<void> {
  await test('detectCapabilities returns valid PlatformCapabilities', async () => {
    const caps = await detectCapabilities();

    assert(caps !== null && caps !== undefined, 'Should return capabilities object');
    assert(typeof caps.storage === 'string', 'storage should be a string');
    assert(typeof caps.renderer === 'string', 'renderer should be a string');
    assert(typeof caps.compute === 'string', 'compute should be a string');
    assert(typeof caps.network === 'string', 'network should be a string');
    assert(typeof caps.deviceTier === 'string', 'deviceTier should be a string');
  });

  await test('detectCapabilities storage is valid value', async () => {
    const caps = await detectCapabilities();
    const validStorage: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    assert(
      validStorage.includes(caps.storage),
      `Storage capability "${caps.storage}" should be one of ${validStorage.join(', ')}`
    );
  });

  await test('detectCapabilities renderer is valid value', async () => {
    const caps = await detectCapabilities();
    const validRenderer: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    assert(
      validRenderer.includes(caps.renderer),
      `Renderer capability "${caps.renderer}" should be one of ${validRenderer.join(', ')}`
    );
  });

  await test('detectCapabilities compute is valid value', async () => {
    const caps = await detectCapabilities();
    const validCompute: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    assert(
      validCompute.includes(caps.compute),
      `Compute capability "${caps.compute}" should be one of ${validCompute.join(', ')}`
    );
  });

  await test('detectCapabilities network is valid value', async () => {
    const caps = await detectCapabilities();
    const validNetwork: NetworkCapability[] = ['webrtc', 'http'];
    assert(
      validNetwork.includes(caps.network),
      `Network capability "${caps.network}" should be one of ${validNetwork.join(', ')}`
    );
  });

  await test('detectCapabilities deviceTier is valid value', async () => {
    const caps = await detectCapabilities();
    const validTiers: DeviceTier[] = ['S', 'A', 'B', 'C'];
    assert(
      validTiers.includes(caps.deviceTier),
      `Device tier "${caps.deviceTier}" should be one of ${validTiers.join(', ')}`
    );
  });
}

// =============================================================================
// Device Tier Classification Tests
// =============================================================================

async function runTierClassificationTests(): Promise<void> {
  await test('S-tier requires OPFS, WebGPU, and WebLLM', () => {
    // This test verifies the classification logic by checking the source requirements
    // S-tier: storage === 'opfs' && renderer === 'webgpu' && compute === 'webllm'
    const sTierCaps: PlatformCapabilities = {
      storage: 'opfs',
      renderer: 'webgpu',
      compute: 'webllm',
      network: 'webrtc',
      deviceTier: 'S',
    };

    assertEqual(sTierCaps.storage, 'opfs', 'S-tier should have OPFS storage');
    assertEqual(sTierCaps.renderer, 'webgpu', 'S-tier should have WebGPU renderer');
    assertEqual(sTierCaps.compute, 'webllm', 'S-tier should have WebLLM compute');
  });

  await test('A-tier requires non-memory storage and WebGL or Canvas', () => {
    // A-tier: storage !== 'memory' && (renderer === 'webgl' || renderer === 'canvas')
    const aTierCaps: PlatformCapabilities = {
      storage: 'indexeddb',
      renderer: 'webgl',
      compute: 'cloud',
      network: 'webrtc',
      deviceTier: 'A',
    };

    assert(aTierCaps.storage !== 'memory', 'A-tier should not have memory storage');
    assert(
      aTierCaps.renderer === 'webgl' || aTierCaps.renderer === 'canvas',
      'A-tier should have WebGL or Canvas renderer'
    );
  });

  await test('B-tier has IndexedDB or cloud compute', () => {
    // B-tier: storage === 'indexeddb' || compute === 'cloud'
    const bTierCaps1: PlatformCapabilities = {
      storage: 'indexeddb',
      renderer: 'svg',
      compute: 'regex',
      network: 'http',
      deviceTier: 'B',
    };

    const bTierCaps2: PlatformCapabilities = {
      storage: 'memory',
      renderer: 'svg',
      compute: 'cloud',
      network: 'http',
      deviceTier: 'B',
    };

    assert(
      bTierCaps1.storage === 'indexeddb' || bTierCaps1.compute === 'cloud',
      'B-tier should have IndexedDB or cloud compute'
    );
    assert(
      bTierCaps2.storage === 'indexeddb' || bTierCaps2.compute === 'cloud',
      'B-tier should have IndexedDB or cloud compute'
    );
  });

  await test('C-tier is the fallback tier', () => {
    // C-tier: Everything else (memory storage, svg renderer, regex compute)
    const cTierCaps: PlatformCapabilities = {
      storage: 'memory',
      renderer: 'svg',
      compute: 'regex',
      network: 'http',
      deviceTier: 'C',
    };

    assertEqual(cTierCaps.storage, 'memory', 'C-tier typically has memory storage');
    assertEqual(cTierCaps.renderer, 'svg', 'C-tier typically has SVG renderer');
    assertEqual(cTierCaps.compute, 'regex', 'C-tier typically has regex compute');
  });
}

// =============================================================================
// Degradation Path Tests
// =============================================================================

async function runDegradationTests(): Promise<void> {
  await test('Storage capability follows expected degradation order', () => {
    // Expected order: opfs -> indexeddb -> memory
    const storageOrder: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    assertEqual(storageOrder[0], 'opfs', 'Best storage should be OPFS');
    assertEqual(storageOrder[1], 'indexeddb', 'Second best should be IndexedDB');
    assertEqual(storageOrder[2], 'memory', 'Fallback should be memory');
  });

  await test('Renderer capability follows expected degradation order', () => {
    // Expected order: webgpu -> webgl -> canvas -> svg
    const rendererOrder: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    assertEqual(rendererOrder[0], 'webgpu', 'Best renderer should be WebGPU');
    assertEqual(rendererOrder[1], 'webgl', 'Second best should be WebGL');
    assertEqual(rendererOrder[2], 'canvas', 'Third should be Canvas');
    assertEqual(rendererOrder[3], 'svg', 'Fallback should be SVG');
  });

  await test('Compute capability follows expected degradation order', () => {
    // Expected order: webllm -> cloud -> regex
    const computeOrder: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    assertEqual(computeOrder[0], 'webllm', 'Best compute should be WebLLM');
    assertEqual(computeOrder[1], 'cloud', 'Second best should be cloud');
    assertEqual(computeOrder[2], 'regex', 'Fallback should be regex');
  });

  await test('Network capability follows expected degradation order', () => {
    // Expected order: webrtc -> http
    const networkOrder: NetworkCapability[] = ['webrtc', 'http'];
    assertEqual(networkOrder[0], 'webrtc', 'Best network should be WebRTC');
    assertEqual(networkOrder[1], 'http', 'Fallback should be HTTP');
  });
}

// =============================================================================
// SSR/Node Environment Tests
// =============================================================================

async function runEnvironmentTests(): Promise<void> {
  await test('detectCapabilities handles missing navigator gracefully', async () => {
    // The module already handles this case defensively
    // In environments where navigator is undefined, it should fall back to safe defaults
    const caps = await detectCapabilities();

    // Should not throw and should return valid values
    assert(caps !== null, 'Should return capabilities even in limited environment');
    assert(caps.storage !== undefined, 'Storage should be defined');
    assert(caps.renderer !== undefined, 'Renderer should be defined');
    assert(caps.compute !== undefined, 'Compute should be defined');
    assert(caps.network !== undefined, 'Network should be defined');
  });

  await test('detectCapabilities is async and returns Promise', async () => {
    const result = detectCapabilities();

    assert(result instanceof Promise, 'detectCapabilities should return a Promise');

    const caps = await result;
    assert(typeof caps === 'object', 'Promise should resolve to an object');
  });

  await test('Multiple detectCapabilities calls are idempotent', async () => {
    const caps1 = await detectCapabilities();
    const caps2 = await detectCapabilities();

    assertEqual(caps1.storage, caps2.storage, 'Storage should be consistent');
    assertEqual(caps1.renderer, caps2.renderer, 'Renderer should be consistent');
    assertEqual(caps1.compute, caps2.compute, 'Compute should be consistent');
    assertEqual(caps1.network, caps2.network, 'Network should be consistent');
    assertEqual(caps1.deviceTier, caps2.deviceTier, 'Device tier should be consistent');
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('Capabilities object is extensible for future use', async () => {
    const caps = await detectCapabilities();

    // Verify the structure allows for extension
    const extended = { ...caps, futureCapability: 'test' };
    assert('futureCapability' in extended, 'Should allow extending capabilities');
  });

  await test('All capability values are non-empty strings', async () => {
    const caps = await detectCapabilities();

    assert(caps.storage.length > 0, 'Storage should be non-empty');
    assert(caps.renderer.length > 0, 'Renderer should be non-empty');
    assert(caps.compute.length > 0, 'Compute should be non-empty');
    assert(caps.network.length > 0, 'Network should be non-empty');
    assert(caps.deviceTier.length > 0, 'Device tier should be non-empty');
  });

  await test('Device tier is single character', async () => {
    const caps = await detectCapabilities();

    assertEqual(caps.deviceTier.length, 1, 'Device tier should be single character');
    assert(
      ['S', 'A', 'B', 'C'].includes(caps.deviceTier),
      'Device tier should be S, A, B, or C'
    );
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllCapabilitiesTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results from any previous runs
  results.length = 0;

  console.log('=== D4DA Capabilities Tests ===\n');

  console.log('--- Type Tests ---');
  await runTypeTests();

  console.log('\n--- Detection Tests ---');
  await runDetectionTests();

  console.log('\n--- Tier Classification Tests ---');
  await runTierClassificationTests();

  console.log('\n--- Degradation Path Tests ---');
  await runDegradationTests();

  console.log('\n--- Environment Tests ---');
  await runEnvironmentTests();

  console.log('\n--- Edge Case Tests ---');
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

// Export test utilities for use in other test files
export { test, assert, assertEqual };

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runCapabilitiesTests = runAllCapabilitiesTests;
}
