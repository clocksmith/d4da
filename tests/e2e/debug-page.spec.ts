import { test, expect } from '@playwright/test';

test('debug page load', async ({ page }) => {
  // Capture console messages
  const consoleLogs: string[] = [];
  page.on('console', msg => {
    consoleLogs.push(`[${msg.type()}] ${msg.text()}`);
  });

  // Capture page errors
  const pageErrors: string[] = [];
  page.on('pageerror', err => {
    pageErrors.push(err.message);
  });

  await page.goto('/e2e-full-stack.html?role=debug');

  // Wait a bit for scripts to load
  await page.waitForTimeout(5000);

  // Get page state
  const status = await page.locator('#status').textContent();
  const role = await page.locator('#role').textContent();
  const peerId = await page.locator('#peer-id').textContent();

  console.log('\n=== Page State ===');
  console.log(`Status: ${status}`);
  console.log(`Role: ${role}`);
  console.log(`Peer ID: ${peerId}`);

  console.log('\n=== Console Logs ===');
  for (const log of consoleLogs) {
    console.log(log);
  }

  console.log('\n=== Page Errors ===');
  for (const err of pageErrors) {
    console.log(err);
  }

  // Check if fullStack exists
  const hasFullStack = await page.evaluate(() => {
    return typeof (window as any).fullStack !== 'undefined';
  });
  console.log(`\nHas fullStack: ${hasFullStack}`);

  if (hasFullStack) {
    const isReady = await page.evaluate(() => {
      return (window as any).fullStack?.isReady();
    });
    console.log(`Is ready: ${isReady}`);
  }

  // This test always passes - we just want to see the output
  expect(true).toBe(true);
});
