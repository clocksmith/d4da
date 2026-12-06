import { expect, test, type Page } from '@playwright/test';

// The Storage tab of the network monitor (/dash), running on the vanilla-web-starter DOM runtime.
// Acceptance: a refresh preserves a typed retention value, and a prune shows and uses exactly
// that value before anything is deleted. Receipts are real IndexedDB records written through the
// app's own storage module.

test.describe.configure({ timeout: 90_000 });

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// The page's console, errors and workers, printed only when a test fails: a stats database that
// never answers leaves nothing else in the CI log to show which call stalled.
const pageLog = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const log: string[] = [];
  pageLog.set(page, log);
  const started = Date.now();
  const note = (line: string) => log.push(`+${((Date.now() - started) / 1000).toFixed(1)}s ${line}`);
  page.on('console', message => note(`[${message.type()}] ${message.text()}`));
  page.on('pageerror', error => note(`[pageerror] ${error.message}`));
  page.on('worker', worker => note(`[worker] ${worker.url()}`));
  await page.route('**/js/d4da-analytics.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.routeWebSocket(/wss:\/\/tracker\./, socket => socket.close());
});

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  // Where a stalled stats database is waiting: unanswered requests, and who holds the OPFS lock.
  const database = await page.evaluate(async (modulePath) => {
    const { getDatabaseService } = (await import(/* @vite-ignore */ modulePath)) as {
      getDatabaseService(): { pendingRequests(): unknown };
    };
    return { pending: getDatabaseService().pendingRequests(), locks: await navigator.locks.query() };
  }, '/src/lib/db-singleton.ts').catch((error: unknown) => ({ unavailable: String(error) }));
  pageLog.get(page)?.push(`[database] ${JSON.stringify(database)}`);
  const log = pageLog.get(page)?.join('\n') ?? '';
  console.log(`=== Page log: ${testInfo.title} ===\n${log}`);
  await testInfo.attach('page-log', { body: log, contentType: 'text/plain' });
});

// The page imports the app's own storage module from the dev server. The specifier is passed in
// as data so the test's type-check does not try to resolve a browser URL.
const RECEIPT_MODULE = '/src/network/persistent-receipts.ts';
type ReceiptModule = {
  getPersistentReceiptStorage(): { store(receipt: unknown): Promise<void>; getAll(): Promise<{ id: string }[]> };
};

async function storeReceipt(page: Page, id: string, ageDays: number): Promise<void> {
  await storeReceiptAt(page, id, Date.now() - ageDays * DAY);
}

async function storeReceiptAt(page: Page, id: string, timestamp: number): Promise<void> {
  await page.evaluate(async ({ id, timestamp, modulePath }) => {
    const { getPersistentReceiptStorage } = (await import(/* @vite-ignore */ modulePath)) as ReceiptModule;
    await getPersistentReceiptStorage().store({
      id, dataHash: `hash-${id}`, feedId: 'feed-test', from: '0xfrom', to: '0xto', sizeBytes: 100, timestamp, settled: false, signature: 'test',
    });
  }, { id, timestamp, modulePath: RECEIPT_MODULE });
}

async function receiptIds(page: Page): Promise<string[]> {
  return page.evaluate(async (modulePath) => {
    const { getPersistentReceiptStorage } = (await import(/* @vite-ignore */ modulePath)) as ReceiptModule;
    return (await getPersistentReceiptStorage().getAll()).map(receipt => receipt.id).sort();
  }, RECEIPT_MODULE);
}

// The network monitor's stats database (DuckDB in a worker, stored in OPFS), through the app's module.
const STATS_MODULE = '/src/lib/db-singleton.ts';
type StatsModule = {
  getDatabaseService(): {
    insertNetworkStats(stats: unknown): Promise<void>;
    getStatsCount(): Promise<{ networkStats: number }>;
  };
};

async function storeNetworkStats(page: Page, ageDays: number): Promise<void> {
  await page.evaluate(async ({ timestamp, modulePath }) => {
    const { getDatabaseService } = (await import(/* @vite-ignore */ modulePath)) as StatsModule;
    await getDatabaseService().insertNetworkStats({
      timestamp,
      peers: { total: 1, active: 1, connected: 1 },
      dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      mesh: { direct: 0, known: 0, relayed: 0 },
      transfer: { requests: 0, success: 0, failed: 0, bytes: 0 },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    });
  }, { timestamp: Date.now() - ageDays * DAY, modulePath: STATS_MODULE });
}

async function networkStatsCount(page: Page): Promise<number> {
  return page.evaluate(async (modulePath) => {
    const { getDatabaseService } = (await import(/* @vite-ignore */ modulePath)) as StatsModule;
    return (await getDatabaseService().getStatsCount()).networkStats;
  }, STATS_MODULE);
}

async function openStorage(page: Page) {
  await page.goto('/dash');
  await storeReceipt(page, 'age-03', 3);
  await storeReceipt(page, 'age-10', 10);
  await storeReceipt(page, 'age-40', 40);
  await page.getByRole('button', { name: 'Storage', exact: true }).click();
  const total = page.locator('.d4-card', { hasText: 'Transfer Receipts' }).locator('.d4-info-row', { hasText: 'Total' }).locator('.d4-info-row__value');
  await expect(total).toHaveText('3');
  return { field: page.locator('[data-retention-days]'), total };
}

test('a typed retention value, its focus and its caret survive refreshes that change the figures', async ({ page }) => {
  const { field, total } = await openStorage(page);
  await field.fill('7');
  await field.evaluate((input: HTMLInputElement) => {
    (input as unknown as { marker: string }).marker = 'same-node';
  });

  // A new receipt can only reach the Total figure through a refresh of the tab.
  await storeReceipt(page, 'age-00', 0);
  await expect(total).toHaveText('4', { timeout: 15_000 });
  await storeReceipt(page, 'age-01', 1);
  await expect(total).toHaveText('5', { timeout: 15_000 });

  await expect(field).toHaveValue('7');
  await expect(field).toBeFocused();
  expect(await field.evaluate(input => (input as unknown as { marker?: string }).marker)).toBe('same-node');

  // Half-typed text is left alone too: nothing rewrites the field on blur or on refresh.
  await field.fill('');
  await field.pressSequentially('12');
  await storeReceipt(page, 'age-02', 2);
  await expect(total).toHaveText('6', { timeout: 15_000 });
  await expect(field).toHaveValue('12');
});

test('prune shows the typed number, deletes nothing until confirmed, then deletes by exactly that number', async ({ page }) => {
  // Two stats rows on either side of the cutoff. openStorage loads the page again, so the prune
  // below meets a stats database that is still starting (several seconds in Firefox).
  await page.goto('/dash');
  await storeNetworkStats(page, 20);
  await storeNetworkStats(page, 1);
  const { field, total } = await openStorage(page);
  await field.fill('7');
  await page.getByRole('button', { name: 'Prune Old Data' }).click();

  const dialog = page.locator('dialog[data-confirm="prune"]');
  await expect(dialog.locator('[data-confirm-message]')).toHaveText('Delete all data older than 7 days? This cannot be undone.');

  // The question stays open across a refresh and nothing has been deleted.
  await storeReceipt(page, 'age-00', 0);
  await expect(total).toHaveText('4', { timeout: 15_000 });
  await expect(dialog).toBeVisible();
  expect(await receiptIds(page)).toEqual(['age-00', 'age-03', 'age-10', 'age-40']);

  await dialog.locator('[data-confirm-accept]').click();
  // Two receipts and the 20-day stats row. The tab waits for the stats database to start.
  await expect(page.locator('[data-storage-message]')).toHaveText('Pruned 3 records older than 7 days', { timeout: 30_000 });
  expect(await networkStatsCount(page)).toBe(1);
  // 7 days removes the 10- and 40-day receipts. The old default of 30 would have kept age-10.
  expect(await receiptIds(page)).toEqual(['age-00', 'age-03']);
  await expect(total).toHaveText('2');
  await expect(field).toHaveValue('7');
});

test('cancelling, or an entry that is not a whole number of days from 1 to 365, deletes nothing', async ({ page }) => {
  const { field } = await openStorage(page);
  const all = ['age-03', 'age-10', 'age-40'];

  await field.fill('1');
  await page.getByRole('button', { name: 'Prune Old Data' }).click();
  const dialog = page.locator('dialog[data-confirm="prune"]');
  await expect(dialog.locator('[data-confirm-message]')).toContainText('older than 1 days');
  await dialog.locator('[data-confirm-cancel]').click();
  await expect(dialog).toHaveCount(0);
  expect(await receiptIds(page)).toEqual(all);

  await page.getByRole('button', { name: 'Prune Old Data' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await receiptIds(page)).toEqual(all);

  for (const entry of ['500', '0', '']) {
    await field.fill(entry);
    await page.getByRole('button', { name: 'Prune Old Data' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await field.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
    await expect(field).toHaveValue(entry);
    await expect(page.getByRole('button', { name: 'Prune Old Data' })).toBeEnabled();
    expect(await receiptIds(page)).toEqual(all);
  }
});

test('the prune uses the cutoff of the moment it asked, through a refresh and however long the answer takes', async ({ page }) => {
  const asked = Date.now();
  await page.goto('/dash');
  // One hour inside 7 days when asked; outside once two more hours pass.
  await storeReceiptAt(page, 'edge', asked - 7 * DAY + HOUR);
  await storeReceiptAt(page, 'age-10', asked - 10 * DAY);
  await storeReceiptAt(page, 'age-01', asked - DAY);
  await page.getByRole('button', { name: 'Storage', exact: true }).click();
  const total = page.locator('.d4-card', { hasText: 'Transfer Receipts' }).locator('.d4-info-row', { hasText: 'Total' }).locator('.d4-info-row__value');
  await expect(total).toHaveText('3');
  const field = page.locator('[data-retention-days]');
  await field.fill('7');
  await page.getByRole('button', { name: 'Prune Old Data' }).click();

  const dialog = page.locator('dialog[data-confirm="prune"]');
  await expect(dialog.locator('[data-confirm-message]')).toHaveText('Delete all data older than 7 days? This cannot be undone.');
  await expect(dialog.locator('[data-confirm-cancel]')).toHaveText('Cancel');
  await storeReceiptAt(page, 'age-00', Date.now());
  await expect(total).toHaveText('4', { timeout: 15_000 });
  // Answer two hours later: a cutoff taken now would also delete the edge receipt.
  await page.clock.setFixedTime(Date.now() + 2 * HOUR);
  await dialog.locator('[data-confirm-accept]').click();

  await expect(page.locator('[data-storage-message]')).toHaveText('Pruned 1 records older than 7 days', { timeout: 40_000 });
  expect(await receiptIds(page)).toEqual(['age-00', 'age-01', 'edge']);
  await expect(field).toHaveValue('7');
});

test('a stats database that stops answering after the receipts are deleted is reported as unconfirmed', async ({ page }) => {
  test.setTimeout(120_000);
  const { field, total } = await openStorage(page);
  // The prune the tab sends to the stats database never settles; every other stats call works.
  await page.evaluate(async (modulePath) => {
    const { getDatabaseService } = (await import(/* @vite-ignore */ modulePath)) as StatsModule;
    const service = getDatabaseService() as unknown as { pruneNetworkStats(olderThan: number): Promise<number> };
    const marker = window as unknown as { statsPruneCutoff?: number };
    service.pruneNetworkStats = (olderThan) => {
      marker.statsPruneCutoff = olderThan;
      return new Promise<number>(() => {});
    };
  }, STATS_MODULE);
  await field.fill('7');
  const prune = page.locator('button[data-action="prune"]');
  const before = Date.now();
  await prune.click();
  const after = Date.now();
  await page.locator('dialog[data-confirm="prune"] [data-confirm-accept]').click();

  // The receipts go first, with the stats request still open.
  await expect.poll(() => receiptIds(page), { timeout: 15_000 }).toEqual(['age-03']);
  await expect(prune).toBeDisabled();
  const cutoff = await page.evaluate(() => (window as unknown as { statsPruneCutoff?: number }).statsPruneCutoff);
  // The stats request used the cutoff of the moment the question was asked.
  expect(cutoff).toBeGreaterThanOrEqual(before - 7 * DAY);
  expect(cutoff).toBeLessThanOrEqual(after - 7 * DAY);

  // The tab's own 30 s deadline, not a test timeout, ends the wait.
  await expect(page.locator('[data-storage-message]')).toHaveText("Receipts deleted; stats cleanup couldn't be confirmed.", { timeout: 45_000 });
  await expect(prune).toBeEnabled();
  await expect(total).toHaveText('1', { timeout: 15_000 });
  await expect(field).toHaveValue('7');
});
