import { expect, test } from '@playwright/test';

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  // Explorer interaction tests do not depend on analytics or public peer discovery.
  await page.route('**/js/d4da-analytics.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.routeWebSocket(/wss:\/\/tracker\./, socket => socket.close());
});

test('search, API key focus, and local CSV recovery work on a narrow Explorer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const presets = page.getByRole('group', { name: 'Quick comparisons' }).getByRole('button');
  await expect(presets).toHaveCount(6);
  await expect(presets.last()).toBeInViewport();
  // No horizontal scrolling: the content is no wider than the visible width. With
  // scrollbar-gutter: stable, Linux Chromium lays the page out 10 px narrower (scrollWidth 380)
  // while the root still reports clientWidth 390; a macOS overlay scrollbar reserves nothing.
  const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(width.scroll).toBeLessThanOrEqual(width.client);

  const search = page.getByRole('textbox', { name: 'Search or add a time series' });
  await search.fill('oil');
  await expect(page.getByRole('search').getByRole('button', { name: /WTI Crude Oil Price/ })).toBeVisible();
  await search.fill('qzxqzxnoresult');
  await expect(page.getByText('No matching series. Try a source name', { exact: false })).toBeVisible();
  await search.press('Escape');
  await expect(page.getByText('No matching series. Try a source name', { exact: false })).toHaveCount(0);

  const keys = page.getByRole('button', { name: 'API keys', exact: true });
  await keys.press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(keys).toBeFocused();

  const upload = page.locator('input[type=file]');
  const status = page.locator('.d4-explorer-feedback');
  await upload.setInputFiles({ name: 'broken.csv', mimeType: 'text/csv', buffer: Buffer.from('color,shape\nblue,square') });
  await expect(status).toContainText('Use a CSV with date,value headers');
  await upload.setInputFiles({
    name: 'audit.csv', mimeType: 'text/csv', buffer: Buffer.from('date,value\n2024-12-31,42\n2025-01-02,24'),
  });
  await expect(status).toContainText('Imported audit.csv.', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Table', exact: true }).press('Enter');
  await expect(page.getByRole('row').filter({ hasText: '2024-12-31' })).toContainText('42');
  expect(page.url()).not.toContain('audit.csv');
  // Reload as soon as the table shows: the URL must already carry the view.
  expect(new URL(page.url()).searchParams.get('view')).toBe('table');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('columnheader', { name: 'audit.csv' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('columnheader', { name: /Geomagnetic Index/ })).toBeVisible();

  const catalog = page.getByRole('region', { name: 'Data catalog' });
  const expand = catalog.getByRole('button', { name: /Show all/ });
  const shown = catalog.locator('.d4-catalog-item');
  const advertised = Number((await expand.innerText()).match(/\d+/)?.[0]);
  const collapsed = await shown.count();
  await expand.click();
  await expect(shown).toHaveCount(collapsed + advertised);
  await page.getByRole('link', { name: 'Forecast rooms' }).click();
  await expect(page.getByRole('heading', { name: 'Your rooms' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('columnheader', { name: 'audit.csv' })).toBeVisible({ timeout: 20_000 });
});

test('a failed live fetch leaves a usable chart and can be retried', async ({ page }) => {
  let requests = 0;
  let fail = true;
  let finishFetch: (() => void) | undefined;
  await page.route('https://api.exchange.coinbase.com/products/BTC-USD/candles?*', async route => {
    requests++;
    if (fail) {
      await new Promise<void>(resolve => { finishFetch = resolve; });
      await route.abort();
      return;
    }
    const end = new URL(route.request().url()).searchParams.get('end')!;
    const timestamp = Math.floor(Date.parse(end) / 86_400_000) * 86_400;
    await route.fulfill({ json: [[timestamp, 100, 200, 150, 175, 10]] });
  });

  await page.goto('/');
  const chart = page.getByRole('region', { name: 'Comparison chart' });
  await expect(chart.getByRole('button', { name: /Remove Aurora Attention/ })).toBeVisible();
  const bitcoin = page.getByRole('region', { name: 'Data catalog' }).getByRole('button', { name: /Bitcoin USD/ });
  await bitcoin.dblclick();
  await expect(bitcoin).toHaveAttribute('aria-busy', 'true');
  await expect(bitcoin).toBeDisabled();
  await expect.poll(() => requests, { timeout: 20_000 }).toBe(1);
  await expect(page.locator('.d4-explorer-feedback')).toContainText('Loading Bitcoin USD');
  finishFetch?.();
  await expect(page.locator('.d4-explorer-feedback')).toContainText("Couldn't load Bitcoin USD");
  await expect(chart.getByRole('button', { name: /Remove Aurora Attention/ })).toBeVisible();
  await expect(bitcoin).toBeEnabled();

  fail = false;
  await bitcoin.click();
  await expect(chart.getByRole('button', { name: /Remove Bitcoin USD/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.d4-explorer-feedback')).toContainText('Added Bitcoin USD');
});
