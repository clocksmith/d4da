/**
 * Activity tab rules with no DOM: which peers to show for a time range and a search, the summary
 * figures, and which read of the network may replace what is on screen.
 */

/** One peer as the network reports it (window.__D4DA_NETWORK__.getPeers). */
export interface PeerSnapshot {
  readonly id: string;
  readonly state: string;
  readonly reputation: number;
  readonly transferCount: number;
  readonly lastSeen: number;
  readonly rtt?: number;
}

export interface PeerActivity {
  readonly peerId: string;
  readonly firstSeen: number;
  readonly lastSeen: number;
  readonly currentState: string;
  readonly currentReputation: number;
  readonly totalTransfers: number;
  readonly avgRtt?: number;
}

export interface ActivitySummary {
  readonly total: number;
  readonly connected: number;
  readonly avgReputation: number;
  readonly totalTransfers: number;
}

export type TimeRange = '1h' | '6h' | '24h' | '7d';

const HOUR_MS = 60 * 60 * 1000;
export const TIME_RANGES: readonly { readonly value: TimeRange; readonly label: string; readonly ms: number }[] = [
  { value: '1h', label: 'Last 1 hour', ms: HOUR_MS },
  { value: '6h', label: 'Last 6 hours', ms: 6 * HOUR_MS },
  { value: '24h', label: 'Last 24 hours', ms: 24 * HOUR_MS },
  { value: '7d', label: 'Last 7 days', ms: 7 * 24 * HOUR_MS },
];

export function rangeMs(range: TimeRange): number {
  return TIME_RANGES.find((entry) => entry.value === range)?.ms ?? 24 * HOUR_MS;
}

export function isTimeRange(value: string): value is TimeRange {
  return TIME_RANGES.some((entry) => entry.value === value);
}

/** Peers last seen within `range` of `now`, in the order the network gave them. */
export function buildActivities(peers: readonly PeerSnapshot[], now: number, range: TimeRange): PeerActivity[] {
  const from = now - rangeMs(range);
  return peers
    .filter((peer) => peer.lastSeen >= from)
    .map((peer) => ({
      peerId: peer.id,
      firstSeen: peer.lastSeen,
      lastSeen: peer.lastSeen,
      currentState: peer.state,
      currentReputation: peer.reputation,
      totalTransfers: peer.transferCount,
      ...(peer.rtt !== undefined ? { avgRtt: peer.rtt } : {}),
    }));
}

export function filterActivities(activities: readonly PeerActivity[], search: string): readonly PeerActivity[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return activities;
  return activities.filter((activity) => activity.peerId.toLowerCase().includes(needle));
}

export function summarize(activities: readonly PeerActivity[]): ActivitySummary {
  const total = activities.length;
  const connected = activities.filter((activity) => activity.currentState === 'connected').length;
  const reputation = activities.reduce((sum, activity) => sum + activity.currentReputation, 0);
  const totalTransfers = activities.reduce((sum, activity) => sum + activity.totalTransfers, 0);
  return { total, connected, avgReputation: total > 0 ? reputation / total : 0, totalTransfers };
}

export function truncateId(id: string): string {
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}...${id.slice(-6)}`;
}

export function formatAgo(now: number, timestamp: number): string {
  const diff = now - timestamp;
  if (diff < 60_000) return 'Just now';
  if (diff < HOUR_MS) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 24 * HOUR_MS) return `${Math.floor(diff / HOUR_MS)}h ago`;
  return `${Math.floor(diff / (24 * HOUR_MS))}d ago`;
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s`;
  if (ms < HOUR_MS) return `${Math.floor(ms / 60_000)}m`;
  if (ms < 24 * HOUR_MS) return `${Math.floor(ms / HOUR_MS)}h`;
  return `${Math.floor(ms / (24 * HOUR_MS))}d`;
}

export function stateClass(state: string): string {
  switch (state) {
    case 'connected':
      return 'd4-text-success';
    case 'connecting':
      return 'd4-text-warning';
    case 'disconnected':
    case 'failed':
      return 'd4-text-error';
    default:
      return 'd4-text-dim';
  }
}

export function reputationClass(reputation: number): string {
  if (reputation >= 80) return 'd4-text-success';
  if (reputation >= 50) return 'd4-text-warning';
  return 'd4-text-error';
}

export function reputationColor(reputation: number): string {
  if (reputation >= 80) return 'var(--d4-green)';
  if (reputation >= 50) return 'var(--d4-yellow)';
  return 'var(--d4-red)';
}

/**
 * Orders overlapping reads. Each read takes a ticket when it starts. A finished read may replace
 * the screen only if it started after the read now shown, and not before the latest change of what
 * is being asked for (a new time range): an older answer never overwrites a newer one, and an
 * answer to a superseded question is dropped even when it arrives first.
 */
export interface LatestWins {
  /** A ticket for a read starting now. `question` true marks a change of what is asked. */
  issue(question: boolean): number;
  /** True, once, when the read holding `ticket` may replace what is shown. */
  accept(ticket: number): boolean;
  /** True while `ticket` still answers the current question. */
  current(ticket: number): boolean;
}

export function createLatestWins(): LatestWins {
  let issued = 0;
  let applied = 0;
  let floor = 1;
  return {
    issue(question) {
      issued += 1;
      if (question) floor = issued;
      return issued;
    },
    accept(ticket) {
      if (ticket < floor || ticket <= applied) return false;
      applied = ticket;
      return true;
    },
    current(ticket) {
      return ticket >= floor;
    },
  };
}
