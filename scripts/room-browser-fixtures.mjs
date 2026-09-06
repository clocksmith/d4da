import fs from 'node:fs/promises';
import path from 'node:path';

export const ROOM_SIGNAL_CSV = 'date,value\n' + Array.from({ length: 14 }, (_, i) =>
  new Date(Date.UTC(2026, 7, 20 + i)).toISOString().slice(0, 10) + ',' + (20 + i)).join('\n');

export async function createSyntheticRoom(page, forecasts = true) {
  await page.getByRole('button', { name: 'Add a CSV stream', exact: true }).click();
  await page.getByLabel('Units', { exact: true }).fill('count');
  await page.getByLabel('License or permission reference').fill('urn:d4da:qualification:synthetic-permitted');
  await page.getByLabel('I may redistribute these data').check();
  await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'qualification-signal.csv', mimeType: 'text/csv', buffer: Buffer.from(ROOM_SIGNAL_CSV) });
  await page.getByRole('heading', { name: 'qualification-signal', exact: true }).waitFor();
  if (forecasts) {
    await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
    await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
    await page.getByText('Forecasts saved.', { exact: true }).waitFor();
    if (await page.locator('tbody tr').count() !== 4) throw new Error('Initial four-model comparison did not complete');
  }
  await page.getByRole('button', { name: '3 · Share / fork' }).click();
  await page.getByRole('button', { name: 'Permit public sharing', exact: true }).click();
  await page.getByText('Public sharing permission saved.', { exact: true }).waitFor();
}

export async function revealRoomConnectionOptions(page) {
  const join = page.locator('#room-join');
  if (await join.isVisible() && !await join.evaluate(element => element.open)) await join.locator(':scope > summary').click();
  const options = page.locator('.room-connection-options');
  if (await options.isVisible() && !await options.evaluate(element => element.open)) await options.locator(':scope > summary').click();
}

export async function exportRoom(page, directory, filename) {
  await page.getByRole('button', { name: '3 · Share / fork' }).click();
  const download = page.waitForEvent('download', { timeout: 120000 });
  await page.getByRole('button', { name: 'Export complete room', exact: true }).click();
  await (await download).saveAs(path.join(directory, filename));
  return JSON.parse(await fs.readFile(path.join(directory, filename), 'utf8'));
}

export async function updateSyntheticRoom(page, streamId, csv = 'date,value\n2026-09-03,34\n') {
  await page.getByRole('button', { name: '1 · Add streams' }).click();
  await page.getByRole('button', { name: 'Add or update a stream', exact: true }).click();
  await page.getByLabel('Destination', { exact: true }).selectOption(streamId);
  await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'qualification-outcome.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByText('Stream version saved.', { exact: false }).waitFor();
}

export async function revealRoomAutomation(page) {
  const panel = page.locator('details.room-card');
  if (await panel.isVisible() && !await panel.evaluate(element => element.open)) await panel.locator(':scope > summary').click();
}
