import { expect, test, type Page } from '@playwright/test';

// The Activity tab of the network monitor (/dash), running on the vanilla-web-starter DOM runtime.
// Acceptance: incoming stats (a refresh every 2 s) never disturb what the user is doing, and an
// older read never replaces a newer one. The test owns the peers the network reports and decides
// when each stats-database read finishes, so the order of answers is exact.

test.describe.configure({ timeout: 60_000 });

const HOUR = 60 * 60 * 1000;
const ALPHA = 'peer-alpha-0001';
const BRAVO = 'peer-bravo-0002';

test.beforeEach(async ({ page }) => {
  await page.route('**/js/d4da-analytics.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.routeWebSocket(/wss:\/\/tracker\./, socket => socket.close());
});

type Peer = { id: string; address: string; state: string; reputation: number; transferCount: number; lastSeen: number; rtt?: number };
type Control = { deferred: boolean; pending: (() => void)[]; peers: Peer[] };
type ControlWindow = { activityTest: Control };

const STATS_MODULE = '/src/lib/db-singleton.ts';

/** Takes over the stats reads and the peer list the Activity tab sees, then opens the tab. */
async function openActivity(page: Page, peers: Peer[]) {
  await page.goto('/dash');
  await page.evaluate(async ({ modulePath, peers }) => {
    const { getDatabaseService } = (await import(/* @vite-ignore */ modulePath)) as {
      getDatabaseService(): { init(): Promise<void>; getStatsCount(): Promise<unknown> };
    };
    const control: Control = { deferred: false, pending: [], peers };
    (window as unknown as ControlWindow).activityTest = control;
    const db = getDatabaseService();
    const counts = { networkStats: 0, peerHistory: 1, transferLog: 0 };
    db.init = async () => {};
    db.getStatsCount = () => control.deferred
      ? new Promise(resolve => control.pending.push(() => resolve(counts)))
      : Promise.resolve(counts);
    // The standalone network may not have started (tracker sockets are closed here), and may start
    // later and replace the API. Either way the tab reads these peers.
    type NetworkApi = NonNullable<Window['__D4DA_NETWORK__']>;
    let network = window.__D4DA_NETWORK__;
    const getPeers = () => control.peers;
    Object.defineProperty(window, '__D4DA_NETWORK__', {
      configurable: true,
      get: (): NetworkApi => ({
        ...(network ?? { getStats: () => ({ state: 'disconnected', peerId: null, servedContent: 0 }) }),
        getPeers,
      }) as NetworkApi,
      set: (next: NetworkApi | undefined) => { network = next; },
    });
  }, { modulePath: STATS_MODULE, peers });
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
}

const setPeers = (page: Page, peers: Peer[]) => page.evaluate((next) => {
  (window as unknown as ControlWindow).activityTest.peers = next;
}, peers);

function makePeer(id: string, ageHours: number, extra: Partial<Peer> = {}): Peer {
  return { id, address: 'test', state: 'connected', reputation: 60, transferCount: 1, lastSeen: Date.now() - ageHours * HOUR, ...extra };
}

const card = (page: Page, id: string) => page.locator(`[data-activity-peers] [data-peer-id="${id}"]`);
const figure = (page: Page, id: string, label: string) =>
  card(page, id).locator('.d4-info-row', { hasText: label }).locator('.d4-info-row__value');

test('incoming stats keep the search field, its caret, each card and a text selection in place', async ({ page }) => {
  await openActivity(page, [makePeer(ALPHA, 0.5), makePeer(BRAVO, 3)]);
  await expect(card(page, ALPHA)).toBeVisible();
  await expect(card(page, BRAVO)).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Search peers by ID' });
  await search.click();
  await search.pressSequentially('peer-');
  await search.evaluate((input: HTMLInputElement) => {
    input.setSelectionRange(2, 2);
    (input as unknown as { marker: string }).marker = 'same-input';
  });
  await card(page, ALPHA).evaluate(element => { (element as unknown as { marker: string }).marker = 'same-card'; });

  // A refresh brings new figures for the same peer.
  await setPeers(page, [makePeer(ALPHA, 0, { reputation: 85 }), makePeer(BRAVO, 3)]);
  await expect(figure(page, ALPHA, 'Reputation')).toHaveText('85/100', { timeout: 10_000 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('peer-');
  expect(await search.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([2, 2]);
  expect(await search.evaluate(input => (input as unknown as { marker?: string }).marker)).toBe('same-input');
  expect(await card(page, ALPHA).evaluate(element => (element as unknown as { marker?: string }).marker)).toBe('same-card');

  // Every peer gone, then back: the controls stay, with what was typed.
  await setPeers(page, []);
  await expect(page.locator('[data-activity-status]')).toContainText('No peer activity recorded yet', { timeout: 10_000 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('peer-');
  await setPeers(page, [makePeer(ALPHA, 0, { reputation: 85 }), makePeer(BRAVO, 3)]);
  await expect(card(page, BRAVO)).toBeVisible({ timeout: 10_000 });
  expect(await search.evaluate(input => (input as unknown as { marker?: string }).marker)).toBe('same-input');

  // A text selection inside a card survives a refresh that changes other figures on it.
  await search.blur();
  const label = card(page, ALPHA).locator('.d4-text-cyan');
  await label.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  const selected = await page.evaluate(() => window.getSelection()!.toString());
  expect(selected).toBe(await label.innerText());
  await setPeers(page, [makePeer(ALPHA, 0, { reputation: 85, transferCount: 9 }), makePeer(BRAVO, 3)]);
  await expect(figure(page, ALPHA, 'Transfers')).toHaveText('9', { timeout: 10_000 });
  expect(await page.evaluate(() => window.getSelection()!.toString())).toBe(selected);
});

test('an answer for an earlier time range never replaces the answer for the current one', async ({ page }) => {
  // Bravo was last seen 3 hours ago: shown for 6 hours, hidden for 1 hour.
  await openActivity(page, [makePeer(ALPHA, 0.5), makePeer(BRAVO, 3)]);
  await expect(card(page, BRAVO)).toBeVisible();
  const range = page.getByRole('combobox', { name: 'Time range' });
  const search = page.getByRole('searchbox', { name: 'Search peers by ID' });
  await search.fill('peer');

  await page.evaluate(() => { (window as unknown as ControlWindow).activityTest.deferred = true; });
  await range.selectOption('1h');
  await expect.poll(() => page.evaluate(() => (window as unknown as ControlWindow).activityTest.pending.length)).toBe(1);
  await range.selectOption('6h');
  await expect.poll(() => page.evaluate(() => (window as unknown as ControlWindow).activityTest.pending.length)).toBe(2);
  // Refresh ticks keep arriving; they wait for the open read instead of adding more.
  await page.waitForTimeout(2_500);
  expect(await page.evaluate(() => (window as unknown as ControlWindow).activityTest.pending.length)).toBe(2);

  // The 6-hour answer arrives first and is shown.
  await setPeers(page, [makePeer(ALPHA, 0.5, { reputation: 81 }), makePeer(BRAVO, 3)]);
  await page.evaluate(() => (window as unknown as ControlWindow).activityTest.pending[1]!());
  await expect(figure(page, ALPHA, 'Reputation')).toHaveText('81/100');
  await expect(card(page, BRAVO)).toBeVisible();

  // The 1-hour answer arrives last, with newer figures. It answers a question no longer asked.
  await setPeers(page, [makePeer(ALPHA, 0.5, { reputation: 99 }), makePeer(BRAVO, 3)]);
  await page.evaluate(async () => {
    (window as unknown as ControlWindow).activityTest.pending[0]!();
    await new Promise(resolve => setTimeout(resolve, 200));
  });
  await expect(card(page, BRAVO)).toBeVisible();
  await expect(figure(page, ALPHA, 'Reputation')).toHaveText('81/100');
  await expect(range).toHaveValue('6h');
  await expect(search).toHaveValue('peer');

  // The next read for 6 hours does replace it.
  await page.evaluate(() => { (window as unknown as ControlWindow).activityTest.deferred = false; });
  await page.evaluate(() => {
    const control = (window as unknown as ControlWindow).activityTest;
    for (const release of control.pending.slice(2)) release();
  });
  await expect(figure(page, ALPHA, 'Reputation')).toHaveText('99/100', { timeout: 10_000 });
  await expect(card(page, BRAVO)).toBeVisible();
});
