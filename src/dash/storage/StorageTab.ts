/**
 * Storage tab of the network monitor: what is stored, exports, and the three deleting actions.
 *
 * Built on the vanilla-web-starter DOM runtime. The DOM is built once; a refresh changes text in
 * place, so the retention field, focus and an open confirmation survive every refresh. A delete
 * reads the retention field once, shows that number in the confirmation, and uses the same number
 * for the cutoff.
 */
import {
  createSignal,
  el,
  mount,
  setChildren,
  type Scope,
} from '../../vendor/vanilla-web-starter/dom/index.mjs';
import type { TransferReceipt } from '../../catalog/types';
import { formatBytes as formatSharedBytes } from '../lib/format';
import { confirmInDialog } from './confirm';
import {
  EMPTY_STORAGE,
  RETENTION_MAX_DAYS,
  RETENTION_MIN_DAYS,
  readRetentionDays,
  retentionCutoff,
  summarizeStorage,
  usagePercent,
  type ReceiptStats,
  type StatsCounts,
  type StorageInfo,
} from './storage-model';

/** What the tab needs from the rest of the app. Tests hand in fakes. */
export interface StorageServices {
  readonly receipts: {
    getStats(): Promise<ReceiptStats>;
    getAll(): Promise<TransferReceipt[]>;
    clear(): Promise<void>;
    clearSettled(): Promise<number>;
    deleteOlderThan(timestampMs: number): Promise<number>;
  };
  /** Throws, or rejects, while the stats database is not initialised; receipts still work. */
  stats(): {
    getStatsCount(): Promise<StatsCounts>;
    pruneNetworkStats(olderThan: number): Promise<number>;
  };
  now(): number;
  download(data: unknown, filename: string): void;
}

export interface StorageTabHandle {
  /** Re-reads what is stored. Never rebuilds the view. */
  refresh(): void;
  unmount(): void;
}

type Action = 'exportAll' | 'prune' | 'clearSettled' | 'clearAll';
type Message = { readonly success: boolean; readonly text: string } | null;

const MESSAGE_MS = 5000;
/**
 * How long a delete waits for the stats database before reporting without it. The first call starts
 * DuckDB, which compiles a 33 MB WebAssembly module: about 1 s in Chromium and 3 to 7 s in Firefox
 * (measured 2026-12-06). The limit is for a worker that never answers, not a start-up budget; a
 * shorter one reported a prune without the stats rows it was still deleting.
 */
const STATS_DEADLINE_MS = 30_000;
/** Receipts are gone, but the stats database failed or did not answer within the deadline. */
export const STATS_UNCONFIRMED = "Receipts deleted; stats cleanup couldn't be confirmed.";

/** Rejects if `work` has not settled within `ms`. The work itself is not cancelled. */
function withDeadline<T>(scope: Scope, work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = scope.timeout(() => reject(new Error('The stats database did not answer.')), ms);
    work.then(
      (value) => {
        cancel();
        resolve(value);
      },
      (error) => {
        cancel();
        reject(error);
      },
    );
  });
}
const formatBytes = (bytes: number): string => formatSharedBytes(bytes, 2);
const formatNumber = (value: number): string => value.toLocaleString();
const formatDate = (timestamp: number): string => (timestamp ? new Date(timestamp).toLocaleDateString() : '-');
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const exportedReceipt = (receipt: TransferReceipt) => ({
  id: receipt.id,
  dataHash: receipt.dataHash,
  feedId: receipt.feedId,
  from: receipt.from,
  to: receipt.to,
  sizeBytes: receipt.sizeBytes,
  timestamp: receipt.timestamp,
  settled: receipt.settled,
  settlementTx: receipt.settlementTx,
});

/** One labelled figure that follows a slice of the stored totals. */
function infoRow(scope: Scope, info: { get(): StorageInfo; subscribe(listener: () => void): () => void }, label: string, read: (info: StorageInfo) => string, valueClass = ''): HTMLElement {
  const value = el('span', { className: `d4-info-row__value ${valueClass}`.trim() });
  scope.bind(info, read, (text) => {
    value.textContent = text;
  });
  return el('div', { className: 'd4-info-row' }, el('span', { className: 'd4-info-row__label' }, label), value);
}

function card(title: string, ...rows: HTMLElement[]): HTMLElement {
  return el(
    'div',
    { className: 'd4-card d4-card--elevated' },
    el('div', { className: 'd4-card__title', style: { marginBottom: 'var(--d4-space-8)' } }, title),
    ...rows,
  );
}

function usageColor(percent: number): string {
  if (percent > 80) return 'var(--d4-color-error)';
  if (percent > 50) return 'var(--d4-color-warning)';
  return 'var(--d4-color-success)';
}

function buildStorageTab(scope: Scope, services: StorageServices): { element: HTMLElement; refresh(): void } {
  const info = createSignal<StorageInfo>(EMPTY_STORAGE);
  const loaded = createSignal(false);
  const busy = createSignal<ReadonlySet<Action>>(new Set());
  const message = createSignal<Message>(null);
  let latestLoad = 0;
  let clearMessage: (() => void) | null = null;

  const say = (success: boolean, text: string) => {
    clearMessage?.();
    message.set({ success, text });
    clearMessage = scope.timeout(() => message.set(null), MESSAGE_MS);
  };

  // A refresh arrives every two seconds and reads can overlap; only the latest one asked for is shown.
  // Receipts and the stats database are read separately: the database takes seconds to start in
  // some browsers, or may fail to start, and receipts must not wait behind it.
  let counts: StatsCounts = { networkStats: 0, peerHistory: 0, transferLog: 0 };
  let receiptStats: ReceiptStats = EMPTY_STORAGE.receipts;
  let countsInFlight = false;
  const publish = () => {
    info.set(summarizeStorage(receiptStats, counts, services.now()));
    loaded.set(true);
  };

  const loadCounts = async (): Promise<void> => {
    if (countsInFlight) return;
    countsInFlight = true;
    try {
      const next = await services.stats().getStatsCount();
      if (scope.disposed) return;
      counts = next;
      publish();
    } catch {
      // The stats database may not be initialised; receipts are still reported.
    } finally {
      countsInFlight = false;
    }
  };

  const load = async (): Promise<void> => {
    const request = ++latestLoad;
    void loadCounts();
    let next = EMPTY_STORAGE.receipts;
    try {
      next = await services.receipts.getStats();
    } catch (error) {
      console.error('Failed to fetch storage info:', error);
    }
    if (scope.disposed || request !== latestLoad) return;
    receiptStats = next;
    publish();
  };

  /** Runs one action at a time per kind and reports a failure with the action's own words. */
  const run = async (action: Action, failure: string, work: () => Promise<void>): Promise<void> => {
    if (busy.get().has(action)) return;
    busy.set((current) => new Set(current).add(action));
    try {
      await work();
    } catch (error) {
      console.error(`${failure}:`, error);
      if (!scope.disposed) say(false, `${failure}: ${errorText(error)}`);
    }
    if (scope.disposed) return;
    busy.set((current) => {
      const next = new Set(current);
      next.delete(action);
      return next;
    });
  };

  const ask = (name: string, text: string, confirmLabel: string): Promise<boolean> =>
    confirmInDialog(scope, root, { name, message: text, confirmLabel, cancelLabel: 'Cancel' });

  // --- Exports ---------------------------------------------------------------------------------

  const exportAll = () =>
    run('exportAll', 'Export failed', async () => {
      const receipts = await services.receipts.getAll();
      services.download(
        { exportedAt: new Date(services.now()).toISOString(), version: '1.0', receipts: receipts.map(exportedReceipt), stats: info.get() },
        `d4da-stats-export-${services.now()}.json`,
      );
      say(true, 'Stats exported successfully');
    });

  const exportReceipts = async () => {
    try {
      const receipts = await services.receipts.getAll();
      services.download(
        {
          exportedAt: new Date(services.now()).toISOString(),
          version: '1.0',
          count: receipts.length,
          receipts: receipts.map((receipt) => ({ ...exportedReceipt(receipt), signature: receipt.signature })),
        },
        `d4da-receipts-${services.now()}.json`,
      );
      if (!scope.disposed) say(true, `Exported ${receipts.length} receipts`);
    } catch (error) {
      console.error('Export receipts failed:', error);
      if (!scope.disposed) say(false, `Export failed: ${errorText(error)}`);
    }
  };

  const exportStorageStats = () => {
    if (!loaded.get()) {
      say(false, 'No storage stats available');
      return;
    }
    const current = info.get();
    services.download(
      { exportedAt: new Date(services.now()).toISOString(), version: '1.0', storage: current },
      `d4da-storage-stats-${services.now()}.json`,
    );
    say(true, 'Storage stats exported successfully');
  };

  // --- Deleting actions ------------------------------------------------------------------------

  const retention = el('input', {
    type: 'number',
    className: 'd4-input',
    value: '30',
    required: true,
    style: { width: '80px' },
    attrs: { min: RETENTION_MIN_DAYS, max: RETENTION_MAX_DAYS, step: 1, inputmode: 'numeric', 'aria-label': 'Days of stats to keep' },
    dataset: { retentionDays: '' },
  });

  const prune = () =>
    run('prune', 'Prune failed', async () => {
      // Read once. The same number is shown in the question and used for the cutoff, whatever the
      // field or a refresh does while the question is open. An unusable entry is never replaced
      // by a default: the browser points at the field and nothing is deleted. The cutoff is fixed
      // when the question is asked, so time spent answering it does not widen the deletion.
      const days = readRetentionDays(retention.value);
      if (days === null || !retention.checkValidity()) {
        retention.reportValidity();
        return;
      }
      const cutoff = retentionCutoff(services.now(), days);
      if (!(await ask('prune', `Delete all data older than ${days} days? This cannot be undone.`, 'Prune Old Data'))) return;
      let pruned = await services.receipts.deleteOlderThan(cutoff);
      let statsConfirmed = true;
      try {
        pruned += await withDeadline(scope, services.stats().pruneNetworkStats(cutoff), STATS_DEADLINE_MS);
      } catch (error) {
        // The receipts are already gone; say so rather than report a prune that may be incomplete.
        console.warn('Stats prune not confirmed:', error);
        statsConfirmed = false;
      }
      if (scope.disposed) return;
      if (statsConfirmed) say(true, `Pruned ${pruned} records older than ${days} days`);
      else say(false, STATS_UNCONFIRMED);
      await load();
    });

  const clearSettled = () =>
    run('clearSettled', 'Clear failed', async () => {
      if (!(await ask('clear-settled', 'Delete all settled receipts? This cannot be undone.', 'Clear Settled'))) return;
      const cleared = await services.receipts.clearSettled();
      if (scope.disposed) return;
      say(true, `Cleared ${cleared} settled receipts`);
      await load();
    });

  const clearAll = () =>
    run('clearAll', 'Clear failed', async () => {
      if (!(await ask('clear-all', 'Delete ALL historical stats? This cannot be undone.', 'Delete All Stats'))) return;
      if (!(await ask('clear-all-again', 'Are you absolutely sure? All stats data will be permanently deleted.', 'Delete All Stats'))) return;
      await services.receipts.clear();
      let statsConfirmed = true;
      try {
        await withDeadline(scope, services.stats().pruneNetworkStats(services.now()), STATS_DEADLINE_MS);
      } catch (error) {
        console.warn('Stats clear not confirmed:', error);
        statsConfirmed = false;
      }
      if (scope.disposed) return;
      if (statsConfirmed) say(true, 'All stats data cleared');
      else say(false, STATS_UNCONFIRMED);
      await load();
    });

  // --- View: built once ------------------------------------------------------------------------

  const button = (label: string, onPress: () => void, className = 'd4-btn', action?: Action, busyLabel?: string) => {
    const element = el('button', { type: 'button', className, on: { click: onPress }, ...(action ? { dataset: { action } } : {}) }, label);
    if (action && busyLabel) {
      scope.bind(busy, (set) => set.has(action), (pending) => {
        element.disabled = pending;
        element.textContent = pending ? busyLabel : label;
      });
    }
    return element;
  };

  const toast = el('div', { className: 'd4-card', role: 'status', dataset: { storageMessage: '' }, style: { position: 'fixed', top: 'var(--d4-space-8)', right: 'var(--d4-space-8)', zIndex: '1000', padding: 'var(--d4-space-6) var(--d4-space-8)', maxWidth: '400px' } });
  const toastText = el('span');
  toast.append(toastText);
  scope.bind(message, (current) => current, (current) => {
    toast.hidden = current === null;
    if (!current) return;
    toastText.textContent = current.text;
    toastText.className = current.success ? 'd4-text-success' : 'd4-text-error';
    toast.style.background = current.success ? 'var(--d4-color-success-bg)' : 'var(--d4-color-error-bg)';
    toast.style.borderColor = current.success ? 'var(--d4-color-success)' : 'var(--d4-color-error)';
  });

  const totalValue = el('div', { className: 'd4-stat-card__value', style: { textAlign: 'center', marginBottom: 'var(--d4-space-4)' } });
  const usageFill = el('div', { className: 'd4-progress__fill' });
  const usageNote = el('div', { className: 'd4-text-dim', style: { textAlign: 'center', marginTop: 'var(--d4-space-4)', fontSize: 'var(--d4-text-sm)' } });
  scope.bind(info, (current) => current.total.sizeBytes, () => {
    const percent = usagePercent(info.get());
    totalValue.textContent = formatBytes(info.get().total.sizeBytes);
    usageFill.style.width = `${percent}%`;
    usageFill.style.background = usageColor(percent);
    usageNote.textContent = `${percent.toFixed(1)}% of 500MB reference`;
  });

  const clearSettledButton = el('button', { type: 'button', className: 'd4-btn', dataset: { action: 'clearSettled' }, on: { click: () => void clearSettled() } });
  const syncClearSettled = () => {
    const pending = busy.get().has('clearSettled');
    const settled = info.get().receipts.settled;
    clearSettledButton.disabled = pending || settled === 0;
    clearSettledButton.textContent = pending ? 'Clearing...' : `Clear ${settled} Settled`;
  };
  scope.bind(busy, (set) => set.has('clearSettled'), syncClearSettled);
  scope.bind(info, (current) => current.receipts.settled, syncClearSettled);

  const section = (title: string, ...children: HTMLElement[]) =>
    el('div', { style: { marginBottom: 'var(--d4-space-12)' } }, el('div', { className: 'd4-section-title' }, title), ...children);

  const body = el(
    'div',
    { dataset: { storageBody: '' } },
    el(
      'div',
      { className: 'd4-flex d4-justify-between d4-items-center', style: { marginBottom: 'var(--d4-space-12)' } },
      el('span', { style: { fontSize: 'var(--d4-text-xl)', fontWeight: '600' } }, 'Stats Storage Management'),
      el(
        'div',
        { className: 'd4-flex d4-gap-4' },
        button('Export Stats', exportStorageStats),
        button('Export Receipts', () => void exportReceipts()),
        button('Export All', () => void exportAll(), 'd4-btn d4-btn--primary', 'exportAll', 'Exporting...'),
      ),
    ),
    el(
      'div',
      { className: 'd4-content-grid', style: { marginBottom: 'var(--d4-space-12)' } },
      el(
        'div',
        { className: 'd4-card', style: { background: 'linear-gradient(135deg, var(--d4-bg-elevated) 0%, var(--d4-bg-hover) 100%)', borderColor: 'var(--d4-border-default)' } },
        totalValue,
        el('div', { className: 'd4-text-dim', style: { textAlign: 'center', marginBottom: 'var(--d4-space-8)' } }, 'Total Stats Storage'),
        el('div', { className: 'd4-progress__bar', style: { width: '100%', height: '8px' } }, usageFill),
        usageNote,
      ),
      card(
        'Network Stats',
        infoRow(scope, info, 'Records', (current) => formatNumber(current.networkStats.count)),
        infoRow(scope, info, 'Size', (current) => formatBytes(current.networkStats.sizeBytes)),
        infoRow(scope, info, 'Oldest', (current) => formatDate(current.networkStats.oldestTimestamp)),
        infoRow(scope, info, 'Newest', (current) => formatDate(current.networkStats.newestTimestamp)),
      ),
      card(
        'Peer History',
        infoRow(scope, info, 'Records', (current) => formatNumber(current.peerHistory.count)),
        infoRow(scope, info, 'Size', (current) => formatBytes(current.peerHistory.sizeBytes)),
        infoRow(scope, info, 'Unique Peers', (current) => formatNumber(current.peerHistory.uniquePeers)),
      ),
      card(
        'Transfer Log',
        infoRow(scope, info, 'Records', (current) => formatNumber(current.transferLog.count)),
        infoRow(scope, info, 'Size', (current) => formatBytes(current.transferLog.sizeBytes)),
      ),
      card(
        'Transfer Receipts',
        infoRow(scope, info, 'Total', (current) => formatNumber(current.receipts.total)),
        infoRow(scope, info, 'Settled', (current) => formatNumber(current.receipts.settled), 'd4-text-success'),
        infoRow(scope, info, 'Unsettled', (current) => formatNumber(current.receipts.unsettled), 'd4-text-warning'),
        infoRow(scope, info, 'Size', (current) => formatBytes(current.receipts.totalSizeBytes)),
      ),
    ),
    section(
      'Data Retention',
      el(
        'div',
        { className: 'd4-card d4-card--elevated' },
        el(
          'div',
          { className: 'd4-flex d4-items-center d4-gap-6', style: { marginBottom: 'var(--d4-space-8)' } },
          el('span', { className: 'd4-text-muted' }, 'Keep stats for the last'),
          retention,
          el('span', { className: 'd4-text-muted' }, 'days'),
          button('Prune Old Data', () => void prune(), 'd4-btn', 'prune', 'Pruning...'),
        ),
        el('p', { className: 'd4-text-dim', style: { fontSize: 'var(--d4-text-base)' } }, 'Stats and receipts older than the retention period will be deleted. Consider exporting before pruning.'),
      ),
    ),
    section(
      'Receipt Management',
      el(
        'div',
        { className: 'd4-card d4-card--elevated' },
        el(
          'div',
          { className: 'd4-flex d4-justify-between d4-items-center', style: { marginBottom: 'var(--d4-space-8)' } },
          el(
            'div',
            null,
            el('div', { style: { fontWeight: '600', marginBottom: 'var(--d4-space-2)' } }, 'Clear Settled Receipts'),
            el('p', { className: 'd4-text-dim', style: { fontSize: 'var(--d4-text-base)' } }, 'Remove receipts that have been settled on Base L2. Unsettled receipts will be preserved.'),
          ),
          clearSettledButton,
        ),
      ),
    ),
    el(
      'div',
      null,
      el('div', { className: 'd4-section-title' }, 'Danger Zone'),
      el(
        'div',
        { className: 'd4-card', style: { background: 'var(--d4-color-error-bg)', borderColor: 'rgba(255, 68, 68, 0.3)' } },
        el('div', { className: 'd4-text-error', style: { fontWeight: '600', marginBottom: 'var(--d4-space-4)' } }, 'Clear All Stats'),
        el(
          'p',
          { className: 'd4-text-muted', style: { fontSize: 'var(--d4-text-base)', marginBottom: 'var(--d4-space-8)' } },
          'Permanently delete all historical stats data and receipts. This action cannot be undone. Consider exporting your data first if you want to preserve it.',
        ),
        button('Delete All Stats', () => void clearAll(), 'd4-btn d4-btn--danger', 'clearAll', 'Delete All Stats'),
      ),
    ),
  );

  const loading = el('div', { className: 'd4-empty' }, 'Loading storage information...');
  const root = el('div', { dataset: { storageTab: '' } }, toast);
  // The first load swaps the placeholder for the body once; nothing is swapped again.
  scope.bind(loaded, (ready) => ready, (ready) => setChildren(root, toast, ready ? body : loading));

  void load();
  return { element: root, refresh: () => void load() };
}

export function mountStorageTab(container: Element, services: StorageServices): StorageTabHandle {
  let refresh = () => {};
  const handle = mount(container, (scope) => {
    const view = buildStorageTab(scope, services);
    refresh = view.refresh;
    return view.element;
  });
  return { refresh: () => refresh(), unmount: handle.unmount };
}
