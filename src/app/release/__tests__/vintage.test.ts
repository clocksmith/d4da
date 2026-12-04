import { describe, expect, it } from 'vitest';
import { createFailure } from '../../../vanilla/core/failure';
import {
  EIA_SPECIMEN_CALL,
  EIA_SPECIMEN_VINTAGES,
  nextUpcomingEiaRelease,
} from '../eia-vintages';
import type { StoredCallRecord, VintageSnapshot } from '../types';
import {
  assertPointInTime,
  diffVintages,
  parseImportedArchiveJson,
  parseLiveEiaWngsr,
  resolveFirstPrint,
  scoreForecastAgainstFirstPrint,
} from '../vintage';

describe('point-in-time vintage integrity and first-print scoring', () => {
  it('rejects latest-revised-baseline when diffing vintages', () => {
    const baseline: VintageSnapshot = {
      id: 'spine',
      seriesId: 'eia-natgas',
      releaseDate: '2026-09-03',
      releaseInstant: '2026-09-05T15:19:47.816Z',
      label: 'Latest revised spine',
      kind: 'latest-revised-baseline',
      origin: 'context-spine',
      isPointInTime: false,
      sourceUrl: 'https://ir.eia.gov/ngs/ngshistory.xls',
      sourceArtifactHash: null,
      provenanceNote: 'Revised context spine',
      observations: [{ weekEnding: '2026-08-28', value: 30 }],
    };

    expect(() => assertPointInTime(baseline)).toThrow();
    expect(() =>
      diffVintages(baseline, EIA_SPECIMEN_VINTAGES[EIA_SPECIMEN_VINTAGES.length - 1]!),
    ).toThrow(/revised baseline/i);
  });

  it('computes exact added, revised, and unchanged counts between point-in-time editions', () => {
    const aug13 = EIA_SPECIMEN_VINTAGES.find((v) => v.id === 'eia-2026-08-13')!;
    const sep03 = EIA_SPECIMEN_VINTAGES.find((v) => v.id === 'eia-2026-09-03')!;

    const diff = diffVintages(aug13, sep03);
    expect(diff.added.map((o) => o.weekEnding)).toEqual([
      '2026-08-14',
      '2026-08-21',
      '2026-08-28',
    ]);
    expect(diff.revised).toEqual([
      { weekEnding: '2026-08-07', thenValue: 38, nowValue: 36, delta: -2 },
      { weekEnding: '2026-07-31', thenValue: 31, nowValue: 33, delta: 2 },
    ]);
    expect(diff.unchangedCount).toBe(11);
  });

  it('scores forecasts strictly against first print even when later editions revise the week', () => {
    const call: StoredCallRecord = {
      id: 'call-aug14',
      proofTier: 'local-note',
      verified: false,
      proofSummary: 'local note',
      payload: {
        seriesId: 'eia-natgas',
        targetWeek: '2026-08-14',
        releaseCutoffAt: '2026-08-20T14:30:00.000Z',
        point: 12,
        low: 8,
        high: 15,
        note: 'test',
        clientCreatedAt: '2026-08-19T12:00:00.000Z',
      },
    };

    const resolved = resolveFirstPrint(EIA_SPECIMEN_VINTAGES, '2026-08-14');
    expect(resolved).not.toBeNull();
    expect(resolved?.firstPrint).toBe(13);
    expect(resolved?.latestValue).toBe(16);
    expect(resolved?.revisionDelta).toBe(3);

    const score = scoreForecastAgainstFirstPrint(EIA_SPECIMEN_VINTAGES, call)!;
    expect(score.firstPrint).toBe(13);
    expect(score.error).toBe(1);
    expect(score.covered).toBe(true); // 13 is inside [8, 15], even though revised 16 is outside!
    expect(score.latestValue).toBe(16);

    const specimenScore = scoreForecastAgainstFirstPrint(
      EIA_SPECIMEN_VINTAGES,
      EIA_SPECIMEN_CALL,
    )!;
    expect(specimenScore.firstPrint).toBe(30);
    expect(specimenScore.error).toBe(5);
    expect(specimenScore.covered).toBe(true);
  });

  it('parses live EIA wngsr.json bytes into a captured-live point-in-time vintage', async () => {
    const payload = {
      release_name: 'Weekly Natural Gas Storage Report',
      periodicity: 'weekly',
      release_date: '2026-09-10 10:30:00',
      current_week: '2026-09-04',
      prior_week: '2026-08-28',
      series: [
        {
          series_id: 'png.nw2_epg0_swo_r48_bcf.w',
          units: 'billion cubic feet',
          current_week: 3250,
          calculated: { net_change: 42 },
          prior_week: { net_change: 31 },
        },
      ],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const parsed = await parseLiveEiaWngsr(bytes, {
      fetchedAt: '2026-09-10T14:31:00.000Z',
    });

    expect(parsed.kind).toBe('captured-live');
    expect(parsed.origin).toBe('live-capture');
    expect(parsed.isPointInTime).toBe(true);
    expect(parsed.captureTiming).toBe('at-release');
    expect(parsed.sourceArtifactHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(parsed.observations.map((o) => o.weekEnding)).toEqual(['2026-08-28', '2026-09-04']);
    expect(parsed.observations.find((o) => o.weekEnding === '2026-09-04')?.value).toBe(42);
    expect(parsed.observations.find((o) => o.weekEnding === '2026-08-28')?.value).toBe(31);

    const lateParsed = await parseLiveEiaWngsr(bytes, {
      fetchedAt: '2026-09-12T10:00:00.000Z',
    });
    expect(lateParsed.captureTiming).toBe('late-observation');

    // Exact live wngsr.json shape: YYYY-Mon-DD date + data holding stock levels (not net_change)
    const realLiveBytes = new TextEncoder().encode(
      JSON.stringify({
        release_name: 'Weekly Natural Gas Storage Report',
        periodicity: 'weekly',
        release_date: '2026-Dec-03 00:00:00',
        current_week: '2026-11-27',
        week_ago: '2026-11-20',
        year_ago: '2025-11-27',
        series: [
          {
            series_id: 'png.nw2_epg0_swo_r48_bcf.w',
            units: 'billion cubic feet',
            calculated: { net_change: -24 },
            data: [
              ['2026-11-27', 3834],
              ['2026-11-20', 3858],
              ['2025-11-27', 3925],
            ],
          },
        ],
      }),
    );
    const realParsed = await parseLiveEiaWngsr(realLiveBytes, {
      fetchedAt: '2026-12-03T15:31:00.000Z',
    });
    expect(realParsed.releaseDate).toBe('2026-12-03');
    expect(realParsed.captureTiming).toBe('at-release');
    expect(realParsed.observations).toEqual([
      { weekEnding: '2026-11-27', value: -24, stockBcf: 3834 },
    ]);
  });

  it('rejects importing a baseline marked latest-revised-baseline', async () => {
    await expect(
      parseImportedArchiveJson(
        JSON.stringify({
          releaseDate: '2026-09-03',
          kind: 'latest-revised-baseline',
          isPointInTime: false,
          observations: [{ weekEnding: '2026-08-28', value: 30 }],
        }),
      ),
    ).rejects.toThrow();

    expect(createFailure('validation', 'bad').name).toBe('FailureError');
  });

  it('schedules next upcoming Eastern 10:30 AM cutoff in EDT and EST', () => {
    const before = nextUpcomingEiaRelease(Date.parse('2026-09-03T14:29:00.000Z'));
    expect(before.releaseCutoffAt).toBe('2026-09-03T14:30:00.000Z');
    expect(before.targetWeek).toBe('2026-08-28');

    const after = nextUpcomingEiaRelease(Date.parse('2026-09-03T14:31:00.000Z'));
    expect(after.releaseCutoffAt).toBe('2026-09-10T14:30:00.000Z');
    expect(after.targetWeek).toBe('2026-09-04');

    const decEst = nextUpcomingEiaRelease(Date.parse('2026-12-04T16:30:00.000Z'));
    expect(decEst.targetWeek).toBe('2026-12-04');
    expect(decEst.releaseCutoffAt).toBe('2026-12-10T15:30:00.000Z');
  });
});
