import { describe, expect, it } from 'vitest';
import {
  canonicalReleaseCutoff,
  formatCountdown,
  isFridayIso,
  latestExpectedEiaRelease,
  nextUpcomingEiaRelease,
} from '../eia-calendar';

describe('canonical America/New_York EIA calendar', () => {
  it('computes 14:30Z during EDT (August/September)', () => {
    const aug = canonicalReleaseCutoff('eia-natgas', '2026-08-28');
    expect(aug.releaseDate).toBe('2026-09-03');
    expect(aug.releaseCutoffAt).toBe('2026-09-03T14:30:00.000Z');
    expect(aug.tzAbbrev).toBe('EDT');
    expect(aug.holidayNote).toBeNull();
  });

  it('computes 15:30Z during EST (December 2026)', () => {
    const dec = canonicalReleaseCutoff('eia-natgas', '2026-12-04');
    expect(dec.releaseDate).toBe('2026-12-10');
    expect(dec.releaseCutoffAt).toBe('2026-12-10T15:30:00.000Z');
    expect(dec.tzAbbrev).toBe('EST');
    expect(dec.displayEt).toContain('10:30 AM EST');
  });

  it('applies Thanksgiving holiday override (Wednesday 12:00 PM EST)', () => {
    const thanks = canonicalReleaseCutoff('eia-natgas', '2026-11-20');
    expect(thanks.releaseDate).toBe('2026-11-25');
    expect(thanks.releaseCutoffAt).toBe('2026-11-25T17:00:00.000Z');
    expect(thanks.displayEt).toContain('12:00 PM EST');
    expect(thanks.holidayNote).toMatch(/Thanksgiving/i);
  });

  it.each([
    ['2026-12-18', '2026-12-24'],
    ['2026-12-25', '2026-12-31'],
  ])('uses the published Thursday schedule for week ending %s', (week, day) => {
    expect(canonicalReleaseCutoff('eia-natgas', week).releaseCutoffAt).toBe(`${day}T15:30:00.000Z`);
    expect(latestExpectedEiaRelease(Date.parse(`${day}T15:31:00Z`)).targetWeek).toBe(week);
  });

  it('rejects non-Friday reporting weeks and unsupported series IDs', () => {
    expect(isFridayIso('2026-12-04')).toBe(true);
    expect(isFridayIso('2026-12-03')).toBe(false);
    expect(isFridayIso('2026-02-31')).toBe(false);
    expect(() => canonicalReleaseCutoff('eia-natgas', '2026-12-03')).toThrow(/Friday/);
    expect(() => canonicalReleaseCutoff('cpi', '2026-12-04')).toThrow(/Unsupported/);
  });

  it('advances nextUpcomingEiaRelease strictly past EST/EDT cutoff and formats countdowns', () => {
    const decBefore = nextUpcomingEiaRelease(Date.parse('2026-12-10T15:29:00.000Z'));
    expect(decBefore.targetWeek).toBe('2026-12-04');
    expect(decBefore.releaseCutoffAt).toBe('2026-12-10T15:30:00.000Z');

    const decAfter = nextUpcomingEiaRelease(Date.parse('2026-12-10T15:31:00.000Z'));
    expect(decAfter.targetWeek).toBe('2026-12-11');
    expect(decAfter.releaseCutoffAt).toBe('2026-12-17T15:30:00.000Z');

    expect(
      formatCountdown('2026-12-10T15:30:00.000Z', Date.parse('2026-12-04T16:30:00.000Z')),
    ).toBe('5d 23h');
    expect(
      formatCountdown('2026-12-10T15:30:00.000Z', Date.parse('2026-12-10T15:30:00.000Z')),
    ).toBe('cutoff passed');
  });

  it('resolves latestExpectedEiaRelease across Wed/Thu EST cutoffs', () => {
    const wed = latestExpectedEiaRelease(Date.parse('2026-12-09T15:31:00.000Z'));
    expect(wed.targetWeek).toBe('2026-11-27');
    expect(wed.releaseDate).toBe('2026-12-03');

    const thuBefore = latestExpectedEiaRelease(Date.parse('2026-12-10T15:29:00.000Z'));
    expect(thuBefore.targetWeek).toBe('2026-11-27');

    const thuAfter = latestExpectedEiaRelease(Date.parse('2026-12-10T15:31:00.000Z'));
    expect(thuAfter.targetWeek).toBe('2026-12-04');
    expect(thuAfter.releaseDate).toBe('2026-12-10');
  });
});
