import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await page.route('**/js/d4da-analytics.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.routeWebSocket(/wss:\/\/tracker\./, socket => socket.close());
});

const REVIEW_MODULE = '/src/app/rooms/RoomReview.ts';

async function mountTrialHarness(page: Page) {
  await page.goto('/dash');
  await page.evaluate(async (modulePath: string) => {
    const { mountRoomReview } = await import(/* @vite-ignore */ modulePath) as typeof import('../../src/app/rooms/RoomReview');

    const root = document.createElement('div');
    root.id = 'review-trial-root';
    document.body.replaceChildren(root);

    const createdAt = '2026-10-01T00:00:00.000Z';
    const expiresAt = '2026-12-31T00:00:00.000Z';

    const makeResult = (hash: string, completedAt: string) => ({
      schema: 'd4da.forecast-result/v1',
      recordHash: hash,
      issuer: 'key-account-a',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        runHash: 'run-1',
        attemptId: `att-${hash}`,
        completedAt,
        executor: 'local',
        execution: 'local',
        backend: 'cpu',
        output: {
          timestamps: ['2026-10-03T00:00:00.000Z'],
          point: [12],
          quantiles: [[10, 14]],
        },
        costs: {
          durationMs: 5,
          preparationMs: 1,
          inputBytes: 8,
          modelBytes: 8,
          outputBytes: 8,
          retries: 0,
          replicas: 1,
          verificationMs: 1,
          relayBytes: null,
          energyJoules: null,
        },
        acceptance: 'accepted',
        comparison: null,
        poolday: null,
      },
    });

    const makeReview = (hash: string, reason: string, mae: number) => ({
      schema: 'd4da.forecast-review/v1',
      recordHash: hash,
      issuer: 'key-account-a',
      signature: 'sig',
      payload: {
        roomId: 'room-1',
        policyHash: 'pol-1',
        resultHash: 'res-1',
        outcomeVersion: 'ver-1',
        outcomeRevision: 'rev-outcome-1',
        actual: 12,
        mae,
        pinball: 0.1,
        covered: true,
        intervalWidth: 4,
        decision: 'admitted',
        reason,
        scope: { streamId: 'stream-1', modelHash: 'mh-1', horizon: 1, executor: 'local' },
        reviewedAt: '2026-10-05T00:00:00.000Z',
        expiresAt,
        supersedes: null,
        outcomeRuleConfirmed: true,
        evaluation: 'retrospective',
      },
    });

    let currentAccount = 'key-account-a';
    let currentRoom = {
      room: {
        schema: 'd4da.room/v1',
        recordHash: 'room-hash-a',
        issuer: 'key-account-a',
        signature: 'sig',
        payload: {
          id: 'room-1',
          title: 'Forecast Room',
          question: 'Test question',
          owner: 'key-account-a',
          createdAt,
          forkOf: null,
          target: { streamId: 'stream-1', unit: 'MW', horizon: 1, stepMs: 86400000, season: 7, outcomeRule: 'first-published' },
        },
      },
      policies: [{
        schema: 'd4da.room-policy/v1',
        recordHash: 'pol-1',
        issuer: 'key-account-a',
        signature: 'sig',
        payload: {
          roomId: 'room-1',
          epoch: 1,
          previous: null,
          visibility: 'local',
          members: [
            { keyId: 'key-account-a', actions: ['read', 'contribute', 'review'] },
            { keyId: 'key-account-b', actions: ['read', 'contribute', 'review'] },
          ],
          publicRead: false,
          publicServe: false,
          allowJobs: false,
          createdAt,
          expiresAt,
          maxArtifactBytes: 1024 * 1024,
          maxJobMs: 10000,
        },
      }],
      versions: [{}],
      runs: [{
        schema: 'd4da.forecast-run/v1',
        recordHash: 'run-1',
        issuer: 'key-account-a',
        signature: 'sig',
        payload: {
          roomId: 'room-1',
          policyHash: 'pol-1',
          issuedAt: createdAt,
          snapshot: {
            streamId: 'stream-1',
            versionHashes: ['ver-1'],
            revisionIds: ['r1'],
            timestamps: ['2026-10-01T00:00:00.000Z'],
            values: [10],
            cutoff: createdAt,
            cutoffMode: 'room-observed',
            unit: 'MW',
            conversion: 'decimal-to-float64/v1',
            excluded: [],
          },
          snapshotHash: 'snap-1',
          model: 'seasonal-naive',
          modelHash: 'mh-1',
          runnerVersion: '1',
          horizon: 1,
          stepMs: 86400000,
          season: 7,
          quantiles: [0.1, 0.9],
          scenario: null,
          updatePolicy: 'manual',
          dependencies: [],
        },
      }],
      results: [
        makeResult('res-1', '2026-10-02T00:00:00.000Z'),
        makeResult('res-2', '2026-10-02T01:00:00.000Z'),
      ],
      reviews: [
        makeReview('rev-1', 'First review note', 0.125),
        makeReview('rev-2', 'Second review note', 0.25),
        makeReview('rev-3', 'Third review note', 0.375),
      ],
      failures: [],
      outbox: [],
    };

    type OutcomeRow = { version: string; revision: string; time: string; value: string; publishedAt: string };
    let outcomesMode: 'immediate' | 'deferred' = 'immediate';
    const pendingOutcomeResolvers: Array<(rows: OutcomeRow[]) => void> = [];
    const submitCalls: Array<Record<string, unknown>> = [];

    const makeProps = () => ({
      room: currentRoom as never,
      service: { identity: { keyId: currentAccount } } as never,
      busy: false,
      action: async (_label: string, work: (signal: AbortSignal) => Promise<void>) => {
        await work(new AbortController().signal);
      },
      loadOutcomes: async (): Promise<OutcomeRow[]> => {
        if (outcomesMode === 'deferred') {
          return new Promise<OutcomeRow[]>(resolve => {
            pendingOutcomeResolvers.push(resolve);
          });
        }
        return [
          {
            version: 'ver-1',
            revision: 'rev-outcome-1',
            time: '2026-10-03T00:00:00.000Z',
            value: '12.5',
            publishedAt: '2026-10-03T01:00:00.000Z',
          },
        ];
      },
      submitReview: async (params: { reason: string }) => {
        submitCalls.push(params);
        currentRoom = {
          ...currentRoom,
          reviews: [
            ...currentRoom.reviews,
            makeReview(`rev-submitted-${submitCalls.length}`, String(params.reason ?? ''), 0.05),
          ],
        };
        handle.update(makeProps());
      },
    });

    const handle = mountRoomReview(root, makeProps());

    (window as unknown as Record<string, unknown>).__roomReviewTrial = {
      submitCalls,
      refreshReorder() {
        currentRoom = {
          ...currentRoom,
          results: [...currentRoom.results, makeResult('res-3', '2026-10-02T02:00:00.000Z')],
          reviews: [
            currentRoom.reviews[2],
            makeReview('rev-1', 'Updated first review note', 0.111),
            currentRoom.reviews[1],
            makeReview('rev-4', 'Background arrived review', 0.5),
          ],
        };
        handle.update(makeProps());
      },
      setOutcomesMode(mode: 'immediate' | 'deferred') {
        outcomesMode = mode;
      },
      resolveStaleOutcomes() {
        const resolver = pendingOutcomeResolvers.shift();
        resolver?.([
          {
            version: 'ver-stale',
            revision: 'rev-stale-account-a',
            time: '2026-10-03T00:00:00.000Z',
            value: '999.9',
            publishedAt: '2026-10-03T05:00:00.000Z',
          },
        ]);
      },
      switchAccount(account: string) {
        currentAccount = account;
        currentRoom = {
          ...currentRoom,
          room: {
            ...currentRoom.room,
            recordHash: `room-hash-${account}`,
            payload: { ...currentRoom.room.payload, owner: account },
          },
        };
        handle.update(makeProps());
      },
    };
  }, REVIEW_MODULE);
}

test('background refresh and list reorder preserve draft, focus, and selection; single edit submits once', async ({ page }) => {
  await mountTrialHarness(page);

  const root = page.locator('#review-trial-root');
  await root.locator('summary').click();

  await root.getByLabel('Forecast').selectOption('res-1');
  await expect(root.locator('select[aria-label="Observed outcome"] option[value="rev-outcome-1"]')).toBeAttached();
  await root.getByLabel('Observed outcome').selectOption('rev-outcome-1');
  await root.locator('input[type="checkbox"]').check();

  const textarea = root.locator('textarea');
  await textarea.click();
  await page.keyboard.type('Verify edition alpha beta gamma');
  await textarea.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(15, 20); // "alpha"
    (el as unknown as { __marker?: string }).__marker = 'same-textarea';
  });
  await root.locator('p[data-review-hash="rev-2"]').evaluate(el => {
    (el as unknown as { __marker?: string }).__marker = 'same-rev-2-node';
  });

  // Background refresh updates text, reorders rows ([rev-3, rev-1, rev-2, rev-4]), and adds res-3.
  await page.evaluate(() => {
    (window as unknown as { __roomReviewTrial: { refreshReorder(): void } }).__roomReviewTrial.refreshReorder();
  });

  await expect(root.locator('p[data-review-hash="rev-4"]')).toBeVisible();
  await expect(root.locator('p[data-review-hash="rev-1"]')).toContainText('Updated first review note');
  await expect(textarea).toBeFocused();
  await expect(textarea).toHaveValue('Verify edition alpha beta gamma');
  expect(await textarea.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([15, 20]);
  expect(await textarea.evaluate(el => (el as unknown as { __marker?: string }).__marker)).toBe('same-textarea');
  expect(await root.locator('p[data-review-hash="rev-2"]').evaluate(el => (el as unknown as { __marker?: string }).__marker)).toBe('same-rev-2-node');

  // Typing one character replaces the active selection cleanly.
  await page.keyboard.type('Z');
  await expect(textarea).toHaveValue('Verify edition Z beta gamma');

  // Another background refresh before submit still preserves the edited draft, then submit writes once.
  await page.evaluate(() => {
    (window as unknown as { __roomReviewTrial: { refreshReorder(): void } }).__roomReviewTrial.refreshReorder();
  });
  await root.getByRole('button', { name: 'Save review' }).click();

  await expect(root.locator('p[data-review-hash="rev-submitted-1"]')).toContainText('Verify edition Z beta gamma');
  const calls = await page.evaluate(() => (window as unknown as { __roomReviewTrial: { submitCalls: Array<Record<string, unknown>> } }).__roomReviewTrial.submitCalls);
  expect(calls).toHaveLength(1);
  expect(calls[0].reason).toBe('Verify edition Z beta gamma');
  await expect(textarea).toHaveValue('');
});

test('switching accounts clears draft controls and rejects stale in-flight outcome reads', async ({ page }) => {
  await mountTrialHarness(page);

  const root = page.locator('#review-trial-root');
  await root.locator('summary').click();

  await page.evaluate(() => {
    (window as unknown as { __roomReviewTrial: { setOutcomesMode(m: 'deferred'): void } }).__roomReviewTrial.setOutcomesMode('deferred');
  });

  await root.getByLabel('Forecast').selectOption('res-2');
  await root.locator('input[type="checkbox"]').check();
  const textarea = root.locator('textarea');
  await textarea.click();
  await page.keyboard.type('Account A secret draft');
  await expect(textarea).toHaveValue('Account A secret draft');

  // Switch accounts while Account A's deferred outcome read is still pending, then resolve the stale read.
  await page.evaluate(() => {
    const trial = (window as unknown as {
      __roomReviewTrial: {
        switchAccount(acct: string): void;
        resolveStaleOutcomes(): void;
      };
    }).__roomReviewTrial;
    trial.switchAccount('key-account-b');
    trial.resolveStaleOutcomes();
  });

  await expect(textarea).toHaveValue('');
  await expect(root.locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(root.getByLabel('Forecast')).toHaveValue('');
  await expect(root.locator('select[aria-label="Observed outcome"] option[value="rev-stale-account-a"]')).toHaveCount(0);
});
