import { describe, expect, it } from 'vitest';
import {
  buildActivities,
  createLatestWins,
  filterActivities,
  formatAgo,
  summarize,
  type PeerSnapshot,
} from '../activity-model';

const HOUR = 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

const peer = (id: string, ageHours: number, extra: Partial<PeerSnapshot> = {}): PeerSnapshot => ({
  id, state: 'connected', reputation: 60, transferCount: 2, lastSeen: NOW - ageHours * HOUR, ...extra,
});

describe('buildActivities', () => {
  it('keeps the peers last seen within the range, in the network order', () => {
    const peers = [peer('a', 0.5), peer('b', 3), peer('c', 30)];
    expect(buildActivities(peers, NOW, '1h').map(a => a.peerId)).toEqual(['a']);
    expect(buildActivities(peers, NOW, '6h').map(a => a.peerId)).toEqual(['a', 'b']);
    expect(buildActivities(peers, NOW, '7d').map(a => a.peerId)).toEqual(['a', 'b', 'c']);
  });

  it('carries latency only when the network reports it', () => {
    const [withRtt, withoutRtt] = buildActivities([peer('a', 0, { rtt: 42 }), peer('b', 0)], NOW, '24h');
    expect(withRtt?.avgRtt).toBe(42);
    expect(withoutRtt && 'avgRtt' in withoutRtt).toBe(false);
  });
});

describe('filterActivities and summarize', () => {
  const activities = buildActivities([
    peer('Alpha-1', 0, { reputation: 90, transferCount: 3 }),
    peer('beta-2', 0, { state: 'disconnected', reputation: 40, transferCount: 5 }),
  ], NOW, '24h');

  it('matches the peer ID case-insensitively and keeps everything for a blank search', () => {
    expect(filterActivities(activities, 'ALPHA').map(a => a.peerId)).toEqual(['Alpha-1']);
    expect(filterActivities(activities, '  ')).toBe(activities);
    expect(filterActivities(activities, 'zzz')).toEqual([]);
  });

  it('summarizes every peer in range, whatever the search', () => {
    expect(summarize(activities)).toEqual({ total: 2, connected: 1, avgReputation: 65, totalTransfers: 8 });
    expect(summarize([])).toEqual({ total: 0, connected: 0, avgReputation: 0, totalTransfers: 0 });
  });

  it('formats how long ago against the given clock', () => {
    expect(formatAgo(NOW, NOW - 30_000)).toBe('Just now');
    expect(formatAgo(NOW, NOW - 3 * HOUR)).toBe('3h ago');
  });
});

describe('createLatestWins', () => {
  it('drops an older read that finishes after a newer one', () => {
    const order = createLatestWins();
    const first = order.issue(false);
    const second = order.issue(false);
    expect(order.accept(second)).toBe(true);
    expect(order.accept(first)).toBe(false);
  });

  it('still shows an older read that finishes first, then the newer one', () => {
    const order = createLatestWins();
    const first = order.issue(false);
    const second = order.issue(false);
    expect(order.accept(first)).toBe(true);
    expect(order.accept(second)).toBe(true);
  });

  it('drops an answer to a superseded question even when it arrives first', () => {
    const order = createLatestWins();
    const oldRange = order.issue(true);
    const tick = order.issue(false);
    const newRange = order.issue(true);
    expect(order.current(oldRange)).toBe(false);
    expect(order.current(tick)).toBe(false);
    expect(order.accept(oldRange)).toBe(false);
    expect(order.accept(tick)).toBe(false);
    expect(order.accept(newRange)).toBe(true);
  });

  it('accepts a ticket once', () => {
    const order = createLatestWins();
    const only = order.issue(true);
    expect(order.accept(only)).toBe(true);
    expect(order.accept(only)).toBe(false);
  });

  it('never lets an accepted read be followed by an older or superseded one, in any finishing order', () => {
    // Every order of finishing for five reads, with a question change at read 3.
    const questions = [true, false, true, false, false];
    const permutations = (items: number[]): number[][] => items.length <= 1 ? [items]
      : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest]));
    for (const finishing of permutations([0, 1, 2, 3, 4])) {
      const order = createLatestWins();
      const tickets = questions.map(question => order.issue(question));
      let shown = 0;
      for (const index of finishing) {
        const ticket = tickets[index]!;
        if (!order.accept(ticket)) continue;
        expect(ticket).toBeGreaterThan(shown);
        expect(ticket).toBeGreaterThanOrEqual(tickets[2]!);
        shown = ticket;
      }
      // Whatever the order, the newest read ends up shown.
      expect(shown).toBe(tickets[4]);
    }
  });
});
