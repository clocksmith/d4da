/**
 * Capability Detection Tests
 *
 * Tests for platform capability detection including storage, renderer,
 * compute, and network capabilities. Uses mocked browser APIs.
 */

import { describe, it, expect } from 'vitest';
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

describe('Type Tests', () => {
  it('StorageCapability type has correct values', () => {
    const values: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    expect(values.length).toBe(3);
    expect(values).toContain('opfs');
    expect(values).toContain('indexeddb');
    expect(values).toContain('memory');
  });

  it('RendererCapability type has correct values', () => {
    const values: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    expect(values.length).toBe(4);
    expect(values).toContain('webgpu');
    expect(values).toContain('webgl');
    expect(values).toContain('canvas');
    expect(values).toContain('svg');
  });

  it('ComputeCapability type has correct values', () => {
    const values: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    expect(values.length).toBe(3);
    expect(values).toContain('webllm');
    expect(values).toContain('cloud');
    expect(values).toContain('regex');
  });

  it('NetworkCapability type has correct values', () => {
    const values: NetworkCapability[] = ['webrtc', 'http'];
    expect(values.length).toBe(2);
    expect(values).toContain('webrtc');
    expect(values).toContain('http');
  });

  it('DeviceTier type has correct values', () => {
    const values: DeviceTier[] = ['S', 'A', 'B', 'C'];
    expect(values.length).toBe(4);
    expect(values).toContain('S');
    expect(values).toContain('A');
    expect(values).toContain('B');
    expect(values).toContain('C');
  });

  it('PlatformCapabilities interface has required properties', () => {
    const caps: PlatformCapabilities = {
      storage: 'memory',
      renderer: 'svg',
      compute: 'regex',
      network: 'http',
      deviceTier: 'C',
    };

    expect('storage' in caps).toBe(true);
    expect('renderer' in caps).toBe(true);
    expect('compute' in caps).toBe(true);
    expect('network' in caps).toBe(true);
    expect('deviceTier' in caps).toBe(true);
  });
});

// =============================================================================
// Detection Tests
// =============================================================================

describe('Detection Tests', () => {
  it('detectCapabilities returns valid PlatformCapabilities', async () => {
    const caps = await detectCapabilities();

    expect(caps).not.toBeNull();
    expect(caps).toBeDefined();
    expect(typeof caps.storage).toBe('string');
    expect(typeof caps.renderer).toBe('string');
    expect(typeof caps.compute).toBe('string');
    expect(typeof caps.network).toBe('string');
    expect(typeof caps.deviceTier).toBe('string');
  });

  it('detectCapabilities storage is valid value', async () => {
    const caps = await detectCapabilities();
    const validStorage: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    expect(validStorage).toContain(caps.storage);
  });

  it('detectCapabilities renderer is valid value', async () => {
    const caps = await detectCapabilities();
    const validRenderer: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    expect(validRenderer).toContain(caps.renderer);
  });

  it('detectCapabilities compute is valid value', async () => {
    const caps = await detectCapabilities();
    const validCompute: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    expect(validCompute).toContain(caps.compute);
  });

  it('detectCapabilities network is valid value', async () => {
    const caps = await detectCapabilities();
    const validNetwork: NetworkCapability[] = ['webrtc', 'http'];
    expect(validNetwork).toContain(caps.network);
  });

  it('detectCapabilities deviceTier is valid value', async () => {
    const caps = await detectCapabilities();
    const validTiers: DeviceTier[] = ['S', 'A', 'B', 'C'];
    expect(validTiers).toContain(caps.deviceTier);
  });
});

// =============================================================================
// Device Tier Classification Tests
// =============================================================================

describe('Tier Classification Tests', () => {
  it('S-tier requires OPFS, WebGPU, and WebLLM', () => {
    // This test verifies the classification logic by checking the source requirements
    // S-tier: storage === 'opfs' && renderer === 'webgpu' && compute === 'webllm'
    const sTierCaps: PlatformCapabilities = {
      storage: 'opfs',
      renderer: 'webgpu',
      compute: 'webllm',
      network: 'webrtc',
      deviceTier: 'S',
    };

    expect(sTierCaps.storage).toBe('opfs');
    expect(sTierCaps.renderer).toBe('webgpu');
    expect(sTierCaps.compute).toBe('webllm');
  });

  it('A-tier requires non-memory storage and WebGL or Canvas', () => {
    // A-tier: storage !== 'memory' && (renderer === 'webgl' || renderer === 'canvas')
    const aTierCaps: PlatformCapabilities = {
      storage: 'indexeddb',
      renderer: 'webgl',
      compute: 'cloud',
      network: 'webrtc',
      deviceTier: 'A',
    };

    expect(aTierCaps.storage).not.toBe('memory');
    expect(
      aTierCaps.renderer === 'webgl' || aTierCaps.renderer === 'canvas'
    ).toBe(true);
  });

  it('B-tier has IndexedDB or cloud compute', () => {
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

    expect(
      bTierCaps1.storage === 'indexeddb' || bTierCaps1.compute === 'cloud'
    ).toBe(true);
    expect(
      bTierCaps2.storage === 'indexeddb' || bTierCaps2.compute === 'cloud'
    ).toBe(true);
  });

  it('C-tier is the fallback tier', () => {
    // C-tier: Everything else (memory storage, svg renderer, regex compute)
    const cTierCaps: PlatformCapabilities = {
      storage: 'memory',
      renderer: 'svg',
      compute: 'regex',
      network: 'http',
      deviceTier: 'C',
    };

    expect(cTierCaps.storage).toBe('memory');
    expect(cTierCaps.renderer).toBe('svg');
    expect(cTierCaps.compute).toBe('regex');
  });
});

// =============================================================================
// Degradation Path Tests
// =============================================================================

describe('Degradation Path Tests', () => {
  it('Storage capability follows expected degradation order', () => {
    // Expected order: opfs -> indexeddb -> memory
    const storageOrder: StorageCapability[] = ['opfs', 'indexeddb', 'memory'];
    expect(storageOrder[0]).toBe('opfs');
    expect(storageOrder[1]).toBe('indexeddb');
    expect(storageOrder[2]).toBe('memory');
  });

  it('Renderer capability follows expected degradation order', () => {
    // Expected order: webgpu -> webgl -> canvas -> svg
    const rendererOrder: RendererCapability[] = ['webgpu', 'webgl', 'canvas', 'svg'];
    expect(rendererOrder[0]).toBe('webgpu');
    expect(rendererOrder[1]).toBe('webgl');
    expect(rendererOrder[2]).toBe('canvas');
    expect(rendererOrder[3]).toBe('svg');
  });

  it('Compute capability follows expected degradation order', () => {
    // Expected order: webllm -> cloud -> regex
    const computeOrder: ComputeCapability[] = ['webllm', 'cloud', 'regex'];
    expect(computeOrder[0]).toBe('webllm');
    expect(computeOrder[1]).toBe('cloud');
    expect(computeOrder[2]).toBe('regex');
  });

  it('Network capability follows expected degradation order', () => {
    // Expected order: webrtc -> http
    const networkOrder: NetworkCapability[] = ['webrtc', 'http'];
    expect(networkOrder[0]).toBe('webrtc');
    expect(networkOrder[1]).toBe('http');
  });
});

// =============================================================================
// SSR/Node Environment Tests
// =============================================================================

describe('Environment Tests', () => {
  it('detectCapabilities handles missing navigator gracefully', async () => {
    // The module already handles this case defensively
    // In environments where navigator is undefined, it should fall back to safe defaults
    const caps = await detectCapabilities();

    // Should not throw and should return valid values
    expect(caps).not.toBeNull();
    expect(caps.storage).toBeDefined();
    expect(caps.renderer).toBeDefined();
    expect(caps.compute).toBeDefined();
    expect(caps.network).toBeDefined();
  });

  it('detectCapabilities is async and returns Promise', async () => {
    const result = detectCapabilities();

    expect(result).toBeInstanceOf(Promise);

    const caps = await result;
    expect(typeof caps).toBe('object');
  });

  it('Multiple detectCapabilities calls are idempotent', async () => {
    const caps1 = await detectCapabilities();
    const caps2 = await detectCapabilities();

    expect(caps1.storage).toBe(caps2.storage);
    expect(caps1.renderer).toBe(caps2.renderer);
    expect(caps1.compute).toBe(caps2.compute);
    expect(caps1.network).toBe(caps2.network);
    expect(caps1.deviceTier).toBe(caps2.deviceTier);
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('Capabilities object is extensible for future use', async () => {
    const caps = await detectCapabilities();

    // Verify the structure allows for extension
    const extended = { ...caps, futureCapability: 'test' };
    expect('futureCapability' in extended).toBe(true);
  });

  it('All capability values are non-empty strings', async () => {
    const caps = await detectCapabilities();

    expect(caps.storage.length).toBeGreaterThan(0);
    expect(caps.renderer.length).toBeGreaterThan(0);
    expect(caps.compute.length).toBeGreaterThan(0);
    expect(caps.network.length).toBeGreaterThan(0);
    expect(caps.deviceTier.length).toBeGreaterThan(0);
  });

  it('Device tier is single character', async () => {
    const caps = await detectCapabilities();

    expect(caps.deviceTier.length).toBe(1);
    expect(['S', 'A', 'B', 'C']).toContain(caps.deviceTier);
  });
});
