import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.RELEASE_URL || 'http://127.0.0.1:5196/';
const output = process.env.RELEASE_RECEIPT_DIR || 'artifacts/release-workbench/smoke';
await fs.mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const checks = [];
const errors = [];
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};

async function canvasChecksum(page) {
  return page.locator('canvas.d4-release-canvas').evaluate((canvas) => {
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    let colored = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum = (sum + data[i] * 3 + data[i + 1] * 5 + data[i + 2] * 7) % 1000000007;
      if (data[i] + data[i + 1] + data[i + 2] > 60) colored++;
    }
    return { sum, colored };
  });
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(err.message));

  // 1. Instant vanilla load at '/'
  await page.goto(base);
  await page.locator('canvas.d4-release-canvas').waitFor();
  await page.waitForSelector('.d4-release-answers');

  const kpiTexts = await page.locator('.d4-release-kpi__value').allInnerTexts();
  check('renders three answer strip KPI values above the fold', kpiTexts.length === 3 && kpiTexts[0].includes('Bcf'));
  check('notice bar starts hidden', !(await page.locator('.d4-release-notice').isVisible()));

  const vintageResp = await page.request.get(new URL('/api/vintages/eia-natgas', base).href);
  check('GET /api/vintages/eia-natgas responds 200 JSON', vintageResp.status() === 200 && (await vintageResp.json()).seriesId === 'eia-natgas');

  const canvasBox = await page.locator('canvas.d4-release-canvas').boundingBox();
  check('chart canvas is rendered above the fold', Boolean(canvasBox && canvasBox.y < 600 && canvasBox.width > 500));

  const nowPixels = await canvasChecksum(page);
  check('canvas renders colored traces on initial paint', nowPixels.colored > 300);

  // 2. Blink Compare toggles trace cleanly
  await page.getByRole('button', { name: 'Blink (Space)' }).click();
  await page.waitForTimeout(50);
  const thenPixels = await canvasChecksum(page);
  check('blink compare updates canvas pixels to As known then view', thenPixels.sum !== nowPixels.sum && thenPixels.colored > 300);

  // Return to Now view
  await page.getByRole('button', { name: 'Blink (Space)' }).click();
  await page.waitForTimeout(50);

  // 3. Scrubbing across canvas updates HUD readout
  if (canvasBox) {
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.65, canvasBox.y + canvasBox.height * 0.5);
    await page.waitForTimeout(80);
  }
  const hudText = await page.locator('.d4-release-hud').innerText();
  check('scrubbing updates HUD readout with week details', hudText.includes('Wk '));

  // 4. Clicking a revision row pins that week on the chart
  const firstRevRow = page.locator('tr.d4-release-rev-row').first();
  await firstRevRow.waitFor();
  await firstRevRow.click();
  check('clicking a revision row pins it', await firstRevRow.evaluate((el) => el.classList.contains('is-pinned')));

  // 5. Submit pre-release call -> Server receipt + URL persistence across reload
  await page.locator('#d4-call-point').fill('34');
  await page.locator('#d4-call-low').fill('26');
  await page.locator('#d4-call-high').fill('42');
  await page.locator('#d4-call-note').fill('Playwright smoke pre-release receipt');
  await page.getByRole('button', { name: 'Lock with server receipt' }).click();
  await page.waitForFunction(() => window.location.search.includes('call='));
  await page.getByText('SERVER RECEIPT · PRE-RELEASE').first().waitFor();

  const persistentUrl = page.url();
  check('persistent URL encodes call receipt id', persistentUrl.includes('call='));
  const pendingCardTitle = await page.locator('.d4-release-kpi .d4-section-title').first().innerText();
  const pendingCardValue = await page.locator('.d4-release-kpi__value').first().innerText();
  check('pending call switches Card 1 to NEXT PRINT schedule instead of stale specimen number',
    pendingCardTitle.includes('NEXT PRINT') && pendingCardValue.includes('10:30 AM'));

  await page.reload();
  await page.locator('canvas.d4-release-canvas').waitFor();
  await page.getByText('SERVER RECEIPT · PRE-RELEASE').first().waitFor();
  check('reopening persistent URL verifies and restores server receipt', page.url() === persistentUrl);

  // 6. Save local note explicitly marks local non-shareable tier
  await page.getByRole('button', { name: 'Save local note' }).click();
  await page.getByText('LOCAL NOTE · PERSONAL').first().waitFor();
  check('local note is clearly marked non-shareable and does not duplicate DOM',
    (await page.locator('.d4-release-receipt-box__title').count()) === 1
      && (await page.locator('.d4-release-receipt-box').innerText()).includes('Local clock only'));

  // 7. Hash navigation to #explorer and #rooms and back
  await page.getByRole('link', { name: 'Explore' }).click();
  await page.getByRole('heading', { name: 'Data Explorer' }).waitFor();
  check('Explore view loads cleanly', page.url().includes('#explorer'));

  await page.getByRole('link', { name: 'Forecast rooms' }).click();
  await page.getByRole('heading', { name: 'Your rooms', exact: true }).waitFor();
  check('Rooms view loads cleanly', page.url().includes('#rooms'));

  await page.evaluate(() => {
    window.location.hash = '';
  });
  await page.locator('canvas.d4-release-canvas').waitFor();
  check('returning from Rooms remounts Release Workbench', await page.locator('.d4-release-answers').isVisible());

  await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });

  // 8. Mobile layout has zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const mobileFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  check('mobile 390px layout has zero horizontal overflow', mobileFits);
  await page.screenshot({ path: path.join(output, 'phone.png'), fullPage: true });

  check('zero uncaught page errors', errors.length === 0);
  await context.close();
} finally {
  await fs.writeFile(
    path.join(output, 'receipt.json'),
    JSON.stringify({ base, at: new Date().toISOString(), checks, errors }, null, 2) + '\n',
  );
  await browser.close();
}

console.log(JSON.stringify({ checks: checks.length, errors }));
