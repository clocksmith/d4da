/**
 * Canonical America/New_York release calendar with US holiday overrides.
 * Zero runtime imports so both browser bundles and Node --experimental-strip-types
 * can enforce identical cutoff timestamps without bundling timezone databases.
 */

export const SUPPORTED_SERIES_IDS = ['eia-natgas'] as const;
export type SupportedSeriesId = (typeof SUPPORTED_SERIES_IDS)[number];

export interface HolidayOverride {
  readonly releaseDate: string;
  readonly hourEt: number;
  readonly minuteEt: number;
  readonly reason: string;
}

export interface CanonicalReleaseSlot {
  readonly seriesId: SupportedSeriesId;
  readonly targetWeek: string;
  readonly releaseDate: string;
  readonly releaseCutoffAt: string;
  readonly tzAbbrev: 'EST' | 'EDT';
  readonly displayEt: string;
  readonly holidayNote: string | null;
}

/**
 * Holiday-shifted EIA Weekly Natural Gas Storage Report schedules (2025-2027).
 * Keyed by reporting week ending Friday (YYYY-MM-DD).
 */
export const EIA_HOLIDAY_OVERRIDES: Readonly<Record<string, HolidayOverride>> = {
  '2025-06-13': {
    releaseDate: '2025-06-18',
    hourEt: 12,
    minuteEt: 0,
    reason: 'Juneteenth National Independence Day shift to Wednesday 12:00 PM EDT',
  },
  '2025-11-21': {
    releaseDate: '2025-11-26',
    hourEt: 12,
    minuteEt: 0,
    reason: 'Thanksgiving week shift to Wednesday 12:00 PM EST',
  },
  '2025-12-19': {
    releaseDate: '2025-12-24',
    hourEt: 12,
    minuteEt: 0,
    reason: 'Christmas week shift to Wednesday 12:00 PM EST',
  },
  '2025-12-26': {
    releaseDate: '2025-12-31',
    hourEt: 12,
    minuteEt: 0,
    reason: 'New Year week shift to Wednesday 12:00 PM EST',
  },
  '2026-11-20': {
    releaseDate: '2026-11-25',
    hourEt: 12,
    minuteEt: 0,
    reason: 'Thanksgiving week shift to Wednesday 12:00 PM EST',
  },
  '2026-12-18': {
    releaseDate: '2026-12-23',
    hourEt: 10,
    minuteEt: 30,
    reason: 'Christmas week shift to Wednesday 10:30 AM EST',
  },
  '2026-12-25': {
    releaseDate: '2026-12-30',
    hourEt: 10,
    minuteEt: 30,
    reason: 'New Year week shift to Wednesday 10:30 AM EST',
  },
  '2027-11-19': {
    releaseDate: '2027-11-24',
    hourEt: 12,
    minuteEt: 0,
    reason: 'Thanksgiving week shift to Wednesday 12:00 PM EST',
  },
};

const ET_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const ET_TZ_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  timeZoneName: 'short',
});

const ET_WEEKDAY_MONTH_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function parseIsoDateStrict(isoDate: string): { year: number; month: number; day: number; ms: number } | null {
  if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, ms };
}

export function isFridayIso(weekEnding: string): boolean {
  const parsed = parseIsoDateStrict(weekEnding);
  if (!parsed) return false;
  return new Date(parsed.ms).getUTCDay() === 5;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const parsed = parseIsoDateStrict(isoDate);
  if (!parsed) throw new Error(`Invalid ISO date: ${isoDate}`);
  return new Date(parsed.ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export function easternLocalToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string {
  const desiredLocalMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guessMs = desiredLocalMs + 5 * 3600000;

  for (let pass = 0; pass < 3; pass++) {
    const parts = ET_PARTS_FORMATTER.formatToParts(new Date(guessMs));
    const lookup = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const actualLocalMs = Date.UTC(
      lookup('year'),
      lookup('month') - 1,
      lookup('day'),
      lookup('hour'),
      lookup('minute'),
      lookup('second'),
      0,
    );
    const delta = desiredLocalMs - actualLocalMs;
    if (delta === 0) break;
    guessMs += delta;
  }

  return new Date(guessMs).toISOString();
}

function easternTzAbbrev(utcIso: string): 'EST' | 'EDT' {
  const parts = ET_TZ_FORMATTER.formatToParts(new Date(utcIso));
  const zone = parts.find((p) => p.type === 'timeZoneName')?.value;
  return zone === 'EDT' ? 'EDT' : 'EST';
}

function formatEtDisplay(utcIso: string, hourEt: number, minuteEt: number, tzAbbrev: 'EST' | 'EDT'): string {
  const datePart = ET_WEEKDAY_MONTH_FORMATTER.format(new Date(utcIso)).replace(',', '');
  const hour12 = hourEt % 12 === 0 ? 12 : hourEt % 12;
  const ampm = hourEt < 12 ? 'AM' : 'PM';
  const minStr = String(minuteEt).padStart(2, '0');
  return `${datePart} · ${hour12}:${minStr} ${ampm} ${tzAbbrev}`;
}

export function canonicalReleaseCutoff(
  seriesId: string,
  targetWeek: string,
): CanonicalReleaseSlot {
  if (seriesId !== 'eia-natgas') {
    throw new Error(`Unsupported release series "${seriesId}"`);
  }
  if (!isFridayIso(targetWeek)) {
    throw new Error(`targetWeek "${targetWeek}" must be a Friday YYYY-MM-DD`);
  }

  const override = EIA_HOLIDAY_OVERRIDES[targetWeek];
  const releaseDate = override ? override.releaseDate : addDaysIso(targetWeek, 6);
  const hourEt = override ? override.hourEt : 10;
  const minuteEt = override ? override.minuteEt : 30;
  const parsedRelease = parseIsoDateStrict(releaseDate);
  if (!parsedRelease) {
    throw new Error(`Invalid canonical release date "${releaseDate}"`);
  }

  const releaseCutoffAt = easternLocalToUtcIso(
    parsedRelease.year,
    parsedRelease.month,
    parsedRelease.day,
    hourEt,
    minuteEt,
  );
  const tzAbbrev = easternTzAbbrev(releaseCutoffAt);

  return {
    seriesId: 'eia-natgas',
    targetWeek,
    releaseDate,
    releaseCutoffAt,
    tzAbbrev,
    displayEt: formatEtDisplay(releaseCutoffAt, hourEt, minuteEt, tzAbbrev),
    holidayNote: override ? override.reason : null,
  };
}

/**
 * Returns the earliest upcoming canonical EIA weekly release whose cutoff is strictly after nowMs.
 */
export function nextUpcomingEiaRelease(nowMs = Date.now()): CanonicalReleaseSlot {
  const baseDate = new Date(nowMs);
  const utcDay = baseDate.getUTCDay(); // 0=Sun ... 5=Fri ... 6=Sat
  const daysSinceLastFriday = (utcDay - 5 + 7) % 7;
  // Walk back 1 week so even a Wednesday holiday-shifted Friday stays reachable if in the future
  let candidateFriday = addDaysIso(baseDate.toISOString().slice(0, 10), -(daysSinceLastFriday + 7));
  const nowIso = new Date(nowMs).toISOString();

  for (let i = 0; i < 6; i++) {
    const slot = canonicalReleaseCutoff('eia-natgas', candidateFriday);
    if (slot.releaseCutoffAt > nowIso) {
      return slot;
    }
    candidateFriday = addDaysIso(candidateFriday, 7);
  }

  return canonicalReleaseCutoff('eia-natgas', candidateFriday);
}

/**
 * Returns the most recent canonical EIA weekly release whose cutoff is <= nowMs.
 */
export function latestExpectedEiaRelease(nowMs = Date.now()): CanonicalReleaseSlot {
  const nextSlot = nextUpcomingEiaRelease(nowMs);
  const nowIso = new Date(nowMs).toISOString();
  let candidateFriday = addDaysIso(nextSlot.targetWeek, -28);
  let latest: CanonicalReleaseSlot | null = null;

  for (let i = 0; i < 6; i++) {
    const slot = canonicalReleaseCutoff('eia-natgas', candidateFriday);
    if (slot.releaseCutoffAt <= nowIso) {
      latest = slot;
    }
    candidateFriday = addDaysIso(candidateFriday, 7);
  }

  return latest ?? canonicalReleaseCutoff('eia-natgas', addDaysIso(nextSlot.targetWeek, -7));
}

export function formatCountdown(targetIso: string, nowMs = Date.now()): string {
  const diffMs = Date.parse(targetIso) - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return 'cutoff passed';
  }
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return '< 1m';
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
