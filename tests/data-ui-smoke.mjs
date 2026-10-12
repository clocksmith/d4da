import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Run against the actual built UI; keep screenshots/captures outside Git.
const origin = process.env.D4DA_UI_ORIGIN ?? 'http://127.0.0.1:5198';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(origin);
    await page.locator('.room-saved-empty').waitFor();
    assert.equal(await page.locator('.room-home-link').count(), 0);
    assert.equal(await page.getByRole('heading', { name: /^Your rooms/ }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole('button', { name: 'Join with invitation', exact: true }).click();
    const invitation = page.getByLabel('Invitation or connection message', { exact: true });
    await invitation.waitFor();
    assert.equal(await invitation.isVisible(), true);
    await invitation.fill('not an invitation');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('alert').waitFor(); // Bad invitations still expose real failures.
    await page.getByRole('button', { name: 'Close Join a room', exact: true }).click();
    await page.getByRole('button', { name: 'Start a new room', exact: true }).click();
    await page.getByRole('button', { name: /^Single series/ }).click();
    await page.locator('[data-starter="eia"]').click();
    await page.locator('.comparison-overlay-surface').waitFor();
    assert.equal(await page.locator('.room-home-link').isVisible(), true);
    await page.getByRole('button', { name: 'Forecasts', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Run forecast', exact: true }).isEnabled(), true);
    assert.equal(await page.getByText('No forecasts saved yet', { exact: true }).isVisible(), true);
    assert.equal(await page.getByText(/37 MB first download/).isVisible(), false);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const model = page.getByLabel('Include Chronos-Bolt / 37 MB first download', { exact: true });
    await model.waitFor();
    assert.equal(await model.isVisible(), true);
    await model.uncheck();
    await page.getByRole('button', { name: 'Close Forecast settings', exact: true }).click();
    await page.getByRole('button', { name: 'Run forecast', exact: true }).click();
    await page.locator('.room-notice:visible').waitFor();
    assert.match(await page.locator('.room-notice:visible').innerText(), /Forecasts saved\./);
    await page.waitForFunction(() => document.querySelectorAll('.room-forecast-workspace tbody tr').length === 3);
    assert.equal(await page.locator('.room-forecast-workspace tbody tr').count(), 3);
    assert.equal(await page.getByText('10-90% intervals are estimates, not guarantees.', { exact: true }).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log(`${width}px: forecasts passed`);
    await page.getByRole('link', { name: 'D4DA rooms', exact: true }).click();
    await page.locator('.room-library-row').waitFor();
    console.log(`${width}px: library passed`);
    await page.getByRole('link', { name: 'Data Explorer', exact: true }).click();
    await page.getByRole('heading', { name: 'Data Explorer', exact: true }).waitFor();
    console.log(`${width}px: Explorer opened`);
    await page.getByRole('button', { name: /^System/ }).click();
    await page.locator('#d4-system-panel [title="Export stats"]').waitFor();
    assert.equal(await page.getByText('Network Monitor', { exact: true }).count(), 0);
    assert.equal(await page.locator('#d4-system-panel').isVisible(), true);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(`${width}px: room creation, invitation error, hidden model details, three saved baseline forecasts, retained uncertainty, navigation and Network controls passed`);
    await context.close();
  }
} finally {
  await browser.close();
}
