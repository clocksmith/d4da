/**
 * PluginHost Unit Tests
 *
 * Tests for the plugin host module which manages plugin lifecycle,
 * sandboxing, and communication. Tests cover installation, validation,
 * viewport management, and instance tracking.
 */

import { describe, it, expect } from 'vitest';

import { PluginHost } from '../host';
import type {
  PluginManifest,
  PluginId,
  PluginVersion,
  PluginPermission,
  Viewport,
  InstalledPlugin,
} from '../types';

// =============================================================================
// Mock Factories
// =============================================================================

/**
 * Create a mock DataCatalog for testing.
 */
const createMockCatalog = () => ({
  init: async () => {},
  search: async () => ({ feeds: [], total: 0 }),
  getFeed: async () => null,
});

/**
 * Create a valid plugin manifest for testing.
 */
function createValidManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: 'test-plugin' as PluginId,
    name: 'Test Plugin',
    version: '1.0.0' as PluginVersion,
    author: 'Test Author',
    description: 'A test plugin for testing purposes',
    entry: 'index.js',
    permissions: ['data:read', 'render:canvas'] as PluginPermission[],
    pricing: { type: 'free' },
    ...overrides,
  };
}

/**
 * Create a minimal plugin bundle for testing.
 */
function createMinimalBundle(): string {
  return '// Plugin code\nconsole.log("Plugin loaded");';
}

// =============================================================================
// Construction Tests
// =============================================================================

describe('Construction Tests', () => {
  it('construction with defaults', () => {
    const host = new PluginHost();

    // Should not throw, and should have default state
    const instances = host.getInstances();
    expect(instances.length).toBe(0);

    const installed = host.getInstalled();
    expect(installed.length).toBe(0);
  });

  it('construction with custom catalog', () => {
    const mockCatalog = createMockCatalog();
    const host = new PluginHost({ catalog: mockCatalog as any });

    // Should accept custom catalog without error
    const instances = host.getInstances();
    expect(instances.length).toBe(0);
  });

  it('construction with callbacks', () => {
    let toastCalled = false;
    const host = new PluginHost({
      callbacks: {
        onToast: () => {
          toastCalled = true;
        },
      },
    });

    // Verify host was constructed with callbacks
    const instances = host.getInstances();
    expect(instances.length).toBe(0);
  });
});

// =============================================================================
// Installation Tests
// =============================================================================

describe('Installation Tests', () => {
  it('install() stores plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();
    const bundle = createMinimalBundle();

    await host.install(manifest, bundle);

    const installed = host.getInstalled();
    expect(installed.length).toBe(1);
    expect(installed[0].manifest.id).toBe('test-plugin' as PluginId);
    expect(installed[0].manifest.name).toBe('Test Plugin');
    expect(installed[0].installedAt > 0).toBe(true);
    expect(installed[0].bundle).toBe(bundle);
  });

  it('install() validates manifest - missing required fields', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const invalidManifest = {
      // Missing id, name, version
      author: 'Test',
      description: 'Test',
      entry: 'index.js',
      permissions: [],
      pricing: { type: 'free' as const },
    } as any;

    await expect(
      host.install(invalidManifest, createMinimalBundle())
    ).rejects.toThrow('missing required fields');
  });

  it('install() rejects oversized bundle', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();
    // Create a bundle larger than 10MB limit
    const oversizedBundle = 'x'.repeat(11 * 1024 * 1024);

    await expect(
      host.install(manifest, oversizedBundle)
    ).rejects.toThrow('Bundle size exceeds limit');
  });

  it('install() rejects invalid ID format - uppercase', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'Test-Plugin' as PluginId });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid plugin ID format');
  });

  it('install() rejects invalid ID format - special characters', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'test_plugin!' as PluginId });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid plugin ID format');
  });

  it('install() rejects invalid ID format - starts with hyphen', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: '-test-plugin' as PluginId });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid plugin ID format');
  });

  it('install() accepts valid single-char ID', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'a' as PluginId });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('a' as PluginId)).toBe(true);
  });

  it('install() rejects invalid version format', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: '1.0' as PluginVersion });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid version format');
  });

  it('install() rejects version with invalid characters', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: 'v1.0.0' as PluginVersion });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid version format');
  });

  it('install() accepts valid semver with prerelease', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: '1.0.0-beta.1' as PluginVersion });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('install() rejects invalid permissions', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      permissions: ['invalid:permission'] as any,
    });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid permission');
  });

  it('install() rejects path traversal in entry - double dot', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '../../../etc/passwd' });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('path traversal');
  });

  it('install() rejects path traversal in entry - leading slash', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '/etc/passwd' });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('path traversal');
  });

  it('install() rejects path traversal in entry - backslash', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '\\windows\\system32' });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('path traversal');
  });

  it('install() rejects http URLs in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'http://example.com/icon.png',
    });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('must be https');
  });

  it('install() accepts https URL in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'https://example.com/icon.png',
    });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('install() accepts data URI in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('install() rejects http URLs in previews', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      previews: ['https://example.com/preview1.png', 'http://insecure.com/preview2.png'],
    });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('must be https');
  });

  it('install() rejects name too long', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      name: 'x'.repeat(101),
    });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('1-100 characters');
  });

  it('install() rejects empty name', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      name: '',
    });

    // Empty name fails the required-fields check before the length check
    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('missing required fields');
  });
});

// =============================================================================
// Installation Query Tests
// =============================================================================

describe('Installation Query Tests', () => {
  it('isInstalled() returns true for installed plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('isInstalled() returns false for not installed plugin', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    expect(host.isInstalled('nonexistent' as PluginId)).toBe(false);
  });

  it('getInstalled() returns all installed plugins', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    await host.install(createValidManifest({ id: 'plugin-a' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-b' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-c' as PluginId }), createMinimalBundle());

    const installed = host.getInstalled();
    expect(installed.length).toBe(3);

    const ids = installed.map((p) => p.manifest.id);
    expect(ids.includes('plugin-a' as PluginId)).toBe(true);
    expect(ids.includes('plugin-b' as PluginId)).toBe(true);
    expect(ids.includes('plugin-c' as PluginId)).toBe(true);
  });

  it('getInstalled() returns empty array when none installed', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const installed = host.getInstalled();
    expect(installed.length).toBe(0);
    expect(Array.isArray(installed)).toBe(true);
  });
});

// =============================================================================
// Uninstall Tests
// =============================================================================

describe('Uninstall Tests', () => {
  it('uninstall() removes plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();

    await host.install(manifest, createMinimalBundle());
    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);

    await host.uninstall('test-plugin' as PluginId);

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(false);
    expect(host.getInstalled().length).toBe(0);
  });

  it('uninstall() handles non-existent plugin gracefully', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    // Should not throw
    await host.uninstall('nonexistent' as PluginId);

    expect(host.getInstalled().length).toBe(0);
  });

  it('uninstall() only removes specified plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    await host.install(createValidManifest({ id: 'plugin-a' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-b' as PluginId }), createMinimalBundle());

    await host.uninstall('plugin-a' as PluginId);

    expect(host.isInstalled('plugin-a' as PluginId)).toBe(false);
    expect(host.isInstalled('plugin-b' as PluginId)).toBe(true);
    expect(host.getInstalled().length).toBe(1);
  });
});

// =============================================================================
// Viewport Tests
// =============================================================================

describe('Viewport Tests', () => {
  it('setViewport() updates viewport', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const newViewport: Viewport = { xMin: 100, xMax: 500, yMin: 0, yMax: 200 };

    host.setViewport(newViewport);

    const viewport = host.getViewport();
    expect(viewport.xMin).toBe(100);
    expect(viewport.xMax).toBe(500);
    expect(viewport.yMin).toBe(0);
    expect(viewport.yMax).toBe(200);
  });

  it('getViewport() returns current viewport', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    // Should have default viewport
    const viewport = host.getViewport();
    expect(typeof viewport.xMin === 'number').toBe(true);
    expect(typeof viewport.xMax === 'number').toBe(true);
    expect(typeof viewport.yMin === 'number').toBe(true);
    expect(typeof viewport.yMax === 'number').toBe(true);
  });

  it('getViewport() returns same object after set', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const viewport1: Viewport = { xMin: 10, xMax: 20, yMin: 30, yMax: 40 };

    host.setViewport(viewport1);

    const retrieved = host.getViewport();
    expect(retrieved.xMin).toBe(viewport1.xMin);
    expect(retrieved.xMax).toBe(viewport1.xMax);
    expect(retrieved.yMin).toBe(viewport1.yMin);
    expect(retrieved.yMax).toBe(viewport1.yMax);
  });

  it('viewport updates are independent', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    host.setViewport({ xMin: 0, xMax: 100, yMin: 0, yMax: 50 });
    const first = host.getViewport();

    host.setViewport({ xMin: 200, xMax: 400, yMin: 100, yMax: 200 });
    const second = host.getViewport();

    expect(second.xMin).toBe(200);
    expect(second.xMax).toBe(400);
  });
});

// =============================================================================
// Instance Tests
// =============================================================================

describe('Instance Tests', () => {
  it('getInstances() returns empty array initially', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const instances = host.getInstances();

    expect(instances.length).toBe(0);
    expect(Array.isArray(instances)).toBe(true);
  });

  it('getInstance() returns null for unknown instance', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const instance = host.getInstance('unknown-instance-id');

    expect(instance).toBeNull();
  });
});

// =============================================================================
// Database Service Tests
// =============================================================================

describe('Database Service Tests', () => {
  it('setDatabase() accepts database service', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const mockDb = {
      querySeries: async () => ({ timestamps: new Float64Array(0), values: new Float64Array(0) }),
    };

    // Should not throw
    host.setDatabase(mockDb as any);
  });
});

// =============================================================================
// Manifest Validation Edge Cases
// =============================================================================

describe('Manifest Validation Edge Cases', () => {
  it('accepts all valid permissions', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const allPermissions: PluginPermission[] = [
      'data:read',
      'data:write',
      'render:canvas',
      'render:dom',
      'ui:toast',
      'ui:modal',
      'ui:prompt',
      'storage:local',
      'network:fetch',
    ];

    const manifest = createValidManifest({ permissions: allPermissions });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('accepts empty permissions array', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ permissions: [] });

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('test-plugin' as PluginId)).toBe(true);
  });

  it('rejects invalid URL format in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'not-a-valid-url',
    });

    await expect(
      host.install(manifest, createMinimalBundle())
    ).rejects.toThrow('Invalid icon URL');
  });

  it('accepts manifest without optional fields', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest: PluginManifest = {
      id: 'minimal' as PluginId,
      name: 'Minimal Plugin',
      version: '1.0.0' as PluginVersion,
      author: 'Test',
      description: 'Minimal',
      entry: 'index.js',
      permissions: [],
      pricing: { type: 'free' },
      // No icon, previews, category, tags, minHostVersion
    };

    await host.install(manifest, createMinimalBundle());

    expect(host.isInstalled('minimal' as PluginId)).toBe(true);
  });

  it('accepts long valid plugin IDs', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      id: 'my-really-long-plugin-name-with-many-hyphens' as PluginId,
    });

    await host.install(manifest, createMinimalBundle());

    expect(
      host.isInstalled('my-really-long-plugin-name-with-many-hyphens' as PluginId)
    ).toBe(true);
  });
});
