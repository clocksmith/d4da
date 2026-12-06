import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E Test Configuration
 *
 * Run with: npm run test:e2e
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false, // Run tests sequentially for P2P coordination
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1, // Single worker for P2P tests
  // `list` puts each test and its failure in the CI log; `html` is uploaded as an artifact.
  reporter: [['list'], ['html', { open: 'never' }], ['./scripts/e2e-reporter.ts']],
  // Keep Playwright's .last-run.json, traces and attachments inside a distinct attempt.
  outputDir: `artifacts/e2e-output/${new Date().toISOString().replaceAll(':', '-')}-${process.pid}`,

  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
    video: 'on-first-retry',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    // Firefox has different WebRTC behavior - good for compatibility testing
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            // Playwright models peers as isolated browser contexts. Firefox's
            // per-context mDNS hostnames cannot resolve across that artificial
            // boundary, so expose host candidates in this local test process.
            // Production Firefox keeps its normal host-address privacy policy.
            'media.peerconnection.ice.obfuscate_host_addresses': false,
          },
        },
      },
    },
  ],

  // Start dev server and signaling server before tests
  webServer: [
    {
      command: 'npm run signaling',
      port: 8080,
      reuseExistingServer: !process.env.CI,
      timeout: 10000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1',
      port: 5173,
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
  ],
});
