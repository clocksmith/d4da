import { expect, test, type Page } from '@playwright/test';

// The Storage tab of the network monitor (/dash), running on the vanilla-web-starter DOM runtime.
// Acceptance: a refresh preserves a typed retention value, and a prune shows and uses exactly
// that value before anything is deleted. Receipts are real IndexedDB records written through the
// app's own storage module.

test.describe.configure({ timeout: 90_000 });

const DAY = 24 * 60 * 60 * 1000;

test.beforeEach(async ({ page }) => {
  await page.route('**/js/d4da-analytics.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.routeWebSocket(/wss:\/\/tracker\./, socket => socket.close());
});

// The page imports the app's own storage module from the dev server. The specifier is passed in
// as data so the test's type-check does not try to resolve a browser URL.
const RECEIPT_MODULE = '/src/network/persistent-receipts.ts';
type ReceiptModule = {
  getPersistentReceiptStorage(): { store(receipt: unknown): Promise<void>; getAll(): Promise<{ id: string }[]> };
};

async function storeReceipt(page: Page, id: string, ageDays: number): Promise<void> {
  await page.evaluate(async ({ id, timestamp, modulePath }) => {
    const { getPersistentReceiptStorage } = (await import(/* @vite-ignore */ modulePath)) as ReceiptModule;
    await getPersistentReceiptStorage().store({
      id, dataHash: `hash-${id}`, feedId: 'feed-test', from: '0xfrom', to: '0xto', sizeBytes: 100, timestamp, settled: false, signature: 'test',
    });
  }, { id, timestamp: Date.now() - ageDays * DAY, modulePath: RECEIPT_MODULE });
}

async function receiptIds(page: Page): Promise<string[]> {
  return page.evaluate(async (modulePath) => {
    const { getPersistentReceiptStorage } = (await import(/* @vite-ignore */ modulePath)) as ReceiptModule;
    return (await getPersistentReceiptStorage().getAll()).map(receipt => receipt.id).sort();
  }, RECEIPT_MODULE);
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
  // Where the stats database never answers (Firefox here), the tab stops waiting after five seconds.
  await expect(page.locator('[data-storage-message]')).toHaveText('Pruned 2 records older than 7 days', { timeout: 15_000 });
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
