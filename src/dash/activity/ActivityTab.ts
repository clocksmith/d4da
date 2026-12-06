/**
 * Activity tab of the network monitor: the peers seen in a time range, one card each.
 *
 * Built on the vanilla-web-starter DOM runtime. The DOM is built once. A refresh tick (every 2 s)
 * changes text in place and keeps each peer's card, so the search field, its focus and caret, the
 * range selector and a text selection inside a card all survive incoming stats. The controls stay
 * mounted in every state, including loading and empty. Reads can overlap; only the newest read for
 * the current range may replace what is shown.
 */
import {
  createSignal,
  el,
  keyedList,
  mount,
  type KeyedRow,
  type Scope,
} from '../../vendor/vanilla-web-starter/dom/index.mjs';
import {
  TIME_RANGES,
  buildActivities,
  createLatestWins,
  filterActivities,
  formatAgo,
  formatDuration,
  isTimeRange,
  reputationClass,
  reputationColor,
  stateClass,
  summarize,
  truncateId,
  type PeerActivity,
  type PeerSnapshot,
  type TimeRange,
} from './activity-model';

/** What the tab needs from the rest of the app. Tests hand in fakes. */
export interface ActivityServices {
  /** Throws, or rejects, while the stats database is not initialised. */
  stats(): {
    init(): Promise<void>;
    getStatsCount(): Promise<{ peerHistory: number }>;
  };
  /** The network's current peers, or null before the network exists. */
  peers(): readonly PeerSnapshot[] | null;
  now(): number;
}

export interface ActivityTabHandle {
  /** Re-reads peer activity. Never rebuilds the view. */
  refresh(): void;
  unmount(): void;
}

/** What one completed read found. */
type Reading =
  | { readonly kind: 'peers'; readonly activities: readonly PeerActivity[]; readonly now: number }
  | { readonly kind: 'none' }
  | { readonly kind: 'error'; readonly text: string };

type View =
  | { readonly kind: 'loading' }
  | { readonly kind: 'none' }
  | { readonly kind: 'peers'; readonly activities: readonly PeerActivity[]; readonly now: number };

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Writes text only when it differs, so an unchanged node keeps any selection inside it. */
function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function setClass(element: Element, className: string): void {
  if (element.className !== className) element.className = className;
}

function infoRow(label: string): { element: HTMLElement; value: HTMLElement } {
  const value = el('span', { className: 'd4-info-row__value' });
  return { element: el('div', { className: 'd4-info-row' }, el('span', { className: 'd4-info-row__label' }, label), value), value };
}

type Card = KeyedRow<{ activity: PeerActivity; now: number }>;

function peerCard(first: { activity: PeerActivity; now: number }): Card {
  const id = el('span', { className: 'd4-text-cyan d4-mono', style: { fontSize: 'var(--d4-text-md)' } });
  const badge = el('span', {});
  const reputation = infoRow('Reputation');
  const transfers = infoRow('Transfers');
  const latency = infoRow('Latency');
  const lastSeen = infoRow('Last Seen');
  const duration = infoRow('Session Duration');
  const bar = el('div', { style: { height: '100%', transition: 'width 0.3s ease' } });
  const element = el(
    'div',
    { className: 'd4-card d4-card--elevated', dataset: { peerId: first.activity.peerId } },
    el('div', { className: 'd4-flex d4-justify-between d4-items-center', style: { marginBottom: 'var(--d4-space-6)' } }, id, badge),
    reputation.element,
    transfers.element,
    latency.element,
    lastSeen.element,
    duration.element,
    el(
      'div',
      { style: { marginTop: 'var(--d4-space-6)', paddingTop: 'var(--d4-space-6)', borderTop: '1px solid var(--d4-border-default)' } },
      el('div', { style: { height: '4px', background: 'var(--d4-bg-subtle)', borderRadius: '2px', overflow: 'hidden' } }, bar),
    ),
  );
  const update = ({ activity, now }: { activity: PeerActivity; now: number }) => {
    setText(id, truncateId(activity.peerId));
    if (id.title !== activity.peerId) id.title = activity.peerId;
    setText(badge, activity.currentState.toUpperCase());
    setClass(badge, `d4-badge ${stateClass(activity.currentState)}`);
    setText(reputation.value, `${activity.currentReputation}/100`);
    setClass(reputation.value, `d4-info-row__value ${reputationClass(activity.currentReputation)}`);
    setText(transfers.value, String(activity.totalTransfers));
    latency.element.hidden = activity.avgRtt === undefined;
    setText(latency.value, activity.avgRtt === undefined ? '' : `${activity.avgRtt}ms`);
    setText(lastSeen.value, formatAgo(now, activity.lastSeen));
    setText(duration.value, formatDuration(activity.lastSeen - activity.firstSeen));
    const width = `${activity.currentReputation}%`;
    if (bar.style.width !== width) bar.style.width = width;
    const color = reputationColor(activity.currentReputation);
    if (bar.style.background !== color) bar.style.background = color;
  };
  update(first);
  return { element, update };
}

function buildActivityTab(scope: Scope, services: ActivityServices): { element: HTMLElement; refresh(): void } {
  const view = createSignal<View>({ kind: 'loading' });
  const failure = createSignal<string | null>(null);
  const range = createSignal<TimeRange>('24h');
  const search = createSignal('');
  const order = createLatestWins();
  // Reads for the current range still running. Refresh ticks wait for them rather than pile up
  // behind a slow stats database; a change of range always starts its own read.
  let running = 0;
  let tickWaiting = false;

  const read = async (): Promise<Reading> => {
    try {
      const stats = services.stats();
      await stats.init();
      const counts = await stats.getStatsCount();
      // Read the peers after the database answers, so they are as recent as the reading.
      const peers = counts.peerHistory === 0 ? null : services.peers();
      if (!peers) return { kind: 'none' };
      const now = services.now();
      return { kind: 'peers', activities: buildActivities(peers, now, range.get()), now };
    } catch (error) {
      return { kind: 'error', text: errorText(error) };
    }
  };

  const load = async (question: boolean): Promise<void> => {
    if (!question && running > 0) {
      tickWaiting = true;
      return;
    }
    const ticket = order.issue(question);
    running = question ? 1 : running + 1;
    const reading = await read();
    if (order.current(ticket)) running -= 1;
    if (scope.disposed) return;
    if (order.accept(ticket)) {
      if (reading.kind === 'error') {
        console.warn('[ActivityTab] Failed to read peer activity:', reading.text);
        failure.set(`Couldn't read peer activity: ${reading.text}`);
        // A first read that fails leaves nothing to keep showing.
        if (view.get().kind === 'loading') view.set({ kind: 'none' });
      } else {
        failure.set(null);
        view.set(reading);
      }
    }
    if (tickWaiting && running === 0) {
      tickWaiting = false;
      void load(false);
    }
  };

  // --- View: built once ------------------------------------------------------------------------

  const figure = (label: string, read: (activities: readonly PeerActivity[]) => string, className: (activities: readonly PeerActivity[]) => string) => {
    const value = el('span', { className: 'd4-mono' });
    scope.bind(view, (current) => (current.kind === 'peers' ? current.activities : []), (activities) => {
      setText(value, read(activities));
      setClass(value, `d4-mono ${className(activities)}`.trim());
    });
    return el('div', { className: 'd4-flex d4-gap-4' }, el('span', { className: 'd4-text-dim' }, `${label}:`), value);
  };

  const summary = el(
    'div',
    {
      className: 'd4-flex d4-gap-8',
      dataset: { activitySummary: '' },
      style: {
        marginBottom: 'var(--d4-space-8)',
        padding: 'var(--d4-space-6) var(--d4-space-8)',
        background: 'var(--d4-bg-elevated)',
        borderRadius: 'var(--d4-radius-xl)',
        flexWrap: 'wrap',
      },
    },
    figure('Total Peers', (activities) => String(summarize(activities).total), () => ''),
    figure('Connected', (activities) => String(summarize(activities).connected), () => 'd4-text-success'),
    figure(
      'Avg Reputation',
      (activities) => summarize(activities).avgReputation.toFixed(0),
      (activities) => reputationClass(summarize(activities).avgReputation),
    ),
    figure('Total Transfers', (activities) => String(summarize(activities).totalTransfers), () => ''),
  );

  const searchField = el('input', {
    type: 'search',
    className: 'd4-input',
    placeholder: 'Search by peer ID...',
    autoComplete: 'off',
    spellCheck: false,
    attrs: { 'aria-label': 'Search peers by ID' },
    on: { input: (event) => search.set((event.currentTarget as HTMLInputElement).value) },
  });

  const rangeSelect = el(
    'select',
    {
      className: 'd4-select',
      attrs: { 'aria-label': 'Time range' },
      on: {
        change: (event) => {
          const value = (event.currentTarget as HTMLSelectElement).value;
          if (!isTimeRange(value) || value === range.get()) return;
          range.set(value);
          void load(true);
        },
      },
    },
    ...TIME_RANGES.map((entry) => el('option', { value: entry.value }, entry.label)),
  );
  rangeSelect.value = range.get();

  const status = el('p', { className: 'd4-empty__title' });
  const statusDetail = el('p', { className: 'd4-empty__description' });
  const statusBox = el('div', { className: 'd4-empty', role: 'status', dataset: { activityStatus: '' } }, status, statusDetail);
  const failureLine = el('p', { className: 'd4-text-error', role: 'alert', dataset: { activityError: '' } });

  const grid = el('div', {
    className: 'd4-content-grid',
    dataset: { activityPeers: '' },
    style: { gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' },
  });
  const cards = keyedList(grid, (entry: { activity: PeerActivity; now: number }) => entry.activity.peerId, peerCard);
  scope.onCleanup(() => cards.dispose());

  scope.bind(failure, (text) => text, (text) => {
    failureLine.hidden = text === null;
    setText(failureLine, text ?? '');
  });

  // Cards and the status line follow the reading and the search together.
  const shown = createSignal<{ view: View; search: string }>({ view: view.get(), search: search.get() });
  scope.subscribe((listener) => view.subscribe(listener), () => shown.set({ view: view.get(), search: search.get() }));
  scope.subscribe((listener) => search.subscribe(listener), () => shown.set({ view: view.get(), search: search.get() }));
  scope.bind(shown, (current) => current, ({ view: current, search: needle }) => {
    const activities = current.kind === 'peers' ? current.activities : [];
    const visible = filterActivities(activities, needle);
    cards.update(current.kind === 'peers' ? visible.map((activity) => ({ activity, now: current.now })) : []);
    let title = '';
    let detail = '';
    if (current.kind === 'loading') title = 'Loading peer activity...';
    else if (activities.length === 0) {
      title = 'No peer activity recorded yet';
      detail = 'Peer connection history will appear here as peers connect and interact';
    } else if (visible.length === 0) title = 'No peers match your search';
    statusBox.hidden = title === '';
    setText(status, title);
    setText(statusDetail, detail);
    statusDetail.hidden = detail === '';
  });

  const element = el(
    'div',
    { dataset: { activityTab: '' } },
    summary,
    el('div', { className: 'd4-table-controls' }, searchField, rangeSelect),
    failureLine,
    statusBox,
    grid,
  );

  void load(true);
  return { element, refresh: () => void load(false) };
}

export function mountActivityTab(container: Element, services: ActivityServices): ActivityTabHandle {
  let refresh = () => {};
  const handle = mount(container, (scope) => {
    const view = buildActivityTab(scope, services);
    refresh = view.refresh;
    return view.element;
  });
  return { refresh: () => refresh(), unmount: handle.unmount };
}
