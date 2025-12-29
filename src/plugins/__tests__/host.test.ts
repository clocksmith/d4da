/**
 * PluginHost Unit Tests
 *
 * Tests for the plugin host module which manages plugin lifecycle,
 * sandboxing, and communication. Tests cover installation, validation,
 * viewport management, and instance tracking.
 */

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
  let errorMessage = '';
  try {
    fn();
  } catch (e) {
    threw = true;
    errorMessage = e instanceof Error ? e.message : String(e);
  }
  if (!threw) {
    throw new Error('Expected function to throw, but it did not');
  }
  if (expectedMessage && !errorMessage.includes(expectedMessage)) {
    throw new Error(`Expected error message to include "${expectedMessage}", got "${errorMessage}"`);
  }
}

async function assertThrowsAsync(fn: () => Promise<void>, expectedMessage?: string): Promise<void> {
  let threw = false;
  let errorMessage = '';
  try {
    await fn();
  } catch (e) {
    threw = true;
    errorMessage = e instanceof Error ? e.message : String(e);
  }
  if (!threw) {
    throw new Error('Expected function to throw, but it did not');
  }
  if (expectedMessage && !errorMessage.includes(expectedMessage)) {
    throw new Error(`Expected error message to include "${expectedMessage}", got "${errorMessage}"`);
  }
}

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

async function runConstructionTests(): Promise<void> {
  await test('construction with defaults', () => {
    const host = new PluginHost();

    // Should not throw, and should have default state
    const instances = host.getInstances();
    assertEqual(instances.length, 0, 'Should have no instances initially');

    const installed = host.getInstalled();
    assertEqual(installed.length, 0, 'Should have no installed plugins initially');
  });

  await test('construction with custom catalog', () => {
    const mockCatalog = createMockCatalog();
    const host = new PluginHost({ catalog: mockCatalog as any });

    // Should accept custom catalog without error
    const instances = host.getInstances();
    assertEqual(instances.length, 0, 'Should have no instances initially');
  });

  await test('construction with callbacks', () => {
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
    assertEqual(instances.length, 0, 'Should have no instances initially');
  });
}

// =============================================================================
// Installation Tests
// =============================================================================

async function runInstallationTests(): Promise<void> {
  await test('install() stores plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();
    const bundle = createMinimalBundle();

    await host.install(manifest, bundle);

    const installed = host.getInstalled();
    assertEqual(installed.length, 1, 'Should have one installed plugin');
    assertEqual(installed[0].manifest.id, 'test-plugin' as PluginId);
    assertEqual(installed[0].manifest.name, 'Test Plugin');
    assert(installed[0].installedAt > 0, 'Should have installation timestamp');
    assertEqual(installed[0].bundle, bundle, 'Should store bundle');
  });

  await test('install() validates manifest - missing required fields', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const invalidManifest = {
      // Missing id, name, version
      author: 'Test',
      description: 'Test',
      entry: 'index.js',
      permissions: [],
      pricing: { type: 'free' as const },
    } as any;

    await assertThrowsAsync(
      () => host.install(invalidManifest, createMinimalBundle()),
      'missing required fields'
    );
  });

  await test('install() rejects oversized bundle', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();
    // Create a bundle larger than 10MB limit
    const oversizedBundle = 'x'.repeat(11 * 1024 * 1024);

    await assertThrowsAsync(
      () => host.install(manifest, oversizedBundle),
      'Bundle size exceeds limit'
    );
  });

  await test('install() rejects invalid ID format - uppercase', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'Test-Plugin' as PluginId });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid plugin ID format'
    );
  });

  await test('install() rejects invalid ID format - special characters', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'test_plugin!' as PluginId });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid plugin ID format'
    );
  });

  await test('install() rejects invalid ID format - starts with hyphen', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: '-test-plugin' as PluginId });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid plugin ID format'
    );
  });

  await test('install() accepts valid single-char ID', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ id: 'a' as PluginId });

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('a' as PluginId), 'Should accept single character ID');
  });

  await test('install() rejects invalid version format', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: '1.0' as PluginVersion });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid version format'
    );
  });

  await test('install() rejects version with invalid characters', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: 'v1.0.0' as PluginVersion });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid version format'
    );
  });

  await test('install() accepts valid semver with prerelease', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ version: '1.0.0-beta.1' as PluginVersion });

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('test-plugin' as PluginId), 'Should accept semver with prerelease');
  });

  await test('install() rejects invalid permissions', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      permissions: ['invalid:permission'] as any,
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid permission'
    );
  });

  await test('install() rejects path traversal in entry - double dot', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '../../../etc/passwd' });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'path traversal'
    );
  });

  await test('install() rejects path traversal in entry - leading slash', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '/etc/passwd' });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'path traversal'
    );
  });

  await test('install() rejects path traversal in entry - backslash', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ entry: '\\windows\\system32' });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'path traversal'
    );
  });

  await test('install() rejects http URLs in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'http://example.com/icon.png',
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'must be https'
    );
  });

  await test('install() accepts https URL in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'https://example.com/icon.png',
    });

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('test-plugin' as PluginId), 'Should accept https icon URL');
  });

  await test('install() accepts data URI in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    });

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('test-plugin' as PluginId), 'Should accept data URI icon');
  });

  await test('install() rejects http URLs in previews', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      previews: ['https://example.com/preview1.png', 'http://insecure.com/preview2.png'],
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'must be https'
    );
  });

  await test('install() rejects name too long', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      name: 'x'.repeat(101),
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      '1-100 characters'
    );
  });

  await test('install() rejects empty name', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      name: '',
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      '1-100 characters'
    );
  });
}

// =============================================================================
// Installation Query Tests
// =============================================================================

async function runInstallationQueryTests(): Promise<void> {
  await test('isInstalled() returns true for installed plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('test-plugin' as PluginId), 'Should return true for installed plugin');
  });

  await test('isInstalled() returns false for not installed plugin', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    assert(!host.isInstalled('nonexistent' as PluginId), 'Should return false for non-installed plugin');
  });

  await test('getInstalled() returns all installed plugins', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    await host.install(createValidManifest({ id: 'plugin-a' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-b' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-c' as PluginId }), createMinimalBundle());

    const installed = host.getInstalled();
    assertEqual(installed.length, 3, 'Should have three installed plugins');

    const ids = installed.map((p) => p.manifest.id);
    assert(ids.includes('plugin-a' as PluginId), 'Should include plugin-a');
    assert(ids.includes('plugin-b' as PluginId), 'Should include plugin-b');
    assert(ids.includes('plugin-c' as PluginId), 'Should include plugin-c');
  });

  await test('getInstalled() returns empty array when none installed', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const installed = host.getInstalled();
    assertEqual(installed.length, 0, 'Should return empty array');
    assert(Array.isArray(installed), 'Should return an array');
  });
}

// =============================================================================
// Uninstall Tests
// =============================================================================

async function runUninstallTests(): Promise<void> {
  await test('uninstall() removes plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest();

    await host.install(manifest, createMinimalBundle());
    assert(host.isInstalled('test-plugin' as PluginId), 'Should be installed');

    await host.uninstall('test-plugin' as PluginId);

    assert(!host.isInstalled('test-plugin' as PluginId), 'Should not be installed after uninstall');
    assertEqual(host.getInstalled().length, 0, 'Should have no installed plugins');
  });

  await test('uninstall() handles non-existent plugin gracefully', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    // Should not throw
    await host.uninstall('nonexistent' as PluginId);

    assertEqual(host.getInstalled().length, 0, 'Should still have no installed plugins');
  });

  await test('uninstall() only removes specified plugin', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    await host.install(createValidManifest({ id: 'plugin-a' as PluginId }), createMinimalBundle());
    await host.install(createValidManifest({ id: 'plugin-b' as PluginId }), createMinimalBundle());

    await host.uninstall('plugin-a' as PluginId);

    assert(!host.isInstalled('plugin-a' as PluginId), 'plugin-a should be uninstalled');
    assert(host.isInstalled('plugin-b' as PluginId), 'plugin-b should still be installed');
    assertEqual(host.getInstalled().length, 1, 'Should have one plugin remaining');
  });
}

// =============================================================================
// Viewport Tests
// =============================================================================

async function runViewportTests(): Promise<void> {
  await test('setViewport() updates viewport', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const newViewport: Viewport = { xMin: 100, xMax: 500, yMin: 0, yMax: 200 };

    host.setViewport(newViewport);

    const viewport = host.getViewport();
    assertEqual(viewport.xMin, 100);
    assertEqual(viewport.xMax, 500);
    assertEqual(viewport.yMin, 0);
    assertEqual(viewport.yMax, 200);
  });

  await test('getViewport() returns current viewport', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    // Should have default viewport
    const viewport = host.getViewport();
    assert(typeof viewport.xMin === 'number', 'xMin should be a number');
    assert(typeof viewport.xMax === 'number', 'xMax should be a number');
    assert(typeof viewport.yMin === 'number', 'yMin should be a number');
    assert(typeof viewport.yMax === 'number', 'yMax should be a number');
  });

  await test('getViewport() returns same object after set', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const viewport1: Viewport = { xMin: 10, xMax: 20, yMin: 30, yMax: 40 };

    host.setViewport(viewport1);

    const retrieved = host.getViewport();
    assertEqual(retrieved.xMin, viewport1.xMin);
    assertEqual(retrieved.xMax, viewport1.xMax);
    assertEqual(retrieved.yMin, viewport1.yMin);
    assertEqual(retrieved.yMax, viewport1.yMax);
  });

  await test('viewport updates are independent', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    host.setViewport({ xMin: 0, xMax: 100, yMin: 0, yMax: 50 });
    const first = host.getViewport();

    host.setViewport({ xMin: 200, xMax: 400, yMin: 100, yMax: 200 });
    const second = host.getViewport();

    assertEqual(second.xMin, 200);
    assertEqual(second.xMax, 400);
  });
}

// =============================================================================
// Instance Tests
// =============================================================================

async function runInstanceTests(): Promise<void> {
  await test('getInstances() returns empty array initially', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const instances = host.getInstances();

    assertEqual(instances.length, 0, 'Should have no instances initially');
    assert(Array.isArray(instances), 'Should return an array');
  });

  await test('getInstance() returns null for unknown instance', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });

    const instance = host.getInstance('unknown-instance-id');

    assertEqual(instance, null, 'Should return null for unknown instance');
  });
}

// =============================================================================
// Database Service Tests
// =============================================================================

async function runDatabaseServiceTests(): Promise<void> {
  await test('setDatabase() accepts database service', () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const mockDb = {
      querySeries: async () => ({ timestamps: new Float64Array(0), values: new Float64Array(0) }),
    };

    // Should not throw
    host.setDatabase(mockDb as any);
  });
}

// =============================================================================
// Manifest Validation Edge Cases
// =============================================================================

async function runManifestValidationEdgeCases(): Promise<void> {
  await test('accepts all valid permissions', async () => {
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

    assert(host.isInstalled('test-plugin' as PluginId), 'Should accept all valid permissions');
  });

  await test('accepts empty permissions array', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({ permissions: [] });

    await host.install(manifest, createMinimalBundle());

    assert(host.isInstalled('test-plugin' as PluginId), 'Should accept empty permissions');
  });

  await test('rejects invalid URL format in icon', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      icon: 'not-a-valid-url',
    });

    await assertThrowsAsync(
      () => host.install(manifest, createMinimalBundle()),
      'Invalid icon URL'
    );
  });

  await test('accepts manifest without optional fields', async () => {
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

    assert(host.isInstalled('minimal' as PluginId), 'Should accept minimal manifest');
  });

  await test('accepts long valid plugin IDs', async () => {
    const host = new PluginHost({ catalog: createMockCatalog() as any });
    const manifest = createValidManifest({
      id: 'my-really-long-plugin-name-with-many-hyphens' as PluginId,
    });

    await host.install(manifest, createMinimalBundle());

    assert(
      host.isInstalled('my-really-long-plugin-name-with-many-hyphens' as PluginId),
      'Should accept long valid ID'
    );
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllPluginHostTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA PluginHost Tests ===\n');

  console.log('--- Construction Tests ---');
  await runConstructionTests();

  console.log('\n--- Installation Tests ---');
  await runInstallationTests();

  console.log('\n--- Installation Query Tests ---');
  await runInstallationQueryTests();

  console.log('\n--- Uninstall Tests ---');
  await runUninstallTests();

  console.log('\n--- Viewport Tests ---');
  await runViewportTests();

  console.log('\n--- Instance Tests ---');
  await runInstanceTests();

  console.log('\n--- Database Service Tests ---');
  await runDatabaseServiceTests();

  console.log('\n--- Manifest Validation Edge Cases ---');
  await runManifestValidationEdgeCases();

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
  (window as any).runPluginHostTests = runAllPluginHostTests;
}
